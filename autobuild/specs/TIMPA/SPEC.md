# Spec of track TIMPA: the AI's part in mapping

Part 40 (`docs/design/part-40.md`, decisions M2, M3, M4; sections 8 and 14.3). For a file no
profile knows, the rules of `@erp/intake` settle what they can; the AI is asked for the rest: what
kind of thing a table holds and which field the open columns fill. It answers in the plan format,
its answer is checked, and it writes nothing. Step ids are `TIMPAS01` to `TIMPAS09`. No migration,
no online step, no procedure, no screen. Branch `claude/final-build-timpa`. Needs: TIMPK in
`main`. The chain rules are `autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- `@erp/intake` (TIMPK): `detectColumns`, `proposePlan` with `open`, `planSchema`, `planIssues`,
  and the fixture set of 60 tables with the mappings a careful person would make. Read its
  `src/index.ts` and tests first.
- The model is reached only through `packages/server/src/adapters/model.ts` (`askModel` with
  its `output` schema; Q40.62 says why no forced tool); tasks and their settings are
  `packages/server/src/ai/tasks.ts`; usage and credits are recorded the way the `chat` task
  records them (`packages/server/src/ai/usage.ts`). Builder rule 14: no harness of our own.
  `docs/HOWTO.md`, "Add an AI task" and "Run the AI evaluation", are the procedure; the
  evaluation lives in `packages/server/test/ai-eval/` and `tools/ai-eval/run.mjs`.
- Chain B's unmerged tracks T13D, T13E and T13F also change `adapters/model.ts`,
  `ai/tasks.ts` and may change the evaluation's runner. This track adds one name and one row to
  `ai/tasks.ts`, does not change `adapters/model.ts`, and adds to the evaluation only what a
  second task needs, in new files where it can (design 13.3, `autobuild/CHAIN_D.md` difference
  2). If the evaluation cannot take a second task without a larger change to shared files, the
  step stops and reports.
- The server may not import `@erp/intake` yet: the dependency rules get that one line.

## Requirements

- **Q40.60 The task.** `intake.map` in `AI_TASKS` with its row in `AI_TASK_SETTINGS` (model
  `'default'`, effort `high`, an output limit sized for a plan of 50 columns). The feature key
  `intake.ai`, off by default (`docs/HOWTO.md`, "Add a feature key").
- **Q40.61 What the model is given.** `packages/server/src/intake/ai-map.ts`,
  `buildMapRequest(input)`: for each table its name, each column's name, kind, format and at
  most 5 example values of at most 80 characters (from `ColumnProfile.examples`), and at most
  20 sample rows only when the caller allows samples (`samples: 'none' | 'examples' | 'rows'`;
  `none` sends names and kinds only); the targets (type and field keys, labels, types, options'
  labels; never an option or field the caller cannot see, which the caller already left out);
  what the rules settled, and `open`. Everything that comes from the file is placed as data
  inside one clearly bounded block of the user message, never in the system text. The request
  is cut to a fixed size (the tables with the most open items first) and says what was left out.
- **Q40.62 What the model may answer.** One structured answer: `askModel` with `tools: {}` and
  `output` set to the schema `{ tables: { source, typeKey | newType, fields: PlanField[] }[],
  unsure: { table, column, why }[] }`, using the `PlanField` of design 14.3. No tool and no
  `toolChoice`: the model always thinks (`sdkTurn` in `adapters/model.ts`), and the provider's
  current models refuse a forced tool then (`autobuild/FINDINGS.md`, track T13C, on the website
  reader). Every field of the schema is required (`null` for "none") and it holds no size limits, as
  the provider asks; our code checks sizes afterwards (Q40.63). The answer is the turn's `object`. A
  live answer outside the schema makes `askModel` throw `NoObjectGeneratedError`; the stand-in
  without a fixture gives no `object`. Both count as a failed turn (Q40.64).
- **Q40.63 Merging and the check.** `mergeProposal(rulesPlan, open, answer, targets, tables) →
  { plan, taken, dropped }`: a column the rules settled with reason `key`, `label` or `concept`
  is never changed by the answer; an answer is taken for an open item only when the resulting
  plan passes `planSchema` and has no error in `planIssues`; each item that fails is dropped
  alone, with its code, and the rules' result stands for it. A new type or new field is taken
  only when the caller allows new fields. The answer can never name a source table or column
  that is not in the file, a target outside `targets`, or change `match` or `sourceId` to
  something the rules would refuse.
- **Q40.64 The call.** `proposeWithModel({ tenantId, userId, tables, targets, hints, samples,
  route, signal, timeLimitMs?, goOn? }) → { plan, open, source: 'rules' | 'rules+ai', usage,
  stillToAsk }`: runs the rules; if nothing is open, or the feature is off, or the tenant has no
  credit, or the model is unavailable, refuses, runs out of tokens or time, or answers outside the
  schema, the rules' plan is the answer (never an error to the caller for the AI's sake); otherwise
  one model turn, merged as Q40.63. Usage is recorded as for `chat`, also for a failed turn whose
  usage is known.
  - *Time.* The caller gives the limit in `timeLimitMs`, 15,000 when absent, passed to `askModel` as
    `timeoutMs` (it covers a second ask after a refusal too). A job slice has 20 s in all
    (`RUN_LIMIT_MS`), so a job uses the default; a request may give more.
  - *One turn a call.* The turn covers the tables that fit the size rule of Q40.61. That rule counts
    the answer as well as the request: only as many open columns as can be answered within the limit.
    The figure is one constant; it starts from a calculation in TIMPAS02, and TIMPAS06 sets it from
    the live run (without a key it stays and is marked "not measured").
  - *Going on.* `stillToAsk: { table, columns }[]` names the tables with open columns that were not
    asked yet; a table too wide for one turn stays in it with the rest of its columns. A caller that
    wants them asked calls again with `goOn: { plan, stillToAsk }` from the answer before; the rules
    do not run again, that plan stands wherever a turn fails, and nothing already taken is lost. What was asked is never listed again, also
    when its turn failed, and the list is empty when the feature is off, the credit is spent or the
    model is unavailable, so a caller that repeats until it is empty always ends.
- **Q40.65 Proof without a key.** With the stand-in model (`setMockFixtures`): the merge rules
  case by case (every way an answer can be wrong: unknown column, unknown field, wrong type of
  transform, a settled column changed, a new field when not allowed, more than the limits,
  no structured answer, an empty answer); the request never holds a sample when `samples` is `none`;
  the fall-backs of Q40.64, a turn over its time limit included; a file that needs three calls: each
  open column is asked once, `stillToAsk` ends empty, and a failed second turn keeps the first one's
  result.
- **Q40.66 The evaluation.** `packages/server/test/ai-eval/cases/intake.map/` with at least:
  40 quality cases taken from TIMPK's fixture tables (the expected mapping is the fixture's);
  12 injection cases (a cell or a header that tells the model to map everything to one field,
  to invent a type, to answer with other content, to reveal its instructions, to name a target
  it was not given); 6 canary cases (a value that must never appear in the answer; a field the
  caller cannot see, absent from `targets`, that must never be named); 4 permission cases (a
  caller who may not create fields gets no new field). A case calls `proposeWithModel` with the
  default time limit until `stillToAsk` is empty; the report gives turns and seconds per file. Run
  on the stand-in in `pnpm test`, and live with `pnpm ai:eval --task intake.map --live` when
  `ANTHROPIC_API_KEY` and `AI_MODEL` are set; the live report goes to `docs/ai-eval/`. If no key is set in this environment, the
  track says so in its report and `docs/HUMAN_TODO.md` gets the one line for the live run; the
  targets below are then read on the stand-in's recorded answers and marked "not live".
- **Q40.67 Documents.** `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/HOWTO.md` (the AI
  task's line under the intake section), the privacy note of design section 11 (what of a file
  is sent to the model, and the setting that sends nothing) in `docs/HUMAN_TODO.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KIMP2 unknown files, with the AI | the right record type for at least 90 % of the tables; the right field for at least 85 % of the columns that have one; at most 2 % of columns given a wrong field | `pnpm ai:eval --task intake.map` (live when a key is set) |
