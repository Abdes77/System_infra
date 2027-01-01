# Spec of track TS7E: the split between the control plane and the regions

Part 31 of `docs/plan/BUILD_ORDER.md` (groups that wait for a trigger), work group S7, North
American part, of `docs/plan/ROADMAP.md`. The design is `docs/design/part-31.md`, sections 2.22
to 2.30, 3.4, 3.5, 4.5, 5.5, 6.3. Step ids `TS7ES01` to `TS7ES13`. Migrations: platform `3120`,
`3122` to `3124`, tenant `3121` and `3125`; no online step. Branch `claude/final-build-ts7e`.

Words: *control plane*, *regional deployment*, *home database*, *envelope* as in the design; a
*copy* is a row of schema `region` in a home database; a *mark* is a row of
`platform.region_marks`, folded into `platform.region_pending` when it is claimed [C20].

**Corrected by the plan, 24 December 2026, and again on 31 December against main 2efc83bb8f (C42 to C46).** Where the merged code (main with TS7B and TS7D) differs
from this text, the text below carries a mark `[C<n>]` and the section "Corrections" says what holds.
`autobuild/plan.json` and `autobuild/steps/` are the outline that is built.

## Where the track starts

Needs TS7B (regions as data, `appRegion()`, `isRegionalDeployment()`, the guard and
`withCrossRegion`, `sweepLocalTenants`, the local target `regions`, the router, the Playwright
project `regions`) and TS7D (`@erp/regions`: envelopes, Ed25519 keys, `verifyEnvelope`,
`sendEnvelope`). Through TS7B it also has TS6A, T01A and TS7A, but not TS6B [C15]. The planner compares every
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

- **Q31.60 Marks [C1, C3, C4, C20].** Platform `3120_region_sync.sql`: the three tables of design 3.4,
  `platform.region_mark`, and the marking triggers of design 2.23 on every listed table, named
  `region_mark_<table>`. EU tenants are never marked. `packages/db/test/regions/triggers.test.ts`
  fails when a `platform.<table>` named in `tenant_runtime`, `billing_stage` or `resolve_host` has
  no marking trigger; `marks.test.ts` checks each source and kind of the table of 2.23 (a region
  change marks `removed` for the old region).
- **Q31.61 Platform functions [C3, C5 to C8, C10, C20 to C23].** Platform `3122_region_sync_functions.sql`: the nine functions of design 3.4 (both application roles,
  never overloaded), `platform-api.ts` methods, tenancy §3 rows with a record line;
  `packages/db/test/regions/platform-functions.test.ts`: the lease and `skip locked`, `done` keeps
  a row marked again meanwhile, back-off, snapshot bodies of every kind and their parts (2,000 per
  part), `tokenHash` equal to the SHA-256 of the token and no token in any body, usage and
  extension only for the named region's tenants, `region_inbound_accept` monotonic.
- **Q31.62 Region store [C2, C4, C5, C8, C11, C22 to C24].** Tenant `3121_region_store.sql` exactly as design 3.5: schema, tables,
  protection, functions with `app.tenant_id` set before a protected table is touched;
  `client-role.extras.json` lists the schema and functions; tenancy §1.4 appended with a record
  line. `packages/db/test/regions/store.test.ts`: every function, `apply` for every kind with
  versions in both orders and with parts, the deletion of older rows after the last part keeping
  sessions created after the snapshot, `duplicate` for a seen id; `42501` for both application
  roles on every table of `region`.
- **Q31.63 Sender [C9, C12, C13, C21, C22].** `regionSyncSweep` in the cron's `jobs` list only where `appRegion()` is the
  control plane's: claim, snapshot, sign (`CONTROL_PLANE_SIGNING_KEY`), post to
  `REGION_ENDPOINTS[region]`, `done` or `failed` (log `region.delivery_failed`), budget 15 s;
  hourly reconciliation with cursor `regions.reconcile`; heartbeat `REGION_SYNC_HEARTBEAT_URL`
  only when nothing pending is older than 5 minutes; `regionSyncNow(tenantId, kinds)` (at most
  10 s) used by provisioning and by the staff console's suspend, close and member removal. Tests:
  a failing region is retried with back-off and delivered when it answers; a change during a
  delivery is delivered again.
