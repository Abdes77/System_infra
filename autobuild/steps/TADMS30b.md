# TADMS30b · KAD25: switching off

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1273, Q41.1283. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1273 Q41.1283`.

## Outcome

Within a minute of a switch no account is made and no money goes out, for one tenant or for all, money back still comes, and after
two days under a seal nothing is stuck and nothing is sent twice.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.39 8`
- with `req`: Q41.1273, Q41.1283, and the row KAD25
- `tools/kpi/ads-managed.mjs`, `tools/kpi/ads-managed-run.ts`
- `packages/server/src/advertising/managed/{facts,create,deposit-job,find,deposit-find}.ts`

## Owns

- `tools/kpi/ads-managed.mjs`, `tools/kpi/ads-managed-switch.ts`, `tools/kpi/test/ads-managed.test.ts`
- to mend a defect with its test: `packages/server/src/advertising/managed/`, `packages/server/test/advertising/managed/`,
  `packages/server/test/advertising/managed/switches.test.ts`
- `docs/KPI_LOG.md`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- Each line of Q41.1273 is thrown while 200 tenants are being opened and paid in, by the staff procedure and not by a row; calls
  already under way are counted apart, at most one per worker.
- A seal of 48 hours in the middle, lifted: 0 stuck, 0 twice; the hours are in `paused_seconds`.
- No suite is added to `tools/accept/suites.json` (contract section 4): the command stands alone, and the report says "not in the
  acceptance run yet".

## Done when

- `proof KAD25` passes; each switch has its line in the report
- `switches.test.ts`: each switch once, small, in `pnpm test`
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/switches.test.ts tools/kpi/test/ads-managed.test.ts`, `node
  autobuild/steps/tadm-checks.mjs proof KAD25`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS30b`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS30b` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Counts:`

## Out of scope

- The runbook (TADMS33).

## Review

By an agent that did not see the work, on Opus at high effort. Throw a switch between the claim and the call. What does the row say
afterwards? A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before


- Contract section 6, point 37: the run registers the stand-in comparison of the bills (`APP_ENV=test`), else no money goes in and the size and the switches prove nothing.
- Contract section 6, point 39: one more switch, thrown while 200 tenants are opened and paid in: the billing stage becomes `restricted`, then `shut`: at most one call per worker opens or spends after it, everything that closes or gives back goes on.
