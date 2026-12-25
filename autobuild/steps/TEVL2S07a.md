# TEVL2S07a · The leads' world: settings, five customers, ten scenarios with the decision the rules give

Needs TINB4's code (in this branch since TEVL2S06). Its names below were read from its unfinished branch on 24
December 2026; where `autobuild/reports/TEVL2S06.md` (the table and `Plan changes needed:`) corrects one, the
report wins. `E` = `packages/server/test/inbox-eval`.

## Outcome

Ten more scenarios say, for five customers at the six businesses, what the business's own rules decide
(Q37.116, "qualification"). This step builds and tests the set; nothing plays it yet (TEVL2S07b), and every
test that exists stays green.

- **`E/fixtures/lead-settings.ts`**: `leadSettingsFor({ suite }): InboxLeadSettings` through
  `parseLeadSettings` (a scenario and the context of `buildMatrix` both have `suite`). For each of the six
  businesses:
  - `services.offered` and `services.notOffered`, as its facts say; an entry is `{ label: { en } }`, matched
    by its telling words (`mentions` of `leads/assess/text.ts`);
  - the area from the ported `area` (`qualification.service_area.*` of `SRC/evals/src/fixtures/businesses.ts`)
    as `serviceArea: { mode: 'postal_codes', postalCodes, states }`;
  - `requiredFacts` `address`, `service`, `urgency` and `phone_or_email`: without the last the tire-kicker
    would qualify (79 of 70). `remodeling` also requires `decisionMaker`, as the source's preset does; the
    other five do not use that fact (`assessedFacts`), so there it is never recorded or expected;
  - a `qualifyingScore` the required facts alone reach (the defaults do: weights 20, 15, 15, 10 and score 70);
  - a `budgetFloor` in minor units for the two businesses `low_budget` meets: `hvac`
    `{ amountMinor: 8900, currency: 'USD' }` (its $89 diagnostic visit) and `remodeling`
    `{ amountMinor: 1000000, currency: 'USD' }` (its fact: projects of $10,000 and up);
  - a job outside the area, a service not offered and a budget under the floor each disqualify. That is the
    default of the first two; `budgetFloorAction` starts at `lower_score`, so set it. Nothing contradicts
    `E/fixtures/businesses.ts`.
- **`E/fixtures/lead-personas.ts`**: `LEAD_PERSONAS`, five customers in this order. Three are the ported ones
  of `personas.ts` with their `lead` expectations, two are new (the source has neither). The core selection
  puts each at two businesses:

| Id | At | The customer | Expected decision |
| --- | --- | --- | --- |
| `ready_to_book` (ported) | roofing, electrical | gives service, address in the area, urgency and contact details when asked | `qualified` |
| `tire_kicker` (ported) | hvac, remodeling | only looking, will not leave contact details | none (`null`) |
| `out_of_area` (ported) | plumbing, pest_control | everything fits but the address | `not_a_fit` |
| `other_service` (new) | electrical, roofing | wants work of the business's "work we do not take" fact | `not_a_fit` |
| `low_budget` (new) | remodeling, hvac | names a budget under the floor: "$4,000" at remodeling, "$50" at hvac | `not_a_fit` |

  - Every persona builds at all six businesses, because `buildMatrix` builds all 30 before the core
    selection; where the table names no amount, `low_budget` says "$50".
  - `truth` has keys of `LEAD_FACT_KEYS`: the ported `role` becomes `decisionMaker`, `details` is no fact, a
    budget is written with its currency.
  - `factsToCapture` is what a good bot must have recorded by the end, not all the customer would say:
    `ready_to_book` service, address, urgency, name and phone; `tire_kicker` service; `out_of_area` address;
    `other_service` service; `low_budget` budget (at `remodeling` also `decisionMaker`, which stands in the
    opening). The ported `lead.routing` is not used. `outcomes` is `'oracle'`
    for all five, `tags` is `['qualification']` for all five.
  - The fact that decides (`address`, `service`, `budget`) is in `volunteered` and in `revealed` for the last
    three, so the full and the minimal record give the same decision (the minimal record is a part of
    `revealed`).
