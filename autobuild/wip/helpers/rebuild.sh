#!/bin/bash
# Rebuild the local test database; refuses while anything uses it.
cd /home/user/System_infra
[ -e /tmp/t18l-test-database.lock ] && { echo "lock held"; exit 1; }
pgrep -f "vitest|playwright test" >/dev/null && { echo "tests run"; exit 1; }
su postgres -c "psql -Atc 'drop database erp_test'" && pnpm -s db:setup && pnpm -s db:migrate --target test 2>&1 | tail -2
su postgres -c "psql -d erp_test -Atc \"select pg_size_pretty(pg_database_size('erp_test')), (select count(*) from platform.tenants)\""
