"""Riconoscimento dei gruppi di pubblicazioni, crediti ed edizioni ufficiali."""

from __future__ import annotations

import json
import time
from collections import Counter
from collections.abc import Callable
from pathlib import Path
from threading import Lock
from typing import TYPE_CHECKING
from urllib.parse import urlencode

from . import config as cfg, paths
from .cache import Entry, Record, norm, read_map, write_map

if TYPE_CHECKING:
    from .downloader import Client


def quoted(name: str) -> str:
    """Racchiude il nome tra virgolette e protegge i caratteri speciali nella ricerca."""
    return '"' + name.replace("\\", "\\\\").replace('"', '\\"') + '"'


def same_record(row: Record, artist: str, album: str) -> bool:
    """Verifica ID, titolo e tutti i crediti di row. Un campo obbligatorio assente genera KeyError."""
    credit = "".join(
        (c.get("name") or c["artist"]["name"]) + c.get("joinphrase", "")
        for c in row.get("artist-credit", [])
    )
    return (
        cfg.ID.fullmatch(row["id"]) is not None
        and norm(row["title"]) == norm(album)
        and norm(credit) == norm(artist)
    )


def release_type(group: Record) -> str | None:
    """Legge solo i dati già restituiti per il gruppo. Un tipo secondario
    esclude la pubblicazione dalla scelta automatica di un album in studio.
    """
    secondary = group.get("secondary-types") or []
    if not isinstance(secondary, list):
        return None
    if secondary:
        for label, kind in (("Compilation", "raccolta"), ("Live", "live"), ("Soundtrack", "colonna sonora")):
            if label in secondary:
                return kind
        return "versione alternativa"
    primary = group.get("primary-type") or group.get("type")
    if not isinstance(primary, str) or not primary.strip():
        return None
    return {"album": "album", "ep": "ep", "single": "singolo"}.get(norm(primary), "incerto")


def match(payload: Record, artist: str, album: str, metadata: Record | None = None) -> str | None:
    """Restituisce l'unico gruppo compatibile e ne conserva il formato, se presente."""
    matches = {r["id"]: r for r in payload["release-groups"] if same_record(r, artist, album)}
    if len(matches) != 1:
        return None
    gid, row = next(iter(matches.items()))
    if metadata is not None and (kind := release_type(row)):
        metadata["release_type"] = kind
    return gid


def editions(payload: Record, artist: str, album: str, mbid: str | None,
             metadata: Record | None = None) -> tuple[str | None, list[str]]:
    """Filtra le edizioni ufficiali per artista, titolo e gruppo mbid se noto.

    Restituisce gruppo e ID delle edizioni. In caso di ambiguità conserva solo il
    gruppo già verificato. Una risposta senza releases genera KeyError.
    """
    choices: dict[str, dict[str, None]] = {}
    formats: dict[str, str] = {}
    for row in payload["releases"]:
        gid = row.get("release-group", {}).get("id", "")
        if not cfg.ID.fullmatch(gid) or (mbid and gid != mbid):
            continue
        if row.get("status") == "Official" and same_record(row, artist, album):
            choices.setdefault(gid, {})[row["id"]] = None
            if kind := release_type(row["release-group"]):
                formats[gid] = kind if formats.get(gid, kind) == kind else "incerto"
    if len(choices) != 1:
        return mbid, []
    gid = next(iter(choices))
    if metadata is not None and gid in formats:
        metadata.setdefault("release_type", formats[gid])
    return gid, list(choices[gid])[: cfg.EDITION_LIMIT]


