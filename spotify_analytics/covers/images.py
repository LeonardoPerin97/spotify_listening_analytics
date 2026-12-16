"""Conversione e lettura delle immagini. Consultare l'HTML non richiede Pillow o rete."""

from __future__ import annotations

import base64
import io
from collections.abc import Iterable, Mapping, Sequence
from pathlib import Path
from typing import Optional

from . import cache
from . import config as cfg
from .cache import Album, Entry, Records

LocalFiles = dict[Album, Optional[Path]]


def thumbnail(raw: bytes) -> bytes:
    """Converte i byte JPEG, PNG o WebP in una miniatura WebP senza deformarla.

    Solleva ValueError per dati illeggibili o troppi pixel, ImportError senza Pillow.
    """
    from PIL import Image

    try:
        with Image.open(io.BytesIO(raw), formats=cfg.IMAGE_FORMATS) as img:
            if img.width * img.height > cfg.MAX_PIXELS:
                raise ValueError("Immagine troppo grande")
            img.thumbnail((cfg.THUMB_SIZE, cfg.THUMB_SIZE))
            buffer = io.BytesIO()
            img.convert("RGB").save(buffer, format="WEBP", quality=cfg.WEBP_QUALITY)
            return buffer.getvalue()
    except (OSError, Image.DecompressionBombError) as exc:
        raise ValueError("Immagine illeggibile") from exc


def cached(path: Path) -> bytes | None:
    """Restituisce il WebP se dimensione e intestazione RIFF sono coerenti, altrimenti None.

    Il controllo leggero non richiede di decodificare migliaia di immagini a ogni avvio.
    """
    try:
        if path.stat().st_size > cfg.MAX_WEBP_BYTES:
            return None
        raw = path.read_bytes()
        if (
            raw[:4] == b"RIFF"
            and raw[8:12] == b"WEBP"
            and int.from_bytes(raw[4:8], "little") + 8 == len(raw)
        ):
            return raw
    except OSError:
        return None
    return None


def embedded(
    folder: Path, albums: Iterable[Sequence[str]], aliases: Mapping[str, str] | None = None
) -> dict[int, str]:
    """Mappa gli indici album dell'HTML alle miniature Base64 presenti in folder/images.

    albums contiene coppie (titolo, artista), nell'ordine del report. aliases collega i
    vecchi nomi a quelli mostrati. Ignora file assenti o illeggibili. Nessuna scrittura.
    """
    folder = folder / "images"
    if not folder.is_dir():
        return {}
    names = {p.stem for p in folder.glob("*.webp")}
    out = {}
    for i, (album, artist) in enumerate(albums):
        for token in cache.image_keys(artist, album, aliases or {}):
            if token in names:
                raw = cached(folder / (token + ".webp"))
                if raw:
                    out[i] = base64.b64encode(raw).decode("ascii")
                    break
    return out


def local_files(folder: Path) -> LocalFiles:
    """Indicizza local/Artista/Titolo per coppia normalizzata. Due candidati danno None.

    Solo i percorsi effettivamente trovati su disco sono usati per leggere file locali.
    """
    files: LocalFiles = {}
    for path in (folder / "local").glob("*/*"):
        if path.suffix.lower() not in cfg.LOCAL_EXTENSIONS or not path.is_file():
            continue
        pair = cache.norm(path.parent.name), cache.norm(path.stem)
        files[pair] = path if pair not in files else None
    return files


def import_local(
    folder: Path, queue: list[Entry], files: LocalFiles, records: Records, valid: set[str]
) -> list[Entry]:
    """Importa le immagini personali, aggiorna records e valid e restituisce la coda residua.

    Un file illeggibile lascia l'album in coda. Un errore di scrittura propaga OSError.
    """
    if not files:
        return queue
    for token, artist, album in queue:
        path = files.get((cache.norm(artist), cache.norm(album)))
        if not path:
            continue
        try:
            if path.stat().st_size > cfg.MAX_LOCAL_BYTES:
                raise ValueError(f"File maggiore di {cfg.MAX_LOCAL_BYTES / 1e6:g} MB")
            raw = thumbnail(path.read_bytes())
        except (ValueError, OSError) as exc:
            print(f"Immagine locale ignorata: {path.name} · {exc}")
            continue
        cache.atomic(folder / "images" / (token + ".webp"), raw)
        valid.add(token)
        records[token] = {
            "artist": artist,
            "album": album,
            "status": "found",
            "source": "locale",
            "mbid": cache.known_id(records.get(token, {})),
            "version": cfg.SEARCH_VERSION,
        }
        print(f"Immagine locale · {artist} — {album}", flush=True)
    return [row for row in queue if row[0] not in valid]
