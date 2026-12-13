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

## Scan a QR code (tests in `tests/test_scan.py`)
- **R27** `/scan` opens the back camera and reads QR codes (the browser's own reader, or the bundled `jsQR` when it has none), with a "Take a photo" fallback. Everything it needs is served from `_tools/static/`; nothing loads from the internet.
- **R28** QR text is read in any of these shapes: `EQT1;key=value;...` (our labels), JSON, a link with `?key=value`, or `Key: value` lines from a vendor label. Keys: id, name, department, vendor, vendor_phone, last_service, interval_days, cost_inr; common other names (phone, dept, interval, cost, asset id, model...) map to them; unknown keys are ignored. Plain text becomes the id if it looks like one, otherwise the name.
- **R29** A scanned id that already exists opens that machine's Log page. Anything else opens the Add form pre-filled; nothing is saved until the person taps Add, and R21's rules still apply. A code with no id gets one suggested from department and name (`icu-infusion-pump-01`), never one already used.
- **R30** `/labels` shows a printable QR label for every machine, in the `EQT1` shape; scanning a label opens that machine.
- **R31** Scanned text over 2,000 characters is refused, and every scanned value is escaped (R23).

## Phone app - Android and iOS (`mobile/`, tests in `mobile/test/`)
- **R32** The phone app follows R1-R17 and R19-R31 with the same record shape, run by the same rules ported to JavaScript (`mobile/src/core.js`). Records live in the app's own storage on the phone. R18 does not apply: the app has no server. Every R-id it covers has a test named `R<n>` in `mobile/test/`.
- **R33** GitHub builds the Android app on every push that touches `mobile/`, after the tests pass, and publishes the APK at the release `mobile-latest`. A second job checks the iOS project compiles.

## Run locally - `bash _tools/run-local.sh [demo|real]` (tests in `tests/test_run_local.py`)
- **R24** One script: installs Python and git if missing (Termux), gets or updates the code, runs the tests, starts the app on a free port and opens the browser. `demo` runs on a fresh copy with the sample machines; `real` (default) uses the real records. `--check` starts the app, confirms the page loads, prints `CHECK OK` and stops.
- **R25** No internet is not a stop: if the update fails and a copy already exists, it says so and runs the last copy.
- **R26** Failing tests stop it before the app starts, with the reason.