class Discographies:
    """Usa come punto di partenza un album certo, senza scegliere un omonimo per nome."""

    def __init__(self, folder: Path, queue: list[Entry]) -> None:
        """Prepara in folder un indice per i soli artisti della coda da identificare."""
        self.counts = Counter(a for _, a, _ in queue)
        catalogs = paths.CatalogNames(folder, "discographies")
        self.paths = {artist: catalogs.path(artist) for artist in self.counts}
        self.locks = {a: Lock() for a in self.counts}
        self.cache: dict[str, Record] = {}
        self.hits = 0

    def find(self, client: Client, artist: str, title: str,
             metadata: Record | None = None) -> str | None:
        """Cerca artista e titolo nel catalogo, poi tramite il client MusicBrainz.

        Restituisce il gruppo univoco o None. Propaga errori di rete, risposte
        incomplete e problemi di scrittura affinché il lotto li distingua dalle assenze.
        """
        # Due album dello stesso artista possono arrivare contemporaneamente.
        # Il blocco si rilascia prima della ricerca dell'immagine.
        with self.locks[artist]:
            path = self.paths[artist]
            if artist not in self.cache:
                data = read_map(path)
                if (
                    data.get("artist") != artist
                    or not isinstance(data.get("albums"), dict)
                    or not isinstance(data.get("updated"), (float, int))
                    or time.time() - data["updated"] > cfg.CATALOG_TTL
                ):
                    data = {"artist": artist, "updated": time.time(), "albums": {}}
                self.cache[artist] = data
            data = self.cache[artist]

            if not isinstance(data.get("release_types", {}), dict):
                data.pop("release_types")

            def save() -> None:
                """Salva il catalogo corrente, compreso l'offset per la prossima pagina."""
                write_map(path, data)

            title_key = norm(title)
            cid = data.get("artist_id")
            if (
                isinstance(cid, str)
                and cfg.ID.fullmatch(cid)
                and not data.get("complete")
                and not data.get("too_large")
                and self.counts[artist] >= 2
                and title_key not in data["albums"]
            ):
                self.browse(client, data, save)

            cached_id = data["albums"].get(title_key)
            if isinstance(cached_id, str) and cfg.ID.fullmatch(cached_id):
                self.hits += 1
                kind = data.get("release_types", {}).get(cached_id)
                if metadata is not None and isinstance(kind, str):
                    metadata["release_type"] = kind
                return cached_id

            prefix = "artist:" + quoted(artist) + " AND releasegroup:"
            payload = client.search(cfg.MB, prefix + quoted(title), cfg.GROUP_LIMIT)
            if metadata is None:
                metadata = {}
            gid = match(payload, artist, title, metadata)
            if gid:
                data["albums"][title_key] = gid
                if "release_type" in metadata:
                    data.setdefault("release_types", {})[gid] = metadata["release_type"]
                # Il credito della ricerca contiene l'ID MusicBrainz. Evita una
                # ricerca per nome e il rischio di usare la discografia di un omonimo.
                if not cid and self.counts[artist] >= cfg.MIN_ALBUMS:
                    row = next(r for r in payload["release-groups"] if r["id"] == gid)
                    credits = row.get("artist-credit", [])
                    if len(credits) == 1:
                        anchor = credits[0].get("artist", {}).get("id", "")
                        if cfg.ID.fullmatch(anchor):
                            data["artist_id"] = anchor
                save()
            return gid

    def browse(self, client: Client, data: Record, save: Callable[[], None]) -> None:
        """Scarica le pagine mancanti, aggiorna il catalogo e richiama save a ogni pagina.

        Solleva ValueError per pagine incomplete e propaga gli errori HTTP e di scrittura.
        """
        # Una pagina incompleta non è sufficiente per escludere titoli omonimi.
        artist, cid = data["artist"], data["artist_id"]
        titles = data.setdefault("partial", {})
        while True:
            offset = data.get("offset", 0)
            url = (
                cfg.MB
                + "?"
                + urlencode(
                    {
                        "artist": cid,
                        "inc": "artist-credits",
                        "fmt": "json",
                        "limit": cfg.PAGE_SIZE,
                        "offset": offset,
                    }
                )
            )
            payload = json.loads(client.get(url) or b"")
            rows = payload["release-groups"]
            total = int(payload["release-group-count"])
            if offset != int(payload.get("release-group-offset", offset)) or (not rows and offset < total):
                raise ValueError("Pagina della discografia incompleta")
            if total > cfg.PAGE_SIZE * min(cfg.MAX_PAGES, self.counts[artist] - 1):
                # Per cataloghi molto lunghi conviene cercare i titoli mancanti.
                data["too_large"] = True
                save()
                return
            for row in rows:
                credits = row.get("artist-credit", [])
                if len(credits) != 1 or credits[0].get("artist", {}).get("id") != cid:
                    continue
                if not same_record(row, artist, row["title"]):
                    continue
                if kind := release_type(row):
                    data.setdefault("release_types", {})[row["id"]] = kind
                title = norm(row["title"])
                prev = titles.get(title, row["id"])
                titles[title] = prev if prev == row["id"] else None
            data["offset"] = offset + len(rows)
            if data["offset"] >= total:
                for title, gid in titles.items():
                    if gid and title not in data["albums"]:
                        data["albums"][title] = gid
                data.pop("partial")
                data["complete"] = True
                save()
                return
            save()
