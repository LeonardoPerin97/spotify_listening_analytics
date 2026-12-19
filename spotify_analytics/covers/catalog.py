"""Catalogo SQLite di tutti i gruppi di pubblicazioni MusicBrainz, indipendente dallo storico."""

from __future__ import annotations

import hashlib
import json
import lzma
import re
import shutil
import sqlite3
import tarfile
import tempfile
from contextlib import closing
from http.client import HTTPException
from pathlib import Path
from urllib.request import Request, urlopen

from . import cache, config as cfg
from .musicbrainz import release_type

ROOT = "https://data.metabrainz.org/pub/musicbrainz/data/json-dumps/"
DATABASE = "catalog.sqlite3"
ARCHIVE = "release-group.tar.xz"
CHUNK = 1024 * 1024


def request(url, offset=0):
    headers = {"User-Agent": cfg.AGENT, "Accept-Encoding": "identity"}
    if offset:
        headers["Range"] = f"bytes={offset}-"
    return urlopen(Request(url, headers=headers), timeout=45)


def manifest():
    """Seleziona un solo snapshot e verifica la presenza della sua impronta."""
    with request(ROOT + "LATEST") as response:
        version = response.read(64).decode("ascii").strip()
    if not re.fullmatch(r"\d{8}-\d{6}", version):
        raise ValueError("Versione del catalogo MusicBrainz non valida.")
    with request(ROOT + version + "/SHA256SUMS") as response:
        for line in response.read(65536).decode("ascii").splitlines():
            parts = line.split()
            if (len(parts) == 2 and parts[1].lstrip("*") in (ARCHIVE, "./" + ARCHIVE)
                    and re.fullmatch("[0-9a-fA-F]{64}", parts[0])):
                return version, parts[0].lower()
    raise ValueError("Impronta SHA-256 del catalogo assente.")


def download(folder, version, expected):
    """Mantiene il file parziale in caso di interruzione. Nessuna estrazione su disco."""
    part = folder / "release-group.tar.xz.part"
    marker = folder / "release-group.partial.json"
    if part.is_symlink() or marker.is_symlink():
        raise ValueError("Percorso temporaneo del catalogo non valido.")
    old = cache.read_map(marker)
    if old.get("sha256") != expected:
        part.unlink(missing_ok=True)
        cache.write_map(marker, {"snapshot": version, "sha256": expected})
    digest = hashlib.sha256()
    if part.is_file():
        with part.open("rb") as stream:
            for chunk in iter(lambda: stream.read(CHUNK), b""):
                digest.update(chunk)
    if digest.hexdigest() != expected:
        offset = part.stat().st_size if part.exists() else 0
        print(f"Catalogo MusicBrainz · {version} · circa 1,25 GB · già ricevuti {offset // CHUNK} MiB", flush=True)
        with request(ROOT + version + "/" + ARCHIVE, offset) as response:
            if response.status == 200:
                offset = 0
                digest = hashlib.sha256()
            elif response.status != 206 or not response.headers.get("Content-Range", "").startswith(f"bytes {offset}-"):
                raise ValueError("Intervallo di ripresa del catalogo non valido.")
            size = int(response.headers.get("Content-Length", 0))
            if size and shutil.disk_usage(folder).free < size + 8 * CHUNK:
                raise OSError("Spazio insufficiente per il catalogo compresso.")
            read = 0
            with part.open("ab" if offset else "wb") as stream:
                for chunk in iter(lambda: response.read(CHUNK), b""):
                    stream.write(chunk)
                    digest.update(chunk)
                    read += len(chunk)
                    if read % (32 * CHUNK) == 0:
                        print(f"Catalogo · {(offset + read) // CHUNK} MiB ricevuti", flush=True)
            if size and read != size:
                raise OSError("Download incompleto. Ripeti il comando per riprenderlo.")
    if digest.hexdigest() != expected:
        part.unlink(missing_ok=True)
        raise ValueError("SHA-256 del catalogo errato. Indice precedente conservato.")
    return part, marker


def publications(archive: Path):
    """Una riga per gruppo. Si conservano anche gli omonimi e i formati ignoti."""
    with lzma.open(archive, "rb") as stream, tarfile.open(fileobj=stream, mode="r|", bufsize=65536) as tar:
        for member in tar:
            if not member.isfile() or member.name.removeprefix("./") != "mbdump/release-group":
                continue
            with tar.extractfile(member) as content:
                for line in content:
                    row = json.loads(line)
                    artist = "".join((c.get("name") or c["artist"]["name"]) + c.get("joinphrase", "")
                                     for c in row.get("artist-credit", []))
                    if not cfg.ID.fullmatch(row["id"]):
                        raise ValueError("ID MusicBrainz non valido nel catalogo.")
                    yield cache.norm(artist), cache.norm(row["title"]), row["id"], release_type(row)


