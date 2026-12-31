STATUS: DONE

TADYS02: expected results of the ledger, before the ledger.

Verify: exit 0 in 1321 s

## Done when

1. **`ledger.selftest.test.ts` passes with both describes, one case per variant.**
   `node autobuild/steps/verify-proof.mjs tests TADYS02 'ledger expectations: reference|ledger expectations: wrong variants' packages/server/test/advertising/funds/ledger.selftest.test.ts`: exit 0, `Tests 138 passed (138)`: 109 in `reference` (94 cases, 14 properties, the counts), 29 in `wrong variants` (28 variants and one more, item 2).
2. **At least 40 cases and 9 properties, both counts asserted; under 8 s with 200 runs, no case over 2 s.** 94 cases and 14 properties (rules 1 to 7 of Q41.503, the five sentences of Q41.505, the repeated key of Q41.504, no figure is -0). The test file takes 1.9 s with 200 runs, 6.1 s with vitest's global setup; the slowest case takes 0.1 s. The one more test under `wrong variants` asserts that every property is broken by at least one variant and that each failure names the seed.
3. **`pins.mjs`: one line besides the comment.** `git diff --numstat tools/checks/pins.mjs`: `2 0`. `node tools/checks/licences.mjs`: `licences ok: 810 packages`; `node tools/checks/pins.mjs`: `pins ok: 94 catalog entries, 38 manifests`.
4. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each. The checks of the repository do not type-check test files, so I ran `tsc` on the new ones with the options of `packages/server`: no error.
5. **Full run**: `exit 0 in 1321 s`, the first and only one, no source file changed after it.
   `node autobuild/steps/verify-proof.mjs check TADYS02 packages/server/test/advertising/funds/ledger.selftest.test.ts`: ok.

## For TADYS03 and the reviewer

- `ledgerCases(api)` and `ledgerProperties(api, runs)` return `{ name, run() }`, and `run()` is synchronous and throws. `fc.assert` of `fast-check` 5 answers a promise; a promise nobody awaits would let every property pass, so the result is read from a plugin (`runNow` in `ledger.properties.ts`), which throws when the property did not finish.
- A property also fails when its histories met its rule too seldom (fewer than one moment in five runs). The reference passes with 5, 10, 20, 50, 100, 200, 300, 500, 1,000 and 3,000 runs.
- The rows before each case are booked one by one first and must come out as written, so every case is a whole history.
- `book`, `settle`, `spendStateOf`, `histories` and `play` are exported for `book.test.ts`. The generated charge ids are `c0`, `c1`, not UUIDs; a database test has to map them, since `ads_funds.charge_id` is `uuid`.
- What the contract left open and the cases now fix is in docs/DECISIONS.md: which entries are `bad_entry` (wrong signs, a refund or dispute without a charge, a day's total below 0, sums above the safe integers), a known key answers [] before anything else is checked, no figure is -0, the `absorbed` row has no note.
- Not fixed, because the contract does not say: an entry of only zeros other than a first day, `taken` for a `received` entry, an `absorbed` entry given to `planBooking` from outside, and which code wins when two apply.

## Deviations:

- Size: the test files have 1,958 lines, above the "about 770" of the spec's step limits; 948 are the cases, one amount or row per line as Biome formats them. Nothing was split off, since the brief fixes the files.
- `ledger.reference.ts` has 117 lines (at most 120).

## Rule 14:

Property testing: `fast-check` 5.0.1 (MIT, development only), settled by the brief; nothing else was searched, since the ledger rules are specific to the product (contract section 1). No file copied, no row in `THIRD_PARTY.md`.

## Skipped:

None; the step has no live check. No screen was left out.
