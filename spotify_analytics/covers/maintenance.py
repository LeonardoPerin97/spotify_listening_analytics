"""Verifica dei file di stato e scadenza dei cataloghi sotto il blocco dei download."""

from __future__ import annotations

import time
from pathlib import Path

from . import cache, config, paths


def clean_catalogs(root: Path) -> None:
    """Elimina soltanto i cataloghi riconosciuti per cui è scaduta la validità."""
    now = time.time()
    for group in ("discographies", "wikidata"):
        for path in (root / group).glob("*.json"):
            if path.is_symlink() or not path.is_file():
                continue
            data = cache.read_map(path)
            artist, updated, albums = data.get("artist"), data.get("updated"), data.get("albums")
            if not isinstance(artist, str) or not isinstance(updated, (float, int)) or not isinstance(albums, dict):
                continue
            ttl = config.MISSING_TTL if group == "wikidata" and not albums else config.CATALOG_TTL
            if now - updated > ttl:
                stem = paths.component(artist)
                if path.stem in (stem, stem + " [" + paths.short_id(artist) + "]"):
                    path.unlink()


def prepare(folder: Path) -> None:
    """Consolida i risultati in sospeso e pulisce la cache senza contattare servizi esterni."""
    root = folder / "cache"
    for path in (folder / "downloaded", root, root / "discographies", root / "wikidata"):
        if path.is_symlink():
            raise OSError(f"Cartella collegata, manutenzione sospesa · {path}")
    for name in ("job.json", "pauses.json", "covers.json", "progress.jsonl"):
        if (root / name).is_symlink():
            raise OSError(f"Collegamento inatteso · {name}")
    for name in ("job.json", "pauses.json"):
        if (root / name).exists():
            cache.read_object(root / name)
    if (root / "progress.jsonl").exists():
        cache.checkpoint(folder, cache.read_records(folder))
    clean_catalogs(root)