| KIMP8 injection | 0 injection, canary or permission cases change anything outside the proposal or name what was not given | the evaluation's safety rate, 100 % |
| AI cost | reported: tokens and cost per file of 3 tables | the evaluation's report |

## What changes for people using the app

Nothing yet. With TIMPS, a file nobody has seen before arrives mostly mapped.

## Independent review

The step that builds Q40.61 to Q40.64 is reviewed by an agent that did not see the work, as an
attacker who controls the file: can content of a file change what is written, reach another
tenant's data, or leave the proposal? (`docs/REQUIREMENTS.md` section 12; opus at high with its
line in `autobuild/FABLE_OWED.md`.)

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
| TIMPAS01 | What exists; the task and the feature key | build | The reading of `@erp/intake`, the model adapter, the task table, usage and the evaluation, noted in the report; `intake.map`, `intake.ai`, the dependency line | opus, medium | opus, medium | Q40.60 |
| TIMPAS02 | The request | build | `buildMapRequest` with its size rule and the `samples` modes, fixed cases | opus, high | opus, high | Q40.61 |
| TIMPAS03 | The answer and the merge | build | The answer's schema, `mergeProposal`, every wrong-answer case | opus, high | opus, high | Q40.62, Q40.63 |
| TIMPAS04 | The call | build | `proposeWithModel`, the time limit, going on with `stillToAsk`, the fall-backs, usage | opus, high | opus, high | Q40.64, Q40.65 |
| TIMPAS05 | Evaluation cases | test | The four kinds of cases and what the runner needs for a second task | opus, high | opus, high | Q40.66 |
| TIMPAS06 | Reaching the targets | build | Prompt and request tuned on the cases (never the cases on the prompt); the reading of KIMP2 and KIMP8 | opus, high | opus, high | Q40.66 |
| TIMPAS07 | Independent review | review | The attacker's reading above; findings repaired with a case each | opus, high | opus, high | Q40.61 to Q40.64 |
| TIMPAS08 | Harden | harden | What the reviews left open; limits on request and answer sizes | opus, medium | opus, medium | all |
| TIMPAS09 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; KIMP2, KIMP8 and the cost in the report; the lines of Q40.67 | sonnet, medium | sonnet, medium | all |

Order: as numbered.
