# Spec of track TS7E: the split between the control plane and the regions

Part 31 of `docs/plan/BUILD_ORDER.md` (groups that wait for a trigger), work group S7, North
American part, of `docs/plan/ROADMAP.md`. The design is `docs/design/part-31.md`, sections 2.22
to 2.30, 3.4, 3.5, 4.5, 5.5, 6.3. Step ids `TS7ES01` to `TS7ES13`. Migrations: platform `3120` and
`3122`, tenant `3121`; no online step. Branch `claude/final-build-ts7e`.

Words: *control plane*, *regional deployment*, *home database*, *envelope* as in the design; a
*copy* is a row of schema `region` in a home database; a *mark* is a row of
`platform.region_pending`.

## Where the track starts

Needs TS7B (regions as data, `appRegion()`, `isRegionalDeployment()`, the guard and
`withCrossRegion`, `sweepLocalTenants`, the local target `regions`, the router, the Playwright
project `regions`) and TS7D (`@erp/regions`: envelopes, Ed25519 keys, `verifyEnvelope`,
`sendEnvelope`). Through TS7B it also has TS6A, TS6B, T01A and TS7A. The planner compares every
name here with the code as merged; where a detail differs, the code wins and the step report says
so.

The request path today (`docs/ARCHITECTURE.md` section 4): host through
`platform_api.resolve_host`; session and membership through the sign-in library on the platform
database (`packages/server/src/middleware/session.ts`); state through `tenant_runtime` and
`billing_stage`, cached 30 s (`tenant-state.ts`); database id through `tenant_runtime`, cached
60 s (`packages/db/src/tenant-db.ts`); template versions through `template_version`; usage
through `usage_add` (`middleware/usage.ts`, `UsageWriter`). Provisioning (`provision.ts`) writes
the tenant's first configuration through `withCrossRegion('provision')`.

## Requirements

- **Q31.60 Marks.** Platform `3120_region_sync.sql`: the three tables of design 3.4,
  `platform.region_mark`, and the marking triggers of design 2.23 on every listed table, named
  `region_mark_<table>`. EU tenants are never marked. `packages/db/test/regions/triggers.test.ts`
  fails when a `platform.<table>` named in `tenant_runtime`, `billing_stage` or `resolve_host` has
  no marking trigger; `marks.test.ts` checks each source and kind of the table of 2.23 (a region
  change marks `removed` for the old region).
- **Q31.61 Platform functions.** Platform `3122_region_sync_functions.sql`: the nine functions of design 3.4 (both application roles,
  never overloaded), `platform-api.ts` methods, tenancy §3 rows with a record line;
  `packages/db/test/regions/platform-functions.test.ts`: the lease and `skip locked`, `done` keeps
  a row marked again meanwhile, back-off, snapshot bodies of every kind and their parts (2,000 per
  part), `tokenHash` equal to the SHA-256 of the token and no token in any body, usage and
  extension only for the named region's tenants, `region_inbound_accept` monotonic.
- **Q31.62 Region store.** Tenant `3121_region_store.sql` exactly as design 3.5: schema, tables,
  protection, functions with `app.tenant_id` set before a protected table is touched;
  `client-role.extras.json` lists the schema and functions; tenancy §1.4 appended with a record
  line. `packages/db/test/regions/store.test.ts`: every function, `apply` for every kind with
  versions in both orders and with parts, the deletion of older rows after the last part keeping
  sessions created after the snapshot, `duplicate` for a seen id; `42501` for both application
  roles on every table of `region`.
- **Q31.63 Sender.** `regionSyncSweep` in the cron's `jobs` list only where `appRegion()` is the
  control plane's: claim, snapshot, sign (`CONTROL_PLANE_SIGNING_KEY`), post to
  `REGION_ENDPOINTS[region]`, `done` or `failed` (log `region.delivery_failed`), budget 15 s;
  hourly reconciliation with cursor `regions.reconcile`; heartbeat `REGION_SYNC_HEARTBEAT_URL`
  only when nothing pending is older than 5 minutes; `regionSyncNow(tenantId, kinds)` (at most
  10 s) used by provisioning and by the staff console's suspend, close and member removal. Tests:
  a failing region is retried with back-off and delivered when it answers; a change during a
  delivery is delivered again.
