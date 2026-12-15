"""Esempio deterministico. Non scrive nelle cartelle dei dati personali."""
from pathlib import Path
import tempfile
import json
import subprocess
import sys


def row(date, i, ms):
    return dict(ts=date+'T12:00:00Z', ms_played=ms, spotify_track_uri=f'spotify:track:demo{i}',
                master_metadata_track_name='Titolo ' + str(i) + (' molto lungo'*18 if i == 0 else ''),
                master_metadata_album_artist_name=f'Artista {i:03d} · È; "eco"',
                master_metadata_album_album_name='Album ' + str(i))


def main():
    root = Path(__file__).resolve().parents[1]
    result = root / 'reports/demo.html'
    rows = [row(f'{2023+n//12}-{n%12+1:02d}-01', n*10+i, 30000+i*10000)
            for n in range(36) for i in range(10)]
    rows.append(row('2023-01-03', 0, 10000))
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        (folder / 'Streaming_History_Audio_demo.json').write_text(json.dumps(rows))
        subprocess.run([sys.executable, '-m', 'spotify_analytics.prepare_history', folder, '--output', folder], cwd=root, check=True)
        subprocess.run([sys.executable, '-m', 'spotify_analytics.build_dashboard', folder / 'streaming_history_musicale.csv',
                        '--output', result], cwd=root, check=True)


if __name__ == '__main__':
    main()
