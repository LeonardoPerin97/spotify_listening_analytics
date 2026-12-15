#!/usr/bin/env python3
"""Prepara una cronologia musicale unica dai JSON originali di Spotify.

Avvio dalla cartella del progetto:
    python -m spotify_analytics.prepare_history
    python -m spotify_analytics.prepare_history "data/raw/export_spotify.zip"
    python -m spotify_analytics.prepare_history "C:/Dati/export_estratto" --output "C:/Dati/elaborati"
    python -m spotify_analytics.prepare_history --keep-exact-duplicates

Input predefinito: data/raw, con ricerca dei JSON nelle sottocartelle.
Output predefinito: data/processed, con CSV, SQLite e report di verifica.
I percorsi predefiniti sono relativi alla radice del progetto.
I percorsi passati come argomenti relativi partono dalla cartella del terminale.

Legge Audio e Video, seleziona musica con durata positiva, confronta le fonti
ed elimina i record JSON identici salvo --keep-exact-duplicates. Gli originali
sono letti senza modificarli. Richiede Python >= 3.9 e librerie standard.
"""
# 1. LIBRERIE STANDARD
from . import track_identity
import argparse  # Legge argomenti e opzioni da terminale.
import bisect  # Cerca rapidamente in sequenze ordinate.
import csv  # Scrive il file tabellare CSV.
import json  # Legge e serializza i record JSON.
import re  # Riconosce i nomi dei file tramite espressioni regolari.
import sqlite3  # Crea e gestisce il database SQLite locale.
import tempfile  # Crea una cartella temporanea per il nuovo database.
from contextlib import closing  # Chiude la connessione SQLite anche in caso di errore.
from collections import Counter, defaultdict  # Conteggi e raggruppamenti.
from datetime import datetime  # Interpreta i timestamp ISO 8601.
from pathlib import Path  # Gestisce percorsi di file e cartelle.
from zipfile import BadZipFile, ZipFile  # Legge direttamente gli archivi ZIP.

# 2. CONFIGURAZIONE

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_INPUT = ROOT / 'data' / 'raw'
DEFAULT_OUTPUT = ROOT / 'data' / 'processed'

# Campi da esportare, nell'ordine delle colonne del CSV e del database.
# Gli altri campi originali restano in memoria durante i controlli:
# possono essere utili per distinguere riproduzioni apparentemente uguali.
from .history_schema import FIELDS, valid_track, publish, digest
# Accetta i nomi Streaming_History_Audio*.json e
# Streaming_History_Video*.json con suffisso introdotto da un underscore.
# re.I rende il riconoscimento del nome indipendente da maiuscole/minuscole.
PATTERN = re.compile(r'^Streaming_History_(Audio|Video)(?:_.*)?\.json$', re.I)
# Ordine di elaborazione: in caso di duplicato esatto si conserva prima Audio.
SOURCES = ('Audio', 'Video')


# 3. LETTURA E VALIDAZIONE DEI FILE ORIGINALI

def read_history(path):
    """Restituisce due dizionari: record per fonte e numero di file per fonte.

    Accetta un percorso ZIP o una cartella. I record vengono mantenuti
    nella struttura originale (dizionari Python) fino alla fase di export.
    """
    # Funzione interna per interpretare il contenuto di un singolo JSON.
    # La stessa logica viene riutilizzata per ZIP e cartelle.
    def parse(name, payload):
        match = PATTERN.fullmatch(Path(name).name)
        if not match:
            return
        # I file Spotify devono contenere una lista di oggetti JSON.
        rows = json.loads(payload)
        if not isinstance(rows, list) or not all(isinstance(r, dict) for r in rows):
            raise ValueError(f'Formato JSON inatteso: {name}')
        # Verifica i due campi indispensabili per i confronti temporali.
        # Un record malformato interrompe l'esecuzione, anziché essere
        # scartato silenziosamente.
        for r in rows:
            if not isinstance(r.get('ts'), str) or type(r.get('ms_played')) is not int:
                raise ValueError(f'Timestamp o durata mancante/non valida: {name}')
            # Controlla il formato del timestamp, senza alterare il valore originale.
            end_ms(r)
            uri = r.get('spotify_track_uri')
            if isinstance(uri, str) and uri.startswith('spotify:track:') and not valid_track(uri):
                raise ValueError(f'URI brano vuoto in {name}')
            if any(r.get(k) is not None and not isinstance(r[k], str) for k in FIELDS[2:]):
                raise ValueError(f'Metadati musicali non testuali in {name}')
        return match.group(1).capitalize(), rows

    # Contenitori separati per non perdere la distinzione Audio/Video.
    data = {s: [] for s in SOURCES}
    files = Counter()
    if path.is_file() and path.suffix.lower() == '.zip':
        # Legge il contenuto direttamente dallo ZIP, senza estrarre file.
        # Path(name).name considera solo il nome finale, anche se il JSON
        # si trova in una sottocartella dell'archivio.
        with ZipFile(path) as archive:
            for name in sorted(archive.namelist()):
                if PATTERN.fullmatch(Path(name).name):
                    source, rows = parse(name, archive.read(name))
                    data[source].extend(rows)
                    files[source] += 1
    elif path.is_dir():
        # Cerca ricorsivamente i JSON nella cartella e nelle sottocartelle.
        for file in sorted(path.rglob('*.json')):
            if PATTERN.fullmatch(file.name):
                source, rows = parse(file.name, file.read_bytes())
                data[source].extend(rows)
                files[source] += 1
    else:
        raise ValueError('Indicare uno ZIP Spotify oppure una cartella esistente.')
    if not sum(files.values()):
        raise ValueError(f'Nessun file Streaming_History_Audio/Video trovato in {path}.')
    return data, files


