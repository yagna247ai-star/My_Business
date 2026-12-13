"""Drives the built phone app (mobile/www) in Chromium at phone size, like a person tapping through it.

Covers the app flows: R20 log, R21 add, R22 Monday, R27/R29 scan a photo, R30 labels.
Needs Playwright and segno (build machine only):  python -I mobile/test/browser_test.py
"""
import http.server
import socketserver
import tempfile
import threading
import unittest
from functools import partial
from pathlib import Path

import segno
from playwright.sync_api import sync_playwright

WWW = Path(__file__).resolve().parents[1] / "www"


class App(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        class Quiet(http.server.SimpleHTTPRequestHandler):
            def log_message(self, *a):
                pass
        handler = partial(Quiet, directory=str(WWW))
        cls.httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
        cls.url = f"http://127.0.0.1:{cls.httpd.server_address[1]}/index.html"
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()
        cls.tmp = Path(tempfile.mkdtemp())

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def setUp(self):
        self.ctx = self.browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        self.pg = self.ctx.new_page()
        self.errors = []
        self.pg.on("pageerror", lambda e: self.errors.append(str(e)))
        self.pg.goto(self.url)
        self.pg.wait_for_selector("body[data-ready='1']")

    def tearDown(self):
        self.ctx.close()
        self.assertEqual(self.errors, [])

    def go(self, hash_):
        self.pg.evaluate(f"location.hash = '{hash_}'")
        self.pg.wait_for_timeout(150)

    def add(self, **f):
        self.go("#/add")
        for k, v in f.items():
            self.pg.fill(f"input[name={k}]", v)
        self.pg.click("text=Add machine >> nth=-1")
        self.pg.wait_for_timeout(150)

    def test_R21_add_then_board_shows_it(self):
        self.assertIn("No machines yet", self.pg.inner_text("main"))
        self.add(id="icu-vent-01", name="Ventilator", department="ICU", vendor="Medserve", vendor_phone="98480 12345",
                 last_service="2026-01-01", interval_days="180", cost_inr="18500")
        self.assertIn("Added Ventilator", self.pg.inner_text("main"))
        self.add(id="icu-vent-01", name="Again", last_service="2026-01-01", interval_days="10")
        self.assertIn("already used", self.pg.inner_text("main"))
        self.go("#/")
        text = self.pg.inner_text("main")
        self.assertIn("OVERDUE", text)
        self.assertIn("₹18,500", text)
        self.assertEqual(self.pg.get_attribute("a[href^='tel:']", "href"), "tel:9848012345")

    def test_R20_log_refuses_then_saves(self):
        self.add(id="a1", name="Autoclave", department="CSSD", last_service="2026-01-01", interval_days="30")
        self.go("#/log?id=a1")
        self.pg.fill("input[name=date]", "2026-06-01")
        self.pg.fill("input[name=cost]", "abc")
        self.pg.click("text=Save service")
        self.pg.wait_for_timeout(150)
        self.assertIn("cost must be a number", self.pg.inner_text("main"))
        self.pg.fill("input[name=cost]", "6500")
        self.pg.click("text=Save service")
        self.pg.wait_for_timeout(150)
        self.assertIn("Saved: a1 serviced on 2026-06-01", self.pg.inner_text("main"))
        self.go("#/machines")
        self.assertIn("2026-07-01", self.pg.inner_text("main"))

    def test_R22_monday_list_and_failed_check(self):
        self.add(id="late", name="Late pump", department="ICU", last_service="2026-01-01", interval_days="30")
        self.go("#/monday")
        text = self.pg.inner_text("main")
        self.assertIn("Act this week", text)
        self.assertIn("Late pump", text)
        self.pg.evaluate("localStorage.setItem('tracker:equipment/broken.md', '---\\nid: broken\\nname: Broken\\n---\\n')")
        self.go("#/")
        self.go("#/monday")
        self.assertIn("Board check failed", self.pg.inner_text("main"))

    def test_R27_R29_photo_of_vendor_qr_fills_add(self):
        png = self.tmp / "qr.png"
        segno.make("Equipment: Infusion pump\nDepartment: ICU\nSupplier: Medserve\nService interval: 180 days").save(png, scale=8, border=4)
        self.go("#/scan")
        self.pg.set_input_files("#photo", str(png))
        self.pg.wait_for_selector("text=Scanned. Check the details")
        self.assertEqual(self.pg.input_value("input[name=id]"), "icu-infusion-pump-01")
        self.assertEqual(self.pg.input_value("input[name=interval_days]"), "180")
        self.assertIn("last service date", self.pg.inner_text("main"))

    def test_R30_labels_draw_qr(self):
        self.add(id="icu-vent-01", name="Ventilator", department="ICU", last_service="2026-01-01", interval_days="180")
        self.go("#/labels")
        self.pg.wait_for_selector(".label img")
        self.assertEqual(self.pg.get_attribute(".label", "data-qr"), "EQT1;id=icu-vent-01;name=Ventilator;department=ICU;interval_days=180")


if __name__ == "__main__":
    unittest.main(verbosity=1)
