# Design of part 1: launch

Three tracks build this part side by side: **T01A**, **T01B** and **T01C**. The requirements
(Q1.1 to Q1.14) are in `autobuild/archive/T01A/SPEC.md`, `autobuild/archive/T01B/SPEC.md` and
`autobuild/archive/T01C/SPEC.md`.

| Track | Needs | Builds | Requirements | Sections here | Steps | Migrations, online steps |
| --- | --- | --- | --- | --- | --- | --- |
| T01A, sign-in and tenancy | T00 | F-01 (1.1), F-02 (1.2), the read-only stage (1.8), custom-domain safety (1.10), the tenant domain (1.11), staff access (1.13), a release waits for its migration (10.2) | Q1.1, Q1.2, Q1.6, Q1.8, Q1.9, Q1.12, Q1.13 | 2.1, 2.2, 2.5, 2.7, 2.8, 2.10, 2.11; 3.1; 3.2 (`0110`); 3.3 (`0100`); 4.1, 4.2, 4.4 to 4.6; the last point of 4.8; 5; 6 | `T01AS01` to `T01AS17` | platform `0100` to `0106`, tenant `0110`, online `0100` |
| T01B, record index and K3 | T00 | The shared index table and K3 (1.3) | Q1.3, Q1.4 | 2.3; 3.2 (`0111`); 3.3 (`0101`); 4.7 | `T01BS01` to `T01BS07` | tenant `0111`, online `0101` |
| T01C, plan extras, tax, nightly copies, recovery | none; starts before T00 is merged | The `staff` key and plan extras (1.5, 1.6), tax (1.9), nightly copies and recovery (1.12), the hosted-restore command (12.9), monitors and health (12.12) | Q1.5, Q1.7, Q1.10, Q1.11, Q1.14 | 2.4, 2.6, 2.9, 2.12; 4.3; 4.8 without its last point | `T01CS01` to `T01CS08` | none |

No track of the three depends on another. Where two of them add lines to the same file
(`packages/server/src/cron.ts`, `packages/db/test/client-role.extras.json`,
`packages/db/test/tenant-rows.ts`, `packages/server/src/routes/health.ts`, the shared
documents), a conflict when `main` is merged is resolved by keeping both sides. T01C uses
nothing T00 adds and changes no frozen file.

## 1. What this part delivers, and what stays out

Part 1 does the work of `docs/HUMAN_TODO.md` items 1.1 to 1.3 and 1.5 to 1.13, and item 10.2.
It closes the two open security findings (F-01, F-02). It makes a filtered, sorted list fast at
2,000,000 records (K3). It adds the feature key `staff` and puts the six extras into plan
`standard`. It adds a read-only stage before the full lock for a customer who has not paid. It
turns on tax in Checkout. It adds the three safety rules for custom domains. It moves customer
workspaces to their own domain. It builds the nightly copies and the procedure to come back at
another host. It shows tenants every staff access to their data. It makes a release wait for
its migration. For items 12.9 and 12.12 it writes the procedures and the small commands they
use.

**Stays out.** Item 1.4 was done by T00 (the search box, and scans that visit every screen).
Item 1.7 needs no work. T00 also delivered the frozen-contract guard, `--gate` on the KPI
commands, the findings check and the GitHub job `e2e`: this part uses them and does not design
them again. No account is created, nothing is deployed, no hosted database is touched. Index
use for ranges, for text, and the split of the records table are group S1 (T02B). Trials,
plans and the later billing stages are F16 (T06B). The standby region is S7.

## 2. Design decisions

### 2.1 F-01: how the sign-in library reaches its tables (item 1.1)

Today the client role (`erp_client`) holds table grants on schema `auth`, because the sign-in
library (Better Auth) sends SQL through a generic adapter (`packages/server/src/auth/adapter.ts`).
SQL injected into the client API could read every email and session.

**Choice: keyed access functions.** The client instance gets a second adapter,
`packages/server/src/auth/adapter-functions.ts`. It sends no table SQL. Every call goes to a
static `SECURITY DEFINER` function `platform_api.auth_<table>_<verb>` (a function that runs
with its owner's rights, not the caller's). Each function takes one key: one value of one
listed column, such as a session token or a user id. A read returns only the rows of that key.
The adapter then applies the rest of the library's query (further conditions, sort, limit,
selected columns) in JavaScript. A query with no condition on a listed key throws
`AUTH_KEY_REQUIRED`: it fails closed. The list of keys is `packages/server/src/auth/keys.ts`
and is mirrored in `docs/contracts/tenancy.md` §1.3.

**Reason.** The library's queries vary and change with its version, but the keys it looks rows
up by are few and stable. Thirty-eight small functions cover them. Nothing in them is dynamic
SQL.

**Rejected.** One generic function `auth_op(model, op, where)`: it is the table grant under
another name, and it needs dynamic SQL inside a `SECURITY DEFINER` function. One function per
query shape of the library (about fifty): it breaks at each library upgrade. Writing the
email-code sign-in ourselves in SQL: it replaces a patched, tested library with new sign-in
code. Hashing session tokens: not in the finding, and the library reads tokens back.

**The old adapter stays** for the staff instance (schema `staff`, role `erp_admin`), unchanged.

**A key that turns out to be missing.** A census test (section 9) records every (model,
operation, key) the server suites and the browser suite use. A key is added only when a test
of an allowed route or server call fails without it. It is then added to `keys.ts`, to tenancy
§1.3 and to a new migration, and named in the step report for the reviewer.

**What remains possible, said plainly.** SQL run as `erp_client` can no longer list or dump
users, sessions, members or invitations, nor update or delete rows freely. It can still call
the functions: look up one user by an email it already knows, plant a sign-in code, or create
a session for a user id it knows. The functions trust their caller, as every `platform_api`
function does (tenancy §3). This is written into tenancy §1.3 and `docs/THREAT_MODEL.md`.

### 2.2 F-02: the branding function (item 1.2)

The checklist decides: `platform_api.branding_set(uuid, jsonb)` is revoked from `erp_client`.
Only staff code (`erp_admin`) sets branding. The three callers that used the client role
(`tools/seed/index.mjs` line 262, `packages/server/test/isolation/world.ts` line 277,
`packages/server/test/isolation-inputs/platform-api.ts`) call `platformApi('admin')`.

### 2.3 K3: the shared index table (item 1.3)

A list filtered and sorted at 2,000,000 records takes about 600 ms because every query reads
the JSON of every record of the type. Decision record: SPEC section 3 and
`docs/plan/DATA_MODEL.md` name the table `tenant.record_index`.

**Fork 1, the shape.** Choice: one row per record and indexed field, with one typed value
column per kind of value, and one partial index per value column. Rejected: one text column
for every value (numbers and dates would sort wrongly); one PostgreSQL index per tenant field
(thousands of indexes in a shared table).

**Fork 2, which fields.** Choice for this part: fields flagged `indexed` whose type is number,
date, date-time, choice, relation or user. For text, email, phone, URL, boolean, money,
multi-choice and long text the flag still has no effect. Reason: the store compares text
through an ICU collation and sorts choices by option position; an index that disagrees with
the store would change results. Boolean is too unselective to help. S1 extends the list.

