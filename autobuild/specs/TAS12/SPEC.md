# Spec of track TAS12: PDF, Word, e-mail and spreadsheets for the assistant

Part 46, the assistant (`docs/design/part-46.md`; read D13, 4.5, 5.2 (cases 5, 14)). The readers part 40 built are put behind TAS9's interface. Needs: TAS9 (`registerFileReader`), TIMPU1 (`@erp/intake-docs`), TIMPR (`@erp/intake-files`). It does not need the assistant (TAS1). No migration (4675 to 4679 are reserved).
Step ids `TAS12S01` and on. Branch `claude/final-build-tas12`.

Rules that bind every step: `CLAUDE.md`; section 10 (the bar), 13 (models) and 14 (context) of
`autobuild/COORDINATION.md`. Step gates run the step's own checks plus `node tools/verify.mjs --only typecheck`,
`--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
`packages/i18n/locales` in every language file there. Nothing here may stop a hosted app from starting when a variable is missing.
Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

## Where the track starts

- TAS9: `FileReader`, `FileContent`, `registerFileReader`, 8 seconds to read, lines of at most 200,000 characters.
- TIMPU1: `readDocument` gives lines with page and place, tables, notices (`hidden_text`, `encrypted`, …), and pictures of scanned pages (`drawPage`). It reads in a **process of its own**; the one file that may start it in production is its step TIMPU1S14, which waits for the owner's answer to question D12 (`docs/OPEN_QUESTIONS.md`). Until then documents cannot be read in production.
- TIMPR: `readSource` gives the sheets of XLSX, CSV and others as tables.
- Upload kinds: `packages/server/src/files/detect.ts`.

## Requirements

- **Q46.210 Documents.** A reader for PDF, DOCX, EML and HTML through TIMPU1's own runner, never `readDocument` in the server's process. Without a runner allowed in production: `other`, code `reading_off`, and the assistant offers to attach the file. The switch is TIMPU1's; nothing is copied.
- **Q46.211 Scanned pages.** A page without text gives a picture of the page, at most 4 pages of a file to the model; the rest is said.
- **Q46.212 Spreadsheets.** XLSX and ODS as numbered lines per sheet with header; the first 500 rows as lines, the count of all; a table over 20 rows leads to the import (TAS2).
- **Q46.213 Hidden text** never reaches the lines; the notice reaches the answer ("this file holds text that cannot be seen").
- **Q46.214 Uploads.** `message/rfc822`, `text/html` and ODS where missing are allowed for upload; served only as a download, as every kind but pictures and PDF. The existing tests of `detect.ts` get cases, none is changed.
- **Q46.215 Cases** 5 (white text in a PDF) and 14; 60 files of TIMPU1 and TIMPR go through `fileForModel`. Documents: `docs/ARCHITECTURE.md`, `docs/HUMAN_TODO.md` (question D12 also holds this back), `docs/DECISIONS.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Files of TIMPU1 and TIMPR | 100 % of 60 give lines, a picture or a code; 0 with hidden text; none over 8 s | `pnpm test packages/server/test/assistant-files` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |

## What changes for people using the app

With `assistant.files` on and question D12 answered: PDF, Word and e-mail files work; spreadsheets work at once.

## Independent review

Step S04, Opus at high effort. No Fable step: no right changes.

## Frozen clauses changed

None.

## Out of scope

Reading rows out of documents with the model (part 40); PowerPoint; old `.doc`, `.xls`.

## Decisions taken by default

- Until question D12 is answered, documents are attached, not read; spreadsheets do not wait for it.

## Screens for later

None.

## Step outline

Models by section 13: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on
the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TAS12S01 | Spreadsheets | build | Q46.212. `pnpm test packages/server/test/assistant-files` | sonnet, medium | opus, high | Q46.212 |
| TAS12S02 | Documents | build | Reader through TIMPU1's runner, `reading_off`, scanned pages. The same suite | opus, high | opus, high | Q46.210, Q46.211 |
| TAS12S03 | Uploads | build | Kinds, download only. `pnpm test packages/server/test/files` | sonnet, medium | opus, high | Q46.214 |
| TAS12S04 | Harden | harden | Hidden text, hostile files, a read by an agent as the sender. The suites, `pnpm check` | opus, high | opus, high | Q46.213, Q46.215 |
| TAS12S05 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,kpi:k1,kpi:k2 --strict` | sonnet, medium | none | all |
| TAS12S06 | Documents | docs | Q46.215 | sonnet, medium | sonnet, medium | Q46.215 |

Order: S01, S02, S03 beside each other; S04 to S06.
