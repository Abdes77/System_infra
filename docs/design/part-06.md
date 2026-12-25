# Design of part 6: live updates (S3), tenant limits (S4), plans, trials and billing stages (F16)

Part 6 of `docs/plan/BUILD_ORDER.md`. Four tracks, each with its own spec:

| Track | Work | Needs | Spec | Numbers |
| --- | --- | --- | --- | --- |
| T06A | S3: colleagues' changes appear within 15 seconds | T01A, T02A | `autobuild/archive/T06A/SPEC.md` | `0600` to `0619` |
| T06C | S4: one tenant cannot slow the others | T01A, T02A | `autobuild/archive/T06C/SPEC.md` | `0620` to `0639` |
| T06B | F16: plans, trials, non-payment stages, plan and seat changes | T01A, T01C, T02A | `autobuild/archive/T06B/SPEC.md` | `0640` to `0669` |
| T06D | F16, usage part: AI use beyond the allowance is billed | T06B, T06C | `autobuild/archive/T06D/SPEC.md` | `0670` to `0679` |

Requirement ids are `Q6.1` to `Q6.53`. The code was read on branch `claude/final-build` (the MVP;
parts 0 to 2 not merged yet). Where this design builds on parts 1 and 2 it uses the names of
`docs/design/part-01.md` and `docs/design/part-02.md`.

Words used below. A **poll** is one request of the browser that asks "what changed since my last
question". A **cursor** is the short text the server gives with each answer and the browser sends
back with the next poll; it marks how far the browser has read. A **transaction number** is the
number PostgreSQL gives every writing transaction (`pg_current_xact_id()`). The **horizon** is the
lowest transaction number that is still running (`pg_snapshot_xmin(pg_current_snapshot())`):
every transaction below it has ended. A **bucket** is a counter that refills at a fixed rate and
is used to limit requests. A **quota** is a ceiling on a stored amount (records, bytes, AI tokens).

## 1. What part 6 delivers, and what stays out

**T06A (S3).**
- Every write writes, in its own transaction, one row per changed record into `tenant.change_log`
  (no field values) and one row into `feed.ticks`.
- Procedure `changes.since`: what changed since a cursor. It never skips a change. When nothing
  changed it is answered from the memory of the API process, without a query on the tenant database.
- The browser polls every 15 seconds (60 when idle, never when hidden), one poller for all tabs,
  and re-reads only what is on screen and changed. The 30-second re-read of every query stops for
  tenants with the feature key `changes.feed`.
- Totals are kept in the memory of the record store for at most 60 seconds, shared only between
  callers with the same access rule.
- Stays out: server push (SSE, the upgrade path of decision 013); offline data and instant start
  (part 13, F17); the bell of part 7 (it gets the hook `subject`, T07A wires it); realtime
  co-editing (part 21).

**T06C (S4).**
- Request limits per tenant, per user and (for part 9) per API key, with the three `RateLimit-*`
  headers and `429` with `Retry-After`.
- A cap on tenant transactions running at once, per tenant and API process.
- CSV imports run as a `bulk` job in slices; each row is written once, also after a crash.
- Quotas on record count, stored bytes and AI tokens per month.
- All limits are measured first and refuse nothing until `LIMITS_ENFORCE=1` (two weeks, an owner
  step). Staff see who is over, and raise limits per tenant with the existing `overrides.setLimit`.
- Stays out: limits at the front door (a setting of the host, section 8); a shared counter store
  (Redis; the interface is there); the storage quota's call site when T03 is not merged (a check
  makes the later track add one line, section 10); mass update of records (no such procedure
  exists; the rule and helper are there for the part that adds one).

**T06B (F16).**
- Plans are data that staff manage: create, edit features and limits, retire, assign.
- Free trials only where staff made an offer (a campaign code, a plan, or one prospect's address),
  with a length and "card needed or not". A trial without card starts only after the address is
  proven with a six-digit code.
- Six billing states (`trialing`, `active`, `past_due`, `restricted`, `shut`, `closed`), computed
  from dates; the stage rules are rows of `platform.billing_policy`, per plan or per tenant;
  time-boxed overrides carry a reason.
- A trial that ends unpaid: read-only for 30 days, then closed.
- The person responsible for payment changes plan and seats in the app, with the price shown
  first; the change acts within 60 seconds.
- The platform's own reminder emails on days 0, 3, 7 and 12 of a failed payment, and before a
  trial ends.
- Deleting a tenant cancels its Stripe subscriptions.
- Stays out: prices (open question C10); annual billing; deleting closed tenants automatically
  (S5, part 11; `docs/RUNBOOK.md` keeps the weekly manual step); invoices and tax (T01C); a
  second payment provider.

**T06D.** AI tokens beyond the plan's monthly allowance are stopped (T06C) or, on a plan that
allows it, reported to a Stripe meter and billed. Stays out: metering of API calls (part 9).

## 2. Design decisions

### 2.1 The split into four tracks

**Fork.** One track for S3 and S4 (as `autobuild/tracks.json` has it), or two. **Choice:** two.
S3 changes the write path (`packages/db/src/write-path.ts`), the record store's totals and
`packages/runtime/src/data`. S4 changes the request path (`packages/server/src/middleware/rpc.ts`),
`packages/db/src/tenant-db.ts` and the CSV procedures. They share no file except the lists named
in section 10.7, where each adds lines. **Rejected:** one track; it would be 25 steps long and
parts 9, 13, 20 and S6 would each wait for work they do not need.

**Fork.** Usage billing inside T06B, or its own track. **Choice:** its own track T06D. It needs
the quota of T06C and the Stripe code of T06B; inside T06B it would make all of F16 wait for S4.

**Why T01A is needed by T06A and T06C.** Every new client procedure names an `effect`
(`packages/api-contract/src/meta.ts`, T01A). Without it the poll would count as a change and be
refused in read-only mode.

### 2.2 S3: the cursor

**Fork.** A cursor on a sequence number, on time, or on the transaction number. **Choice:** the
transaction number with the horizon (decision 013). A poll with cursor `x` gets the rows with
`x <= txid < horizon` and the new cursor `horizon`. A transaction below the horizon has ended, so
its rows are visible; a transaction at or above it is delivered by a later poll. Nothing is
skipped and nothing is delivered twice. **Rejected:** a sequence or a timestamp: a slow
transaction commits rows with an old number after a newer one was already read.

**Fork.** The type of the column. **Choice:** `bigint`, filled by
`pg_current_xact_id()::text::bigint`. It is indexed and compared with ordinary operators.
**Rejected:** `xid8` as the column type: no gain, and its operator classes differ between versions.

**What a slow transaction does.** It holds the horizon back for every tenant of that database,
so changes arrive late, never lost. Part 2 limits a transaction to 5 seconds in the API and 30 in
the worker; the migrator writes no change log. KPI KF2 measures it with transactions held 20 seconds.

**The cursor text** is `v1.<database id>.<epoch>.<txid>.<issued at, seconds>`. It is not secret
and not signed: a forged cursor only makes the server read older rows of the caller's own tenant,
filtered by the caller's own rights. The server answers `reset: true` (the browser re-reads
everything on screen and starts with the new cursor) when: the text cannot be read; the database
id is not the tenant's; the epoch is not the tenant's; the cursor is older than 13 days (the log
keeps 14); the transaction number is above the horizon.

**The epoch** is a counter per tenant in `tenant.change_feed_epoch` (no row means 1). It is
raised by `pnpm feed:reset` after a restore or a failover (transaction numbers can repeat after
those) and by the move tool of S6 on the target database. **Rejected:** a counter per database
outside row-level security: a moved tenant needs its own.

### 2.3 S3: "nothing changed" from memory

**Fork.** How an API process knows that a tenant has no new change without asking the tenant
database for each poll. No role can read a tenant table across tenants (row-level security is
forced), so one query over `tenant.change_log` for all tenants is impossible.
**Choice:** a second table outside row-level security, **`feed.ticks`**: one row per write
transaction with the tenant id, the transaction number and the time, nothing else. `commitChange`
inserts it. An API process reads, at most once a second and only while polls arrive, the highest
number per tenant among ticks at or above its last horizon, and keeps them in a map. A poll whose
cursor is above the tenant's highest known number is answered from the map.
**Reason.** It is the "ask once a second for all active tenants" of decision 013 and follows the
pattern of `jobs.due` of part 2: a pointer table that holds tenant ids and no tenant data.
**Rejected:** (a) one row per tenant that every write updates: all writes of a tenant would wait
on one row lock. (b) A query per poll: one small query per open tab every 15 seconds on the tenant
database, which is the load the feed is there to remove. (c) `LISTEN/NOTIFY`: the API runs as
short-lived functions with pooled connections. (d) A function that bypasses row-level security:
it breaks the rule that no role reads tenant tables across tenants.
**What it exposes.** The client role can read that a tenant wrote, and when. It can already list
tenant ids (`platform_api.sweep_tenants`). This is a change to isolation and is reviewed.

**Safety net.** A memory answer does not renew the cursor. A cursor issued more than 300 seconds
ago is always answered from the database. So a lost tick (which cannot happen while the table is
written in the same transaction, but could after a failover to a standby that lags) delays a
change by at most 5 minutes.

**What a poll still costs.** The session check of every request: two queries on the platform
database (`packages/server/src/middleware/session.ts`). The usage counter is not written for a
poll (`changes.since` is not an API call of the customer). No statement on the tenant database,
no write anywhere. Caching the session check is a sign-in change and is not made here.

### 2.4 S3: keeping 14 days without creating or dropping tables at run time

**Fork.** Partitions by day, created and dropped by a job (DATA_MODEL), a plain table with a
delete job, or a fixed ring. **Choice:** a fixed ring. `tenant.change_log` is split by the column
`slot` = day number modulo 16 into 16 parts created by the migration. `feed.expire()` empties
(`truncate`) the two parts whose days are 14 and 15 days back; it is called from the every-minute
sweep and does nothing when they are empty. `feed.ticks` is a ring of 4 parts by hour.
**Reason.** No table is created or dropped while the app runs (the chain forbids drops), no
delete leaves dead rows behind, and a truncate is instant. Correctness does not depend on the
job: a reader filters by transaction number, and a cursor older than 13 days is refused.
**Rejected:** daily partitions (run-time DDL by a privileged job); delete in batches (vacuum
load that grows with volume).

