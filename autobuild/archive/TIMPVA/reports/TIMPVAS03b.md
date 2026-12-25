STATUS: DONE

# TIMPVAS03b · The list of files

The member `files` of the source `airtable`. The kit passes with the whole fake for the sign-in and for the token.
No full `pnpm verify`: as the gate note says, the run at the end of TIMPVAS04 covers this step's files on one
commit with those of TIMPVAS03a, TIMPVAS03 and TIMPVAS04a (order 159). Nothing is committed.

## What exists

- `airtable.ts`: a section "the list of files" (cursor, stage 1, one page of a table), the member `files`,
  lines in the head (cost, how the list works, the limit of `n`).
- `airtable-cells.ts`: `attachmentsOf` answers `{ files, broken }`.
- New: `test/intake/sources/airtable-files.test.ts` (53 tests: `files`, `sizes`, `offsets`, `gone`, `cursors`,
  `pace`). `airtable.test.ts` takes the whole fake. `airtable-cells.test.ts` follows the new answer, one test more.
- `docs/DECISIONS.md`: the lines `- TIMPVAS03b:`. The fake is unchanged.

## Lines of TIMPVAS03 (and 03a) changed

- `airtable.ts`: the head line "What lists cost: ..." is extended; the import of `airtable-cells.ts` names
  `attachmentsOf`; `SourceContext` and `SourceFile` are added to the import of `define.ts`. `objects`, `fields`,
  `read` and the helpers are untouched.
- `airtable-cells.ts` (TIMPVAS03a): `attachmentsOf` (comment, return type, loop, return).
- `airtable-cells.test.ts`: the test "lists attachments of the fields asked for".
- `airtable.test.ts`: the two lines of the fake without files and their comment are gone, `sourceCases(airtable,
  airtableFake)`, `fake` is `airtableFake` in the helpers and the token entry; in `registered` the title
  ("... users or bytes") and the list without `'files'`.

## Done when

Run in /home/user/va-s03b after the verify in /home/user/System_infra had ended, after the last edit.

- The gate's test command (`vitest run packages/server/test/intake/sources packages/server/test/connectors`
  with its check of the describes): exit 0; 1,843 tests in 36 files, 1,843 passed, 0 failed, 0 skipped or todo.
  `airtable.test.ts` 143, `airtable-files.test.ts` 53, `airtable-cells.test.ts` 119, `airtable-connector.test.ts`
  86, `airtable-fake.test.ts` 46.
- Figures of the sign-in (`.tmp/intake-sources/airtable.json`): rows 485, missing 0, repeated 0, pages 8, stops 16,
  requests 581, badRequests 0, badBuilds 0, planted 3, found 0.
- Figures of the token entry (printed by `-t 'token entry'`): rows 485, missing 0, repeated 0, pages 8, stops 16,
  requests 581, badRequests 0, badBuilds 0, planted 3, found 0.
- No fake without files: the gate's text check exit 0. DECISIONS lines: exit 0. The gate's `tsc` line: exit 0.
  Files outside the track: exit 0.
- Typecheck: `verify: pnpm typecheck ok` (48 of 48 tasks). Lint: `verify: pnpm lint ok` (6,729 files; the
  warnings it prints are none of this step's files: `biome check` on them has nothing to say).
  `node tools/verify.mjs --only check`: `verify: ok`.
- In the gate's command "typecheck and lint side by side" the lint was killed once for lack of memory (exit 137)
  while other agents' tests ran; it passed when run alone.

No fault was planted on purpose in the source to see a test go red; that is left to the review.

## Deviations

- Stage 1 asks the member `objects` for the next base (a cursor of `objects` made of the place, `ctx.call`
  watched for the answer of `import_tables`). The bases are left out and counted by the same code, and `objects`
  was not touched. A repair of `objects` by a review therefore also holds for `files`.
- Notices of one table carry `object`; those found while a base is listed are counted by code only (1,000 tables
  must not pass the limit of notices of a page).
- Not named by the brief's table: an attachment field with an id the cursor cannot keep is `field_broken`; a
  table without attachment fields when asked again is `table_not_readable`; an attachment whose id would pass the
  runner's 500 characters is `file_broken`; a page that answers with the offset just used is odd
  (`table_not_readable`); `too_large` or `unavailable` of the second `import_tables` are `table_too_large` and
  `table_unavailable`.
- The notices `table_*`, `file_broken`, `files_left_out` have no catalog text here: no screen shows them yet
  (TIMPVW and the screens; a line in DECISIONS).

Existing code (rule 14): nothing searched, the step is this product's own mapping. No dependency added.

Skipped: none. No live check belongs to this step.

## Added by the track session (25 December 2026)

This step was built beside the review of TIMPVAS03 and joined afterwards. The first gate failed for the join: a test that review had added to airtable.test.ts used the constant `fake`, which this step replaces by `airtableFake` (1 of 1,850 tests, ReferenceError). Only that line was changed; both sets of lines in docs/DECISIONS.md were kept. The independent review checks the joined files.