# 4. CLASSIFICAZIONE DEI CONTENUTI

def content_type(r):
    """Classifica un record: audiobook, podcast, music oppure unknown."""
    # Gli audiolibri possono avere URI di tipo episode: controllarli per primi.
    if any(r.get(k) for k in ('audiobook_uri', 'audiobook_chapter_uri',
                             'audiobook_title', 'audiobook_chapter_title')):
        return 'audiobook'
    # I metadati degli episodi identificano i podcast residui.
    if any(r.get(k) for k in ('spotify_episode_uri', 'episode_name', 'episode_show_name')):
        return 'podcast'
    # Un brano Spotify deve avere un URI con prefisso spotify:track:
    # seguito da un identificativo non vuoto.
    uri = r.get('spotify_track_uri')
    if valid_track(uri):
        return 'music'
    # Non si presume che un record privo di URI sia musicale.
    # Questo può escludere anche eventuali tracce locali/non identificabili.
    return 'unknown'


# 5. CHIAVI DI CONFRONTO E CONTROLLO DEI DUPLICATI
# Una chiave e' una rappresentazione confrontabile di un record.
# Le diverse chiavi permettono di verificare somiglianze a vari livelli,
# senza confondere una coincidenza parziale con un duplicato certo.

def full_key(r):
    """Serializza l'intero record in una stringa confrontabile e hashabile."""
    # Include tutti i campi originali, anche quelli non esportati.
    # sort_keys rende irrilevante l'ordine dei campi nel JSON; separators
    # elimina gli spazi di formattazione. I valori originali restano invariati.
    return json.dumps(r, sort_keys=True, ensure_ascii=False, separators=(',', ':'))


def export_key(r):
    """Estrae i sei campi di output nella sequenza definita da FIELDS."""
    # get restituisce None se un campo non e' presente nel record.
    return tuple(r.get(k) for k in FIELDS)


def content_key(r):
    """Identifica il contenuto tramite gli URI disponibili nel record."""
    return (r.get('spotify_track_uri'), r.get('spotify_episode_uri'),
            r.get('audiobook_uri'), r.get('audiobook_chapter_uri'))


def event_key(r):
    """Combina timestamp e identificativi del contenuto riprodotto."""
    return (r['ts'], *content_key(r))


def overlap(data, key):
    """Conta le corrispondenze tra Audio e Video secondo la chiave scelta."""
    # Counter registra quante volte compare ogni chiave in ciascuna fonte.
    a, v = (Counter(key(r) for r in data[s]) for s in SOURCES)
    # L'intersezione fra Counter mantiene il minimo dei due conteggi.
    # Esempio: 3 occorrenze Audio e 2 Video -> 2 corrispondenze, 1 chiave.
    common = a & v
    # within_*_extra conta le occorrenze eccedenti la prima nella fonte:
    # non sono necessariamente duplicati eliminabili.
    return {'matched_records': sum(common.values()), 'shared_keys': len(common),
            'within_audio_extra': sum(a.values()) - len(a),
            'within_video_extra': sum(v.values()) - len(v)}


