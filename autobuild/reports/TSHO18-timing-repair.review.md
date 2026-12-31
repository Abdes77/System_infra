# TSHO18 timing repair: independent reading

Verdict: the direction is right; two things were wrong and are repaired.

## Found and repaired

1. **The new files could still go red on a busy machine.** With 13 busy loops on 4 CPUs (5 of them filling
   memory) the count of "digits and spaces" in `speed.test.ts` took 7.2 s, over the 5 s of a test (1.2 s on a
   free machine). The counts of that file now use `countLarge` of the same counter: same sizes, same limits,
   304 ms at most on a free machine. The memory is sampled there, true to a few hundredths, against a limit
   of 20 where the work grows about 8 times.
2. **"Members of no name" is not really 12 to 16 times.** One small input called again and again looks cheaper
   than it is. `cpuGrowth` now reads as many small inputs, each made by itself, as the large one is larger: the
   case reads 8 to 10 times, on a free machine and under load. The small ones are read before and after the
   large one, so the pairs need one round in place of two (a third less work in a test near its 5 s).

## Judged

- Nothing is proven less: the CPU time judges every case at the old sizes against the old limits; the smaller
  count of `speed.test.ts` comes on top of it. "Until within the limit" takes the least reading of each size;
  square work is 100, 64 or 16 times against 20, 20 and 8, and stayed red in the faults below.
- The first reading by the clock passes only a call that took 5 ms or less with all pauses in it.
- `parse.ts`: 24,000 documents of a generator of my own (symbols and names around the bounds, before and after the
  document's members) give the same answers with the old and the new code.

## Loads (4 CPUs, both files at once)

| Files | Loops (plain + filling memory) | Result | Longest growth or count test |
| --- | --- | --- | --- |
| old | 8 + 5 | red: "4 times the pairs" over 5 s | 8.1 s |
| as handed in | 8 + 5 | red: count of "digits and spaces" over 5 s | 7.2 s |
| repaired | 6 + 8, for a part of it other test runs beside | green, 535 of 535 | 2.8 s |
| repaired, `speed.test.ts` alone | 10 + 4 | green, 80 of 80 | 2.7 s |

The growth of 20.143 and the red block of 1,000 values were not reproduced. Highest growth in the
repaired run: 15.0 ("a list"). Each load was run once.

## Faults of my own, taken out again

- `parse.ts` lists the names of an object again at every 32nd name: 20 cases red, by CPU time (about 200 times) and by
  the count.
- `text.ts` normalizes the text so far at every 200th character: 9 cases red, by CPU time and by the count.

## Open

- "A list" really costs 13 to 15 times for ten times the entries; the cause was not looked for.
- The 5 ms are met under load by one of up to 30 readings; about 3,700 of 80,000 values needed them there.

## Checks

`pnpm test packages/market` (17 files, 1,250 tests), `verify --only typecheck`, `--only lint` and `--only check`: exit 0.
The whole `pnpm verify` was not run.
