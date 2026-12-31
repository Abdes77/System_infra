# TBLK4S13 · Acceptance

## Outcome

The track's figures are measured on the final code and written down. You run every suite to its end; the gate reads what the runs wrote and refuses a record of other code. You change no code.

## Read

- autobuild/SPEC.md "KPIs of this track"; the reports of this track, lines `Shell:`, `KB1:`, `Browser:`, `Requests:`, `Verdict:`

## Owns

- docs/acceptance/suites.json, autobuild/kpi.json, docs/KPI_LOG.md (written by the commands), your report

## What to do, one after another, nothing beside it (the suites share ports, `apps/client/dist` and databases, and measure time)

Give long calls `timeout: 600000`. `tblk4.sh run` works in the background: give the same command again until it shows `RUN-END`.

0. `bash autobuild/steps/tblk4.sh judged` and `bash autobuild/steps/tblk4.sh whole TBLK4S13 share`: the review on Fable holds for this code, and the code had its whole green run. If one is red, stop at once: `STATUS: BLOCKED` with its words; measuring would be for nothing
1. `pg_ctlcluster 16 main start`; `node tools/db/ensure.mjs`
2. `node tools/checks/blocks-first.mjs --count --blocks`
3. `pnpm test packages/settings-registry/test/bound.test.ts`, then `packages/server/test/settings-module/bound-modules.test.ts`, then `packages/runtime/test/modules/bound-modules.test.tsx`, a command each (500 random documents each)
4. `bash autobuild/steps/tblk4.sh run accept 'K6_STEP=TBLK4S13 pnpm accept:run --only test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k3,kpi:k4,kpi:k6,kpi:k7 --strict'` (about 70 minutes; each suite keeps its limit of tools/accept/suites.json)
5. `bash autobuild/steps/tblk4.sh accepted test:e2e test:a11y check:selftest frozen:reviewed e2e-gate:reviewed kpi:k1 kpi:k2 kpi:k3 kpi:k4 kpi:k6 kpi:k7`: exit 0; the gate runs the same

**A suite stopped on time alone** (`timedOut`, no failed test in its output) is run to its end, and both readings go into the report: `bash autobuild/steps/tblk4.sh run e2e-1 'node tools/e2e/shard.mjs 1/3'`, then `e2e-2`, `e2e-3`, together the whole browser suite as on GitHub; a KPI as `run kpi-k1 'pnpm kpi:k1 --gate'`. No limit is raised.

**A test that fails** is not a matter of time: find the cause, and when it lies in the code report `STATUS: BLOCKED` with it, so that a step with a review repairs it. **You do not run `pnpm verify`:** the whole run before you is of this very code (orders 1123, 1214), and the gate asks for it.

## Done when

- the report has a table with target, reading and verdict for: values unchanged (500 per module), KB1 (one address less), KB4 (`bash autobuild/steps/tblk4.sh shell`: at most 2.0 kB over main's own figure; one request for the page's file, no more requests of the API than before, the shared chunks by name and loaded once a session, a second page asks only for its own file: the cases by name), KB3 (0 leaks, 100 %), K3, K4, K6, K7 beside main's readings of autobuild/kpi.json before this step ("not worse"), the seconds of e2e/blocks-settings.spec.ts (at most 25)
- the lines `KB1:`, `KB4:`, `Deploy: nothing` (looked up: no migration, no variable, no start-up check), `Deleted files:` with `git diff --name-status --no-renames --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` (only the view files TBLK4S09 took away) and `Not verified:` (only what this machine truly cannot run, with its reason), each at the first column without markup
- no file of packages, apps, tools, e2e or templates is changed
- the gate's commands exit 0
