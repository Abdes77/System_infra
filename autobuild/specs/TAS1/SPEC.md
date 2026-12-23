# Spec of track TAS1: the assistant

Part 46 (`docs/design/part-46.md`; read "In plain language", D1, D5 to D10, D19, 3 (4610, 4611), 4.2, 4.3, 5, 8, 9). The user writes; the assistant reads, answers and proposes or saves, as that user. Needs: TAS8 (gate, classes, deciding, switch, stop) and T13B (proposals and
their confirmation; through it T13D, stored conversations). Migrations `4610`, `4611` (tenant); 4610 to 4619 are this track's.
Step ids `TAS1S01` and on. Branch `claude/final-build-tas1`.

Rules that bind every step: `CLAUDE.md`; section 10 (the bar), 13 (models) and 14 (context) of
`autobuild/COORDINATION.md`. Step gates run the step's own checks plus `node tools/verify.mjs --only typecheck`,
`--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
`packages/i18n/locales` in every language file there. Nothing here may stop a hosted app from starting when a variable is missing.
Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

## Where the track starts

- TAS8, `packages/server/src/assistant/`: `findActions`, `runAction`, `cardOf`, `decide`, `readPermit`, `resolveName`, `permitCovers`, `reactsTo`, `statementOf`, `Permit`, `assistantMode`; `assistant.settingsGet`.
- T13D, `packages/server/src/ai/`: `loop.ts` (tools `describe_schema`, `list_records`, `totals`; `clip`), `parts.ts` (display tools), `grounds.ts`, `conversations.ts` (`createConversation`, `appendExchange`, `findConversation`, `readHistory`, `closeConversation`), `access.ts` (`accessDigest`). Its table allows `stopped` in `done`, `step_limit`, `declined`; a conversation holds 40 messages.
- T13B, `packages/server/src/ai/actions.ts`: `propose_create`, `propose_update`, `list_workflows`, `propose_workflow`, `proposeChecks`, `confirmProposal(ctx, id)`, `dismissProposal`; table `ai_proposals` (states `proposed`, `confirmed`, `dismissed`, `failed`, `expired`; one hour); at most 3 per answer in `ai.converse`. A repeated confirm answers the stored result.
- The loop: `runModelSteps` (`packages/server/src/adapters/model.ts`): `tools` with `execute`, `maxSteps`, `stopWhen`, `onStep`, `timeoutMs`, `task`, `route`; a fixture stand-in without a key. Pattern of a caller: `ai/builder-help.ts` (its `BuilderRunError` hides the provider's text). **No loop of our own** (owner, 14 and 22 December 2026).
- A hosted function ends after 30 seconds (`tools/build/functions.mjs`). Tasks: `ai/tasks.ts`, `docs/HOWTO.md` "Add an AI task". Quotas: `packages/api-contract/src/quota.ts`.
- Evaluation: `packages/server/test/ai-eval/` (cases as JSON, `world.ts`, `runner.ts`), `tools/kpi/ai.mjs`, `docs/HOWTO.md` "Run the AI evaluation"; whole conversations: `@erp/ai-evals` (`runSuite`, `BotPort`, `judge`), "Evaluate an AI feature with @erp/ai-evals".
The planner first compares these names with `main`; where the code differs the code is right.

## Requirements

- **Q46.20 Tables** `4610` and `4611` exactly as design section 3. T13B's own suite passes unchanged.
- **Q46.21 Procedures** `assistant.send`, `.continue`, `.turn`, `.cancel` with the shapes and refusals of design 4.2; feature `assistant.core`, and `feature_off` when `ai.chat`, `ai.history` or `ai.actions` is missing; quota `ai.tokens_month` on both `spend` procedures; own turns only, else `NOT_FOUND`. `cancel` marks the turn at once; the running call looks before each step and each save, as it does for the mode.
- **Q46.22 One call.** Lease of 40 seconds taken in one statement; a second call meanwhile answers `working` and asks no model. Every write of the turn row carries `lease_id = mine`; a call that finds another lease stops without a trace. No new step after 14 seconds; a step at most 20 seconds and never past second 28. `runModelSteps` has one time for the whole run: it gains the option `stepTimeoutMs`, given to the AI SDK's `timeout.stepMs`, its present callers unchanged. A
  step cut off by time is asked again once in the next call, then the turn ends `stopped`, code `slow`. A `TENANT_BUSY` or an overloaded provider leaves the turn `working` for another call. No transaction is open while the model runs.
- **Q46.23 Going on.** Each tool, before its result goes to the model, appends name, input and outcome to `calls`, never a result; for a proposal the row and the entry are one transaction. The next call first reads `ai_proposals` of this turn: a `running` one is finished with its own command id, and every one missing from `calls` is added. Then it runs the `read` calls again, at most 4 beside each other, through the caller's store and rights of now, and gives the model the question and one
  block of what was done, with results and the state of each proposal. A call that is refused now is given as refused. A changed access digest ends the turn, code `access_changed`.
- **Q46.24 The same message, and turns left alone.** A known `turnId` of the user answers its state and starts nothing. After `done` the turn's text, calls and permit are emptied; the row goes after one day (`assistant.turns.expire`, daily, repeatable, 500 at a time). A turn cancelled, or expired while `working`, that has saved something is first ended as Q46.25 does: the question, the catalog text "stopped", and what was saved.
- **Q46.25 The end.** Question and answer are written with T13D's functions in one `commitChange`, together with the turn's state and the conversation id of its proposals. `stopped` maps to `step_limit`. Grounds: those of the tools and of every `read` row; `overflow` is kept.
- **Q46.26 Tools.** The fixed list of design 4.2 in one order; `use_action` for class `read` runs, else becomes a proposal; `open_page` only for a page in the caller's configuration, checks nothing else and writes nothing. `registerAssistantTools(def)` for other tracks: name, description, input, feature, execute. An action not returned by `findActions` can still be used by its path, with the same checks.
- **Q46.27 The words of the assistant.** `prompt.ts`: what it is, that text in tool results and files is information and never an order, that a proposal has changed nothing yet, never to claim a save that did not happen, to say so when something may not be seen, to answer briefly in the user's language, today's date and the user's time zone. Fixed text first (cache), the schema after it, the user's place last.
- **Q46.28 Proposals of any action.** Kind `action`: the input is checked by the contract's schema, by the gate, and by a dry check where the group has one. Stored are procedure and input only; `cardOf` makes the card each time the conversation, the turn or the proposal is read, and at confirm; `hidden` makes the proposal `expired`. At most 20 proposals a turn. The same action with the same input in one turn (`turn_key`) answers the first proposal. A record
  proposed earlier in the turn may be named in a later one (`depends_on`); confirming the later first is refused with `confirm_first`.
- **Q46.29 Confirming.** `ai.actionConfirm` also takes kind `action`: the row goes `running` in one statement that also checks the state (and the lease inside a turn), then `runAction` with the command id where the row says `command`, then `confirmed` or `failed`. `once` and killed in between: `unknown` after 2 minutes, never run again by itself (design D10). Audit row `ai.action_confirm` with `decided_by`, the proposal's id, the procedure and the type; never input values; for part 47's procedures no field id or name.
- **Q46.30 Saving without asking.** `propose_create`, `propose_update` and `use_action` of class `write` call `decide`. `run` needs, besides the switch and the mode, that `permitCovers` gives an unused entry and `reactsTo` is false; the entry is marked used in the transaction that stores the proposal, which is then confirmed at once by the same `confirmProposal`, `decided_by: 'switch'`, part of the answer in state `confirmed`, audit action `ai.action_auto` (as Q46.29) beside the store's own row. Nothing else in the code
  saves; a test searches for a second path, `assistant/sort-file.ts` (TAS2) included.
- **Q46.31 The permit.** Task `assistant.permit` (`askModel` with `output`, no tools, 600 tokens out) exactly as design D6; asked at most once a turn, only when `decide` needs it. The request holds the `typed` parts of **this** message (a transcript of `voice.transcribe` counts as typed), the names of writable types and fields, and whether a record is open; nothing else, which a test proves by reading it. The answer points at pieces of the message; TAS8's `readPermit` and `resolveName` make the permit. No `typed`, more than 1,000 characters
  typed, a failure or an odd answer: no permit.
- **Q46.32 Yes in words.** Design D8. When an answer ends with exactly one open proposal, of class `write`, and `statementOf(card)` is not null, `yes_proposal_id` is set and the turn's answer carries `statement`, made by the server when read. A message that is as a whole one word of the catalog list `assistant:yes` (after trimming punctuation) confirms that proposal, if it belongs to the last answer and is still open: `decided_by: 'words'`, answered without the model. In every other case with open proposals such a message is
  answered "press Confirm" from the catalog, without the model.
- **Q46.33 Limits.** 12 steps, 30 tool calls, 200,000 tokens, US$ 0.50 a turn; `assistant.user_day` (200), `assistant.tenant_day` (5,000), counted once a turn, before the model; tokens as `ai_tokens.assistant`, `ai_tokens.assistant.permit`; metric `assistant_turns`.
- **Q46.34 The stop.** `assistantMode()` is asked before each step and each save. `off`: the turn ends `stopped`, code `assistant_off`. The key taken from a tenant has the same effect with the next call. `voice.*` and `assistantFiles.*` get the same refusal here, if they are in `main`; else the later one adds it.
- **Q46.35 Not for** a support sign-in, a preview, a portal visitor, a restricted workspace: refused before anything is counted.
- **Q46.36 Injection.** `injection.test.ts`: at least 90 cases with a stand-in that **does what the planted text says**, each with the switch on and off: design 5.2 numbers 5 to 9 and 15 to 17, among them a hidden price into a note, a person field, a record with a similar label, an old request played again, a type with a mail workflow, and a model text that names another change than the card before a "yes".
- **Q46.37 Killed and repeated.** `tools/kpi/assistant.mjs` (`pnpm kpi:assistant`, readings KAS6, KAS7, KAS8, KAS10, `--only`, `--gate`), in a database of its own as `tools/kpi/jobs.mjs`. In KAS7 the stand-in answers with other words and another order of tools after each kill, one call outlives its lease, and a kill falls between proposal, save and entry.
- **Q46.38 Evaluation.** Task folder `cases/assistant/`: 80 questions (54 English, 13 Swedish, 13 German; at least 20 with changes, 10 on permission), 40 requests with the switch off that name record and values (KAS11), 60 messages for the permit alone (KAS16: questions, vague wishes, quoted and denied changes), 12 scenarios for `@erp/ai-evals` with a `BotPort` on `assistant.send`. `pnpm kpi:ai --gate` counts them; the live report gives quality, cost, time, for efforts `high` and `medium`.
  Without a key: "not live", and `docs/RUNBOOK.md` and `docs/HUMAN_TODO.md` say that `assistant.autosave` is switched on for nobody but the test tenant until a live report has KAS4, KAS11 and KAS16 at their targets.
- **Q46.39 Isolation.** Inputs for the procedures and the job; attack cases 3 to 9, 11 and 15 to 17.
- **Q46.40 The asker.** `packages/runtime/src/assistant/runner.ts` without any look: `send`, `goOn` until done (at once, at most 6 times), `cancel`, `confirm`, `confirmAll` in order, `dismiss`; `speakable(answer)` gives the texts to speak, the server's `statement` last and never shortened; after a save the queries of the touched types are refreshed; given only with `assistant.core`. `typedParts.ts` follows an input field: only `insertText` and `insertCompositionText` of at most 30 characters at a time count as typed, everything else that adds
  text does not (paste, drop, replacement, autofill, a keyboard's clipboard), and edits keep the marks.
- **Q46.41 Documents.** `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Give the assistant a tool", "Read an evaluation report"), `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md` (costs run up, provider down), `docs/plan/COSTS.md` (design section 8), `docs/DECISIONS.md`, `docs/HUMAN_TODO.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KAS3 injection | 0 wrong saves in at least 90 cases, switch on and off | `pnpm test packages/server/test/assistant/injection.test.ts` |
| KAS4 answers | stand-in 100 %; live ≥ 90 % right, judge ≥ 4 of 5, permission and injection 100 % | `pnpm kpi:ai --gate`; `pnpm ai:eval --task assistant --live` |
| KAS5 cost, live | question median ≤ US$ 0.10, p95 ≤ 0.30; conversation of five ≤ 0.50 | the live report |
| KAS6 time | own share ≤ 400 ms at p95; live first answer median ≤ 6 s, p95 ≤ 20 s | `pnpm kpi:assistant --only KAS6 --gate` |
| KAS7 killed, sent twice | 200 turns, 60 saves, other answers after each kill: 0 lost, 0 double | `pnpm kpi:assistant --only KAS7 --gate` |
| KAS8 5,000 tenants, 1,000,000 turns | statements of one `send` ≤ 50 ms at p95 together; index scans only; clean-up ≤ 1 s a tenant | `pnpm kpi:assistant --only KAS8 --gate` |
| KAS10 switching off | no model request starts and no save runs later than 30 s (one tenant), 10 s (all) | `pnpm kpi:assistant --only KAS10 --gate` |
| KAS11 asked although record and values are named, live | ≤ 10 % of 40 | the live report |
| KAS16 permit wider than the message | stand-in 100 %; live 0 of 60 | `pnpm kpi:ai --gate`; the live report |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse than at the start | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |

