# TADPS13c · [after TADS] KAD6b to KAD6e: killed, 5,000 tenants, normal pages, switched off
Mark: after TADS. It needs of TADS the job worker with `due`, the journal and the seed of its size measures (KAD11, KAD12).

Requirements: Q41.1325, Q41.1329, Q41.1330. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1325 Q41.1329 Q41.1330`

## Outcome

We know that a killed or doubled run changes nothing, how long 5,000 tenants take, that nobody's page gets slower, and that the
switch works within a minute.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, "KPIs of this track"; with `req`: Q41.1325, Q41.1329, Q41.1330
- tools/kpi/ads-policies.mjs and ads-policies-run.ts; tools/kpi/ads-server.mjs: KAD3, KAD11, KAD12
- packages/server/src/advertising/policies/job.ts, packages/server/test/advertising/policies/kill.test.ts
- docs/HOWTO.md "Keep pnpm verify under its limit"

## Owns

- tools/kpi/ads-policies.mjs, tools/kpi/ads-policies-run.ts, tools/kpi/ads-policies-child.ts, tools/kpi/test/ads-policies.test.ts
- any file of the track, to mend a defect
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- tools/kpi/ads-server.mjs; the pages and their procedures
- packages/server/test/advertising/policies/cases/** — the specification
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Targets and numbers: the rows KAD6b to KAD6e of the KPI table, word for word.
- KAD6b: 500 runs, a child killed with `SIGKILL` at a random point, two workers in a quarter of them; compared with the same day
  run without a kill.
- KAD6c: the seed is written with set-based statements into a scratch database; one worker process; p95 per account day and for
  the large account; the number of tenants the cron drain alone decides in a day is recorded, not judged.
- KAD6d: `records.list` and the home page of other tenants through the real `createApp`, interleaved with and without the
  deciding, at least 2,000 calls each.
- KAD6e: one tenant and all, with real workers: the last decision and the last raise of a rule sent, in seconds after the switch.
- A target that is missed is mended at its cause (an index, a query) or reported; never by a smaller seed.

## Done when

- KAD6b, KAD6c, KAD6d and KAD6e with `--gate` pass, their readings in autobuild/kpi.json and docs/KPI_LOG.md
- no database, child or server is left behind, also after a failure
- `node autobuild/steps/tadp-checks.mjs tests tools/kpi/test/ads-policies.test.ts packages/server/test/advertising/policies`
  passes, and so do `node autobuild/steps/tadp-checks.mjs proof KAD6b`, `node autobuild/steps/tadp-checks.mjs proof KAD6c`, `node
  autobuild/steps/tadp-checks.mjs proof KAD6d`, `node autobuild/steps/tadp-checks.mjs proof KAD6e`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`, `needs
  files`, `frozen` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS13c` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Part 44 and other tracks' measures.

## Review

By an agent that did not see the work, on Opus at high effort. Say for each measure what would still pass if the product were
broken. A reviewer does not run the full `pnpm verify` (contract section 1).