- **Q31.64 Receiver.** `POST /api/internal/region/apply` (stage `open`, regional deployments only;
  `404` elsewhere): `verifyEnvelope` with `CONTROL_PLANE_PUBLIC_KEYS` and `expectTo =
  appRegion()`, one call of `region.apply`; `401` with the code for a refused envelope (log
  `region.message_refused`); body at most 1 MiB. Inbox rows older than 7 days removed by the
  regional cron.
- **Q31.65 Provisioning in the region.** `provisionTenantDatabase(tenantId, setup)` extracted
  from `provision.ts` (repeat-safe); for a regional tenant `provision` sends `tenant` with
  `setup` and `members` through `regionSyncNow`, and the region runs it before it answers;
  `signup.status` is `provisioned` only after that answer. `withCrossRegion` and its exception are
  removed; the source test now fails on any use. tenancy §4.1's appended sentence of TS7B is
  superseded by a record line saying the exception is gone.
- **Q31.66 Request path in a regional deployment.** `region-store.ts`; `resolveTenant` through
  `region.resolve_host`; tenant state from the copy; database id through `region.tenant_database`
  (`setTenantDatabaseSource`); template versions through `region.template_get`/`template_put`;
  usage through `region.usage_add`; all of it only when `REGION_READS=copies` (default
  `platform`, design 2.27). tenancy §4.1 and §4.2 appended with record lines. KRG6:
  `packages/server/test/regions/no-platform-reads.test.ts` counts statements on the platform pool
  during records list, get, create, update, `me.get`, `config.get`, `branding.get` of a signed-in
  member in the North American process: 0. Procedures that manage control-plane objects answer
  `SERVICE_UNAVAILABLE` when the platform database is unreachable.
- **Q31.67 Sessions in the region.** The cookie check of design 2.28 (the library's helper, or the
  same algorithm proven against a cookie the library set), `region.session_check`, `401`/`403` as
  today, the touch after a day (never for a support session; a support session ends at its hour);
  copies written by `databaseHooks.session.create.after`, deleted after sign-out, members written
  on invitation accepted and member removed in the region. tenancy §6.4 added with a record line.
  The frozen session tests pass unchanged in an EU deployment; `packages/server/test/regions/
  session.test.ts` runs the same cases (tenant rule, hand-off, sign-out, support session) in a
  North American deployment.
- **Q31.68 Back to the control plane.** The regional cron's hourly push (`push.ts`): usage changed
  since the cursor and the touches, signed with `REGION_SIGNING_KEY`, to
  `CONTROL_PLANE_URL/api/internal/region/usage`; the EU route verifies with
  `REGION_PUBLIC_KEYS[from]`, refuses an older `issuedAt` (`region_inbound_accept`) and any call on
  a regional deployment, applies usage and extensions; a repeated push changes no total.
- **Q31.69 Loops in a regional deployment.** `sweepLocalTenants` reads `region.sweep_tenants`;
  the regional cron runs `region.sessions_expire()`, `region.inbox_clean()` and the push; a test
  runs the North American cron with the platform database cut and sees the outbox of its tenants
  delivered.
- **Q31.70 Measures.** `pnpm kpi:regions [--gate] [--log] [--quick]` (design 9) with
  `tools/regions/tcp-gate.mjs`: KRG4, KRG5, KRG7; `pnpm region:status`;
  `e2e/regions/control-plane-down.spec.ts`: a signed-in member of a North American tenant opens a
  list, saves a record and sees it after the platform database was cut for that process.
- **Q31.71 Isolation.** The eleven cases of design 5.5 (`regions: …`); K1 0 leaks with the new
  routes and tables covered; K2 100 %.
