#!/usr/bin/env python3
"""Prepara i dati quando necessario e apre la dashboard nel browser.

Avvio:
    python run_pipeline.py
    python run_pipeline.py "data/raw/export.zip"
    python run_pipeline.py --force
    python run_pipeline.py --no-open
"""
import argparse
from . import artist_identity, covers as artwork
from .covers import album_choice, cache as cover_cache, catalog, maintenance, paths, personal
from . import track_identity as identity
import hashlib
import importlib.metadata
import shutil
from .history_schema import digest, publish
import json
import os
import subprocess
import sys
import tempfile
import webbrowser
from contextlib import contextmanager
from pathlib import Path
from typing import Optional

from . import build_dashboard as dashboard
from . import prepare_history as preparation

ROOT = Path(__file__).resolve().parents[1]


def fingerprints(paths):
    """Firma dei contenuti, con percorsi portabili all'interno del progetto."""
    result = {}
    for path in sorted(paths):
        key = path.relative_to(ROOT).as_posix() if ROOT in path.parents else str(path)
        result[key] = digest(path)
    return result


def read_state(path):
    """Uno stato assente o danneggiato viene ricostruito dai file disponibili."""
    try:
        state = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}
    return state if isinstance(state, dict) and isinstance(state.get('prepared', {}), dict) else {}


def write_state(path, state):
    """Sostituisce lo stato soltanto dopo una scrittura completata."""
    with tempfile.TemporaryDirectory(prefix='.pipeline_', dir=path.parent) as folder:
        temporary = Path(folder) / 'state.json'
        temporary.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding='utf-8')
        temporary.replace(path)


def environment_signature():
    versions = {'python': sys.version.split()[0]}
    for name in ('plotly', 'tzdata', 'Pillow'):
        try:
            versions[name] = importlib.metadata.version(name)
        except importlib.metadata.PackageNotFoundError:
            versions[name] = None
    return versions


