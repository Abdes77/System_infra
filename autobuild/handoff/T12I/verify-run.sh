#!/bin/bash
# The whole verify of a step, run by the track session between build and gate: verify-run.sh <label>.
# Builds erp_test anew, runs `pnpm verify` and writes verify-<label>.txt beside this file, which
# verify-check.sh compares with the code in the gate. About 65 to 85 minutes: start it detached, not
# across midnight UTC, with nothing else running. It commits and pushes nothing.
set -uo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd) || exit 1
cd "$(git -C "$HERE" rev-parse --show-toplevel)" || exit 1
L=${1:-}
[[ $L =~ ^[A-Za-z0-9_-]+$ ]] || { echo "usage: verify-run.sh <label>" >&2; exit 2; }
mkdir -p .tmp
exec 9> .tmp/verify-run.lock
flock -n 9 || { echo "verify-run: another run is under way" >&2; exit 2; }
O=.tmp/verify-$L.out; R="$HERE/verify-$L.txt"
# An older result must not stand while this run is under way, nor when it is cut off.
rm -f "$R"
HEAD_NOW=$(git rev-parse HEAD)
{
  pg_ctlcluster 16 main start
  su postgres -c "psql -c 'drop database erp_test'"
  pnpm db:setup
  pnpm db:migrate
  pnpm test apps/client/test/page-data-settings.test.tsx
  su postgres -c "psql -d erp_test -c 'vacuum analyze'"
} > ".tmp/verify-prep-$L.out" 2>&1 9>&-
PREP=$(grep -E "Tests " ".tmp/verify-prep-$L.out" | tail -1 | xargs)
BEFORE=$("$BASH" "$HERE/verify-check.sh" --hash) || { echo "verify-run: no hash of the tree" >&2; exit 1; }
S=$(date +%s); FROM=$(date -u '+%F %H:%M')
pnpm verify > "$O" 2>&1 9>&-; C=$?
N=$(($(date +%s) - S)); echo "VERIFY EXIT $C" >> "$O"
AFTER=$("$BASH" "$HERE/verify-check.sh" --hash) || AFTER=unknown
{
  echo "Full pnpm verify: $L, written by verify-run.sh, $FROM to $(date -u '+%F %H:%M') UTC"
  echo "commit: $HEAD_NOW and the working tree"
  echo "tree before: $BEFORE"
  echo "tree after: $AFTER"
  echo "exit code: $C"
  echo "seconds: $N"
  echo "erp_test built anew before; page-data-settings alone before: ${PREP:-no result}"
  grep -E "Test Files|Tests  |^verify: " "$O" | tail -4
  if [ "$C" -ne 0 ]; then
    echo "red:"
    grep -E "^ FAIL|AssertionError|^Error:|❯ .*test\.tsx?:[0-9]+|KINB9 p95|error TS|lint/" "$O" | sort -u | head -60
  fi
} > "$R"
cat "$R"
[ "$BEFORE" = "$AFTER" ] || { echo "verify-run: the code changed while it ran" >&2; exit 1; }
exit "$C"
