"""Priorità delle immagini personali e gestione degli abbinamenti incerti."""
import base64
import csv
import tempfile
import unittest
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from unittest.mock import patch

from PIL import Image

from spotify_analytics.covers import cache, config, images, personal, paths


class PersonalCovers(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.album = self.root / "local/Band/Title.png"
        self.track = self.root / "local_tracks/Band/Song.png"
        self.rules = self.root / "track_albums.csv"
        self.data = dict(tracks=[["spotify:track:abc", "Song", "Band"]],
                         albums=[["Other", "Band"], ["Title", "Band"], ["Title", "Else"]])
        self.messages = StringIO()
        log = redirect_stdout(self.messages)
        log.__enter__()
        self.addCleanup(log.__exit__, None, None, None)

    def image(self, path, color):
        path.parent.mkdir(parents=True, exist_ok=True)
        Image.new("RGB", (22, 38), color).save(path)
        return base64.b64encode(images.thumbnail(path.read_bytes())).decode("ascii")

    def test_invalid_or_duplicate_album_uses_download(self):
        cached = self.root / "downloaded/Band/Title.webp"
        cache.checkpoint(self.root, {cache.key("Band", "Title"): dict(
            artist="Band", album="Title", status="found", path="downloaded/Band/Title.webp")})
        self.image(cached, "blue")
        old = {1: base64.b64encode(cached.read_bytes()).decode("ascii")}
        self.image(self.album, "red")
        with patch.object(config, "MAX_LOCAL_BYTES", 5):
            self.assertEqual(images.embedded(self.root, self.data["albums"]), old)
        self.image(self.album.with_suffix(".jpg"), "green")
        self.assertEqual(images.embedded(self.root, self.data["albums"]), old)
        self.album.with_suffix(".jpg").unlink()
        self.album.write_bytes(b"corrupt")
        self.assertEqual(images.embedded(self.root, self.data["albums"]), old)

    def test_readable_names_and_aliases_on_windows(self):
        title = "Phanerozoic II: Mesozoic | Cenozoic"
        alias = {"Ocean/Collective": "The Ocean"}
        picture = self.image(self.root / "local/Ocean - Collective/Phanerozoic II - Mesozoic - Cenozoic.jpg", "red")
        self.assertEqual(images.embedded(self.root, [(title, "The Ocean")], alias), {0: picture})
        photo = self.image(self.root / "local_artists/Ocean - Collective.jpg", "yellow")
        self.assertEqual(images.artist_photos(self.root, ["The Ocean"], alias), {0: photo})
        self.assertEqual(paths.readable("Jurassic | Cretaceous"), "Jurassic - Cretaceous")
        self.assertEqual(paths.readable("CON"), "_CON")
        self.assertEqual(paths.readable("Fontaines D.C."), "Fontaines D.C")

    def test_grouped_song_with_sanitized_title(self):
        data = dict(tracks=[["spotify:track:abc", "Jurassic | Cretaceous", "The Ocean"],
                            ["spotify:track:live", "Jurassic | Cretaceous (Live)", "The Ocean"]],
                    trackUris={0: ["spotify:track:abc", "spotify:track:alt"]}, albums=[])
        picture = self.image(self.root / "local_tracks/The Ocean/Jurassic - Cretaceous.jpg", "pink")
        self.assertEqual(images.track_artwork(self.root, data, {}, {}), ({0: picture}, {}))
        self.assertEqual(list(personal.dependencies(self.root))[0].parent.name, "The Ocean")

    def test_identical_titles_get_specific_names(self):
        rows = self.data["tracks"] + [["spotify:track:xyz", "Song", "Band"]]
        self.data["tracks"] = rows
        self.image(self.track, "blue")
        self.assertEqual(images.track_artwork(self.root, self.data, {}, {}), ({}, {}))
        name = personal.ImageNames(rows, {}).relative(1)
        self.assertIn(name, self.messages.getvalue())
        self.assertTrue(name.startswith("Band/Song ["))
        self.assertEqual(name, personal.ImageNames(rows[::-1], {}).relative(0))
        by_title = self.image(self.root / "local_tracks" / (name + ".png"), "pink")
        self.assertEqual(images.track_artwork(self.root, self.data, {}, {}), ({1: by_title}, {}))

    def test_collisions_and_missing_csv(self):
        albums = [("A/B", "Band"), ("A:B", "Band"), ("A - B", "Band"), ("X | Y", "Duo")]
        self.image(self.root / "local/Band/A - B.png", "blue")
        self.assertEqual(images.embedded(self.root, albums), {})
        names = personal.ImageNames(albums, {})
        paths_by_album = {(a, t): "local/" + names.relative(i) + ".webp" for i, (t, a) in enumerate(albums)}
        self.assertEqual(len(set(paths_by_album.values())), 4)
        counts = {pair: 1 for pair in paths_by_album}
        entries = [(cache.key(a,t), a, t) for a,t in counts]
        cache.export_missing(self.root, entries, counts, {}, set(), paths_by_album)
        with (self.root / "missing_covers.csv").open(encoding="utf-8-sig") as file:
            rows = list(csv.DictReader(file))
        self.assertEqual(rows[-1]["Percorso personale"], "local/Duo/X - Y.webp")
        for i, row in enumerate(rows):
            self.image(self.root / row["Percorso personale"], (i * 40, 0, 0))
        self.assertEqual(set(images.embedded(self.root, albums)), set(range(4)))

    def test_no_files_outside_artist_folders(self):
        self.image(self.root / "local_tracks/abc.png", "blue")
        self.image(self.root / "local/Title.png", "blue")
        self.assertEqual(list(personal.dependencies(self.root)), [])
        self.assertIn("local_tracks/Artista/Titolo.png", self.messages.getvalue())
        self.assertEqual(images.track_artwork(self.root, self.data, {}, {}), ({}, {}))
        self.assertEqual(images.embedded(self.root, self.data["albums"]), {})

    def test_artist_photo_by_alias_ambiguity_and_bad_file(self):
        path = self.root / "local_artists/Duo.jpg"
        photo = self.image(path, "green")
        self.assertEqual(images.artist_photos(self.root, ["Band"], {"Duo": "Band"}), {0: photo})
        self.assertEqual(images.artist_photos(self.root, ["duo", "DUO"], {}), {})
        self.image(path.with_suffix(".png"), "red")
        self.assertEqual(images.artist_photos(self.root, ["Duo"], {}), {})
        path.with_suffix(".png").unlink()
        path.write_bytes(b"bad")
        self.assertEqual(images.artist_photos(self.root, ["Duo"], {}), {})

    def test_album_selection_and_conflicts(self):
        for text, expected in [
            ("band;SONG;Title", {0: 1}),
            ("Band;Song;Title\nBand;Song;Other", {}),
            ("Band;Song;Unknown", {}),
            ("Else;Song;Title", {}),
            ("Band;Song", {}),
        ]:
            self.rules.write_text("Artista;Brano;Album\n"+text, encoding="utf-8-sig")
            self.assertEqual(images.track_artwork(self.root, self.data, {}, {0:"a", 1:"b", 2:"c"}), ({}, expected))
            # Il sottotitolo scelto resta disponibile anche senza la miniatura.
            self.assertEqual(images.track_artwork(self.root, self.data, {}, {}), ({}, expected))
