#!/usr/bin/env python3
"""Genera una dashboard HTML interattiva della cronologia musicale Spotify.

Installazione (Python >= 3.9):
    python -m pip install -r requirements.txt

Esecuzione dalla cartella del progetto:
    python build_dashboard.py  # CSV se presente, altrimenti SQLite
    python build_dashboard.py "data/processed/streaming_history_musicale.csv"
    python build_dashboard.py "data/processed/streaming_history_musicale.sqlite3"
    python build_dashboard.py "altro.sqlite3" --output "reports/spotify_dashboard.html"

CSV e SQLite sono letti senza modificarli. Il report include dati e libreria grafica
Plotly: una volta generato funziona offline, anche senza Python o server.
Non esporta IP, piattaforma o paese. I dati musicali restano comunque personali.
"""
import argparse
import csv
import json
import sqlite3
from contextlib import closing
from datetime import datetime, timedelta, timezone as utc_timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent
FIELDS = (
    'ts', 'ms_played', 'spotify_track_uri', 'master_metadata_track_name',
    'master_metadata_album_artist_name', 'master_metadata_album_album_name',
)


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


def load_data(path, timezone):
    """Valida gli eventi e costruisce lo stesso payload per entrambi i formati.

    Ogni evento diventa [indice giorno, ora locale, millisecondi, id brano,
    id artista, id album, id sessione stimata]. Gli ID interi sono soltanto indici interni al report.
    Brani: URI; artisti: nome esatto; album: coppia (artista, titolo album).
    Il nome più recente associato a un URI è usato come etichetta del brano.
    Non si aggregano o rimuovono eventi, nemmeno se sembrano identici.
    """
    zone = ZoneInfo(timezone)
    parsed = []
    for loc, (ts, ms, uri, title, artist, album) in read_rows(path):
        if type(ms) is not int or ms <= 0 or not isinstance(uri, str) or not uri.startswith('spotify:track:') or not uri[len('spotify:track:'):].strip():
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
    for stamp, ms, uri, title, artist, album in parsed:
        # L'inizio è stimato dalla durata. Operiamo in UTC anche a cavallo del cambio d'ora.
        if previous_end is not None:
            elapsed_ms = (stamp - previous_end) / timedelta(milliseconds=1)
            if elapsed_ms - ms > 30 * 60 * 1000:
                session_id += 1
        previous_end = stamp
        local = stamp.astimezone(zone)
        day = local.date()
        if first_day is None:
            first_day = day
        last_day = day
        artist = artist or '(Artista non disponibile)'
        album = album or '(Album non disponibile)'
        title = title or '(Titolo non disponibile)'
        ai = get_id(artist, artist_ids, artists, artist)
        ti = get_id(uri, track_ids, tracks, [uri, title, artist])
        tracks[ti] = [uri, title, artist]
        li = get_id((artist, album), album_ids, albums, [album, artist])
        events.append([(day - first_day).days, local.hour, ms, ti, ai, li, session_id])
        total_ms += ms
    return dict(first=first_day.isoformat(), last=last_day.isoformat(), zone=timezone,
                artists=artists, tracks=tracks, albums=albums, events=events,
                totalMs=total_ms)


def script_json(data):
    """Serializza senza permettere a un titolo musicale di chiudere il tag script."""
    return (json.dumps(data, ensure_ascii=False, separators=(',', ':'))
            .replace('<', '\\u003c').replace('>', '\\u003e').replace('&', '\\u0026')
            .replace('\u2028', '\\u2028').replace('\u2029', '\\u2029'))


def javascript_files(assets):
    """Elenca i moduli nell'ordine condiviso da generatore, launcher e test."""
    folder = assets / 'js'
    names = json.loads((folder / 'modules.json').read_text(encoding='utf-8'))
    if not isinstance(names, list) or not names or any(not isinstance(name, str) for name in names):
        raise ValueError('modules.json deve contenere un elenco non vuoto di percorsi JavaScript.')
    files = []
    for name in names:
        relative = Path(name)
        if relative.is_absolute() or '..' in relative.parts or relative.suffix != '.js':
            raise ValueError(f'Percorso del modulo non valido: {name}')
        path = folder / relative
        if not path.is_file():
            raise FileNotFoundError(f'Modulo JavaScript mancante: {path}')
        files.append(path)
    if len(set(files)) != len(files):
        raise ValueError('modules.json contiene moduli duplicati.')
    return files


def build_report(data, output):
    """Incorpora CSS, JavaScript, Plotly e dati in un unico HTML portatile."""
    from plotly.offline import get_plotlyjs

    assets = ROOT / 'analytics_assets'
    template = (assets / 'dashboard.html').read_text(encoding='utf-8')
    replacements = {
        '<!-- CSS -->': (assets / 'dashboard.css').read_text(encoding='utf-8'),
        '/* PLOTLY */': get_plotlyjs(),
        '/* DATA */': 'const DATA = ' + script_json(data) + ';',
        '/* APP */': '\n\n'.join(path.read_text(encoding='utf-8').rstrip() for path in javascript_files(assets)) + '\n',
    }
    # Sostituisce una sola volta ciascun segnaposto; gli input musicali sono JSON.
    for marker, value in replacements.items():
        if marker not in template:
            raise ValueError(f'Segnaposto mancante nel template: {marker}')
        template = template.replace(marker, value, 1)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(template, encoding='utf-8')


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('input', type=Path, nargs='?', help='CSV pulito o SQLite; se omesso, cerca prima il CSV in data/processed')
    parser.add_argument('--output', type=Path, default=ROOT / 'reports' / 'spotify_dashboard.html')
    parser.add_argument('--timezone', default='Europe/Rome', help='Fuso IANA, es. Europe/Rome')
    args = parser.parse_args()
    source = args.input if args.input is not None else default_input()
    # Non ripiegare su SQLite se un CSV presente è malformato: segnala l’errore.
    if source.resolve() == args.output.resolve():
        parser.error('Input e output devono essere file diversi.')
    try:
        data = load_data(source, args.timezone)
    except (ValueError, OSError, sqlite3.Error, csv.Error, KeyError) as exc:
        parser.exit(2, f'Errore input: {exc}\n')
    print(f'Sorgente: {source.resolve()}')
    build_report(data, args.output)
    print(f"Record: {len(data['events']):,}; minuti: {data['totalMs']/60000:,.2f}")
    print(f"Periodo locale: {data['first']} – {data['last']} ({data['zone']})")
    print(f'Report: {args.output.resolve()}')


if __name__ == '__main__':
    main()
