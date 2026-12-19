"""Esecuzione e ripresa dei tentativi. I thread di ricerca non scrivono l’indice condiviso."""

from __future__ import annotations

import math
import time
from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor, wait
from pathlib import Path
from threading import Lock

from . import cache, paths
from . import config as cfg
from .cache import Entry, Record, Records, known_id
from .downloader import Client, Lookup, Paused, Result, explain_error, fetch


def duration(seconds: float) -> str:
    """Converte un intervallo in secondi in un testo breve per il terminale."""
    m, s = divmod(round(seconds), 60)
    h, m = divmod(m, 60)
    return f"{h} h {m:02} min" if h else (f"{m} min {s:02} s" if m else f"{s} s")


class Batch:
    """Un coordinatore scrive indice e miniature. I thread restituiscono i risultati al coordinatore."""

    def __init__(
        self,
        folder: Path,
        queue: list[Entry],
        records: Records,
        valid: set[str],
        client: Lookup,
    ) -> None:
        """Prepara fonti e pause per il lotto. Aggiorna records e valid sul posto."""
        self.folder = folder
        self.records = records
        self.layout = paths.Downloads(folder, records)
        self.valid = valid
        self.client = client
        self.network = client if isinstance(client, Client) else None
        self.pause_lock = Lock()
        self.pending: dict[Future[Result], Entry] = {}
        self.retry: list[Entry] = []
        self.saved = 0
        self.completed = 0
        self.total = len(queue)
        self.has_errors = False
        self.run_started = self.started = time.monotonic()
        self.services = (client.mb, client.caa) if isinstance(client, Client) else ()
        self.active = self.services if not self.network or self.network.api else (self.network.caa,)
        for service in self.services:
            service.persist = self.persist_pauses
            if service in self.active and service.resume_at > time.time():
                left = math.ceil(service.resume_at - time.time())
                print(f"{service.name} · pausa ancora attiva per {left} s", flush=True)

    def persist_pauses(self) -> None:
        """Serializza le scadenze di tutti i servizi, anche quelli inattivi. Propaga OSError."""
        with self.pause_lock:
            path = self.folder / "cache" / "pauses.json"
            delays = {s.name: s.resume_at for s in self.services if s.resume_at > time.time()}
            if delays or path.exists():
                cache.write_map(path, delays)

    def checkpoint(self) -> None:
        """Consolida i risultati del lotto e le eventuali pause. Propaga OSError."""
        cache.checkpoint(self.folder, self.records)
        if self.network:
            self.persist_pauses()

    def finish(self, row: Entry, result: Result, attempt: int) -> None:
        """Registra l'esito di row e decide se rinviarlo al passaggio successivo.

        Un annullamento senza ID non equivale a una ricerca fallita. Un errore
        di scrittura propaga OSError prima di segnare l'immagine come salvata.
        """
        token, artist, album = row
        record: Record = dict(
            artist=artist,
            album=album,
            mbid=result.mbid,
            version=cfg.SEARCH_VERSION,
            tried=time.time(),
            **result.metadata,
        )
        previous_path = self.records.get(token, {}).get("path")
        if previous_path:
            record["path"] = previous_path
        if result.error is not None:
            if isinstance(result.error, Paused) and not (result.mbid or record.get("release_mbid")):
                return
            record["status"] = "error"
            record["reason"], transient = explain_error(result.error)
            if transient and self.network and attempt < cfg.MAX_PASSES:
                self.retry.append(row)
        elif result.image:
            dest = self.layout.choose(token, artist, album)
            cache.atomic(dest, result.image)
            record["path"] = dest.relative_to(self.folder).as_posix()
            self.valid.add(token)
            record["status"] = "found"
            record.setdefault("source", "Cover Art Archive")
            self.saved += 1
        elif "reason" in result.metadata:
            record["status"] = "deferred"
        else:
            record["status"] = "missing"
        self.records[token] = record
        cache.append_result(self.folder, token, record)
        self.progress(record)
        if self.completed % cfg.CHECKPOINT_EVERY == 0:
            self.checkpoint()

    def progress(self, record: Record) -> None:
        """Mostra l'album esaminato e stima il tempo solo per un passaggio senza errori."""
        self.completed += 1
        n = self.completed
        self.has_errors |= record["status"] == "error"
        label = "Salvata" if record["status"] == "found" else cache.status_text(record)
        print(
            f"Esaminate {n}/{self.total} · salvate {self.saved} · "
            f"{record['artist']} — {record['album']} · {label}",
            flush=True,
        )
        elapsed = time.monotonic() - self.started
        if elapsed < 1 or (n % cfg.PROGRESS_EVERY and n not in (3, self.total)):
            return
        if self.has_errors or not self.saved:
            left = "stima sospesa" if self.has_errors else "nessuna nuova immagine"
        elif n < self.total:
            left = "tempo stimato per il passaggio: " + duration((self.total - n) * elapsed / n)
        else:
            left = "passaggio concluso"
        speed = 60 * self.saved / max(0.01, time.monotonic() - self.run_started)
        print(f"Esaminate {n / self.total:.1%} · {speed:.1f} immagini salvate/min · {left}", flush=True)

    def run_pass(self, pool: ThreadPoolExecutor, rows: list[Entry], attempt: int) -> None:
        """Invia al pool le righe ammesse nel passaggio attempt. Propaga Ctrl+C al coordinatore."""
        self.started = last_progress = time.monotonic()
        self.completed, self.total, self.has_errors = 0, len(rows), False
        it = iter(rows)
        workers = cfg.WORKERS if self.network else 1
        while True:
            while len(self.pending) < workers:
                if self.network and self.network.caa.paused:
                    break
                row = next(it, None)
                if row is None:
                    break
                token, artist, album = row
                previous = self.records.get(token, {})
                if (self.network and self.network.api and self.network.mb.paused
                        and not self.network.can_download(artist, album, previous)):
                    continue
                future = pool.submit(fetch, self.client, artist, album, previous)
                self.pending[future] = row
            if not self.pending:
                return
            done, _ = wait(self.pending, timeout=cfg.POLL_INTERVAL, return_when=FIRST_COMPLETED)
            if done:
                last_progress = time.monotonic()
            elif time.monotonic() - last_progress >= cfg.HEARTBEAT:
                active = ", ".join(f"{a} — {b}" for _, a, b in self.pending.values())
                delays = [
                    f"{s.name} {duration(s.resume_at - time.time())}"
                    for s in self.active
                    if s.resume_at > time.time() and not s.paused
                ]
                print(
                    "Attesa · " + (", ".join(delays) or active) + " · Ctrl+C per interrompere.", flush=True
                )
                last_progress = time.monotonic()
            for future in done:
                result = future.result()
                self.finish(self.pending[future], result, attempt)
                self.pending.pop(future)

    def stop(self) -> None:
        """Interrompe le attese e conserva i risultati già pronti senza nuovi tentativi."""
        print("Ricerca interrotta. Salvo le immagini completate.", flush=True)
        if self.network:
            self.network.cancel.set()
        for future, row in list(self.pending.items()):
            if not future.cancel():
                try:
                    result = future.result()
                except KeyboardInterrupt:
                    continue
                self.finish(row, result, cfg.MAX_PASSES)

    def summary(self, queue: list[Entry], interrupted: bool) -> None:
        """Mostra copertine salvate, chiamate e indicazioni per continuare."""
        left = sum(token not in self.valid for token, _, _ in queue)
        print(f"Nuove copertine: {self.saved}. Ancora senza immagine tra quelle richieste: {left}.")
        if self.network:
            requests = " · ".join(f"{s.name} {s.requests}" for s in self.services if s.requests)
            print(f"Richieste di rete: {requests or '0'}.")
            deferred = sum(self.records.get(token, {}).get("status") == "deferred" for token, _, _ in queue)
            if deferred:
                print(f"Rinviate: {deferred}. Dettagli in data/covers/missing_covers.csv")
        if left and (interrupted or any(s.paused for s in self.active)):
            print("Progressi salvati. Per continuare, ripeti lo stesso comando.")


