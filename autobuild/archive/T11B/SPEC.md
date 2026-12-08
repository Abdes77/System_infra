# Spec of track T11B: tenant list, meters, isolation probe

Work group S8 of `docs/plan/ROADMAP.md` (groundwork), part 11 of `docs/plan/BUILD_ORDER.md`. The
design is `docs/design/part-11.md`: sections 2.18, 2.19, 2.22, 3.2, 4.2, 5 (T11B), 9, 10.
Requirement ids `Q11.20` to `Q11.29`; step ids `T11BS01` and so on; platform migrations `1100`
and `1101`. Branch `claude/final-build-t11b`. This track needs no other track and starts at once.

## Where the track starts

- `main` holds the MVP and track T00 (`pnpm contract:record`, `node tools/checks/frozen.mjs
  --reviewed`, `--gate` on KPI commands, `pnpm accept:run --only … --strict`).
- `tenants.list` (`packages/server-admin/src/procedures/tenants.ts`) pages with `offset`, orders
  by `created_at desc, id`, searches name and subdomain with `ilike`, and counts `total`;
  `platform.tenants` has only the index `tenants_status_id_idx (status, id)`. The page is
  `apps/admin/src/views/tenants/list.tsx`. The staff contract is checked for 30 days by
  `tools/checks/contract.mjs`: an output field cannot go and an input cannot become required.
- Usage: `packages/server/src/middleware/usage.ts` adds `api_calls` once per tenant request;
  `usage-sweep.ts` writes `seats` and `records` daily; `usage.daily`
  (`packages/server-admin/src/procedures/usage.ts`) returns `apiCalls`, `seats`, `records` only.
  `sendEmail` (`packages/server/src/adapters/email.ts`) does not know a tenant.
- Isolation is proved in tests (`packages/db/test/contract/rls-catalog.test.ts`,
  `client-role.test.ts`, the isolation suite), not in a running system.
- Other tracks may change the same files before this one merges: T02A (`usage.ts` is untouched
  there; `email.ts` callers move into a job), T03 (`storage_bytes`), T01A (sign-in email path).
  Merge by keeping both sides.

## Requirements

- **Q11.20 Indexes.** `1100_fleet_tenants_created_idx.sql` and `1101_fleet_tenants_name_idx.sql`
  as design 3.2 (`-- erp:no-transaction`, `create index concurrently`). `pnpm check` passes.
- **Q11.21 Keyset list.** `tenants.list` takes the optional inputs of design 4.2 and returns
  `nextCursor`; walking with the cursor returns every tenant once in the chosen order, also when
  tenants are created during the walk; a cursor of another sort is `VALIDATION`
  `invalid_cursor`; `offset` still works without `cursor`; `total` counts the filter.