def comparisons(data):
    """Esegue cinque confronti, dal record completo al solo timestamp."""
    # 1. Tutti i campi originali.
    # 2. I soli sei campi esportati.
    # 3. Contenuto, timestamp e durata.
    # 4. Contenuto e timestamp, anche con durata diversa.
    # 5. Solo timestamp, anche con contenuti diversi.
    return {name: overlap(data, key) for name, key in (
        ('full_record', full_key), ('export_fields', export_key),
        ('same_content_timestamp_duration', lambda r: (*event_key(r), r['ms_played'])),
        ('same_content_timestamp', event_key), ('same_timestamp', lambda r: r['ts']),
    )}


# 6. CONFRONTO TEMPORALE

def end_ms(r):
    """Converte il timestamp di fine riproduzione in millisecondi Unix."""
    # Z indica UTC; +00:00 consente la lettura anche con Python 3.9.
    # Il timestamp originale non viene modificato nel record.
    t = datetime.fromisoformat(r['ts'].replace('Z', '+00:00'))
    if t.tzinfo is None:
        raise ValueError('Timestamp senza fuso orario: impossibile confrontare gli intervalli.')
    # Unix timestamp: secondi trascorsi dal 1 gennaio 1970 UTC.
    return round(t.timestamp() * 1000)


def interval_audit(music):
    """Confronto indicativo: [ts - ms_played, ts] per lo stesso URI.
    Non dimostra che due riproduzioni siano duplicate (pause/offline ecc.).
    """
    # Per ciascun URI, memorizza le coppie (fine, durata) degli ascolti Audio.
    # Si confrontano soltanto riproduzioni dello stesso brano.
    groups = defaultdict(list)
    for r in music['Audio']:
        end = end_ms(r)
        groups[r['spotify_track_uri']].append((end, r['ms_played']))
    # Ordina le coppie per fine ascolto, per poter usare la ricerca binaria.
    for group in groups.values():
        group.sort()
    # Durata massima Audio per ogni brano: serve a limitare la ricerca
    # alle sole riproduzioni che potrebbero intersecare l'intervallo Video.
    max_duration = {uri: max(ms for _, ms in group) for uri, group in groups.items()}
    # Ogni elemento rappresenta una coppia Audio-Video con intersezione
    # positiva degli intervalli stimati. Non un duplicato accertato.
    candidates = []
    for r in music['Video']:
        uri = r['spotify_track_uri']
        group = groups.get(uri)
        if not group:
            continue
        end = end_ms(r)
        # Stima dell'inizio: fine meno tempo effettivamente ascoltato.
        # Pause e altri eventi possono rendere questa stima imprecisa.
        start = end - r['ms_played']
        # Ricerca binaria: esclude gli Audio terminati prima o al momento
        # dell'inizio Video (lo) e quelli troppo lontani nel futuro (hi).
        # Evita di confrontare ogni Video con tutti gli ascolti Audio.
        lo = bisect.bisect_right(group, (start, float('inf')))
        hi = bisect.bisect_left(group, (end + max_duration[uri], -1))
        for ae, ams in group[lo:hi]:
            # Intersezione = prima fine meno ultimo inizio.
            # Un risultato positivo indica millisecondi stimati in comune.
            shared = min(ae, end) - max(ae - ams, start)
            if shared > 0:
                candidates.append({'audio_ms': ams, 'video_ms': r['ms_played'],
                                   'video_minus_audio_end_ms': end - ae,
                                   'estimated_overlap_ms': shared})
    # Il report conta tutte le coppie, ma mostra al massimo 20 esempi.
    return {'pairs': len(candidates), 'examples_first_20': candidates[:20]}


# 7. SCRITTURA DEI RISULTATI

