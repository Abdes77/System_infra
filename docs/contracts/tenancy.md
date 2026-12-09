# Contract: tenancy, isolation, write path and sign-in containment

Pins R28 to R31, R33 and R34. Types: `packages/db/src/contract.ts`. The frozen tests in `packages/db/test/contract/` and `packages/server/test/contract/` cite the clauses below (§10); the code is built to satisfy them. A clause is never edited by a build step; a later step may only append a section "Deviations".

## 1. Roles and grants

Four login roles, created by `pnpm db:setup`. `erp_migrator` owns every schema, table and function and runs migrations; it is neither superuser nor `BYPASSRLS`, so the forced policy of §2 binds it too. The app roles are `erp_client` and `erp_admin`. `erp_dispatch` moves work into the job queue (§1.8).

- **1.1** An app role is not superuser, has no `BYPASSRLS`, `CREATEROLE`, `CREATEDB` or `REPLICATION`, is a member of no role, owns no object and holds `CREATE` on no database.
- **1.2** `erp_client` holds nothing outside `packages/db/test/contract/client-role.allow.json` plus `packages/db/test/client-role.extras.json` (same format, `"VERB, VERB on schema.object"` or `"USAGE on schema <name>"`; empty, extended only by a step whose brief says so). The comparison counts grants to `PUBLIC`, default privileges and column grants, in every database. So the first migration runs `alter default privileges for role erp_migrator revoke execute on functions from public`, and functions are granted by name. Functions of `platform_api` are never overloaded.
- **1.3** `auth`, exactly these verbs, taken from `docs/research/sign-in-library.md` (a table that exists has exactly its row, no more and no less):

  | Table | `erp_client` | Why |
  | --- | --- | --- |
  | `user` | `SELECT, INSERT, UPDATE` | first sign-in creates the user; no deletion |
  | `session` | `SELECT, INSERT, UPDATE, DELETE` | sign-in, refresh, sign-out |
  | `account` | `SELECT` | read at sign-out; no password or social accounts |
  | `verification` | `SELECT, INSERT, UPDATE, DELETE` | sign-in codes: created, replaced on a wrong attempt, deleted |
  | `organization` | `SELECT, INSERT, UPDATE` | created by provisioning only (§7.2); closed, never deleted |
  | `member` | `SELECT, INSERT, UPDATE, DELETE` | invitation accepted, member removed |
  | `invitation` | `SELECT, INSERT, UPDATE` | created, accepted, cancelled (status changes) |
  | `subscription` | `SELECT, INSERT, UPDATE` | billing plugin |

  Sign-in codes are stored hashed: the email-code plugin runs with `storeOTP: 'hashed'`. Columns of `auth` are the library's field names in snake case (`user_id`, `expires_at`, `active_organization_id`) plus, on `session`, `tenant_id`, `support_staff_id` and `handoff_id`.
- **1.4** `tenant`: `SELECT, INSERT, UPDATE, DELETE` on data tables; `INSERT` only on `audit_log`; `SELECT, INSERT` only on `config_versions`; `SELECT` only on `storage_state` and `INSERT` only on `records_copy_dirty` (the storage state of §4.1 is written by `erp_migrator` alone, and the ids its guard notes are read by `erp_migrator` alone). `platform_api`: `EXECUTE` on the functions of §3 except `signup_create_staff`. Schema `USAGE` on `auth`, `jobs`, `platform_api`, `storage`, `tenant` (and the default on `public`). `jobs`: `INSERT` only on `jobs.due`, never for a topic `job.staff.*`. `storage`: `SELECT` only on `storage.defaults`.
- **1.5** Never, whatever the extras say: `TRUNCATE`, `REFERENCES`, `TRIGGER` or `CREATE` on anything; anything in `platform`, `staff`, `tenant_fn` or `meta`; `DELETE` on `auth.user`, `auth.organization`, `auth.subscription`; `UPDATE` or `DELETE` on `tenant.config_versions`; more than `INSERT` on `tenant.audit_log`; a column-level grant.
- **1.6** `erp_client` is refused with SQLSTATE `42501` when it creates a table, schema, function or policy, disables or un-forces row-level security, drops the policy, truncates, runs `set role erp_migrator`, calls `tenant_fn.purge_tenant`, or reads a tenant table after `set row_security = off`.
- **1.7** `erp_admin`: table privileges on `staff`, `platform` and `auth`; `EXECUTE` on every `platform_api` function and on `tenant_fn.purge_tenant`; `tenant` as `erp_client` plus `SELECT` on `audit_log`. No `UPDATE`, `DELETE` or `TRUNCATE` on `tenant.audit_log` and `platform.staff_audit`. It reaches tenant data one tenant at a time through §4, like the client.
- **1.8** `erp_dispatch` moves work into the job queue. It holds `USAGE` on schemas `jobs` and `pgboss`, table privileges there, and nothing else: no privilege on `tenant`, `tenant_part`, `platform`, `staff`, `auth`, `tenant_fn`, `platform_api`. It is not superuser, has no `BYPASSRLS`, owns nothing.