- **Q11.22 Filters and search.** Status, plan, region and database filters combine with search;
  search matches name, subdomain, any hostname of the tenant, or an exact tenant id, and treats
  `%`, `_` and `\` literally.
- **Q11.23 Summary fields.** Each summary carries the optional `createdAt`, `region`,
  `databaseId`, `lastActiveDay`.
- **Q11.24 The list page.** Search, filters, sort and "next page" in
  `apps/admin/src/views/tenants/list.tsx`, the state kept in the address; text from the catalog;
  logical directions; a browser test.
- **Q11.25 Server-error meter.** A tenant request answered with status 500 or more adds
  `api_errors` 1 to that day, also when the handler threw; other answers add nothing.
- **Q11.26 Email meter.** `EmailMessage` gains optional `tenantId`; a successful send with one
  adds `emails_sent` 1 through `usage_add`; a failure of that call is logged
  (`usage.write_failed`) and does not fail the send. The callers that know their tenant pass it
  (the sign-in code on a tenant host; the invitation email wherever it is sent on the branch).
- **Q11.27 Every metric in `usage.daily`.** Each day adds optional `metrics: Record<string,
  number>`; the usage tab shows every metric present.
- **Q11.28 The probe.** `probeIsolation()` in `packages/db/src/isolation-probe.ts`, exported from
  `@erp/db`, with the options, checks and report shape of design 2.22 and 4.2; `pnpm
  isolation:probe [--role admin|client|migrator] [--target …] [--json]`
  (`tools/isolation/probe.mjs`) exits 1 on a defect. Tests plant each defect kind in a scratch
  schema `tenant_selftest` (passed with `schemas`) and see it reported; the probe of the clean
  test database reports no defect for each role. It changes nothing in the database and leaves
  no tenant set on a pooled connection.
- **Q11.29 Documents.** `docs/ARCHITECTURE.md` (sections 12, 13, 16), `docs/RUNBOOK.md`
  (running the probe), `docs/BUILD_REPORT.md`; added lines only.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KF1 tenant list | p95 at most 200 ms at 5,000 tenants for the first page, a search and a filtered next page (50,000 recorded, no target) | `pnpm kpi:fleet --gate` |
| K1 isolation leaks | 0 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade under load | 0 failed of at least 5,000 | `pnpm kpi:k4 --gate` |
| K3, K5 to K7 | not worse than at the start | `pnpm kpi:k3`, `pnpm kpi:k5` to `pnpm kpi:k7` |
| Browser suite | 100 % pass | `pnpm test:e2e` |

`pnpm kpi:fleet` is `tools/kpi/fleet.mjs`, suite `kpi:fleet`; it seeds the platform database of
`erp_perf` with 5,000 (then 50,000) tenants through `pnpm perf:fleet-seed`
(`tools/perf/fleet-seed.ts`, platform rows and usage rows only, no tenant data) and measures
`tenants.list` through `createAdminApp` in-process. T11D later adds KF2 to the same command.

## What changes for people using the app

Staff only: the tenant list pages, filters and searches quickly with thousands of tenants; the
usage tab shows every metric. Nothing changes for tenants.

## Frozen clauses changed

None. If a frozen test fails, it is changed under its own record line and reviewed.

## Out of scope

- Health, alerts, the hourly run of the probe (T11D).
- A trigram index or any database extension.
- Storage and AI meters (T03; existing).

## Decisions taken by default

- `total` is an exact count; at 50,000 tenants it is still fast enough.
- `lastActiveDay` is the latest day with `api_calls`; tenants with none show nothing.
- The probe treats every schema whose name starts with `tenant` except `tenant_fn` as tenant
  data.
- The probe's live read uses `select exists (select 1 from <table>)` under the probing role, with
  no tenant and with a fresh random tenant, inside a read-only transaction.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T11BS01 | The keyset tenant list | build | `1100`, `1101`; `tenants.list` inputs and outputs; tests (cursor walk, filters, search escaping, invalid cursor, contract compatibility). Proven by `pnpm test packages/server-admin`, `pnpm check` | opus, medium | opus, medium | Q11.20 to Q11.23 |
| T11BS02 | The list page and every metric | build | `list.tsx`, the usage tab, catalog text, `e2e/admin/tenants-list.spec.ts`; `usage.daily` `metrics`. Proven by `pnpm test:e2e` | sonnet, high | none | Q11.24, Q11.27 |
| T11BS03 | Two meters | build | `api_errors` in the usage stage, `emails_sent` in `sendEmail`, callers; tests. Proven by `pnpm test packages/server` | opus, medium | none | Q11.25, Q11.26 |
| T11BS04 | The isolation probe | build | `isolation-probe.ts`, CLI, tests with planted defects. Proven by `pnpm test packages/db/test/isolation-probe.test.ts`, `pnpm isolation:probe` exits 0 on the test database | opus, high | opus, high (it must prove what tenancy §1 and §2 say) | Q11.28 |
| T11BS05 | Integration and acceptance | accept | `tools/kpi/fleet.mjs`, `pnpm perf:fleet-seed`, suite `kpi:fleet`; then `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:fleet --strict`; `pnpm kpi:k3`, `pnpm kpi:k5` to `pnpm kpi:k7` compared with the start | opus, medium | none | KF1, all |
| T11BS06 | Documents | docs | Q11.29 | sonnet, high | none | Q11.29 |

Order: T11BS02 needs T11BS01; T11BS03 and T11BS04 need nothing and may run beside them;
T11BS05 comes after every build step.
