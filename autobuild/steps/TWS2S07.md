# TWS2S07 · Measured, and once through a browser

First read autobuild/steps/TWS2-COMMON.md.

## Outcome
KWS10 is a number, and one browser test walks the whole way.

## Read
- autobuild/SPEC.md "KPIs of this track"; tools/kpi/sites.mjs, tools/kpi/sites/kws8*.ts (the pattern: histories, killed processes, a judge, planted faults); e2e/sites.spec.ts; tools/accept/suites.json

## Interfaces
1. `tools/kpi/sites/kws10*.{mjs,ts}`: 1,000 histories, ten visitors on one time, killed processes, consent withdrawn between booking and lead. The judge reads the tables, not the answers: 0 doubled times, 0 bookings of another caller read or changed, 0 bookings without a lead after the job, 0 outcomes `granted` after a withdrawal. A planted fault for each, which the judge must see. The histories run in parallel processes, as many as the connections carry, so that the whole measurement stays near a minute; all 1,000 are run.
2. One test in e2e/sites.spec.ts, beside the one there, inside the suite's time: times, book, confirmation, cancel; with axe. `pnpm test:e2e` stands close to its limit: measure what it adds.

## Done when
- `node tools/kpi/sites.mjs --only KWS10 --gate` passes twice; `pnpm test:e2e e2e/sites.spec.ts` passes; `static.sh` green.

## Out of scope
New behaviour. A fault found here is repaired where it is, with a test, and named in the report.
