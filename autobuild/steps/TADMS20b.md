# TADMS20b · The money rules in a random model

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1282. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1282`.
- Beside: TADMS05b

## Outcome

Before any job exists it is known that the rules together never send more than was paid in: the six timelines and thousands of
random histories of one TikTok account run through them in memory, and known mistakes are found.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.14 7 8`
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

- One harness with a **list of accounts** and the tenant's payments. The timelines run through it as they are written, with a second
  account after `force` (timeline 5) and a tenant that is deleted (timeline 6: `leftMinor` answers 40). Only the random histories
  have one account.
- The model holds the truth (what is really at the platform, what was really paid and spent) and, apart from it, what we know (rows,
  balance, figures up to 24 hours late, the list). Only the second is given to the rules. Hours pass; each may bring a payment,
  spending, a run of the job, an answer that is given, refused, lost or late by up to 5 days, a reading, a list, an entry of an
  unclear type (also spending that is listed before any figure shows it), two transfers of one amount within minutes, a transfer by
  hand, tax, a suspension that keeps money and is lifted, a write-off, a month's turn.
- Counted: more really sent than paid in, less the highest losses booked so far; an account with room, need and funds that gets
  nothing for 3 days; a loss that stands 8 days after its money was seen; money at the platform that no row shows 8 days later. All
  0.
- Planted faults, one switch each, as wrong variants in the test's folder and never in the product: `match_failed_first`,
  `silence_is_proof`, `trust_balance`, `back_counts_early`, `old_gap_again`, `loss_not_reversed`.
- **Batches.** A test runs one batch of histories with a seed of its own and stays well under 5 seconds (measure, then halve). `pnpm
  test` runs a fixed small number of batches; `MANAGED_MODEL_RUNS=<n>` makes as many batches, each its own test, as `n` histories
  need. Never a longer time limit.
- Each planted fault is found twice: in `pnpm test` by a timeline or a fixed seed named in the test, and in the run of 5,000 by the
  random histories, with the number it took.
- Every failure prints its seed and a shrunk history. No second platform and no refund: that is KAD22 (TADMS29b), with the real
  database and jobs. Say so in the file.

## Done when

- `model.test.ts`: the six timelines end as written, step by step; two histories more by name: paid 100, in 100, 60 spent and
  unreported, an unclear entry of -60: nothing more leaves; and the two transfers back of TADMS20a: never more than 100 net leaves
- a run of 5,000 histories (`MANAGED_MODEL_RUNS=5000`): 0 in every count, each planted fault found, no test near 5 seconds; the
  numbers and the share of each kind of event are in the report (`Counts:`)
- the tests of TADMS18a, TADMS18b and TADMS20a still pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/model/model.test.ts
  packages/server/test/advertising/managed/deposit-amount.test.ts packages/server/test/advertising/managed/deposit-loss.test.ts
  packages/server/test/advertising/managed/deposit-match.test.ts`, `MANAGED_MODEL_RUNS=5000 node autobuild/steps/tadm-checks.mjs
  tests packages/server/test/advertising/managed/model/model.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS20b`
  exit 0; the report has the lines `Rule 14:`, `Provides:`, `Counts:`. **In a worktree (contract section 3) you do not run `save`**:
  the orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS20b --report` when your work is joined. Only when you are
  told to work on in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS20b` yourself, last, and copy its
  line `Verify: exit 0 in <s> s`

## Out of scope

- The database, jobs, killed processes (TADMS29b).

## Review

By an agent that did not see the work, on Opus at high effort. Does the model know anything the rules should not be told? Add a
fault of your own that the builder did not name and see whether it is found. A reviewer does not run the full `pnpm verify`
(contract section 1).
