"""Album di riferimento per i brani già unificati. Nessuna modifica agli eventi."""

from __future__ import annotations

import json
import re
from collections import defaultdict
from pathlib import Path

from ..track_identity import title_key, version
from . import cache

CATALOG = "release_types.json"
MAX_SINGLE_TRACKS = 3
MIN_ALBUM_TRACKS = 7

# Un tipo esplicito ha precedenza sugli indizi del titolo e sugli ascolti osservati.
FORMATS = {"album", "singolo", "ep", "raccolta", "live", "ristampa", "deluxe",
           "colonna sonora", "versione alternativa", "incerto"}
DELUXE = re.compile(r"\s*(?:[-–(\[]\s*)?\bdeluxe(?:\s+edition)?\s*[)\]]?\s*$", re.I)
SPECIAL = re.compile(
    r"\b(?:ep|e\.p|single|singolo|deluxe|expanded|special edition|anniversary|remaster\w*|"
    r"best of|greatest hits|compilation|anthology|raccolta|collection|soundtrack|ost|"
    r"colonna sonora|unplugged|remixes|acoustic|live (?:at|from|in|on))\b"
    r"|(?:^|\s[-–:]\s*|[\[(])live(?:\b|$)|\blive$",
    re.I,
)


def cached_types(records):
    """Solo i dati che influenzano la scelta, indipendenti da esito e data del download."""
    for row in records.values():
        artist, title, kind = (row.get(k) for k in ("artist", "album", "release_type"))
        if all(isinstance(s, str) and s.strip() for s in (artist, title, kind)) and kind in FORMATS:
            yield artist, title, kind


def read_catalog(folder: Path, aliases):
    """Usa i formati MusicBrainz come base. Le correzioni locali prevalgono sempre."""
    result = {}
    for artist, title, kind in cached_types(cache.read_records(folder)):
        key = (aliases.get(artist, artist), cache.norm(title))
        # Il gruppo MusicBrainz può comprendere anche edizioni speciali.
        if kind in ("album", "ep", "singolo"):
            name = title
            if kind == "ep":
                name = re.sub(r"\b(?:ep|e\.p)\b", "", title, flags=re.I)
            elif kind == "singolo":
                name = re.sub(r"\b(?:single|singolo)\b", "", title, flags=re.I)
            if DELUXE.search(title):
                kind = "deluxe"
            elif SPECIAL.search(name) or version("", name):
                kind = "incerto"
        if key in result and result[key][0] != kind:
            kind = "incerto"
        result[key] = kind, set()
    result.update(manual_types(folder, aliases))
    return result


def manual_types(folder: Path, aliases):
    """Indice locale per artista e titolo, senza dipendenze da URI o indici del report."""
    path = folder / CATALOG
    if not path.is_file():
        return {}
    try:
        entries = json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError) as exc:
        raise ValueError(f"{CATALOG} illeggibile · {exc}") from exc
    if not isinstance(entries, list):
        raise ValueError(f"{CATALOG} · atteso un elenco di pubblicazioni")
    result = {}
    for i, item in enumerate(entries, 1):
        if not isinstance(item, dict) or not all(
            isinstance(item.get(key), str) and item[key].strip()
            for key in ("artista", "titolo", "formato")
        ):
            raise ValueError(f"{CATALOG} · dati incompleti alla voce {i}")
        excluded = item.get("escludi_brani", [])
        kind = cache.norm(item["formato"])
        if (kind not in FORMATS or not isinstance(excluded, list)
                or not all(isinstance(s, str) and s.strip() for s in excluded)):
            raise ValueError(f"{CATALOG} · formato o esclusioni non validi alla voce {i}")
        artist = item["artista"].strip()
        key = (aliases.get(artist, artist), cache.norm(item["titolo"]))
        if key in result:
            raise ValueError(f"{CATALOG} · pubblicazione ripetuta alla voce {i}")
        result[key] = kind, {title_key(s) for s in excluded}
    return result


def decide(title, artist, source, releases, albums, members, catalog):
    """Sceglie un solo riferimento fra album ed EP, senza sciogliere le parità."""
    key = title_key(title)
    if not key or version(title, "") or artist == "(Artista non disponibile)":
        return None
    singles, eps, verified, probable = set(), set(), set(), set()
    deluxe_base = None
    for album in releases:
        name, owner = albums[album]
        if owner != artist or name == "(Album non disponibile)":
            continue
        kind, excluded = catalog.get((artist, cache.norm(name)), (None, ()))
        if key in excluded:
            continue
        size = len(members[album])
        if kind in (None, "deluxe") and DELUXE.search(name):
            if album == source:
                deluxe_base = title_key(DELUXE.sub("", name))
            continue
        if kind == "singolo":
            singles.add(album)
        elif kind == "ep":
            eps.add(album)
        elif kind == "album":
            verified.add(album)
        elif kind is None and not SPECIAL.search(name) and not version("", name):
            if title_key(name) == key:
                if size <= MAX_SINGLE_TRACKS:
                    singles.add(album)
            elif size >= MIN_ALBUM_TRACKS:
                probable.add(album)
    # Un EP è ammesso solo con formato esplicito. Un album può prevalere
    # anche quando lo storico contiene l'EP e l'album, senza alcun singolo.
    album_candidates = verified or probable
    if not singles and not (eps and album_candidates):
        return None
    candidates = album_candidates or eps
    if len(candidates) != 1:
        return None
    chosen = next(iter(candidates))
    # Il riferimento rimane stabile anche in un anno con il solo singolo.
    # Una terza pubblicazione prevalente resta invece fuori dall'automatismo.
    if (source in singles or source in eps or source == chosen
            or deluxe_base == title_key(albums[chosen][0])):
        return chosen
    return None


def reference_albums(data, catalog, manual):
    """Decide una volta sullo storico intero. I filtri del browser agiscono solo sui valori."""
    groups = data.get("trackUris", {})
    if not groups:
        return {}
    tracks, albums = data["tracks"], data["albums"]
    members = defaultdict(set)
    releases = defaultdict(set)
    scores = defaultdict(dict)
    for position, row in enumerate(data["events"]):
        track, album = row[3], row[5]
        members[album].add(track)
        if track not in groups or track in manual:
            continue
        releases[track].add(album)
        # group_tracks ha già scelto l'URI principale con i criteri del report.
        if groups[track][row[7]] == tracks[track][0]:
            count, ms, _ = scores[track].get(album, (0, 0, 0))
            scores[track][album] = (count + 1, ms + row[2], position)

    result = {}
    for track, options in releases.items():
        if len(options) < 2:
            continue
        _, title, artist = tracks[track]
        source = max(scores[track], key=scores[track].get)
        chosen = decide(title, artist, source, options, albums, members, catalog)
        if chosen is not None:
            result[track] = chosen
    return result
