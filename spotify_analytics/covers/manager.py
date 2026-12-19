"""Selezione degli album, coordinamento dei tentativi e avanzamento del lotto."""

from __future__ import annotations

import sys
import time
from collections import Counter
from collections.abc import Iterable, Mapping
from pathlib import Path

from ..track_identity import title_key, version
from . import cache, catalog, images, maintenance, paths, personal
from . import config as cfg
from .batch import duration, process_queue
from .cache import Album, Entry, Records, known_id, norm
from .direct import Direct
from .downloader import Client, Lookup

# Il preparatore fornisce un riferimento diagnostico e sei campi per evento.
EventRows = Iterable[tuple[str, Iterable[object]]]


def schedule(
    entries: list[Entry], records: Records, mode: str, limit: int | None, client: Lookup | None
) -> list[Entry]:
    """Ordina per disponibilità di ID, poi per novità e data del tentativo.

    La selezione è già priva delle immagini disponibili. Il limite viene
    applicato dopo aver escluso gli esiti invariati e i 404 recenti.
    """
    now = time.time()
    todo = []
    skipped = 0
    network = client if isinstance(client, Client) else None
    for row in entries:
        token, artist, album = row
        old = records.get(token, {})
        status = old.get("status")
        if mode == "retry" and status != "error":
            continue
        tried = old.get("tried", 0)
        if not isinstance(tried, (int, float)):
            tried = 0
        local = network.direct.local(artist, album, old) if network else {}
        if mode != "update":
            if (network and status == "deferred" and local.get("reason")
                    and old.get("reason") == local["reason"]
                    and not (network.api and network.direct.allow_search(artist, album))):
                skipped += 1
                continue
            if now - tried < cfg.MISSING_TTL:
                same_group = (local.get("mbid") == old.get("mbid")
                              and local.get("candidates") == old.get("candidates"))
                same_id = same_group and local.get("release_mbid") == old.get("release_mbid")
                if old.get("front_missing") and same_id and not (network and network.api):
                    skipped += 1
                    continue
                if (status == "missing" and old.get("version") == cfg.SEARCH_VERSION
                        and (not network or same_id)):
                    skipped += 1
                    continue
        # Un esito locale senza ID non deve impedire di scaricare immagini note.
        unresolved = bool(local.get("reason"))
        repeated = status in ("missing", "error", "deferred")
        todo.append(((unresolved, repeated, tried if repeated else 0), row))
    todo.sort(key=lambda t: t[0])
    if skipped:
        print(f"Ricerche già effettuate e ancora valide: {skipped}.")
    return [row for _, row in todo[:limit]]


def show_status(
    folder: Path,
    entries: list[Entry],
    counts: Mapping[Album, int],
    records: Records,
    valid: set[str],
) -> None:
    """Mostra la copertura di entries e le pause del lotto in folder senza scrivere o usare la rete."""

    def describe(label: str, rows: list[Entry]) -> None:
        """Stampa per la selezione rows sia gli album coperti sia la quota di riproduzioni."""
        present = [(a, b) for k, a, b in rows if k in valid]
        plays = sum(counts[p] for p in present)
        total = sum(counts[a, b] for _, a, b in rows)
        print(
            f"{label}: {len(present)}/{len(rows)} copertine · {plays}/{total} riproduzioni ({plays / total:.1%})"
        )

    describe("Archivio", entries)
    for n in cfg.STATUS_TOPS:
        if n < len(entries):
            describe(f"Top {n}", entries[:n])
    states = Counter(records.get(k, {}).get("status") for k, _, _ in entries if k not in valid)
    errors, missing = states["error"], states["missing"]
    deferred = states["deferred"]
    print(
        f"Da cercare: {sum(states.values()) - errors - missing - deferred} · errori: {errors} · "
        f"rinviate: {deferred} · senza immagine: {missing}"
    )
    print(catalog.describe(folder))
    for service, until in cache.pauses_in_effect(folder).items():
        print(f"{service} · ripresa tra {duration(until - time.time())}")


def count_albums(
    events: EventRows, aliases: Mapping[str, str], artist_filter: str | None, members=None
) -> Counter[Album]:
    """Conta gli eventi per artista e titolo esatti dopo aver applicato gli alias.

    Se il filtro corrisponde a più nomi senza una corrispondenza esatta, restituisce
    un conteggio vuoto. Le righe di events devono provenire dal lettore della pipeline.
    """
    counts: Counter[Album] = Counter()
    for _, values in events:
        _, _, _, track, artist, album = values
        if isinstance(artist, str) and artist and isinstance(album, str) and album:
            pair = aliases.get(artist, artist), album
            counts[pair] += 1
            if members is not None and isinstance(track, str):
                titles = members.setdefault(pair, set())
                if not version(track, "") and (key := title_key(track)):
                    titles.add(key)
    return filter_albums(counts, aliases, artist_filter)


