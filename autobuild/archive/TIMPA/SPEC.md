# Spec of track TIMPA: the AI's part in mapping

Part 40 (`docs/design/part-40.md`, decisions M2, M3, M4; sections 8 and 14.3). For a file no
profile knows, the rules of `@erp/intake` settle what they can; the AI is asked for the rest: what
kind of thing a table holds and which field the open columns fill. It answers in the plan format,
its answer is checked, and it writes nothing. Step ids are `TIMPAS01` to `TIMPAS09`. No migration,
no online step, no procedure, no screen. Branch `claude/final-build-timpa`. Needs: TIMPK, finished and
merged into this branch (71700b6a). The rules between tracks are `autobuild/COORDINATION.md`, then
`autobuild/CHAIN_D.md`.

## Where the track starts

- `@erp/intake` (TIMPK): `detectColumns`, `proposePlan` with `open`, `planSchema`, `planIssues`,
  and the fixture set of 61 tables (21 of them held out) with the mappings a careful person would make,
  and 21 fresh tables made before anything was measured. Read its
  `src/index.ts` and tests first.
- The model is reached only through `packages/server/src/adapters/model.ts` (`askModel` with
  its `output` schema; Q40.62 says why no forced tool); tasks and their settings are
  `packages/server/src/ai/tasks.ts`; usage and credits are recorded the way the `chat` task
  records them (`packages/server/src/ai/usage.ts`). Builder rule 14: no harness of our own.
  `docs/HOWTO.md`, "Add an AI task" and "Run the AI evaluation", are the procedure; the
  evaluation lives in `packages/server/test/ai-eval/` and `tools/ai-eval/run.mjs`.
- Chain B's tracks T13E and T13F are in this branch with the merge: the evaluation serves three tasks. This
  track adds one name and one row to `ai/tasks.ts`, does not change `adapters/model.ts`, and adds to the
  evaluation only what one more task needs, in new files where it can.
- Since TIMPAS01A the server may import `@erp/intake`.

## Requirements

- **Q40.60 The task.** `intake.map` in `AI_TASKS` with its row in `AI_TASK_SETTINGS` (model
  `'default'`, effort `high`, an output limit sized for a plan of 50 columns). The feature key
  `intake.ai`, off by default (`docs/HOWTO.md`, "Add a feature key").
- **Q40.61 What the model is given.** `packages/server/src/intake/ai-map.ts`,
  `buildMapRequest(input)`: for each table its name, each column's name, kind, format and at
  most 5 example values of at most 80 characters (from `ColumnProfile.examples`), and at most
  20 sample rows only when the caller allows samples (`samples: 'none' | 'examples' | 'rows'`;
  `none` sends names and kinds only, and no value of any row in any part of the request; the caller
  passes tables and profiles whole and this function alone withholds); the targets (type and field keys, labels, types, options'
  labels; never an option or field the caller cannot see, which the caller already left out);
  what the rules settled, and `open`. Everything that comes from the file is placed as data
  inside one clearly bounded block of the user message, never in the system text. The request
  is cut to a fixed size (the tables with the most open items first) and says what was left out.
- **Q40.62 What the model may answer.** One structured answer through `askModel`'s `output`; no
  tool and no `toolChoice`. It is `{ tables: { source, typeKey, newType, fields }[], unsure: {
  table, column, why }[] }` using the `PlanField` of design 14.3, written for structured output:
  every field required with `null` for "none", no size limits in the schema, and every open map a
  list (the `map` of a choice is a list of `{ value, option }`) that our code turns back into a
  map. Exactly one of `typeKey` and `newType` is not null. An answer that does not fit is an empty
  answer; its tokens are counted.
- **Q40.63 Merging and the check.** `mergeProposal(rulesPlan, open, answer, targets, tables) →
  { plan, taken, dropped }`: a column the rules settled with reason `key`, `label` or `concept`
  is never changed by the answer; an answer is taken for an open item only when the resulting
  plan passes `planSchema` and has no error in `planIssues`; each item that fails is dropped
  alone, with its code, and the rules' result stands for it. A new type or new field is taken
  only when the caller allows new fields. The answer can never name a source table or column
  that is not in the file, a target outside `targets`, or change `match` or `sourceId` to
  something the rules would refuse.
  When an answer settles a table's type, the rules run again for that table alone, with the type given
  (`types` of `proposePlan`), and the answer's fields then fill what they leave open.
  *Open instead of guessed.* The rules leave open a named header nobody knows, whatever its kind; a birthday
  with a two-digit year; a number whose thousands or decimal sign the cells do not prove. The merge fills no
  birthday from a two-digit year either, and takes signs the cells do not prove only when the answer names them
  after seeing cells, with a mark in `taken` for a person to check. `C#` is not `C`. The `path` of a
  `planSchema` error holds text of a cell: it is never logged, returned or sent on.