**Fork 3, when the index may be used.** Choice: a state row per field
(`tenant.record_index_fields`) with `ready`. The planner uses a field only when it is flagged
in the current configuration and its state row is ready. Writes keep the entries of every
field that has a state row, flagged now or not, so taking the flag away and setting it again
cannot leave stale entries. Rejected: using the index as soon as the flag is set (records
written before would be missing from it).

**Fork 4, who fills the index for records that exist.** Choice: a job `record-index-fill` in
the every-minute scheduled route, and the online step `0101_launch_record_index_fill`, both
calling one function. Rejected: filling inside a user's save (a save on a large type would
take seconds). The fill of a field starts no sooner than 60 seconds after its state row was
created, so every write that began before the row existed has finished. A fill page locks its
records with `FOR SHARE`, so it reads the value a concurrent save left.

**Fork 5, how `list` uses it.** The result of `list` never changes; only the plan does. Index
entries only supply candidate ids. Rows always come from `tenant.records` with the full filter,
the read conditions and the full sort order, as today (`CLAUDE.md`, Data).

1. *Lookup plan.* The first top-level `and` part of the filter that is `eq` or `in` on a ready
   field: if the index holds at most 20,000 entries for those values, they are the candidates.
   Always exact.
2. *Walk plan.* The first sort key is a ready field of type number, date or date-time. Take the
   value `B` of the N-th index entry in sort order, counted from the cursor (the place the
   previous page ended). The candidates are all entries from the cursor's value up to and
   including value `B`: whole groups of equal values. Every record outside the candidates sorts
   strictly after every candidate, so when the candidates yield `limit + 1` matching rows the
   page is exact. N is 2,000; if too few rows match, 20,000; then today's plan. If fewer than N
   entries are left, the candidates are all of them, and when they do not fill the page (records
   without a value come last) today's plan answers. A candidate set over four times N falls
   back as well.
3. Otherwise today's plan.

Rejected: an index-only answer (it would bypass the read conditions); combining several
indexes; using the index for totals (S1 and S9). The K3 query (status equals one of eight,
amount in a range, sorted by day, page 1 and page 21) is served by the walk plan on `day`.

**Fork 6, `pnpm kpi:k3`.** It records a reading on every run. The step tag comes from
`K3_STEP`, else the current step id in `autobuild/state.json`, else `manual` (today it defaults
to `S025`). When it cannot measure it appends a row "no reading: <reason>" to `docs/KPI_LOG.md`
and exits 1. `--gate` is T00's.

### 2.4 The `staff` key and the plan's extras (items 1.5, 1.6)

Decided by the owner (`docs/DECISIONS.md`, `OWNER:` lines). `FEATURES` gains `staff`. The
constant `STANDARD_PLAN.features` in `tools/seed/platform.mjs` becomes `core`, `builder`,
`editor.visual`, `records.csv`, `ai.chat`, `domains.custom`, `records.pdf`, `records.search`.
The seed only adds missing plan features, so running it again on an existing database adds the
six. A test that relied on plan `standard` lacking an extra gets its own plan fixture; no test
is weakened.

### 2.5 The read-only stage (item 1.8)

Decision 019 and `docs/REQUIREMENTS.md` section 9 decide the stages. Today's code has one
date: `tenant_runtime.locked` (frozen, tenancy §3).

**Choice: a second function, nothing frozen changes.** `platform_api.billing_stage(p_tenant_id)`
returns `stage` (`ok`, `past_due`, `restricted`, `shut`), `restricted_at` and `shut_at`.
`tenant_runtime` and its `locked` column stay exactly as they are and are no longer what the
API enforces. Rejected: changing `tenant_runtime` (a frozen row, and every caller at once).

