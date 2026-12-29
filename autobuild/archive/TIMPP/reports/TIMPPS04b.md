STATUS: DONE

Two more fixture exports: `salesforce` (one zip, nine CSVs, `User`, `Case` and `Event` left out) and `zoho-crm` (one zip, seven CSVs, `Calls_001` left out), made by `templates/crm/intake/fixtures/make/salesforce.ts` and `make/zoho-crm.ts`, with their folders under `files/` and `expected/`.

Attempt 2: the makers of the first attempt imported `assemble` and an extra `csv` argument that it had added to the protected `make/frame.ts`. With that file restored, neither export could be loaded. Both helpers now stand in `make/salesforce.ts`, `zoho-crm.ts` imports `assemble` from there, and no protected file is changed. The written files of the two exports are byte for byte what the first attempt had written.

## Done when

**typecheck, lint and check pass** (no full verify in this step, as the brief says):
- `node tools/verify.mjs --only typecheck`: `verify: ok`, exit 0 (43 of 43 tasks, from the cache: no file of a workspace package changed)
- `node tools/verify.mjs --only lint`: `verify: ok in 3.9 s`, exit 0 (the warnings are in other files; `biome check templates/crm/intake/fixtures` reports none)
- `node tools/verify.mjs --only check`: `check ok: ... selftest`, `verify: ok in 79.8 s`, exit 0
- The plan's `tsc -p .tmp/timpp-tsconfig.json` over `templates/crm/intake` and `tools/seed/crm-*`: exit 0

**`pnpm exec tsx autobuild/steps/timpp-noted.ts fixtures salesforce zoho-crm`**: `fixtures salesforce zoho-crm: every noted column is there`, exit 0. The plan's call with `hubspot pipedrive salesforce zoho-crm` also exits 0; its one note (`Valuta is not in the list`, hubspot deals) is no fault and not of this step.

**`crm-exports.test.ts` and `crm-exports-run.test.ts` unchanged**: the plan's command with the title counter gave 3 files passed, `Tests  76 passed (76)`, `76 tests, every label counted`, exit 0. It counts `rows`, `links`, `expected`, `safe` and `same bytes` for `salesforce`, `zoho-crm` and `hubspot-en`, 20 `broken:`, and `1a read:` for all five exports.

**Each written zip opened with another program** (`python3 -m zipfile -l` and the `csv` module, compared cell by cell and header by header with the generator's tables): entries in the generator's order, rows and columns agree in all 16 tables.

| Export | Table: rows x columns |
| --- | --- |
| `salesforce` | Account 44x33, Contact 46x46, Lead 44x40, Opportunity 42x32, Task 42x39, Note 41x12, User 12x9, Case 12x9, Event 12x9 |
| `zoho-crm` | Accounts_001 44x39, Contacts_001 46x47, Leads_001 42x37, Deals_001 42x32, Tasks_001 41x21, Notes_001 41x12, Calls_001 12x12 |

**README, size, earlier files**:
- `templates/crm/intake/README.md`, `### salesforce` and `### zoho-crm` under "Fixtures", name the headers that came from memory (Salesforce: the twelve recurrence columns of `Task`; Zoho: `Currency`) and those marked [M] in the notes. `Potential Name` is named as an alias to accept and is in no file.
- All written files together: 1123061 bytes, under 2 MB.
- The earlier written files are byte for byte the same: after `write.ts`, `git status` shows no change under `files/` or `expected/` but the four new paths.

## Not in the fixtures (out of scope)

- Deleted rows of either system: no rows of them.
- Salesforce new-style notes (`ContentNote`, likely rows of `ContentVersion` with file type `SNOTE` in a full export): no table and no rows.

## Existing code used

No search: the fixtures are particular to this product. Zips come from `zipped` and bytes from `utf8` of `packages/intake-files/test/make`, rows and expected values from the helpers of `make/frame.ts`, invented people and sales from `make/people.ts`. No file was copied, so `THIRD_PARTY.md` is unchanged.

Deviations:
- `assemble` (a table written column by column, expected values from the cells left in it) stands in `make/salesforce.ts` and is imported by `make/zoho-crm.ts`, because `make/frame.ts` is protected and the step owns no third maker file. A later maker that wants it can import it from there.
- `assemble` also gives every column that would have no empty cell one, unless it is an id or a yes or no (TIMPP-DETAILS E asks for an empty cell in each).
- `salesforce.ts` has its own few lines that quote every value, since the frame's `csv` quotes only where needed.
- Choices where the notes say nothing are in `docs/DECISIONS.md` under `- TIMPPS04b`.

Skipped: none. No live check belongs to this step.

Fixture findings: none.
