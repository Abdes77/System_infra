STATUS: DONE

On the final code both full-size readings meet the target: the longest of 60 platform ticks took 1,783 ms and 1,836 ms (at most 2,000). An earlier state of this step missed it with 2,092 ms; that reading stands in docs/KPI_LOG.md too, and the code was changed after it.

## Done when

1. **`KTB_STEP=TAB3S09c node tools/kpi/experiments.mjs --only KTB4 --part tick --gate`, twice on the final code**: exit 0 in 420.8 s and exit 0 in 431.9 s, one directly after the other, nothing beside them.
2. **The detail names the rounds.** Both readings: "the watch looked at every open test within its first 9 ticks, and never left one alone for longer than 9 ticks, by its cursor"; the first pass of the verdicts took 8 and 9 ticks.
3. **Added cases** (names below). No existing case was changed.
   - 200 open tests, every tick full, 14 ms a look: "looks at each of 200 tests within 10 ticks, round after round, when a look takes longer" (watch.test.ts).
   - A slow piece takes from what can wait, not from the returns nor from the watch's share: "a slow piece before it takes nothing from the returns nor from its share" (watch.test.ts), "in a tick that something made late a daily walk has a short share, and still visits somebody" (walk.test.ts), "gives way in a tick that something made late, and still checks" (recheck.test.ts).
   - The repaired causes: "are counted for the split once: the first look keeps what it counted, though nothing moves", "its confirmation and its position wait for no disk" (watch.test.ts), "a position is written without a wait for the disk, by whoever holds the lease last" (walk.test.ts), "due units of many tests end early in a tick, and the next one begins with those that wait longest", "the first units of a stage are read in their order, and nobody sorts them" (pace.test.ts).
   - I took four repairs out by hand, one at a time, and restored the files: the part of the watch (3 cases failed, in a slightly earlier form of the code), the shares that give way (3), the commit without a wait (1), the first look that keeps its verdict (1). I did not do that for the early end of the due units and for the index.
4. **Tests.** `pnpm test packages/server/test/experiments packages/server-admin/test/experiments`: 58 files, 1,772 tests passed. `pnpm test tools/kpi/test/experiments.test.ts packages/db/test/experiments-tables.test.ts`: 246 passed. `psql` lists no `erp_experiments_kpi`.
5. **The three phases** typecheck, lint and check exit 0. The one full `pnpm verify`, after the readings and with no code changed since: 2,430 files and 99,092 tests passed, 34 files and 63 tests skipped.

Verify: exit 0 in 3041 s

Cause: five, each with its measurement.
- **A commit that waits for the disk** (machine). Commits of 321, 303, 228 and 213 ms were caught in the due units. The wait is `IO/WALSync`; in the one sampled at 0.1 s the disk had one request open, was 100 % busy and wrote 0.0 MB for 0.2 to 0.3 s. No checkpoint and no vacuum ran then, there was no garbage collection over 10 ms and no event loop delay over 11 ms. Python alone, writing 8 kB and syncing on the idle machine, shows the same in bursts (up to 81 ms, after 4 GB of writes up to 110). Repair: the watch's confirmation and the positions of the walks, the recheck and the watch commit without that wait, since their loss does no harm. **Not proven:** the second that `mend-index` took in tick 29 of the old reading never came back in my runs. The only commit in that step is the write of its position, so this cause fits, but it is an inference.
- **The split count sorted on the disk** (code). `explain (analyze, buffers)`: all 50,000 units of a stage read from the table (1,211 pages) and sorted by an external merge of 3.1 MB. 35 to 37 ms a test, 588 ms in each tick of the first pass. With index 4329 an index only scan of 411 pages, 17 ms. The verdict of a test took about 50 ms, now about 27.
- **The watch counted the split of tests that no verdict had reached, and threw it away** (code). The watch overtook the verdicts in the first pass, so a look took about 20 ms instead of 9.5, and the verdicts did the same count again. Now the first look at a test without a kept verdict works it out once and keeps it.
- **The share of the watch held fewer looks than a round needs** (code). At 200 ms and 10 to 12 ms a look a full tick held 13 to 20 of the 23 that nine ticks need. Now the watch goes on until its ninth of the tests is done, but not beyond 1,750 ms of the tick; its least share of 200 ms is unchanged.
- **The due units** (code). About 166 slices of two units each: 3,300 messages to the database and 166 commits a tick, one after the other. 0.5 to 0.8 s as a rule, 1.0 to 1.3 s in the first four ticks after a seed, 1.5 s once. Of 1,131 ms in tick 2 the database worked 438. In those first ticks each message took 333 to 396 µs instead of 180, on both sides, with no steal reported; why the machine is slower then I do not know. Repair: the step ends when the tick has had 750 ms, not before eight slices, and the next tick begins with the units that wait longest.

KTB4-tick: 1782.91 ms, then 1835.77 ms, target met both times.

