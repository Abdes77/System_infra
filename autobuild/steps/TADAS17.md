# TADAS17 · Review of the whole

- Mark: after TADK, TADS, TADW and the budget list of part 39. It does not start before TADK, TADS, TADW are in `origin/main`
  and `main` is merged in here, **and not before the corrected list of part 39 stands in autobuild/steps/TADA-budget.md**
  (contract file, section 2). Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins
  over this brief. Run `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget` before anything else: when it fails,
  change nothing and report `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1412, Q41.1413. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1412 Q41.1413`

## Outcome

Every path from a word of the AI or of a website to a budget, a limit or a launch has been followed in the code, and every
finding is fixed at its cause.

## Read

- autobuild/steps/TADA-contract.md (all of it); autobuild/steps/TADA-budget.md
- `git diff --stat origin/main...HEAD -- packages tools`, then the diff of packages/server/src/advertising/planner/ and of the
  edited files of TADS
- docs/ARCHITECTURE.md, our section; the lines `Deviations:`, `Found:` and `Changed after the full run:` of all reports (one
  `grep`)

## Owns

- any file of the track (contract file, section 3), with a test for each change of behaviour

## Do not change

- packages/server/test/advertising/planner/cases/**, to make a finding go away.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- The report holds the table `Paths:`: source (a word of the AI, a fact, a page, a value of staff, a cause) → function by
  function → what bounds it, for: a daily budget, an account limit, a launch, a place, an address, a file.
- Also: two functions that do the same; a rule of the spec without a test; a `catch` that hides; a wait nothing wakes; what
  happens when TADP, TADM or TADI are merged after us.
- Each finding: severity, cause, change, test. One you do not fix is said plainly with its reason.

## Done when

- the report has `Paths:`, `Findings:`, `Not fixed:`
- `T`, KAD8 and KAD8a pass on the final code
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests packages/server/test/advertising/planner`,
  `pnpm test packages/server/test/advertising`, `node autobuild/steps/tada-checks.mjs proof KAD8`,
  `node autobuild/steps/tada-checks.mjs proof KAD8a`, `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget`,
  `node autobuild/steps/tada-checks.mjs scope`, and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS17` (the full `pnpm verify`; contract file, section 1)
  ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Paths:`, `Findings:`,
  `Not fixed:`

## Out of scope

- Refactoring for taste.

## Review

By an agent that did not see the work, on Fable at high effort (required: the owner's rule of 22 December 2026; contract file,
section 1, says what happens at 70 % of the week's usage). Money, isolation, permissions, the whole diff. Follow the table
`Paths:` yourself in the code; do not trust it. A reviewer does not run the full `pnpm verify`.
