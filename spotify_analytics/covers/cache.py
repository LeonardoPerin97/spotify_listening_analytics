"""Identità, indice e ripresa. Le scritture condivise spettano al coordinatore."""

from __future__ import annotations

import csv
import hashlib
import io
import json
import math
import tempfile
import time
import unicodedata
from collections.abc import Iterator, Mapping
from pathlib import Path
from typing import Any

from . import config as cfg

Album = tuple[str, str]  # artista, titolo
Entry = tuple[str, str, str]  # chiave, artista, titolo
# I documenti JSON delle versioni precedenti hanno campi facoltativi differenti.
Record = dict[str, Any]
Records = dict[str, Record]


def key(artist: str, album: str) -> str:
    """Restituisce la chiave storica per artista e titolo esatti, anche con accenti.

    La serializzazione, inclusi gli spazi di json.dumps, determina il nome del WebP.
    """
    raw = json.dumps([artist, album], ensure_ascii=False).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def norm(name: str) -> str:
    """Uniforma Unicode, maiuscole, apostrofi e spazi solo per confrontare nomi e titoli."""
    value = unicodedata.normalize("NFKC", name).casefold().replace("’", "'")
    return " ".join(value.split())


def image_keys(artist: str, album: str, aliases: Mapping[str, str]) -> Iterator[str]:
    """Genera la chiave attuale, poi quelle delle vecchie grafie riconosciute in aliases."""
    yield key(artist, album)
    for original, display in aliases.items():
        if artist == display:
            yield key(original, album)


def known_id(record: Record) -> str | None:
    """Estrae l'identificativo MusicBrainz del gruppo o restituisce None se non è valido."""
    value = record.get("mbid")
    return value if isinstance(value, str) and cfg.ID.fullmatch(value) else None


def atomic(path: Path, content: bytes) -> None:
    """Scrive content vicino a path e sostituisce il file completo. Propaga OSError.

    Il file temporaneo resta sullo stesso volume anche se il progetto è su OneDrive.
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
        stage = Path(tmp) / "pending"
        stage.write_bytes(content)
        stage.replace(path)


def write_map(path: Path, data: Mapping[str, Any]) -> None:
    """Salva il dizionario data come JSON UTF-8. Propaga TypeError e OSError."""
    atomic(path, json.dumps(data, ensure_ascii=False).encode())


def read_map(path: Path) -> Record:
    """Legge un oggetto JSON. Se manca o è illeggibile restituisce un dizionario vuoto."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def read_records(folder: Path) -> Records:
    """Combina indice e registro incrementale di folder, dando priorità all'ultimo esito.

    Ignora righe troncate e ricava le date degli indici precedenti dal file originale.
    Propaga OSError se il registro esiste ma non è accessibile.
    """
    index = folder / "covers.json"
    records = {k: v for k, v in read_map(index).items() if isinstance(v, dict)}
    try:
        lines = (folder / "progress.jsonl").read_bytes().splitlines()
    except FileNotFoundError:
        lines = []
    for line in lines:
        try:
            token, record = json.loads(line)
            if isinstance(token, str) and isinstance(record, dict):
                records[token] = record
        except (ValueError, TypeError):
            continue
    if index.exists():
        last_write = index.stat().st_mtime
        for record in records.values():
            if record.get("status") in ("missing", "error") and not isinstance(
                record.get("tried"), (int, float)
            ):
                record["tried"] = last_write
    return records


def append_result(folder: Path, token: str, record: Record) -> None:
    """Aggiunge una coppia chiave/esito al registro del lotto. Propaga OSError."""
    with (folder / "progress.jsonl").open("ab") as stream:
        stream.write((json.dumps([token, record], ensure_ascii=False) + "\n").encode())


def checkpoint(folder: Path, records: Records) -> None:
    """Consolida gli esiti e rimuove il registro solo dopo il salvataggio. Propaga OSError."""
    write_map(folder / "covers.json", records)
    (folder / "progress.jsonl").unlink(missing_ok=True)


def pauses_in_effect(folder: Path) -> dict[str, float]:
    """Restituisce per servizio le sole scadenze future valide, in secondi Unix."""
    now = time.time()
    return {
        k: v
        for k, v in read_map(folder / "pauses.json").items()
        if isinstance(v, (int, float)) and math.isfinite(v) and v > now
    }


def status_text(record: Record | None) -> str:
    """Converte lo stato di un album in un messaggio per il terminale o il CSV."""
    if not record:
        return "Da cercare"
    status = record.get("status")
    if status == "deferred":
        return "Rinviata · " + str(record.get("reason", "da verificare su MusicBrainz"))
    if status == "missing":
        if record.get("version") != cfg.SEARCH_VERSION:
            return "Non trovata con la ricerca precedente"
        return (
            "Album identificato, copertina non disponibile"
            if record.get("mbid")
            else "Nessuna corrispondenza univoca su MusicBrainz"
        )
    if status == "error":
        return "Da riprovare · " + str(record.get("reason", "errore di rete"))
    return "Da cercare"


def safe_cell(value: str) -> str:
    """Protegge titoli e artisti che inizierebbero una formula nel foglio di calcolo."""
    return "'" + value if value.lstrip().startswith(("=", "+", "-", "@")) else value


def export_missing(
    folder: Path, entries: list[Entry], counts: Mapping[Album, int], records: Records, valid: set[str]
) -> None:
    """Scrive gli album di entries privi di WebP con stato e riproduzioni. Propaga OSError."""
    missing = io.StringIO(newline="")
    writer = csv.writer(missing)
    writer.writerow(["Artista", "Album", "File WebP", "Stato", "Riproduzioni"])
    for token, artist, album in entries:
        if token not in valid:
            reason = status_text(records.get(token))
            writer.writerow(
                [safe_cell(artist), safe_cell(album), token + ".webp", reason, counts[artist, album]]
            )
    atomic(folder / "missing_covers.csv", missing.getvalue().encode("utf-8-sig"))
