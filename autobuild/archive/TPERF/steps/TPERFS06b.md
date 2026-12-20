# TPERFS06b · Acceptance of track TPERF: run and record

## Outcome

The acceptance commands of the track (`autobuild/CHAIN.md`, "A track is finished when", and
`autobuild/SPEC.md`, "KPIs") have run on the code as it is after TPERFS01 to TPERFS05, and their
results are recorded in the files the documents step, the pull request and the chain session
read. This step runs and records; it repairs nothing (application code, tests and tools are
protected for it). The gate reads every record again, with its time.

| KPI | Target | Command |
| --- | --- | --- |
| Draft round trip | no setting lost, 17 field types | the tests of item 3 |
| Scoped orgUnit read | list p95 at most 300 ms, both scopes, up to 10,000 units, unit index ready | `pnpm kpi:k3 --scoped --gate` |
| K4 p95 | median at most 600 ms (never loosened); beside it the comparison: `at level` (at most 600 ms, or at most 1.1 times `42269c6` on this machine) | `node tools/kpi/k4-compare.mjs --base 42269c6 --rounds 5 --head-harness --gate` |
| K4 | 0 failed of at least 5,000; no job lost or run twice | suite `kpi:k4` |
| K1, K2 | 0 leaks; 100 % of the matrix (permission-scoped reads changed) | suites `kpi:k1`, `kpi:k2` |
| Suites over changed code | pass | suites `access-scopes`, `records:index-plan`, `test:legacy`, `test:split`, `records:slow`, `test:org-closure` |
| K3 | not worse than at the plan commit (the list path changed) | `pnpm kpi:k3`, `node tools/kpi/k3-compare.mjs` |
| `pnpm verify`, `pnpm test:e2e` | exit 0; the browser suite at least `minPassed` | suites `verify`, `test:e2e` |

**Before you start:** `pg_ctlcluster 16 main start`. Run one command at a time, each long one in
the background, waited for with a few blocking waits of up to 9 minutes (never many short
polls). The plan commit is
`git log --reverse --format=%H --grep='^autobuild: plan for erp-final-TPERF' | head -1`.

1. `pnpm accept:run --only verify,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,access-scopes,records:index-plan,test:legacy,test:split,records:slow,test:org-closure --strict`,
   then `pnpm accept:run --only test:e2e --strict` (about 35 minutes), then
   `node tools/accept/run.mjs --floor` (no browser test was added; nothing is raised or lowered).
2. `node tools/kpi/k3-ready.mjs`, `K3_STEP=TPERFS06b pnpm kpi:k3`, `node tools/kpi/k3-ready.mjs`
   again (both exit 0, else K3 is "not measured" and says so), then
   `K3_STEP=TPERFS06b node tools/kpi/k3-compare.mjs --base <plan commit> --rounds 3`, then
   `K3_STEP=TPERFS06b pnpm kpi:k3 --scoped --gate`.
3. `pnpm test packages/api-contract/test/body-members.test.ts packages/config/test/field-settings-patch.test.ts packages/builder/test/schema-editor/field-settings.test.ts packages/server/test/procedures/builder-field-round-trip.test.ts packages/records/test/scope-index tools/db/prune-test-tenants.test.ts`
   and `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`.
