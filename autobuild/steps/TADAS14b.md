# TADAS14b · Answers of ten more businesses

- Mark: after TADK, TADS, TADW and the budget list of part 39 (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1431`

## Outcome

Ten more businesses, the sixth to the fifteenth of the counted, are answered from what the model would be sent.

## Read

- autobuild/steps/TADA-contract.md
- the head of packages/server/test/ai-eval/ads-plan/recording.ts and the recorded answers of one business (the form)
- the request files the command writes for your ten; **not** packages/server/src/advertising/planner/{ask,check,assemble}.ts,
  not Q41.1415, and not the rules of `@erp/ads-text`

## Owns

- packages/server/test/ai-eval/ads-plan/recorded/** (the answers of these ten)

## Do not change

- The runner, the judge, every case.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- Written from the request file only, business by business, first tries as they come. When one is refused, the repair is written
  from the repair request; the first try is not touched afterwards.
- A business that does not reach a plan stays as it is and is named under `Not reached:` with the reason: it is a finding for
  TADAS14c, not something to write around.
- The report names under `Files opened:` every file you read. Your work is data: no `save`; the full run of TADAS14c covers it.

## Done when

- `recording.ts check --from 6 --to 15` passes; the report names per business the tries and the outcome
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS14b` passes; no full `pnpm verify` in this step; the report
  has `Files opened:`, `Repairs:`, `Not reached:`

## Out of scope

- Changing the instruction or the code (TADAS14c names it).

## Review

None: `why` of the step in autobuild/plan.json says what proves it.
