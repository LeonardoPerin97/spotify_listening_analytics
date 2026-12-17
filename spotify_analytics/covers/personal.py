"""Abbina file e preferenze personali senza modificare la cache dei download."""

from __future__ import annotations

import csv
from collections import defaultdict
from collections.abc import Iterator, Mapping
from pathlib import Path

from . import cache, config, paths
from .album_choice import CATALOG

RULES = "track_albums.csv"


def files(root: Path) -> Iterator[Path]:
    """Le copertine si trovano sempre un livello sotto la cartella della categoria."""
    if root.is_symlink():
        return
    for path in root.glob("*/*"):
        if (path.suffix.lower() in config.LOCAL_EXTENSIONS and not path.parent.is_symlink()
                and not path.is_symlink() and path.is_file()):
            yield path


def dependencies(folder: Path) -> Iterator[Path]:
    """Percorsi di cui controllare il contenuto anche quando il report esiste già."""
    for category in ("local", "local_tracks"):
        root = folder / category
        if root.is_symlink():
            continue
        for path in root.glob("*"):
            if path.suffix.lower() in config.LOCAL_EXTENSIONS and path.is_file():
                print(f"Immagine ignorata · {category}/{path.name} · percorso atteso {category}/Artista/Titolo{path.suffix}")
        yield from files(root)
    yield from artist_files(folder)
    for name in (RULES, CATALOG):
        path = folder / name
        if path.is_file():
            yield path


def artist_files(folder: Path) -> Iterator[Path]:
    """Foto in local_artists/Nome artista.ext, senza costruire percorsi dai metadati."""
    root = folder / "local_artists"
    if root.is_symlink():
        return
    for path in root.glob("*"):
        if path.suffix.lower() in config.LOCAL_EXTENSIONS and not path.is_symlink() and path.is_file():
            yield path


def spellings(text, limit):
    """Accetta anche una grafia originale valida e i nomi lunghi scritti a mano."""
    return {cache.norm(text), cache.norm(paths.readable(text)),
            cache.norm(paths.component(text, limit, catalog=False))}


def artist_names(artists, aliases):
    """Associa le grafie dei nomi e degli alias ai profili effettivamente presenti."""
    forms = {artist: spellings(artist, 44) for artist in set(artists)}
    for original, display in aliases.items():
        if display in forms:
            forms[display].update(spellings(original, 44))
    return forms


def artist_matches(folder, artists, aliases):
    """Una foto per artista. In caso di omonimia evita abbinamenti arbitrari."""
    photos = list(artist_files(folder))
    if not photos:
        return
    forms = artist_names(artists, aliases)
    names = defaultdict(set)
    exact = {name: i for i, name in enumerate(artists)}
    for artist, i in exact.items():
        for key in forms[artist]:
            names[key].add(i)
    selected = defaultdict(list)
    for path in photos:
        key = cache.norm(path.stem)
        hits = names[key]
        # Il nome letterale distingue profili con differenze di sole maiuscole.
        if len(hits) > 1 and path.stem in exact and all(cache.norm(artists[i]) == key for i in hits):
            hits = {exact[path.stem]}
        if len(hits) != 1:
            print(f"Foto artista ignorata · {path.name} · nessuna corrispondenza univoca")
            continue
        selected[next(iter(hits))].append(path)
    for i, candidates in selected.items():
        if len(candidates) == 1:
            yield i, candidates[0]
        else:
            print(f"Più foto per {artists[i]} · uso la copertina disponibile")


def pair(artist, title, aliases):
    return cache.norm(aliases.get(artist, artist)), cache.norm(title)


def by_name(rows, aliases):
    """Indicizza le coppie titolo-artista lasciando riconoscibili le omonimie."""
    index = defaultdict(list)
    for i, row in enumerate(rows):
        title, artist = row[-2:]
        index[pair(artist, title, aliases)].append(i)
    return index


