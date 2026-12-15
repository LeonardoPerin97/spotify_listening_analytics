"""Copertine locali per la scheda artista. La rete si usa solo su richiesta."""
import base64
import csv
import hashlib
import io
import json
import math
import re
import sys
import tempfile
from pathlib import Path
import time
import unicodedata
from collections import Counter
from http.client import HTTPException
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

AGENT = 'SpotifyListeningAnalytics/1.0 (https://github.com/LeonardoPerin97/spotify_listening_analytics)'
MB = 'https://musicbrainz.org/ws/2/release-group/'
CAA = 'https://coverartarchive.org/release-group/'
MAX_BYTES = 2_000_000


def key(artist, album):
    """Stessa identità esatta del report, indipendente dall'ordine degli eventi."""
    raw = json.dumps([artist, album], ensure_ascii=False).encode('utf-8')
    return hashlib.sha256(raw).hexdigest()


def atomic(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
        stage = Path(tmp) / 'pending'
        stage.write_bytes(content)
        stage.replace(path)


def thumbnail(raw):
    from PIL import Image
    try:
        with Image.open(io.BytesIO(raw), formats=['JPEG', 'PNG', 'WEBP']) as img:
            if img.width * img.height > 4_000_000:
                raise ValueError('Immagine troppo grande')
            img.thumbnail((128, 128))
            buffer = io.BytesIO()
            img.convert('RGB').save(buffer, format='WEBP', quality=80)
            return buffer.getvalue()
    except (OSError, Image.DecompressionBombError) as exc:
        raise ValueError('Immagine illeggibile') from exc


def cached(path):
    try:
        if path.stat().st_size > 100_000:
            return None
        raw = path.read_bytes()
        if raw[:4] == b'RIFF' and raw[8:12] == b'WEBP' and int.from_bytes(raw[4:8], 'little') + 8 == len(raw):
            return raw
    except OSError:
        pass
    return None


def image_keys(artist, album, aliases):
    """Priorità al nome mostrato, poi alle miniature con le vecchie grafie."""
    yield key(artist, album)
    for original, display in aliases.items():
        if artist == display:
            yield key(original, album)


def embedded(folder, albums, aliases=None):
    """Solo i file delle edizioni incluse nello storico in uso."""
    images = folder / 'images'
    if not images.is_dir():
        return {}
    names = {p.stem for p in images.glob('*.webp')}
    out = {}
    for i, (album, artist) in enumerate(albums):
        for token in image_keys(artist, album, aliases or {}):
            if token in names:
                raw = cached(images / (token + '.webp'))
                if raw:
                    out[i] = base64.b64encode(raw).decode('ascii')
                    break
    return out


def norm(name):
    value = unicodedata.normalize('NFKC', name).casefold().replace('’', "'")
    return ' '.join(value.split())


def quoted(name):
    return '"' + name.replace('\\', '\\\\').replace('"', '\\"') + '"'


ID = re.compile(r'[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}')
MB_RELEASE = 'https://musicbrainz.org/ws/2/release/'
CAA_RELEASE = 'https://coverartarchive.org/release/'
SEARCH_VERSION = 2


def same_record(row, artist, album):
    credit = ''.join((c.get('name') or c['artist']['name']) + c.get('joinphrase', '')
                     for c in row.get('artist-credit', []))
    return (ID.fullmatch(row['id']) and norm(row['title']) == norm(album)
            and norm(credit) == norm(artist))


def match(payload, artist, album):
    matches = {r['id'] for r in payload['release-groups'] if same_record(r, artist, album)}
    return next(iter(matches)) if len(matches) == 1 else None


def editions(payload, artist, album, mbid):
    """Solo edizioni ufficiali con stessi crediti e titolo, appartenenti a un unico gruppo."""
    choices = {}
    for row in payload['releases']:
        gid = row.get('release-group', {}).get('id', '')
        if not ID.fullmatch(gid) or (mbid and gid != mbid):
            continue
        if row.get('status') == 'Official' and same_record(row, artist, album):
            choices.setdefault(gid, {})[row['id']] = None
    if len(choices) != 1:
        return mbid, []
    gid = next(iter(choices))
    return gid, list(choices[gid])[:3]


class Client:
    def __init__(self):
        self.next_search = 0
        self.mb_interval = 1.2

    def get(self, url):
        is_mb = url.startswith((MB, MB_RELEASE))
        service = 'MusicBrainz' if is_mb else 'Cover Art Archive'
        for attempt in range(3):
            if is_mb:
                time.sleep(max(0, self.next_search - time.monotonic()))
                self.next_search = time.monotonic() + self.mb_interval
            try:
                with urlopen(Request(url, headers={'User-Agent': AGENT}), timeout=15) as res:
                    data = res.read(MAX_BYTES + 1)
                    if len(data) > MAX_BYTES:
                        raise ValueError(f'{service} · risposta troppo grande')
                    if is_mb:
                        self.mb_interval = max(1.2, self.mb_interval * 0.85)
                    return data
            except HTTPError as exc:
                exc.service = service
                if exc.code == 404 and not is_mb:
                    return None
                # Mantieni un ritmo più lento anche passando all'album successivo.
                if is_mb and exc.code in (429, 503):
                    self.mb_interval = min(12.0, self.mb_interval * 2)
                    self.next_search = time.monotonic() + self.mb_interval
                delay = (exc.headers or {}).get('Retry-After', '')
                requested = int(delay) if delay.isdigit() else 0
                if requested > 60:
                    exc.defer = True
                    raise
                if attempt == 2 or exc.code not in (429, 500, 502, 503, 504):
                    if requested:
                        exc.defer = True
                    raise
                seconds = max(5 * 3 ** attempt, requested)
                if is_mb:
                    seconds = max(seconds, math.ceil(self.mb_interval))
                print(f'{service} · HTTP {exc.code} · nuovo tentativo tra {seconds} s', flush=True)
                time.sleep(seconds)

    def search(self, endpoint, query, limit):
        url = endpoint + '?' + urlencode({'query': query, 'fmt': 'json', 'limit': limit})
        return json.loads(self.get(url))

    def lookup(self, artist, album):
        prefix = 'artist:' + quoted(artist) + ' AND '
        groups = self.search(MB, prefix + 'releasegroup:' + quoted(album), 10)
        mbid = match(groups, artist, album)
        if mbid:
            raw = self.get(CAA + mbid + '/front-250')
            if raw:
                return mbid, thumbnail(raw)
        # Il titolo dell'edizione può differire da quello del gruppo. La copertina
        # della singola edizione può esserci anche se al gruppo non è assegnata.
        results = self.search(MB_RELEASE, prefix + 'release:' + quoted(album), 25)
        mbid, ids = editions(results, artist, album, mbid)
        for rid in ids:
            raw = self.get(CAA_RELEASE + rid + '/front-250')
            if raw:
                return mbid, thumbnail(raw)
        return mbid, None


def status_text(record):
    if not isinstance(record, dict):
        return 'Da cercare'
    if record.get('status') == 'missing':
        if record.get('version') != SEARCH_VERSION:
            return 'Non trovata con la ricerca precedente'
        return ('Album identificato, copertina non disponibile' if record.get('mbid')
                else 'Nessuna corrispondenza univoca su MusicBrainz')
    if record.get('status') == 'error':
        return 'Da riprovare · ' + record.get('reason', 'errore di rete')
    return 'Da cercare'


def safe_cell(value):
    return "'" + value if value.lstrip().startswith(('=', '+', '-', '@')) else value


def sync(folder, events, mode, artist_filter=None, limit=None, client=None, aliases=None):
    """Eventi già convalidati dal preparatore. Un file per album, ripresa per chiave."""
    from PIL import features
    if not features.check('webp'):
        raise RuntimeError('Pillow senza supporto WebP')
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(errors='replace')
    aliases = aliases or {}
    counts = Counter((aliases.get(artist, artist), album) for _, (_, _, _, _, artist, album) in events
                     if artist and album)
    if artist_filter:
        query = aliases.get(artist_filter, artist_filter)
        matches = {a for a, _ in counts if norm(a) == norm(query)}
        if query in matches:
            matches = {query}
        elif len(matches) > 1:
            print('Più profili corrispondenti. Indica il nome esatto con --artist.')
            return
        counts = {k: v for k, v in counts.items() if k[0] in matches}
    if not counts:
        print('Nessun album corrispondente. Controlla il nome dell’artista.')
        return
    folder = folder.resolve()
    index = folder / 'covers.json'
    try:
        records = json.loads(index.read_text(encoding='utf-8'))
        if not isinstance(records, dict):
            records = {}
    except (OSError, ValueError):
        records = {}
    client = client or Client()
    images = folder / 'images'
    valid = {f.stem for f in images.glob('*.webp') if cached(f)}
    entries = []
    for a, b in sorted(counts, key=lambda x: (-counts[x], x)):
        token = next((k for k in image_keys(a, b, aliases) if k in valid), None)
        entries.append((token or key(a, b), a, b))
    selection = entries[:50] if mode == 'quick' else entries
    queue = [(k, a, b) for k, a, b in selection if k not in valid]
    # Una miniatura copiata a mano può risolvere una ricerca fallita.
    for token, artist, album in entries:
        if token in valid:
            old = records.get(token)
            if not isinstance(old, dict) or old.get('status') != 'found':
                mbid = old.get('mbid') if isinstance(old, dict) else None
                records[token] = dict(artist=artist, album=album, status='found',
                                      mbid=mbid, version=SEARCH_VERSION)
    # "all" riprende la scansione senza ripetere i mancanti già verificati.
    if mode == 'all':
        queue = [row for row in queue if not isinstance(records.get(row[0]), dict)
                 or records[row[0]].get('status') != 'missing'
                 or records[row[0]].get('version') != SEARCH_VERSION]
    if mode == 'update':
        # Prima gli album mai cercati, poi i tentativi precedenti non riusciti.
        queue.sort(key=lambda row: row[0] in records)
    queue = queue[:limit]
    print(f'Copertine da cercare: {len(queue)}. Ctrl+C salva i progressi e passa alla dashboard.', flush=True)
    failures = 0
    try:
        for i, (token, artist, album) in enumerate(queue, 1):
            stop, reason = False, None
            try:
                mbid, raw = client.lookup(artist, album)
                if raw:
                    atomic(images / (token + '.webp'), raw)
                    valid.add(token)
                status = 'found' if raw else 'missing'
                failures = 0
            except (OSError, HTTPException, ValueError, TypeError, KeyError) as exc:
                mbid, status = None, 'error'
                failures += 1
                if isinstance(exc, HTTPError):
                    service = getattr(exc, 'service', 'Servizio esterno')
                    reason = f'{service} · HTTP {exc.code}'
                    stop = exc.code in (403, 429) or getattr(exc, 'defer', False)
                else:
                    reason = f'{type(exc).__name__} · {exc}'
            record = dict(artist=artist, album=album, status=status, mbid=mbid, version=SEARCH_VERSION)
            if reason:
                record['reason'] = reason
            records[token] = record
            label = 'Salvata' if status == 'found' else status_text(record)
            print(f'Copertine {i}/{len(queue)} · {artist} — {album} · {label}', flush=True)
            if stop:
                print('Ricerca sospesa dal servizio. Riprova più tardi.')
                break
            if i % 25 == 0:
                atomic(index, json.dumps(records, ensure_ascii=False).encode())
            if failures >= 3:
                print('Ricerca sospesa dopo tre errori consecutivi. Riprova più tardi.')
                break
    except KeyboardInterrupt:
        print('Ricerca interrotta. Le copertine già scaricate restano disponibili.')
    atomic(index, json.dumps(records, ensure_ascii=False).encode())
    missing = io.StringIO(newline='')
    writer = csv.writer(missing)
    writer.writerow(['Artista', 'Album', 'File WebP', 'Stato'])
    for token, artist, album in entries:
        if token not in valid:
            info = records.get(token)
            reason = status_text(info)
            writer.writerow([safe_cell(artist), safe_cell(album), token + '.webp', reason])
    atomic(folder / 'missing_covers.csv', missing.getvalue().encode('utf-8-sig'))
    if mode == 'quick':
        present = sum(k in valid for k, _, _ in selection)
        print(f'Copertine Top {len(selection)}: {present}/{len(selection)}.')
    if mode != 'quick' or len(entries) > len(selection):
        label = 'artista selezionato' if artist_filter else 'intero storico'
        print(f'Copertine disponibili ({label}): {sum(k in valid for k, _, _ in entries)}/{len(entries)}.')

