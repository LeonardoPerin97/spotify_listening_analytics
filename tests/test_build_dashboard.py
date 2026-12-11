"""Test di regressione CSV/SQLite. Avvio: python -m unittest discover -s tests -v."""
import csv
import json
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from types import ModuleType
from unittest.mock import patch
import build_dashboard as dashboard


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
        self.assertEqual(sum(r[2]>=30000 for r in a['events']), 2)

    def test_session_boundary_across_midnight_and_timezones(self):
        times = ['2024-03-31T23:59:00Z', '2024-04-01T02:31:00+02:00',
                 '2024-04-01T01:03:00.001Z', '2024-04-01T01:03:00.001Z']
        rows = [(stamp, 120000, *self.rows[0][2:]) for stamp in times]
        events = dashboard.load_data(self.csvfile(rows), 'UTC')['events']
        self.assertEqual([r[6] for r in events], [0, 0, 1, 1])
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


class TestJavascriptModules(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.assets = self.root / 'analytics_assets'
        self.modules = self.assets / 'js'
        (self.modules / 'pages').mkdir(parents=True)
        (self.modules / 'core.js').write_text('const first = 1;\n', encoding='utf-8')
        (self.modules / 'pages/main.js').write_text('const second = first + 1;\n', encoding='utf-8')
        self.write_manifest(['core.js', 'pages/main.js'])
        (self.assets / 'dashboard.css').write_text('body { color: green }', encoding='utf-8')
        (self.assets / 'dashboard.html').write_text(
            '<style><!-- CSS --></style><script>/* PLOTLY */</script>'
            '<script>/* DATA */</script><script>/* APP */</script>', encoding='utf-8')
        self.output = self.root / 'reports/dashboard.html'
        offline = ModuleType('plotly.offline')
        offline.get_plotlyjs = lambda: 'const plotlyTest = true;'
        self.addCleanup(patch.stopall)
        patch.object(dashboard, 'ROOT', self.root).start()
        patch.dict(sys.modules, {'plotly':ModuleType('plotly'), 'plotly.offline':offline}).start()

    def write_manifest(self, names):
        (self.modules / 'modules.json').write_text(json.dumps(names), encoding='utf-8')

    def test_manifest_controls_module_order(self):
        self.write_manifest(['pages/main.js', 'core.js'])
        self.assertEqual(dashboard.javascript_files(self.assets),
                         [self.modules / 'pages/main.js', self.modules / 'core.js'])

    def test_report_contains_ordered_inline_modules(self):
        dashboard.build_report({'title':'</script>&', 'events':[]}, self.output)
        report = self.output.read_text(encoding='utf-8')
        self.assertIn('const first = 1;\n\nconst second = first + 1;\n', report)
        self.assertIn('body { color: green }', report)
        self.assertIn('const plotlyTest = true;', report)
        self.assertIn('const DATA = ', report)
        self.assertNotIn('<script src=', report)
        self.assertNotIn('"</script>&"', report)

    def test_invalid_module_manifest(self):
        for names in [[], {}, 'core.js', [1], ['../outside.js'], ['/absolute.js'], ['core.css']]:
            with self.subTest(names=names):
                self.write_manifest(names)
                with self.assertRaises(ValueError):
                    dashboard.javascript_files(self.assets)

    def test_duplicate_modules_include_equivalent_paths(self):
        for names in [['core.js', 'core.js'], ['core.js', './core.js']]:
            with self.subTest(names=names):
                self.write_manifest(names)
                with self.assertRaisesRegex(ValueError, 'duplicati'):
                    dashboard.javascript_files(self.assets)

    def test_missing_module_preserves_report(self):
        self.output.parent.mkdir()
        self.output.write_text('report precedente', encoding='utf-8')
        (self.modules / 'core.js').unlink()
        with self.assertRaisesRegex(FileNotFoundError, 'Modulo JavaScript mancante'):
            dashboard.build_report({}, self.output)
        self.assertEqual(self.output.read_text(encoding='utf-8'), 'report precedente')


if __name__ == '__main__':
    unittest.main()
