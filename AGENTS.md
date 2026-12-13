# Hospital Equipment Tracker

Tracks every machine's service date for one hospital, flags what is due, and gives the admin team one list each Monday.

## Where things live

| Folder | What it holds |
|---|---|
| `equipment/` | one record per machine; the list of records is `equipment/_index.md` (generated) |
| `stages/` | the three jobs, in order: log a service, build the board, make the Monday list |
| `_shared/` | rules every run follows (due window, statuses, money in rupees) and the hospital's details |
| `_templates/` | blank equipment record: a new machine is a copy of it |
| `_tools/` | `tracker.py` does the work; `web.py` is the phone front end; `links.py` checks links; `index.py` rebuilds indexes |
| `setup/` | one-time questions for a new hospital |
| `_dev/` | the spec (`SPEC.md`) and the tests that prove it |
| `mobile/` | the Android and iOS app (Capacitor); built on GitHub by `.github/workflows/mobile.yml` |

## Route by what just happened

| If | Go to | Then stop at |
|---|---|---|
| staff want to use it on the phone | run `bash _tools/run-local.sh` (add `demo` for sample data) | the Board tab in the browser |
| a new hospital is starting | [questionnaire](setup/questionnaire.md) | answers written to `_shared/hospital.md` |
| a new machine arrived | Scan or Add tab in the app (or copy `_templates/equipment.md` to `equipment/<id>.md`) | run `python -I _tools/index.py equipment` |
| a machine was just serviced | [01_log_service](stages/01_log_service/CONTEXT.md) | the flags file |
| it is Monday, or someone asks "what is overdue?" | [02_board](stages/02_board/CONTEXT.md) | `check.md` says pass |
| the board passed | [03_monday_list](stages/03_monday_list/CONTEXT.md) | admin head ticks the list |
| changing the phone app | [mobile](mobile/CONTEXT.md) | tests pass and GitHub posts the APK |
| changing how the app works | [_dev](_dev/CONTEXT.md): spec, then failing test, then code | all tests pass |
| asked for status | read `stages/02_board/output/board.md` | report what it says |

The full flow is in [CONTEXT.md](CONTEXT.md).

## The one rule

No Monday list goes out until the board's `check.md` says pass.
