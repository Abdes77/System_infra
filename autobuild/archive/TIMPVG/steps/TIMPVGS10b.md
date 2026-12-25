# TIMPVGS10b · What a wrong looking sheet does is said; built-in texts from the catalog

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants all of packages/server/test/intake/sources, packages/server/test/connectors and the i18n and config tests passed, the type check of the test files you changed, and the three phases:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`. The typecheck leaves test files out: check yours with a `tsc` command like the one in autobuild/steps/TIMPVGS09.md.

**No full `pnpm verify` in this step**: the run of TIMPVGS10, which comes next, covers it (order 159). Stop what you started.

**Reviewer.** You did not see the work and you are asked to break it. Run the step's tests, take each repair out by itself and see red, and read made-up sheets against each new notice: also sheets where it must stay silent, since a notice that cries at every sheet is not read. For S6: random sheets with
long blank stretches, at several page sizes, against a plain reading of the same rows: no row lost, none twice. After a change of yours to a file under a `src` folder: the gate's tests and the phases again.

## Outcome

An import that would look right and be wrong says so. Every built-in text of the two sources stands in the catalog.

## Read

- `git show 80fe906a5eeaa3a738d83adb1d34895321089574:autobuild/handoff/reviews/timpvg-fable-s09.md`: S1, S2, S3, S5, S6, N1 to N9 and "Where the builders' reports are wrong" (its experiment file is in `timpvg-s09/` beside it)
- packages/server/src/intake/sources/google-sheets-cells.ts, google_sheets.ts, google_contacts.ts, define.ts (`SourceNotice`, `SourceObject`), and what run.ts checks of notices and labels; their tests; packages/server/src/connectors/text.ts and connectors/locales/en.json; `connectors` in packages/i18n/locales/en.json and ar-XB.json

## Owns

- packages/server/src/intake/sources/google-sheets-cells.ts, google_sheets.ts, google_contacts.ts and their tests, google-harden.test.ts, the two fakes
- the keys below in packages/i18n/locales/en.json and ar-XB.json (made the way the repository makes ar-XB) and in packages/server/src/connectors/locales/en.json; what the i18n checks ask for
- `- TIMPVGS10b:` lines in docs/DECISIONS.md; autobuild/FINDINGS.md; autobuild/handoff/TIMPVG/NOTICES.md (new); a corrected sentence each in autobuild/reports/TIMPVGS09.md and TIMPVGS09.review.md

## Do not change

connectors/call.ts, packages/egress, TIMPV1's files (define, run, kit, cases, pipedrive).

## Interfaces

A notice is a code, a column and a count, never a cell's text. The codes that exist stay as they are.

- **S1, the header.** A title row with two filled cells (`Customer list`, `exported 2026-01-01`) is taken as the header without a word, and the real header becomes a record. When a row below the chosen header, within the first rows that are asked anyway, has more filled cells, `fields` and the first
  page of `read` give the notice `header_not_sure` with a count. The choice of the header does not change. No more calls.
- **S2, contacts.** A 200 with `{}` in the middle ends the read as complete (2 of 500 people, `done`). With a page token used and neither rows, nor next, nor sync token in the answer: `bad_answer`. A last page that is only a sync token stays good. This replaces the known limit in the head of the file and in DECISIONS.
- **S3, cells that change their meaning.** Each with a notice that counts and names the column, as `time_cut` does: a `TIME` outside 0 to 24 hours given as a number; a `DATE` out of range given as its bare serial; a percent given as a fraction (`50%` as `0.5`): one notice for the column, since the value is right and only
  the unit is lost. Leading zeros that are dropped today (`-007`, `007.50`, `01,234`): keep the shown form where it is plainly the same number, else a notice; say which you chose and why.
- **S6, blank stretches.** A tab of one column with a grid of 2,000,000 rows and 50 filled ones costs 2,001 pages and 4,004 calls. The grid does not tell where the content ends, so stopping early would lose rows without a word: do not. Instead, after a page without a filled row ask for a longer stretch (for
  example twice as long, up to a bound you set; Google leaves blank rows out of an answer, from the notes), hand on no more rows than a page may have, and go on after the last row handed on; `too_large` goes back to the small size. The cursor keeps its form or says the stretch. Bounds: `PAGE_CELLS`, the connector's
  check of a range, the runner's limits. Write the calls before and after. If it cannot be done without loss, leave it and say in DECISIONS why.
- **Texts.** `'Contacts'` and `'Labels'` in google_contacts.ts come out of the catalog of the server (`connectorText`), and the same two stand under `connectors.google_contacts.objects.contacts` and `.contact_groups` in both locales, so that a screen can translate them by the object's key; define.ts stays as it is.
  `connectors.google_sheets.importNote`, word for word: "If someone moves or deletes rows in the sheet while it is being imported, a row can be missing without a message. Do not edit the sheet during an import, or run the import again afterwards."
- **Every notice code** the two sources can give has a text in both locales, `connectors.importNotices.<code>`: one plain sentence for the person who runs the import, with `{{count}}` where it helps. A test takes the list of codes out of the source files and fails when one has no text.
- **autobuild/handoff/TIMPVG/NOTICES.md**, at most 80 lines, for the track TIMPVW, whose screens show them: each code, which source and question gives it, what the person should do, its key; the two object keys and `importNote`; what TIMPVW has to bound or know (N1, N2, N3, N4, N7, N8, the restart with the
  stopped read's `size` after `too_large`, `row_repeated`).
- **FINDINGS**: the limit of 1,000 characters for a number format is a judgement, no real sheet was ever seen, look at it with the first real one; N5 (what characters a real page token has). Correct where the reading says that TIMPVGS09.md (row H9, known limits) and TIMPVGS09.review.md ("all 2,495") are wrong.

## Done when

- each repair has a test that is red without it, and the report says so for each; the figures of KIMP20 to KIMP22 of both sources stay at 0
- NOTICES.md has every code; S1, S2, S3, S5 and S6 are each answered in the report: built, or refused with the reason that also stands in DECISIONS
- the three phases pass; no full run (gate note)

## Out of scope

A screen; other fields of a contact, merged cells, links behind a text, notes and images (N2, N3): they are named, not built.
