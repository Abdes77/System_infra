# TIMPVGS11 · Documents

## Gate note

Only documents change, so no full `pnpm verify`; `node tools/verify.mjs --only check` must pass. Sections are added at the end of a file (or
after the last line of the list named); no line of another track is changed or removed: the gate compares with the last commit of TIMPVGS10, so a sentence
written in this step may still be corrected.
**Reviewer.** Read each sentence against the code and correct it. Rerun only the check, and only if you changed something.

## Outcome

Someone who did not build this can run it, switch it on, and knows what was never tried against Google.

## Needs of TIMPV1

Nothing. Its sections "Reading from a connected platform (track TIMPV1)" in docs/ARCHITECTURE.md and "Data from a connected platform (track TIMPV1)" in
docs/THREAT_MODEL.md are there: point to them and do not repeat them.

## Read

- autobuild/SPEC.md; autobuild/reports/TIMPVGS01.md to TIMPVGS10.md with 05a, 08a, 10a, 10b and 10c, and the `.review.md` of each; docs/DECISIONS.md section "Final build, track TIMPVG"
- packages/server/src/connectors/types/google.ts, packages/server/src/intake/sources/google-sheets-cells.ts, google_sheets.ts and
  google_contacts.ts: the code wins over a report
- docs/HUMAN_TODO.md section "Part 40: switching in (imports)"; the last sections of docs/ARCHITECTURE.md and docs/BUILD_REPORT.md

## Owns

docs/ARCHITECTURE.md, docs/BUILD_REPORT.md, docs/HUMAN_TODO.md (added lines), one row in docs/HOWTO.md "Commands", `- TIMPVGS11:` lines in docs/DECISIONS.md

## Do not change

Everything else.

## Interfaces

- **ARCHITECTURE**, the list of what the index of `@erp/egress` exports: a new line right after that sentence, the sentence itself unchanged (the gate refuses a removed line): `replacer` is exported too (one search built once, for many texts). It is missing since TIMPVGS10a.
- **ARCHITECTURE** `## Reading from Google (track TIMPVG)`: the two connectors and sources, one Google app with one scope per connection, how a sheet is
  read (the tab found by its id, one call for cells and formats, header and last-row hash, no text of the customer's in a cursor, never past the grid), how contacts are read (page token, mark and its version, 7
  days), what a cell looks like, what is left out, what each code means to a person, the known limits
  (a row moved or deleted while the sheet is read, reports of TIMPVGS09; a sheet that changes by itself, a row too large alone, links and chips behind a text, a size lowered in the middle of a read of contacts, one Google quota for
  all workspaces, a removal that leaves the grant at Google standing, no pace between the pages of `objects` and `fields`).
- **HUMAN_TODO**, in the part 40 section, ids `12.TIMPVG-3` to `12.TIMPVG-8` (1, the rule that no workspace gets the keys before TIMPVH, and 2, the quota, are there since
  TIMPVGS05a), in its form with a `Confirm:` line each:
  1. (owner) one Google Cloud project with the Sheets and People APIs on, one web client with the redirect address of `.env.example`, both scopes, the review for
     sensitive scopes, and published: while it is in testing a sign-in ends after 7 days; `OAUTH_GOOGLE_CLIENT_ID` and `_SECRET` set. No restricted scope in the same project.
     The calendar track TSCH2 is to use the same project and the same two variables, not a second pair (Q40.246).
  2. (owner) nobody has read Google's terms for these APIs (our notes name no clause against it): have them read before a customer connects
  3. a test sheet and a test address book, then `pnpm test:live intake-google` with its two variables; what it must settle is the list "Not confirmed"; with the first real customer sheet look also at number formats over 1,000 characters (a judgement, no real sheet was seen). One line of its own, word for word: "whether the real Google answers a stretch of 64,000 rows within 6 s and 4 MiB is unknown; the reader then falls back to smaller questions", to look at in the first real trial, with the figures to read: calls and seconds for a sheet of 100,000 filled rows
  4. after 12.TIMPVG-1: with a test account connect Google Sheets and Google Contacts, remove one: the other still reads, and Google still lists our app until the person
     takes the access away there (we ask Google for no revoke, on purpose); so the last words of 12.TIMP-7 do not hold for Google
  5. a sheet with hyperlinks or person chips: only the shown text is read, not the address behind it; look whether a customer needs it
  6. grant `connectors.core`, `connectors.oauth`, `intake.google_sheets`, `intake.google_contacts` to one test workspace after 12.TIMPVG-1, and to customers only after the others.
     Tell whoever runs an import, in these words: "If someone moves or deletes rows in the sheet while it is being imported, a row can be missing without a message; do not edit the sheet during an import, or run the import again afterwards."
- **Screens owed** (order 79 of 23 December 2026: no rows in `autobuild/UI_DEFERRED.md` any more): a section `## Screens owed` in this step's report, at least 3 lines that start with `- `: the field for 1 to 20 links to sheets, with help for sharing a sheet and for an Excel file in Drive; both
  platforms in the picker; the words for `cursor_expired` ("the sheet was changed while it was read") and for each notice code;
  the sentence of point 6, key `connectors:google_sheets.importNote`, and the texts of the notices: shown by the screen of TIMPVW (chain D's hand-over, order 79), whose list is autobuild/handoff/TIMPVG/NOTICES.md
- **HOWTO**, table "Commands", under the row of `pnpm test:live intake-pipedrive`: `pnpm test:live intake-google` with its two variables, as point 6 of "Add a source to read from" asks
- **BUILD_REPORT** `## Final build, track TIMPVG`: the steps TIMPVGS01 to TIMPVGS11 with their results, KIMP20, KIMP21, KIMP22 and K6 with their readings, the commands that
  prove it, `Not verified` (nothing was checked against Google; the open facts), `Deploy: nothing to migrate, two optional variables; intake.google_sheets and
  intake.google_contacts are granted to no workspace before TIMPVH is in main`,
  `Frozen clauses changed: none`, the open list (the notes N1 to N9 of the stronger reading, TIMPVG-F1 to the last) and that nobody checked anything against the real Google

## Done when

- the four documents have their sections and HOWTO its row; every sentence agrees with the code; no fact is given as checked against Google
- no line of another track is removed; no file outside this track's and TIMPV1's differs from main
- `node tools/verify.mjs --only check` exits 0

## Out of scope

Code, tests, THREAT_MODEL and the rest of HOWTO (TIMPV1S10a wrote the general parts).