**The dates.** `restricted_at = coalesce(grace_until, past_due_since + grace_days days)`: the
same formula as today's lock. `shut_at = coalesce(shut_until, restricted_at +
greatest(shut_days - grace_days, 0) days)`. Defaults: `grace_days` 14, `shut_days` 30. A staff
extension of the grace (`grace_until`) moves the shut date with it; `shut_until` sets it
directly.

**Enforcement** is in one place, `packages/server/src/middleware/rpc.ts`. Each procedure's
meta gains an optional `effect`: `read`, `change` or `spend`. A procedure without one counts
as `change`, so a procedure added by another track is refused in the read-only stage until
somebody classifies it. In `restricted`, a procedure that is not `lockExempt` and not `read`
answers the new error `TENANT_READ_ONLY` (402). In `shut`, a procedure that is not
`lockExempt` answers `TENANT_LOCKED`, as today. Rejected: enforcing in the record store (the
builder, members and domains would each need their own guard).

**Display.** In `restricted` the server maps the output of `config.resolved` to read-only:
create, update and delete access off, every field read-only, both grants off. Blocks then hide
their save buttons without knowing about billing. This is display only; the middleware
enforces.

### 2.6 Tax in Checkout (item 1.9)

`checkoutParams` (`packages/server/src/billing/checkout.ts`) always adds
`automatic_tax: { enabled: true }`, `tax_id_collection: { enabled: true }`,
`billing_address_collection: 'required'`, and, when it passes a `customer`,
`customer_update: { address: 'auto', name: 'auto' }`. There is no switch: VAT is due from the
first sale. The price carries `tax_behavior: 'exclusive'` (the price is without tax; Stripe
adds it); that is a Stripe setting, set by the owner's checklist and by the live check for its
own price. Rejected: an environment switch (a forgotten switch means sales without VAT).

### 2.7 Custom-domain safety (item 1.10)

Decision 015 decides the rules. Already built: a pending name is held against every tenant,
and at most 10 custom domains per tenant (`platform_api.domain_request`). Missing and added:

- A pending request expires 7 days after `requested_at`.
- Every active custom domain is checked again when its last check is older than 60 minutes.
  The first failure sends a warning. After 48 hours of unbroken failure the domain is
  deactivated. An error of the hosting adapter itself is not a failure.
- Deactivation, expiry and removal by the tenant all go through one new function,
  `platform_api.domain_deactivate`, which deletes the domain row and every session created on
  that hostname.

**Fork: how sessions on a name are found.** Choice: a new column `auth.session.host`, set when
the session is created. Rejected: ending all sessions of the tenant (people on the workspace's
own subdomain would be signed out too). Cookies are host-only, so a session on a name that no
longer resolves is already useless; deleting the rows makes sure it stays so if the name is
connected again.

**`HOSTING_CNAME_TARGET`.** When `HOSTING_API_TOKEN` is set and `APP_ENV` is `production`, the
client API refuses to start without `HOSTING_CNAME_TARGET`, and the name shown to tenants is
always that value, never the one the hosting provider recommends.

### 2.8 Workspaces on their own domain (item 1.11)

Decided by the owner (`docs/REQUIREMENTS.md` section 3, D6) and decision 015.

**Setting.** `TENANT_DOMAIN`, beside `APP_DOMAIN`, read by `tenantDomain()` in
`packages/server/src/domain.ts` and by `packages/db/src/resolve-tenant.ts`.

- `app.<APP_DOMAIN>` and `admin.<APP_DOMAIN>` are the platform's addresses.
- A workspace is `<name>.<TENANT_DOMAIN>`, exactly one label.
- When the two differ, no address at or under `APP_DOMAIN` resolves to a tenant, unless it is
  under `TENANT_DOMAIN`.
- Unset outside production, `TENANT_DOMAIN` equals `APP_DOMAIN` and everything behaves as
  today. This keeps the frozen tests and every suite that sets only `APP_DOMAIN` unchanged.
- In production it must be set, differ from `APP_DOMAIN`, and neither may be under the other.
  If not, both APIs refuse to start and `/api/health` answers 503 with reason
  `tenant-domain-invalid`.
- Outside production `TENANT_DOMAIN` may lie under `APP_DOMAIN`. The local stack and the
  browser suite use `APP_DOMAIN=localhost:<port>` and `TENANT_DOMAIN=ws.localhost:<port>`:
  every name under `localhost` reaches the local machine without DNS.

**Reserved names.** The five names become a table, `platform.reserved_subdomains`, filled by
the migration with the names of decision 015 (at least 300: the platform's own, common service
and mail names, role names, brand names). The same list is the exported array
`RESERVED_SUBDOMAINS` (`packages/db/src/reserved-subdomains.ts`); a test compares the two. A
look-alike rule is added: fold `0` to `o`, `1` to `l`, `3` to `e`, `4` to `a`, `5` to `s`,
`7` to `t`, drop hyphens, and compare again; and a name with a hyphen-separated part equal to
`admin`, `login`, `signin`, `sso`, `auth`, `secure`, `security`, `support`, `billing`,
`account`, `staff`, `internal`, `status`, `api`, `app`, `www` or `mail` is reserved. One SQL
function (`platform.subdomain_reserved`) and one TypeScript function (`isReservedSubdomain`)
hold the rule; a test runs both over the same 1,000 names.

Rejected: keeping one domain with a longer reserved list (the owner decided otherwise; a
separate domain also keeps a tenant's page from ever sharing a site with the platform's).

### 2.9 Nightly copies (item 1.12)

`docs/plan/STACK.md` decides the provider and shape: Amazon S3 in Stockholm with Object Lock
(storage that refuses to change or delete a file before a set date), a scheduled container,
30 daily and 3 monthly copies, a monthly restore check, a heartbeat (a signal whose absence
raises an alert) at the uptime service.

**Choice: a tool that runs anywhere, with a storage adapter.** `tools/backup/` holds the copy,
the check and the restore. The adapter has two drivers: `file` (a folder; the stand-in, which
refuses overwrite and early deletion like Object Lock) and `s3`. The container and the bucket
are described in files (`tools/backup/Dockerfile`, `tools/backup/aws/backup.yml`) that nothing
in the build runs.

**Fork: export from a database branch, or directly.** STACK names an export from a Neon
branch. Choice at launch: `pg_dump` directly, inside one exported snapshot, so the copy is
consistent and the row counts taken in the same snapshot can be compared after a restore.
Reason: it works at every PostgreSQL host, which the recovery procedure needs, and the
databases are small at launch. The branch export is a later tuning.

**Fork: who deletes old copies.** Choice: the bucket, by lifecycle rules (`daily/` after 30
days, `monthly/` after 93). The job's credentials cannot delete. Rejected: deletion by the
job (a stolen job credential could then destroy copies).

**The role.** `pg_dump` under forced row-level security refuses to run for a role that cannot
bypass it. The job uses a role `erp_backup` (login, `BYPASSRLS`, member of
`pg_read_all_data`); locally the superuser stands in. The tool checks the role first and stops
with a clear message.

### 2.10 Staff access is visible (item 1.13)

Decided by `docs/REQUIREMENTS.md` section 9 (B5).

**Fork: where the list lives.** Choice: a tenant table, `tenant.staff_access`, written through
`commitChange` at the moment a support sign-in is redeemed. Rejected: reading
`platform.staff_audit` (staff data; the client role must not read it, and no SQL may join
platform and tenant schemas).

**Fail closed.** `redeemSupport` (`packages/server/src/routes/handoff.ts`) first writes the
row, then creates the session. If the row cannot be written, there is no session.

**The email** goes out through the outbox, not inside the request: the event
`staff_access.started` gets the first registered outbox handler. It is retried on failure; a
retry can send a second copy to an admin who already got one. Rejected: sending inside the
request (a mail outage would block support, or the mail would be lost).

**Who is told.** The tenant's admins: members whose roles hold the grant `manageMembers`. If
there is none, the person responsible for payment. Helper `tenantAdmins(tenantId)`.

**What is shown.** The staff member's name, the member signed in as, start and end. The
staff's reason is not shown at launch (F12 decides that).

### 2.11 A release waits for its migration (item 10.2)

Today Vercel deploys a push to `main` at once, while CI is still migrating.

**Choice: CI deploys.** Both `apps/*/vercel.json` gain
`"git": { "deploymentEnabled": { "main": false } }`, so Vercel no longer deploys `main` by
itself (previews of other branches stay). `.github/workflows/ci.yml` gains a job `deploy` that
needs `verify`, `e2e` and `migrate`, and deploys the same commit to both projects with the
Vercel command line. `migrate` and `deploy` share a concurrency group, so two pushes cannot
interleave. The job is skipped while its secrets are missing, and fails when the deploy
secrets are set but the migration did not run.

**Rejected.** A deploy hook called from CI: it deploys the head of the branch, which may be a
newer commit whose migration has not run. Waiting inside Vercel's build: the build cannot see
the CI job without a GitHub token of its own.

**Online steps** are not run by CI: they can run long and need other roles. Code never depends
on a finished online step (sections 2.3 and 3.4). `docs/RUNBOOK.md` says to run `pnpm
db:online` after a release that adds one.

### 2.12 The timed hosted restore and uptime from outside (items 12.9, 12.12)

Both are the owner's and Claude Code's live work. This part writes the procedures in
`docs/RUNBOOK.md` and three small things: a command that checks a restored copy and logs the
time; a file listing the monitors; and a health answer that asks the database on every call.
Today `/api/health` caches a good answer for 60 seconds, so an outside check every 30 seconds
would miss a short database outage. The role check stays cached; a `select 1` is added on
every call.

Rejected: a command that creates the monitors through the uptime service's API. Without an
account it could only be tested against a stand-in written from memory.

## 3. Data

All migrations are additive. Numbers are in block 0100 to 0199. No migration of this part
needs `-- erp:no-transaction`: every index is on a new table.

### 3.1 Platform database, `packages/db/migrations/platform/`

**`0100_launch_auth_functions.sql`** (item 1.1)

- Column `auth.session.host text` (null for sessions that exist).
- 38 functions in `platform_api`, each `language sql` or `plpgsql`, `security definer`,
  `set search_path = pg_catalog, auth`, owned by `erp_migrator`, execute granted to
  `erp_client` and `erp_admin`, never overloaded. Rows are returned as `setof jsonb`
  (`to_jsonb(row)`), so the client role needs nothing in schema `auth`. Inserts take the row as
  `jsonb` and accept only the table's columns. Updates take a patch as `jsonb`; a column
  outside the writable list raises `AUTH_COLUMN_NOT_WRITABLE`. An array of more than 200 keys
  raises `AUTH_TOO_MANY_KEYS`. A list returns at most 200 rows per call.

| Table | Functions | Notes |
| --- | --- | --- |
| `user` | `auth_user_get(p_ids uuid[])`, `auth_user_by_email(p_email text)`, `auth_user_insert(p_row jsonb)`, `auth_user_update(p_id uuid, p_patch jsonb)` | Writable: `name`, `image`, `email_verified`, `updated_at` |
| `session` | `auth_session_by_token(p_token text)`, `auth_session_insert(p_row jsonb)`, `auth_session_update(p_token text, p_patch jsonb)`, `auth_session_delete(p_token text)` | Writable: `expires_at`, `updated_at`, `active_organization_id`. Never `tenant_id`, `user_id`, `token`, `support_staff_id`, `handoff_id`, `host`. The rule that a support session cannot be extended (`least()` in today's adapter) moves into `auth_session_update`. There is no lookup of sessions by user |
| `account` | `auth_account_by_user(p_user_id uuid)` | Read only |
| `verification` | `auth_verification_by_identifier(p_identifier text)`, `auth_verification_get(p_id uuid)`, `auth_verification_insert(p_row jsonb)`, `auth_verification_update(p_id uuid, p_patch jsonb)`, `auth_verification_delete(p_ids uuid[])`, `auth_verification_delete_expired(p_identifier text)`, `auth_counter_hit(p_key text, p_window_seconds int)` | Writable: `value`, `expires_at`, `updated_at`. `auth_verification_delete` returns the deleted rows, so "use this code once" stays one statement. `p_identifier` null deletes every expired row. `auth_counter_hit` builds the identifier `rate-limit:<key>` itself and returns the count; it replaces the SQL of `packages/server/src/auth/rate-limit.ts` |
| `organization` | `auth_organization_get(p_ids uuid[])`, `auth_organization_by_slug(p_slug text)`, `auth_organization_by_customer(p_stripe_customer_id text)`, `auth_organization_insert(p_row jsonb)`, `auth_organization_update(p_id uuid, p_patch jsonb)` | Writable: `name`, `logo`, `metadata` |
| `member` | `auth_member_get(p_id uuid)`, `auth_member_list(p_organization_id uuid, p_user_id uuid, p_limit int, p_offset int)`, `auth_member_by_user(p_user_id uuid)`, `auth_member_count(p_organization_id uuid)`, `auth_member_insert(p_row jsonb)`, `auth_member_update(p_id uuid, p_patch jsonb)`, `auth_member_delete(p_id uuid)` | `auth_member_list` orders by `(created_at, id)`; `p_user_id` null lists the organization. Writable: `role` |
| `invitation` | `auth_invitation_get(p_id uuid)`, `auth_invitation_list(p_organization_id uuid)`, `auth_invitation_count_open(p_organization_id uuid)`, `auth_invitation_count_recent(p_organization_id uuid)`, `auth_invitation_insert(p_row jsonb)`, `auth_invitation_update(p_id uuid, p_patch jsonb, p_expect_status text)` | Writable: `status`. With `p_expect_status` the update happens only if the status still has that value, and the function returns the number of rows changed (the library's claim of an invitation). `count_recent` counts the last 24 hours and replaces the SQL in `members.ts` |
| `subscription` | `auth_subscription_by_stripe_id(p_stripe_subscription_id text)`, `auth_subscription_save(p_row jsonb)`, `auth_subscription_seats(p_tenant_id uuid)`, `auth_customer_of_tenant(p_tenant_id uuid)` | They replace the statements of `packages/server/src/billing/store.ts`. `auth_subscription_save` is today's upsert, and also sets the organization's `stripe_customer_id` when it is null |

**`0101_launch_auth_revoke.sql`** (item 1.1): `revoke all on all tables in schema auth from
erp_client; revoke usage on schema auth from erp_client;`. `erp_admin` keeps its grants.

**`0102_launch_branding_revoke.sql`** (item 1.2):
`revoke execute on function platform_api.branding_set(uuid, jsonb) from erp_client;`

**`0103_launch_billing_stage.sql`** (item 1.8)

- `platform.tenant_overrides`: `shut_days integer not null default 30` (a constant default, so
  no table rewrite), `shut_until timestamptz`.
- `platform_api.billing_stage(p_tenant_id uuid) returns table (stage text, restricted_at
  timestamptz, shut_at timestamptz)`; `TENANT_NOT_FOUND` for an unknown tenant; granted to both
  roles. `stage` is `ok` without `past_due_since`, `past_due` before `restricted_at`,
  `restricted` before `shut_at`, then `shut`.

**`0104_launch_domain_safety.sql`** (item 1.10)

- `platform.tenant_domains`: `requested_at timestamptz not null default now()`,
  `checked_at timestamptz`, `failing_since timestamptz`.
- `platform_api.domain_check_record(p_tenant_id uuid, p_hostname text, p_ok boolean) returns
  timestamptz`: sets `checked_at = now()`; on success clears `failing_since`; on failure sets
  it if null; returns `failing_since`. Only for a row of that tenant with kind `custom`.
- `platform_api.domain_deactivate(p_tenant_id uuid, p_hostname text) returns integer`: deletes
  the row (kind `custom`, that tenant) and the rows of `auth.session` with that `tenant_id`
  and `host`; returns the number of sessions ended; `DOMAIN_NOT_FOUND` otherwise.
- `platform_api.domain_due(p_tenant_id uuid) returns table (hostname text, status text,
  requested_at timestamptz, checked_at timestamptz, failing_since timestamptz)`: the tenant's
  custom rows that are pending, or active with `checked_at` null or older than 60 minutes.
- All three granted to both roles.

**`0105_launch_tenant_domain.sql`** (item 1.11)

- `platform.reserved_subdomains (name text primary key, reason text not null)`, filled by the
  migration; no grant to `erp_client`.
- `platform.subdomain_reserved(p_name text) returns boolean` (the list and the look-alike
  rule); not granted to `erp_client`.
- `create or replace` of `platform_api.signup_create` and `platform_api.provision_tenant`,
  with the same signature and body as in `0003_platform_api.sql`, the line
  `in ('admin', 'app', 'api', 'www', 'staging')` replaced by `platform.subdomain_reserved(...)`.
  `signup_create_staff` follows if it holds its own copy of the line.
- A guard at the end: the migration raises an exception when a row of `platform.tenants` has a
  subdomain the new rule reserves. No tenant is cut off silently; none exists on a hosted
  database, and the local seeds use `acme` and `globex`.
- The old check constraint of `0002` with the five names stays.

**`0106_launch_staff_access.sql`** (item 1.13)

- `platform.handoffs`: `staff_name text`.
- `platform_api.handoff_staff(p_handoff_id uuid) returns table (staff_id uuid, staff_name
  text)`: one row for a hand-off of kind `support`, none otherwise; granted to both roles. The
  frozen row of `handoff_redeem` is untouched.

### 3.2 Tenant database, `packages/db/migrations/tenant/`

**`0110_launch_staff_access.sql`**

```
tenant.staff_access (
  tenant_id uuid not null, id uuid not null,
  handoff_id uuid not null, staff_id uuid not null, staff_name text not null,
  user_id uuid not null, started_at timestamptz not null, expires_at timestamptz not null,
  primary key (tenant_id, id), unique (tenant_id, handoff_id)
)
```

Protected with `tenant_fn.protect`. `erp_client`: `SELECT, INSERT` (append-only). `erp_admin`:
`SELECT`.

**`0111_launch_record_index.sql`**

```
tenant.record_index (
  tenant_id uuid not null, type_id uuid not null, record_id uuid not null, field_id uuid not null,
  v_num numeric, v_date date, v_time timestamptz, v_text text collate "C", v_id uuid,
  primary key (tenant_id, type_id, record_id, field_id)
)
tenant.record_index_fields (
  tenant_id uuid not null, type_id uuid not null, field_id uuid not null,
  ready boolean not null default false, fill_after uuid,
  created_at timestamptz not null default now(), ready_at timestamptz,
  primary key (tenant_id, type_id, field_id)
)
```

Five partial indexes on `record_index`, one per value column:
`record_index_<col>_idx on (tenant_id, type_id, field_id, <col>, record_id) where <col> is not
null`. Number goes to `v_num`, date to `v_date`, date-time to `v_time`, the option id of a
choice to `v_text`, a relation's or user's id to `v_id`. A field without a value has no entry.
A soft-deleted record has no entries. Both tables are protected with `tenant_fn.protect`;
`erp_client` gets `SELECT, INSERT, UPDATE, DELETE` on both, `erp_admin` `SELECT`.

For each new tenant table: its grants go into `packages/db/test/client-role.extras.json`, its
row factory into `packages/db/test/tenant-rows.ts`. `tenant_fn.purge_tenant` reads the table
list from the catalog and needs no change. The index tables are left out of a tenant's export
(they are derived); `staff_access` is exported.

### 3.3 Online steps, `packages/db/online/`

**`0100_launch_tenant_domain_hosts.ts`**: for each tenant, adds the row
`<subdomain>.<TENANT_DOMAIN>` (kind `subdomain`, active) to `platform.tenant_domains` if it is
missing, and sets the host in the organization's metadata. It does nothing when the two
domains are equal. The old row stays and never resolves again. Resumable through the tenant
cursor of `forEachTenant`; a second run changes nothing. The work is in
`tools/domains/backfill.ts`.

**`0101_launch_record_index_fill.ts`**: a thin file that calls `fillRecordIndex` for each
tenant (the work is in `tools/records/index-fill.ts`, which calls the record store). Pass 1
creates a state row for every flagged, supported field. Pass 2 waits until the newest state
row is 60 seconds old, then fills page by page: 1,000 records by id after `fill_after`, locked
`FOR SHARE`, entries upserted, `fill_after` saved, one `commitChange` per page (action
`record_index.fill`, event `record_index.filled`). When no record is left, `ready` becomes
true. Stopping and running again continues at `fill_after`.

### 3.4 What happens to what exists

- Sessions, users, members: untouched. Existing sessions have no `host`; they are ended by
  host only if created after this part.
- Tenants keep their configuration. A field already flagged `indexed` (one in the CRM
  template) gets its entries from the job or the online step; until `ready`, `list` uses
  today's plan.
- Overrides: every tenant gets `shut_days` 30. A tenant that is past its grace today is
  `restricted` (it can read again) until day 30.
- Hosts: with `TENANT_DOMAIN` equal to `APP_DOMAIN` nothing changes. On the hosted database
  no tenant exists before the first deployment, which sets `TENANT_DOMAIN`.
- `0101` revokes grants the old adapter needs. The code and the migration ship in one
  release, and the first hosted migration is the first deployment, so no old code runs
  against it.

## 4. Server, API and client

### 4.1 Sign-in adapter (1.1)

- New `packages/server/src/auth/adapter-functions.ts` (`functionAdapter(db)`), new
  `packages/server/src/auth/keys.ts` (`AUTH_KEYS`: per model, the key columns and the function
  of each). `packages/server/src/auth/instance.ts` uses it for the client instance.
- `packages/server/src/auth/members.ts` (`invitationsInLastDay`), `rate-limit.ts`
  (`countRequest`, also used by `procedures/ai.ts`) and `billing/store.ts` call the functions.
  After this no file of `packages/server/src` names a table of schema `auth`.
- `packages/db/src/platform-api.ts`: `branding_set` stays a method; called as the client role
  it now fails with 42501.

### 4.2 Billing stage (1.8)

- `packages/api-contract/src/meta.ts`: `effect?: 'read' | 'change' | 'spend'`.
  `read`: `records.list`, `records.get`, `records.totals`, `records.labels`,
  `records.exportCsv`, `records.search`, `config.resolved`, `builder.draftGet`,
  `builder.versions`, `members.list`, `domains.list`, `branding.get`, `signup.status`,
  `tenants.mine`, `me.get`, `billing.status`, `staffAccess.list`. `spend`: `ai.ask`. Every
  other procedure: `change`.
- `packages/api-contract/src/errors.ts`: `TENANT_READ_ONLY`, status 402.
- `packages/server/src/tenant-state.ts` reads `billing_stage` with `tenant_runtime` (same 30 s
  cache). `packages/server/src/middleware/rpc.ts` line 89 enforces as section 2.5 says.
- The sign-in before-hook refuses `POST /organization/accept-invitation` in `restricted` and
  `shut` (a new member changes the bill).
- `me.get` and `billing.status` gain `stage`, `readOnlyAt`, `shutAt`. `locked` stays and now
  means `stage === 'shut'`; `lockAt` now equals `shutAt`.
- `packages/server/src/billing/grace.ts`: `stageOf(...)` beside `lockAtOf`.
- Client (`apps/client/src/views/shell.tsx`, `apps/client/src/router.tsx`,
  `apps/client/src/views/billing/`): in `restricted` a
  banner for everyone, naming the person responsible for payment, with a link to the payment
  page for that person; a refused change shows one toast from the catalog. In `shut`, today's
  locked screen.
- Staff (`packages/api-contract-admin/src/overrides.ts`, `packages/server-admin`, `apps/admin`):
  `overrides.get` and `overrides.set` gain `shutDays` and `shutUntil`; the output gains
  `stage`, `restrictedAt`, `shutAt`; `billingStateSchema` gains `restricted` and `shut` beside
  the three values it has.

### 4.3 Tax (1.9)

`packages/server/src/billing/checkout.ts` as section 2.6. `tools/stripe-mock` keeps the four
fields on the session, refuses a session with `automatic_tax` and no way to get an address
(as Stripe does), and returns `total_details.amount_tax`.

### 4.4 Custom domains (1.10)

- `packages/server/src/auth/instance.ts`: the `session.create.before` hook sets `host`; the
  hand-off routes set it too. `host` is a library additional field, input off.
- `packages/server/src/custom-domains.ts`: `domainRecheckJob` works from `domain_due`. Pending
  and older than 7 days: remove at the hosting adapter, `domain_deactivate`, `commitChange`
  with action `domain.expire` and event `domains.expired`. Active and due: `checkDomain`, then
  `domain_check_record`. First failure: `commitChange`, action `domain.warn`, event
  `domains.failing`. `failing_since` 48 hours old: remove at hosting, `domain_deactivate`,
  action `domain.deactivate`, event `domains.deactivated`. `removeCustomDomain` calls
  `domain_deactivate` as well. At most 5 domains per tenant per call of the job.
- Outbox handlers `domains.expired`, `domains.failing`, `domains.deactivated` email the
  tenant's admins.
- `packages/server/src/adapters/hosting.ts`: the rule of section 2.7; the default
  `cname.vercel-dns.com` remains outside production only.
- `domains.list` gains `failingSince` and `expiresAt` per domain; the domains page shows them.
- Custom names at or under `APP_DOMAIN` or `TENANT_DOMAIN` are refused in `requestDomain`.

### 4.5 Tenant domain (1.11)

- `packages/server/src/domain.ts`: `tenantDomain()`, `domainSettingsProblem()`.
  `packages/server/src/middleware/host.ts`, `provision.ts`, `procedures/signup.ts`,
  `packages/server-admin` (tenant creation, support links), `apps/client/src/host.ts`,
  `packages/db/src/testing.ts` (`createTestTenant`) build workspace hosts from it.
- `packages/db/src/resolve-tenant.ts`: the rules of section 2.8.
- `packages/db/src/reserved-subdomains.ts`: `RESERVED_SUBDOMAINS` (re-exported where
  `contract.ts` exported it) and `isReservedSubdomain(name)`; `signup.start` uses it for an
  early answer.
- `packages/server/src/routes/health.ts` and the admin health route: reason
  `tenant-domain-invalid`.
- `tools/dev/stack.mjs`, `playwright.config.ts`, `e2e/helpers.ts`: `TENANT_DOMAIN=
  ws.localhost:<port>`. `.env.example`: the variable, marked "both".

### 4.6 Staff access (1.13)

- `packages/server-admin/src/procedures/support.ts`: `support.start` writes `staff_name`.
- `packages/server/src/routes/handoff.ts`, `redeemSupport`: `handoff_staff`, then
  `commitChange` (insert into `tenant.staff_access`, action `staff_access.start`, event
  `staff_access.started` with the row's id), then the session.
- `packages/server/src/tenant-admins.ts`: `tenantAdmins(tenantId): Promise<{ userId, email,
  name }[]>`.
- `packages/server/src/cron.ts`: `outboxHandlers['staff_access.started']`, in
  `packages/server/src/staff-access.ts`.
- Procedure `staffAccess.list` (`packages/api-contract/src/staff-access.ts`): feature `core`,
  scope tenant, effect `read`, grant `manageMembers`. Input `{ cursor?: string, limit?: number
  (1 to 100, default 50) }`. Output `{ items: { id, staffName, userId, userName, startedAt,
  expiresAt }[], nextCursor: string | null }`, newest first.
- Page `/settings/staff-access` in `apps/client`
  (`apps/client/src/views/settings/staff-access.tsx`), linked from the members settings; data
  through a hook of `@erp/blocks`.

### 4.7 Record index (1.3)

- `packages/records/src/store/index-entries.ts`: `maintainIndex(tx, view, record)`, called by
  create, update, remove, restore and CSV import in their own transaction; the value
  expression for each field type, used by the fill and the perf seed too.
- `packages/records/src/store/index-plan.ts`: `planList(view, query)` returning `lookup`,
  `walk` or `scan`; `packages/records/src/store/list.ts` runs it. Setting
  `RECORD_INDEX=off` forces `scan` (for comparison tests and as a switch in production).
- `packages/records/src/index-fill.ts`: `fillRecordIndex(tenantDb, view, budget)`.
  `packages/server/src/cron.ts`: job `record-index-fill`.
- `tools/perf/model.ts`: `status`, `amount`, `day` flagged `indexed`; `MARKER_ID`
  `k3-volume-v2`. `tools/perf/seed.ts` writes the entries and ready state rows set-based.
  `tools/kpi/k3.mjs` as fork 6.

### 4.8 Operations (1.12, 12.9, 12.12, 10.2)

- `tools/backup/store.mjs` (drivers `file`, `s3`), `run.mjs` (`pnpm backup:run`), `verify.mjs`
  (`pnpm backup:verify`), `restore.mjs` (`pnpm backup:restore --to <url> [--date
  YYYY-MM-DD]`), `live.mjs` (`pnpm backup:live`, the live check of the `s3` driver). Keys: `<name>/daily/<YYYY-MM-DD>.dump` and, on the first of a month,
  `<name>/monthly/<YYYY-MM>.dump`, each with `<key>.json` (size, sha256, PostgreSQL version,
  row count of every table). Environment: `BACKUP_DATABASES` (`name=url`, comma-separated),
  `BACKUP_STORE` (`file:<folder>` or `s3://<bucket>`), `BACKUP_REGION`, `BACKUP_SCRATCH_URL`,
  `BACKUP_HEARTBEAT_URL`, `BACKUP_VERIFY_HEARTBEAT_URL`. A heartbeat is called only after
  full success.
- `tools/rehearse/recovery.mjs` (`pnpm rehearse:recovery`): seeds a database, copies it to the
  `file` store, restores it into a second database as "another host", starts the API
  in-process against it, signs in a seeded user and reads a record; prints the time; `--log`
  appends a row to `docs/KPI_LOG.md`.
- `tools/rehearse/hosted-restore.mjs` (`pnpm rehearse:hosted-restore --url <restored>
  --started <time> [--log]`): checks a restored copy (migrations complete, tenants present,
  tables readable) and logs the time since `--started`.
- `tools/uptime/monitors.json`: the two health checks (30 s), the heartbeats `nightly-copy`
  (24 h, 3 h grace) and `restore-check` (32 days), the status page `status.<domain>`.
- `packages/server/src/routes/health.ts`: `select 1` on every call.
- `.github/workflows/ci.yml`, `apps/*/vercel.json`, `tools/checks/ci-workflow.mjs`,
  `tools/checks/deploy-config.mjs`: section 2.11. Secrets: `RELEASE_VERCEL_TOKEN`, `VERCEL_ORG_ID`,
  `VERCEL_CLIENT_PROJECT_ID`, `VERCEL_ADMIN_PROJECT_ID`.

### 4.9 Feature keys, jobs, events

- Feature key: `staff` (off; no plan has it; no code reads it yet).
- Jobs added to `jobs` in `cron.ts`: `record-index-fill`; `domain-recheck` grows.
- Outbox events: `staff_access.started`, `domains.expired`, `domains.failing`,
  `domains.deactivated`, `record_index.filled` (no handler).
- All built-in text and the emails come from the catalog, in every catalog language.

## 5. Isolation, sign-in and permissions

Six items change them. Each ships only after an independent review by an agent that did not
see the work (`docs/REQUIREMENTS.md` section 12). The review report is
`autobuild/reports/<step>.review.md`.

| Item | What changes | Attack cases to add | The reviewer examines |
| --- | --- | --- | --- |
| 1.1 | `erp_client` loses every table grant on `auth`; 38 functions replace them | K1 (`packages/server/test/isolation/sign-in-tables.test.ts`, rewritten): every verb on every `auth` table as `erp_client` fails 42501; no function returns rows without its key (null, empty string, empty array, `%`); `auth_user_get` with 201 ids fails; a patch naming `tenant_id`, `user_id`, `token`, `email`, `support_staff_id` or `handoff_id` fails; a support session's `expires_at` cannot be raised; `auth_member_list` of organization A returns no row of B; the census holds no key outside `keys.ts` | Every function body for a path that returns or changes rows beyond its key; `search_path`; that no function builds SQL from input; the residual risk text; that the adapter fails closed |
| 1.2 | `branding_set` is staff only | K1: the call as `erp_client` fails 42501; branding of tenant B unchanged | The grant list after the migration; the changed frozen test still proves what it proved for the other functions |
| 1.8 | A new refusal stage in the API | Stage matrix (`packages/server/test/billing-stage/matrix.test.ts`): for every client procedure and each of the four stages, allowed or refused as its `effect` and `lockExempt` say; a procedure without `effect` is refused in `restricted`; accepting an invitation is refused in `restricted`. K1: `billing_stage` of tenant B's id reveals nothing but the stage and dates | That no change path skips `rpc.ts` (routes outside the RPC: hand-off, webhook, cron, PDF); the classification of each procedure; the date formula against section 9 of the requirements |
| 1.10 | Sessions gain `host`; a function deletes sessions | K1: `domain_deactivate` and `domain_check_record` with tenant A's id and B's hostname change nothing; `domain_due` returns only the tenant's rows; after deactivation a request with the old cookie on that host gets 401 and a session on the subdomain still works | That `host` cannot be set by the client; that expiry cannot free a name another tenant is verifying; the 48-hour clock survives adapter errors |
| 1.11 | Which addresses resolve to a tenant | K1 (`packages/server/test/isolation/cross-cutting.test.ts`) and `packages/db/test/resolve-tenant-domain.test.ts`: `<name>.<APP_DOMAIN>` does not resolve when the domains differ; `app.<TENANT_DOMAIN>` and every reserved or look-alike name do not resolve and cannot be signed up or provisioned; a session of `acme.<TENANT_DOMAIN>` is refused on `app.<APP_DOMAIN>`; a custom name under either domain is refused; production with a missing or nested setting does not start | The host parsing (ports, case, trailing dot, extra labels); that sign-in on `app.<APP_DOMAIN>` still hands over only through the one-time link; the look-alike rule in SQL and TypeScript agree |
| 1.13 | A new tenant table and procedure; the support sign-in writes first | K1: `tenant.staff_access` rows of B are invisible to A (table and procedure); `erp_client` cannot update or delete a row; `handoff_staff` of an unknown id returns nothing. `packages/server/test/staff-access/`: `staffAccess.list` is refused without `manageMembers` | That no session exists when the write fails; that the staff member's email and the reason do not reach the tenant; the email recipients |

The new tenant tables (`record_index`, `record_index_fields`, `staff_access`) are covered by
`packages/server/test/isolation/tables.test.ts` through their row factories. K1 then counts 12
tenant tables and 36 procedures. K2 is the permission matrix of the record store
(`packages/permissions/test/contract/matrix.test.ts`, frozen); this part adds no case to it and
must keep it at 100 %. The stage matrix is a suite of its own.

## 6. Frozen contract clauses changed

Every change follows T00's guard: `pnpm contract:record`, one `- CONTRACT` line per file at
the end of `docs/DECISIONS.md` with the clause, the reason and the review report, and
`node tools/checks/frozen.mjs --reviewed` in the acceptance step.

| File | Clause | New wording, and why |
| --- | --- | --- |
| `packages/db/test/contract/client-role.allow.json` | tenancy §1.3 | The eight `auth` table entries and `USAGE on schema auth` go; the 38 `EXECUTE on platform_api.auth_*` entries come (F-01). They are in the frozen list, not the extras, because they are the sign-in boundary |
| same file | tenancy §1.4 | `EXECUTE on platform_api.branding_set` goes (F-02) |
| `packages/db/test/contract/client-role.test.ts` | §1.3, §1.5 | A new NEVER pattern: any privilege on a table of schema `auth`. New REFUSED statements: `select` on `auth.user`, `auth.session`, `auth.member` (the test F-01 names). Stricter than before |
| `packages/db/test/contract/platform-api.test.ts` | §3 | `branding_set` is granted to `erp_admin` only; its cases call as `admin`; its cross-tenant row becomes "the client role gets 42501" |
| `docs/contracts/tenancy.md` | §1.3 | "The client role holds no privilege on any table of schema `auth`. It reaches sign-in data only through the `platform_api.auth_*` functions listed here, each of which reads or changes the rows of one key." Then the table of section 3.1 and the residual risk of section 2.1 |
| same file | §1.4 | "`branding_set` is granted to `erp_admin` only." |
| same file | §3 | Reserved names: "the names of `platform.reserved_subdomains` and the look-alike rule" replaces the five names |
| same file | §4.2 | `resolveTenant`: the rules of section 2.8 with `TENANT_DOMAIN` |
| same file | §6 | One sentence added: a session records the host it was created on |
| same file | §9 | `createTestTenant`: host is `<subdomain>.<TENANT_DOMAIN>` |
| `docs/contracts/records.md` | §2.4, Deviation | The Deviation "`indexed` has no effect yet" becomes: it has effect for number, date, date-time, choice, relation and user fields, and never changes a result |

`packages/db/test/contract/resolve-tenant.test.ts` and the reserved-name cases of
`platform-api.test.ts` read `RESERVED_SUBDOMAINS` and set only `APP_DOMAIN`, so they are
expected to pass unchanged with the longer list. If one needs a change, it is recorded like
the others. `tenant_runtime`, `handoff_redeem` and the billing clauses do not change.

## 7. What people using the app notice

- Sign-in works as before. Nobody is signed out by this part.
- A workspace whose payment failed more than 14 days ago can be read, searched and exported
  again, with a banner; before, it was locked. After day 30 it is shut as before.
- Admins of a tenant get an email when staff sign in as one of their users, and see a new
  page with the list.
- Admins of a tenant with a failing custom domain get a warning, and after 48 hours the
  domain is disconnected; the workspace's own address always works.
- New tenants on plan `standard` see CSV, PDF, search, the visual editor, AI chat and custom
  domains without an override.
- Checkout asks for a billing address and offers a VAT number field, and shows a tax line.
- Workspace addresses move to the tenant domain. Nobody uses the hosted platform yet, so
  nobody has an old address to lose.
- Large lists with an indexed sort field answer faster. Saves on a type with indexed fields
  write one more small row per indexed field.

Kept small: every migration is additive and takes no long lock; fills run in the background
in small pages; the index is used only when ready; `RECORD_INDEX=off` switches it off without
a release.

## 8. Stand-ins, and lines for `docs/HUMAN_TODO.md`

| Missing | Stand-in in the build |
| --- | --- |
| AWS account, S3 bucket | Driver `file` of `tools/backup/store.mjs`; the `s3` driver is tested with an injected client |
| Uptime service | A local HTTP listener receives the heartbeat in tests |
| Stripe Tax | `tools/stripe-mock` |
| Vercel, GitHub secrets | The `deploy` job skips itself; checks read the files |
| Second database host | A second local database in `pnpm rehearse:recovery` |
| DNS for the tenant domain | `ws.localhost` |

Lines to add (added, never rewriting what is there; each marked with its track, "(from T01A)" or "(from T01C)"):

- 2.7: Claude Code creates the bucket and the nightly job from `tools/backup/aws/backup.yml`
  and the role `erp_backup`. Confirm: `pnpm backup:live` writes a copy, reads it back and
  is refused when it deletes it.
- 3: the role `erp_backup` (login, `BYPASSRLS`, member of `pg_read_all_data`) with the direct
  address.
- 4.2: the wildcard address `*.<tenant-domain>` on the client project; `app.` and `admin.`
  stay on `<domain>`.
- 5.1 and 5.2: `TENANT_DOMAIN=<tenant-domain>` in both projects. 5.5: `HOSTING_CNAME_TARGET`
  is required once `HOSTING_API_TOKEN` is set.
- 5.3: in Stripe test mode, switch on Stripe Tax, enter the Swedish registration, and set the
  price's tax behaviour to "exclusive", before item 9.2. 12.2: the same in live mode.
- 8.3: the tenant's address is `https://<subdomain>.<tenant-domain>`.
- 9: `pnpm test:live stripe` now expects a tax line.
- 10.2: the secrets `RELEASE_VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_CLIENT_PROJECT_ID`,
  `VERCEL_ADMIN_PROJECT_ID`. Confirm: on the first push to `main` the job `deploy` runs after
  `migrate`, and the Vercel project shows no deployment that started before it.
