"""Verifica percorsi predefiniti e preparazione con JSON e ZIP sintetici."""
import csv
import io
import json
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

from spotify_analytics import prepare_history as preparation


class TestPreparation(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.raw = self.root / 'data' / 'raw'
        self.processed = self.root / 'data' / 'processed'
        self.raw.mkdir(parents=True)
        self.record = {
            'ts': '2024-01-01T10:00:00Z',
            'ms_played': 30000,
            'spotify_track_uri': 'spotify:track:example',
            'master_metadata_track_name': 'Brano di prova',
            'master_metadata_album_artist_name': 'Artista di prova',
            'master_metadata_album_album_name': 'Album di prova',
        }

    def execute(self, *arguments):
        with patch.object(preparation, 'DEFAULT_INPUT', self.raw), \
             patch.object(preparation, 'DEFAULT_OUTPUT', self.processed), \
             patch('sys.argv', ['prepare_history.py', *arguments]), \
             redirect_stdout(io.StringIO()):
            preparation.main()

    def write_json(self, records):
        folder = self.raw / 'export_estratto'
        folder.mkdir()
        source = folder / 'Streaming_History_Audio_2024.json'
        source.write_text(json.dumps(records), encoding='utf-8')
        return source

    def read_output(self, folder=None):
        path = (folder or self.processed) / 'streaming_history_musicale.csv'
        with path.open(encoding='utf-8-sig', newline='') as stream:
            return list(csv.DictReader(stream))

    def test_default_paths_are_project_relative(self):
        self.assertEqual(preparation.DEFAULT_INPUT, preparation.ROOT / 'data' / 'raw')
        self.assertEqual(preparation.DEFAULT_OUTPUT, preparation.ROOT / 'data' / 'processed')

    def test_default_input_with_nested_json(self):
        source = self.write_json([self.record, self.record, {**self.record, 'ms_played': 0}])
        original = source.read_bytes()
        self.execute()
        self.assertEqual(len(self.read_output()), 1)
        self.assertEqual(source.read_bytes(), original)
        self.assertTrue((self.processed / 'streaming_history_musicale.sqlite3').is_file())
        report = json.loads((self.processed / 'report_verifica.json').read_text())
        self.assertEqual(report['output']['rows'], 1)
        self.assertEqual(report['output']['exact_duplicates_removed']['Audio'], 1)

    def test_keep_duplicates_option(self):
        self.write_json([self.record, self.record])
        self.execute('--keep-exact-duplicates')
        self.assertEqual(len(self.read_output()), 2)

    def test_explicit_zip_and_output(self):
        archive = self.root / 'export.zip'
        with ZipFile(archive, 'w') as stream:
            stream.writestr('history/Streaming_History_Audio_2024.json', json.dumps([self.record]))
        destination = self.root / 'custom-output'
        self.execute(str(archive), '--output', str(destination))
        self.assertEqual(len(self.read_output(destination)), 1)

    def test_missing_json_reports_input_error(self):
        error = io.StringIO()
        with redirect_stderr(error), self.assertRaises(SystemExit) as result:
            self.execute()
        self.assertEqual(result.exception.code, 2)
        self.assertIn('Errore input', error.getvalue())
        self.assertIn(str(self.raw), error.getvalue())


if __name__ == '__main__':
    unittest.main()
