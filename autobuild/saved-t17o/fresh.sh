#!/bin/bash
# drops the closing line's own erp_* databases (never kept_*) and makes them anew from this checkout
set -e; cd /tmp
su postgres -c "/usr/lib/postgresql/16/bin/psql -v ON_ERROR_STOP=1 -At -c \"select format('drop database %I;', datname) from pg_database where datname like 'erp\\_%'\"" > /tmp/claude-0/s/043233748032/scratchpad/drop.sql
su postgres -c "/usr/lib/postgresql/16/bin/psql -v ON_ERROR_STOP=1 -At" < /tmp/claude-0/s/043233748032/scratchpad/drop.sql | sort | uniq -c
cd $1; pnpm db:setup 2>&1 | tail -1; (pnpm db:migrate && pnpm db:migrate --target test) 2>&1 | grep "migrate: ok"
