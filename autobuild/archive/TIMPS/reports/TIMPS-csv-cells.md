# TIMPS: CSV cells that look like formulas, and the map of choices (TIMPS-F1, TIMPS-F2)

Outside the steps. Nothing is committed. No migration, no contract file changed.

## CSV: cells that look like formulas (F1)

- One rule for every export, in `packages/server/src/procedures/csv-import.ts` (`neutralise` and `restore`): the records export, the audit export, the file of skipped rows and the cells the intake hands to the import. No other package or app has a copy of it.
- A cell is made harmless when its first sign behind blanks of any kind is `=`, `+`, `-`, `@` or one of their full-width forms. Blanks: all white space of Unicode and the signs without a width. The same holds for a part of a cell behind a `;`, a tab or a line break, as before.
- The quote stands directly in front of the sign, behind the blanks. So what was quoted before is written as before, and numbers are untouched.
- `restore` is the exact reverse for every new file.
- A file made elsewhere: the intake takes quotes off only in a file with the column `erp_import_problem`, as before. `records.importCsv` takes them off in every file, as before, now at the newly covered places too.
- The rows of a scheduled import (`import-schedules/map.ts`) never went through `neutralise`, though the import takes a quote off. They do now, and keep their own quotes.

### A file exported before

It comes back as before, with one exception: a text that had a quote of its own directly in front of the sign at a place that is new in the rule (behind blanks, or before a full-width sign) loses that one quote. A new file writes another text in the same way, and nothing in the file tells the two apart. A mark in the file was not added: a spreadsheet that saves the file again would drop it. A text with its own quote in front of the blanks is not affected.

### Seen once after this change

The hash of a loaded row is made of its written cells. A row with a newly covered text counts as changed once when the same file is loaded again. If the record was changed here since, it is skipped as `changed_here`.

## The map of choices (F2)

- `planSchema` (`packages/intake`) keeps every key of the map, `__proto__` too, and judges its value. The rest of the package already used own members, maps or objects without a prototype.
- Storage keeps the key. The network layer (oRPC) does not: it leaves such a key out of an answer, and out of a request its client sends. The contract is therefore unchanged, and a plan with that key is refused by its place: `objects.N.fields.N.transform.map.N`, `invalid_shape`.
- A proposal of the rules, the model or the set-up does not write the key. Its rows get the option all the same or an issue. Where they would get another option, the column stays open (rules) or the item is dropped as `too_large` (model).
- `constructor`, `toString` and the like are ordinary keys from the save to the value of a row.

## Tests

- New or longer: `csv-formulas`, `csv`, `audit-export`, `collect`, `rows`, `report-parts`, isolation case 14 of `report`, `plan`, `propose`, `apply`, `ai-map-answer`, `setup-settle`. Round trips with a fixed seed. 20 were red before the change.
- Corrected, because they stated the old loss: in `packages/intake/test` the schema test of the dropped key, two cases of `apply.test.ts` that got past the schema by it, and the values `generate.ts` gives it.
- All of `packages/intake`, `packages/server/test/intake` and `isolation/intake.test.ts` (the pattern also takes `intake-docs` and `intake-files`): 13,700 of 13,701 passed. The one red, a time limit in `packages/intake-docs/test/html.test.ts`, is code this change does not touch; alone it passed twice (82 of 82).
- The other callers (CSV, audit export, import schedules, import limits, isolation, lists, client CSV, seeds): 1,013 of 1,013.
- `node tools/verify.mjs --only typecheck`, `lint` and `check`: ok.

## Open

- A future screen for choices: when a person picks an option for that one text, the client drops it before the server sees it. The screen has to say so. `optionNames` of the set-up has the same limit.
