STATUS: DONE

# TIMPVAS03a · The pure part: columns and cells

New, imported by nothing but its test (it registers nothing):
- `packages/server/src/intake/sources/airtable-cells.ts`: `airtableFields`, `airtableRow`, `attachmentsOf`
- `packages/server/test/intake/sources/airtable-cells.test.ts`

## Done when

- Describes `columns`, `cells`, `lists`, `currency`, `computed`, `people`, `notices`, `hostile`, with expected texts typed by hand.
  `npx vitest run packages/server/test/intake/sources/airtable-cells.test.ts`: `Test Files 1 passed (1)`, `Tests 112 passed (112)`, none skipped or todo.
- Type check of the test file (the gate's `tsc` line with `.tmp/va-ts-TIMPVAS03a.json`): no output, exit 0.
- Three phases, after `pg_ctlcluster 16 main start` and `node tools/db/ensure.mjs`:
  `typecheck` and `lint` side by side: `typecheck=0 lint=0`, `verify: pnpm typecheck ok`, `verify: pnpm lint ok`;
  `node tools/verify.mjs --only check`: `check ok: ... no-crm-code ... selftest`, exit 0.
- No full `pnpm verify`, as the gate note says: the run at the end of TIMPVAS04 covers it.

## For DECISIONS

- the Airtable field-model page (read 25 December 2026) is the source of the forms of types and options.
- a column of multipleAttachments is saved as `other`, like an unknown type, so a value of a wrong kind there is shown as JSON text and is not counted as `odd_cells`.
- in a text column a list holds what a lookup found: its numbers and booleans are written without `odd_cells`. A single one there is counted. `airtableRow` cannot format lookup entries by the result type, since the saved `text` column does not hold it; dates come from Airtable as ISO text already.
- a field without a text id, with an id over 200 characters or with a `:` in it (it would read as an extra column) is `field_broken`; `isValid: false` is looked for on the field and in its options.
- names of fields and options are cut at 99,968 characters, so that a name with its suffix fits the runner's limit of a column.
- `airtableFields` gives at most 1,000 notices, its own `too_many_fields` among them: past that the column names are given up and the codes keep their counts.
- a formula, rollup or lookup is followed through at most 5 results; past that it is text.
- `false` in a checkbox column is empty without a notice; a notice counts once for a cell, whatever the number of values in it.
- a currency symbol is trimmed before it is read.

## For TIMPVAS03

- `airtableRow` gives the notices of one record. `read` must add them up by code and column over the page, and keep the list at 1,000 or fewer: 500 columns with three codes can pass the runner's limit.
- `airtableFields` takes `tables` of the same base only; `refersTo` is set only for a table among them.

Deviations: the points under "For DECISIONS" where the brief was silent. No other.

Existing code: nothing searched, the step is this product's own mapping (rule 14). It reuses `cellOf`, `choiceCell`, `cleanText`, `isoTime` of `cells.ts` and `Intl.supportedValuesOf` for currency codes. No dependency added.

Skipped: none.
