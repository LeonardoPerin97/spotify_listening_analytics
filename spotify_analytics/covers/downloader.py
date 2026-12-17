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
from .commons import commons_image
from .images import thumbnail
from .musicbrainz import Discographies, editions, match, quoted
from .wikidata import WikidataCatalog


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
        self.next_request = time.monotonic() + max(0, resume_at - time.time())
        self.resume_at = resume_at
        self.paused = resume_at > time.time() + cfg.MAX_WAIT
        self.persist: Callable[[], None] | None = None
        self.requests = 0
        self.outage_hint = False

    def slow_down(self, code: int | None, requested: int) -> None:
        """Rallenta dopo un errore HTTP o di rete e conserva almeno i secondi richiesti dal server.

        La scadenza Unix sopravvive al riavvio. L’orologio monotono evita salti durante
        l’attesa. Propaga OSError se la funzione di salvataggio fallisce.
        """
        self.failures += 1
        self.interval = min(cfg.INTERVAL_CAP, max(cfg.SLOW_INTERVAL, self.interval * cfg.INTERVAL_GROWTH))
        delay = max(requested, min(cfg.MAX_BACKOFF, 2**self.failures), math.ceil(self.interval))
        if code == 403 or requested > cfg.MAX_WAIT or self.failures >= cfg.MAX_ERRORS:
            self.paused = True
            delay = max(delay, cfg.FORBIDDEN_PAUSE if code == 403 else cfg.SUSPEND_PAUSE)
        self.resume_at = time.time() + delay
        self.next_request = time.monotonic() + delay
        if self.persist:
            self.persist()
        message = "servizio sospeso, riprova" if self.paused else "ripresa automatica"
        reason = f"HTTP {code}" if code else "problema di rete"
        print(f"{self.name} · {reason} · {message} tra almeno {delay} s", flush=True)
        if (
            self.name == "MusicBrainz"
            and code == 503
            and self.failures >= cfg.OUTAGE_HINT_AFTER
            and not self.outage_hint
        ):
            self.outage_hint = True
            print(
                "MusicBrainz non disponibile. Per provare Wikidata, premi Ctrl+C una volta e poi esegui "
                "python run_pipeline.py --covers resume --wikidata --covers-only",
                flush=True,
            )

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
                timeout = cfg.WIKI_TIMEOUT if self.name == "Wikimedia" else cfg.HTTP_TIMEOUT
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
    """Riunisce le tre connessioni con limiti indipendenti e arresto condiviso."""

    def __init__(self, pauses: Mapping[str, float] | None = None) -> None:
        """Ripristina da pauses le scadenze Unix salvate per ogni servizio."""
        self.cancel = Event()
        pauses = pauses or {}
        self.mb = Service("MusicBrainz", cfg.MB_INTERVAL, self.cancel, pauses.get("MusicBrainz", 0))
        self.caa = Service(
            "Cover Art Archive", cfg.CAA_INTERVAL, self.cancel, pauses.get("Cover Art Archive", 0)
        )
        self.wiki = Service("Wikimedia", cfg.WIKI_INTERVAL, self.cancel, pauses.get("Wikimedia", 0))
        self.catalog: Discographies | None = None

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
               metadata: Record | None = None) -> tuple[str | None, bytes | None]:
        """Cerca per artista e titolo, poi per edizione ufficiale. Riusa il gruppo mbid se noto.

        Se fornito, metadata raccoglie il formato del gruppo per questa sola ricerca.
        Restituisce gruppo e WebP, anche parzialmente assenti. Propaga gli errori di
        rete e formato, allegando l'ID trovato per evitare una nuova ricerca.
        """
        prefix = "artist:" + quoted(artist) + " AND "
        if not mbid and self.catalog:
            mbid = self.catalog.find(self, artist, album, metadata)
        elif not mbid:
            groups = self.search(cfg.MB, prefix + "releasegroup:" + quoted(album), cfg.GROUP_LIMIT)
            mbid = match(groups, artist, album, metadata)
        try:
            if mbid:
                raw = self.front(mbid)
                if raw:
                    return mbid, raw
            results = self.search(cfg.MB_RELEASE, prefix + "release:" + quoted(album), cfg.RELEASE_LIMIT)
            mbid, ids = editions(results, artist, album, mbid, metadata)
            for rid in ids:
                raw = self.front(rid, edition=True)
                if raw:
                    return mbid, raw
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


def fetch(
    client: Lookup, artist: str, album: str, previous: Record, wiki: WikidataCatalog | None, commons: bool
) -> Result:
    """Cerca una copertina usando gli ID di previous e le sole fonti abilitate.

    Se wiki è presente salta tutte le chiamate MusicBrainz. commons abilita
    l'ultimo tentativo su un gruppo identificato. Restituisce in Result anche
    gli errori previsti, senza scrivere l'indice condiviso. Ctrl+C viene propagato.
    """
    mbid = known_id(previous)
    extra: Record = {}
    if mbid and previous.get("release_type"):
        extra["release_type"] = previous["release_type"]
    try:
        recent_miss = (
            previous.get("status") == "missing"
            and not previous.get("commons_checked")
            and time.time() - previous.get("tried", 0) < cfg.MISSING_TTL
        )
        if (
            commons
            and isinstance(client, Client)
            and mbid
            and (previous.get("stage") == "commons" or recent_miss)
        ):
            raw = None
        elif wiki is not None and isinstance(client, Client):
            mbid = mbid or wiki.find(artist, album)
            if not mbid:
                return Result(None, metadata={"reason": "nessun identificativo univoco su Wikidata"})
            # lookup cercherebbe altre edizioni su MusicBrainz dopo un 404.
            raw = client.front(mbid)
        elif isinstance(client, Client):
            mbid, raw = client.lookup(artist, album, mbid, metadata=extra)
        else:
            mbid, raw = client.lookup(artist, album, mbid) if mbid else client.lookup(artist, album)
        if not raw and commons and isinstance(client, Client) and mbid:
            extra["stage"] = "commons"
            raw, source = commons_image(client.wiki, mbid)
            extra.pop("stage")
            extra.update(source or {"commons_checked": True})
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
