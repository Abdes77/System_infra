cd /home/user/System_infra; bash .tmp/session/fresh-db.sh >/dev/null 2>&1 || exit 9
pnpm test packages/db/test/tenant-tables.test.ts 2>&1 | grep -E "^ +Tests"
q() { su postgres -c "psql -d erp_test -At -c \"$1\""; }
q "vacuum analyze"; echo "cpus $(nproc) tenants before $(q 'select count(*) from platform.tenants') $(git rev-parse --short HEAD)"
s=$(date +%s); pnpm kpi:k1 --gate > .tmp/k1.log 2>&1; x=$?; echo "k1 exit $x in $(( $(date +%s)-s )) s; tenants after $(q 'select count(*) from platform.tenants')"; tail -25 .tmp/k1.log; date -u; exit $x