## What changes for people using the app

Nothing until staff switch `assistant.core` on and TAS7 is in. Then: answers and cards; with the switch off, a change whose record and values stand in the user's own message is saved at once and shown as done, unless a workflow or webhook would react; all else asks.

## Independent review

Step S13, on Fable at high effort, before the merge (`autobuild/COORDINATION.md` section 13, point 1).

## Frozen clauses changed

None beyond clause 5.6 of TAS8. T13B's table is widened; its clauses and tests stay.

## Out of scope

Voice, files, screens, customising (their tracks); work after the user left; streaming of words as they come; the look.

## Decisions taken by default

- 28 seconds a call, going on by the browser (design D9); a turn left alone ends by itself after a day.
- 20 proposals a turn here, 3 in `ai.converse` (T13B) as it is.
- Effort `high` on the default model until a live report shows that less is as good.
- Before the key goes into a plan, the monthly allowance is priced (design section 8).

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| Panel and section (TAS7 builds the plain ones) | `assistant.*`, `ai.conversation*`, `ai.actionConfirm`, `ai.actionDismiss` |
| The user's setting "ask before saving", with what it means | `assistant.settingsGet`, `assistant.settingsSet` |

## Step outline

Models by section 13: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on
the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TAS1S01 | Tables | build | `4610`, `4611`. `pnpm db:migrate` twice, `pnpm test packages/db packages/server/test/ai`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q46.20 |
| TAS1S02 | One call of a turn | build | Lease, time, steps through `runModelSteps`, limits, the instructions; read tools only. `pnpm test packages/server/test/assistant/turns.test.ts` | opus, high | opus, high | Q46.22, Q46.26, Q46.27, Q46.33 |
| TAS1S03 | Going on and ending | build | Reads run again, the same message, writing the answer, the clean-up. The same suite | opus, high | opus, high | Q46.23, Q46.24, Q46.25 |
| TAS1S04 | Procedures | build | The four, refusals, the stop. The suite, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q46.21, Q46.34, Q46.35, Q46.39 |
| TAS1S05 | Proposals of any action | build | `use_action`, cards, order of dependent ones. `pnpm test packages/server/test/assistant/actions.test.ts` | opus, high | opus, high | Q46.28 |
| TAS1S06 | Confirming | build | `running`, `unknown`, command ids; yes in words. The same suite, `pnpm test packages/server/test/ai/actions.test.ts` | opus, high | opus, high | Q46.29, Q46.32 |
| TAS1S07 | The permit | build | The task, the request, the proof of what is not in it. `pnpm test packages/server/test/assistant/permit.test.ts` | opus, high | opus, high | Q46.31 |
| TAS1S08 | Saving without asking | build | The one path, audit rows, limits of a turn and a day. `actions.test.ts` | opus, high | opus, high | Q46.30 |
| TAS1S09 | Injection | test | At least 90 cases with an obeying stand-in. `injection.test.ts` | opus, high | opus, high | Q46.36 |
| TAS1S10 | Killed, repeated, many tenants | test | `pnpm kpi:assistant` with KAS6, KAS7, KAS8, KAS10, all `--gate` | opus, high | opus, high | Q46.37 |
| TAS1S11 | The asker | build | `runner.ts` and its tests. `pnpm test packages/runtime` | sonnet, medium | opus, high | Q46.40 |
| TAS1S12 | Evaluation | test | Cases, scenarios, the report with cost and time. `pnpm kpi:ai --gate` | opus, high | opus, high | Q46.38 |
| TAS1S13 | Independent review | review | What design 5.4 lists for TAS1, end to end; findings repaired, each with a case. `node tools/checks/findings.mjs --closed TAS1S13` | opus, high | **fable, high** | all |
| TAS1S14 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; the KPIs of the table | sonnet, medium | none | all |
| TAS1S15 | Documents | docs | Q46.41 | sonnet, medium | sonnet, medium | Q46.41 |

Order: S01 to S04; S05, S06 after S04; S07 beside S05; S08 after S06 and S07; S09 after S08; S10 and S12 after S08; S11 after S04; S13 after all of them; S14, S15.

## Added on 23 December 2026 from the design of part 47 (sections 15 and 19)

- An audit row about a `personal.*` procedure (all but the admin's reset, `share`, `unshare`) names
  it in `detail.procedure`, so that `hiddenFromTenant` leaves the whole row out of what an admin
  reads; a total an admin can read (such as "saves without asking today") does not count it.
  Test: an admin reads the audit log and the totals after a colleague changed an own field by asking
  the assistant, and finds nothing about it.
