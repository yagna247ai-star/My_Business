#!/usr/bin/env python3
"""Hospital equipment tracker: the three commands the stages call. Standard library only.

Run from the workspace root:
    python -I _tools/tracker.py log ID DATE [--cost RUPEES] [--note TEXT]   stage 01: log a service, flag the next 15 days
    python -I _tools/tracker.py board [--today YYYY-MM-DD]                  stage 02: overdue + due-soon board
    python -I _tools/tracker.py monday [--today YYYY-MM-DD]                 stage 03: this week's action list

Records live in equipment/<id>.md, one file each, copied from _templates/equipment.md.
Next due date = last_service + interval_days. Window (days) comes from _shared/rules.md (due_window_days).
"""
import csv
import html
import re
import sys
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EQUIP = ROOT / "equipment"
STAGES = ROOT / "stages"
FIELDS = ["id", "name", "department", "vendor", "vendor_phone", "last_service",
          "interval_days", "cost_inr", "status"]


def split(text):
    if text.startswith("---"):
        end = text.find("\n---", 3)
        if end != -1:
            return text[3:end], text[end + 4:]
    return "", text


def read_front(front):
    out = {}
    for line in front.splitlines():
        m = re.match(r"^([a-z_]+):\s*(.*)$", line)
        if m:
            out[m.group(1)] = m.group(2).strip().strip('"')
    return out


def window_days():
    m = re.search(r"due_window_days:\s*(\d+)", (ROOT / "_shared/rules.md").read_text(encoding="utf-8"))
    return int(m.group(1)) if m else 15


def parse_date(s):
    try:
        return date.fromisoformat(s)
    except ValueError:
        return None


def load():
    recs = []
    for f in sorted(EQUIP.glob("*.md")):
        if f.name.startswith("_"):
            continue
        r = read_front(split(f.read_text(encoding="utf-8"))[0])
        r["_file"] = f
        last = parse_date(r.get("last_service", ""))
        try:
            iv = int(r.get("interval_days", ""))
        except ValueError:
            iv = None
        r["next_due"] = last + timedelta(days=iv) if last and iv else None
        recs.append(r)
    return recs


def rupees(v):
    try:
        n = int(float(v))
    except (ValueError, TypeError):
        return "FILL IN"
    s = str(n)
    if len(s) > 3:  # Indian grouping: 1,25,000
        head, tail = s[:-3], s[-3:]
        head = re.sub(r"(\d)(?=(\d\d)+$)", r"\1,", head)
        s = head + "," + tail
    return "₹" + s


def classify(recs, today):
    win = window_days()
    rows, problems = [], []
    for r in recs:
        if r.get("status", "in-use") == "retired":
            continue
        if not r["next_due"]:
            problems.append(f"{r.get('id', r['_file'].name)}: last_service or interval_days missing")
            continue
        days = (r["next_due"] - today).days
        if days < 0:
            state = "OVERDUE"
        elif days <= win:
            state = "DUE SOON"
        else:
            continue
        rows.append({"state": state, "days": days, "id": r.get("id", ""), "name": r.get("name", ""),
                     "department": r.get("department", ""), "vendor": r.get("vendor", "") or "FILL IN",
                     "vendor_phone": r.get("vendor_phone", "") or "FILL IN",
                     "next_due": r["next_due"].isoformat(), "cost": rupees(r.get("cost_inr"))})
    rows.sort(key=lambda x: x["days"])
    return rows, problems


def today_arg(args):
    if "--today" in args:
        return date.fromisoformat(args[args.index("--today") + 1])
    return date.today()


def when(d):
    return f"{-d} days overdue" if d < 0 else ("due today" if d == 0 else f"due in {d} days")


def cmd_log(args):
    if len(args) < 2:
        sys.exit("usage: log ID DATE [--cost RUPEES] [--note TEXT]")
    rid, day = args[0], args[1]
    if not parse_date(day):
        sys.exit(f"DATE must be YYYY-MM-DD, got {day}")
    f = EQUIP / f"{rid}.md"
    if not f.exists():
        sys.exit(f"no record equipment/{rid}.md - copy _templates/equipment.md first")
    text = f.read_text(encoding="utf-8")
    cost = args[args.index("--cost") + 1] if "--cost" in args else ""
    note = args[args.index("--note") + 1] if "--note" in args else ""
    # Validate everything before writing anything (SPEC R9, R10).
    if cost and not re.fullmatch(r"\d+(\.\d+)?", cost):
        sys.exit(f"--cost must be a number of rupees, got {cost}")
    if parse_date(day) > date.today():
        sys.exit(f"{day} is in the future - log a service only after it is done")
    prev = parse_date(read_front(split(text)[0]).get("last_service", ""))
    if prev and parse_date(day) < prev:
        sys.exit(f"{day} is older than the last service on record ({prev}) - check the job sheet")
    text = re.sub(r"^last_service:.*$", f"last_service: {day}", text, count=1, flags=re.M)
    if cost:
        text = re.sub(r"^cost_inr:.*$", f"cost_inr: {cost}", text, count=1, flags=re.M)
    text = text.rstrip("\n") + f"\n- {day}: serviced{' - ' + rupees(cost) if cost else ''}{' - ' + note if note else ''}\n"
    f.write_text(text, encoding="utf-8")
    today = parse_date(day)
    rows, problems = classify(load(), today)
    out = STAGES / "01_log_service/output" / f"flags-{day}.md"
    lines = [f"# Flags after logging {rid} on {day}", "",
             f"Anything overdue or due in the next {window_days()} days:", ""]
    lines += [f"- **{r['state']}** {r['name']} ({r['id']}, {r['department']}) - {when(r['days'])} "
              f"- vendor {r['vendor']} {r['vendor_phone']}" for r in rows] or ["- nothing due"]
    lines += [f"- PROBLEM: {p}" for p in problems]
    out.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(out.read_text(encoding="utf-8"))


