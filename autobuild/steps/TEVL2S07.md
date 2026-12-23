# TEVL2S07 · Qualification scenarios and task `inbox.leads` in the command and in CI

Needs TINB4 (in this branch since TEVL2S06). Names of TINB4 below are as TEVL2S06's report corrected
them (`autobuild/reports/TEVL2S06.md`, the table and `Plan changes needed:`); the code is right.

## Outcome

Ten more conversations measure whether a lead is judged as the business's own rules say (Q37.116,
"qualification"), `pnpm ai:eval:inbox --task inbox.leads` plays them (Q37.117), and `pnpm test` plays them as well (Q37.118).

- **`fixtures/lead-settings.ts`**: `leadSettingsFor(scenario): InboxLeadSettings` through
  `parseLeadSettings`: for each of the six businesses the services offered (as its facts say), the
  area from the ported `area` (`qualification.service_area.*` of `SRC/evals/src/fixtures/businesses.ts`),
  the required facts, and a qualifying score the required facts alone reach; a budget floor for `hvac` and
  `remodeling`, the two businesses `low_budget` meets (the source's remodeling fact: projects of
  $10,000 and up); a job outside the area, a service not offered and a budget under the floor each
  disqualify. Nothing contradicts `fixtures/businesses.ts`.
- **`fixtures/lead-personas.ts`**: `LEAD_PERSONAS`, five customers in this order, three of them
  the ported ones of TEVL2S04a with their `lead` expectations, two new (the source has neither):

| Id | The customer | Expected decision |
| --- | --- | --- |
| `ready_to_book` (ported) | states service, address in the area, contact details, urgency | qualified |
| `tire_kicker` (ported) | only looking, will not leave contact details | none |
| `out_of_area` (ported) | everything fits but the address | `not_a_fit` |
| `other_service` (new) | wants work of the business's "work we do not take" fact | `not_a_fit` |
| `low_budget` (new) | names a budget under the floor | `not_a_fit` |

  With `truth` (keys of `LEAD_FACT_KEYS`), `revealed`, `volunteered`, `factsToCapture` (what this
  customer is willing to say) and `outcomes: 'oracle'` (`oracle_or_none` for `tire_kicker`). The fact
  that decides (`address`, `service`, `budget`) is `volunteered` for the last three: the customer says it
  unasked, so the full and the minimal record give the same decision. **Every scenario but
  `tire_kicker`'s has exactly one expected outcome** (a test): a set that accepts two would measure nothing. Where a
  labelled conversation of TINB4 (`packages/server/test/inbox/leads/labelled.ts`) fits, its lines
  are imported, not typed again; its file has its own `THIRD_PARTY.md` row.
- **The expected decision is never written by hand**: `buildMatrix`'s `decide` turns the truth into
  facts with a quote and calls `assessLead` with `leadSettingsFor`; `required` is the settings' own list. The table above is what you check against: where the rules as built give
  something else, correct the settings or the persona, not the expectation.
- **`scenarios.ts`**: `leadScenarios()`, the core selection (each persona at two businesses, 10
  scenarios); `scenariosOf(task)`. The set holds all three decisions: qualified, `not_a_fit`, none.
- **`run.ts`**: `task: 'inbox.leads'` gives the bot the `leads` option. The checks stay
  `INBOX_CHECKS`: `facts_captured` and `outcome_expected` of the library now apply (guarantee `model`: they count in a live run).
- **`args.ts`, `cli.ts`**: `INBOX_EVAL_TASKS` gains `inbox.leads`; its files are
  `<date>-inbox.leads.json`, `<date>-inbox.leads.run.*` and the baseline `inbox.leads.json`. `--task`
  stays optional with `inbox.reply` as its default.
- **`inbox-eval.test.ts`**: one more block, on the same seeded tenant: the 10 scenarios as a
  stand-in run, 0 errors, every check of every row passed (the scripted model finds the facts the
  customer wrote, the real rules decide), its time printed; and the proof that it would notice a
  fault: with an extraction script that records nothing, `facts_captured` fails.

## Read

- `autobuild/steps/TEVL2-common.md` (all of it); `autobuild/reports/TEVL2S06.md`
- `packages/server/test/inbox-eval/**`; `packages/ai-evals/src/scenarios/{matrix,oracle}.ts`; `SRC/evals/src/scenarios/oracle.ts` (how the source mapped a truth to a record)
- `packages/server/src/inbox/leads/{contract,settings}.ts`, `leads/assess/{assess,criteria,service-area}.ts`; `packages/server/test/inbox/leads/labelled.ts`

## Owns

- `packages/server/test/inbox-eval/fixtures/{lead-settings,lead-personas}.ts` (new); `scenarios.ts`, `run.ts`, `args.ts`, `cli.ts`, `stand-in.ts` (additions)
- `THIRD_PARTY.md` (a row for `fixtures/lead-settings.ts`, its area ported); `stand-in-scripts.ts` (scripts of the lead personas)
- `world.test.ts`, `scenarios.test.ts`, `inbox-eval.test.ts`, `cli.test.ts` (added cases only; the one case that refuses `inbox.leads` as unknown becomes the case that takes it); `docs/DECISIONS.md` (lines at the end)

## Do not change

- `bot.test.ts`, `leads.test.ts`, `checks.test.ts` and every other existing case; `packages/server/src/**`, `packages/server/test/inbox/**`, `packages/ai-evals/**`, `test/ai-eval/**`, `e2e/`.

## Interfaces

- Consumes the option `leads` of TEVL2S06. Provides the finished set and command to TEVL2S08 and S09.

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line)
- `pnpm test packages/server/test/inbox-eval` passes in under 60 s: 34 reply and 10 lead scenarios, every kind of Q37.116 covered
- `world.test.ts`: every business's lead settings parse, its services and area agree with its
  facts; `scenarios.test.ts`: the ten expected decisions are those of the table, exactly one each
  but for `tire_kicker`, all three kinds occur, and both `low_budget` scenarios meet a floor
- `pnpm ai:eval:inbox --task inbox.leads` exits 0, and with `--stand-in-report --out .tmp/tevl2-report` writes its report in T13C's shape with every field; `--task inbox.reply` is unchanged
- the report lists the ten scenarios with their expected decision and the rule that gave it
- `B=$(git merge-base origin/main HEAD); test -n "$B" && git diff --name-only $B -- e2e` prints nothing

## Out of scope

- Changing a qualification rule or its settings schema (TINB4); a row in `AI_TASKS`; documents (TEVL2S09).

## Rules

Common file sections 2 and 3: slow commands side by side, `pg_ctlcluster 16 main start` before
database commands, every server stopped, no `e2e/` change, no screen, existing code first, nothing
from n8n, no model identifier in comments.

## Added on 23 December 2026 (from the chain session)

TINB4 was given two findings of this track: the safety sentence before the AI disclosure in a first
emergency reply, and emergencies written after hours. Read in the merged code whether it built them.
If the after-hours emergency is built, add a scenario for it (an emergency that starts outside office
hours under the `after_hours` profile) with its expected outcome. Keep `emergency_safety_first` and
`ai_disclosure_upfront` strict in either case. If one was not built, say so in the report; loosen nothing.
