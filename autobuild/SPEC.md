# Spec of track T12H: the staff API loses its reach into tenant data

Part 12 of `docs/plan/BUILD_ORDER.md`, work group F12: "the staff database role (`erp_admin`)
loses its direct reach to tenant tables … tenant export, deletion and template upgrades then
need a narrow path of their own" (`docs/plan/ROADMAP.md`; decisions 006, 011). Part 11 builds
that narrow path (background ticks for export, deletion, archives and upgrades in waves); this
track gives those ticks a role of their own and takes the reach away from the staff API. The
design is `docs/design/part-12.md`, sections 2.29, 2.30, 3.1 (`1202`), 3.2 (`1230`, `1231`), 3.3,
4.2, 4.4, 5, 6 (rows T12H). Step ids `T12HS01` to `T12HS13`. Migrations `platform/1202`,
`tenant/1230`, `tenant/1231`; online step `1200_tenant_config_state`. Branch
`claude/final-build-t12h`.

Owner decision of 9 December 2026 (`docs/DECISIONS.md`, last `OWNER` lines; `docs/REQUIREMENTS.md`
section 9, B5): staff need no customer permission to enter a workspace, so T12G builds no access
grant. Wherever the design or this spec said a staff member reaches a tenant's data "under a
grant" or "behind a grant", read "through a support sign-in" (`support.start`, staff permission
`support.signin`): the tenant host records it in `tenant.staff_access` and the audit log before
the session exists and emails the tenant's admins (T01A), with T12G's staff lock and redeem
re-check.

## Why this track stays

