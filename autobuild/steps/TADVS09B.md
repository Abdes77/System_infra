# TADVS09B · [free] KAD21, first half: events of 5,000 tenants, and what pages pay

- Mark: free. The report and the meters are the second half (TADVS09C).
- Requirements: Q41.2033 (runs, index, cron, `records.list`), Q41.2034 but for the client's size. Print them:
  `node autobuild/steps/tadv-checks.mjs req Q41.2033 Q41.2034`

## Outcome

It is measured, not assumed, that the events of 5,000 tenants start their runs in time, that the memory stays bounded, and that
nobody who opens a page waits for it.

## Read

- autobuild/steps/TADV-contract.md; tools/kpi/ads-reach.mjs and ads-reach-worker.ts
- packages/server/src/workflows/triggers.ts lines 25 to 110; packages/config/src/server/loader.ts lines 60 to 130
- packages/jobs/src/drain.ts lines 27 to 125 (the cron's pass)
- packages/server/test/workflows/triggers.test.ts lines 340 to 460 (KW5: statements counted at the socket)
- tools/kpi/fleet.mjs lines 1 to 60 and tools/perf/fleet-seed.ts (many tenants quickly)

## Owns

- tools/kpi/ads-reach.mjs, ads-reach-worker.ts, tools/kpi/test/ads-reach.test.ts
- packages/server/test/advertising/reach/statements.test.ts (new)
- packages/server/src/workflows/triggers.ts and the event job, only for a defect the measurement finds
- docs/KPI_LOG.md and autobuild/kpi.json, written by the tool

## Do not change

- The oracle and the counts of KAD20. The limits of the index (`TRIGGER_INDEX_MAX`) and of the configuration cache.

## Interfaces and what is settled

- `--only KAD21 --part events [--minutes <n>] [--gate]`. Load: 5,000 tenants, 1,500 with an event workflow, 20 events each,
  100,000 in all, spread evenly over `--minutes`, 60 by default. A shorter time is a harder load. Try 20 first: when it meets the
  target, make 20 the default and say in the reading "in 20 minutes instead of 60"; else keep 60.
- Measured: for each expected run, the time from the commit of the event to the run (p95 and largest; target: largest at most 5
  minutes, none missing); entries of the index (at most 1,000 at any time); reads of a configuration by the job at most one per
  event; p95 of `records.list` of a tenant with 1,000 records, 300 calls before and 300 during the load, in turn over at least
  three rounds (target at most 1.05 times; compare medians of the rounds, because the machine is shared). Everything runs on one
  machine: the reading says so.
- The cron alone: no worker, `drainOnce` once a minute with its 12 seconds, for 10 minutes of the same load: how many events a
  minute it carries, recorded without a target.
- `statements.test.ts`: with the key on and an event workflow published, and with both off, `records.list`, `records.create` and
  the calls of the home page send the same number of statements. Which calls the home page makes: read packages/runtime/src and
  name them in the report. Reuse the counter of `triggers.test.ts` by moving it to a shared helper beside it.

## Done when

- `node autobuild/steps/tadv-checks.mjs proof KAD21-events TADVS09B` passes (background; up to 100 minutes), then
  `proof KAD20 TADVS09B` when code of the product changed
- autobuild/kpi.json has `KAD21` with `events` filled and `rest` marked "not measured yet"; its verdict is no pass until both are
  there; docs/KPI_LOG.md has the row
- `node autobuild/steps/tadv-checks.mjs tests packages/server/test/advertising/reach/statements.test.ts
  tools/kpi/test/ads-reach.test.ts packages/server/test/workflows/triggers.test.ts` passes
- `C free`, `C scope`, the three `--only` phases pass; last `C save TADVS09B`; the report has `Verify: exit 0 in <s> s`,
  `Rule 14:`, `Provides:`
- no process and no open port is left behind

## Out of scope

- The report and the meters under load, K6 (TADVS09C, TADVS10B).

## Review

By an agent that did not see the work, on Opus at high effort. Whether the load is what the requirement says; whether a run that
never came would show; whether `--gate` of `--part events` can pass with a target missed.
