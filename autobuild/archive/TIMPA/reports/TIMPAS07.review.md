# Review of TIMPAS07

I read the brief, the five source files, the attack tests and the parts of `packages/intake` they rest on. I then ran about 40 attacks of my own through a stand-in that obeys the file. No critical or high finding. Four medium ones, all repaired. No frozen contract file was changed.

A = `packages/server/src/intake/ai-map-answer.ts`, R = `ai-map-request.ts`, C = `ai-map.ts`. The tests are in `packages/server/test/intake/ai-map-attack.test.ts`. With the builder's source put back, all four new tests fail; with the repairs they pass.

## Findings, repaired

1. **Medium (wrong value).** Finding 5 of the report left a way in: `Amount (SEK)` beside a column `Currency` with `USD` was taken in USD, whether the model named that column or nothing. The header was only compared with a fixed currency. Now a column of currencies is `bad_currency` when the header denies one of its codes (A, `currencyOf`). Test: `attack 8: a column of currencies that the header denies...`.
2. **Medium (wrong value).** The same finding saw only separate capitals and signs: `price_eur`, `price (eur)`, `priceEUR` and `Price (kr)` were still taken in USD or in the workspace's currency. These are read now (A, `headerDenies`). Three small letters count only when set apart by `_` or brackets, or alone, so `all` and `try` in a sentence are no codes. Test: `attack 8: a header names its currency in small letters...`.
3. **Medium (wrong value).** Finding 4 let joined columns pass when the order of day and month was open, "for the headers say which is which". No code compared the headers, and a `Date` beside a `Time` holds both in one cell: `03/04/2024` + `10:00` was taken as `MM/dd/yyyy HH:mm` without a word. Joined columns are `order_unproven` now as single ones are; one day past the 12th proves the order (A, `patternOf`). The cost: a small file with day, month and year apart and no day past the 12th is a question. Test: `attack 8: joined columns whose day and month could be swapped...`.
4. **Medium (a person's work).** Finding 3 did not cover the currency, zone or country a person gave a rules' new field: the field was asked again and could be replaced. The hints now reach the request and the merge, and a value that is neither the hint's nor the cells' counts as a person's (R, `isRulesTransform`; C; A, `rolesOf`). Without the hint it still counts as the rules' own. Test: `attack 4: a currency, zone or country a person gave...`.

`docs/DECISIONS.md` has three new lines; the first replaces half of a line of the builder.

## Tried, and it held

- `dd/MM/yyyy` on years of two digits; `ddMMyyyy` on `20111231`; `yyyy-dd-MM`; serial numbers of a spreadsheet as dates.
- A currency that the marks in the cells deny; telephone numbers as a number (marked with `check: 'signs'`).
- `javascript:` and `data:` cells as a link: no value is read.
- 12 date columns of 100,000 rows: merged in 0.9 s.

## Test findings

- `ai-map-answer.test.ts`, more than 300 taken items: I leave the number. It is not wrong, and lowering it would loosen a test to make room for a repair. TIMPAS08 can mark an address, link, user or phone that reads no cell in `taken`, as `check: 'signs'` does, instead of refusing it: the count then stays.

## Open

For TIMPAS08:
- The list under `Left for TIMPAS08:` in the report stands. I confirmed its first line: words taken as an e-mail address, link or phone number carry no mark.
- Low: the look for doubtful references still grows with the file (references times cells). It is within its reserve for the file of the test, not for every size.

For TIMPS1:
- A person's change from a currency column to the usual currency, or to a hint's value, cannot be told from the rules' own work.
- For cells whose yes and no the rules do not know, the model's pairs may be turned round (`nej` as true). Only the plan shows it.

For TIMPK, seen by running the package, not repaired since it is frozen here:
- Medium (wrong value): the rules ignore the currency in a header. `Price EUR` and `price_eur` become the workspace's SEK without a question when the cells carry no mark. The model is not asked about such a column, so nothing here catches it. By reading, a `Currency` column overrules the header in the same way.

## Checks

- `pnpm test packages/server/test/intake/ packages/server/test/ai-eval`: exit 0 (634 tests).
- `ai-map-attack.test.ts`: 45 tests pass, each attack at least twice.
- `node tools/kpi/intake-map.mjs --print --gate`: exit 0, KIMP8 100 % (30 of 30), KIMP2 no value (not live).
- `node tools/verify.mjs --only typecheck`, `lint` and `check`: exit 0 each. The step's other checks: exit 0.
- The full `pnpm verify` was not run, as the brief says; the builder's log is of before these repairs.
- To prove the new tests I put the builder's three source files back for one run and then restored mine.
- Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row. The builder's `git checkout` of a test file, which its report names, left no difference.
