# Spec of track T06C: tenant limits (fair use)

Work group S4 of `docs/plan/ROADMAP.md`, second track of part 6 of `docs/plan/BUILD_ORDER.md`.
The design is `docs/design/part-06.md` (sections 2.8 to 2.12, 3.2, 4.2, 5.2, 6, 8, 10; the parts
headed T06C). Where this spec names a table, a function or a file without its full shape, the
shape is in that design. Requirement ids are `Q6.15` to `Q6.28`; step ids `T06CS01` and so on;
migrations `0620` to `0639` (two are used: platform `0620_limits_usage.sql`, tenant
`0621_imports.sql`). No online step.

## Where the track starts

- The track needs T01A and T02A, both merged. From T01A: `effect` in `ProcedureMeta`. From
  T02A: `defineJob`, `defineSchedule`, `ctx.commit`, the queue `bulk` (one tenant's bulk jobs run
  one at a time), `registerServerJobs()` in `packages/server/src/jobs/index.ts`, the transaction
  deadline in `packages/db/src/tenant-db.ts`, and the K1 rule that every job has a case
  `tenant job <name>: …`. Track T00's tools are there.
- The only request limits today are those of sign-in (`packages/server/src/auth/rate-limit.ts`).
  A tenant's limits are `tenant_runtime.limits` (plan, then `platform.tenant_overrides.limits`),
  30 seconds in memory (`packages/server/src/middleware/tenant-state.ts`); staff set one with
  `overrides.setLimit` (`packages/server-admin/src/procedures/overrides.ts`, keys
  `^[a-z][a-z0-9_.]{0,63}$`).
- `packages/server/src/middleware/rpc.ts` checks the session first, then the tenant state, the
  feature, the access and the grant. The pool of a tenant database has 10 connections per
  process.
- `platform.usage_daily` holds per tenant and day: `api_calls`, `ai_requests`, `ai_tokens`
  (added per request), `seats`, `records` (set once a day by `packages/server/src/usage-sweep.ts`)
  and, once T03 is merged, `storage_bytes`.
- `records.importCsv` (`packages/server/src/procedures/csv.ts`) writes up to 5,000 rows inside
  the request, one `commitChange` per row. AI has a daily request limit
  (`packages/server/src/procedures/ai.ts`); it stays.
- `registerPreCommitCheck` (`packages/db/src/write-path.ts`) has no caller.
- No Redis account exists. Nothing is deployed.
- If a name of T01A or T02A differs on the branch, the code on the branch is right.

## Requirements

- **Q6.15 Limit keys and modes.** `packages/config/src/fair-use.ts` defines the ten keys of
  design 4.2 with their defaults; `fairUseOf(limits)` gives the tenant's values. A limit acts
  only in `enforce` mode: the tenant's `limits.enforce` (1 or 0) decides, else `LIMITS_ENFORCE`
  (`1` = enforce), else `observe`. In `observe` nothing is refused and nothing waits; each time
  a limit would have acted, the metric `over.<key>` is added for the tenant and day and the line
  `limit.over` is logged. The three errors of design 4.2 exist.
- **Q6.16 Usage now.** `platform_api.usage_now` (platform `0620`) returns per metric the newest
  value and the month's sum; `PlatformApi` has it; `docs/contracts/tenancy.md` §3 lists it.
- **Q6.17 Request limits.** For every request of `/api/rpc/*` on a tenant host the tenant's
  bucket (`rate.tenant`) is charged before the session is looked up, and the user's bucket
  (`rate.user`) after. An empty bucket gives `429 RATE_LIMITED` with `scope` and
  `retryAfterSeconds`. Buckets are token buckets per process, keyed by tenant and subject; one
  tenant's use never empties another's.
- **Q6.18 Headers.** Every answer of `/api/rpc/*` carries `RateLimit-Limit`,
  `RateLimit-Remaining` and `RateLimit-Reset` for the bucket with the least left; a `429`
  carries `Retry-After`. The builder checks the names against the current IETF draft if it can
  be reached; otherwise these stay.
- **Q6.19 For API keys and portals.** `chargeRate(c, { tenantId, limits, subject })` accepts the
  subject kinds `user`, `key` and `portal` (limits `rate.user`, `rate.key`, `rate.portal`), and
  `RateStore` can be replaced by another store without a change to its callers.
