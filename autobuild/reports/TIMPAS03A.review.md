# Review of TIMPAS03A

Four problems found and fixed in `packages/server/src/intake/ai-map-answer.ts`; three new tests and one extended test in `packages/server/test/intake/ai-map-answer.test.ts`; four lines in `docs/DECISIONS.md`. The first, third and fourth were reproduced with a scratch test before the fix; the second was found by reading and is held by its new test.

## Found and fixed

1. **Serious: a blind date order was taken as settled.** With `samples: 'none'` the request shows only a column's kind. For a new field of the rules or a free column, a pattern in the answer (`MM/dd/yyyy`) was still taken and `date_order` closed: day and month swapped on a guess, with nothing in `open` or `taken` to show it. Now a pattern counts only when the request showed cells of the column, as rule 9 has it for signs. The field is still filled, with the rules' or the profile's first pattern, and `date_order` stays open. An item that only names the order is `missing_part`.
2. **Medium: a chosen date order could be turned back.** A rules' new field is asked again even when its pattern was already changed to another than the first. An answer that put an existing field in its place could bring its own pattern. The chosen pattern now stays (rule 1: all else is settled).
3. **Medium: a pattern that reads no cell closed the question.** `dd-MM-yyyy` on cells like `03/04/2024` passed, because only the order of the letters was compared; every row then gave `invalid_date`. For one column that the profile read as dates, a pattern that reads none of the first 1,000 filled cells is now `bad_format`.
4. **Medium: other spellings of a value became new options.** With the option `Won` and the cells `Won`, `won`, `WON`, `Won!`, the map held `Won` and `Won!`. Their shared form then means neither, so `won` and `WON` became new options (the report names this under "For TIMPK"). Such a spelling now gets its own entry, only where `applyPlan` would not find it. This departs from "values equal in lower case share one entry" in that case alone.

## For later steps

- TIMPAS04: after fix 1 a column can be in `taken` while its `date_order` is still in the returned `open`. Its `done.dates` should list a date question only when `open` no longer has it.

## Seen, not changed

- A currency the model names for amounts without any mark is taken without a `check`, also with `samples: 'none'`. The brief allows it (rule 5).
- A number item on a column where no cell reads as a number is taken without a `check`, as rule 9 says; every row then shows an issue.
- For several joined columns the pattern is checked against the profiles' order only, not against the joined cells.

## Checked without a finding

The schema and its count of nullable members; `readMapAnswer`; that names, keys and labels in the result come from the input; table and column checks; hidden and read-only fields; owner; half names; signs; currency; references and cycles; placing of fields and the comparison of errors; `stillOpen`; the repair in `ai-map-request.test.ts` (no assertion touched). No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row. No frozen contract file changed.

## Checks after the changes

- `pnpm test packages/server/test/intake/`: 4 files, 126 tests passed. The step's own count check: `77 tests passed`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. The step's other checks: exit 0.
- The full `pnpm verify` was not run again, as the brief tells the reviewer. The builder's log ends with `exit 0` and is from before these changes.
