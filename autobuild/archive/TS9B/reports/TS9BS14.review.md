# TS9BS14: review

Six problems found, all in `tools/kpi/totals.mjs` and `tools/kpi/totals-run.ts`, all repaired. None of them touched the reading the
step took (TS9B-KT2) or the acceptance list.

## Found and changed

1. **A missed lag could be recorded as met (medium).** `lagReading` rounded the p95 to a tenth of a second before comparing it:
   30.04 s became 30 s and passed. It now keeps milliseconds. Test: "the lag is the worst p95 of its parts ...".
2. **The clean-up could leave copies of record values for good (medium).** The migrator's deletion did not take the lock of the stored
   totals. After a killed call its worker can still be in a batch; what that batch commits after the deletion belongs to no rollup, and
   neither `--clean` nor `ts9b-checks.mjs perf-clean` (which counts rollups only) would have seen it. Every owner change now takes
   `lockTotals` first, and `--clean` removes the tenant's members and rows whether or not a rollup owns them, then always vacuums.
   Test: the small run holds the lock, sees the clean-up wait, and leaves an orphan member that must be gone.
3. **The last log row could contradict the entry (low).** When a call could not measure (say the server was down) after a reading had been
   taken, the next call restored the entry from the stage file but wrote no row, so the last row still said "not measured". It now writes
   the row again when the last one says something else. Test: "a call that cannot measure in between ...".
4. **A finished part was reported as not measured (low)** when another part of the same call failed or was stopped, although its
   stages were complete. Same test.
5. **Lag and daily check named the size from the marker, not from what was there (low).** `records` is now the member count of the
   rollups, as for the builds and answers. The small run checks it for the lag; no test covers it for the daily check.
6. **A rebuild was counted even when none was started (low).** Now counted only when a new rollup was inserted. No test of its own.

The tests for 1 to 4 were run against the step's code as well: three tests failed there and pass now.

## Rehearsal at full size (not readings)

The builder rehearsed with 500,000 records, and TS9BS15 may not change the tool, so I seeded `erp_perf` with the real data set and
started the harness's parts directly. Nothing of this was written to `autobuild/kpi.json` or `docs/KPI_LOG.md`; the database was
dropped afterwards. No part was refused:

| part | result at 2,000,000 records |
| --- | --- |
| `build.A`, `B`, `C` | 311.1 s, 323.9 s, 434.6 s |
| `answers` | p95 17.0, 10.4 and 41.6 ms; each equal to the live answer |
| `check` | 29.7 s; longest slice A 0.02 s, B 0.33 s, C 0.09 s, **D 3.1 s** (a finding from 4 s on) |
| `lag.rebuild` | p95 9.0 s |
| `lag.burst` | p95 15.2 s after the burst, 16.2 s for its 10,000 saves (44.8 s long) |
| `clean` | 5 rollups removed; `perf-clean` ok; no member, row or override left |

`together` and `lag.steady` were not run at full size. The parts were started one by one, so the whole command (stage file, stops,
clean-up at the end) has not been run at full size either. Seeding and splitting took about nine minutes and 9 GB.

## Commands run after the changes

- `pnpm test tools/kpi/test tools/accept`: 26 files, 393 tests passed.
- `TS9B_STEP=TS9BS14 pnpm kpi:totals --exactness --gate`: target met, 0 differences in 5,243 comparisons. This added a second TS9B-KT2 row
  to `docs/KPI_LOG.md`. `ts9b-checks.mjs readings TS9BS14 TS9B-KT2`, `room` and `report TS9BS14`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok. `typecheck` does not cover `tools/kpi`, so I also ran `tsc`
  once on the harness and its test: no error in either.
- Not run again: `pnpm accept:run` (nothing it measures changed; its records are the step's) and the full `pnpm verify` (no product
  code changed, as the track's rules for reviewers say).

## Checked, nothing to change

- The brief's targets, samples and refusals, the worker's options, and that every timed call must come from stored totals.
- `tools/accept/suites.json`: only the eight limits of the step differ, each at least 1.5 times its fresh time; no `minPassed` or total changed.
- No secret or record value in what the tool writes to files; nothing copied from elsewhere, so `THIRD_PARTY.md` needs no row.
- No frozen contract file was changed.
