# TADMS22r · Repairs after review 3

- Mark: after TADS, TADK, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts.
  Read the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1240, Q41.1242, Q41.1243. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1240 Q41.1242
  Q41.1243`.

## Outcome

Every finding of review 3 is mended at its cause and kept from coming back by its case, or it is written down why it is none.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 7 8`
- autobuild/reports/TADMS22.md
- `packages/server/test/advertising/managed/review-3.test.ts` and the cases with `step` `TADMS22r`
- the files the findings name

## Owns

- `packages/server/src/advertising/managed/`, `packages/server/test/advertising/managed/`
- `packages/server/src/advertising/limits/guard-input.ts`, `packages/server/test/advertising/limits/guard-input.test.ts`

## Do not change

- `packages/server/test/advertising/managed/review-3.test.ts`: protected in this step. When it is wrong, report `STATUS: BLOCKED`
  with what is wrong.
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- Each finding, MUST and SHOULD: mended with a test that fails without the repair, or refused with the reason from the spec in
  `docs/DECISIONS.md`. No finding: one line in `docs/DECISIONS.md` that says so; the step then only runs its checks.
- An expected result that is wrong by the spec is corrected with its reason; one that is right never.
- After a change of `deposit-amount.ts`, `deposit-loss.ts` or `deposit-match.ts` the model runs with 5,000 histories again.

## Done when

- the report lists each finding with what was done and its test
- the model with 5,000 histories, KAD2 and `attacks --step TADMS22r` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadk tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed
  packages/server/test/advertising/limits`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS22r`, `MANAGED_MODEL_RUNS=5000
  node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/model/model.test.ts`, `node
  autobuild/steps/tadm-checks.mjs proof KAD2`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS22r`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS22r` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Mended:`

## Out of scope

- Anything no finding names.

## Review

By an agent that did not see the work, on Opus at high effort. Undo each repair in your head: does its test fail? Compute one
repaired case on paper. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS20b (review): `Account.claim(limitMinor, send)` has a new first argument; `Entry` has `askedMinor` and `shown`; `wrongs` has `over_month`; `faults` has nine members.
