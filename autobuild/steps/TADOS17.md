Mark: **after TADH, TADS, TADM**. Needs TADS's claim, watch and simulated platform. Merged code wins over the names here and in the
spec (contract section 3).

# TADOS17 · 5,000 tenants: pass and stop

- Requirements, in full: `node autobuild/steps/tado-checks.mjs req Q41.1909 Q41.1921 Q41.1922 Q41.1905 Q41.1912`
- KPIs: KAD33, KAD34 and the row "Off without a deployment"
- After: TADOS15, TADOS16

## Outcome

It is measured at 5,000 tenants that the overview stays fresh in the cron's worst case, that a stop for all is whole, fast and
ordered, and that `done` is never true too early.

## Read

- `autobuild/steps/TADO-contract.md`
- `tools/kpi/ads-overview.mjs`, `tools/perf/ads-overview-{seed,run}.ts`, `tools/perf/fleet-tick-run.ts`
- `packages/server-admin/src/fleet/ads-overview.ts`, `packages/server-admin/src/advertising/{switch,stop-progress}.ts`
- `packages/server-admin/test/advertising/overview/cases/stops.ts`
- TADS's simulated platform and its tools for kills (`tools/kpi/ads-server.mjs`, `packages/server/test/advertising/**`)

## Owns

- `tools/kpi/ads-overview.mjs`, `tools/kpi/test/ads-overview.test.ts`, `tools/perf/ads-overview-{seed,run}.ts` and new files
  `tools/perf/ads-overview-*.ts`
- files of this track in which a fault is found, each with a test

## Do not change

- The targets; TADS's code: a fault there is reported with the run that shows it.

## Interfaces and what is settled

- The numbers and cases are those of the two rows of the spec, all of them, path 9 with its 150 minutes. KAD34's fourteen paths (12
  is proven in `read-tenant.test.ts`) run with real claims and a simulated platform, not with rows written by hand (TADOS11 did
  that).
- The off switch is a case of KAD33's run and gets its own reading `KAD33-off` in `autobuild/kpi.json`.

## Done when

- the three commands with `--gate` exit 0; readings and random seeds are in `docs/KPI_LOG.md`
- the tool fails when it is planted with: a `done` one moment too early, a stop without one wake, a row older than 45 minutes, a
  lost index row (tests in `ads-overview.test.ts`)
- the time until the last of 5,000 tenants was handed out is recorded
- after a kill `erp_perf` is as before
- the gate's other commands exit 0 (contract section 1), and last, builder only, `node autobuild/steps/tado-checks.mjs save
  TADOS17`: the full `pnpm verify` ended with exit 0 and its line `Verify: exit 0 in <s> s` is in the report

## Out of scope

- How fast pauses go out (TADSS30 measures it).

## Review

By an agent that did not see the work, on Opus at high. Would the tool notice? Plant a fault of your own in a copy and run the
smallest case. Then read the kill points: are they really spread over the whole transaction and the whole pass? No full `pnpm
verify` unless you changed product code.
