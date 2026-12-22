# TADMS20b · The money rules in a random model

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1282. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1282`.
- Beside: one at a time of TADMS01a, TADMS03, TADMS04, TADMS13a, TADMS05, TADMS06a, TADMS11a, TADMS12a, TADMS13b. Beside a database
  step (TADMS03, TADMS04, TADMS05): no full run while that one is open (contract section 3).

## Outcome

Before any job exists it is known that the rules together never send more than was paid in: the six timelines and thousands of
random histories of one TikTok account run through them in memory, and known mistakes are found.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- with `req`: Q41.1240 to Q41.1243, Q41.1282 ("While this spec was corrected …")
- `packages/server/src/advertising/managed/{deposit-amount,deposit-loss,deposit-match,look-times}.ts`
- `packages/server/test/advertising/managed/attacks/money-*.json`

## Owns

- `packages/server/test/advertising/managed/model/`
- only to mend a rule at its cause, with its case:
  `packages/server/src/advertising/managed/{deposit-amount,deposit-loss,deposit-match}.ts`,
  `packages/server/test/advertising/managed/{deposit-amount,deposit-loss,deposit-match}.test.ts`

## Do not change

- `packages/server/test/advertising/managed/expected`: protected in this step. When it is wrong, report `STATUS: BLOCKED` with what
  is wrong.
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- The model holds the truth (what is really at the platform, what was really paid and spent) and, apart from it, what we know (rows,
  balance, figures up to 24 hours late, the list). Only the second is given to the rules. Hours pass; each may bring a payment,
  spending, a run of the job, an answer that is given, refused, lost or late by up to 5 days, a reading, a list, a transfer by hand,
  tax, a suspension that keeps money and is lifted, a write-off, a month's turn.
- Counted: more really sent than paid in, less the highest losses booked so far; an account with room, need and funds that gets
  nothing for 3 days; a loss that stands 8 days after its money was seen; money at the platform that no row shows 8 days later. All
  0.
- Planted faults, one switch each, as wrong variants in the test's folder and never in the product: `match_failed_first`,
  `silence_is_proof`, `trust_balance`, `back_counts_early`, `old_gap_again`, `loss_not_reversed`. Each must be found within the run.
- Seeded, with the seed in every failure and a shrunk history. In `pnpm test`: the six timelines and as many histories as take under
  4 seconds; `MANAGED_MODEL_RUNS` raises the number for one run by hand.
- It has one account, no second platform and no refund: that is KAD22 (TADMS29b), which uses the real database and jobs. Say so in
  the file.

## Done when

- `model.test.ts`: the six timelines end as written, step by step
- a run of 5,000 histories (`MANAGED_MODEL_RUNS=5000`): 0 in every count, each planted fault found; the numbers and the share of
  each kind of event are in the report (`Counts:`)
- the tests of TADMS18a, TADMS18b and TADMS20a still pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/model/model.test.ts
  packages/server/test/advertising/managed/deposit-amount.test.ts packages/server/test/advertising/managed/deposit-loss.test.ts
  packages/server/test/advertising/managed/deposit-match.test.ts`, `MANAGED_MODEL_RUNS=5000 node autobuild/steps/tadm-checks.mjs
  tests packages/server/test/advertising/managed/model/model.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS20b`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS20b` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`, `Counts:`

## Out of scope

- The database, jobs, killed processes (TADMS29b).

## Review

By an agent that did not see the work, on Opus at high effort. Does the model know anything the rules should not be told? Add a
fault of your own that the builder did not name and see whether it is found. A reviewer does not run the full `pnpm verify`
(contract section 1).
