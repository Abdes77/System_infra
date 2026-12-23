# Review of TIMPU2S03 · The answer and the check

Four problems fixed, all in `packages/server/src/intake/documents/answer.ts`, with four tests added. No frozen contract file was changed and no file was copied from elsewhere.

## Fixed

Each was first shown on the builder's code by a throwaway test (removed).

1. **Medium, correctness: a number the document does not have got through over a line end.** A hyphen at a line end could be left out between two digits, so `5-` / `10 years` gave the cell `510`, and `2025-` / `03-12` gave `202503-12`. Between two digits the hyphen now stays; a soft hyphen may still be left out. This is stricter than the brief's "with or without the hyphen, whichever the value has"; line in `docs/DECISIONS.md`.
2. **Medium, correctness: part of an Arabic number was taken as a value.** The number rules knew `.`, `,`, `'` and `’` only, not the Arabic decimal and thousands separators (U+066B, U+066C): `٥٠` was found in `١٫٥٠` and `٢٥٠` in `١٬٢٥٠`. They now count as separators everywhere in the rules, brackets with decimals included. This adds to the brief's list; line in `docs/DECISIONS.md`.
3. **Minor, correctness: a table was made twice when its name is longer than 80 characters.** `checkPiece` compared the answered name with the stored, cut name, so a second piece answering the full name got a second table of the same name. It now compares the cut name too, as `checkOpening` and the columns already did.
4. **Minor, correctness: no hyphen join after a letter whose accent is a character of its own** (`re` + U+0301 + `-` / `sumé`). Such a value was lost with `value_not_in_document`. Marks now count like letters there.

Tests added to `answer.test.ts`: two `answer:` (problems 3 and 4) and two `number:` (problems 1 and 2). No existing test was changed.

## Seen and left as it is

- A minus before a currency sign is not guarded: in `-$5` the value `$5` is taken without its sign, because the brief's sign rule holds only where the value's edge is a digit. For the planner to decide.
- When the model names the same column twice in one table and both cells hold a value, the second is dropped without a notice (the builder's recorded decision; `NoticeCode` has no code for it).
- A new table whose name is not in the lines shown is called `Table <n>`. If the model repeats its own word in a later piece instead of the id it was given, another table is made. That follows the brief.

## Checked

- Brief against code: schemas, `findValue`, `checkPiece`, `checkOpening`, limits, names, prototype names, inputs unchanged. The kept judgements of attempt 2 depend on the line alone, and the row's rules still run for each row.
- Model ids: every id in the report was sent again with a stubbed `fetch` and the opening schema. The result equals the report and the RUNBOOK for all 19 (12 with the format, 7 with the forced tool).
- Final code: all 12 of the step's plan checks exit 0 (64 tests in the two files; typecheck, lint and check). Before formatting, lint had failed once on my edit. `vitest run packages/server/test/intake/documents`: 7 files, 157 tests passed; the 100-row test took 157 ms.
- The full `pnpm verify` was not run, as the brief says for the reviewer. The builder's comparison of 1,280,000 generated calls was not repeated after these fixes.
