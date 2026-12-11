#!/usr/bin/env python3
"""Prepara i dati quando necessario e apre la dashboard nel browser.

Avvio:
    python run_pipeline.py
    python run_pipeline.py "data/raw/export.zip"
    python run_pipeline.py --force
    python run_pipeline.py --no-open
"""
import argparse
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import webbrowser
from contextlib import contextmanager
from pathlib import Path

import build_dashboard as dashboard
import prepare_history as preparation

ROOT = Path(__file__).resolve().parent


def fingerprints(paths):
    """Firma dei contenuti, con percorsi portabili all'interno del progetto."""
    result = {}
    for path in sorted(paths):
        key = path.relative_to(ROOT).as_posix() if ROOT in path.parents else str(path)
        digest = hashlib.sha256()
        with path.open('rb') as stream:
            for block in iter(lambda: stream.read(1024 * 1024), b''):
                digest.update(block)
        result[key] = digest.hexdigest()
    return result


def read_state(path):
    """Uno stato assente o danneggiato viene ricostruito dai file disponibili."""
    try:
        state = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}
    return state if isinstance(state, dict) else {}


def write_state(path, state):
    """Sostituisce lo stato soltanto dopo una scrittura completata."""
    with tempfile.TemporaryDirectory(prefix='.pipeline_', dir=path.parent) as folder:
        temporary = Path(folder) / 'state.json'
        temporary.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding='utf-8')
        temporary.replace(path)


def older_than(target, dependencies):
    """Al primo avvio usa le date per riconoscere risultati già disponibili."""
    return not target.is_file() or target.stat().st_size == 0 or any(
        path.stat().st_mtime_ns > target.stat().st_mtime_ns for path in dependencies
    )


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


def run_pipeline(input_path=None, force=False, timezone='Europe/Rome'):
    reports = ROOT / 'reports'
    reports.mkdir(parents=True, exist_ok=True)
    with pipeline_lock(reports / '.pipeline.lock'):
        return update_dashboard(input_path, force, timezone)


def update_dashboard(input_path, force, timezone):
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
    raw_dependencies = [ROOT / 'prepare_history.py', *originals]
    raw_signature = fingerprints(raw_dependencies) if originals else None
    prepare = bool(originals) and (force or not source.is_file() or source.stat().st_size == 0)
    if originals and not prepare:
        previous_raw = state.get('raw')
        prepare = raw_signature != previous_raw if previous_raw is not None else older_than(source, raw_dependencies)
    if prepare:
        print('Preparazione della cronologia musicale...', flush=True)
        subprocess.run([
            sys.executable, str(ROOT / 'prepare_history.py'), str(raw),
            '--output', str(ROOT / 'data' / 'processed')
        ], cwd=ROOT, check=True)
        source = dashboard.default_input()
        state['raw'] = raw_signature
        # Se la generazione HTML fallisce, la preparazione riuscita resta riutilizzabile.
        write_state(state_path, state)

    if not source.is_file():
        if report.is_file() and report.stat().st_size and not force:
            print('Dashboard già disponibile.', flush=True)
            return report
        raise FileNotFoundError('Copia i JSON Spotify in data/raw/ oppure i dati puliti in data/processed/.')

    assets = ROOT / 'analytics_assets'
    dependencies = [source, ROOT / 'build_dashboard.py', assets / 'dashboard.html',
                    assets / 'dashboard.css', assets / 'js' / 'modules.json',
                    *dashboard.javascript_files(assets)]
    signature = {'files': fingerprints(dependencies), 'timezone': timezone}
    previous_dashboard = state.get('dashboard')
    if previous_dashboard is None:
        rebuild = force or older_than(report, dependencies)
        # I report precedenti al launcher usano Europe/Rome per impostazione predefinita.
        rebuild = rebuild or timezone != 'Europe/Rome'
    else:
        rebuild = force or signature != previous_dashboard or not report.is_file()
        if not rebuild:
            rebuild = fingerprints([report]) != state.get('report')
    rebuild = rebuild or prepare
    if rebuild:
        print('Generazione della dashboard...', flush=True)
        with tempfile.TemporaryDirectory(prefix='.pipeline_', dir=report.parent) as folder:
            temporary = Path(folder) / 'spotify_dashboard.html'
            subprocess.run([
                sys.executable, str(ROOT / 'build_dashboard.py'), str(source),
                '--output', str(temporary), '--timezone', timezone
            ], cwd=ROOT, check=True)
            temporary.replace(report)
    else:
        print('Dashboard aggiornata e pronta.', flush=True)

    final_state = {
        'raw': raw_signature if originals else state.get('raw'),
        'dashboard': signature,
        'report': fingerprints([report])
    }
    if final_state != state:
        write_state(state_path, final_state)
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('input', type=Path, nargs='?', help='ZIP o cartella dei JSON (default: data/raw)')
    parser.add_argument('--force', action='store_true', help='Rigenera usando i dati disponibili')
    parser.add_argument('--no-open', action='store_true', help='Aggiorna senza aprire il browser')
    parser.add_argument('--timezone', default='Europe/Rome', help='Fuso IANA della dashboard')
    args = parser.parse_args(argv)
    try:
        report = run_pipeline(args.input, args.force, args.timezone)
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
