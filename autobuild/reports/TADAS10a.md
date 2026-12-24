STATUS: DONE

# TADAS10a: The two stores: a run, and what outlives it

`packages/server/src/advertising/planner/runs.ts` opens, takes, stores, puts to wait, wakes and ends a run; `packages/server/src/advertising/planner/state.ts` holds what outlives it. A piece of the second goes into the same commit as the first through `also`.

Built in a second checkout beside another step, then copied unchanged into this one (compared byte for byte). The full run was made here by the orchestrator, on the code of both steps together.

## Done when

Command for 1 to 4: `node autobuild/steps/tada-checks.mjs tests packages/server/test/advertising/planner/runs.test.ts packages/server/test/advertising/planner/runs-two.test.ts packages/server/test/advertising/planner/state.test.ts` → `tada-checks tests: ok`, 99 tests passed (second checkout, same files). They ran again in the full run.

1. **`packages/server/test/advertising/planner/runs.test.ts`**
   - One test per row and column of the table, each comparing the whole row, so every written and every untouched value is checked.
   - The five writers with their own and with a lost lease in each state.
   - Wait 47 hours, take, die, take again: idle 7 s and the deadline moved once, both when the time ended the wait and after a wake. Ten retries over an hour do not move the deadline. The same mark wakes once. 25 idle hours are told.
   - `replaceSummary` twice at once, on an older run, on an open one. `also` and `decide` that throw write nothing. The 90 days and the 1,000. Tenant B's run id reads as not found.
   - `work` one byte on each side of the limit, with a value `JSON.stringify` makes shorter than the limit. Audit rows with ids and codes only. The dispatcher settles every `advertising.planner.changed`.
2. **`packages/server/test/advertising/planner/runs-two.test.ts`**
   - Twenty workers take one run, one gets it (a tenant has four database places, so at most four run at the same moment). A worker that comes back after another stored: `lost`, nothing overwritten. Four open at once: one run.
   - A stop before and after each of the nine commits of a whole run, 18 cases. "Before" throws while the audit row is written, after the other writes of the change. After each stop run and state agree and `asks` is at most one above the answers stored; then the run goes on to its end and no second run is opened.
3. **`packages/server/test/advertising/planner/state.test.ts`**
   - Version, stale version, two saves at once: one wins. Two patches at once: both are in. A save of staff and the end of a run at once, five times: no deadlock, both kept.
   - The last value that fits and the first that does not for `values`, `media`, `pending`, `last`, `claims` and `refreshed`, also per entry of `media` and `pending`.
4. **No sleep above 50 ms:** the files have no sleep; the time is an argument.
5. **The gate.** `free`, `scope`, `tests`: ok, and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, run in the second checkout. `save` was run here by the orchestrator, and `report` and `verified` here by the builder, before this report was closed.

Verify: exit 0 in 1178 s (1565 test files, 61279 tests)

Beyond the brief: the code was broken in nine ways, one at a time (three row locks of a run, the state row's lock, the version of a new state row, the order of runs, the clamp for clocks that differ, the attempt count, `progress_at`). At least one test failed each time; the code was restored.

Size: 946 + 1140 (above the guide of about 770; the step is whole)

Rule 14: nothing generic is built (a store on our own tables, through `commitChange`), so nothing was searched, no package added and no file copied. The lease follows the pattern of `packages/server/src/connectors/oauth/store.ts`.

Provides:

- All times in `RunRow` and `PlannerState` are ISO strings, not `Date`. `Held` is `{ runId, leaseId }`, `Written` is `'stored' | 'lost'`.
- `openRun(db, actor, { cause, causeMark, stage, work?, now, also? }): Promise<{ run, opened }>`; `also(tx, run, opened)`
- `takeRun(db, actor, { now }): Promise<{ run, leaseId, idleSeconds } | null>`; `wakeRun(db, actor, { waitingFor, mark, now }): Promise<boolean>`
- `storeStage(db, actor, { ...held, stage, work, set?, now, also? } | { ...held, decide, now, also? }): Promise<Written>`; `decide(tx, run): Promise<{ stage, work, set? }>`
- `freeRun(db, actor, { ...held, now }): Promise<Written>`; `waitRun(db, actor, { ...held, waitingFor, until, now, also? }): Promise<Written>`
- `countAsk(db, actor, { ...held, most, now }): Promise<boolean>`; `endRun(db, actor, { ...held, status, error, set?, summary, now, also? }): Promise<Written>`
- `replaceSummary(db, actor, { runId, expected, summary, now }): Promise<Written>`; `clearOldRuns(db, actor, { now }): Promise<{ more }>`
- `readRun(db, id)`, `openRunOf(db)`, `lastRun(db)`: `Promise<RunRow | null>`
- `readPlannerState(db): Promise<PlannerState>`; `saveStaffValues(db, actor, { values, media, expectedVersion, now, also? }): Promise<{ version } | 'stale_version'>`; `also(tx, state)` takes no lock but the state row's
- `patchPlannerState(tx, patch: (old: PlannerState) => PlannerPatch, now): Promise<PlannerState>` answers the row as it is afterwards. It ignores staff's columns, so `{ ...old, x }` is safe.
- Also in `state.ts`: `PLANNER_CHANGED`, the limits (`MAX_…`), and what the two stores share (`plannerChange`, `NothingWritten`, `jsonFor`, `instant`, `isId`, `assign`).
- A value over a limit throws `ValidationError` with the column and `too_large`, `too_many`, `entry_too_large`, `wrong_type` or `not_storable`; a wrong code, id or time throws `TypeError`. Neither carries the value.

Deviations:

- `started_at` is the given `now`, except when the worker's clock is behind the tenant's latest run: then it is 1 ms after that run's, because `lastRun` and `replaceSummary` sort by it. The deadline and `progress_at` still count from `now` (`docs/DECISIONS.md`).
- A state row made by a patch has version 0, not the table's default 1; else a first save by staff who read "no row, version 0" would be stale (`docs/DECISIONS.md`).
- An entry of `media` or `pending` holds at most 2,048 bytes: the brief asks for a limit and names no number. The database measures every limited size as `jsonb::text` before the write (`docs/DECISIONS.md`).
- A change that writes nothing (no run to take, a lost lease, a stale version, an open run given back without `also`) rolls back whole, with no audit row and no event (`docs/DECISIONS.md`).
- `countAsk`, `replaceSummary`, `saveStaffValues` and `patchPlannerState` only check their `now`: no column takes it, and `updated_at` is the database's clock.
- `brief` has no size limit, in the table or in the store, because the step's brief names none.
- Changed outside "Owns": `docs/DECISIONS.md` only (four lines).

Skipped: none. The step has no live check and no screen.