Residual risk of the direct `auth` access: a bug or injected SQL in the client app could read every email address and forge a session or membership for any tenant, because sign-in tables are not behind narrow functions.
Limits on it: no destructive verbs, hashed codes, the allow-list (§7), and the session-tenant rule (§6); tenant data still needs `app.tenant_id` set by that same code.

## 2. Tenant tables (schema `tenant`)

- **2.1** Schema `tenant` holds only tables (no view, materialized view or foreign table). Every table has `tenant_id uuid` as the first primary-key column and row-level security enabled and forced.
- **2.2** `tenant_fn.protect(tbl regclass) returns void` enables and forces row-level security and creates the one policy; a table has no other:
  `create policy tenant_isolation on <tbl> for all to public using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)`.
  Every migration that creates a table in `tenant` calls it in the same file. `protect` is executable by `erp_migrator` only.
- **2.3** From S008 on these tables exist in every tenant database (primary key in brackets; times are `timestamptz`):
  - `audit_log` (`tenant_id`, `id uuid`): `at` default `now()`, `actor_user_id uuid` null, `actor_staff_id uuid` null, `action text`, `object_kind text`, `object_id text`, `detail jsonb`, `request_id text`.
  - `outbox` (`tenant_id`, `id uuid`): `topic text`, `payload jsonb`, `created_at` default `now()`, `available_at` default `now()`, `attempts int` default 0, `processed_at` null.
  - `files` (`tenant_id`, `id uuid`): `kind text`, `content_type text`, `size int`, `bytes bytea` (at most 524288 bytes, a check constraint), `created_at` default `now()`.
  - `user_roles` (`tenant_id`, `user_id uuid`, `role_id uuid`).
  Later tables are those of ARCHITECTURE §3. Every table has a row factory in `packages/db/test/tenant-rows.ts`.
- **2.4** By plain SQL, for `erp_client` and for the owner alike: with no tenant set no row is reached; this holds on a fresh connection (the setting is null) and on a pooled connection that served a tenant before (the setting is an empty string, which must give no rows and no error: that is the `nullif`). With a tenant set, only its rows are read, updated or deleted, even when another tenant's ids are known. Inserting a row of another tenant and moving a row to another tenant fail with SQLSTATE `42501`.
- **2.5** `tenant_fn.purge_tenant(tenant_id uuid) returns void` deletes every row of one tenant in that database; `EXECUTE` for `erp_admin` only.

## 3. Platform functions (schema `platform_api`)

Tables of `platform` as in ARCHITECTURE §3; ids of users, tenants and signups are `uuid` there. `platform.databases` holds the row `main`. Every function is `SECURITY DEFINER` with `set search_path = pg_catalog, platform`, owned by `erp_migrator`, executable by `erp_client` and `erp_admin` only (`signup_create_staff`: `erp_admin` only). An error is `raise exception` with SQLSTATE `P0001` and the code below as the whole message; `platformApi()` turns it into `PlatformApiError` with that `code`. "No row" means an empty result (`null` from `platformApi()`), never an error. `platformApi(role?)` has one method per function under the SQL name, taking and returning camelCase fields (`PlatformApi` in `contract.ts`). The functions take ids as arguments and trust the caller: they are the boundary of the client role, not a per-tenant check.

A subdomain is valid when it matches `^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$`; `admin`, `app`, `api`, `www`, `staging` are reserved (also a check constraint on `tenants.subdomain`).

