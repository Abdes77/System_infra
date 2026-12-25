#!/bin/bash
# rebuild.sh: every local database from empty (chain session, order 165; all of them since 25 December 2026): erp_test grows with every run and
# slows the tests that read every tenant table, and a migration of ours that was corrected in its own file (TADM-contract.md section 5) is
# refused by every database that has the old one, the targets `multi` and `moved` of tools/db/global-setup.mjs among them.
# Run it through `lane.sh full` only, so that nothing else uses the database.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/../.."
# Names of tools/db/lib.mjs only, and only of the form erp_…; the scratch databases of tests are not among them.
names=$(node --input-type=module -e 'import { databases } from "./tools/db/lib.mjs"; console.log(databases.join("\n"))')
[ -n "$names" ] || { echo 'rebuild: no database names in tools/db/lib.mjs'; exit 1; }
for d in $names; do
  [[ $d =~ ^erp_[a-z_]+$ ]] || { echo "rebuild: \"$d\" is no name of a local database"; exit 1; }
  runuser -u postgres -- psql -v ON_ERROR_STOP=1 -qc "drop database if exists $d with (force)"
done
pnpm db:setup > /dev/null
pnpm db:migrate --target test | tail -1
pnpm db:migrate | tail -1
