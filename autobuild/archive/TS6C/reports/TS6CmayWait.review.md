VERDICT: CHANGES REQUESTED
Independent review: Opus, high; the reviewer did not see the work

Commit 2fa047493, branch ts6c-local-owed, compared with HEAD~1 (6548c020b). Line numbers are of that commit.
The review was cut short by the coordinator; see "Not checked". The hard bound written meanwhile was not seen.

## MUST

**M1. A real product schedule keeps a database awake for ever** (packages/jobs/src/lane.ts:331 `isRepair`, :514;
drain.ts:404). `isRepair` leaves out what the repair's own job writes, not what the jobs its events start write.
Chain: `inbox.sweep` (mayWait, every 5 min) commits `inbox.message.staged` for a row staged over 300 s
(packages/server/src/inbox/sweep.ts:168) -> subscriber `inbox.ingest` (inbox/jobs.ts:48) throws
`inbox_not_bound` / `inbox_binding_stale` and leaves the row `staged` -> after 5 attempts `failEvent` writes
(packages/jobs/src/run.ts:423) -> `wroteAt` is set -> the sweep is owed -> due 5 min later -> again.
Run, throw-away case: one staged row, inbox not bound, only `inbox.sweep`, 180 simulated minutes.
| | minutes awake | sleeps | sweeps |
|---|---|---|---|
| HEAD | 180 of 180 | 0 | 37 |
| HEAD~1 | 45 of 180 | 3 | 3 |
One such message is enough, until somebody repairs the binding. ARCHITECTURE 972 ("one more round") is false here.
The synthetic chain looped too when the subscriber failed: 180 of 180 awake, 0 sleeps, 19 repairs (HEAD~1: 44, 3
sleeps). With a subscriber that succeeds it did NOT loop in my run (30 awake, 3 sleeps, as HEAD~1). I suspect the
frozen test clock (write and claim in the same millisecond, and `claimedAt < until` is strict), but the run with
a ticking clock was not made, so that half of question (c) is open.
Of the other four, by reading: no subscriber was found for `record_counts.refreshed` and `schedule.holds.swept`;
`limits.measure` writes to the platform (`usage_add`). `inbox.sweep` also starts `inbox.send` and AI replies; not run.

**M2. Two new cases are flaky on unchanged code** (packages/jobs/test/sleep.test.ts).
- :449 "what a job of the worker writes counts": red 4 of 15 alone, 1 of 8 with the whole file; always
  "y sleeps for the 1. time: not in time" (:481). Likely cause: `pass` moves the clock before the lane noted the end
  of the first job, so the ten minutes start again. With `await looked()` before that `pass`: 11 of 12, one red at
  :490 (the second sleep), so that alone is not the whole repair.
- :876 "a claim in the minute of a touch": red 1 of 15 alone, once more in 25 runs with logging: `[0]` for `[0, 10]`.
  The opening was right in the log (touch seen). By reading: `d1` has no tenant, so `wakingSchedules` answers [] and
  the sleep races the claim at minute 10. So this case does not prove that an owed schedule ends a sleep.

## SHOULD

**S1. No case fails when `isRepair` is taken out** (lane.ts:331). `return false`: 50 of 50 pass; schedules' part only:
50 of 50. The settle part alone gave one red, in :876, whose stand-in queue runs no job: I count it as that flake.
So the second half of the title of :449 is unproven, and this is the guard against the endless loop.

**S2. No case fails when the drain pass forgets a silent write**: drain.ts:404 removed, 50 of 50; `wroteAt` dropped in
`parseDrainWatch` (sleep.ts), 50 of 50. The drain half of the repair is only tested for the touch.

**S3. The text on lateness is not true** (ARCHITECTURE.md:972 "Only a touch that was lost makes it later"; registry.ts:201).
What is owed lives in the lane or the watch and is lost when another worker takes over, or when a sleep ends for
something else. Run: hourly mayWait schedule claimed at 0, a job writes, new worker at minute 3: the sleep has reason
`check` and the schedule ran at minute 73, not 60; HEAD~1 the same. By reasoning only `records.index.fill` (hourly) is
hit, up to about 55 min past its due time; those of 5 to 15 min fall due in the ten idle minutes. Say so, or keep it.

## NOTE

- N1. touch.ts `withoutTouch`: an inner scope with its own `onWrite` replaces the outer one for the same database, though
  the comment says nested calls add up. No such nesting found. An exception in the callback is caught by `noteWrite` and
  logged as `db.touch_failed`; the write stands. Two copies of the package share the Map. A write on another database
  still touches (its case passes). By reading.
- N2. Clock set back by hours while a lane is open: `touchSeenAt`/`wroteAt` lie ahead, so schedules stay owed until the
  clock is there again. The drain watch drops itself beyond its slack. By reading.
- N3. Watch: old without `wroteAt` reads as null; old code drops the unknown field. By reading.
- N4. An owed schedule whose job runs for no tenant does not wake (`wakingSchedules` filters it): harmless.
- N5. Any committed read-write transaction counts as a write, changed rows or not (tenant-db.ts:1114), and so does every job
  of an event (`markEventDone`) and `failEvent`.
- N6. Cost by arithmetic, not measured, all five schedules on: about 25 minutes awake instead of 10 after a burst or
  a daily or hourly job that writes (claims at 5, 10, 15, then ten idle), and a wake at 60 for `records.index.fill`.
- N7. sleep-others.test.ts:534: the comment "Both passes of one call" now stands above the wrong case.

## The three conditions

(a) `wroteAt = now()` removed in lane.ts: 5 runs, 3 red for the right reason ("expected 'check' to be 'due'", :492), 2 red by
the flake of M2 (:481). `onWrite` call removed in touch.ts: red at :492 with the same text, and `touch-without` red
("expected [] to deeply equal [ 'written', 'written' ]"). So it can be red for the right reason, but not reliably.
(b) sleep-product-schedules: bounded by its 6 steps of 5 minutes and `times <= 2` (:653), so a third run fails it by reading; not
seen. `mayHaveMissed` always true turns it red, but at "y sleeps for the 1. time: not in time", before the count. Not
shown: that the second run is needed, or by which schedules (my count was never printed). It allows 2 for all
five; naming those that may come twice would be narrower. It passes with `isRepair` off, so it is no guard for M1.
(c) See M1: loops, with a real product chain.

## Commands and results

- `pnpm test packages/jobs/test/sleep.test.ts packages/jobs/test/sleep-others.test.ts`, twice: 21.2 s and 21.3 s wall, 36 passed (limit 56 s).
- Sources of HEAD~1, tests of HEAD (sleep, sleep-others, sleep-rule, touch): 9 failed, 64 passed. The drain case ("expected 1 to be 2"),
  the touch case ("[0]" for "[0, 10]") and `touch-without` fail for the right reason; :449 failed by its flake there, then twice
  alone for the right reason. Five of the nine are in sleep-rule: two call functions that did not exist, three use the renamed field.
- Other faults: owed not passed to `wakingSchedules`: :449 red ('check' for 'due'); `touchAtOpening` out of the lane: :876 red;
  out of the drain: the drain case red ("expected 1 to be 2").
- `beforeEach` setting `touched_at` back an hour: needed by the new two-minute rule, no assertion loosened by it.

## Not checked

The ticking-clock run of the synthetic chain; the count of runs in sleep-product-schedules; several API processes, a worker
taking over from drain passes, and two workers (reading only); minutes awake per daily and hourly job; the 0-query promise beyond the
passing `kdb9-*` cases; `pnpm verify`. All planted faults and the throw-away test are removed; the tree is clean.