def write_outputs(rows, out):
    """Esporta gli stessi record e campi in CSV e SQLite."""
    # Crea la cartella di output se non esiste, inclusi i percorsi superiori.
    out.mkdir(parents=True, exist_ok=True)
    csv_path = out / 'streaming_history_musicale.csv'
    db_path = out / 'streaming_history_musicale.sqlite3'
    # CSV con intestazione. UTF-8 con BOM facilita la lettura in Excel;
    # newline='' evita righe vuote aggiuntive su Windows.
    # Modalita' w: il file precedente viene sovrascritto.
    with csv_path.open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.writer(f)
        writer.writerow(FIELDS)
        writer.writerows(export_key(r) for r in rows)
    # Definisce le colonne SQLite: durata intera, obbligatoria e positiva;
    # gli altri campi sono di tipo TEXT e ammettono NULL.
    cols = ', '.join(f'"{k}" ' + ('INTEGER NOT NULL CHECK(ms_played > 0)' if k == 'ms_played' else 'TEXT') for k in FIELDS)
    # Segnaposto SQL parametrizzati: i valori non vengono concatenati
    # nella query, quindi anche titoli con apostrofi sono gestiti correttamente.
    placeholders = ','.join('?' for _ in FIELDS)
    # Crea un database nuovo, anziche' riutilizzare quello precedente:
    # in SQLite le pagine liberate da DROP TABLE possono ancora contenere
    # dati rimossi (come gli IP delle versioni precedenti).
    # La cartella temporanea si trova sullo stesso filesystem dell'output;
    # il database finale viene sostituito soltanto dopo la scrittura riuscita.
    with tempfile.TemporaryDirectory(prefix='.spotify_', dir=out) as tmp:
        new_db = Path(tmp) / db_path.name
        # closing chiude realmente la connessione prima della sostituzione,
        # necessaria anche su Windows dove un file aperto puo' essere bloccato.
        with closing(sqlite3.connect(new_db)) as db:
            # Inserimenti e creazione degli indici in un'unica transazione.
            with db:
                db.execute('BEGIN')
                db.execute(f'CREATE TABLE streaming_history ({cols})')
                # Inserimento in blocco: ogni tupla e' una riproduzione.
                db.executemany(f'INSERT INTO streaming_history VALUES ({placeholders})', (export_key(r) for r in rows))
                # Gli indici velocizzano ricerche e filtri su data, URI e artista.
                for field in ('ts', 'spotify_track_uri', 'master_metadata_album_artist_name'):
                    db.execute(f'CREATE INDEX idx_history_{field} ON streaming_history ("{field}")')
            # Controlla l'integrita' del nuovo database prima di pubblicarlo.
            if db.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
                raise RuntimeError('Controllo integrita SQLite non superato.')
        # Sostituisce il file di destinazione (chiudere eventuali editor DB).
        new_db.replace(db_path)
    return csv_path, db_path


# 8. FLUSSO PRINCIPALE DEL PROGRAMMA

