"""Verifica in locale il recupero del lotto quando MusicBrainz non è disponibile."""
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

from spotify_analytics import covers, pipeline
from spotify_analytics.covers import (
    cache,
    config,
    downloader,
    images,
)


def gid(n):
    return '11111111-2222-3333-4444-' + str(n).zfill(12)


def record(artist, album):
    return 'row', ('2022', 45000, 'uri:private', 'private track', artist, album)


def binding(artist, album, n=1):
    values = dict(credit=artist, title=album, gid=gid(n), performer='test-artista')
    return {k: {'value':v} for k,v in values.items()}


def response(*rows):
    return io.BytesIO(json.dumps(dict(results=dict(bindings=list(rows)))).encode())


class TestWikidata(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        img = io.BytesIO()
        Image.new('RGB',(140,140)).save(img, 'JPEG')
        self.img = img.getvalue()
        self.client = downloader.Client()
        self.client.cancel.wait = Mock(return_value=False)
        self.out = io.StringIO()
        ctx = redirect_stdout(self.out)
        ctx.__enter__()
        self.addCleanup(ctx.__exit__, None,None,None)

    def test_batch_during_musicbrainz_pause(self):
        rows = [record(a,b) for a,b in [('A','One'),('B','Two'),('B','Three')]]
        self.client.mb.paused = True
        self.client.mb.resume_at = time.time() + 120
        urls = []
        def send(req, **kwargs):
            urls.append(req.full_url)
            if req.full_url.startswith(config.WIKIDATA):
                return response(binding('a','One'),binding('B','TWO',2),binding('B','Three',3))
            self.assertTrue(req.full_url.startswith(config.CAA))
            return io.BytesIO(self.img)
        with patch.object(downloader,'urlopen',side_effect=send):
            covers.sync(self.root, rows, 'top:500', client=self.client, wikidata=True)
        self.assertEqual(self.client.mb.requests,0)
        self.assertEqual(self.client.caa.requests,3)
        self.assertEqual(self.client.wiki.requests,1)
        self.assertEqual(len(list((self.root/'images').glob('*.webp'))),3)
        self.assertIn('MusicBrainz', cache.pauses_in_effect(self.root))
        query = parse_qs(urlsplit(urls[0]).query)['query'][0]
        self.assertIn('wdt:P436', query)
        self.assertNotIn('private', query)
        self.assertNotIn('Three', query)

    def test_resume_previous_queue_and_return_to_primary(self):
        rows = [record('A','One'),record('B','Two'),record('C','Three')]
        with patch.object(downloader,'urlopen',side_effect=HTTPError(config.MB,503,'busy',{'Retry-After':'7200'},None)):
            covers.sync(self.root,rows,'top:2',client=self.client)
        before = (self.root/'job.json').read_bytes()
        client = downloader.Client(cache.pauses_in_effect(self.root))
        client.cancel.wait = Mock(return_value=False)
        with patch.object(downloader,'urlopen',side_effect=[response(binding('A','One')),io.BytesIO(self.img)]):
            covers.sync(self.root,rows,'resume',client=client,wikidata=True)
        self.assertEqual((self.root/'job.json').read_bytes(),before)
        self.assertEqual(client.mb.requests,0)
        self.assertEqual(cache.read_records(self.root)[cache.key('B','Two')]['status'],'deferred')
        main = Mock()
        main.lookup.return_value = (gid(2),images.thumbnail(self.img))
        covers.sync(self.root,rows,'resume',client=main)
        main.lookup.assert_called_once_with('B','Two')

    def test_ambiguity_and_cached_negative(self):
        ambiguous = response(binding('A','One'),binding('A','One',2))
        with patch.object(downloader,'urlopen',return_value=ambiguous) as get:
            for _ in range(2):
                covers.sync(self.root,[record('A','One')],'all',client=self.client,wikidata=True)
        self.assertEqual(get.call_count,1)
        self.assertEqual(cache.read_records(self.root)[cache.key('A','One')]['status'],'deferred')

    def test_known_id_404_no_implicit_musicbrainz(self):
        data = {cache.key('A','One'): dict(status='error',mbid=gid(1))}
        (self.root/'covers.json').write_text(json.dumps(data))
        with patch.object(downloader,'urlopen',side_effect=HTTPError(config.CAA,404,'missing',{},None)) as get:
            covers.sync(self.root,[record('A','One')],'retry',client=self.client,wikidata=True)
        get.assert_called_once()
        self.assertTrue(get.call_args.args[0].full_url.startswith(config.CAA))
        self.assertIn('rinviate', self.out.getvalue().lower())

    def test_diagnostics_and_no_false_eta(self):
        errors = [HTTPError(config.MB,503,'busy',{'X-RateLimit-Zone':'search'},None) for _ in range(3)]
        errors.append(HTTPError(config.MB,403,'denied',{},None))
        with patch.object(downloader,'urlopen',side_effect=errors):
            covers.sync(self.root,[record('A',str(i)) for i in range(5)],'all',client=self.client)
        self.assertIn('zona search',self.out.getvalue())
        self.assertIn('resume --wikidata',self.out.getvalue())
        self.assertNotIn('tempo stimato per il passaggio',self.out.getvalue())

    def test_cli_wikidata_resume(self):
        with patch.object(pipeline,'sync_covers') as sync:
            pipeline.main(['--covers','resume','--wikidata','--covers-only'])
            self.assertEqual(sync.call_args.args[1],'resume')
            self.assertTrue(sync.call_args.kwargs['wikidata'])
