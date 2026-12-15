"""Riconcilia esclusivamente le varianti di maiuscole e minuscole degli artisti."""
from collections import Counter, defaultdict
import csv
import json
import re

PROFILES = 'profili_artisti.json'
AUDIT = 'identita_artisti.csv'


def read_profiles(path):
    """Ogni grafia esplicita rimanda a un solo profilo. Nessun accesso alla rete."""
    if not path.is_file():
        return {}
    raw = json.loads(path.read_text(encoding='utf-8-sig'))
    if not isinstance(raw, dict):
        raise ValueError(f'{path}: atteso un oggetto JSON indicizzato per URI artista.')
    profiles = {}
    for uri, entry in raw.items():
        if not re.fullmatch(r'spotify:artist:[A-Za-z0-9]{22}', uri) or not isinstance(entry, dict):
            raise ValueError(f'{path}: profilo non valido per {uri}.')
        name, variants = entry.get('nome'), entry.get('varianti')
        if not isinstance(name, str) or not name.strip() or not isinstance(variants, list):
            raise ValueError(f'{path}: controlla nome e varianti di {uri}.')
        for label in [name, *variants]:
            if not isinstance(label, str) or label.lower() != name.lower():
                raise ValueError(f'{path}: le varianti di {name} possono cambiare solo nelle maiuscole.')
            if label in profiles and profiles[label][0] != uri:
                raise ValueError(f'{path}: la grafia {label} è assegnata a più profili.')
            profiles[label] = (uri, name)
    return profiles


def resolve(rows, folder, audit=None):
    """Applica le grafie verificate, poi valuta gli URI condivisi sullo storico intero."""
    profiles = read_profiles(folder / PROFILES)
    count, tracks = Counter(), defaultdict(set)
    for name, uri in rows:
        if name and name.strip():
            count[name] += 1
            tracks[name].add(uri)
    buckets = defaultdict(list)
    for name in sorted(count):
        buckets[name.lower()].append(name)
    labels = {name: official for name, (_, official) in profiles.items()}
    for names in buckets.values():
        if len(names) == 1 and names[0] not in profiles:
            continue
        # I profili verificati sono già raggruppati. Si collegano le altre
        # grafie solo attraverso codici di brano identici.
        graph = {labels.get(n, n): set() for n in names}
        by_uri = defaultdict(set)
        for name in names:
            node = labels.get(name, name)
            for uri in tracks[name]:
                by_uri[uri].add(node)
        for nodes in by_uri.values():
            if len(nodes) > 1:
                for node in nodes:
                    graph[node].update(nodes)
        seen, reasons = set(), {}
        for node in graph:
            if node in seen:
                continue
            component, todo = set(), [node]
            while todo:
                current = todo.pop()
                if current not in component:
                    component.add(current)
                    todo.extend(graph[current] - component)
            seen.update(component)
            verified = component.intersection(profiles)
            if len(verified) > 1:
                # Una grafia incerta non deve fare da ponte fra due ID distinti.
                for member in component:
                    reasons[member] = 'Conflitto tra profili verificati'
            elif len(component) > 1:
                chosen = next(iter(verified)) if verified else min(component, key=lambda x: (-count[x], x))
                for member in component:
                    labels[member] = chosen
                    reasons[member] = 'URI brano condiviso'
        if audit is not None:
            frequency = Counter(u for name in names for u in tracks[name])
            totals = Counter()
            for name in names:
                totals[labels.get(name, name)] += count[name]
            known = Counter(profiles[n][0] for n in names if n in profiles)
            for name in names:
                display = labels.get(name, name)
                uri, node = profiles.get(name, ('', name))
                if node in reasons:
                    reason = reasons[node]
                elif not uri:
                    reason = 'Evidenza insufficiente'
                elif known[uri] > 1:
                    reason = 'Stesso profilo Spotify'
                elif len(known) > 1:
                    reason = 'Profili Spotify diversi'
                else:
                    reason = 'Profilo verificato'
                shared = sum(frequency[u] > 1 for u in tracks[name])
                audit.append([name, display, count[name], totals[display], uri, shared, reason])
    return {name: display for name, display in labels.items() if name != display}


def write_audit(path, rows):
    def safe(x):
        return "'" + x if isinstance(x, str) and x.lstrip().startswith(('=', '+', '-', '@')) else x
    with path.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.writer(stream, delimiter=';')
        writer.writerow(['Nome nello storico', 'Nome in dashboard', 'Riproduzioni originali',
                         'Riproduzioni in scheda', 'URI artista verificato', 'URI brano condivisi', 'Criterio'])
        writer.writerows([safe(x) for x in row] for row in rows)