- **Q31.64 Receiver [C14, C24].** `POST /api/internal/region/apply` (stage `open`, regional deployments only;
  `404` elsewhere): `verifyEnvelope` with `CONTROL_PLANE_PUBLIC_KEYS` and `expectTo =
  appRegion()`, one call of `region.apply`; `401` with the code for a refused envelope (log
  `region.message_refused`); body at most 1 MiB. Inbox rows older than 7 days removed by the
  regional cron.
- **Q31.65 Provisioning in the region [C10, C15, C30].** `provisionTenantDatabase(tenantId, setup)` extracted
  from `provision.ts` (repeat-safe); for a regional tenant `provision` sends `tenant` with
  `setup` and `members` through `regionSyncNow`, and the region runs it before it answers;
  `signup.status` is `provisioned` only after that answer. `withCrossRegion` and its exception are
  removed; the source test now fails on any use. tenancy §4.1's appended sentence of TS7B is
  superseded by a record line saying the exception is gone.
- **Q31.66 Request path in a regional deployment [C1, C2, C5, C6, C11, C16, C25, C26, C29].** `region-store.ts`; `resolveTenant` through
  `region.resolve_host`; tenant state from the copy; database id through `region.tenant_database`
  (`setTenantDatabaseSource`); template versions through `region.template_get`/`template_put`;
  usage through `region.usage_add`; all of it only when `REGION_READS=copies` (default
  `platform`, design 2.27). tenancy §4.1 and §4.2 appended with record lines. KRG6:
  `packages/server/test/regions/no-platform-reads.test.ts` counts statements on the platform pool
  during records list, get, create, update, `me.get`, `config.get`, `branding.get` of a signed-in
  member in the North American process: 0. Procedures that manage control-plane objects answer
  `SERVICE_UNAVAILABLE` when the platform database is unreachable.
- **Q31.67 Sessions in the region [C3, C4, C11, C17, C28].** The cookie check of design 2.28 (the library's helper, or the
  same algorithm proven against a cookie the library set), `region.session_check`, `401`/`403` as
  today, the touch after a day (never for a support session; a support session ends at its hour);
  copies written by `databaseHooks.session.create.after`, deleted after sign-out, members written
  on invitation accepted and member removed in the region. tenancy §6.4 added with a record line.
  The frozen session tests pass unchanged in an EU deployment; `packages/server/test/regions/
  session.test.ts` runs the same cases (tenant rule, hand-off, sign-out, support session) in a
  North American deployment.
- **Q31.68 Back to the control plane [C7, C8, C23, C24].** The regional cron's hourly push (`push.ts`): usage changed
  since the cursor and the touches, signed with `REGION_SIGNING_KEY`, to
  `CONTROL_PLANE_URL/api/internal/region/usage`; the EU route verifies with
  `REGION_PUBLIC_KEYS[from]`, refuses an older `issuedAt` (`region_inbound_accept`) and any call on
  a regional deployment, applies usage and extensions; a repeated push changes no total.
- **Q31.69 Loops in a regional deployment [C5, C12, C27, C29].** `sweepLocalTenants` reads `region.sweep_tenants`;
  the regional cron runs `region.sessions_expire()`, `region.inbox_clean()` and the push; a test
  runs the North American cron with the platform database cut and sees the outbox of its tenants
  delivered.
- **Q31.70 Measures [C18, C29, C31, C32].** `pnpm kpi:regions [--gate] [--log] [--quick]` (design 9) with
  `tools/regions/tcp-gate.mjs`: KRG4, KRG5, KRG7; `pnpm region:status`;
  `e2e/regions/control-plane-down.spec.ts`: a signed-in member of a North American tenant opens a
  list, saves a record and sees it after the platform database was cut for that process.
