"""Accesso HTTP, limiti per servizio e risoluzione di una singola copertina."""

from __future__ import annotations

import json
import math
import re
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from email.message import Message
from email.utils import parsedate_to_datetime
from http.client import HTTPException
from threading import Event, Lock
from typing import Protocol
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from . import config as cfg
from .cache import Record, known_id
from .images import thumbnail
from .direct import choose
from .musicbrainz import matching_groups, official_editions, quoted


class Lookup(Protocol):
    """Interfaccia per client alternativi, usata anche nelle prove senza rete."""

    def lookup(self, artist: str, album: str, mbid: str | None = None) -> tuple[str | None, bytes | None]:
        """Restituisce gruppo e miniatura per l'album, riusando l'eventuale mbid noto."""
        ...


def retry_seconds(headers: Mapping[str, str] | Message | None) -> int:
    """Converte Retry-After (secondi o data HTTP) in un’attesa. Restituisce zero se assente o illeggibile."""
    value = str(headers.get("Retry-After", "")).strip() if headers else ""
    if value.isascii() and value.isdigit() and len(value) <= 12:
        return int(value)
    try:
        return max(0, math.ceil(parsedate_to_datetime(value).timestamp() - time.time()))
    except (ValueError, TypeError, OverflowError, OSError):
        return 0


class Paused(Exception):
    """Servizio temporaneamente escluso. L'album rimane nella coda futura."""


class Service:
    """Serializza le chiamate a un singolo servizio, senza bloccare l'altro."""

    def __init__(self, name: str, interval: float, cancel: Event, resume_at: float = 0) -> None:
        """Imposta per name l’intervallo minimo in secondi, l’evento di arresto e la scadenza Unix."""
        self.name = name
        self.base = self.interval = interval
        self.cancel = cancel
        self.lock = Lock()
        self.failures = 0
        self.failure_limit = cfg.MAX_ERRORS
        self.max_wait = cfg.MAX_WAIT
        self.next_request = time.monotonic() + max(0, resume_at - time.time())
        self.resume_at = resume_at
        self.paused = resume_at > time.time() + cfg.MAX_WAIT
        self.persist: Callable[[], None] | None = None
        self.requests = 0

    def slow_down(self, code: int | None, requested: int) -> None:
        """Rallenta dopo un errore HTTP o di rete e conserva almeno i secondi richiesti dal server.

        La scadenza Unix sopravvive al riavvio. L’orologio monotono evita salti durante
        l’attesa. Propaga OSError se la funzione di salvataggio fallisce.
        """
        self.failures += 1
        self.interval = min(cfg.INTERVAL_CAP, max(cfg.SLOW_INTERVAL, self.interval * cfg.INTERVAL_GROWTH))
        delay = max(requested, min(cfg.MAX_BACKOFF, 2**self.failures), math.ceil(self.interval))
        if code == 403 or requested > self.max_wait or self.failures >= self.failure_limit:
            self.paused = True
            delay = max(delay, cfg.FORBIDDEN_PAUSE if code == 403 else cfg.SUSPEND_PAUSE)
        self.resume_at = time.time() + delay
        self.next_request = time.monotonic() + delay
        if self.persist:
            self.persist()
        message = "servizio sospeso, riprova" if self.paused else "ripresa automatica"
        reason = f"HTTP {code}" if code else "problema di rete"
        print(f"{self.name} · {reason} · {message} tra almeno {delay} s", flush=True)

    def get(self, url: str) -> bytes | None:
        """Scarica url entro i limiti del servizio. Restituisce None solo per un fronte assente.

        Solleva Paused se sospeso o annullato e ValueError se la risposta supera il
        limite. Propaga HTTPError e gli errori di rete dopo aver regolato l’attesa.
        """
        with self.lock:
            if self.paused or self.cancel.is_set():
                raise Paused(self.name)
            wait = self.next_request - time.monotonic()
            if wait > 0 and self.cancel.wait(wait):
                raise Paused(self.name)
            self.next_request = time.monotonic() + self.interval
            self.requests += 1
            try:
                timeout = cfg.IMAGE_TIMEOUT if self.name == "Cover Art Archive" else cfg.HTTP_TIMEOUT
                with urlopen(Request(url, headers={"User-Agent": cfg.AGENT}), timeout=timeout) as res:
                    data = bytes(res.read(cfg.MAX_BYTES + 1))
                    if len(data) > cfg.MAX_BYTES:
                        raise ValueError(f"{self.name} · risposta troppo grande")
            except HTTPError as exc:
                setattr(exc, "service", self.name)
                zone = str(exc.headers.get("X-RateLimit-Zone", "")).strip() if exc.headers else ""
                if re.fullmatch(r"[A-Za-z0-9._-]{1,36}", zone):
                    setattr(exc, "rate_zone", zone)
                if exc.code == 404 and self.name == "Cover Art Archive":
                    data = None
                else:
                    requested = retry_seconds(exc.headers)
                    if exc.code in cfg.TRANSIENT or exc.code == 403 or requested:
                        self.slow_down(exc.code, requested)
                    raise
            except (OSError, HTTPException):
                self.slow_down(None, 0)
                raise
            self.failures = 0
            self.resume_at = 0
            self.interval = max(self.base, self.interval * cfg.INTERVAL_RECOVERY)
            return data