- **Q6.20 The cap on database work.** For the role `client`, at most `db.concurrent`
  transactions of one tenant run at once in a process. A further one waits up to 2 seconds, then
  fails with `TenantBusyError`, which the API answers as `429 TENANT_BUSY`. A transaction opened
  inside another of the same async context takes no second place. The migrator and the admin
  role are not counted. A place is always given back, also after an error or a timeout.
  `docs/contracts/tenancy.md` §4.1 says so.
- **Q6.21 Quotas.** `defineQuota`, `usageNow` (60 seconds per process) and `checkQuota` exist
  as in design 4.2, with the quotas `records.count`, `storage.bytes` and `ai.tokens_month`. A
  procedure whose meta names a quota is refused with `402 QUOTA_EXCEEDED` (`key`, `used`,
  `limit`) when used is at or above the limit. `records.create`, `records.importStart` and
  `ai.ask` carry their quota. The check `quota-sites` (`tools/checks/quota-sites.mjs`, in `pnpm
  check`, with fixtures in `pnpm check:selftest`) fails when a procedure listed in `QUOTA_SITES`
  exists in the contract without that meta; `files.uploadStart` gets the meta in this track if
  T03 is merged, and through that check otherwise.
- **Q6.22 Measuring.** The job `limits.measure` runs every 900 seconds per active tenant, ends
  at once for a tenant without a record or storage quota, and otherwise writes today's values
  as the usage sweep does.
- **Q6.23 Starting an import.** `records.importStart`, `records.importStatus` and
  `records.importCancel` exist as in design 4.2 on the tables of tenant `0621`. `importStart`
  refuses more rows than `import.rows` and, in mode `create`, a row count that passes the record
  quota. Status and cancel answer `NOT_FOUND` to anyone but the importer. `records.importCsv`
  with `dryRun: false` takes at most 200 rows; `dryRun: true` is unchanged.
- **Q6.24 The import job.** `records.import` (queue `bulk`) writes each row through a record
  store built for the importer with that user's present roles: what the importer may not write
  is not written, and an importer who left the tenant ends the import as `failed`. It works at
  most 4 seconds per run and returns `again`. Every row is written exactly once, also when the
  worker is killed at any point (marker in `tenant.import_done`, inserted in the row's own
  transaction by the pre-commit check, which acts only inside `withImportRow`). The last slice
  stores the counts and deletes chunks and markers. `records.import.sweep` deletes imports
  finished more than 30 days ago.
- **Q6.25 In the app.** A read refused with `RATE_LIMITED` or `TENANT_BUSY` is repeated after
  the given seconds, twice at most (client `api.ts`); a refused write carries a text of catalog
  namespace `limits`. `limits.status` (grant `manageMembers`) gives mode, used and limit for
  each quota and rate. The import dialog (start, progress every 2 seconds, errors, cancel) and
  the view `/settings/usage` are deferred to UI_DEFERRED.md (owner, 9 December 2026); the import
  procedures of Q6.23 and Q6.24 serve them.
- **Q6.26 For staff.** `limits.report` (permission `usage.read`) lists per tenant and limit key
  how often the limit would have acted in the last 1 to 30 days. The staff route
  `apps/admin/src/routes/limits` with its link to the tenant's plan view, and the `over.*`
  metrics in the tenant's usage view, are deferred to UI_DEFERRED.md (owner, 9 December 2026).
  Staff-only code stays in the four staff packages.
- **Q6.27 Isolation and permissions hold.** Every K1 case and attack case of design 5.2 exists
  and passes; the client matrix and the staff matrix have the new procedures.
