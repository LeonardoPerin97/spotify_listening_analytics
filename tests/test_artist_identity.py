"""Verifiche delle varianti dei nomi e delle prove di identità."""
import json
from pathlib import Path
import tempfile
import unittest

from spotify_analytics.artist_identity import PROFILES, resolve, write_audit

A = 'spotify:artist:' + 'A' * 22
B = 'spotify:artist:' + 'B' * 22


class ArtistIdentityTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.audit = []

    def aliases(self, rows, profiles=None):
        if profiles is not None:
            (self.root / PROFILES).write_text(json.dumps(profiles), encoding='utf-8')
        return resolve(rows, self.root, self.audit)

    def test_confirmed_without_shared_track(self):
        got = self.aliases([('Band', 'a'), ('band', 'b'), ('Band', 'c')],
                           {A: dict(nome='band', varianti=['Band', 'band'])})
        self.assertEqual(got, {'Band': 'band'})
        self.assertEqual([r[2:4] for r in self.audit], [[2, 3], [1, 3]])
        self.assertTrue(all(r[-1] == 'Stesso profilo Spotify' for r in self.audit))

    def test_different_ids_override_a_shared_track_and_block_chains(self):
        profiles = {A: dict(nome='Band', varianti=[]), B: dict(nome='BAND', varianti=[])}
        rows = [('Band', 'a'), ('band', 'a'), ('band', 'b'), ('BAND', 'b')]
        self.assertEqual(self.aliases(rows, profiles), {})
        self.assertTrue(all('Conflitto' in r[-1] for r in self.audit))

    def test_no_profile_shared_uri_only(self):
        rows = [('Alfa', 'a'), ('ALFA', 'a'), ('ALFA', 'b'), ('álfa', 'a'),
                ('Al-fa', 'a'), ('al fa', 'a'), ('alfa', 'c')]
        self.assertEqual(self.aliases(rows), {'Alfa': 'ALFA'})
        self.assertEqual(len(self.audit), 3)
        self.assertEqual(self.audit[-1][-1], 'Evidenza insufficiente')

    def test_unverified_spelling_does_not_inherit_same_case_insensitive_name(self):
        p = {A: dict(nome='band', varianti=['Band'])}
        self.assertEqual(self.aliases([('Band', 'a'), ('BAND', 'b')], p), {'Band': 'band'})
        self.assertEqual(self.aliases([('Band', 'a'), ('BAND', 'a')]),
                         {'Band': 'band', 'BAND': 'band'})

    def test_conflicting_or_malformed_file(self):
        for bad in [{A: dict(nome='a', varianti=['à'])}, {'wrong': {}},
                    {A: dict(nome='a', varianti=['A']), B: dict(nome='A', varianti=[])}]:
            with self.assertRaises(ValueError):
                self.aliases([('a', '1')], bad)

    def test_csv_protection(self):
        self.aliases([('=a', '1'), ('=A', '1')])
        target = self.root / 'x.csv'
        write_audit(target, self.audit)
        self.assertIn("'=a", target.read_text(encoding='utf-8-sig'))
