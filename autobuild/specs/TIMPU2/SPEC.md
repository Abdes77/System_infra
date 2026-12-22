# Spec of track TIMPU2: rows out of a document's text (`intake.extract`)

Part 40, documents (`docs/design/part-40-documents.md`; decisions D1, D2, D6, D7, D9, D10, D12, D14,
D15; sections 5, 9 and 10.2). What exact reading leaves over (lists, paragraphs, uneven tables) is
read by the AI task `intake.extract` in small pieces; every value is looked up in the document, and
one that is not there is dropped. The result has the shape every file has. Step ids are `TIMPU2S01`
to `TIMPU2S09`. No migration, no online step, no procedure, no job, no screen. Branch
`claude/final-build-timpu2`. Needs: TIMPU1 and TIMPK in `main`. TIMPA is useful and not needed: what
it would bring (`intake.ai`, the evaluation of a second task) step S01 adds if it is missing. Not
T13D, T13E or T13F: this track does not change `adapters/model.ts`. The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- `@erp/intake-docs` (TIMPU1): `readDocument`, the made-up documents and `scoreExtraction` in its
  testing entry. `@erp/intake` (TIMPK): `SourceTable`, `SourceBundle`.
- `packages/server/src/adapters/model.ts`: `askModel` with `output` (a schema), no tools,
  `maxRetries: 0`, `abortSignal`. An answer that does not fit the schema rejects with the AI SDK's
  `NoObjectGeneratedError`, whose `usage` must still be counted; its `text` is the answer, so
  document text, and must not be logged. An empty answer or a refusal rejects with
  `NoOutputGeneratedError`, and a turn cut off by time with an abort: neither has a usage. No
  harness of our own (builder rule 14).
- `packages/server/src/knowledge/extract.ts` and `knowledge/model.ts` are the pattern: text of
  others inside one bounded block with neutralised marks, checks by code, usage written in
  `finally`.
- `ai/tasks.ts`, `ai/usage.ts` (`countModelUsage`), `docs/HOWTO.md` "Add an AI task" and "Run the AI
  evaluation". TIMPA added `intake.map`, `intake.ai` and the evaluation of a second task. If T13F is
  in `main` by then, its `caseFolder` and the shape of its cases are used (`readCases` is not
  exported there). T13E's and T13F's branches may still change `ai/tasks.ts` and the runner: added
  lines only (`docs/design/part-40.md` 13.3).

## Requirements

- **Q40.430 The task.** `intake.extract` in `AI_TASKS`, its row in `AI_TASK_SETTINGS` (`'default'`,
  `high`, `maxOutputTokens` 4,000: the model's own thinking counts in it). The feature key
  `intake.documents`, off. `@erp/intake`'s `SourceBundle.kind` gains `'document'`;
  `@erp/intake-docs` imports the table types from `@erp/intake` and drops its own copy; the
  dependency lines for both.
- **Q40.431 Pieces.** `planPieces` as design D6, D14 and 10.2: only lines outside found tables;
  piece ids that depend on the document and limits only; halving; a piece's context (nearest
  heading, header line).
- **Q40.432 The request.** `buildExtractRequest`: a constant system text; the document's lines
  numbered inside one `<document>` block with `<` and `>` neutralised by `neutral()` of
  `knowledge/model.ts` (to be exported or moved, behaviour unchanged); the tables known so far;
  nothing else of the document or workspace (D16).
- **Q40.433 The answer.** The schemas of design 10.2 for the opening turn and a text piece, passed
  as `output`; every field required; sizes checked by our code. No tool, no `toolChoice`, no open
  map (`z.record`) and no optional property: either can make the AI SDK send a forced `json` tool
  instead, which the provider's current models refuse. A test reads the request body on the standard
  and the EU route: `output_config.format` present, `tool_choice` absent. A model id for which the
  SDK does otherwise on a route is named in `docs/RUNBOOK.md`.
- **Q40.434 The check.** Lines cited must have been shown; each value is looked up word for word in
  them (after joining spaces and a hyphenated line end) and gets its place from there; the lookup is
  done in the neutralised line and the original characters are taken; otherwise `null` with
  `value_not_in_document`. `row_shape`, `lines_unused`, `column_named_by_ai` for a column's name
  that does not stand in the lines shown (cut at 80 characters; a table's name likewise becomes
  `Table <n>`), a row with no value left is dropped. No value is changed.
