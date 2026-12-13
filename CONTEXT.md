# Hospital Equipment Tracker - the flow

The flow in one line: log each service, see what is overdue with vendor and cost, act on one list every Monday.

| Stage | Job | When |
|---|---|---|
| `01_log_service` | record service, flag next 15 days | each time a machine is serviced |
| `02_board` | overdue board with vendor, cost | every Monday, or on request |
| `03_monday_list` | this week's tick list | every Monday, after the board passes |

Each stage's own `CONTEXT.md` holds its inputs, outputs and check.

Shelf: `equipment/` holds one record per machine, each a copy of `_templates/equipment.md`. A record's `status:` is `in-use` or `retired`. Next due date is worked out, never typed: `last_service` + `interval_days`.

Factory (stable, every run): `_shared/rules.md`, `_shared/hospital.md`
Product (new each run): each stage's `output/`

Status is whatever exists: the latest `stages/02_board/output/board.md`, its `check.md`, and the newest `monday-*.md`.
