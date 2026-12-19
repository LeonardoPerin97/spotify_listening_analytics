"""Copertine: test senza inviare dati a servizi esterni."""
import io
import json
import tempfile
import time
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import Mock, patch
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

from PIL import Image

from spotify_analytics import covers
from spotify_analytics.covers import (
    cache,
    config,
    downloader,
    images,
    musicbrainz,
)

MBID = '12345678-1234-1234-1234-123456789abc'


def group(artist, album, mbid=MBID):
    return {'id': mbid, 'title': album, 'artist-credit': [{'name': artist}]}


def event(artist, album):
    return 'Riga', ('2024-01-01', 60000, 'uri:da-non-trasmettere', 'Brano', artist, album)


class TestAlbumCovers(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.events = [event('A', 'Uno'), event('A', 'Uno'), event('B', 'Uno')]
        self.client = Mock()
        data = io.BytesIO()
        Image.new('RGB', (250, 250)).save(data, format='JPEG')
        self.img = data.getvalue()
        self.thumb = images.thumbnail(self.img)
        self.client.lookup.return_value = (MBID, self.thumb)

    def sync(self, mode='all', **kwargs):
        with redirect_stdout(io.StringIO()):
            covers.sync(self.root, self.events, mode, client=self.client, **kwargs)

    def test_exact_names_only(self):
        payload = {'release-groups': [group('A', 'Uno')]}
        self.assertEqual(musicbrainz.matching_groups(payload, 'a', 'UNO'), {MBID: None})
        self.assertFalse(musicbrainz.matching_groups(payload, 'B', 'Uno'))
        self.assertFalse(musicbrainz.matching_groups(payload, 'A', 'Uno Deluxe'))
        payload['release-groups'].append(group('A', 'Uno', MBID.replace('a', 'd')))
        self.assertEqual(len(musicbrainz.matching_groups(payload, 'A', 'Uno')), 2)

    def test_http_sequence(self):
        response = json.dumps({'release-groups': [group('A', 'Uno')]}).encode()
        with patch.object(downloader, 'urlopen', side_effect=[io.BytesIO(response), io.BytesIO(self.img)]) as send:
            uid, raw = downloader.Client().lookup('A', 'Uno')
        self.assertEqual(uid, MBID)
        self.assertEqual(raw, self.thumb)
        queries = [call.args[0].full_url for call in send.call_args_list]
        self.assertEqual(parse_qs(urlsplit(queries[0]).query)['query'], ['artist:"A" AND releasegroup:"Uno"'])
        self.assertEqual(queries[1], config.CAA + MBID + '/front-250')
        with Image.open(io.BytesIO(raw)) as thumb:
            self.assertEqual(thumb.size, (128, 128))

    def test_artist_spelling_preserves_covers(self):
        self.events = [event('Band', 'Uno')]
        self.sync()
        self.client.reset_mock()
        self.events.append(event('band', 'Uno'))
        aliases = {'Band': 'band'}
        self.sync('quick', aliases=aliases, artist_filter='Band')
        self.client.lookup.assert_not_called()
        self.assertEqual(set(covers.embedded(self.root, [('Uno', 'band')], aliases)), {0})
        self.assertEqual(covers.embedded(self.root, [('Uno', 'BAND')], aliases), {})

    def test_offline_cache_reordered(self):
        self.sync()
        self.assertEqual(self.client.lookup.call_count, 2)
        self.client.reset_mock()
        self.sync('update')
        self.client.lookup.assert_not_called()
        albums = [('Uno', 'C'), ('Uno', 'A'), ('Uno', 'B')]
        self.assertEqual(set(covers.embedded(self.root, albums)), {1, 2})
        next((self.root / 'downloaded').glob('*/*.webp')).write_bytes(b'corrotto')
        self.sync()
        self.assertEqual(self.client.lookup.call_count, 1)
        self.assertEqual(set(covers.embedded(self.root, albums)), {1, 2})

    def test_missing_and_retry(self):
        self.client.lookup.return_value = None, None
        self.sync(artist_filter='A')
        self.sync(artist_filter='A')
        self.client.lookup.assert_called_once_with('A', 'Uno')
        self.assertIn('Nessuna corrispondenza univoca su MusicBrainz', (self.root / 'missing_covers.csv').read_text())
        self.sync('update', artist_filter='a')
        self.assertEqual(self.client.lookup.call_count, 2)

    def test_interrupt_and_resume(self):
        self.client.lookup.side_effect = [(MBID, self.thumb), KeyboardInterrupt()]
        self.sync()
        self.client.reset_mock(side_effect=True)
        self.sync()
        self.client.lookup.assert_called_once_with('B', 'Uno')

    def test_quick_limit_and_priority(self):
        self.events += [event('C', str(i)) for i in range(60)]
        self.sync('quick', limit=1)
        self.client.lookup.assert_called_once_with('A', 'Uno')
        self.sync('quick')
        self.assertEqual(self.client.lookup.call_count, 50)
        self.sync('all')
        self.assertEqual(self.client.lookup.call_count, 62)

    def test_404_and_invalid_image(self):
        client = downloader.Client()
        url = config.CAA + MBID + '/front-250'
        with patch.object(downloader, 'urlopen', side_effect=HTTPError(url, 404, 'missing', {}, None)):
            self.assertIsNone(client.get(url))
        with self.assertRaises(ValueError):
            images.thumbnail(b'Not an image')
        self.client.lookup.side_effect = OSError('offline')
        self.sync()
        self.assertEqual(covers.embedded(self.root, [('Uno', 'A')]), {})
        self.assertIn('Da riprovare', (self.root / 'missing_covers.csv').read_text())

    def test_rate_limit(self):
        client = downloader.Client()
        with patch.object(time, 'monotonic', return_value=2.0), \
                patch.object(client.cancel, 'wait', return_value=False) as sleep:
            client.mb.next_request = 0
            for _ in range(2):
                with patch.object(downloader, 'urlopen', return_value=io.BytesIO(b'')):
                    client.get(config.MB)
            self.assertGreaterEqual(sleep.call_args.args[0], 1.2)

    def test_release_when_group_unavailable(self):
        group_id = MBID.replace('a', 'd')
        edition = dict(group('Duo', 'Uno'), status='Official', **{'release-group': {'id': group_id}})
        for has_group in (True, False):
            results = [dict(group('Duo', 'Uno'), id=group_id)] if has_group else []
            client = downloader.Client()
            with patch.object(client, 'search', side_effect=[
                {'release-groups': results}, {'releases': [edition]}
            ]), patch.object(client, 'get', side_effect=([None] if has_group else []) + [self.img]) as get:
                uid, raw = client.lookup('Duo', 'Uno')
                self.assertEqual((uid, raw), (group_id, self.thumb))
                self.assertEqual(get.call_args.args[0], config.CAA_RELEASE + MBID + '/front-250')

    def test_editions_preserve_different_groups(self):
        releases = [dict(group('Duo', 'Uno'), status='Official', **{'release-group': {'id': uid}})
                    for uid in (MBID, MBID.replace('a', 'd'))]
        formats, ids = musicbrainz.official_editions({'releases': releases}, 'Duo', 'Uno')
        self.assertEqual(len(formats), 2)
        self.assertEqual(len(ids), 2)

    def test_503_defers_without_repeating_the_request(self):
        client = downloader.Client()
        url = config.CAA + MBID + '/front-250'
        err = HTTPError(url, 503, 'unavailable', {}, None)
        with patch.object(downloader, 'urlopen', side_effect=err) as send:
            with redirect_stdout(io.StringIO()), self.assertRaises(HTTPError) as raised:
                client.get(url)
            self.assertEqual(send.call_count, 1)
            self.assertEqual(raised.exception.service, 'Cover Art Archive')
            self.assertGreater(client.caa.resume_at, time.time())
            self.assertEqual(client.mb.resume_at, 0)

    def test_retry_expired_miss(self):
        token = cache.key('A', 'Uno')
        cache.checkpoint(self.root, {token: dict(status="missing", version=config.SEARCH_VERSION,
                                               tried=time.time()-config.MISSING_TTL-10)})
        self.sync(artist_filter='A')
        self.client.lookup.assert_called_once_with('A', 'Uno')

    def test_quick_with_local_images(self):
        self.events = [event('A', f'{i:02}') for i in range(62)]
        records = {}
        for i in range(50):
            token = cache.key('A', f'{i:02}')
            path = f'downloaded/A/{i:02}.webp'
            cache.atomic(self.root / path, self.thumb)
            records[token] = dict(artist='A', album=f'{i:02}', status='found', path=path)
        records[token].update(status='error', reason='503')
        cache.checkpoint(self.root, records)
        with redirect_stdout(io.StringIO()) as out:
            covers.sync(self.root, self.events, 'quick', client=self.client)
        self.client.lookup.assert_not_called()
        self.assertIn('Top 50: 50/50', out.getvalue())
        self.assertIn('intero storico): 50/62', out.getvalue())
        record = json.loads((self.root / 'cache/covers.json').read_text())[token]
        self.assertEqual(record['status'], 'found')
        self.assertNotIn('reason', record)
        self.assertEqual(record['path'], path)

    def test_musicbrainz_slowdown_and_recovery(self):
        client = downloader.Client()
        err = HTTPError(config.MB, 503, 'unavailable', {}, None)
        replies = [err, io.BytesIO(b'ok'), io.BytesIO(b'ok')]
        with patch.object(client.cancel, 'wait', return_value=False), \
                patch.object(downloader, 'urlopen', side_effect=replies), redirect_stdout(io.StringIO()):
            with self.assertRaises(HTTPError):
                client.get(config.MB)
            slower = client.mb.interval
            self.assertGreater(slower, 1.2)
            client.get(config.CAA)
            self.assertEqual(client.mb.interval, slower)
            client.get(config.MB_RELEASE)
            self.assertLess(client.mb.interval, slower)
            self.assertGreaterEqual(client.mb.interval, 1.2)

    def test_retry_after_seconds_and_http_date(self):
        with patch.object(time, 'time', return_value=0):
            self.assertEqual(downloader.retry_seconds({'Retry-After': '20'}), 20)
            self.assertEqual(downloader.retry_seconds({'Retry-After': 'Thu, 01 Jan 1970 00:01:00 GMT'}), 60)
            self.assertEqual(downloader.retry_seconds({'Retry-After': 'unknown'}), 0)

    def test_long_pause_survives_restart(self):
        err = HTTPError(config.MB, 429, 'busy', {'Retry-After': '7200'}, None)
        with patch.object(downloader, 'urlopen', side_effect=err) as send, redirect_stdout(io.StringIO()):
            covers.sync(self.root, self.events, 'quick', api=True)
            covers.sync(self.root, self.events, 'quick', api=True)
            self.assertEqual(send.call_count, 1)
        data = json.loads((self.root / 'cache/pauses.json').read_text())
        self.assertGreater(data['MusicBrainz'], time.time() + 7180)

    def test_two_temporary_errors_then_recovers(self):
        client = downloader.Client()
        client.cancel.wait = Mock(return_value=False)
        events = [event('Band', str(i)) for i in range(8)]
        errors = [HTTPError(config.MB, 503, 'busy', {}, None) for _ in range(2)]
        calls = []
        def server(request, **kwargs):
            url = request.full_url
            if url.startswith(config.CAA):
                return io.BytesIO(self.img)
            query = parse_qs(urlsplit(url).query)['query'][0]
            title = query.split('releasegroup:"')[1][:-1]
            calls.append(title)
            if errors:
                raise errors.pop()
            return io.BytesIO(json.dumps({'release-groups': [group('Band', title)]}).encode())
        with patch.object(downloader, 'urlopen', side_effect=server), redirect_stdout(io.StringIO()):
            covers.sync(self.root, events, 'quick', client=client, api=True)
        self.assertEqual(len(calls), 10)
        self.assertEqual(len(set(calls[:8])), 8)
        self.assertEqual(len(list((self.root / 'downloaded').glob('*/*.webp'))), 8)
        self.assertFalse(client.mb.paused)

    def test_persistent_failure_is_bounded(self):
        client = downloader.Client()
        client.cancel.wait = Mock(return_value=False)
        events = [event('Band', str(i)) for i in range(40)]
        with patch.object(downloader, 'urlopen', side_effect=TimeoutError()) as send, redirect_stdout(io.StringIO()):
            covers.sync(self.root, events, 'all', client=client, api=True)
            self.assertEqual(send.call_count, config.MAX_ERRORS)
        self.assertTrue(client.mb.paused)
        self.assertTrue((self.root / 'missing_covers.csv').is_file())

    def test_artwork_retry_reuses_album_id(self):
        client = downloader.Client()
        client.cancel.wait = Mock(return_value=False)
        replies = [io.BytesIO(json.dumps({'release-groups': [group('A', 'Uno')]}).encode()),
                   HTTPError(config.CAA, 503, 'busy', {}, None), io.BytesIO(self.img)]
        with patch.object(downloader, 'urlopen', side_effect=replies) as send, redirect_stdout(io.StringIO()):
            covers.sync(self.root, self.events[:1], 'quick', client=client, api=True)
        self.assertEqual(sum(call.args[0].full_url.startswith(config.MB)
                             for call in send.call_args_list), 1)
        self.assertEqual(len(list((self.root / 'downloaded').glob('*/*.webp'))), 1)

    def test_quick_skips_recent_misses_update_forces_search(self):
        self.client.lookup.return_value = None, None
        self.sync('quick')
        self.sync('quick')
        self.assertEqual(self.client.lookup.call_count, 2)
        self.sync('update')
        self.assertEqual(self.client.lookup.call_count, 4)
        with patch.object(time, 'time', return_value=time.time() + 8*86400):
            self.sync('quick')
        self.assertEqual(self.client.lookup.call_count, 6)

    def test_limit_does_not_get_stuck_on_first_error(self):
        self.client.lookup.side_effect = TimeoutError()
        self.sync('all', limit=1)
        self.sync('all', limit=1)
        self.assertEqual([r.args[0] for r in self.client.lookup.call_args_list], ['A', 'B'])

    def test_parallel_services_never_overlap_with_themselves(self):
        from threading import Event, Lock
        client = downloader.Client()
        client.cancel.wait = Mock(return_value=False)
        art_started, second_mb = Event(), Event()
        mb_guard, caa_guard = Lock(), Lock()
        counter = []
        def server(request, **kwargs):
            url = request.full_url
            if url.startswith(config.CAA):
                self.assertTrue(caa_guard.acquire(blocking=False))
                try:
                    art_started.set()
                    self.assertTrue(second_mb.wait(2))
                    return io.BytesIO(self.img)
                finally:
                    caa_guard.release()
            self.assertTrue(mb_guard.acquire(blocking=False))
            try:
                counter.append(1)
                if len(counter) == 2:
                    self.assertTrue(art_started.wait(2))
                    second_mb.set()
                artist = parse_qs(urlsplit(url).query)['query'][0].split('"')[1]
                return io.BytesIO(json.dumps({'release-groups': [group(artist, 'Uno')]}).encode())
            finally:
                mb_guard.release()
        with patch.object(downloader, 'urlopen', side_effect=server), redirect_stdout(io.StringIO()):
            covers.sync(self.root, self.events, 'quick', client=client, api=True)
        self.assertTrue(art_started.is_set() and second_mb.is_set())