- **Q6.28 Documents.** As listed in step T06CS12.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation leaks | 0; the three tables, four procedures and three jobs covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, the new procedures included | `pnpm kpi:k2 --gate` |
| K4 upgrade under load | 0 failed requests | `pnpm kpi:k4 --gate` |
| KL1 neighbour | tenant B's list p95, while tenant A runs 64 requests at once and an import, is at most 1.5 times B alone (`enforce`) | `pnpm kpi:limits --gate` |
| KL2 accuracy | 1,200 requests in a minute against `rate.user` 600: 594 to 606 accepted; every refusal has `Retry-After` | `pnpm kpi:limits --gate` |
| KL3 cost | the limit code adds at most 1 ms at p95 to a request | `pnpm kpi:limits --gate` |
| KL4 import | 5,000 rows, the worker killed 5 times: every row once; `importStart` answers within 2 s | `pnpm kpi:limits --gate` |
| KL5 observe | the load of KL1 and KL2 in `observe`: 0 refusals, `over.*` counted | `pnpm kpi:limits --gate` |
| K3, K5 to K7 | not worse than `autobuild/kpi.json` at the start | `pnpm kpi:k3`, `pnpm kpi:k5` to `pnpm kpi:k7` |
| Browser suite | 100 % pass, none skipped | `pnpm test:e2e` |

`pnpm kpi:limits` is `tools/kpi/limits.mjs`; it writes KL1 to KL5 into `autobuild/kpi.json` and
`docs/KPI_LOG.md` and is suite `kpi:limits` of `tools/accept/suites.json`.

## What changes for people using the app

In `observe` mode (the state after release): an import of more than 200 rows shows progress and
goes on when the dialog is closed; admins find Settings → Usage. Nothing is refused. After the
owner sets `LIMITS_ENFORCE=1`: a runaway client sees "too many requests" with a wait, and a
tenant over a quota is told which one.

## Frozen clauses changed

Design section 6, rows T06C: `docs/contracts/tenancy.md` §3 (row `usage_now`; step T06CS01) and
§4.1 (the cap; T06CS03). If a contract test lists the functions of `platform_api` or the tenant
tables, it gains the new names under the same record line. Each with `pnpm contract:record`,
its record line and its review.

## Out of scope

Limits at the front door and a shared counter store (design section 8, HUMAN_TODO lines);
metering of API calls, webhooks and email (part 9, which uses `chargeRate`, `defineQuota` and
`checkQuota`); mass update of records; the CSV export; billing use beyond the allowance (T06D).

## Decisions taken by default

- Buckets live in the memory of each API process (design 2.8).
- The defaults of design 4.2; a quota without a value is no quota.
- The daily AI request limit stays beside the monthly token quota.
- Polls of the change feed, if T06A is merged, are charged like any request.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T06CS07 | Client view `/settings/usage`: mode, used and limit for each quota and rate | `limits.status` |
| old T06CS08 | Import dialog: starts an import, shows progress every 2 seconds and the errors, can cancel (browser test with 1,000 rows) | `records.importStart`, `records.importStatus`, `records.importCancel` |
| old T06CS09 | Staff route `limits`: per tenant and limit key how often a limit would have acted in 1 to 30 days, link to the tenant's plan view; `over.*` metrics in the tenant's usage view | admin `limits.report`, `usage.daily` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T06CS09 → T06CS08, T06CS10 → T06CS09, T06CS11 → T06CS10, T06CS12 → T06CS11, T06CS13 → T06CS12; removed: T06CS08.

## Step outline

