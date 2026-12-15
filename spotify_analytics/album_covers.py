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
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from email.utils import parsedate_to_datetime
from threading import Event, Lock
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


def retry_seconds(headers):
    """Retry-After può essere espresso in secondi o come data HTTP."""
    value = str((headers or {}).get('Retry-After', '')).strip()
    if value.isascii() and value.isdigit() and len(value) <= 12:
        return int(value)
    try:
        return max(0, math.ceil(parsedate_to_datetime(value).timestamp() - time.time()))
    except (ValueError, TypeError, OverflowError, OSError):
        return 0


TRANSIENT = {408, 429, 500, 502, 503, 504}
MISSING_TTL = 7 * 86400
MAX_ERRORS = 6


class Paused(Exception):
    """Servizio temporaneamente escluso. L'album rimane nella coda futura."""


class Service:
    """Serializza le chiamate a un singolo servizio, senza bloccare l'altro."""
    def __init__(self, name, interval, cancel, resume_at=0):
        self.name = name
        self.base = self.interval = interval
        self.cancel = cancel
        self.lock = Lock()
        self.failures = 0
        self.next_request = time.monotonic() + max(0, resume_at - time.time())
        self.resume_at = resume_at
        self.paused = resume_at > time.time() + 60

    def slow_down(self, code, requested):
        self.failures += 1
        self.interval = min(12, max(1.2, self.interval * 1.6))
        delay = max(requested, min(60, 2 ** self.failures), math.ceil(self.interval))
        if code == 403 or requested > 60 or self.failures >= MAX_ERRORS:
            self.paused = True
            delay = max(delay, 300 if code == 403 else 60)
        self.resume_at = time.time() + delay
        self.next_request = time.monotonic() + delay
        message = 'servizio sospeso, riprova' if self.paused else 'ripresa automatica'
        print(f'{self.name} · {message} tra almeno {delay} s', flush=True)

    def get(self, url):
        with self.lock:
            if self.paused or self.cancel.is_set():
                raise Paused(self.name)
            wait = self.next_request - time.monotonic()
            if wait > 0 and self.cancel.wait(wait):
                raise Paused(self.name)
            self.next_request = time.monotonic() + self.interval
            try:
                with urlopen(Request(url, headers={'User-Agent': AGENT}), timeout=10) as res:
                    data = res.read(MAX_BYTES + 1)
                    if len(data) > MAX_BYTES:
                        raise ValueError(f'{self.name} · risposta troppo grande')
            except HTTPError as exc:
                exc.service = self.name
                if exc.code == 404 and self.name == 'Cover Art Archive':
                    data = None
                else:
                    requested = retry_seconds(exc.headers)
                    if exc.code in TRANSIENT or exc.code == 403 or requested:
                        self.slow_down(exc.code, requested)
                    raise
            except (OSError, HTTPException):
                self.slow_down(None, 0)
                raise
            self.failures = 0
            self.resume_at = 0
            self.interval = max(self.base, self.interval * 0.8)
            return data


class Client:
    def __init__(self, pauses=None):
        self.cancel = Event()
        pauses = pauses or {}
        self.mb = Service('MusicBrainz', 1.2, self.cancel, pauses.get('MusicBrainz', 0))
        self.caa = Service('Cover Art Archive', 0.5, self.cancel, pauses.get('Cover Art Archive', 0))

    def get(self, url):
        return (self.mb if url.startswith((MB, MB_RELEASE)) else self.caa).get(url)

    def search(self, endpoint, query, limit):
        url = endpoint + '?' + urlencode({'query': query, 'fmt': 'json', 'limit': limit})
        return json.loads(self.get(url))

    def lookup(self, artist, album, mbid=None):
        prefix = 'artist:' + quoted(artist) + ' AND '
        if not mbid:
            groups = self.search(MB, prefix + 'releasegroup:' + quoted(album), 10)
            mbid = match(groups, artist, album)
        try:
            if mbid:
                raw = self.get(CAA + mbid + '/front-250')
                if raw:
                    return mbid, thumbnail(raw)
            results = self.search(MB_RELEASE, prefix + 'release:' + quoted(album), 25)
            mbid, ids = editions(results, artist, album, mbid)
            for rid in ids:
                raw = self.get(CAA_RELEASE + rid + '/front-250')
                if raw:
                    return mbid, thumbnail(raw)
            return mbid, None
        except (OSError, HTTPException, ValueError, TypeError, KeyError, Paused) as exc:
            # Una rete instabile non deve far perdere l'identificativo trovato.
            exc.mbid = mbid
            raise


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


