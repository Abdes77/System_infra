# TADAS14b · Answers of ten more businesses

- Mark: after TADK, TADS, TADW and the budget list of part 39. It does not start before TADK, TADS, TADW are in `origin/main`
  and `main` is merged in here, **and not before the corrected list of part 39 stands in autobuild/steps/TADA-budget.md**
  (contract file, section 2). Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins
  over this brief. Run `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget` before anything else: when it fails,
  change nothing and report `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1431, Q41.1415. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1431 Q41.1415`

## Outcome

Ten more businesses, the sixth to the fifteenth of the counted, go the whole way on recorded answers.

## Read

- autobuild/steps/TADA-contract.md (all of it); autobuild/steps/TADA-budget.md
- packages/server/test/ai-eval/ads-plan/: the reader and the answers of one business (the form)
- the request files the command writes for your ten; **not** packages/server/src/advertising/planner/{ask,check,assemble}.ts and
  not the rules of `@erp/ads-text`

## Owns

- packages/server/test/ai-eval/ads-plan/recorded/** (the answers of these ten)

## Do not change

- The runner, the judge, every case.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- Written from the request file only, business by business, first tries as they come. When one is refused, the repair is written
  from the repair request; the first try is not touched afterwards.
- A business that does not reach a plan stays as it is and is named under `Not reached:` with the reason: it is a finding for
  TADAS14c, not something to write around.

## Done when

- `ads-plan.test.ts` passes for what is recorded; the report names per business the tries and the outcome
- the other commands of the gate pass:
  `node autobuild/steps/tada-checks.mjs tests packages/server/test/ai-eval/ads-plan.test.ts`,
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS14b` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Repairs:`, `Not reached:`

## Out of scope

- Changing the instruction or the code (TADAS14c names it).

## Review

By an agent that did not see the work, on Opus at high effort. Read four answers against their requests: would a model say this?
Is a first try suspiciously clean? A reviewer does not run the full `pnpm verify`.
