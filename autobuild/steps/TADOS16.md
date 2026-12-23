Mark: **after TADH, TADS, TADM**. Needs the tables of TADH, TADS and TADM. Merged code wins over the names here and in the spec
(contract section 3).

# TADOS16 · 5,000 tenants: the pages

- Requirements, in full: `node autobuild/steps/tado-checks.mjs req Q41.1951 Q41.1942 Q41.1940`
- KPIs: KAD32 and KAD35 (`grep -n '^| KAD3' autobuild/SPEC.md`)
- After: TADOS14

## Outcome

It is measured and repeatable that every staff page answers within 200 ms at 5,000 tenants without asking a tenant, and that the
app's own pages do not notice the pass.

## Read

- `autobuild/steps/TADO-contract.md`
- `tools/kpi/fleet.mjs`, `tools/kpi/lib.mjs`, `tools/kpi/test/fleet.test.ts`
- `tools/perf/fleet-seed.ts`, `fleet-run.ts`
- `tools/kpi/k6.mjs` (home page and list, for KAD35)
- `packages/server-admin/src/procedures/advertising/{overview,platforms}.ts`

## Owns

- `tools/kpi/ads-overview.mjs`, `tools/kpi/test/ads-overview.test.ts`, `tools/perf/ads-overview-seed.ts`,
  `tools/perf/ads-overview-run.ts`
- `docs/KPI_LOG.md`, `autobuild/kpi.json`: written by the tool
- files of this track that prove too slow; an index more goes into a further migration of the block `4183` to `4189`

## Do not change

- `4180` to `4182` once applied; the targets.

## Interfaces and what is settled

- `--only KAD32|KAD33|KAD34|KAD35 [--gate]`, database `erp_perf`, size of the seed, warm-ups and runs as Q41.1951; TADOS17 adds
  KAD33 and KAD34 to the same tool. The seed cleans up after itself, also when it is killed, and prints its random seed.
- KAD35 measures with and without the pass in turns on the same machine, and looks for files of this track in the client's bundle.

## Done when

- both commands with `--gate` exit 0; the readings, 50,000 tenants included, are in `docs/KPI_LOG.md`
- each query's plan is checked: none reads all index rows, page 50 costs what page 1 costs
- `ads-overview.test.ts` proves that the tool fails on a missed target, a short page, too few runs, and a plan that sorts every row
- after a kill in the middle `erp_perf` is as before
- the gate's other commands exit 0 (contract section 1), and last, builder only, `node autobuild/steps/tado-checks.mjs save
  TADOS16`: the full `pnpm verify` ended with exit 0 and its line `Verify: exit 0 in <s> s` is in the report

## Out of scope

- KAD33, KAD34 (TADOS17).

## Review

By an agent that did not see the work, on Opus at high. Is the measured call the real one (a real `createAdminApp`, signed in), and
is the data uneven enough: rare pairs, nulls, one tenant with most changes? No full `pnpm verify` unless you changed product code.
