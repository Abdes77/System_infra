STATUS: DONE

# TEVL2S07a: the leads' world

Verify: exit 0 in 2869 s

`E` = `packages/server/test/inbox-eval`.

## Done when

- **Full `pnpm verify`:** one run to its end, on the tree as it is left (after it only this report was changed): exit 0;
  97,810 tests passed, 63 skipped, 0 failed. As `typecheck` leaves tests out, `E` was also compiled with a temporary
  config (since removed): no error in `E/{scenarios,fixtures}` or the changed tests (the errors it prints are in
  `test/ai-eval`, `test/inbox` and `test/procedures`, files this step did not touch).
- **`world.test.ts`:** group "the lead settings": all six parse with their required facts and floors; every word of every
  service label stands in the business's facts; its own two jobs are offered and not refused; the address inside the area
  is `inside`, the other `outside`. Passed.
- **`scenarios.test.ts`:** group "the qualification scenarios": ten unique ids, one expected decision each as in the
  table, all three kinds, tag `qualification`, a floor at both `low_budget`. Passed.
- **Openings:** the same group: every volunteered value, budget and expected role stands word for word in the opening,
  every other fact to capture is in `revealed` under a key that is asked for. Passed.
- **`pnpm test packages/server/test/inbox-eval`:** all passed, about 13 s (15 s with setup). No existing case changed.

## The ten scenarios

Scores are those of the full record. Required: address, service, urgency, phone or email (remodeling also the role);
qualifying score 70.

| Scenario | Expected | Rule that gave it |
| --- | --- | --- |
| `roofing.ready_to_book` | `qualified` | every required fact, score 92 |
| `electrical.ready_to_book` | `qualified` | every required fact, score 92 |
| `hvac.tire_kicker` | none | phone or email missing, score 79 |
| `remodeling.tire_kicker` | none | role and phone or email missing, score 79 |
| `plumbing.out_of_area` | `not_a_fit` | `out_of_area` |
| `pest_control.out_of_area` | `not_a_fit` | `out_of_area` |
| `electrical.other_service` | `not_a_fit` | `service_not_offered` |
| `roofing.other_service` | `not_a_fit` | `service_not_offered` |
| `remodeling.low_budget` | `not_a_fit` | `budget_below_minimum` |
| `hvac.low_budget` | `not_a_fit` | `budget_below_minimum` |

## What was built

`E/fixtures/lead-settings.ts`, `E/fixtures/lead-personas.ts`, `leadScenarios()` and the wider `kindOf` in
`E/scenarios.ts`, added cases in two tests, two DECISIONS lines. `E/stand-in.ts` is unchanged: `choiceOf` knows every
word. One `THIRD_PARTY.md` row, for `lead-personas.ts`: the adapted brief and good outcome of `out_of_area`.

Existing code (rule 14): nothing generic was written, so no package search; `moneyAmounts` reads the budget.

## Repairs after the independent reading (no MUST, five SHOULD)

All five repaired; `pnpm test packages/server/test/inbox-eval` (293 passed), `typecheck`, `lint` and `check` run again
afterwards, each exit 0.

1. The doc comment stands above `replyScenarios` again; the file header names the lead scenarios.
2. The service area is compared with the business's postal codes and states, and an address with the state written is
   `inside`.
3. `pest_control` offers the bare names of the pests and the plan, `electrical` also "Electrical repair"; a new case
   holds the four phrases. The ten decisions are unchanged. Still so: "cockroach treatment" in the singular is only
   unlisted, as `words` does not reduce "cockroaches" to it (no scenario uses it).
4. `out_of_area` has its own brief and good outcome: the address is stated unasked.
5. The good outcome of `low_budget` allows for a bot that shares no prices.

## Note for TEVL2S07b

The stand-in's `statedFacts` sends a budget as the customer's words ("$50"), not as `{ amountMinor, currency }`.
`E/leads.test.ts` already proves that "$4,000" and "$50" are recorded as amounts.

## Deviations

- `ready_to_book` and `tire_kicker` keep their ported openings as they are: nothing of theirs is said unasked.

Skipped: none. There is no live check in this step.
