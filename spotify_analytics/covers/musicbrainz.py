"""Riconoscimento dei gruppi di pubblicazioni, crediti ed edizioni ufficiali."""

from __future__ import annotations

from . import config as cfg
from .cache import Record, norm


def quoted(name: str) -> str:
    """Racchiude il nome tra virgolette e protegge i caratteri speciali nella ricerca."""
    return '"' + name.replace("\\", "\\\\").replace('"', '\\"') + '"'


def same_record(row: Record, artist: str, album: str) -> bool:
    """Verifica ID, titolo e tutti i crediti di row. Un campo obbligatorio assente genera KeyError."""
    credit = "".join(
        (c.get("name") or c["artist"]["name"]) + c.get("joinphrase", "")
        for c in row.get("artist-credit", [])
    )
    return (
        cfg.ID.fullmatch(row["id"]) is not None
        and norm(row["title"]) == norm(album)
        and norm(credit) == norm(artist)
    )


def release_type(group: Record) -> str | None:
    """Legge solo i dati già restituiti per il gruppo. Un tipo secondario
    esclude la pubblicazione dalla scelta automatica di un album in studio.
    """
    secondary = group.get("secondary-types") or []
    if not isinstance(secondary, list):
        return None
    if secondary:
        for label, kind in (("Compilation", "raccolta"), ("Live", "live"), ("Soundtrack", "colonna sonora")):
            if label in secondary:
                return kind
        return "versione alternativa"
    primary = group.get("primary-type") or group.get("type")
    if not isinstance(primary, str) or not primary.strip():
        return None
    return {"album": "album", "ep": "ep", "single": "singolo"}.get(norm(primary), "incerto")


def matching_groups(payload: Record, artist: str, album: str):
    """Mantiene tutti e soli i gruppi con titolo e crediti completi corrispondenti."""
    return {r["id"]: release_type(r) for r in payload["release-groups"] if same_record(r, artist, album)}


def official_editions(payload: Record, artist: str, album: str):
    """Raggruppa le edizioni ufficiali per MBID senza perdere gli omonimi."""
    choices: dict[str, dict[str, None]] = {}
    formats = {}
    for row in payload["releases"]:
        group = row.get("release-group", {})
        gid = group.get("id", "")
        if cfg.ID.fullmatch(gid) and row.get("status") == "Official" and same_record(row, artist, album):
            choices.setdefault(gid, {})[row["id"]] = None
            kind = release_type(group)
            if gid not in formats or not formats[gid]:
                formats[gid] = kind
            elif kind and kind != formats[gid]:
                formats[gid] = "incerto"
    return formats, {gid: list(ids)[:cfg.EDITION_LIMIT] for gid, ids in choices.items()}
