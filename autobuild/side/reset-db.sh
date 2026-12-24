#!/bin/bash
# reset-db.sh <checkout> <port>: rebuilds the disposable local test database erp_test (board orders 165, 166).
# Without FORCE on purpose: PostgreSQL refuses the drop while anything is connected, and then nothing changes.
set -u; root=$1; port=$2; cd "$root" || exit 1
if pgrep -f "$root/node_modules/.*vitest.mjs run" >/dev/null; then echo "tests running: erp_test not rebuilt"; exit 0; fi
if [ "$port" != 5432 ]; then export SIDE_PORT=$port; . /tmp/claude-0/s/794011199913/scratchpad/side-tools/env.sh; fi
su postgres -c "psql -p $port -qc 'drop database if exists erp_test'" || { echo "erp_test is in use: not rebuilt"; exit 0; }
{ pnpm db:setup && pnpm db:migrate && pnpm db:migrate --target test; } > .tmp/reset-db.log 2>&1 || { echo "RESET FAILED"; tail -15 .tmp/reset-db.log; exit 1; }
echo "erp_test rebuilt: $(su postgres -c "psql -p $port -Atc \"select pg_size_pretty(pg_database_size('erp_test'))\"")"