def read_map(path):
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def known_id(record):
    value = record.get('mbid')
    return value if isinstance(value, str) and ID.fullmatch(value) else None


def schedule(entries, valid, records, mode, limit):
    """Mai cercati prima degli errori. I tentativi più vecchi precedono i recenti."""
    now = time.time()
    todo = []
    skipped = 0
    for row in entries:
        token = row[0]
        if token in valid:
            continue
        record = records.get(token, {})
        status = record.get('status')
        tried = record.get('tried', 0)
        if not isinstance(tried, (int, float)):
            tried = 0
        if status == 'missing' and record.get('version') == SEARCH_VERSION and mode != 'update':
            if not tried or now - tried < MISSING_TTL:
                skipped += 1
                continue
        # sorted è stabile: a parità di priorità resta l'ordine per ascolti.
        priority = (1, tried) if status in ('missing', 'error') else (0, 0)
        todo.append((priority, row))
    todo.sort(key=lambda t: t[0])
    if skipped:
        print(f'Ricerche senza esito già effettuate: {skipped}. Per ripeterle usa --covers update.')
    return [row for _, row in todo[:limit]]


def process_queue(folder, queue, records, valid, client):
    """Due album in lavorazione, al massimo una richiesta per servizio alla volta."""
    index = folder / 'covers.json'
    pauses = folder / 'pauses.json'
    if client is None:
        previous = {k: v for k, v in read_map(pauses).items()
                    if isinstance(v, (int, float)) and math.isfinite(v) and v > time.time()}
        client = Client(previous)
    network = isinstance(client, Client)
    services = (client.mb, client.caa) if network else ()
    for service in services:
        if service.resume_at > time.time():
            left = math.ceil(service.resume_at - time.time())
            print(f'{service.name} · pausa ancora attiva per {left} s', flush=True)
    total = len(queue)
    print(f'Copertine da cercare: {total}. Ctrl+C salva i progressi e passa alla dashboard.', flush=True)
    completed = saved = 0
    retry = []
    pending = {}

    def checkpoint():
        atomic(index, json.dumps(records, ensure_ascii=False).encode())
        if network:
            delays = {s.name: s.resume_at for s in services if s.resume_at > time.time()}
            if delays or pauses.exists():
                atomic(pauses, json.dumps(delays).encode())

    def work(row):
        token, artist, album = row
        mbid = known_id(records.get(token, {}))
        try:
            return (client.lookup(artist, album, mbid) if mbid else client.lookup(artist, album))
        except (OSError, HTTPException, ValueError, TypeError, KeyError, Paused) as exc:
            return getattr(exc, 'mbid', mbid), exc

    def finish(row, result, second):
        nonlocal completed, saved
        token, artist, album = row
        mbid, raw = result
        record = dict(artist=artist, album=album, mbid=mbid, version=SEARCH_VERSION, tried=time.time())
        if isinstance(raw, Exception):
            if isinstance(raw, Paused) and not mbid:
                return
            record['status'] = 'error'
            if isinstance(raw, HTTPError):
                service = getattr(raw, 'service', 'Servizio esterno')
                record['reason'] = f'{service} · HTTP {raw.code}'
                transient = raw.code in TRANSIENT
            else:
                record['reason'] = f'{type(raw).__name__} · {raw}'
                transient = isinstance(raw, (OSError, HTTPException))
            if transient and not second:
                retry.append(row)
        elif raw:
            atomic(folder / 'images' / (token + '.webp'), raw)
            valid.add(token)
            record['status'] = 'found'
            saved += 1
        else:
            record['status'] = 'missing'
        records[token] = record
        completed += 1
        label = 'Salvata' if record['status'] == 'found' else status_text(record)
        print(f'Copertine {completed}/{total} · {artist} — {album} · {label}', flush=True)
        if completed % 10 == 0:
            checkpoint()

    def run_pass(rows, second):
        it = iter(rows)
        last_progress = time.monotonic()
        while True:
            while len(pending) < workers:
                if network and client.caa.paused:
                    break
                row = next(it, None)
                if row is None:
                    break
                if network and client.mb.paused and not known_id(records.get(row[0], {})):
                    continue
                pending[pool.submit(work, row)] = row
            if not pending:
                break
            # Il timeout breve tiene Ctrl+C reattivo anche su Windows.
            done, _ = wait(pending, timeout=0.25, return_when=FIRST_COMPLETED)
            if done:
                last_progress = time.monotonic()
            elif time.monotonic() - last_progress >= 10:
                active = ', '.join(f'{a} — {b}' for _, a, b in pending.values())
                print(f'Attendo risposta o fine pausa · {active} · Ctrl+C per proseguire con la dashboard.',
                      flush=True)
                last_progress = time.monotonic()
            for future in done:
                finish(pending.pop(future), future.result(), second)

    workers = 2 if network else 1
    with ThreadPoolExecutor(max_workers=workers) as pool:
        second = False
        try:
            run_pass(queue, False)
            if retry and network and not client.caa.paused:
                retry = [row for row in retry if not client.mb.paused or known_id(records.get(row[0], {}))]
                if retry:
                    checkpoint()
                    second = True
                    total = len(retry)
                    completed = 0
                    print(f'Secondo passaggio per {total} errori temporanei.', flush=True)
                    run_pass(retry, True)
        except KeyboardInterrupt:
            print('Ricerca interrotta. Salvo le immagini completate.', flush=True)
            if network:
                client.cancel.set()
            for future, row in list(pending.items()):
                if not future.cancel():
                    finish(row, future.result(), second)
        finally:
            checkpoint()
    left = sum(token not in valid for token, _, _ in queue)
    print(f'Nuove copertine: {saved}. Ancora senza immagine nel lotto: {left}.')
    if left and any(s.paused for s in services):
        print('Servizio temporaneamente indisponibile. Progressi salvati. Ripeti lo stesso comando più tardi.')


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
    records = {k: v for k, v in read_map(index).items() if isinstance(v, dict)}
    # Gli indici precedenti non avevano una data per ciascun album.
    if records:
        last_write = index.stat().st_mtime
        for record in records.values():
            if record.get('status') in ('missing', 'error'):
                record.setdefault('tried', last_write)
    images = folder / 'images'
    valid = {f.stem for f in images.glob('*.webp') if cached(f)}
    entries = []
    for a, b in sorted(counts, key=lambda x: (-counts[x], x)):
        token = next((k for k in image_keys(a, b, aliases) if k in valid), None)
        entries.append((token or key(a, b), a, b))
    selection = entries[:50] if mode == 'quick' else entries
    # Una miniatura copiata a mano può risolvere una ricerca fallita.
    for token, artist, album in entries:
        if token in valid:
            old = records.get(token)
            if not isinstance(old, dict) or old.get('status') != 'found':
                mbid = old.get('mbid') if isinstance(old, dict) else None
                records[token] = dict(artist=artist, album=album, status='found',
                                      mbid=mbid, version=SEARCH_VERSION)
    queue = schedule(selection, valid, records, mode, limit)
    process_queue(folder, queue, records, valid, client)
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

