"""Contratto condiviso da preparatore e generatore."""
import hashlib
from pathlib import Path
import tempfile
import shutil

FIELDS = (
    'ts', 'ms_played', 'spotify_track_uri', 'master_metadata_track_name',
    'master_metadata_album_artist_name', 'master_metadata_album_album_name',
)


def valid_track(uri):
    prefix = 'spotify:track:'
    return isinstance(uri, str) and uri.startswith(prefix) and bool(uri[len(prefix):].strip())


def digest(path):
    value = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            value.update(block)
    return value.hexdigest()


def publish(staged):
    """Sostituzioni atomiche per file. Ripristina le versioni precedenti su errore."""
    done = []
    with tempfile.TemporaryDirectory(dir=next(iter(staged.values())).parent) as tmp:
        try:
            for i, (src, dest) in enumerate(staged.items()):
                backup = Path(tmp) / str(i) if dest.exists() else None
                if backup:
                    shutil.copy2(dest, backup)
                src.replace(dest)
                done.append((dest, backup))
        except BaseException:
            for dest, old in reversed(done):
                if old:
                    old.replace(dest)
                else:
                    dest.unlink(missing_ok=True)
            raise
