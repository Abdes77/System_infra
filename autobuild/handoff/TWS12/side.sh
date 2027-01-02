#!/bin/bash
# A step's own tests with typecheck, lint and check beside them, as tools/verify.mjs does it on three or
# more CPUs: side.sh <test paths...>. Every command runs to its end; the exit code is 0 only when all are.
# The tests are ONE vitest run: two would share the test databases. Whole output is printed.
cd "$(dirname "$0")/../../.." || exit 1
[ $# -gt 0 ] || { echo "usage: side.sh <test paths...>"; exit 2; }
# vitest says nothing of a path without a test when another path has one.
for p in "$@"; do
  find "$p" -name '*.test.ts*' ! -name '*.slow.test.*' ! -name '*.replica.test.*' | grep -q . || { echo "side.sh: $p holds no test that pnpm test runs"; exit 1; }
done
pg_ctlcluster 16 main start 2>/dev/null
node tools/db/ensure.mjs || exit 1
T=$(mktemp -d) || exit 1; trap 'rm -rf "$T"' EXIT
( bad=0; for c in typecheck lint check; do s=$SECONDS; echo "\$ pnpm $c"; pnpm "$c"; r=$?
    echo "side: $c exit $r, $((SECONDS - s)) s"; [ $r = 0 ] || bad=1; done; exit $bad ) > "$T/static" 2>&1 &
S=$!; s=$SECONDS
pnpm test "$@"; TESTS=$?
echo "side: tests exit $TESTS, $((SECONDS - s)) s"
wait $S; STATIC=$?
cat "$T/static"; grep -h '^side: ' "$T/static"; echo "side: tests exit $TESTS, static exit $STATIC"
[ $TESTS = 0 ] && [ $STATIC = 0 ]
