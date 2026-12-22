#!/bin/bash
# Rebuilds the LOCAL test database (127.0.0.1 cluster 16/main, database erp_test: only rows test
# runs made in this container). Refuses while anything is connected to it.
cd /home/user/System_infra || exit 1
n=$(sudo -u postgres psql -Atc "select count(*) from pg_stat_activity where datname='erp_test'") || exit 1
[ "$n" = 0 ] || { echo "erp_test in use by $n connections; not rebuilt"; exit 1; }
sudo -u postgres psql -qc 'drop database if exists erp_test' || exit 1
pnpm db:setup 2>&1 | tail -1
pnpm db:migrate --target test 2>&1 | tail -1
