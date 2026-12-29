STATUS: DONE

# TSI1S06: Picking a version, and the record of what it did

**The full `pnpm verify` is red: two runs, both exit 1.** So the line `Verify: exit 0 in <seconds> s` that the brief asks for does not exist, and that one item of "Done when" is not met. I write DONE because the common rules say so for a second red run on tests the step did not cause; the orchestrator decides. Every other item holds. See item 7.

Built in `packages/server/src/automations/`: `memory.ts`, `with-version.ts`, `note.ts`, `totals.ts`, their exports in `index.ts`; four test files and `support.ts`.

## Done when

1. **Tests and split.** With the four files, `tsi1-checks.mjs tests`: `95 tests passed in 4 files`, `tsi1 tests ok`. `tsi1-checks.mjs split`: `95 tests passed in 4 files`, `tsi1 split ok`.
2. **Kill points** (`with-version.test.ts`, "a kill, by an error at each point"): after picking nothing is written; before the commit neither change nor row; after the commit the row is there and the next run, of another unit, repairs the totals; after the totals nothing is twice; a run done twice is two runs and one unit. Also twelve runs of one unit at once.
3. **State unreadable** (`unreadable.test.ts`): 100 of 100 finish for an error, a call that never answers, a throw before the call and a malformed answer, each with and without a memory. A returned base is not run while there is a memory of that. The memory is used at exactly 5 minutes and not 1 ms later. With the real clock a run waited 1.0 s. The file took 1.8 s inside the full run.
4. **Content unreadable, failed notes, rollbacks**: a returned version of the older memory does not run (error, too late, missing row, another hash). `noteRun` whose write fails: the change is committed and the touch is stored afterwards. Run A touches and is rolled back, run B of the unit commits: A's touch is there.
5. **Design 5.8**: eleven changes one after the other (deployment rolled back, tenant app ahead, returned base, `freeze`, `base` for the automation and for the tenant, staff's text, its return), each from the next run on, with and without a unit row.
6. **Property**: 200 made-up days with a fixed seed, in eight cases of 25 to stay far from the 5 s limit. `putTotals` equals a plain count, with the calls reaching the platform in a shuffled order.
7. **Static checks and the full run.** `tsi1-checks.mjs static`: typecheck 53 s, lint 10 s, check 138 s, each exit 0. The full run, twice on the same code:

| Run | Result | Failed |
| --- | --- | --- |
| 1 (`/tmp/tsi1-full-1.log`) | exit 1 after 2876 s, 78,654 passed, 2 failed | `tools/db/prune-test-tenants.test.ts` "touches no tenant inside a cutoff" (timeout of 120 s); `packages/server/test/auth/signin-takeover.test.ts` "unknown address and no password look the same" (51.5 ms, limit 50) |
| 2 (`/tmp/tsi1-full-2.log`) | exit 1 after 2797 s, 78,653 passed, 3 failed | the same prune test (timeout of 120 s); `packages/server/test/connectors/leak.test.ts` "0 occurrences in every sink" (timeout of 5 s); `packages/blocks/test/chat/markup.test.ts` "bold spans without a space" (16.5 ms, limit 12.1) |

Verify: exit 1 in 2797 s

- `pnpm verify` stopped at `pnpm test` both times, so whatever it runs after the tests did not run.
- All five failures are time limits in files this step did not touch. Each file passed alone afterwards, with no code changed.
- The prune test failed in **both** runs, and its file also failed in the first full run of TSI1S05. It deletes the closed test tenants in the shared database, so I think it gets slower with the tenants that runs leave behind; I did not prove that. My tests add some tenants to that pile in every run. It will probably fail again in full runs made close together.
- The stamp in `TSI1S06.runs.json` is that of run 2, exit 1.

I also put 24 faults into the four files, one at a time. The tests found 22. One missed fault got a test, which now finds it. The other (handing the remembered state to `choose` also when the state was read) changes nothing, because `choose` looks at it only without a state. After that I added the three tries of Deviations, with a test, and ran items 1 and 7 on the final code.

Deviations:
- **The savepoint is made in the database, not from the process** (rule 6). The brief points at `arm.ts`, but that code never recovers from a failed statement. The driver (`postgres` 4.2.0) rejects a transaction in which any statement failed, also after `rollback to savepoint`; my first version did that, and the automation's change was lost. The write is now a constant `do` block with an `exception` part, which is a savepoint, and takes its values from a transaction-local setting. `packages/db` is unchanged.
- **At most 2 seconds for that write**, by `statement_timeout`, put back afterwards. Else a run that waits for the unit's row could run into the limit of its own transaction. After such a wait a run without a touch is not counted (one log line).
- **Rule 8 also covers a run that returned normally**: when it has a touch, a most or a missing fact, `last_run` is checked too, because an automation can swallow the error of its commit. The price: if another run of the unit wrote in between, the touch is counted twice.
- What is refused after `noteRun` is added afterwards. That record counts as one more run, so that `seq` rises.
- The own record is tried three times. A run waits at most 4 seconds for record and totals together; the writing goes on after that.
- With the switch `base` no content is read.
- A state that arrives after the second is still remembered, with its age counted from the question, unless a later question was answered.
- A content whose hash or format is not that of the state counts as not fetched.
- With several early figures, `noteQuiet` goes by the last one.
- Figures and reasons that the definition no longer has, or whose name `automation_totals_put` refuses, are left out of the totals; they still count for `seq`.
- `registry.test.ts` (S05): the walk that proves imports are found now starts at `hash.ts`. `index.ts` loads the whole server since this step, and the token reader cannot read all of that. It expects the same two findings as before.
- `fast-check` (already in the catalog) is a dev dependency of `packages/server`; `pnpm-lock.yaml` has the three lines.

Skipped: none.

Contract changed: none. `automationHooks` and `resetAutomationMemoryForTests` live in `memory.ts` and are exported from `with-version.ts` as section D says.

Existing code used: `choose` and `mayAct`, `commitChange`, `runtimeReader`, the way `extractHooks` names its seams. `ttlCache` was not used: it drops the entry set longest ago, not the one used longest ago. No registry search: nothing generic to implement.

Frozen files changed: none.

For the reviewer:
- Look first at `runBlock` in `note.ts`. It catches a cancelled statement as well; a transaction past its own limit still ends, because `tenant-db.ts` checks that after every statement.
- `takesPart` is tested by itself: no state has a trial in this track.
- Measured on this machine: a run with its change, row and totals 14 ms; the totals of a day with 3,700 rows 49 ms, and every run computes its day again.
- Still lost: a touch when the process is killed before its record is written, or when all three tries fail. A failure without a touch, most or missing fact whose `noteRun` could not write is not stored afterwards, as rule 8 says.
- `meanBefore` reads back in time until it has 200 units with a raw number; I did not measure it for a tenant with many units and few numbers.

For the documents:
- A failed statement ends a tenant transaction, also after a rollback to a savepoint from the process. Code that must survive one needs an `exception` block in the database.
- Names of figures and quiet reasons must match `^[a-z][a-z_]{0,39}$`, else they are missing from the totals. `defineAutomation` does not check this.
- Log lines: `automations.state_unreadable`, `content_unreadable`, `note_failed`, `totals_failed`, `unit_not_stored`, `unit_late`, each with key, tenant id and code.
- `counted` in the totals is the number of rows with an arm, so 0 outside a trial.

## Added by the orchestrator (PLAN_NOTES, action 6)

The two runs above were red on tests outside the step. Third full run, by the orchestrator, same code, local databases made anew, nothing else running: 78,656 tests passed, 0 failed.

Verify: exit 0 in 2596 s