| Function (arguments in order) | Returns | Behaviour and errors |
| --- | --- | --- |
| `resolve_host(host text)` | row `tenant_id uuid, status text, database_id text, region text, name text, branding jsonb` | The tenant of the `tenant_domains` row whose `hostname` equals `host` exactly and whose `status` is `active`; a closed tenant is returned with `status = 'closed'`. A pending or unknown hostname: no row. |
| `tenant_runtime(tenant_id uuid)` | row `status, database_id, plan_key text, features jsonb, limits jsonb, past_due_since timestamptz, grace_until timestamptz, billing_user_id uuid, locked boolean` | `features`: sorted array of the keys that are on: the plan's features, then `tenant_overrides.features` (`true` adds a key, `false` removes it). `limits`: the plan's `limits` object with the override's keys laid over it. `locked` = `past_due_since is not null and now() > coalesce(grace_until, past_due_since + grace_days * interval '1 day')`, `grace_days` 14 without an override. Unknown tenant: no row. |
| `template_version(template_id uuid, version int)` | row `template_id, key text, version int, doc jsonb, published_at` | Only a version with status `published`; otherwise no row. |
| `latest_template(key text)` | same row | The highest published version of the template with that key; none: no row. |
| `signup_create(id uuid, email text, user_id uuid, company_name text, subdomain text, plan_key text, seats int)` | the signup row: `id, email, user_id, company_name, subdomain, plan_key, seats, status, tenant_id, created_at` | Inserts with status `started`. The same `id` again returns the existing row unchanged. `INVALID_SUBDOMAIN`; `RESERVED_SUBDOMAIN`; `SUBDOMAIN_TAKEN` (a tenant, or another signup that is `paid` or `provisioned`, has it); `UNKNOWN_PLAN`; `INVALID_SEATS` (below 1). |
| `signup_create_staff(` same arguments `)` | the signup row | The same, but status `paid` at once and `user_id` may be null. `erp_admin` only: `erp_client` gets SQLSTATE `42501`. |
| `signup_get(id uuid)` | the signup row | Unknown id: no row. |
| `signup_mark_paid(id uuid)` | the signup row | `started` becomes `paid`; `paid` and `provisioned` stay as they are. `SIGNUP_NOT_FOUND`. |
| `provision_tenant(signup_id uuid, tenant_id uuid, owner_user_id uuid, hostname text)` | `uuid`, the tenant id | For a `paid` signup: inserts `tenants` (the given id, name = company name, the signup's subdomain and plan, status `active`, `database_id = 'main'` and that database's region), `tenant_domains` (`hostname`, kind `subdomain`, status `active`, verified now), `tenant_billing` (`billing_user_id = owner_user_id`); sets the signup to `provisioned` with its `tenant_id`; fills `tenant_id` into the signup's funnel events. Idempotent per signup: for a `provisioned` signup it returns the existing tenant id and changes nothing, whatever the other arguments. `SIGNUP_NOT_FOUND`; `SIGNUP_NOT_PAID`; `RESERVED_SUBDOMAIN`; `SUBDOMAIN_TAKEN`; `INVALID_HOSTNAME` (not lower case, or not starting with `<subdomain>.`). |
| `billing_set_past_due(tenant_id uuid, since timestamptz)` | `void` | `null` clears the clock. A non-null value starts it; while a clock runs, a second call leaves the earlier value. Sets `updated_at`. `TENANT_NOT_FOUND`. |
| `handoff_create(user_id uuid, tenant_id uuid)` | row `id uuid, token text, expires_at timestamptz` | A `self` hand-off valid 60 seconds. `token` is 64 random hex characters, returned once; stored is `token_hash`, the lower-case hex SHA-256 of the token. `TENANT_NOT_FOUND` (also for a closed tenant). The caller has checked membership. |
| `handoff_redeem(token_hash text)` | row `id, kind text, user_id, tenant_id, staff_id uuid` | In one statement marks the hand-off used and returns it, when the hash exists, is unused and not expired; otherwise no row. So a second redeem, also a concurrent one, gets no row. Either kind. |
| `branding_set(tenant_id uuid, branding jsonb)` | `void` | Replaces `tenants.branding`. `INVALID_BRANDING` unless an object with no keys but `logoFileId`, `colors`; `TENANT_NOT_FOUND`. |
| `usage_add(batch jsonb)` | `void` | `batch` is an array of `{ tenantId, day, metric, value, set? }`; each adds `value` to `usage_daily (tenant_id, day, metric)`, or replaces it when `set` is true. Items of an unknown tenant are skipped. `INVALID_BATCH` for another shape. |
| `funnel_track(signup_id uuid, tenant_id uuid, event text)` | `boolean` | Records the event once per signup: `true` when inserted, `false` when it existed. A null `signup_id` is looked up from `tenant_id`; no signup found: `false`, nothing recorded. A given `tenant_id` fills a null one on the existing row. `UNKNOWN_EVENT` unless `signup_started`, `payment_completed`, `workspace_first_opened`. |
| `sweep_tenants(after uuid, lim int)` | `setof uuid` | Ids of `active` tenants greater than `after` (null: from the start), ascending, at most `lim`. `INVALID_LIMIT` outside 1 to 1000. |
| `job_cursor_get(name text)` | `text` | The cursor, or null. |
| `job_cursor_set(name text, cursor text)` | `void` | Insert or update, `updated_at = now()`. |