@contextmanager
def pipeline_lock(path):
    """Evita due aggiornamenti simultanei, con rilascio del blocco a fine processo."""
    with path.open('a+b') as stream:
        if stream.tell() == 0:
            stream.write(b'0')
            stream.flush()
        stream.seek(0)
        try:
            if os.name == 'nt':
                import msvcrt
                msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(stream.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            raise RuntimeError('La pipeline è già in esecuzione. Attendi che termini.') from exc
        try:
            yield
        finally:
            stream.seek(0)
            if os.name == 'nt':
                msvcrt.locking(stream.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(stream.fileno(), fcntl.LOCK_UN)


def cover_lock(folder):
    """Coordina gli accessi in scrittura all’archivio delle copertine."""
    root = folder / 'cache'
    lock = root / '.download.lock'
    if root.is_symlink() or lock.is_symlink():
        raise OSError('Percorso di blocco delle copertine non valido')
    root.mkdir(exist_ok=True, parents=True)
    return pipeline_lock(lock)


def maintain_covers(folder):
    """Consente di leggere le miniature anche durante un download separato."""
    if not (folder / 'cache').is_dir():
        return
    try:
        with cover_lock(folder):
            maintenance.prepare(folder)
    except RuntimeError as exc:
        print(f'Manutenzione rinviata · {exc}')
    except OSError as exc:
        print(f'Manutenzione incompleta · {exc}')


def sync_covers(source: Path, covers: str, artist: Optional[str] = None, limit: Optional[int] = None,
                api: bool = False, standalone: bool = False) -> None:
    """Legge source e passa modalità, artista, limite e fonti al gestore delle copertine.

    standalone consente il download separato. status è di sola lettura. Solleva
    FileNotFoundError se mancano i dati e RuntimeError per un download concorrente.
    """
    if not source.is_file():
        raise FileNotFoundError('Prepara i dati con python run_pipeline.py prima di usare questa opzione.')
    folder = ROOT / 'data' / 'covers'

    def run() -> None:
        """Applica gli alias dei nomi e inoltra al gestore le righe dello storico."""
        aliases = artist_identity.resolve(
            ((r[4], r[2]) for _, r in dashboard.read_rows(source)), ROOT / 'data' / 'processed')
        artwork.sync(folder, dashboard.read_rows(source), covers, artist, limit,
                     aliases=aliases, api=api, standalone=standalone)
    if covers == 'status':
        run()
    else:
        with cover_lock(folder):
            run()


def run_pipeline(input_path=None, force=False, timezone='Europe/Rome', covers=None, artist=None,
                 limit=None, api=False, covers_only=False):
    if covers == 'refresh-catalog':
        folder = ROOT / 'data' / 'covers'
        with cover_lock(folder):
            catalog.refresh(folder)
        return None
    if covers == 'status' or covers_only:
        sync_covers(dashboard.default_input(), covers, artist, limit, api, standalone=True)
        return None
    reports = ROOT / 'reports'
    reports.mkdir(parents=True, exist_ok=True)
    with pipeline_lock(reports / '.pipeline.lock'):
        return update_dashboard(input_path, force, timezone, covers, artist, limit, api)


def update_dashboard(input_path, force, timezone, covers, artist, limit, api=False):
    raw = input_path.resolve() if input_path is not None else ROOT / 'data' / 'raw'
    report = ROOT / 'reports' / 'spotify_dashboard.html'
    state_path = report.parent / '.pipeline_state.json'
    state = read_state(state_path)
    if raw.is_file() and raw.suffix.lower() == '.zip':
        originals = [raw]
    else:
        originals = [path for path in raw.rglob('*.json') if preparation.PATTERN.fullmatch(path.name)]
    if input_path is not None and not originals:
        raise ValueError(f'Export Spotify assente o senza JSON riconosciuti in {raw}.')

    source = dashboard.default_input()
    processed = ROOT / 'data' / 'processed'
    processed.mkdir(parents=True, exist_ok=True)
    package = ROOT / 'spotify_analytics'
    schema = package / 'history_schema.py'
    common = [schema] if schema.exists() else []
    identity_module = Path(identity.__file__)
    raw_signature = fingerprints([package / 'prepare_history.py', identity_module, *common, *originals]) if originals else None
    # Senza provenienza affidabile non inferire la freschezza dalle date dei file.
    prepare = bool(originals) and (force or not source.is_file() or not source.stat().st_size
                                  or raw_signature != state.get('raw'))
    durations = processed / identity.DURATIONS
    if originals and not prepare and identity.DURATIONS in state.get('prepared', {}):
        prepare = not durations.exists() or digest(durations) != state['prepared'][identity.DURATIONS]
    if not prepare and not source.is_file():
        if report.is_file() and report.stat().st_size and not force:
            print('Solo HTML disponibile. Impossibile verificarne l’aggiornamento.', flush=True)
            return report
        raise FileNotFoundError('Copia i JSON Spotify in data/raw/ oppure i dati puliti in data/processed/.')

    assets = ROOT / 'analytics_assets'
    cache = ROOT / 'data/covers'
    audit = report.with_name(identity.AUDIT)
    artist_audit = report.with_name(artist_identity.AUDIT)
    profiles = processed / artist_identity.PROFILES
    credits = processed / identity.CREDITS
    deps = [package / 'build_dashboard.py', identity_module, *sorted(Path(artwork.__file__).parent.glob('*.py')),
            Path(artist_identity.__file__), *common,
            *[p for p in assets.iterdir() if p.suffix in ('.html', '.css', '.js')]]
    if profiles.is_file():
        deps.append(profiles)
    with tempfile.TemporaryDirectory(prefix='.pending_', dir=processed) as tmp:
        pending = Path(tmp)
        stage = {}
        if prepare:
            print('Preparazione della cronologia musicale...', flush=True)
            subprocess.run([sys.executable, '-m', 'spotify_analytics.prepare_history', str(raw),
                            '--staged', '--output', str(pending)], cwd=ROOT, check=True)
            source = pending / 'streaming_history_musicale.csv'
            stage = {p: processed / p.name for p in pending.iterdir() if p.is_file()}
            # Protegge anche file manuali quando cambia l'export o manca lo stato.
            known = state.get('prepared', {})
            unknown = [p for p in stage.values() if p.exists() and digest(p) != known.get(p.name)]
            if unknown:
                backup = Path(tempfile.mkdtemp(prefix='precedenti_', dir=processed))
                for old in unknown:
                    shutil.copy2(old, backup / old.name)
                print(f'Provenienza non verificata. Copie di sicurezza in {backup}.')
            prepared = {p.name: digest(p) for p in stage}
        else:
            prepared = state.get('prepared', {})
        if covers:
            try:
                sync_covers(source, covers, artist, limit, api)
            except (OSError, ImportError, RuntimeError) as exc:
                print(f'Copertine non aggiornate: {exc}. Controlla rete e dipendenze.')
        else:
            maintain_covers(cache)
        records = cover_cache.read_records(cache)
        downloads = paths.available(cache, records)
        formats = sorted(album_choice.cached_types(records))
        deps.extend(downloads.values())
        if credits.is_file():
            deps.append(credits)
        evidence = source.with_name(identity.DURATIONS)
        signature = {'covers': {k: v.relative_to(cache).as_posix() for k, v in downloads.items()},
                     'musicbrainz': catalog.signature(cache),
                     'release_types': hashlib.sha256(json.dumps(formats).encode()).hexdigest(),
                     'files': fingerprints(deps), 'source': source.name, 'digest': digest(source),
                     'timezone': timezone, 'environment': environment_signature(),
                     'durations': digest(evidence) if evidence.is_file() else None}
        # Un file personale illeggibile non deve impedire di aprire il report.
        for path in personal.dependencies(cache):
            try:
                signature['files'].update(fingerprints([path]))
            except OSError:
                print(f"File personale non leggibile · {path.name}")
        if not prepare and prepared.get(source.name) != signature['digest']:
            print('Dati elaborati esterni o modificati. Il diagnostico potrebbe riferirsi ad altri dati.')
        if (not prepare and not force and signature == state.get('dashboard') and report.is_file()
                and audit.is_file() and digest(audit) == state.get('audit')
                and artist_audit.is_file() and digest(artist_audit) == state.get('artist_audit')
                and fingerprints([report]) == state.get('report')):
            print('Dashboard aggiornata e pronta.', flush=True)
            return report
        print(f'Generazione da {source.name}...', flush=True)
        with tempfile.TemporaryDirectory(prefix='.pipeline_', dir=report.parent) as folder:
            temporary = Path(folder) / report.name
            staged_audit = Path(folder) / audit.name
            staged_artists = Path(folder) / artist_audit.name
            subprocess.run([sys.executable, '-m', 'spotify_analytics.build_dashboard', str(source),
                            '--staged', '--output', str(temporary), '--timezone', timezone,
                            '--audit', str(staged_audit), '--artist-audit', str(staged_artists)], cwd=ROOT, check=True)
            stage[staged_audit] = audit
            stage[staged_artists] = artist_audit
            final_state = {
                'audit': digest(staged_audit), 'artist_audit': digest(staged_artists),
                'raw': raw_signature if originals else state.get('raw'),
                'prepared': prepared, 'dashboard': signature,
                'report': {report.relative_to(ROOT).as_posix(): digest(temporary)}
            }
            staged_state = Path(folder) / state_path.name
            write_state(staged_state, final_state)
            publish({**stage, temporary: report, staged_state: state_path})
        if prepare:
            print(f'Dati e diagnostica: {processed}')
        print(f'Sorgente del report: {processed / source.name}')
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('input', type=Path, nargs='?', help='ZIP o cartella dei JSON (default: data/raw)')
    parser.add_argument('--force', action='store_true', help='Rigenera usando i dati disponibili')
    parser.add_argument('--no-open', action='store_true', help='Aggiorna senza aprire il browser')
    parser.add_argument('--timezone', default='Europe/Rome', help='Fuso IANA della dashboard')
    parser.add_argument('--covers', choices=('quick', 'all', 'update', 'top', 'status', 'retry'),
                        help='quick (Top 50), top N, all, update, status oppure retry')
    parser.add_argument('--covers-only', action='store_true',
                        help='Usa i dati già elaborati e scarica le copertine senza rigenerare il report')
    parser.add_argument('--refresh-catalog', action='store_true',
                        help='Crea o aggiorna il catalogo SQLite completo dei gruppi MusicBrainz (circa 1,25 GB di download)')
    parser.add_argument('--api', action='store_true',
                        help='Consulta anche MusicBrainz online per titoli assenti o fronti mancanti')
    parser.add_argument('--top-count', type=int, help=argparse.SUPPRESS)
    parser.add_argument('--artist', help='Limita la ricerca delle copertine a un artista')
    parser.add_argument('--limit', type=int, help='Numero massimo di ricerche in questa esecuzione')
    # Accetta --covers top 500 mantenendo libero il percorso facoltativo dello ZIP.
    argv = list(sys.argv[1:] if argv is None else argv)
    for i, arg in enumerate(argv):
        if arg == '--covers=top' or (arg == 'top' and i > 0 and argv[i-1] == '--covers'):
            argv.insert(i+1, '--top-count')
            break
    args = parser.parse_args(argv)
    if args.refresh_catalog:
        if args.covers or args.input or args.force or args.api or args.artist or args.limit is not None or args.covers_only:
            parser.error('Usa --refresh-catalog da solo')
        args.covers = 'refresh-catalog'
    if (args.artist or args.limit is not None or args.covers_only or args.api) and not args.covers:
        parser.error('--artist, --limit, --covers-only e --api richiedono --covers')
    if args.api and args.covers == 'status':
        parser.error('--api richiede una ricerca')
    if args.covers == 'top':
        if not args.top_count or args.top_count < 1:
            parser.error('Specifica quanti album selezionare, per esempio --covers top 500')
        args.covers = f'top:{args.top_count}'
    elif args.top_count is not None:
        parser.error('Usa --covers top N')
    if args.limit is not None and args.limit < 1:
        parser.error('--limit deve essere positivo')
    if (args.covers_only or args.covers == 'status') and (args.input or args.force):
        parser.error('Il download separato e lo stato usano i dati già elaborati. Esegui prima la pipeline.')
    if args.covers == 'status' and args.limit:
        parser.error('--limit si applica solo alle ricerche')
    try:
        report = run_pipeline(args.input, args.force, args.timezone, args.covers, args.artist, args.limit,
                              args.api, args.covers_only)
        if report is None:
            return
    except KeyboardInterrupt:
        parser.exit(130, 'Interrotto. Ripeti il comando per continuare.\n')
    except ImportError as exc:
        parser.exit(2, f'Dipendenza mancante: {exc}. Esegui python -m pip install -r requirements.txt\n')
    except subprocess.CalledProcessError as exc:
        parser.exit(exc.returncode, 'Esecuzione interrotta. Correggi l’errore della fase indicata e riesegui il comando.\n')
    except (OSError, ValueError, RuntimeError) as exc:
        parser.exit(2, f'Errore pipeline: {exc}\n')
    print(f'Dashboard: {report}')
    if not args.no_open:
        try:
            opened = webbrowser.open(report.resolve().as_uri(), new=2)
        except webbrowser.Error:
            opened = False
        if not opened:
            print('Apri il file della dashboard nel browser predefinito.')


if __name__ == '__main__':
    main()
