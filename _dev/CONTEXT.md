# _dev - change the app safely

One job: every change to `_tools/tracker.py` goes spec, then test, then code.

## Inputs
- Reference (every run): `SPEC.md` (what the app must do, R1..R17)
- Working (this run): `tests/test_tracker.py`
- Working (this run): `../_tools/tracker.py`

Do NOT load: equipment records, stage outputs. Tests make their own data in a temp folder.

## Process
1. Write or change the requirement in `SPEC.md` with a new id (R18, R19 ...).
2. Add `test_R<id>_...` to `tests/test_tracker.py`.
3. Run `python -I -m unittest discover -s _dev/tests -v` from the workspace root. The new test must FAIL. If it passes, the test is not testing the change.
4. Change `_tools/tracker.py` until every test passes.

## Outputs
- Updated `SPEC.md`, tests, and `../_tools/tracker.py`

## Check
The test run ends with `OK` and 0 failures, and every R-id in `SPEC.md` has a matching `test_R<id>_` name.