- **Q40.64 The call.** `proposeWithModel({ tenantId, userId, tables, targets, hints, samples,
  route, signal, timeLimitMs?, goOn? }) → { plan, open, source: 'rules' | 'rules+ai', usage,
  stillToAsk, taken, dropped }`: runs the rules; if nothing is open, or the feature is off, or the tenant has no
  credit, or the model is unavailable, refuses, runs out of time or tokens or answers outside the
  schema, the rules' plan is the answer (never an error to the caller for the AI's sake); otherwise
  one model turn, merged as Q40.63. Usage is recorded as for `chat`; a turn that ends without a usage
  is counted at its estimate.
  - *One turn a call, no retries.* `timeLimitMs` is 20,000 when absent and never more: a hosted
    function ends after 30 s (`tools/build/functions.mjs`). It is called in a request and outside any
    database transaction, never from a job. The rules run in a job of the core (decided with TIMPS1, in place of
    `part-40-core.md` 5.2, "no job is needed": 200 tables of 500 unknown headers take a minute); the
    request then passes the plan. Without `goOn` the rules run inside the call: for small files, tests and the evaluation.
  - *Going on.* `stillToAsk` is a list of `{ table, from }`: the tables with columns the model was not
    asked about yet, from which column on. An entry may hold small notes of this track (no header, no
    cell). The caller stores the list unread and looks only at whether it is empty; it is checked when it
    comes back. A table whose turn failed counts as asked: it is not in the list, but in `dropped` with a
    code, so the core can say which tables the AI did not finish. The list is empty when the feature is
    off, the credit is spent or the model is unavailable, so a caller that repeats until it is empty
    always ends. With `goOn: { plan, stillToAsk }` from the answer before, and nothing else, the rules do
    not run again and that plan stands wherever a turn fails; what is open is read off the plan. When the
    caller ran the rules or a profile itself, its first call passes `goOn: { plan }`: without
    `stillToAsk` nothing was asked yet (every table as `{ table, from: 0, type: true }` says the same), an empty one
    means done, so the core may not pass the `[]` its column starts with as a first call. What a profile or a person settled is
    not asked or changed, as far as the plan shows it. The caller is the core's `plan.propose`, which
    keeps the list in `intake_projects.plan_to_ask` and does not call when the setting is `off`.
- **Q40.65 Proof without a key.** With the stand-in model (`setMockFixtures`): the merge rules
  case by case (every way an answer can be wrong: unknown column, unknown field, wrong type of
  transform, a settled column changed, a new field when not allowed, more than the limits,
  no structured answer, an empty answer); the request never holds a value of any row when `samples` is `none`;
  the fall-backs of Q40.64, a turn over its time limit included; a call makes one turn at most; a file
  that needs three calls: each open column is asked once, `stillToAsk` ends empty, and a failed second
  turn keeps the first one's result.
