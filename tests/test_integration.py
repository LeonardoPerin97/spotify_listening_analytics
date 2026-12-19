"""Verifiche su un progetto temporaneo con processi e file reali."""
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest

from spotify_analytics.build_dashboard import load_data
from spotify_analytics.history_schema import FIELDS, publish

ROOT = Path(__file__).resolve().parents[1]


def event(ms=30000, ts='2024-01-01T22:30:00Z', title='Prova'):
    return dict(zip(FIELDS, (ts, ms, 'spotify:track:demo', title, 'Duo', 'ABC')))


class Integration(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name) / 'progetto con spazi'
        self.root.mkdir()
        shutil.copy(ROOT / 'run_pipeline.py', self.root)
        shutil.copytree(ROOT / 'spotify_analytics', self.root / 'spotify_analytics',
                        ignore=shutil.ignore_patterns('__pycache__'))
        shutil.copytree(ROOT / 'analytics_assets', self.root / 'analytics_assets')
        self.raw = self.root / 'data/raw'
        self.raw.mkdir(parents=True)
        self.audio = self.raw / 'Streaming_History_Audio_0.json'
        self.processed = self.root / 'data/processed'
        self.csv = self.processed / 'streaming_history_musicale.csv'
        self.db = self.csv.with_suffix('.sqlite3')
        self.report = self.root / 'reports/spotify_dashboard.html'
        self.state = self.report.with_name('.pipeline_state.json')
        self.check = self.processed / 'report_verifica.json'

    def execute(self, *args, ok=True):
        result = subprocess.run([sys.executable, self.root / 'run_pipeline.py',
                                 '--no-open', *args], cwd=self.root.parent,
                                capture_output=True, text=True, encoding='utf-8',
                                env=dict(os.environ, PYTHONIOENCODING='utf-8'))
        self.assertEqual(result.returncode == 0, ok, result.stderr)
        return result.stdout

    def snapshot(self):
        return [f.read_bytes() for f in (self.csv, self.db, self.check, self.report, self.state)]

    def test_import_and_reuse(self):
        row = event()
        self.audio.write_text(json.dumps([row, event(-1), dict(row, episode_name='X'),
                                         dict(row, episode_name='X', audiobook_title='Libro')]))
        video = self.raw / 'Streaming_History_Video.json'
        video.write_text(json.dumps([row, dict(row, platform='altra'),
                                     event(60000, '2024-01-01T23:01:00Z', 'Etichetta nuova'),
                                     event(60000, '2024-01-01T23:32:00.001Z')]))
        self.execute()
        diagnostic = json.loads(self.check.read_text(encoding='utf-8'))
        self.assertEqual(diagnostic['sources']['Audio']['by_type_and_duration'],
                         dict(music_positive=1, music_negative=1, audiobook_positive=1, podcast_positive=1))
        self.assertEqual(diagnostic['output']['identical_export_rows_extra_retained'], 1)
        self.assertEqual(diagnostic['output']['exact_duplicates_removed']['Video'], 1)
        self.assertTrue(diagnostic['reconciled'])
        data = load_data(self.csv, 'Europe/Rome')
        self.assertEqual(data, load_data(self.db, 'Europe/Rome'))
        self.assertEqual(data['sessionCounts'], {15: 3, 30: 3, 60: 1})
        self.assertEqual(len(data['events']), 4)
        self.assertEqual(data['last'], '2024-01-02')
        self.assertEqual(load_data(self.db, 'UTC')['last'], '2024-01-01')
        before = self.snapshot()
        self.assertIn('Dashboard aggiornata', self.execute())
        self.assertEqual(before, self.snapshot())

    def test_manual_covers_invalidate_only_the_report(self):
        from PIL import Image
        from spotify_analytics.covers.cache import key, checkpoint

        self.audio.write_text(json.dumps([event()]))
        folder = self.root / 'data/covers'
        album = folder / 'local/Duo/ABC.png'
        track = folder / 'local_tracks/Duo/Prova.jpg'
        cache = folder / 'downloaded/Duo/ABC.webp'
        checkpoint(folder, {key('Duo','ABC'): dict(status='found', artist='Duo', album='ABC',
                                                    path=cache.relative_to(folder).as_posix())})
        for path in (album, track, cache):
            path.parent.mkdir(parents=True)
        Image.new('RGB', (12, 12), 'red').save(cache)
        old = cache.read_bytes()

        def run():
            self.execute()
            script = self.report.read_text(encoding="utf-8").split("const DATA = ", 1)[1]
            return json.JSONDecoder().raw_decode(script)[0]

        before = run()
        stamp = self.csv.stat().st_mtime_ns
        Image.new('RGB', (12, 12), 'blue').save(album)
        blue = run()
        self.assertNotEqual(before['covers'], blue['covers'])
        self.assertIn('Dashboard aggiornata', self.execute())
        Image.new('RGB', (12, 12), 'yellow').save(album)
        os.utime(album, (10, 10))
        yellow = run()
        self.assertNotEqual(blue['covers'], yellow['covers'])
        rules = folder / 'track_albums.csv'
        rules.write_text('Artista;Brano;Album\nDuo;Prova;ABC\n', encoding='utf-8-sig')
        self.assertEqual(run()['trackCoverAlbums'], {'0': 0})
        Image.new('RGB', (15, 15), 'green').save(track)
        override = run()
        self.assertIn('0', override['trackCovers'])
        self.assertEqual(override['covers'], yellow['covers'])
        self.assertEqual(override['events'], before['events'])
        photo = folder / 'local_artists/Duo.jpg'
        photo.parent.mkdir()
        Image.new('RGB', (12, 12), 'red').save(photo)
        portrait = run()
        self.assertEqual(portrait['covers'], override['covers'])
        self.assertIn('0', portrait['artistPhotos'])
        Image.new('RGB', (12, 12), 'green').save(photo)
        self.assertNotEqual(run()['artistPhotos'], portrait['artistPhotos'])
        for path in (album, track, rules, photo):
            path.unlink()
        self.assertEqual(run(), before)
        self.assertEqual(cache.read_bytes(), old)
        self.assertEqual(self.csv.stat().st_mtime_ns, stamp)

    def test_release_catalog_is_tracked_and_safe(self):
        self.audio.write_text(json.dumps([event()]))
        self.execute()
        folder = self.root / 'data/covers'
        folder.mkdir(parents=True, exist_ok=True)
        catalog = folder / 'release_types.json'
        catalog.write_text('[{"artista":"Duo","titolo":"ABC","formato":"album"}]')
        self.assertIn('Generazione da', self.execute())
        self.assertIn('Dashboard aggiornata', self.execute())
        original = self.snapshot()
        catalog.write_text('[{')
        self.execute(ok=False)
        self.assertEqual(original, self.snapshot())
        catalog.unlink()
        self.assertIn('Generazione da', self.execute())

    def test_sqlite_snapshot_refreshes_report_offline(self):
        self.audio.write_text(json.dumps([event()]))
        self.execute()
        path = self.root / 'data/covers/cache/catalog.sqlite3'
        path.parent.mkdir(parents=True, exist_ok=True)
        with sqlite3.connect(path) as db:
            db.execute("CREATE TABLE metadata (snapshot, sha256, groups_count)")
            db.execute("INSERT INTO metadata VALUES ('v1', 'aaa', 0)")
            db.execute("CREATE TABLE release_groups (artist, title, kind, mbid)")
        db.close()
        self.assertIn('Generazione da', self.execute())
        self.assertIn('Dashboard aggiornata', self.execute())
        with sqlite3.connect(path) as db:
            db.execute("UPDATE metadata SET sha256='bbb'")
        db.close()
        self.assertIn('Generazione da', self.execute())
        path.unlink()
        self.assertIn('Generazione da', self.execute())

    def test_cached_format_alone_refreshes_report(self):
        from spotify_analytics.covers.cache import key, checkpoint
        self.audio.write_text(json.dumps([event()]))
        self.execute()
        folder = self.root / 'data/covers'
        row = dict(artist='Duo', album='ABC', status='missing', tried=1)
        records = {key('Duo', 'ABC'): row}
        checkpoint(folder, records)
        self.assertIn('Dashboard aggiornata', self.execute())
        row['release_type'] = 'ep'
        checkpoint(folder, records)
        self.assertIn('Generazione da', self.execute())
        row['tried'] = 2
        checkpoint(folder, records)
        self.assertIn('Dashboard aggiornata', self.execute())

    def test_no_state_and_backdated_input(self):
        self.audio.write_text(json.dumps([event()]))
        self.execute()
        self.state.unlink()
        self.csv.write_bytes(b'copia esterna')
        self.audio.write_text(json.dumps([event(90000)]))
        os.utime(self.audio, (10, 10))
        self.execute(self.raw)
        saved = list(self.processed.glob('precedenti_*/*.csv'))
        self.assertEqual(saved[0].read_bytes(), b'copia esterna')
        self.assertEqual(load_data(self.csv, 'UTC')['totalMs'], 90000)

    def test_failed_import_and_restart(self):
        self.audio.write_text(json.dumps([event()]))
        self.execute()
        before = self.snapshot()
        for record in [event(0), dict(event(), spotify_track_uri='spotify:track:   ')]:
            self.audio.write_text(json.dumps([record]))
            self.execute(ok=False)
            self.assertEqual(before, self.snapshot())
        self.audio.write_text(json.dumps([event(12345)]))
        self.execute('--timezone', 'Fuso/Inesistente', ok=False)
        self.assertEqual(before, self.snapshot())
        self.execute()
        self.assertEqual(load_data(self.csv, 'UTC')['totalMs'], 12345)

    def test_markers_and_latest_name(self):
        (self.root / 'analytics_assets/notes.js').write_text('/* script non numerato */')
        rows = [event(), event(ts='2024-01-02T00:00:00Z', title='/* APP */')]
        rows[1].update(master_metadata_album_artist_name='/* DATA */',
                       master_metadata_album_album_name='/* PLOTLY */')
        third = dict(event(title='<!-- CSS --></script>'), spotify_track_uri='spotify:track:2',
                     master_metadata_album_artist_name=' ', master_metadata_album_album_name='')
        self.audio.write_text(json.dumps([*rows, third]))
        self.execute()
        html = self.report.read_text(encoding='utf-8')
        data = json.loads(html.split('<script>const DATA = ')[1].split(';</script>')[0])
        self.assertEqual(data['tracks'][0][1:], ['/* APP */', '/* DATA */'])
        self.assertEqual(data['albums'][-1][0], '/* PLOTLY */')
        self.assertEqual(data['tracks'][1][1], '<!-- CSS --></script>')
        self.assertEqual(html.count('/* APP */'), 1)
        self.assertIn('function renderOverview(', html)
        self.assertNotIn('/* script non numerato */', html)
        output = json.loads(self.check.read_text())['output']
        self.assertEqual(output['empty_strings'][FIELDS[5]], 1)
        self.assertEqual(output['whitespace_only'][FIELDS[4]], 1)

    def test_restore_if_replace_fails(self):
        target = self.root / 'primo'
        target.write_text('valido')
        self.audio.write_text('temporaneo')
        with self.assertRaises(FileNotFoundError):
            publish({self.audio: target, self.csv: self.db})
        self.assertEqual(target.read_text(), 'valido')

    def test_bad_sqlite(self):
        path = self.root / 'schema.sqlite3'
        with sqlite3.connect(path) as db:
            db.execute('CREATE TABLE streaming_history (ts TEXT)')
        with self.assertRaises((ValueError, sqlite3.Error)):
            load_data(path, 'UTC')

    def test_editions_credits_cache_and_audio_only(self):
        other = 'spotify:track:other'
        def play(n, ms, uri):
            return dict(event(ms, f'2024-01-01T12:{n:02}:00Z'), spotify_track_uri=uri,
                        reason_end='trackdone', skipped=False)
        main = 'spotify:track:demo'
        self.audio.write_text(json.dumps([play(0, 60000, main), play(2, 60000, main),
                                          play(4, 70000, other), play(4, 70000, other),
                                          dict(play(6, 70000, other), skipped=True)]))
        video = self.raw / 'Streaming_History_Video_0.json'
        video.write_text(json.dumps([play(8, 70000, other)]))
        self.assertIn('crediti mancanti: 2', self.execute())
        durations = json.loads((self.processed / 'durate_brani.json').read_text())
        self.assertEqual(durations['ms'], {main: 60000})
        credits = self.processed / 'crediti_brani.json'
        credits.write_text(json.dumps({main: ['A', 'B'], other: ['B', 'A']}))
        self.assertIn('2 · Brani distinti: 1', self.execute())
        self.assertIn('Dashboard aggiornata', self.execute())
        audit = self.report.with_name('identita_brani.csv')
        audit.unlink()
        self.execute()
        self.assertTrue(audit.is_file())
        previous = self.snapshot()
        credits.write_text('[]')
        self.execute(ok=False)
        self.assertEqual(previous, self.snapshot())
        credits.unlink()
        self.assertIn('2 · Brani distinti: 2', self.execute())

    def test_artist_profiles_and_refresh(self):
        one = dict(event(), master_metadata_album_artist_name='Band')
        two = dict(event(ts='2024-01-02T22:30:00Z'), master_metadata_album_artist_name='band',
                   spotify_track_uri='spotify:track:second')
        self.audio.write_text(json.dumps([one, two]))
        self.processed.mkdir()
        (self.processed / 'crediti_brani.json').write_text(json.dumps({
            'spotify:track:demo': ['Band', 'Guest'], 'spotify:track:second': ['band', 'Guest']}))
        def sizes():
            html = self.report.read_text(encoding='utf-8')
            d = json.loads(html.split('<script>const DATA = ')[1].split(';</script>')[0])
            return (d['artists'], len(d['albums']), len(d['tracks']), len(d['events']))
        self.execute()
        separate = (['Band', 'band'], 2, 2, 2)
        self.assertEqual(sizes(), separate)
        csv_before = self.csv.read_bytes()
        profiles = self.processed / 'profili_artisti.json'
        profiles.write_text(json.dumps({'spotify:artist:' + 'A'*22: dict(nome='band', varianti=['Band'])}))
        self.execute()
        self.assertEqual(sizes(), (['band'], 1, 1, 2))
        self.assertEqual(csv_before, self.csv.read_bytes())
        audit = self.report.with_name('identita_artisti.csv')
        self.assertIn('Stesso profilo Spotify', audit.read_text(encoding='utf-8-sig'))
        audit.unlink()
        self.execute()
        self.assertTrue(audit.is_file())
        previous = self.snapshot()
        profiles.write_text('[]')
        self.execute(ok=False)
        self.assertEqual(previous, self.snapshot())
        profiles.unlink()
        self.execute()
        self.assertEqual(sizes(), separate)
