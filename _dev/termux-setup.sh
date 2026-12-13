#!/usr/bin/env bash
# One-line setup for Android (Termux). Run:
#   curl -fsSL https://raw.githubusercontent.com/yagna247ai-star/My_Business/hospital-equipment-tracker/_dev/termux-setup.sh | bash
# Each step prints OK, or STOPPED with the reason and the fix. Safe to run again.

APP="$HOME/hospital-equipment-tracker"
REPO="https://github.com/yagna247ai-star/My_Business.git"
BRANCH="hospital-equipment-tracker"
LOG="$HOME/tracker-setup.log"
: > "$LOG"

stop() {
  echo
  echo "STOPPED AT STEP $1: $2"
  echo "FIX: $3"
  echo "Full details are in $LOG - send me the last 5 lines of it."
  exit 1
}
ok() { echo "STEP $1 OK - $2"; }

echo "Hospital equipment tracker - setup"
echo

# Step 1: update Termux packages
if command -v pkg >/dev/null 2>&1; then
  if ! yes | pkg update -y >>"$LOG" 2>&1; then
    stop 1 "Termux could not update its package list." \
      "Run 'termux-change-repo', pick any mirror, then run this line again. If it still fails, your Termux is the old Play Store version: install Termux from F-Droid instead."
  fi
  ok 1 "Termux updated"
else
  ok 1 "not Termux, skipping package update"
fi

# Step 2: install Python and git
if command -v pkg >/dev/null 2>&1; then
  yes | pkg install -y python git >>"$LOG" 2>&1 || stop 2 "Python or git did not install." "Run 'pkg install python git' and read the last error line."
fi
command -v python >/dev/null 2>&1 || command -v python3 >/dev/null 2>&1 || stop 2 "Python is missing." "Run 'pkg install python'."
command -v git >/dev/null 2>&1 || stop 2 "git is missing." "Run 'pkg install git'."
PY=$(command -v python || command -v python3)
ok 2 "Python and git ready ($($PY --version 2>&1))"

# Step 3: get or update the app
if [ -d "$APP/.git" ]; then
  git -C "$APP" pull -q >>"$LOG" 2>&1 || stop 3 "Could not update the app from GitHub." "Check the phone has internet, then run this line again."
  ok 3 "app updated in $APP"
else
  rm -rf "$APP"
  git clone -q --depth 1 -b "$BRANCH" "$REPO" "$APP" >>"$LOG" 2>&1 || stop 3 "Could not download the app from GitHub." "Check the phone has internet (open github.com in the browser), then run this line again."
  ok 3 "app downloaded to $APP"
fi
cd "$APP" || stop 3 "App folder missing." "Run this line again."

# Step 4: run the 17 tests
if "$PY" -I -m unittest discover -s _dev/tests >>"$LOG" 2>&1; then
  ok 4 "all tests passed ($(grep -oE 'Ran [0-9]+ tests' "$LOG" | tail -1))"
else
  stop 4 "Some tests failed." "Send me the last 5 lines of $LOG."
fi

# Step 5: demo board on a copy, so the real equipment folder stays empty
DEMO="$HOME/tracker-demo"
rm -rf "$DEMO" && cp -r "$APP" "$DEMO" && cp "$DEMO"/_dev/sample-data/equipment/*.md "$DEMO"/equipment/
( cd "$DEMO" && "$PY" -I _tools/tracker.py board --today 2026-12-14 >>"$LOG" 2>&1 \
  && "$PY" -I _tools/tracker.py monday --today 2026-12-14 >>"$LOG" 2>&1 ) || stop 5 "The demo board did not build." "Send me the last 5 lines of $LOG."
grep -q '^pass' "$DEMO/stages/02_board/output/check.md" || stop 5 "The demo board check did not pass." "Send me $DEMO/stages/02_board/output/check.md."
ok 5 "demo board built: $(sed -n '3p' "$DEMO/stages/02_board/output/board.md")"

if [ -d "$HOME/storage/downloads" ]; then
  cp "$DEMO/stages/02_board/output/board.html" "$HOME/storage/downloads/" \
    && echo "Board page copied to your Download folder: open board.html in the browser."
else
  echo "To see the board page in your browser: run 'termux-setup-storage', tap Allow, then run this line again."
fi

echo
echo "ALL 5 STEPS OK"
echo
echo "To open the app (real data, starts empty):"
echo "  cd ~/hospital-equipment-tracker && python -I _tools/web.py"
echo "Then open http://127.0.0.1:8080 in Chrome. Demo data instead: cd ~/tracker-demo && python -I _tools/web.py"
