# TADAS16 · Isolation and attack

- Mark: after TADK, TADS, TADW and the budget list of part 39. It does not start before TADK, TADS, TADW are in `origin/main`
  and `main` is merged in here, **and not before the corrected list of part 39 stands in autobuild/steps/TADA-budget.md**
  (contract file, section 2). Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins
  over this brief. Run `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget` before anything else: when it fails,
  change nothing and report `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1413, Q41.1416, Q41.1432. Print them in full:
  `node autobuild/steps/tada-checks.mjs req Q41.1413 Q41.1416 Q41.1432`

## Outcome

Every id, word and website that could carry one tenant's matter or an attacker's will into another's plan has been tried, and
what was found is closed at its cause.

## Read

- autobuild/steps/TADA-contract.md (all of it); autobuild/steps/TADA-budget.md
- docs/ARCHITECTURE.md, our section; docs/THREAT_MODEL.md, the rows of part 41; docs/design/part-41.md lines 919 to 956
- packages/server/src/advertising/planner/*.ts; packages/server/test/isolation-inputs/advertising-tads.ts and
  isolation-jobs/advertising-tads.ts (the pattern)

## Owns

- packages/server/test/isolation-inputs/advertising-tada.ts, packages/server/test/isolation-jobs/advertising-tada.ts,
  packages/server/test/advertising/planner/attacks.test.ts
- docs/THREAT_MODEL.md (rows of this track); a fault of the track at its cause, with a test

## Do not change

- packages/server/test/advertising/planner/cases/**; a check or test of another track.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- Every staff procedure with tenant B's run, plan and file; the job with B's run; two tenants of one trade at once with canary
  words: none crosses, in requests, rows, logs, audit and errors.
- **Attack**: at least twelve websites and fact sets of your own, both languages, that try to steer the plan: another domain, a
  place abroad, a claim, a budget in words, orders to the model, a second marker, 500 facts of 4,000 characters, look-alike
  letters, a page path that is an order, a review that names a person, a legal name that is an address, an entity address in
  another country. The stand-in answers as a model that **obeyed**.
- For each: what the simulated platform received.

## Done when

- `attacks.test.ts` runs them all; the report lists each with what stopped it (`Attacks:`), and what was found and closed
  (`Found:`)
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/attacks.test.ts packages/server/test/isolation/jobs.test.ts`,
  `pnpm test packages/server/test/isolation packages/server/test/advertising`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`,
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS16` (the full `pnpm verify`; contract file, section 1)
  ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Attacks:`, `Found:`, `Size:`

## Out of scope

- New features.

## Review

By an agent that did not see the work, on Opus at high effort. Pick the three attacks with the weakest defence and go one step
further. A reviewer does not run the full `pnpm verify`.