S102 writes `platform-api.test.ts` from this table (R30): each result, each named error, idempotency of `provision_tenant`, `funnel_track`, `signup_create` and `handoff_redeem`, and `42501` for `erp_client` on `signup_create_staff` and on every table of `platform`.

## 4. Tenant context (`@erp/db`)

- **4.1** `getTenantDb(tenantId, role?): TenantDb` is the only export that reaches tenant data. It throws `TypeError` at once when `tenantId` is not a UUID. `role` (`'client'`, `'admin'`, `'migrator'`) defaults to the process role, which is `client` until `setDbRole(role)` is called (the admin entry calls it first). The connection pool is chosen by `platform.tenants.database_id` (looked up through `tenant_runtime`, cached; URLs as in ARCHITECTURE §18); an unknown tenant makes `read` reject with `TenantNotFoundError`.
  `db.read(fn)` runs `fn(tx)` in one transaction that is `READ ONLY` and has run `select set_config('app.tenant_id', $1, true)` before `fn`: the setting ends with the transaction, so the pooled connection keeps no tenant. `read` resolves to what `fn` returns. A write inside it fails with SQLSTATE `25006`, `set transaction read write` with `25001`. `tx.query(text, params)` runs SQL and returns rows (`SqlRunner`). There is no Drizzle handle beside `tx.query`, and Drizzle files describe tables only: Drizzle's postgres-js driver changes the parsers of the shared pool it is given and sends a query without parameters over the simple protocol, which would undo the S010 fix that refuses `commit; ...` inside a read.
  A transaction has a deadline (5 s; 30 s in the worker; none for the migrator). Past it the running statement is cancelled and later statements reject with `TransactionTimeoutError`.
  Every transaction reads the storage state of the tenant's records, `legacy`, `copying` or `split`: the tenant's `tenant.storage_state` row with key `records`, else the row `records` of `storage.defaults`. `tx.storage` is `{ records }`, and `currentTenantStorage()` returns that same object while the transaction runs; it throws outside a tenant transaction and once its transaction has ended. The state is read in the statement after the one that sets `app.tenant_id`. A `read write` transaction of `erp_client` or `erp_admin` takes `pg_advisory_xact_lock_shared(hashtextextended('erp.records:' || tenant_id, 0))` in that statement and reads the state in the next one, so it waits while the migrator holds that lock exclusively and then sees the state the migrator committed. An unknown state rejects.
- **4.2** `resolveTenant(hostname, opts?): Promise<TenantRef | null>` lower-cases the hostname, strips the port and calls `resolve_host`. The names `admin`, `app`, `api`, `www`, `staging` directly under `APP_DOMAIN` never resolve, even if a `tenant_domains` row exists for them. `opts.previewTenant` (a subdomain; from query `__tenant` or header `x-tenant`) is honoured only when `APP_ENV`, read at call time, is set and is not `production`; an unset `APP_ENV` counts as `production`. When honoured it replaces the hostname: the result is that of `<previewTenant>.<APP_DOMAIN>`, so an unknown or reserved name gives `null` with no fall-back. When ignored the result is that of the hostname alone. The result carries `tenantId`, `status`, `databaseId`, `region`, `name`, `branding`.
- **4.3** `assertSafeDbRole(kind: 'client' | 'admin')` checks the platform and the tenant connection and rejects with `UnsafeDbRoleError` (`reason`) when `current_user` is a superuser (`superuser`), has `BYPASSRLS` (`bypassrls`), owns a table of schema `tenant` (`owns-tenant-table`), or, for `client`, holds any privilege on a table of `platform` or `staff` (`platform-privilege`). Tested by S010.

