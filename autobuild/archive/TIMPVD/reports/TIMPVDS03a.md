STATUS: DONE

# TIMPVDS03a: the source `monday`, pure part (fields, options and cells)

New: `packages/server/src/intake/sources/monday-cells.ts`, `packages/server/test/intake/sources/monday-cells.test.ts` (62 tests).

Interface for 03b to 03d: `boardFields(object, board)` (the `board` of `import_fields`; `object` is a board id or `<parent>.<child>`), `askedColumns(fields)` (the `columns` input), `rowReader(object, fields, pageColumns)` (one per page; gives `{ cells, notices }` per item, or `bad_answer` / `too_large`), `sumNotices`, `idText`, `NOTICE_CODES`, `NoticeCode`, `MondayNotice`, `ID_FIELD`, `PARENT_FIELD`. All levels are asked for when the saved fields hold `PARENT_FIELD` and the object is a board (multi-level).

## Done when

Command for the describes: the gate's command from the plan (vitest on monday-cells, monday-connector and monday-fake with the JSON reporter and its node check). Exit 0; 285 of 285 passed (62 + 122 + 101), 0 skipped, 0 todo.

- describe `fields`: passes. Every object of `mondayFake.objects` has its columns after `joinFields`; notices equal `LIST_NOTICES.fields`; two untitled unknown columns give two notices with two names.
- describe `cells`: passes. Every type and Projects read through the connector's `build`/`read` from the fake equal the hand-written cells, in both settings forms; a hand-written table of every column type, empty and full; a label renamed, added and switched off after `fields`.
- describe `calculated`: passes (leaf and parent of status, number, date, timeline; `NONE`; leaf without status; classic parent).
- describes `links`, `dates` (+13 h, -10 h, 0), `people`, `numbers`, `odd names`, `sizes` (looks counted), `options`: pass.
- `NOTICE_CODES` is the literal list of the table (21 codes); the type `NoticeCode` is made from it.
- Gate's `tsc` line for the test file: exit 0.
- `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`: exit 0. `node tools/verify.mjs --only check`: "check ok", exit 0. After the phases only the test file changed (two type annotations); tsc, biome and the gate's test command ran again and passed.
- No full `pnpm verify` (the brief: the run of TIMPVDS04 covers it). No server started.

## Hardening rows

- 7, 8, 11, 20, 21, 23, 24, 25: closed, each with a test in the describe of its subject.
- 26: settings and date `value` are read with a length limit inside `try`; unreadable ones are counted.
- 27: calculated columns are no fields, so `askedColumns` never names them; the fake's Every type board, with six formulas, reads whole.

## Existing code (rule 14)

`libphonenumber-js` (installed, MIT) for telephone numbers; `cells.ts` (`cellOf`, `cleanText`, `isoTime`, `uniqueColumns`) and `connectorText` reused. Nothing copied, no new dependency.

## Repairs outside "Owns"

- `connectors/types/monday.ts` and `test/intake/sources/fakes/monday.ts`: `... on EmailValue { email label }`; the fake answers `label` and its hand-written cells and columns have `Email_text` (Every type, Customers, Suppliers, Partners).
- `connectors/locales/en.json`: member `monday.fields`. No new operation or input, so no i18n catalog change.

## Deviations

- E-mail has a second field `<title>_text` (the vendor note keeps a differing label; the brief names a second field for links only).
- A dropdown is always `multiChoice`, also where limited to one.
- The other choices are the `- TIMPVDS03a:` lines in docs/DECISIONS.md.
- Not kept and not counted, named in the file head: coordinates and address parts, a country's name, voters, tracked-time sessions.
- For 03b: a row given twice on one page counts its notices twice unless the earlier one is dropped before `rowReader` sees it.
- `autobuild/state.json` was already modified when this step began; not touched.

## Skipped

None.
