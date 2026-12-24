STATUS: DONE

All three targets of the track are met on 2,000,000 records, so nothing was tuned and no product code changed. K3 missed its target once,
right after the seed, and met it at the end. One slow case that no target covers is reported below (`checkMembers` without statistics).

## Done when

1. `node autobuild/steps/ts9b-checks.mjs readings TS9BS15 TS9B-KT1 TS9B-KT3 TS9B-KT4 K3`: `ts9b-checks readings TS9BS15: ok`, all four "met".
2. `node autobuild/steps/ts9b-checks.mjs perf-clean`: `ok`. `erp_perf` holds no rollup and no member; its index is ready.
3. `docs/acceptance/k3-vs-base.json` has the comparison: "not worse".
4. After tuning only (`cases s03` to `s08`): does not apply, nothing was tuned.
5. The lines are below.

Verify: exit 0

That was the second full run (1,667 s, 58,932 tests passed, 48 skipped). The first was red in one test, `totals-sync.test.ts`
"sync-end-to-end" (known: TS9B-14-2, now also TS9B-15-1). The file passes alone (11 of 11). No test was changed.

TS9B-KT1: met. Worst p95 39.58 ms, target 150 ms. 200 calls each: count by month 18.74 ms, sum by status 9.01 ms, own records by month 39.58 ms.

TS9B-KT3: met. Worst p95 16.104 s, target 30 s. 300 saves, one a second: 14.997 s. 100 saves while a rollup was built anew: 8.973 s.
100 saves after a burst of 10,000: 15.2 s. The burst itself (38.8 s long): 16.104 s.

TS9B-KT4: met. Slowest build 429.9 s, target 1,200 s. One after the other: A 327.6 s, B 300.7 s, C 429.9 s. All three at once
(no target): 971.6 s until the last was live.

Daily check: 26.1 s for four rollups, 374 slices, no `finding:` line. The longest slice is 2.7 s, on rollup D (one key for every record),
which is 68 % of the 4 s limit. The review of TS9BS14 saw 3.1 s and the notes of TS9BS08 3.9 s, so a slower machine can pass 4 s.

K3: met at the end: list p95 36.6 ms, grouped total 599.2 ms (targets 300 and 1,000 ms), after the clean-up, with `--gate`.
- The first run, straight after the seed, missed: total 1,064.2 ms, list p95 63.9 ms. Its row stays in `docs/KPI_LOG.md`.
- The product code was the same in both runs. The code before the track was as slow in that hour (up to 1,053.4 ms), so the track did not
  cause the miss. What slowed the machine or the database then was not found out.

K3 against the start: not worse than `4a9c1452` (the parent of the first TS9BS01 commit), 3 rounds each, before any rollup existed.
- Median total 903.1 ms against 993.9 ms; median list p95 60.9 ms against 62.5 ms.
- Runs of one tree differ by up to 214 ms, so the ratio of 0.909 does not show that the track made anything faster.

Disk: 14.2 GB in use before, 23.1 GB after seeding and splitting (about 9 GB, not the 15 GB estimated). The highest figure seen was
24.7 GB, while three rollups were being built; I looked every few minutes, so a short peak can be missing. `erp_perf` was 9.4 GB
after the complete run. Rollup B takes 0.6 GB, the same with a second measured field 0.8 GB; A and C were not measured alone. 46 GB are free.

## What the tool does not cover, timed with a throw-away script

The script lies outside the repository and used the product's functions on `erp_perf`; these are not KPI readings. Autovacuum was switched off
for the members and rows tables, so that the statistics still said "0 members" for 2,000,000, and was switched on again afterwards.

| what | not analyzed | analyzed |
| --- | --- | --- |
| `syncBatch` with `applyRecords`, 1,000 changes (5 batches) | median 139 ms, max 155 ms | median 145 ms, max 180 ms |
| `checkMembers`, 2,000 records (10 calls) | **median 6.2 s, max 9.8 s** | median 26 ms, max 29 ms |
| first slice of `checkRows` | 243 ms | 288 ms |
| batch of a build (2,001) | median 116 ms, max 216 ms | not measured |

- **`checkMembers` is slow on a rollup without statistics.** It is the case TS9BS04's review asked about. `applyRecords` was protected from
  such a plan (`forLookups` in `maintain.ts`) and `checkMembers` was not; I take that to be the cause but did not look at its plan. Its answer
  was right. Normally autovacuum analyzes the table soon after a build: the measured daily check had no such slice. If it is late or off, one
  call takes longer than the 4 s of a finding, but stayed under the worker's 30 s.
- I did not change it: no target is missed, and the brief allows tuning only on a miss. A repair in `sync.ts` makes these readings older
  than the code, so whoever makes it has to measure again.
- **An unneeded rollup that stays 7 days** (TS9BS09, line 40), taken from one extra rollup with one more measured field: 302 s to build, 0.8 GB,
  0.83 s of upkeep for 5,000 changed records (0.71 s for the narrower one beside it), about 2 ms per look when idle. The second rollup did
  not slow the first. Many such rollups at once were not measured.

Reused: nothing was written for the product. `kpi:k3`, `k3-ready.mjs`, `k3-compare.mjs` and `kpi:totals` as they are. The throw-away script used
`rollupDefs`, `readMarker`, `schemaOf`, `usePerfEnv`, `insertRollup`, `buildBatch`, `syncBatch`, `checkMembers`, `checkRows`. No package search (rule 14): nothing generic was built.

Deviations:
- **Order:** the closing K3 ran before the throw-away script, not after it, so that the script's 15,000 title saves could not touch the
  reading. `pnpm kpi:totals --clean` ran again after the script, and then the two checks above.
- **`docs/acceptance/suites.json`** is unchanged: no suite was run through `accept:run`, and no step of the brief asks for it.
- **`autobuild/FINDINGS.md`** got one line (TS9B-15-1), as the common file asks; `docs/DECISIONS.md` got two lines.
- `pnpm kpi:k3` also wrote its own row KS2 (split in 5.0 min, target met).
- `erp_perf` was left in place, clean, for later steps.

Skipped: none. The hosted database is TS9BS19.
