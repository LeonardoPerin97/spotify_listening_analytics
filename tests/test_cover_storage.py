"""Verifica di cache, indice e miniature locali. Nessuna richiesta HTTP."""
from __future__ import annotations

import io
import json
import tempfile
import time
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import Mock, patch

from PIL import Image

from spotify_analytics import covers, pipeline
from spotify_analytics.covers import cache, maintenance, paths


class CoverStorage(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.cache = self.root / "cache"
        self.token = cache.key("Opeth", "Damnation")
        self.download = self.root / "downloaded/Opeth/Damnation.webp"
        self.raw = self.image("red")
        output = redirect_stdout(io.StringIO())
        output.__enter__()
        self.addCleanup(output.__exit__, None, None, None)

    @staticmethod
    def image(color):
        data = io.BytesIO()
        Image.new("RGB", (10, 10), color).save(data, "WEBP")
        return data.getvalue()

    def write(self, name, data):
        path = self.root / name
        cache.atomic(path, json.dumps(data).encode())
        return path

    def snapshot(self):
        return {p: (p.stat().st_mtime_ns, p.read_bytes()) for p in self.root.rglob("*") if p.is_file()}

    def test_checkpoint_pretty_json_and_repeat(self):
        cache.atomic(self.download, self.raw)
        job = {"mode":"all","started":10,"tokens":[self.token]}
        cache.write_map(self.cache / "job.json", job)
        cache.write_map(self.cache / "pauses.json", {"MusicBrainz":time.time() + 300})
        cache.append_result(self.root, self.token, dict(artist="Opeth", album="Damnation",
                            status="found", source="Cover Art Archive", path="downloaded/Opeth/Damnation.webp"))
        cache.append_result(self.root, "pending", {"status":"error","tried":23})
        with pipeline.cover_lock(self.root):
            maintenance.prepare(self.root)
        self.assertEqual(self.download.read_bytes(), self.raw)
        self.assertEqual(cache.read_map(self.cache / "job.json"), job)
        self.assertIn("MusicBrainz", cache.pauses_in_effect(self.root))
        records = cache.read_records(self.root)
        self.assertEqual(records[self.token]["source"], "Cover Art Archive")
        self.assertEqual(records[self.token]["path"], "downloaded/Opeth/Damnation.webp")
        self.assertEqual(records["pending"]["tried"], 23)
        self.assertFalse((self.cache / "progress.jsonl").exists())
        for path in self.cache.rglob("*.json"):
            text = path.read_text(encoding="utf-8")
            self.assertEqual(text, json.dumps(json.loads(text), ensure_ascii=False, indent=2) + "\n")
        before = self.snapshot()
        maintenance.prepare(self.root)
        self.assertEqual(before, self.snapshot())

    def test_only_expired_catalogs_removed(self):
        for group, days, name in (("discographies",31,"A"), ("wikidata",8,"B"),
                                  ("discographies",8,"C"), ("wikidata",8,"D")):
            self.write(f"cache/{group}/{name}.json", dict(
                artist=name, updated=time.time()-86400*days, albums={"song":"id"} if name=="D" else {}))
        unknown = self.write("cache/discographies/note.json", {"artist":"A","updated":1,"albums":{}})
        manual = self.root / "local/Opeth/Damnation.jpg"
        cache.atomic(manual, b"user")
        cache.atomic(self.download, self.raw)
        maintenance.prepare(self.root)
        self.assertFalse((self.cache / "discographies/A.json").exists())
        self.assertFalse((self.cache / "wikidata/B.json").exists())
        self.assertTrue((self.cache / "discographies/C.json").is_file())
        self.assertTrue((self.cache / "wikidata/D.json").is_file())
        with patch.object(maintenance.time, "time", return_value=time.time()+86400*31):
            maintenance.prepare(self.root)
        self.assertFalse((self.cache / "discographies/C.json").exists())
        self.assertFalse((self.cache / "wikidata/D.json").exists())
        self.assertTrue(unknown.exists())
        self.assertEqual(manual.read_bytes(), b"user")
        self.assertEqual(self.download.read_bytes(), self.raw)

    def test_unindexed_image_is_not_overwritten(self):
        cache.atomic(self.download, b"other")
        client = Mock()
        client.lookup.return_value = (None, self.raw)
        rows = [("row", ("2024", 500, "uri", "song", "Opeth", "Damnation"))]
        covers.sync(self.root, rows, "all", client=client)
        self.assertEqual(self.download.read_bytes(), b"other")
        self.assertEqual(paths.available(self.root)[self.token].read_bytes(), self.raw)
        self.assertEqual(len(list(self.download.parent.glob("*.webp"))), 2)

    def test_cross_platform_names_and_index(self):
        titles = ["Album","ALBUM","CON","../x:y?", "A/B", "A:B", "🎵"*250, "Phanerozoic II: Mesozoic | Cenozoic"]
        rows = [("row", ("2024", 500, "uri", "song", "Band", title)) for title in titles]
        client = Mock()
        client.lookup.side_effect = lambda artist, title: (None, self.image((titles.index(title)*30, 0, 0)))
        covers.sync(self.root, rows, "all", client=client)
        index = cache.read_records(self.root)
        self.assertEqual(len(index), len(titles))
        outputs = paths.available(self.root)
        self.assertEqual(outputs[cache.key("Band", titles[-1])].name, "Phanerozoic II - Mesozoic - Cenozoic.webp")
        self.assertEqual(len({p.name.casefold() for p in outputs.values()}), len(titles))
        for i, title in enumerate(titles):
            file = outputs[cache.key("Band",title)]
            self.assertEqual(file.parent, self.root / "downloaded/Band")
            self.assertFalse(paths.ILLEGAL.search(file.name))
            self.assertFalse(paths.RESERVED.match(file.name))
            self.assertLess(len(file.name.encode("utf-16-le")), 160)
            self.assertEqual(file.read_bytes(), self.image((i*30,0,0)))
        covers.sync(self.root, rows, "all", client=client)
        self.assertEqual(client.lookup.call_count, len(titles))

    def test_no_traversal_from_index_or_metadata(self):
        cache.atomic(self.root / "outside.webp", self.raw)
        self.write("cache/covers.json", {self.token: {"path": "downloaded/../outside.webp"}})
        self.assertEqual(covers.embedded(self.root, [("Damnation","Opeth")]), {})
        names = paths.CatalogNames(self.root, "discographies")
        self.assertNotEqual(names.path("Band").name.casefold(), names.path("BAND").name.casefold())
        self.assertEqual(names.path("../../A").parent, self.cache / "discographies")

    def test_invalid_index_left_in_place(self):
        index = self.cache / "covers.json"
        cache.atomic(index, b"{truncated")
        cache.atomic(self.download, self.raw)
        cache.append_result(self.root, "track", {"status": "error"})
        before = self.snapshot()
        with self.assertRaises(OSError):
            maintenance.prepare(self.root)
        self.assertEqual(before, self.snapshot())
        with self.assertRaises(OSError):
            paths.available(self.root)
