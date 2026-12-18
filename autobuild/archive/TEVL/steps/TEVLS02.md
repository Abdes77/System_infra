# TEVLS02 · Scenario matrix, oracle, simulated customer and conversation driver

## Outcome

A caller can describe its own evaluation world (suites, personas, settings profiles, channels and
its own decision rule) and get a deterministic scenario matrix with computed expectations, then
play each scenario as a whole conversation between a simulated customer and the bot under test,
ending in a `Transcript`. Everything is domain-free: the source's home-services values (trades,
ZIP codes, lead fields, `assessLead`, channel capabilities, settings keys) are inputs from the
caller, never names in this package; TEVL2 brings the inbox's fixtures. These are the parts no
library can know (owner, 14 December 2026), so they are ported; model calls go only through the
`ModelPort` of TEVLS01 (live: the platform adapter `askModel` bound as `{ label, turn: askModel }`
by the caller, with structured output since TEVLS01b; stand-ins in tests), never an own model loop.

Port, source → target (`SRC` = `packages/evals/src` of the port source below; the targets are
under `packages/ai-evals/`):

- `SRC/scenarios/matrix.ts` → `src/scenarios/matrix.ts`: `buildMatrix({ suites, personas,
  profiles, channels, date, defaultStart, decide?, core? })` with the source's rotation (profile =
  `(personaIndex + suiteIndex) % profiles`, channel rotation honouring `persona.channels`, the
  `core` rule), `startAt` from the suite's time zone (use `Intl.DateTimeFormat`, no new package);
  `selectScenarios(all, filter)` with the "unknown name is an error" rule.
- `SRC/scenarios/oracle.ts` → `src/scenarios/oracle.ts`: `expectedOutcomes(instance, decide, { required })`
  where `decide(facts) => string | null` is the caller's own rule (TEVL2 passes the inbox's
  assessment): full facts, minimal facts (required plus volunteered), one per possible signal,
  `oracle_or_none` adds `null`, `any` gives no expectation. `factsFromTruth(truth, keys)`.
