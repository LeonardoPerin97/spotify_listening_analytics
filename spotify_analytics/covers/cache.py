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
Record = dict[str, Any]
Records = dict[str, Record]


def key(artist: str, album: str) -> str:
    """Restituisce la chiave per artista e titolo esatti, anche con accenti.

    La serializzazione, inclusi gli spazi di json.dumps, determina la chiave dell’indice.
    """
    raw = json.dumps([artist, album], ensure_ascii=False).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def norm(name: str) -> str:
    """Uniforma Unicode, maiuscole, apostrofi e spazi solo per confrontare nomi e titoli."""
    value = unicodedata.normalize("NFKC", name).casefold().replace("’", "'")
    return " ".join(value.split())


def image_keys(artist: str, album: str, aliases: Mapping[str, str]) -> Iterator[str]:
    """Genera le chiavi per il nome visualizzato e per gli alias riconosciuti."""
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
    raw = (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    if not path.exists() or path.read_bytes() != raw:
        atomic(path, raw)


def read_object(path: Path) -> Record:
    """Richiede un oggetto JSON valido per evitare di sovrascrivere uno stato danneggiato."""
    try:
        value = json.loads(path.read_text(encoding="utf-8-sig"))
    except ValueError as exc:
        raise OSError(f"JSON non valido, file conservato · {path}") from exc
    if not isinstance(value, dict):
        raise OSError(f"Formato inatteso, file conservato · {path}")
    return value


def read_map(path: Path) -> Record:
    """Restituisce un dizionario vuoto se la risorsa facoltativa non è disponibile."""
    try:
        return read_object(path)
    except OSError:
        return {}


def read_records(folder: Path) -> Records:
    """Combina indice e registro incrementale di folder, dando priorità all'ultimo esito.

    Le righe troncate del registro vengono ignorate. Un indice danneggiato
    interrompe la lettura per conservare i dati e l’ultimo report valido.
    """
    root = folder / "cache"
    index = root / "covers.json"
    records = read_object(index) if index.exists() else {}
    if not all(isinstance(row, dict) for row in records.values()):
        raise OSError(f"Indice non riconosciuto, file conservato · {index}")
    try:
        lines = (root / "progress.jsonl").read_bytes().splitlines()
    except FileNotFoundError:
        lines = []
    for line in lines:
        try:
            token, record = json.loads(line)
            if isinstance(token, str) and isinstance(record, dict):
                records[token] = record
        except (ValueError, TypeError):
            continue
    return records


def append_result(folder: Path, token: str, record: Record) -> None:
    """Aggiunge una coppia chiave/esito al registro del lotto. Propaga OSError."""
    (folder / "cache").mkdir(parents=True, exist_ok=True)
    with (folder / "cache" / "progress.jsonl").open("ab") as stream:
        stream.write((json.dumps([token, record], ensure_ascii=False) + "\n").encode())


def checkpoint(folder: Path, records: Records) -> None:
    """Consolida gli esiti e rimuove il registro solo dopo il salvataggio. Propaga OSError."""
    write_map(folder / "cache" / "covers.json", records)
    (folder / "cache" / "progress.jsonl").unlink(missing_ok=True)


def pauses_in_effect(folder: Path) -> dict[str, float]:
    """Restituisce per servizio le sole scadenze future valide, in secondi Unix."""
    now = time.time()
    return {
        k: v
        for k, v in read_map(folder / "cache" / "pauses.json").items()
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
            if record.get("mbid") or record.get("release_mbid")
            else "Nessuna corrispondenza univoca su MusicBrainz"
        )
    if status == "error":
        return "Da riprovare · " + str(record.get("reason", "errore di rete"))
    return "Da cercare"


def safe_cell(value: str) -> str:
    """Protegge titoli e artisti che inizierebbero una formula nel foglio di calcolo."""
    return "'" + value if value.lstrip().startswith(("=", "+", "-", "@")) else value


def export_missing(
    folder: Path, entries: list[Entry], counts: Mapping[Album, int], records: Records, valid: set[str],
    suggestions: Mapping[Album, str],
) -> None:
    """Scrive gli album di entries privi di WebP con stato e riproduzioni. Propaga OSError."""
    missing = io.StringIO(newline="")
    writer = csv.writer(missing)
    writer.writerow(["Artista", "Album", "Percorso personale", "Stato", "Riproduzioni"])
    for token, artist, album in entries:
        if token not in valid:
            reason = status_text(records.get(token))
            writer.writerow(
                [safe_cell(artist), safe_cell(album), suggestions[artist, album], reason, counts[artist, album]]
            )
    atomic(folder / "missing_covers.csv", missing.getvalue().encode("utf-8-sig"))