Tier and effort are suggestions. Steps are in the order of what they depend on. Fable is used
only for the independent reviews of changes to isolation and permissions. No step is a design
step: the forks are decided in the design.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T06CS01 | Limit keys, modes, errors, `usage_now` | build | `packages/config/src/fair-use.ts`, the three errors, `packages/server/src/limits/mode.ts`, platform `0620_limits_usage.sql`, `PlatformApi`, extras, `LIMITS_ENFORCE` in `.env.example`, `tenancy.md` §3 with its record line, tests. Proven by `pnpm db:migrate`, `pnpm test packages/server/test/limits`, `pnpm test:contract`, `pnpm check` | opus, medium | opus, high | Q6.15, Q6.16 |
| T06CS02 | Request limits and headers | build | `packages/server/src/limits/rate.ts`, the order and the charges in `packages/server/src/middleware/rpc.ts`, headers, `observe` and `enforce`, tests (two tenants, two users, refill, least-recently-used drop). Proven by `pnpm test packages/server/test/limits`, `pnpm test packages/server/test/request-path` | opus, high | opus, high | Q6.17, Q6.18, Q6.19 |
| T06CS03 | The cap on database work | build | `packages/db/src/tenant-work.ts`, its use in `tenant-db.ts`, `TENANT_BUSY` in the API, `packages/db/test/tenant-work.test.ts` (wait, timeout, nesting, release after errors, exempt roles), `tenancy.md` §4.1 with its record line. Proven by the test, `pnpm test:contract`, `pnpm verify` | opus, high | fable, high (isolation: the function that sets the tenant) | Q6.20 |
| T06CS04 | Quotas and measuring | build | `packages/server/src/limits/quota.ts`, `meta.quota`, `packages/api-contract/src/quota.ts`, the pre-check in `rpc.ts`, `tools/checks/quota-sites.mjs` with fixtures, job `limits.measure`, tests. Proven by `pnpm test packages/server/test/limits`, `pnpm check`, `pnpm check:selftest` | opus, high | opus, high | Q6.21, Q6.22 |
| T06CS05 | Import tables and procedures | build | Tenant `0621_imports.sql`, extras, row factories, the three procedures, the 200-row limit of `importCsv`, the body limit in `packages/server/src/app.ts`, isolation inputs, matrix rows, tests. Proven by `pnpm db:migrate`, `pnpm test packages/server/test/limits`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q6.23 |
| T06CS06 | The import job | build | `packages/server/src/jobs/records-import.ts` and `records-import-sweep.ts`, `packages/server/src/limits/import-mark.ts`, `bulk.ts`, tests with `runJobsUntilIdle()` (rights of the importer, importer removed, cancel, kill between row and progress). Proven by `pnpm test packages/server/test/limits` | opus, high | fable, high (permissions: a job writes records for a user) | Q6.24 |
| T06CS07 | `limits.status` and refusals in the app | build | `packages/api-contract/src/contract/limits.ts`, the procedure, retry and refusal texts in `apps/client/src/api.ts` (existing client code, no new screen), catalog namespace `limits`; tests of `limits.status`. Proven by `pnpm test packages/server/test/limits`, `pnpm test packages/server/test` | opus, medium | opus, medium | Q6.25 |
| T06CS08 | Staff: the limits report | build | `limits.report` in `packages/api-contract-admin` and `packages/server-admin/src/procedures/limits.ts`, staff matrix row, `packages/server-admin/test/limits.test.ts`. Proven by the tests and `pnpm kpi:k2 --gate` | opus, medium | fable, high (permissions: a staff procedure over all tenants) | Q6.26 |
| T06CS09 | Isolation hardening | harden | Every case of design 5.2 in `packages/server/test/isolation/`, a case for each of the three jobs. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k1:selftest` | opus, high | opus, high | Q6.27 |
| T06CS10 | Measurements | build | `tools/kpi/limits.mjs` (`pnpm kpi:limits`, suite `kpi:limits`). Proven by `pnpm kpi:limits --gate`, `pnpm kpi:k4 --gate` | opus, medium | none | KL1 to KL5 |
| T06CS11 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:limits --strict`, then `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` compared with the start | sonnet, medium | none | all |
| T06CS12 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md` (limits, quotas, the import job), `docs/RUNBOOK.md` (reading the limits report, raising a limit, switching to `enforce`), `docs/HOWTO.md` (how to add a limit key, a quota, bulk work in slices), `docs/HUMAN_TODO.md` (design section 8, the three rows T06C), `docs/BUILD_REPORT.md` | sonnet, high | none | Q6.28 |

Order and dependencies: T06CS02, T06CS03 and T06CS04 need T06CS01 and all three change
`rpc.ts`, so they run in that order (T06CS03 needs T06CS02; T06CS04 needs T06CS02 and T06CS03).
T06CS05 is split in the plan: T06CS05a (the tables) and T06CS05b (the procedures, which need
T06CS04 for the quota at start); T06CS06 needs T06CS05b. T06CS07 needs T06CS04; T06CS08 needs
T06CS01.
T06CS09 and T06CS10 come after every build step.

Later tracks: T09A, T20 and T06D need this track (design 10.1, 10.3, 4.4). Files where another
track of part 6 also adds lines: design 10.7.
