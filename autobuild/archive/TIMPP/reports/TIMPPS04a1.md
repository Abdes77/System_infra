STATUS: DONE

The frame of the fixture exports (`templates/crm/intake/fixtures/`), the first export `hubspot-en`, the test that proves an export sound (`tools/seed/crm-exports.test.ts`), the new fields as data (`tools/seed/crm-new-fields.ts`) and the scorer of KIMP1a (`tools/seed/crm-exports-score.ts` with its test).

## Done when

**typecheck, lint and check pass** (no full verify in this step, as the brief says):
- `node tools/verify.mjs --only typecheck`: `verify: ok in 0.6 s`, exit 0. It does not cover `tools/` and `templates/`; the plan's own `tsc -p .tmp/timpp-tsconfig.json` does: exit 0, no output.
- `node tools/verify.mjs --only lint`: `verify: ok in 4.9 s`, exit 0; none of its warnings is in a file of this step.
- `node tools/verify.mjs --only check`: `selftest ok: 203 fixtures of 37 checks`, `verify: ok in 86.1 s`, exit 0.

**`crm-exports.test.ts` with the five titles and 8 `broken:`, `crm-exports-score.test.ts` with 12 `score:`**: the plan's command with the title counter (`'rows: hubspot-en' 'links: hubspot-en' 'expected: hubspot-en' 'safe: hubspot-en' 'same bytes: hubspot-en' 'broken:#8' 'score:#12'`) gave `Tests  38 passed (38)` and `38 tests, every label counted`, exit 0. That is 5 for the export, 18 `broken:`, 1 on ids and folders, 14 `score:`. Each `broken:` test asserts that the fault is found and named and that nothing else is reported.

**All written files under 2 MB; `write.ts` run again changes nothing**: `hubspot-en: 6 tables, 186830 bytes`. Run twice, `sha256sum` of all files the same. The test `same bytes: hubspot-en` holds it from now on.

Also looked at once, outside the tests: Python's strict `csv` module reads the six files with equal row lengths, the ids in the order of the expected rows and the long notes unchanged; `libphonenumber-js` calls all 123 expected telephone numbers valid.

## The export

| Table | Rows | Gives |
| --- | --- | --- |
| contacts | 46 | contact |
| companies | 44 | company |
| deals | 42 | deal |
| tasks | 41 | task |
| tickets | 12 | none, left out (`profileTable: 'tickets'`) |
| van-service-log | 14 | none, no export (`profileTable: null`) |

Cells that cannot be read: contacts row 17 `email`, row 22 `phone`, row 25 `mobile_phone`; companies row 17 `employees`, row 26 `website`; deals row 16 `amount`, row 24 `expected_close`.

Limits seen: `ids-joined` 2 rows, contacts row 19 and row 35 (two company ids in one cell).

Rows with `missingRequired`: 8 of 173. Contact `last_name` 3, company `name` 1, deal `name` 1, deal `stage` 1, task `title` 2.

## For the next steps

- No reader and no `applyPlan` is in the tree, so nothing here has run through them; TIMPPS08b does that first.
- Headers from memory are listed in `templates/crm/intake/README.md`, section "Fixtures". The file names, the words of the choices and the date and amount forms come from memory too.
- Whether the owner columns of HubSpot hold addresses or names is not in the notes. The fixture has addresses; with names every such cell would be an `invalid_email`.
- A profile must join the address in the order street, second line, city, state, postal code, country, with `, ` between, to give the expected text (written in the README).
- `Description` of a company and `Lead status` of a contact have `to: null`: section D has no field for them, so they are left to the rules.
- `make/frame.ts` has the helpers for further makers (`draft`, `blank`, `unreadable`, `recordTable`, `otherTable`, `csv` with a separator). A new export is one maker and its place in the list of `index.ts`.
- The rules added where section E leaves room are in `docs/DECISIONS.md`.

Rule 14: nothing was searched. The only generic piece is the CSV quoting, which the brief asks to be one small function. People and texts are invented here; no package was added and nothing was copied, so `THIRD_PARTY.md` has no new row.

Deviations: `score` has an optional third argument, the record types; without it they are read from `templates/crm`. The contract's two arguments do not say which keys are fields of the template, and a column in a wrong field of the template must count while a field the rules made must not. `SystemScore`, which section F leaves open, also holds the counts, the first wrong row of each wrong column and `pass`.

Skipped: none.
