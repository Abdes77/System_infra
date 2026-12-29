# TBLK1S09 · Acceptance

## Outcome

The track's figures are measured on the final code and written down. You run every suite to its end; the gate reads what the runs wrote and refuses a record of other code.

## Read

- autobuild/SPEC.md "KPIs of this track"; the reports TBLK1S01 to TBLK1S08 (first lines, `Shell:`, `Counted:`, `Count:`, `Trial:`)

## Owns

- docs/acceptance/suites.json, autobuild/kpi.json, docs/KPI_LOG.md (written by the commands), your report. No product code, no test, no check.

## What to do, one after another, nothing beside it (the suites share ports, `apps/client/dist`, databases and the timing of the machine)

Give long calls `timeout: 600000`. `tblk1.sh run` and `verify` work in the background: give the same command again until it shows `RUN-END` or `VERIFY-END`.

1. `pg_ctlcluster 16 main start`; `node tools/db/ensure.mjs`
2. `node tools/checks/blocks-first.mjs --count --blocks`
3. `bash autobuild/steps/tblk1.sh run accept 'K6_STEP=TBLK1S09 pnpm accept:run --only test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k3,kpi:k4,kpi:k6,kpi:k7 --strict'` (about 70 minutes; each suite has its own limit of `tools/accept/suites.json`, which is never raised)
4. `bash autobuild/steps/tblk1.sh verify TBLK1S09` (an hour or more, in a worktree of its own, on the last commit; exit 3 means still running), then the line `Verify: exit 0 in <n> s` in the report
5. `bash autobuild/steps/tblk1.sh accepted`: exit 0. The gate runs the same command. Read figures from the files it reads, not from your memory.

**A suite stopped on time alone** (`timedOut` in docs/acceptance/suites.json, no failed test in its output; `test:e2e` and `kpi:k1` were last stopped so on main) is run to its end, and both readings go into the report:

- `test:e2e`: `bash autobuild/steps/tblk1.sh run e2e-1 'node tools/e2e/shard.mjs 1/3'`, then `e2e-2` with `2/3`, `e2e-3` with `3/3`. Together they are the whole suite, as on GitHub.
- a KPI: `bash autobuild/steps/tblk1.sh run kpi-k1 'pnpm kpi:k1 --gate'`, and in the same way `kpi-k2`, `kpi-k3`, `kpi-k4`, `kpi-k6`, `kpi-k7`.

`verify` is not run through `pnpm accept:run`: its limit there is 1,000 s and a full run needs longer here (docs/HOWTO.md "Keep pnpm verify under its limit"; the same was done for TUI17 and TIMPVAS01). A test that fails is not a matter of time: find the cause, and when it lies in the code,
report `STATUS: BLOCKED` with it, so that a step with a review repairs it.

## Done when

- the report has a table with target, reading and verdict for: every screen of today has a line (KB1), every fixture found (number of fixtures of `blocks-first` and `module-catalogue`), KB4 (shell at most 2 kB larger than the 344.25 kB before the track, so at most 346.25; no request more: the case of packages/runtime/test/modules/cost.test.tsx by name), K1, K2, K3, K4, K6 and K7 beside the readings of main in autobuild/kpi.json before this step ("not worse"), and the lines
  `KB1:`, `KB4:`, `Deploy: nothing` (check it: no migration, no variable, no start-up check) and `Not verified:`, each at the first column without markup
- point 5 exits 0. `Not verified:` names only what this machine truly cannot run, each with its reason; K3, K4 and K7 are not among them unless their run says so
- no code file is changed by this step
- the report has `Deleted files:` with the output of `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`: only the three files this track moved out of apps/client/src/views/settings/parts
- no file of packages, apps, tools, e2e or templates is changed by this step

## Out of scope

- Documents (TBLK1S10); merging main.
