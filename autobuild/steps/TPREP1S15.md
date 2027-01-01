# TPREP1S15 · Measuring, and the parts run together

## Outcome

Two commands say whether the promises hold: nothing typed is lost and nothing changes after the lock (KPREP1), and other pages cost nothing (KPREP11). K1 and K2 hold every table, procedure, job and right of this track. Whatever does not fit between the steps is repaired here. The acceptance points of the specification stand as tests, and the whole browser suite has run once before the steps that repair nothing.

## Read

- `autobuild/steps/TPREP1-common.md`; `autobuild/SPEC.md` "KPIs of this track"; `docs/design/part-50.md` 13 (attacks 1, 3, 5, 6, 7, 9, 10c), 16
- `tools/kpi/posts.mjs` with `tools/kpi/posts/kpo3.mjs` (the form: `run(args)`, `plantNames()`), `tools/kpi/lib.mjs`, `tools/kpi/k6.mjs`; `tools/kpi/test/posts.test.ts`
- the reports and reviews of all steps so far: `grep -nE '^(Decision|Left open|Skipped|Deviations|Plan changes)' autobuild/reports/TPREP1*.md`

## Owns

- `tools/kpi/preparation.mjs`, `tools/kpi/preparation/{kprep1.mjs,kprep11.mjs}` and their children, `tools/kpi/test/preparation.test.ts`
- `packages/server/test/checklists/acceptance.test.ts` (new): one `describe` for each of the seven points of "Acceptance of the track" in `autobuild/SPEC.md`, titled with its number and its words, through the procedures. Point 2 prints the report and hangs the checklist on a second record; point 4 tries the procedures and plain SQL as the app; point 7 searches rows, history, reports, files, audit log and events, restores to before the erasure and searches again
- missing cases in `packages/server/test/isolation-inputs/checklists.ts`, `isolation-jobs/checklists.ts`, `packages/permissions/test/matrix/part-50*.ts`; small repairs at the seams with a test each; the section of this track in `docs/ARCHITECTURE.md` brought in line with the code

## Do not change

- K1, K2, their targets and time limits; the KPIs of others; any limit of the first load. The later tracks add their KPIs to `preparation.mjs`: keep the list open.

## Interfaces

- `node tools/kpi/preparation.mjs [--only KPREP1,KPREP11] [--gate] [--plant <name>|all] [--seed <n>] [--record --step <id>]`, its own database, removed at the end, also when it fails.
- **KPREP1**: 2,000 random histories of three people at once through the procedures' own functions (save, choose, complete, reopen, lock, photos, lost answers and repeated commands, two devices). After each: every accepted answer and photo is in the state, a rival or the history (0 missing), and a print of the locked checklist before and after more attempts is the same (0 changes). The histories run in two processes, on checklists and tenants of their own. Then, alone: 20 saves to warm up, and 300 timed saves of 100 answers each in three blocks of 100, one after another; the p95 of each block and of all are printed; target at most 300 ms. **The blocks agree** when all three lie on the same side of 300 ms and the greatest is at most 1.2 times the smallest; else it goes on to the full 1,000 and judges those. About a minute when they agree.
- **KPREP11**: pages without this feature's data (a list, a customer's page with the tab closed, a settings page), feature on against feature off **in the same build and process, in turn**: one round to warm up, then 7 rounds, off/on and on/off alternately, at least 100 requests per page and side in each. The reading is the median of the rounds' p95 ratios, all of them printed: at most 1.05 times (three rounds were measured too few here, `docs/DECISIONS.md:8874`), 0 more requests. Two to three minutes, the shortest that is reliable. The first load against `C base` (a build in a worktree of that commit, removed afterwards): at most 1 kB more.
- Planted faults, each found by its KPI: an answer dropped at the third person, a photo written after the lock, the trigger switched off, a rival overwritten, a request on a page without the tab, 2 kB more in the first load. A planted run does at most 100 histories of a fixed seed, stops at the first find, and runs the timed part only when the plant is about time or cost.
- The time of K1 before the track (`docs/KPI_LOG.md`, or measured at `C base`) and after stands in the report as `K1 time: <before> s, <after> s`.

## Done when

- the whole browser suite in its three parts, one after another, alone: `C e2e 1/3`, `C e2e 2/3`, `C e2e 3/3`, after the last change of code; then `C e2e-sum TPREP1S15` exits 0. A red test of ours is repaired here; the gate reads the logs
- `node tools/kpi/preparation.mjs --only KPREP1 --gate` and `--only KPREP11 --gate` exit 0; `--plant all --gate` finds every planted fault
- `pnpm test tools/kpi/test/preparation.test.ts packages/server/test/checklists packages/server/test/isolation/tables.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/jobs.test.ts packages/permissions/test/matrix/part-50.test.ts` passes
- first of all, on a pruned database and each alone: `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0; the detail of K1 says that all tenant tables, procedures and jobs are covered
- a table in the report: each attack of part 50, 13 that is this track's, and the test that proves it
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Verify: exit 0` and `Plan changes needed:`

## Out of scope

- K4 (S16b), KPIs of the other tracks of part 50.

## Added on 31 December 2026

- From S06's report (KPREP1): a history that locks lets the scan judge its needed photos first, else the lock is refused with `photo_not_checked`.

## Corrections after the second merge of main (76bcacd23a)

Read in the code on 31 December 2026. Where a line here differs from what stands above, this section wins.

- `K1 time`, before the track: main's last reading is **309 s** (`docs/KPI_LOG.md`, TINB4S11r: 4,981 cases, 167 tables, 369 procedures, 85 jobs). It is over the suite's own 240 s already; that is main's and no finding of this track. The gate's 900 s hold.
- KPREP11, first load against `C base`: that is 76bcacd23a now.
- `minPassed` of `test:e2e` is 269, and 275 passed in main's last run (`docs/acceptance/suites.json`).
- **Add: `pnpm test:portal` once, alone, after the last change of code** (61 tests, 267.7 s of its 351 s). `test:e2e` and `test:a11y` run none of its files (`e2e/README.md`), this track changes the page runtime the portal draws with, and GitHub's job `e2e` waits for it. Then `pnpm bundle:report --app portal` exits 0.
- **Add: `node tools/checks/blocks-first.mjs --count`** in the report. Expected if main has not moved: route 72, block 4, panel 5, table 17 to convert.
- Decided by the track session: one run of `pnpm test:portal` belongs to this step.
