"""Controlli del launcher e del riuso dei risultati già disponibili."""
import io
import json
import os
import subprocess
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

import run_pipeline as pipeline


class TestPipeline(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix='spotify pipeline ')
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.raw = self.root / 'data' / 'raw'
        self.raw.mkdir(parents=True)
        self.processed = self.root / 'data' / 'processed'
        self.processed.mkdir()
        self.reports = self.root / 'reports'
        self.reports.mkdir()
        self.report = self.reports / 'spotify_dashboard.html'
        self.source = self.processed / 'streaming_history_musicale.csv'
        for name in ['prepare_history.py', 'build_dashboard.py', 'analytics_assets/dashboard.html',
                     'analytics_assets/dashboard.css', 'analytics_assets/js/core.js',
                     'analytics_assets/js/main.js']:
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text('sorgente di prova')
        (self.root / 'analytics_assets/js/modules.json').write_text(json.dumps(['core.js', 'main.js']))
        self.addCleanup(patch.stopall)
        patch.object(pipeline, 'ROOT', self.root).start()
        patch.object(pipeline.dashboard, 'ROOT', self.root).start()
        self.process = patch.object(pipeline.subprocess, 'run', side_effect=self.execute_stage).start()

    def execute_stage(self, command, **options):
        self.assertEqual(options, {'cwd':self.root, 'check':True})
        if Path(command[1]).name == 'prepare_history.py':
            self.source.write_text('dati elaborati')
        else:
            output = Path(command[command.index('--output') + 1])
            output.write_text('<html>dashboard di prova</html>')
        return subprocess.CompletedProcess(command, 0)

    def run_pipeline(self, **options):
        with redirect_stdout(io.StringIO()):
            return pipeline.run_pipeline(**options)

    def add_raw(self, name='Streaming_History_Audio_2024.json'):
        path = self.raw / name
        path.write_text('[]')
        return path

    def make_ready(self):
        self.add_raw()
        self.source.write_text('dati esistenti')
        self.report.write_text('<html>report esistente</html>')
        self.run_pipeline()
        self.process.reset_mock()

    def test_existing_results_skip_both_stages(self):
        self.make_ready()
        self.assertEqual(self.run_pipeline(), self.report)
        self.process.assert_not_called()

    def test_first_run_prepares_and_builds(self):
        self.add_raw()
        self.run_pipeline()
        self.assertEqual([Path(call.args[0][1]).name for call in self.process.call_args_list],
                         ['prepare_history.py', 'build_dashboard.py'])
        self.assertTrue(self.report.is_file())
        self.process.reset_mock()
        self.run_pipeline()
        self.process.assert_not_called()

    def test_raw_change_with_same_timestamp_runs_both_stages(self):
        self.make_ready()
        path = self.raw / 'Streaming_History_Audio_2024.json'
        stamp = path.stat()
        path.write_text('[{}]')
        os.utime(path, ns=(stamp.st_atime_ns, stamp.st_mtime_ns))
        self.run_pipeline()
        self.assertEqual(self.process.call_count, 2)

    def test_removed_raw_file_updates_data(self):
        self.add_raw('Streaming_History_Video_2024.json')
        self.make_ready()
        (self.raw / 'Streaming_History_Video_2024.json').unlink()
        self.run_pipeline()
        self.assertEqual(self.process.call_count, 2)

    def test_asset_change_only_builds_dashboard(self):
        self.make_ready()
        (self.root / 'analytics_assets/dashboard.css').write_text('nuovo stile')
        self.run_pipeline()
        self.assertEqual(self.process.call_count, 1)
        self.assertEqual(Path(self.process.call_args.args[0][1]).name, 'build_dashboard.py')

    def test_manual_csv_change_only_builds_dashboard(self):
        self.make_ready()
        self.source.write_text('dati aggiornati manualmente')
        self.run_pipeline()
        self.assertEqual(self.process.call_count, 1)

    def test_module_change_with_same_timestamp_builds_dashboard(self):
        self.make_ready()
        module = self.root / 'analytics_assets/js/core.js'
        stamp = module.stat()
        module.write_text('modulo aggiornato')
        os.utime(module, ns=(stamp.st_atime_ns, stamp.st_mtime_ns))
        self.run_pipeline()
        self.assertEqual(self.process.call_count, 1)
        self.assertEqual(Path(self.process.call_args.args[0][1]).name, 'build_dashboard.py')

    def test_module_order_change_builds_dashboard(self):
        self.make_ready()
        manifest = self.root / 'analytics_assets/js/modules.json'
        stamp = manifest.stat()
        manifest.write_text(json.dumps(['main.js', 'core.js']))
        os.utime(manifest, ns=(stamp.st_atime_ns, stamp.st_mtime_ns))
        self.run_pipeline()
        self.assertEqual(self.process.call_count, 1)

    def test_missing_module_preserves_existing_report(self):
        self.make_ready()
        original = self.report.read_bytes()
        (self.root / 'analytics_assets/js/core.js').unlink()
        with self.assertRaisesRegex(FileNotFoundError, 'Modulo JavaScript mancante'):
            self.run_pipeline()
        self.assertEqual(self.report.read_bytes(), original)
        self.process.assert_not_called()

    def test_report_only_can_be_opened(self):
        self.report.write_text('<html>report portatile</html>')
        self.assertEqual(self.run_pipeline(), self.report)
        self.process.assert_not_called()

    def test_clean_project_explains_missing_input(self):
        with self.assertRaisesRegex(FileNotFoundError, 'data/raw'):
            self.run_pipeline()
        self.process.assert_not_called()

    def test_failed_build_preserves_report_and_reuses_preparation(self):
        self.make_ready()
        original = self.report.read_bytes()
        self.add_raw('Streaming_History_Audio_2025.json')

        def fail_build(command, **options):
            if Path(command[1]).name == 'build_dashboard.py':
                Path(command[command.index('--output') + 1]).write_text('scrittura interrotta')
                raise subprocess.CalledProcessError(1, command)
            return self.execute_stage(command, **options)

        self.process.side_effect = fail_build
        with self.assertRaises(subprocess.CalledProcessError):
            self.run_pipeline()
        self.assertEqual(self.report.read_bytes(), original)
        self.process.reset_mock()
        self.process.side_effect = self.execute_stage
        self.run_pipeline()
        self.assertEqual(self.process.call_count, 1)
        self.assertEqual(Path(self.process.call_args.args[0][1]).name, 'build_dashboard.py')

    def test_force_updates_every_stage(self):
        self.make_ready()
        self.run_pipeline(force=True)
        self.assertEqual(self.process.call_count, 2)

    def test_main_opens_existing_html_and_supports_no_open(self):
        self.make_ready()
        with patch.object(pipeline.webbrowser, 'open', return_value=True) as browser, \
             redirect_stdout(io.StringIO()):
            pipeline.main([])
            browser.assert_called_once_with(self.report.resolve().as_uri(), new=2)
            browser.reset_mock()
            pipeline.main(['--no-open'])
            browser.assert_not_called()
        self.process.assert_not_called()

    def test_second_launcher_cannot_update_at_the_same_time(self):
        with pipeline.pipeline_lock(self.reports / '.pipeline.lock'):
            with self.assertRaisesRegex(RuntimeError, 'già in esecuzione'):
                self.run_pipeline()
        self.process.assert_not_called()


if __name__ == '__main__':
    unittest.main()