## 5. Write path (`@erp/db`)

- **5.1** `commitChange(db, change): Promise<T>` is the only code that opens a writable tenant transaction, besides the internal outbox-only transaction of `processOutbox` (§5.4) and of `markEventDone(db, outboxId, job, subscribers)` (records in `jobs_done` that the job finished the event, and sets the event's `processed_at` once every name of a `subscribers` list is recorded; `null` only records), `settleEvents(db, outboxIds)` (sets `processed_at` for at most 500 unprocessed rows of the tenant) and `failEvent(db, outboxId)` (sets `attempts = 10`); these three touch only `outbox` and `jobs_done` and write no audit row. In one transaction with the tenant set as in §4.1 it runs, in this order: `change.authorize(tx)`, every registered pre-commit check `(change, tx)`, `change.validate(tx)`, `change.apply(tx)`, `change.audit(result)` and the insert of one `audit_log` row, `change.events(result)` and the insert of one `outbox` row per event and, per outbox row, one row in `jobs.due` (the pointer: `tenant_id` of the transaction, `outbox_id`, `topic`, `run_at`). It resolves to the result of `apply`. A throw at any stage rolls the whole transaction back, later stages do not run, and the caller receives the very error that was thrown (`ForbiddenError`, `ValidationError`, or any other). A change whose `events` returns an empty list is rejected with `InvalidChangeError` and leaves nothing. `registerPreCommitCheck(check)` adds a check (none is registered today) and returns a function that removes it. `Change`, `Actor` and the error classes are in `contract.ts`; the classes are defined there once and re-exported, never redefined.
- **5.2** The audit row: `id` from `newId()`, `at` now, `actor_user_id` and `actor_staff_id` from `change.actor`, `action`, `object_kind` and `object_id` from `change.object`, `detail` = the value of `change.audit(result)`, `request_id` = `actor.requestId`. An outbox row: `id` from `newId()`, `topic` and `payload` exactly as the event gives them, `created_at` and `available_at` now, `attempts` 0, `processed_at` null. An event may carry `availableAt`; `available_at` of the outbox row and `run_at` of its pointer take it.
- **5.3** `audit_log` is append-only for both app roles: `UPDATE`, `DELETE` and `TRUNCATE` fail with `42501`. `erp_client` cannot read it (`42501`); `erp_admin` can, so audit entries are served by the staff API only.
- **5.4** `processOutbox({ handlers, batchSize = 50, tenantId? }): Promise<{ processed, failed }>` (tests: S012). Per tenant (the given one, or every active tenant from `sweep_tenants`) it claims up to `batchSize` rows with `processed_at is null and available_at <= now() and attempts < 10`, ordered by `available_at`, with `FOR UPDATE SKIP LOCKED`, and calls `handlers[topic]`, else the handler registered as `<prefix>.*`, with `{ id, tenantId, topic, payload, attempts }`; `id` is the idempotency key and handlers must be repeatable. Success, or no handler for the topic: `processed_at = now()`. A throw: `attempts = attempts + 1` and `available_at = now() + least(2 ^ attempts, 1440) minutes`, the row stays unprocessed and other rows go on; after ten attempts it is no longer claimed. The product no longer calls `processOutbox`; events are delivered by the job queue (§5.5). An entry of `outboxHandlers` is called by the queue with the same argument.
- **5.5** Delivery by the job queue (`@erp/jobs`, `@erp/db/queue`). (a) Every outbox row has its pointer in `jobs.due` (§5.1); a pointer is a hint; the durable row decides: a pointer to a row that does not exist in its tenant, or that is processed, does nothing. (b) Only `erp_dispatch` reads, claims and deletes pointers (the dispatcher, `dispatchOnce`); it reads no tenant table. It claims up to 500 due pointers, pushing each 60 seconds ahead, sends one queue job per job subscribed to the pointer's topic, and deletes a pointer only after its jobs are sent. (c) Queue data holds identifiers only: `{ v: 1, job, tenantId, ref, n }`, where `tenantId` and `ref` (the outbox id) are those of the pointer the job came from; `@settle` adds `refs`. Anything else is refused at `send` and at the run. (d) A topic `job.<name>` is taken by the job `<name>` and by the jobs subscribed to that topic; a name starting with `staff.` goes to queue `staff`, whose jobs run as `erp_admin`, and such a pointer is written by the admin role only. A `job.<name>` no job takes stays for 10 claims, then becomes a failure `unknown_job`. Other topics no job takes are settled (`processed_at`) by one `@settle` job per tenant, but not while more than one build is alive. (e) The runner sets the tenant only from the queue job and reads the event inside that tenant. `tenant.jobs_done` records which job finished which event; a job recorded there is skipped, and `processed_at` is set once every subscribed job is recorded. `ctx.commit(change)` runs `commitChange` and that record in one transaction, so a database effect happens once; an effect outside the database may repeat and uses `ctx.idempotencyKey`. (f) A throw is retried with the queue's attempts and delays; after the last attempt the event gets `attempts = 10` and one row of `jobs.failures` holds the identifiers and a cleaned `{ code, message }`, never the raw error.

## 6. Session rule

- **6.1** The row of `auth.session` carries the tenant it was issued for in `tenant_id`: set when the session is created, from `resolveTenant` of the request's hostname at sign-in (null on `app.<domain>`), and to the redeeming hostname's tenant at hand-off redeem. Nothing changes it afterwards; no request input reaches it.
- **6.2** The client API accepts a session only when its `tenant_id` equals the tenant of the request's hostname (both null on `app.<domain>`). Otherwise the answer is `401`, before membership is looked at: a member of tenants A and B who signed in on A's host is refused on B's host, and a session issued on `app.<domain>` is refused on every tenant host. Without a session cookie a tenant procedure answers `401`.
- **6.3** `tenants.handoff` (input `{ tenantId }`, on `app.<domain>`) calls `handoff_create` and returns the URL `https://<tenant host>/api/handoff/redeem?token=<token>`. `GET /api/handoff/redeem` hashes the token and calls `handoff_redeem`; for a `self` hand-off whose `tenant_id` is this hostname's tenant it creates a session for that user with that `tenant_id`, sets the host-only cookie and redirects to `/`. A used, expired, unknown or foreign token (issued for another tenant) gets a `4xx` answer, no cookie and no session.

## 7. Sign-in containment (`packages/server/src/auth`)

`createAuth(deps?)` builds the client instance (email code, organization; the billing step adds Stripe) and returns the library object: `handler(request)` and `api`, whose entries carry `path` and `options.method` for every registered route. `deps`: `sendCode({ email, code, tenantId })`, `sendInvitation(...)`, `seatLimit(tenantId)`; the defaults send through `sendEmail`, except that the default of `sendInvitation` sends nothing in the request: the job `auth.invitation.email` sends the invitation from the event `invitation.create` (§5.5). `authRouter(auth?)`, `getSession(request, auth?)` and `provisionOrganization(tenantId, name, ownerUserId, auth?)` use the given instance, else one shared default. A first sign-in with an unknown email creates the user, without any membership. Requests arrive as `https://<host>/api/auth/<path>`; one whose `Origin` is its own scheme and host is accepted. Codes are six digits. Sessions last 30 days, cookies are host-only, ids come from `newId()`.

- **7.1** `packages/server/src/auth/allow-list.ts` holds `AUTH_ALLOWED` and `AUTH_BLOCKED` as `'<METHOD> <path>'` below `/api/auth`. `authRouter` passes a request to `auth.handler` only when its method and exact path are in `AUTH_ALLOWED`; everything else answers `404` without reaching the library. Every route the instance registers is in exactly one list. Allowed, by exact path from the research file:
  `POST /email-otp/send-verification-otp`, `POST /sign-in/email-otp` (email code); `GET /get-session` (session); `POST /sign-out`; `POST /organization/accept-invitation`.
  The routes of the Stripe plugin (`/stripe/*`, `/subscription/*`) are classified by S064; no other route is ever added to `AUTH_ALLOWED`.
- **7.2** Users cannot create organizations: the route is blocked and the organization plugin runs with `allowUserToCreateOrganization: false`, so the library itself refuses a signed-in user. `provisionOrganization` is the only creator; the organization's id is the tenant id. The library's own roles are not read for any access decision; access comes from `tenant.user_roles`.
- **7.3** Each organization, member and invitation change writes, through the library's hooks and `commitChange` on the tenant whose id is the organization id, one audit row and one outbox row with `topic` = `action`, `object_kind` = the word before the dot, and `actor.userId` = the signed-in user of the request (for `provisionOrganization`: the owner):

  | Change | `action` |
  | --- | --- |
  | organization created by `provisionOrganization`, with its first member | `organization.create` and `member.add` |
  | organization updated | `organization.update` |
  | member added; role changed; removed or left | `member.add`; `member.update`; `member.remove` |
  | invitation created; cancelled; rejected | `invitation.create`; `invitation.cancel`; `invitation.reject` |
  | invitation accepted | `invitation.accept` and `member.add` |

  The rows are written after the library's change, in their own transaction on the tenant database; a failure there fails the request. Sign-in and sign-out write none.

## 8. Online steps

A step file `packages/db/online/NNNN_name.ts` exports `{ id, run(ctx) }` (`OnlineStep`). `ctx.state` is what the step saved last (null at first), `ctx.saveState(json)` stores it in `meta.online_steps`. `ctx.forEachTenant(fn)` (added by S010) calls `fn(tenantDb, tenantId)` for every active tenant from `sweep_tenants` in id order, with `tenantDb = getTenantDb(tenantId, 'migrator')`, and saves the last finished tenant so an interrupted step continues after it. `ctx.forEachTenant(fn, { all: true })` (added by T02BS07) walks every tenant of `platform.tenants` whatever its status, closed ones too, in id order, read 100 at a time on the runner's own platform connection, with the same `fn`, handle and cursor; no platform function is added for it. `ctx.platform` is the platform API as the migrator and `ctx.env` the database settings of the run's target (added by S099): the runner loads a step file through `tsImport`, which gives the step its own copy of `packages/db`, whose `commitChange` refuses the runner's handle, so a step that writes opens its handle in its own copy with `tenantDbFor(tenantId, 'migrator', ctx.env)`.

## 9. Test helpers

Only tests import them. `@erp/db/testing` (`packages/db/src/testing.ts`):

| Helper | From | Does |
| --- | --- | --- |
| `newTenantId(): string` | S008 | A fresh UUID with no platform row behind it. |
| `withConn(role, target, fn)` | S008 | Runs `fn(conn)` on one dedicated connection as `erp_<role>`; statements are sent as they are, with no implicit transaction; closes it afterwards. `target`: `'platform'`, `'tenant'` (the default tenant database) or `'tenant:<id>'`. `conn.query(text, params)` returns rows as plain objects (booleans, `int` as number, text and uuid as strings) and rejects with an Error whose `code` is the SQLSTATE. |
| `tenantDatabases(): { id, target, name }[]` | S008, S010 | The tenant databases of the run: `main`, and `b` under `pnpm test:split`; `name` is what `current_database()` answers there. |
| `purgeTenant(tenantId)` | S008 | `tenant_fn.purge_tenant` as `erp_admin` in every tenant database. |
| `createTestTenant(opts?)` | S009 | Inserts `tenants` and an active `tenant_domains` row as the owner; `opts`: `database`, `subdomain`, `planKey`, `status`. Returns `{ tenantId, subdomain, host, databaseId, target }` with `host = <subdomain>.<APP_DOMAIN>` (`APP_DOMAIN` is set in `.env.test`). |
| `poolProbe(databaseId, text, role?)` | S010 | Test seam: one statement on a connection from the pool `getTenantDb` uses, outside a transaction, no tenant set. |
| `unsafeDbEnv(kind)` | S010 | Environment that connects an API entry as the superuser or the owner. |

With `RECORDS_TEST_LAYOUT=legacy`, `createTestTenant` writes the tenant's state row `legacy`, else `split`; the test global setup sets `storage.defaults` of the test databases the same way.

The test global setup (`tools/db/global-setup.mjs`) closes the active tenants older than five minutes in the test platform database (`erp_test`, or `erp_test_platform` under `pnpm test:split`), so tests that walk every active tenant stay fast; `purgeTenant` and `createTestTenant` are unchanged.

`@erp/server/testing` (`packages/server/src/testing.ts`):

- `seedTenant({ subdomain, plan, users }): Promise<{ tenantId, subdomain, host, users }>` (S038): a tenant on that plan (the plan is created with every current feature key when missing), its organization, and one member per email address, the first being the owner. An address seen before is the same user, so one user can be a member of two tenants. `users` maps each address to its user id. It signs nobody in: it creates no session row.
- `signInAs(email, host): Promise<{ cookie, userId, host }>` (S038): signs in by email code through `authRouter()` and the fake inbox; `cookie` is the request header value.
- `testApp(): { fetch, as(session | null, host) }` (S039): the app of `createApp`. `as(...)` gives a client on one hostname with a session's cookie or none: `call(procedure, input?)` calls a procedure by dotted name and resolves to `{ status, data }` (HTTP status; output or error body); `get(path)` is a plain `GET` whose redirect is not followed.

## 10. Frozen tests

Listed in `tools/contract-pending.json` until the implementing step removes its entries. Each needs only what exists when that step runs.

| Test | Pins | Implemented by |
| --- | --- | --- |
| `packages/db/test/contract/rls-catalog.test.ts` | §2.1 to §2.3 (R28, R30) | S008 |
| `…/client-role.test.ts` with `client-role.allow.json` | §1 (R29, R30, R33, R34) | S008; again S009, S038 |
| `…/sql-isolation.test.ts` | §2.4 (R28, R29) | S008 |
| `…/tenant-context.test.ts` | §4.1 (R29, R30) | S010 |
| `…/resolve-tenant.test.ts` | §4.2 (R31) | S010 |
| `…/write-path.test.ts` | §5.1 to §5.3 (R33) | S011 |
| `…/platform-api.test.ts` (written by S102) | §3 (R30) | S009 |
| `packages/server/test/contract/auth-routes.test.ts` | §7.1, §7.2, §1.3 (R34) | S038 |
| `…/auth-hooks.test.ts` | §7.3 (R33, R34) | S038 |
| `…/session-tenant.test.ts` | §6.1, §6.2 (R29, R31) | S039 |
| `…/session-handoff.test.ts` | §6.1, §6.3 (R29, R31) | S041 |

## Deviations

Appended by S013 (integration of the tenancy milestone). The clauses above stand; this is what the code does differently and why. The first two items are resolved: the milestone refresh after S013 amended §5.1 and §4.1, which now say what the code does.

- **§5.1, the only writable transaction.** Resolved: §5.1 now names this transaction as its one exception. `processOutbox` (§5.4) must set `processed_at` and `attempts` on outbox rows, which is a write outside `commitChange`. It uses the internal `runOutboxTransaction` of `packages/db/src/write-path.ts`, which only `outbox.ts` calls; it is exported from no entry point of the package, touches only outbox rows and hands the handlers no connection. `packages/db/test/write-path/exports.test.ts` keeps it that way. Handlers run inside the claiming transaction, so delivery is at least once.
- **§4.1, the Drizzle handle.** Resolved: §4.1 now says there is no Drizzle handle and Drizzle files describe tables only. `tx` carries `tenantId` and `query` only; no Drizzle handle is added. Drizzle's postgres-js driver changes the parsers of the client it is given, which here is a shared pool, and sends a query without parameters over the simple protocol, which would accept `commit; ...` inside a read (see the S010 review). The Drizzle files under `packages/db/src/schema/` describe the tables and are checked against the migrations; queries are SQL text with parameters.
- **§3, ids made in SQL.** `handoff_create` and `funnel_track` take no id argument, so the ids of `platform.handoffs` and `platform.funnel_events` come from `gen_random_uuid()` in SQL, not from `newId()`.
- **§3, function arguments.** The SQL arguments are named `p_<name>` (a plain name would shadow a column) and are passed by position; the order is that of the table. `signup_create` and `signup_create_staff` share the helper `platform.signup_insert` in schema `platform`, which no app role may execute, so `platform_api` holds only the listed functions.
- **§4.2, `APP_ENV`.** The value is compared trimmed and in lower case, and a blank value counts as unset, so `Production` or ` production ` stays production. With the preview honoured and `APP_DOMAIN` unset, `resolveTenant` throws instead of guessing a domain.
- **§4.3, how the role is checked.** `assertSafeDbRole` opens short-lived connections to the platform URL and every tenant URL of the role (not the shared pools), reports the most serious reason found, and shares a check that is already running for the same kind and URLs.
- **§8, where the resume point lives.** `forEachTenant` keeps the last finished tenant as the platform job cursor `online:<schema>:<step id>` (empty once a pass completes), apart from `ctx.state`.
- **§9, local superuser.** `pnpm db:setup` also creates the login superuser `local_superuser` for local tests (`unsafeDbEnv('superuser')`); its name does not start with `erp_`.