def main():
    """Coordina lettura, filtri, controlli, deduplicazione ed esportazione."""
    # 8.1 - Percorsi predefiniti e opzioni da terminale.
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', type=Path, nargs='?', default=DEFAULT_INPUT,
                        help='ZIP Spotify o cartella estratta (default: data/raw)')
    parser.add_argument('--output', type=Path, default=DEFAULT_OUTPUT,
                        help='Cartella di destinazione (default: data/processed)')
    parser.add_argument('--keep-exact-duplicates', action='store_true', help='Conserva anche i record originali completamente identici')
    parser.add_argument('--staged', action='store_true', help=argparse.SUPPRESS)
    args = parser.parse_args()
    # 8.2 - Carica tutti i record originali, separati per fonte.
    try:
        data, files = read_history(args.input)
    except (ValueError, OSError, BadZipFile) as exc:
        parser.exit(2, f'Errore input: {exc}\n')
    # Seleziona soltanto i record classificati come musica con durata > 0.
    # Non si escludono gli ascolti brevi, i brani saltati o quelli offline.
    music = {s: [r for r in data[s] if content_type(r) == 'music' and r['ms_played'] > 0] for s in SOURCES}
    # 8.3 - Conteggi diagnostici sui dati originali: per fonte, tipo e durata.
    # Le tre fasce di durata sono positiva, zero e negativa.
    stats = {}
    for s in SOURCES:
        counts = Counter(f'{content_type(r)}_{"positive" if r["ms_played"] > 0 else "zero" if r["ms_played"] == 0 else "negative"}' for r in data[s])
        stats[s] = {'files': files[s], 'total': len(data[s]), 'by_type_and_duration': dict(sorted(counts.items())),
                    'music_positive': len(music[s])}
    # 8.4 - Confronti Audio/Video prima e dopo il filtro musicale.
    # Il controllo temporale riguarda solo gli ascolti musicali positivi.
    report = {'sources': stats, 'all_records_comparison': comparisons(data),
              'positive_music_comparison': comparisons(music),
              'estimated_same_track_interval_overlap': interval_audit(music)}
    # 8.5 - Unione e deduplicazione globale (anche all'interno di una fonte).
    # seen contiene le chiavi dei record completi gia' incontrati.
    # Non si eliminano record che coincidono solo nei campi di output.
    rows = []
    seen = set()
    removed = Counter()
    samples = defaultdict(list)
    for s in SOURCES:  # Priorita ad Audio per duplicati esatti tra fonti.
        for r in music[s]:
            key = full_key(r)
            # Con l'opzione --keep-exact-duplicates il controllo non scarta
            # alcuna riga; altrimenti mantiene solo la prima occorrenza.
            if not args.keep_exact_duplicates and key in seen:
                removed[s] += 1
                continue
            seen.add(key)
            rows.append(r)
            if s == 'Audio' and r.get('reason_end') == 'trackdone' and r.get('skipped') is False:
                samples[r['spotify_track_uri']].append(r['ms_played'])
    # 8.6 - Ordina per istante di fine riproduzione, non per nome file.
    rows.sort(key=end_ms)
    # Conta le righe che diventano uguali dopo la selezione delle sei
    # colonne. Possono differire nei campi originali non esportati.
    # Il numero nel report e' quello delle occorrenze oltre la prima.
    projected = Counter(export_key(r) for r in rows)
    # 8.7 - Riepilogo finale: durata totale, estremi temporali, duplicati
    # rimossi e campi assenti o nulli (non verifica le stringhe vuote).
    report['output'] = {'rows': len(rows), 'exact_duplicates_removed': {s: removed[s] for s in SOURCES},
                        'identical_export_rows_extra_retained': len(rows) - len(projected),
                        'total_ms_played': sum(r['ms_played'] for r in rows),
                        'first_ts': rows[0]['ts'] if rows else None, 'last_ts': rows[-1]['ts'] if rows else None,
                        'missing_fields': {k: sum(r.get(k) is None for r in rows) for k in FIELDS},
                        'keep_exact_duplicates': args.keep_exact_duplicates}
    # 8.8 - Salva i risultati e il report JSON leggibile.
    if not rows:
        parser.exit(2, 'Nessun ascolto musicale positivo. Output precedenti conservati.\n')
    report['output']['blank_fields'] = {
        k: sum(isinstance(r.get(k), str) and not r[k].strip() for r in rows) for k in FIELDS
    }
    report['output']['empty_strings'] = {k: sum(r.get(k) == '' for r in rows) for k in FIELDS}
    report['output']['whitespace_only'] = {
        k: sum(isinstance(r.get(k), str) and r[k].isspace() for r in rows) for k in FIELDS
    }
    out = args.output
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.history_', dir=out) as folder:
        folder = Path(folder)
        csv_tmp, db_tmp = write_outputs(rows, folder)
        check_tmp = folder / 'report_verifica.json'
        report['files'] = {p.name: digest(p) for p in (csv_tmp, db_tmp)}
        durations = folder / track_identity.DURATIONS
        track_identity.write_durations(durations, samples, report['files'])
        report['source_kind'] = 'zip' if args.input.is_file() else 'directory'
        report['reconciled'] = sum(v['music_positive'] for v in stats.values()) - sum(removed.values()) == len(rows)
        if not report['reconciled']:
            raise RuntimeError('Conteggi incompatibili, pubblicazione annullata.')
        check_tmp.write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
        csv_path, db_path, report_path = [out / p.name for p in (csv_tmp, db_tmp, check_tmp)]
        publish({csv_tmp: csv_path, db_tmp: db_path, check_tmp: report_path,
                 durations: out / durations.name})
    # 8.9 - Mostra nel terminale un riepilogo e i percorsi di output.
    for s in SOURCES:
        print(f'{s}: {len(data[s]):,} record, {len(music[s]):,} musicali con durata positiva')
    print(f'Duplicati esatti rimossi: {sum(removed.values()):,}')
    print(f'Righe finali: {len(rows):,}')
    for field in FIELDS:
        missing = report['output']['missing_fields'][field]
        blank = report['output']['blank_fields'][field]
        if missing or blank:
            print(f'{field} — assenti o nulli {missing}, vuoti o di soli spazi {blank}')
    if not args.staged:
        print(f'CSV: {csv_path}\nSQLite: {db_path}\nReport: {report_path}')


# 9. PUNTO DI INGRESSO
# Esegue main() solo avviando direttamente questo file; non quando viene
# importato da un altro script Python.
if __name__ == '__main__':
    main()
