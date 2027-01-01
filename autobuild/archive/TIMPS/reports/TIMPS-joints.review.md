# TIMPS-joints, review of aa41f08c5e

Reviewer: an agent that did not see the work. The builder's report was read after the code and the tests.

## Found and changed

1. MINOR. `packages/server/test/intake/undo-key.test.ts`: a key that is off but does not hold `undo` was refused as "the key of something else"; the text did not say that the name is what is judged. It says so now, and the test expects the whole text. The demand itself is sensible: any other key would open undo wherever that other feature is granted.

No fault in `load.ts` or `intake-load.ts`; neither is changed.

## Judged

- **Hang:** no way found. The number in the cursor moves only in `commitTurn`, which queues what goes on in the same commit, so an event that is past may do nothing. A turn that stops before that commit (`Overtaken` for a changed count, `LATER`, a crash, a closed account) leaves the number, and the same event goes on. A cancel and a decided end are taken before the number is looked at.
- **Two turns, doubled, forged, late:** tried in a test that was taken out again: numbers 0, 2, -1 and 1.5 on wait 1 do nothing; one event three times at once gives one wait and one event; the same beside an event without a number too; once there is room, three at once hand one batch over, and two records stand at the end.
- **The number starts at 1 again for the next batch** (by reading): a late event of the batch before can end wait 1 of the next one early. That shortens one wait by at most 30 seconds; the event it replaces is then past. One row of waits, nothing written twice.
- **Events from before the change** (by reading and the builder's test): no number and no `named` in the cursor, so half the time counts, as before. An old worker beside a new one leaves such a cursor too.
- **Sweep:** every wait moves `progress_at` and clears `asked_at`, so a waiting load is left alone. A lost event is asked for without a number after an hour, and that goes on.
- **Existing tests:** none weaker. `wakeWaiting` expects one member more.

## Planted, all taken out (the first two in one run, each seen by its own test file)

- `isPast` always false: red "has one row of waits, whenever another event of the load comes" and "the event of a wait does nothing once the load went on without it".
- `intake.undo.*` in the real contract and a job `intake.undo`, both with `intake.core`: red "undo has a key of its own", which names both. "the check lets a made-up undo in ..." is red with it, since its `loadUndo` case then finds the planted procedure too.
- `nextWait` ignores the number: red "... whose clock is -20 seconds off". The cases -60 and 20 stay green, so -20 alone proves the point.

## Run

- `review-load`, `load`, `sweep`, `load-setup-joint`, `undo-key` under `packages/server/test/intake/`: 5 files, 143 passed, after the change.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

## Open

- By reading, as the builder says: a worker more than 30 seconds behind the database queues events that are due at once, so the 40 waits pass quickly and the load ends `stalled` too early. Nothing is written wrongly. Not repaired.
- The undo guard judges by name: an undo whose path or job name lacks `intake` or `undo`, and is not `RUN_JOBS.undo`, is not seen. The names TIMPS2 has now are seen.
- Not run: the full verify, the KPI tools, two worker processes, a mix of old and new workers.
