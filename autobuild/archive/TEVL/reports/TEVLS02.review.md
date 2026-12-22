# TEVLS02 review

No changes needed.

## What I checked

- **Brief against the diff** (`ac6a0afd..2337e4b9`). These are all present with the signatures the brief names:
  - `buildMatrix`, `selectScenarios`, `zonedInstant` (from `Intl.DateTimeFormat`, no new package)
  - `expectedOutcomes`, `factsFromTruth`
  - `createCustomerSimulator({ port, style? })`, `customerSystemPrompt`, `customerMessages`, `CUSTOMER_PROMPT_VERSION`, `CustomerMoveSchema` (1..3 messages, each up to 1,500 chars; `attach`; `leave`, which may be null)
  - `standInCustomerModel()` (`stand-in-customer-1`, reads `hints`, answers `object` and `text`, 0 tokens) and `standInMove`
  - `runConversation({ scenario, bot, customer, clock, ceilingMs, signal, rep })`
  - `test/fixtures/demo.ts` (`demoWorld()`, and `demoScenarios()` with 20 scenarios: 4 suites × 5 personas, 3 profiles, 2 channels, a `decide` rule; one persona fully scripted, one silent returner, one with a forbidden string)
- **Faithfulness to the port source** at `5e75fe3`. I compared each target with its source file:
  - `matrix.ts` keeps the profile rotation `(persona + suite) % profiles`, the channel rotation `personaIndex*2 + suiteIndex` that honours `persona.channels`, and the core rule, generalised from 6 suites to `floor(n/2)`.
  - `oracle.ts` gives the full and minimal records, one per signal, and `oracle_or_none` adds `null`.
  - The conversation loop keeps the same end-reason order: leave, then held or handed off, then `max_turns`, then `script_finished`. It also keeps silence → nudges → return.
- **Correctness edge cases.**
  - Time: I traced `zonedInstant` across a daylight-saving gap and an overlap; the results are reasonable. An unknown zone, a date that does not exist and a malformed time all raise `EvalConfigError`.
  - Silence and return timing: no nudges; nudge delays that add up to more than the time away (a floor of 30 min applies).
  - Stopping: `untilAborted` attaches a handler to the work, so a late rejection after an abort raises no unhandled rejection. An abort raises `EvalAbortError` for both the bot and the customer.
  - Failures: a config or stop failure of the customer port is thrown, not replaced. A move outside the schema, or one left empty after trimming, is replaced by the stand-in with a safe reason.
  - Input checks: duplicate ids, empty lists, and a persona that can use none of the channels are all `EvalConfigError`.
- **Security.**
  - The stand-in `hints` are not forwarded by `askModel`: `packages/server/src/adapters/model.ts` passes only system, messages, tools, output and signal.
  - Bot text shown to the simulated customer has its `<` and `>` neutralised.
  - `failureMessage` keeps request bodies out of `replacedBecause`; a test checks this with a secret in an `APICallError`.
  - Cue words are escaped before they go into a RegExp.
- **Rule 15 reuse.** The step uses TEVLS01's ports, transcript helpers, errors, `scriptedBot`/`scriptedModel` and `DEMO_*` and copies none of them; the demo world builds on `DEMO_SUITE`, `DEMO_PROFILE` and `DEMO_PERSONA`. The only time-zone helper elsewhere on main is internal to `@erp/formula` (`fromLocal`, not exported), and the brief says to use `Intl.DateTimeFormat` with no new package. So this is not a duplicate port.
- **Honest tests.** All three files start with `// @vitest-environment node`. They cover every item the brief names:
  - the same input gives the same matrix;
  - an unknown suite, persona, profile or scenario throws;
  - the oracle's full, minimal, signal, none and `any` cases;
  - a structured move is used as given; a move outside the schema or a failed turn is replaced;
  - each end reason: `max_turns`, silence and return with exact timings, `EvalAbortError` for a slow bot and a slow customer, a throwing bot giving `error`, plus `handed_off`, `bot_stopped_replying`, `script_finished` and `customer_left`.

  No test is skipped or loosened, and no stubs were found.
- **Licences and records.**
  - `THIRD_PARTY.md` has 8 rows (5 source files, 3 tests), each with the commit and "owner's own code".
  - Each ported file names its source in its header. Nothing is copied from n8n or from the projects of SPEC section 4.
  - The DECISIONS lines are appended at the end of `docs/DECISIONS.md`.
  - No frozen contract file changed: nothing under `packages/*/test/contract/**` or `docs/contracts/**`. `ports.ts` is unchanged.

## Note for a later step (not a defect of this step)

`runConversation` records a throwing bot as end reason `error`, as the brief asks. The bot entry keeps only the safe message, not the `FailureClass`. So if TEVLS04 wants to replay a bot-side `serving` failure, it will need the class from the transcript, or will have to treat `error` transcripts as error rows. Adding the class would change `transcript.ts`, which TEVLS01 owns, so I left it.

## Commands run

- `pnpm --filter @erp/ai-evals typecheck`: ok.
- `pnpm test packages/ai-evals/test/scenarios.test.ts packages/ai-evals/test/customer.test.ts packages/ai-evals/test/conversation.test.ts`: 3 files, 42 tests passed.
- `! grep -rniwE 'zip|plumb\w*|roof\w*|lead_field|assessLead|emergency_handling' packages/ai-evals/src`: exit 0. A whole-word grep for `contact|company|deal` in `packages/ai-evals/src` found nothing.
- `node tools/checks/no-crm-code.mjs`: ok. `node tools/checks/egress-only.mjs`: ok.
- `pnpm verify`: `verify: ok in 935.1 s`, exit 0.
