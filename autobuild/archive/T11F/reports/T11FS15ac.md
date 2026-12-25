STATUS: DONE

KL5 verdict: missed, 6 of 8 runs in a row met it; longest saves 882 and 735 ms in the two misses.

The archive copy was a real load and is repaired (half a processor before, a quarter now). What is left is outside the
product paths of this step: the API's one thread is nearly full at the load's 60 requests a second, and the start of
`pnpm db:parts` takes processor time from it for a second. A miss is still expected about once in four runs here.

## The eight readings (final code, unpatched tree, one after another, none left out)

| Run | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|
| Longest save in the drop (ms) | **882** | 475 | 297 | 352 | 185 | **735** | 159 | 198 |
| Failed requests | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Copy (s) / ticks | 45 / 3 | 43 / 3 | 40 / 3 | 41 / 3 | 37 / 3 | 50 / 4 | 41 / 3 | 46 / 4 |
| `db:parts` (ms) | 1143 | 957 | 901 | 935 | 1049 | 1312 | 913 | 972 |

Every run: 5,110 to 5,116 requests, 1,000 tenants, 25,500 rows, 1,000 files, `mismatched` 0, month dropped.
They are in `docs/KPI_LOG.md`; `autobuild/kpi.json` holds the worst one with all eight in its detail.

## The cause

Measured in worktrees in the scratch folder, with a sampler (processor per process and `pg_stat_activity` every
200 ms), an event-loop probe in the API and the worker, and every request's time. All removed.

**1. The merge did not make it slower.** The same rehearsal with the probe:

| Code | Longest saves (ms) | Met | API processor per answer, copy and drop over |
|---|---|---|---|
| 20cb8bd3f, 5 runs | 15139, 16378, 9411, 101, 538 | 1 of 5 | 13.7 to 17.6 ms |
| HEAD, 10 runs | 3081, 8993, 385, 184, 187, 736, 701, 248, 655, 2476 | 4 of 10 | 11.4 to 14.2 ms |
| HEAD with the repair, 5 runs | 776, 611, 695, 313, 561 | 1 of 5 | 12.2 to 14.2 ms |

Old and new ran in turn (runs 1 to 5 of each), then HEAD and the repair (HEAD 6 to 10). One more repaired run, slowed
by a CPU profiler in the API, read 531 ms. The machine's speed changes within minutes (a fixed piece of work took 106
to 234 ms), so the longest saves of two sets are not comparable by themselves. **These five pairs do not show that the
repair makes KL5 pass more often**; the 6 of 8 above came at another time.

**2. The API is the bottleneck.** Its one thread was busy 67 to 91 % of the time after the copy and the drop, with only
the load and the worker running. In four of the 20 runs of the table it was 100 % busy there: 60 requests a second were
then too many with no archive work at all, and saves took 6 to 18 s.

**3. Who uses the machine** (percent of one processor, of 400; HEAD during the copy): PostgreSQL for the API and the
worker 84 to 108, API 73 to 88, worker 26 to 32, queue 19 to 26, **the copy (tick and its PostgreSQL session) 47 to
60**, load and proxy about 10. The disk was busy 9 to 14 %, waiting for it took under 2 %.

**4. What a slow save waits for: the API.** 75 to 89 % of the samples of the API's and worker's sessions were
`ClientRead` (PostgreSQL waits for the next statement); row locks were 0.1 % during the copy and at most 1.1 % in the
drop.

**5. The drop's window is the start of a command.** In it the API answers less, at worst about half as much, while its thread
stays full; `db:parts` takes about 60 % of a processor, the audit reads and the tick's process about 50 %. Control runs
under the same load, longest save per window:

| In the window | Longest saves (ms) |
|---|---|
| nothing (6) | 37 to 92 |
| `pnpm exec true` (6) | 40 to 93 |
| `pnpm db:parts`, nothing to drop (6) | 78 to 208 |
| audit reads only (18) | 49 to 258 |
| both, nothing to drop (24) | 73 to **573** |
| both, the real drop (2) | 158, 433 |

So a window without any drop also goes over 500 ms (3 of 24), and the real drop is not slower than an empty one.
The command costs about 0.6 processor seconds, half of it `pnpm`. Starting it without `tsx`'s second process, or with
`nice 19`, gave no clear gain, so it stays as it was.

## The repair

`archive.ts` and `retained.ts`:
- a tenant's first page also answers whether it has rows, and a short page is the last: one read transaction for a
  small tenant, not three;
- one write to the run per file, not three: a finished file's rows join `expected` with the next write;
- a file is registered in one statement, not two;
- after each tenant and page the copy rests as long as that took, at most 1 s, never past its slice.

Effect: the copy uses 23 to 30 % of a processor instead of 47 to 60; 1,000 tenants take 3 or 4 ticks (2 to 4 before).

Resume: a stop between a finished file and its count finds the file from the saved cursor, registers it again and
counts it once. The save before an older file is removed stays, but only when there is such a file.

## Done when

- **Eight runs in a row after the last code change**: yes, above.
- **One verdict line**: above.
- **`pnpm verify` exits 0**: `verify: ok in 1637.2 s`, 57,818 passed, 0 failed, 48 skipped, first run. Started in the
  foreground; the tool moved it to the background at 600 s and I waited.
- **Slow tests**: `ERP_SLOW_TESTS=1 pnpm test packages/db/test/lifecycle packages/server-admin/test/lifecycle`:
  20 files, 173 tests passed.
- **`docs/DECISIONS.md`**: the line `- T11FS15ac: ...` has cause, repair and verdict.
- **Test in `pnpm verify`**: four new cases in `archive.test.ts`, on a clock of the test: the rest after a tenant, the
  rest between pages and at the slice's end, one read and one write per file, the stop before the count. All four fail
  on the old code. A fifth, older case (the expiry) failed there too, because the stopped case left its file missing.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0. No worktree, probe or test process is left.

## Findings (another package, not repaired)

An API request costs 11 to 14 ms of processor, so one API process holds about 60 to 90 requests a second here. A CPU
profile of the API under this load: 29 % of its busy time has the PostgreSQL driver in the stack (18 % is writing to
sockets: many small statements per request), 26 % has `better-auth` (the session is looked up on every request), 7 %
is garbage collection. The shares overlap. Fewer statements per request or a short-lived session cache would do more
for KL5 than anything in the lifecycle code. A session cache touches sign-in and needs its own review.

Deviations:
- `autobuild/kpi.json` was written by a small script from the rehearsal's own result lines, with the worst reading as
  the value; `pnpm kpi:lifecycle` was not run.
- The existing cases of `archive.test.ts` now pass a rest that does not wait; no assertion of theirs changed.

Skipped: none.
