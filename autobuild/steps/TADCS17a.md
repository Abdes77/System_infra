# TADCS17a · KAD37 and KAD38: 5,000 tenants, and off

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. **Written before that merge**: read docs/DECISIONS.md,
  "TADC: names that differ from the spec", first; the merged code wins over this brief. A behaviour that is missing: `STATUS:
  BLOCKED` with the exact text, never a stand-in.
- Requirements: Q41.1731, Q41.1732. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1731 Q41.1732`

## Outcome

With 5,000 tenants every result leaves in time with one worker, nobody's pages get slower, and switched off means off within 50
seconds.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3` (of `autobuild/steps/TADC-common.md`;
  "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1731, Q41.1732, Q41.1722, Q41.1723
- `tools/kpi/ads-results.mjs`, `ads-results-run.ts`; TADI's KAD19 in `tools/kpi/ads-leads-run.ts`
- `packages/server/src/advertising/results/{scan,send,ties,switch}.ts`; `packages/server/src/advertising/jobs.ts`

## Owns

- `tools/kpi/ads-results.mjs`
- `tools/kpi/ads-results-run.ts`
- `tools/kpi/test/ads-results.test.ts`
- `packages/server/src/advertising/results/*.ts`
- `packages/server/test/advertising/results/*.test.ts`
- `docs/KPI_LOG.md`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- KAD37 as Q41.1731: 5,000 tenants with the feature, 20 sales a month each, 500 with none, 10 with 60,000 records of the type
  and 100,000 changes a day; answers in 300 ms, the paces of TADH, one worker. Every result leaves within 1 hour of `ready_at`;
  from the change to the request at most 10 hours in 95 of 100, at most 24 in all; a scan without changes at most 10 statements;
  all scans at most 10 % of the worker's time. The ties at LinkedIn are requests of the same pace and count. The largest number
  the cron drain alone carries goes into `Readings:` for docs/RUNBOOK.md.
- **The normal pages: nothing.** The statement counts of `records.list`, `.get`, `.create`, `.update` and the home page are
  equal with the track on and off; p95 of `records.list` while results leave at most 1.05 × of without.
- KAD38 as Q41.1732: 200 tenants with results leaving; the key of one tenant, then the switch for all: 0 requests, ties and
  targets included, that begin later than 50 seconds after it; on again: nothing counted twice.
- A slow query is mended by an index only in `4160` while the track is not merged; no limit is raised, no target softened. A
  missed target is reported as missed.

## Done when

- a small size of both ends green for you; the report has the plan of every query of the scan and the claim over 60,000 records
- the unit test proves that a request begun after 51 seconds is counted as a failure
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadi`, `node autobuild/steps/tadc-checks.mjs tests
  tools/kpi/test/ads-results.test.ts`, `node autobuild/steps/tadc-checks.mjs scope TADCS17a`; run by the gate alone at full
  size, not by you: `node tools/kpi/ads-results.mjs --only KAD37 --gate`, `node tools/kpi/ads-results.mjs --only KAD38 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/tadc-checks.mjs
  save TADCS17a` ends with exit 0 (the full `pnpm verify`) and the report has its line `Verify: exit 0 in <s> s`; the report
  also has `Rule 14:`, `Provides:`, `Deviations:`, `Readings:`

## Out of scope

- K1, K2, K4, K6 (TADCS17b).

## Review

By an agent that did not see the work, on Opus at high effort. Is the load real: does the run use the queue, the schedules and
`due`, or call functions directly? Recompute one percentile from the raw times. Do not run the full `pnpm verify` (section 1).
