# TWS3S18 · The suites, once

## Outcome

On the branch with the current `main` every suite and every measurement that decides ran once on one and the same code, and the report holds what each said.

## Read

- autobuild/SPEC.md, "Gates" and "KPIs of this track"; docs/HOWTO.md, "After merging main"; autobuild/CHAIN.md, "A track is finished when"
- the lines `Package tests:` and `Verify:` of the review reports TWS3S01 to TWS3S17; docs/KPI_LOG.md, the last rows of KWS11 and KWS12

## Owns

- autobuild/reports/TWS3S18.md; what commands write: docs/KPI_LOG.md, docs/acceptance, autobuild/kpi.json, tools/test/count-baseline.json and tools/accept/suites.json (`minPassed`, up) where a check asks. **No product code and no test.**

## Interfaces

From the steps before: the browser suite stands at about 2,397 of 2,400 s by the count of S14, before the newer tests of main: a local run that is stopped by the time alone, with nothing failed, is written down as missed on time and proven by the three browser parts of GitHub on the same head (order 1186). No limit is raised, no test shortened.

1. The orchestrator has merged the current `main` before this step. The builder looks whether everything is ready (`pnpm install --frozen-lockfile`, `pnpm db:migrate`, `pnpm contract:record` changes nothing, `node tools/checks/kpi-log.mjs KWS11`, and `… KWS12` only if tools/kpi/sites/kws12.mjs is there), runs the short checks of "Done when", writes the report with a table of what will run, `STATUS: DONE`, and ends. **It starts none of the long suites.**
2. The orchestrator then runs the commands under "After the review" (this step has no review; the line goes into its own report). GitHub's three browser jobs, or a local `pnpm test:e2e`, prove the browser suite; the orchestrator writes `Browser suite: exit 0, code <hash>, …` with the run, or `Browser suite: missed on time, GitHub run <n> green, code <hash>`.
3. **KWS12** runs again only if packages/server/src/sites/visits, packages/jobs/src or its own files changed since the review of S16, new files among them; the command under "After the review" decides it, and without that commit it runs. If S16 was given up, tools/kpi/sites/kws12.mjs is not in the branch: nothing is run or asked for, this step can still be green, and the report has the line `KWS12: missing, S16 was given up` with the reason. The report says which of the three it was.
4. **A red** that is no known one (order 1278) is a fault of code: the orchestrator opens a step for its repair by `replan`, with an opus review, and this step runs after it. Nothing is loosened here.

## Done when

- `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed` exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass.
- The report names the run of GitHub (id, commit, its jobs) that stands for the suites and the browser suite, and holds the line `KPIs:` of the script for the present code.

## Out of scope

Repairs; the documents (S19).

## Do not change

packages/**, apps/**, e2e/**, tools/** (but what a command writes), docs/contracts/**: other tracks own them. A test that is wrong there is reported under `For the chain session:`, never worked round. TWS1 (steps S11 to S13) and TWS8 (forms) are built at the same time: into a list several tracks share goes one line, in the order of the key; everything else goes into files of our own.

## Proving it

- **Never start `pnpm verify`, as builder or as reviewer.** "Keep `pnpm verify` passing" in your instructions means: break nothing it checks. The orchestrator runs it once, after the review.
- `pg_ctlcluster 16 main start` before any database command. Made-up people and companies under `.example.test`. A new test file that changes process-wide things (environment, modules, clocks) needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation files. Own experiments use the database `erp_test`, never `erp_dev`.
- Red now and then without a reason of this step (order 1278, the keeper repairs both in main): brand-pictures.test.ts with `picture_broken`, after a file that left `--expose-gc` on; one case at its 5 s limit while door-marks.test.ts holds connections. Run such a file alone and name both results. Never loosen, skip or raise a test, a check or a limit.
- Existing code first (builder rule 14): the table **Used:** of autobuild/reports/TWS3S01.md names what is there; add what you found. Everything here is this product's own; search outside only when a generic piece turns up.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS3S18: ` (a `CONTRACT` line as the command prints it). The report has `Used:`, `Deviations:`, `Skipped:` and `For the chain session:`.

## After the review

**This paragraph wins over what follows (2 January 2027, order 1574 and the order of steps S16, S17, S13).** Here only `KPIS=1 bash autobuild/handoff/TWS3/after-review.sh TWS3S18` (KWS11, K1, K2, K4; a command that was green on the very same code is not run twice). `pnpm verify` and the browser suite: GitHub's whole run, asked for by the gate; the lines `Verify:` and `Browser suite:` are not written by hand any more. 

Run once by the orchestrator after the builder ended, on the final code (autobuild/SPEC.md, "Gates"): `bash autobuild/handoff/TWS3/after-review.sh TWS3S18`. **Neither builder nor reviewer runs these or writes their line `Verify: …`**; of the tests of other packages they run what their change can reach.

  - `pnpm verify`
  - `KWS_STEP=TWS3S18 node tools/kpi/sites.mjs --only KWS11 --gate`
  - `pnpm kpi:k1 --gate`
  - `pnpm kpi:k2 --gate`
  - `pnpm kpi:k4 --gate`
  - `[ ! -e tools/kpi/sites/kws12.mjs ] || { P="$(git log --format=%H --grep='^TWS3S16: review' -1)"; [ -n "$P" ] && git diff --quiet "$P" -- packages/server/src/sites/visits packages/jobs/src tools/kpi/sites/kws12* && [ -z "$(git ls-files -o --exclude-standard -- packages/server/src/sites/visits packages/jobs/src tools/kpi/sites/kws12*)" ]; } || KWS_STEP=TWS3S18 node tools/kpi/sites.mjs --only KWS12`

Besides, the browser suite: GitHub's three browser jobs on this very code, or `pnpm test:e2e` alone on the machine; its line `Browser suite: …, code <hash>` is written by the orchestrator.
