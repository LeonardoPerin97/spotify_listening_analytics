"""Ricerca diretta, ripresa e verifica delle fonti senza inviare dati in rete."""
import hashlib
import io
import json
import tarfile
import tempfile
import unittest
from contextlib import redirect_stdout, redirect_stderr
from pathlib import Path
from unittest.mock import patch

from PIL import Image

from spotify_analytics import covers, pipeline
from spotify_analytics.covers import cache, catalog, config, direct, downloader


def uid(n):
    return "00000000-0000-0000-0000-" + str(n).zfill(12)


def record(title):
    return "row", ("2026", 100, "uri-privato", "brano-privato", "Artista", title)


def release(title, n, kind="Album"):
    return {"id": uid(n), "title": title, "artist-credit": [{"name": "Artista"}], "primary-type": kind}


class DirectTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.folder = self.root / "cache"
        self.folder.mkdir()
        self.client = downloader.Client()
        self.wait = patch.object(self.client.cancel, "wait", return_value=False)
        self.wait.start()
        self.addCleanup(self.wait.stop)
        self.out = io.StringIO()
        redirect = redirect_stdout(self.out)
        redirect.__enter__()
        self.addCleanup(redirect.__exit__, None, None, None)
        img = io.BytesIO()
        Image.new("RGB", (200, 200), "#782f38").save(img, "JPEG")
        self.raw = img.getvalue()

    def dump(self, rows):
        data = b"".join(json.dumps(r).encode() + b"\n" for r in rows)
        stream = io.BytesIO()
        with tarfile.open(fileobj=stream, mode="w:xz") as tar:
            info = tarfile.TarInfo("mbdump/release-group")
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
        return stream.getvalue()

    def install(self, albums):
        dump = self.folder / "example.tar.xz"
        rows = [release(title, n, kind) for title, n, kind in albums]
        dump.write_bytes(self.dump(rows))
        catalog.build(dump, catalog.database(self.root), "verifica", "test")

    def test_real_format_resume_hash_and_reuse(self):
        data = self.dump([release("Titolo", 1), release("Assente", 2)])
        sha = hashlib.sha256(data).hexdigest()
        cache.write_map(self.folder / "release-group.partial.json", {"sha256": sha})
        part = self.folder / "release-group.tar.xz.part"
        part.write_bytes(data[:55])
        response = io.BytesIO(data[55:])
        response.headers = {"Content-Range": f"bytes 55-{len(data)-1}/{len(data)}"}
        response.status = 206
        with patch.object(catalog, "manifest", return_value=("versione", sha)), \
                patch.object(catalog, "request", return_value=response) as http:
            catalog.refresh(self.root)
            matches = catalog.lookup(self.root, [("Artista", "titolo")])
            self.assertEqual(http.call_args.args[1], 55)
            self.assertEqual(matches, {("artista", "titolo"): {uid(1): "album"}})
            self.assertFalse(part.exists())
            # Una nuova importazione può trovare una pubblicazione mai cercata.
            self.assertEqual(catalog.lookup(self.root, [("ARTISTA", "Assente")]),
                             {("artista", "assente"): {uid(2): "album"}})
            catalog.refresh(self.root)
            self.assertEqual(http.call_count, 1)

    def test_bad_archive_never_committed(self):
        response = io.BytesIO(b"damaged")
        response.status, response.headers = 200, {}
        with patch.object(catalog, "manifest", return_value=("v", "0" * 64)), \
                patch.object(catalog, "request", return_value=response), self.assertRaises(ValueError):
            catalog.refresh(self.root)
        self.assertFalse(catalog.database(self.root).exists())

    def test_prefer_exact_titles_and_resume_without_api(self):
        rows = [record(name) for name in ("Primo", "Doppio", "Nuovo")]
        tokens = [cache.key("Artista", r[1][5]) for r in rows]
        self.install([("Primo", 1, "EP"), ("Doppio", 2, "Single"), ("Doppio", 3, "Album")])
        self.client.mb.paused = True
        with patch.object(downloader, "urlopen", side_effect=lambda *a, **k: io.BytesIO(self.raw)) as send:
            covers.sync(self.root, rows, "all", client=self.client)
            covers.sync(self.root, rows, "all", client=self.client)
        self.assertEqual({c.args[0].full_url for c in send.call_args_list},
                         {config.CAA + uid(i) + "/front-250" for i in [1, 2]})
        self.assertEqual(send.call_count, 2)
        self.assertEqual(send.call_args.kwargs["timeout"], config.IMAGE_TIMEOUT)
        entries = cache.read_records(self.root)
        self.assertEqual(entries[tokens[0]]["release_type"], "ep")
        self.assertEqual(entries[tokens[1]]["status"], "found")
        self.assertNotIn("release_type", entries[tokens[1]])
        self.assertEqual(entries[tokens[2]]["status"], "deferred")
        self.assertFalse((self.folder / "job.json").exists())

    def test_manual_type_filters_candidates(self):
        self.install([("Doppio", 2, "Single"), ("Doppio", 3, "Album")])
        (self.root / "release_types.json").write_text(json.dumps([
            {"artista": "Artista", "titolo": "Doppio", "formato": "album"}]))
        with patch.object(self.client, "front", return_value=None) as front:
            covers.sync(self.root, [record("Doppio")], "all", client=self.client)
        front.assert_called_once_with(uid(3))

    def test_sqlite_types_before_any_download(self):
        from spotify_analytics.covers import album_choice
        self.install([("Disco", 1, "Album"), ("Luce", 2, "Single"), ("Breve", 3, "EP"),
                      ("Doppio", 4, "Album"), ("Doppio", 5, "Album"), ("Duo", 6, "EP"), ("Duo", 7, "Album")])
        albums = [(name, "ARTISTA") for name in ("Disco", "Luce", "Breve", "Doppio", "Duo")]
        with patch.object(downloader, "urlopen", side_effect=AssertionError):
            types = album_choice.read_catalog(self.root, {}, albums)
        self.assertEqual([types["ARTISTA", name.lower()][0] for name, _ in albums],
                         ["album", "singolo", "ep", "album", frozenset({"album", "ep"})])
        data = dict(tracks=[["u1", "Luce", "ARTISTA"]], albums=albums, trackUris={0: ["u1", "u2"]},
                    events=[[0, 1, 1000, 0, 0, i, 0, i] for i in (0, 1)])
        self.assertEqual(album_choice.reference_albums(data, types, {}), {0: 0})
        (self.root / "release_types.json").write_text(json.dumps([
            {"artista": "ARTISTA", "titolo": "Disco", "formato": "incerto"}]))
        self.assertEqual(album_choice.read_catalog(self.root, {}, albums)["ARTISTA", "disco"][0], "incerto")

    def test_exact_edition_and_manual_image(self):
        (self.root / "release_ids.json").write_text(json.dumps([
            dict(artista="Artista", titolo=title, edizione=uid(2), formato="ep") for title in ("Uno", "Due")
        ]))
        dest = self.root / "local/Artista/Uno.jpg"
        dest.parent.mkdir(parents=True)
        dest.write_bytes(self.raw)
        with patch.object(downloader, "urlopen", return_value=io.BytesIO(self.raw)) as send:
            covers.sync(self.root, [record("Uno"), record("Due")], "all", client=self.client)
        self.assertEqual(send.call_count, 1)
        self.assertEqual(send.call_args.args[0].full_url, config.CAA_RELEASE + uid(2) + "/front-250")
        self.assertEqual(dest.read_bytes(), self.raw)
        stored = cache.read_records(self.root)[cache.key("Artista", "Due")]
        self.assertEqual(stored["release_mbid"], uid(2))
        self.assertIsNone(stored["mbid"])

    def test_threshold_uses_distinct_studio_titles_and_exact_album(self):
        self.install([("Titolo", 1, "Album"), ("Titolo", 2, "EP")])
        songs = ["È qui!", "e qui", "B", "C", "D", "E", "B - Live", "C (Remix)", "D (Acoustic)"]
        rows = [("r", ("", 1, str(i), t, "Alias", "Titolo")) for i, t in enumerate(songs)]
        rows += [("r", ("", 1, "z", "Altro", "Artista", "TITOLO"))]
        with patch.object(self.client, "front", return_value=None):
            covers.sync(self.root, rows, "all", client=self.client, aliases={"Alias": "Artista"})
        token = cache.key("Artista", "Titolo")
        info = cache.read_records(self.root)[token]
        self.assertEqual((info["mbid"], info["observed_titles"]), (uid(2), 5))
        rows.append(("r", ("", 1, "y", "G", "Artista", "Titolo")))
        with patch.object(self.client, "front", return_value=downloader.thumbnail(self.raw)) as front:
            covers.sync(self.root, rows, "all", client=self.client, aliases={"Alias": "Artista"})
        front.assert_called_once_with(uid(1))
        info = cache.read_records(self.root)[token]
        self.assertEqual((info["mbid"], info["observed_titles"]), (uid(1), 6))

    def test_prefer_special_title_and_obey_manual_constraints(self):
        ids = {uid(1): "album", uid(2): "ep", uid(3): "live"}
        self.assertEqual(direct.choose(ids, "Luce EP", 20)["mbid"], uid(2))
        self.assertEqual(direct.choose(ids, "Luce (Live)", 20)["mbid"], uid(3))
        self.assertEqual(direct.choose(ids, "Luce", 1, "ep")["mbid"], uid(2))
        for kind in ("singolo", "incerto"):
            self.assertIn("reason", direct.choose(ids, "Luce", 20, kind))

    def test_next_front_after_404_or_invalid_image(self):
        self.install([("Luce", 3, "Album"), ("Luce", 2, "Album"), ("Luce", 1, "Album")])
        with patch.object(self.client, "search", side_effect=AssertionError), patch.object(
                self.client, "front", side_effect=[None, ValueError("errore"), downloader.thumbnail(self.raw)]) as front:
            covers.sync(self.root, [record("Luce")], "quick", client=self.client, api=True)
        self.assertEqual([x.args[0] for x in front.call_args_list], [uid(1), uid(2), uid(3)])
        info = cache.read_records(self.root)[cache.key("Artista", "Luce")]
        self.assertEqual((info["mbid"], info["choice_rank"], info["status"]), (uid(3), 3, "found"))
        self.assertNotIn("release_type", info)

    def test_refresh_independent_from_history(self):
        with patch.object(pipeline, "ROOT", self.root), patch.object(catalog, "refresh") as refresh, \
                patch.object(pipeline.dashboard, "default_input", side_effect=AssertionError):
            pipeline.main(["--refresh-catalog"])
            refresh.assert_called_once_with(self.root / "data/covers")
        self.assertFalse((self.root / "reports").exists())

    def test_empty_or_corrupt_archive_preserves_working_catalog(self):
        self.install([("Intatto", 1, "Album")])
        path = catalog.database(self.root)
        original = path.read_bytes()
        archive = self.folder / "bad.tar.xz"
        for raw in [self.dump([]), self.dump([release("Broken", 5), {}])]:
            archive.write_bytes(raw)
            with self.assertRaises((ValueError, KeyError)):
                catalog.build(archive, path, "broken", "abc")
            self.assertEqual(path.read_bytes(), original)
        self.assertEqual(catalog.lookup(self.root, [("Artista", "Intatto")]),
                         {("artista", "intatto"): {uid(1): "album"}})

    def test_cli_catalog(self):
        with patch.object(pipeline, "sync_covers") as sync, patch.object(pipeline, "update_dashboard") as build:
            pipeline.main(["--covers", "top", "500", "--covers-only"])
            self.assertFalse(sync.call_args.args[-1])
            build.assert_not_called()
        for args in [["--covers", "status", "--api"], ["--refresh-catalog", "--covers", "quick"]]:
            with redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
                pipeline.main(args)

    def test_missing_index_does_not_trigger_large_download(self):
        with patch.object(catalog, "download") as download, patch.object(downloader, "urlopen") as send:
            covers.sync(self.root, [record("Disco")], "all")
        download.assert_not_called()
        send.assert_not_called()
        self.assertIn("--refresh-catalog", self.out.getvalue())

    def test_direct_404_and_optional_editions(self):
        self.install([("Disco", 1, "Album")])
        rows = [record("Disco")]
        edition = dict(release("Disco", 2), status="Official", **{"release-group":{"id":uid(1)}})
        with patch.object(self.client, "front", side_effect=[None, downloader.thumbnail(self.raw)]) as front, \
                patch.object(self.client, "search", return_value={"releases":[edition]}) as search:
            covers.sync(self.root, rows, "quick", client=self.client)
            search.assert_not_called()
            covers.sync(self.root, rows, "quick", client=self.client)
            self.assertEqual(front.call_count, 1)
            covers.sync(self.root, rows, "quick", client=self.client, api=True)
        self.assertEqual(search.call_count, 1)
        self.assertEqual(front.call_count, 2)
        self.assertEqual(front.call_args.args[0], uid(2))

    def test_api_tries_matching_groups_only(self):
        reply = {"release-groups": [release("Altro", 1), release("Disco", 2), release("Disco", 3)]}
        with patch.object(self.client, "search", return_value=reply) as search, patch.object(
                self.client, "front", side_effect=[None, downloader.thumbnail(self.raw)]) as front:
            covers.sync(self.root, [record("Disco")], "quick", client=self.client, api=True)
        self.assertEqual(search.call_count, 1)
        self.assertEqual([x.args[0] for x in front.call_args_list], [uid(2), uid(3)])

    def test_api_uses_editions_across_exact_candidates_once(self):
        self.install([("Disco", 1, "Album"), ("Disco", 2, "Album")])
        replies = [dict(release("Disco", n), status="Official", **{"release-group":{"id":uid(g)}})
                   for n, g in [(6, 3), (4, 1), (5, 2)]]
        with patch.object(self.client, "search", return_value={"releases":replies}) as search, patch.object(
                self.client, "front", side_effect=[None, None, None, downloader.thumbnail(self.raw)]) as front:
            covers.sync(self.root, [record("Disco")], "quick", client=self.client)
            covers.sync(self.root, [record("Disco")], "quick", client=self.client, api=True)
        self.assertEqual(search.call_count, 1)
        self.assertEqual([x.args[0] for x in front.call_args_list], [uid(i) for i in (1, 2, 4, 5)])
        info = cache.read_records(self.root)[cache.key("Artista", "Disco")]
        self.assertEqual((info["mbid"], info["edition_used"]), (uid(2), uid(5)))

    def test_derived_album_is_not_a_verified_type(self):
        from spotify_analytics.covers import album_choice
        info = direct.choose({uid(1): "album", uid(2): "singolo"}, "Luce", 7)
        info.update(artist="Duo", album="Luce")
        self.assertEqual(list(album_choice.cached_types({"key": info})), [])

    def test_repeated_limit_skips_404_then_tries_next_album(self):
        self.install([("A", 1, "Album"), ("B", 2, "Album")])
        rows = [record("A"), record("B")]
        with patch.object(self.client, "front", side_effect=[None, downloader.thumbnail(self.raw)]) as front:
            for _ in range(3):
                covers.sync(self.root, rows, "all", limit=1, client=self.client)
        self.assertEqual([x.args[0] for x in front.call_args_list], [uid(1), uid(2)])

    def test_skip_recent_misses_unless_candidates_change(self):
        self.install([("A", 1, "Album"), ("A", 2, "Single")])
        with patch.object(self.client, "front", return_value=None) as front:
            covers.sync(self.root, [record("A")], "quick", client=self.client)
            before = cache.read_records(self.root)
            covers.sync(self.root, [record("A")], "quick", client=self.client)
            self.assertEqual(cache.read_records(self.root), before)
            self.assertEqual(front.call_count, 2)
            self.install([("A", 1, "Album"), ("A", 2, "Single"), ("A", 3, "Single")])
            covers.sync(self.root, [record("A")], "quick", client=self.client)
            self.assertEqual(front.call_count, 5)

    def test_boundaries_and_stable_order(self):
        for kind, threshold in (("singolo", 4), ("ep", 6)):
            ids = {uid(1): "album", uid(2): kind}
            self.assertEqual(direct.choose(ids, "Disco", threshold - 1)["mbid"], uid(2))
            self.assertEqual(direct.choose(ids, "Disco", threshold)["mbid"], uid(1))
        ids = {uid(2): "album", uid(1): "album"}
        self.assertEqual(direct.choose(ids, "Disco", 1)["mbid"], uid(1))

    def test_status_reports_sqlite_snapshot_without_network(self):
        self.install([("Uno", 1, "Album"), ("Due", 2, "Single")])
        db = catalog.database(self.root)
        before = db.stat().st_mtime_ns
        with patch.object(catalog, "manifest", side_effect=AssertionError), \
                patch.object(downloader, "urlopen", side_effect=AssertionError):
            covers.sync(self.root, [record("Uno")], "status")
        self.assertIn("verifica · 2 gruppi", self.out.getvalue())
        self.assertEqual(db.stat().st_mtime_ns, before)

    def test_update_downloads_another_snapshot_once(self):
        self.install([("Disco", 1, "Album")])
        data = self.dump([release("Disco", 1), release("Nuovo", 2)])
        response = io.BytesIO(data)
        response.status, response.headers = 200, {}
        sha = hashlib.sha256(data).hexdigest()
        with patch.object(catalog, "manifest", return_value=("aggiornato", sha)), \
                patch.object(catalog, "request", return_value=response) as http:
            catalog.refresh(self.root)
            catalog.refresh(self.root)
        self.assertEqual(http.call_count, 1)
        self.assertIn("aggiornato", catalog.describe(self.root))
        self.assertEqual(catalog.lookup(self.root, [("Artista", "Nuovo")]),
                         {("artista", "nuovo"): {uid(2): "album"}})