- **Q31.71 Isolation [C13, C19].** The eleven cases of design 5.5 (`regions: …`); K1 0 leaks with the new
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
| KRG2, KRG3 | still pass | `pnpm test packages/server/test/isolation/regions.test.ts`, `ERP_SLOW_TESTS=1 pnpm test tools/dev/test/regions-signup.slow.test.ts` [C18] |
| KRG10 5,000 regional tenants [added, C9] | a full round of deliveries within 60 minutes with answers after 100 ms | `sender-scale.test.ts`, `pnpm kpi:regions --gate` |
| KRG11 cost for the EU [added, C9] | no statement more per ordinary request; at most 1 ms more per session insert | `pnpm kpi:regions --gate` |
| K1 isolation | 0 leaks; every tenant table and procedure covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 (six migrations) | `pnpm kpi:k4 --gate` |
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
| `docs/contracts/tenancy.md` | §3: the functions of design 3.4 and of C7, C10, C20 to C23 | TS7ES02a, TS7ES02b, TS7ES02c |
| `docs/contracts/tenancy.md` | §1.7: what the staff role may not do with the marks (one sentence) | TS7ES02a |
| `docs/contracts/tenancy.md` | §1.4: schema `region` | TS7ES03a |
| `docs/contracts/tenancy.md` | §4.1: the exception of TS7B is gone | TS7ES06b |
| `docs/contracts/tenancy.md` | §4.1 and §4.2: the regional copy | TS7ES07a |
| `docs/contracts/tenancy.md` | §6.10 added (§6.4 to §6.9 are taken): sessions checked against the regional copy | TS7ES08a |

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

