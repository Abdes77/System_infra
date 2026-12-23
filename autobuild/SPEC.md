# Spec of track TADO: the staff overview of advertising

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). Design:
`docs/design/part-41.md`, sections 4.7, 4.9, 5 (row and outline TADO), 8.2, 10.1, 12, and Q41.12 and
Q41.18 of section 1. Step ids: `TADOS01` to `TADOS19`. Migrations: `4180` to `4182` (block `4180`
to `4189`). Branch: `claude/final-build-tado`. Needs: TADM in `main`, and with it TADS and TADH.
The chain rules of this track are `autobuild/CHAIN.md` with the differences of
`autobuild/CHAIN_E.md`. A track session reads `CLAUDE.md`, this file and the design sections above.

The owner said on 21 December 2026: the automations are managed only from the admin platform; the
tenant sets a budget and nothing else. This track gives staff one place over all tenants: who is
advertising, what is healthy, what may still be spent, what changed, what ends; and the switches
for one platform or everything. It shows no screen (builder rule 16), calls no platform, spends
nothing and adds no code to the client app.

**What is marked "plan".** On 22 December 2026 no table of TADS or TADM is code yet. What this file
says about them comes from their specs and, for TADS, from the step briefs on
`claude/final-build-tads`, which win over its spec, and from what TADS agreed with the chain session
in the night of 22 December 2026, marked "agreed": in its briefs since `e9f32712`, but for two
points that are not written there yet (no reads before the pauses are out; a repeated stop wakes
again). TADH's tables are code on `claude/final-build-tadh`, not in `main`. TADOS01 checks every
name against merged code.

**Words**

- **Overview row**: our one summary of a tenant's advertising, in `platform.ads_overview`.
- **Pass**: a walk over all active tenants that renews the overview rows, a page at a time.
- **Tick**: one run of `runFleetTick`; the staff worker runs one every 30 seconds with 20 seconds
  of budget, the admin cron one a minute with at most 12.
- **Change index**: ids, codes and states of the tenants' changes, in `platform.ads_change_index`.
- **Wake**: to make a tenant's `advertising.watch` due now (a row of `platform.ads_due`).
- **Stop**: nothing raising is claimed and running campaigns are paused. **Seal**: nothing at all is
  sent to the platform, pauses neither.
- **Exposure**: what managed accounts may still spend at worst; `platform.ads_exposure`.

## Where the track starts

### What must be in `main`, and how TADOS01 checks it

TADOS01 runs a script (deleted after use) that looks for each name and prints what is missing.

| From | Names | State today |
| --- | --- | --- |
| TADH, 4100 and 4101 | `platform.ads_pace (platform, bucket, window_start, used)`, `ads_holds (platform, account, until, safety_until, streak)`, `ads_alarms (platform, tenant_id, day, code, count)`, `ads_managers (platform, external_id, …, expires_at, state, last_error, verified_at)` | code on its branch |
| TADH | `STAFF_PERMISSIONS`: `advertising.read`, `advertising.money`; `ADVERTISING_MANAGER_PLATFORMS` | code on its branch |
| TADS, 4115 to 4119 | `platform.ads_due (tenant_id, kind, due_at, woken)`; `ads_platforms (platform, stopped_at, stopped_by, reason, sealed_at, breaker_until, breaker_reason, exposure_max_usd_cents)`, seven rows with `all`; `ads_exposure (tenant_id, worst_usd_cents)`; `ads_failures`; `ads_routes (platform, kind, external_id, tenant_id, account_id, …, released_at, kept_closed)` | plan |
| TADS | `erp_admin` keeps its table rights on those tables (plan of TADSS05a, 05b) | plan |
| TADS, tenant tables | `ads_settings`, `ads_accounts`, `ads_limits`, `ads_changes`, `ads_objects`, `ads_figures` | plan |
| TADS, `@erp/server` | `adsReport(db, { from, to, by })`; `fundsPort()?.summary(db)`; TADY's `startFundsPort()` | plan; the port's interface is code |
| TADS, staff side | router `admin.advertising`, permission `advertising.manage`, `tools/ads/platform-switch.mjs` with the script `ads:switch` (TADSS19b) | plan |
| TADM, 4121 | `platform.ads_slots (platform, tenant_id, state, …)` | plan |
| TADM, 4122 | `platform.ads_tasks (id, tenant_id, platform, for, code, state, subject, opened_at, …)` | plan |

A name that differs: the merged code is the truth; use its name, note it in `docs/DECISIONS.md`
("TADO: names that differ from the spec"). A thing that is missing altogether: report it to the
chain session; never write a replacement in another track's folder. TADOS01 also notes whether TADY,
TADP, TADA, TADI, TADV, TADX and part 44's TSI1 and TSI3 are in `main`: some members below depend on
them. And whether `scope_lost` (TADI) is in the closed list of alarm codes: TADSS05d's list lacks
it. If it is missing there, report it to the chain session; TADO reads what is stored.

### What the staff side already gets from other tracks

This table is why TADO is small. **Nothing in it is built here again.** Router `admin.advertising`;
"one" means the procedure takes a `tenantId`.

| Track | Procedures | Reach |
| --- | --- | --- |
| TADH | `managers.list` (read), `managers.setCredential`, `managers.check` (money) | platforms |
| TADY | `funds.fees.list` (read), `funds.fees.setPlan`, `funds.fees.setTenant` (money) | plans; one |
| TADY | `funds.get`, `funds.list` (read), `funds.adjust`, `funds.refund` (money); `funds.compare` (read, up to 500 lines of any tenants) | one; lines |
| TADS | `tenant.get` (read), `tenant.setMode`, `tenant.stop`, `tenant.start` (manage) | one |
| TADS | `limits.set`, `limits.setCeiling` (money) | one |
| TADS | `plans.list`, `.get`, `.preview` (read), `.save`, `.launch`, `.end` (manage) | one |
| TADS | `changes.list` (read), `changes.decide`, `changes.undo` (manage) | one |
| TADM | `accounts.list` (read) | **all tenants**, 100 a page |
| TADM | `tasks.list` (read), `tasks.done`, `tasks.add` (manage) | **all tenants**, 100 a page |
| TADM | `accounts.get` (read), `.request`, `.hold`, `.enter`, `.close` (manage, `force`: money), `identities.enter`, `details.set` (manage), `deposits.list` (read), `deposits.back`, `.settle`, `.writeOff` (money) | one |
| TADM | `managedSettings.get` (read), `.set` (manage; `deposits`, `slots`: money); `invoices.get` (read), `.put` (money) | platforms |
| TADP | `policies.get`, `.preview`, `.decisions` (read), `.setTenant` (manage) | one |
| TADP | `policies.setDefault`, `.use`, `.switch { on }`, `.clearPlatformRule` (manage) | all tenants |
| TADA | `planner.run`, `.launch`, `brief.save` (manage), `planner.get` (read) | one |
| TADA | `planner.switch { on }`, `platforms.setOrder` (manage) | all tenants |
| TADI | `leads.list`, `leads.forms` (read), `leads.retry`, `.setBinding`, `.setForm`, `.releaseScope` (manage); no lead values | one |
| TADV | none; its meters are read with the existing `usage.daily` | one |

| Alarms and tasks | Made by | Where staff find them |
| --- | --- | --- |
| `wrong_account` | TADH | `ads_alarms`; alert rule `ads_wrong_account` |
| `our_mistake`, `created_twice`, `gave_up`, `pause_failed`, `breaker`, `over_limit`, `changed_outside`, `ceiling`, `exposure`, `billing`, `policy`, `lost_access`, `feature_off_running`, `cap_failed`, `too_large`, `place_unclear` | TADS | `ads_alarms`; task `alarm_<code>` (TADM); alert rules for `pause_failed`, `over_limit`, `breaker`, `created_twice`, `feature_off_running` |
| `rule_note`, `rule_last_ad`, `brief_incomplete`, `plan_invalid`, `plan_waiting` | TADP, TADA | the same table and task list |
| `leads_unbound`, `leads_waiting`, `leads_behind`, `leads_no_access`, `leads_maybe_lost`, `lead_missing`, `lead_unreadable`, `lead_foreign`, `scope_lost` | TADI | the same; alert rules for `lead_foreign`, `leads_behind` |
| `invoice_mismatch`, `paid_without_money`, `refund_failed`, `dispute`, `fee_missing` | TADY | **not** in `ads_alarms`: only as tasks, through TADM's `setFundsAlarm` |
| Task codes of TADM's Q41.1260 (`trade_check`, `money_left`, `account_twice` …) | TADM | `tasks.list`; alert rules `ads_task_old`, `ads_deposit_unclear`, `ads_account_twice` |

So the design's outline step "7 task list" is TADM's `tasks.list` and is not built here.

### How the admin app lists across tenants today, and which way this track goes

Read in the code on 22 December 2026:

- **From platform tables.** `tenants.list` (`packages/server-admin/src/procedures/tenants.ts`) and
  `fleet.overview` (`procedures/fleet.ts`) read `platform.tenants` and `platform.tenant_health`. The
  health rows are written by the pass in `packages/server-admin/src/fleet/health.ts`: 100 tenants a
  page, 8 tenant databases read at once, every 900 seconds. `tenants.list` was measured at p95
  19.7 ms for 5,000 tenants (`docs/KPI_LOG.md`, KF1).
- **By asking every tenant.** `upgrades.candidates` (`procedures/upgrades.ts`) and the pin counts of
  `templates.versions` (`procedures/templates.ts`) open every active tenant's schema in one request,
  8 at a time: 5,000 transactions a request.

