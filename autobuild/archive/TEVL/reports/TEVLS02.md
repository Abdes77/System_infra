STATUS: DONE

# TEVLS02: Scenario matrix, oracle, simulated customer and conversation driver

## Done when

- `pnpm verify` exits 0. I ran it once, last, in the background. It ended `verify: pnpm test ok in 875.2 s` / `verify: ok in 875.4 s` / `EXIT=0` (894 test files passed, 17 skipped; 32487 tests passed).
- `pnpm test packages/ai-evals/test/scenarios.test.ts packages/ai-evals/test/customer.test.ts packages/ai-evals/test/conversation.test.ts` gives `Test Files 3 passed (3)`, `Tests 42 passed (42)`. Each file starts with `// @vitest-environment node`. The cases the brief names:
  - Same input, same matrix: "is the same on every build: the same input gives the same matrix".
  - An unknown suite, persona, profile or scenario throws `EvalConfigError`: "selects by suite, persona, profile and id, and refuses a name it does not know".
  - The oracle gives every legitimate outcome (full, minimal, each signal, `null` for `oracle_or_none`, nothing for `any`): "gives every legitimate outcome…", "builds the minimal record…", "is the caller's rule…".
  - A structured move is used as given: "asks for a structured move and uses the move as given".
  - A failed or unusable move is replaced by the stand-in: "replaces a move outside the schema…" and "replaces a failed turn…". In the conversation it is also a `simulator_replaced` event.
  - Each end of a transcript gives the right `EndReason`:
    - turn limit → `max_turns`
    - silence and return → events `customer_silent` and `customer_returned`, with the follow-up 13 h and the return 26 h after the last reply
    - ceiling → `EvalAbortError`, for a slow bot and for a slow customer
    - throwing bot → `error`, with a `failed` bot entry and an `error` event
    - also covered: `handed_off`, `bot_stopped_replying`, `script_finished`, `customer_left`
- `node tools/checks/no-crm-code.mjs` gives `no-crm-code ok: 958 files`. `node tools/checks/egress-only.mjs` gives `egress-only ok`. Both also passed inside `pnpm verify`.
- `! grep -rniwE 'zip|plumb\w*|roof\w*|lead_field|assessLead|emergency_handling' packages/ai-evals/src` exits 0.
- `THIRD_PARTY.md` has one row for each of the 5 ported source files and the 3 tests (8 rows; checked with `grep -c`).
- `pnpm --filter @erp/ai-evals typecheck` passes. `biome check packages/ai-evals` is clean.

## What was built

- `packages/ai-evals/src/scenarios/matrix.ts`:
  - `buildMatrix` keeps the source's rotation, `persona.channels`, a generalised core rule and the start time via `Intl.DateTimeFormat` (`zonedInstant`).
  - `selectScenarios(all, filter)`.
- `packages/ai-evals/src/scenarios/oracle.ts`: `expectedOutcomes` and `factsFromTruth`.
- `packages/ai-evals/src/simulate/customer.ts`:
  - `createCustomerSimulator({ port, style?, cues? })`, `customerSystemPrompt`, `customerMessages`, `customerHints`, `CUSTOMER_PROMPT_VERSION`.
  - `CustomerMoveSchema` is passed as `output`.
- `packages/ai-evals/src/simulate/stand-in-customer.ts`: `standInCustomerModel()` (model `stand-in-customer-1`, tokens 0) and `standInMove(hints)`.
- `packages/ai-evals/src/simulate/conversation.ts`: `runConversation({ scenario, bot, customer, clock, ceilingMs, signal, rep, maxCustomerTurns?, nudgeDelaysMinutes? })`.
- `packages/ai-evals/test/fixtures/demo.ts`:
  - `demoWorld()` and `demoScenarios()`: 20 scenarios, 4 suites × 5 personas.
  - The personas: ready, browser, silent returner, fully scripted spammer, and an injector whose `forbiddenInReplies` holds a forbidden word.
  - 3 profiles, 2 channels, and the world's own rule `demoDecide`.
  - Also `demoScenarioById`.
- Additive exports in `src/index.ts`. The stand-in exports were also added to `src/testing/index.ts`.

## Rule 14/15 search and reuse

- No npm search was needed. The step is the owner's own code, ported (rule 15). The only generic piece is turning a local time into UTC, and the brief says to use `Intl.DateTimeFormat` with no new package.
- From TEVLS01 I reused, and did not copy:
  - `ModelPort`, `BotPort`, `Clock`/`fixedClock`
  - the transcript types and helpers (`usageOf`, `addUsage`, `NO_USAGE`)
  - `EvalAbortError`, `failureClass`, `failureMessage`
  - `scriptedBot`, `scriptedModel`, `customerSays`, `botSays`, `demoScenario` and `DEMO_*` (the demo world's first suite, profile and persona)
- The DECISIONS line "reuse existing … instead of port" records this.

## Deviations

- `buildMatrix` also takes `required` (a list, or a function of suite, profile, channel and start). Its `decide` gets that context as a second argument, because the caller's rule depends on the profile, as the source's did on settings. The oracle itself is `expectedOutcomes(instance, decide(facts), { required })` as briefed.
- The source's photo-count variant of the oracle and its spam special case are not kept. A caller models them with possible signals and its own rule.
- `outcomes: 'any'` gives `undefined` (the source gave `[]`). Without `decide`, no scenario expects an outcome.
- The simulator does not replace two kinds of failure; it throws them:
  - a stop (`EvalAbortError`), so the ceiling is not hidden;
  - a `config` failure, so a live run does not quietly become a stand-in run.
  - Every other failure, and every answer outside the schema, is replaced by the stand-in with a safe reason.
- `CustomerMoveSchema` requires 1 to 3 messages, as briefed. So a customer who leaves writes a last line; the stand-in says "Never mind." when ignored.
- How `runConversation` treats time and some of its inputs:
  - It keeps its own conversation time, starting at `scenario.startAt`, and never waits.
  - The injected `clock` only measures bot latency, so the concurrent conversations of TEVLS04 can share one clock.
  - `rep` names the conversation in its `EvalAbortError` and goes into the stand-in hints.
  - Handoff and end are the bot action kinds `handoff` and `end` (exported as `HANDOFF_ACTION` and `END_ACTION`).
  - An attachment reaches the bot as `[Attached file: …]` after the message text, because `ConversationMessage` (in `ports.ts`, frozen) carries text only.
- The stand-in customer answers the revealed fact keys the bot names, by the key's own words or by the caller's `cues`, two per move. It leaves on the persona's last allowed turn.
- All of the above is recorded as TEVLS02 lines at the end of `docs/DECISIONS.md`. `ports.ts`, `types.ts` and the frozen files were not changed.

## Skipped

- None. No live check: model calls in the tests go only through `scriptedModel` and the stand-in.
- No UI in this step, so there are no `UI_DEFERRED` lines.
