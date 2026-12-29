# TSI1S06 · Picking a version, and the record of what it did

## Outcome

An automation calls `withVersion`, gets the version for this case unit and a way to ask before each act, and leaves one row about it in its own transaction. When this part is broken, slow or unreadable, the automation runs all the same.

## Read

- autobuild/steps/TSI1-common.md; autobuild/steps/TSI1-contract.md sections B, C and D
- packages/automations/src/choose.ts, limits.ts, and `AutomationState`, `Choice`, `ChooseInput` in contract.ts (you call `choose` and `mayAct`; no rule of theirs is written again)
- docs/design/part-44.md lines 173 to 202 (section 5.2) and 388 to 405 (section 5.6)
- packages/server/src/automations/ (S05), packages/server/src/workflows/usage.ts (counts written in the caller's transaction), packages/server/src/middleware/tenant-state.ts (`runtimeReader`), packages/server/src/knowledge/extract.ts lines 84 to 98 (named test seams), packages/jobs/src/run.ts lines 190 to 290 (how a cut-off run commits)

## Owns

- packages/server/src/automations/: `with-version.ts`, `memory.ts`, `note.ts`, `totals.ts`, and their exports in `index.ts` of the folder
- packages/server/test/automations/: `with-version.test.ts`, `note.test.ts`, `totals.test.ts`, `unreadable.test.ts`, `support.ts`

## Do not change

- packages/automations/**, packages/db/migrations/**, packages/server/test/automations/knowledge-extract-requests.*, request-text.ts, packages/server-admin/src/automations/**

## Rules

1. **One read per run**: `automation_state(key, tenant)`; the contents of the version in use and the previous one come from a memory by key and number (at most 200, oldest use goes first), else `automation_content`. State and missing contents together have **one second**, by a timer, not by the database.
   The state answers null: not registered; own base, number 0. **As soon as a state is read it is what this process remembers**, also when a content is still missing.
   A state that was read but whose content could not be fetched is **not** "unreadable": `choose` gets the fresh state with an empty content (`{}`) for that version; the kernel then takes the previous one if that may run, else the own base. The older memory is never used then: it could still hold a version that was returned meanwhile (design 5.7, rule 4).
2. **The state itself cannot be read** (an error or the second over): the last state this process read for this key and tenant, with its contents, when it is at most 5 minutes old by a clock that only moves forward (at most 10,000 kept), handed to `choose` as `remembered`; else own base. One log line with key, tenant id and code. Never a unit row, never a total.
3. `choose(def, state, { takesPart, limitsRev: 0, baseSha256, arm: null, remembered })`. `takesPart` is the feature `automations.trials` of the tenant's runtime, read only when the state has a trial (in TSI1 it never has), false when it cannot be read.
4. **Something is recorded only when the state was read and `number > 0`.** Limits are checked always.
5. `mayAct` hands `{ rev: 0, values: {}, complete: false }` to the kernel. A `never` refusal is a touch, a `most` one a most; a missing fact or an unknown act makes the unit's run a failure; an `output` refusal counts nothing by itself: the automation says whether the unit failed.
6. `noteRun(tx, outcome)`: `TypeError` when `tx.tenantId` is not the run's tenant. **In a savepoint** (as `packages/server/src/import-schedules/arm.ts` lines 105 to 115 does): when the write fails (a check, a table that is not there yet), it is rolled back to the savepoint, one line is logged, and the automation's own transaction goes on. One upsert on the unit's row, with `updated_at = now()` and `last_run` = this run's id (`newId()`, one per `withVersion`) (zero trial, arm null, stage 0): `runs + 1`, `failures + 1` for `ok: false` or rule 5, touches, mosts, tokens; `{ quiet: true }` counts the run, and touches if there were any (P10), nothing else. In a row with an arm the four counts are added only when
   the choice was `counted`: the function that writes takes this as an argument and is tested with it, though no trial exists yet.
7. **After the run** `putTotals(db, key, day)` for the UTC day on which the unit began: reads the tenant's rows of that day, groups them by number, trial and stage, calls `automation_totals_put` with `seq = runs + finished figures + quiet reasons` (a quiet reason must raise it, or a slower, older reading would write over it). At most 2 seconds; a failure is one log line and changes nothing.
8. **The run ended and something is not stored.** The run threw a `VersionFailure`; or there is a touch, a most or a missing fact, and `noteRun` was not called, its write failed (rule 6), or the run threw and the row's `last_run` is not this run's id (its transaction was rolled back, or another run of the unit wrote since: in doubt it is written again, because a touch counted twice does no harm and a lost one does): a `commitChange` of its own (action `automations.unit.failed`, object kind `automation`, id the key, audit `{ number, code, touches, mosts }`, event `automations.unit.failed` with key and number; system actor) writes the row, then the totals; an error of the run is thrown on. Any other error (the model did not answer, the database is away, the run was cut off) is no fault of the version: nothing is written (P9).
9. `noteQuiet(tx, key, unit, reason)`: `TypeError` for a reason that is not in the definition's `quietEnds`; adds it once to the unit's newest row, with `updated_at = now()`; nothing when there is no row or its early figure's time (`began_at + after` hours of the figure with `early`) has passed.
10. `meanBefore`: the mean of `raw` of the tenant's 200 newest units of this key that began before `beganAt` and have that figure with `raw`; null under 5 of them, or when the mean is 0 (P11).
11. `dueAt` of a total: the earliest `began_at + after` of a figure that is not there yet, **grades left out** (their values come with TSI3; P12).
12. `signal` already aborted: nothing is read, the error is thrown as the jobs do. No timer is left behind.

## Done when

- `node autobuild/steps/tsi1-checks.mjs tests` and `split` pass, each with packages/server/test/automations/`with-version.test.ts`, `note.test.ts`, `totals.test.ts`, `unreadable.test.ts`
- the four kill points as fixed cases, each by an error at that point: after picking nothing is written; after the commit the row is there and the next run of any unit of that day repairs the totals; after the totals nothing is twice; a run done twice counts two runs and one unit
- the state cannot be read for 100 runs in a row (an error; a call that never answers): 100 of 100 finish, with a memory (the version in use of the last state) and without one (own base); a base that was returned is not run while there is a memory of that; memory older than 5 minutes is not used. The hanging runs use fake timers (`vi.useFakeTimers`) and a stand-in in `automationHooks.platform`; one case with the real clock shows that a run waits no longer than 1.5 seconds. The file takes under 10 seconds
- the state is read, the content is not (an error, too late), and the memory holds a version that the fresh state calls returned: that version does not run; `noteRun` whose write fails: the automation's change is committed all the same, and a touch of that run is stored afterwards; run A touches a limit and is rolled back, run B of the same unit commits, A's touch is not lost
- a deployment rolled back, a tenant app deployed before the admin app, a returned own base, the switch `base` and `freeze`: each gives the version of design 5.8, with and without unit row as rule 4 says, from the next run on
- a property (`await fc.assert`, fixed seed) over 200 made-up days of rows: `putTotals` equals a plain count in the test, also after rows and quiet reasons are added in any order and calls overtake each other
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; the report has the line `Verify: exit 0 in <seconds> s`

## For the reviewer

Everything later rests on these four files, and they run inside every automation of the product. Try to make a run stop, wait or write wrongly: a state that is malformed, a clock that jumps, two runs of one unit at once, a run cut off between any two lines, a transaction that is rolled back after `noteRun`. Then ask whether each
test would fail if the rule behind it were left out. The review of TSI1S08 (Fable) reads the files again, with the automation on top.

## Out of scope

- Drawing, arms, problems, `stillInForce` (TSI3), the staff's limits (TSI2), asking what became of a unit (S07), the first automation (S08).