| | Reading 1 | Reading 2 |
| --- | --- | --- |
| Longest tick | 1,783 ms (tick 1) | 1,836 ms (tick 3) |
| p50, p95 | 1,422, 1,714 | 1,428, 1,697 |
| Longest step, ms | closing 169, due-units 752, verdicts 839, recheck 275, watch 916, mend-index 58 | closing 199, due-units 771, verdicts 697, recheck 214, watch 737, mend-index 58 |
| Tenant tick p95, round | 305 ms, 2.09 min | 322 ms, 2.29 min |
| Units left due at the end | 0 | 97 |

Watch round: first round 9 ticks, longest 9 ticks, in both readings (before: about 12).

Verdict pass: the first pass took 8 and 9 ticks, which is also the longest; at most 330 s between two looks at a test (before: 13 ticks).

**Room.** A full tick comes to about 1.75 s. A stall in the first 1,350 ms is mostly taken from later work; one of more than about 0.2 s after that still misses the target. No case of that came in the two readings, but the code cannot rule it out.

## All runs near the full size

| Run | Longest tick | Why |
| --- | --- | --- |
| 9,999,800, old code, `auto_explain` and samplers on | 2,215 ms, then broke: 4 passes of verdicts, 5 needed | first diagnosis; `auto_explain` made every statement slower |
| 9,999,800, seed only, kept as a copy | none | to repeat the ticks without a new seed; dropped since |
| on the copy, old code, 12 ticks, every statement logged | 1,927 ms | time by statement |
| on the copy, old code, 60 ticks | 1,893 ms | the old code on this machine; first pass 13 ticks |
| on the copy, first repairs | 1,945 ms | effect of index, part and commits |
| on the copy, work that can wait ends at 1,300 ms, twice | 1,823 and 1,841 ms | the shares |
| 10,000,000, gate | none | cut off in the seed by a restart of the container |
| 10,000,000, gate | **2,092 ms, missed**, recorded | meant as the first reading; first pass 11 ticks |
| 10,000,000, gate | none | meant as its second reading; I stopped it, because the code had missed and had to change |
| 9,999,800, not recorded | 2,084 ms | the first look keeps its verdict |
| 9,999,800, every statement logged, stopped after the ticks | 2,066 ms | why the first ticks are slow: the due units |
| 9,999,800, not recorded | 1,799 ms | the due units end early |
| 10,000,000, gate, twice | 1,783 and 1,836 ms | **the readings, final code** |

One run with 1,000,000 units tried the tools out. The logging of the database was put back to its defaults before every recorded reading.

Deviations:
- **packages/server-admin/src/experiments/verdict.ts** is not under "Owns" and got `firstVerdictOf`, because the watch cannot keep a first verdict without it; its test seam counts who replaced the verdicts.
- **The due units end early in a tick.** The design let them go on to the budget. The slow part itself is the loop in TAB2's figures.ts and measure.ts, which I left alone; the end is set from tick.ts, so I did not report BLOCKED. The smallest repair there would be fewer statements for each slice.
- `TICK_MS` is 1,350 instead of 1,400. No target, size or number of ticks changed.
- The harness waits for running vacuum daemons and makes one checkpoint before the first tick (0.7 s both times), never between ticks, and says so in the detail.
- packages/db/test/experiments-tables.test.ts has a line for the new index. As with 4313 it is not in schema/platform.ts.

Skipped: none.

Rule 14: nothing generic, so nothing was searched. Used from this repository: `duePass`, `readCursorObject`, `goingOnAfter`, `leaving`, `keepVerdict`.

Settled details:
- `paced` takes `givesWay` (a tick older than 1,600 ms leaves 15 ms: recheck and the daily walks) and `isDue` (a part that is not done). `endingAt` ends a step early.
- A round of the watch is planned for 9 ticks, so one may be lost.
- `UNFLUSHED` and `notePosition` are in walk.ts: `synchronous_commit` is off for that one statement. If the database server dies, the last notes may be gone and the work is done again; a move of a test waits for the disk as before.
- The first look locks the test's row, as the step `verdicts` does. It is in the lock table already ("a verdict that is kept").
- Index 4329: 997 MB for 10,000,000 units (4.83 GB in all, 3.57 before), built in 10 s. Its cost for `KTB4 --part ask` was not measured, that part is out of scope.
- One line in docs/DECISIONS.md.

For later steps:
- TAB3S14a, TAB3S14b: read `firstVerdictOf`, `UNFLUSHED` and `endingAt` with care; they are the three changes of behaviour.
- With a real kind a slice costs more: the reading of revenue took 42 to 44 ms for 500 persons. By calculation about 16 slices then fit into 750 ms, so 200 tests are measured in about 13 ticks instead of one very long one.
- 4329 is taken; the next SQL repair of this track is 4380.
- `ktb4TickReading` takes one more member, `watched`. `KTB4 --part ask` should be measured again when a step may do it, because of the new index.
