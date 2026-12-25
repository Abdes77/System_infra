# Review of TEVL2S07a: the leads' world

Verify: exit 0 in 2856 s

One problem found and repaired in the working tree. No MUST.

## Found and changed

1. **SHOULD, honest tests** (`packages/server/test/inbox-eval/scenarios.test.ts`, case "decide the last three by a fact
   that is volunteered"). The case only looked whether the key stood in `volunteered`; nothing asserted that this fact
   decides, nor which rule turned the customer away. A `not_a_fit` for a wrong reason (for example a service refused by
   a label) would have passed. It now gives the rules (`assessLead`) that one fact alone and expects `not_a_fit` with
   `out_of_area`, `service_not_offered` or `budget_below_minimum`, for two scenarios each. The amounts ($50, $4,000) are
   written in the test. Every other assertion is as it was.

## Checked, nothing to change

- **The decisions come from the inbox's own rules.** `leadScenarios()` calls `assessLead` with `leadSettingsFor`; no
  expectation is written in the fixtures. A temporary test (removed) called `assessLead` for all 30 combinations of
  business and customer: status, score and `disqualifyCode` of the ten are those of the builder's table. The required
  facts alone reach the score at all six businesses (92 of 70).
- **Settings against the facts:** offered and refused work of the six businesses, the area, the floors ($89, $10,000),
  `budgetFloorAction` set to `disqualify`, `decisionMaker` required at `remodeling` only.
- **Customers:** openings, `truth`, `revealed`, `volunteered` and `factsToCapture` of the ten, read as built, against the
  brief and against `standInMove`, `statedFacts` and `choiceOf`.
- **Scope:** no protected path and no frozen contract file changed; `replyScenarios()` and existing cases unchanged. The
  `THIRD_PARTY.md` row of `lead-personas.ts` is there, with the source named in the file. No secret, no stub.

## Commands, after the repair

- `pnpm test packages/server/test/inbox-eval`: 7 files, 293 passed, 0 failed, 16 s.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `scenarios.test.ts` compiled with a temporary config outside the repository (`typecheck` leaves tests out): tsc exit 0,
  file compiled: yes, 0 errors in all, 0 of them in `inbox-eval`.
- The plan's check that only paths of this track changed: nothing listed.
