# TADSS30 · Size

- Mark: needs TADK and TADH. Exactly: everything before it. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ
  from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1193. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1193`

## Outcome

It is known how many tenants the server carries with the worker and with the cron alone, and that others are not slowed.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- tools/kpi/{jobs,limits,k3}.mjs (how load and p95 are measured), tools/perf/
- tools/kpi/ads-server.mjs
- packages/server/src/advertising/jobs.ts

## Owns

- tools/kpi/ads-server.mjs, ads-server-run.ts; any file of the track that is too slow; docs/RUNBOOK.md: the number

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `--only KAD11`: 1,000 tenants × 5 accounts, 6 zones, 300 ms per request: 100 % of yesterdays in by 08:00 local with the worker;
  the largest number of tenants with the cron drain alone is found and recorded.
- `--only KAD12`: p95 of `records.list` and the home page while syncing against without, at most 1.05 ×, measured in turns on the
  same machine.
- Changes a minute one tenant can reach: recorded.
- The clock is set (scratch databases, `platform.ads_test_clock`), not the limits of the platform.
- **How long a stop for everything takes** until the last pause is out: 1,000 tenants with 5 campaigns each at the platforms' own
  pace, with the worker and with the cron alone: tenants reached per minute, pauses per second and platform. The figure goes to
  docs/RUNBOOK.md.

**Replan of 25 December 2026** (it wins over the lines above):

- A run of a new measuring script takes about a minute unless a reliable reading needs longer; the sizes of KAD11 and KAD12 above are
  not changed by that.

## Done when

- the time of a stop for everything is measured and written down
- both commands with `--gate` pass
- the numbers stand in docs/RUNBOOK.md and in the report for `HUMAN_TODO` 41-15
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS30` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Review

By an agent that did not see the work, on Opus at high effort. Is the load real? Read what runs beside the measurement, and every
change made for speed. A reviewer does not run the full `pnpm verify` (contract section 1).

**On `opus`/`high`; owed on Fable when code changed** (contract section 2). The review report has the line `Fable owed:`: `none`, or, when
the step changed product code below limits/, changes/, core/, watch/, sync/, accounts/ or plans/, the names of these files and this line at
the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS30 | second look at what was changed for speed (claim, locks: money path) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS30'` |
```