- **Q31.72 Documents.** Added lines only: `docs/ARCHITECTURE.md` (section 3, "Regional copies":
  the schema and functions; section 4: the regional request path; section 11: sessions checked in
  the region; section 12: usage pushed hourly; section 18: the variables of design 4.5),
  `docs/RUNBOOK.md` ("Deliveries to a region are late": `region:status`, the heartbeat, a manual
  `regionSyncNow`; "The EU is unreachable: what North American tenants can do"),
  `docs/HUMAN_TODO.md` (the TS7E lines of design section 8), `docs/THREAT_MODEL.md` (forged or
  replayed orders, the copy functions' residual risk of design 2.28).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KRG4 delivery | change to copy at most 65 s with the 60 s cron; delivery at most 5 s at p95 | `pnpm kpi:regions --gate` |
| KRG5 control plane down | 0 failed of at least 1,000 reads and saves of a signed-in member over 10 minutes | `pnpm kpi:regions --gate` |
| KRG6 platform reads on the request path | 0 | `pnpm test packages/server/test/regions/no-platform-reads.test.ts` |
| KRG7 removals reach the region | within 65 s; at once after a staff action | `pnpm kpi:regions --gate` |
| KRG2, KRG3 | still pass | `pnpm test packages/server/test/isolation/regions.test.ts`, `pnpm test:e2e --project regions` |
| K1 isolation | 0 leaks; every tenant table and procedure covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 (two migrations) | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse than at the start | `pnpm kpi:k3` … `pnpm kpi:k7` |

## What changes for people using the app

EU tenants: nothing. North American tenants: requests no longer wait for the EU; when the EU is
unreachable they keep reading and saving, while member management, billing and domain screens
wait for it; a change made by staff or billing reaches them within about a minute, at once for
staff actions. Nobody is signed out when this track is switched on: the first reconciliation
copies existing sessions before a regional deployment checks them: the request path reads the
copies only once `REGION_READS=copies` is set, which `docs/RUNBOOK.md` says to do after
`REGION_HOME_DATABASE` is set and `pnpm region:status` shows nothing pending (design 2.27).

## Frozen clauses changed

Each with a `- CONTRACT` line and the review report of its step; the wording is design 6.3.

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §3: the nine functions of design 3.4 | TS7ES02 |
| `docs/contracts/tenancy.md` | §1.4: schema `region` | TS7ES03 |
| `docs/contracts/tenancy.md` | §4.1: the exception of TS7B is gone | TS7ES06 |
| `docs/contracts/tenancy.md` | §4.1 and §4.2: the regional copy | TS7ES07 |
| `docs/contracts/tenancy.md` | §6.4 added: sessions checked against the regional copy | TS7ES08 |

Expected to pass unchanged: every test of `tools/contract-frozen.json` (they run in an EU
deployment).

## Out of scope

- Moving a tenant between regions, files across regions, export and deletion per region: TS7F.
- A regional executor of staff operations; regional copies of the members screen or billing.
- Push delivery faster than the every-minute cron (decision 004 accepts a minute).
- Sign-in itself in the region (identities stay in the control plane, decision 014).

## Decisions taken by default

- Copies in the region's home database, behind `SECURITY DEFINER` functions (design 2.22).
- Marks by triggers in the platform database; a test makes later tables add theirs (2.23).
- Snapshots with versions, not events; parts of 2,000 (2.24).
- Provisioning's tenant part runs in the region (2.26).
- Sessions checked in the region, written where they happen, refreshed by messages; one
  `AUTH_SECRET` (2.28).
- Usage and session touches pushed hourly with `set` semantics (2.29).

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TS7ES01 | Marks | build | Platform `3120`: tables, `region_mark`, triggers; `triggers.test.ts`, `marks.test.ts`. Proven by those tests, `pnpm db:migrate` twice, `pnpm kpi:k4 --gate` | opus, high | fable, high | Q31.60 |
| TS7ES02 | Platform functions | build | Platform `3122_region_sync_functions.sql`: the nine functions; `platform-api.ts`; `platform-functions.test.ts`; tenancy §3 with a record line. Proven by that test, `pnpm test:contract` | opus, high | fable, high | Q31.61 |
| TS7ES03 | Region store | build | Tenant `3121`; `region-store.ts`; `client-role.extras.json`; `store.test.ts`; tenancy §1.4 with a record line. Proven by that test, `pnpm test:contract` | opus, high | fable, high | Q31.62 |
| TS7ES04 | Sender, reconciliation, heartbeat | build | `regions/sync-sweep.ts`, `regionSyncNow`, the cron line, the staff console's calls; `packages/server/test/regions/sender.test.ts` (a local receiver). Proven by that test | opus, high | opus, high | Q31.63 |
| TS7ES05 | Receiver | build | `regions/apply-route.ts` in the route list; `apply-route.test.ts` (every refusal; inbox cleaning). Proven by that test | opus, high | fable, high | Q31.64 |
| TS7ES06 | Provisioning in the region | build | `provisionTenantDatabase`; the `setup` body; `signup.status` waits; `withCrossRegion` removed; tenancy §4.1 record line; `provision-region.test.ts`. Proven by that test and `pnpm test:e2e --project regions` | opus, high | opus, high | Q31.65 |
| TS7ES07 | Request path from the copies | build | Host, state, database id, templates, usage in a regional deployment; `SERVICE_UNAVAILABLE` for management procedures; `no-platform-reads.test.ts` (KRG6); tenancy §4.1, §4.2 with record lines. Proven by that test, `pnpm test:contract` | opus, high | fable, high | Q31.66 |
| TS7ES08 | Sessions in the region | build | `regions/session.ts`, `regions/copies.ts`, the library hook, sign-out and member writes; `session.test.ts`; tenancy §6.4 with a record line. Proven by that test, `pnpm test:contract packages/server/test/contract` | opus, high | fable, high | Q31.67 |
| TS7ES09 | Push to the control plane and regional loops | build | `regions/push.ts`, `regions/usage-route.ts`, the regional cron lines, `sweepLocalTenants` on `region.sweep_tenants`; `push.test.ts`, `regional-cron.test.ts`. Proven by those tests | opus, medium | opus, high | Q31.68, Q31.69 |
| TS7ES10 | Measures and the browser | build | `tools/kpi/regions.mjs`, `tools/regions/tcp-gate.mjs`, `pnpm region:status`, `e2e/regions/control-plane-down.spec.ts`. Proven by `pnpm kpi:regions --gate --quick`, `pnpm test:e2e --project regions` | opus, medium | opus, medium | Q31.70 |
| TS7ES11 | Isolation cases and harden | harden | The eleven cases of design 5.5; what the reviews of TS7ES01 to TS7ES08 left open; `docs/THREAT_MODEL.md` lines. The review reads the whole route of an order (sender to `region.apply`) and of a request in a regional deployment (cookie to copy). Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | fable, high | Q31.71 |
| TS7ES12 | Acceptance: run and record | accept | The commands of "A track is finished when" (`autobuild/CHAIN.md`) and the KPI table through `pnpm accept:run` with the suites this track adds (`regions-split`, `kpi:regions`), `pnpm kpi:regions --gate --log` | sonnet, medium | none | all |
| TS7ES13 | Documents | docs | The added lines of Q31.72 | sonnet, medium | sonnet, medium | Q31.72 |

Order: TS7ES01, TS7ES02, then TS7ES03 (independent of both), TS7ES04 (after TS7ES02), TS7ES05
(after TS7ES03), TS7ES06 (after TS7ES04 and TS7ES05), TS7ES07 (after TS7ES03), TS7ES08 (after
TS7ES07), TS7ES09 (after TS7ES05 and TS7ES07), TS7ES10 (after TS7ES06, TS7ES08, TS7ES09), then
TS7ES11, TS7ES12, TS7ES13. `docs/contracts/tenancy.md` is changed in TS7ES02, TS7ES03, TS7ES06,
TS7ES07 and TS7ES08, each with its own record line.

## From the independent review of TS7D (17 December 2026), MUST for this track

1. Bind the key to the sender: keep one public-key list per sender region (or have `@erp/regions`
   tie the header key id to the envelope's `from`), so region A's key can never verify a message
   claiming `from: "b"` (`packages/regions/src/sign.ts` 183–187, 201). Test it.
2. The seen-message table keys on (sender, id), not id alone, so one sender cannot get another
   sender's message refused as a replay (`packages/regions/src/seen.ts` 10–13). Record the id in
   the same transaction that applies the message.
3. `readLimited` refuses a `maxBytes` that is not a positive integer instead of reading the whole
   stream (`packages/regions/src/read.ts` 7–10).
