STATUS: DONE

The longest platform tick now takes 1.58 s at the full size; it took 18.0 s before and the target is 2 s. All three causes are repaired. Size, target and number of ticks are unchanged.

## Done when

1. **The cases pass, existing tests are unchanged, no other TAB1 file changed.**
   - `node autobuild/steps/tab2-checks.mjs named '<the 11 names of the brief>' …/walk.test.ts …/pace.test.ts`: `20 tests passed, every asked name among them`.
   - `pnpm test packages/server-admin/test/experiments packages/server/test/experiments`: 36 files, 840 tests passed.
   - `pnpm test:split …/walk.test.ts` (two tenant databases): 14 passed.
   - Of TAB1's source files `git diff` shows only `walk.ts`. `mend-index.ts` did not need a change.
   - Outside the brief's own list, only the expected index in `experiments-tables.test.ts` and the harness test gained lines; none was changed or removed.
   - I broke `walk.ts` in five ways, one at a time: no second question before a visit, no `closed` in the set read, no save after 100 visits, a dead database forgotten between ticks, and the share begun before the page. Each made at least one case fail. The file was restored each time.
2. **`KTB_STEP=TAB2S11b node tools/kpi/experiments.mjs --only KTB4 --part tick --gate`** ran to its end in 264.6 s with exit 0, on the final code and with nothing beside it.
3. **`KTB_STEP=TAB2S11b node tools/kpi/experiments.mjs --only KTB2 --part results --gate`**: exit 0 in 375.9 s.
4. **`psql` lists no `erp_experiments_kpi`.** The phases `typecheck`, `lint` and `check` exit 0 each. The one full verify exits 0: 1,653 files and 64,532 tests passed, 26 files and 48 tests skipped (the suite's own skips).

Verify: exit 0 in 1407 s

KTB4-tick: 1583.67 ms for the longest of 60 platform ticks, target met (at most 2,000 ms). Tenant tick p95 205.20 ms (at most 1,000), hourly round 1.11 min with two workers (at most 15).

KTB2-results: 0 counted twice, 0 lost in 1,000 histories, 363 kills, target met.

Exit code: 0 for KTB4 tick, 0 for KTB2 results.

Index cost: 529 MB more for 10 million units (3.57 GB instead of 3.05 GB). No slowdown was seen when units are written or asked for. All three `ask` runs had 9,999,800 units, one run before 4313 and two after it:

| | Before | After, run 1 | After, run 2 |
| --- | --- | --- | --- |
| Kept list p95 | 2.06 ms | 1.75 ms | 1.71 ms |
| Fresh list p95 | 17.33 ms | 13.56 ms | 13.22 ms |
| Seed | 92 s | 93 s | 93 s |

The lower times after 4313 are most likely noise between runs, not a gain. The fresh list was above its 10 ms before this step too (25.87 ms in TAB1's record).

Verdict pass: the first pass took 8 ticks (rule: at most 10), which is also the longest; each later pass took 2. At most 330 s between two looks at the same test, counted from the cursor.

Set read: 107 ms for 5,000 tenants in one statement, 11 ms for a page of 500. The whole step `closing` took 173 ms at most (3.0 to 3.7 s before).

## What the reading says

| Ticks | Time | What takes it |
| --- | --- | --- |
| 1 | 1,584 ms | `closing` 137, due units 441, verdicts 853, `upkeep` 74, `mend-index` 55 |
| 2 | 1,513 ms | due units 321, verdicts 1,086, `upkeep` 51, `mend-index` 53 |
| 11, 21, 31, 41, 51 | 1,405 to 1,465 ms | `closing` 129 to 173, due units, verdicts 810 to 916 |

- 26 of 60 ticks left work for a later one. That is meant: they stop at 1.4 s plus the least shares.
- The set was full: 5,000 tenants, 10,000 tenant tests, 200 platform tests, 10,000,000 units. 20,874 units were settled and stand in the totals once; none was left due.
- The least room is in a tick that holds `closing`, slow due units and all the shares together. The longest `due-units` was 924 ms. With `closing` at 173 ms and the shares of 400, 50 and 50 ms such a tick would come to about 1.6 to 1.7 s. It did not occur in the reading.

**Index chosen:** `(test_id, stage, goals_done) include (seen_at, due_at) where counted`. The rule for the first pass holds with it, so the other one was not used. Both were read on the same set, one test each:

| | Chosen | The other one |
| --- | --- | --- |
| Count of the units | 7.5 ms, 340 pages | 11.0 ms, 778 pages |
| Split, old statement | 60 ms | 37 ms |
| Split, new statement | 32 ms | 14 ms |
| Size | 529 MB | 1,212 MB |

**Heap fetches of the count:** 0 right after the seed, 0 after the vacuum (0.5 s), 5,935 after the 60 ticks (499 pages, 8.6 ms). PostgreSQL's own daemon had already vacuumed the table during the seed, in every run I looked at.

## All runs of the measurement

| Run | Longest tick | Tenant p95 | First pass | Why |
| --- | --- | --- | --- | --- |
| 9,999,800 units | 1,593 ms | 155 ms | 8 ticks | first try of the design, to choose the index |
| 9,999,800 units, without the harness's vacuum | 1,574 ms | 157 ms | 7 ticks | the brief asks for it. The line was taken out by hand and put back, so the text of that run still names a vacuum, of 0.0 s |
| 10,000,000 units | 1,584 ms | 205 ms | 8 ticks | the reading, the only recorded run |

Between the first run and the others `walk.ts` changed: a dead database is remembered for the whole pass. One more full-size seed was stopped before its ticks and used for the `explain` figures, then dropped. The run without the vacuum does not show the cost of an unvacuumed table, because the daemon had been there first.

Flaky: none.

Rule 14: nothing generic, so nothing was searched. Used from this repository: `duePass`, `readCursor` and `updateCursor`, `platform_api.tenant_runtime`, TAB1's harness.

Settled details:
- The least share of a step begins with its first question, so that question says no only when the budget is gone. A daily walk reads its first page before that; else a slow page could use up the share and nobody would be visited, tick after tick. A case covers it.
- Which databases did not answer is kept for a whole pass, in the process only. Without it a dead database would cost 5 s in every tick of a daily walk, because such a walk now goes over many ticks.
- A page passes by who has the feature without asking for the time; the time is asked before each visit and each further page.
- The cursor may still be overwritten by an older holder of the lease. That is safe: a stored position always says that everybody up to it was visited in the pass it names. The case for the lease shows it.
- `mend-index` asks for nobody's feature in its page, because it visits everybody.
- Three lines in `docs/DECISIONS.md`.

For later steps:
- TAB2S12: `KTB4-tick` is met and may be used as long as no code changes. The run takes about 4.5 minutes.
- `ktb4TickReading` takes three more members: `looks`, `tests` and `count`. The fields of the record are the same.

For the chain session:
- **For TAB3's own steps:** `packages/server-admin/src/experiments/pace.ts` exports `leftOf(ctx)`, `paced(ctx, leastMs)` and `TICK_MS` (1,400). A step that can wait asks `paced`; one that cannot asks `leftOf(ctx) >= FLEET_STOP_MARGIN_MS`. Pass the `ctx` of the tick itself, never a copy: the time is kept by that object.
- **The time of TAB3's steps counts into the 1.4 s.** What they add before the verdicts, or as least shares, comes on top of the 1.58 s. About 0.4 s is free, so KTB4-tick must be measured again after TAB3.
- No exported name changed. `Walk`, `walkTenants`, `answerOf` and `reportFailure` keep their names, types and meaning.
- **What may still take a tick over 2 s:**
  - Within one tenant, `upkeep` and `mend-index` go on to the budget, as before.
  - `closing` goes on to the budget when many tenants lost the feature at once.
  - A tenant database that does not answer costs 5 s, once per walk, pass and process.
- `purge-units` (unchanged) took 178 ms for one ended test of 49,999 units, measured once. It does not ask for the time of the tick.
- 4313 does not slow the kept list (p95 1.7 ms after, 2.1 ms before). No storage setting is needed: after 60 ticks the count still took 8.6 ms.

Deviations:
- The brief expected 4 to 7 ms for the count and it takes 7.3 to 8.6 ms. The set read is faster than expected: 0.02 ms a tenant instead of 0.1.
- The rest is as the brief says.

Skipped: none.
