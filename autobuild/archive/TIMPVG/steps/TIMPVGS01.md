# TIMPVGS01 · What exists already, and the vendor facts of Google Sheets and Google Contacts

## Gate note

The gate looks for the five headings and at least 30 rows with an origin, and runs `node tools/verify.mjs --only check`. No tests, no full
`pnpm verify`: no code changes. **Reviewer:** rerun only the check, and only if you changed something.

## Outcome

Your report, `autobuild/reports/TIMPVGS01.md`, says for each need of this track which code or package already does
it, and gives Google's facts as two tables with their origin. The builders of the next steps work from it.
No code is written in this step.

## Read

- autobuild/RULES.md; autobuild/SPEC.md (all, 80 lines)
- docs/design/part-40-vendors/google-sheets.md sections 3.1 to 3.8, and google-contacts.md sections 3.1 to 3.9
- docs/design/part-40.md sections 13.1 and 13.2; docs/design/part-40-sources.md sections 4, 6.5 and 7
- autobuild/steps/TIMPVGS02.md to TIMPVGS08.md: what they rest on is what you check
- packages/server/src/intake/sources/ (define.ts, cells.ts, answer.ts, run.ts); packages/scheduling/src/time.ts
- the types of `@googleapis/sheets` 18.3.0 and `@googleapis/people` 12.0.1 (Apache-2.0, made by Google from its own
  API description): `npm pack` them into your scratch folder, unpack each into an empty folder, and read
  `package/build/v4.d.ts` and `v1.d.ts`. Search them for the types and parameters you need (`Schema$GridData`, `Schema$CellData`,
  `Schema$Person`, `Params$Resource$People$Connections$List`, ...), never whole. Copy nothing; add neither to the repository

## Owns

- autobuild/reports/TIMPVGS01.md; `- TIMPVGS01:` lines in docs/DECISIONS.md, section "Final build, track TIMPVG"

## Do not change

Everything else.

## Interfaces

Google's documentation sites cannot be reached from this machine and nothing here calls Google. So a fact has one of
three origins, and nothing may be written as checked against the live service:

- `note`: a line of the two vendor notes marked [S], or the types of the packages above (name the package)
- `memory`: known, but no source opened here says it; also every note line marked [M], [T], [G] or [D]
- `not confirmed`: sources disagree or nothing is known

The report has these headings, word for word:

1. `## What exists`: a table `| Need | What does it | Where | Used by |`. At least: the outgoing call and its gate;
   OAuth 2 with refresh and revoke; reading an answer safely; cells, unique columns, times; the runner, the kit and its
   OAuth stand-in; local time to UTC (`zonedInstant` of `@erp/scheduling`, already a dependency of `@erp/server`, takes
   hours and minutes); A1 ranges; sheet serial numbers to dates; phone numbers. For the last three look on npm too
   (builder rule 14). A few lines of our own are right for A1 ranges and serial numbers unless a small, maintained
   package with an allowed licence does exactly that: say which you looked at and why not.
2. `## Google Sheets facts` and 3. `## Google Contacts facts`: tables `| Fact | Value we build | Origin | Used in |`.
4. `## Not confirmed`: the list a live check has to settle, each with what our code does if it is wrong.
5. `## Plan changes needed`: what in TIMPVGS02 to TIMPVGS08 contradicts a fact, with file, line and the correction, or `none`. The
   orchestrator stops after this step and corrects the briefs from this list, so write each so that it can be put in as it is.

Facts of Sheets to cover: host, scopes accepted by `spreadsheets.get`, OAuth addresses; `ranges` repeated; `fields` makes
`includeGridData` ignored; order of `data[]`; with `ranges`, `sheets[]` holds only the tabs
asked for (the types: "returns only the portions of the spreadsheet that intersect the requested ranges"); `startRow`, `startColumn` and `sheetId` left out when 0; trailing empty
cells and rows left out; default `effectiveFormat` left out; `numberFormat.type` values; serial numbers and day 0
(30 December 1899); a range that starts outside the grid, one that ends outside, an unknown tab; `sheetType` values; a
custom zone such as `GMT-07:00`; an Excel file in Drive (400 `FAILED_PRECONDITION`); no account call with this scope;
60 reads a minute per person, 300 per project; refused with 429; largest answer advised.
Facts of Contacts to cover: host, scope of each call used, its class; page sizes; which parameters must match with a page
token or sync token (does `pageSize` count?); how long and of which signs the two tokens are; life and expiry of the sync token (400 or 410); a deleted person's
answer: does it carry `metadata.sources` with the id; `people/c<number>` as the decimal form of the hexadecimal
source id; whether `people/me` answers with `contacts.readonly` alone; `primary` and `sourcePrimary`; partial dates; the
default `sources`; 90 reads a minute; the extra quota of a first page; 403 for overuse; system groups.
For both: whether revoking the token of one connection ends the person's whole grant to our app, and so the other Google
connections too (from memory it does): it belongs in "Not confirmed".

## Done when

- the five headings are there, each fact above has a row, and every row has one of the three origins
- no sentence says or implies that Google was asked
- `node tools/verify.mjs --only check` exits 0

## Out of scope

Code, tests, documents, the live check (TIMPVGS10).
