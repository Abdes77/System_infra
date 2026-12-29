# TBLK1S09 · Acceptance

## Outcome

The track's figures are measured on the final code and written down. The gate of this step runs the long suites; you measure the short ones and report.

## Read

- autobuild/SPEC.md "KPIs of this track"; the reports TBLK1S01 to TBLK1S08 (first lines, `Shell:`, `Counted:`, `Count:`, `Trial:`)

## Owns

- docs/acceptance/suites.json, autobuild/kpi.json, docs/KPI_LOG.md (written by the commands), your report. No product code, no test, no check.

## What to do, one after another (they share ports, `apps/client/dist` and the timing of the machine)

1. `pg_ctlcluster 16 main start`; `node tools/db/ensure.mjs`
2. `node tools/checks/blocks-first.mjs --count --blocks`
3. `K6_STEP=TBLK1S09 pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k6 --strict` (about five minutes, nothing beside it: K6 measures time)
4. Read the results out of docs/acceptance/suites.json, autobuild/kpi.json and apps/client/dist/bundle-report.json, not out of your memory, and write the report.

**Do not run** `pnpm verify`, `pnpm test:e2e` or `pnpm test:a11y` yourself: the gate runs each of them to its end on the same code right after your report (more than an hour together), and reads your records of point 3 instead of running those again.
The suite `verify` of `pnpm accept:run` is not used: its limit of 1,000 s is never raised and `pnpm verify` needs longer here; the gate runs the same command itself (`autobuild/CHAIN_C.md`, differences 5 and 8). A failure of the gate comes back to you with its output: find
the cause, and when it lies in the code, report `STATUS: BLOCKED` with it, so that a step with a review repairs it.

## Done when

- the report has a table with target, reading and verdict for: every screen of today has a line (KB1), every fixture found (number of fixtures of `blocks-first` and `module-catalogue`), KB4 (shell at most 2 kB larger than the 344.25 kB before the track, so at most 346.25; no request more), and the lines
  `KB1:`, `KB4:`, `Deploy: nothing` (check it: no migration, no variable, no start-up check) and `Not verified:`, each at the first column without markup
- points 2 and 3 exit 0, and each of the four records of point 3 in docs/acceptance/suites.json is `pass` and newer than the last commit of code
- the report has `Deleted files:` with the output of `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`: only the three files this track moved out of apps/client/src/views/settings/parts (without a merge base in this shallow clone: say so)
- no file of packages, apps, tools, e2e or templates is changed by this step

## Out of scope

- Documents (TBLK1S10); merging main.
