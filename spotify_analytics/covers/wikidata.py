"""Ricerca indipendente da MusicBrainz tramite i cataloghi pubblici di Wikidata."""

from __future__ import annotations

import json
import time
from collections import defaultdict
from collections.abc import Iterable
from pathlib import Path
from threading import Lock
from typing import TYPE_CHECKING
from urllib.parse import urlencode

from . import config as cfg, paths
from .cache import Entry, Record, norm, read_map, write_map

if TYPE_CHECKING:
    from .downloader import Service

Catalog = dict[str, dict[str, str]]


def query_url(names: Iterable[str]) -> str:
    """Crea l’URL SPARQL per i nomi in names senza includere i dati di ascolto."""
    labels = set()
    for name in names:
        for spelling in {name, name.title(), name.upper() if len(name) < 6 else name}:
            for lang in ("en", "it"):
                labels.add(json.dumps(spelling, ensure_ascii=False) + "@" + lang)
    query = (
        "PREFIX wdt: <http://www.wikidata.org/prop/direct/> "
        "PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#> "
        "SELECT DISTINCT ?credit ?title ?gid ?performer WHERE { "
        "VALUES ?credit { " + " ".join(sorted(labels)) + " } "
        "?performer rdfs:label ?credit . "
        "?item wdt:P175 ?performer ; wdt:P436 ?gid ; rdfs:label ?title . "
        'FILTER (LANG(?title) IN ("en", "it")) '
        "FILTER NOT EXISTS { ?item wdt:P175 ?other . FILTER (?other != ?performer) } "
        "} LIMIT " + str(cfg.WIKI_RESULTS)
    )
    return cfg.WIKIDATA + urlencode({"query": query, "format": "json"})


def parse_catalog(rows: list[Record], artists: Iterable[str]) -> Catalog:
    """Indicizza le righe SPARQL per artista e titolo univoci. Campi assenti generano KeyError."""
    # Nessuna associazione approssimativa. Omonimi e titoli duplicati restano in attesa.
    candidates: dict[str, defaultdict[str, set[tuple[str, str]]]] = {
        name: defaultdict(set) for name in artists
    }
    for row in rows:
        key = norm(row["credit"]["value"])
        gid = row["gid"]["value"].lower()
        if key in candidates and cfg.ID.fullmatch(gid):
            title = norm(row["title"]["value"])
            candidates[key][title].add((row["performer"]["value"], gid))
    return {
        name: {title: next(iter(matches))[1] for title, matches in titles.items() if len(matches) == 1}
        for name, titles in candidates.items()
    }


class WikidataCatalog:
    """Usa prima gli ID già risolti. Raggruppa al massimo sei artisti per richiesta."""

    def __init__(self, folder: Path, queue: list[Entry], service: Service) -> None:
        """Carica da folder i cataloghi della coda. service sarà usato soltanto per i nomi mancanti."""
        self.catalogs = paths.CatalogNames(folder, "wikidata")
        primary = paths.CatalogNames(folder, "discographies")
        self.service = service
        self.lock = Lock()
        self.pending: dict[str, str] = {}
        self.cache: Catalog = {}
        self.primary: Catalog = {}
        self.hits = 0
        self.batches = 0
        now = time.time()
        for _, name, title in queue:
            if name not in self.primary:
                path = primary.path(name)
                self.primary[name] = self.load(path, name, now) or {}
            if norm(title) in self.primary[name]:
                continue
            name_key = norm(name)
            if name_key in self.cache or name_key in self.pending:
                continue
            cached = self.load(self.path(name_key), name_key, now)
            if cached is not None:
                self.cache[name_key] = cached
            else:
                self.pending[name_key] = name

    def path(self, name_key: str) -> Path:
        """Restituisce il percorso del catalogo per il nome normalizzato name_key."""
        return self.catalogs.path(name_key)

    @staticmethod
    def load(path: Path, artist: str, now: float) -> dict[str, str] | None:
        """Legge il catalogo dell’artista usando now come data di riferimento. Restituisce None se manca o è scaduto.

        Un dizionario vuoto indica invece una ricerca recente senza risultati.
        """
        data = read_map(path)
        matches = data.get("albums")
        if (
            data.get("artist") == artist
            and isinstance(matches, dict)
            and isinstance(data.get("updated"), (int, float))
            and now - data["updated"] < (cfg.CATALOG_TTL if matches else cfg.MISSING_TTL)
        ):
            return {k: v for k, v in matches.items() if isinstance(v, str) and cfg.ID.fullmatch(v)}
        return None

    def fetch(self, artists: dict[str, str]) -> Catalog:
        """Interroga Wikidata per le grafie in artists. Divide richieste lunghe o troncate.

        Propaga errori di rete e solleva ValueError per risposte incomplete o non valide.
        """
        url = query_url(artists.values())
        if len(url) > cfg.WIKI_MAX_URL:
            if len(artists) == 1:
                return {next(iter(artists)): {}}
            return self.split(artists)
        self.batches += 1
        payload = json.loads(self.service.get(url) or b"")
        rows = payload["results"]["bindings"]
        if not isinstance(rows, list):
            raise ValueError("Risposta di Wikidata non valida")
        if len(rows) >= cfg.WIKI_RESULTS:
            if len(artists) == 1:
                raise ValueError("Risposta di Wikidata incompleta. Ricerca rinviata.")
            return self.split(artists)
        return parse_catalog(rows, artists)

    def split(self, artists: dict[str, str]) -> Catalog:
        """Unisce le risposte delle due metà di artists, propagando gli errori di fetch."""
        mid = len(artists) // 2
        items = list(artists.items())
        return {**self.fetch(dict(items[:mid])), **self.fetch(dict(items[mid:]))}

    def find(self, artist: str, album: str) -> str | None:
        """Restituisce l'ID del gruppo per artista e titolo, oppure None in caso di dubbio.

        Salva anche le risposte per gli altri artisti del gruppo. Propaga gli errori
        HTTP e di scrittura, senza memorizzarli come assenze.
        """
        title = norm(album)
        key = norm(artist)
        with self.lock:
            if title in self.primary[artist]:
                self.hits += 1
                return self.primary[artist][title]
            if key not in self.cache:
                batch = {key: artist}
                for other, value in self.pending.items():
                    if len(batch) == cfg.WIKI_BATCH:
                        break
                    batch[other] = value
                    if len(query_url(batch.values())) > cfg.WIKI_SOFT_URL and other != key:
                        del batch[other]
                        break
                data = self.fetch(batch)
                for name, albums in data.items():
                    info = {"artist": name, "albums": albums, "updated": time.time()}
                    write_map(self.path(name), info)
                    self.cache[name] = albums
                    self.pending.pop(name, None)
            else:
                self.hits += 1
            return self.cache[key].get(title)
