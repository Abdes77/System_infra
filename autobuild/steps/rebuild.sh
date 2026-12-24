#!/bin/bash
# rebuild.sh: erp_test from empty (chain session, order 165): it grows with every run and slows the tests that read every tenant table.
# Run it through `lane.sh full` only, so that nothing else uses the database.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/../.."
runuser -u postgres -- psql -v ON_ERROR_STOP=1 -qc 'drop database if exists erp_test'
pnpm db:setup > /dev/null && pnpm db:migrate --target test | tail -1
