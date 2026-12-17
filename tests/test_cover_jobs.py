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
from urllib.parse import parse_qs, urlsplit

from PIL import Image

from spotify_analytics import covers, pipeline
from spotify_analytics.covers import (
    cache,
    commons,
    config,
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

    def test_discography_and_reuse(self):
        calls = []
        def server(request, **kwargs):
            url = request.full_url
            self.assertNotIn('privato', url)
            if url.startswith(config.CAA):
                return io.BytesIO(self.image)
            calls.append(url)
            params = parse_qs(urlsplit(url).query)
            if 'query' in params:
                n = int(params['query'][0].split('releasegroup:"')[1][:-1])
                data = {'release-groups': [dict(group(n), **{'primary-type': 'Single'})]}
            else:
                self.assertEqual(params['artist'], [uid(1)])
                self.assertEqual(params['limit'], ['100'])
                data = {'release-groups': [dict(group(i), **{'primary-type': 'EP'}) for i in range(10)],
                        'release-group-count': 10}
            return io.BytesIO(json.dumps(data).encode())
        events = [event(i) for i in range(10)]
        with patch.object(downloader, 'urlopen', side_effect=server):
            covers.sync(self.root, events, 'top:7', client=self.client)
            covers.sync(self.root, events, 'all', client=self.client)
        self.assertEqual(len(calls), 2)
        self.assertEqual(len(list((self.root / 'downloaded').glob('*/*.webp'))), 10)
        self.assertEqual(self.client.catalog.hits, 3)
        records = cache.read_records(self.root)
        self.assertEqual(records[cache.key('Band', '0')]['release_type'], 'singolo')
        self.assertEqual(records[cache.key('Band', '9')]['release_type'], 'ep')

    def test_release_type_survives_error_and_cached_id(self):
        response = {'release-groups': [dict(group(0), **{'primary-type': 'EP'})]}
        with patch.object(self.client, 'search', return_value=response) as search, \
                patch.object(self.client, 'front', side_effect=[TimeoutError(), self.thumb]):
            first = downloader.fetch(self.client, 'Band', '0', {}, None, False)
            self.assertIsInstance(first.error, TimeoutError)
            self.assertEqual(first.metadata, {'release_type': 'ep'})
            previous = dict(first.metadata, mbid=first.mbid)
            second = downloader.fetch(self.client, 'Band', '0', previous, None, False)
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
        metadata = {}
        self.assertIsNone(musicbrainz.match({'release-groups': [a, b]}, 'Band', '0', metadata))
        self.assertFalse(metadata)
        editions = [dict(group(0), status='Official', **{'release-group': g}) for g in (a, b)]
        musicbrainz.editions({'releases': editions}, 'Band', '0', None, metadata)
        self.assertFalse(metadata)
        musicbrainz.editions({'releases': editions[:1]}, 'Band', '0', None, metadata)
        self.assertEqual(metadata, {'release_type': 'ep'})

    def test_paginated_catalog_resume_rejects_ambiguous_and_other_credits(self):
        queue = [(str(i),'Band',str(i)) for i in range(6)]
        catalog = musicbrainz.Discographies(self.root, queue)
        client = Mock()
        client.search.return_value = {'release-groups': [group(0)]}
        catalog.find(client, 'Band', '0')
        part1 = {'release-groups': [group(1), group(2), group(3, artist=8)], 'release-group-count': 4}
        part2 = {'release-groups': [dict(group(2), id=uid(990))], 'release-group-count': 4,
                 'release-group-offset': 3}
        client.get.side_effect = [json.dumps(part1), TimeoutError(), json.dumps(part2)]
        with self.assertRaises(TimeoutError):
            catalog.find(client, 'Band', '1')
        catalog = musicbrainz.Discographies(self.root, queue)
        self.assertEqual(catalog.find(client, 'Band', '1'), uid(101))
        self.assertIn('offset=3', client.get.call_args.args[0])
        client.search.return_value = {'release-groups': []}
        self.assertIsNone(catalog.find(client, 'Band', '2'))
        self.assertIsNone(catalog.find(client, 'Band', '3'))

    def test_six_503_then_automatic_recovery(self):
        errors = [HTTPError(config.MB, 503, 'busy', {'Retry-After':'4'}, None) for _ in range(6)]
        response = io.BytesIO(json.dumps({'release-groups':[group(1)]}).encode())
        with patch.object(downloader, 'urlopen', side_effect=errors + [response, io.BytesIO(self.image)]):
            covers.sync(self.root, [event(1)], 'all', client=self.client)
        self.assertEqual(self.client.mb.requests, 7)
        self.assertFalse(self.client.mb.paused)
        self.assertEqual(len(list((self.root / 'downloaded').glob('*/*.webp'))), 1)
        self.assertGreaterEqual(max(call.args[0] for call in self.client.cancel.wait.call_args_list), 63)
        self.assertFalse(cache.pauses_in_effect(self.root))

    def test_long_retry_after_continues(self):
        busy = HTTPError(config.MB, 503, 'busy', {'Retry-After':'300'}, None)
        response = io.BytesIO(json.dumps({'release-groups':[group(1)]}).encode())
        with patch.object(downloader, 'urlopen', side_effect=[busy, response, io.BytesIO(self.image)]):
            covers.sync(self.root, [event(1)], 'quick', client=self.client)
        self.assertGreater(self.client.cancel.wait.call_args.args[0], 298)
        self.assertEqual(len(list((self.root / 'downloaded').glob('*/*.webp'))), 1)

    def test_status_read_only_during_download(self):
        (self.root/'cache').mkdir()
        (self.root/'cache/progress.jsonl').write_bytes(
            (json.dumps([cache.key('Band','1'),dict(status='error')])+'\n{"truncated"').encode())
        with patch.object(downloader, 'urlopen') as get:
            covers.sync(self.root, [event(1),event(2)], 'status')
        get.assert_not_called()
        self.assertIn('errori: 1', self.stdout.getvalue())
        self.assertEqual(len(list(self.root.iterdir())), 1)

    def test_resume_only_original_batch(self):
        client = Mock()
        client.lookup.side_effect = [(uid(1), self.thumb), (None,None), KeyboardInterrupt()]
        events = [event(i) for i in range(8)] + [event(9,'Other')]*4
        covers.sync(self.root, events, 'top:5', artist_filter='Band', limit=4, client=client)
        client.reset_mock(side_effect=True)
        client.lookup.return_value = (uid(1), self.thumb)
        covers.sync(self.root, events+[event(8)]*5, 'resume', client=client)
        self.assertEqual([c.args[1] for c in client.lookup.call_args_list], ['2','3'])
        client.reset_mock()
        covers.sync(self.root, events, 'resume', client=client)
        client.lookup.assert_not_called()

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

    def test_commons_licensed_fallback(self):
        hits = {'results':{'bindings':[{'image':{'value':'http://commons.wikimedia.org/wiki/Special:FilePath/Album_cover.jpg'}}]}}
        info = dict(thumburl='https://upload.wikimedia.org/test.jpg', width=300,height=302,
                    extmetadata={'LicenseShortName':dict(value='CC0')})
        meta = {'query':{'pages':[{'imageinfo':[info]}]}}
        with patch.object(self.client,'lookup', return_value=(uid(1),None)), \
                patch.object(self.client.wiki,'get', side_effect=[json.dumps(hits),json.dumps(meta),self.image]) as get:
            covers.sync(self.root, [event(1)], 'quick', client=self.client)
            get.assert_not_called()
            covers.sync(self.root, [event(1)], 'update', client=self.client, commons=True)
            self.assertEqual(get.call_count, 3)
        record = cache.read_records(self.root)[cache.key('Band','1')]
        self.assertEqual(record['source'],'Wikimedia Commons')
        info['extmetadata']['LicenseShortName']['value']='CC BY'
        with patch.object(self.client.wiki,'get',side_effect=[json.dumps(hits),json.dumps(meta)]):
            self.assertEqual(commons.commons_image(self.client.wiki,uid(1)),(None,None))

    def test_cli_separate_download_and_status(self):
        with patch.object(pipeline,'sync_covers') as sync, patch.object(pipeline,'update_dashboard') as build, \
                patch.object(pipeline.webbrowser,'open') as browser:
            pipeline.main(['--covers','top','500','--covers-only','--commons','--limit','12'])
            self.assertEqual(sync.call_args.args[1:],('top:500',None,12,True))
            pipeline.main(['--covers','status'])
            self.assertEqual(sync.call_args.args[1],'status')
            build.assert_not_called()
            browser.assert_not_called()
