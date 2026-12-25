# TIMPPS04a1 · Fixture exports: the frame, the measure, HubSpot in English

## Outcome

Before any profile is written there are export files as these systems write them, next to each the values a careful person would want in the records, a test that proves the files sound, and the scorer that later measures KIMP1a. This step builds the frame, the scorer and the first export. (Q40.45)

## Read

- `autobuild/SPEC.md` Q40.45; `autobuild/steps/TIMPP-DETAILS.md` A, B4, B5, D, E, F (E and F are the contract of this step)
- `docs/design/part-40-vendors/hubspot.md` 2.2 to 2.4, 5.1 to 5.3
- `packages/intake/src/types.ts` (`IntakeValue`, `AppliedRow`, `RowIssue`); `tools/seed/template-intake.ts` (`targetsOf` gives the template's types, fields and options)
- `packages/intake-files/test/make/bytes.ts`, `make/archive.ts` (exports)

## Owns

- templates/crm/intake/fixtures/** (new); templates/crm/intake/README.md (new: what the folder is, how the fixtures are written again, section "Fixtures")
- tools/seed/crm-exports.test.ts, tools/seed/crm-new-fields.ts, tools/seed/crm-exports-score.ts, tools/seed/crm-exports-score.test.ts (new); docs/DECISIONS.md (added lines)

## Do not change

- `packages/**`; `templates/crm/template.json`, `objects/**`, `intake/concepts.json`; every existing file of `tools/`.

## Interfaces

- Export `hubspot-en`: contacts, companies, deals, tasks, tickets (`profileTable: 'tickets'`, `type: null`) and one sheet of the customer's own that is no export (`profileTable: null`). Two rows whose associated-company cell holds two ids joined by `;` are marked `limit: 'ids-joined'`. Table ids are the names of TIMPP-DETAILS D. Headers the notes do not know (further task columns, tickets)
  come from memory: list them in the README's "Fixtures" section with the word `memory`.
- `crm-new-fields.ts`: `NEW_FIELDS: Record<type, Record<key, TargetField['type']>>`, section D word for word.
- `crm-exports.test.ts` runs over `EXPORTS`, whatever is in it, and checks the fixtures against **themselves and the template only** (no profile, no `applyPlan`, no `readSource`: they do not exist yet). Its rules are **one pure function** `exportFaults(export, targets): string[]` in the same file or beside it, each rule applied only where the export has what it is about: date and money
  rules if such a column has a `to`, long notes if a longText field is filled, links between tables if there are several tables with records; a table with `type: null` has 10 rows, only `to: null` and an empty `expected`.
- One title each per export: `rows: <id>` (counts, lengths, empty cells, date forms, long notes, broken cells), `links: <id>` (every link points at a row that is there but for those marked; a single table: its ids are unique, or it has no id column), `expected: <id>` (every key a field of the template or of `NEW_FIELDS` with a value of the fitting form of E; every option exists or is a `newOption`;
  `missingRequired` is exactly the required fields without a value; an owner column has `ownerId` too), `safe: <id>`, `same bytes: <id>` (making it twice and the committed files agree).
- 8 titles `broken: …`: damaged copies of `hubspot-en`, one fault each (a link to nowhere, a key that is no field, a value of the wrong form, a missing `missingRequired`, a real-looking domain, a phone outside the ranges, an expected row too few, an option that does not exist), and each is found and named: proof that the test can fail.
- **The scorer** of section F with `crm-exports-score.test.ts`: 12 titles `score: …` on small made-up runs, good and bad: all right; a table to the wrong profile; a table no profile may take; one wrong value in one row; an issue in place of a value; a key filled that the fixture does not expect; a new field of the rules not judged; a row marked `limit` wrong and not counted; an exception; a table with
  no rows; a row with nothing; `missingRequired` counted per field.
- **Rule 14:** the CSV quoting is one small function; people and texts are written by you, no faker package is added.

**Decisions to write:** the workspace settings of E, expected values from the invented person and not from code, rows marked `limit`, what the scorer does not judge.

## Done when

- typecheck, lint and check pass (`node tools/verify.mjs --only …`); no full verify in this step (`pnpm verify` runs in a later step and must then exit 0)
- `crm-exports.test.ts` passes with the five titles for `hubspot-en` and 8 `broken:`; `crm-exports-score.test.ts` with 12 `score:`
- all written files together stay under 2 MB; `write.ts` run again changes nothing
- the report has `Limits seen:` with the rows marked, and the count of rows with `missingRequired`

## Out of scope

- Profiles; the other exports (next steps); wiring the readers and functions (TIMPPS08b).
