# TIMPV1S06 · The Pipedrive source; KIMP20 to KIMP22

## Gate note (chain C, differences 5 and 8)

The gate runs the step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint` and
`--only check`. It asks for proof of one full `pnpm verify` (about 1,150 to 1,370 s here):

- Run it **once, last**, in the background, after everything else passes (`pg_ctlcluster 16 main start`
  first). Run it again only if a file changed after it. A failing test is not `exit 0`.
- Right after it ends: `cp .tmp/verify/vitest.json .tmp/timpv1-verify-TIMPV1S06.json`. The gate reads the
  copy: no failed test, and a passing entry for `packages/server/test/intake/sources/pipedrive.test.ts`.
- Write `Verify: exit 0 in <s> s` at the start of a line of your report, with the file and test counts.
- One known failure is not this track's: `packages/server/test/limits/import-start.test.ts` can fail 9 of 9
  with 404 on a new database (chain B's pull request 103 repairs it). Never repair, change or skip it. If it
  is the **only** failing file, write the true exit code instead, exactly
  `Verify: exit <code> in <s> s, only packages/server/test/limits/import-start.test.ts failed`; the gate
  accepts that line when the copy agrees, and never `exit 0` beside a failure.
- If only test files outside this track fail, run those files alone. If they pass, run the full verify once
  more and name both runs in the report. The gate still wants a clean copy, or the known failure alone.
- **Reviewer:** no change, no full run. A change only under `packages/server/src/intake/sources` or
  `packages/server/test/intake/sources`: the step's tests and the three `--only` phases. A change to
  `call.ts`, `connectors/types`, features.ts, the catalogs, `registry.test.ts` or `oauth-fake.ts`: a new full
  run, with a new copy and a new line in the step's report.
- Leave no vitest or verify process running that you started.

## Outcome

The source `pipedrive` reads everything the design names as tables of text cells, and the kit proves it:
every row once with a stop after every page (KIMP20), only reading (KIMP21), no secret (KIMP22). It is the
example every later vendor track copies. Everything runs against the fake; no live call, no key.

The spec (`autobuild/SPEC.md`) and design section 4 are extended by the lines V1 to V11 of
`docs/design/part-40-sources-review.md`, section 1. Where they differ, the V line wins. Your report has
a table with one row per V line this step carries: `| V1 | where it is, and the test that proves it |`.

## Read

- autobuild/SPEC.md Q40.207; docs/design/part-40-sources.md sections 4, 7 (Pipedrive, "Choices that need a
  word"), S10, S11; docs/design/part-40-sources-review.md section 1 (V1, V6, V8, V9, V11)
- autobuild/reports/TIMPV1S01.md, section "Pipedrive facts", and TIMPV1S05a.md
- packages/server/src/intake/sources/ (all files); packages/server/src/connectors/types/pipedrive.ts
- packages/server/test/intake/sources/: fakes/pipedrive.ts, fakes/sample.ts, kit.ts, cases.ts

## Owns

- packages/server/src/intake/sources/pipedrive.ts (new); one import line in index.ts
- packages/server/test/intake/sources/pipedrive.test.ts (new); fakes/pipedrive.ts
- repairs with a test each in run.ts, cells.ts, define.ts, wait.ts, answer.ts and
  connectors/types/pipedrive.ts (`Runner changes:`), and repairs or additions in kit.ts, breakers.ts and
  kit.test.ts (`Kit changes:`), or "none"; no case is loosened, and the reviewer checks each line
- docs/DECISIONS.md: `- TIMPV1S06:` lines in the track's section

## Do not change

`cases.ts`, S02's tests, `table.ts`, `call.ts`, `registry.ts` (protected).

## Interfaces

`defineIntakeSource({ key: 'pipedrive', feature: 'intake.pipedrive', connectors: ['pipedrive'], kind: 'crm',
params: [], pace: { minIntervalMs, pageSize: 500, maxCalls: 1, timeoutMs: 10_000 }, ... })`.

- **`account`** (V6): `company_id` and `company_name` of the token's own user, as text; null when missing.
- **`objects`**: `organizations`, `persons`, `deals`, `leads`, `activities`, `notes`, `products`,
  `deal_products`. `changes` is `since` where the vendor filters by time; `deal_products` is `full`, unless S01
  confirmed that a changed line moves its deal's update time.
- **`fields`**: from the field lists. A standard field's column is the vendor's key, a custom field's its
  label (S10), made unique. Options and references are filled. Activities use version 1; leads get the
  custom fields of deals, and their labels from the lead labels. Money gives an amount and a currency
  column. An email or phone list gives the first (primary) value in its own column and the whole list in a
  second one, so nothing is lost. An address gives its text and its known parts. A type that is not known is
  `other`, as JSON text. One call a page: for leads first the lead fields, then the labels as the options of the
  label field, then the custom fields of deals. Standard ones come first, and `joinFields` of S02 makes the
  names unique over all pages and cuts at 500 with a notice (V11, V8).
- **`read`**: cells follow the saved `fields` only. The cursor is the source's own small JSON text (part, vendor
  cursor or start, the id of the last row); it is checked again when it comes back, and nothing in it
  can name a path. A cursor the vendor refuses with 400 is `cursor_expired` (V1). A 403 on a list that
  already gave a page in this read is `rate_limited`, because Pipedrive answers overuse with 403 in the end;
  a 403 on the first page is `not_allowed`. Both are tested.
  - A row with `is_deleted` true goes to `deleted`, not into the table.
  - `deals` and `leads` read the normal list, then the archived one, with a column that says which. The
    archived leads have no filter by time: rows older than `since` are left out here.
  - `updated_since` is written without parts of a second.
  - Lists read by offset (leads, archived leads, notes, files) start one row early and compare that row's
    id with the cursor's; a difference, or no such row, is `cursor_expired` (V9). The extra row is not
    handed on. They ask for `min(size + 1, the vendor's maximum)`, so that size 1 still moves on.
  - `deal_products`: two kinds of page take turns, one call each. The first reads up to 100 deals (archived
    ones too), puts their ids into the cursor and is empty; the next read the lines of those ids by `deal_ids`,
    until the vendor's cursor for them ends.
  - Converted leads are left out by the vendor. The interface cannot count what was never sent: a notice
    is given only for what the source itself leaves out.
- **`pipelines`**: one call a page: the first lists the pipelines, keeps ids and names in the cursor and is
  empty; each next page reads the stages of one pipeline and gives it whole, stages in order; won and lost are not stages at Pipedrive but the deal's status,
  so every stage is `open`; a decision line. **`users`**: inactive ones too. **`files`**: names, sizes and the
  record they hang on; no `file` member.
- `waitMs` passes from the operation to the page. The file's head repeats the `Not confirmed` facts it uses.

## Done when

- `sourceCases(pipedrive, fake)` passes with every case id; the sample and the breakers still pass
- `.tmp/intake-sources/pipedrive.json`: `missing`, `repeated`, `badRequests`, `badBuilds`, `found` 0, and `stops` at
  least `pages`; the report quotes the figures as KIMP20, KIMP21, KIMP22
- a describe per object with expected cells written out by hand (not computed by the code under test),
  and describes `archived`, `pipelines`, `users`, `files`, `rate headers` and `registered` (the only source; its
  feature is `intake.<key>`; every operation begins with `import_`)
- lists read by offset: tests for `too_large` down to size 1 that still moves on, and for a tail deleted
  between two pages
- V1, V6, V8, V9, V11: a test and a report row for each
- the report has `Kit changes:` and `Runner changes:`; the decisions lines are written
- the three `--only` phases exit 0; last, one full `pnpm verify` as in the gate note

## Out of scope

Which object becomes which record type (S9: said by profiles, never by code here); staging; file bytes;
participants of deals (one call each); mail; the live check (S09).
