# Spec of track TIMPU: documents in the import

Part 40, documents (`docs/design/part-40-documents.md`; decisions D1, D13 to D17; sections 3, 4, 5,
8 and 10.3). The server side: a document or pasted text joins an import project, is read exactly at
once, the person sees what the AI would read and agrees, the reading runs in the background, and the
rows land in the project's staging with their places, where the preview of TIMPS takes over. Step
ids are `TIMPUS01` to `TIMPUS10`. No migration (block `4050` to `4059` held for Q40.470's
exception), no online step, no screen. Branch `claude/final-build-timpu`. Needs: TIMPU2, TIMPS and
T13F in `main`. TIMPU3 is needed only for picture pages: if it is not in `main`, they are reported
unread with `ai_unavailable`, and whichever track is later switches them on. The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- TIMPS: the `intake` procedures, staging tables, jobs and project rights. Its spec was not written
  when this one was: design 10.3 lists what is assumed. Read its code first.
- `@erp/intake-docs` (TIMPU1); `packages/server/src/intake/documents/` (TIMPU2, TIMPU3).
- T13F's `textModelReady`; `countDaily` (`packages/server/src/ai-limit.ts`); `AI_TOKENS_MONTH` and
  `checkQuota` (`packages/server/src/limits/quota.ts`); `routeOf`; the billing-stage check of
  `knowledge/extract.ts`.
- `packages/jobs/src/run.ts`: a run has 20 s; `{ again: { afterSeconds } }`. `docs/HOWTO.md`: "Add a
  job", "Declare a module setting", "Add a limit key", "Store a file of a new kind".

## Requirements

- **Q40.470 Fitting TIMPS.** Each assumption of design 10.3 checked in the code; what is otherwise
  is done as its third column says. Migration `4050` only if places or the reading's state have no
  room, additive, with its reason in `docs/DECISIONS.md`.
- **Q40.471 Documents as sources.** `files.add` takes the kinds of design section 1, judged by
  bytes; `addText` as design section 4; nothing is read before the file is `clean`. A tabular e-mail
  attachment becomes a further file of the project; other document attachments are listed.
- **Q40.472 Exact reading.** The job `intake.document`: 25 pages a run, found tables into staging,
  unread lines kept only as page and line numbers. A document fully read needs no confirmation and
  goes on as a file does.
- **Q40.473 Estimate and confirmation.** `estimate`, `read`, `skip` as design section 4: every
  `BlockedCode`, the `token`, the choice of pages, `CONFLICT` after any change. No turn is sent
  without a stored confirmation with person and time (audit row through `commitChange`).
- **Q40.474 The reading.** The job `intake.extract`: one run is one call of `readPieces`; rows,
  places and state in one commit; one running per project, two per tenant. Before every run, again:
  the person's rights, the project's state, both feature keys, the setting, billing stage,
  allowance, `textModelReady`. Past twice the estimate it stops and asks again. Cancelling the
  project stops it before the next turn.
- **Q40.475 The setting and the limit.** `intake.documentsToAi` (`all`, `text`, `none`; default
  `all`; the tenant may change it) with its labels in the catalogs; `intake.document_pages`, default
  50.
- **Q40.476 Progress and pages.** `status`; `page` with a margin around the place, at most 600 kB,
  not stored; at most 60 calls a minute per person.
- **Q40.477 Places in the preview.** The preview's answer gives a value's place, `picture` and
  `unsure`, and the project's notices with unread pages and unused lines, by a field added to
  TIMPS's answer.
- **Q40.478 Isolation and permissions.** The attack cases 1 to 9 of design section 5, in the
  isolation and permission suites with their inputs; `pnpm kpi:k1 --gate` and `pnpm kpi:k2`.
- **Q40.479 Nothing leaks.** No text of a document, and no file name, in a log, an error, a metric
  or an audit row; the file and rows are gone after TIMPS's sweep; tenant deletion covers them.
- **Q40.480 The whole path.** Against the stand-in: from upload to loaded records for a PDF, a Word
  file, an e-mail, pasted text, and with TIMPU3 a scan; with the AI off; with the setting `none`;
  KIMP16.
- **Q40.481 Documents.** `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/RUNBOOK.md` (a
  reading that is stuck), `docs/DECISIONS.md`, `pnpm settings:docs`, the lines of design section 8
  in `docs/HUMAN_TODO.md` and of section 7 in `autobuild/UI_DEFERRED.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1, K2 | 0 leaks; 100 % of permission cases | `pnpm kpi:k1 --gate`, `pnpm kpi:k2` |
| KIMP16 reading that resumes | stopped at 50 random points and resumed: 0 rows lost or doubled, no saved piece paid for twice (pieces of a run killed before its commit are asked again: counted and reported) | `pnpm test packages/server/test/intake` |
| Nothing sent unasked | 0 model requests in every case where the feature, setting, allowance or confirmation is missing | the same |

## What changes for people using the app

Nothing until the screens exist and `intake.core` and `intake.documents` are on.

## Independent review

Step TIMPUS08, by an agent that did not see the work: the examination of design section 5
(`docs/REQUIREMENTS.md` section 12). Opus at high, with its line in `autobuild/FABLE_OWED.md`.

## Frozen clauses changed

None expected; as design section 6 says.

## Out of scope

The preview and load themselves (TIMPS); attaching the document to its records (TIMPF); documents
from connected mailboxes and drives; learning from corrections (TIMPL).

## Decisions taken by default

- Always one confirmation per document before anything is sent, whatever its size (D13).
- Confirming is not undone by a retry: a failed job goes on under the same confirmation; new pages
  need a new one.
- Without the AI the person gets what exact reading found and the list of the rest, never an error.

## Screens for later

The paste box; the estimate with its confirmation and page choice; progress; the place beside the
value; marks for picture and unsure values; unread pages and unused lines; the setting's text. Each
is a line in `autobuild/UI_DEFERRED.md`.

## Step outline

Tier and effort are suggestions. The gates follow `autobuild/CHAIN_D.md` and difference 8 of
`autobuild/CHAIN_C.md`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPUS01 | Fitting TIMPS | build | The check of 10.3, a migration only if needed; the kinds, the limit key, the setting | opus, high | opus, high | Q40.470, Q40.475 |
| TIMPUS02 | Adding documents and text | build | `files.add` for documents, `addText`, attachments | opus, medium | opus, medium | Q40.471 |
| TIMPUS03 | Exact reading | build | The job `intake.document`, found tables in staging | opus, high | opus, high | Q40.472 |
| TIMPUS04 | Estimate and confirmation | build | `estimate`, `read`, `skip`, every blocked case | opus, high | opus, high | Q40.473 |
| TIMPUS05 | The reading | build | The job `intake.extract`, its checks, stopping and going on | opus, high | opus, high | Q40.474 |
| TIMPUS06 | Progress, pages, places | build | `status`, `page`, the preview's added field | opus, medium | opus, high | Q40.476, Q40.477 |
| TIMPUS07 | Attack cases, leaks, the whole path | test | The cases of Q40.478 to Q40.480, KIMP16 | opus, high | opus, high | Q40.478 to Q40.480 |
| TIMPUS08 | Independent review | review | The reviewer's reading; findings repaired with a case each | opus, high | opus, high | Q40.471 to Q40.479 |
| TIMPUS09 | Harden | harden | What the reviews left open; load of two readings per tenant beside other jobs | opus, high | opus, medium | all |
| TIMPUS10 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs in the report; Q40.481 | sonnet, medium | sonnet, medium | Q40.481 |

Order: as numbered.
