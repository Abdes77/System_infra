# Spec of track TIMPR: reading files (`@erp/intake-files`)

Part 40 (`docs/design/part-40.md`): the code that turns a file a customer has (a CSV in any
dialect, an Excel workbook, an address book, a JSON file, a zipped export of another system) into
tables of text cells, inside fixed limits. The design holds the exact names and shapes (section
14.1 and 14.2, decision M14) and this spec points at them. Step ids are `TIMPRS01` to `TIMPRS09`.
No migration, no online step, no procedure, no screen. Branch `claude/final-build-timpr`. Needs:
nothing; the track starts on `main` as it is. The chain rules of this track are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

Words: a *table* is a `SourceTable`, a *bundle* a `SourceBundle` (design 14.1). A *reader* turns
the bytes of one format into a bundle. A *limit* is a member of `ReadLimits`.

## Where the track starts

- No package `packages/intake-files` exists, on `main` or on any branch. New packages are listed
  in `tools/checks/layout.mjs` and `.dependency-cruiser.cjs` (see `packages/stock`).
- `fflate` and `file-type` are in the catalog of `pnpm-workspace.yaml` and used by
  `packages/print/src/xlsx.ts` (which writes workbooks) and `packages/server/src/files/detect.ts`.
  `papaparse`, `read-excel-file`, `vcard4`, `chardet` and `iconv-lite` are not installed yet;
  their licences on 21 December 2026 are in design 13.2.
- `parseCsv` of `packages/server/src/procedures/csv.ts` reads the app's own export format only
  and stays as it is; this track does not touch that file.
- Track TIMPK builds `@erp/intake` at the same time, on another branch. The two packages share
  only the three types of design 14.1, which each declares itself; neither imports the other. Do
  not create `packages/intake`.
- Nothing in the workspace uses the package yet: TIMPP and TIMPS will.
- `pnpm verify` takes 1,150 to 1,370 s on a track's machine (`autobuild/CHAIN_D.md`, "Gates").

## Requirements

- **Q40.20 The package.** `packages/intake-files` (`@erp/intake-files`), entry `src/index.ts`,
  Node only. The layout check lists it; the dependency rules let it import no workspace package
  and let no app and no browser-side package (`@erp/blocks`, `@erp/ui`, `@erp/builder`) import
  it. Each new npm package is added to the catalog after the first step confirmed that it does
  the job, is maintained and has an allowed licence (builder rule 14, `pnpm check:licences`);
  where one does not fit, another allowed one is taken and one line in `docs/DECISIONS.md` says
  why. No reader of a format is written by hand where a fitting package exists.
- **Q40.21 The table shape and the result.** `src/table.ts` declares `Cell`, `SourceTable` and
  `SourceBundle` word for word as design 14.1. `readSource`, `ReadResult`, `ReadLimits` with its
  defaults, `ReadErrorCode`, `ReadNotice` and `ReadNoticeCode` exactly as design 14.2. Every
  table a reader returns obeys the rules of 14.1 (row length, column names, the fixed text forms
  of numbers, dates and booleans).
- **Q40.22 The kind of a file** as design 14.2: from the bytes for zip and xlsx, from the
  content for the text formats, the name as a hint between text formats only.
- **Q40.23 CSV.** Separator, quotes, line ends, byte order mark, guessed encoding with its
  notice, header row, renamed headers, rows of uneven length padded or cut with the notice
  `ragged_rows`, the table's name.
- **Q40.24 Excel.** Every non-empty sheet a table; stored values only and never a formula
  evaluated; `formula_without_value`; dates and numbers in the fixed text forms whatever the
  workbook's display format; merged header cells give their text to the first column and
  `column_<n>` to the rest; `encrypted`; `.xls` is `unknown_format`.
- **Q40.25 vCard.** Versions 2.1, 3.0 and 4.0, folded lines, quoted-printable and other
  charsets of 2.1, several cards in one file, the fixed columns of design 14.2.
- **Q40.26 JSON.** The two shapes of design 14.2, the union of keys, one level of flattening.
- **Q40.27 Zip.** Entries read by their own kind, the table names, skipped entries and nested
  archives with their notices, nothing written to disk, no path followed.
- **Q40.28 Limits.** Each member of `ReadLimits` is enforced before the memory it protects is
  used: the unpacked size and the entry count are checked while unpacking (a small archive that
  unpacks to more than the limit ends as `unpacked_too_large` after at most the limit was held),
  rows and cells while reading. A caller's `limits` may only lower a default.