- 10: after a release that adds an online step, Claude Code runs `pnpm db:online`
  (`docs/RUNBOOK.md`).
- 12.9: `pnpm rehearse:hosted-restore --url <restored> --started <time> --log`.
- 12.12: create the monitors of `tools/uptime/monitors.json` (`docs/RUNBOOK.md`, "Uptime from
  outside"), and put the two heartbeat addresses into the nightly job.
- 1.12: the first night's copy, one `pnpm backup:verify --log` and one run of the whole
  recovery procedure against a second host, each written into `docs/KPI_LOG.md`.

## 9. Tests and measurements

- **Census** (`packages/server/test/auth/census.test.ts`): the function adapter records each
  (model, operation, key) when `AUTH_CENSUS_FILE` is set; the test fails for a key outside
  `keys.ts`. `packages/db/test/auth-functions.test.ts` tests each function as `erp_client`.
- **Plans agree** (`packages/records/test/index-plan.test.ts`): for generated filters, sorts,
  cursors and page sizes on a seeded type (with ties, empty values, deleted records, a field
  not ready, a field un-flagged and flagged again), `list` with the index returns exactly what
  `list` with `RECORD_INDEX=off` returns. `pnpm test:contract:indexed` passes.
- **Fill** (`packages/records/test/index-fill.test.ts`): stop and resume; a save during a
  fill; ready only at the end.
- **Stages**: the stage matrix of section 5; `e2e/nonpayment.spec.ts` gains "past day 14 reads but
  cannot save" and "past day 30 sees only the payment page".
- **Domains**: `packages/server/test/custom-domains-safety.test.ts` with a fake clock (7 days,
  60 minutes, 48 hours, adapter error); a new `e2e/extras/domains.spec.ts` for the page.
- **Tenant domain**: the whole browser suite runs with `TENANT_DOMAIN=ws.localhost:<port>`;
  `e2e/signin.spec.ts` checks the hand-over from `app.` to `<name>.ws.localhost`.
- **Staff access**: `e2e/support.spec.ts` finds the email in the fake inbox and the list entry.
- **Backup**: `tools/backup/test/` (retention keys, refusal of early deletion, a damaged copy
  fails the check, heartbeat only on success); `pnpm rehearse:recovery`.
- **Checks**: fixtures for `ci-workflow` (no `deploy` job; `deploy` without `needs: migrate`)
  and `deploy-config` (automatic deployment of `main` not off).

KPIs: K1 changes (12 tables, 36 procedures); K1 and K2 are run with `--gate`. K3 must reach
its target. K4 is run because migrations and online steps are added. K5 to K7 are run once to show they are not worse.

Acceptance, all three tracks together (each spec lists its own share; T01C runs its commands
without `--gate`): `pnpm verify`; `pnpm test:e2e`; `pnpm test:a11y`; `pnpm kpi:k1 --gate`;
`pnpm kpi:k2 --gate`; `pnpm kpi:k3 --gate`; `pnpm kpi:k4 --gate`; `pnpm rehearse:restore`;
`pnpm rehearse:recovery --log`; `node tools/checks/frozen.mjs --reviewed`;
`node tools/checks/findings.mjs --closed <step>` for the steps that close F-01 and F-02 (the
closing test file must contain the finding's id);
`pnpm test packages/db/test/contract/client-role.test.ts`; `pnpm seed` (the acme logo is set).

## 10. Interfaces other parts rely on

- **T05 (every sign-in method).** A new library table or key gets functions named
  `platform_api.auth_<table>_<verb>`, an entry in `keys.ts`, in tenancy §1.3 and in
  `client-role.allow.json` (a frozen change with a review). The client role never gets a
  table grant on `auth` again; the frozen test refuses it.
- **T06B (plans, trials, billing stages).** `platform_api.billing_stage` is the one source of
  the stage; `effect` on a procedure's meta; `TENANT_READ_ONLY`. F16 may add stages by
  replacing the function body; the four names stay.
- **T02A (job worker).** `outboxHandlers` keeps its shape (`Record<string, OutboxHandler>`);
  the four handlers and the job `record-index-fill` move to the worker unchanged in behaviour.
- **T02B (records split).** `tenant.record_index` and `tenant.record_index_fields` with the
  columns of section 3.2; `planList` returns `lookup`, `walk` or `scan`; entries only ever
  supply candidate ids. S1 adds ranges, text and the guard on unindexed filters.
- **Every track.** A new client procedure sets `effect`, or is refused in the read-only stage.
  A new tenant hostname is built with `tenantDomain()`. Emails to a tenant's admins use
  `tenantAdmins`. `session.host` exists.

Assumed about parts not built: the job worker of S2 is absent, so everything scheduled runs
in the every-minute route within its 20-second budget. For T01A and T01B, T00 is merged: the
guard, `--gate`, `--closed`, the job `e2e`. T01C assumes none of that.

## 11. Corrections

- **Split.** `autobuild/tracks.json` had one track T01 with 9 steps. The work is 26 build and
  review steps, so the part is three tracks that run side by side: T01A (17 steps, 8 of them
  with a Fable review; needs T00), T01B (7 steps; needs T00), T01C (8 steps; needs nothing).
  The roadmap's upper sizes for 1.1 and 1.3 are right; its lower ones are not.
- **Needs of later tracks.** T02B (records table split) needs T01B, for the index tables and
  `planList`. T05 (every sign-in method) needs T01A, for the function adapter, `keys.ts`,
  `session.host` and `tenantDomain()`. T06B (plans, trials, billing stages) needs T01A, for
  `billing_stage`, `effect` and `TENANT_READ_ONLY`, and T01C, for `STANDARD_PLAN` and the tax
  fields of `checkoutParams`. TS7A (standby copy) should also need T01C: it reuses the
  recovery procedure and `tools/backup`. TS6 (several databases) extends `BACKUP_DATABASES`
  and `tenantDomain()`; its need of T06A already puts it after both. No other track needs
  one of the three directly.
- **Unverified vendor details.** The `vercel.json` property and the Vercel command line
  (T01A), and the Neon role, the S3 settings, the Stripe parameters and the heartbeat
  addresses (T01C) were written from memory. Each spec tells the builder to check the
  vendor's documentation if it can be reached, and otherwise to keep the stand-in and add the
  line to `docs/HUMAN_TODO.md`.
- **Item 1.10** says the pending hold and the limit of 10 are missing; both are built
  (`0007_custom_domains.sql`). What is missing is the expiry, the hourly check and the
  deactivation.
- **Item 1.3** says "it was 570 ms"; the audit read 597 to 627 ms. The grouped total (850 to
  935 ms against 1,000 ms) is close to its limit and is not improved by this part.
- **`docs/plan/STACK.md`** names an export from a database branch for the nightly copy; this
  part dumps directly (section 2.9).
- **The live backup check** is `pnpm backup:live`, not `pnpm test:live backup`: live tests
  found by `pnpm test:live` live under `packages/*/test/live/`, and the tool does not.
- **T00's design** says the next online step is `0003_…`; by `autobuild/CHAIN.md` rule 1 this
  part uses `0100_` and `0101_`.