4. **The K4 series.** TPERFS04b's series stands for this code when
   `autobuild/reports/TPERFS04b-k4.json` has `step` `TPERFS04b` and verdict `at level`, and either
   its `at` is later than the newest commit that changed code or that commit is one of TPERFS04b's
   (`git log -1 --format=%s HEAD -- apps packages templates tools e2e package.json pnpm-lock.yaml`
   starts with `TPERFS04b:`). Then take no series and name that file in the `K4 p95:` line.
   Otherwise, with nothing else running:
   `K4_STEP=TPERFS06b node tools/kpi/k4-compare.mjs --base 42269c6 --rounds 5 --head-harness --gate`
   (about 50 minutes; it writes `docs/acceptance/k4-vs-base.json`, every run with its phases).
   One series is noisy (`main`'s own S083 runs read 391, 376, 620, 347, 325 and 1,402 ms): when it
   reads `above level`, copy the file to `docs/acceptance/k4-vs-base-first.json`, run the series
   once more (into `docs/acceptance/k4-vs-base.json`) and report both; this step never repairs.
5. `node tools/kpi/validate.mjs --pass K1 --pass K2 --pass K4 --has K3`.
6. **On a later attempt** run only what is not recorded as passed with a time later than the
   newest commit that changed code (`git log -1 --format=%cI HEAD -- apps packages templates tools e2e package.json pnpm-lock.yaml`);
   the others stand.
7. **A failing command fails the step. Do not repair.** Run a failed command once more alone; if
   it fails again, finish the others, write the report with `STATUS: BLOCKED`, the command and
   its last lines, and stop. A K3 comparison that refuses because the record index is not ready
   is "not measured" (`autobuild/CHAIN.md`) and says so.
8. **Report `autobuild/reports/TPERFS06b.md`.** After the usual lines: a table with one row per
   command (exit code, seconds, reading), then lines that start with `Round trip:` (tests
   passed), `Scoped read:` (per scope and size: p95 and plan counts, from
   `docs/acceptance/k3-scoped.json`; and T12CS11's numbers before: 215, 685 and 2,395 ms),
   `K4 p95:` (the file it comes from, both medians with their runs, the limit, the verdict, and
   `0.6 s met` when `specTargetMet` is true, else `0.6 s not met on this machine`: the 1.1 times
   comparison is never reported as the target met), `K4:`, `K1:` (value and the
   coverage counts), `K2:` (value and the case counts), `K3:` (now, the comparison's verdict and
   ratio), `Verify:` (seconds), `E2E:` (passed, failed, flaky, skipped, minutes), `Prune:` (the
   last line of the command), `Frozen:` (the output of `node tools/checks/frozen.mjs --reviewed`),
   `Steps:` (the status and `review` of TPERFS01 to TPERFS05 in `autobuild/state.json` and every
   `flaky_checks` entry), `Not verified:` (what could not be measured, or `nothing`).

**The gate also reads the reviews** (you cannot repair these; a failure goes to a rescue):
TPERFS03 has `review` `applied` in `autobuild/state.json` and `autobuild/reports/TPERFS03.review.md`
exists; so does TPERFS04b when the `Changed sensitive files:` line of its report is not `none`, and
then its review answers `Item 1:` to `Item 6:`; no `Findings:` line of `TPERFS03.md`,
`TPERFS03.review.md` or `TPERFS04b.review.md` holds `[high open]`. Say in `Not verified:` if one
of these fails.

Builder rule 14 of `autobuild/RULES.md`: nothing is built here.

## Read

- `autobuild/SPEC.md` ("KPIs"); `autobuild/CHAIN.md` "A track is finished when"
- `docs/HOWTO.md` "Commands" (the rows of `accept:run`, `--floor`, `kpi`), "Check that K3's
  record index is ready"; `tools/kpi/k3-compare.mjs` (lines 1 to 20); `tools/kpi/k4-compare.mjs`
  (its header); `autobuild/reports/TPERFS04b-k4.json`
- `autobuild/reports/TPERFS02b.md`, `TPERFS03.md`, `TPERFS04a.md`, `TPERFS04b.md`, `TPERFS05.md`
  (their first lines and `Changed sensitive files:`); `autobuild/state.json`

## Owns

- `docs/acceptance/**` and `autobuild/kpi.json` (written by the commands), `docs/KPI_LOG.md`
  (rows the commands append), the report

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: `apps/`, `packages/`, `e2e/`,
  `templates/`, `tools/`, the shared documents (`docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`,
  `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/HUMAN_TODO.md`: TPERFS07), frozen contract files.

## Done when

- The suites `verify`, `test:e2e`, `frozen:reviewed`, `e2e-gate:reviewed`, `kpi:k1`, `kpi:k2` and
  `kpi:k4` are recorded `pass` in `docs/acceptance/suites.json` with a time later than the newest
  commit that changed code; `node tools/accept/run.mjs --floor` exits 0.
- `node tools/kpi/validate.mjs --pass K1 --pass K2 --pass K4 --has K3` exits 0.
- `docs/acceptance/k3-vs-base.json`: `step` `TPERFS06b`, the plan commit as base, verdict `not worse`.
- `docs/acceptance/k3-scoped.json`: `step` `TPERFS06b`, `unitFieldIndexReady` true, both scopes,
  10,000 ids measured, `pass` true.
- The K4 series of item 4 (`docs/acceptance/k4-vs-base.json` with `step` `TPERFS06b`, or
  TPERFS04b's when it stands): base `42269c6`, at least 5 runs of each tree, the head being this
  working tree, verdict `at level`; the `K4 p95:` line names the file and says `0.6 s met` or
  `0.6 s not met on this machine` as its `specTargetMet` gives.
- The suites `access-scopes`, `records:index-plan`, `test:legacy`, `test:split`, `records:slow`
  and `test:org-closure` are recorded `pass` after the newest commit that changed code.
- The tests of item 3 pass and the prune command ends with `failed 0, left 0`.
- Since the plan commit nothing changed under `e2e/`, `templates/`, `packages/blocks`,
  `packages/blocks-staff`, `packages/ui`, `packages/runtime`, `apps/client/src`,
  `apps/admin/src`, `docs/contracts`, any `packages/*/test/contract` or the Playwright
  configurations (QPERF.5; the gate checks it with git).
- The report has every line of item 8; no server, worker or rehearsal is left running and
  `git worktree list` shows this repository only.

## Out of scope

- Repairs (a rescue decides), documents (TPERFS07), any screen or browser test (builder rule 16).
