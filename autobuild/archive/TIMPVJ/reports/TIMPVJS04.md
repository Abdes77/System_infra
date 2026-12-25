STATUS: DONE

# TIMPVJS04 · Fields and cells: what a row of Jobber means

New: `packages/server/src/intake/sources/jobber-fields.ts` (pure; imports `cells.ts` and types only) and `packages/server/test/intake/sources/jobber-fields.test.ts`. Three `- TIMPVJS04:` lines in `docs/DECISIONS.md`. No name or path of Jobber was confirmed on a current page.

## Exports (as the brief names them)

`OBJECTS`, `CustomKind` (`'TEXT' | 'NUMERIC' | 'TRUE_FALSE' | 'AREA' | 'DROPDOWN' | 'LINK'`), `standardFields(object)`, `customFieldsOf(object, kind, definitions)` (the definitions as Jobber answers them: `id name unit dropdownOptions`), `cellsOf(object, fields)(row)`, `noticesOf(object, fields, rows)`, `changedAtOf(object, row)`.

For TIMPVJS06 and 07:
- A standard field's `key` is its column. A custom field's `key` is the definition's id (`<id>_length`, `<id>_width` for an area).
- `noticesOf` takes the rows as `cellsOf` does: lines and notes with their parent beside them, one row per line or note.
- `standardFields` has no `currency_unknown` of its own; the source says it, as the brief says.

## Done when

- Describes `columns` (ten lists typed by hand), `cells`, `choices`, `lists`, `custom fields` (through `joinFields`), `notices`, `hostile values`: `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS04` printed `timpvj-checks tests: ok`.
- 0, false and empty text told apart; null at every member of every object throws nothing: tests in `cells`, same run.
- 1,000 rows of 500 columns under 1 s, and no slow regular expression on 100,000 characters, by `process.cpuUsage`, best of five: tests in `cells` (limits 1,000 ms and 200 ms), same run.
- Type check, tests of the folder, phases: `timpvj-checks types TIMPVJS04`: `timpvj-checks types: ok`. `pnpm test packages/server/test/intake/sources`: `Test Files 14 passed (14)`, `Tests 860 passed (860)`. `node tools/verify.mjs --only typecheck` and `--only lint`: `typecheck=0 lint=0`. `--only check`: `verify: pnpm check ok in 60.6 s`. `node tools/db/ensure.mjs`: `db ok`. No full `pnpm verify`, as the brief says.

Also checked with a throwaway test, deleted afterwards: the answers of the made-up Jobber (documents of TIMPVJS02) put through this module gave the columns, the written-out cells, `changedAt` and the notices that `fakes/jobber.ts` expects for all ten objects, except `row_repeated` (the source's) and the lines and notes behind a first page (not read on in that test).

## Left out (no notice, since no document asks for the sum)

Lines of requests; notes of properties and users. For TIMPVJS10.

## For TIMPVJS10 (protected files)

Cells, labels and columns are untrusted text for whoever shows or exports them (formulas, markup, direction marks, `javascript:` in `jobberWebUri` pass unchanged); the head of `jobber-fields.ts` says so. It belongs in `docs/THREAT_MODEL.md`.

Existing code (rule 14): nothing searched; the mapping is specific to this product, and `cells.ts` (`cellOf`, `cleanText`, `choiceCell`, `hasOption`, `isoTime`) is used.

Deviations:
- The brief's "two saved fields of one kind and label" is read as two definitions (two keys). One definition listed twice fills both its columns.
- Beyond the brief's cases: two values of one row for one field count `custom_value_unplaced`; a number read as infinite is the cell `Infinity`; a `totalCount` below 0 counts as 1; an unknown custom dropdown value counts `unknown_choice` without a column.
- A member on the way to a part that is of another kind (`billingAddress` as a text) is written in each of its part columns.
- An area column is told from a number column by the end of its key, as the brief says. A NUMERIC definition whose id ended in `_length` or `_width` would not be matched: its values would count as unplaced. Jobber's ids are base64 (F29, form not confirmed), which has no `_`.

Skipped: no live check in this step.
