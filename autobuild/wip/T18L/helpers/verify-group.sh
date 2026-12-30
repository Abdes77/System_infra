#!/bin/bash
# verify-group.sh: the shared whole run of the five steps, in /home/user/wt-verify (its own PostgreSQL)
for d in erp_test erp_moved_platform erp_moved_tenant erp_multi_platform erp_multi_a erp_multi_b; do su postgres -c "psql -Atc 'drop database if exists $d'"; done; pnpm -s db:setup | tail -1; pnpm -s db:migrate --target test | tail -1; pnpm -s db:migrate | tail -1
c(){ git log HEAD -6 --format=%H --grep="^stack: $1\$" | head -1; }
A=; for s in T18LS08b T18LS14 T18LS15 T18LS18 T18LS20; do A="$A $s=$(c $s)"; done; echo $A
node autobuild/steps/t18l-checks.mjs verify $A || exit 1
while :; do node autobuild/steps/t18l-checks.mjs wait T18LS20 review for=14400 > .tmp/wait.out 2>&1; c=$?; [ $c -eq 3 ] || break; done
tail -3 .tmp/wait.out; exit $c
