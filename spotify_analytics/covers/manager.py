"""Selezione degli album, coordinamento dei tentativi e avanzamento del lotto."""

from __future__ import annotations

import sys
import time
from collections import Counter
from collections.abc import Iterable, Iterator, Mapping
from pathlib import Path

from . import cache, images, maintenance, paths, personal
from . import config as cfg
from .batch import duration, process_queue
from .cache import Album, Entry, Record, Records, known_id, norm
from .downloader import Lookup

# Il preparatore fornisce un riferimento diagnostico e sei campi per evento.
EventRows = Iterable[tuple[str, Iterable[object]]]


def schedule(
    entries: list[Entry],
    valid: set[str],
    records: Records,
    mode: str,
    limit: int | None,
    commons: bool = False,
    wikidata: bool = False,
) -> list[Entry]:
    """Ordina gli album ammessi dalle fonti e dalla modalità, poi applica limit.

    entries è già ordinato per ascolti e limitato alla Top richiesta. Le chiavi
    valide e gli esiti negativi recenti sono esclusi salvo disponibilità di una
    fonte nuova o richiesta esplicita di aggiornamento.
    """
    now = time.time()
    todo: list[tuple[tuple[int, float], Entry]] = []
    skipped = 0
    for row in entries:
        token, artist, album = row
        if token in valid:
            continue
        record = records.get(token, {})
        status = record.get("status")
        tried = record.get("tried", 0)
        if not isinstance(tried, (int, float)):
            tried = 0
        if mode == "retry" and status != "error":
            continue
        mbid = known_id(record)
        new_source = (commons and mbid and not record.get("commons_checked")) or (wikidata and not mbid)
        if (
            status == "missing"
            and record.get("version") == cfg.SEARCH_VERSION
            and mode != "update"
            and not new_source
            and now - tried < cfg.MISSING_TTL
        ):
            skipped += 1
            continue
        priority = (1, tried) if status in ("missing", "error", "deferred") else (0, 0)
        todo.append((priority, row))
    # L'ordinamento stabile mantiene la priorità per ascolti tra le voci equivalenti.
    todo.sort(key=lambda t: t[0])
    if skipped:
        print(f"Ricerche senza esito già effettuate: {skipped}. Per ripeterle usa --covers update.")
    return [row for _, row in todo[:limit]]


def remaining(job: Record, entries: list[Entry], valid: set[str], records: Records) -> Iterator[Entry]:
    """Riprende le chiavi di job ancora presenti in entries, nell'ordine originario.

    Salta immagini valide e assenze già confermate nel lotto. Gli errori e le voci
    rinviate restano in coda. Richiede un lotto con data di inizio valida.
    """
    by_key = {row[0]: row for row in entries}
    for token in job.get("tokens", []):
        if token in valid or token not in by_key:
            continue
        record = records.get(token, {})
        if record.get("status") == "missing" and record.get("tried", 0) >= job["started"]:
            continue
        yield by_key[token]


def show_status(
    folder: Path,
    entries: list[Entry],
    counts: Mapping[Album, int],
    records: Records,
    valid: set[str],
    job: Record,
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
    if "started" in job:
        todo = len(list(remaining(job, entries, valid, records)))
        label = str(job.get("mode", "")).replace("top:", "Top ")
        if job.get("artist"):
            label += " · " + job["artist"]
        print(f"Ultimo lotto ({label}): {todo} da completare su {len(job.get('tokens', []))}.")
    for service, until in cache.pauses_in_effect(folder).items():
        print(f"{service} · ripresa tra {duration(until - time.time())}")


def count_albums(
    events: EventRows, aliases: Mapping[str, str], artist_filter: str | None
) -> Counter[Album]:
    """Conta gli eventi per artista e titolo esatti dopo aver applicato gli alias.

    Se il filtro corrisponde a più nomi senza una corrispondenza esatta, restituisce
    un conteggio vuoto. Le righe di events devono provenire dal lettore della pipeline.
    """
    counts: Counter[Album] = Counter()
    for _, values in events:
        _, _, _, _, artist, album = values
        if isinstance(artist, str) and artist and isinstance(album, str) and album:
            counts[aliases.get(artist, artist), album] += 1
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
    commons: bool = False,
    standalone: bool = False,
    wikidata: bool = False,
) -> None:
    """Aggiorna le miniature in folder o mostra lo stato del catalogo esistente.

    events contiene le righe convalidate. mode può essere quick, top:N, all, update,
    retry, resume o status. artist_filter e aliases selezionano gli artisti prima
    della Top. limit si applica al numero di ricerche residue. client permette prove
    locali. commons abilita la fonte aggiuntiva, wikidata cambia l'identificazione
    solo per questo avvio. standalone modifica le istruzioni dopo Ctrl+C.

    Scrive indice, immagini ed elenco dei mancanti, tranne in modalità status.
    Solleva ValueError per riprese senza lotto, ImportError o RuntimeError senza
    supporto WebP e OSError se il salvataggio fallisce.
    """
    if mode != "status":
        from PIL import features

        if not features.check("webp"):
            raise RuntimeError("Pillow senza supporto WebP")
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    folder = folder.resolve()
    aliases = aliases or {}
    catalog = count_albums(events, aliases, None)
    if mode != "status":
        maintenance.prepare(folder)
    job_path = folder / "cache" / "job.json"
    job = cache.read_map(job_path)
    if mode == "resume":
        if not isinstance(job.get("tokens"), list) or not isinstance(job.get("started"), (int, float)):
            raise ValueError("Nessun lotto salvato. Avvia prima --covers top 500 oppure --covers all.")
        artist_filter = job.get("artist")
        commons = bool(job.get("commons"))
    counts = filter_albums(catalog, aliases, artist_filter)
    if not counts:
        print("Nessun album corrispondente. Controlla il nome dell’artista.")
        return
    records = cache.read_records(folder)
    valid = {token for token, f in paths.available(folder, records).items() if images.cached(f)}
    entries = ordered_entries(counts, aliases, valid)
    albums = [(title, artist) for artist, title in catalog]
    tokens = {(title, artist): token for token, artist, title in entries}
    local = {tokens[albums[i]] for i, _ in images.personal_images(folder / "local", albums, aliases)
             if albums[i] in tokens}
    if mode == "status":
        show_status(folder, entries, counts, records, valid | local, job if not artist_filter else {})
        return
    top = cfg.QUICK_TOP if mode == "quick" else int(mode[4:]) if mode.startswith("top:") else None
    selection = entries[:top]
    for token, artist, album in entries:
        if token in valid:
            old = records.get(token, {})
            if old.get("status") != "found":
                records[token] = {
                    **{k: old[k] for k in ("path", "release_type") if k in old},
                    "artist": artist,
                    "album": album,
                    "status": "found",
                    "mbid": known_id(old),
                    "version": cfg.SEARCH_VERSION,
                }
    # Le preferenze locali coprono gli album senza creare falsi esiti di download.
    valid.update(local)
    if mode == "resume":
        queue = list(remaining(job, entries, valid, records))
    else:
        queue = schedule(selection, valid, records, mode, limit, commons, wikidata)
        if queue:
            job = {
                "mode": mode,
                "artist": artist_filter,
                "commons": commons,
                "started": time.time(),
                "tokens": [row[0] for row in queue],
            }
            cache.write_map(job_path, job)
    process_queue(folder, queue, records, valid, client, commons, standalone, wikidata)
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
