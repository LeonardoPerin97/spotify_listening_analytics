"""Risoluzione locale per artista e titolo con precedenza alle scelte personali."""

from . import cache, catalog, config as cfg
from .album_choice import FORMATS, MAX_SINGLE_TRACKS, album_threshold, manual_ids, manual_types


def choose(ids, title, size, kind=None, source="MusicBrainz SQLite"):
    """Ordina i fronti compatibili. Il primo è una preferenza, non un vincolo."""
    if not isinstance(ids, dict) or any(not isinstance(k, str) or not cfg.ID.fullmatch(k)
                                       or (v is not None and not isinstance(v, str))
                                       for k, v in ids.items()):
        raise ValueError("Identificativo nel catalogo non valido. Usa --refresh-catalog.")
    if not ids:
        return {"reason": "nessuna corrispondenza nel catalogo locale"}
    if kind:
        ids = {gid: value for gid, value in ids.items() if value == kind}
        if not ids or kind == "incerto":
            return {"reason": "formato personale non confermato dal catalogo"}
        source = "release_types.json"
    if len(ids) == 1:
        gid, value = next(iter(ids.items()))
        info = {"mbid": gid, "identified_by": source}
        if value in FORMATS:
            info["release_type"] = value
        return info

    # L'ordine degli MBID scioglie le parità anche se l'API cambia l'ordine.
    order = ["album", "ep", "singolo", "raccolta", "live", "colonna sonora", "versione alternativa"]
    if size < album_threshold(ids.values()):
        order[:3] = ["singolo", "ep", "album"] if size <= MAX_SINGLE_TRACKS else ["ep", "album", "singolo"]
    words = set(cache.norm(title).replace("(", " ").replace(")", " ").split())
    for tag in ("live", "ep", "soundtrack", "remix"):
        if tag in words:
            order.insert(0, {"soundtrack": "colonna sonora", "remix": "versione alternativa"}.get(tag, tag))
            break

    def priority(gid):
        value = ids[gid]
        return (order.index(value) if value in order else len(order), gid)

    ranked = {gid: ids[gid] for gid in sorted(ids, key=priority)}
    return {"mbid": next(iter(ranked)), "candidates": ranked, "observed_titles": size,
            "identified_by": source + " · scelta fra omonimi"}


class Direct:
    """L'indice è di sola lettura per tutta la durata del lotto."""

    def __init__(self, folder, aliases, members, albums):
        self.manual = manual_ids(folder, aliases)
        self.groups = catalog.lookup(folder, albums)
        self.formats = manual_types(folder, aliases)
        self.members = members

    def local(self, artist, title, previous):
        key = artist, cache.norm(title)
        if key in self.manual:
            return dict(self.manual[key])
        kind = self.formats.get(key, (None,))[0]
        ids = self.groups.get((cache.norm(artist), key[1]), {})
        size = len(self.members.get((artist, title), ()))
        if ids:
            return choose(ids, title, size, kind)
        # Una ricerca online con più candidati resta utilizzabile anche offline.
        if previous.get("candidates"):
            return choose(previous["candidates"], title, size, kind, "MusicBrainz in cache")
        # Le stime si ricalcolano se cambiano gli ascolti o i candidati.
        if ("observed_titles" not in previous and kind != "incerto"
                and (not kind or kind == previous.get("release_type"))):
            rid = previous.get("release_mbid")
            if isinstance(rid, str) and cfg.ID.fullmatch(rid):
                return {"release_mbid": rid, **self.details(previous)}
            if cache.known_id(previous):
                return {"mbid": previous["mbid"], **self.details(previous)}
        return choose(ids, title, size, kind)

    @staticmethod
    def details(previous):
        return {k: previous[k] for k in ("release_type", "identified_by", "observed_titles") if k in previous}

    def allow_search(self, artist, title):
        """Cerca gruppi online solo in assenza di risultati locali e vincoli personali."""
        key = artist, cache.norm(title)
        return key not in self.formats and not self.groups.get((cache.norm(artist), key[1]))