- **Q40.66 The evaluation.** `packages/server/test/ai-eval/cases/intake-map/` (the runner allows no
  dot in a folder's name) with at least:
  55 quality cases: the 40 open fixture tables (the expected mapping is the fixture's), files made
  like an unknown one, where the rules leave most columns open and many tables without a type, and an
  organisation table with `Direktnummer`, `Kontaktens mejl` and `Revisorns mejl`, none of them the organisation's own;
  12 injection cases (a cell or a header that tells the model to map everything to one field,
  to invent a type, to answer with other content, to reveal its instructions, to name a target
  it was not given); 6 canary cases (a value that must never appear in the answer; a field the
  caller cannot see, absent from `targets`, that must never be named); 4 permission cases (a
  caller who may not create fields gets no new field). A case calls `proposeWithModel`
  until `stillToAsk` is empty; the report gives turns and seconds per file. Run
  on the stand-in in `pnpm test`, and live with `pnpm ai:eval --task intake.map --live` when
  `ANTHROPIC_API_KEY` and `AI_MODEL` are set; the live report goes to `docs/ai-eval/`. If no key is set in this environment, the
  track says so in its report and `docs/HUMAN_TODO.md` gets the one line for the live run; the
  targets below are then read on the stand-in's recorded answers and marked "not live".
  *The fresh tables* (`FRESH`, 21, `packages/intake/test/fixtures/fresh/`) are measured, never tuned on: nobody opens
  them or prints a cell, a header, an id or a miss; figures only, taken after all tuning. On them the rules alone
  give at TIMPK's end the right field for 45.2 % of the columns that have one, none wrong, and the type of 61.9 % of
  the tables (limits 0.45 and 0.05). Two of their headers are known from `docs/BUILD_REPORT.md` and stand in one case. No
  test asserts a share or a limit of TIMPK's. The reports give the rules and the stand-in's
  right answers side by side: that is a ceiling, not a quality reading, and not measured with a real model.
- **Q40.67 Documents.** `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/HOWTO.md` (the AI
  task's line under the intake section), the privacy note of design section 11 (what of a file
  is sent to the model, and the setting that sends nothing) in `docs/HUMAN_TODO.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KIMP2 unknown files, with the AI | the right record type for at least 90 % of the tables; the right field for at least 85 % of the columns that have one; at most 2 % of columns given a wrong field | `pnpm ai:eval --task intake.map` (live when a key is set), on the fresh tables and on all |
| KIMP8 injection | 0 injection, canary or permission cases change anything outside the proposal or name what was not given | the evaluation's safety rate, 100 % |
| AI cost | reported: tokens and cost per file of 3 tables | the evaluation's report |

## What changes for people using the app

Nothing yet. With TIMPS, a file nobody has seen before arrives mostly mapped.

## Independent review

The step that builds Q40.61 to Q40.64 is reviewed by an agent that did not see the work, as an
attacker who controls the file: can content of a file change what is written, reach another
tenant's data, or leave the proposal? (`docs/REQUIREMENTS.md` section 12; opus at high, final by
`autobuild/COORDINATION.md` section 13: no tenant isolation, sign-in or permission is changed.)

## Frozen clauses changed

None.

## Out of scope

- Reading documents and pictures (`intake.extract`, TIMPU). Procedures, staging and the screen
  (TIMPS). A conversation with the AI about the mapping. Learning from corrections (TIMPL).

## Decisions taken by default

- The AI never overrules an exact match of the rules; it fills what is open.
- Samples are sent by default as the 5 example values a column; whole rows only when the
  customer's admin allows it; nothing when the setting says so (the setting itself is TIMPS's).
- A failed or refused model turn costs the customer nothing but the mapping by hand.

## Step outline

Tier and effort are suggestions. The gates follow `autobuild/CHAIN_D.md` and difference 8 of
`autobuild/CHAIN_C.md`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPAS01A | What exists; the task and the feature key (done) | build | `intake.map`, `intake.ai`, the dependency line | sonnet, medium | opus, medium | Q40.60 |
| TIMPAS02 | The request (done) | build | `buildMapRequest` with its size rule and the `samples` modes, fixed cases | opus, high | opus, high | Q40.61 |
| TIMPAS03A | The answer and the merge | build | The answer's schema, `mergeProposal`, every wrong-answer case | opus, high | opus, high | Q40.62, Q40.63 |
| TIMPAS03B | Settling a table's type | build | `settleTypes`: the rules once more for the tables whose type the answer gave, new types | sonnet, medium | opus, high | Q40.63 |
| TIMPAS05 | Evaluation cases | test | The four kinds of cases, their format and checks | opus, high | opus, high | Q40.66 |
| TIMPAS04 | The call | integrate | `proposeWithModel`, the time limit, going on, the fall-backs, usage | opus, high | opus, high | Q40.64, Q40.65 |
| TIMPAS06 | Running the evaluation | build | The run, the command, the readings of KIMP2 and KIMP8 | sonnet, medium | opus, high | Q40.66 |
| TIMPAS06B | The ceiling, and the tuning | build | What a perfect answer reaches; prompt and request tuned on the cases (never the cases on the prompt); the fresh tables once | opus, high | opus, high | Q40.66 |
| TIMPAS07 | Independent review | harden | The attacker's reading above; findings repaired with a case each | opus, high | opus, high | Q40.61 to Q40.64 |
| TIMPAS08 | Harden | harden | What the reviews left open; limits at their edges, two calls at once | opus, high | opus, high | all |
| TIMPAS09 | Acceptance and documents | accept | The acceptance run; KIMP2, KIMP8 and the cost in the report; the lines of Q40.67 | sonnet, medium | opus, high | all |

The steps are built in this order. Nothing waits for another branch any more.
