#!/usr/bin/env python3
"""Genera una dashboard HTML interattiva della cronologia musicale Spotify.

Installazione (Python >= 3.9):
    python -m pip install -r requirements.txt

Esecuzione dalla cartella del progetto:
    python -m spotify_analytics.build_dashboard  # CSV se presente, altrimenti SQLite
    python -m spotify_analytics.build_dashboard "data/processed/streaming_history_musicale.csv"
    python -m spotify_analytics.build_dashboard "data/processed/streaming_history_musicale.sqlite3"
    python -m spotify_analytics.build_dashboard "altro.sqlite3" --output "reports/spotify_dashboard.html"

CSV e SQLite sono letti senza modificarli. Il report include dati e libreria grafica
Plotly: una volta generato funziona offline, anche senza Python o server.
Non esporta IP, piattaforma o paese. I dati musicali restano comunque personali.
"""
import argparse
from . import artist_identity, covers as artwork
from .covers.images import artist_photos, track_artwork
from .covers.album_choice import read_catalog, reference_albums
from . import track_identity as identity
import csv
import json
import sqlite3
from contextlib import closing
from datetime import datetime, timedelta, timezone as utc_timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
from .history_schema import FIELDS, valid_track
import re
import tempfile


def default_input():
    """Preferisce il CSV prodotto dal preparatore; SQLite è l'alternativa."""
    folder = ROOT / 'data' / 'processed'
    csv_path = folder / 'streaming_history_musicale.csv'
    return csv_path if csv_path.is_file() else folder / 'streaming_history_musicale.sqlite3'


def read_rows(path):
    """Restituisce (riferimento diagnostico, sei valori) da CSV o SQLite.

    CSV: virgola, UTF-8 con o senza BOM, virgolette standard. Le colonne
    vengono selezionate per nome, non per posizione; quelle extra sono ignorate.
    SQLite: tabella streaming_history aperta in sola lettura, ordine rowid.
    Non rimuove duplicati: la preparazione ha già deciso quali conservare.
    """
    if not path.is_file():
        raise FileNotFoundError(f'File di input non trovato: {path}')
    suffix = path.suffix.lower()
    if suffix == '.csv':
        with path.open('r', encoding='utf-8-sig', newline='') as f:
            reader = csv.DictReader(f, strict=True)
            headers = reader.fieldnames or []
            if len(headers) != len(set(headers)):
                raise ValueError('CSV: intestazioni duplicate.')
            missing = set(FIELDS) - set(headers)
            if missing:
                raise ValueError('CSV: colonne mancanti: ' + ', '.join(sorted(missing)))
            for row in reader:
                loc = f'CSV, riga {reader.line_num}'
                if None in row or any(v is None for v in row.values()):
                    raise ValueError(f'{loc}: numero di colonne non valido.')
                try:
                    ms = int(row['ms_played'])
                except ValueError as exc:
                    raise ValueError(f'{loc}: ms_played deve essere un intero.') from exc
                yield loc, tuple(ms if k == 'ms_played' else row[k] for k in FIELDS)
    elif suffix in {'.sqlite3', '.sqlite', '.db'}:
        with closing(sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True)) as conn:
            columns = {r[1] for r in conn.execute('PRAGMA table_info(streaming_history)')}
            missing = set(FIELDS) - columns
            if missing:
                raise ValueError('SQLite: tabella streaming_history assente o colonne mancanti: ' + ', '.join(sorted(missing)))
            query = 'SELECT rowid, ' + ', '.join(FIELDS) + ' FROM streaming_history ORDER BY rowid'
            for rowid, *row in conn.execute(query):
                yield f'SQLite, rowid {rowid}', row
    else:
        raise ValueError('Formato non supportato: usa .csv, .sqlite3, .sqlite o .db.')


