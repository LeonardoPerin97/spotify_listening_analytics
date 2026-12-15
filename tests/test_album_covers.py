"""Copertine: test senza inviare dati a servizi esterni."""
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

from spotify_analytics import album_covers as covers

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
        self.thumb = covers.thumbnail(self.img)
        self.client.lookup.return_value = (MBID, self.thumb)

    def sync(self, mode='all', **kwargs):
        with redirect_stdout(io.StringIO()):
            covers.sync(self.root, self.events, mode, client=self.client, **kwargs)

    def test_exact_names_only(self):
        payload = {'release-groups': [group('A', 'Uno')]}
        self.assertEqual(covers.match(payload, 'a', 'UNO'), MBID)
        self.assertIsNone(covers.match(payload, 'B', 'Uno'))
        self.assertIsNone(covers.match(payload, 'A', 'Uno Deluxe'))
        payload['release-groups'].append(group('A', 'Uno', MBID.replace('a', 'd')))
        self.assertIsNone(covers.match(payload, 'A', 'Uno'))

    def test_http_sequence(self):
        response = json.dumps({'release-groups': [group('A', 'Uno')]}).encode()
        with patch.object(covers, 'urlopen', side_effect=[io.BytesIO(response), io.BytesIO(self.img)]) as send:
            uid, raw = covers.Client().lookup('A', 'Uno')
        self.assertEqual(uid, MBID)
        self.assertEqual(raw, self.thumb)
        queries = [call.args[0].full_url for call in send.call_args_list]
        self.assertEqual(parse_qs(urlsplit(queries[0]).query)['query'], ['artist:"A" AND releasegroup:"Uno"'])
        self.assertEqual(queries[1], covers.CAA + MBID + '/front-250')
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
        next((self.root / 'images').glob('*.webp')).write_bytes(b'corrotto')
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
        client = covers.Client()
        url = covers.CAA + MBID + '/front-250'
        with patch.object(covers, 'urlopen', side_effect=HTTPError(url, 404, 'missing', {}, None)):
            self.assertIsNone(client.get(url))
        with self.assertRaises(ValueError):
            covers.thumbnail(b'Not an image')
        self.client.lookup.side_effect = OSError('offline')
        self.sync()
        self.assertEqual(covers.embedded(self.root, [('Uno', 'A')]), {})
        self.assertIn('Da riprovare', (self.root / 'missing_covers.csv').read_text())

    def test_rate_limit(self):
        with patch.object(covers.time, 'monotonic', return_value=2.0), \
                patch.object(covers.time, 'sleep') as sleep:
            client = covers.Client()
            for _ in range(2):
                with patch.object(covers, 'urlopen', return_value=io.BytesIO(b'')):
                    client.get(covers.MB)
            self.assertGreaterEqual(sleep.call_args.args[0], 1)

    def test_release_when_group_unavailable(self):
        group_id = MBID.replace('a', 'd')
        edition = dict(group('Duo', 'Uno'), status='Official', **{'release-group': {'id': group_id}})
        for has_group in (True, False):
            results = [dict(group('Duo', 'Uno'), id=group_id)] if has_group else []
            client = covers.Client()
            with patch.object(client, 'search', side_effect=[
                {'release-groups': results}, {'releases': [edition]}
            ]), patch.object(client, 'get', side_effect=([None] if has_group else []) + [self.img]) as get:
                uid, raw = client.lookup('Duo', 'Uno')
                self.assertEqual((uid, raw), (group_id, self.thumb))
                self.assertEqual(get.call_args.args[0], covers.CAA_RELEASE + MBID + '/front-250')

    def test_no_guess_between_different_groups(self):
        releases = [dict(group('Duo', 'Uno'), status='Official', **{'release-group': {'id': uid}})
                    for uid in (MBID, MBID.replace('a', 'd'))]
        self.assertEqual(covers.editions({'releases': releases}, 'Duo', 'Uno', None), (None, []))

    def test_503_retries_and_correct_service(self):
        client = covers.Client()
        url = covers.CAA + MBID + '/front-250'
        err = HTTPError(url, 503, 'unavailable', {}, None)
        with patch.object(covers.time, 'sleep') as sleep, patch.object(covers, 'urlopen', side_effect=err) as send:
            with redirect_stdout(io.StringIO()), self.assertRaises(HTTPError) as raised:
                client.get(url)
            self.assertEqual(send.call_count, 3)
            self.assertEqual([x.args[0] for x in sleep.call_args_list], [5, 15])
            self.assertEqual(raised.exception.service, 'Cover Art Archive')

    def test_retry_legacy_miss(self):
        token = covers.key('A', 'Uno')
        (self.root / 'covers.json').write_text(json.dumps({token: {'status': 'missing'}}))
        self.sync(artist_filter='A')
        self.client.lookup.assert_called_once_with('A', 'Uno')

    def test_quick_with_local_images(self):
        self.events = [event('A', f'{i:02}') for i in range(62)]
        for i in range(50):
            token = covers.key('A', f'{i:02}')
            covers.atomic(self.root / 'images' / (token + '.webp'), self.thumb)
        index = self.root / 'covers.json'
        index.write_text(json.dumps({token: {'status': 'error', 'reason': '503'}}))
        with redirect_stdout(io.StringIO()) as out:
            covers.sync(self.root, self.events, 'quick', client=self.client)
        self.client.lookup.assert_not_called()
        self.assertIn('Top 50: 50/50', out.getvalue())
        self.assertIn('intero storico): 50/62', out.getvalue())
        record = json.loads(index.read_text())[token]
        self.assertEqual(record['status'], 'found')
        self.assertNotIn('reason', record)

    def test_musicbrainz_slowdown_and_recovery(self):
        client = covers.Client()
        err = HTTPError(covers.MB, 503, 'unavailable', {}, None)
        replies = [err, io.BytesIO(b'ok'), io.BytesIO(b'ok'), io.BytesIO(b'ok')]
        with patch.object(covers.time, 'sleep'), patch.object(covers, 'urlopen', side_effect=replies), redirect_stdout(io.StringIO()):
            client.get(covers.MB)
            slower = client.mb_interval
            self.assertGreater(slower, 1.2)
            client.get(covers.CAA)
            self.assertEqual(client.mb_interval, slower)
            client.get(covers.MB_RELEASE)
            self.assertLess(client.mb_interval, slower)
            self.assertGreaterEqual(client.mb_interval, 1.2)

    def test_retry_after_on_final_attempt(self):
        client = covers.Client()
        errors = [HTTPError(covers.MB, 503, 'unavailable', {'Retry-After': '20'}, None)
                  for _ in range(3)]
        with patch.object(covers.time, 'sleep') as sleep, patch.object(covers, 'urlopen', side_effect=errors):
            with redirect_stdout(io.StringIO()), self.assertRaises(HTTPError) as raised:
                client.get(covers.MB)
            self.assertTrue(raised.exception.defer)
            self.assertEqual(sum(call.args[0] == 20 for call in sleep.call_args_list), 2)
