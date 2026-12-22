# TADAS02b · Cases of platforms, split and budgets

- Mark: after TADK, TADS, TADW and the budget list of part 39. It does not start before TADK, TADS, TADW are in `origin/main`
  and `main` is merged in here, **and not before the corrected list of part 39 stands in autobuild/steps/TADA-budget.md**
  (contract file, section 2). Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins
  over this brief. Run `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget` before anything else: when it fails,
  change nothing and report `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1409, Q41.1410, Q41.1412, Q41.1411. Print them in full:
  `node autobuild/steps/tada-checks.mjs req Q41.1409 Q41.1410 Q41.1412 Q41.1411`

## Outcome

Forty cases say, with the arithmetic written out, which platforms are used, how the budget is split and what new campaigns get.

## Read

- autobuild/steps/TADA-contract.md (all of it)
- autobuild/steps/TADA-budget.md (it wins over the spec: the budget less lead finding's share)
- packages/ads/src/{budget,funds,capabilities}.ts (comments); packages/server/src/advertising/pace.ts; limits/{split,months}.ts
  of TADS

## Owns

- packages/server/test/advertising/planner/cases/money/{platforms,split,budgets}.json,
  packages/server/test/advertising/planner/cases/money.ts, packages/server/test/advertising/planner/money-cases.test.ts

## Do not change

- The other folders of packages/server/test/advertising/planner/cases/.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- At least 14 of platforms, 13 of the split, 13 of budgets. An entry: `{ id, why, input, expected }`; `why` holds the working in
  numbers. The input has the members of `choosePlatforms` (Q41.1409), and for the other two the plain facts of an account:
  limit, currency, rate, spent this month, running campaigns, first active, last raise or start, sum 48 hours ago, floors,
  limits of staff.
- **Platforms**: each edge of 1,000 and 3,000 dollars exactly and one cent under; the edges are judged on the budget as the list
  of part 39 says; `only`; a platform skipped for each `SkipReason` and the next in its place; goal `leads` without forms;
  `preparing` keeps nothing back; the call for TADM (every possible platform given as ready).
- **Split**: 100, 60/40, 50/30/20 with remainders; a floor above a share (`split_open`); a limit of staff; two currencies,
  floors rounded up and results down; `null` after a lowered budget; the monthly floor against the worst case; lead finding's
  share as the list says.
- **Budgets**: a young account; a full one; 1.2 times the running sum; a raise 47 h and 48 h ago; a campaign in place of
  another; one that does not fit; none that fits (`too_small`); equal shares rounded down; the smallest budget in another
  currency rounded up.
- `money-cases.test.ts` checks the shape, that every reason and edge named here has a case, and works the sums of each `why` out
  from its input with plain arithmetic of its own, without calling the kernel or `pace.ts`.

## Done when

- `money-cases.test.ts` passes
- the report has `Doubts:` with every case where spec, list and kernel left room, and the DECISIONS lines
- the other commands of the gate pass:
  `node autobuild/steps/tada-checks.mjs tests packages/server/test/advertising/planner/money-cases.test.ts`,
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS02b` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Doubts:`, `Size:`

## Out of scope

- The functions (TADAS06, TADAS07b, TADAS07c).

## Review

By an agent that did not see the work, on Opus at high effort. Work out every case yourself from the input before you look at
the answer. A wrong case is copied into the code. A reviewer does not run the full `pnpm verify`.
