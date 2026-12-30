# TADMS06c · The second free half together

- Mark: second free half (contract section 6, point 29). It uses TADH, TADK, TADT, which are in `main`, and nothing of TADS or
  TADY: no name, table, function, port, job or simulator of theirs is used, copied, stubbed or guessed. A step that finds it
  needs one: `STATUS: BLOCKED` with the name.
- Requirements: Q41.1240, Q41.1242, Q41.1234, Q41.1250. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1240
  Q41.1242 Q41.1234 Q41.1250`.
- Beside: nothing

## Outcome

What was built side by side works as one: a deposit from the claim to its write-off, a Page from being named to being lost and a
leaving run through the real tables and rules, and what the later steps must know stands in their briefs.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 5 6 7 8`
- the lines `Provides:`, `Deviations:` and `Also changed:` of the reports of the steps it depends on (one `grep`); the report of
  TADMS06b, TADMS25a and TADMS25b have a heading for each of their parts, TADMS23c, TADMS24a, TADMS18e and TADMS26c among them
- `packages/server/test/advertising/managed/free-half.test.ts` (TADMS00): the form
- every file of `packages/server/src/advertising/managed/` that is newer than TADMS00

## Owns

- `packages/server/test/advertising/managed/second-half.test.ts`
- to mend a seam at its cause: `packages/server/src/advertising/managed/`, `packages/server/test/advertising/managed/`,
  `packages/api-contract-admin/src/advertising/managed.ts`, `packages/server-admin/src/procedures/advertising/managed.ts`
- `packages/server/test/isolation/{world,platform-api.test}.ts` (only the point on K1 below)
- `docs/ARCHITECTURE.md` (the section of this track)

## Do not change

- `autobuild/` but for your report; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the
  report says so (`Also changed:`). In a lane your lines for `docs/DECISIONS.md` and `autobuild/FINDINGS.md` stand in the
  report.

## Interfaces and what is settled

- What a platform would answer is invented in the test, as in TADMS00; no simulator is begun here (TADMS08a).
- Look for: two names for one thing, two readings of one instant, a type that repeats a column, a rule asked in two places, a
  shape of TADMS26a that a view cannot fill.
- **K1 can be run again and again on one database:** each run leaves slots `k1-slot-<tenant>` whose tenants the next run closes, so
  the case `ads_watch_next` grows until it passes its 5 s. The test's world removes its own slots; no limit is raised, no case dropped.
- Look for what will not survive TADS: every place that takes the clock of a handler, the router `advertising`, the first line
  of `packages/permissions/test/matrix/part-41.test.ts`. List them under `For TADMS01:`.
- `Plan changes needed:` names each later brief that no longer fits, with the corrected sentence.

## Done when

- `second-half.test.ts`: two tenants at once: money in that is lost and found, tax inside, on top and out of the balance, a
  write-off by the job, money back, a month's turn, an invoice with a fee and a difference on the stand-in ledger; a Page named,
  proven, sold and lost; a leaving held up in each step; at every point the views accept what the tables hold
- the count of money over both tenants adds up at the end, to the unit
- `T` passes; `pnpm kpi:k1 --gate` passes
- both bounds of contract section 6, point 36, hold at every point; with the gate shut nothing says that money may go in
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadh tadk tadt`, `node
  autobuild/steps/tadm-checks.mjs apart`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs
  tests packages/server/test/advertising/managed`, `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS06c` exit 0; the report has the lines `Rule 14:`, `Provides:`, `For TADMS01:`, `Plan changes needed:`. **In a lane
  (contract section 3) you do not run `save`**: the orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS06c
  --report` when your work is joined. Only when you are told to work in the main checkout do you run `node
  autobuild/steps/tadm-checks.mjs save TADMS06c` yourself, last, and copy its line `Verify: exit 0 in <s> s`

## Out of scope

- Everything that waits for TADS or TADY.

## Review

By an agent that did not see the work, on Opus at high effort. Read the seams only: every function of one step that another
calls. Then plant a wrong unit in one and see which test finds it. A reviewer does not run the full `pnpm verify` (contract
section 1).
