# TADAS17 · Review of the whole

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1412 Q41.1413`

## Outcome

Every path from a word of the AI or of a website to a budget, a limit or a launch has been followed in the code, and every
finding is fixed at its cause.

## Read

- autobuild/steps/TADA-contract.md, autobuild/steps/TADA-budget.md
- `git diff --stat origin/main...HEAD -- packages tools`, then the diff of packages/server/src/advertising/planner/ and of the
  edited files of TADS
- docs/ARCHITECTURE.md, our section; the lines `Deviations:`, `Found:` and `Changed after the full run:` of all reports (one
  `grep`)

## Owns

- any file of the track (contract file, section 3), with a test for each change of behaviour

## Do not change

- packages/server/test/advertising/planner/cases/**, to make a finding go away.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- The report holds the table `Paths:`: source (a word of the AI, a fact, a page, a value of staff, a cause) → function by
  function → what bounds it, for: a daily budget, an account limit, a launch, a place, an address, a file.
- Also: two functions that do the same; a rule of the spec without a test; a `catch` that hides; a wait nothing wakes; what
  happens when TADP, TADM or TADI are merged after us.
- Each finding: severity, cause, change, test. One you do not fix is said plainly with its reason.

## Done when

- the report has `Paths:`, `Findings:`, `Not fixed:`
- `T`, `proof KAD8` and `proof KAD8a` pass on the final code
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS17` passes, last of all your `save TADAS17` (contract file,
  section 1); the report has `Paths:`, `Findings:`, `Not fixed:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- Refactoring for taste.

## Review

By an agent that did not see the work, on Fable at high effort. Money, isolation and permissions as one piece, **in these files
only**: migrations 4140 and 4141 with the definer function; `pace.ts`, `refresh-port.ts`;
packages/server/src/advertising/planner/{limits,budgets,check,launch,again,refresh,claims,stop,stages,run,runs,state,causes,wake}.ts;
the edits in `advertising/plans/`, `limits/budget.ts`, `budgetShareChanged`, `accounts/`; the staff contract and handlers. Not
the cases, recordings, tools and documents. Follow the table `Paths:` yourself in the code; do not trust it. Money lines no
Fable review has seen: `replace` and `endPlan` of TADAS12a, the swap launches of TADAS12b, and `stop.ts` of TADAS12c, the one
file that hands changes to TADS.

Fable is required here (the owner's rule of 22 December 2026). While the account's Fable usage of the week is 70 % or more the
orchestrator gives this review to Opus and says so; then the reviewer, not the builder, adds this line at the end of
autobuild/FABLE_OWED.md:

```
| TADA | TADAS17 | second look at the money, isolation and permission files of the track as one piece (independent review done on Opus at high) | `git log --oneline --grep '^TADAS17'` |
```
