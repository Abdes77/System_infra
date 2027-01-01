#!/bin/bash
# The tests of the touched packages, or the whole verify, of a step of track TWS12, alone on the machine
# (order 1263): package-tests.sh <step> [verify]. The packages come from gate.mjs, the result goes to
# runs/<step>.<packages|verify>.json with the hash of the code. It commits and pushes nothing.
# The last step of a stack runs for all of its steps; the ones before it get no run and are refused here.
# HANDOVER.md says when. Exit code: that of the run; 1 also when the code changed while it ran.
cd "$(dirname "$0")/../../.." || exit 1
H=autobuild/handoff/TWS12; STEP=$1; KIND=${2:-packages}
case "$STEP" in TWS12S*) ;; *) echo "usage: package-tests.sh <step> [verify]"; exit 2;; esac
case "$KIND" in packages|verify) ;; *) echo "the second word is verify or nothing"; exit 2;; esac
mkdir -p .tmp
exec 9> .tmp/TWS12-run.lock; flock -n 9 || { echo "another run is going on"; exit 2; }
LIST=$(node $H/gate.mjs packages "$STEP" "$KIND") || exit 1
[ "$KIND" = packages ] && [ -z "$LIST" ] && { echo "no code was changed: no run is due"; exit 0; }
OUT=.tmp/TWS12-$STEP-$KIND.out; DB=.tmp/TWS12-$STEP-prepare.out
rm -f .tmp/TWS12-run.json  # so that the result of an earlier run is never saved as this one's
BEFORE=$(node $H/gate.mjs hash) || exit 1
FROM=$(date -u +%FT%H:%MZ); S=$(date +%s)
# A test database built anew. page-data-settings is red with a cold cache, so it runs once before.
# The server outlives this script and must not keep its lock: 9>&-.
{ pg_ctlcluster 16 main start 9>&-; su postgres -c "psql -c 'drop database if exists erp_test'"
  pnpm db:setup && pnpm db:migrate; echo "PREPARE $?"
  pnpm test apps/client/test/page-data-settings.test.tsx
  su postgres -c "psql -d erp_test -c 'vacuum analyze'"; } > "$DB" 2>&1
grep -q '^PREPARE 0$' "$DB" || { echo "the database could not be built, see $DB"; exit 1; }
# One command: vitest and verify already use every processor there is, and run what measures time alone
# (the project node-alone of vitest.config.ts). A second one beside it would only share the database.
if [ "$KIND" = verify ]; then CMD="pnpm verify"; else CMD="pnpm test $LIST"; fi
$CMD > "$OUT" 2>&1; CODE=$?
AFTER=$(node $H/gate.mjs hash)
SECONDS_TAKEN=$(( $(date +%s) - S ))
CMD="$CMD" CODE=$CODE LIST="$LIST" KIND=$KIND BEFORE=$BEFORE AFTER=$AFTER FROM=$FROM TOOK=$SECONDS_TAKEN OUT=$OUT node -e '
const e = process.env, fs = require("node:fs");
const log = fs.readFileSync(e.OUT, "utf8").replace(/\u001b\[[0-9;]*m/g, "");
const exit = Number(e.CODE);
const red = exit === 0 ? [] : [...new Set(log.split("\n").filter((l) => /^\s*FAIL |AssertionError|error TS\d|KINB9 p95|^verify: /.test(l)))].slice(0, 60);
fs.writeFileSync(".tmp/TWS12-run.json", JSON.stringify({ from: e.FROM, to: new Date().toISOString().slice(0, 16) + "Z", seconds: Number(e.TOOK), exit,
  hash: e.BEFORE, hashAfter: e.AFTER, ...(e.KIND === "packages" ? { packages: e.LIST.split(" ") } : {}),
  commands: [{ command: e.CMD, exit }], counts: log.split("\n").filter((l) => /^\s*(Test Files|Tests) /.test(l)).slice(-2).map((l) => l.trim()), ...(red.length ? { red } : {}) }));'
F=$(node $H/gate.mjs save "$STEP" "$KIND" .tmp/TWS12-run.json) || exit 1
cat "$F"
[ "$BEFORE" = "$AFTER" ] || { echo "the code changed while it ran: this run counts for nothing"; exit 1; }
exit $CODE