The owner dropped the customer's permission, not the record of access. Today the internet-facing
staff API holds `erp_admin`, which can read and change every table of every tenant database
directly; a bug, an injected query or a stolen staff session there reaches all customers' data at
once, and a direct read leaves no row in the tenant's audit log unless each handler remembers to
write one (T12G's Q12.119 makes that a tested rule, but only a rule of code). This track makes it
a rule of the database: after it, staff touch tenant data only through a support sign-in (logged
by the tenant host and emailed) or through a background tick under `erp_ops` whose operations
write their own tenant change (the export notice of Q12.96), and the staff API's own role gets
`42501` on every tenant table. That is the least privilege SOC 2 asks of the operator, and it is
what makes "every staff access is recorded" hold even when the staff API is compromised. The
isolation, revoke and review requirements are therefore kept unchanged.

## Where the track starts

Merged before it: T11E and T11F (`docs/design/part-11.md`; and with them T11A to T11D, T02A,
T03, T04) and T12G (the staff lock of `support.start`, the redeem re-check, staff touches logged
in the tenant's audit log through `staffTenantDb`, tenants read their own audit log; no grants).
The planner first makes an inventory, from the code, of every place where staff code opens a tenant database: every
`getTenantDb(…)`, `snapshotTenantDb`, `maintainDatedParts`, `datedPartsStatus`,
`purgeTenantBatch`, `purgeTenantData`, the isolation probe, and every connection with the admin
role to a tenant URL, in `packages/server-admin`, `apps/admin` and `packages/db/src`. Each is
either a tick or worker path (moves to `'ops'`) or a request handler (moves to a tick, to
`platform.tenant_config_state`, or behind a support sign-in, design 2.30). The inventory is the step
report of T12HS01.

## Requirements

- **Q12.89 A fourth login role.** `erp_ops` in `tools/db/lib.mjs` (local password
  `erp_ops_local`), created by `pnpm db:setup` with the flags of the other app roles; `DbRole`
  gains `'ops'`; `getTenantDb(id, 'ops')`, `platformApi('ops')`; URLs
  `OPS_PLATFORM_DATABASE_URL`, `OPS_TENANT_DATABASE_URL[_<ID>]` (`packages/db/src/env.ts`,
  `testing.ts`, `.env.example`, `.env.test`); `assertSafeDbRole('ops')` (not superuser, no
  `BYPASSRLS`, owns nothing, no privilege on `staff`, `auth` or `platform` tables).
- **Q12.90 Data.** `platform/1202_ops.sql`, `tenant/1230_ops_reach.sql` exactly as design 3.1 and
  3.2, run in every tenant database (`pnpm test:split` included); `pnpm db:migrate` twice;
  migration check. A test proves that after `1230` `erp_ops` holds in each tenant database every
  privilege `erp_admin` holds there (tables, sequences, functions, schemas, default privileges),
  and nothing else.
- **Q12.91 Every tick and worker path uses the role.** Each tick and worker path of the inventory
  passes `'ops'` for tenant databases and keeps `'admin'` for platform tables; the branch read of
  T11F's exports uses the `erp_ops` credential; T11F's, T11E's, T11A's, T11B's and T11D's own
  tests pass with the paths running as `erp_ops`.
- **Q12.92 Only the ticks name the role.** Check `ops-role` (`tools/checks/ops-role.mjs`, entry in
  `tools/checks/index.json`, fixtures for `pnpm check:selftest`): the role name `'ops'` in a
  database call, `setDbRole('ops')` and the `OPS_*_DATABASE_URL` names appear only in the tick
  modules of the inventory (`packages/server-admin/src/lifecycle/`, `fleet/`, `rollouts/` as part 11
  names them), `apps/admin/server/worker.ts`, the admin cron route, `packages/db/src/`, tools of
  `tools/db/`, and tests.
- **Q12.93 Request handlers reach no tenant database.** One-off upgrades (`upgrades.plan`,
  `apply`, `rollback`) run through T11E's rollout tick and return the rollout id (design 2.30);
  `upgrades.candidates`, template usage and `tenants.get` read `platform.tenant_config_state`
  (unless T11E keeps an equivalent table, which is then used); every other request-path use of
  the inventory moves likewise. `packages/server-admin/test/reach/no-tenant-db.test.ts` calls every
  staff procedure with `erp_admin`'s tenant privileges already revoked and finds none failing for
  that reason. T12G's `tenant-access/logged.test.ts` (Q12.119) then finds no request-path call
  site left; its helper and exempt list go with the last one.
- **Q12.94 The configuration state on the platform.** `platform.tenant_config_state` filled by the
  job `config.state.report` (subscribed to `config.published`, as `erp_client`, through
  `platform_api.tenant_config_report`), by the rollout tick after each upgrade or rollback, and
  once by online step `packages/db/online/1200_tenant_config_state.ts` (resumable; a second run
  changes nothing). Skipped, with a line in the report, when T11E already keeps such a table.
- **Q12.95 What moves behind a support sign-in (re-scoped, owner 9 December 2026: no grants).**
  The staff procedures `tenantConfig.*` and `audit.list` are removed from `adminContract` and
  their handlers deleted; staff change a tenant's configuration in the client builder and read its
  audit log through the tenant's `audit.list` (T12G) after a support sign-in as a member who holds
  the rights (`manageMembers` for the audit log). The admin app's existing tenant "Configuration"
  and "Audit" tabs become a link to the tenant's existing Members tab, where the support sign-in
  is (no new screen); T11F's archive downloads stay.
  `coverage.test.ts`, `no-record-data.test.ts` and the e2e specs of the admin app follow.
- **Q12.96 Tenants are told of a staff export.** At the end of a T11F `export` operation the
  lifecycle tick writes, as `erp_ops`, one tenant change (staff actor, action `tenant.exported`,
  event `tenant.exported`); handler `on.tenant.exported` emails the tenant's admins
  (`tenantAdmins`).
- **Q12.97 The revoke.** `tenant/1231_admin_revoke.sql` (design 3.2); `erp_admin` gets `42501` for
  every table, function and schema of `tenant`, `tenant_fn` and `lifecycle` in every tenant
  database, also for a table created by a later migration; `assertSafeDbRole('admin')` rejects
  with `tenant-privilege` when the role holds any such privilege, and the staff API refuses to
  start then. KS6: 0 tenant-database privileges held by `erp_admin`.
- **Q12.98 Staff screens.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: The waiting states of the one-off upgrade screens (a link to the
  rollout), the Operations warning while `OPS_*` URLs are set on the admin
  web project (design 2.29); catalog text; `e2e/admin/reach.spec.ts`.
- **Q12.99 Isolation.** The cases of design 5.2 for T12H in both tenant databases under
  `pnpm test:split`; the job and the handler covered by K1.
- **Q12.100 Frozen clauses.** Each clause of design section 6 marked T12H changed in the step
  named below, with its record line and review.
- **Q12.101 Release order.** Old code with the new database: `1230` only adds; `1231` runs in the
  release whose code no longer needs the reach (K4 measured across both).
- **Q12.102 Documents.** Added lines: `docs/ARCHITECTURE.md` sections 3 and 13 (four roles, who uses
  which), `docs/RUNBOOK.md` (creating `erp_ops` on a hosted database, where its URLs go),
  `docs/HOWTO.md` ("Add a migration": narrower tables and owner functions grant `erp_ops`, never
  `erp_admin`), `docs/THREAT_MODEL.md` (the staff API's reach), `docs/HUMAN_TODO.md` (the line of
  design 8), lines in `docs/plan/DATA_MODEL.md` and `docs/plan/ARCHITECTURE.md` saying the reach is
  gone.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; the cases of Q12.99; KS6: 0 tenant-database privileges held by `erp_admin` | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 (a migration that grants, one that revokes, an online step) | `pnpm kpi:k4 --gate` |
| K7 staff screens | not worse | `pnpm kpi:k7` |
| KA browser suite | 100 % pass, admin specs included | `pnpm test:e2e` |
| KC check self-test | the `ops-role` fixtures fail as written | `pnpm check:selftest` |

## What changes for people using the app

Tenants: an email when staff export their workspace. Staff: one-off upgrades wait for the rollout
tick; a tenant's configuration and audit log are reached through a support sign-in, which the
tenant sees in its log. A compromised staff API can no longer read any tenant's business data.

## Frozen clauses changed

Design section 6, rows T12H: tenancy.md §1 (the fourth role), §1.7, §2.5, §4.1, §4.3;
configuration.md §7.1, §9.3, §10.7 (as T11E left them); `apply-upgrade.test.ts`,
`templates.test.ts`; `rls-catalog.test.ts`, `client-role.test.ts` and `write-path.test.ts` only
where they pin `erp_admin`'s tenant privileges.

## Out of scope

The split between control plane and regions (S7); new lifecycle operations (T12I adds `redact`
and `audit_verify`); changing what part 11's ticks do.

## Decisions taken by default

- One more role for the ticks rather than narrow functions for the staff API (design 2.29).
- The privileges of `erp_ops` are copied from `erp_admin` by reading the catalog, so whatever part
  11 added moves without a list kept by hand.
- Tenant configuration and audit reading by staff move behind a support sign-in (2.30; no grants,
  owner 9 December 2026).
- While no worker host exists, the ops URLs sit on the admin project too, with a warning.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T12HS09 (part) | Admin: waiting states of the one-off upgrade screens (a link to the rollout), the Operations warning while `OPS_*` URLs are set on the admin web project (design 2.29); `e2e/admin/reach.spec.ts`. (The two links of Q12.95 stay in T12H, because removing `tenantConfig.*` and `audit.list` would otherwise break the existing tabs.) | rollouts procedures of T11E, admin health of the deployment settings |

## Step outline

"Fable": independent review of a change to isolation or permissions (`fable`, `high`). No step is
built by Fable. The revoke (S10) comes after every path has moved.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T12HS01 | The role and the inventory | build | `erp_ops` in setup, `DbRole`, env, testing helpers, `assertSafeDbRole('ops')`; tenancy §1 and §4.1 with record lines; `packages/db/test/ops-role.test.ts` (flags); the inventory in the step report. Proven by `pnpm db:setup`, `pnpm test packages/db`, `pnpm test:contract` | opus, high | Fable | Q12.89 |
| T12HS02 | Grants to the role | build | `platform/1202_ops.sql` (without the table), `tenant/1230_ops_reach.sql`; the privilege comparison test. Proven by `pnpm db:migrate` (twice), `pnpm test packages/db`, `pnpm kpi:k4 --gate` | opus, high | Fable | Q12.90 |
| T12HS03 | Ticks and the worker use the role | build | Every tick and worker path of the inventory on `'ops'`; part 11's tests green as `erp_ops`. Proven by `pnpm test packages/server-admin packages/db`, `pnpm test:split` | opus, high | Fable | Q12.91 |
| T12HS04 | The `ops-role` check | build | `tools/checks/ops-role.mjs`, fixtures, entry. Proven by `pnpm check`, `pnpm check:selftest` | sonnet, high | opus | Q12.92 |
| T12HS05 | Configuration state | build | `tenant_config_state` and `tenant_config_report` in `1202`, the job, online step `1200`, the readers; tests. Proven by `pnpm db:online`, `pnpm test packages/server-admin packages/server/test/online` | opus, medium | opus | Q12.94 |
| T12HS06 | One-off upgrades through the rollout tick | build | `upgrades.*` handlers create rollouts; configuration.md §7.1, §9.3, §10.7 and the two server-admin contract tests with record lines; tests. Proven by `pnpm test packages/server-admin`, `pnpm test:contract` | opus, high | Fable | Q12.93 |
| T12HS07 | Behind a support sign-in | build | `tenantConfig.*` and `audit.list` removed; the tabs become links to the Members tab's support sign-in; coverage and no-record-data tests; `reach/no-tenant-db.test.ts`. Proven by `pnpm test packages/server-admin` | sonnet, high | Fable | Q12.93, Q12.95 |
| T12HS08 | Export notice | build | The tenant change at the end of an export, the handler and its email; tests. Proven by `pnpm test packages/server-admin/test/lifecycle packages/server/test` | sonnet, high | opus | Q12.96 |
| T12HS09 | Isolation cases | build | The K1 cases that do not need the revoke. Proven by `pnpm kpi:k1 --gate` | sonnet, high | opus | Q12.99 |
| T12HS10 | The revoke | build | `tenant/1231_admin_revoke.sql`; `tenant-privilege` in `assertSafeDbRole`; tenancy §1.7, §2.5, §4.3 and any frozen test pinning `erp_admin`'s tenant privileges, with record lines; KS6 cases. Proven by `pnpm db:migrate`, `pnpm test`, `pnpm test:split`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | Fable | Q12.97, Q12.99, Q12.101 |
| T12HS11 | Harden and integrate | integrate | The cases of design 5.2 and 5.4 for T12H; an export, a deletion, a rollout and a one-off upgrade end to end through the worker and through the drain route; repairs of what the reviews left open. Proven by `pnpm verify`, `pnpm test:e2e`, `node tools/checks/frozen.mjs --reviewed` | opus, high | Fable | all |
| T12HS12 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; K7 read; suites registered; `--floor --raise` | sonnet, medium | none | all |
| T12HS13 | Documents | docs | The added lines of Q12.102 | sonnet, medium | sonnet | Q12.102 |

Order: S01, S02, S03; S04 after S03; S05 after S02; S06 after S03 and S05; S07 after S05 and S06;
S08 after S03; S09 after S06 and S07; S10 after S03 to S09; then S11 to S13.
