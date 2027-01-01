STATUS: DONE

# TIMPV1S06: The Pipedrive source; KIMP20 to KIMP22

The source `pipedrive` reads the eight objects, their fields, the pipelines, users and files as tables of text cells, one call a page. Everything is proven against the fake only; no live call was made. The feature `intake.pipedrive` stays off.

Verify: exit 0 in 2154 s. 1,436 test files: 1,410 passed, 0 failed, 26 skipped. 51,401 tests: 51,355 passed, 0 failed, 46 skipped.

One full run, last, with `taskset -c 0-2 pnpm verify` and nothing else running. No file changed after it except this report. The copy is `.tmp/timpv1-verify-TIMPV1S06.json`; `import-start.test.ts` passed too (9 of 9). None of the skipped files is under `intake`.

## Done when

| Item | Command | Result |
| --- | --- | --- |
| `sourceCases(pipedrive, fake)` with every case id; the sample and the breakers | the plan's vitest and node check on `pipedrive.test.ts` and `kit.test.ts` | exit 0; 117 and 119 tests passed, none skipped; 38 of 38 cases |
| Figures | the plan's node check on `.tmp/intake-sources/pipedrive.json` | exit 0, table below |
| A describe per object, `archived`, `pipelines`, `users`, `files`, `rate headers`, `registered` | same vitest check | exit 0. The expected cells are literals in `fakes/pipedrive.ts`; each object has one row with every column written out, compared whole |
| Lists read by offset: `too_large` down to size 1, a tail deleted between two pages | describe "lists read by offset (V9)" | 8 tests pass, for notes and leads; the tail also for files. Files have no size the runner can lower |
| V1, V6, V8, V9, V11 | table below | pass |
| `cases.ts` untouched; types of the test files | the plan's git check; `pnpm exec tsc --noEmit -p .tmp/kit-ts.json` | exit 0 each |
| Sources and connectors together | `pnpm exec vitest run packages/server/test/intake/sources packages/server/test/connectors` | 19 files, 835 tests pass |
| Decisions | `grep -c '^- TIMPV1S06' docs/DECISIONS.md` | 15 |
| Phases | `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| Full `pnpm verify` | see above | exit 0 |

| KPI | Figures |
| --- | --- |
| KIMP20 complete reading | rows 2,682, missing 0, repeated 0, pages 18, stops 18 |
| KIMP21 only reading | requests 844, badRequests 0, badBuilds 0 |
| KIMP22 secrets | planted 1, found 0 |

Four cases had nothing to look at, and the figures file says so: `mark` and `expired-mark` (no marks at Pipedrive), `hostile-param` (no parameters) and `notices` (a complete read of the rows leaves nothing out; the notices have tests of their own, V8 below).

| V line | Where it is, and the test that proves it |
| --- | --- |
| V1 | `failureOf` in `sources/pipedrive.ts`. "a used cursor the vendor refuses with 400 is cursor_expired, a first page is not (V1)"; the kit's `expired-cursor` |
| V6 | `account`. "says whose account it reads, and null for what the vendor leaves out (V6)"; the kit's `account` |
| V8 | Notices `fields_not_sent`, `too_many_fields`, `files_without_record`, `deleted_pipelines`, `deleted_stages`. "a field the vendor sends only when asked is left out and counted (V8)", "a page of fields with more columns than a page may have is cut and counted (V8, V11)", "a file without a record is left out and counted; one with several hangs on the work (V8)", "orders stages by their place, not by their id, and leaves out and counts deleted ones" |
| V9 | `askByStart`. Describe "lists read by offset (V9)"; the kit's `row-deleted` (leads, archived leads, notes, files) and `three-pages` (persons, 3 pages) |
| V11 | (a) describe "rate headers (V11)": rows and wait together for every object, and the read waits; (b) "standard fields come first over all pages of a list, and what is over 500 is counted (V8, V11)"; (c) keys are at most 13 characters, and the runner checks them; (d) "and no other source can take its connector (V11)" |

I also put 23 faults into the source, one at a time. At first two went unnoticed (a 403 between two pages of the same lines; a list of deals that repeats its cursor), and a third (the size of a page of deals) was caught only by a test that was itself wrong. Tests were added or corrected, and those three are now caught. The container restarted during such a trial and left one fault in the file; I restored it, checked the source against all 23 original lines, and ran everything above after that.

Runner changes: none.

Kit changes: none.

Changes to the fake (`fakes/pipedrive.ts`):

- `pipedriveFake` is new: the objects, pipelines, users and files the source must give. `pipedriveVendor` stays as the connector's tests use it.
- `pipedriveFake` has 510 more archived leads, so that list has two pages and a row deleted between them is tried.
- An added field always gets a code of 40 characters. From the hundredth on it had 41, and the fake then called it a standard field.

Deviations:

- Activities and notes always get the columns `deal_id`, `lead_id`, `person_id` and `org_id`, and every object gets `id`, also when the vendor's list of fields does not name them. The brief says "from the field lists"; the fake's list for notes names neither the deal nor the lead.
- A field marked `is_optional_response_field` gets no column, because the npm package says the vendor does not send it by default. It is counted. Reading such fields would need `include_fields` in the connector.
- Date ranges, times and time ranges get a column for each part, as addresses do, instead of one JSON text.
- A note with `active_flag` false counts as deleted, by the npm package's description. The brief names `is_deleted` only.
- The label of an object is its key: Pipedrive names no objects, and the catalogs are protected here.
- The file has 960 lines, so it is a long example for later vendors. About half is Pipedrive's fields and values.

Not confirmed, for the live check (S09); the head of the file lists them with what is done about each. The first four to look at:

- whether `/personFields` says `emails` and `phones`, or `email` and `phone` (both are read);
- the form of custom fields on leads;
- which columns of activities stay empty, since fields come from version 1 and rows from version 2;
- whether `/deals/products` gives the lines of archived deals.

Known limit: a deal or lead taken back from the archive after its normal list was read is missed by that read. Its update time should move, so the next read of changes should have it; that too was not seen live.

Skipped: no live call, as the brief says. Its test and its `docs/HUMAN_TODO.md` entry belong to S09 and S10, and that file is protected here.

Rule 14: no new search. S01 found the npm package `pipedrive` 43.0.2 (MIT); its types were read again outside the repository for field types and names. It brings its own HTTP client, so it cannot go through the gate. Nothing was copied or installed; `zod` was already a dependency.

UI deferred: none.