class ImageNames:
    """Lo stesso indice fornisce i percorsi suggeriti e verifica i file personali."""

    def __init__(self, rows, aliases):
        self.names = defaultdict(set)
        self.suggested = []
        forms = artist_names((row[-1] for row in rows), aliases)
        for i, row in enumerate(rows):
            title, artist = row[-2:]
            titles = spellings(title, 58)
            for name in forms[artist]:
                for label in titles:
                    self.names[name, label].add(i)
            self.suggested.append((paths.component(artist, 44, catalog=False),
                                   paths.component(title, 58, catalog=False)))
        # Solo le omonimie richiedono un suffisso. Non dipende dall'ordine degli ascolti.
        for i, (artist, title) in enumerate(self.suggested):
            key = cache.norm(artist), cache.norm(title)
            if len(self.names[key]) == 1:
                continue
            row = rows[i]
            identity = row[0] if len(row) == 3 else cache.key(row[-1], row[-2])
            label = title + " [" + paths.short_id(identity) + "]"
            while (key[0], cache.norm(label)) in self.names:
                label += "_"
            self.suggested[i] = artist, label
            self.names[key[0], cache.norm(label)].add(i)

    def relative(self, i):
        return "/".join(self.suggested[i])


def matches(root: Path, rows, aliases: Mapping[str, str]) -> Iterator[tuple[int, Path]]:
    """Confronta i percorsi esistenti con quelli ammessi senza scegliere fra omonimi."""
    candidates = list(files(root))
    if not candidates:
        return
    index = ImageNames(rows, aliases)
    named = defaultdict(list)
    for path in candidates:
        hits = index.names.get((cache.norm(path.parent.name), cache.norm(path.stem)))
        if not hits or len(hits) != 1:
            reason = "nome ambiguo" if hits else "nessuna corrispondenza"
            print(f"Copertina ignorata · {path.relative_to(root.parent)} · {reason}")
            for i in sorted(hits or ()):
                group = f" · gruppo {i + 1}" if len(rows[i]) == 3 else ""
                print(f"  {rows[i][-1]} — {rows[i][-2]}{group} → {index.relative(i)}{path.suffix}")
            continue
        named[next(iter(hits))].append(path)
    for i, options in named.items():
        if len(options) == 1:
            yield i, options[0]
        else:
            print(f"Più copertine personali per {rows[i][-1]} — {rows[i][-2]} · scelta automatica")


def album_rules(folder, tracks, albums, aliases, covers):
    """Restituisce brano → album solo per associazioni univoche dello stesso artista."""
    path = folder / RULES
    if not path.is_file():
        return {}
    proposed = defaultdict(set)
    try:
        with path.open(encoding="utf-8-sig", newline="") as stream:
            reader = csv.reader(stream, delimiter=";", strict=True)
            if [cache.norm(s) for s in next(reader, [])] != ["artista", "brano", "album"]:
                print(f"{RULES} ignorato · intestazione attesa Artista;Brano;Album")
                return {}
            songs, records = by_name(tracks, aliases), by_name(albums, aliases)
            for row in reader:
                if not row:
                    continue
                if len(row) != 3 or not all(s.strip() for s in row):
                    print(f"{RULES} · riga {reader.line_num} incompleta o non valida")
                    continue
                artist, song, album = row
                group = songs.get(pair(artist, song, aliases), [])
                target = records.get(pair(artist, album, aliases), [])
                if len(group) != 1 or len(target) != 1:
                    print(f"{RULES} · riga {reader.line_num} senza corrispondenza univoca")
                    continue
                proposed[group[0]].add(target[0])
    except (OSError, UnicodeError, csv.Error) as exc:
        print(f"{RULES} ignorato · {exc}")
        return {}
    result = {}
    for song, targets in proposed.items():
        if len(targets) > 1:
            print(f"{RULES} · più album indicati per {tracks[song][1]} · scelta automatica")
        else:
            album = next(iter(targets))
            result[song] = album
            if album not in covers:
                print(f"{RULES} · copertina assente per {albums[album][0]} · mantengo l’immagine del periodo")
    return result
