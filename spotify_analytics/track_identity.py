"""Identità dei brani sullo storico intero. Nessuna chiamata di rete."""
import csv
import json
import re
import unicodedata
from collections import defaultdict, Counter
from statistics import median

from .history_schema import digest, valid_track

CREDITS = 'crediti_brani.json'
DURATIONS = 'durate_brani.json'
AUDIT = 'identita_brani.csv'
TOLERANCE_MS = 3000


def title_key(title):
    """Chiave di confronto. Mantiene lettere, cifre, simboli e testo tra parentesi."""
    if title == '(Titolo non disponibile)':
        return ''
    text = unicodedata.normalize('NFD', title.casefold())
    return ''.join(ch for ch in text
                   if not ch.isspace() and not unicodedata.combining(ch)
                   and not unicodedata.category(ch).startswith('P') and ch not in 'ʼʻ')


def stable_duration(values):
    """Mediana della finestra più popolata di 250 ms, se ha maggioranza assoluta."""
    values = sorted(values)
    start = left = right = 0
    for end, x in enumerate(values, 1):
        while x - values[start] > 250:
            start += 1
        if end - start >= right - left:
            left, right = start, end
    if right - left < 2 or 2 * (right - left) <= len(values):
        return None
    ms = median(values[left:right])
    return ms if ms >= 30000 else None


def write_durations(path, samples, files):
    durations = {uri: d for uri, values in samples.items()
                 if (d := stable_duration(values)) is not None}
    path.write_text(json.dumps({'sources': sorted(files.values()), 'ms': durations},
                               ensure_ascii=False, sort_keys=True), encoding='utf-8')


def read_credits(path):
    """Verifica il formato e confronta i crediti come insiemi di nomi."""
    credits = {}
    if path.exists():
        raw = json.loads(path.read_text(encoding='utf-8-sig'))
        if not isinstance(raw, dict):
            raise ValueError(f'{path}: atteso un oggetto JSON indicizzato per URI.')
        for uri, names in raw.items():
            if (not valid_track(uri) or not isinstance(names, list) or not names
                    or any(not isinstance(n, str) or not n.strip() for n in names)):
                raise ValueError(f'{path}: elenco artisti non valido per {uri}.')
            credits[uri] = tuple(sorted(set(names)))
    return credits


def read_evidence(source, folder):
    """I nomi dipendono dall'URI. Le stime valgono solo per lo storico che le ha prodotte."""
    credits = read_credits(folder / CREDITS)
    path = source.with_name(DURATIONS)
    if path.exists():
        data = json.loads(path.read_text(encoding='utf-8-sig'))
        if not isinstance(data, dict) or not isinstance(data.get('ms'), dict):
            raise ValueError(f'{path}: formato delle durate non valido.')
        if not isinstance(data.get('sources'), list):
            raise ValueError(f'{path}: impronte dei dati mancanti.')
        if digest(source) in data['sources']:
            if any(type(x) not in (int, float) or not 30000 <= x < float('inf')
                   for x in data['ms'].values()):
                raise ValueError(f'{path}: durata non valida.')
            return credits, data['ms']
    return credits, None


# Solo segnali espliciti. Evita ad esempio di interpretare "Live Forever" come concerto.
VERSIONS = {
    'live': re.compile(r'\blive (?:at|from|in|on)\b|(?:^|[-–(\[])\s*live\s*(?:$|[!)\]])|\blive$', re.I),
    'acustica': re.compile(r'\b(?:acoustic|unplugged)\b', re.I),
    'remix': re.compile(r'\bremix(?:es|ed)?\b', re.I),
}


def version(title, album):
    # Una raccolta di B-side e remix può includere anche le versioni originali.
    if re.search(r'\bb[- ]?sides?\s*(?:&|and|/)\s*remixes\b', album, re.I):
        album = ''
    return tuple(tag for tag, pattern in VERSIONS.items()
                 if pattern.search(title) or pattern.search(album))


def split_durations(ids, durations):
    """Evita che una durata ignota o intermedia colleghi due registrazioni incompatibili."""
    known = sorted((durations[i], i) for i in ids if i in durations)
    if not known or known[-1][0] - known[0][0] <= TOLERANCE_MS:
        return [ids]
    blocks = []
    for ms, i in known:
        if not blocks or ms - durations[blocks[-1][0]] > TOLERANCE_MS:
            blocks.append([])
        blocks[-1].append(i)
    return blocks + [[i] for i in ids if i not in durations]


