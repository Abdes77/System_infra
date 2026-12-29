# TIMPKS08 review

Three problems found and repaired; `src/apply.ts` itself needed no change.

1. **Medium, cost (A8).** `applyBoolean` in `src/transforms.ts` trimmed and lowered both word lists again for every
   cell (the step's report had left this for TIMPKS10). Only the plan's 512 KiB limits these lists. With 60,000 words
   (a plan `planSchema` accepts) a row took 1.1 ms, so about 5 minutes for 250,000 rows. The lists are now prepared once
   per transform in a `WeakMap`, like the date readers and option maps: 0.07 ms a row over the first 200, the
   preparation included. The answers follow the same rule. New test: `A8: the words of a boolean are prepared once`.
   One `docs/DECISIONS.md` line. TIMPKS10 no longer has to do this.
2. **Medium, honest tests.** Nothing proved that `isAppliedRow` refuses anything, so "0 bad shapes" could have come from
   a check that accepts everything. New test: `the shape check refuses what is no answer of applyPlan`. Reading the
   function for it showed two faults, both repaired in `test/generate.ts`: it threw a `RangeError` for an instant such
   as `2024-13-01T00:00:00.000Z` instead of answering false, and it took the list `['SEK']` as a currency code.
3. **Low, honest tests.** `A7: columns and countries the plan never heard of ...` passes odd defaults to an object without
   a phone field and with only blank sources, so the defaults were never used. That test is unchanged; a new one,
   `A7: an unknown default country or currency is an issue of the cells it is asked for`, reaches them. The code was
   already right.

## Checked without a finding

- A1 to A6 against `apply.ts`; the hand-written expected rows of the three `good:` tests against `goodPlan()`.
- The repair of `findOption` for the key `__proto__`: correct, and it returns copies.
- A7: 75,000 further generated rows over 150 seeds of my own: no exception, no bad shape, lowest share read 0.645.
  Fifteen transforms covering all kinds but `reference`, each with fourteen very long texts joined from 20 columns
  (about 2 million characters for most): no throw, none over 300 ms.
- Scope, `docs/DECISIONS.md` lines, no copied file, no new dependency. No frozen contract file changed.

## Commands run after the changes

- `node tools/verify.mjs --only typecheck`, `lint` and `check`: each `verify: ok`.
- `pnpm test packages/intake/`: 17 files, 1,777 tests passed.
- The step's other checks from the plan all returned 0 (`apply.test.ts` 58 tests, `generated-rows.test.ts` 12 tests,
  the gate's 1,000 rows, the browser bundle, the file list, the two report lines).
- The full `pnpm verify` was not run, as the brief tells the reviewer. The `Verify: exit 0` in the step's report is from
  before these changes; TIMPKS10 runs it on them.