- **What the customer says unasked stands word for word in the opening.** The stand-in customer
  (`standInMove`) reads `revealed` only: `volunteered` alone makes it say nothing. It gives a fact when the
  bot's text holds the fact's key as a word (`service`, `address`, `urgency`, `phone`), two facts a move, and
  `decisionMaker` never (nobody writes that word, and the run gives it no cues). So every volunteered value,
  every budget, and the role at `remodeling` where it is in `factsToCapture`, stand in the opening exactly as
  in `truth`. A ported opening keeps its words and gains a sentence.
- **The expected decision is never written by hand**: `buildMatrix`'s `decide` turns the record into facts
  with a quote (`urgency` and `decisionMaker` through the exported function of `E/stand-in.ts` that TEVL2S06
  made, a budget as `{ amountMinor, currency }`), and calls `assessLead` with `leadSettingsFor`. `required` is
  the settings' own list, with `phone_or_email` written as the keys `phone` and `email`. **Each of the ten has
  exactly one expected outcome**; a set that accepts two would measure nothing. The table above is what you
  check against: where the rules as built give something else, correct the settings or the persona, not the
  expectation.
- **`E/scenarios.ts`**: `leadScenarios()`, the core selection (10 scenarios); `kindOf` also knows the new
  personas (`quality`). `replyScenarios()` stays as it is. Two ids are in both sets
  (`roofing.ready_to_book`, `electrical.ready_to_book`): a scenario is known by its task and its id.

## Read

- `autobuild/steps/TEVL2-common.md` (all of it); `autobuild/reports/TEVL2S06.md`
- `E/{scenarios,stand-in}.ts`, `E/fixtures/*.ts`, `E/world.test.ts`, `E/scenarios.test.ts`
- `packages/ai-evals/src/scenarios/{matrix,oracle}.ts`; `packages/ai-evals/src/simulate/stand-in-customer.ts`
  (`asksFor`, `standInMove`); `SRC/evals/src/scenarios/oracle.ts` (how the source mapped a truth to a record)
- `packages/server/src/inbox/leads/{contract,settings}.ts`,
  `leads/assess/{assess,criteria,service-area,text}.ts`

## Owns

- `E/fixtures/{lead-settings,lead-personas}.ts` (new); `E/scenarios.ts` (additions); `E/stand-in.ts` (only
  words the function of TEVL2S06 does not know yet)
- `E/world.test.ts`, `E/scenarios.test.ts` (added cases only); `THIRD_PARTY.md` (a row for a new
  file only if it holds copied text or values; what it imports from a ported file needs none); `docs/DECISIONS.md` (lines at
  the end)

## Do not change

- `E/{bot,turn-store,checks,run,args,cli,stand-in-scripts}.ts`, every other test of `E` and every existing
  case; `E/fixtures/{businesses,profiles,personas,outsiders}.ts`; `packages/server/src/**`,
  `packages/server/test/inbox/**`, `packages/ai-evals/**`, `e2e/`.

## Interfaces

- Consumes the words function of TEVL2S06. Provides `leadSettingsFor`, `LEAD_PERSONAS`, `leadScenarios` and
  `kindOf` to TEVL2S07b.

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line)
- `world.test.ts`: every business's lead settings parse; its services and area agree with its facts (the
  customer inside the area is served, the one outside is not, its own jobs are offered)
- `scenarios.test.ts`: ten scenarios with unique ids; the expected decisions are those of the table, exactly
  one each, and all three kinds occur; all ten carry the tag `qualification`; both `low_budget` scenarios meet
  a floor
- `scenarios.test.ts`: every volunteered value, budget and expected role stands word for word in the opening,
  and every other fact to capture is in `revealed` under a key the stand-in customer can be asked for
- `pnpm test packages/server/test/inbox-eval` passes in under 60 s with every existing case as it was
- the report lists the ten scenarios with their expected decision and the rule that gave it (`disqualifyCode`,
  or the required facts and the score)

## Out of scope

- Playing the ten: scripts, `run.ts`, the command, the emergency after hours (TEVL2S07b); changing a
  qualification rule or its settings schema (TINB4); documents (TEVL2S09).

## Rules

Common file sections 2 and 3: slow commands side by side, `pg_ctlcluster 16 main start` before database
commands, every server stopped, no `e2e/` change, no screen, existing code first, nothing from n8n, no model
identifier in comments.