def partition(by_label, tracks, names, estimates, preferred):
    """Dividi ciascuna coppia titolo–artista e prepara le etichette per le omonimie."""
    groups = []
    notes = defaultdict(list)
    qualifiers = {}
    missing = candidates = conflicts = 0
    for (key, artist), ids in by_label.items():
        if len(ids) == 1:
            groups.append(ids)
            continue
        buckets = defaultdict(list)
        labels = []
        incomplete = not key or not artist.strip() or artist == '(Artista non disponibile)'
        if not incomplete:
            candidates += len(ids)
        for i in ids:
            if incomplete:
                notes[i].append('Metadati incompleti')
                groups.append([i])
                labels.append(([i], preferred[i]))
            elif i not in names:
                missing += 1
                notes[i].append('Crediti mancanti')
                groups.append([i])
                labels.append(([i], preferred[i]))
            else:
                buckets[names[i], version(tracks[i][1], preferred[i])].append(i)
        distinct_credits = len({key[0] for key in buckets}) > 1
        distinct_versions = len({key[1] for key in buckets}) > 1
        for (credit, tags), members in buckets.items():
            parts = split_durations(members, estimates)
            conflicts += int(len(parts) > 1)
            other_names = [n for n in credit if n != artist]
            for part in parts:
                part.sort()
                groups.append(part)
                label = []
                if distinct_credits:
                    if other_names:
                        label.append('con ' + ', '.join(other_names))
                    for i in part:
                        notes[i].append('Crediti distinti')
                if distinct_versions:
                    if tags:
                        label.append(', '.join(tags))
                    for i in part:
                        notes[i].append('Versioni distinte')
                if len(parts) > 1:
                    label.append(preferred[part[0]])
                    for i in part:
                        notes[i].append('Durate incompatibili' if i in estimates else 'Durata ambigua')
                labels.append((part, ' · '.join(label)))
        # Anche in assenza di crediti le voci devono poter essere distinte senza codici.
        repeated = Counter(label for _, label in labels)
        numbers = Counter()
        for part, label in labels:
            if repeated[label] > 1:
                numbers[label] += 1
                label = (label + ' · ' if label else '') + 'edizione ' + str(numbers[label])
            if label:
                qualifiers[min(part)] = label

    stats = dict(candidates=candidates, missing=missing, conflicts=conflicts)
    return groups, notes, qualifiers, stats


def group_tracks(tracks, events, albums, credits, durations, audit=None):
    """Riassegna soltanto l'indice brano, conservando la provenienza delle edizioni."""
    by_label = defaultdict(list)
    names, estimates = {}, {}
    for i, (uri, title, artist) in enumerate(tracks):
        by_label[title_key(title), artist].append(i)
        if uri in credits:
            names[i] = credits[uri]
        if durations and uri in durations:
            estimates[i] = durations[uri]

    # Conteggi storici usati per il registro e per distinguere registrazioni omonime.
    plays = Counter()
    elapsed = Counter()
    last = {}
    album_scores = defaultdict(dict)
    for position, row in enumerate(events):
        i, album = row[3], row[5]
        plays[i] += 1
        elapsed[i] += row[2]
        last[i] = position
        count, ms, _ = album_scores[i].get(album, (0, 0, 0))
        album_scores[i][album] = (count + 1, ms + row[2], position)
    preferred = {i: albums[max(v, key=v.get)][0] for i, v in album_scores.items()}

    groups, notes, qualifiers, stats = partition(by_label, tracks, names, estimates, preferred)
    result, variants, details, index = [], {}, {}, {}
    for g, members in enumerate(sorted(groups, key=min)):
        first = members[0]
        # La grafia resta leggibile e stabile anche cambiando il periodo.
        main = max(members, key=lambda i: (plays[i], elapsed[i], last[i]))
        result.append(tracks[main])
        if first in qualifiers:
            details[g] = qualifiers[first]
        if len(members) > 1:
            variants[g] = [tracks[i][0] for i in members]
        for offset, i in enumerate(members):
            index[i] = g, offset
            if audit is not None:
                uri, title, artist = tracks[i]
                status = 'Unito' if len(members) > 1 else 'Separato' if notes[i] else 'Unico'
                audit.append([g + 1, uri, artist, title, preferred[i], plays[i], len(members),
                              json.dumps(names[i], ensure_ascii=False) if i in names else '',
                              estimates.get(i, ''), status, ' · '.join(notes[i]), tracks[main][1]])
    for row in events:
        g, offset = index[row[3]]
        row[3] = g
        if g in variants:
            row.append(offset)
    return dict(tracks=result, trackUris=variants, trackDetails=details,
                identity=dict(uris=len(tracks), hasDurations=durations is not None, **stats))


def write_audit(path, rows):
    def safe(value):
        if isinstance(value, str) and value.lstrip().startswith(('=', '+', '-', '@')):
            return "'" + value
        return value
    with path.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.writer(stream, delimiter=';')
        writer.writerow(['Gruppo', 'URI', 'Artista album', 'Titolo', 'Album prevalente URI',
                         'Riproduzioni URI', 'URI nel gruppo', 'Artisti accreditati',
                         'Durata stabile ms', 'Esito', 'Motivo separazione nella coppia',
                         'Titolo in dashboard'])
        writer.writerows([safe(value) for value in row] for row in rows)
