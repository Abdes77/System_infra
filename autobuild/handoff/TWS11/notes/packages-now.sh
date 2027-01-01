#!/bin/bash
# Order 1263: all tests of the packages a step touches and of those that use them, every project.
# A folder counts as a user when package.json says so or a file of it imports the package or a file of it
# (tools/ has no package.json of its own; review of TWS11S09c).
# STEP=<id> bash .tmp/session/packages-now.sh [more test folders]   (run in the background)
cd /home/user/System_infra || exit 1
files=${FILES:-$(git status --porcelain -uall | cut -c4- | sed "s/.* -> //")}
names=$(for d in $(echo "$files" | grep -oE '^(packages|apps)/[^/]+' | sort -u); do [ -f $d/package.json ] && node -p "require('./$d/package.json').name"; done)
[ -n "$names" ] || { echo "no package touched"; exit 9; }
f=(); for n in $names; do f+=(--filter "...$n"); done
dirs=$( { pnpm "${f[@]}" ls --depth -1 --parseable | sed "s#^$PWD/##" | grep -E '^(packages|apps)/'; echo "$files" | grep -oE '^tools/[^/]+/' | sed 's#/$##'; for n in $names; do d=$(git grep -l "\"name\": \"$n\"" -- 'packages/*/package.json' 'apps/*/package.json' | head -1 | xargs dirname); git grep -lE "(from|import|import\(|require\() ?['\"]($n(/[^'\"]*)?|(\.\./)+([^'\"]*/)?$(basename $d)/(src|test)/[^'\"]*)['\"]" -- 'packages/*.ts' 'packages/*.tsx' 'packages/*.mjs' 'apps/*.ts' 'apps/*.tsx' 'tools/*.ts' 'tools/*.mjs' | cut -d/ -f1,2; done; printf '%s\n' "$@"; } | grep . | sort -u)
echo "touched: $(echo $names)"; echo "tested: $(echo $dirs)"
[ -n "$DRY" ] && exit 0
bash .tmp/session/fresh-db.sh || exit 9
su postgres -c "psql -d erp_test -At -c 'vacuum analyze'"
echo "commit $(git rev-parse --short HEAD) cpus $(nproc)"; date -u; s=$(date +%s)
pnpm test $(for d in $dirs; do echo "$d/"; done) > .tmp/${STEP:-step}-packages.log 2>&1; x=$?
echo "Packages: exit $x in $(( $(date +%s) - s )) s"; date -u
grep -aE '^ *(FAIL|Test Files|Tests) ' .tmp/${STEP:-step}-packages.log | tail -20
exit $x
