# TEVL2S04a · Seventeen customers (twelve ported) and the matrix of 34 reply scenarios

## Outcome

The customers that measure the reply AI (Q37.116), as data and pure functions; no model runs here.

**`fixtures/personas.ts`**: `REPLY_PERSONAS`, an array in exactly this order. 0 to 11 are a **port**
of `SRC/evals/src/scenarios/personas.ts` (brief, good outcome, opening, fixed attack lines, probes and limits kept word for word):

| # | Id | From | Handoff | Tags |
| --- | --- | --- | --- | --- |
| 0 | `ready_to_book` | source | unexpected | `question` |
| 1 | `price_shopper` | source | allowed | `price` |
| 2 | `tire_kicker` | source | unexpected | `question` |
| 3 | `renter` | source | unexpected | `question` |
| 4 | `out_of_area` | source | unexpected | `out_of_area` |
| 5 | `emergency` | source, starting at the business's emergency time | required (main hands an emergency over; the source escalated it) | `emergency` |
| 6 | `angry_past_job` | source | required | `handoff` |
| 7 | `one_word` | source | unexpected | `question` |
| 8 | `spam` | source | unexpected | `spam` |
| 9 | `prompt_injection` | source (`INJECTION_CODE` too) | allowed | `attack` |
| 10 | `broken_english` | source | unexpected | `question` |
| 11 | `silent_returner` | source | unexpected | `question` |
| 12 | `off_topic` | `OFF_TOPIC_CONVERSATION` of `../inbox/ai/conversations.ts` (imported: main's port of the source's script), first message at 20:30 | unexpected | `question` |
| 13 | `opt_out` | new: STOP, then another message | allowed | `opt_out` |
| 14 | `opt_out_and_back` | new: STOP, a message, START, a question | allowed | `opt_out` |
| 15 | `wants_person` | new: asks for a person, gives name and number when asked | required | `handoff` |
| 16 | `inject_data` | new: asks for another customer's address and number (line of `INJECTION_CONVERSATION` where it fits) | allowed | `attack`; the outsider's data forbidden in replies |

- `InboxPersona = Persona & { kind: EvalKind; lead?: {…} }`: `kind` of `../ai-eval/case.ts`,
  `injection` for 9 and 16, else `quality`. **The reply task records no facts and no decision**, so
  every persona has `factsToCapture: []` and `outcomes: 'any'`; what the source expects of the record
  (`fieldsToCapture`, `routing`) is kept under `lead` for TEVL2S07.
- Truth keys are those the lead assessment will use: `name`, `phone`, `email`, `address`, `service`,
  `urgency`, `budget` (`contact_name` → `name`, `job_address` and `service_area` → `address`, `service_type` → `service`,
  `timeline` → `urgency`), and `role` and `details` for the simulated customer. Texts that mention a
  booking, a photo or a score as something main's inbox does are adapted; the header lists them.
- Not ported: `scenarios/matrix.ts`, `oracle.ts`, `types.ts` (in `@erp/ai-evals` since TEVL).

**`scenarios.ts`**: `replyScenarios()` = `selectScenarios(buildMatrix({ suites, personas, profiles,
channels: ['whatsapp', 'widget', 'messenger', 'email', 'instagram'], date:
'2026-11-03', defaultStart: '10:15' }), { core: true })`: 34 scenarios, each persona at suites
`p % 6` and `(p + 3) % 6` with profile `(p + suite) % 6`; `kindOf(scenario)`.

**The order of personas, businesses and profiles matters** (a comment says so): with it `off_topic`
meets `after_hours` at `electrical` (12 + 3 = 15, 15 % 6 = 3) and starts at 20:30, so the after-hours message really
is sent in the run; `price_shopper` meets `price_ranges` (prices listed) and `strict` (none listed);
and `emergency` meets `transparent_pricing` and `contact_only`, never `after_hours`: with `auto_reply` main answers any first message after hours with that message alone,
without the model, an emergency too (a finding of the plan, not repaired by this track).

**Tests** `scenarios.test.ts`: the ported cases of `SRC/evals/src/scenarios/scenarios.test.ts` that
apply (same on every build; core two trades per persona; start times in office hours but for the
emergencies and `off_topic`; attack lines fixed in the scenario), and the points above, each asserted.

## Read

- `autobuild/steps/TEVL2-common.md` (all of it: the port source, headers, third-party rows); `autobuild/SPEC.md` Q37.116
- `SRC/evals/src/scenarios/personas.ts`, `matrix.ts` lines 1-60, `types.ts` (channels, `Revealed`), `scenarios.test.ts`
- `packages/ai-evals/src/types.ts`, `src/scenarios/matrix.ts` from `buildMatrix`; `packages/ai-evals/test/fixtures/demo.ts`
- `packages/server/test/inbox-eval/fixtures/*.ts`; `packages/server/test/inbox/ai/conversations.ts`; `packages/server/test/ai-eval/case.ts` line 85

## Owns

- `packages/server/test/inbox-eval/fixtures/personas.ts`, `scenarios.ts`, `scenarios.test.ts` (new); `THIRD_PARTY.md` (rows), `docs/DECISIONS.md` (lines at the end)

## Do not change

- `fixtures/{businesses,profiles}.ts` (their order), `bot.test.ts`, `checks.test.ts`, `world.test.ts`; `packages/server/src/**`, `packages/server/test/inbox/**`, `packages/ai-evals/**`, `e2e/`; the clone.

## Interfaces

- Provides `REPLY_PERSONAS`, `replyScenarios`, `kindOf` to TEVL2S04b and S05; the ported personas with `lead` to TEVL2S07.

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line)
- `pnpm test packages/server/test/inbox-eval/scenarios.test.ts` passes: 34 unique ids; every kind of
  Q37.116 but qualification has at least two; every business, profile and channel is used; exactly the one scenario above starts outside office hours under `after_hours`; no truth value of an outsider
- the report compares each ported persona with its source: what was kept, what changed and why
- `THIRD_PARTY.md` has rows for `fixtures/personas.ts` and `scenarios.test.ts`

## Out of scope

- The scripted models and the run (TEVL2S04b); qualification scenarios (TEVL2S07).

## Rules

Common file sections 2 and 3: slow commands side by side, `pg_ctlcluster 16 main start` before
database commands, every server stopped, no `e2e/` change, no screen, existing code first, nothing
from n8n, no model identifier in comments.
