STATUS: DONE

# TAB3S05: touches in both homes, and old tests under a new list

Attempt 2. The code of attempt 1 was read against the brief and kept, with one fault repaired: a tenant's touch of a version its test does not have threw `invalid` and was not counted, while the SQL of 4323 only counts it. `effectOn` in `touch.ts` now counts it too; a new case in `touch.test.ts` failed for the tenant before the repair and passes in both homes. All commands below were run again after it.

TAB3S07 should look first at the first three points under Deviations.

## Done when

1. **Need and suites.**
   - `node autobuild/steps/tab3-checks.mjs needs TAB3S05`: "TAB3S05 has what it needs (TAB7, TAB1S08c)"
   - `pnpm test packages/experiment-rules packages/server/test/experiments packages/server-admin/test/experiments packages/server/test/health packages/server-admin/test/fleet packages/server/test/isolation/jobs.test.ts`: 57 files, 1,309 tests passed. The two `experiments` folders (with all stories told so far) and `jobs.test.ts` are among them.
2. **`touch.test.ts`** (39 cases, passed):
   - every effect in both homes: dropped while running and while waiting, return wanted, and eight that only count
   - two reports at once, in both homes: one drop, one stage, one event, two counts
   - the platform away after the tenant's commit: the drop stands, nothing is counted, the caller hears the error
   - a kill between commit and count: the drop and its index row stand, the next report counts. A kill inside the change leaves nothing.
   - the next `openTests` and `openTenantTests` of this process shows the mark, and a read that began before does not bring the old list back
   - a touch without an open test, in both homes
   - no name, subject or content in event, audit row, outbox entry or touch
   - the row carries the tenant's id and is gone after `deleteTenant`
   - `dropMove` and the SQL of 4323 leave the same row and the same event on 200 generated tests
3. **`recheck.test.ts`** (both homes, over the shared cases of `recheck-cases.ts`, passed):
   - each case the brief names: a list that breaks `b` and not `c`, one that breaks nothing, one saved again meanwhile, a watched winner, a waived code that got a value, a kind that is not registered, two runs at once
   - also: a kind whose `facts` throw or never answer, a test that is stopped or touched while it is checked, 8 rounds beside a stop, a touch and a second run, and a kill in the middle
   - 1,000 open tests, 3 old. Tenant: 1 statement on its database when none is old, else 4 and 3 changes, and one read of the list per kind. Platform: 1 statement, else 4 and 3 transactions.
   - platform: a run with `tenantIds` and without `kinds` makes no statement on `platform.experiments`
   - `recheck()` of both homes of the guard's stories, by a case of its own
   - `tab3-checks.mjs passed 15` over the three test files: "83 tests passed"
4. `pnpm test:split packages/server/test/experiments`: 10 files, 256 tests passed.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each "verify: ok".
6. One full `pnpm verify` of the final tree (`tab3-verify.sh start`, `wait`): 1,632 files and 64,050 tests passed; 26 files and 48 tests skipped, none of them in files of this step.

Verify: exit 0 in 1728 s

7. A rule was added to `packages/experiment-rules`, so KTB6 ran again: `node tools/kpi/experiment-rules.mjs --only KTB6 --gate`: "target met; 0 of 100,000 broken"; `--plant all --gate`: "24 of 24 found". Of that package only `src/policy.ts`, `src/index.ts`, `test/policy.test.ts` and `test/surface.test.ts` changed. `git status` over the step's `protect` list shows no change, and the `untouched` check of the files of TAB2 passes.

Deviations:
- **A challenger that is not the winner, while a winner is watched.** A new list that breaks it drops it, as the brief says word for word. A touch of it is only counted (`touchEffect`), and the memory home of the stories leaves it alone in `recheck` too. The drop adds a stage with the same shares when its share is 0.
- **A new rule, `recheckEffect`, in packages/experiment-rules**, because "broken" and "who is held to what" are conditions of a rule. It is not under Owns; TAB3-common.md asks for it and the corrected plan allows it.
- **`forgetOpenTests` takes the slot away** instead of putting an empty one in its place. The effect is the same and is tested: a read that began before writes into the slot nobody asks any more. An empty slot would add entries for tenants nobody asked about. `kept.ts` got `forget(key)` for it.
- Files outside Owns that changed to wire this in: `tenant-store.ts` (`moveStored` exported to the folder, several moves in one change, and the `commit` of a job), `walk.ts` (`kindsOf`), and `health/facts.ts`, whose time limit moved unchanged to `packages/server/src/deadline.ts` so that there is no second copy.
- The stories GS24 and GS27 to GS32 are not told to a database yet; they belong to later groups of the homes (`arm`, TAB3S06).
- "At once with an apply" could not be tested: there is no apply before TAB3S08. The cases run beside a stop, a touch and a second run.
- `tenant-tick.test.ts` uses the job context from the new helper `job-context.ts`; its cases are the same, and only the list of step names grew.

Settled details:
- No new row for the table of locks: a tenant's touch and both rechecks take the test's row and what follows from it, as the rows "a touch, a drop, recheck" say. Facts and list are read before the transaction.
- The open tests are listed first, then the list of the kind is read, then the row, which must still have the listed `rev`. So a run never writes an older revision over a newer one.
- All drops of one test and the new revision are one transaction. Each move has its own `rev` and event (`dropped`, `return_wanted`, `rechecked`); the platform writes an audit row for each, a tenant one (`experiments.recheck`) with the detail of the last. A return that was wanted is therefore in the tenant's event, not in that audit row.
- The touch of a broken `a` comes after the commit. When that count fails the new revision stands already, so this count is lost; the failure is reported.
- Audit names on the platform: `experiments.drop`, `experiments.returnWanted`, `experiments.recheck`. A tenant's touch is `experiments.touch`.
- A report that fails makes the process forget its open tests too, because the drop may be committed.
- `facts` get 2 seconds per test. A kind that throws goes on with its next test; one that does not answer is left until the next run. In a tenant the run then fails, so that the queue tries again. The tenant's step begins no test after 5 seconds.
- An unknown kind is reported through the throttled reporter, so it can be reported again after the throttle's window, not once for ever.
- `reportTouch` throws a `TypeError` for a test of the other home, before it writes.

For later steps:
- Exported from `@erp/server/experiments`: `reportTouch`, `Touch`, `forgetOpenTests`, `dropMove(row, { version, code }, now, seen?)`, `returnWantedMove(row, code, now, seen?)`, `recheckedMove(row, { limitsRev, dropped }, now, seen?)`, `recheckTests`, `RecheckHome`. The three moves always have the origin `watch`.
- `returnWantedMove` is `wrong_state` when a return is wanted already: ask `returnWanted` first.
- TAB3S06a: after `reportTouch` failed the process has no list to fall back on, so `openTests` can throw while the database is away. The answer then has to be `a`, as in a process that has just started.
- TAB3S09: `kindsOf(ctx)` in `packages/server-admin/src/experiments/walk.ts` says which platform tests a step may look at (null: all, empty: none). `movePlatformTest(tx, id, decide)` in `store.ts` and `moveStored` in `tenant-store.ts` make one or several moves of a locked row.
- Test tools: `priced-kinds.ts` (kinds with two staff limits, `saveList`, `touchesOf`), `job-context.ts`, `dbFaults.touch`.

Rule 14: nothing generic was needed, so nothing was searched outside the repository. The time limit for work that never answers is the one of `health/facts.ts`.

Skipped: nothing.
