# Spec of track TIMPU: documents in the import

Part 40, documents (`docs/design/part-40-documents.md`; decisions D1, D13 to D17; sections 3, 4, 5,
8 and 10.3) and the core it joins, `docs/design/part-40-core.md`. The server side: a document or
pasted text joins an import project, is read exactly at once, the person sees what the AI would read
and agrees, the reading runs in the background, and the rows land in the project's staging with
their places, where the core's preview takes over. Step ids are `TIMPUS01` to `TIMPUS10`. Migration
`4050_intake_documents.sql` (block `4050` to `4059`), no online step, no screen. Branch
`claude/final-build-timpu`. Needs: TIMPU2, TIMPS1 and T13F in `main` for steps S01 to S05, and TIMPS
from step S06 on. TIMPU3 is needed only for picture pages: if it is not in `main`, they are reported
unread with `ai_unavailable`, and whichever track is later switches them on. The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

> Marks **[Corrected 29 December 2026 ...]** are the planning agent's: `docs/design/part-40.md` section 15 or the code
> overrules the text there. `autobuild/CORRECTIONS.md` holds all of them and wins.

## Where the track starts

- TIMPS1: the `intake` procedures, staging tables, `intake.collect` with its collector for files,
  the sweep and the project rights; TIMPS: the preview and the load. Design 3 and 4 say how a
  document fits them. Read their code first; where it differs, it wins.
- `@erp/intake-docs` (TIMPU1); `packages/server/src/intake/documents/` (TIMPU2, TIMPU3).
- T13F's `textModelReady`; `countDaily` (`packages/server/src/ai-limit.ts`); `AI_TOKENS_MONTH` and
  `checkQuota` (`packages/server/src/limits/quota.ts`); `routeOf`; the billing-stage check of
  `knowledge/extract.ts`.
- `packages/jobs/src/run.ts`: a run has 20 s; `{ again: { afterSeconds } }`. `docs/HOWTO.md`: "Add a
  job", "Declare a module setting", "Add a limit key", "Store a file of a new kind".

## Requirements