def filter_albums(counts, aliases, artist_filter):
    """Restringe la coda dopo aver verificato gli eventuali omonimi nello storico."""
    if not artist_filter:
        return counts
    query = aliases.get(artist_filter, artist_filter)
    matches = {a for a, _ in counts if norm(a) == norm(query)}
    if query in matches:
        matches = {query}
    elif len(matches) > 1:
        print("Più profili corrispondenti. Indica il nome esatto con --artist.")
        return Counter()
    return Counter({k: v for k, v in counts.items() if k[0] in matches})


def ordered_entries(
    counts: Mapping[Album, int], aliases: Mapping[str, str], valid: set[str]
) -> list[Entry]:
    """Ordina per ascolti e nome. Riusa la prima chiave valida tra le grafie di ogni artista."""
    entries = []
    for artist, album in sorted(counts, key=lambda x: (-counts[x], x)):
        token = next((k for k in cache.image_keys(artist, album, aliases) if k in valid), None)
        entries.append((token or cache.key(artist, album), artist, album))
    return entries


def sync(
    folder: Path,
    events: EventRows,
    mode: str,
    artist_filter: str | None = None,
    limit: int | None = None,
    client: Lookup | None = None,
    aliases: Mapping[str, str] | None = None,
    api: bool = False,
    standalone: bool = False,
) -> None:
    """Usa il catalogo locale per i lotti. Solo api abilita la ricerca online.

    Lo stato è di sola lettura. Ogni avvio ricalcola la selezione attuale.
    """
    if mode not in ("quick", "all", "status", "retry", "update") and not (
        mode.startswith("top:") and mode[4:].isdecimal() and int(mode[4:]) > 0
    ):
        raise ValueError(f"Selezione sconosciuta: {mode}")
    if mode != "status":
        from PIL import features

        if not features.check("webp"):
            raise RuntimeError("Pillow senza supporto WebP")
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    folder = folder.resolve()
    aliases = aliases or {}
    members = {} if mode != "status" else None
    all_counts = count_albums(events, aliases, None, members)
    if mode != "status":
        maintenance.prepare(folder)
    counts = filter_albums(all_counts, aliases, artist_filter)
    if not counts:
        print("Nessun album corrispondente. Controlla il nome dell’artista.")
        return
    records = cache.read_records(folder)
    valid = {token for token, f in paths.available(folder, records).items() if images.cached(f)}
    entries = ordered_entries(counts, aliases, valid)
    albums = [(title, artist) for artist, title in all_counts]
    tokens = {(title, artist): token for token, artist, title in entries}
    local = {tokens[albums[i]] for i, _ in images.personal_images(folder / "local", albums, aliases)
             if albums[i] in tokens}
    if mode == "status":
        show_status(folder, entries, counts, records, valid | local)
        return
    top = cfg.QUICK_TOP if mode == "quick" else int(mode[4:]) if mode.startswith("top:") else None
    selection = entries[:top]
    for token, artist, album in entries:
        if token in valid:
            old = records.get(token, {})
            if old.get("status") != "found":
                records[token] = {
                    **{k: old[k] for k in ("path", "release_type", "release_mbid", "identified_by", "observed_titles") if k in old},
                    "artist": artist,
                    "album": album,
                    "status": "found",
                    "mbid": known_id(old),
                    "version": cfg.SEARCH_VERSION,
                }
    # Le preferenze locali coprono gli album senza creare falsi esiti di download.
    valid.update(local)
    pending = [row for row in selection if row[0] not in valid]
    if pending and client is None:
        client = Client(cache.pauses_in_effect(folder))
    if pending and isinstance(client, Client):
        client.direct = Direct(folder, aliases, members, ((a, t) for _, a, t in pending))
        client.api = api
        if not catalog.database(folder).is_file():
            print(catalog.describe(folder))
            if not api:
                pending = [r for r in pending if client.can_download(r[1], r[2], records.get(r[0], {}))]
        if api:
            print("API MusicBrainz abilitata per titoli assenti e fronti mancanti.")
    queue = schedule(pending, records, mode, limit, client)
    process_queue(folder, queue, records, valid, client, standalone)
    names = personal.ImageNames(albums, aliases)
    suggested = {(artist, title): "local/" + names.relative(i) + ".webp"
                 for i, (title, artist) in enumerate(albums)}
    cache.export_missing(folder, entries, counts, records, valid, suggested)
    if top:
        present = sum(k in valid for k, _, _ in selection)
        print(f"Copertine Top {len(selection)}: {present}/{len(selection)}.")
    if not top or len(entries) > len(selection):
        label = "artista selezionato" if artist_filter else "intero storico"
        print(f"Copertine disponibili ({label}): {sum(k in valid for k, _, _ in entries)}/{len(entries)}.")
