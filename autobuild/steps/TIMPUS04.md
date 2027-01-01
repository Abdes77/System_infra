# TIMPUS04 · Estimate and confirmation

## Outcome

Before anything of a document is sent to the AI, the person sees what would be sent and what it takes, chooses the pages and agrees
once. Without a stored confirmation there is nothing a job could work on.

## Read

- autobuild/steps/TIMPU-common.md; autobuild/SPEC.md Q40.473; autobuild/CORRECTIONS.md 6, 9, 10; docs/design/part-40-documents.md section 4 (table, `BlockedCode`, `token`), D13, D15 to D17
- packages/server/src/intake/documents/{estimate,pieces,visible,types}.ts; of extract.ts `startState`, `raiseBudget`, `rangeOf`, `insideOf`, `uncovered` and how `readPieces` plans what is left
- packages/server/src/procedures/intake/plan.ts (`samplesFor`, `ask`, `keep`); `tablesToAsk` in store.ts; `samplesOf`, `turnInput` in intake/plan.ts; `ProposeInput` in ai-map.ts
- `startIntakeRun`, `refuseActiveRun`, `RUN_JOBS`, `ownProject` in packages/server/src/intake/store.ts; intake/{settings,document-store}.ts; packages/server/src/{ai-limit.ts,limits/quota.ts,ai/route.ts,middleware/stage.ts}; `textModelReady` in adapters/model.ts; packages/server/src/procedures/intake/documents.ts

## Owns

- packages/server/src/intake/document-confirm.ts (new), `document-store.ts`, `store.ts` (`RUN_JOBS`, `tablesToAsk`)
- packages/server/src/procedures/intake/documents.ts, packages/api-contract/src/contract/intake/documents.ts, assistant/rules/intake.ts
- packages/server/src/procedures/intake/plan.ts, intake/plan.ts (what the turn of the mapping holds)
- packages/server/src/intake/documents/extract.ts and its test folder: **one** added export, `planRest`; nothing there changes
- packages/server/src/ai-limit.ts (at most one function that reads the day's counter without counting, if none exists)
- packages/server/test/intake/{document-confirm.test.ts,document-mapping.test.ts} (new); isolation-inputs/intake.ts; billing-stage/matrix.test.ts; docs/ARCHITECTURE.md

## Do not change

- As TIMPU-common.md says; what `ai-limit.ts` does for its callers

## Interfaces

- `estimate { projectId, sourceId }` as the design's table: `state` `waiting` until the document is read to its end (with `reader_unavailable` when it is not readable now), else `ready`; `exact`; `model` null when nothing is left; `blocked`; `notices`; `token`. It writes
  nothing. `notices` tell marked text: pages, lines and characters left out, never its words; and `bodies_differ`, which leaves nothing out and blocks nothing. A document that was partly read by the model before gives the estimate of the rest: `planRest(state, document, pages, limits): PiecePlan` in `documents/extract.ts`, made of the functions
  `readPieces` itself plans with (`state.done` is read nowhere else), with a test that it names exactly the pieces the next `readPieces` asks.
- `blocked`, the first that holds in this order: `setting_none` (`documentSends`), `ai_off` (`intake.ai` off), `ai_unavailable` (`textModelReady` false on the tenant's route), `billing` (the stage allows no spending), `allowance_month`, `allowance_day`, and `setting_text` for picture
  pages when they are all that is left. Picture pages without TIMPU3: in `picturePages`, not in `pages`; when only they are left, `ai_unavailable`. The page limit `intakeLimitsOf(limits).documentPages` goes as `limits.pagesPerDocument` into `planPieces` and, kept in the confirmation, into every `readPieces`; more pages are `pages_over_limit`; 0 leaves nothing for the model.
- `token`: SHA-256 over file id, `sha256`, page numbers, setting, route, estimated tokens, and `state_no`. `read` works it out anew inside its transaction and answers `CONFLICT` `estimate_changed` for any other.
- `read { projectId, sourceId, token, pages? }`: `pages` a non-empty subset of the estimate's (`VALIDATION` `pages`); refused with the blocked code as `CONFLICT`; `run_active` as every run. In **one** `commitChange`: the confirmation (who, when, token, pages, setting, route, tokens of the chosen
  pages), the state (`startState` only when none is stored; else always `raiseBudget` on the stored one, whatever the last run ended with: it keeps what was read and paid), the run of kind `extract` with its job event, `preview_run_id` null, and an audit row of ids and numbers.
- `skip`: notes that the exact reading is taken: `lines` are emptied (`pages`, `tables` and `notices` stay), `estimate.model` is null from then on; no run, nothing sent; `run_active` while one reads.
- A second `read` with the same token makes no second run.
- **A source without a document row**: a CSV, a failed one, any after an erasure: `CONFLICT` `no_document` from all three. One that is `already_read`: `estimate` is `ready` with `model: null` and that notice; `read` and `skip` answer `no_document`.
- **The turn of the mapping** (`intake.plan.propose`, CORRECTIONS 17) is the second way out for a document's content. A table whose source is a document (it has a row in `intake_documents`): with `documents.sends` `none` it stays out of the turn whole, name, columns and samples; it is mapped by the rules alone and counts as not asked.
  Otherwise `ai.sends` rules as for every table: `names` lets its name and columns leave, no value. The name of the file never leaves, in any setting: the turn names the table without it (two alike get a number), and the answer is brought back to the stored key before anything is saved.

## Done when

- `timpu-gate.mjs tests packages/server/test/intake/document-confirm.test.ts` passes: each blocked code alone and two at once; the whole matrix of `ai.sends` and `documents.sends`; a token of other pages, of another file, before a change of setting, route, pages limit or file; two `read` at the
  same moment make one run; a subset, then the rest, then a page of the first subset again (nothing asked twice, no row doubled; the job is TIMPUS05's, so call `readPieces` yourself); `skip` then `estimate`; each kind of source without a document row; a colleague and an administrator; from a preview. In every refused case: 0 requests to the model, no run, no confirmation
- `timpu-gate.mjs tests packages/server/test/intake/document-mapping.test.ts packages/server/test/intake/propose.test.ts packages/server/test/intake/ai-map-wiring.test.ts packages/server/test/intake/documents` passes: for each pair of the two settings the requests of the mapping are counted and searched for the file's name, a column and a value
- `timpu-gate.mjs tests packages/api-contract packages/server/test/billing-stage packages/server/test/assistant/parity.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/intake.test.ts packages/server/test/limits/quota.test.ts` passes, and the tests that import what you changed in `ai-limit.ts`
- `node autobuild/steps/timpu-gate.mjs outside`, `fences` and `phases` exit 0
- The report holds `Frozen:`

## Out of scope

- The turns (TIMPUS05: until then the run waits queued, and a test may say so); pictures.