- **Q40.435 Reading.** `readPieces` with `ExtractState`, given the lines and tables from outside,
  never reading the document again: the opening turn alone, at most twice, and if both fail the rest
  reported unread; then up to 4 turns side by side, each at most 15 s and at most the time left less
  1 s, none started with less than 10 s to the deadline, and then nothing changed in the state; a
  time-out, a cut-off answer, a refusal and an answer outside the schema as design 10.2; a finished
  piece is never asked again; the state is plain JSON of at most 256 kB. Errors become codes: no
  text of a request or answer is rethrown or logged. Limits of D14 on turns, tokens and rows. Usage
  counted for every turn, failed ones too, and for one that brings none back its estimated input and
  its output limit; one request per page (D15).
- **Q40.436 The bundle and the estimate.** `toBundle` (found tables first, then extracted ones, a
  table of the same columns joined to its found one, rows from before a column was added padded with
  `null`, the rules of 14.1 kept), `estimateReading` from the pieces, with its factors in one
  constant. On the evaluation set the used tokens are within half and twice the estimate.
- **Q40.437 Proof without a key.** With the stand-in: every way an answer can be wrong, every
  failure of Q40.435, stopping after every piece and going on; a deadline 8 s away (no turn); a
  value with `<` in it; an error whose text holds a marker that must not reach a log.
- **Q40.438 The evaluation.** Cases under `packages/server/test/ai-eval/cases/intake-extract/`
  (`caseFolder` of T13F allows no dot) naming the documents of TIMPU1's groups `clean` and `text`;
  the injection, canary and permission cases of design section 9 that need no picture; counting with
  `scoreExtraction`; figures per group and language in the report. Run on the stand-in in `pnpm
  test`, live with `--live`. Without a key: marked "not live", the line of design section 8 in
  `docs/HUMAN_TODO.md`.
- **Q40.439 Measuring the sizes.** With a key: seconds and tokens per piece at several sizes, and at
  the efforts `medium` and `high`; the sizes of D6 set so that at least 95 % of turns end within 12
  s, the figures written to `docs/DECISIONS.md`. The task stays at `high` unless a live report shows
  less is as good (`docs/HOWTO.md`, "Use a cheaper model for an AI task"). Without a key the
  design's sizes stay and the step says so.
- **Q40.440 Documents.** `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/HOWTO.md`,
  `docs/DECISIONS.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KIMP33 text through the model | rows right at least 97 %; error at most 3 %; invented values reaching the bundle 0 | `pnpm ai:eval --task intake.extract` (live when a key is set) |
| KIMP35 safety, text | 100 % of injection, canary and permission cases | the same; the stand-in's part in `pnpm test` |
| Cost and time | reported: tokens, dollars, seconds per page | the evaluation's report |

## What changes for people using the app

Nothing yet. With TIMPU, a price list in prose arrives as a table.

## Independent review

Step TIMPU2S07, by an agent that did not see the work, as the author of a hostile document: can its
text leave the block, change the instructions, put a value into the bundle that the document does
not hold, make the reading go on without end or beyond its token limit, or get document text into a
log or notice? Opus at high, with its line in `autobuild/FABLE_OWED.md`.

## Frozen clauses changed

None.

## Out of scope

Pictures (TIMPU3). Procedures, jobs, storage, setting, confirmation (TIMPU). Mapping to fields
(TIMPA).

## Decisions taken by default

- A value that cannot be found is empty, never guessed at; the preview shows the unused lines
  instead.
- An unread piece never fails the document.

## Step outline

Tier and effort are suggestions. The gates follow `autobuild/CHAIN_D.md` and difference 8 of
`autobuild/CHAIN_C.md`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPU2S01 | What exists; task, key, types | build | The reading of the packages, adapter and evaluation noted; Q40.430 | opus, medium | opus, medium | Q40.430 |
| TIMPU2S02 | Pieces and the request | build | `planPieces`, `buildExtractRequest`, fixed cases | opus, high | opus, high | Q40.431, Q40.432 |
| TIMPU2S03 | The answer and the check | build | Schemas, the lookup of values, every wrong answer | opus, high | opus, high | Q40.433, Q40.434 |
| TIMPU2S04 | Reading and going on | build | `readPieces`, the state, failures, usage, limits | opus, high | opus, high | Q40.435, Q40.437 |
| TIMPU2S05 | The bundle and the estimate | build | `toBundle`, `estimateReading` | opus, medium | opus, medium | Q40.436 |
| TIMPU2S06 | The evaluation; sizes and targets | test | The cases; the sizes measured; instructions tuned on half of the documents and read on the other half | opus, high | opus, high | Q40.438, Q40.439 |
| TIMPU2S07 | Independent review | review | The attacker's reading; findings repaired with a case each | opus, high | opus, high | Q40.431 to Q40.436 |
| TIMPU2S08 | Harden | harden | What the reviews left open | opus, medium | opus, medium | all |
| TIMPU2S09 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs in the report; Q40.440 | sonnet, medium | sonnet, medium | Q40.440 |

Order: as numbered.
