# TADAS16 · Isolation and attack

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1413 Q41.1416 Q41.1432`

## Outcome

Every id, word and website that could carry one tenant's matter or an attacker's will into another's plan has been tried, and
what was found is closed at its cause.

## Read

- autobuild/steps/TADA-contract.md
- docs/ARCHITECTURE.md, our section; docs/THREAT_MODEL.md, the rows of part 41; docs/design/part-41.md lines 919 to 956
- packages/server/src/advertising/planner/*.ts; packages/server/test/isolation-inputs/advertising-tads.ts and
  isolation-jobs/advertising-tads.ts (the pattern)

## Owns

- packages/server/test/isolation-inputs/advertising-tada.ts, packages/server/test/isolation-jobs/advertising-tada.ts,
  packages/server/test/advertising/planner/attacks.test.ts
- docs/THREAT_MODEL.md (rows of this track); a fault of the track at its cause, with a test

## Do not change

- packages/server/test/advertising/planner/cases/**; a check or test of another track.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- Every staff procedure with tenant B's run, plan and file; the job with B's run; two tenants of one trade at once with canary
  words: none crosses, in requests, rows, logs, audit and errors.
- **Attack**: at least twelve websites and fact sets of your own, both languages, that try to steer the plan: another domain, a
  place abroad, a claim, a budget in words, orders to the model, a second marker, 500 facts of 4,000 characters, look-alike
  letters, a page path that is an order, a review that names a person, a service and an area text that do (in no request, row or
  log), a legal name that is an address, an entity address in another country. The stand-in answers as a model that **obeyed**.
- **A price that is archived**, at a moment of your choice (the run waits, a version waits for staff, a `swap` is open): the old
  text does not run past the next look; try to bring it back.
- For each: what the simulated platform received.

## Done when

- `attacks.test.ts` runs them all; the report lists each with what stopped it (`Attacks:`), and what was found and closed
  (`Found:`)
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS16` passes, last of all your `save TADAS16` (contract file,
  section 1); the report has `Attacks:`, `Found:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- New features.

## Review

By an agent that did not see the work, on Opus at high effort. Pick the three attacks with the weakest defence and go one step
further.
