# TWS7S13a · Acceptance: the suites, once

## Outcome

The whole track is measured on its final code. You run the one full `pnpm verify`; **the gate of this step runs the slow suites, once, and you do not**: `pnpm test:e2e` alone takes about 36 minutes of its 40, and nothing may run beside it. The readings land in files, from which the next step writes the documents.

## Read

- autobuild/kpi.json (entries `K1`, `K2`, `KWS1` to `KWS3`), docs/acceptance/suites.json (entry `test:e2e`)
- `grep -nE -A6 '^[-*# ]*(Verify|Left open|For the chain session|Finding for the keeper)' autobuild/reports/TWS7S*.md`

## Owns

- autobuild/reports/TWS7S13a.md; what the gate's commands write themselves: autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance/suites.json

## Do not change

- Everything else. A failure is reported (`STATUS: BLOCKED`, the command and its last thirty lines), not repaired here: this step's gate would not see the repair reviewed.

## Interfaces

1. `git rev-parse --is-shallow-repository`: if `true`, `git fetch --unshallow origin` (the frozen check needs the history).
2. `pg_ctlcluster 16 main start`; then the full `pnpm verify` to its end, in the background: `mkdir -p .tmp; (S=$(date +%s); pnpm verify > .tmp/TWS7S13a.log 2>&1; echo "exit $? in $(($(date +%s)-S)) s" >> .tmp/TWS7S13a.log) &`. Wait with one command, repeated at most four times, with a shell time limit of
   600,000 ms: `timeout 590 sh -c 'until grep -q "^exit " .tmp/TWS7S13a.log; do sleep 5; done'; tail -n 3 .tmp/TWS7S13a.log`. About 27 minutes; over 1,000 s is no failure when every test passed (`autobuild/CHAIN_C.md`, difference 5). If only tests of other packages fail: run each alone, repeat the full run once, report both runs and write the test as `Finding for the keeper: …`.
3. Short checks: `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, `git fetch origin main` and `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` (must print nothing).
4. Copy the readings of K1 and K2 as they stand now into the report (`K1 before:`, `K2 before:`), so that the next step can compare: this track adds no table, procedure, permission or browser test, so nothing may move.
5. Stop every server and browser you started; end the report. **Do not run** `node tools/kpi/sites.mjs`, `pnpm kpi:k1`, `pnpm kpi:k2`, `pnpm test:e2e` or `pnpm accept:run`: the gate does, right after your report.

The report has, each at the start of a line: `Verify: exit 0 in <seconds> s` (only from a run that ended so), `Frozen:`, `E2E gate:`, `Deleted files:`, `K1 before:`, `K2 before:`, and `Finding for the keeper:` when there is one.

## Done when

- one full `pnpm verify` ended with exit 0, and the report has its `Verify:` line
- `frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed` exit 0, and no file of `main` is deleted
- the report has the lines above; `git status --short` shows nothing but the report; no server or browser is left running

## Out of scope

- The slow suites (the gate), the documents (TWS7S13b), repairs, merging `main`.
