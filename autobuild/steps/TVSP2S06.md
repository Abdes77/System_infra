# TVSP2S06 · Test scheduling and shared setup by measurement: isolated-file import cost, order, workers, global setup, the lane

## Outcome

The same tests, every one of them, finish sooner on 4 CPUs because the run wastes less: less CPU
left idle, less paid again per file (QVSP2.4 of `autobuild/SPEC.md`; KPI KVSP1, target at most
850 s). The gate runs the test phase alone through verify's own runner
(`node tools/verify.mjs --only test`, 1,000 s, never raised) on a clean database. Read TVSP2S01's
`CPU:`, `Phase test…` lines and `Causes:`, and TVSP2S05's `Slowest after:` first; change only what
the numbers show, largest first.

**Runs, bounded across attempts.** Every whole run you take (`node tools/verify.mjs --only test` or
`pnpm verify`) is one background script into `.tmp/tvsp2/s06-run-<n>.log`:
`node autobuild/checks/clean-db.mjs >> <log> 2>&1` first, then the run `>> <log> 2>&1`; nothing else
running. At most **8 such logs in all**, counted by the gate over every `.tmp/tvsp2/s06-run-*.log`,
across attempts: a retry continues the numbering after the logs already there and never deletes
one (your earlier report may be gone; the logs are not). Each log is cited in your report by
`Run <n>: <s> s | log .tmp/tvsp2/s06-run-<n>.log | test|verify` (`<s>` as the log's
`verify: pnpm test ok in <s> s` for test, `verify: ok in <s> s` for verify) or
`Run <n>, failed: <why> | log .tmp/tvsp2/s06-run-<n>.log`; at least two `Run <n>:` lines. Other
vitest runs (probes, the shuffled proof) go to other log names and are not whole runs.

**The layout today** (`vitest.config.ts`, `tools/verify-run.mjs`; `docs/DECISIONS.md`, the
`- TVSPS04:`, `- TVSPS05a:` and "TVSP close" lines): projects `node` (shared module context),
`node-isolated` (a fresh context per file: the isolation and permission suites always, and every
file `nodeIsolationReasons` finds), `node-alone` (`ALONE_FILES`, one worker, at the end) and
`browser` (happy-dom); `SlowFirstSequencer` (shared files first, slowest first);
`workersFor(cpus)` = one worker per CPU but one, because one worker per CPU failed a 5 s and a 10 s
limit on GitHub's 4-vCPU runner (implies, index-fill); the tests beside one lane of typecheck, lint
and check (`lanesFor`). TVSPS05 measured a file that only imports `packages/server/src/testing.ts`
at 5.5 to 6.6 s alone against 2.5 to 2.8 s for an empty file, paid by every isolated server file.

**Levers**, each kept only when measured to gain (on `node tools/verify.mjs --only test` or a whole
`pnpm verify`, each after `node autobuild/checks/clean-db.mjs`, its "before" the previous lever's
"after"); report `Lever <name>: <before> s -> <after> s, kept|dropped`:
1. **Import cost per isolated file.** What a fresh context imports (a probe file per project,
   removed before you report). Cut it where it is test code: imports in the test helpers inside src
   (`packages/*/src/testing.ts`) loaded when used instead of at the top; vitest's own module and
   transform caching (builder rule 14 of `autobuild/RULES.md`: vitest's installed options first).
   Narrow the isolated set only by cause, as TVSPS05a did: a file that undoes what it changes (an
   `afterEach`/`afterAll` at its top level) may share; repair the file so it does, extend the
   detector, add a case in `tools/test/vitest-projects.test.ts` for each change, and prove all moved
   groups together with one set of three runs `--sequence.shuffle.files` (three seeds) and the count
   compare.
   `ISOLATED_DIRS` and `ISOLATED_SUITES` (tenant isolation and permissions) stay as they are.
2. **Order and the tail.** Where the last minutes run fewer files than workers, or slow files start
   late, change the sequencer's order (shuffled runs keep vitest's own sequencer).
3. **The lane beside the tests.** A cold typecheck in the lane cost about 75 s of the cold run
   (TVSP close: 973 s cold, 898 s warm). Arrangements in `lanesFor`/`tools/verify-run.mjs` (order
   of the lane, its priority beside the tests) with cases in `tools/test/verify-runner.test.ts`.
   Labels stay exactly as they are; `tools/checks/verify-selftest.mjs` is not changed (guarded).
4. **Workers.** Change `workersFor` only with an answer to the "TVSP close" evidence: a run of the
   GitHub conditions (PostgreSQL beside the tests, `TURBO_FORCE=true`) where implies and
   `packages/records/test/index-fill.test.ts` stay under 80 % of their limits, in the report and a
   DECISIONS line; and pin the count with a case in `vitest-projects.test.ts`.
5. **The global setup** (`tools/db/global-setup.mjs`): its time before the first test (the
   `global setup: ok in <s> s` line); same work, same guard and cutoffs, nothing left running after
   the run (the gate checks), advisory locks kept (`TEST_LOCKS`).

Invariants: every test file runs in exactly one project with its old environment and setup;
`vitest-projects.test.ts` and `verify-no-browser.test.ts` keep every case (adapt, never narrow); no
timeout, retry, skip or exclusion added; `pnpm test`, `test:split`, `test:legacy`, `test:contract`
and `test:collect` keep working (the gate runs `pnpm test:collect packages apps tools`); keep the
names `SlowFirstSequencer` and `workersFor`, and keep the isolation lists and the detector above
them in `vitest.config.ts`: from TVSP2S07 on, `autobuild/checks/layout-frozen.mjs` holds the part
from `SlowFirstSequencer`/`workersFor` to the end of the file, `tools/verify*.mjs` and
`tools/db/global-setup.mjs`/`lib.mjs` to this step's committed version. No package script but `test`
and `verify` changes. Run `node autobuild/checks/clean-db.mjs` last, before your report.

