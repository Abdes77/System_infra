STATUS: DONE

# TIMPVJS05b · Fields and cells: repairs after an adversarial reading

## Done
Rules 1 to 7 are built in `packages/server/src/intake/sources/jobber-fields.ts`. Two new notice codes: `value_not_read` (with the saved column of the parent's first part) and `custom_value_unsure` (no column). The exports and their types are unchanged. In the fake only `list_cut` of `clients` (now 2) and `custom_value_not_read` of `clients` (now 3) changed. No existing test was changed.

## Done when
All run after the last change of code and tests.
- describe `whole rows`, `types and options`, `two definitions`, `wrong shapes`: `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS05b` -> `timpvj-checks tests: ok`.
- `noticesOf`, 1,000 rows with 470 custom values each, under 2 s of processor time, best of five: describe `time of the notices` in `jobber-fields.test.ts`, passes.
- `Broken on purpose:` below.
- `node autobuild/steps/timpvj-checks.mjs types TIMPVJS05b` -> `timpvj-checks types: ok`.
- `pnpm test packages/server/test/intake/sources` -> 15 files, 1096 tests passed.
- `(node tools/verify.mjs --only typecheck & ...; node tools/verify.mjs --only lint; ...)` -> exit 0; `node tools/verify.mjs --only check` -> `verify: ok`.
- No full `pnpm verify`, as the brief says (TIMPVJS07b covers it).

## Broken on purpose:
Each line was changed alone in `jobber-fields.ts`, `jobber-fields.test.ts` was run, and the file was restored (compared byte for byte after). One test that turned red for each:

| Line changed | Test that turned red |
| --- | --- |
| path of a part: `city` and `province` exchanged | whole rows puts every value of clients in its own column |
| path of users `email` -> `['phone','raw']` | whole rows puts every value of users in its own column |
| `link('invoice','invoices')` -> refers to `quotes` | types and options types every column of visits |
| job's `request` link reads `quote` | whole rows puts every value of jobs in its own column |
| `completedAt` reads `endAt` | whole rows puts every value of jobs in its own column |
| type of `secondaryName` -> `longText` | types and options types every column of clients |
| options of `jobType` exchanged | types and options gives the options of every choice, whole and in order |
| options handed out without a copy | types and options gives options that a caller cannot change for the next one |
| `found.two \|\|= false` | two definitions places nothing when two have the name and the row has one value |
| guard on an empty id removed | two definitions makes no field of a definition without an id |
| rule 5 for `_length` only | two definitions makes no number field of an id that ends in _width |
| rule 6 `<` -> `<=` | two definitions counts each value of the kind that may have lost a definition at 500 fields |
| rule 6 guard `custom` removed | two definitions counts none for a kind other than the last, nor behind a standard field |
| rule 6 length and width two kinds | two definitions takes length and width as one kind, the last a length |
| rule 6 every kind unsure | two definitions counts each value of the kind that may have lost a definition at 500 fields |
| rule 1 money cell not emptied | wrong shapes leaves money and numbers empty when their parent is no object |
| rule 1 `number` not an amount | wrong shapes leaves money and numbers empty when their parent is no object |
| rule 1 object with no part not counted | wrong shapes counts quotes.amounts with none of its parts, and none at null |
| rule 1 `null` parent counted | wrong shapes counts quotes.amounts with none of its parts, and none at null |
| rule 2 `null` list silent | wrong shapes counts a list that is null, whole or in its entries, and none that is missing |
| rule 2 `nodes: null` silent | wrong shapes counts a list that is null, whole or in its entries, and none that is missing |
| rule 2 `customFields: null` silent | wrong shapes counts custom fields that are null, only where there are some |
| rule 3 empty array written | wrong shapes writes an empty array in the place of a list as an empty cell |
| rule 3 `\|` kept | wrong shapes never lets text that is no entry read as two ids |
| rule 3 any text names somebody | wrong shapes says that nobody is named unless a real list gave an id or goes on |
| rule 3 an id with `\|` does not name | wrong shapes says that nobody is named unless a real list gave an id or goes on |
| rule 4 label looked up with the raw member | wrong shapes looks the label of a dropdown up with the cell that was made |
| `hasNextPage` only when `true` | wrong shapes takes hasNextPage of another kind as going on |
| any truthy `primary` | wrong shapes takes only true as the mark of the main value |
| notice names the key, not the saved column | wrong shapes counts one for each row and parent, under the saved column |

Nothing of these changes stays.

## Deviations:
- The time test stands in a describe of its own, `time of the notices`.
- Choices the brief left open are three `- TIMPVJS05b:` lines in `docs/DECISIONS.md` (one corrects the TIMPVJS04 line on definitions without an id).
- No difference was found between this brief and the reports of TIMPVJS01 and TIMPVJS02 in what this step uses.
- `autobuild/state.json` was already changed in the working tree when the step began; not touched.

## For later steps
- TIMPVJS10 or whoever writes the texts of notices: `value_not_read` and `custom_value_unsure` are new codes. No catalog text for any notice code of this connector was found in `packages` or `apps`.
- Nothing for `docs/HUMAN_TODO.md` or `docs/THREAT_MODEL.md`.

Existing code (rule 14): nothing generic is built here; no search.

## Skipped:
None.
