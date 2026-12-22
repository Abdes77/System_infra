# TADGS15c review

One problem found and repaired, in a test of the step. The source needed no change.

## Found and changed

1. **Serious: the step's own new test failed under load.** `test/attacks.test.ts`, "in a huge answer the last error counts as much
   as the first", took 3.1 to 4.2 s on an idle machine, against vitest's limit of 5 s. Under `tools/test/under-load.mjs` it passed
   **0 of 4** (6.6 to 8.3 s). So the step took one load-dependent failure out of `pnpm verify` and put a more likely one in.
   The report's 20 of 20 is about the old test only. Nearly all of the time is the test writing and parsing bodies of many megabytes.
   Changed: `MANY` in that test is 10,000 instead of 100,000. Every expectation is as it was. It now takes about 0.4 s, and under the
   same load **10 of 10** (at most 1,092 ms).
   What this gives up: a later bound on the number of errors between 10,000 and 100,000 would no longer be caught by this test. The
   code has no bound, and 10,000 is a hundred errors for each text of the largest keyword request.
   `autobuild/reports/TADGS15c.md`, "New tests", still says 100,000.

## Checked, no change needed

- **Read as success, as `not_applied`, or an entry lost.** I compared the code before the step with the code after it, with a generator
  of my own (seed 99887): 40,000 answers through `parse` of `createKeywords`, `addNegativeKeywords`, `linkCampaignAssets` (alone and
  with a phone number), `sendResults` and `getAccount`, with broken shapes, `null`, `__proto__` and several lists. All equal.
- **Huge answers with the deciding error last.** 14 of 0.7 to 1.05 MiB, up to 349,000 errors: all equal to the old code. The slowest is
  117 ms (`sendResults`, `{}` and then "too new"; 203 ms before). "Already exists" as the last of 349,000: 79 ms (147 ms before).
- **The early exit of `isOnlyLinkThere`.** The deciding error is one of those the function reads and its code is made the same way, so
  "all are already there" cannot hold when it is another one.
- **One violation for all that say nothing.** The callers of `violationsOf` only ask whether one exists and which is first; none counts them.
- **Lists that are no longer copied.** Nothing changes them afterwards.
- **`src/time.ts`.** 125,400 local times in all zones, 1880 to 2050, one reader for each zone: equal to the old code.
- **Outside "Owns".** `src/operation.ts` and `src/time.ts` were changed; both are needed for "Do" 2 and are named under Deviations.
- **The old test.** `LONGEST_MS`, its sizes, its cases and all old expectations are as they were. No frozen contract file changed.
- **Open point of the report.** `sendResults` parses a refused answer twice when no single event is at fault. It is as described: 86 ms
  for 1 MiB (180 ms before). Left as it is.

## Commands

- `pnpm test packages/ads-wire-google`: 35 files, 3020 tests passed. `KAD14 33 of 33 operations (100 %)`.
- `node tools/verify-run.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run again, as the brief says for the reviewer.
