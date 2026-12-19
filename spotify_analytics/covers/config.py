"""Parametri delle copertine. Tempi in secondi, dimensioni in byte o pixel.

Le costanti di versione fanno parte del formato dei dati già salvati.
Cambiarle solo quando è necessario ripetere una ricerca precedente.
"""

import re

AGENT = "SpotifyListeningAnalytics/1.0 (https://github.com/LeonardoPerin97/spotify_listening_analytics)"
MB = "https://musicbrainz.org/ws/2/release-group/"
MB_RELEASE = "https://musicbrainz.org/ws/2/release/"
CAA = "https://coverartarchive.org/release-group/"
CAA_RELEASE = "https://coverartarchive.org/release/"
ID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")

# Un intervallo per servizio, condiviso dalle richieste dello stesso lotto.
MB_INTERVAL = 1.2
CAA_INTERVAL = 0.5
HTTP_TIMEOUT = 10
IMAGE_TIMEOUT = 20  # le miniature possono passare per più reindirizzamenti
MAX_BYTES = 2_000_000
TRANSIENT = frozenset({408, 429, 500, 502, 503, 504})
MAX_ERRORS = 3  # errori consecutivi di un servizio
MAX_PASSES = 3  # passaggi per album, compreso il primo
MAX_WAIT = 30  # oltre questo Retry-After si rinvia la ripresa
MAX_BACKOFF = 300
FORBIDDEN_PAUSE = 300
SUSPEND_PAUSE = 60
SLOW_INTERVAL = 1.2
INTERVAL_CAP = 12
INTERVAL_GROWTH = 1.6
INTERVAL_RECOVERY = 0.8

WORKERS = 2
POLL_INTERVAL = 0.25
HEARTBEAT = 20
CHECKPOINT_EVERY = 500
PROGRESS_EVERY = 10
QUICK_TOP = 50
STATUS_TOPS = (QUICK_TOP, 500, 2000)
SEARCH_VERSION = 3
MISSING_TTL = 7 * 86400
GROUP_LIMIT = 10
RELEASE_LIMIT = 25
EDITION_LIMIT = 3

FRONT_SIZE = 250
THUMB_SIZE = 128
WEBP_QUALITY = 80
MAX_WEBP_BYTES = 100_000
MAX_LOCAL_BYTES = 15_000_000
MAX_PIXELS = 4_000_000
IMAGE_FORMATS = ("JPEG", "PNG", "WEBP")
LOCAL_EXTENSIONS = frozenset({".jpeg", ".jpg", ".webp", ".png"})
