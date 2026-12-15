"""Regole di confronto, tracciabilità delle edizioni e riuso delle stime."""
import csv
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from spotify_analytics import build_dashboard
from spotify_analytics.history_schema import FIELDS, digest
from spotify_analytics.track_identity import (CREDITS, DURATIONS, read_evidence, split_durations,
                            stable_duration, title_key, version, write_durations, write_audit)


class IdentityTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        mock = patch.object(build_dashboard, 'ROOT', root)
        mock.start()
        self.addCleanup(mock.stop)
        self.folder = root / 'data/processed'
        self.folder.mkdir(parents=True)
        self.csv = self.folder / 'example.csv'
        self.a, self.b, self.c = ('spotify:track:' + c for c in 'abc')
        self.rows = [
            ['2023-02-01T10:00:00Z', 30000, self.a, 'Vecchio', 'Prima', 'EP'],
            ['2023-02-01T10:03:00Z', 30001, self.b, 'Titolo', 'A', 'Album'],
            ['2023-02-01T10:06:00Z', 1, self.a, 'Titolo', 'A', 'Singolo'],
        ]

    def load(self, credits=None):
        with self.csv.open('w', encoding='utf-8', newline='') as f:
            writer = csv.writer(f)
            writer.writerow(FIELDS)
            writer.writerows(self.rows)
        if credits is not None:
            (self.folder / CREDITS).write_text(json.dumps(credits), encoding='utf-8')
        self.audit = []
        return build_dashboard.load_data(self.csv, 'UTC', self.audit)

    def test_latest_names_merge_regardless_of_credit_order(self):
        data = self.load({self.a: ['A', 'B'], self.b: ['B', 'A', 'B']})
        self.assertEqual(data['tracks'], [[self.a, 'Titolo', 'A']])
        self.assertEqual(data['trackUris'], {0: [self.a, self.b]})
        self.assertEqual([r[7] for r in data['events']], [0, 1, 0])
        self.assertEqual([r[3] for r in data['events']], [0, 0, 0])
        self.assertEqual([r[4] for r in data['events']], [0, 1, 1])
        self.assertEqual([r[5] for r in data['events']], [0, 1, 2])
        self.assertEqual(data['totalMs'], 60002)
        self.assertEqual(sum(r[2] > 30000 for r in data['events']), 1)
        self.assertEqual([r[5] for r in self.audit], [2, 1])
        self.assertEqual(data['sessionCounts'][30], 1)

    def test_no_credits_and_different_guests(self):
        self.assertEqual(self.load()['identity']['missing'], 2)
        self.assertEqual(len(self.load({self.a: ['A']})['tracks']), 2)
        data = self.load({self.a: ['A', 'X'], self.b: ['A', 'Y']})
        self.assertEqual(data['trackDetails'], {0: 'con X', 1: 'con Y'})
        self.assertEqual(len(data['tracks']), 2)
        with self.assertRaises(ValueError):
            self.load({self.a: ['A', '']})

    def test_distinct_versions_and_exact_album_artist(self):
        for col, value in [(3, 'Titolo - Live'), (3, 'Titolo (Acoustic)'), (4, 'a'), (4, 'Altra'), (5, 'Disco (Live)')]:
            with self.subTest(field=col, value=value):
                old = self.rows[1][col]
                self.rows[1][col] = value
                self.assertEqual(len(self.load({self.a: ['A'], self.b: ['A']})['tracks']), 2)
                self.rows[1][col] = old

    def test_typography_is_ignored_and_display_uses_top_edition(self):
        for other in ['TITOLO', 'Tìtolo', "Ti’ to-lo!", 'Ti(To)lo', 'Ti. TO_LO', 'Ti\u0300tolo']:
            self.rows[1][3] = other
            data = self.load({self.a: ['A'], self.b: ['A']})
            self.assertEqual(data['tracks'], [[self.a, 'Titolo', 'A']])
            self.assertEqual(self.audit[1][3], other)
            self.assertEqual(self.audit[1][-1], 'Titolo')
        self.rows[0][2] = self.b
        self.assertEqual(self.load()['tracks'][0][1], self.rows[1][3])

    def test_title_matching_preserves_guests_and_meaning(self):
        self.assertEqual(title_key("L’Èco (Parte 2)"), title_key("l'eco - Parte 2"))
        self.assertNotEqual(title_key('Parte 1'), title_key('Parte 2'))
        self.assertNotEqual(title_key('A+B'), title_key('AB'))
        self.rows[1][3] = 'TITÓLO!'
        self.assertEqual(len(self.load({self.a: ['A'], self.b: ['A', 'B']})['tracks']), 2)
        self.assertEqual(len(self.load({self.a: ['A'], self.b: ['a']})['tracks']), 2)
        self.assertEqual(len(self.load({self.a: ['A']})['tracks']), 2)
        self.rows[1][3], self.rows[2][3] = '...', '?!'
        self.assertEqual(len(self.load({self.a: ['A'], self.b: ['A']})['tracks']), 2)

    def test_version_markers(self):
        self.assertEqual(version('Live Forever', 'B-Sides & Remixes'), ())
        self.assertEqual(version('Song', 'Live at Wembley'), ('live',))
        self.assertEqual(version('Song', 'Unplugged'), ('acustica',))
        self.assertEqual(version('Song', 'Song (X Remix)'), ('remix',))

    def test_reliable_audio_only(self):
        for observations in [[], [180000], [29999, 29999], [40000, 40251],
                             [61000, 61000, 66000, 66000]]:
            self.assertIsNone(stable_duration(observations))
        self.assertEqual(stable_duration([40000, 40250, 90000]), 40125)
        self.assertEqual(stable_duration([30000, 30000]), 30000)
        self.assertEqual(stable_duration([40000, 40200, 40400]), 40300)

    def test_strict_boundary_and_no_chaining(self):
        self.assertEqual(split_durations([1, 2, 3], {1: 50000, 2: 53000}), [[1, 2, 3]])
        self.assertEqual(split_durations([1, 2, 3], {1: 50000, 2: 53001}), [[1], [2], [3]])
        self.assertEqual(split_durations([1, 2, 3, 4], {1: 50000, 2: 52000, 3: 54000}),
                         [[1, 2], [3], [4]])

    def test_stale_estimates_and_csv(self):
        self.load({self.a: ['A'], self.b: ['A']})
        samples = {self.a: [60000]*2, self.b: [65000]*2}
        write_durations(self.folder / DURATIONS, samples, {'example.csv': digest(self.csv)})
        self.assertEqual(len(self.load()['tracks']), 2)
        self.rows[1][1] = 100
        self.assertEqual(len(self.load()['tracks']), 1)
        self.assertIsNone(read_evidence(self.csv, self.folder)[1])
        self.audit[0][3] = ' =test'
        path = self.folder / 'audit.csv'
        write_audit(path, self.audit)
        with path.open(encoding='utf-8-sig') as f:
            rows = list(csv.reader(f, delimiter=';'))
        self.assertEqual(len(rows), 3)
        self.assertEqual(rows[1][3], "' =test")
