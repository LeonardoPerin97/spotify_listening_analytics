"""L'album di riferimento è un attributo di presentazione del gruppo di URI."""
import json
import tempfile
import unittest
from copy import deepcopy
from pathlib import Path

from spotify_analytics.covers import cache
from spotify_analytics.covers.album_choice import CATALOG, read_catalog, reference_albums


def sample(size=7, single_size=1, title="Disco", single_plays=9):
    data = dict(tracks=[["u1" if single_plays > 1 else "u2", "Luce", "Duo"]],
                albums=[["Luce", "Duo"], [title, "Duo"]],
                trackUris={0: ["u1", "u2"]}, events=[])
    for i in range(single_plays):
        data["events"].append([i, 1, 2000, 0, 0, 0, 0, 0])
    data["events"].append([400, 2, 3000, 0, 0, 1, 0, 1])
    for album, count in enumerate([single_size, size]):
        for i in range(count - 1):
            t = len(data["tracks"])
            data["tracks"].append([str(t), f"Altro {i}", "Duo"])
            data["events"].append([401, 3, 10, t, 0, album, 1])
    return data


class AlbumChoice(unittest.TestCase):
    def test_thresholds_distinct_tracks_and_immutability(self):
        for size in (1, 6, 7, 9):
            data = sample(size, 3)
            data["events"].extend(data["events"][-1:] * 20)
            before = deepcopy(data)
            self.assertEqual(reference_albums(data, {}, {}), {0: 1} if size >= 7 else {})
            self.assertEqual(before, data)
        self.assertEqual(reference_albums(sample(7, 4), {}, {}), {})
        self.assertEqual(reference_albums(sample(single_plays=1), {}, {}), {0: 1})
        self.assertEqual(reference_albums(sample(), {}, {0: 0}), {})
        data = sample()
        data["trackUris"].clear()
        self.assertEqual(reference_albums(data, {}, {}), {})

    def test_only_same_artist_and_probable_single(self):
        data = sample()
        data["albums"][0][0] = "LÚ-C’E"
        self.assertEqual(reference_albums(data, {}, {}), {0: 1})
        data["albums"][0][0] = "Altra uscita"
        self.assertEqual(reference_albums(data, {}, {}), {})
        data["albums"][0][0] = "Luce"
        data["albums"][1][1] = "Altro artista"
        self.assertEqual(reference_albums(data, {}, {}), {})

    def test_special_releases_and_versions(self):
        for title in ("The Best Of", "I grandi successi (Greatest Hits)", "Luce EP", "Vol. 1 (Deluxe)",
                      "Live at Dawn", "Luce - Remix", "Disco (20th Anniversary Edition)", "Disco OST"):
            with self.subTest(title=title):
                self.assertEqual(reference_albums(sample(title=title), {}, {}), {})
        for tag in (" (Live)", " - Acoustic", " - Remix"):
            data = sample()
            data["tracks"][0][1] = data["albums"][0][0] = "Luce" + tag
            self.assertEqual(reference_albums(data, {}, {}), {})

    def test_verified_album_exclusions_and_ambiguity(self):
        data = sample(6)
        catalog = {("Duo", "disco"): ("album", set())}
        self.assertEqual(reference_albums(data, catalog, {}), {0: 1})
        self.assertEqual(reference_albums(sample(), {("Duo", "disco"): ("album", {"luce"})}, {}), {})
        data = sample()
        data["albums"].append(["Altro", "Duo"])
        data["events"] += [r[:5]+[2]+r[6:] for r in data["events"] if r[5] == 1]
        self.assertEqual(reference_albums(data, {}, {}), {})
        self.assertEqual(reference_albums(data, catalog, {}), {0: 1})
        self.assertEqual(reference_albums(data, {**catalog, ("Duo", "altro"): ("album", set())}, {}), {})
        for name in ("Disco (Deluxe Edition)", "Duo Best Of"):
            data["albums"][2][0] = name
            self.assertEqual(reference_albums(data, {}, {}), {0: 1})
        data["albums"][2][0] = "Disco (Deluxe)"
        data["events"].extend([[402, 0, 500, 0, 0, 2, 1, 0]] * 12)
        self.assertEqual(reference_albums(data, {}, {}), {0: 1})

    def test_album_before_ep_before_single(self):
        ep = {("Duo", "disco"): ("ep", set())}
        data = sample(5)
        self.assertEqual(reference_albums(data, {}, {}), {})  # Nessun EP dedotto dal numero di tracce.
        self.assertEqual(reference_albums(data, ep, {}), {0: 1})
        self.assertEqual(reference_albums(sample(5, single_plays=1), ep, {}), {0: 1})
        self.assertEqual(reference_albums(data, ep, {0: 0}), {})
        data["albums"].append(["Altro", "Duo"])
        data["events"].append([500, 3, 10, 0, 0, 2, 0, 1])
        for kind, expected in (("ep", {}), ("album", {0: 2}), ("raccolta", {0: 1})):
            catalog = {**ep, ("Duo", "altro"): (kind, set())}
            self.assertEqual(reference_albums(data, catalog, {}), expected)
        # Anche un EP prevalente senza singolo può avere un album di riferimento.
        data = sample(7, title="Album")
        data["albums"][0][0] = "Disco"
        self.assertEqual(reference_albums(data, ep, {}), {0: 1})
        self.assertEqual(reference_albums(data, {**ep, ("Duo", "album"): ("album", set())}, {}), {0: 1})
        self.assertEqual(reference_albums(data, {**ep, ("Duo", "album"): ("ep", set())}, {}), {})

    def test_cached_types_and_local_overrides(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            rows = [
                ("Disco", "ep"), ("Luce EP", "ep"), ("Disco (Deluxe)", "album"),
                ("Best Of", "album"), ("Altro", []), ("Live at Home", "ep")
            ]
            cache.checkpoint(folder, {cache.key("Alias", name):
                             dict(artist="Alias", album=name, release_type=kind, status="missing")
                             for name, kind in rows})
            aliases = {"Alias": "Duo"}
            catalog = read_catalog(folder, aliases)
            self.assertEqual(reference_albums(sample(4), catalog, {}), {0: 1})
            self.assertEqual(catalog["Duo", "luce ep"][0], "ep")
            self.assertEqual(catalog["Duo", "disco (deluxe)"][0], "deluxe")
            self.assertNotIn(("Duo", "altro"), catalog)
            for name in ("best of", "live at home"):
                self.assertEqual(catalog["Duo", name][0], "incerto")
            override = dict(artista="Duo", titolo="Disco", formato="incerto")
            (folder / CATALOG).write_text(json.dumps([override]), encoding="utf-8")
            self.assertEqual(reference_albums(sample(), read_catalog(folder, aliases), {}), {})

    def test_catalog_is_optional_and_validated(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            self.assertEqual(read_catalog(folder, {}), {})
            item = dict(artista="Alias", titolo="Disco", formato="album", escludi_brani=["Lúce"])
            path = folder / CATALOG
            path.write_text(json.dumps([item]), encoding="utf-8")
            self.assertEqual(read_catalog(folder, {"Alias":"Duo"}), {("Duo","disco"): ("album",{"luce"})})
            for bad in (None, [item, item], [dict(item, formato="unknown")], [dict(item, escludi_brani="song")]):
                path.write_text(json.dumps(bad), encoding="utf-8")
                with self.assertRaises(ValueError):
                    read_catalog(folder, {})
