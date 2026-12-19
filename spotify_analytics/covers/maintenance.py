"""Controlli sui file di stato sotto il blocco dei download."""

from pathlib import Path

from . import cache


def prepare(folder: Path) -> None:
    """Consolida i risultati in sospeso senza contattare servizi esterni."""
    root = folder / "cache"
    for path in (folder / "downloaded", root):
        if path.is_symlink():
            raise OSError(f"Cartella collegata, manutenzione sospesa · {path}")
    for name in ("pauses.json", "covers.json", "progress.jsonl"):
        if (root / name).is_symlink():
            raise OSError(f"Collegamento inatteso · {name}")
    if (root / "pauses.json").exists():
        cache.read_object(root / "pauses.json")
    if (root / "progress.jsonl").exists():
        cache.checkpoint(folder, cache.read_records(folder))
