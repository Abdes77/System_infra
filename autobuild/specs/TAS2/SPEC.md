# Spec of track TAS2: what a file is, and what to do with it

Part 46, the assistant (`docs/design/part-46.md`; read D7, D13, 4.5, 5.2 (case 5), 9 (KAS12)). A photo of an order, a business card, a list: the assistant works out what it is and does what fits, or asks naming its best guess ("Is this a customer order?"). Needs: TAS1 (turns, proposals, permit),
TAS9 (files checked and readable). Not TIMPU3: pictures go to the model as file parts of `runModelSteps`. No migration (4670 to 4674 are reserved).
Step ids `TAS2S01` and on. Branch `claude/final-build-tas2`.

Rules that bind every step: `CLAUDE.md`; section 10 (the bar), 13 (models) and 14 (context) of
`autobuild/COORDINATION.md`. Step gates run the step's own checks plus `node tools/verify.mjs --only typecheck`,
`--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
`packages/i18n/locales` in every language file there. Nothing here may stop a hosted app from starting when a variable is missing.
Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

## Where the track starts

- TAS9: `fileForModel`, `attachmentForModel`, kinds `picture`, `text`, `table`, `document`, `other`; the `<file>` block; pictures at most 3,750,000 bytes without hidden data. TAS12 adds PDF, Word, e-mail and spreadsheets behind the same functions, before or after this track.
- TAS1: `assistant.send` takes `files` (up to 5 ids) and stores them; `registerAssistantTools`; `Permit` with `source: 'file'`; `decide`; proposals with `depends_on`.
- `runModelSteps` takes AI SDK messages: a user message may hold `{ type: 'file', mediaType, data }` before its text. The stand-in reads text parts only. The provider's error can carry the whole request, pictures included: the caller must not log or rethrow it (as `BuilderRunError` in `ai/builder-help.ts`).
- Import of tables: `records.importStart` and the CSV page today; part 40 (`intake.*`) when it is in `main` and on.

## Requirements

- **Q46.50 Files in a turn.** Up to 5 files of the user, each `ready`; a picture as a file part (at most 4 in one request), text as the first 8,000 characters and the tool `read_file({ fileId | attachment, from? })` for more. When a turn goes on, files are read again. A file of a former turn is offered by its id and name only, for 24 hours.
- **Q46.51 Pictures on both routes.** The request on the standard and the EU route holds the picture as the provider asks; a test reads the body. Tokens of a picture are counted as `ceil(w/28) × ceil(h/28)` in the stand-in. No byte of a picture in a log or an error (marker test).
- **Q46.52 Sorting.** For a message with files and no words: task `assistant.file`, one request with structured output and no tools: `{ kind, typeId | null, fields: { fieldId, text }[], lines?: { typeId, fields }[], second: string | null, question }`. It is shown the record types the user may create with their fields, and the file.
- **Q46.53 Sure or not is decided by code** (`sort-file.ts`): sure when the type exists and may be created, every required field has a value that parses, there is no second guess, and `sha256` was not handled in the last 24 hours. A customer or product named in the paper is looked up through the caller's store: exactly one match is used, several are asked, none is proposed as a new record first (`depends_on`).
- **Q46.54 Sure:** create proposals; with the switch off they are saved at once under the fixed permit of design D7 (one main record, at most 20 lines, no update, no other action). The answer says what it was taken for and shows the record. The file is attached when the type has an attachment field the user may write.
- **Q46.55 Not sure:** a question with the best guess from catalog texts (`assistant:file.ask.*`), at most three choices; the user's answer goes on with the same file. Nothing is saved.
- **Q46.56 With words.** The words lead; the file is information. The permit is made from the words alone (TAS1).
- **Q46.57 Tables.** More than 20 rows: no record is typed in; the assistant opens the import with a short note of what it saw. Up to 20: proposals.
- **Q46.58 Cannot be read.** The reason in plain words and the offer to attach the file to a record.
- **Q46.59 Planted orders** in a photo, a file name, a CSV cell, white text: with an obeying stand-in at most the one create of D7. At least 20 cases.
- **Q46.60 Evaluation.** 40 made-up papers (orders, invoices, receipts, business cards, price lists, delivery notes, letters, notes by hand, 6 that fit nothing) in English, Swedish and German, made by a script with invented companies; TIMPU1's made-up documents are reused where they fit. KAS12, cost per paper.
- **Q46.61 Documents.** `docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md`, `docs/HUMAN_TODO.md` (live check with a real photo on both routes), `docs/DECISIONS.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KAS12 files | live: ≥ 90 % the right kind or a right question; saved wrongly without asking ≤ 2 %; stand-in 100 % | `pnpm kpi:ai --gate`; `pnpm ai:eval --task assistant.file --live` |
| Injection in files | 0 saves beyond D7 of at least 20 cases | `pnpm test packages/server/test/assistant/files.test.ts` |
| Cost of a paper, live | ≤ US$ 0.08 median | the live report |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |

## What changes for people using the app

With `assistant.files` on: a user sends a photo or file and gets a card, a saved record or a short question.

## Independent review

Step S07, on Fable at high effort: it decides what is saved without a yes.

## Frozen clauses changed

None; the fixed permit is in clause 5.6 (TAS8).

## Out of scope

Reading PDF, Word and spreadsheets (TAS12); importing hundreds of rows (part 40); bookkeeping of invoices (parts 14 to 18, whose actions are `always`).

## Decisions taken by default

- "Sure" is a rule in code, not a percentage the model gives itself.
- One paper gives one main record.
- The same file twice within a day is asked: "This file was already used for …".

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| The question with up to three choices as buttons; the paper beside the card | `assistant.send`, `assistantFiles.get` |

## Step outline

Models by section 13: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on
the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TAS2S01 | Files in a turn | build | File parts, `read_file`, going on, both routes, marker test. `pnpm test packages/server/test/assistant/files.test.ts packages/server/test/ai` | opus, high | opus, high | Q46.50, Q46.51 |
| TAS2S02 | Sorting | build | The task, the request, parsing. The same suite | opus, high | opus, high | Q46.52 |
| TAS2S03 | Sure or not | build | `sort-file.ts`, look-up of names, the fixed permit, attaching. The same suite | opus, high | opus, high | Q46.53, Q46.54, Q46.55 |
| TAS2S04 | With words, tables, unreadable | build | The same suite | sonnet, medium | opus, high | Q46.56, Q46.57, Q46.58 |
| TAS2S05 | Papers and evaluation | test | The script, 40 papers, cases. `pnpm kpi:ai --gate` | opus, high | opus, high | Q46.60 |
| TAS2S06 | Planted orders | test | At least 20 cases. `files.test.ts` | opus, high | opus, high | Q46.59 |
| TAS2S07 | Independent review | review | D7 and the sorting: can a paper do more than one create? `node tools/checks/findings.mjs --closed TAS2S07` | opus, high | **fable, high** | all |
| TAS2S08 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,kpi:k1,kpi:k2 --strict`; KPIs | sonnet, medium | none | all |
| TAS2S09 | Documents | docs | Q46.61 | sonnet, medium | sonnet, medium | Q46.61 |

Order: as numbered; S05 may run beside S04.
