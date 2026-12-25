# TADMS29a · KAD17: no account twice, none for two tenants

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1271, Q41.1281. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1271 Q41.1281`.

## Outcome

In a thousand runs with killed processes no account is made twice or for two tenants, and the proof is known to find the mistakes it
is there for.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 8`
- with `req`: Q41.1281, Q41.1271, and the row KAD17
- `tools/kpi/ads-server.mjs`, `tools/kpi/ads-server-run.ts` (TADS: children, scratch databases, seeds, planted faults),
  `tools/kpi/lib.mjs`
- `packages/server/src/advertising/managed/{create,find,job}.ts`, `packages/server/test/advertising/managed/sim/`

## Owns

- `tools/kpi/ads-managed.mjs`, `tools/kpi/ads-managed-run.ts`, `tools/kpi/test/ads-managed.test.ts`
- to mend a defect with its test: `packages/server/src/advertising/managed/`, `packages/server/test/advertising/managed/`
- `docs/KPI_LOG.md`, `package.json` (a script `kpi:ads-managed`)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- The command of Q41.1281 with its options; `--gate` ends with 1 on a miss and writes `autobuild/kpi.json` and `docs/KPI_LOG.md`
  with the seed.
- TADS's runner is reused where it is general; its frame is not copied.
- A real `SIGKILL` at each of the six points, each point at least 50 times; the shares are printed; a run in which a point never
  occurs is no proof and fails.
- Planted faults: switched on in the child only, by a wrapper of the runner and never by a branch in the product; each found within
  100 runs.
- Every child and scratch database is removed, also after a failure. A defect is mended in the product, never in the proof.
- No suite is added to `tools/accept/suites.json` (contract section 4): the command stands alone, and the report says "not in the
  acceptance run yet".

## Done when

- `proof KAD17` and `proof KAD17-planted` pass; the report has the counts and shares
- `ads-managed.test.ts`: 20 runs in under 5 seconds each case, arguments, a planted fault
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests tools/kpi/test/ads-managed.test.ts`, `node
  autobuild/steps/tadm-checks.mjs proof KAD17`, `node autobuild/steps/tadm-checks.mjs proof KAD17-planted`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS29a`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS29a` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`, `Counts:`

## Out of scope

- KAD22 (TADMS29b).

## Review

By an agent that did not see the work, on Opus at high effort. Is a kill really a kill, and does the count come from the platform's
truth and not from our rows? A reviewer does not run the full `pnpm verify` (contract section 1).
