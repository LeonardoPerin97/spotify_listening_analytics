"""Conversione e lettura delle immagini. Consultare l'HTML non richiede Pillow o rete."""

from __future__ import annotations

import base64
import io
from collections.abc import Iterable, Mapping, Sequence
from pathlib import Path

from . import cache, personal, paths
from . import config as cfg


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


def personal_images(root, rows, aliases):
    """Produce miniature temporanee, lasciando intatte immagini e indice dei download."""
    yield from encode_images(personal.matches(root, rows, aliases))


def artist_photos(folder, artists, aliases):
    """Mappa ogni artista con una foto personale valida alla miniatura incorporata."""
    return dict(encode_images(personal.artist_matches(folder, artists, aliases)))


def encode_images(matches):
    """Converte le immagini personali e scarta i file illeggibili o fuori limite."""
    for i, path in matches:
        try:
            if path.stat().st_size > cfg.MAX_LOCAL_BYTES:
                raise ValueError(f"File maggiore di {cfg.MAX_LOCAL_BYTES / 1e6:g} MB")
            raw = thumbnail(path.read_bytes())
        except (ValueError, OSError, ImportError, KeyError, SyntaxError) as exc:
            print(f"Immagine locale ignorata · {path.name} · {exc}")
            continue
        yield i, base64.b64encode(raw).decode("ascii")


def embedded(
    folder: Path, albums: Iterable[Sequence[str]], aliases: Mapping[str, str] | None = None
) -> dict[int, str]:
    """Associa ogni album alla copertina personale o al primo WebP valido in cache."""
    albums = list(albums)
    aliases = aliases or {}
    out = dict(personal_images(folder / "local", albums, aliases))
    names = paths.available(folder)
    if names:
        for i, (album, artist) in enumerate(albums):
            if i in out:
                continue
            for token in cache.image_keys(artist, album, aliases):
                if token in names and (raw := cached(names[token])):
                    out[i] = base64.b64encode(raw).decode("ascii")
                    break
    return out


def track_artwork(folder, data, aliases, covers):
    """Le preferenze riguardano il gruppo di URI e non cambiano l’album degli eventi."""
    tracks = data.get("tracks", [])
    direct = dict(personal_images(folder / "local_tracks", tracks, aliases))
    choices = personal.album_rules(folder, tracks, data["albums"], aliases, covers)
    return direct, choices
