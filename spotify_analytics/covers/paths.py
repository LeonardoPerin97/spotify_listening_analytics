"""Percorsi leggibili per Windows e OneDrive. La chiave degli album resta invariata."""

from __future__ import annotations

import hashlib
import re
import unicodedata
from pathlib import Path

from . import cache

ILLEGAL = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
RESERVED = re.compile(r'^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|desktop\.ini|\.lock)(?:\.|$)', re.I)


def short_id(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:10]


def readable(text: str) -> str:
    """Una singola componente leggibile su Windows e OneDrive, senza directory implicite."""
    name = ILLEGAL.sub(" - ", unicodedata.normalize("NFC", text)).strip().rstrip(". ")
    name = re.sub(r"\s+", " ", name) or "Senza nome"
    if RESERVED.match(name) or name.startswith("~$") or name.lower() == "forms":
        name = "_" + name
    name = re.sub("_vti_", "_vti-", name, flags=re.I)
    return name


def component(text: str, limit: int = 54) -> str:
    """Accorcia i nomi lunghi con un suffisso stabile, anche con caratteri fuori dal BMP."""
    name = readable(text)
    if len(name.encode("utf-16-le")) > 2 * limit:
        prefix = name.encode("utf-16-le")[:2 * (limit - 13)].decode("utf-16-le", "ignore")
        name = prefix.rstrip(". ") + " [" + short_id(text) + "]"
    return name


def portable(name: str) -> str:
    return unicodedata.normalize("NFC", name).casefold()


def available(folder: Path, records: cache.Records | None = None) -> dict[str, Path]:
    """Accetta solo file reali sotto downloaded/Artista, mai percorsi arbitrari dall’indice."""
    if records is None:
        records = cache.read_records(folder)
    root = folder / "downloaded"
    if not root.is_dir() or root.is_symlink():
        return {}
    files = {p.relative_to(folder).as_posix(): p for p in root.glob("*/*.webp")
             if not p.is_symlink() and not p.parent.is_symlink() and p.is_file()}
    return {token: files[name] for token, row in records.items()
            if isinstance(name := row.get("path"), str) and name in files}


class Downloads:
    """Il coordinatore assegna una sola volta i nomi, senza sovrascrivere file estranei."""

    def __init__(self, folder: Path, records: cache.Records):
        self.folder = folder
        self.root = folder / "downloaded"
        self.existing = available(folder, records)
        self.artists = {}
        self.owners = {}
        self.taken = {}
        for token, path in self.existing.items():
            artist = records[token].get("artist")
            if isinstance(artist, str):
                self.artists[artist] = path.parent
                self.owners[portable(path.parent.name)] = artist
        self.dirs = {portable(p.name): p for p in self.root.glob("*")}

    def artist_dir(self, artist: str) -> Path:
        if artist in self.artists:
            return self.artists[artist]
        stem = component(artist, 44)
        name = stem
        i = 0
        while portable(name) in self.dirs:
            directory = self.dirs[portable(name)]
            owner = self.owners.get(portable(name))
            if (directory.is_dir() and not directory.is_symlink() and directory.name == name
                    and owner in (None, artist)):
                break
            i += 1
            name = stem + " [" + short_id(artist + str(i)) + "]"
        directory = self.root / name
        self.artists[artist] = self.dirs[portable(name)] = directory
        self.owners[portable(name)] = artist
        return directory

    def choose(self, token: str, artist: str, title: str) -> Path:
        if token in self.existing:
            return self.existing[token]
        directory = self.artist_dir(artist)
        if directory not in self.taken:
            self.taken[directory] = {portable(p.name) for p in directory.glob("*")}
        used = self.taken[directory]
        stem = component(title, 58)
        name = stem + ".webp"
        i = 0
        while portable(name) in used:
            i += 1
            name = stem + " [" + short_id(token + str(i)) + "].webp"
        used.add(portable(name))
        self.existing[token] = directory / name
        return directory / name