class Client:
    """Riunisce le due connessioni con limiti indipendenti e arresto condiviso."""

    def __init__(self, pauses: Mapping[str, float] | None = None) -> None:
        """Ripristina da pauses le scadenze Unix salvate per ogni servizio."""
        self.cancel = Event()
        pauses = pauses or {}
        self.mb = Service("MusicBrainz", cfg.MB_INTERVAL, self.cancel, pauses.get("MusicBrainz", 0))
        self.caa = Service(
            "Cover Art Archive", cfg.CAA_INTERVAL, self.cancel, pauses.get("Cover Art Archive", 0)
        )
        self.api = False
        self.direct = None

    def can_download(self, artist, album, previous):
        """Gli ID locali rimangono utilizzabili con la ricerca online sospesa."""
        return self.direct and "reason" not in self.direct.local(artist, album, previous)

    def get(self, url: str) -> bytes | None:
        """Instrada url al servizio corretto, mantenendo esiti ed eccezioni di Service.get."""
        return (self.mb if url.startswith((cfg.MB, cfg.MB_RELEASE)) else self.caa).get(url)

    def search(self, endpoint: str, query: str, limit: int) -> Record:
        """Invia query a endpoint con il limite richiesto e legge il JSON MusicBrainz.

        Propaga gli errori di rete e solleva ValueError per dati JSON non validi.
        """
        url = endpoint + "?" + urlencode({"query": query, "fmt": "json", "limit": limit})
        payload = json.loads(self.get(url) or b"")
        if not isinstance(payload, dict):
            raise ValueError("Risposta MusicBrainz non valida")
        return payload

    def front(self, mbid: str, *, edition: bool = False) -> bytes | None:
        """Restituisce il fronte WebP del gruppo o dell'edizione, oppure None dopo un 404.

        Propaga errori di rete e ValueError per immagini illeggibili.
        """
        base = cfg.CAA_RELEASE if edition else cfg.CAA
        raw = self.get(f"{base}{mbid}/front-{cfg.FRONT_SIZE}")
        return thumbnail(raw) if raw else None

    def lookup(self, artist: str, album: str, mbid: str | None = None, *,
               metadata: Record | None = None, skip_front: bool = False) -> tuple[str | None, bytes | None]:
        """Prova prima tutti i fronti dei gruppi, poi le edizioni con API abilitata."""
        info = metadata if metadata is not None else {}
        prefix = "artist:" + quoted(artist) + " AND "
        online = self.direct is None or (self.api and not self.mb.paused)
        size = len(self.direct.members.get((artist, album), ())) if self.direct else 0

        def select(groups):
            choice = choose(groups, album, size, source="MusicBrainz API")
            first = choice.pop("mbid")
            info.update(choice)
            return first

        def found(gid, raw):
            if "candidates" in info:
                info["choice_rank"] = list(info["candidates"]).index(gid) + 1
            return gid, raw

        invalid = None

        def image(uid, edition=False):
            nonlocal invalid
            try:
                return self.front(uid, edition=True) if edition else self.front(uid)
            except ValueError as exc:
                # Un fronte corrotto non esclude un altro gruppo utilizzabile.
                invalid = exc
                return None

        try:
            if not mbid and online:
                payload = self.search(cfg.MB, prefix + "releasegroup:" + quoted(album), cfg.GROUP_LIMIT)
                groups = matching_groups(payload, artist, album)
                if groups:
                    mbid = select(groups)
            candidates = info.get("candidates", [mbid] if mbid else [])
            if not skip_front:
                for gid in candidates:
                    raw = image(gid)
                    if raw:
                        return found(gid, raw)
            if online:
                payload = self.search(cfg.MB_RELEASE, prefix + "release:" + quoted(album), cfg.RELEASE_LIMIT)
                formats, editions = official_editions(payload, artist, album)
                if not candidates and formats:
                    mbid = select(formats)
                    candidates = info.get("candidates", [mbid])
                if len(candidates) == 1 and formats.get(mbid):
                    info.setdefault("release_type", formats[mbid])
                for gid in candidates:
                    for rid in editions.get(gid, ()):
                        raw = image(rid, edition=True)
                        if raw:
                            info["edition_used"] = rid
                            return found(gid, raw)
            if invalid:
                raise invalid
            if not online and mbid:
                info["front_missing"] = True
                info["reason"] = "nessun fronte disponibile su Cover Art Archive"
            return mbid, None
        except (OSError, HTTPException, ValueError, TypeError, KeyError, Paused) as exc:
            # Una rete instabile non deve far perdere l'identificativo trovato.
            setattr(exc, "mbid", mbid)
            raise


