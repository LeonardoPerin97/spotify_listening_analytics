"""Album di riferimento per i brani già unificati. Nessuna modifica agli eventi."""

from __future__ import annotations

import json
import re
from collections import defaultdict
from pathlib import Path

from ..track_identity import title_key, version
from . import cache, catalog as database, config as cfg

CATALOG = "release_types.json"
MAX_SINGLE_TRACKS = 3
MIN_ALBUM_TRACKS = 6


def album_threshold(kinds):
    """Quattro solo se l'unico altro formato possibile è il singolo."""
    return MAX_SINGLE_TRACKS + 1 if set(kinds) == {"album", "singolo"} else MIN_ALBUM_TRACKS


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
        # Una stima per il solo download non certifica il formato del brano.
        if "observed_titles" in row:
            continue
        artist, title, kind = (row.get(k) for k in ("artist", "album", "release_type"))
        if all(isinstance(s, str) and s.strip() for s in (artist, title, kind)) and kind in FORMATS:
            yield artist, title, kind


def checked_type(title, kind):
    """Un gruppo generico può comprendere anche edizioni speciali."""
    if kind in ("album", "ep", "singolo"):
        name = title
        if kind == "ep":
            name = re.sub(r"\b(?:ep|e\.p)\b", "", title, flags=re.I)
        elif kind == "singolo":
            name = re.sub(r"\b(?:single|singolo)\b", "", title, flags=re.I)
        if DELUXE.search(title):
            return "deluxe"
        if SPECIAL.search(name) or version("", name):
            return "incerto"
    return kind


def read_catalog(folder: Path, aliases, albums=()):
    """Usa SQLite anche prima dei download. Conserva i formati in conflitto per la stima."""
    result = {}
    for artist, title, kind in cached_types(cache.read_records(folder)):
        key = (aliases.get(artist, artist), cache.norm(title))
        kind = checked_type(title, kind)
        if key in result and result[key][0] != kind:
            kind = "incerto"
        result[key] = kind, set()
    pairs = {(artist, cache.norm(title)) for title, artist in albums}
    try:
        groups = database.lookup(folder, pairs) if pairs else {}
    except OSError as exc:
        print(f"{exc} Uso i formati salvati e lo storico.")
        groups = {}
    for artist, title in pairs:
        ids = groups.get((cache.norm(artist), title))
        if not ids:
            continue
        kinds = frozenset(ids.values())
        if len(kinds) == 1:
            kind = next(iter(kinds))
            if kind in FORMATS:
                result[artist, title] = checked_type(title, kind), set()
        else:
            result[artist, title] = kinds, set()
    for key, edition in manual_ids(folder, aliases).items():
        if "release_type" in edition:
            result[key] = edition["release_type"], set()
    result.update(manual_types(folder, aliases))
    return result


def manual_ids(folder, aliases):
    """Le preferenze puntano a una precisa edizione, distinta dal gruppo MusicBrainz."""
    path = folder / "release_ids.json"
    if not path.is_file():
        return {}
    rows = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(rows, list):
        raise ValueError(f"{path.name} · atteso un elenco di edizioni")
    result = {}
    for i, row in enumerate(rows, 1):
        if not isinstance(row, dict) or not all(isinstance(row.get(k), str) and row[k].strip()
                                                for k in ("artista", "titolo", "edizione")):
            raise ValueError(f"{path.name} · voce incompleta alla riga {i}")
        artist = row["artista"].strip()
        key = (aliases.get(artist, artist), cache.norm(row["titolo"]))
        uid, kind = row["edizione"].strip().lower(), row.get("formato")
        if key in result or not cfg.ID.fullmatch(uid) or (kind is not None and
                                                         (not isinstance(kind, str) or kind not in FORMATS)):
            raise ValueError(f"{path.name} · voce non valida o duplicata alla riga {i}")
        result[key] = {"release_mbid": uid, "identified_by": "release_ids.json"}
        if kind:
            result[key]["release_type"] = kind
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
    """A parità di formato prevale la pubblicazione più ascoltata per il brano."""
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
        elif isinstance(kind, frozenset):
            if SPECIAL.search(name) or version("", name):
                continue
            if "album" in kind and size >= album_threshold(kind):
                probable.add(album)
            elif "singolo" in kind and title_key(name) == key and size <= MAX_SINGLE_TRACKS:
                singles.add(album)
        elif kind is None and not SPECIAL.search(name) and not version("", name):
            if title_key(name) == key:
                if size <= MAX_SINGLE_TRACKS:
                    singles.add(album)
            elif size >= MIN_ALBUM_TRACKS:
                probable.add(album)
    # Un EP è ammesso solo con formato esplicito. Un album può prevalere
    # anche quando lo storico contiene l'EP e l'album, senza alcun singolo.
    album_candidates = verified or probable
    candidates = album_candidates or eps
    if not candidates or (not singles and not (eps and album_candidates) and len(candidates) < 2):
        return None
    chosen = min(candidates, key=lambda i: (-releases[i], cache.norm(albums[i][0]), albums[i][0]))
    # Il riferimento rimane stabile anche in un anno con il solo singolo.
    # Una terza pubblicazione prevalente resta invece fuori dall'automatismo.
    if (source in singles or source in eps or source in candidates
            or deluxe_base == title_key(albums[chosen][0])):
        return chosen
    return None


def reference_albums(data, catalog, manual, *, covers=None, backups=None):
    """Decide una volta sullo storico intero. I filtri del browser agiscono solo sui valori."""
    groups = data.get("trackUris", {})
    if not groups:
        return {}
    tracks, albums = data["tracks"], data["albums"]
    members = defaultdict(set)
    releases = defaultdict(lambda: defaultdict(int))
    scores = defaultdict(dict)
    for position, row in enumerate(data["events"]):
        track, album = row[3], row[5]
        members[album].add(track)
        if track not in groups:
            continue
        releases[track][album] += 1
        # group_tracks ha già scelto l'URI principale con i criteri del report.
        if track not in manual and groups[track][row[7]] == tracks[track][0]:
            count, ms, _ = scores[track].get(album, (0, 0, 0))
            scores[track][album] = (count + 1, ms + row[2], position)

    result = {}
    for track, options in releases.items():
        if len(options) < 2:
            continue
        _, title, artist = tracks[track]
        if track not in manual:
            source = max(scores[track], key=scores[track].get)
            chosen = decide(title, artist, source, options, albums, members, catalog)
            if chosen is not None:
                result[track] = chosen
        # Ultima risorsa grafica solo tra le pubblicazioni dello stesso brano.
        if backups is not None and covers and manual.get(track, result.get(track)) not in covers:
            eligible = []
            for album in options:
                name, owner = albums[album]
                kind, excluded = catalog.get((artist, cache.norm(name)), (None, ()))
                if (album in covers and owner == artist and title_key(title) not in excluded
                        and (kind in (None, "album", "ep", "singolo") or isinstance(kind, frozenset))):
                    eligible.append(album)
            if eligible:
                backups[track] = min(eligible, key=lambda i: (-options[i], albums[i][0]))
    return result
