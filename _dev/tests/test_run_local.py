"""Tests for _tools/run-local.sh (SPEC R24-R26). Each test uses its own HOME and a local git repo as the source."""
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from test_web import free_port

ROOT = Path(__file__).resolve().parents[2]


class RunLocal(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.src = self.tmp / "src"
        shutil.copytree(ROOT, self.src, ignore=shutil.ignore_patterns(".git", "__pycache__", "node_modules", "mobile", ".github"))
        git = ["git", "-C", str(self.src), "-c", "user.name=t", "-c", "user.email=t@t"]
        subprocess.run(["git", "init", "-q", "-b", "hospital-equipment-tracker", str(self.src)], check=True)
        subprocess.run(git + ["add", "-A"], check=True)
        subprocess.run(git + ["commit", "-qm", "x"], check=True)
        self.home = self.tmp / "home"
        self.home.mkdir()

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def run_script(self, *args, repo=None):
        env = {**os.environ, "HOME": str(self.home), "TRACKER_REPO": repo or str(self.src)}
        return subprocess.run(["bash", str(ROOT / "_tools/run-local.sh"), *args, "--no-open", "--check",
                               "--port", str(free_port())], env=env, capture_output=True, text=True, timeout=240)

    def test_R24_demo_starts_and_page_loads(self):
        r = self.run_script("demo")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("tests passed", r.stdout)
        self.assertIn("CHECK OK", r.stdout)
        self.assertTrue(any((self.home / "tracker-demo/equipment").glob("icu-vent-01.md")))

    def test_R24_real_mode_uses_real_records(self):
        r = self.run_script("real")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("CHECK OK", r.stdout)
        self.assertIn("hospital-equipment-tracker", r.stdout)

    def test_R25_offline_runs_last_copy(self):
        self.assertEqual(self.run_script("demo").returncode, 0)
        self.src.rename(self.tmp / "unreachable")  # the source can no longer be reached, like no internet
        r = self.run_script("demo")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("last copy", r.stdout)
        self.assertIn("CHECK OK", r.stdout)

    def test_R26_failing_tests_stop_before_start(self):
        rules = self.src / "_shared/rules.md"
        rules.write_text(rules.read_text(encoding="utf-8").replace("due_window_days: 15", "due_window_days: 3"),
                         encoding="utf-8")
        subprocess.run(["git", "-C", str(self.src), "-c", "user.name=t", "-c", "user.email=t@t",
                        "commit", "-qam", "break"], check=True)
        r = self.run_script("demo")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("STOPPED", r.stdout)
        self.assertNotIn("CHECK OK", r.stdout)