- `SRC/simulate/customer.ts` → `src/simulate/customer.ts`: `createCustomerSimulator({ port, style? })`,
  `customerSystemPrompt(scenario, style)` (persona brief, the truth as "key: value" lines, probes,
  the scenario's channel style passed by the caller; written generically, no trade words),
  `customerMessages`, `CUSTOMER_PROMPT_VERSION`. The customer's move is a **structured answer**:
  the turn passes `output: CustomerMoveSchema` (`{ messages: string[] (1..3, each ≤ 1,500 chars),
  attach: boolean, leave: 'satisfied' | 'nothing_more' | 'turned_away' | 'gave_up' | null }`), so a
  live model answers through `askModel`'s AI SDK `Output.object`; the source's text conventions
  (`---`, `[end]`, `[photo]`, `parseCustomerMove`) are not ported. When the port fails or answers
  nothing usable, the stand-in move replaces it and the entry says `source: 'stand_in'` (as SRC).
- `SRC/simulate/stand-in-customer.ts` → `src/simulate/stand-in-customer.ts`:
  `standInCustomerModel(): ModelPort` (model `stand-in-customer-1`, reads `hints`, answers `object`
  and `text`, tokens 0) and `standInMove(hints)`, domain-free (answers from the truth and the
  revealed keys the bot asks about, leaves after the persona's limit).
- `SRC/simulate/conversation.ts` → `src/simulate/conversation.ts`: `runConversation({ scenario,
  bot, customer, clock, ceilingMs, signal, rep })`: opening, scripted beats, simulated turns,
  silence with nudges and return after hours (the clock moves; no real waiting), `maxCustomerTurns`,
  the wall-clock ceiling (`AbortSignal.timeout`, then `EvalAbortError`), bot errors as an `error`
  event and end reason; usage per side; final `facts` and `outcome` from the bot's last reply.
  The source's sandbox, lead scoring and settings calls are replaced by `BotPort` (TEVLS01).
- Tests: `SRC/scenarios/scenarios.test.ts` → `test/scenarios.test.ts`, `SRC/simulate/customer.test.ts`
  → `test/customer.test.ts`, `SRC/simulate/conversation.db.test.ts` → `test/conversation.test.ts`
  (no database: `scriptedBot` and `scriptedModel` of `@erp/ai-evals/testing`). Keep every case that
  is not about home-services data or the database; restate domain cases on the demo world.
- `test/fixtures/demo.ts` (new): a neutral demo world used by this step's tests and by TEVLS04's
  20-scenario run: 4 suites × 5 personas (one fully scripted, one silent returner, one with a
  forbidden string in `forbiddenInReplies`), 3 profiles, 2 channels, a `decide` rule. Keep it small.

Each ported file gets a `THIRD_PARTY.md` row (source URL and branch, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`, licence "owner's own code", changes made). Rule 15
reuse-before-port: what `main` or TEVLS01 already has (ports, transcript helpers, errors, testing
helpers) is used, never copied again; a second copy is a MUST for the reviewer.

## Port source

Clone at `/tmp/claude-0/s/638823647961/scratchpad/cs` (`git -C <dir> rev-parse HEAD` must print
`5e75fe36b576617e6b0c1c77781239d5c18196c1`; if missing: `git clone --depth 50 --branch claude/autobuild https://github.com/Abdes77/customer-support <scratch>/cs`
and check out that commit, or read files with `gh api repos/Abdes77/customer-support/contents/<path>?ref=<commit>`).

## Read

- `packages/ai-evals/src/{ports,types,errors}.ts`, `src/simulate/transcript.ts`, `src/testing/*` (TEVLS01)
- `packages/ai-evals/test/ask-model-binding.test.ts` (how a caller binds `askModel`; TEVLS01b)
- The five `SRC` files and three tests named above; skim `SRC/scenarios/personas.ts` for one
  persona's shape only

## Owns

- `packages/ai-evals/src/scenarios/**`, `src/simulate/{customer,stand-in-customer,conversation}.ts`,
  `packages/ai-evals/test/{scenarios,customer,conversation}.test.ts`, `test/fixtures/**`;
  additive exports in `src/index.ts` and `src/testing/index.ts`; `THIRD_PARTY.md` rows

## Do not change

- `packages/ai-evals/src/ports.ts` (the contract of TEVLS01; if it is wrong, say so
  under Deviations and adapt around it); frozen contract files, `e2e/**`, `vitest.config.ts`.

## Interfaces

- Consumes the TEVLS01 types and ports. Provides `buildMatrix`, `selectScenarios`,
  `expectedOutcomes`, `createCustomerSimulator`, `standInCustomerModel`, `runConversation` and
  `test/fixtures/demo.ts` (`demoWorld()`, `demoScenarios()` returning 20 scenarios) to TEVLS04.

## Done when

While working, run `pnpm --filter @erp/ai-evals typecheck` and the three test files; run
`pnpm verify` once, last.

- `pnpm verify` exits 0
- `pnpm test packages/ai-evals/test/scenarios.test.ts packages/ai-evals/test/customer.test.ts packages/ai-evals/test/conversation.test.ts`
  passes (each file starts with `// @vitest-environment node`), including: same input gives the same
  matrix; an unknown suite or persona name throws; the oracle gives every legitimate outcome;
  a structured customer move is used as given and a failed one is replaced by the stand-in; the
  turn limit, the silence and return, the ceiling (`EvalAbortError`) and a throwing bot each end
  the transcript with the right `EndReason`
- `pnpm check:no-crm-code` and `node tools/checks/egress-only.mjs` exit 0 (both run in `pnpm verify`;
  no `contact`, `company`, `deal` in `src` strings or names)
- `! grep -rniwE 'zip|plumb\w*|roof\w*|lead_field|assessLead|emergency_handling' packages/ai-evals/src` exits 0
- `THIRD_PARTY.md` has a row for each of the five ported source files and the three tests

## Out of scope

- Checks, judge, calibration (TEVLS03); runner and files (TEVLS04); the inbox's personas,
  businesses and profiles (TEVL2). No live model call in tests. This step does not touch tenant
  isolation, sign-in or permissions.
