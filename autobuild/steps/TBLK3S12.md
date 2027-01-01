# TBLK3S12 · Acceptance

## Outcome

The track's figures are measured on the final code and written down. You run every suite to its end; the gate reads what the runs wrote and refuses a record of other code.

## Read

- autobuild/SPEC.md "KPIs of this track"; the lines `KB5:`, `Old documents:`, `Matrix:`, `K1 suite:`, `K2 suite:`, `Browser seconds:`, `Shell:` of the reports TBLK3S01 to S11

## Owns

- docs/acceptance/suites.json, autobuild/kpi.json, docs/KPI_LOG.md (written by the commands), your report. No product code, no test, no check.

## What to do, one after another, nothing beside it (the suites share ports, `apps/client/dist`, databases and the timing of the machine)

Give long calls `timeout: 600000`. `tblk3.sh run` works in the background: give the same command again until it shows `RUN-END`.

1. `pg_ctlcluster 16 main start`; `node tools/db/ensure.mjs`
2. `bash autobuild/steps/tblk3.sh run accept 'K6_STEP=TBLK3S12 pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k3,kpi:k4,kpi:k6,kpi:k7 --strict'` (about 15 minutes; each suite has its own limit of `tools/accept/suites.json`, which is never raised)
3. `bash autobuild/steps/tblk3.sh run kb5 'pnpm test packages/runtime/test/modules/run.test.ts packages/runtime/test/modules/cost.test.tsx packages/config'`
4. `node tools/checks/blocks-first.mjs --count --blocks`
5. `bash autobuild/steps/tblk3.sh shell`, then `bash autobuild/steps/tblk3.sh accepted`: exit 0. The gate runs the same commands. Read figures from the files it reads, not from your memory.

**What the whole run holds.** The whole `pnpm verify`, `pnpm test:e2e` with the accessibility suite, the second-factor suite and the portal suite are jobs of the whole run on exactly this code (of TBLK3S11, or of a repair step after it), green before this step began (board orders 1031 and 1263). You do not run them here; `accepted` reads that run again and refuses without it.

**A suite stopped on time alone** (`timedOut` in docs/acceptance/suites.json, no failed test in its output; `kpi:k1` was stopped so on main on 1 January 2027, at 240 s) is run to its end, and both readings go into the report: `bash autobuild/steps/tblk3.sh run kpi-k1 'pnpm kpi:k1 --gate'`, in the same way `kpi-k2`, `kpi-k3`, `kpi-k4`, `kpi-k6`, `kpi-k7`.

A test that fails is not a matter of time: find the cause, and when it lies in the code, report `STATUS: BLOCKED` with it: the orchestrator then puts a repair step with its own review, reading on Fable and whole run before this one.

## Done when

- the report has a table with target, reading and verdict for KB5, KB3 (K1 and K2), old documents, KB4 (first load at most 2 kB over that of the main it is merged with and never over 350; no request more on a page of today: cost.test.tsx by name), KB1 (`blocks-first --count`, not above main), the browser suite of the track (at most 25 s), and K3, K4, K6, K7 beside the readings of main in autobuild/kpi.json before this step ("not worse"; for the first load the figure of autobuild/steps/tblk3-main-shell counts, because main's record of K6 may be older than its code)
- it has the lines, at the first column without markup: `KB3:`, `KB4:`, `KB5:`, `Deploy: nothing` (check it: no migration, no variable, no start-up check), `Deleted files:` with the output of `git diff --name-status --no-renames --diff-filter=D origin/main...HEAD -- . ':!autobuild'` (nothing is expected), and `Not verified:` (only what this machine truly cannot run, each with its reason). This step has no review: every figure is copied from the file named beside it, and the reviewer of TBLK3S13 compares them
- point 5 exits 0
- no file of packages, apps, tools, e2e or templates is changed by this step

The whole run of the acceptance is the one TBLK3S11 carries: exactly this code, since this step changes none, and green before this step began.

## Out of scope

- Documents (TBLK3S13); merging main.
