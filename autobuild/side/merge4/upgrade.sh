#!/usr/bin/env bash
# an empty database, migrated with our branch's files, then with the merge's; run again; its schema is compared with one migrated from empty
set -eu; S=/tmp/claude-0/s/794011199913/scratchpad; W=$S/t15i-side-01a; cd "$W"; export SIDE_PORT=5436; . $S/side-tools/env.sh
old=$W/.tmp/old-migrations; rm -rf "$old"; mkdir -p "$old"; git archive ${1:-HEAD} packages/db/migrations | tar -x -C "$old"
pw=$(sed -nE 's#^MIGRATOR_TENANT_DATABASE_URL=postgres://erp_migrator:([^@]*)@.*#\1#p' .env.test)
q() { su postgres -c "psql -p 5436 -qAtc \"$1\""; }
for d in erp_upg erp_new; do q "drop database if exists $d"; q "create database $d owner erp_migrator"; done
cat > packages/db/src/zz-upgrade.ts <<T
import { migrate } from './migrate.ts';
const [db, dir] = process.argv.slice(2);
const url = \`postgres://erp_migrator:$pw@localhost:5436/\${db}\`;
const env = { ...process.env, APP_ENV: 'test', MIGRATOR_PLATFORM_DATABASE_URL: url, MIGRATOR_TENANT_DATABASE_URL: url };
const names: string[] = [];
const r = await migrate({ env, ...(dir ? { migrationsDir: dir } : {}), generated: 'skip', log: () => {} });
names.push(...r.applied.map((a) => a.kind + '/' + a.name));
console.log(db, dir ? 'our branch' : 'merge', names.length, 'applied, retries', r.retries, names.filter((n) => /15[0-9][0-9]_/.test(n)).join(' '));
T
trap 'rm -f packages/db/src/zz-upgrade.ts' EXIT
npx tsx packages/db/src/zz-upgrade.ts erp_upg "$old/packages/db/migrations"
npx tsx packages/db/src/zz-upgrade.ts erp_upg
npx tsx packages/db/src/zz-upgrade.ts erp_upg
npx tsx packages/db/src/zz-upgrade.ts erp_new
for d in erp_upg erp_new; do su postgres -c "pg_dump -p 5436 -s $d" | grep -v '^\\\(un\)\?restrict' > .tmp/$d.sql; done
wc -l .tmp/erp_upg.sql .tmp/erp_new.sql; diff <(sort .tmp/erp_upg.sql) <(sort .tmp/erp_new.sql) && echo 'schemas alike (lines, any order)'
for d in erp_upg erp_new; do q "drop database $d"; done
