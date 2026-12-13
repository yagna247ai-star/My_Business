#!/usr/bin/env python3
"""Phone front end for the tracker (SPEC R18-R23). Standard library only.

Run from the workspace root:   python -I _tools/web.py [--port 8080]
Then open http://127.0.0.1:8080 in the phone's browser. Only this phone can open it (R18).
Stop with Ctrl+C. All rules live in tracker.py; this file only shows pages and forms.
"""
import html
import re
import subprocess
import sys
import urllib.parse
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import tracker as t  # noqa: E402

E = html.escape

CSS = """
:root{--ink:#1d2a2e;--mut:#5b6b70;--bg:#f3f5f4;--card:#fff;--brand:#0f6e6a;--red:#c0392b;--amber:#d99000;--ok:#2e8b57}
*{box-sizing:border-box}body{margin:0;font:16px/1.4 system-ui,sans-serif;color:var(--ink);background:var(--bg);padding-bottom:76px}
header{background:var(--brand);color:#fff;padding:14px 16px}header h1{margin:0;font-size:19px}header p{margin:2px 0 0;opacity:.85;font-size:13px}
main{padding:12px 14px}h2{font-size:17px;margin:14px 0 8px}
.chips{display:flex;gap:8px;flex-wrap:wrap}.chip{background:var(--card);border-radius:20px;padding:6px 12px;font-size:14px;box-shadow:0 1px 2px #0001}
.chip b{font-size:16px}.chip.r b{color:var(--red)}.chip.a b{color:var(--amber)}
.card{background:var(--card);border-radius:10px;padding:12px;margin:10px 0;border-left:6px solid var(--mut);box-shadow:0 1px 2px #0001}
.card.OVERDUE{border-color:var(--red)}.card.DUE{border-color:var(--amber)}
.card .t{display:flex;justify-content:space-between;gap:8px}.card .t b{font-size:17px}
.tag{font-size:12px;font-weight:700;padding:2px 8px;border-radius:10px;color:#fff;background:var(--mut);white-space:nowrap;align-self:flex-start}
.OVERDUE .tag{background:var(--red)}.DUE .tag{background:var(--amber)}
.meta{color:var(--mut);font-size:14px;margin-top:4px}.row{display:flex;gap:10px;margin-top:8px;flex-wrap:wrap}
a.btn,button{display:inline-block;border:0;border-radius:8px;padding:10px 14px;font:600 15px system-ui;text-decoration:none;cursor:pointer}
a.call{background:#e7f3f2;color:var(--brand)}button,a.main{background:var(--brand);color:#fff;width:100%;text-align:center;margin-top:12px}
.msg{border-radius:8px;padding:10px 12px;margin:10px 0}.msg.ok{background:#e5f4ea;color:#1c5e37}.msg.err{background:#fbe9e7;color:#8e2a1f}
.msg.warn{background:#fff4dc;color:#7a5300}
form label{display:block;font-size:14px;color:var(--mut);margin:12px 0 4px}
input,select,textarea{width:100%;font:16px system-ui;padding:10px;border:1px solid #cfd8d6;border-radius:8px;background:#fff}
ul.tick{list-style:none;padding:0}ul.tick li{background:var(--card);border-radius:8px;padding:10px;margin:6px 0;display:flex;gap:10px;align-items:flex-start}
ul.tick input{width:22px;height:22px;flex:none;margin-top:1px}
table{width:100%;border-collapse:collapse;background:var(--card);border-radius:8px;overflow:hidden;font-size:14px}
td,th{padding:8px;border-bottom:1px solid #eef1f0;text-align:left}
nav{position:fixed;bottom:0;left:0;right:0;display:flex;background:#fff;border-top:1px solid #dde3e1}
nav a{flex:1;text-align:center;padding:9px 0 11px;color:var(--mut);text-decoration:none;font-size:12px}
nav a span{display:block;font-size:20px}nav a.on{color:var(--brand);font-weight:700}
"""

TABS = [("/", "📋", "Board"), ("/log", "🛠", "Log"), ("/add", "➕", "Add"), ("/monday", "✅", "Monday"),
        ("/machines", "🏥", "Machines")]


def hospital_name():
    try:
        m = re.search(r"Hospital name:\s*(.+)", (t.ROOT / "_shared/hospital.md").read_text(encoding="utf-8"))
        name = m.group(1).strip() if m else ""
    except OSError:
        name = ""
    return name if name and name != "FILL IN" else "Equipment tracker"


