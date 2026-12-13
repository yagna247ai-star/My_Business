"""Tests for the front end, _tools/web.py (SPEC R18-R23). Standard library only.

Each test starts the server on a free port inside a temp copy of the workspace.
"""
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date

from test_tracker import Base


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


class Web(Base):
    def setUp(self):
        super().setUp()
        self.port = free_port()
        self.proc = None

    def tearDown(self):
        if self.proc:
            self.proc.terminate()
            self.proc.wait(5)
        super().tearDown()

    def start(self):
        self.proc = subprocess.Popen([sys.executable, "-I", "_tools/web.py", "--port", str(self.port)],
                                     cwd=self.ws, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        for _ in range(50):
            try:
                socket.create_connection(("127.0.0.1", self.port), 0.2).close()
                return
            except OSError:
                time.sleep(0.1)
        self.fail("server did not start: " + self.proc.stdout.read().decode() if self.proc.poll() is not None
                  else "server did not start")

    def get(self, path):
        with urllib.request.urlopen(f"http://127.0.0.1:{self.port}{path}", timeout=5) as r:
            return r.read().decode("utf-8")

    def post(self, path, **form):
        data = urllib.parse.urlencode(form).encode()
        with urllib.request.urlopen(f"http://127.0.0.1:{self.port}{path}", data, timeout=5) as r:
            return r.read().decode("utf-8")

    def rec(self, rid):
        return (self.ws / "equipment" / f"{rid}.md").read_text(encoding="utf-8")


class Serve(Web):
    def test_R18_binds_localhost_only(self):
        self.start()
        lan = {a for a in socket.gethostbyname_ex(socket.gethostname())[2] if not a.startswith("127.")}
        try:  # the address the phone uses on Wi-Fi; a UDP connect sends no packets
            u = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            u.connect(("10.255.255.255", 1))
            lan.add(u.getsockname()[0])
            u.close()
        except OSError:
            pass
        lan.discard("0.0.0.0")
        self.assertTrue(lan, "no network address found to test against")
        for ip in lan:
            with self.assertRaises(OSError):
                socket.create_connection((ip, self.port), 0.5).close()
        self.assertIn("<html", self.get("/"))


class Pages(Web):
    def test_R19_home_shows_board_cards(self):
        self.add("late", "2026-01-01", 30, vendor="Medserve", phone="9800000000", cost="125000")
        self.add("broken", "FILL IN", 30)
        self.start()
        page = self.get("/")
        self.assertIn("OVERDUE", page)
        self.assertIn("Medserve", page)
        self.assertIn('href="tel:9800000000"', page)
        self.assertIn("₹1,25,000", page)
        self.assertIn("PROBLEM", page)

    def test_R20_log_saves_and_refuses(self):
        self.add("a", "2026-06-01", 180)
        self.start()
        self.assertIn('name="id"', self.get("/log"))
        self.assertIn(date.today().isoformat(), self.get("/log"))
        page = self.post("/log", id="a", date="2026-12-10", cost="18500", note="filter")
        self.assertIn("last_service: 2026-12-10", self.rec("a"))
        self.assertIn("Saved", page)
        before = self.rec("a")
        page = self.post("/log", id="a", date="2026-12-10", cost="abc", note="")
        self.assertIn("must be a number", page)
        self.assertEqual(before, self.rec("a"))
        page = self.post("/log", id="a", date="2026-11-01", cost="", note="")
        self.assertIn("older than the last service", page)
        self.assertEqual(before, self.rec("a"))

    def test_R21_add_machine_and_refusals(self):
        self.add("taken", "2026-06-01", 180)
        self.start()
        form = dict(id="icu-vent-02", name="Ventilator", department="ICU", vendor="Medserve",
                    vendor_phone="9800000000", last_service="2026-12-01", interval_days="180", cost_inr="15000")
        self.assertIn("Added", self.post("/add", **form))
        text = self.rec("icu-vent-02")
        self.assertIn("interval_days: 180", text)
        self.assertIn("status: in-use", text)
        self.assertIn("already used", self.post("/add", **{**form, "id": "taken"}))
        self.assertIn("only a-z", self.post("/add", **{**form, "id": "../evil"}))
        self.assertIn("only a-z", self.post("/add", **{**form, "id": "Bad Id"}))
        self.assertIn("last service date", self.post("/add", **{**form, "id": "x1", "last_service": ""}))
        self.assertIn("interval", self.post("/add", **{**form, "id": "x2", "interval_days": "abc"}))
        self.assertFalse((self.ws / "equipment" / "x1.md").exists())
        self.assertFalse((self.ws.parent / "evil.md").exists())

    def test_R22_monday_page(self):
        self.add("late", "2026-01-01", 30)
        self.start()
        page = self.get("/monday")
        self.assertIn("Act this week", page)
        self.assertIn("late", page)
        self.add("broken", "FILL IN", 30)
        page = self.get("/monday")
        self.assertIn("fail:", page)

    def test_R23_values_are_escaped(self):
        self.add("a", "2026-01-01", 30, vendor="<script>alert(1)</script>")
        self.start()
        for path in ["/", "/log", "/monday"]:
            page = self.get(path)
            self.assertNotIn("<script>alert(1)</script>", page, path)
        self.assertIn("&lt;script&gt;", self.get("/"))
