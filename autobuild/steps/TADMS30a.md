# TADMS30a · KAD23 and KAD24: 5,000 tenants, and the normal pages

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1270, Q41.1272, Q41.1283. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1270 Q41.1272
  Q41.1283`.

## Outcome

It is known how much work 5,000 tenants make, that it is done in time, that the queue for places is fair for a month, and that the
app's normal pages do not feel it.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 5 6.24 8`
- with `req`: Q41.1283, Q41.1270, Q41.1272, and the rows KAD23, KAD24
- `tools/kpi/ads-managed.mjs`, `tools/kpi/ads-managed-run.ts`; `tools/kpi/{fleet,limits}.mjs`, `tools/perf/fleet-seed.ts`; TADS's
  KAD11 and KAD12 in `tools/kpi/ads-server-run.ts`
- `packages/server/src/advertising/transport/pacing.ts` (`takeSlot`, `ADS_APP_RATE`)

## Owns

- `tools/kpi/ads-managed.mjs`, `tools/kpi/ads-managed-size.ts`, `tools/kpi/test/ads-managed.test.ts`
- what is too slow, with its test: `packages/server/src/advertising/managed/`, `packages/server/test/advertising/managed/`
- `docs/RUNBOOK.md` (the largest number), `docs/KPI_LOG.md`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `--only KAD23`: both parts of Q41.1283, the pace through TADH's `takeSlot` with the real rates; calls per platform and the busiest
  second are printed; each number of the row KAD23 has its own line and verdict.
- `--only KAD24`: home page and `records.list` with and without the work, measured in turns on the same machine; 0 queries of this
  track; no file of `managed/` in the browser bundle.
- The look at 1,000 closed accounts of one platform beside the rest: its requests a day and the hours it takes have their own line.
- The clock is set, the limits of the platforms are not. An index that is missing goes into our own migration file (contract section
  5).
- No suite is added to `tools/accept/suites.json` (contract section 4): the command stands alone, and the report says "not in the
  acceptance run yet".

## Done when

- `proof KAD23` and `proof KAD24` pass; every reading is in `docs/KPI_LOG.md`
- the largest number of tenants the cron alone carries is in `docs/RUNBOOK.md`
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests tools/kpi/test/ads-managed.test.ts`, `node
  autobuild/steps/tadm-checks.mjs proof KAD23`, `node autobuild/steps/tadm-checks.mjs proof KAD24`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS30a`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS30a` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Counts:`

## Out of scope

- The switches (TADMS30b).

## Review

By an agent that did not see the work, on Opus at high effort. Recompute one number by hand from the rates. Is the comparison of
KAD24 fair in both directions? A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before


- Contract section 6, point 37: the run registers the stand-in comparison of the bills (`APP_ENV=test`), else no money goes in and the size and the switches prove nothing.