@dataclass
class Result:
    """Esito di un tentativo. Il coordinatore decide cosa salvare e cosa riprovare."""

    mbid: str | None
    image: bytes | None = None
    error: Exception | None = None
    metadata: Record = field(default_factory=dict)


def fetch(client: Lookup, artist: str, album: str, previous: Record) -> Result:
    """Usa ID locali e fronti diretti. La ricerca di metadati remoti è facoltativa."""
    mbid = known_id(previous)
    extra: Record = {}
    try:
        if not isinstance(client, Client):
            mbid, raw = client.lookup(artist, album, mbid) if mbid else client.lookup(artist, album)
        else:
            extra = client.direct.local(artist, album, previous)
            mbid = extra.pop("mbid", None)
            rid = extra.get("release_mbid")
            if rid:
                raw = client.front(rid, edition=True)
            elif mbid or (client.api and not client.mb.paused and client.direct.allow_search(artist, album)):
                extra.pop("reason", None)
                skip = (mbid and previous.get("mbid") == mbid and previous.get("front_missing")
                        and previous.get("candidates") == extra.get("candidates")
                        and client.api and not client.mb.paused
                        and time.time() - previous.get("tried", 0) < cfg.MISSING_TTL)
                mbid, raw = client.lookup(artist, album, mbid, metadata=extra, skip_front=bool(skip))
            else:
                return Result(None, metadata=extra)
        return Result(mbid, image=raw, metadata=extra)
    except (
        OSError,
        HTTPException,
        ValueError,
        TypeError,
        KeyError,
        IndexError,
        AttributeError,
        Paused,
    ) as exc:
        return Result(getattr(exc, "mbid", mbid), error=exc, metadata=extra)


def explain_error(error: Exception) -> tuple[str, bool]:
    """Restituisce un messaggio e la possibilità di riprovare lo stesso errore."""
    if isinstance(error, HTTPError):
        service = getattr(error, "service", "Servizio esterno")
        reason = f"{service} · HTTP {error.code}"
        zone = getattr(error, "rate_zone", None)
        if zone:
            reason += f" · zona {zone}"
        return reason, error.code in cfg.TRANSIENT
    return f"{type(error).__name__} · {error}", isinstance(error, (OSError, HTTPException))