def build(archive: Path, destination: Path, version: str, checksum: str) -> int:
    """Costruisce e controlla una copia temporanea, poi la pubblica con un solo rename."""
    with tempfile.TemporaryDirectory(dir=destination.parent) as tmp:
        stage = Path(tmp) / DATABASE
        with closing(sqlite3.connect(stage)) as db:
            # La copia in costruzione è eliminabile. Il catalogo in uso resta intatto.
            db.execute("PRAGMA journal_mode=OFF")
            db.execute("PRAGMA synchronous=OFF")
            db.execute("PRAGMA cache_size=-98304")
            db.execute("""CREATE TABLE release_groups (
                artist TEXT NOT NULL, title TEXT NOT NULL, mbid TEXT NOT NULL, kind TEXT,
                PRIMARY KEY (artist, title, mbid)
            ) WITHOUT ROWID""")
            db.execute("CREATE TABLE metadata (snapshot TEXT, sha256 TEXT, groups_count INTEGER)")
            count = 0
            for row in publications(archive):
                db.execute("INSERT INTO release_groups VALUES (?, ?, ?, ?)", row)
                count += 1
                if count % 250000 == 0:
                    print(f"Catalogo · {count} gruppi letti", flush=True)
            if not count:
                raise ValueError("Archivio senza gruppi di pubblicazioni.")
            db.execute("INSERT INTO metadata VALUES (?, ?, ?)", (version, checksum, count))
            db.commit()
            if db.execute("PRAGMA quick_check").fetchone() != ("ok",):
                raise ValueError("Verifica del catalogo SQLite non riuscita.")
        stage.replace(destination)
    return count


def database(folder: Path) -> Path:
    root = folder / "cache"
    path = root / DATABASE
    if root.is_symlink() or path.is_symlink():
        raise ValueError("Percorso del catalogo non valido.")
    return path


def reader(path: Path):
    """Apre solo in lettura. Nessuna creazione implicita di archivi vuoti."""
    return closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True))


def signature(folder: Path):
    """Rileva una nuova copia senza rileggere centinaia di MB a ogni avvio."""
    path = database(folder)
    if not path.is_file():
        return None
    try:
        with reader(path) as db:
            row = db.execute("SELECT snapshot, sha256, groups_count FROM metadata").fetchone()
            return list(row) if row else "illeggibile"
    except sqlite3.Error:
        return "illeggibile"


def describe(folder: Path) -> str:
    """Mostra la versione locale senza caricare il catalogo o interrogare la rete."""
    path = database(folder)
    if not path.is_file():
        return "Catalogo assente. Per crearlo esegui python run_pipeline.py --refresh-catalog."
    try:
        with reader(path) as db:
            row = db.execute("SELECT snapshot, groups_count FROM metadata").fetchone()
            if row:
                return f"Catalogo SQLite · {row[0]} · {row[1]} gruppi."
    except sqlite3.Error:
        pass
    return "Catalogo SQLite illeggibile. Esegui python run_pipeline.py --refresh-catalog."


def refresh(folder: Path):
    """Scarica solo una versione nuova. Se la copia locale è illeggibile la ricostruisce."""
    path = database(folder)
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        version, checksum = manifest()
        if path.is_file():
            try:
                with reader(path) as db:
                    info = db.execute("SELECT sha256, groups_count FROM metadata").fetchone()
                    if (info and info[0] == checksum and db.execute("PRAGMA quick_check").fetchone() == ("ok",)
                            and db.execute("SELECT count(*) FROM release_groups").fetchone()[0] == info[1]):
                        print(f"Catalogo già aggiornato · {version} · {info[1]} gruppi.")
                        return
            except sqlite3.DatabaseError:
                print("Catalogo illeggibile. Preparo una nuova copia.")
        part, marker = download(path.parent, version, checksum)
        print("Verifica SHA-256 superata. Creazione del catalogo SQLite.", flush=True)
        count = build(part, path, version, checksum)
        part.unlink(missing_ok=True)
        marker.unlink(missing_ok=True)
        print(f"Catalogo MusicBrainz · {version} · {count} gruppi.")
    except (sqlite3.Error, tarfile.TarError, lzma.LZMAError, HTTPException, KeyError, TypeError) as exc:
        raise OSError(f"Impossibile aggiornare il catalogo · {exc}") from exc


def lookup(folder: Path, albums):
    """Legge solo le coppie richieste. Chiude SQLite prima di avviare i download."""
    path = database(folder)
    if not path.is_file():
        return {}
    wanted = {(cache.norm(a), cache.norm(t)) for a, t in albums}
    hits = {}
    try:
        with reader(path) as db:
            query = "SELECT mbid, kind FROM release_groups WHERE artist=? AND title=?"
            for pair in sorted(wanted):
                groups = dict(db.execute(query, pair))
                if groups:
                    hits[pair] = groups
    except sqlite3.Error as exc:
        raise OSError(f"Catalogo SQLite illeggibile · {path}. Usa --refresh-catalog.") from exc
    return hits