- **Q40.29 It never throws for bad input.** Every failure of reading is a `ReadErrorCode`; a
  package's own exception is caught and mapped. Proven with generated damage (KIMP10).
- **Q40.30 Proof.** `packages/intake-files/test/` with `test/fixtures/` made by a script in the
  package (`test/make-fixtures.ts`, so that no binary file of unknown origin is committed, and
  small): for each format at least 12 fixed files with the bundle expected, among them
  semicolon and tab files, Windows-1252 and UTF-16 files, a workbook with dates, formulas and
  three sheets, an address book of each version, a zip of an export with folders; the hostile
  set (an archive that unpacks to more than the limit, an archive with 5,000 entries, a
  workbook over the row limit, an encrypted workbook, a cut-off file of each format, a CSV with
  one 10 MB cell, cells that begin with `=`, `+`, `-` and `@`, which are kept as text and
  never evaluated); and 2,000 generated damaged copies of the fixed files (bytes flipped, cut
  or repeated, seeded), each of which must end as a bundle or an error code within 5 seconds
  and 512 MB.
- **Q40.31 Documents.** `docs/ARCHITECTURE.md` (the package in the package list, one section
  with the limits), `docs/BUILD_REPORT.md`, `docs/HOWTO.md` ("Read a file of a new format in
  intake"), `THIRD_PARTY.md` only if a file was copied.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KIMP10 readers | 100 % of the fixed files give the expected bundle; 100 % of the hostile files give the expected error code or bundle; 0 exceptions and 0 runs over 5 s or 512 MB among the generated damaged files | `pnpm test packages/intake-files` (the run prints the three figures) |
| K6 bundle | not worse than at the start (no app may import the package) | `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing. The package is used by the server side of intake (TIMPS).

## Frozen clauses changed

None.

## Out of scope

- What the columns mean, the plan, transforms (`@erp/intake`, TIMPK). Profiles (TIMPP).
- Uploading, scanning for malware and storing the file (T03 exists; TIMPS wires it).
- The old `.xls` format, Numbers and OpenDocument files, PDFs, Word files and pictures (TIMPU).
- Neutralising cells that begin like a formula for a later export: that is `neutralise` of
  `procedures/csv.ts`, applied by the server at the hand-over. Here they are kept as text.
- Any screen (builder rule 16).

## Decisions taken by default

- Everything is read in memory inside the limits; no streaming reader in version 1. The limits
  of design 14.2 keep one read under about 512 MB.
- A file that is partly readable is read as far as its format allows, with notices; a file that
  breaks a limit is refused as a whole.

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions. The gates
follow `autobuild/CHAIN_D.md`, "Gates".

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPRS01 | Package skeleton, the packages chosen | build | `packages/intake-files` with `package.json`, `tsconfig`, entry, the layout and dependency lines; each npm package tried on one real file of its format and added to the catalog with its licence, or replaced with a line in `docs/DECISIONS.md`; `src/table.ts`, the result types and `readSource` answering `unknown_format` | opus, medium | opus, medium | Q40.20, Q40.21 |
| TIMPRS02 | Fixtures first | test | `test/make-fixtures.ts` and the fixed and hostile files of Q40.30 with their expected results, failing until S03 to S07 | opus, high | opus, high | Q40.30 |
| TIMPRS03 | The kind of a file, and CSV | build | `kind.ts`, `csv.ts`, their fixed files passing | opus, high | opus, high | Q40.22, Q40.23 |
| TIMPRS04 | Excel | build | `xlsx.ts`, its fixed files passing | opus, high | opus, high | Q40.24 |
| TIMPRS05 | vCard and JSON | build | `vcard.ts`, `json.ts`, their fixed files passing | opus, medium | opus, medium | Q40.25, Q40.26 |
| TIMPRS06 | Zip bundles | build | `zip.ts`, its fixed files passing | opus, high | opus, high | Q40.27 |
| TIMPRS07 | Limits and errors | build | Every limit enforced as Q40.28 says, every exception mapped; the hostile set and the generated damage of KIMP10 passing | opus, high | opus, high | Q40.28, Q40.29, Q40.30 |
| TIMPRS08 | Harden: independent review | harden | An agent that did not see the work (opus at high; the line in `autobuild/FABLE_OWED.md`) reads the package as an attacker with a file: memory, time, archive tricks, formulas, names; its findings repaired with a test each | opus, high | opus, high | Q40.20 to Q40.30 |
| TIMPRS09 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; KIMP10 and `pnpm kpi:k6 --gate` in the report; the lines of Q40.31 | sonnet, medium | sonnet, medium | all |

Order: as numbered.