def load_data(path, timezone, audit=None, artist_audit=None):
    """Valida gli eventi e costruisce lo stesso payload per entrambi i formati.

    Ogni evento diventa [indice giorno, ora locale, millisecondi, id brano,
    id artista, id album, id sessione stimata, indice edizione facoltativo].
    Brani: vedi track_identity.py; artisti: vedi artist_identity.py; album: coppia (artista, titolo album).
    Il nome più recente associato a un URI è usato come etichetta del brano.
    Non si aggregano o rimuovono eventi, nemmeno se sembrano identici.
    """
    zone = ZoneInfo(timezone)
    parsed = []
    for loc, (ts, ms, uri, title, artist, album) in read_rows(path):
        if type(ms) is not int or ms <= 0 or not valid_track(uri):
            raise ValueError(f'{loc}: record non musicale o durata non positiva; rigenerare i dati puliti.')
        try:
            stamp = datetime.fromisoformat(ts.replace('Z', '+00:00'))
            if stamp.tzinfo is None or stamp.utcoffset() is None:
                raise ValueError('fuso orario assente')
            stamp = stamp.astimezone(utc_timezone.utc)
        except (ValueError, AttributeError, TypeError, OverflowError) as exc:
            raise ValueError(f'{loc}: timestamp ISO 8601 non valido o senza fuso.') from exc
        if any(v is not None and not isinstance(v, str) for v in (title, artist, album)):
            raise ValueError(f'{loc}: metadati musicali non testuali.')
        parsed.append((stamp, ms, uri, title, artist, album))
    if not parsed:
        raise ValueError('Il file non contiene ascolti musicali.')
    # Ordinamento stabile per istante UTC effettivo, non per stringa ISO.
    # A parità di timestamp resta l'ordine originale del file/rowid.
    parsed.sort(key=lambda row: row[0])
    aliases = artist_identity.resolve(((row[4], row[2]) for row in parsed),
                                      ROOT / 'data/processed', artist_audit)
    artists, tracks, albums = [], [], []
    artist_ids, track_ids, album_ids = {}, {}, {}
    events = []
    first_day = last_day = None
    total_ms = 0

    def get_id(key, mapping, values, label):
        """Assegna un indice alla prima occorrenza della chiave."""
        if key not in mapping:
            mapping[key] = len(values)
            values.append(label)
        return mapping[key]

    previous_end = None
    session_id = 0
    sessions = {15: 1, 30: 1, 60: 1}
    for stamp, ms, uri, title, artist, album in parsed:
        # L'inizio è stimato dalla durata. Operiamo in UTC anche a cavallo del cambio d'ora.
        if previous_end is not None:
            elapsed_ms = (stamp - previous_end) / timedelta(milliseconds=1)
            for gap in sessions:
                if elapsed_ms - ms >= gap * 60000:
                    sessions[gap] += 1
            session_id = sessions[30] - 1
        previous_end = stamp
        local = stamp.astimezone(zone)
        day = local.date()
        if first_day is None:
            first_day = day
        last_day = day
        artist = aliases.get(artist, artist) or '(Artista non disponibile)'
        album = album or '(Album non disponibile)'
        title = title or '(Titolo non disponibile)'
        ai = get_id(artist, artist_ids, artists, artist)
        ti = get_id(uri, track_ids, tracks, [uri, title, artist])
        tracks[ti] = [uri, title, artist]
        li = get_id((artist, album), album_ids, albums, [album, artist])
        events.append([(day - first_day).days, local.hour, ms, ti, ai, li, session_id])
        total_ms += ms
    credits, durations = identity.read_evidence(Path(path), ROOT / 'data/processed')
    credits = {uri: tuple(sorted({aliases.get(n, n) for n in names}))
               for uri, names in credits.items()}
    grouped = identity.group_tracks(tracks, events, albums, credits, durations, audit)
    return dict(first=first_day.isoformat(), last=last_day.isoformat(), zone=timezone,
                artists=artists, albums=albums, events=events, artistAliases=aliases, **grouped,
                totalMs=total_ms, sessionCounts=sessions)


def script_json(data):
    """Serializza senza permettere a un titolo musicale di chiudere il tag script."""
    return (json.dumps(data, ensure_ascii=False, separators=(',', ':'))
            .replace('<', '\\u003c').replace('>', '\\u003e').replace('&', '\\u0026')
            .replace('\u2028', '\\u2028').replace('\u2029', '\\u2029'))


