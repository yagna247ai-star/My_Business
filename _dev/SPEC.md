# SPEC - Hospital Equipment Tracker

What the app must do. Every line has an id; every id has a test in `tests/test_tracker.py` named `test_R<n>_...`. Change this file first, then the test, then the code.

## Records
- **R1** Next due date = `last_service` + `interval_days`. Never typed by hand.
- **R2** A record missing `last_service` or `interval_days` is reported as a PROBLEM, never silently skipped.
- **R3** `status: retired` machines are left off the board, flags and Monday list.

## Due states (window W = `due_window_days` in `_shared/rules.md`, default 15)
- **R4** OVERDUE when next due is before today.
- **R5** DUE SOON when next due is today up to and including today + W. Day W+1 is not shown.
- **R6** W is read from `_shared/rules.md`; changing it changes the board with no code change.
- **R7** Rows are sorted most overdue first.

## Stage 01 - log a service
- **R8** `log ID DATE` sets `last_service` to DATE and appends a history line; `--cost` sets `cost_inr`.
- **R9** Unknown id, a bad date, or a non-number cost stops with an error and changes no file.
- **R10** A date older than the current `last_service`, or later than today, is refused (no back-dating over newer data, no future services).
- **R11** Logging writes `flags-DATE.md` listing everything OVERDUE or DUE SOON.

## Stage 02 - board
- **R12** Writes `board.md`, `board.html`, `board.csv` and `check.md`.
- **R13** Every row shows vendor, phone and cost; an unknown value shows `FILL IN`.
- **R14** Money is in rupees with Indian grouping: ₹1,25,000.
- **R15** `check.md` first line is `pass`, or `fail: <why>` when any PROBLEM exists.

## Stage 03 - Monday list
- **R16** Refuses to run unless the board's `check.md` says pass.
- **R17** "Act this week" = OVERDUE plus anything due within 6 days of the run date; the rest goes under "Book now for next week".

## Front end - `python -I _tools/web.py` (tests in `tests/test_web.py`)
- **R18** Serves on `127.0.0.1` only (this phone, never the Wi-Fi), port 8080 or `--port N`.
- **R19** Home page is the board: OVERDUE and DUE SOON cards, each with vendor, tap-to-call phone and cost, plus a PROBLEM line for any broken record.
- **R20** Log page: pick a machine, date (default today), cost, note. Saves with the same rules as R8-R10; a refused entry shows the reason and changes no file.
- **R21** Add page: creates `equipment/<id>.md` from the template. Refuses an id already used, an id with anything but a-z, 0-9 and `-`, or a missing last service date or interval.
- **R22** Monday page builds the board and the Monday list and shows the list; if the board check fails it shows why (R16).
- **R23** Every value read from a record is HTML-escaped before it is shown.
