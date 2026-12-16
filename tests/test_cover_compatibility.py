"""Verifiche offline sul pacchetto delle copertine e sui dati delle versioni precedenti."""

import base64
import io
import json
import tempfile
import time
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import Mock, patch

from PIL import Image

from spotify_analytics import covers
from spotify_analytics.covers import cache, config, downloader, images, manager

# Nome storico del file, indipendente dall'implementazione attuale di cache.key.
TOKEN = "88f0e26b6aef8305e5875b1896fc2e9960962d387d59ece18bd7036feca1ac18"
ARTIST = "Björk"
TITLE = "Vespertine"


def event(title):
    return "riga", ("2020", 40000, "uri", "brano", ARTIST, title)


class TestCompatibility(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.output = io.StringIO()
        stdout = redirect_stdout(self.output)
        stdout.__enter__()
        self.addCleanup(stdout.__exit__, None, None, None)
        network = patch.object(downloader, "urlopen", side_effect=AssertionError("Richiesta HTTP inattesa"))
        self.http = network.start()
        self.addCleanup(network.stop)

    def test_public_entry_points(self):
        self.assertIs(covers.sync, manager.sync)
        self.assertIs(covers.embedded, images.embedded)

    def test_legacy_webp_without_index_and_artist_alias(self):
        self.assertEqual(cache.key(ARTIST, TITLE), TOKEN)
        path = self.root / "images" / (TOKEN + ".webp")
        path.parent.mkdir()
        Image.new("RGB", (95, 95)).save(path, "WEBP")
        old = path.read_bytes()
        aliases = {ARTIST: "BJÖRK"}
        covers.sync(self.root, [event(TITLE)], "quick", aliases=aliases)
        embedded = covers.embedded(self.root, [(TITLE, "BJÖRK")], aliases)
        self.assertEqual(base64.b64decode(embedded[0]), old)
        self.assertEqual(path.read_bytes(), old)
        self.assertFalse((self.root / "job.json").exists())
        self.http.assert_not_called()

    def test_resume_legacy_job_with_truncated_journal(self):
        second = cache.key(ARTIST, "Debut")
        group = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
        job = {"mode": "top:2", "started": 100, "tokens": [TOKEN, second]}
        path = self.root / "job.json"
        path.write_text(json.dumps(job), encoding="utf-8")
        index = {TOKEN: {"status": "error"}, second: {"status": "error", "mbid": group}}
        (self.root / "covers.json").write_text(json.dumps(index), encoding="utf-8")
        journal = self.root / "progress.jsonl"
        line = json.dumps([TOKEN, {"status": "missing", "tried": 101}])
        journal.write_text(line + '\n["troncata",', encoding="utf-8")
        client = Mock()
        client.lookup.return_value = (group, None)
        covers.sync(self.root, [event(TITLE), event("Debut"), event("Post")], "resume", client=client)
        client.lookup.assert_called_once_with(ARTIST, "Debut", group)
        self.assertEqual(json.loads(path.read_text(encoding="utf-8")), job)
        self.assertEqual(cache.read_records(self.root)[TOKEN]["tried"], 101)
        self.assertFalse(journal.exists())

    def test_status_preserves_saved_pause_and_index(self):
        files = {
            "pauses.json": {"MusicBrainz": time.time() + 180},
            "covers.json": {TOKEN: {"status": "error"}},
        }
        for name, value in files.items():
            (self.root / name).write_text(json.dumps(value), encoding="utf-8")
        before = {p.name: (p.stat().st_mtime_ns, p.read_bytes()) for p in self.root.iterdir()}
        covers.sync(self.root, [event(TITLE)], "status")
        self.assertIn("MusicBrainz", self.output.getvalue())
        self.assertIn("errori: 1", self.output.getvalue())
        self.assertEqual(
            before, {p.name: (p.stat().st_mtime_ns, p.read_bytes()) for p in self.root.iterdir()}
        )
        self.http.assert_not_called()

    def test_thumbnail_uses_central_config_and_keeps_proportions(self):
        source = io.BytesIO()
        Image.new("RGB", (250, 200)).save(source, "PNG")
        with patch.object(config, "THUMB_SIZE", 75):
            data = images.thumbnail(source.getvalue())
        with Image.open(io.BytesIO(data)) as result:
            self.assertEqual(result.format, "WEBP")
            self.assertEqual(result.size, (75, 60))
