# TBLK2S15 · Acceptance

## Outcome

The track's figures are measured on the final code and written down. You run every suite to its end; the gate reads what the runs wrote and refuses a record of other code.

## Read

- autobuild/SPEC.md "KPIs of this track"; the reports TBLK2S01 to S14 (first lines, `Shell:`, `K1:`, `K2:`, `KB2:`, `Twins:`, `Joined:`)

## Owns

- docs/acceptance/suites.json, autobuild/kpi.json, docs/KPI_LOG.md (written by the commands), your report. No product code, no test, no check.

## What to do, one after another, nothing beside it (the suites share ports, `apps/client/dist`, databases and the timing of the machine)

`tblk2.sh run` works in the background and goes on when your turn ends: give the same command again until it shows `RUN-END`, with `timeout: 600000`.

1. `pg_ctlcluster 16 main start`; `node tools/db/ensure.mjs`
2. `bash autobuild/steps/tblk2.sh main-shell`
3. `bash autobuild/steps/tblk2.sh run kb2 'node tools/perf/module-views.mjs --gate'`. It removes its 5,000 customers itself and says how many are left: 0, or K3 in point 4 is no reading. Not 0: say so and stop.
4. `bash autobuild/steps/tblk2.sh run accept 'K6_STEP=TBLK2S15 pnpm accept:run --only test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k3,kpi:k4,kpi:k6,kpi:k7 --strict'` (about 70 minutes; each suite has its own limit of `tools/accept/suites.json`, which is never raised)
5. `bash autobuild/steps/tblk2.sh accepted`: exit 0. The gate runs the same command. Read figures from the files it reads, not from your memory.

**A suite stopped on time alone** (`timedOut` in docs/acceptance/suites.json, no failed test in its output) is run to its end, and both readings go into the report:

- `test:e2e`: `bash autobuild/steps/tblk2.sh run e2e-1 'node tools/e2e/shard.mjs 1/3'`, then `e2e-2` with `2/3`, `e2e-3` with `3/3`. Together they are the whole suite, as on GitHub.
- a KPI: `bash autobuild/steps/tblk2.sh run kpi-k1 'pnpm kpi:k1 --gate'`, and in the same way `kpi-k2`, `kpi-k3`, `kpi-k4`, `kpi-k6`, `kpi-k7`.

**You do not run `pnpm verify`.** The whole run of S14 is one of this very code, and the gate compares every file. A test that fails is not a matter of time: find the cause, and when it lies in the code, report `STATUS: BLOCKED` with it, so that a step with a review repairs it.

### Added after the merge of TBLK1

- TBLK1 and `main` 2efc83bb8f are merged in since TBLK2S06 (e68674a5cb). TBLK1's run files lie in `autobuild/archive/TBLK1/`; main's text of a file it changed counts, not the line numbers here.

## Done when

- the report has a table with target, reading and verdict for KB2 (all four readings), KB3 (K1, K2), KB4 (shell beside the merged main; no request more: the case of packages/runtime/test/modules/cost.test.tsx by name), "same as the twin" (rounds, differences), K3, K4, K6, K7 beside the readings of main ("not worse"), and the lines `KB2:`, `KB3:`, `KB4:`, `Deploy:` and `Not verified:`, each at the first column without markup
- `Deploy:` is checked, not remembered: `git diff --name-only origin/main...HEAD -- packages/db/migrations` , variables, start-up checks; expected: `Deploy: nothing`
- point 5 exits 0. `Not verified:` names only what this machine truly cannot run, each with its reason
- the report has `Deleted files:` with the output of `git diff --name-status --diff-filter=D --no-renames origin/main...HEAD -- . ':!autobuild/archive'`: none is expected
- no file of packages, apps, tools, e2e or templates is changed by this step

## Out of scope

- Documents (TBLK2S16); merging main.
