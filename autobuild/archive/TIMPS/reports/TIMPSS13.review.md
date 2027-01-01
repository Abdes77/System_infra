# TIMPSS13, review

Reviewer: an agent that did not see the work. Read: the brief, `git show 999d8b4f39`, the requirements in `autobuild/SPEC.md`, the tests the report names (titles of all, bodies where a title did not settle it), the callers of `prepareRow`, `webhooks-fanout.ts`, the reports of S12a, S13a and the repairs after S12a, and GitHub's run 53125293797 with the logs of its eight test jobs.

Documents only; no code, test or protected path changed. No MUST.

## Found and changed

1. **SHOULD. K1 and K2 stood under `Not verified:` and `Ready:` gave S12a's figures as the track's reading.** Both places now say that the session measures them on this code now and adds the result, and that the values in `autobuild/kpi.json` until then are main's. **The session still has to add the result to `Ready:`.**
2. **SHOULD. `docs/BUILD_REPORT.md` said that S13's run covers the final code, and that no track owns the other import screens.** There is no whole green run yet, and TIMPSC builds those screens. Corrected, with the line of K1 and K2, the "Not verified" line and the list of steps.
3. **Low. "The tests ran in the whole run above" was not true of `load-once.slow.test.ts`.** No whole run takes slow tests in; S13a ran it. Said so.
4. **Low. Requirements whose line did not name the test that proves a part of them.** Added:
   - Q40.132, people and options, and a target the person cannot read: two tests of `rows.test.ts`.
   - Q40.134, one transaction: "the four writes" of `hand-over.test.ts`.
   - Q40.139, no write by a load at work while the account is not open: `load.test.ts`. The line had only the sweep and the lists.
   - Q40.133 and Q40.138: the titles, in place of a description.
5. **Low. `Deploy:` did not say what the worker does anew.** Added: two jobs that nothing queues while `intake.core` is off, and the question `webhooks.fanout` asks for each record event, also with the key off.
6. **Low. Small facts.** The head of the branch; 159 files are those before this step; the step's commit does hold a changed `docs/acceptance/suites.json` although the report said it was written back; `zz-review.test.ts` runs in every whole run (7 s on GitHub).

## Checked and right

- **Whole run.** Attempt 1 on 9adaaa8442: 12 of 14 jobs green; the three red tests are those named and there is no other. `opened-fields.test.ts` is red in main's run 53124444360 too. Attempt 2 of `tests (8)` was cancelled. The logs show the test files the requirements name as green. The job `verify`, a summary, is red for the same tests; the report says so now.
- **The code** is that of 9adaaa8442: only `autobuild/` and `docs/` differ.
- **`Deploy:`** From the diff against 954aa3f539: no migration, online step, dependency, lockfile, workflow, app or feature key. `KIMP4_SEED` is read by one slow test. The new code reads no environment variable.
- **`Deleted files:`** empty against 954aa3f539 and against `origin/main`.
- **Requirements.** Every test title quoted exists, none of the files is skipped or narrowed. Attack cases 2, 4, 5, 6, 7, 13, 14, 16, 17 and 18 are registered and always run. Q40.143 and KIMP6 are rightly given as not met.
- **KPIs** agree with the logs of S13a and `autobuild/kpi.json`. `Condition for undo:` is the text of the hand-off file; no `intake.undo` procedure exists.

## Commands

`timps-gate.mjs untouched`, `deleted`, `owns TIMPSS13` and `report TIMPSS13` with the eight labels: ok, after the edits to both documents.

## Not checked

- No test, KPI tool, database command, typecheck, lint or `pnpm check` was run: the session measures K1 and K2 at this moment. The gate runs the last three.
- That the three red tests pass: nothing here shows it. The run of bundle 7 has to.

## Left open

- `packages/server/test/intake/zz-review.test.ts` waits for a person, as `Ready:` says.