### 2.5 S3: what the feed tells a caller

**Fork.** Changed ids of everything, or only what the caller may see. **Choice:** per record type
the caller's policy allows to `read`: the changed ids that `getMany` of the caller's own store
returns (at most 200), and `partial: true` when the list is not complete (more than 200, or some
changed id was not returned: deleted, or not the caller's to see). A type the caller may not read
is not named. More than 2,000 changed rows in the range give `all: true` and no types.
**Reason.** It is the copy rule of `docs/contracts/permissions.md` §5.2 plus one sentence: a
caller who may read a type learns that some row of it changed. Without that sentence a deleted
record could never leave another user's screen. **Rejected:** telling which ids were deleted (it
names ids the caller may never have seen); sending no ids at all (part 13 needs them to update
its local store).

**Configuration and rights.** Every answer carries `permissionsVersion` and `configVersion`
(the two numbers of `me.get`; decision 013 calls them epochs). The browser re-reads `me.get` when
either differs. No change-log row is written for them.

**Subjects.** An event may carry `feed: { subject, userId? }`. It gives a change-log row without
a record: "something of this kind changed", for everyone or for one user. Part 7 uses it for the
bell (`subject: 'inbox'`). The answer lists the subjects that changed for the caller.

### 2.6 S3: totals in memory

**Fork.** Where the 60-second memory of decision 013 lives and what its key is. **Choice:**
inside the record store (`packages/records/src/store/totals-memory.ts`). The key is the tenant,
the type, the query, and the access rule the store itself compiled for the caller: the `read`
rule after the caller's own values (such as the user id) are put in, and the hidden fields. Two
callers share a total only when all of that is equal. A rule that names the user gives each user
an own entry.
**Freshness.** An entry is used for at most 60 seconds. It is dropped earlier when the tenant's
tick moved and the entry is at least 5 seconds old. A request with `fresh: true` is always
computed; the browser sends it for 5 seconds after its own write, so a user sees an own change
in the totals at once. Equal requests that arrive together wait for one computation.
**Reason.** The key is made where the rule is applied, so it cannot drift from it.
**Rejected:** a memory in the server keyed by role ids (two roles can give the same rule, and one
role can give different rules per user); a table (decision 013 wants memory, and totals are cheap
to recompute).

### 2.7 S3: the browser

**Choice.** One poller per browser profile and tenant: the tab that holds the Web Lock
`erp.feed.<tenant id>` polls and sends each answer to the other tabs over the
`BroadcastChannel` of the same name. A tab asks for the lock only while it is visible and gives
it back when hidden. Without the two browser features a tab polls alone. Period: 15 seconds
after input in the last 2 minutes, else 60; the server's `pollSeconds` can only lengthen it
(`FEED_POLL_SECONDS`, the "coarser feed" fallback of decision 013). At once when the tab becomes
visible or the network returns. After an error: 30, 60, then 120 seconds, with ±10 % spread.
**On an answer.** For each named type: the lists and totals on screen are re-read; a record on
screen is re-read when its id is in `ids` or `partial` is true. A total is re-read at most once
per 60 seconds per query (the re-read is postponed to that mark). `all` or `reset`: everything on
screen. A hidden tab only marks its queries old and re-reads when it returns.
**Rejected:** a `SharedWorker` (no support in some mobile browsers; the lock gives the same
with less code).

### 2.8 S4: where the request limits are counted

**Fork.** A shared store (Redis), the database, or the memory of each API process. **Choice:**
memory, behind the interface `RateStore`, so a shared store can replace it. **Reason.** No Redis
account exists. A database row per request costs more than the request it limits. The limits
are there against runaway use, not for billing: `docs/REQUIREMENTS.md` section 9 says the
platform's own apps are not limited by plan. The cost: with `n` processes a tenant can reach `n`
times its limit. The database is protected by the cap of 2.9, which is exact because the
connection pool is per process too. **Rejected:** `platform_api.auth_counter_hit` per request
(a write per request).

**The headers.** `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` (seconds) on every
answer of `/api/rpc/*`, for the bucket with the least left; `Retry-After` on `429`. They are
written from memory of the IETF draft "RateLimit header fields for HTTP"; the step's builder
checks the current draft if it can be reached and otherwise keeps these three names.

### 2.9 S4: the cap on database work

**Choice.** `inTenantTransaction` (`packages/db/src/tenant-db.ts`) counts running transactions
per tenant for the role `client`. Above the tenant's `db.concurrent` (default 4; the pool has 10)
a transaction waits up to 2 seconds, then fails with `TenantBusyError` (`429 TENANT_BUSY`). A
transaction opened inside another of the same request does not take a second place
(`AsyncLocalStorage`), so nested use cannot block itself. The migrator and the admin role are
exempt. **Rejected:** a PostgreSQL connection limit per role (there is one role for all tenants).

### 2.10 S4: observe first

**Choice.** Every limit has two modes. In `observe` nothing is refused and nothing waits; each
time a limit would have acted, the metric `over.<limit key>` is added to `platform.usage_daily`
and the line `limit.over` is logged. In `enforce` the limit acts. The mode is `enforce` when the
tenant's limit `limits.enforce` is 1, `observe` when it is 0, and otherwise what the environment
variable `LIMITS_ENFORCE` says (unset = observe). **Reason.** BUILD_ORDER wants two weeks of
measuring; the per-tenant key lets staff enforce for one abusive tenant earlier, or spare one.

### 2.11 S4: imports