def process_queue(
    folder: Path,
    queue: list[Entry],
    records: Records,
    valid: set[str],
    client: Lookup | None,
    standalone: bool = False,
) -> None:
    """Esegue queue in folder, aggiornando records e valid con le fonti scelte.

    standalone regola il messaggio dopo Ctrl+C. I file vengono consolidati
    anche all'interruzione. Propaga OSError.
    """
    if not queue:
        cache.checkpoint(folder, records)
        print("Nessuna nuova ricerca da eseguire per questa selezione.")
        return
    if client is None:
        raise ValueError("Client assente per un lotto non vuoto")
    batch = Batch(folder, queue, records, valid, client)
    action = "termina il download" if standalone else "passa alla dashboard"
    print(f"Copertine da cercare: {len(queue)}. Ctrl+C salva i progressi e {action}.", flush=True)
    interrupted = False
    with ThreadPoolExecutor(max_workers=cfg.WORKERS if batch.network else 1) as pool:
        try:
            batch.run_pass(pool, queue, 1)
            for attempt in range(2, cfg.MAX_PASSES + 1):
                if not batch.retry or not batch.network or batch.network.caa.paused:
                    break
                rows, batch.retry = batch.retry, []
                if batch.network.api and batch.network.mb.paused:
                    rows = [r for r in rows if known_id(records.get(r[0], {})) or
                            batch.network.can_download(r[1], r[2], records.get(r[0], {}))]
                if not rows:
                    break
                print(f"Passaggio {attempt} · {len(rows)} errori temporanei da riprovare.", flush=True)
                batch.run_pass(pool, rows, attempt)
        except KeyboardInterrupt:
            interrupted = True
            batch.stop()
        finally:
            batch.checkpoint()
            for service in batch.services:
                service.persist = None
    batch.summary(queue, interrupted)
