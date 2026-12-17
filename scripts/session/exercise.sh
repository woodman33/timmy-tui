#!/usr/bin/env bash
# Round R22: a scripted demonstration of `timmy session` on this machine. It is a script, not a person's use of Timmy.
#
# What it does: makes a scratch project folder with a receipt store of its own, opens one /bin/sh one-liner as a
# session on a tmux server of its own, types into it, reads it, ends it, closes it and verifies the receipt chain.
# It starts no harness and no model, touches no tmux server but the ones it starts, and leaves the scratch folder so
# its records can be read (its path is printed at the end).
#
#   scripts/session/exercise.sh                      the /bin/sh demonstration only
#   scripts/session/exercise.sh --harness rig        also: open that harness, show its first screen, close it
#   scripts/session/exercise.sh --harness rig --route ollama:<model>
#
# --harness starts the real program. Nothing is typed into it, so Timmy asks it for no model call; what the program
# does by itself when it starts (its own first-run helpers, its own network calls) is the program's own.
#
# TIMMY="<command>" chooses the CLI (default: this checkout's built bin, dist/timmy.js, else its source through tsx).
set -u

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
HARNESS=""; ROUTE=""
usage() { echo "usage: $0 [--harness <id>] [--route <endpoint>:<model>]" >&2; exit 2; }
while [ $# -gt 0 ]; do
  case "$1" in
    --harness) [ $# -ge 2 ] || usage; HARNESS="$2"; shift 2 ;;
    --route) [ $# -ge 2 ] || usage; ROUTE="$2"; shift 2 ;;
    *) usage ;;
  esac
done

if [ -n "${TIMMY:-}" ]; then read -r -a T <<<"$TIMMY"
elif [ -f "$REPO/dist/timmy.js" ]; then T=(node "$REPO/dist/timmy.js")
else T=(node --import "file://$REPO/node_modules/tsx/dist/loader.mjs" "$REPO/timmy.ts"); fi

command -v tmux >/dev/null 2>&1 || { echo "tmux is not installed: the tmux engine cannot run here" >&2; exit 1; }
"${T[@]}" session --help 2>/dev/null | grep -q 'timmy session open' || { echo "this timmy (${T[*]}) has no \`timmy session\` yet: build it (npm run build) or set TIMMY to one that does" >&2; exit 1; }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/timmy-session-exercise.XXXXXX")"
export TIMMY_STORE="$WORK/store" TIMMY_LOGS_OPEN=0
cd "$WORK" || exit 1
FAILED=0
OPENED=()
say() { printf '\n== %s\n' "$*"; }
run() { printf '$ timmy %s\n' "$*"; "${T[@]}" "$@"; local code=$?; [ $code -eq 0 ] || printf '(exit %s)\n' "$code"; return $code; }
must() { run "$@" || { FAILED=1; echo "FAILED: timmy $*"; }; }
id_of() { sed -n 's/^opened \(s_[a-z0-9]*\) .*/\1/p' | head -1; }
cleanup() { for s in "${OPENED[@]:-}"; do [ -n "$s" ] && "${T[@]}" session close "$s" >/dev/null 2>&1; done; }
trap cleanup EXIT

echo "SCRIPTED DEMONSTRATION of timmy session. tmux: $(tmux -V). Scratch project: a temporary folder with its own receipt store."

say "what this build has"
must session engines
must session harnesses
must session endpoints

say "open a /bin/sh one-liner as a session (a person at the CLI needs no approval)"
OUT="$("${T[@]}" session open -- /bin/sh -c 'printf "ready> "; IFS= read -r line; printf "got:[%s]\n" "$line"; IFS= read -r _; exit 7')" || FAILED=1
printf '$ timmy session open -- /bin/sh -c ...\n%s\n' "$OUT"
S="$(printf '%s\n' "$OUT" | id_of)"
if [ -z "$S" ]; then echo "FAILED: no session opened"; exit 1; fi
OPENED+=("$S")

say "wait for its prompt, type a line, wait for the answer, read it"
must session wait "$S" --match 'ready>$' --timeout 15
must session send "$S" -- '-typed by the script; with $HOME left alone;'
must session wait "$S" --match 'got:\[.*\]$' --timeout 15
must session read "$S" --lines 3
LAST="$("${T[@]}" session read "$S" --lines 1)"
[ "$LAST" = 'got:[-typed by the script; with $HOME left alone;]' ] || { FAILED=1; echo "FAILED: the program got something else: $LAST"; }

say "end it (one more Enter), see its own exit status, close it"
must session keys "$S" Enter
must session wait "$S" --exit --timeout 15
must session show "$S"
must session close "$S"
must session ls

if [ -n "$HARNESS" ]; then
  say "REAL PROGRAM: open the $HARNESS harness, wait until its screen is quiet, show its first screen, close it (nothing is typed into it)"
  ARGS=(session open --harness "$HARNESS"); [ -n "$ROUTE" ] && ARGS+=(--route "$ROUTE")
  OUT="$("${T[@]}" "${ARGS[@]}")"; CODE=$?
  printf '$ timmy %s\n%s\n' "${ARGS[*]}" "$OUT"
  if [ $CODE -ne 0 ]; then echo "(exit $CODE) the harness was not opened; the rest of the demonstration stands"; else
    H="$(printf '%s\n' "$OUT" | id_of)"; OPENED+=("$H")
    run session wait "$H" --quiet 3000 --timeout 60
    must session read "$H" --lines 40
    must session show "$H"
    must session close "$H"
  fi
fi

say "the receipt chain of this demonstration"
must verify

say "result"
if [ $FAILED -eq 0 ]; then echo "PASSED: every step of the scripted demonstration did what it said."; else echo "FAILED: at least one step did not do what it said (see above)."; fi
echo "Its records are kept in: $WORK"
exit $FAILED
