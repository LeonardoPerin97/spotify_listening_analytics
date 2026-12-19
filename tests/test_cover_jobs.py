"""Verifiche locali con servizi simulati, senza inviare lo storico in rete."""
import base64
import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import Mock, patch
from urllib.error import HTTPError

from PIL import Image

from spotify_analytics import covers, pipeline
from spotify_analytics.covers import (
    cache,
    config,
    direct,
    downloader,
    images,
    musicbrainz,
)


def uid(n):
    return 'abcdef01-1234-5678-abcd-' + str(n).zfill(12)


def group(n, name='Band', artist=1):
    return {'id': uid(100+n), 'title': str(n), 'artist-credit': [
        {'name': name, 'artist': {'id': uid(artist), 'name': name}}]}


def event(n, artist='Band'):
    return 'riga', ('2024', 1000, 'spotify:track:privato', 'brano', artist, str(n))


class CoverJobs(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        img = io.BytesIO()
        Image.new('RGB', (250, 250)).save(img, 'JPEG')
        self.image = img.getvalue()
        self.thumb = images.thumbnail(self.image)
        self.stdout = io.StringIO()
        guard = redirect_stdout(self.stdout)
        guard.__enter__()
        self.addCleanup(guard.__exit__, None, None, None)
        self.client = downloader.Client()
        self.client.cancel.wait = Mock(return_value=False)

    def test_release_type_survives_error_and_cached_id(self):
        self.client.direct = direct.Direct(self.root, {}, {}, [])
        self.client.api = True
        response = {'release-groups': [dict(group(0), **{'primary-type': 'EP'})]}
        with patch.object(self.client, 'search', return_value=response) as search, \
                patch.object(self.client, 'front', side_effect=[TimeoutError(), self.thumb]):
            first = downloader.fetch(self.client, 'Band', '0', {})
            self.assertIsInstance(first.error, TimeoutError)
            self.assertEqual(first.metadata, {'release_type': 'ep', 'identified_by': 'MusicBrainz API'})
            previous = dict(first.metadata, mbid=first.mbid)
            second = downloader.fetch(self.client, 'Band', '0', previous)
            self.assertEqual(second.metadata, first.metadata)
            self.assertEqual(second.image, self.thumb)
            self.assertEqual(search.call_count, 1)

    def test_release_formats_require_a_unique_match(self):
        for label, expected in [('Live', 'live'), ('Compilation', 'raccolta'),
                                ('Soundtrack', 'colonna sonora'), ('Remix', 'versione alternativa')]:
            row = {'primary-type': 'Album', 'secondary-types': [label]}
            self.assertEqual(musicbrainz.release_type(row), expected)
        self.assertEqual(musicbrainz.release_type({'primary-type': 'Album'}), 'album')
        self.assertIsNone(musicbrainz.release_type(group(0)))
        self.assertEqual(musicbrainz.release_type({'primary-type': 'Other'}), 'incerto')
        a = dict(group(0), **{'primary-type': 'EP'})
        b = dict(a, id=uid(999))
        groups = musicbrainz.matching_groups({'release-groups': [a, b]}, 'Band', '0')
        self.assertEqual(groups, {a['id']: 'ep', b['id']: 'ep'})
        editions = [dict(group(0), status='Official', **{'release-group': g}) for g in (a, b)]
        formats, ids = musicbrainz.official_editions({'releases': editions}, 'Band', '0')
        self.assertEqual(formats, groups)
        self.assertEqual(set(ids), set(groups))

    def test_two_503_then_automatic_recovery(self):
        errors = [HTTPError(config.MB, 503, 'busy', {'Retry-After':'4'}, None) for _ in range(2)]
        response = io.BytesIO(json.dumps({'release-groups':[group(1)]}).encode())
        with patch.object(downloader, 'urlopen', side_effect=errors + [response, io.BytesIO(self.image)]):
            covers.sync(self.root, [event(1)], 'all', client=self.client, api=True)
        self.assertEqual(self.client.mb.requests, 3)
        self.assertFalse(self.client.mb.paused)
        self.assertEqual(len(list((self.root / 'downloaded').glob('*/*.webp'))), 1)
        self.assertGreaterEqual(max(call.args[0] for call in self.client.cancel.wait.call_args_list), 3)
        self.assertFalse(cache.pauses_in_effect(self.root))

    def test_long_retry_after_defers_only_api(self):
        busy = HTTPError(config.MB, 503, 'busy', {'Retry-After':'300'}, None)
        with patch.object(downloader, 'urlopen', side_effect=busy) as send:
            covers.sync(self.root, [event(1)], 'quick', client=self.client, api=True)
        self.assertEqual(send.call_count, 1)
        self.assertTrue(self.client.mb.paused)
        self.assertFalse(self.client.caa.paused)
        self.assertIn("MusicBrainz", cache.pauses_in_effect(self.root))

    def test_status_read_only_during_download(self):
        (self.root/'cache').mkdir()
        (self.root/'cache/progress.jsonl').write_bytes(
            (json.dumps([cache.key('Band','1'),dict(status='error')])+'\n{"truncated"').encode())
        with patch.object(downloader, 'urlopen') as get:
            covers.sync(self.root, [event(1),event(2)], 'status')
        get.assert_not_called()
        self.assertIn('errori: 1', self.stdout.getvalue())
        self.assertEqual(len(list(self.root.iterdir())), 1)

    def test_repeat_recalculates_top_and_skips_successes(self):
        client = Mock()
        client.lookup.side_effect = [(uid(1), self.thumb), (None,None), KeyboardInterrupt()]
        events = [event(i) for i in range(8)] + [event(9,'Other')]*4
        args = dict(artist_filter='Band', limit=4, client=client)
        covers.sync(self.root, events, 'top:5', **args)
        client.reset_mock(side_effect=True)
        client.lookup.return_value = (uid(1), self.thumb)
        covers.sync(self.root, events+[event(8)]*5, 'top:5', **args)
        self.assertEqual([c.args[1] for c in client.lookup.call_args_list], ['8', '2', '3'])
        client.reset_mock()
        covers.sync(self.root, events+[event(8)]*5, 'top:5', **args)
        client.lookup.assert_not_called()
        self.assertFalse((self.root / 'cache/job.json').exists())

    def test_top_and_retry_skip_never_tried(self):
        client = Mock()
        client.lookup.side_effect = [(uid(1), self.thumb), TimeoutError(), (None,None)]
        events = [event(n) for n in range(5)]
        covers.sync(self.root, events, 'top:3', client=client)
        self.assertEqual(client.lookup.call_count, 3)
        client.reset_mock(side_effect=True)
        client.lookup.return_value = (uid(2), self.thumb)
        covers.sync(self.root, events, 'retry', client=client)
        client.lookup.assert_called_once_with('Band','1')
        client.reset_mock()
        covers.sync(self.root, events, 'top:3', client=client)
        client.lookup.assert_not_called()

    def test_local_image_precedes_network(self):
        local = self.root/'local'/'Band'
        local.mkdir(parents=True)
        (local/'2.jpg').write_bytes(self.image)
        with patch.object(downloader, 'urlopen') as send:
            covers.sync(self.root, [event(2)], 'quick')
        send.assert_not_called()
        self.assertFalse((self.root/'downloaded/Band/2.webp').exists())
        self.assertEqual(base64.b64decode(covers.embedded(self.root, [('2','Band')])[0]), self.thumb)
        output = io.StringIO()
        with redirect_stdout(output):
            covers.sync(self.root, [event(2)], 'status')
        self.assertIn('Archivio: 1/1', output.getvalue())

    def test_cli_separate_download_and_status(self):
        with patch.object(pipeline,'sync_covers') as sync, patch.object(pipeline,'update_dashboard') as build, \
                patch.object(pipeline.webbrowser,'open') as browser:
            pipeline.main(['--covers','top','500','--covers-only','--api','--limit','12'])
            self.assertEqual(sync.call_args.args[1:],('top:500',None,12,True))
            pipeline.main(['--covers','status'])
            self.assertEqual(sync.call_args.args[1],'status')
            build.assert_not_called()
            browser.assert_not_called()
