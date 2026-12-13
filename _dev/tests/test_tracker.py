"""Tests for _tools/tracker.py, one or more per SPEC line. Standard library only.

Run from the workspace root:  python -I -m unittest discover -s _dev/tests -v
Each test copies the workspace into a temp folder, so real records are never touched.
"""
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MON = "2026-12-14"


def record(rid, last, interval, status="in-use", vendor="Medserve", phone="9800000000", cost="12000"):
    return (f"---\nid: {rid}\nname: {rid}\ndepartment: ICU\nvendor: {vendor}\nvendor_phone: {phone}\n"
            f"last_service: {last}\ninterval_days: {interval}\ncost_inr: {cost}\nstatus: {status}\n---\n\n"
            f"# {rid}\n\n## Service history\n\n")


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.ws = self.tmp / "ws"
        shutil.copytree(ROOT, self.ws, ignore=shutil.ignore_patterns("_dev", "__pycache__", "*.zip", "mobile", ".github"))
        for f in (self.ws / "equipment").glob("*.md"):
            f.unlink()
        for d in (self.ws / "stages").glob("*/output"):
            for f in d.iterdir():
                f.unlink()

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def add(self, rid, *a, **k):
        (self.ws / "equipment" / f"{rid}.md").write_text(record(rid, *a, **k), encoding="utf-8")

    def run_cmd(self, *args):
        return subprocess.run([sys.executable, "-I", "_tools/tracker.py", *args], cwd=self.ws,
                              capture_output=True, text=True, encoding="utf-8")

    def out(self, stage, name):
        return (self.ws / "stages" / stage / "output" / name).read_text(encoding="utf-8")

    def board(self, today=MON):
        r = self.run_cmd("board", "--today", today)
        return r, self.out("02_board", "board.md")


class Records(Base):
    def test_R1_next_due_is_last_plus_interval(self):
        self.add("a", "2026-12-01", 10)  # due 2026-12-11 -> 3 days overdue on Monday
        _, md = self.board()
        self.assertIn("3 days overdue", md)

    def test_R2_missing_interval_is_a_problem(self):
        self.add("a", "2026-12-01", "FILL IN")
        _, md = self.board()
        self.assertIn("PROBLEM: a", md)

    def test_R3_retired_left_off(self):
        self.add("old", "2020-01-01", 30, status="retired")
        _, md = self.board()
        self.assertNotIn("old", md.split("|---")[-1])


class States(Base):
    def test_R4_overdue(self):
        self.add("a", "2026-12-01", 12)  # due 12-13
        _, md = self.board()
        self.assertIn("| OVERDUE | a", md)

    def test_R5_due_today_and_window_edges(self):
        self.add("today", "2026-12-04", 10)   # due 12-14 = day 0
        self.add("day15", "2026-12-04", 25)   # due 12-29 = day 15
        self.add("day16", "2026-12-04", 26)   # due 12-30 = day 16
        _, md = self.board()
        self.assertIn("| DUE SOON | today", md)
        self.assertIn("| DUE SOON | day15", md)
        self.assertNotIn("day16", md)

    def test_R6_window_read_from_rules(self):
        rules = self.ws / "_shared/rules.md"
        rules.write_text(rules.read_text(encoding="utf-8").replace("due_window_days: 15", "due_window_days: 30"),
                         encoding="utf-8")
        self.add("day16", "2026-12-04", 26)
        _, md = self.board()
        self.assertIn("day16", md)

    def test_R7_most_overdue_first(self):
        self.add("late7", "2026-12-01", 6)
        self.add("late20", "2026-11-01", 23)
        _, md = self.board()
        self.assertLess(md.index("late20"), md.index("late7"))


class LogService(Base):
    def test_R8_log_updates_record(self):
        self.add("a", "2026-06-01", 180)
        r = self.run_cmd("log", "a", "2026-12-10", "--cost", "18500", "--note", "filter changed")
        self.assertEqual(r.returncode, 0, r.stderr)
        text = (self.ws / "equipment/a.md").read_text(encoding="utf-8")
        self.assertIn("last_service: 2026-12-10", text)
        self.assertIn("cost_inr: 18500", text)
        self.assertIn("- 2026-12-10: serviced - ₹18,500 - filter changed", text)

    def assertRefusedUnchanged(self, *args):
        before = (self.ws / "equipment/a.md").read_text(encoding="utf-8")
        r = self.run_cmd("log", *args)
        self.assertNotEqual(r.returncode, 0)
        self.assertEqual(before, (self.ws / "equipment/a.md").read_text(encoding="utf-8"))

    def test_R9_unknown_id_bad_date_bad_cost_refused(self):
        self.add("a", "2026-06-01", 180)
        self.assertNotEqual(self.run_cmd("log", "nope", "2026-12-10").returncode, 0)
        self.assertRefusedUnchanged("a", "10-12-2026")
        self.assertRefusedUnchanged("a", "2026-12-10", "--cost", "abc")

    def test_R10_backdated_or_future_refused(self):
        self.add("a", "2026-12-01", 180)
        self.assertRefusedUnchanged("a", "2026-11-01")
        self.assertRefusedUnchanged("a", "2099-01-01")

    def test_R11_log_writes_flags(self):
        self.add("a", "2026-06-01", 180)
        self.add("b", "2026-11-01", 30)  # due 12-01, overdue on 12-10
        self.run_cmd("log", "a", "2026-12-10")
        self.assertIn("OVERDUE** b", self.out("01_log_service", "flags-2026-12-10.md"))


class Board(Base):
    def test_R12_all_outputs_written(self):
        self.add("a", "2026-12-01", 10)
        self.board()
        for name in ["board.md", "board.html", "board.csv", "check.md"]:
            self.assertTrue((self.ws / "stages/02_board/output" / name).exists(), name)

    def test_R13_unknown_vendor_phone_cost_say_fill_in(self):
        self.add("a", "2026-12-01", 10, vendor="", phone="", cost="FILL IN")
        _, md = self.board()
        row = [l for l in md.splitlines() if "| a (" in l or "| a " in l][0]
        self.assertEqual(row.count("FILL IN"), 3)

    def test_R14_indian_rupee_grouping(self):
        self.add("a", "2026-12-01", 10, cost="125000")
        _, md = self.board()
        self.assertIn("₹1,25,000", md)

    def test_R15_check_pass_and_fail(self):
        self.add("a", "2026-12-01", 10)
        self.board()
        self.assertEqual(self.out("02_board", "check.md").splitlines()[0], "pass")
        self.add("b", "FILL IN", 10)
        self.board()
        self.assertTrue(self.out("02_board", "check.md").startswith("fail:"))


class Monday(Base):
    def test_R16_refuses_without_pass(self):
        self.add("b", "FILL IN", 10)
        self.board()
        r = self.run_cmd("monday", "--today", MON)
        self.assertNotEqual(r.returncode, 0)

    def test_R17_act_this_week_vs_next(self):
        self.add("late", "2026-12-01", 10)    # overdue
        self.add("d6", "2026-12-10", 10)      # due 12-20 = day 6 -> this week
        self.add("d7", "2026-12-11", 10)      # due 12-21 = day 7 -> next week
        self.board()
        self.run_cmd("monday", "--today", MON)
        md = self.out("03_monday_list", f"monday-{MON}.md")
        this_week, next_week = md.split("## Book now for next week")
        self.assertIn("late", this_week)
        self.assertIn("d6", this_week)
        self.assertIn("d7", next_week)


if __name__ == "__main__":
    unittest.main()