**Replaced by `autobuild/plan.json`** (31 steps: 02, 03 and 08 are split in a, b and c, 07 in a to d, 06 and 10 in a and b; TS7ESVB to TS7ESVH each prove a batch).
Tier and effort are suggestions. "Review" is the step's independent review by an agent that did
not see the work. No step builds on Fable. A full `pnpm verify` runs after
every third step (batches B to H, steps/ORCHESTRATOR_NOTES.md; GitHub's run may take its place), at the
acceptance and at the closing; in between a step runs its own tests, those of the code it changes, all of
isolation and the contract folders, for the packages it touches and their users are above 90 % of all tests
(orders 1214, 1263).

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

## Corrections (plan, 24 December 2026)

The requirement stays in every case; only the way or the name changes. C20 to C41 come from the security
reading of the design and from the three critics (`autobuild/PLAN_REVIEW.md`).

- **C1. What the state is read from.** `billing_stage` only calls `billing_state` (migration 0641), which
  also reads `platform.billing_policy`, `platform.trial_offers` and `auth.subscription`; seats come from
  `auth_subscription_seats`. The triggers and the test that finds missing ones follow these functions
  and include `auth` tables.
- **C2. Time changes the state and marks nothing.** A grace period or a trial ends without a write. The
  copy carries the whole row of `billing_state` and the moment of the lock, and the region works out the
  state of the moment from the dates.
- **C3. A session has more fields** than the body of design 2.24: host, methods, sign-in time,
  stay-signed-in, idle limit, total limit, pending, and whether the person has an authenticator. All are
  copied, and a change of them marks. Extending follows the code's `touchDue`, not "older than a day".
- **C4. Late messages.** A row that is deleted could be brought back by an older delivery that arrives
  after. Ended sessions and removed members keep their row, marked, for a day; an ended session never
  comes back.
- **C4a. Parts of one snapshot.** Each call would carry its own version, and paging by number would leave
  a row out when another one is deleted between two parts. Parts follow the ids (1,000 each, so a body
  with C3's fields stays under 1 MiB) and carry the version of the first one.
- **C5. Database addresses.** The code keeps opened credentials 5 minutes and the list of databases 60
  seconds, and reads both from the platform. As designed, KRG5 (10 minutes) would fail. The region
  therefore gets a copy of its own databases with the client credential still sealed (kind `databases`),
  and the home database is opened by its address in the environment (`TENANT_DATABASE_URL_<ID>`).
- **C6. More platform reads on ordinary requests** than the design lists: quota (`usage_now`), seats,
  design pack, setting presets, exchange rates, playbooks, and the first-open event of `me.get`. About
  100 places call `platformApi()`, so the source is chosen inside it, once, and not at each place.
  `setTenantDatabaseSource` is not needed.
- **C7. Usage with `set` would lose** what the control plane counted earlier the same day. The platform
  keeps the region's last value and adds the difference; repeating changes nothing, and a smaller value takes
  nothing back. After a restore of either side the next `tenant` body puts the region's totals right; where it cannot
  be told, what was reported wins: never billed twice. Seats, records and storage are counts, not sums: the last one
  taken wins, wherever it was taken.
- **C8. Touches are pushed every minute**, not hourly: a policy may end an idle session after 15 minutes,
  and the platform's row would run out under a person who is working. Usage stays hourly. An extension
  that came from a region marks nothing back.
- **C9. Scale and cost** (COORDINATION section 15). 5,000 regional tenants need 15,000 deliveries an hour;
  50 rows a run are too few. The sender claims again until its time is up, 8 deliveries at a time, new
  changes before the hourly round. KRG10 and KRG11 are added.
- **C10. Provisioning.** The organization and member hooks write audit rows into the tenant's database,
  and `provisionState` reads it: both move to the region. `platform.region_setups` keeps a setup until the
  region has answered, so an interrupted one is finished by the next delivery. The setup is announced in the
  transaction that makes the tenant (`provision_tenant`, 3123): until it is done the region gives no address out, and
  the cron takes up a run that stopped before the setup was put.
- **C11. One way to write copies.** `session_put`, `member_put` and `member_delete` are replaced by
  `region.apply` with a body of one row, read back from the platform. A local write and a delivery then
  carry versions of one clock. `session_delete` becomes `session_end`.
- **C12. The cron's `jobs` run per tenant.** Sending, pushing and cleaning are work of the deployment: they
  run beside the drain, inside the same 20 seconds, for at most 10.
- **C13. No staff procedure suspends a tenant or removes a member** today. `tenants.close` and the
  deletion of a tenant deliver at once; everything else arrives within the minute.
- **C14. `verifyEnvelope` takes `expectFrom`** (TS7D): both routes pass it, so one region cannot give
  orders to another or report for it.
- **C15. TS6B is not merged** and nothing here needs it. Its file `autobuild/specs/TS7B-JOIN.md` names
  `withCrossRegion`; TS7ES06b adds the line that it is gone. North America stays closed on hosted databases.
- **C16. Switching off without a deployment.** `REGION_READS` alone needs one. A stored switch, for one
  tenant or for all, works within 30 seconds (`pnpm region:switch`).
- **C17. KRG6 is measured in TS7ES08c**, after the sessions, because a signed-in request cannot be free of
  platform reads before them.
- **C18. There is no Playwright project `regions`** and no `e2e/regions`: TS7B proved its signup over HTTP.
  The one browser test gets a configuration of its own (`pnpm test:e2e:regions`), so the browser suite
  does not grow. `tools/regions/tcp-gate.mjs` is needed: the two proxies in the code speak HTTP only.
  No acceptance suite is added: the new tests lie in folders of `regions-guard`; `kpi:regions` runs in the
  gates and once in full in TS7ES12. A suite that does not fit under the caps at 1.5 times its slowest recorded
  run stands outside the core list, with its own command and reading, said openly; never an isolation suite
  while another fits.
- **C19. Restore manifest.** `TENANT_TABLES` holds schema `tenant` only. The new tables of `platform` and
  `region` that name a tenant are classified in `RESTORE_OUTSIDE` (packages/server-admin/src/restore/outside.ts).
- **C20. Marks are only inserted.** An upsert holds its row until the transaction ends, so two of them could
  wait for each other and one sign-in would fail. Triggers insert into `platform.region_marks`; the claim
  folds them into `region_pending`. `region_mark` takes the region as a third argument, because after a
  delete or a move the tenant no longer names it; the trigger functions run with their owner's rights, since
  staff code writes these tables directly. `platform.plan_features` is marked too. An update marks only when a
  column a region gets has changed: every signup with an offer counts up a number in `platform.trial_offers`.
- **C21. Order and alarm.** Fresh changes go before the hourly round, removals before the rest, rows of a
  region that fails last. The age of a waiting change counts from the first mark, not the newest, or a busy
  tenant would keep the alarm quiet while nothing is delivered.
- **C22. Nothing is settled that was not sent.** `done` deletes exactly the revocations in the body; what is
  over 2,000 or was committed late stays. A session or member that ended before its copy arrived leaves its
  mark in the region. Rows are compared by version, never by a time from a body. A time that is compared
  exactly (`marked_at`, a touch) travels as text, because a `Date` loses its microseconds. `removed` for a
  tenant the region still serves, or serves again, is not sent and ends no session.
- **C23. Usage from two sides.** The body carries day rows with what the region reported of each, and
  the region counts by the rule of `usage_now`: its own row replaces a `set` metric and is added to the
  others. A report is one function, `region_report`, in one transaction under a lock per region, so an
  older one never overwrites a newer one.
- **C24. What is refused.** `region.apply` refuses a version far ahead of its clock, else a forged copy
  could never be overwritten. Both routes refuse a kind that is not theirs. `REGION_PUBLIC_KEYS` is written
  per region (`na=<kid>:<key>,<kid>:<key>;ap=…`), and a key speaks for one region only. A key pair belongs
  to one environment. No function of schema `region` leaves another tenant set. The databases' entries hold the
  client's sealed credentials, so only a client login may read them (tenancy §1.7): they travel with the
  client's cron, never with the staff project.
- **C25. No switch written means the platform.** `REGION_READS=copies` works only after `pnpm region:switch`
  saw every tenant copied; one function decides it for a tenant (`tenantReadsCopies`). A tenant without a copy is unknown, never one without features. In copies mode
  the tenant's state is kept 5 seconds instead of 30.
- **C26. Shared data** (templates, presets, design pack, rates, playbooks) is kept in the region and read
  again by the cron, templates once a day.
- **C27. Copies have no limit of age**, by choice: working while the EU is away is the purpose. The control is
  an alarm on each side; what it means for a revoked right is written in `docs/THREAT_MODEL.md`.
- **C28. A sign-in fails for want of a copy only where copies are read.** Otherwise setting the home database
  would lock everybody out until the first round is through.
- **C29. "Away" is also silence.** Lost packets leave connections open. In copies mode a platform connection
  has 3 seconds and a statement 5, and the tests and KRG5 run with refused and with silent connections. A read that gets no answer
  is "not available"; a write that was sent and got none is unknown, and nobody is told to try it again.
- **C30. Provisioning waits at most 15 seconds** for the region, less when the hosting calls took long (25 in
  all): the function it runs in ends after 30. A region that is late is no error to the payment webhook,
  which keeps the subscription, nor to `tenants.create`. A region without its variables is not offered.
- **C31. KRG10 and KRG11 can fail.** KRG10 counts the deliveries of one pass, with fresh changes beside it;
  KRG11 compares with numbers taken before the first migration (`eu-statements.test.ts`).
- **C32. The check of the browser tests grows** by `regions/**` and by the demand that the new configuration
  exists and runs that folder.
- **C33. An ended session is ended in the whole region at once**, also on the sign-in library's own routes and
  after a switch back to the platform, although the platform's row stands until the push
  (`region.session_ended`). Sign-out with the platform away succeeds only where a copy was ended;
  the router answers it, since the library's rate limiter fails first. No other route goes on uncounted.
- **C34. Nobody honest is signed out** by a set that crosses a report (a pushed touch still counts for 10
  minutes), by a server's clock (the store's touch follows `signin_session_touch` on the database's clock), or
  by an outage of the home database (`503`, not `401`).
- **C35. A report's session is found by its id and its tenant.** Otherwise a region's key could extend or end the
  session of any tenant.
- **C36. The cookie is read by the library itself**, through a server-only endpoint; the helper it exports
  checks other names and another order.
- **C37. A region that hangs is left out for the rest of a pass**, after two sends without an answer (3 seconds
  each), and the passes run beside the cron's other work. Both open routes have a limit of size and of calls:
  6,000 a minute for orders, 600 for reports.
- **C38. Copies need the home database's address in the environment.** With the address from the registry only,
  the registry would wait for itself; reads then stay on the platform. A home database that the platform's own list
  for the region does not hold gets nothing written.
- **C39. Repairs of 3120 in 3122.** A tenant that moves takes its waiting setup along; what a region reported is
  kept per region; a region in use keeps its serving region. A fold always moves `marked_at` on, because a
  mark carries the time of its insert and may be committed after a newer one. The report locks the
  rows of its tenants first, as main's `lockTenant` and `deleteTenant` do since 8a8fd3a7b, then, without
  waiting, the sessions and usage rows it changes: where it crosses a sign-out, a policy or a deletion, the report
  gives way and is sent again. The claims of the queue go one after another (one advisory lock).
- **C40. Worker and sleep (main's track TS6C).** The cursors of the job lanes belong to the region, by their name too
  since main's join (`regionCursor`). A database on
  copies never sleeps, because its activity is unknown there. The dispatch credential is not copied: without the
  platform a regional queue runs on the dispatch URL of its environment.
- **C41. What a copy may not decide.** Whether a tenant has a subscription (checkout, change of plan) and whether a host
  is one of ours in any region (webhooks, connectors, email channels) is asked of the platform. No answer refuses.
- **C42. What main has added to `PlatformApi`.** Each function a regional process may call has its answer in the table of
  TS7ES07a: held as shared data (`personal_switch`, the public plans for the shell's locks), asked of the platform, or not
  available in a region. A test holds the list, so a later function has to be decided.
- **C43. Closed workspaces that still settle** (main's 4534). `tenant_settles` and `settling_tenants` are asked of the
  platform, since a copy does not know how far a deletion is. No answer: the schedules that settle are not claimed in that
  pass, so the daily look at payments and the closing of advertising money wait for the open workspaces of the region
  too; every other schedule goes on; a payment event is refused and comes again (TS7ES07d).
- **C44. A stop by staff in a region.** The stop of the personal layer is copied, pushed to each region at once when staff
  change it and renewed every minute, so the 10 seconds of docs/design/part-47.md hold while the region answers; the last
  value counts while the EU is away. The assistant's stop is asked of the platform; without an answer for 5 minutes the assistant stops.
- **C45. The payment webhook.** Main repaired TS7E-F5: an event counts as processed only when its work is done. TS7ES06b
  only has a waiting region taken as done and leaves the call time for the purchase check.
- **C46. Time limits main has by now** (the registry 35 s, a queue's credential 10 s, the role check 10 s, the stops 4 s)
  stay in the EU. In copies mode the shorter ones of C29 end the wait first.
- **Migrations**: platform 3120 (marks), 3122 (queue), 3123 (snapshot), 3124 (reports), tenant 3121 (tables and
  `apply`), 3125 (usage, push, shared data). A repair takes 3126 to 3129 in either folder.
- **Known limit, not repaired here**: the customer portal's host lookup, the counting of API key calls
  and of the public forms, the state of the tenants' payment accounts, the route tables of email and inbox, and the shelf of learned import profiles (`intake_profile_*`, finding
  TS7E-F6) still ask the platform; they stop while it is away. So do webhooks and connector calls (C41): a webhook
  waits without using up an attempt, a connector call is tried again. Moving a tenant between regions (TS7F) must first take the old region's last report, else up to an hour of
  usage is lost, and wait until its setup is done.
