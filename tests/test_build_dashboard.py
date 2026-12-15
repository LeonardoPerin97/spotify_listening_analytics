"""Test di regressione CSV/SQLite. Avvio: python -m unittest discover -s tests -v."""
import csv
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from spotify_analytics import build_dashboard as dashboard


class TestLoad(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.rows = [
            ('2024-10-27T01:00:00Z', 30000, 'spotify:track:b', 'B', 'Artista', 'Album'),
            ('2024-10-26T23:30:00+02:00', 29999, 'spotify:track:a', 'A, "titolo"', 'Altro', 'Album'),
            ('2024-10-27T00:00:00Z', 10, 'spotify:track:c', '', 'Artista', ''),
            ('2024-10-27T01:00:00Z', 30000, 'spotify:track:b', 'B', 'Artista', 'Album'),
        ]

    def csvfile(self, rows=None, fields=dashboard.FIELDS, encoding='utf-8-sig'):
        path = self.root / 'input.csv'
        with path.open('w', encoding=encoding, newline='') as f:
            w = csv.writer(f)
            w.writerow(fields)
            w.writerows(self.rows if rows is None else rows)
        return path

    def dbfile(self):
        path = self.root / 'input.sqlite3'
        with sqlite3.connect(path) as db:
            db.execute('CREATE TABLE streaming_history (' + ','.join(k+(' INTEGER' if k=='ms_played' else ' TEXT') for k in dashboard.FIELDS) + ')')
            db.executemany('INSERT INTO streaming_history VALUES (?,?,?,?,?,?)', self.rows)
        return path

    def test_equivalence_and_duplicates(self):
        a = dashboard.load_data(self.csvfile(), 'Europe/Rome')
        b = dashboard.load_data(self.dbfile(), 'Europe/Rome')
        self.assertEqual(a, b)
        self.assertEqual(len(a['events']), 4)
        self.assertEqual(a['totalMs'], 90009)
        self.assertEqual(a['first'], '2024-10-26')
        self.assertEqual([r[1] for r in a['events']], [23, 2, 2, 2])
        self.assertEqual(sum(r[2] > 30000 for r in a['events']), 0)

    def test_session_boundary_across_midnight_and_timezones(self):
        times = ['2024-03-31T23:59:00Z', '2024-04-01T02:31:00+02:00',
                 '2024-04-01T01:03:00.001Z', '2024-04-01T01:03:00.001Z']
        rows = [(stamp, 120000, *self.rows[0][2:]) for stamp in times]
        events = dashboard.load_data(self.csvfile(rows), 'UTC')['events']
        self.assertEqual([r[6] for r in events], [0, 1, 2, 2])
        self.assertEqual([r[0] for r in events], [0, 1, 1, 1])

    def test_columns_and_encoding(self):
        fields = tuple(reversed(dashboard.FIELDS)) + ('unused',)
        path = self.csvfile([tuple(reversed(r))+('ignored',) for r in self.rows], fields, 'utf-8')
        self.assertEqual(dashboard.load_data(path, 'Europe/Rome'), dashboard.load_data(self.dbfile(), 'Europe/Rome'))

    def test_bad_rows(self):
        for column, bad in [(0,'2024-01-01T10:00:00'), (1,0), (1,-5), (1,'30.5'), (2,'spotify:episode:x'), (2,'spotify:track:')]:
            with self.subTest(column=column,bad=bad):
                row = list(self.rows[0]); row[column] = bad
                with self.assertRaises(ValueError):
                    dashboard.load_data(self.csvfile([row]), 'Europe/Rome')

    def test_missing_and_duplicate_headers(self):
        for fields in [dashboard.FIELDS[:-1], dashboard.FIELDS + (dashboard.FIELDS[0],)]:
            with self.assertRaises(ValueError):
                dashboard.load_data(self.csvfile([], fields), 'Europe/Rome')

    def test_empty(self):
        with self.assertRaises(ValueError):
            dashboard.load_data(self.csvfile([]), 'Europe/Rome')

    def test_default_priority(self):
        folder = self.root / 'data' / 'processed'; folder.mkdir(parents=True)
        db = folder / 'streaming_history_musicale.sqlite3'; db.touch()
        with patch.object(dashboard, 'ROOT', self.root):
            self.assertEqual(dashboard.default_input(), db)
            path = folder / 'streaming_history_musicale.csv'; path.touch()
            self.assertEqual(dashboard.default_input(), path)

    def test_safe_json(self):
        s = dashboard.script_json({'title':'</script>&'})
        self.assertNotIn('</script>', s)
        self.assertNotIn('&', s)


if __name__ == '__main__':
    unittest.main()
