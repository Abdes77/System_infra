# TADVS09C · [needs TADS] KAD21, second half: the report and the meters at size

- Mark: needs TADS.
- Requirements: Q41.2033, 2034. Print them: `node autobuild/steps/tadv-checks.mjs req Q41.2033 Q41.2034`

## Outcome

KAD21 has its whole reading: beside the events of 5,000 tenants, the report answers fast for a large tenant, the meters of all
tenants are written in time, and pages are not slower for it.

## Read

- autobuild/steps/TADV-contract.md; tools/kpi/ads-reach.mjs, ads-reach-worker.ts and their test; autobuild/reports/TADVS09B.md
- packages/server/src/advertising/reach/{report,meters,off}.ts; packages/server/src/procedures/advertising/public.ts
- how TADS seeds accounts and figures for its own size test (tools/kpi/ or packages/server/test/advertising/; the report of
  TADVS01B names it)
- packages/server/test/advertising/reach/statements.test.ts

## Owns

- tools/kpi/ads-reach.mjs, ads-reach-worker.ts, tools/kpi/test/ads-reach.test.ts
- packages/server/test/advertising/reach/statements.test.ts (rows)
- packages/server/src/advertising/reach/**, only for a defect the measurement finds, with a test
- docs/KPI_LOG.md and autobuild/kpi.json, written by the tool

## Do not change

- The oracle and targets of the first half. TADS's code: a slow `adsReport` is a finding in the report with its query plan, and
  `STATUS: BLOCKED` only when the target cannot be met here.

## Interfaces and what is settled

- `--only KAD21 --part rest [--gate]`: 5,000 tenants with `advertising.core`, 100 of them with 5 accounts and 400 days of figures.
  Measured: p95 of 300 calls of `advertising.public.report` through the app as an administrator, `by: 'platform'` and `by: 'day'`
  over 400 days and `by: 'ad'` over 92 (target at most 500 ms each); all tenants' meters written by one worker (target: within one
  hour; the reading gives the minutes); p95 of `records.list` meanwhile as in the first half (at most 1.05 times).
- The reading `KAD21` is a pass only when both parts are there and pass on the same code: run `proof KAD21-events` again when
  product code changed since TADVS09B.
- `statements.test.ts` gets a tenant with the meters' feature and the report's key on: still equal.

## Done when

- `node autobuild/steps/tadv-checks.mjs proof KAD21-rest TADVS09C` and `proof KAD21-events TADVS09C` pass (one after the other, in
  the background, before `save`)
- autobuild/kpi.json has KAD21 with both parts and a verdict; docs/KPI_LOG.md has the row
- `node autobuild/steps/tadv-checks.mjs tests packages/server/test/advertising/reach tools/kpi/test/ads-reach.test.ts` passes
- `C needs`, `C scope`, the three `--only` phases pass; last `C save TADVS09C`; the report has `Verify: exit 0 in <s> s`,
  `Rule 14:`, `Provides:`
- no process and no open port is left behind

## Out of scope

- Attack cases (TADVS09D).

## Review

By an agent that did not see the work, on Opus at high effort. Whether the seeded figures look like real ones (rows per day and
ad); whether the calls are measured where a customer would feel them.