def page(path, title, body):
    nav = "".join(f'<a href="{p}" class="{"on" if p == path else ""}"><span>{i}</span>{n}</a>' for p, i, n in TABS)
    return ("<!DOCTYPE html><html lang='en-IN'><head><meta charset='utf-8'>"
            "<meta name='viewport' content='width=device-width,initial-scale=1'>"
            f"<title>{E(title)} · {E(hospital_name())}</title><style>{CSS}</style></head><body>"
            f"<header><h1>{E(hospital_name())}</h1><p>{E(title)} · {date.today().strftime('%a %d %b %Y')}</p></header>"
            f"<main>{body}</main><nav>{nav}</nav></body></html>")


def msg(kind, text):
    return f'<div class="msg {kind}">{E(text)}</div>'


def tel(phone):
    digits = re.sub(r"[^\d+]", "", phone or "")
    return f'<a class="btn call" href="tel:{E(digits)}">📞 Call {E(phone)}</a>' if digits else ""


def card(r):
    cls = "OVERDUE" if r["state"] == "OVERDUE" else "DUE"
    return (f'<div class="card {cls}"><div class="t"><b>{E(r["name"])}</b><span class="tag">{E(r["state"])}</span></div>'
            f'<div class="meta">{E(r["department"])} · {E(t.when(int(r["days"])))} · next due {E(r["next_due"])}</div>'
            f'<div class="meta">Vendor: {E(r["vendor"])} · Cost: {E(r["cost"])}</div>'
            f'<div class="row">{tel(r["vendor_phone"])}'
            f'<a class="btn call" href="/log?id={urllib.parse.quote(r["id"])}">🛠 Log service</a></div></div>')


def board_body():
    rows, problems = t.classify(t.load(), date.today())
    over = sum(r["state"] == "OVERDUE" for r in rows)
    soon = len(rows) - over
    known = sum(int(re.sub(r"[^\d]", "", r["cost"])) for r in rows if r["cost"] != "FILL IN")
    unknown = sum(r["cost"] == "FILL IN" for r in rows)
    chips = (f'<div class="chips"><div class="chip r"><b>{over}</b> overdue</div>'
             f'<div class="chip a"><b>{soon}</b> due in {t.window_days()} days</div>'
             f'<div class="chip"><b>{E(t.rupees(known))}</b> known cost{f" (+{unknown} FILL IN)" if unknown else ""}</div></div>')
    probs = "".join(msg("err", f"PROBLEM: {p}") for p in problems)
    cards = "".join(card(r) for r in rows) or msg("ok", "Nothing overdue or due soon. 👍")
    empty = "" if any(t.EQUIP.glob("[!_]*.md")) else msg("warn", "No machines yet. Tap ➕ Add to add the first one.")
    return chips + probs + empty + cards


def machines():
    return [r for r in t.load()]


def log_form(values=None, notice=""):
    v = values or {}
    opts = "".join(
        f'<option value="{E(r.get("id", ""))}" {"selected" if r.get("id") == v.get("id") else ""}>'
        f'{E(r.get("name", ""))} · {E(r.get("department", ""))} ({E(r.get("id", ""))})</option>'
        for r in machines() if r.get("status", "in-use") != "retired")
    if not opts:
        return notice + msg("warn", "No machines yet. Add one first.")
    return (notice + '<form method="post" action="/log">'
            f'<label>Machine</label><select name="id">{opts}</select>'
            f'<label>Service date</label><input type="date" name="date" value="{E(v.get("date") or date.today().isoformat())}" '
            f'max="{date.today().isoformat()}">'
            f'<label>Cost (₹)</label><input name="cost" inputmode="numeric" placeholder="e.g. 18500" value="{E(v.get("cost", ""))}">'
            f'<label>What was done</label><input name="note" placeholder="e.g. filter changed" value="{E(v.get("note", ""))}">'
            '<button>Save service</button></form>')


ADD_FIELDS = [("id", "Short id (a-z, 0-9, -)", "icu-vent-02", "text"), ("name", "Machine name", "Ventilator", "text"),
              ("department", "Department", "ICU", "text"), ("vendor", "Vendor", "Vendor name", "text"),
              ("vendor_phone", "Vendor phone", "98xxxxxxxx", "tel"), ("last_service", "Last service date", "", "date"),
              ("interval_days", "Service every (days)", "180", "number"), ("cost_inr", "Usual service cost (₹)", "15000", "number")]


def add_form(values=None, notice=""):
    v = values or {}
    fields = "".join(f'<label>{E(lbl)}</label><input name="{k}" type="{typ}" placeholder="{E(ph)}" value="{E(v.get(k, ""))}">'
                     for k, lbl, ph, typ in ADD_FIELDS)
    return notice + f'<form method="post" action="/add">{fields}<button>Add machine</button></form>'


