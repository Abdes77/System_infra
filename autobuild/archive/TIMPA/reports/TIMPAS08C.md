STATUS: BLOCKED

The six rules are built and their tests pass. One existing test, which this step may not change, holds the opposite of rule 1 and fails. The full `pnpm verify` was therefore not run: it cannot end with `exit 0` before that test is corrected.

## What blocks

`packages/intake/test/edge.test.ts`, `edge: 20 of them make a plan that keeps its limits` (line 236), gives 20 headers of over 100,000 signs, with `allowNewFields`, and expects one of them in the plan as a new field (line 245) and 19 in `open` (line 246). Rule 1 says that a header of over 10,000 signs is never the source of a new field, so now 0 are in the plan and 20 in `open`. The brief says to leave such a test and report it. With the length check of rule 1 switched off for a moment, all 107 tests of the file pass, so nothing else causes it.

Correction to allow. It keeps the purpose of the test, a plan that long names fill to its limit. I ran it in a temporary copy of the file, since deleted: 107 of 107 passed.

- line 237: `const headers = signs(20).map((name) => name.slice(-10_000));`
- line 244: `// 17 names of 30,000 bytes fit in 524,288, 18 do not.`
- line 245: `toHaveLength(17)` instead of `toHaveLength(1)`
- line 246: `toHaveLength(3)` instead of `toHaveLength(19)`

This step's checks also refuse the correction as they stand: the one on lines removed in existing tests, unless a review report has `Tests corrected:`, and the last one, which lists the files of the package that may change. Both need `packages/intake/test/edge.test.ts`.

## Done when

- `pnpm verify` exits 0: **not met, not run** (see above). Run by themselves, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each exit 0.
- The new test file passes: **met**. With the two header-currency files: `Tests 63 passed (63)`, of which 21 are titled `plan size:` and 42 `header currency:`.
- All of `packages/intake`, `packages/server/test/intake` and `packages/server/test/ai-eval`: **not met**. `pnpm test packages/intake/ packages/server/test/intake/ packages/server/test/ai-eval tools/kpi/test/intake-map.test.ts` gives `Tests 1 failed | 2835 passed (2836)`; the one is named above.
- `node tools/kpi/intake-map.mjs --print --gate` exits 0: **met** (KIMP8 100 %, 30 of 30; KIMP2 has no value without a model key, as before).
- The report has the sections asked for: **met**.

## How it works

- Rule 1: such a column is matched as one without a header and then left out, so it takes no field from another column either.
- Rules 2, 3 and 5: each field is measured once. Then the largest object gives a field until the plan fits. Without fields and still the largest, it goes whole, with the references to it (`reference_unresolved`).
- The names a reference repeats count for the table it refers to. Otherwise 30 ordinary tables would pay for the long name of one they refer to; a test holds this.
- Rule 6: both readers changed alike.
- Beside the tests, a throw-away script made 400 random files (long names, control signs, half surrogates, large maps, references). Every plan passed `planSchema`, `planIssues` and the limit, and no column or table was silent. The 200 files of one table gave the same answer as the old code.

Time: 50 tables of 500 columns with names of 10,000 signs. The cut itself takes about 0.2 s. The whole `proposePlan` takes about 1 s when the names are padded with blanks, which is what the test measures. With names all of letters the whole takes 2.5 s (one word) to 19.6 s (many words). That is the matching of headers in `headers.ts`, outside this step, and the old code took as long.

Tests corrected: both files belong to rule 6.

- `header-currency.test.ts`, the list in `set apart, or the only capitals, it is a code`: `price_try` and `PRICE_TRY` were removed. They are questions in the new test `_ is only a space, so the word beside it is a question`, with `top_price`, `total_all_sites` and `price_all`.
- `ai-map-header-currency.test.ts`: no line held the old rule, so none was changed. Added: a line of headers for both readers, and a test that both take these words as questions.

Exports changed: none.

Outer blanks: no, not built. A header over 10,000 signs could be matched without its outer blanks, but the plan must name the column as the table does, so the long name would be back in it. I tried the length without outer blanks on all tests of the package. The figures of all tables and of the fresh ones were the same, and no existing test changed its result, so nothing existing needs it. The new tests of rule 1 fail with it. The type of the table is still read with the blanks removed, as before.

Figures: before and after the same, no difference.

- rules only, all tables: right 76.4 % (282 of 369), wrong 0 %, type 81.9 % (50 of 61)
- ceiling, all tables: right 99.7 % (368 of 369), wrong 0 %, type 100 % (61 of 61)
- fresh, rules only: right 45.2 % (57 of 126), wrong 0 %, type 61.9 % (13 of 21)
- fresh, rules and stand-in: right 100 % (126 of 126), wrong 0 %, type 100 % (21 of 21)

Test findings: `packages/intake/test/edge.test.ts`, `edge: 20 of them make a plan that keeps its limits`, must change because of rule 1; reason and correction are under "What blocks".

Deviations:

- A too long header that says `Currency` is never the currency column, but the amounts beside it become a question. Treated fully as a column without a name, amounts in euros would have been read as the workspace's kronor without a word.
- The type of a table is still read from such headers. Without it the tables A and B of the case would not be typed, and their `Phone` would be lost.
- A bracket on one side only (`Price (all`) no longer makes a word a code: the brief says brackets round the code.

Existing code: no search; this is the platform's own plan format.

Skipped: none.

For the chain session:

- Allow the correction of `edge.test.ts` above and add that file to the two checks. Then run the full verify; nothing else is known to be open.
- `openOf` in `packages/server/src/intake/ai-map-open.ts` still matches a padded header by its trimmed name. Read from the code, not run: for a padded header that means a reference field it says `reference_unresolved`, while `proposePlan` now says `column_unmatched`. That file was not open to this step.
- The time to match many long headers of many words (19.6 s in the case above) is in `headers.ts` and older than this step.
