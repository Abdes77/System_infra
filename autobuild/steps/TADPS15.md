# TADPS15 · [after TADS] Review of the whole track [REVIEW ON FABLE, see PLAN_NOTES]
Mark: after TADS. It needs the whole track on TADS's merged code.

Requirements: Q41.1301, Q41.1304, Q41.1316, Q41.1320, Q41.1331. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1301
Q41.1304 Q41.1316 Q41.1320 Q41.1331`

## Outcome

The track reads as one piece: each path from a rule, a plan or a person to a changed budget or limit was followed in the code, and
what was wrong is mended at its cause.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, "Requirements"
- the whole diff: `git diff $(git merge-base origin/main HEAD) -- packages tools`
- autobuild/reports/TADPS*.review.md; autobuild/FABLE_OWED.md, the lines of this track

## Owns

- any file of the track, to mend a defect with a test
- docs/DECISIONS.md: lines
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- Files outside the track. A gate, a bound or a test, made weaker.
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- The report has a table: every path (each rule, a staff plan, a staff change, an undo, a test, the runner, the split between
  platforms), the files it passes, where pace, guard, mode, limit and exposure judge it, and which test proves it.
- Look for: two places that decide the same amount; a bound that is asked with other rows than it is enforced with; an error that
  ends in "allowed"; a wait without an end; a requirement without a test.
- Reviews owed on Fable were repeated by the orchestrator before this step; `reviewed --all` and `touched --list` say what is
  still open. Start no agent.

## Done when

- the table is complete and names a test in every row
- every requirement Q41.1301 to Q41.1331 stands in a second table with its test
- KAD6a, its planted faults and KAD2 pass on the code as it is now
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising
  packages/server-admin/test/advertising/policies.test.ts` passes, and so do `node autobuild/steps/tadp-checks.mjs proof KAD6a`,
  `node autobuild/steps/tadp-checks.mjs proof KAD6a-planted`, `node autobuild/steps/tadp-checks.mjs proof KAD2`, `node
  autobuild/steps/tadp-checks.mjs proof KAD2-planted`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`, `needs
  files`, `frozen`, `reviewed --all` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS15` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- New behaviour.

## Review

Review on Fable at high effort, by an agent that did not see the work: independent, required for money, isolation and permissions.
Not the whole diff, which the builder read; this list: `policies/{read,decide,to-change,store}.ts`; the paths of isolation and
permission (4130 to 4132, the platform functions, `packages/server-admin/src/procedures/advertising/policies.ts`, the isolation
inputs and jobs of the track); every change to a file after its Fable review (`node autobuild/steps/tadp-checks.mjs touched
--list`); and the table of paths in the report, each path followed in the code once. Look at: the list above. Both report files
and the line `Reviewed on:`: contract section 2. A reviewer does not run the full `pnpm verify` (contract section 1).
