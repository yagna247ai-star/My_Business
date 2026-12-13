# 03_monday_list - this week's tick list

One job: turn the board into the list the admin team acts on this week.

## Inputs
- Working (this run): `../02_board/output/board.csv`
- Working (this run): `../02_board/output/check.md` (must say pass)
- Reference (every run): `../../_shared/hospital.md` (who owns each line)

Do NOT load: equipment records, flags files.

## Process
1. Run `python -I _tools/tracker.py monday` from the workspace root. It stops if the board did not pass.
2. Replace each `owner: FILL IN` with a name from `_shared/hospital.md`.

## Outputs
- `monday-<date>.md` -> `output/`

## Check
The admin head reads the list on Monday morning and ticks each line as it is done. Lines left unticked on Friday go on next week's list.
