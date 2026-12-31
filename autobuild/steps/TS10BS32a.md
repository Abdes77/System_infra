# TS10BS32a · what this track adds to the suites that stand at their time limit

**When:** after TS10BS32, before the independent reviews TS10BS33 and TS10BS34, so that code may still change. If
`autobuild/archive/TS10A` or `autobuild/archive/TS10S` is missing, change nothing and report `STATUS: BLOCKED`. Migrations never change here.

## Outcome

`test:legacy`, `kpi:k1`, `kpi:k2` and `kpi:k4` are measured on this track and, where one does not end inside its limit, on `main` beside
it. What this track added to them is taken away by its cause. What is `main`'s own is written down for the keeper with both
times. No time limit is raised, no case is dropped and no check is loosened.

## Gate note (`docs/DECISIONS.md`, "TS10B plan, 29 December 2026")

The gate runs this step's own checks, `node tools/verify.mjs --only typecheck`, `lint` and `check`, and the complete test
suites of every package this step changed, with the isolation suites. You make no full `pnpm verify` (5,392 s here
on 29 December); TS10BS35 does. Each step still needs one green full run on its commit (board order 1031): the session sees to
it, and GitHub's green run on the track's own draft pull request counts. Last, when all else under "Done when" passes, run

    node autobuild/steps/ts10b-suites.mjs TS10BS32a

in the background with `timeout` 7200000, then wait. It finds the folders itself and leaves a proof under `.tmp/`; the gate
takes that proof while the code is the very same, so change no code after it. A test that fails: fix the cause when it is
yours; run a file you did not touch alone, and when it passes alone, name it in the report and run the command again.
`pg_ctlcluster 16 main start` before any database command; leave no process of yours running. **A reviewer** who changed
something runs this step's tests and the three `--only` commands; the gate then runs the suites on the changed code.

`autobuild/steps/ts10b-times.mjs` checks the table of the report, that `tools/accept` is `main`'s and that no test is gone.

## Read

- `autobuild/steps/ts10b-times.mjs`, the head comment; `package.json` (`test:legacy`), `tools/kpi/{k1,k2,k4}.mjs`, the head comments
- `tools/accept/run.mjs` lines 1 to 45 (usage); `docs/acceptance/suites.json` (`main`'s own record of `test:legacy` of 29 December 2026 is
  `fail`, stopped after 225 s)
- `autobuild/reports/TS10BS32.md` and `tools/perf/save-cost.mjs` (a copy of another version with a database of its own);
  `docs/HOWTO.md`, "Keep pnpm verify under its limit"
- `autobuild/FINDINGS.md`: search `test:legacy` and `kpi:k1` (what is known of both)

## Owns

- the test files and test helpers of this track: `packages/records/test/move/**`, `packages/server/test/records-moving/**`,
  `packages/server/test/isolation/record-type-moves*.test.ts`, `packages/server/test/isolation-jobs/record-moves.ts`,
  `packages/server/test/background/record-type-moves-*`, `packages/db/test/generated/**`, `tools/db/moved-sample*`
- the source files of this track, and its lines in shared ones (`packages/db/src/{type-placements,tenant-db}.ts`,
  `packages/records/src/store/**`), only for a cost that was measured; each named in the report: TS10BS33 and TS10BS34 read them
- `autobuild/FINDINGS.md`: this brief allows it although it is under `autobuild/`: added lines `TS10B-F<n>` (F1 and F2 are taken in
  `autobuild/PLAN_REVIEW.md`: begin with F3)
- `docs/acceptance/suites.json`, `docs/KPI_LOG.md`, `autobuild/kpi.json` (as the commands write them); `docs/DECISIONS.md`: lines `-
  TS10BS32a: ...` at the end of the section of track TS10B

## Do not change

- `tools/accept/**`, `vitest.config.ts`, every limit, floor, cap and number of workers; migrations; `docs/contracts/**` and frozen tests
- Tests and code that are not of this track, also when they are the slow ones

## Interfaces

Nothing beside a measurement; one command after the other, the long ones in the background. First `pg_ctlcluster 16 main start` and
`su postgres -c "vacuumdb --full --analyze -q -d erp_test"`.

1. **This track, before** (`test:legacy` took 669 s here on 29 December: TS10BS18)**.** `K4_STEP=TS10BS32a pnpm accept:run --only test:legacy,kpi:k1,kpi:k2,kpi:k4`. A suite that was stopped at its
   limit: its own command (`pnpm test:legacy`, `pnpm kpi:k1 --gate`, ...) once to its end. A failing test is not a matter of time:
   repair it when it is this track's.
2. **`main`**, for each suite that did not end inside its limit: the same command, to its end, in a copy of the merged `main` (`git
   merge-base HEAD origin/main`; `git archive` into `.tmp/ts10b-main`, `pnpm install --offline`), as TS10BS32 does it: no `git worktree`. It gets a
   scratch database of its own, never `erp_test`: that has this track's migrations, which `main` refuses, and the leftovers of
   every suite. Where a command knows fixed database names, give the copy a PostgreSQL cluster of its own on another port. Remove
   copy, databases and cluster at the end, also after a failure.
3. **Where the time goes.** Vitest's JSON report (`--reporter=json`) of both sides, time per file: the files only this track has,
   and those that are slower here than there. A table of the ten largest differences is in the report. A cost in every statement
   shows as many files slower by the same share: then look at the prologue (`explain analyze`, the number of statements).
4. **What this track added**, by its cause: a set-up made once for a file and not for each case, seeds by one `insert ... select`, no
   waiting by the clock, a statement repaired. Every case and every assertion stays and still proves its title; no case moves to a
   run that is made less often. Measure again after it: `after` is a whole run on the final code, the same number as `before` when nothing
   was changed.
5. **What is `main`'s** is not repaired (rule 7 of `autobuild/CHAIN.md`; `COORDINATION.md` section 4 gives it to the keeper). One line per
   suite still over its limit in `autobuild/FINDINGS.md`, in the form of its neighbours: `TS10B-F<n>, for the keeper`, the suite, `<n> s` on
   this track, `<n> s` on `main` at which commit, the limit, and the files that take the time there.

The report has for each of the four suites this line, whole runs with exit 0, in seconds:

    Time: test:legacy | limit 225 | before <n> | main <n> | after <n>

(`main` is `-` for a suite that was inside its limit), and one sentence for each saying what this track adds to it and why that much
is needed. A suite that is inside its limit on `main` and not here is this track's fault and has to be brought back.

## Done when

- `node autobuild/steps/ts10b-times.mjs autobuild/reports/TS10BS32a.md` exits 0
- `pnpm test packages/records/test/move packages/server/test/records-moving packages/server/test/isolation` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `node autobuild/steps/ts10b-suites.mjs TS10BS32a` exits 0

## Out of scope

- `main`'s own slowness; `pnpm verify`; the acceptance run (TS10BS35).
- Screens (part 59, tracks TUI20 and TUI24): no change under `apps/` or `e2e/`, no new browser test; no limit raised, no
  test or check made weaker or skipped.

## For the reviewer

Read every changed test against its old form: does it still fail when what it proves is broken? Break one per file and see it red;
undo it. Repeat the cheapest of the measurements. Is a difference to `main` put down to `main` that this track causes?

## A refused command (chain F, 31 December 2026)

When the permission control refuses a command, do not make the same change by another way, not even when it looks harmless. Leave it out and go
on with what does not need it; when the step cannot be done without it, stop with `STATUS: BLOCKED`. Name the refused command and the reason given in
the report. The session decides.
