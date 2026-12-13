# 02_board - overdue board with vendor, cost

One job: list every machine overdue or due within 15 days, with its vendor, phone and cost.

## Inputs
- Working (this run): `../../equipment/` (all records)
- Reference (every run): `../../_shared/rules.md`

Do NOT load: flags files from stage 01, old Monday lists.

## Process
1. Run `python -I _tools/tracker.py board` from the workspace root (add `--today YYYY-MM-DD` to test a date).
2. Read any PROBLEM line: it names a record with a missing date or interval. Fix the record and run again.

## Outputs
- `board.md` (to read), `board.html` (phone view, tap a phone number to call), `board.csv` (the handoff to stage 03) -> `output/`

## Check
`tracker.py` writes `check.md`: `pass`, or `fail: <why>` when a record has no date or an overdue machine has no vendor field. A fail stops the run here.
