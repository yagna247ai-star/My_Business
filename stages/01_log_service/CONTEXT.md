# 01_log_service - record service, flag next 15 days

One job: when a machine is serviced, update its record and show anything due in the next 15 days.

## Inputs
- Working (this run): the machine id, service date, and cost from the engineer's job sheet
- Working (this run): `../../equipment/` (the record being updated)
- Reference (every run): `../../_shared/rules.md`

Do NOT load: the board, old Monday lists, other stages' outputs.

## Process
1. If the id, date or record is missing, stop and say which.
2. Run `python -I _tools/tracker.py log <id> <YYYY-MM-DD> --cost <rupees> --note "<what was done>"` from the workspace root.
3. Cost unknown: leave out `--cost`; the record keeps FILL IN.

## Outputs
- `flags-<date>.md` -> `output/`

## Check
The person who logged it reads the flags file. Anything overdue gets a vendor call the same day.
