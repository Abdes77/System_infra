#!/bin/bash
# Rebuilds the LOCAL test database erp_test of this container. Refuses while tests or servers run.
cd /home/user/System_infra || exit 1
busy=$(for p in $(pgrep -f "vitest|tools/verify.mjs|tools/kpi/|dev/stack.mjs|playwright"); do c=$(cat /proc/$p/comm 2>/dev/null); case "$c" in bash|sh|"") ;; *) echo "$p $c $(tr '\0' ' ' < /proc/$p/cmdline | cut -c1-100)";; esac; done)
if [ -n "$busy" ]; then echo "refused: a test run or server is running"; echo "$busy" | head -4; exit 1; fi
pg_lsclusters | grep -q online || pg_ctlcluster 16 main start
q() { su postgres -c "psql -At -v ON_ERROR_STOP=1 -c \"$1\""; }
echo "before: $(q "select pg_size_pretty(pg_database_size('erp_test'))")"
q "drop database erp_test" && pnpm db:setup 2>&1 | tail -1 && pnpm db:migrate 2>&1 | tail -1 && pnpm db:migrate --target test 2>&1 | tail -1
echo "after: $(q "select pg_size_pretty(pg_database_size('erp_test'))")"
