#!/usr/bin/env bash
# Run the hospital equipment tracker on this phone or computer, start to finish (SPEC R24-R26).
#
# First time on Android (Termux), paste this one line:
#   curl -fsSL https://raw.githubusercontent.com/yagna247ai-star/My_Business/hospital-equipment-tracker/_tools/run-local.sh | bash -s -- demo
# After that, from anywhere in Termux:
#   bash ~/hospital-equipment-tracker/_tools/run-local.sh          real records
#   bash ~/hospital-equipment-tracker/_tools/run-local.sh demo     6 sample machines, on a separate copy
# Options: --port N (default: first free from 8080), --no-open (don't open the browser),
#          --skip-tests, --check (start, confirm the page loads, stop).
# Stop the app with Ctrl+C. Works on Termux, Linux and macOS.

set -u
MODE=real; PORT=""; OPEN=1; CHECK=0; TESTS=1
while [ $# -gt 0 ]; do
  case "$1" in
    demo|real) MODE=$1 ;;
    --port) PORT=${2:-}; shift ;;
    --no-open) OPEN=0 ;;
    --check) CHECK=1 ;;
    --skip-tests) TESTS=0 ;;
    -h|--help) sed -n '2,12p' "$0" 2>/dev/null; exit 0 ;;
    *) echo "Unknown option: $1 (use demo, real, --port N, --no-open, --skip-tests, --check)"; exit 2 ;;
  esac
  shift
done

APP="$HOME/hospital-equipment-tracker"
DEMO="$HOME/tracker-demo"
REPO="${TRACKER_REPO:-https://github.com/yagna247ai-star/My_Business.git}"
BRANCH="hospital-equipment-tracker"
LOG="$HOME/tracker-run.log"
: > "$LOG"

step() { echo "[$1/5] $2"; }
stop() {
  echo
  echo "STOPPED: $1"
  echo "FIX: $2"
  echo "Details: $LOG (send me its last 5 lines)"
  exit 1
}

echo "Hospital equipment tracker - mode: $MODE"
echo

# 1. Tools: Python and git. Install only what is missing.
if command -v pkg >/dev/null 2>&1; then
  need=""
  command -v python >/dev/null 2>&1 || need="$need python"
  command -v git >/dev/null 2>&1 || need="$need git"
  if [ -n "$need" ]; then
    { yes | pkg update -y && yes | pkg install -y $need; } >>"$LOG" 2>&1 \
      || stop "could not install$need." "Run 'termux-change-repo', pick any mirror, run this again. Still failing: install Termux from F-Droid."
  fi
fi
PY=$(command -v python3 || command -v python) || stop "Python is missing." "Termux: pkg install python. Mac/Linux: install Python 3."
command -v git >/dev/null 2>&1 || stop "git is missing." "Termux: pkg install git. Mac/Linux: install git."
step 1 "tools ready ($("$PY" --version 2>&1))"

# 2. Code: get it the first time, update it after. No internet is fine once a copy exists (R25).
if [ -d "$APP/.git" ]; then
  if git -C "$APP" pull -q --ff-only >>"$LOG" 2>&1; then
    step 2 "app updated ($(git -C "$APP" log -1 --format=%cd --date=short))"
  else
    step 2 "could not update (no internet?) - running the last copy"
  fi
else
  rm -rf "$APP"
  git clone -q --depth 1 -b "$BRANCH" "$REPO" "$APP" >>"$LOG" 2>&1 \
    || stop "could not download the app." "Check the internet (open github.com in Chrome), then run this again."
  step 2 "app downloaded to $APP"
fi

# 3. Tests: the app's own tests (not this script's, which would start it again) (R26).
if [ "$TESTS" = 1 ]; then
  if (cd "$APP" && "$PY" -I -m unittest discover -s _dev/tests -p 'test_[!r]*.py') >>"$LOG" 2>&1; then
    step 3 "tests passed ($(grep -oE 'Ran [0-9]+ tests' "$LOG" | tail -1))"
  else
    stop "some tests failed, so the app was not started." "Send me the last 5 lines of $LOG."
  fi
else
  step 3 "tests skipped"
fi

# 4. Data: demo is a fresh copy with sample machines; real is the app folder itself.
if [ "$MODE" = demo ]; then
  rm -rf "$DEMO" && cp -r "$APP" "$DEMO" && rm -rf "$DEMO/.git" \
    && cp "$DEMO"/_dev/sample-data/equipment/*.md "$DEMO/equipment/" \
    && (cd "$DEMO" && "$PY" -I _tools/index.py equipment >/dev/null) \
    || stop "could not make the demo copy." "Check free space on the phone, then run this again."
  RUN="$DEMO"
else
  RUN="$APP"
fi
step 4 "data: $RUN ($(ls "$RUN/equipment" | grep -vc '^_') machines)"

# 5. Start the app on a free port, open the browser, wait for Ctrl+C.
if [ -z "$PORT" ]; then
  PORT=$("$PY" -c '
import socket
for p in range(8080, 8100):
    s = socket.socket()
    try:
        s.bind(("127.0.0.1", p)); print(p); break
    except OSError:
        pass
    finally:
        s.close()')
fi
[ -n "$PORT" ] || stop "no free port between 8080 and 8099." "Close other apps using those ports, or run with --port 9000."
URL="http://127.0.0.1:$PORT"

(cd "$RUN" && exec "$PY" -I _tools/web.py --port "$PORT") >>"$LOG" 2>&1 &
SERVER=$!
cleanup() {
  kill "$SERVER" 2>/dev/null
  command -v termux-wake-unlock >/dev/null 2>&1 && termux-wake-unlock
}
trap 'cleanup; echo; echo "Stopped."; exit 0' INT TERM
trap cleanup EXIT

up=0
for _ in $(seq 1 50); do
  if "$PY" -c "import urllib.request,sys; sys.exit(0 if b'<title>' in urllib.request.urlopen('$URL/', timeout=1).read() else 1)" 2>/dev/null; then
    up=1; break
  fi
  kill -0 "$SERVER" 2>/dev/null || break
  sleep 0.2
done
[ "$up" = 1 ] || stop "the app did not start." "Send me the last 5 lines of $LOG."
step 5 "app running at $URL"

if [ "$CHECK" = 1 ]; then
  echo "CHECK OK"
  exit 0
fi

command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock  # keep running with the screen off
if [ "$OPEN" = 1 ]; then
  if command -v termux-open-url >/dev/null 2>&1; then termux-open-url "$URL"
  elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL" >/dev/null 2>&1
  elif command -v open >/dev/null 2>&1; then open "$URL"
  fi
fi

echo
echo "Open $URL in Chrome if it did not open by itself."
echo "Keep Termux open in the background. Press Ctrl+C here to stop."
wait "$SERVER"
