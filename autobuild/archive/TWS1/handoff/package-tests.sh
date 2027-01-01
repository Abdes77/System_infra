#!/bin/bash
# The tests of the touched packages (order 1263): package-tests.sh <label> <paths for pnpm test...>
cd /home/user/System_infra || exit 1
L=$1; shift; mkdir -p .tmp; O=.tmp/packages-$L.out; R=autobuild/handoff/TWS1/packages-$L.txt
tree() { { git rev-parse HEAD; git diff HEAD -- packages apps tools e2e; git ls-files -o --exclude-standard packages apps tools e2e | xargs -r sha256sum; } | sha256sum | cut -c1-16; }
P=$(tree)
{ su postgres -c "psql -c 'drop database erp_test'"; pnpm db:setup; pnpm db:migrate; pnpm test apps/client/test/page-data-settings.test.tsx; su postgres -c "psql -d erp_test -c 'vacuum analyze'"; } > .tmp/packages-prep.out 2>&1
S=$(date +%s); FROM=$(date -u +%H:%M)
pnpm test "$@" > "$O" 2>&1; C=$?
{ echo "pnpm test $*"
  echo "on $(git rev-parse HEAD) and the working tree, $(date -u +%F), $FROM to $(date -u +%H:%M) UTC; erp_test built anew before"
  echo "exit code: $C, seconds: $(( $(date +%s) - S )), code unchanged while it ran: $([ "$P" = "$(tree)" ] && echo yes || echo NO)"
  grep -E "Test Files|Tests  " "$O" | tail -2
  [ $C -ne 0 ] && grep -E "^ FAIL|AssertionError|^Error:|KINB9 p95" "$O" | sort -u | head -40
} > "$R"; cat "$R"; exit $C