def build_report(data, output):
    """Incorpora CSS, JavaScript, Plotly e dati in un unico HTML portatile."""
    from plotly.offline import get_plotlyjs

    data = data.copy()
    aliases = data.pop('artistAliases', {})
    folder = ROOT / 'data/covers'
    covers = artwork.embedded(folder, data['albums'], aliases)
    direct, choices = track_artwork(folder, data, aliases, covers)
    formats = read_catalog(folder, aliases, data['albums'])
    backups = {}
    references = reference_albums(data, formats, choices, covers=covers, backups=backups)
    if backups:
        data['trackBackupAlbums'] = backups
    if references:
        data['trackReferenceAlbums'] = references
        print(f"Brani con album di riferimento automatico: {len(references)}")
    photos = artist_photos(folder, data.get('artists', []), aliases)
    if photos:
        data['artistPhotos'] = photos
        print(f"Foto degli artisti incorporate: {len(photos)}")
    if direct:
        data['trackCovers'] = direct
        print(f"Copertine personali dei brani: {len(direct)}")
    if choices:
        data['trackCoverAlbums'] = choices
        print(f"Brani con copertina di un album scelto: {len(choices)}")
    if covers:
        data = dict(data, covers=covers)
        print(f"Copertine incorporate: {len(covers)}")
    assets = ROOT / 'analytics_assets'
    template = (assets / 'dashboard.html').read_text(encoding='utf-8')
    scripts = sorted(assets.glob('[0-9][0-9]_*.js'))
    if not scripts or scripts[0].name != '00_data.js' or scripts[-1].name != '90_navigation.js':
        raise ValueError('Moduli della dashboard mancanti o in ordine errato.')
    replacements = {
        '<!-- CSS -->': (assets / 'dashboard.css').read_text(encoding='utf-8'),
        '/* PLOTLY */': get_plotlyjs(),
        '/* DATA */': 'const DATA = ' + script_json(data) + ';',
        '/* APP */': '\n'.join(p.read_text(encoding='utf-8') for p in scripts),
    }
    # Cerca solo nel modello originale, mai nei valori inseriti.
    for marker in replacements:
        if template.count(marker) != 1:
            raise ValueError(f'Segnaposto mancante o ripetuto: {marker}')
    pattern = '|'.join(map(re.escape, replacements))
    html = re.sub(pattern, lambda match: replacements[match[0]], template)
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        stage = Path(temp) / 'dashboard.html'
        stage.write_text(html, encoding='utf-8')
        stage.replace(output)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('input', type=Path, nargs='?', help='CSV pulito o SQLite; se omesso, cerca prima il CSV in data/processed')
    parser.add_argument('--output', type=Path, default=ROOT / 'reports' / 'spotify_dashboard.html')
    parser.add_argument('--timezone', default='Europe/Rome', help='Fuso IANA, es. Europe/Rome')
    parser.add_argument('--audit', type=Path, help='Registro CSV delle edizioni e dei gruppi')
    parser.add_argument('--artist-audit', type=Path, help='Registro CSV delle grafie degli artisti')
    parser.add_argument('--staged', action='store_true', help=argparse.SUPPRESS)
    args = parser.parse_args()
    source = args.input if args.input is not None else default_input()
    # Non ripiegare su SQLite se un CSV presente è malformato: segnala l’errore.
    if source.resolve() == args.output.resolve():
        parser.error('Input e output devono essere file diversi.')
    paths = [p.resolve() for p in (source, args.output, args.audit, args.artist_audit) if p]
    if len(set(paths)) != len(paths):
        parser.error('Registri, sorgente e dashboard devono avere percorsi diversi.')
    artist_audit = [] if args.artist_audit else None
    audit = [] if args.audit else None
    try:
        data = load_data(source, args.timezone, audit, artist_audit)
    except (ValueError, OSError, sqlite3.Error, csv.Error, KeyError) as exc:
        parser.exit(2, f'Errore input: {exc}\n')
    if not args.staged:
        print(f'Sorgente: {source.resolve()}')
    try:
        if args.audit:
            args.audit.parent.mkdir(parents=True, exist_ok=True)
            identity.write_audit(args.audit, audit)
        if args.artist_audit:
            args.artist_audit.parent.mkdir(parents=True, exist_ok=True)
            artist_identity.write_audit(args.artist_audit, artist_audit)
        build_report(data, args.output)
    except (OSError, ValueError, ImportError) as exc:
        parser.exit(2, f'Generazione HTML interrotta. {exc}\n')
    info = data['identity']
    print(f"URI originali: {info['uris']} · Brani distinti: {len(data['tracks'])} · "
          f"Gruppi con più URI: {len(data['trackUris'])}")
    if info['candidates']:
        print(f"Crediti presenti per {info['candidates'] - info['missing']}/{info['candidates']} URI da confrontare.")
        if info['missing']:
            print(f"URI separati per crediti mancanti: {info['missing']}. Vedi docs/IDENTITA_BRANI.md.")
        if not info['hasDurations']:
            print("Stime delle durate assenti o riferite ad altri dati. Controllo delle durate disattivato.")
    print(f"Record: {len(data['events']):,}; minuti: {data['totalMs']/60000:,.2f}")
    print(f"Periodo locale: {data['first']} – {data['last']} ({data['zone']})")
    if not args.staged:
        print(f'Report: {args.output.resolve()}')


if __name__ == '__main__':
    main()
