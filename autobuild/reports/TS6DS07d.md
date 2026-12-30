STATUS: DONE

# TS6DS07d · Abort and cleaning

Verify: exit 0
Verify time: 2287 s

(One full run after the last change: `Test Files 2390 passed | 34 skipped (2424)`, `Tests 97481 passed | 63 skipped (97544)`.)

## Done when

- **`pnpm test packages/db/test/copy/clean.test.ts`**: exit 0, 53 of 53; slowest case 3.0 s alone, 3.8 s in the verify.
  - *Abort from `scheduled`, `copying`, `ready`, `read_only`, `verifying`*: five cases with rows in every copied table on
    both sides. The tenant then writes on the source alone, the target has no row of it in any table of `purge_order()`
    and no hosting row, `tenantSums` of the neighbour in both databases and of the live copy are unchanged, and a new
    move to the same target starts. Refused from `switching`, `switched`, `cleaning`, also `done` and `failed`:
    `MoveStateError` with the state, row and hosting unchanged.
  - *`abort_requested` while the runner copies*: set after the third table, at most one more is copied, and the same run
    ends `aborted`. Also in the ten minute pause between two rounds, and in the window.
  - *Killed*: 10 cases, before each part from `verifying` and from `copying`, and between two tables; the next `runMove`
    ends `aborted` and copies nothing. A move back that is aborted (and killed once) leaves `moved` to `main`, and
    `hosting.enter` answers `TENANT_MOVED` to both app roles, for reads and writes.
  - *A queued deletion*: four states, `aborted`, not `operation_open`.
  - *A batch still open*: the batch hangs in its `commit` on the target, after the runner's look at its lock; then that
    lock is lost. The purge starts only when that backend is gone; the late row had landed by then, and none is left.
  - *A client's write held open* while the source is opened is waited for and its row is there afterwards; the same lock
    held on the target when its row is put back: `window_lock`, and the next run ends it.
  - *Cleaning*: nothing at 6.99 days, done at 7.01; the source is empty in every table, the `moved` row stays, both app
    roles are refused there, live copy and neighbours unchanged. Stopped by the signal, a lost lane, a lost lock.
  - *A to B to A* through `runMove`, one story in three cases: the second move is refused (`23505`) until the first is
    `done`; the rows in A are the same after it and after the cleaning of B.
  - *Conditions that do not hold*: `lives_here`, `state_differs`, `not_hosted`: state `cleaning`, the code in `error`,
    `next: null`, nothing deleted; after a repair the next run ends it.
- **`pnpm test packages/db/test/copy`**: exit 0, 616 of 616; slowest case 4.2 s.
- **typecheck, lint, check**: exit 0 each on their own, and in the verify.
- `ps -ef | grep -c "[v]itest"` prints 0.

**The code broken on purpose**, one change at a time, `clean.test.ts` each time:

| Change | Cases that fail |
|---|---|
| a lane of the copy takes no lock | 2 (the batch still open) |
| the target's row is always removed, never put back | 1 (the move back) |
| `runMove` does not look for an abort first | 33 |
| a runner at work is not told | 2 (the copy, the pause) |
| the cleaning does not look at the target | 1 |
| the cleaning is always due | 1 |
| no look at the runner's lock before each table | 1 |
| the abort does not check the pair of hosting rows | 3 |
| the abort does not open the source | 11 |

## What was built

- `packages/db/src/copy/clean.ts`: `requestAbort`, `abort`, `clean`, the lock of the lanes. `move.ts`: `abortMove`
  (exported from `@erp/db/copy`), the calls in `runMove`, `Move.onTarget`, `Move.givenUp`, `limits.copyEndMs`.
- **For the review: which database, in which order.**
  - Abort: `abort_requested` stored; source `active` (`from_database_id`); lock `erp:copy:<move>` of the target taken alone;
    `emptyTenant(to_database_id, 'incoming')`; the target's row put back; `aborted`.
  - Cleaning: `cleaning`; the target's row must be `active`; `emptyTenant(from_database_id, 'moved')`; `done`.
  - Both ids come from the move's row; no caller can name one.
- `docs/ARCHITECTURE.md` (one paragraph), five lines in `docs/DECISIONS.md`.
- Rule 14: nothing generic was written, so no package search was made.

## Deviations:

- `abortMove` stands in `move.ts`, not in `clean.ts`: it is a run that waits for the runner's lock.
- New lock `erp:copy:<move>` on the target. The brief asks that every lane has ended; closing our own connections does
  not show that for a runner that lost its place. After 60 s: `copy_running`, the move stays, the next run tries again.
- From `read_only` and `verifying` the abort uses `giveUp` of TS6DS07b, so the state is `ready` for a moment.
- The cleaning also needs the target's hosting row to be `active` (table of TS6DS07b), else `not_hosted`.
- The tests run on `scratchMulti`, laid out like `multi`, as the other files of this folder: they change routes, add a
  trigger and end backends.
- "Killed after each table": in the cleaning after each table that has rows, not after all of the more than 100.
- Outside "Owns": `window.ts` got the new test points in the type `MovePoint`. Two old cases said that nothing happens yet
  and were changed: `window.test.ts` (the run after `abort_requested` now ends `aborted`) and `switch.test.ts` (`cleaning`
  left the list of states in which a run does nothing; `clean.test.ts` covers it).

## For later steps

- TS6DS08b: `runMove` answers `next: null` for a `switched` move that waits for its cleaning, so the watch reads
  `cleanup_after` itself. A new `next` is `abort`. The codes after which a person looks are those of `MoveSafetyError`
  and `not_hosted`; `copy_running` and `window_lock` are tried again. A cleaning does not look at `sliceMs`, only at
  `signal`.

## Skipped:

None.
