STATUS: DONE

`packages/intake/src/profile.ts` holds `profileSchema` and the types `Profile`, `ProfileTable`; `packages/intake/src/index.ts` exports them in two lines. `packages/intake/test/profile-samples.ts` holds two made-up profiles, their tables and target types; `packages/intake/test/profile.test.ts` the tests. Nine lines in `docs/DECISIONS.md` under the new heading.

## Done when

**`pnpm verify` exits 0**: run in the background to its end with this step's code in the tree; only this report was written after it. Last lines: `Test Files  1488 passed | 26 skipped (1514)`, `Tests  56947 passed | 48 skipped (56995)`, `verify: ok in 1655.8 s`, `exit 0`. None of the skipped tests is in this step's files.

Verify: exit 0
Verify time: 1656 s

**`profile.test.ts` passes, 16 titles `schema:`, 5 titles `limit:`**: the step's own check (`pnpm exec vitest run packages/intake/` with the title counter, `'schema:#16' 'limit:#5'`) gave `1115 tests, every label counted`, exit 0. `profile.test.ts` has 38 passed titles `schema: …` (some are one case of a list) and 6 `limit: …`. Each refusal is compared with the place it is refused at, so no case passes because of another fault. The byte limit is tested at exactly 262,144 and at one more, with letters of two bytes.

**The package still builds for the browser**: `pnpm exec esbuild packages/intake/src/index.ts --bundle --platform=browser --format=esm --log-level=warning --outfile=.tmp/intake.js`, exit 0, no warning. **`imports.test.ts` passes unchanged**: 7 passed, no diff.

**The table and `Readers today:`**: below.

Further checks of the plan run, each exit 0: no word of the CRM template or vendor name in `profile*.ts`; `profileSchema` is exported; the surface test (there is no `packages/intake/test/surface.test.ts` in the tree yet, so nothing was added to it); the three files exist.

Readers today: `readSource` reads no format yet. It checks `maxBytes` and then answers `{ ok: false, code: 'unknown_format' }` for every input, CSV included (`packages/intake-files/src/read.ts`; its comment says the readers start with TIMPRS03b). The zip directory code (`archive.ts`), the limits, `kind.ts` and the naming of columns and tables are there, not joined to `readSource`.

## What exists, for the whole track

| Need | Existing code or package | Step that uses it |
| --- | --- | --- |
| Checker of the profile format | `zod` 4.6.7, installed. The members of a profile are new (`src/profile.ts`): the format is ours | S01, S03 |
| Shape of a plan object | `planSchema.shape.objects.element` of `packages/intake/src/plan.ts` | S01 |
| Plan format and its checks against tables and types | `planSchema`, `planIssues`, `loadOrder` | S02b, S05 to S08b |
| Form of a header | `normalizeHeader` (`headers.ts`) | S01, S02a, S02b, S04a1 on |
| Which profile a file belongs to | New: `matchProfile`. `tableSignature` and `signatureHash` know only a file with exactly the same headers, not one with a renamed or added column | S02a |
| Matching of types and fields for what no profile knows | `matchHeaders`, `rankTypes`, `loadDictionary` (`en`, `sv`) are there. `proposePlan` is **not in the tree** (TIMPKS09); S02b waits for it | S02b |
| What a column holds, date and number forms | `detectColumns` | S02b, S08b |
| Applying a plan to rows | **Not in the tree**: `applyPlan` and `findOption` come with TIMPK (S02b's brief names TIMPKS07 and TIMPKS08) | S02b, S08b |
| Profile and tables to a plan | New: `planFromProfile`. Nothing puts headers in the place of alias groups | S02b |
| Reading files into tables | `readSource` of `@erp/intake-files` (see `Readers today:`) | S08b |
| Bytes of a CSV | `utf8`, `utf8Marked`, `cp1252` in `packages/intake-files/test/make/bytes.ts`. Its `lines` only joins finished lines: the quoting of cells is new, one small function (TIMPP-DETAILS E) | S04a1 to S04c |
| Bytes of a zip | `zipped` in `packages/intake-files/test/make/archive.ts` (`fflate`, fixed date) | S04b |
| Loading the template | `readTemplate`, `templatesDir` in `tools/seed/templates.mjs`. It reads `template.json` and `objects/*.json` only, so a folder `intake/` beside them changes nothing in it | S03 |
| The template's types as `TargetType` | `parseConfigDoc`, `effectiveConfig`, `toSchemaView` of `packages/config/src/index.ts`, as in `tools/seed/crm-seed.test.ts`. New: a small `targetsOf`. `toSchemaView` leaves out the labels of fields and options and gives a reference as `targetTypeId`, so labels come from `effectiveConfig` and the id is looked up as a key | S03 |
| Test runner | `vitest`; `vitest.config.ts` collects `packages/*` and `tools/`, not `templates/**`, so tests of template data lie in `tools/seed` | all |
| Writing a KPI | `record`, `writeReading`, `gateExit`, `isMain` in `tools/kpi/lib.mjs` | S08b |
| Measure of the fixtures | New: `score` compares with this track's own expected values | S04a1 |

**Rule 14.** Nothing generic was written, so nothing was searched outside the repository: the checker is the installed `zod`. No dependency, no copied file.

**What was taken to check `object`:** `planSchema.shape.objects.element`. A fault keeps its real path (`tables.0.object.fields.3…`), which parsing `{ version: 1, objects: [object] }` would not give. Several fields with one `to` pass it.

## For the next steps

- `profile-samples.ts` exports `ledgerProfile`, `fieldbookProfile`, `ledgerTables`, `fieldbookTables`, `profileTargets` (the types of `plan-samples.ts` with an option `lost` on `stage`), `fill` and the type `RecordTable`. Each profile function and table function gives a fresh copy. The parts the brief lists are spread over the two profiles: the currency column, the alternatives and the two overrides are in the ledger; the open currency and zone in the fieldbook.
- What B8 does not name is accepted, and S02b meets it: a reference `by: 'sourceId'` to a table whose object has no `sourceId` (`planIssues` calls it `unknown_column`), a `defaultCountry`, an empty map of an override, and two words of one map that are equal after `normalizeHeader`.

Deviations: none from the format. Three choices where the brief is silent, the first two in `docs/DECISIONS.md`:
- A key `__proto__` in `notes` or in an override's map is refused. In the map of a `choice` it is left out without a word, because `planSchema` does that and is not ours to change; no prototype changes either way.
- An override may also decide a new field of type choice, by its key.
- An id, a name and an option id must not be empty.

Skipped: none.
