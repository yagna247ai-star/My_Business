"""Tests for QR scanning and labels (SPEC R27-R31).

The browser tests at the end need Playwright, segno and OpenCV; they run on the build machine and are
skipped on the phone, where the other tests still cover the rules.
"""
import re
import sys
import unittest
import urllib.error
from pathlib import Path

from test_web import Web

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "_tools"))
import web  # noqa: E402

try:
    import cv2
    import segno
    from playwright.sync_api import sync_playwright
    BROWSER = True
except ImportError:
    BROWSER = False


class Parse(unittest.TestCase):
    def test_R28_our_label_shape(self):
        self.assertEqual(web.parse_qr("EQT1;id=icu-vent-02;name=Ventilator;interval_days=180"),
                         {"id": "icu-vent-02", "name": "Ventilator", "interval_days": "180"})

    def test_R28_json_with_other_key_names(self):
        got = web.parse_qr('{"asset_id": "OT-LAMP-3", "model": "LED lamp", "phone": "98480 12345", "colour": "blue"}')
        self.assertEqual(got, {"id": "ot-lamp-3", "name": "LED lamp", "vendor_phone": "98480 12345"})

    def test_R28_link_with_query(self):
        got = web.parse_qr("https://vendor.example/asset?id=xr-01&dept=Radiology&cost=18500")
        self.assertEqual(got, {"id": "xr-01", "department": "Radiology", "cost_inr": "18500"})

    def test_R28_vendor_label_lines(self):
        text = "Equipment: Defibrillator\nDepartment: ER\nService Interval: 180 days\nVendor Phone: 040-2345 6789"
        got = web.parse_qr(text)
        self.assertEqual(got["name"], "Defibrillator")
        self.assertEqual(got["department"], "ER")
        self.assertEqual(got["interval_days"], "180")
        self.assertEqual(got["vendor_phone"], "040-2345 6789")

    def test_R28_plain_text(self):
        self.assertEqual(web.parse_qr("ICU-VENT-07"), {"id": "icu-vent-07"})
        self.assertEqual(web.parse_qr("Philips IntelliVue MX450"), {"name": "Philips IntelliVue MX450"})


class Pages(Web):
    def test_R27_scan_page_works_offline(self):
        self.start()
        page = self.get("/scan")
        self.assertIn("<video", page)
        self.assertIn("Take a photo", page)
        self.assertIn('src="/static/jsQR.js"', page)
        self.assertNotRegex(page, r'src="https?://')
        with __import__("urllib.request").request.urlopen(f"http://127.0.0.1:{self.port}/static/jsQR.js") as r:
            self.assertIn("javascript", r.headers["Content-Type"])
            self.assertGreater(len(r.read()), 10000)
        for bad in ["/static/../web.py", "/static/%2e%2e/web.py", "/static/nope.js"]:
            with self.assertRaises(urllib.error.HTTPError, msg=bad):
                self.get(bad)

    def test_R29_known_id_opens_log(self):
        self.add("icu-vent-01", "2026-06-01", 180)
        self.add("other", "2026-06-01", 180)
        self.start()
        page = self.post("/scan", text="EQT1;id=icu-vent-01;name=Ventilator")
        self.assertIn("Log a service", page)
        self.assertRegex(page, r'<option value="icu-vent-01" selected')

    def test_R29_new_machine_prefills_add_and_saves_nothing(self):
        self.start()
        page = self.post("/scan", text="EQT1;id=ot-lamp-3;name=LED lamp;department=OT;interval_days=365")
        self.assertIn("Add a machine", page)
        self.assertIn('value="ot-lamp-3"', page)
        self.assertIn('value="LED lamp"', page)
        self.assertIn('value="365"', page)
        self.assertFalse((self.ws / "equipment/ot-lamp-3.md").exists())

    def test_R29_suggests_unused_id_when_code_has_none(self):
        self.add("icu-infusion-pump-01", "2026-06-01", 180)
        self.start()
        page = self.post("/scan", text="Equipment: Infusion pump\nDepartment: ICU\nService interval: 180 days")
        self.assertIn('value="icu-infusion-pump-02"', page)

    def test_R30_labels_page(self):
        self.add("icu-vent-01", "2026-06-01", 180)
        self.start()
        page = self.get("/labels")
        self.assertIn('data-qr="EQT1;id=icu-vent-01;', page)
        self.assertIn('src="/static/qrcode.js"', page)

    def test_R31_too_long_and_escaped(self):
        self.start()
        self.assertIn("too long", self.post("/scan", text="x" * 2001))
        page = self.post("/scan", text="EQT1;id=a1;name=<script>alert(1)</script>")
        self.assertNotIn("<script>alert(1)</script>", page)


@unittest.skipUnless(BROWSER, "needs playwright, segno and opencv")
class Browser(Web):
    def test_R27_R29_photo_of_qr_fills_add_form(self):
        self.start()
        png = self.tmp / "qr.png"
        segno.make("EQT1;id=ot-lamp-3;name=LED lamp;department=OT;interval_days=365").save(png, scale=8, border=4)
        with sync_playwright() as p:
            b = p.chromium.launch()
            pg = b.new_page(viewport={"width": 390, "height": 844})
            pg.goto(f"http://127.0.0.1:{self.port}/scan")
            pg.set_input_files("input[type=file]", str(png))
            pg.wait_for_selector("text=Add a machine", timeout=10000)
            self.assertEqual(pg.input_value("input[name=name]"), "LED lamp")
            self.assertEqual(pg.input_value("input[name=interval_days]"), "365")
            b.close()

    def test_R30_printed_label_scans_back(self):
        self.add("icu-vent-01", "2026-06-01", 180)
        self.start()
        shot = self.tmp / "label.png"
        with sync_playwright() as p:
            b = p.chromium.launch()
            pg = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2)
            pg.goto(f"http://127.0.0.1:{self.port}/labels")
            pg.wait_for_selector(".label img")
            pg.locator(".label img").first.screenshot(path=str(shot))
            b.close()
        text, *_ = cv2.QRCodeDetector().detectAndDecode(cv2.imread(str(shot)))
        self.assertTrue(text.startswith("EQT1;id=icu-vent-01;"), text)
        self.assertEqual(web.parse_qr(text)["id"], "icu-vent-01")