**TADO follows the first way and never the second**: a pass on the staff side writes platform
tables; pages read platform tables only. It needs no definer function, because `erp_admin` may read
and write `platform` tables, and no line of client code.

### Beside this track, and files

Beside it: the five bindings, and TADP, TADA, TADI, TADV if they still run. After it: nothing waits.

**Folders of this track:** `packages/server-admin/src/advertising/` (but for TADS's `switch.ts`),
`packages/server-admin/test/advertising/overview/` (new), and single files in
`packages/api-contract-admin/src/advertising/` (`overview.ts`, `platforms.ts`),
`packages/server-admin/src/procedures/advertising/` (`overview.ts`, `platforms.ts`),
`packages/server-admin/src/fleet/` (`ads-overview.ts`, `ads-quota.ts`, `ads-platform-rules.ts`),
`tools/kpi/ads-overview.mjs`, `tools/perf/ads-overview-{seed,run}.ts`.

**Existing files it edits** (TADOS01 checks the last column again with `git log` over all remote
branches):

| File | Why | Other work there |
| --- | --- | --- |
| `packages/api-contract-admin/src/contract.ts`, `src/index.ts` | `overview`, `alarms`, `exposure`, `platforms`, `changes.all` in the router `advertising` | TADS, TADM, TADP, TADA (`platforms.setOrder` shares the member `platforms`: whichever merges second joins the two), TADI |
| `packages/server-admin/src/procedures/index.ts`, `src/audit.ts` (`READ_ONLY_PROCEDURES`) | the same | the same tracks: added lines |
| `packages/server-admin/src/fleet/tick.ts` | two parts at the end of `defaultFleetParts()`, two names in `FleetPartName` | none known |
| `packages/server-admin/src/fleet/alert-rules.ts`, `fleet/locales/en.json` | one line; texts | TADS, TADM, TADI: added lines |
| `packages/server-admin/src/restore/outside.ts` | four entries | several: added lines |
| `.dependency-cruiser.cjs`, line `packages/server-admin`; its `package.json` | the five `ads-wire-*` packages (Q41.1931) | none known |
| The module of TADS's switch functions (TADSS19b, agreed), and `tools/ads/platform-switch.mjs` | what Q41.1920 adds to them | TADI, TADV and TADC add commands |
| `packages/server-admin/src/procedures/advertising/tenant.ts` (TADS) | one call after `tenant.stop` and one after `tenant.start` (Q41.1913) | TADS, merged |
| `packages/db/src/schema/{platform,tenant}.ts` | the new tables; one index | many: added lines |

**Never edited:** `packages/server/src/advertising/**`, `packages/ads*`, `apps/client`, the
handlers of other tracks but for the two calls above, `platform_api` functions.

## Requirements

Money is whole minor units with a currency; US cents only to sort, to add and to compare with the
ceiling. Platform keys are the six of `AdsPlatformKey`. Paths without a folder are below
`packages/server-admin/src/`. "The five" are `google`, `meta`, `microsoft`, `tiktok`, `linkedin`.

### Tables

**Q41.1901 `platform/4180_ads_overview.sql`.** Platform tables. `erp_client` gets no right on any of
them; `erp_admin` has the default rights of `0001`; a test proves both. All have `created_at` and
`updated_at`. No SQL of this track names a platform table and a tenant table in one statement.

**What may be null** (S5; `tenant_id`, the other key columns and `created_at`, `updated_at` with
`default now()` are never null):

| Table | Not null | Null while not known, no default |
| --- | --- | --- |
| `ads_overview` | `reasons` (default `[]`) | all others, `refreshed_at`, `state`, `mode`, `currency` and every count included; `health_rank` is generated and is 3 for a null `health` |
| `ads_overview_platforms` | `accounts`, `paused`, `campaigns`, `read_at`, `stop_causes` (default `[]`) | `spent_usd_cents`, `figures_through` |
| `ads_change_index` | `platform`, `kind`, `state`, `raising`, `made_at`, `moved_at` | `account_id`, `basis`, `reason`, `wait_reason`, `error_class`, `error_code`, `undo_of` |
| `ads_quota_slots` | `used`, `peak` | none |
| `ads_platform_facts`, `ads_overview_state` | none | all others |
| `ads_stop_checks` | none | all others: a row that was only claimed shows no 0 |

- `platform.ads_overview` (`tenant_id` primary key, `references platform.tenants (id) on delete
  cascade`): `refreshed_at timestamptz`, `state text` (`off`, `starting`, `on`, `stopping`),
  `stopped_by text` (`tenant`, `staff`, null), `mode text`, `currency char(3)`, `budget_minor`,
  `ceiling_minor` (in the row's `currency`; null without a rate), `ceiling_default boolean` (no
  ceiling of its own: the 5,000 US dollars), `spent_minor` (this month), `unlisted_minor`, `funds_left_minor`,
  `share_minor`, `budget_usd_cents`, `spent_usd_cents`, `worst_usd_cents` (all `bigint`, null when
  not known), `managed int`, `connected int`, `campaigns int`, `proposed int`, `in_doubt int`,
  `failed_day int`, `open_tasks int`, `tests_running int` (null when not known),
  `figures_through date`, `health text` (`ok`, `watch`, `bad`, or null when it does not advertise),
  `health_rank smallint` (generated: bad 0, watch 1, ok 2, null 3), `reasons jsonb` (array of
  codes), `index_at timestamptz`, `index_id uuid` (Q41.1910),
  `off_at timestamptz`. Indexes: `(coalesce(worst_usd_cents, -1) desc, tenant_id desc)`,
  `(coalesce(spent_usd_cents, -1) desc, tenant_id desc)`, `(health_rank, tenant_id)`. Sorts and
  cursors use the same expressions, so a null has its place at the end and pages compare as rows.
- `platform.ads_overview_platforms` (`tenant_id, platform, origin`), the same foreign key:
  `accounts int`, `paused int`, `campaigns int`, `spent_usd_cents bigint`, `figures_through date`,
  `stop_causes jsonb` (codes), `read_at timestamptz` (when the pass read it). Index
  `(platform, tenant_id)`.
- `platform.ads_change_index` (`tenant_id, change_id`), the same foreign key: `account_id uuid`,
  `platform text`, `kind text` (the action's kind), `basis text` (the basis' kind), `reason text`
  (code), `state text`, `wait_reason text`, `raising boolean`, `error_class text`, `error_code
  text`, `undo_of uuid`, `made_at timestamptz` (the change's `created_at`), `moved_at timestamptz`.
  Our own codes are checked to `^[a-z][a-z0-9_]{0,59}$`, `error_class` to the closed list
  `WireErrorClass`, `error_code` to the closed forms of Q41.1910; what does not fit is stored as
  `other`. Indexes, `K` being `made_at desc, tenant_id desc, change_id
  desc`: `(K)`, `(platform, K)`, `(state, K)`, `(platform, state, K)`; and for the pass
  `(tenant_id, updated_at) where state in ('proposed','waiting','ready','sending','unknown')`.
- `platform.ads_quota_slots` (`platform, slot`): `slot timestamptz` (start of 10 minutes),
  `used bigint`, `peak int` (most in one second).
- `platform.ads_platform_facts` (`platform`): `version_ends_on date`, `version_for text`,
  `version_checked_at timestamptz`, `daily_limit bigint`, `set_by uuid`, `note text` (≤ 500).
- `platform.ads_overview_state` (`id smallint primary key check (id = 1)`), one row: `off_at`,
  `off_by uuid`, `reason text` (≤ 500), `on_since timestamptz`, `last_walk_began_at timestamptz`
  (Q41.1905).
- `platform.ads_stop_checks` (`tenant_id, platform`), the same foreign key: what the last reading
  saw that matters for a stop. `read_at timestamptz` (the instant before the reading, null when
  never read), `structure_at timestamptz` (the oldest `structure_read_at` of its accounts there that
  are not closed; when none is open, the last one of its most recently closed account),
  `open_accounts int` (not closed), `campaigns int` (ours that may be active, in closed accounts
  too), `in_flight int` (the same), `quiet_since timestamptz` (Q41.1922: the first of the unbroken
  readings that saw no open account, no campaign and nothing in flight), `key_off boolean`,
  `problem text` (null, `unreadable`, `slow`), `tried_at timestamptz`. Index `(platform, tried_at)`.

**Q41.1902 `tenant/4181_ads_changes_moved.sql`, `platform/4182_ads_alarms_day.sql`.** One index
each: `tenant.ads_changes (tenant_id, updated_at, id)` and `platform.ads_alarms (day desc,
tenant_id, platform, code)`. Both tables exist before this track; the migrations are additive and
wait for TADS and TADH in `main`.

**Q41.1903 Lists.** `RESTORE_OUTSIDE`: `keep` for `ads_overview`, `ads_overview_platforms`,
`ads_change_index`, `ads_stop_checks` ("a summary the next pass rewrites"). `tenants.delete` removes
the rows by the foreign key; a test deletes a tenant and finds none.

**Q41.1904 What never enters these tables.** No name, address, e-mail, phone, ad text, plan,
search word, platform message or lead value; no `action`, `before`, `error_message` or free-text
reason of a change; no credential. A test fills every text column of the tenant tables with a mark
and finds the mark nowhere in the seven tables.

### The pass

**Q41.1905 Two walks.** `fleet/ads-overview.ts`, the fleet part `adsOverview`, last in
`defaultFleetParts()`. It uses `claimPage` of `fleet/cursors.ts` (compare and set on
`platform.job_cursors`), pages of 50 active tenants, `HEALTH_READ_CONCURRENCY` (8) at once.
1. Cursor `<prefix>.ads_overview`, every 900 seconds. One platform query names the tenants of the
   page that have a row in `ads_due`, `ads_routes`, `ads_slots`, `ads_exposure` or `ads_overview`;
   only their databases are opened.
2. Cursor `<prefix>.ads_overview_all`, every 86,400 seconds: the tenants of the page that hold the
   key `advertising.core` (`platform_api.tenant_runtime`, in the page's one platform query, as
   `tenantRestore.list` does), so that a tenant with nothing but settings is found within a day. A
   tenant without a row of `tenant.ads_settings` gets no overview row.

`claimPage` answers null both for a finished walk and for one that is not due. The part then reads
the cursor of walk 1 with `readCursor` and, when `done` is true, writes its `start` to
`ads_overview_state.last_walk_began_at` (the later of old and new), for Q41.1933. Walk 1 leaves out
tenants whose `refreshed_at` is later than its own start.

Order in a tick: the walk of a stop (Q41.1922), at most half of the budget that is left when the
part begins (inside it `left()` is that half, for the limit of one tenant too); then walk 1, then
walk 2. A page starts while the budget left is at least `FLEET_STOP_MARGIN_MS` (2 seconds) and twice
the slowest page of this tick (first page: 1 second); the part never makes a tick pass its budget.

**A slow tenant holds up nobody.** One tenant's reading gets the smaller of 1.5 seconds and
`ctx.left()` less `FLEET_STOP_MARGIN_MS`. Every transaction of a reading, those inside `adsReport`
and `summary` too, runs through a wrapped `TenantDb` that first sets `statement_timeout` to what is
left (`set_config(…, true)`); the whole reading runs against a timer, and an answer after it is
thrown away. In the staff worker a transaction may last 30 seconds and the pool has 10 connections
for a database, so a timed-out reading keeps its place among the 8 until its transaction has ended:
hanging tenants never take the pool from the healthy ones. Over the limit: problem `slow`, shown
like `unreadable`. When less than 300 ms are left for a tenant, the rest of the page is not begun,
keeps its rows and comes with the next pass; the tick's report says how many.

**The ports.** `fundsPort()` and `budgetShare()` are empty until somebody starts them, and
`apps/admin/server/worker.ts` starts only the ticks. So the part itself calls TADY's
`startFundsPort()` and part 39's `startBudgetShare()`, where they are in `main`, once per process
(both may be repeated). A test runs the part without `createAdminApp` and gets the same rows.

**Q41.1906 Reading one tenant.** `advertising/read-tenant.ts`, `readAdsTenant(db, { now, rates })`
with `db = getTenantDb(tenantId, 'admin')`, reads only, takes no row lock. At most 8 statements
of its own, independent of the number of campaigns; what `adsReport` and `summary` add is measured
and recorded:

| Member | From |
| --- | --- |
| `state`, `mode`, `stopped_by`, ceiling | `ads_settings`; no own ceiling: 5,000 US dollars converted into the row's currency, `ceiling_default` true; no rate: `ceiling_minor` null |
| `budget_minor`, `currency` | the row of `ads_limits` whose `scope_id` is the tenant id (the budget in force); without one `ads_settings.budget_minor` |
| `spent_minor`, per platform | `adsReport(db, { from: <1st of the month>, to: <today>, by: 'platform' })`, so that staff and tenant see one number; rows of another currency are converted for the US cents and left out of `spent_minor`, reason `mixed_currency` |
| `unlisted_minor` | `ads_figures` of the month: level `account` less level `campaign`, where both exist, never below 0 (TikTok's Promote, Branded Mission and GMV Max stand in no list) |
| `funds_left_minor` | `fundsPort()?.summary(db)`, its `leftMinor`; no port or no managed account: null |
| `share_minor` | what lead finding claimed of the month: Q41.1907 |
| accounts, paused, causes, `figures_through` | `ads_accounts` that are not closed; `figures_through` is the oldest of the accounts with running campaigns |
| `campaigns`, in flight, per platform | **one statement** over `ads_objects` and `ads_changes`, so that no change can slip between two snapshots: campaigns of ours that may be active, by the same condition as TADS's own stop (`stopIn`), not only `status = 'active'`, **in closed accounts too** (staff's forced close sends no pause); changes in flight as in Q41.1922 |
| `proposed`, `in_doubt`, `failed_day` | `ads_changes`: `proposed`; `unknown` or `sending`; `failed` in the last 24 hours |
| `worst_usd_cents`, `open_tasks`, alarms | platform tables, in one query for the page |
| `tests_running` | platform table, in the same query: Q41.1945 |

A null is "not known" and is never shown or added as 0. Rates come once per tick from
`platform_api.fx_rates_on('ecb', day)`; no rate: the US cents are null.

**Q41.1907 The share of lead finding.** (part 39's hand-over: "the overview shows a tenant's share
of the month".) What advertising may spend is the budget less `claimedMinor`. The port's `view`
wants the row lock on `ads_funding`, which the pass must not take: it would stand in the way of the
claim and the safety pauses. So the pass calls the optional third member `look?(db, months)` of
`BudgetSharePort`, the same two sums without the lock, for display only (agreed: TADS writes it into
the interface in TADSS12a, TLFM always gives it). No port or no such member: `share_minor` is null
and the answer says `shareKnown: false`, shown as "not known". A tenant with a connected account of
its own gets no lead finding: its share is 0.

**Q41.1908 Writing.** `refreshed_at` is the platform database's `clock_timestamp()`, asked for just
before the tenant is read (the tick's `now` is too old for this). Then one transaction per tenant on
the platform database:
1. Lock the row of `platform.tenants` `for key share`. No row: nothing is written, nothing fails. A
   tenant that is not active: only point 4.
2. Upsert the overview row `where ads_overview.refreshed_at is null or ads_overview.refreshed_at <
   excluded.refreshed_at`; `off_at` is
   never touched. **No row came back: a newer read was here; go on with
   point 4 only.**
3. Replace its platform rows, upsert the index rows, move the watermark (Q41.1910).
4. Upsert one row of `ads_stop_checks` for every pair of the tenant (Q41.1922), zeros included,
   where the stored `read_at` is null or older; also for a tenant without `ads_settings`. `tried_at`
   never goes back. `quiet_since` keeps its value while the pair stays quiet, else it is null.

So two passes at once are harmless. A tenant that cannot be read keeps its values and its
`refreshed_at`; one that was never read gets a row with a null `refreshed_at`, which the first
reading that finds no `ads_settings` removes. Its health is judged from what platform tables say
(alarms, sealed, breaker, staff tasks), `unreadable` is added, and the worst decides; in
`ads_stop_checks` only `problem` and `tried_at` change. The page goes on.

**Q41.1909 Killed or run twice.** The cursor moves when a page is claimed. A tick killed after the
claim leaves that page to the next pass: rows up to 45 minutes old (two starts of a pass and its
length) and no wrong ones, because every write is whole and the watermark of the index lives in the
tenant's own row. Nothing in this track that is lost can cost money.

**Q41.1910 The change index.** The watermark is a key, `(index_at, index_id)`, over the order
`updated_at, id`. A visit reads the tenant's changes strictly after the key, 500 a page, at most 3
pages, and writes them to the index. **The key it stores is the last row read, but never later than
10 minutes before the start of the read** (longer than any transaction may last): a change that is
committed late with an older `updated_at` is still found, rows of the last 10 minutes are simply
read twice, and a tenant with thousands of changes of one instant still moves on at every visit.
When nothing newer exists, the key is that same moment, 10 minutes before the read.

Then every change that stands in the index in an open state (`proposed`, `waiting`, `ready`,
`sending`, `unknown`) is read again by id, at most 500, the longest unread first; each reading sets
the index row's own `updated_at`, which is that order. The first visit starts 90 days back. Rows
with `made_at` older than 90 days are deleted once a day, 5,000 at a time, inside the budget; older
changes stay in `changes.list` for one tenant (25 months).

**What the index rests on.** `updated_at` of `tenant.ads_changes` has no trigger: "`updated_at` is
set by the writer" (TADSS03a). A test of this track takes every transition of TADS's `TRANSITIONS`
through `moveChange` and sees `updated_at` rise each time; a new transition is covered by itself.
When one does not set it, that is a fault of TADS, reported to the chain session; the second reading
of open rows hides it for those only.

**Vendors' error codes.** `advertising/error-codes.ts` holds one closed form per platform; only a
code that fits is copied, else `other`. A loose pattern would let a phone number or an outside id
through.
- Google: `<group>.<WORD>`, the group from its table or ending in `Error`, the word
  `[A-Z][A-Z_]{2,79}`.
- Microsoft: `[0-9]{1,5}` or a name of its table. TikTok: `[0-9]{5}`. Meta and LinkedIn: the codes
  of their own tables.
- For all: `http_[0-9]{3}`, and one list of the wires' and TADS's own words (`not_processed`,
  `too_large`, `our_mistake` and so on).

A test reads the wires' source files (`packages/ads-wire-*/src/errors.ts` and the words they emit
elsewhere) and finds every code covered, and a phone number and a 15-digit id refused.

**Q41.1911 Health.** `advertising/health.ts`, a pure function `adsHealth(facts): { health, reasons
}`; reasons in the order below; the worst decides. No advertising and nothing running: null.

| Health | Reason | When |
| --- | --- | --- |
| bad | `over_limit`, `pause_failed`, `wrong_account`, `created_twice`, `feature_off_running` | that alarm today or yesterday (UTC) |
| bad | `runs_though_stopped` | tenant, platform or everything stopped for more than 180 minutes, and active campaigns or changes in flight were read after that: `read_at > stopped_at + 180 minutes` at that platform, by the earliest standing stop over it |
| bad | `figures_missing` | active campaigns and figures that reach no further than more than 2 days back; an account without any figure counts with the day before its first campaign ran |
| bad | `in_doubt` | a change `unknown` or `sending` for more than 60 minutes |
| watch | `sealed`, `breaker` | a platform of the tenant is sealed or its breaker is open |
| watch | `account_paused` | an account paused for a cause other than a stop |
| watch | `near_budget` | spent at least 90 % of the budget less the share while less than 80 % of the month's days are over |
| watch | `funds_low` | managed campaigns run and the funds are under 10 % of the budget |
| watch | `spend_unlisted` | `unlisted_minor` over 1 % of what was spent |
| watch | `policy`, `lost_access`, `gave_up`, `billing`, `our_mistake`, `changed_outside`, `cap_failed` | that alarm today or yesterday |
| watch | `waits_for_staff` | a proposal, or an open staff task that people must end |
| watch | `mixed_currency`, `unreadable` | Q41.1906, Q41.1908 |

**Q41.1912 Off, without a deployment.** `overview.switch` (Q41.1940) sets
`ads_overview_state.off_at` for all (switching on clears it and sets `on_since`), or
`ads_overview.off_at` for one tenant (a tenant without an overview row: `NOT_FOUND`). The part reads
the row before it claims a page: from the next tick on no tenant database is opened. The pages go on
answering with the last rows, `refreshedAt` and `off: true`. The stop procedures do not depend on
the pass and work while it is off, and **the walk of a standing stop runs all the same** (Q41.1922);
a tenant switched off by itself is not claimed by it and counts as `notRead`. Switching the
advertising of a tenant or of everybody off is TADS's `tenant.stop` and Q41.1920.

**Q41.1913 One tenant at once.** `renewTenant(tenantId)` reads and writes one tenant as a page does,
within 1.5 seconds. TADS's handlers of `tenant.stop` and `tenant.start` call it after their commit
(one line each), so the overview does not show a stopped tenant as `on` for up to 45 minutes. It
never fails its caller and does nothing while the pass is off. A stop by the tenant itself shows
with the next pass.

### The switches

**Q41.1920 One implementation.** TADS builds one function for its command and for the procedures:
`platformSwitch(tx, { staffId, command, … })` in `packages/server-admin/src/advertising/switch.ts`,
which checks, writes, wakes and audits in the caller's transaction (TADSS19b, agreed). The names in
the table below are its commands. **TADO writes no second one.** It adds to that module what the
table asks for and the merged functions lack: the value a person saw, `setSwitch`, the audit handed
in by the caller (Q41.1925), the ranking of Q41.1921. The command keeps its arguments, texts and
exit codes, and its own test passes **unchanged**: no person saw a page, so it reads the present
value under the lock and passes it as seen, with `confirmLarge: true` for `exposure`. SQL that
writes `ads_platforms` stands nowhere else outside tests, migrations and definer functions; a test
searches for it. The commands of TADI, TADV and TADC for their switches use `setSwitch`, their tests
unchanged.

**What a person saw.** Ending something names it: the call takes the value from the page, and
another value now is `CONFLICT`, reason `stale`, nothing written. So a retry or an old page never
lifts a newer stop. Times are compared with their microseconds, as text. A breaker that is open
until staff close it has the same `breakerUntil` (null in the answer) each time it opens; there the
row's `updated_at` is compared too (`seenAt`). **Asked of TADS:** every write to `ads_platforms`
sets `updated_at`, and `ads_breaker_open` sets it also when the breaker is open for ever already.
Until that is merged, an old page can close a breaker that was tripped again; TADOS01 checks it and
TADOS10 reports it.

| Function | Does |
| --- | --- |
| `stopPlatform({ platform, reason })` | One of the six or `all`. The procedures' contracts take the five and refuse `amazon` (`VALIDATION`) until TADZ exists; the command keeps what TADS gave it. Writes `stopped_at`, `stopped_by`, `reason`; wakes (Q41.1921). Already stopped: `changed: false`, **no stored value changes**, and it wakes the tenants again (TADSS19b, agreed) |
| `startPlatform({ platform, stoppedAt, reason })` | Clears the three; wakes. It ends this one stop: a stop of `all`, of a tenant, the seal and the breaker stay |
| `sealPlatform({ platform, reason, whileRunning })` | Writes `sealed_at`. While a live route of kind `account` (`released_at is null and not kept_closed`) exists: `still_running` with the number, unless `whileRunning` |
| `unsealPlatform({ platform, sealedAt, reason })` | Clears it; wakes |
| `closeBreaker({ platform, breakerUntil, seenAt, reason })` | `breaker_until` and `breaker_reason` null, also one open for ever; wakes |
| `setExposureMax({ maxUsdCents, fromUsdCents, confirmLarge, reason })` | On the row `all`, locked first. Q41.1923 |

**Q41.1921 A stop reaches 5,000 tenants.** A claim that reads the stop after its commit raises
nothing (`ads_platform_state` is read again after the claim's locks: TADS). One that read just
before may still go out; TADS reads it back and answers with a pause. The pauses of running
campaigns are written by each tenant's own `advertising.watch`. So the same transaction wakes every
**active** tenant (`platform.tenants.status = 'active'`, as `ads_due_tenants` hands out) with a live
route on the platform (for `all`, on any), in **one** statement on platform tables, not in pages:
insert into `ads_due` or, where the row exists, `due_at` = the earlier of both and `woken = true`,
the rule of `ads_due_put` (a test compares the two on the same rows). A stop without its wakes, or
wakes without the stop, cannot exist, whatever dies. `stopped_at` is `clock_timestamp()` of the
platform database when the row is written, not the start of the transaction.
- **The most money first**: `due_at` is now less `rank × 1 ms`, ranked ascending, so that the tenant
  with the most to lose has the earliest time; `ads_due_tenants` hands out in the order of `due_at`,
  and `platformSwitch` ranks by exposure already (both agreed; there a tenant without a row of
  `ads_exposure` counts as the smallest, which TADOS10 changes to the rule here). The rank is by the
  higher of `worst_usd_cents` of `ads_exposure` and, for tenants with a connected account,
  `budget_usd_cents` of the overview row (the month's budget in force): a tenant with connected
  accounts only has no exposure row and would come last. Neither known: the highest rank, because
  nobody can say it is small.
- **Order in the transaction: the wake first, the row of `ads_platforms` last**, then the audit row
  and the commit. `ads_exposure_put` locks the row `all` while a claim holds its tenant's
  `ads_settings`; held for the whole wake, that row would keep every raise waiting. The wake takes
  its rows in the order of `tenant_id`, with the tenants locked `for key share`. The transaction
  takes at most 2 seconds at 5,000 tenants, the row `all` is held for at most 50 ms. TADOS10 also
  checks in the merged code that a claim's `platform_api` calls commit on their own; if they do not,
  it reports the lock order to the chain session before it goes on.
- **How long it takes, said honestly.** The watch schedule takes up to 1,000 tenants a minute at all
  times (`dueLimit`, TADSS06, agreed), so 5,000 tenants are handed out in 5 minutes. That needs the
  **worker**: the cron alone will not carry 1,000 watch runs a minute; what it does carry is
  measured in TADSS30. The end is decided by the platforms' pace (Google and TikTok 8 requests a
  second, Microsoft and LinkedIn 5, Meta 20): 25,000 pauses at 8 a second are 52 minutes, at 5 a
  second 83. How fast pauses really go is measured in TADSS30 too. A watch's reading of figures uses
  the same window of requests as the pauses; so under a stop the pauses go first and no reads go out
  for that platform until they are out (TADSS23, agreed). Meanwhile running campaigns go on inside
  limits that were judged before; nobody's limit is passed.
- **Whom a stop does not reach.** A tenant without the key `advertising.core` runs no job, so its
  campaigns are never paused; a stop pauses campaigns of ours only, and what a person runs in a
  connected account goes on. The first are counted (Q41.1922), the second stands in the runbook.

**Q41.1922 How far a stop is.** The rule above all: **a stop never reads as done while something of
ours can still spend.** Where we do not know, the answer is `notRead`. The numbers are counted from
the live routes of today, never from the old summary.

*Pairs.* The set of a stop is made of pairs (tenant, platform) with one of these. For `all`: the
pairs of every platform.
- a route of kind `account` that is not released, `kept_closed` or not: staff's forced close (TADM)
  sends nothing, so campaigns may go on;
- a route released after `stopped_at`, or released before it without a reading later than
  `released_at` (`problem` null, `read_at > released_at`);
- a row of `ads_stop_checks` that shows `campaigns` or `in_flight`.

*What leaves the set.* A pair whose only unreleased routes are `kept_closed`, once it was **quiet before
the stop**: `quiet_since` is not null and not later than `stopped_at`. So an account that was closed in
the ordinary way does not hold up later stops for ever: closing asks that no campaign of ours may be
active and nothing is in flight (TADSS11b, TADM). A route released before the stop leaves it by the
second line above.

*Confirmed.* A pair is confirmed when all four points hold. It is running when 1 and 4 hold, 2 does
not and it has an open account. In every other case it is not read:
1. it was read after the stop: `problem` is null and `read_at > stopped_at + 60 seconds`. A claim
   that saw no stop may commit up to 30 seconds later, and the stop's own commit takes a moment;
2. `campaigns` and `in_flight` are 0. In flight: `sending` or `unknown`, and `ready` or `waiting`
   with `partial`;
3. **the platform itself was asked**: `structure_at > stopped_at + 60 seconds`. Our mirror may say
   paused for a campaign that a person switched on again. With an open account `structure_at` is
   also less than **150 minutes** old (`STRUCTURE_FRESH_MINUTES`), because a confirmation ages. A
   sealed platform cannot be asked, so its pairs stay not read. (A tenant that is not active: not
   asked for, because no job of it runs and `tenants.close` refused while something might run.);
4. it is fresh: `read_at` less than 90 minutes old, and the tenant is not switched off by itself.

*A pair without an open account* can no longer be asked. Closed after the stop: `structure_at` is the
last reading of its most recently closed account; later than the stop (and points 1, 2 and 4 hold), the
pair is confirmed without the 150 minutes, because our part there is over: what a person switches on in
an account they disconnected is theirs, as in any connected account; earlier, it is not read **for as long as the stop stands**. With campaigns that may be active (a forced close, access
lost) it is not read, never running: nobody can pause them. "Not read" is the right answer to both; the
runbook says that staff look at the platform by hand.

Limits, said openly. What a person switches on at the platform after the confirmation is seen with the
next reading of structure, at the latest when the 150 minutes are over. A closed account leaves the
set by our mirror and by the pause that was read back before the closing, not by a new question. A
managed account closed between the last reading and the stop (minutes; longer when the pass was off) is
not read until that stop ends.

*Numbers*, each counted in tenants; a tenant is `confirmed` when **every** pair of it in the set is,
`notRead` when one of them is not read, else `running`:

```ts
interface Pausing {
  toCheck: number;      // active tenants with a pair in the set; = confirmed + running + notRead
  confirmed: number;
  running: number;
  notRead: number;      // not reached, unreadable, slow, switched off, platform not asked, too old
  campaigns: number;    // campaigns of ours that may be active, over all pairs
  keyOff: number;       // of `running` and `notRead`: no key, so nobody will pause them
  closed: number;       // tenants that are not active, have a pair, and are not confirmed
  done: boolean;        // confirmed === toCheck && closed === 0
}
```

**Asked of TADS, and `done` rests on it:** under a stop a watch reads structure once as soon as its
pauses are out, and every 60 minutes after that. Until it is merged, structure is read every 6 hours
(TADSS23), so `done` comes hours late and goes again after 150 minutes until the next reading, never
too early.

**The walk of a stop.** It runs as long as a stop stands, whether the pass is on or off; also when
`done` holds, because a confirmation grows old.
- It chooses active and other tenants with a pair that is not confirmed, or whose `read_at` is older
  than 45 minutes (structure every 60 minutes, 10 to do it, 45, and a round of 25 make 140, under the
  150; `read_at` gets 70 at most, under the 90), but none that is switched off by itself; the longest untried first, 50 a
  page, at most 200 a tick; it begins 60 seconds after the stop.
- **The claim is per tenant**: one `insert … select` of **all** pairs of the chosen tenants in the
  order `tenant_id, platform`, `on conflict (tenant_id, platform) do update set tried_at =
  excluded.tried_at where ads_stop_checks.tried_at is null or ads_stop_checks.tried_at < <limit>
  returning tenant_id, platform`. Only a tenant whose pairs all came back is read. So two ticks
  never read the same tenant. Then it reads and writes as the pass does; for a tenant that is not
  active it writes only `ads_stop_checks`.
- The limit, the pause between two tries: 2 minutes until every pair was tried once since the stop,
  then 5 minutes, after 3 hours 30 minutes. A page whose tick was killed is free again after the
  pause then in force. One account that cannot be paused does not use up the ticks.
- When a platform's stop and `all` both stand, the walk goes by the later of the two for each pair,
  also for the 3 hours; the numbers of each entry go by its own `stopped_at`.

One round over 5,000 tenants takes about 25 minutes with the cron and 13 with the worker.

**Q41.1923 The exposure ceiling.** Null means no managed spending, for everybody. It is a whole
number of US cents from 0 to 10,000,000,000. `fromUsdCents` is the value the person saw; another
one now: `CONFLICT`, reason `stale`. More than twice the old value, or a first value, needs
`confirmLarge: true`, else `large_change`: a typed extra zero must not open ten times the money. A
lower ceiling is always taken, also below the present sum: nothing running is stopped by it, and
every further raise waits. The answer has the ceiling, the present sum and what is free. The sum is
`sum(worst_usd_cents)` over `ads_exposure`, the same sum `ads_exposure_put` compares. Waiting
changes try again by themselves within 30 minutes (TADS).

**Q41.1924 The smaller switches.** `setSwitch({ what, platform, off: true, reason })`, and to switch
on again `({ what, platform, off: false, offAt, reason })` with the time the person saw, else
`stale`: `leads` sets `ads_platforms.leads_off_at` (TADI, a platform or `all`), `events` and
`public` set `events_off_at` and `public_off_at` of the row `all` (TADV), `results` sets
`results_off_at` (TADC, a platform or `all`; one switch for both kinds of result, `qualified` and
`won`). These tracks build the column and a command; the procedure is here. When the column is not
in `main`, the member is left out of the list of `what`; whichever track merges later adds it (one
line, named in the hand-over).

**Q41.1925 Who, why, twice.** `audit(tx, { target, detail })` is handed in by the caller. Every
function calls it once, in its transaction: target the platform, detail with reason, before, after
and the number of tenants woken. A procedure passes `context.audit.record`, whose action is the
procedure's own path; the command passes `staffAudit` with its action
`advertising.platform.<command>` as before. The contracts want a `reason` of 3 to 500 characters;
the command keeps its own rule. Repeating one changes no stored value and says so. None waits for a
platform and none sends.

### Quota and version ends

**Q41.1930 Quota.** `platform.ads_pace` keeps one-second windows for one hour only, so nobody could
say what was used yesterday. `fleet/ads-quota.ts`, the fleet part `adsQuota`, before `adsOverview`:
for each slot of 10 minutes that **began** at most 50 minutes ago and ended at least 1 minute ago
(the database's clock) and has no row, `sum(used)` and `max(used)` of the bucket `app` into
`ads_quota_slots`, one row for each of the five platforms, with an explicit 0 for a quiet one; `on
conflict` keeps the higher of both, so a repeat adds nothing. The bucket's name comes from TADH's
`pacing.ts`; the test prefix does not count. A slot missed because no tick ran for an hour has no
row and is shown as a gap, never as 0. Rows older than 35 days go. It opens no tenant database.
- `daily_limit` of `ads_platform_facts` is what the platform allows in 24 hours; the migration sets
  15,000 for `google` (Basic access, design 4.6) and null for the others. Staff change it when a
  platform raises us.
- **It is a lower bound.** We count requests; Google counts operations, and one request that changes
  many objects is many of them. The answer says `counts: 'requests'`, the alert text says it too,
  and `ads_quota_near` also opens when changes of 3 or more tenants ended with the class `quota` at
  that platform in the last 24 hours (from the change index).

**Q41.1931 Version ends.** `advertising/versions.ts` reads `wire.apiVersion` and
`wire.apiVersionSunset` of the five wire packages (constants of the contract file; Google `v26`
until 2027-11-01, LinkedIn `202611` until 2027-11-16, Meta `v27.0`, Microsoft `v13` and TikTok
`v1.3` without a named end). It imports nothing else of them; a test proves that no build function
is reached. Three platforms name no end, so staff can enter one: `version_ends_on` counts only while
`version_for` equals the version in the code, and an earlier end wins. `version_checked_at` says
when a person last looked at the vendor's page.

**Q41.1932 Platforms at a glance.** `platforms.list` answers from platform tables and constants
only, one entry per platform of the five and one `all`:

```ts
{
  platform: 'google' | 'meta' | 'microsoft' | 'tiktok' | 'linkedin' | 'all';
  stopped: { at: string; by: string | null; reason: string } | null;
  sealed: string | null;
  /** until null: open until staff close it. */
  breaker: { until: string | null; reason: string | null; seenAt: string } | null;
  /** Since when; only the switches that are in main. */
  off: {
    leads?: string | null; events?: string | null; public?: string | null;
    results?: string | null;
  };
  pausing: Pausing | null;             // Q41.1922
  // not for 'all':
  manager: { state: string | null; lastError: string | null; expiresAt: string | null } | null;
  /** Our own wait for the whole platform (ads_holds, account '*'). */
  hold: string | null;
  failures10m: number;
  tenants: number; managed: number; connected: number; campaigns: number; spentUsdCents: number;
  version: {
    name: string; endsOn: string | null; daysLeft: number | null; checkedAt: string | null;
  };
  quota: {
    counts: 'requests'; used24h: number; dailyLimit: number | null; peakPerSecond: number;
    gaps: number;
  };
  blindSpots: string[];                // TikTok: 'promote', 'branded_mission', 'gmv_max'
}
```

`manager` is a pointer to TADH's `managers.list`, not a second one: no account id, no billing id.
`by` is a staff id.

**Q41.1933 Alert rules.** `fleet/ads-platform-rules.ts`, `defineAlertRule`, subject `platform`,
platform tables only, texts that say what staff do:

| Code | Severity | When |
| --- | --- | --- |
| `ads_version_end_soon` | warning | the version in use ends in 31 to 90 days |
| `ads_version_end` | critical | it ends in 30 days or less, or has ended |
| `ads_version_unchecked` | info | no end is known and nobody looked for 120 days |
| `ads_quota_near` | warning | used in 24 hours at least 80 % of `daily_limit`, or refusals (Q41.1930) |
| `ads_stop_slow` | critical | a stop is not `done` and one of these holds: 180 minutes have passed; 60 minutes have passed and `confirmed` has not grown for 30; `keyOff` or `closed` is above 0 for 30 minutes. The params are the numbers of Q41.1922, so "not read" is said and not hidden. Judged also while the pass is off |
| `ads_exposure_near` | warning | the sum is at least 90 % of the ceiling |
| `ads_overview_stale` | warning | the pass is on, and the later of `last_walk_began_at` and `on_since` is older than 90 minutes |

"Has not grown" is kept in the alert part's own cursor of `job_cursors` (`confirmed` and since
when). A rule has one severity (`fleet/alerts.ts`), hence two for version ends. No new alarm code is
made: the closed list stays TADS's.

### Procedures

**Q41.1940 Thirteen procedures.** Five read, eight change something. Contracts
`advertising/overview.ts` and `advertising/platforms.ts` of `packages/api-contract-admin`; handlers
of the same names. All `adminProcedure(...)`, so `admin.core` and a second factor as everywhere. The
permission `advertising.read` has `owner` and `support`; `advertising.manage` and
`advertising.money` have `owner`. No permission is added.

| Procedure | Permission | Input → output |
| --- | --- | --- |
| `overview.summary` | read | `{}` → Q41.1941 |
| `overview.tenants` | read | `{ health?, reason?, state?, platform?, search?, sort: 'exposure' \| 'spent' \| 'health', cursor?, limit? }` → `{ rows, nextCursor }`, at most 100 |
| `overview.switch` | manage | `{ tenantId?, on, reason }` → `{ changed, on }` |
| `changes.all` | read | `{ platform?, state?, cursor?, limit? }` → `{ rows, nextCursor }`, newest first, at most 100 |
| `alarms.list` | read | `{ code?, platform?, tenantId?, days?, cursor?, limit? }` (days 1 to 30, else 2) → `{ rows: { day, tenantId, tenantName, platform, code, count }[], nextCursor }` |
| `platforms.list` | read | `{}` → Q41.1932 |
| `platforms.stop` | manage | `{ platform, reason }` → `{ changed, tenants }` |
| `platforms.start` | manage | `{ platform, stoppedAt, reason }` → `{ changed, tenants }` or `stale` |
| `platforms.seal` | money | `{ platform, on: true, whileRunning?, reason }` → `{ changed, tenants }` or `still_running`; `{ platform, on: false, sealedAt, reason }` → the same or `stale` |
| `platforms.closeBreaker` | money | `{ platform, breakerUntil, seenAt, reason }` → `{ changed }` or `stale` |
| `platforms.setSwitch`, `platforms.setFacts` | manage | Q41.1924 → `{ changed }` or `stale`; `{ platform, versionEndsOn, dailyLimit, checked, note? }` → the facts |
| `exposure.set` | money | `{ maxUsdCents \| null, fromUsdCents \| null, confirmLarge?, reason }` → `{ maxUsdCents, sumUsdCents, freeUsdCents }` |

- `changes.all` rows: `tenantId`, `tenantName` and the columns of `ads_change_index`. For reason
  with figures, texts and the guard's sums staff open the change with TADS's `changes.list` for that
  tenant; to approve, reject or undo they call `changes.decide` and `changes.undo` with the
  `tenantId` of the row. TADO adds no second way to steer (Q41.12).
- Reads are in `READ_ONLY_PROCEDURES`. A cursor that cannot be read: `VALIDATION`, `invalid_cursor`.
  Cursors are keys (`<sort value>|<tenant id>[|<change id>]`), never offsets; times keep their
  microseconds, as in `tenants.list`; the sort `health` uses `health_rank`, worst first. Tenant
  names come from `platform.tenants` in the same query, both being platform tables; closed tenants
  are left out.
- `search` compares the name and the subdomain as `tenants.list` does.
- Every list has `refreshedAt` per row and `overview.summary` has the oldest one, so nobody takes
  an old number for a new one. The live state of one tenant is TADS's `tenant.get`.

**Q41.1941 The summary.** `{ off, refreshedAt: { oldest, newest }, tenants: { byState, byHealth },
reasons: { code, tenants }[], money: { budgetUsdCents, spentUsdCents, tenantsWithoutRate },
exposure: { sumUsdCents, maxUsdCents, updatedAt }, alarms: { code, tenants, count }[] (today and
yesterday), tasks: { staff, tenant, oldestStaffAt }, stopped: string[], automations, tests }`.
`sumUsdCents` is read from `ads_exposure` itself, not from the overview. The last two: Q41.1945.
Policy strikes over tenants (`docs/plan/RISKS.md`) are the alarm code `policy` here.

**Q41.1942 No page asks the tenants.** No read procedure of this track calls `getTenantDb` or any
function that takes a `TenantDb`; the handlers' files may not import it, and a test counts the
transactions of schema `tenant` per call: 0. At most 12 SQL statements per call, whatever the number
of tenants.

**Q41.1945 Versions, tests and returns.** (the owner's plan of 22 December 2026: "the staff overview
also shows versions, tests and returns".) A return is a version that was put back by itself or by
staff. TADO shows only numbers, read from platform tables, and never lists or steers:
- `automations: { key, inUse, replacedAt, returns30d }[] | null`, from `platform.automations` and
  `platform.automation_events` of part 44 (TSI1), for the automations of advertising. Listing and
  putting back are its procedures `automations.*`.
- `tests: { running, waits, watching, returned30d } | null`, from `platform.experiment_index` of
  part 43 (`tenant_id, test_id, kind, state, outcome, rev, updated_at`; one row per tenant test,
  codes only), rows of the kind `ads.text`: by `state`, and `outcome` `returned` in the last 30
  days. `tests_running` of an overview row is the same count for one tenant. TADX makes no table of
  its own for this: `tenant.ads_tests` of the design is not made, its `tenant.ads_text_tries` is the
  tenant's. From the number staff go to TADX's `tests.list` for one tenant (`tests.start`,
  `tests.stop`, `tests.worked` beside it).

A source that is not in `main`: null, never an empty list. TADOS12 connects what is there; for the
rest it leaves one line in the hand-over of `docs/BUILD_REPORT.md` that names the file and the
member the later track fills.

### Proof

**Q41.1950 Permissions and isolation.** Cases are written before the handlers.
1. Rows of the staff matrix (`packages/server-admin/test/staff-roles/matrix.test.ts`) for all
   thirteen: `owner`, `support`, a role with each single permission, none, no session, no second
   factor. `support` may read and change nothing; `manage` cannot seal, close a breaker or set the
   ceiling; `money` alone cannot stop.
2. A tenant's user and an API key reach none of them; the client app's contract does not know them.
3. No answer holds a lead value, ad text, credential, platform message or free text of a tenant: the
   marks of Q41.1904 again, over every answer.
4. The pass reads tenant A and writes rows of A only, also with the pages of two ticks mixed; the
   client role is refused on all seven tables; K1 and K2 pass.
5. Staff code stays in the four staff packages (`pnpm check`).

**Q41.1951 Measured.** `node tools/kpi/ads-overview.mjs --only <id> [--gate]`, database
`erp_perf`, harness as `tools/kpi/fleet.mjs` (a real `createAdminApp`, 5 warm-ups, 60 runs, query
plans checked). The seed extends `tools/perf/fleet-seed.ts`: 5,000 tenants, 2 accounts and 5
campaigns each, a month of figures, 1,000,000 index rows, 20,000 tasks, 150,000 alarm rows. It
cleans up after itself, also when killed.

**Q41.1952 Documents.** `docs/ARCHITECTURE.md` (the pass, "one implementation of the switches");
`docs/RUNBOOK.md` ("Stop a platform or everything": what happens in which minute; that the worker
must run; how to read `toCheck`, `confirmed`, `notRead`; that a stop pauses **our** campaigns only
and what a person runs in a connected account goes on; what to do for a tenant whose key is off;
stop or seal; each alert of Q41.1933; the pass off); `docs/HOWTO.md` ("Add a number to the
advertising overview"); `docs/THREAT_MODEL.md` one row; `docs/DECISIONS.md`, `docs/BUILD_REPORT.md`,
`docs/KPI_LOG.md`, `autobuild/UI_DEFERRED.md`; `docs/HUMAN_TODO.md` lines `41-TADO-1` (set the
exposure ceiling; it names the existing line on it and does not repeat it) and `41-TADO-2` (look at
the version pages of Meta, Microsoft and TikTok, 10 minutes, every 4 months).

## KPIs of this track

KAD32 to KAD35 are TADO's; KAD18 to KAD25 belong to TADI, TADV and TADM, KAD26 to KAD31 to the five
bindings, KAD36 to KAD42 to TADC and TADX.

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD32 pages at 5,000 tenants | p95 of `overview.summary`, `overview.tenants` (each sort, a filter, page 2, a search), `changes.all` (no filter, platform, state, both with a rare pair; page 50), `alarms.list`, `platforms.list`: at most 200 ms each; 0 transactions on tenant schemas; no plan reads all index rows. At 50,000 tenants: recorded | `node tools/kpi/ads-overview.mjs --only KAD32 --gate` |
| KAD33 the pass | All 5,000 advertising tenants renewed in 15 ticks of one minute with 8 seconds each (the cron's worst case) beside the health pass, whose KF2 still passes; **the same again with a stop for all standing and 50 tenants that can never be paused**: in at most 30 ticks, and none starves; no tick over its budget, also with 20 tenants whose reading hangs; with a kill at 200 random points and with two passes at once: no row wrong, none older than 45 minutes (without a stop), 0 index rows missing or in an old state after the next pass | `… --only KAD33 --gate`; `pnpm kpi:fleet --gate` |
| KAD34 a stop for all | Transaction at most 2 seconds with 5,000 tenants; killed at 100 random points: stop, wakes and audit row all there or none; 0 raises whose reading of the stop came after the commit, and every other one gets its pause; a stop beside `deleteTenant` fails neither; all 5,000 handed out by `ads_due_tenants` in at most 6 runs of 1,000, the 500 with the most money in the first; the time is recorded. **`done` is never true while something of ours is active or in flight**, one case per path: (1) the moment of the stop; (2) a tenant nobody has read; (3) a first campaign newer than the last pass; (4) an unreadable and a slow tenant; (5) a raise `sending` and one `unknown`; (6) a tenant switched off, and the whole pass off; (7) normal watches falling due all the time, and a stop that stands still: `ads_stop_slow` opens; (8) a tenant without the key; (9) a campaign switched on after `confirmed`: the one path on which `done` may stay true, for at most 150 minutes after the last reading of structure that saw it paused; (10) active at the simulated platform, paused in the mirror; (11) a claim that saw no stop and commits after the reading; (12) a change recorded between two statements of the reading (proven in `read-tenant.test.ts`, not as a stop's case); (13) `all` with one platform confirmed and a route of another released with campaigns running; (14) a closed tenant with something running; (15) confirmed, then the pass and that tenant switched off for 2 hours | `… --only KAD34 --gate` |
| KAD35 the app's normal pages | p95 of the home page and `records.list` at most 1.05 × while the pass runs; 0 queries of this track in both; no file of this track in the client bundle | `… --only KAD35 --gate`; `pnpm kpi:k6 --gate` |
| KAD13 leaks; K1, K2, K4 | 0; pass; not worse than at the start | `pnpm verify`; `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |
| Off without a deployment | After `overview.switch` off: 0 tenant databases opened from the next tick on, for one tenant and for all, but for the walk of a standing stop; pages and stops still work | a case of KAD33's run |

Each result goes to `autobuild/kpi.json` and `docs/KPI_LOG.md` with its seed.

## What changes for people using the app

Nothing for tenants. Staff get procedures and alerts, no screen. "Deploy:" line: "migrations 4180,
4181 and 4182 run; no variable is needed; the pass opens no tenant's database until a tenant holds
the key `advertising.core`".

## Frozen clauses changed

None expected; no client function and no permission is added. If a file under
`packages/*/test/contract/` or `docs/contracts/` must change for a list that grows, the clause and
the reason go to `docs/DECISIONS.md`, `pnpm contract:record` runs, and an independent review
follows.

## Out of scope

- Everything in "What the staff side already gets from other tracks".
- Any screen; any call to a platform; the live checks (the bindings' commands, run by staff).
- What happens inside a tenant on a stop, a seal or an open breaker: TADS.
- The mode of all tenants at once: a stop, `policies.switch` and `planner.switch` cover what staff
  need for all; one mode for all would overwrite choices made per tenant.
- Lead finding's share, prices and rules for staff: part 39 (TLFM).
- Listing and putting back versions: part 44. Tests: TADX.
- The daily count of operations by kind: the platforms count requests in their own ways; ours is the
  number of requests we sent.

**The points of `NOTES.md` section 8 that touch this track**

| Point | Answer |
| --- | --- |
| TADS: exposure, breaker, seal and platform stop are TADO's; no ceiling, no managed spending | Q41.1920 to Q41.1923 |
| TADS: `registerPlatformStop` blocks pauses too; it is the seal | Q41.1920, `sealPlatform`; two words, two procedures |
| TADT: Promote, Branded Mission and GMV Max are not seen below account level, or not at all | `unlisted_minor`, reason `spend_unlisted`, `blindSpots`. What no level shows appears only in the platform's invoice: TADM's `invoices.*` |
| TADT: Smart+ needs an approval per account; TADM's tasks | `tasks.list` |
| TADL: LinkedIn wants two texts shown to advertisers ("TADS or TADO") | TADS builds the terms and its deferred-screen line has them; nothing here |
| TADK: a raise that "waits for the month to turn" is no failure | `wait_reason` is in the index; it counts neither in `failed_day` nor in health |
| TADP, TADA: their alarm codes; alarms of all tenants on one page | `alarms.list`, `tasks.list` |
| TADI: `scope_lost`, `leads.releaseScope` | `alarms.list`; the procedure is TADI's |
| TADV, TADI, TADC: a staff procedure for their switches | Q41.1924 |
| Part 44: TADO shows versions, tests and returns | Q41.1945 |
| TADM: one `setAdsAlarm` listener per process | TADO registers none; it reads the tables |
| TADY: `setFundsAlarm` does not write `ads_alarms` | Found as tasks; the summary counts tasks |

**The decisions of the evening of 22 December 2026:** (a) the share of lead finding: Q41.1907;
(b) no lead finding with a connected account: there too; (c) TADY's `paidDays` and the ledger kind
`shared`: not read here, `summary` has them in `leftMinor`; (d) lines in TADS's lists: TADO needs
none; (e) a running ad replaced because a fact was archived: it is a change like others and stands
in the index with its reason code.

## Decisions taken by default

1. **A pass on the staff side instead of writes from the client's jobs.** Writes from TADS's
   transactions would be fresher, but would add a platform write to the money path, a definer
   function per write and code outside the staff packages. Up to 15 minutes is enough for an
   overview; one tenant is live in `tenant.get`, and stops do not wait for the pass.
2. **`changes.all` beside `changes.list`.** The design gives `changes.list` an optional `tenantId`.
   One name with two row shapes and two sources would be read wrongly.
3. **`overview.summary` and `overview.tenants`** instead of one `overview`.
4. **Only ids and codes in the index, no amounts.** Figures and texts stay in the tenant's schema.
5. **Seal, breaker and ceiling need `advertising.money`.** Sealing also stops the pauses; closing a
   breaker after `over_limit` lets money flow again. Stop and start stay with `manage` (design 8.2).
6. **The wake is one statement in the stop's transaction** and not `ads_due_put` in pages of 100
   (design and Q41.1141 of TADS): what dies half-way must not leave tenants unpaused. TADSS19b does
   it so now.
7. **The ceiling asks twice for more than double.** The design has the same worry for budgets (4.9).
8. **`ads_quota_slots`**: the design names quota, and no table keeps it longer than an hour.
9. **`ads_platform_facts`**: three of five vendors name no end in our constants; without a place to
   enter one, "version ends" would be silent for them.
10. **The wire packages are imported by `packages/server-admin`** for two constants. Through
    TADS's bindings they would be missing until each binding is merged.
11. **Funds as TADY's summary gives them.** Spending reported and not yet booked is not taken off;
    `tenant.get` does that.
12. **The walk of a stop runs while the pass is off** (the chain session left the choice between
    that and an alert "not known"): a stop is the one time when the numbers must not be missing.
13. **A tenant that is not active is counted apart** (`closed`) and holds up `done` while something
    of it is not confirmed. No job of ours can pause it, so it alerts; `tenants.close` refuses while
    advertisements may run (TADS), so it should be 0.
14. **19 steps instead of 9.** The design has no step for the check of what was merged, the cases
    before the code, the change index apart from the overview, quota, alerts, the measurement at
    5,000 tenants, how far a stop is, versions and tests, and the documents. The step "task list"
    fell away.

## Screens for later

Not built (builder rule 16). TADOS19 copies these lines to `autobuild/UI_DEFERRED.md`.

| Screen | Must do | Procedures |
| --- | --- | --- |
| Staff: Overview | All tenants: state, budget, spending, funds, share of lead finding, exposure, health with reasons, how old; stop one, a platform, all; how far a stop is; the ceiling | `overview.*`, `platforms.*`, `exposure.set`, `tenant.stop`, `tenant.start` |
| Staff: Changes | Over all tenants; open one with reason, figures, guard's sums; approve, reject, undo | `changes.all`, `changes.list`, `changes.decide`, `changes.undo` |
| Staff: Alarms | Per day, code, platform, tenant; from there to the task | `alarms.list`, `tasks.list` |
| Staff: Manager accounts | Beside TADH's health: quota, version ends, stop, seal, breaker | `managers.list`, `platforms.list`, `platforms.setFacts` |

## Step outline

Models as the owner's plan of 22 December 2026 says (`autobuild/COORDINATION.md` section 13, on
`claude/fervent-bell-si90zv` and not yet in `main`): a build step in one package with its tests
named: `sonnet`, medium; across packages, on the database, on concurrency, or one that failed once:
`opus`, high; every review by an agent that did not see the work: `opus`, high. **"Fable"** means a
review on Fable, high, in place of it, on the question named and nothing else; when no Fable review
may start, it is done on `opus` and written to `autobuild/FABLE_OWED.md`. Every step passes its own
command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and reports
`Verify: exit 0` (`autobuild/CHAIN_C.md`, difference 8). `T` is `pnpm test
packages/server-admin/test/advertising/overview`. No step is longer than about 770 lines.

"Free" steps need nothing that is missing from `main` and can be built in an early start.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADOS01 | Check what was merged | docs | The names of "Where the track starts", the shared-file table, which optional tracks are there; differences in `docs/DECISIONS.md`. Proven by `node tools/verify.mjs --only check` | `sonnet` medium | none | the needs |
| TADOS02 | Cases first (**free**) | test | `test/advertising/overview/cases/`: 40 states of a tenant with the health and reasons worked out by hand; the switch cases (each command, twice, `all`, a kill, an old `stoppedAt`, `sealedAt`, `breakerUntil`); the fifteen paths of KAD34 with the numbers of Q41.1922 worked out by hand; the permission rows. Proven by `T` (the reader of the cases) | `opus` high | `opus` high | Q41.1911, Q41.1920, Q41.1922, Q41.1950 |
| TADOS03 | Platform tables (**free**) | build | `4180`, schema, `RESTORE_OUTSIDE`, the delete test, rights. Proven by `pnpm db:migrate` twice, `pnpm test packages/db packages/server-admin/test/restore packages/server-admin/test/export-delete`, `pnpm kpi:k1 --gate` | `opus` high | `opus` high | Q41.1901, Q41.1903 |
| TADOS04 | Health (**free**) | build | `advertising/health.ts` against the cases. Proven by `T` | `sonnet` medium | `opus` high | Q41.1911 |
| TADOS05 | Quota | build | `fleet/ads-quota.ts`, kills and repeats, gaps. Needs TADH only. Proven by `T`, `pnpm test packages/server-admin/test/fleet` | `opus` high | `opus` high | Q41.1930 |
| TADOS06 | Version ends | build | `advertising/versions.ts`, `advertising/error-codes.ts`, the dependency lines. Needs the five wires. Proven by `T`, `pnpm check` | `sonnet` medium | `opus` high | Q41.1931, Q41.1910 (error codes) |
| TADOS07 | Reading one tenant | build | `4181`, `4182`; `advertising/read-tenant.ts`; at most 8 statements of its own; no lock; equal to `adsReport` to the last unit. Proven by `T`, `pnpm db:migrate` | `opus` high | `opus` high | Q41.1902, Q41.1904, Q41.1906, Q41.1907 |
| TADOS08 | The pass | build | `fleet/ads-overview.ts`, the lines in `tick.ts`, writing, a slow tenant, off, `last_walk_began_at`. Proven by `T`, `pnpm test packages/server-admin/test/fleet` | `opus` high | `opus` high | Q41.1905, Q41.1908, Q41.1909, Q41.1912 |
| TADOS09 | The change index | build | Its part of the pass, late commits, 1,500 changes of one instant, every transition moves `updated_at`, keeping. Proven by `T` | `opus` high | `opus` high | Q41.1910 |
| TADOS10 | The switches | build | Q41.1920 in TADS's module, the ranking, `setSwitch` for the columns that are in `main`. Proven by `T`, `pnpm test tools/test/ads-platform-switch.test.ts` unchanged | `opus` high | `opus` high; the Fable review comes with TADOS11 | Q41.1920, Q41.1921, Q41.1923 to Q41.1925 |
| TADOS11 | How far a stop is | build | `advertising/stop-progress.ts` (the numbers, one platform query), the walk in `fleet/ads-overview.ts`, tenants that are not active, against the fifteen paths. Proven by `T`, `pnpm test packages/server-admin/test/fleet` | `opus` high | **Fable** (money), over TADOS10 and TADOS11: can a stop read as done while something of ours can still spend; can it commit without its wakes or leave a tenant out; can a ceiling be raised, or a newer stop, seal or breaker be ended, by an old page or a retry; does the wake keep the rule of `ads_due` | Q41.1922 |
| TADOS12 | Versions, tests, returns | build | Q41.1945 for what is in `main`, null and the hand-over line for the rest. Proven by `T` | `opus` high | `opus` high | Q41.1945 |
| TADOS13 | Read procedures | build | Contracts and handlers of the five reads, cursors, `READ_ONLY_PROCEDURES`. Proven by `T`, `pnpm test packages/api-contract-admin` | `opus` high | `opus` high | Q41.1932, Q41.1940 to Q41.1942 |
| TADOS14 | Changing procedures | build | The eight others, audit rows, matrix rows, the two calls of `renewTenant`. Proven by `T`, `pnpm test packages/server-admin/test/staff-roles`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | `opus` high | **Fable** (permissions), over TADOS13, TADOS14 and the writing of TADOS07 to TADOS09 and TADOS11: who can call each of the thirteen with one right short; what an answer shows of a tenant that `advertising.read` should not; does a staff page or the pass write or read under a wrong tenant | Q41.1913, Q41.1925, Q41.1940, Q41.1950 |
| TADOS15 | Alert rules | build | `fleet/ads-platform-rules.ts`, texts; each opens and closes. Proven by `pnpm test packages/server-admin/test/fleet` | `sonnet` medium | `opus` high | Q41.1933 |
| TADOS16 | 5,000 tenants: the pages | test | The seed, `tools/kpi/ads-overview.mjs`, KAD32, KAD35. Proven by the two commands with `--gate` | `opus` high | `opus` high | Q41.1942, Q41.1951 |
| TADOS17 | 5,000 tenants: pass and stop | test | KAD33, KAD34 with kills. Proven by the two commands with `--gate`, `pnpm kpi:fleet --gate` | `opus` high | `opus` high | Q41.1909, Q41.1921, Q41.1951 |
| TADOS18 | Break it | harden | By an agent that did not see the work: marks in every column, mixed ticks, tenants deleted in the middle, each procedure one right short; faults fixed at the cause. Proven by `T`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | `opus` high | `opus` high | Q41.1904, Q41.1950 |
| TADOS19 | Licences, acceptance, documents | accept | `THIRD_PARTY.md` if anything was copied; `pnpm check:licences`; `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`; one full `pnpm verify`; all KPIs against the start; Q41.1952. Proven by `pnpm verify` | `sonnet` medium | none | Q41.1952, all |

**Order.** Free: TADOS02, TADOS03, then TADOS04. TADOS01 comes when TADM is in `main`; TADOS05 and
TADOS06 need only TADH and the wires and may come before it. Then TADOS07, TADOS08, TADOS09, and so
on in the order of the table. A track that reaches `main` after TADOS12 is connected by its own
session, by the line of the hand-over.

**Asked of other tracks; no step waits for them.** TADS: under a stop a watch reads structure once
when its pauses are out, and every 60 minutes (without it `done` comes hours late); every write to
`ads_platforms` sets `updated_at`, `ads_breaker_open` also when it is open already. **Agreed and
checked by TADOS01:** the order of `due_at`, `dueLimit` 1,000 for the watch schedule, one importable
function for the switches, `look?` in `BudgetSharePort`; and, agreed but not in TADS's briefs at
`e9f32712`, no reads before the pauses are out and a repeated stop that wakes again. If the merged
code lacks one of these two: the wake is TADOS10's to add; the order of the reads goes to the chain
session, and a stop takes longer until then.

**Reuse** (builder rule 14): `claimPage`, `claimSlot`, `mapLimit` of `fleet/`, `defineAlertRule`,
the cursor form of `tenants.list`, `context.audit.record`, the harness of `tools/perf`. No new
package is needed.

## Corrections from the plan review

Made on 23 December 2026, before the first step; the text above already has them. Where the step outline
and `autobuild/plan.json` differ, the plan wins.

| No. | Where | What |
| --- | --- | --- |
| S1 | Q41.1922, Q41.1906 | A route `kept_closed` stays in the set of a stop; `campaigns` and `in_flight` count our objects and changes in closed accounts too |
| S2 | Q41.1922 | A route released before the stop is in the set until a reading later than `released_at` |
| S3 | Q41.1922, KAD34 | The answer of the platform ages too: 150 minutes; the walk reads again after 45 minutes instead of 60; how long path 9 may read as done |
| S4 | Q41.1901, Q41.1922 | A pair without an open account: which `structure_at`, when it is confirmed, when it leaves the set. New columns `open_accounts`, `quiet_since` |
| S5 | Q41.1901, Q41.1908 | What may be null; comparisons are `is null or <`; a tenant that could never be read has a row |
| S6 | Q41.1901, Q41.1906 | `ceiling_default`; the ceiling in the row's currency |
| S7 | Q41.1908 | An unreadable tenant is still judged by what platform tables say |
| S8 | Q41.1911 | The comparison of `runs_though_stopped`; an account that never had a figure |
| P2 | Step outline | TADOS02 is TADOS02a (types, health, reader) and TADOS02b (stops, switches, permissions); TADOS04 needs 02a; TADOS10, 11, 14 need 02b |
| P8 | Step outline | TADOS01 has kind `integrate` (the run stops for corrections of the briefs), answers a fixed list of questions, and waits for TADG and TADB too |
| P9 | Step outline, TADOS19 | One full `pnpm verify`, by the gate, because the suite `verify` of `accept:run` ends after 1,000 s; an Opus review of the texts people act on |
| P10 | Q41.1930, Q41.1940 | `daily_limit` and TADR's `dailyRequests` (Q41.2209) are one number: whichever track is later reads the other's. If TADR is in `main` first, the column here stays unused |
