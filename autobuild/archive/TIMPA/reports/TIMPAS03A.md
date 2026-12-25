STATUS: DONE

`mapAnswerSchema`, `readMapAnswer` and `mergeProposal` are in `packages/server/src/intake/ai-map-answer.ts`, with 74 tests in `packages/server/test/intake/ai-map-answer.test.ts`. The failing test of TIMPAS02 is repaired.

Verify: exit 0

## Done when

1. `pnpm verify` exits 0: `.tmp/timpas03a-verify.log` ends `verify: pnpm test ok in 1711.5 s`, `verify: ok in 1711.7 s`, `exit 0`. Run once, on the final code; only this report was written after it.
2. `pnpm test packages/server/test/intake/`: `Test Files 4 passed (4)`, `Tests 123 passed (123)`. In `ai-map-request.test.ts` the column of the helper `file` is `column_1` and the comment above it is corrected; no assertion was touched (`git diff` shows these lines only).
3. At least 60 tests: the step's own check prints `74 tests passed`. By title: `schema:` 6, `take:` 23, `drop:` 34, `text:` 4, `limits:` 7.
4. `drop:` each of the 29 codes stands in at least one assertion, every case the brief lists included. Most go through one helper that puts a good item beside the bad one and holds plan, `open`, `taken` and `dropped` against the result of the good item alone. Two codes are of pairs, not of items (see `Codes:`).
5. `take:` every case the brief lists. `check: 'signs'` also on the open tables `en-08` and `mx-10`, with the request `buildMapRequest` makes. One test applies the merged plan to a row.
6. `text:` 500 seeded answers whose every free string is a marker: no marker in the result, nothing taken. As all of those fall at the table's name, another 500 mix names of ours with markers (at least 300 columns are taken in all): no marker either. Every merge in the tests but one runs on frozen input (tables, targets, plan, open, answer, hints), and its plan is held against `planSchema` and `planIssues`; the exception, the old error elsewhere, compares the number of errors, as fields move up there.
7. `limits:` 200 fields, 50 objects, 2,000 entries, the byte limit, 10,000 items (10 ms for the whole test), 50,000 different cells with signs (183 ms for the whole test), an empty answer.
8. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `ok` when run alone, and again as parts of the full verify.

Codes:

| Code | Meaning |
|---|---|
| `too_many` | comes after as many items as columns were asked; not read, no names |
| `unknown_table` | the file has no such table |
| `unknown_column` | the table has no such column, or the item names none; also a currency column that is not there |
| `not_asked` | the table or column is in the file, this request did not ask about it |
| `settled` | the rules, a person or an earlier answer decided on the column |
| `no_type` | the table has no object in the plan, or one whose type the caller does not offer |
| `reused_column` | an earlier item of this answer has the column |
| `half_name` | one part of a full name without the other |
| `one_column` | several columns for something that is read from one |
| `unknown_field` | no such field in the type, whether it is nonsense or hidden |
| `read_only` | the field is not writable |
| `target_filled` | another column fills the field or the owner |
| `owner_not_email` | the owner's column is not of kind `email` |
| `new_field_not_allowed` | new fields are not allowed |
| `new_field_stands` | the rules' new field is there and the item changes nothing of it |
| `no_header` | a new field cannot be named after a column without a header |
| `wrong_transform` | the transform does not fill a field of that type |
| `bad_format` | a pattern, sign, separator or joiner that is not allowed, or a pattern the cells rule out |
| `bad_currency` | no ISO code, a currency column with other cells, or a currency the cells contradict |
| `missing_part` | neither answer, profile nor hints say what is needed: pattern, zone, country, currency, words, reference, the new field's type |
| `no_rows` | the column has data and its rows are not here |
| `signs_unproven` | the cells contradict the signs, or prove none and the model did not name what it saw |
| `short_year` | a birthday with a year of two digits |
| `value_not_shown` | a pair of a choice names a value this request did not show, or one two cut cells share; the pair is passed over, **the item stands** |
| `unknown_option` | a pair names no option of the field; the pair is passed over, **the item stands** |
| `bad_reference` | no such table with an object of the field's type, or no column there that has every value once |
| `reference_cycle` | the reference would close a cycle |
| `too_large` | over 200 fields, 2,000 values, 200 characters a value, or the plan's bytes |
| `invalid_plan` | any other error the plan did not have before |

For TIMPK:

The package does not export these, so they are written again in `ai-map-answer.ts` (section "rules of `@erp/intake` that the package does not export", and beside their use):

- plan.ts: `FILLS` (which transform fills which type), `THOUSANDS`, the `LIMITS` of a map and a label, `valueKey`. `planIssues` and `planSchema` still have the last word.
- propose.ts: `keyFromLabel`, `newKey`, `cut`, the entry rules of `choiceMap`, `hasShortYear`, `lackCountry`, `currencyOf` with `tableCurrency` (O3), `waysTo` and `leadsTo` (O7).
- headers.ts: `isPlaceholder`, `conceptsOf` (for two concepts only).
- `readDecimal`, `splitMark` and `currenciesOf` were not written again: signs and marks are asked of `applyPlan`.

Something seen there, not changed: a choice map has one entry for all spellings that are equal in lower case. When two entries share their form for `findOption` (`Won` as an option, `Won!` as a new one), a cell `WON` equals no key exactly and its form means two options, so `other` decides and a new option `WON` appears.

Deviations:

- A date taken for a `column_unmatched` column without a pattern in the answer, when the cells allow several, leaves `date_order` in `open` instead of nothing. The brief says the returned `open` is the old one without what was settled; the field is settled, the order is not, and `askableColumns` then asks exactly that.
- A pattern of the answer must order day, month and year as some reading of the profile does, else `bad_format`. A currency that the cells' marks or a coded currency column contradict is `bad_currency`. Neither check is in the brief; without them an answer could swap days and months without a word, or leave every amount an issue.
- A pattern with quoted text is taken when it is, to the letter, the profile's own (`yyyy-MM-dd'T'HH:mm`): the string in the plan is then the profile's.
- One part of a full name alone is `half_name` too, and the second part does not count as an item for `too_many`: one asked column with a full name needs two items.
- "The two signs swapped" also tries the other decimal sign with the same groups when a third sign keeps them apart (`1 234.50` read with a decimal comma), or a wrong decimal sign would pass as proven.
- Old and new errors are compared by the field they are about, not by its number: two new fields of the rules may become one, and the paths behind them then move up.
- A new field takes one of 12 types; a new reference, user or attachment cannot be answered.
- `ai-map-request.ts` was not changed.

Use existing code: no search was made; the step is specific to this product (rule 14). It uses `@erp/intake`, `@erp/money` and zod as they are.

UI: none was due.

Skipped: none. The step has no live check.
