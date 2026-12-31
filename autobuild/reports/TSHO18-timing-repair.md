# TSHO18 repair: the timing tests of the market package

## Cause

- Growth was a ratio of two CPU times, each read in a block of its own, so a busy stretch could hit one
  size only. "Members of no name" is really near its limit of 20: 12 to 16 times on a free machine. The
  engine's own listing of an object's names takes about 33 times as long for 4,500 names as for 450.
- The 5 ms of a hostile value were read by the clock, which counts the pauses of a busy machine.
- "4 times the pairs" made 2.7 million calls in one test, near the 5 s that one test may take. The block
  of 1,000 values was not seen to go over 5 s here; it was made smaller all the same.

## Change

- `packages/market/test/measure.ts` (new): the clock may say yes, else the least CPU time of up to 30
  readings (15 in `speed.test.ts`) of 2 ms or more decides. Growth of CPU time is read small and large in
  turns, at least 5 rounds (2 for the pairs), at most 40, and no longer than 1 s of CPU time over the limit.
- Each growth case is also a case that counts the work with the counter the repository already had
  (`tools/test/work.ts`: own code, expressions, built-ins, memory). It does not count the code of zod and
  takes `normalize` for linear; both are left to the CPU time.
- In `speed.test.ts` the count runs on 1,000 and 8,000 characters and on 2,500 and 10,000 pairs, because
  counting is slow; the CPU time is read at the old sizes.
- Blocks of 250 values. What `fast-check` makes and the names of large objects are made once and shared.
  A block stops after three values that are too slow.
- `packages/market/src/parse.ts`: a symbol is not looked up among the names of the documents.
- Limits (5 ms, 20 times, 8 times, 200 ms, 5 s), cases and the 20,000 values for each parser are as before.
  A SHA-256 over all 80,000 answers is the same with the old test and code and with the new ones.

## Proof 1: under load (4 CPUs, both files at once)

| Files | Busy loops | Green | Seconds a run |
| --- | --- | --- | --- |
| old | 2 | 10 of 10 | 40 to 43 |
| new | 2 | 10 of 10 | 40 to 43 |
| old | 6 | 3 of 3 | 77 to 82 |
| new | 6 | 3 of 3 | 85 to 95 |

**The red of the old files was not reproduced on this machine**, so these runs show that the new files hold,
not that they hold where the old ones fail. After them one thing changed: the two calls before a count moved
from the helper to its callers, and the count of the pairs has none (two more runs beside two busy loops: green, 43 and 44 s).

## Proof 2: faults put into `src`, one at a time, then taken out

| Fault | Result | Seen by |
| --- | --- | --- |
| a loop over the entries before, copy of a list | red | count (77 times), CPU time, blocks |
| the same, copy of an object | red | count (84 times), CPU time, blocks |
| no limit on marks in a row | red, 3 cases | blocks (7.4 ms); the old file has the same 3 values |
| `normalize` before the limits | red | CPU time only (99 times) |
| about 6 ms more for a text as input | red | blocks (6.2 ms) |
| `matches` that loops over a tenth of the calls before | red, 3 cases | 200 ms, count (13.9 times), the 5 s of a test |
| `textIssues` with a square loop | red | count (up to 66 times), CPU time |
| `textIssues` with a built-in search for each character | red | the warm-up ran out of time, so no case was reached |

- The first five ran on the growth cases and the first 1,000 values of each parser. There the missing limit on
  marks stayed green; the row above is the whole file.
- `matches` that loops over a thousandth of the calls before stayed green: it is too little work to show
  within these limits. That run led to the change named under proof 1.

## Proof 3: checks

| Command | Exit | Seconds |
| --- | --- | --- |
| `pnpm test packages/market` (17 files, 1,250 tests) | 0 | 41 |
| `node tools/verify.mjs --only typecheck` | 0 | 98 |
| `node tools/verify.mjs --only lint` | 0 | 21 |
| `node tools/verify.mjs --only check` | 0 | 134 |

The whole `pnpm verify` was not run. Both files on the free machine: old 36.4 and
38.6 s, new 34.7 and 37.5 s.
