# Plan review of track TVSP2

18 December 2026. Three read-only critics, in parallel, on Opus at high (the completeness critic
would be Fable; Fable is paused by the owner, so it ran on Opus, `autobuild/CHAIN.md`; one line
owed in the trunk's `autobuild/FABLE_OWED.md` at closing): completeness and architecture (15
findings), step design (15), model, effort and cost (12). One round; the findings below were sent
to the planning agent, which applied them and re-validated the plan
(`node autobuild/ab.mjs validate`: valid, 9 steps, 0 errors, 1 warning).

## Applied

- The baseline commit check of the measuring step accepts a commit that descends from the plan
  commit and differs from it only under `autobuild/` (the run's own start commits come between).
- Harness and verify-selftest checks: `timeout_s` 3,600 as in TVSP. These are hang guards on the
  check commands, not owner limits: `verify_timeout_s` stays 1,000, every `pnpm verify` check
  stays 1,000 s, every test keeps its own time limit.
- Decoupled: the harness option `--limit-ms` is a small step of its own (TVSP2S02); the slowest-
  files step and the scheduling step depend on the measurement and the harness, not on the
  repair of the three tests seen failing on GitHub, so one test whose cause cannot be repaired
  does not stop the rest.
- request-path: its cause is in `apps/client/server/index.ts` (the server is imported and built
  before the role check). That one file may change, behaviour-identical, in TVSP2S03; TVSP2S04 is
  the independent review of it by an agent that did not see the work, on Opus at high (owed to
  Fable), with K1 and K2 gates. Moving a case's work into a hook to get under the case limit is
  not a repair (all briefs and review focuses).
- Every step is `skip_verify`; whole verify is gated explicitly, on a clean database, at 1,000 s:
  `tools/verify.mjs --only test` in TVSP2S06, `pnpm verify` in TVSP2S07, the three acceptance runs
  in TVSP2S08.
- Bounds count log files across attempts (a retry deletes the report): TVSP2S06 at most 8 whole
  runs, TVSP2S07 at most 8 runs and 10 files; each run is matched to its log and, in TVSP2S07, to
  the tree it ran on; a run after no change does not count toward the bound except one rerun of a
  failed run.
- Reviewers run only the changed files and the count compare, fix correctness only, change no
  scheduling lever, and clean the database last; the gate runs the long suites.
- The acceptance step runs only what its rows need; a report check matches each KVSP1 row to its
  run log and its verdict to the 850 s target. Its gate adds `frozen:reviewed`,
  `e2e-gate:reviewed` and the vitest-based acceptance suites.
- Guards: package.json scripts other than `test` and `verify` unchanged; the scheduling section
  of `vitest.config.ts` fixed after TVSP2S06; K1/K2 coverage counts never drop; `waitFor`/`poll`
  deadlines counted by `loosening.mjs`; rescue-ready step ids in the checks.
- Test-only steps get `test:legacy` and `test:split`; tests over 3.5 s in the measurement go
  first in the slowest-files batch.
- The documents step adds the `views-resolve` row `tools/checks/report.mjs` asks for, from a run
  of that suite, and the closing instruction for GitHub's verify reading (or "not measured:
  GitHub started no jobs").

## Not applied

- Splitting the scheduling step in two: it is bounded (8 runs) instead, to avoid another long
  gate.

## Validator warning

"The last step should be kind accept": the documents step comes after the acceptance run, as
`autobuild/CHAIN.md` step 3 orders. No separate harden step beyond TVSP2S04: the track changes
test tooling and test files; the one product file is reviewed independently there.

## Rescue

A rescue replan runs on Opus at high (Fable paused).

## Replan on the merged tree, 22 December 2026

By one planning agent (Opus, high), on the tree with `origin/main` 6befe96f merged; it checked its
own plan once against `autobuild/PLANNING.md`. No critics ran on it. `node autobuild/ab.mjs
validate`: 13 steps, 0 errors, 3 warnings.

**What the plan stands on** (test phase alone on the merged tree, clean database, 4 CPUs, 22
December): 1,190.6 s, 1,523 files, 57,623 tests; the files' own time 2,131 s, so three workers are
busy 60 % of the time; imports 20 %; CPU about 25 % idle; in the last 110 s fewer than one file runs
at once while 251 small files start. With perfect packing the same work takes about 900 s, so 850 s
needs cheaper imports and faster files as well as a better order. It may be missed; then the
readings say so.

**Steps after TVSP2S05:** S05b measure and baseline; S05c the tests that make main red; S05d the
frozen sql-isolation contract; S05e the test databases (split cases, idle pools, old rows); S06
layout, imports, setup; S07 what is left; S08 acceptance; S09 documents. S06 to S09 keep their ids
(they had not started). TVSP2S05a was planned as a second review of the client API entry and is not
used, see below.

**Found while checking the gates on this tree**
- `node tools/verify.mjs --only check` fails on the merged tree: `deploy-build`, "apps/client: does
  not start under plain node: unsettled top-level await". Cause: TVSP2S03's `await
  import('@erp/server')` in `apps/client/server/index.ts` together with `packages/db/src/migrate.ts`,
  which awaits at its top level and which main's server now loads. In a scratch copy the check passes with main's version of the file and fails with
  every variant that keeps the dynamic import. Merged, it would have stopped the hosted client API.
  Main has repaired the test the change was for, so main's version of the file comes back
  (TVSP2S05's review), and no new review of it is owed. Until then `guards.mjs` fails too, on
  purpose.
- Run here on the merged tree and passed: `step-files.mjs TVSP2S05` in 32 s and with `--split` in
  34 s, K1/K2 in 229 s (K1 2,510 cases, K2 13,003), typecheck 7 s, lint 3 s, check 63 s (but for
  `deploy-build`), loosening, scripts, the report check. The gate of TVSP2S05 takes about 7 to 10
  minutes.
- Two assertions this track had written differently from main's version, both checking the same
  thing (`autobuild/checks/reworded.txt`); the reviewer confirms them.

**Can the first steps land early? Yes.** TVSP2S05, TVSP2S05b, TVSP2S05c and TVSP2S05d form a
coherent part that can go through the lane as a `--repair` before the layout is touched: test
repairs, one frozen contract test with its record line and review, the harness option
`--limit-ms`, the test seam `scheduleEveryMs`, the new count baseline; no product behaviour, no
sensitive source, `Deploy: nothing`. It holds every commit of the branch up to the review of
TVSP2S05d, the plan and report files under `autobuild/` included (S01 to S04, the merge, the
one-line entry repair, S05 to S05d). TVSP2S05e may follow in it or not. Condition: the client entry
is main's version again. Main's `verify` stays at 1,200 to 2,200 s after it: the part repairs which
tests fail, not how long the run takes. After it lands, main is merged once more and the count
baseline refreshed by the way written in `autobuild/checks/baseline-refresh.mjs`.

**Checked against PLANNING.md and corrected**
- No gate asks for a single command that cannot end within its limit on this suite: whole-suite
  evidence comes in shards or in `verify-split.mjs`'s parts, each under the unchanged limit; the
  whole runs belong to the builders, end to end, each matched to its log.
- One blocked repair does not stop the rest: S05c, S05d, S05e and S06 depend only on S05b.
- A lost test cannot hide behind the new baseline: `baseline-refresh.mjs` was tried with this run's
  report (34 differences, each main's own) and with two tests removed (refused).
- The guards were tried with a change of the baseline, the contract test, its manifest line and a
  store source: each refused outside its step.
- A planned bar that the present code already met (sql-isolation at most 3.5 s; it takes 1.8 s) was
  set to 1.3 s, and 2.6 s under split. This bar is an estimate, not a measurement: if the step shows
  it cannot be met by waiting less, the orchestrator corrects the plan, not the test.

**Warnings answered.** TVSP2S05's brief is long because the section for its reviewer was added to a
built step; TVSP2S06's because levers, bounds and invariants belong together (one bounded step, as
the first review decided). The last step is the documents step, as `autobuild/CHAIN.md` orders.
