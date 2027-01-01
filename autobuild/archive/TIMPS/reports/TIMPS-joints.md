STATUS: DONE

# TIMPS: joints with main b5cbac3672, the guard of undo, and the number of a wait

## Checked

Read in full: `intake/setup.ts`, `template-setup.ts`, `procedures/intake/setup.ts`, `intake/load-start.ts`, the merge's change of `intake/store.ts`, `jobs/intake-sweep.ts` and `procedures/intake/projects.ts`; in part `setup-settle.ts` (the loads that hold a round), `jobs/intake-preview.ts`, `intake/report.ts` (`closeLoad`).

| Way of the set-up | What it writes | Joint |
|---|---|---|
| `propose`, `save` | the row of `intake_setup` and `touched_at`; no plan, option, file or staging | the preview stays, rightly; refused as `run_active` before the work and again under the project's lock |
| `settle`, `revert` | the plan, through `savePlan` | `preview_run_id` goes in the same statement as the plan; `run_active` under the lock |
| `template-setup.ts` | nothing in the database, only hints in memory | none |
| the sweep's `intake_setup` | deletes the row together with its removed project | none |

- A load keeps its own copy of the plan; a plan settled after the load leaves that copy as it was.
- A preview after `settle` sees the new type, field and option: `needs` is 0, the examples carry them, and the load writes them.
- The set-up reads the counts of loads (`created`, `updated`, no batch left). Main tried that on made-up rows only; a real load leaves exactly that.
- `CONFLICT` now carries `fields`; the `missing` of `load.start` goes its own way and is unchanged.
- Shared lists, each entry once: `RUN_JOBS`, `intake/jobs.ts`, `jobs/index.ts`, notice kinds and their texts, `isolation-inputs`, `isolation-jobs`, the read list of `billing-stage/matrix.test.ts`, `assistant/rules/intake.ts`, `accounts.test.ts`.

No joint was broken and nothing was repaired there. No fault of main was met in this reading.

## Changed

- `packages/server/src/intake/load.ts`, `packages/server/src/jobs/intake-load.ts` (finding 1 of the third review): the event that ends a wait for room is `{ runId, wait }`, and it ends the wait whose number stands in the cursor, whatever the clocks say. An event with another number does nothing: what moved the cursor queued what goes on. An event without a number goes on only once the whole wait is over by the clock, so the sweep can still wake a load whose event was lost. A wait begun before this change (no `named` in the cursor) ends by its old event after half the time, as before.
- `docs/DECISIONS.md`: one line for that.
- `packages/server/test/intake/review-load.test.ts`: five tests (below; one runs for three clocks). `wakeWaiting` expected the payload `{ runId }` and now expects `{ runId, wait }`, since the event carries more; nothing else of it changed.
- New: `load-setup-joint.test.ts`, `undo-key.test.ts`.

## Tests, red and green

`load-setup-joint.test.ts`, 4 tests through the API and the real jobs. Green as the code is. Red with a fault planted, one at a time:

Red: `savePlan` keeps `preview_run_id`: "does not load a preview from before `settle`" and "... from before `revert`" (`answered` instead of `preview_outdated`)
Red: `refusePlanChange` without `run_active`: "keeps the preview when only the set-up is written, and lets nothing of it in beside a load"
Red: `closeLoad` writes no counts: "lets a round be taken back after a load that wrote no record"
Not red: the check for an active run taken out of `writeSetup` alone, or the one before `settle`'s work alone. Each is asked twice, and no test here runs the race between the two.

`undo-key.test.ts`, "undo has a key of its own". It walks the contract and the registered jobs, and takes the job of `RUN_JOBS.undo` whatever its name. Green with today's tree.

Red: `intake.undo.start` put into the real contract with `intake.core`: `intake.undo.start names intake.core, the key of every import: undo stays off until autobuild/handoff/TIMPS2/S11-undo-over-a-real-load.md has run`
Red: the same check fed with made-up contracts and jobs, kept as two tests: `intake.core`, a key of the seeded plans (`records.csv`), another feature's key (`intake.ai`), undo under another name of `intake`, a made-up job

Stricter than asked: the key's name must hold `undo`. Any other key that is off would open undo wherever that other feature is granted. A key is off by default when no plan of `tools/seed/platform.mjs` has it.

`review-load.test.ts`, with the old `load.ts` and `intake-load.ts` put back:

Red: R5, "has one row of waits, whenever another event of the load comes" (2 waits instead of 1)
Red: (b), "a wait ends by its event on a worker whose clock is -20 seconds off" (1 instead of 2); -60 and 20 pass with the old code too
Red: "the event of a wait does nothing once the load went on without it"
Green before and after: "a wait from before events had a number ends by its event, and so does one whose event was lost"

The reviewer's own `fable3-room.test.ts`, copied in for one run and taken out again: R1 to R5 green.

## Runs, on the code as it is now

- `pnpm test packages/server/test/intake`: 8294 passed
- `pnpm test packages/server/test/isolation/intake.test.ts packages/server/test/billing-stage packages/server/test/jobs`: 279 passed
- `node autobuild/steps/timps-gate.mjs matrix preview load`: ok
- `pnpm test packages/server/test/notifications`: 183 passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `ERP_SLOW_TESTS=1 KIMP4_SEED=1 pnpm test packages/server/test/intake/load-once.slow.test.ts`: 2 passed; seed 1, 100 stops, 0 differences

Not run: the full `pnpm verify`, the browser suites, KIMP4 with other seeds, KIMP5.

## Open

- The jobs of TIMPS2's branch name `intake.core` as its procedures do: `undo-key.test.ts` turns red for both when that branch comes in, as intended.
- The time a wait ends is still worked out from the worker's clock. On a worker more than 30 seconds behind the database the event is due at once, so the 40 waits pass quickly and the load ends `stalled` too early. Nothing is written wrongly and a new import goes on from there. By reading only; not repaired.
- The old records of the full verify and of KIMP4 and KIMP5 are of the code before this change of the load.
- `docs/ARCHITECTURE.md` does not say yet what the event of a wait carries (S13a).
