# TIMPS after S12a: the small repair

Outside the steps, by `autobuild/handoff/TIMPS/NEXT-REPAIR.md`, points 1 to 5. Nothing is committed. No migration, no new column, no contract file changed.

## What was changed, and why

1. **A load waits for room instead of ending** (`room.ts`, `hand-over.ts`, `load.ts`, `jobs/intake-load.ts`). `roomFor` now gives two answers: `isFull` (the records that exist, with the batch, pass the limit) and `isEnough` (they fit also once everything that waits is written).
   - `isFull`: the load ends `quota_exceeded`, as before.
   - Not full and not enough: the batch waits 30 seconds, at most 40 times in a row (20 minutes). The next batch counts from the start again.
   - The count stands in the cursor of the run (`waited: { times, at }`). One commit holds the count and the event, due in 30 seconds, that goes on. A worker that stops after it loses nothing; one that stops before it has written nothing.
   - That commit moves `progress_at` and clears `asked_at`, so the sweep neither asks the load nor ends it.
   - A second event of the same load during a wait adds no count and no second event.
   - With the CSV import switched off the load ends `imports_off` at once: what waits is not written then, nor would its own rows be.
2. **What waits is counted more strictly** (`room.ts`). The rows of a waiting `upsert` count too, since it may make records. Those of a load do not: they change records that are there, and a large update beside the load would keep it waiting for nothing.
3. **A value left out of a new record is told when its field has a default** (`held.ts`). The history entry of a create names the default, so the field looked written. Of a create, a field with a default no longer counts as set. This is narrower than the note says ("every field that still differs"): with that rule two tests of `settle-load.test.ts` went red, whose record was made with another value in a field without a default. Such a field is named only when the write set it.
4. **Cost of a batch** (`room.ts`). It calls `countRecords`, which the daily measurement uses itself, with the same record types. Seats and bytes are not counted and nothing is written. `usage-sweep.ts` only exports the function.
5. **The patch `s12a-owed.patch`** is in as it was, with `KIMP4_SEED` in `.env.example`.

`docs/DECISIONS.md` has one line for the rule of the waiting load.

## The end of a load that waited in vain

It ends `failed` with `stalled`, the code that exists for a run that stood still and that a person starts anew.

- Not `quota_exceeded`: the records leave room, so it would be untrue and could make somebody buy a larger plan for nothing.
- The batch is not written anyway: the workspace could end above its limit.
- Not `paused`: no procedure lets a paused load go on.

What was written stays with its links, the person is told, and the next import makes only the rest. If the records fill the limit by the last try, it ends `quota_exceeded`, since every try asks that first.

## Tests, red and green

In `packages/server/test/intake/review-load.test.ts` (28 tests, all green) unless another file is named. Each repair was taken out for a moment, alone, and put back.

| Taken out | Red |
| --- | --- |
| Rows that wait make the load wait (ended `quota_exceeded`, as before) | "does not end a load for rows that wait and are never written" (`QC` of the note), and every other test of the waiting |
| The wait is saved (only `again`) | "keeps the count and the one event of a wait in the commit that waits", "is no load that stands still: the sweep neither asks it nor ends it", "ends a load that waited in vain as `stalled` ..." |
| A second event during a wait changes nothing | "keeps the count and the one event ..." |
| The count is dropped when the load goes on | "keeps the count and the one event ..." |
| The end `stalled` | "ends a load that waited in vain as `stalled`, and the next one goes on from there" |
| `imports_off` is asked | "a load does not wait where the CSV import is switched off ..." |
| `upsert` counts; separately, the updates of a load do not | "counts the rows of an `upsert` that may make records, and not the updates of a load" |
| The default of a create (`held.ts`) | "a field with a default that is read-only only while a new record is written: told all the same" (`L1` of the note) |
| `countRecords` instead of the daily measurement | "is counted as the daily measurement counts it, and writes nothing" |
| `preview.get` by the plan of then | "names a field in `preview.get` no more than in `runs.get` ..." |
| `LOAD_SECONDS_FIXED` | `preview-procedures.test.ts`, "shows rows of all four outcomes as they will look ..." |

While all but the last row were first tried, three older tests of the quota were red as well, for a fault in a new helper of mine (`wakeWaiting`), since repaired. They prove nothing here and are left out of the table. The row of `held.ts` was tried again after that, with its final code: that one test alone was red.

"ends a load at once when the records that exist fill it, whatever waits" is a control: the code before did that too.

Three tests of S12a were changed: "holds for several loads ...", "counts what an import that waits ..." and "is counted anew ...". Their last load now waits, so they bring its queued event forward (`wakeWaiting`, which also proves there is exactly one) before they look at the same end. What they expect is unchanged. `withParents` was split so that a field can be added to either type.

No test waits for real time: the waits run on the injected clock of the job.

## Commands at the end

| Command | Result |
| --- | --- |
| `pnpm test packages/server/test/intake` | exit 0; 140 files, 7,686 tests |
| `pnpm test packages/server/test/isolation/intake.test.ts` | exit 0; 103 tests |
| `timps-gate.mjs matrix preview load` | `timps-gate matrix: ok` |
| KIMP4, `KIMP4_SEED=1` | exit 0; 100 stops, 0 differences. Only seed 1 ran, so the variable works; it has no test of its own |
| `verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |

The full verify was not run, as asked.

## What is left

- The short review on Fable of this change, which the note asks for.
- The gate's `cases`, which the note names, were not run through the gate; `isolation/intake.test.ts` runs them.
- Counting the records still costs one count of every record type for each batch of new records, where a limit is enforced. Not measured in a large workspace.
- A load close to the limit, beside imports that keep coming for 20 minutes, ends `stalled` though there is room.
- A waiting load prepares its batch again at every try, up to 1,000 rows.
- For S13a to write in `docs/ARCHITECTURE.md`: `stalled` is now also the end of a load that waited 20 minutes for room, beside the 8 days of the sweep; and `waited` in the cursor.
- While this was built, files under `autobuild/` changed in the working tree that are not mine: `plan.json`, `steps/TIMPSS11.md` (moved to `handoff/TIMPS2/`), `steps/TIMPSS13.md`, `steps/TIMPSS13a.md`, `steps/timps-gate.mjs`. I left them as they are.
