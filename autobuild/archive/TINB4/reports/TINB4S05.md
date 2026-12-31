STATUS: DONE

# TINB4S05: assessment rules (the ported `assess/*` and `contract.ts`)

Verify: exit 0 in 1562 s

## Done when

- Full `pnpm verify`, one run to its end (detached, after the vacuum): `exit 0 in 1562 s`; 1533 test
  files passed and 27 skipped, 58345 tests passed and 50 skipped, 0 failed, 0 todo. No test of this
  step is skipped.
- In that run (`.tmp/tinb4-verify-TINB4S05.json`): `inbox/leads/leads.test.ts` 32 of 32,
  `rules.test.ts` 17 of 17, `settings.test.ts` 48 of 48, `packages/scheduling/test`
  `availability.test.ts` 18 of 18 and `dst.test.ts` 12 of 12.
- Determinism: `leads.test.ts`, "gives the same assessment twice and whatever the order of the facts"
  (all 15 leads, with second statements of each fact, run twice, reversed and rotated).
- The two new test files take 0.04 s together in that run (limit 20 s).
- `pnpm check:no-crm-code`: "no-crm-code ok: 1466 files". The brief's
  `grep -n "contact" ... | grep -v '^[^:]*:[0-9]*: *//'` prints nothing.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok.

## Source cases, kept and left out

`leads.test.ts` (source: 46 cases = 1 coverage + 15 leads x 3 configurations):
- kept 31: the coverage case and the 15 leads under `defaults` and `strict`;
- left out 15: the configuration `always_contact_later` (routing);
- added 1: determinism.

`rules.test.ts` (source: 18 cases):
- kept 11: service area 3, merging 2, assessment rules 5 (waits for required facts, not-a-fit fit
  rule, no weighted facts, budget minimum, not-a-fit sent to a person), service matching 1;
- left out 7: existing customer 2 (routing), booking and handoff statuses 1, score adjustments 1,
  report text 2, handoff trigger 1;
- added 6: merge of a statement without a quote, budget currency, no fact without a quote, phone or
  email and contact weights, no customer text in reasons, value kinds of `LeadFact`.

## Deviations

- **Scores are not the source's numbers.** The source's table weighs job scope, decision maker,
  property type and photos (35 of its 95 points), and its adjustments; none is a fact or setting here,
  so no settings mapping can give the same numbers. Every score in `leads.test.ts` is recomputed over
  service 20, address 15, urgency 15, budget 10, with the arithmetic in the test.
- **Statuses follow the brief's three conditions, not the source's routing.** Differences from a
  plain rename: case 5 (required urgency declined) is null where the source said qualified; case 9 is
  null in both settings (67 is below the qualifying score; the source said qualified, and
  disqualified as `low_score`); case 15 strict is null (79 below 80). In `rules.test.ts` the `other`
  not-a-fit judgement gives null where the source said qualified (no required fact is known), and the
  case uses category `other` because the list of never-leads is no setting.
- **Half cases of kept subjects that are gone:** the "business does not use the service area" variant
  (a criterion cannot be switched off), the weightless case with unknown credit 0 (the credit is a
  constant, 50 %) and the budget band ending at the minimum (bands are left out; the amount equal to
  the minimum is kept). No settings key was added: a new key would change the exact defaults
  `settings.test.ts` asserts.
- `plain` is `dataShort`, so one ported expectation reads `actually this month ‹b›` where the source
  removed the angle brackets.
- A budget below the minimum names both amounts (`amountText`). `listOf` is not imported: the rules
  join no lists.
- `LEAD_FACT_KEYS` is `QUALIFICATION_FACTS` of `settings.ts`, not a second list.
- `zipCodeOf` got the source's house-number rule, as the brief allows; `STREET_WORDS` moved with it to
  `@erp/scheduling` and is exported, so the state detection reads the same list.
- `LeadAssessment.facts` holds only the facts the rules used (quoted, firm, with a value), for
  TINB4S07a to write. A declined answer is therefore not in it.
- `qualified` ignores `unverified` and `contact_later` findings (they only add a reason), as the brief
  defines it. TINB4S07a and S07b should know that such a lead can be `qualified`.

## Reuse (rules 14 and 15)

No package search: the brief limits rule 14 to the state list (already on main). Reused:
`inbox/ai/prompt/text.ts` (`dataShort`, `amountText`), `zipCodeOf`, `US_STATES`, `money` and `text` of
`inbox/ai/settings.ts`, `NotAFitCategory` of `inbox/ai/contract.ts`, `inboxText`.

## Skipped

None.

## UI_DEFERRED

None: this step has no screen in its brief.