## Owner's rules (verbatim)

Owner's rules for this track (they override anything else): repair by cause only; never drop, skip, merge away or loosen a test or an assertion (no fewer property-test runs, no smaller loops, no raised per-test timeouts); never raise any limit (verify 1,000 s, step gates 1,000 s, acceptance caps 12,600 s / 16,200 s, test timeouts); the test-count baseline (`tools/test/count.mjs --compare`) shows no test lost; reuse TVSP's tools (count.mjs, under-load.mjs, verify-run/verify.mjs) rather than writing new ones; no new browser tests or screens; no product behaviour change, no frozen contract change unless unavoidable (then the record-line step of CHAIN.md); no CI job change beyond what the measurement justifies. Fable is paused: no step and no review on `fable`; `plan.models` without fable; reviews on `opus` at `high`. Any change to tenant isolation, sign-in or permissions sources needs an independent review (a review step by an agent that did not see the work) and K1/K2 gates. Timings and flakes outside the track go to `autobuild/FINDINGS.md`-bound notes in step reports, not repairs.

**How these rules apply in this track.** The frozen-contract files and the sensitive sources
(tenant isolation, sign-in, permissions, migrations, the apps, the K1/K2 measurements) are
guarded for builders and reviewers alike (`autobuild/checks/guards.mjs`). A cause found in
a guarded path is not repaired in this track: write it under `For the chain session:` in your
report, with its numbers. No package script but `test` and `verify` may change
(`autobuild/checks/scripts.mjs`), and `.github/` is guarded: a CI change the numbers would
justify goes under `For the chain session:` as well.

## Read

- `autobuild/reports/TVSP2S01.md`, `TVSP2S03.md`; `vitest.config.ts`; `tools/verify-run.mjs`
  (`lanesFor`, `run`); `tools/db/global-setup.mjs`; `tools/test/vitest-projects.test.ts`
- `autobuild/archive/TVSP/reports/TVSPS04.md` (levers tried and their numbers) and `TVSPS05a.md`
  (section "Isolation")

## Owns

- `vitest.config.ts`, `tools/test/vitest-projects.test.ts`, `tools/test/verify-no-browser.test.ts`
- `tools/verify.mjs`, `tools/verify-run.mjs` (lanes and their scheduling), `tools/test/verify-runner.test.ts`
- `tools/db/global-setup.mjs` and its test, `tools/db/lib.mjs`, `tools/db/prune-test-tenants.mjs`
  (speed only; its guard unchanged); `packages/*/src/testing.ts`; test files moved between projects
- `package.json` scripts `test` and `verify` only (same meaning); `docs/DECISIONS.md`: `- TVSP2S06: …` lines

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: sensitive product sources, the
count tool and its baseline, the harness, `tools/checks/`, `tools/kpi/` measurements, `.env.test*`,
frozen contract files, `tools/accept/`, `.github/`, `autobuild/checks/`.

## Interfaces

- Consumes: `count.mjs` and the baseline (TVSP2S01), `under-load.mjs --limit-ms` (TVSP2S02).
- Provides: the layout TVSP2S07 works on (and holds to, `layout-frozen.mjs`).

## Done when

- Verify is not run whole by the gate: it runs guards, loosening, scripts, the report check,
  typecheck, lint, check, clean-db, `node tools/verify.mjs --only test` (1,000 s), the count compare
  on `.tmp/verify`, the unit tests below, `pnpm test:collect packages apps tools`, the leftover
  check, K1/K2, test:legacy (250 s), test:split (960 s), the verify self-test when
  `tools/verify*.mjs` or `package.json` changed, the three harness runs and clean-db. Run what
  proves your levers; leave the harness runs and the self-test to the gate.
- `pnpm exec vitest run tools/test/vitest-projects.test.ts tools/test/verify-no-browser.test.ts tools/test/verify-runner.test.ts tools/test/under-load.test.ts` passes.
- No prune, delete, setup or vitest process outlives a run (the gate's `pgrep` check).
- `node autobuild/checks/s06-report.mjs` passes: the `Run` lines above matched with their logs (at
  most 8 logs, at least 2 passed runs), `CPU before:` and `CPU after:` (CPU idle and worker
  occupancy), the `Lever …` lines, `Changed product files:`, `Changed sensitive files:`,
  `For the chain session:`.
- `docs/DECISIONS.md` ends with your `- TVSP2S06:` lines; you ran `node autobuild/checks/clean-db.mjs` last.

Review focus (for the reviewer): fix correctness only: a file in the wrong project or in none
(compare `.tmp/verify/vitest.json` with the baseline: `count.mjs --compare`), a file moved to a shared
project that does not undo what it changes (shared state leaking between files), the isolation and
permission suites not isolated, a process the setup starts that outlives the run, an unlisted
change. Do not change `workersFor`, the sequencer, the lanes or the global setup: a performance
doubt goes into your review report as a finding. Run the unit tests above and each test file you
changed alone with `count.mjs --compare` on its report. Do not run pnpm verify, the test phase, the
shards, test:split, the selftest or the harness; the gate runs them after you. Run
`node autobuild/checks/clean-db.mjs` last.

## Out of scope

- A single test's own cost (TVSP2S03, TVSP2S05, TVSP2S07); the checks and the licence check; the CI workflow.
