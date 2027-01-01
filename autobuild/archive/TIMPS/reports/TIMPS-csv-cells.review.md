# TIMPS-csv-cells: review

Three problems found and repaired, each with a test that was red before. Nothing is committed. No migration, no contract file changed.

## Found and repaired

1. **MUST: the preview of a scheduled import showed the quotes of an export.** The preview and the import shared one function, so a cell such as `-5` was shown with a quote in front, where the contract promises the text the import reads. `import-schedules/map.ts` now has `importTexts` for the preview; `importCells` alone writes the quotes. Nothing stored was wrong: the import takes the quote off again. Test: `import-schedules-preview.test.ts`.
2. **SHOULD: a row of blanks alone from an outside system counted as a row.** The quote in front of a tab made such a row look filled. A text of blanks alone is now left as it is. Test: `csv-formulas.test.ts`.
3. **SHOULD: the one text a map of choices cannot keep could still get into a proposal of the model**, when the column had another spelling of it first. The check of the plan then refused the whole turn. Now only that item is dropped (`intake/ai-map-answer.ts`). Test: `ai-map-answer.test.ts`.

## Checked, no change

- `restore` undoes `neutralise` for every text tried. The work, counted with `tools/test/work.ts` for 20 kinds of long runs in 4 forms each, grows in step with the length.
- What was caught before is written as before. Number and money cells get no quote. Phone numbers and amounts in text fields read as before.
- A file exported before reads as before, except that a text with its own quote directly in front of the sign at a newly covered place loses that one quote. The same holds in `records.importCsv` for a file made elsewhere. The intake takes quotes off only in a file of skipped rows. The report and `docs/DECISIONS.md` say so.
- The quote behind the blanks: when a program trims the cell, the quote is its first sign.
- Exports: the records, the audit log and the skipped rows all use the one rule. The xlsx writer writes texts as texts, the workspace export is JSON, the SIE file is no spreadsheet. None was missed.
- Changed tests: `apply.test.ts`, `generate.ts` and the schema test of `plan.test.ts` follow the schema, which now judges the one key it used to drop. None asserts less.
- The refusal of a plan names its place and is reachable through the API. A stored plan with such a key cannot come from a save; by the code `plan.get` would still answer it, with the issue. That was read, not run.

## Tests

- `packages/intake`, CSV, audit export, import schedules, the intake files named in the task and the isolation cases of the intake: 3,114 of 3,114.
- Other imports (limits, versions, data sources, schedules, connectors, client screens): 255 of 255.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: ok. No full verify.

## Open

- A future screen for choices has to tell the person about the one text, because the client leaves it out before the server sees it.