def cmd_board(args):
    today = today_arg(args)
    rows, problems = classify(load(), today)
    out = STAGES / "02_board/output"
    with open(out / "board.csv", "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=["state", "days", "id", "name", "department", "vendor",
                                           "vendor_phone", "next_due", "cost"])
        w.writeheader()
        w.writerows(rows)
    known = sum(int(re.sub(r"[^\d]", "", r["cost"])) for r in rows if r["cost"] != "FILL IN")
    unknown = sum(r["cost"] == "FILL IN" for r in rows)
    md = [f"# Equipment board - {today.isoformat()}", "",
          f"Overdue: {sum(r['state'] == 'OVERDUE' for r in rows)} · Due in {window_days()} days: "
          f"{sum(r['state'] == 'DUE SOON' for r in rows)} · Known cost: {rupees(known)}"
          + (f" (+{unknown} FILL IN)" if unknown else ""), "",
          "| State | Item | Dept | When | Vendor | Phone | Cost |", "|---|---|---|---|---|---|---|"]
    md += [f"| {r['state']} | {r['name']} ({r['id']}) | {r['department']} | {when(r['days'])} | "
           f"{r['vendor']} | {r['vendor_phone']} | {r['cost']} |" for r in rows]
    md += [f"\nPROBLEM: {p}" for p in problems]
    (out / "board.md").write_text("\n".join(md) + "\n", encoding="utf-8")
    cards = "".join(
        f'<div class="c {"o" if r["state"] == "OVERDUE" else "s"}"><b>{html.escape(r["name"])}</b>'
        f'<span>{r["state"]} · {when(r["days"])}</span><small>{html.escape(r["department"])} · '
        f'{html.escape(r["vendor"])} · <a href="tel:{html.escape(r["vendor_phone"])}">{html.escape(r["vendor_phone"])}</a>'
        f' · {r["cost"]}</small></div>' for r in rows) or "<p>Nothing due.</p>"
    (out / "board.html").write_text(
        "<!DOCTYPE html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
        f"<title>Equipment board {today}</title><style>body{{font:16px system-ui;margin:12px;background:#f6f6f4}}"
        ".c{background:#fff;border-left:6px solid;border-radius:8px;padding:10px;margin:8px 0;display:flex;flex-direction:column;gap:3px}"
        ".o{border-color:#c0392b}.s{border-color:#e6a100}small{color:#555}</style></head><body>"
        f"<h2>Equipment board</h2><p>{today} · {md[2]}</p>{cards}</body></html>", encoding="utf-8")
    # The check: every row has a next date, and every overdue row names a vendor or says FILL IN.
    bad = [r["id"] for r in rows if r["state"] == "OVERDUE" and not r["vendor"]]
    verdict = "pass" if not bad and not problems else f"fail: {'; '.join(problems + [f'{b} has no vendor' for b in bad])}"
    (out / "check.md").write_text(verdict + "\n", encoding="utf-8")
    print((out / "board.md").read_text(encoding="utf-8"))
    print("check:", verdict)


def cmd_monday(args):
    today = today_arg(args)
    board = STAGES / "02_board/output"
    chk = board / "check.md"
    if not chk.exists() or not chk.read_text(encoding="utf-8").startswith("pass"):
        sys.exit("stop: stages/02_board/output/check.md is missing or not pass - run the board first")
    rows = list(csv.DictReader(open(board / "board.csv", encoding="utf-8")))
    week_end = today + timedelta(days=6)
    act = [r for r in rows if r["state"] == "OVERDUE" or date.fromisoformat(r["next_due"]) <= week_end]
    later = [r for r in rows if r not in act]
    md = [f"# Monday list - week of {today.isoformat()}", "",
          "Tick each line when done. Call the vendor first, then book the date.", "",
          "## Act this week", ""]
    md += [f"- [ ] {r['name']} ({r['department']}) - {when(int(r['days']))} - call {r['vendor']} "
           f"{r['vendor_phone']} - budget {r['cost']} - owner: FILL IN" for r in act] or ["- nothing this week"]
    md += ["", "## Book now for next week", ""]
    md += [f"- [ ] {r['name']} ({r['department']}) - {when(int(r['days']))} - {r['vendor']}" for r in later] or ["- nothing"]
    out = STAGES / "03_monday_list/output" / f"monday-{today.isoformat()}.md"
    out.write_text("\n".join(md) + "\n", encoding="utf-8")
    print(out.read_text(encoding="utf-8"))


if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] not in {"log", "board", "monday"}:
        sys.exit(__doc__)
    {"log": cmd_log, "board": cmd_board, "monday": cmd_monday}[sys.argv[1]](sys.argv[2:])