**Fork.** Leave the import in the request, or make it a job. **Choice:** a job on the `bulk`
queue (`records.import`). The request stores the parsed rows in `tenant.import_chunks` and
answers at once; the job writes rows through the record store with the importer's rights, 4
seconds at a time. **Each row exactly once:** a marker row in `tenant.import_done` is inserted in
the row's own write transaction by a pre-commit check; a marker that exists ends that write.
**Reason.** A 5,000-row import is 5,000 transactions inside one request today; on the `bulk`
queue it runs one tenant at a time and resumes after a crash. **Rejected:** one transaction per
1,000 rows (the record store writes one record per `commitChange`; one row per transaction is
inside the roadmap's limit of 1,000). `records.importCsv` stays for `dryRun` and for files of at
most 200 rows, unchanged.

### 2.12 S4: what a quota is measured against

**Choice.** `platform.usage_daily`, read through the new `platform_api.usage_now` and kept 60
seconds per process: the latest value of `records` and `storage_bytes`, the month's sum of
`ai_tokens`. The job `limits.measure` refreshes `records` and `seats` every 15 minutes for a
tenant that has a quota. **Reason.** The metrics exist (`usage-sweep.ts`; T03 adds
`storage_bytes`); a count per request would be a scan. A quota can be passed by what is written
between two measurements; an import checks its own row count before it starts.

### 2.13 F16: where the billing state comes from

**Fork.** A stored state that a job moves, or a state computed from dates on every read.
**Choice:** computed, as T01A does: `platform_api.billing_state(p_tenant_id)` reads the dates and
the policy; `platform_api.billing_stage` (T01A) keeps its name, its four stage names and its
columns, and its body becomes a call of `billing_state`. A stored copy
(`platform.tenant_billing.state`) is kept in step by `billing_advance` every 10 minutes; it is
used for lists, for closing a trial tenant and for the emails. **Reason.** Access must not depend
on a job having run. **Rejected:** stored only (a late job leaves an unpaid tenant open or a paid
one shut).

**Non-payment never closes a tenant** (`docs/REQUIREMENTS.md` section 9: the data is kept,
paying restores access). Only a trial that ended unpaid is closed, 30 days after its end.

### 2.14 F16: rules per plan and per tenant

**Choice.** `platform.billing_policy` rows hold the day counts, the reminder days and the
features that stay on in read-only. A tenant uses, in this order: the policy named in its
overrides, its plan's, `default`. The two per-tenant day columns of
`platform.tenant_overrides` (`grace_days`, T01A's `shut_days`) stay and win over the policy, but
lose their default and `not null`: a value equal to the old default becomes null, "use the
policy". Time-boxed overrides are the existing `grace_until` and `shut_until`, now with a reason.
**Rejected:** a policy copy per tenant (hundreds of rows to change when the owner changes a
default).

### 2.15 F16: trials

**Fork.** A trial without card as a Stripe subscription, or in the platform only. **Choice:**
platform only: `platform.tenant_billing.trial_ends_at`. No Stripe customer exists until the
tenant pays through Checkout. A trial with card is a Stripe subscription with a trial period
(`subscription_data[trial_period_days]`), and Stripe charges at its end. **Reason.** Fewer vendor
objects for visitors who never pay, and no Stripe behaviour to rely on for the unpaid end.
**Rejected:** card-less Stripe subscriptions that Stripe cancels.

**Abuse.** A card-less trial needs a proven address (six-digit code), one per address ever (a
prospect offer excepted), at most 3 from one network address in 24 hours, and the offer's
`max_uses`. During any trial the offer's `features_off` (default `domains.custom`) and `limits`
(default: no email to outside addresses, smaller AI, storage and API allowances) apply.

### 2.16 F16: plan and seat changes

**Choice.** The app calls Stripe's subscription update itself and shows the amount first
(`billing.preview`). An increase is invoiced at once, a decrease is credited on the next invoice.
The plan of a tenant follows the price of its subscription: the webhook
`customer.subscription.updated` and the answer of `billing.change` both call
`platform_api.tenant_set_plan`. **Rejected:** only the Stripe portal (it cannot show our plans'
features or check seats against members before the change).

### 2.17 Where the code differs from the plan documents

- DATA_MODEL: `change_log` "split by day". Built as a ring of 16 parts (2.4).
- DATA_MODEL: `billing_state` as its own table. Built as columns of `platform.tenant_billing`
  (one row per tenant exists there) and a function.
- Decision 013: "each API process asks once a second". Built as "at most once a second, while
  polls arrive": a function instance has no timer that outlives a request.
- Roadmap S4: "at the front door". Not built: it is a setting of the host (section 8).
- `packages/server/src/usage.ts` writes `usage_add` once per request. Polls are left out of it.

## 3. Data

All migrations add; nothing is dropped or renamed. No track of this part needs an online step:
the new tenant tables start empty, and the one mapping of existing rows (T06B) is a single
statement over `platform.tenant_billing` and `platform.tenant_overrides`, a row per tenant.

### 3.1 T06A: `packages/db/migrations/tenant/0600_change_feed.sql`

- Schema `feed`: `usage` to `erp_client` and `erp_admin`. Schema `feed_part`: no grant to any
  app role (the pattern of `tenant_part` in part 2).
- **`tenant.change_log`**, `partition by list (slot)`:

  | Column | Type | Meaning |
  | --- | --- | --- |
  | `tenant_id` | `uuid not null` | |
  | `slot` | `smallint not null default ((extract(epoch from now())::bigint / 86400) % 16)` | day number modulo 16 |
  | `id` | `uuid not null` | from `newId()` |
  | `txid` | `bigint not null default (pg_current_xact_id()::text::bigint)` | the writing transaction |
  | `type_id` | `uuid` | record type; null in a subject row |
  | `record_id` | `uuid` | record; null in a subject row |
  | `subject` | `text` | null in a record row; `^[a-z][a-z0-9_.]{0,39}$` |
  | `user_id` | `uuid` | only with `subject`: the one user the row is for; null = every member |
  | `kind` | `text not null` | `created`, `updated`, `deleted`, `restored` or `subject` |
  | `version` | `int` | the record's new version |
  | `at` | `timestamptz not null default now()` | |

  Primary key `(tenant_id, slot, id)`. Check: `(subject is null) = (type_id is not null and
  record_id is not null)`. Index `change_log_txid` on `(tenant_id, txid)`. Parts
  `feed_part.change_log_s00` to `_s15` (`for values in (n)`). `tenant_fn.protect` on the parent
  and on each part. `revoke update, delete` from `erp_client` and `erp_admin` (they keep
  `select` and `insert`).
- **`feed.ticks`**, `partition by list (slot)`: `slot smallint not null default
  ((extract(epoch from now())::bigint / 3600) % 4)`, `txid bigint not null default
  (pg_current_xact_id()::text::bigint)`, `tenant_id uuid not null`, `at timestamptz not null
  default now()`; primary key `(slot, txid, tenant_id)`; index `ticks_txid` on `(txid)`; parts
  `feed_part.ticks_s0` to `_s3`. No row-level security (it holds no tenant data). `grant insert,
  select` to `erp_client` and `erp_admin`; nothing else.
- **`tenant.change_feed_epoch`**: `tenant_id uuid primary key`, `epoch int not null default 1`,
  `bumped_at timestamptz not null default now()`; protected; app roles hold `select` only.
- **`feed.expire()`** `returns void`, `security definer`, owned by the migrator, `set search_path
  = pg_catalog`, `set lock_timeout = '1s'`: for the change-log parts of slots `(d + 1) % 16` and
  `(d + 2) % 16` (`d` = today's day number) and the tick parts of slots `(h + 1) % 4` and
  `(h + 2) % 4` (`h` = this hour's number), `truncate` the part if it holds a row. `execute` to
  `erp_client` and `erp_admin`.
- `packages/db/test/client-role.extras.json` gains `"USAGE on schema feed"`, `"INSERT, SELECT on
  feed.ticks"`, `"SELECT, INSERT on tenant.change_log"`, `"SELECT on tenant.change_feed_epoch"`,
  `"EXECUTE on feed.expire"`. `packages/db/test/tenant-rows.ts` gains row factories for
  `change_log` and `change_feed_epoch`. `tenant_fn.purge_tenant` reads the table list and so
  clears both; the test of the purge gains the two tables.
- Existing tenants: the log starts empty. A browser's first poll has no cursor and gets one.

### 3.2 T06C

**`packages/db/migrations/platform/0620_limits_usage.sql`**:
`platform_api.usage_now(p_tenant_id uuid) returns table (metric text, latest bigint, latest_day
date, month_sum bigint)`: one row per metric of the tenant in `platform.usage_daily` over the
last 35 days; `latest` is the value of the newest day, `month_sum` the sum from the first day of
the current month (UTC). `security definer`, `execute` to `erp_client` and `erp_admin`.
`PlatformApi` (`packages/db/src/contract.ts`, `platform-api.ts`) gains `usage_now`; the extras
file gains `"EXECUTE on platform_api.usage_now"`.

**`packages/db/migrations/tenant/0621_imports.sql`**, three protected tables:

- `tenant.imports`: `tenant_id uuid not null`, `id uuid not null`, `type_id uuid not null`,
  `mode text not null check (mode in ('create','upsert'))`, `status text not null default
  'queued' check (status in ('queued','running','done','failed','cancelled'))`, `header jsonb not
  null` (the header cells), `rows int not null`, `next_row int not null default 0`, `created int
  not null default 0`, `updated int not null default 0`, `failed int not null default 0`,
  `errors jsonb not null default '[]'` (the first 100, in the form `records.importCsv` returns),
  `created_by uuid not null`, `created_at timestamptz not null default now()`, `finished_at
  timestamptz`; primary key `(tenant_id, id)`; index `(tenant_id, created_at)`.
- `tenant.import_chunks`: `tenant_id`, `import_id uuid not null`, `seq int not null`,
  `first_row int not null`, `lines jsonb not null` (at most 500 rows, each an array of cell
  texts); primary key `(tenant_id, import_id, seq)`.
- `tenant.import_done`: `tenant_id`, `import_id uuid not null`, `row_no int not null`, `outcome
  text not null check (outcome in ('created','updated'))`; primary key `(tenant_id, import_id,
  row_no)`.

Extras: the four verbs on the three tables. Row factories for the three. Chunks and markers are
deleted by the slice that finishes the import; `imports` rows are deleted 30 days after
`finished_at` by `records.import.sweep`.

Existing tenants: nothing changes in their data. Limits act only in `enforce` mode.

### 3.3 T06B

**`packages/db/migrations/platform/0640_billing_plans.sql`**

- `platform.billing_policy`: `key text primary key check (key ~ '^[a-z][a-z0-9_-]{0,39}$')`,
  `name text not null`, `grace_days int not null default 14 check (grace_days between 0 and
  365)`, `shut_days int not null default 30 check (shut_days >= grace_days and shut_days <=
  730)`, `trial_readonly_days int not null default 30 check (trial_readonly_days between 0 and
  365)`, `reminder_days int[] not null default '{0,3,7,12}'`, `trial_reminder_days int[] not null
  default '{7,1}'` (days before a trial ends), `readonly_features text[]` (feature keys that stay
  on in `restricted`; null = all), `updated_at timestamptz not null default now()`, `updated_by
  uuid`. The migration inserts the row `default`.
- `platform.plans` gains: `status text not null default 'active' check (status in
  ('active','retired'))`, `public boolean not null default false`, `sort int not null default 0`,
  `description jsonb not null default '{}'` (a language map), `seat_min int not null default 1`,
  `seat_max int`, `billing_policy text references platform.billing_policy (key)`. The plan
  `standard` gets `public = true`.
- `platform.trial_offers`: `id uuid primary key`, `scope text not null check (scope in
  ('campaign','plan','prospect'))`, `code text unique check (code ~ '^[a-z0-9-]{4,40}$')`,
  `plan_key text not null references platform.plans (key)`, `email text` (lower case), `days int
  not null check (days between 1 and 90)`, `card_required boolean not null`, `features_off text[]
  not null default '{domains.custom}'`, `limits jsonb not null default '{"email.external":0,
  "ai.tokens_month":200000,"storage.bytes":1073741824,"rate.key":60}'`, `max_uses int`, `uses int
  not null default 0`, `valid_until timestamptz`, `status text not null default 'active' check
  (status in ('active','ended'))`, `created_by uuid not null`, `created_at timestamptz not null
  default now()`. Checks: `(scope = 'campaign') = (code is not null)`, `(scope = 'prospect') =
  (email is not null)`. Unique index on `(plan_key) where scope = 'plan' and status = 'active'`.
- `platform.trial_uses`: `id uuid primary key`, `offer_id uuid not null references
  platform.trial_offers (id)`, `email_hash text not null` (SHA-256 of the lower-cased address),
  `ip_hash text` (SHA-256 of the network address and `AUTH_SECRET`), `card_required boolean not
  null`, `tenant_id uuid`, `created_at timestamptz not null default now()`; indexes on
  `(email_hash)` and `(ip_hash, created_at)`.
- `platform.signups` gains `trial_offer_id uuid references platform.trial_offers (id)`; its
  status check is replaced by one that also allows `'trial'`.
- `platform.tenant_overrides` gains `billing_policy text references platform.billing_policy
  (key)`, `override_reason text`, `override_by uuid`, `override_at timestamptz`. `grace_days` and
  `shut_days` lose `not null` and their default; then `update … set grace_days = null where
  grace_days = 14` and `set shut_days = null where shut_days = 30`.

**`packages/db/migrations/platform/0641_billing_state.sql`**

- `platform.tenant_billing` gains `trial_ends_at timestamptz`, `trial_offer_id uuid references
  platform.trial_offers (id)`, `state text not null default 'active' check (state in
  ('trialing','active','past_due','restricted','shut','closed'))`, `state_since timestamptz not
  null default now()`.
- `platform.billing_notices`: `tenant_id uuid not null`, `key text not null`, `kind text not
  null`, `claimed_at timestamptz not null default now()`, `attempts int not null default 1`,
  `sent_at timestamptz`; primary key `(tenant_id, key)`.
- `platform_api.billing_state(p_tenant_id uuid) returns table (state text, stage text,
  trial_ends_at timestamptz, restricted_at timestamptz, shut_at timestamptz, close_at
  timestamptz, policy_key text, reminder_days int[], readonly_features text[], trial_features_off
  text[], trial_limits jsonb)`. With `p` the tenant's policy (2.14), `o` its overrides row, `b`
  its billing row, `s` its newest subscription in `auth.subscription` with status `active`,
  `trialing` or `past_due`, `f` its trial offer, the first rule that fits decides:
  1. The tenant's status is `closed`: state `closed`, stage `shut`.
  2. `b.past_due_since` is set: `restricted_at = coalesce(o.grace_until, b.past_due_since +
     coalesce(o.grace_days, p.grace_days) days)`; `shut_at = coalesce(o.shut_until, restricted_at
     + greatest(coalesce(o.shut_days, p.shut_days) - coalesce(o.grace_days, p.grace_days), 0)
     days)` (T01A's formulas with the policy behind them). Before `restricted_at`: `past_due`,
     stage `past_due`. Before `shut_at`: `restricted`, stage `restricted`. After: `shut`, stage
     `shut`. `close_at` is null.
  3. `b.trial_ends_at` is set and `s` does not exist (a trial without card): before
     `b.trial_ends_at`: `trialing`, stage `ok`. Then `restricted_at = b.trial_ends_at`,
     `close_at = coalesce(o.shut_until, b.trial_ends_at + p.trial_readonly_days days)`: before
     `close_at`: `restricted`, stage `restricted`; after: `closed`, stage `shut`.
  4. `s.status = 'trialing'`: `trialing`, stage `ok`, `trial_ends_at = s.trial_end`.
  5. Otherwise `active`, stage `ok`.
  `trial_features_off` and `trial_limits` are `f`'s columns in state `trialing`, else null.
- `platform_api.billing_stage(p_tenant_id uuid)` (T01A): same name, columns and stage names; the
  body becomes `select stage, restricted_at, shut_at from platform_api.billing_state(…)`.
- `platform_api.billing_advance(p_limit int) returns table (tenant_id uuid, from_state text,
  to_state text)`: for at most `p_limit` tenants whose computed state differs from
  `tenant_billing.state`: stores the state and `state_since`; when the computed state is `closed`
  and the tenant's status is `active`, sets `platform.tenants.status = 'closed'`, `closed_at =
  now()`. Returns what it changed.
- `platform_api.billing_notices_claim(p_limit int) returns table (tenant_id uuid, key text, kind
  text)`: inserts and returns the notices that are due and have no row, and returns again (with
  `attempts + 1`, at most 3) rows claimed more than an hour ago without `sent_at`. Due notices:
  `payment_failed` on each day `n` of `reminder_days` once `past_due_since + n days` has passed
  (key `past_due:<date of past_due_since>:d<n>`; only the newest passed day is claimed, older
  ones are inserted as sent); `trial_ending` on each day of `trial_reminder_days` before the end
  (key `trial:<date of the end>:b<n>`); and one each for entering `restricted`, `shut` and
  `closed` (key `<state>:<date of state_since>`).
- `platform_api.billing_notice_sent(p_tenant_id uuid, p_key text) returns void`.
- `platform_api.tenant_set_plan(p_tenant_id uuid, p_plan_key text) returns void`: sets
  `platform.tenants.plan_key` when the plan exists; raises otherwise.
- `platform_api.plans_public() returns table (key text, name text, description jsonb, seat_min
  int, seat_max int, sort int, features text[], limits jsonb)`: active public plans.
- All `security definer`; `execute` to `erp_client` and `erp_admin`; `PlatformApi` gains each;
  extras gain an `EXECUTE` line each.
- **Existing tenants.** The last statement of the file sets `state` and `state_since` of every
  `tenant_billing` row from `billing_state` (a tenant past its grace becomes `restricted` or
  `shut`, exactly the stage T01A already gives it; all others `active`). No notice is sent for
  the past: the same file inserts, as sent, the notices that would be due at that moment.

**`packages/db/migrations/platform/0642_billing_offers.sql`**

- `platform_api.trial_offer_resolve(p_plan_key text, p_code text, p_email text) returns table
  (id uuid, days int, card_required boolean)`: the first active offer, not past `valid_until`,
  with `uses < max_uses` (or no maximum), in this order: the campaign with code `p_code` for
  that plan; the prospect offer for `p_email` and that plan; the plan's offer. No row = no trial.
- `signup_create` and `signup_create_staff` are replaced (`create or replace`, starting from the
  newest body on the branch: T01A's `0105`) to store `trial_offer_id`.

**`packages/db/migrations/platform/0643_billing_trial_signup.sql`**

- `platform_api.signup_mark_trial(p_signup_id uuid, p_ip_hash text) returns boolean`: for a
  signup in `started` whose offer has `card_required = false`: refuses (returns false, signup
  unchanged) when `trial_uses` holds a card-less row with the same `email_hash` and the offer is
  not a prospect offer, or 3 card-less rows with `p_ip_hash` in the last 24 hours; else sets
  status `trial`, inserts the `trial_uses` row, adds 1 to the offer's `uses`, returns true.
- `provision_tenant` is replaced: it accepts a signup in `paid` or `trial`. For `trial` it sets
  `tenant_billing.trial_ends_at = now() + days` and `trial_offer_id`; for a paid signup with an
  offer it sets `trial_offer_id` only. It stores `trial_uses.tenant_id`.

### 3.4 T06D: `packages/db/migrations/platform/0670_billing_meter.sql`

- No new column for "billed instead of stopped": it is the limit key `ai.overage` (1 = billed),
  set per plan or per tenant like every limit.
- `platform.meter_reports`: `tenant_id uuid not null`, `metric text not null`, `month date not
  null`, `reported bigint not null default 0` (units already sent to Stripe for that month),
  `updated_at timestamptz not null default now()`; primary key `(tenant_id, metric, month)`.
- `platform_api.meter_due(p_limit int) returns table (tenant_id uuid, metric text, month date,
  used bigint, allowance bigint, reported bigint, customer_id text, subscription_id text)`: for
  tenants whose limits (those of `tenant_runtime`) hold `ai.overage` = 1 and `ai.tokens_month`,
  in state `active` or `past_due`, with a subscription and `greatest(used - allowance, 0) >
  reported`, where `used` is the month's sum of `ai_tokens` and `allowance` is `ai.tokens_month`. `platform_api.meter_reported(p_tenant_id
  uuid, p_metric text, p_month date, p_reported bigint) returns void` (it only raises the value).

## 4. Server and API

Every new client procedure names a feature key, a scope and an `effect`. New feature keys start
off (`packages/config/src/features.ts`); none is added to `STANDARD_PLAN` by a track.

### 4.1 T06A

**`packages/db`**
- `write-path.ts`: after `writeOutbox`, `writeFeed(tx, events)`: one `tenant.change_log` row for
  each event whose topic is `record.created`, `record.updated`, `record.deleted` or
  `record.restored` and whose payload has the strings `typeId` and `id` (`kind` = the word after
  the dot, `version` from the payload), one for each event with `feed: { subject, userId? }`,
  then one `feed.ticks` row. The event type of `contract.ts` gains the optional `feed`.
- New `change-feed.ts`, exported from the package: `FEED_ROW_LIMIT = 2000`;
  `readChanges(tx, fromTxid: bigint): Promise<{ epoch: number; horizon: bigint; rows: FeedRow[];
  overflow: boolean }>` (one statement for the epoch, one for the horizon, then the rows with
  `txid >= fromTxid and txid < horizon`, `limit 2001`; `FeedRow = { typeId, recordId, subject,
  userId, kind, version, txid }`); `readFeedHeads(databaseId: string, fromTxid: bigint | null):
  Promise<{ horizon: bigint; heads: Map<string, bigint> }>` (on `tenantPool(databaseId,
  'client')` with no tenant set: the horizon, then `select tenant_id, max(txid) from feed.ticks
  where txid >= $1 group by tenant_id`); `expireFeed(databaseId)`; `tenantDatabaseIds()` (the ids
  configured in the environment); `bumpFeedEpoch(tenantId)` (role `migrator`).
- `tools/db/feed-reset.mjs`, script `pnpm feed:reset -- --all | --tenant <id>`: raises the epoch.
  `tools/rehearse/restore.mjs` calls it with `--all` after the restore.

**`packages/api-contract`**: new `src/contract/changes.ts`, added to `contract/index.ts`:

| Procedure | Meta | Input | Output |
| --- | --- | --- | --- |
| `changes.since` | feature `changes.feed`, scope `tenant`, effect `read` | `{ cursor: string \| null }` (at most 120 characters) | `{ cursor: string, reset: boolean, all: boolean, types: { typeId: string, ids: string[], partial: boolean }[], subjects: string[], permissionsVersion: number, configVersion: number, pollSeconds: number }` |

`records.totals` input gains `fresh: z.boolean().optional()` (in the procedure's input, not in
`TotalsQuery` of `packages/records`).

**`packages/server/src/feed/`**
- `heads.ts`: one `FeedHeads` per database id: `base` (the horizon of its first read), `horizon`,
  `heads`. `fresh(databaseId)` refreshes when the last read is older than `FEED_HEADS_MS`
  (1,000), one read at a time. A horizon lower than the last one (a restore) empties the map and
  sets `base` again. Above 50,000 entries: `base = horizon`, map emptied. It also keeps each
  tenant's epoch for 60 seconds.
- `cursor.ts`: `parseCursor`, `formatCursor` (2.2).
- `since.ts`, the procedure: (1) no cursor: answer the current horizon as cursor, nothing else.
  (2) Reset rules of 2.2. (3) Memory answer when the cursor is at most 300 seconds old, `txid >=
  base` and the tenant's head is below `txid`: the same cursor, empty lists. (4) Otherwise
  `readChanges` in a read transaction of `getTenantDb`; `overflow` gives `all: true`; else per
  type whose `read.allow` is true in `ctx`'s policy: up to 200 distinct ids through
  `ctx.store.getMany`, `partial` as in 2.5; subjects whose `user_id` is null or the caller's;
  new cursor from the horizon. Both versions come from `ctx` on every answer. `pollSeconds` is
  `max(15, FEED_POLL_SECONDS)`.
- `expire-job.ts`: `feedExpireJob()`, a `CronJob` added to the `jobs` list of
  `packages/server/src/cron.ts`; at most every 10 minutes (cursor `feed.expire` through
  `job_cursor_get/set`) it calls `expireFeed` for each id of `tenantDatabaseIds()`.
- `packages/server/src/middleware/usage.ts`: no `usage_add` for `/api/rpc/changes/since`.
- `.env.example`: `FEED_POLL_SECONDS` (default 15).

**`packages/records`**: `store/totals-memory.ts`: `createTotalsMemory({ ttlMs = 60_000, minMs =
5_000, max = 2_000, now? })` with `read(key, head)`, `write(key, head, result)`, `run(key, head,
compute)` (joins equal requests in flight), `clear()`. `createRecordStore` gains the option
`totals?: { memory: TotalsMemory; head: () => bigint | null }` and `store.totals(query, { fresh?
})`. The key is built in `store/totals.ts` from the tenant id, the type id and the SHA-256 of
the canonical JSON of the query, the compiled read condition with its parameters, and the sorted
hidden fields. `packages/server/src/context.ts` passes one memory per process and the tenant's
head from `FeedHeads`, only when the tenant has `changes.feed`.

**Browser** (`packages/runtime/src/data/`)
- `feed.ts`: `startFeed({ api, client, tenantId, onVersions })` returns `stop()`; the lock, the
  channel, the timing and the answer rules of 2.7; `useFeedSubject(subject, onChange)`;
  `onFeed(listener)` for part 13 (called with every answer).
- `cache.ts`: `createRuntimeQueryClient({ feed })`: no `refetchInterval` when `feed` is true.
- `RuntimeDataProvider.tsx`: `RuntimeApi` gains `changes?`; `MeGate` starts the feed when
  `me.features` holds `changes.feed`, re-reads `me.get` when a version differs and every 300
  seconds instead of 30. `useRecordChanges` marks the type fresh for 5 seconds; `totalsOptions`
  sends `fresh: true` meanwhile.
- `apps/client/src/views/shell.tsx`: `ME_POLL_MS` applies only without the feed.
- `packages/blocks/src/hooks.ts` is not changed.

No job is registered and no `outboxHandlers` entry is added by T06A.

### 4.2 T06C

**Limit keys**, new `packages/config/src/fair-use.ts` (`FAIR_USE`, `fairUseOf(limits)`), values
from `tenant_runtime.limits` (plan, then tenant override):

| Key | Meaning | Default |
| --- | --- | --- |
| `rate.tenant` | requests a minute, whole tenant, per process | 6,000 |
| `rate.user` | requests a minute per signed-in user | 600 |
| `rate.key` | requests a minute per API key (part 9) | 300 |
| `rate.portal` | requests a minute per portal visitor (part 20) | 120 |
| `db.concurrent` | tenant transactions at once per process | 4 |
| `records.count` | live records | none |
| `storage.bytes` | stored file bytes | none |
| `ai.tokens_month` | AI tokens per calendar month (UTC) | none |
| `import.rows` | rows in one import | 5,000 |
| `limits.enforce` | 1 = enforce, 0 = observe, absent = `LIMITS_ENFORCE` | absent |

**Errors** (`packages/api-contract/src/errors.ts`): `RATE_LIMITED` (429, `{ scope: 'tenant' |
'user' | 'key' | 'portal', retryAfterSeconds: number }`), `TENANT_BUSY` (429, `{
retryAfterSeconds: number }`), `QUOTA_EXCEEDED` (402, `{ key: string, used: number, limit:
number }`). `ProcedureMeta` gains `quota?: QuotaKey`. New `packages/api-contract/src/quota.ts`:
`QUOTA_SITES = { 'records.count': ['records.create', 'records.importStart'], 'storage.bytes':
['files.uploadStart'], 'ai.tokens_month': ['ai.ask'] }`.

**`packages/server/src/limits/`**
- `rate.ts`: `RateStore { hit(key, perMinute, cost): { ok, limit, remaining, resetSeconds } }`,
  `memoryRateStore({ max = 100_000 })` (token buckets, least recently used dropped),
  `chargeRate(c, { tenantId, limits, subject?: { kind: 'user' | 'key' | 'portal', id } })`.
- `mode.ts`: `limitsMode(limits)`; `over(usage, key)` adds `over.<key>` and logs `limit.over`.
- `quota.ts`: `defineQuota({ key, metric, period: 'now' | 'month' })` (the three of this track
  are defined here; later parts call it from their own files), `usageNow(tenantId)` (60 seconds
  per process, plus what this process added since), `checkQuota(ctx, key, add = 1)`.
- `import-mark.ts`: the pre-commit check of 2.11 (`registerPreCommitCheck`), `withImportRow`.
- `bulk.ts`: `BULK_BATCH_ROWS = 1000`, `SLICE_MS = 4000`.
- `packages/server/src/middleware/rpc.ts`: the tenant state is read before the session; then
  `chargeRate` for the tenant; after the session, for the user; after the feature check, a
  procedure with `meta.quota` is refused when `used >= limit`. The headers of 2.8 are set on the
  answer. In `observe` mode each of these only calls `over`. It calls
  `setTenantWorkLimit(tenantId, { max, enforce })`.
- `packages/db/src/tenant-work.ts` (used by `tenant-db.ts`): `TENANT_WORK_DEFAULT = 4`,
  `TENANT_WORK_WAIT_MS = 2000`, `setTenantWorkLimit`, `TenantBusyError`, `takeTenantWorkOver
  (tenantId)` (2.9).
- `.env.example`: `LIMITS_ENFORCE`.

**Procedures** (`packages/api-contract/src/contract/limits.ts`, new; `records.ts`)

| Procedure | Meta | Input | Output |
| --- | --- | --- | --- |
| `limits.status` | `core`, `tenant`, `read`, grant `manageMembers` | none | `{ mode: 'observe' \| 'enforce', items: { key: string, used: number \| null, limit: number \| null, period: 'minute' \| 'now' \| 'month' }[] }` |
| `records.importStart` | `records.csv`, `tenant`, `change`, quota `records.count` | `{ typeId, mode: 'create' \| 'upsert', csv: string }` | `{ importId: string, rows: number }` |
| `records.importStatus` | `records.csv`, `tenant`, `read` | `{ importId }` | `{ status, rows, done, created, updated, failed, errors, finishedAt: string \| null }` |
| `records.importCancel` | `records.csv`, `tenant`, `change` | `{ importId }` | `{ status }` |

`importStart` parses and checks the header as `importCsv` does, refuses more rows than
`import.rows`, checks the quota with the row count (mode `create`), and in one `commitChange`
(action `import.start`) inserts the import, its chunks and the job event. Status and cancel
answer `NOT_FOUND` to anyone but `created_by`. `importCsv` with `dryRun: false` refuses more
than 200 rows with the issue `{ path: 'csv', code: 'use_import_start' }`. The body limit of 12
MB in `packages/server/src/app.ts` also covers `/api/rpc/records/importStart`.

**Jobs** (`packages/server/src/jobs/`, listed in `registerServerJobs()`)

| Job | Queue, feature | Started by | Does |
| --- | --- | --- | --- |
| `records.import` | `bulk`, `records.csv` | event `job.records.import` | For up to 4 seconds: the next rows through a record store built for `created_by` with that user's present roles (a user who is no member any more: status `failed`). Each row inside `withImportRow`. Then one `ctx.commit` that stores `next_row`, `failed`, `errors`; returns `again` until the last row; the last slice stores the counts, sets `done`, deletes chunks and markers. `cancelled` ends it. |
| `records.import.sweep` | `bulk`, `records.csv` | schedule, 86,400 s | Deletes imports finished more than 30 days ago and chunks of imports older than 7 days. |
| `limits.measure` | `bulk`, `core` | schedule, 900 s | Ends at once for a tenant without `records.count` and `storage.bytes`. Else measures as `sweepTenantUsage` does and writes today's values with `set: true`. |

**Browser.** `apps/client/src/api.ts`: a read refused with `RATE_LIMITED` or `TENANT_BUSY` is
tried again after `retryAfterSeconds`, twice at most; a write shows the text
`limits:rate.write`; `QUOTA_EXCEEDED` shows `limits:quota.<key>`. The CSV import dialog calls
`importStart`, then `importStatus` every 2 seconds, shows rows done and the errors, and can
cancel. New view `apps/client/src/views/settings/usage.tsx` (route `/settings/usage`, for
holders of `manageMembers`): the items of `limits.status` as used and limit. Texts in catalog
namespace `limits`.

**Staff** (`packages/api-contract-admin`, `packages/server-admin/src/procedures/limits.ts`):
`limits.report`, permission `usage.read`, input `{ days: number (1 to 30) }`, output `{ rows: {
tenantId, name, planKey, key, over: number, lastDay: string }[] }` (the `over.*` metrics, most
first, at most 500). Route `apps/admin/src/routes/limits`, components in
`packages/blocks-staff`; each row links to the tenant's plan view, where `overrides.setLimit`
already raises a limit. `apps/admin/src/views/tenants/usage.tsx` shows the tenant's `over.*`.

### 4.3 T06B

**Tenant state** (`packages/server/src/tenant-state.ts`, T01A): it reads `billing_state` in
place of `billing_stage`. In state `trialing` it removes `trial_features_off` from the features
and lays `trial_limits` over the limits. In stage `restricted`, when `readonly_features` is not
null, features outside it are off. `me.get` and `billing.status` gain `state` and
`trialEndsAt`; `stage`, `readOnlyAt`, `shutAt` and `locked` keep their meaning.
`billingStateSchema` of `packages/api-contract-admin` gains the six states.

**Client procedures** (`packages/api-contract/src/contract/billing.ts`, `signup.ts`)

| Procedure | Meta | Input | Output |
| --- | --- | --- | --- |
| `billing.plans` | `billing.self_service`, `tenant`, `read`, `lockExempt` | none | `{ current: { planKey, seats, state }, plans: { key, name, description, price: { unitAmount: number, currency: string, interval: 'month' \| 'year' } \| null, seatMin, seatMax: number \| null, features: string[] }[] }` |
| `billing.preview` | same | `{ planKey, seats }` | `{ dueNow: { amount, currency }, next: { amount, currency, at } , prorationDate: number }` |
| `billing.change` | `billing.self_service`, `tenant`, `spend`, `lockExempt` | `{ planKey, seats, prorationDate }` | `{ planKey, seats }` |
| `billing.checkout` | `core`, `tenant`, `spend`, `lockExempt` | `{ planKey, seats }` | `{ url }` |
| `signup.start` (changed) | as today | gains `offer?: string` | gains `trial: { days, cardRequired } \| null`, `verify: boolean`; `checkoutUrl` becomes `string \| null` |
| `signup.verify` | `core`, `app`, `change` | `{ signupId, code }` | `{ ok: boolean }` |

`billing.plans`, `preview`, `change` and `checkout` are for the billing user only and not for a
support session (the rule of `billing.portal`). `change` refuses seats below the members in use
(`SEAT_LIMIT`), outside `seat_min` to `seat_max`, a plan that is not public and active
(`VALIDATION`), and a tenant without subscription (`VALIDATION`, code `no_subscription`; the
page then offers `checkout`). After Stripe answers it calls `tenant_set_plan` and
`noteBillingChange`. `checkout` makes a Checkout session for the existing tenant (metadata
`tenantId`); `packages/server/src/billing/events.ts` attaches a completed session with that
metadata to the tenant instead of provisioning. `customer.subscription.updated` calls
`tenant_set_plan` with the plan whose key is the price's lookup key.

`packages/server/src/billing/plugin.ts`: the plan list comes from `platform.plans` (5 minutes in
memory) instead of the constant. `checkout.ts`: `checkoutParams` takes `trialDays`.
`packages/server/src/billing/stripe.ts` gains `updateSubscription`, `previewChange`,
`cancelSubscription`.

**Signup** (`packages/server/src/procedures/signup.ts`, `provision.ts`): `signup.start` resolves
the offer (`trial_offer_resolve` with the plan, `offer` and the address). Card needed: Checkout
with the trial days. No card: no Checkout; a six-digit code is sent to the address with the code
sender of the sign-in library (its limit of 5 an hour per address applies), `verify: true`.
`signup.verify` checks the code, then `signup_mark_trial`; when that refuses, the signup goes on
as a paid one and the answer of `signup.status` sends the browser to Checkout. `provision`
accepts a signup in `trial`. Funnel events `trial_started`, `trial_refused`.

**Background**
- `billingAdvanceJob()` in `packages/server/src/billing/advance-job.ts`, added to the `jobs`
  list of `cron.ts`; every 10 minutes (cursor `billing.advance`): `billing_advance(200)` until it
  returns nothing, `noteBillingChange` for each tenant, then `billing_notices_claim(200)`; for
  each notice one `commitChange` on the tenant (action `billing.notice`, object the tenant) whose
  event starts the job below.
- Job `billing.notice` (`packages/server/src/jobs/billing-notice.ts`; queue `interactive`,
  feature `core`): sends the mail of that kind to the billing user, or to `tenantAdmins(tenantId)`
  when there is none, through `sendEmail` with `ctx.idempotencyKey`, then `billing_notice_sent`.
  Texts in catalog namespace `billing-mail`, in the tenant's default language.

**Staff** (`packages/api-contract-admin/src/contract.ts`; `packages/server-admin/src/procedures/
plans.ts`, `billing-policies.ts`, `trials.ts`, `overrides.ts`, `delete.ts`)

| Procedure | Permission | Does |
| --- | --- | --- |
| `plans.list`, `plans.get` | `tenants.read` | plans with features, limits, policy, tenant count |
| `plans.save` | `plans.write` | create or edit: `{ key, name, description, public, sort, seatMin, seatMax, billingPolicy, status }`; the key cannot change; a plan with tenants cannot be retired |
| `plans.setFeature`, `plans.setLimit` | `plans.write` | `{ key, feature, on }`; `{ key, limitKey, value: number \| null }` |
| `billingPolicies.list` | `tenants.read` | |
| `billingPolicies.save` | `plans.write` | the columns of 3.3; `default` cannot be deleted |
| `overrides.setStage` | `billing.override` | `{ tenantId, policy?, graceDays?, shutDays?, graceUntil?, shutUntil?, reason }`; `reason` (1 to 500 characters) is required with an `until`; an `until` must be in the future |
| `trials.offers.list` | `tenants.read` | |
| `trials.offers.save`, `trials.offers.end` | `plans.write` | the columns of 3.3 |
| `trials.extend` | `billing.override` | `{ tenantId, until, reason }`: sets `trial_ends_at` (a trial without card, not closed) |

Each write is one admin transaction with its `staff_audit` row, as `overrides.ts` does today.
`deleteTenant` cancels every subscription id it found (`cancelSubscription`; "already cancelled"
and "no such subscription" count as done) before it deletes; a failure stops the deletion with
the reason. Routes `apps/admin/src/routes/plans`, `billing-policies`, `trials`; the tenant views
`plan.tsx` and `billing.tsx` show state, trial end, policy and the stage form. Components in
`packages/blocks-staff`.

**Browser.** `apps/client/src/views/billing/billing.tsx`: with `billing.self_service`, the plan
list, a seat field, the preview and a confirm step; without it the page of today. In state
`trialing` a line with the days left for holders of `manageMembers`, and "add payment"
(`checkout`) for the billing user. `apps/client/src/views/signup`: the offer from the link
(`?offer=`), the trial terms, the code step.

### 4.4 T06D

- `packages/server/src/billing/stripe.ts`: `reportMeterEvent({ eventName, customerId, value,
  identifier, timestamp })`, `ensureMeteredItem(subscriptionId, lookupKey)`.
- `meterReportJob()` in `packages/server/src/billing/meter-job.ts`, in the `jobs` list of
  `cron.ts`, hourly (cursor `billing.meter`): for each row of `meter_due(200)`: make sure the
  subscription has the metered price with lookup key `<plan key>.ai`, send one event `ai_tokens`
  with `value = used - allowance - reported` and `identifier = <tenant>:<month>:<reported>`,
  then `meter_reported`. A repeat after a crash sends the same identifier, which Stripe drops.
- `packages/config/src/fair-use.ts` gains `ai.overage` (default 0).
  `packages/server/src/limits/quota.ts`: the quota `ai.tokens_month` does not refuse a tenant
  whose limits hold `ai.overage` = 1 and whose billing state is `active`.
- `limits.status` items gain `billedBeyond: boolean` (true for `ai.tokens_month` of such a
  tenant); the usage view says so. The staff view `apps/admin/src/views/tenants/usage.tsx` shows
  `reported` for the month (staff procedure `usage.daily` gains `meter: { metric, month,
  reported }[]`).

## 5. Isolation, sign-in and permissions

Every item below ships only after an independent Claude review that did not see the work
(`CLAUDE.md`). The specs mark the steps.

### 5.1 T06A

**What changes.** (a) The write path writes two more rows. (b) A table without row-level
security, `feed.ticks`, readable and insertable by the client role. (c) A `security definer`
function, `feed.expire()`, that the client role may call. (d) A procedure that tells a caller
which records changed. (e) Totals shared between callers.

**K1 cases** (`packages/server/test/isolation/`; inputs in `isolation-inputs/changes.ts`):
- `tenant table change_log: …` and `tenant table change_feed_epoch: …` (the usual table cases:
  no read, insert, update or delete across tenants; `with check` refuses a row for another tenant).
- `tenant procedure changes.since: …`: tenant B writes 50 records; a poll of tenant A with A's
  cursor, with B's cursor, and with forged cursors (B's database id, epoch 0, `txid` 0, `txid`
  2^62, 500 characters) names no type and no id of B.
- A member without `read` on a type gets no entry for it. A member with a row rule gets only
  the ids `getMany` gives, and `partial: true` when a colleague's row changed.
- A subject row with `user_id` of user X is not listed for user Y.
- As `erp_client`: `select` on `feed_part.change_log_s00` is refused; `update` and `delete` on
  `tenant.change_log` and on `feed.ticks` are refused; `feed.ticks` has exactly the four columns.
- `feed.expire()` called as `erp_client` leaves today's and the last 13 days' rows in place.
- Totals: two users of one tenant with different read rules, with the same rule but different
  hidden fields, and two tenants with the same type id and rule, never receive each other's
  total; two users with equal rule and hidden fields do share one.

**K2.** The matrix gains `changes.since` (every member; content by policy).

**The reviewer examines:** the grants of `0600`; that a change-log row holds no value; that the
reader's range cannot skip (2.2) and that `since.ts` filters through `getMany` only; the key of
the totals memory against `packages/records/src/store/totals.ts`; `feed.expire()` (search path,
which parts it can empty).

### 5.2 T06C

**What changes.** (a) `inTenantTransaction`, the function that sets the tenant, gains the wait.
(b) A job writes records for a user who is not in the request. (c) New refusals in the request
path. (d) A staff procedure that reads usage of all tenants.

**K1 cases:** `tenant table imports`, `import_chunks`, `import_done`; `tenant procedure
limits.status`, `records.importStart`, `records.importStatus`, `records.importCancel`; `tenant
job records.import`, `tenant job records.import.sweep`, `tenant job limits.measure`. Attack
cases: an `importId` of another tenant or another user gives `NOT_FOUND`; an import into a type
the importer may not create in writes no row; a read-only or hidden field in the CSV is refused
as in `importCsv`; an importer removed from the tenant during the import stops it; tenant A at
its limits (buckets empty, all places taken) changes nothing for tenant B in the same process; a
`429` or `402` body names nothing of another tenant; the tenant set by `inTenantTransaction` is
unchanged for a transaction that waited.

**K2.** Matrix rows for the four client procedures; staff matrix row `limits.report`.

**The reviewer examines:** `tenant-work.ts` and its place in `tenant-db.ts` (no path sets
another tenant, a failed wait releases its place); how the job builds the importer's store; the
pre-commit check (it acts only inside `withImportRow`).

### 5.3 T06B

**What changes.** (a) What a tenant may do in each billing state, and which features and limits
a trial has. (b) A tenant can be created without payment. (c) A signup step that checks a
six-digit code. (d) Procedures for the billing user. (e) Staff procedures that change plans,
policies and stages.

**K1 cases:** `tenant procedure billing.plans`, `billing.preview`, `billing.change`,
`billing.checkout`; `tenant job billing.notice` (the mail goes only to the billing user or the
admins of that tenant; a notice key of tenant A never produces mail for B). Platform functions:
`packages/server/test/isolation/platform-api.test.ts` gains every new function (what the client
role can learn by calling it with another tenant's id is listed and asserted).

**Attack cases.** A member who is not the billing user, and a support session, are refused by
the four billing procedures. `billing.change` to a retired or non-public plan, to seats below
the members in use, or with another tenant's subscription id in a forged body is refused.
`signup.verify` with a wrong code five times ends the signup; a signup whose offer needs a card
cannot be marked `trial`; `provision_tenant` on a `started` signup still raises. A trial tenant
cannot use `domains.custom` and has the offer's limits. The stage matrix
(`packages/server/test/billing-stage/matrix.test.ts`) covers six states × `read`, `change`,
`spend`, `lockExempt` × billing user, admin, member.

**K2.** Client matrix rows for the four billing procedures; staff matrix rows for the twelve staff
procedures of 4.3.

**The reviewer examines:** `0641` to `0643` (each function's `security definer`, search path
and what it returns); `tenant-state.ts`; `signup.verify` and the path from a proven address to a
session in the new tenant; `overrides.setStage` and `trials.extend` (reason, audit row).

### 5.4 T06D

No change to isolation, sign-in or permissions. The cron job reads `meter_due` and sends amounts
to Stripe; the review of its step checks that a tenant's use is reported to that tenant's
customer only and never twice.

## 6. Frozen contract clauses changed

Each change gets its record line in `docs/DECISIONS.md` (`pnpm contract:record`) and a review.
Where a track changes a file that another track of this part also changes, the second to merge
adds the merge line of `docs/design/part-00.md`.

| Track | File | Clause | New wording (added unless said otherwise) | Why |
| --- | --- | --- | --- | --- |
| T06A | `docs/contracts/tenancy.md` | §1 (schemas, roles, grants) | "Schema `feed` holds `feed.ticks` and `feed.expire()`. `feed.ticks` holds a tenant id, a transaction number and a time, and has no row-level security: `erp_client` and `erp_admin` may insert and select. No app role holds a privilege on schema `feed_part`. `tenant.change_log`: app roles select and insert only. `tenant.change_feed_epoch`: app roles select only." | 2.3, 2.4 |
| T06A | same | §5.1 | After the sentence on the outbox and `jobs.due`: "In the same transaction `commitChange` writes one row in `tenant.change_log` for every event that names a record or carries `feed`, and one row in `feed.ticks`. A change-log row holds no field value." | 2.2 |
| T06A | `docs/contracts/permissions.md` | §5.2 | "The change feed names a record type only to a caller whose policy allows `read` on it, names only ids that `getMany` of the caller's own store returned, and may say that its list of ids is not complete. A total may be kept in the memory of the record store for at most 60 seconds, per tenant, record type, query, compiled read rule and hidden fields; it is given only to a caller for whom all of these are equal." | 2.5, 2.6 |
| T06A | the test of §5.1 under `packages/db/test/contract/` | the rows one change writes | gains the change-log row and the tick | follows §5.1 |
| T06C | `docs/contracts/tenancy.md` | §3 (function table) | row `usage_now` | 2.12 |
| T06C | same | §4.1 | "For the role `client`, at most `db.concurrent` transactions of one tenant run at once in a process; a further one waits up to 2 seconds." | 2.9 |
| T06B | `docs/contracts/tenancy.md` | §3 (function table) | rows for the functions of `0641` to `0643`; `provision_tenant`: "for a signup that is `paid`, or `trial` (a trial without card whose address was proven)"; `billing_stage`: "computed by `billing_state`" | 2.13, 2.15 |
| T06B | `packages/db/test/contract/platform-api.test.ts` | the cases of `provision_tenant`, of the function list and of the stage | the trial signup; the new names; the stage of a trial that ended | follows §3 |
| T06D | `docs/contracts/tenancy.md` | §3 | rows `meter_due`, `meter_reported` | 4.4 |

`tenant_runtime` and its `locked` (tenancy §3, the contract test lines the audit names) are not
changed. If a contract test lists the tables or functions of a schema, the track adds its names
there under the same record line. `CLAUDE.md` is not frozen; T06A's documents step adds to its
copy rule: "A total kept in memory is shared only between callers with the same access rule and
hidden fields, per tenant and record type, for at most 60 seconds."

## 7. What people notice, and how it is kept small

- **T06A.** With `changes.feed` on: a colleague's change shows within about 15 seconds without
  a reload; figures on dashboards within about a minute. A list re-reads only when something of
  its type changed, so there is less flicker than with today's 30-second re-read. With the key
  off nothing changes. Kept small: the key starts off; `FEED_POLL_SECONDS` lengthens the period
  for everyone without a release.
- **T06C.** In `observe` mode: nothing, except that an import now shows progress and can be
  left. In `enforce` mode a user in a runaway loop sees "too many requests, try again in n
  seconds"; reads retry by themselves. A tenant over a quota sees which one, and admins see used
  and limit under Settings → Usage. Kept small: two weeks of readings first, defaults far above
  normal use (600 requests a minute per user), staff raise a limit in one field.
- **T06B.** Existing tenants: none is moved to another state by the migration (3.3). The billing
  page gains plans and seats only with `billing.self_service`. A trial shows its days left to
  admins. The person responsible for payment gets our reminder mails; to avoid two mails, the
  owner switches Stripe's off (section 8). Staff get three new pages.
- **T06D.** A tenant on a plan with `ai.overage` is no longer stopped at the allowance; the
  usage view says that further use is billed.

## 8. Stand-ins and lines for `docs/HUMAN_TODO.md`

| Track | Missing | Stand-in | Line to add |
| --- | --- | --- | --- |
| T06A | hosted staging database | measured on the build machine | "Before live updates are switched on: run `pnpm kpi:feed --gate` against staging, then add `changes.feed` to the plans in the admin app (Plans)." |
| T06A | none | | In `docs/RUNBOOK.md`, not HUMAN_TODO: "After every restore or failover run `pnpm feed:reset -- --all`." |
| T06C | a shared counter store (Redis) | `memoryRateStore` per process | "Request limits count per API process. When a Redis account exists, add a `RateStore` for it (`packages/server/src/limits/rate.ts`)." |
| T06C | the host's firewall | none | "In the host's firewall add a rate limit per network address on `/api/*` (1,200 a minute) and on `/api/auth/*` (60 a minute)." |
| T06C | two weeks of readings | `observe` mode | "Two weeks after release: open admin → Limits, raise limits for tenants that are over for good reason, then set `LIMITS_ENFORCE=1`." |
| T06B | Stripe account (item 5.3) | `tools/stripe-mock` gains subscription update, preview, cancel and trial | "Under 5.3: for each plan create a price with lookup key = plan key; switch off Stripe's own emails for failed payments (ours are sent); check the four calls of design part 6 section 8 against Stripe's API." |
| T06B | prices (C10) | plans without price show no amount | none (the open question stands) |
| T06B | item 12.8 | | The line 12.8 is removed: deleting a tenant cancels its subscriptions. |
| T06D | Stripe meter | mock endpoints | "Under 5.3: create the meter `ai_tokens` (sum) and, for each plan with `ai.overage`, a metered price with lookup key `<plan key>.ai`." |

**Vendor details written from memory.** The builder of each step that uses one checks the
vendor's documentation if it can be reached and corrects the name; if it cannot, the builder
keeps the stand-in as written and adds the HUMAN_TODO line above.
- Stripe Checkout trial: `subscription_data[trial_period_days]`.
- Stripe subscription change: `POST /v1/subscriptions/:id` with `items[0][id]`,
  `items[0][price]`, `items[0][quantity]`, `proration_behavior` (`always_invoice` for an
  increase, `create_prorations` for a decrease), `proration_date`.
- Stripe preview: `POST /v1/invoices/create_preview` with `subscription` and
  `subscription_details[items]`, `[proration_behavior]`, `[proration_date]`.
- Stripe cancel: `DELETE /v1/subscriptions/:id`.
- Stripe meter: `POST /v1/billing/meter_events` with `event_name`, `payload[stripe_customer_id]`,
  `payload[value]`, `identifier`, `timestamp`; a metered price is a subscription item without
  quantity (`POST /v1/subscription_items`).
- The plan list of the sign-in library's Stripe plugin as a function (`plans: async () => […]`),
  and its email-code calls for `signup.verify`: checked against the installed version.
- The `RateLimit-*` header names (2.8).

## 9. Tests and measurements

**Suites.**
- T06A: `packages/db/test/change-feed.test.ts` (rows per change, reader, expire, epoch),
  `packages/db/test/feed-roles.test.ts` (grants, parts), `packages/server/test/feed/` (cursor,
  heads, memory answers, filter by rights, usage not written), `packages/records/test/
  totals-memory.test.ts`, `packages/runtime/test/feed.test.ts` (timing with fake timers, lock,
  channel, answer rules), `e2e/feed/live.spec.ts` (two signed-in users; a create, an update and
  a delete by one show for the other without reload; two tabs make one poll).
- T06C: `packages/server/test/limits/` (rate, mode, quota, import, status),
  `packages/db/test/tenant-work.test.ts`, `packages/server-admin/test/limits.test.ts`,
  `e2e/limits/import.spec.ts`, `e2e/admin/limits.spec.ts`, check `quota-sites`
  (`tools/checks/quota-sites.mjs` with fixtures in `pnpm check:selftest`).
- T06B: `packages/db/test/platform/billing-state.test.ts` (every rule and date of 3.3),
  `packages/server/test/billing-stage/matrix.test.ts` (extended), `packages/server/test/billing/`
  (plans, change, checkout, advance, notices), `packages/server/test/signup/trial.test.ts`,
  `packages/server-admin/test/` (plans, billing-policies, trials, delete),
  `e2e/billing/self-service.spec.ts`, `e2e/billing/trial.spec.ts`, `e2e/admin/plans.spec.ts`.
- T06D: `packages/server/test/billing/meter.test.ts`.

**KPIs of the part** (each tool writes `autobuild/kpi.json` and `docs/KPI_LOG.md` and is a suite
of `tools/accept/suites.json`):

| KPI | Target | Command |
| --- | --- | --- |
| KF1 freshness | a committed change is in the answer of the next poll that starts 1.5 s later, p99; in the browser test within 20 s | `pnpm kpi:feed --gate` |
| KF2 nothing skipped | 20,000 changes by 8 writers, 40 of them in transactions held 1 to 20 s, 50 pollers: 0 changes missed, 0 delivered twice | same |
| KF3 idle poll | 1,000 polls with nothing new: 0 statements on the tenant database, 0 writes | same |
| KF4 large import | a poll over 50,000 new rows answers in at most 150 ms at p95 | same |
| KF5 shared totals | 500 equal totals requests in 10 s by 50 users with one rule: at most 3 computations; a user with another rule: 0 shared | same |
| KL1 neighbour | tenant B's list p95 while tenant A runs 64 requests at once and an import is at most 1.5 times B alone (`enforce`) | `pnpm kpi:limits --gate` |
| KL2 accuracy | 1,200 requests in a minute against `rate.user` 600: 594 to 606 accepted; every refusal has `Retry-After` | same |
| KL3 cost | the limit code adds at most 1 ms at p95 to a request | same |
| KL4 import | 5,000 rows, the worker killed 5 times: every row once; `importStart` answers within 2 s | same |
| KL5 observe | the load of KL1 and KL2 in `observe`: 0 refusals, `over.*` counted | same |
| KB1 plan change | features of the new plan act within 60 s of `billing.change` and of the webhook | `pnpm kpi:billing --gate` |
| KB2 states | the stage matrix: 100 % of cases as specified | same |
| KB3 reminders | 200 tenants, the sweep run 50 times, the worker killed 5 times: each notice claimed once, 0 for the past | same |
| KM1 metering | 100 tenants over allowance, the job run 20 times with 5 crashes: Stripe's sum = use beyond allowance, 0 units twice | `pnpm kpi:meter --gate` |
| K1, K2 | 0 leaks, everything covered; 100 % | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K4 | 0 failed requests during the upgrade (every track here adds a migration) | `pnpm kpi:k4 --gate` |
| K3, K5 to K7 | not worse than at the track's start (T06A: K3 with two more inserts per write; T06B: K5 with the offer lookup) | `pnpm kpi:k3`, `pnpm kpi:k5` to `pnpm kpi:k7` |

**Acceptance.** Each track ends with `pnpm accept:run --only verify,test:e2e,check:selftest,
frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,<its own kpi suite> --strict`, the four other KPIs compared
with the start, and `node tools/checks/frozen.mjs --reviewed`.

## 10. Interfaces other parts rely on, and assumptions

### 10.1 Part 9 (T09A: public API, webhooks, email from the tenant's domain). Needs T06C.

- A request with an API key calls `chargeRate(c, { tenantId, limits, subject: { kind: 'key', id:
  keyId } })` (`packages/server/src/limits/rate.ts`). It charges the tenant bucket (`rate.tenant`)
  and the key's bucket (`rate.key`), sets the three headers, and in `enforce` mode throws
  `RATE_LIMITED`. Requests of the platform's own apps (a session cookie) are charged to
  `rate.tenant` and `rate.user` only and to no plan quota.
- Metered amounts: add to the request's counters (`ctx.usage.add(metric, n)`), or in a job call
  `platformApi().usage_add`. A ceiling on a metered amount is a quota: in part 9's own file,
  `defineQuota({ key: 'api.calls_month', metric: 'api_calls', period: 'month' })` (likewise for
  webhook deliveries and emails), a default in `packages/config/src/fair-use.ts`, and
  `checkQuota({ tenantId, limits, usage? }, key, add)` before the work. `checkQuota` resolves in
  `observe` mode and throws `QUOTA_EXCEEDED` in `enforce` mode. A procedure that must be refused
  at the ceiling carries `meta.quota` and a line in `QUOTA_SITES`.
- Staff raise any limit key per tenant with `overrides.setLimit`, per plan with `plans.setLimit`
  (T06B). `limits.report` shows every `over.*` metric without change.
- A trial sets the limit `email.external` to 0. Part 9 (and part 7 for notification mail) send
  to members only when it is 0. Nothing reads the key before part 9.

### 10.2 Part 13 (T13A: instant start). Needs T06A.

- `changes.since` as in 4.1. `ids` are complete for a type unless `partial`; they never name a
  deleted record, so on `partial` the local store lists the type again. `all` or `reset`: every
  type again. The feed carries no values.
- A cursor is valid for 13 days; local data stored with an older cursor is read again in full.
  The cursor is stored with the data it belongs to.
- `onFeed(listener)` of `packages/runtime/src/data/feed.ts` is called in every tab with every
  answer; only one tab per profile and tenant polls (lock `erp.feed.<tenant id>`).
- A change-log row exists for every record write through the record store, kinds `created`,
  `updated`, `deleted`, `restored`, with the new `version`.

### 10.3 Part 20 (T20: portals). Needs T06C.

- Portal visitors are charged with `subject: { kind: 'portal', id }` against `rate.portal`;
  quotas as in 10.1.
- If a portal polls, `changes.since` filters by whatever policy the request's store carries, and
  the totals memory keys by the compiled rule, so a portal visitor shares a total with a member
  only when both have the same rule and hidden fields. T20 needs T06A only if it wants live
  updates in portals; today's `needs` name T06A, the true need is T06C.

### 10.4 Group S6 (TS6: several databases, dedicated databases). Needs T06A.

- Migration `0600` is a tenant migration: every tenant database has `feed.ticks`, the ring and
  `feed.expire()`. `feedExpireJob` and `FeedHeads` work per database id
  (`tenantDatabaseIds()`); nothing assumes one database.
- The cursor names the database id. After a move the old cursors get `reset`. The move tool
  calls `bumpFeedEpoch(tenantId)` on the target after the copy; the target's change log starts
  empty.
- To find what changed during a copy: as the migrator inside the tenant's context, rows of
  `tenant.change_log` with `txid >= <number at the start of the copy>` and below the horizon
  (index `(tenant_id, txid)`). The facts S6 can rely on: every `commitChange` writes one
  `feed.ticks` row; every record write writes one change-log row; a change that is not a record
  (configuration, roles, members) has a tick and an audit row but no change-log row; writes
  outside `commitChange` (outbox marks, `jobs_done`) have neither.
- `setTenantWorkLimit` and the buckets are per process and keyed by tenant; a dedicated database
  changes nothing.

### 10.5 Other parts

- T07A (bell): an event with `feed: { subject: 'inbox', userId }` and, in the shell,
  `useFeedSubject('inbox', refetch)`. Until then the bell reads `me.get`, which with the feed on
  is re-read every 300 seconds; T07A should wire the subject in the track that merges second.
- T03 (files): `files.uploadStart` carries `quota: 'storage.bytes'`. The check `quota-sites`
  fails for a procedure of `QUOTA_SITES` that exists in the contract without that meta, so the
  track that merges second adds the line.
- T02B: `limits.measure` and the usage sweep count through whatever `usage-sweep.ts` uses on the
  branch (`countLiveByType` once T02B is merged).
- T05: `signin.methods` and `signin.policy` are in no plan by default. Staff add a key to a plan
  with `plans.setFeature` or to one tenant with `overrides.setFeature`; this holds for every new
  key (also `builder.*` of T04).
- T11 (S5): a trial tenant closed by `billing_advance` is a closed tenant like any other for the
  deletion rule.
- TS7A (standby): after a failover, `pnpm feed:reset -- --all`.
- TF14: catalog namespaces `limits`, `billing-mail`, and the new keys of `billing` and `signup`.

### 10.6 Assumptions about parts 1 and 2

T01A: `effect` in `ProcedureMeta`; `TENANT_READ_ONLY`; `platform_api.billing_stage` with the
columns `stage, restricted_at, shut_at`; `tenant_overrides.shut_days`, `shut_until`;
`packages/server/src/tenant-state.ts`; `tenantAdmins(tenantId)`; the newest bodies of
`signup_create` and `provision_tenant` in platform `0105`. T01C: `checkoutParams` adds the tax
fields; `tools/stripe-mock` keeps them. T02A: `defineJob`, `defineSchedule`, `ctx.commit`, the
event's `availableAt`, `registerServerJobs()`, the queues, the K1 job cases, the `jobs` list of
`cron.ts` for work across tenants. Where a name on `main` differs at the track's start, the code
on `main` is right and the planner maps the name.

### 10.7 Files where two tracks of this part add lines

`packages/api-contract/src/contract/index.ts` and `src/errors.ts`, `src/meta.ts`;
`packages/server/src/procedures/index.ts`, `src/cron.ts` (the `jobs` list: T06A, T06B, T06D),
`src/jobs/index.ts` (T06C, T06B), `src/middleware/rpc.ts` (T06C; T06B through
`tenant-state.ts` only); `packages/config/src/features.ts` (T06A, T06B) and `src/fair-use.ts`
(T06C creates, T06D adds `ai.overage`); `packages/db/src/contract.ts` and `platform-api.ts`
(T06C, T06B, T06D); `packages/db/test/client-role.extras.json` and `tenant-rows.ts`;
`packages/api-contract-admin/src/contract.ts` and the staff matrix (T06C, T06B, T06D);
`apps/admin/src/router.tsx`; `apps/client/src/router.tsx`; `tools/stripe-mock/server.mjs` and
`packages/server/src/billing/stripe.ts` (T06B, T06D); `packages/server/src/limits/quota.ts`
(T06C, T06D); `tools/accept/suites.json`, `package.json` scripts, `.env.example`;
`docs/contracts/tenancy.md`; the shared documents (added lines only).

## 11. Corrections

**`autobuild/tracks.json`.**
- T06A becomes S3 only: needs `T01A`, `T02A`; 12 steps.
- New T06C (S4): needs `T01A`, `T02A`; 13 steps.
- T06B (F16 without usage billing): needs `T01A`, `T01C`, `T02A` (the job and the mail path;
  the roadmap's "needs S2"); 16 steps.
- New T06D (F16, usage billing): needs `T06B`, `T06C`; 5 steps.
- T09A needs `T02A`, `T06C` (not T06A). T20 needs `T12`, `T06C` (not T06A). T13A (`T03`,
  `T06A`) and TS6 (`T06A`) stay. Nothing needs T06B or T06D.

**`docs/plan/BUILD_ORDER.md`.** Part 6: 46 steps, not 16. The interrupt row "limits start to
apply" is true only after the owner sets `LIMITS_ENFORCE=1`; "billing states mapped" moves no
tenant to another stage.

**`docs/plan/ROADMAP.md`.**
- S3: the log is a ring of 16 fixed parts; "nothing changed" rests on a second table
  (`feed.ticks`); the feed also tells that a type changed without naming every id.
- S4: limits "at the front door" are an owner step; limits count per process until a shared
  store exists; the storage quota's call site depends on F1 (T03); "bulk in transactions of at
  most 1,000 rows" is met by one row per transaction in a job.
- F16: non-payment never closes a tenant by itself; closed trial tenants are deleted by hand
  until S5; usage billing is its own track; no plan is added by the build (prices are open).

**`docs/plan/DATA_MODEL.md`.** `change_log` (ring, `feed.ticks`, `change_feed_epoch`);
`billing_state` is columns of `tenant_billing` plus a function; new `billing_policy`,
`trial_offers`, `trial_uses`, `billing_notices`, `meter_reports`, `imports`, `import_chunks`,
`import_done`.

**Not settled, and what was chosen.**
- Whether a session check may be cached to make a poll cheaper: not done (a sign-in change);
  a poll costs two platform queries.
- The default numbers of the limit keys and of the trial limits are the designer's; staff
  change them as data.
- Whether trial limits apply to trials with a card: chosen yes (one rule).
- The reminder mails start switched on in the `default` policy; the owner switches Stripe's off.
