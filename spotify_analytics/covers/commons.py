"""Ricerca aggiuntiva su Wikimedia Commons, soltanto con consenso esplicito."""

from __future__ import annotations

import json
import re
from typing import TYPE_CHECKING
from urllib.parse import unquote, urlencode, urlsplit

from . import config as cfg
from .cache import Record
from .images import thumbnail

if TYPE_CHECKING:
    from .downloader import Service


def commons_image(service: Service, gid: str) -> tuple[bytes | None, Record | None]:
    """Chiede a service il fronte del gruppo gid e verifica origine, formato e licenza.

    Restituisce il WebP e la provenienza o due None se nessuna immagine è idonea.
    Propaga errori di rete, dati incompleti e ValueError per immagini illeggibili.
    """
    if not gid or not cfg.ID.fullmatch(gid):
        return None, None
    query = 'SELECT DISTINCT ?image WHERE { ?album wdt:P436 "' + gid + '" ; wdt:P18 ?image . } LIMIT 2'
    result = json.loads(service.get(cfg.WIKIDATA + urlencode({"query": query, "format": "json"})) or b"")
    hits = result["results"]["bindings"]
    if len(hits) != 1:
        return None, None
    name = unquote(urlsplit(hits[0]["image"]["value"]).path.split("/")[-1])
    if not re.search(r"cover|front|copertina|pochette", name, re.IGNORECASE) or "|" in name:
        return None, None
    params = {
        "action": "query",
        "format": "json",
        "formatversion": 2,
        "titles": "File:" + name,
        "prop": "imageinfo",
        "iiprop": "url|extmetadata|size",
        "iiurlwidth": cfg.FRONT_SIZE,
    }
    pages = json.loads(service.get(cfg.COMMONS + urlencode(params)) or b"")["query"]["pages"]
    if len(pages) != 1 or not pages[0].get("imageinfo"):
        return None, None
    info = pages[0]["imageinfo"][0]
    meta = info.get("extmetadata", {})
    license_name = meta.get("LicenseShortName", {}).get("value", "")
    url = info.get("thumburl", "")
    if (
        license_name not in cfg.COMMONS_LICENSES
        or meta.get("AttributionRequired", {}).get("value") == "true"
        or not url.startswith("https://upload.wikimedia.org/")
        or not cfg.COMMONS_RATIO[0] <= info["width"] / max(1, info["height"]) <= cfg.COMMONS_RATIO[1]
    ):
        return None, None
    raw = thumbnail(service.get(url) or b"")
    return raw, {
        "source": "Wikimedia Commons",
        "license": license_name,
        "file": name,
        "page": info.get("descriptionurl"),
    }