def monday_body():
    today = date.today()
    _, _, verdict = t.build_board(today)
    try:
        out = t.build_monday(today)
    except t.Refused:
        return msg("err", f"Board check failed, so no Monday list: {verdict}") + \
            msg("warn", "Fix the record named above (Machines tab), then open this page again.")
    items, html_out = [], []
    for line in out.read_text(encoding="utf-8").splitlines():
        if line.startswith("## "):
            if items:
                html_out.append('<ul class="tick">' + "".join(items) + "</ul>")
                items = []
            html_out.append(f"<h2>{E(line[3:])}</h2>")
        elif line.startswith("- [ ] "):
            items.append(f"<li><input type='checkbox'><span>{E(line[6:])}</span></li>")
        elif line.startswith("- "):
            items.append(f"<li><span>{E(line[2:])}</span></li>")
        elif line and not line.startswith("# "):
            html_out.append(f"<p>{E(line)}</p>")
    if items:
        html_out.append('<ul class="tick">' + "".join(items) + "</ul>")
    return "".join(html_out) + f'<p class="meta">Saved as {E(out.relative_to(t.ROOT).as_posix())}</p>'


def machines_body():
    rows = []
    for r in sorted(machines(), key=lambda r: (r["next_due"] is None, r["next_due"] or date.max)):
        due = r["next_due"].isoformat() if r["next_due"] else "⚠ missing date"
        rows.append(f"<tr><td>{E(r.get('name', ''))}<div class='meta'>{E(r.get('id', ''))}</div></td>"
                    f"<td>{E(r.get('department', ''))}</td><td>{E(due)}</td><td>{E(r.get('status', ''))}</td></tr>")
    if not rows:
        return msg("warn", "No machines yet.") + '<a class="btn main" href="/add">➕ Add the first machine</a>'
    return ("<table><tr><th>Machine</th><th>Dept</th><th>Next due</th><th>Status</th></tr>" + "".join(rows) +
            "</table><a class='btn main' href='/add'>➕ Add a machine</a>")


class Handler(BaseHTTPRequestHandler):
    def send(self, body, code=200):
        data = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        q = {k: v[0] for k, v in urllib.parse.parse_qs(url.query).items()}
        routes = {"/": ("Board", board_body), "/log": ("Log a service", lambda: log_form(q)),
                  "/add": ("Add a machine", add_form), "/monday": ("Monday list", monday_body),
                  "/machines": ("All machines", machines_body)}
        if url.path not in routes:
            return self.send(page("", "Not found", msg("err", "No such page.")), 404)
        title, fn = routes[url.path]
        self.send(page(url.path, title, fn()))

    def do_POST(self):
        size = min(int(self.headers.get("Content-Length") or 0), 20000)
        form = {k: v[0] for k, v in urllib.parse.parse_qs(self.rfile.read(size).decode("utf-8"),
                                                          keep_blank_values=True).items()}
        path = urllib.parse.urlparse(self.path).path
        if path == "/log":
            try:
                flags = t.log_service(form.get("id", ""), form.get("date", ""), form.get("cost", ""), form.get("note", ""))
                note = msg("ok", f"Saved: {form.get('id')} serviced on {form.get('date')}.")
                due = [l[2:] for l in flags.read_text(encoding="utf-8").splitlines() if l.startswith("- ")]
                note += "".join(msg("warn", l.replace("**", "")) for l in due if "nothing due" not in l)
                return self.send(page("/log", "Log a service", log_form({}, note)))
            except t.Refused as e:
                return self.send(page("/log", "Log a service", log_form(form, msg("err", str(e)))))
        if path == "/add":
            try:
                t.add_machine(form)
                subprocess.run([sys.executable, "-I", str(t.ROOT / "_tools/index.py"), "equipment"],
                               cwd=t.ROOT, capture_output=True)
                return self.send(page("/add", "Add a machine",
                                      msg("ok", f"Added {form.get('name') or form.get('id')}.") + add_form()))
            except t.Refused as e:
                return self.send(page("/add", "Add a machine", add_form(form, msg("err", str(e)))))
        self.send(page("", "Not found", msg("err", "No such page.")), 404)

    def log_message(self, *a):
        pass


def main():
    port = int(sys.argv[sys.argv.index("--port") + 1]) if "--port" in sys.argv else 8080
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)  # R18: this phone only
    print(f"Tracker is running. Open http://127.0.0.1:{port} in your browser. Press Ctrl+C to stop.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