- **Q40.470 Fitting the core.** Design 10.3 checked in the code; what is otherwise is done as its
  third column says. Migration `4050` as design section 3: `tenant.intake_documents`
  (`intake_rows.places` is in the core's `4002`), with `tenant_fn.protect`, the restore manifest, the
  sweep, tenant deletion and the K1 case of a new table.
  **[Corrected 29 December 2026, `autobuild/CORRECTIONS.md` 7.]** Two tables, `intake_documents` and
  `intake_document_parts`.
- **Q40.471 Documents as sources.** `intake.files.start` takes the extensions of design section 4,
  the kind is judged by bytes when reading; `.txt` as there; `addText`; nothing is read before the
  core's scan found the file clean. A table's key is `<file name>: <table name>` and never replaces
  another file's rows; a file already read and staged is not read again (`already_read`). A tabular
  e-mail attachment becomes a further source of the project while there is room among its 20; other
  attachments are listed.
- **Q40.472 Exact reading.** Inside `intake.collect`: 25 pages a run, going on with `resume`, found
  tables into staging with their places (the rows of a table that goes on added to its object), the
  unread lines into `intake_documents.lines`. A document with nothing but unread pages is read, not
  refused: the run does not end as `no_source_read`. A document fully read needs no confirmation and
  goes on as a file does. **[Corrected 29 December 2026, `autobuild/CORRECTIONS.md` 1 and 2.]** The document is read outside the
  server through a port; without a reader the source stays `uploaded` with `reader_unavailable`.
- **Q40.473 Estimate and confirmation.** `estimate`, `read`, `skip` as design section 4: every
  `BlockedCode` (`ai.sends` `off` or `names` is `setting_none`, asked through `mayLeave`), the `token`, the choice of pages, `CONFLICT`
  after any change. No turn is sent without a stored confirmation with person and time (audit row
  through `commitChange`).
- **Q40.474 The reading.** The job `intake.extract`: a run of kind `extract`; one
  run of the job is one call of `readPieces`; rows, places and state in one commit, `read_id` null,
  rows numbered in the order of the pieces; one running per workspace, as all of `bulk`. The
  document's bytes are fetched only when a picture piece is next. The objects are `staging`
  meanwhile and `ready` at its end, however it ends (going on opens them again, corrections 9). Before every run, again: the person's rights,
  the project's state, the feature keys, both settings, billing stage, allowance, `textModelReady`.
  Past twice the estimate it stops and asks again. Cancelling the project stops it before the next
  turn.
- **Q40.475 The setting and the limit.** `documents.sends` of the module `intake` (`all`, `text`,
  `none`; default `all`; the tenant may change it) with its labels in the catalogs;
  `intake.document_pages`, default 50.
- **Q40.476 Progress and pages.** `status`; `page` with a margin around the place, at most 600 kB,
  not stored, for PDFs and pictures only; drawn and cut in the reader outside the server **[Corrected 29 December 2026, corrections 4]**, at most two at a time in a
  server process and 60 calls a minute per person.
- **Q40.477 Places in the preview.** The preview's answer gives a value's place, `picture` and
  `unsure`, and the project's notices with unread pages and unused lines, by a field added to the
  answer of `intake.preview.get`.
- **Q40.478 Isolation and permissions.** The attack cases 1 to 9 and 12 to 15 of design section 5,
  in the isolation and permission suites with their inputs; `pnpm kpi:k1 --gate` and `pnpm kpi:k2`.
- **Q40.479 Nothing leaks.** No text of a document, and no file name, in a log, an error, a metric
  or an audit row; the file, lines and rows are gone after the core's sweep; tenant deletion covers
  them.
- **Q40.480 The whole path.** Against the stand-in: from upload to loaded records for a PDF, a Word
  file, an e-mail, pasted text, and with TIMPU3 a scan; with the AI off; with the setting `none`;
  two documents of one shape loaded one after the other (attack case 13); KIMP36.
- **Q40.482 The hosted build.** **[Corrected 29 December 2026, `autobuild/CORRECTIONS.md` 3.]** Moved to the track of the outside
  reader (TIMPUR, Q40.709): it falls away here; only the proof stays that no production code reaches the parsers. The old text: The reader's process file, `pdfjs-dist` with its worker, fonts and
  character maps, `@napi-rs/canvas` and `officeparser` are in the server's built output for Linux; a
  PDF, a Word file and `page` work from that output, not from the sources; starting the process and
  the added size are reported. If the build cannot carry them the step stops and reports. (Without
  this, exact reading passes every test and fails for the first customer; TIMPU3, which has the same
  requirement for drawing, may come later.)
- **Q40.481 Documents.** `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/RUNBOOK.md` (a
  reading that is stuck), `docs/DECISIONS.md`, `pnpm settings:docs`, the lines of design section 8
  in `docs/HUMAN_TODO.md`. **[Corrected 29 December 2026, `autobuild/CORRECTIONS.md` 13.]** The owed screens are listed in the closing report, not in
  `autobuild/UI_DEFERRED.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1, K2 | 0 leaks; 100 % of permission cases | `pnpm kpi:k1 --gate`, `pnpm kpi:k2` |
| KIMP36 reading that resumes | stopped at 50 random points and resumed: 0 rows lost or doubled, no saved piece paid for twice (pieces of a run killed before its commit are asked again: counted and reported) | `pnpm test packages/server/test/intake` |
| Nothing sent unasked | 0 model requests in every case where the feature, setting, allowance or confirmation is missing | the same |

## What changes for people using the app

Nothing until the screens exist and `intake.core` and `intake.documents` are on.

## Independent review

Step TIMPUS08, by an agent that did not see the work: the examination of design section 5
(`docs/REQUIREMENTS.md` section 12). Opus at high, with its line in `autobuild/FABLE_OWED.md`.

## Frozen clauses changed

None expected; as design section 6 says.

## Out of scope

The preview and load themselves (TIMPS); joining the tables of several documents into one; attaching
the document to its records (TIMPF); documents from connected mailboxes and drives; learning from
corrections (TIMPL).

## Decisions taken by default

- Always one confirmation per document before anything is sent, whatever its size (D13).
- Confirming is not undone by a retry: a failed job goes on under the same confirmation; new pages
  need a new one.
- Without the AI the person gets what exact reading found and the list of the rest, never an error.

## Screens for later

The paste box; the estimate with its confirmation and page choice; progress; the place beside the
value; marks for picture and unsure values; unread pages and unused lines; the setting's text. **[Corrected 29 December 2026, `autobuild/CORRECTIONS.md` 13.]** 
Each is a line under `Screens owed:` in the closing report.

## Step outline

**[Corrected 29 December 2026, `autobuild/CORRECTIONS.md` "Where each requirement went".]** The steps are those of `autobuild/plan.json`; the
table below is the spec's suggestion.

Tier and effort are suggestions. The gates follow `autobuild/CHAIN_D.md` and difference 8 of
`autobuild/CHAIN_C.md`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPUS01 | Fitting the core | build | The check of 10.3, the migration; the kinds, the limit key, the setting | opus, high | opus, high | Q40.470, Q40.475 |
| TIMPUS02 | Adding documents and text | build | The new kinds, `addText`, attachments | opus, medium | opus, medium | Q40.471 |
| TIMPUS03 | Exact reading | build | Documents in `intake.collect`, found tables in staging; reading from the built output | opus, high | opus, high | Q40.472, Q40.482 |
| TIMPUS04 | Estimate and confirmation | build | `estimate`, `read`, `skip`, every blocked case | opus, high | opus, high | Q40.473 |
| TIMPUS05 | The reading | build | The job `intake.extract`, its checks, stopping and going on | opus, high | opus, high | Q40.474 |
| TIMPUS06 | Progress, pages, places | build | `status`, `page`, the preview's added field | opus, medium | opus, high | Q40.476, Q40.477 |
| TIMPUS07 | Attack cases, leaks, the whole path | test | The cases of Q40.478 to Q40.480, KIMP36 | opus, high | opus, high | Q40.478 to Q40.480 |
| TIMPUS08 | Independent review | review | The reviewer's reading; findings repaired with a case each | opus, high | opus, high | Q40.471 to Q40.479 |
| TIMPUS09 | Harden | harden | What the reviews left open; load of readings of several workspaces beside other jobs | opus, high | opus, medium | all |
| TIMPUS10 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs in the report; Q40.481 | sonnet, medium | sonnet, medium | Q40.481 |

Order: as numbered.
