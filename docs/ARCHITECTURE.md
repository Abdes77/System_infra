# Architecture: ERP platform MVP

Written by the planning agent on 5 December 2026 from `docs/SPEC.md`. The stack (SPEC §4) and
the package layout (SPEC §5) are fixed and not repeated here. Section numbers below are what
step briefs cite ("ARCHITECTURE §6"). Four contract documents under `docs/contracts/` pin the
details of §3–§8 and win over this file where they are more precise.

## 1. Components

| Path | Owns | Runs in |
| --- | --- | --- |
| `packages/db` | ids, env, migrations and their runner, schemas, roles, tenant context, platform functions, write path, audit, outbox | server (`@erp/db/id` also in the browser) |
| `packages/records` | expression format, field types, record store (list, get, totals, write), field-to-SQL resolver | server; `@erp/records/expr` and `@erp/records/model` also in the browser |
| `packages/permissions` | access policy computed from roles and rules; role assignments and their cache | pure; `@erp/permissions/server` on the server |
| `packages/config` | configuration formats, migrations, `resolveConfig`, `planUpgrade` (change lists); the tenant version store and the loader | pure; `@erp/config/server` on the server |
| `packages/api-contract` | oRPC contract of the tenant API, feature keys, error codes | both |
| `packages/server` | Hono app of the tenant API: sign-in, request path, procedures, adapters, billing, provisioning, scheduled jobs | server |
| `packages/api-contract-admin`, `packages/server-admin` | staff API contract and handlers, staff sign-in, support sign-in, the template library store and rollouts (`src/config/`), export, deletion | server (admin only) |
| `packages/ui`, `packages/i18n` | design system with logical (start/end) layout; text catalogs and the test language | browser |
| `packages/blocks` | block contract, registry, field widgets, the nine standard blocks | browser |
| `packages/blocks-staff` | empty registry of staff-only blocks, with its marker | browser (admin only) |
| `packages/runtime` | data hooks and cache, navigation, page renderer, actions | browser |
| `packages/builder` | editors for pages, navigation, record types, fields, roles; version history | browser, lazy |
| `apps/client` | tenant single-page app, its API entry (`server/index.ts`), service worker | static files + one Node function |
| `apps/admin` | staff single-page app and its API entry | static files + one Node function |
| `tools/`, `e2e/`, `templates/`, `contracts/` | check, KPI, database, performance and rehearsal scripts; Playwright tests; template data; stored API exports | development only |

## 2. Dependency rules

Workspace packages are named `@erp/<folder>`. Allowed imports, lowest first; anything not
listed is forbidden and `pnpm check:imports` (dependency-cruiser) fails on it.

```
db            -> (none)
i18n          -> (none)            ui -> i18n
records       -> db
permissions   -> records (only /expr and /model), db (only from permissions/server)
config        -> records (/expr, /model), permissions, db (only from config/server)
api-contract  -> records (/expr, /model), permissions, config
blocks        -> ui, i18n, records (/expr, /model), config, db (/id only)
runtime       -> blocks, ui, i18n, config, api-contract, records (/expr, /model), db (/id only)
builder       -> runtime, blocks, ui, i18n, config, api-contract, records (/expr, /model), db (/id only)
server        -> db, records, permissions, config, api-contract
api-contract-admin -> api-contract, config
server-admin  -> server, db, records, permissions, config, api-contract, api-contract-admin
blocks-staff  -> blocks
apps/client   -> everything except blocks-staff, api-contract-admin, server-admin, apps/admin
apps/admin    -> everything
```

Files under `packages/*/test/**` and `tools/**` are exempt from this table (a test may import
any package's test helpers), but never from the client/staff rule below.

Further rules, each enforced by a check in `pnpm verify`:

- Database driver packages (`pg`, `postgres`, `@neondatabase/serverless`, `drizzle-orm/*`
  drivers) and the names `*_DATABASE_URL` appear only in `packages/db` and `tools/`. Every
  other package gets connections from `@erp/db` (R30; `pnpm check:db-access`).
- The table definitions of schemas `auth` and `staff`, and SQL naming those schemas, appear
  only in `packages/db/src/schema/`, `packages/server/src/auth/**`,
  `packages/server/src/billing/**` and `packages/server-admin/src/auth/**`. Other code calls
  functions exported from those folders (check `auth-imports`).

- `packages/blocks` and `packages/blocks-staff` never import `@erp/api-contract`, an oRPC or
  fetch client, or `@erp/runtime`. Blocks reach data through the hook context in §9.
- Browser code imports from server packages only the isomorphic subpaths named above.
- Every staff-only package (`blocks-staff`, `api-contract-admin`, `server-admin`, `apps/admin`)
  has `src/marker.ts` exporting a unique string `STAFF_ONLY::<package>::7f3a` that its entry
  file re-exports. `pnpm check:markers` builds the client and fails if any marker is in
  `apps/client/dist`.
- No `eval`, `new Function`, or `import()` whose argument is not a string literal.
- No physical direction in styles (`ml-`, `mr-`, `pl-`, `pr-`, `left-`, `right-`, `text-left`,
  `text-right`, `rounded-l`, `border-l` and their `r` twins, and CSS `left`/`right` properties):
  use `ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `text-start`, `text-end`.
- Record data is read only through the record store (§6). A copy of record data outside
  `tenant.records` and typed tables is keyed by tenant, type and record id and returned only
  after the store has re-checked the ids and removed hidden fields.

## 3. Databases, schemas and roles

Three logical targets, each reached by its own connection URL, so they can be one database
(default, local and at launch) or three (`pnpm test:split`):

- **platform**: schemas `auth`, `staff`, `platform`, `platform_api`.
- **tenant default** (`database_id = 'main'`) and **further tenant databases**: schemas
  `tenant`, `tenant_fn`. `platform.tenants.database_id` selects the database for a tenant.

No SQL statement names tables of both a platform schema and `tenant`. Code never joins them.

### Roles

| Role | Purpose | Rights |
| --- | --- | --- |
| `erp_migrator` | owns every schema, table and function; runs migrations | owner; no `BYPASSRLS`, not superuser |
| `erp_client` | the client app | `auth`: exact verbs per table as the sign-in library needs them, listed in `docs/contracts/tenancy.md` (no `TRUNCATE`; no `DELETE` on `user`, `organization`, `subscription`). `platform`, `staff`: none. `platform_api`: `EXECUTE` on the functions below. `tenant`: `SELECT, INSERT, UPDATE, DELETE` on data tables; `INSERT` only on `audit_log`; `SELECT, INSERT` only on `config_versions`. |
| `erp_admin` | the admin app | `staff`, `platform`, `auth`: table privileges. `tenant`: as `erp_client`, plus `SELECT` on `audit_log`. `tenant_fn.purge_tenant`: `EXECUTE`. No `UPDATE` or `DELETE` on `audit_log`, `platform.staff_audit`. |

Neither app role can create objects, and neither bypasses row-level security: the admin app
reaches tenant data by setting one tenant at a time, exactly like the client. Both API
entries call `assertSafeDbRole(kind)` from `@erp/db` at start and in `/api/health` (tests get an
unsafe connection from `unsafeDbEnv(kind)` of `@erp/db/testing`): they
refuse to serve when `current_user` is a superuser, has `BYPASSRLS`, owns a tenant table,
or (client only) holds any privilege on a table of `platform` or `staff`. The check opens
short-lived connections to the platform URL and every tenant URL of the role, reports the most
serious reason found, and shares a check that is already running for the same URLs.

Grants: the first migration of each kind revokes the default `EXECUTE` on functions from
`PUBLIC`; functions are granted by name. Default privileges give both app roles
`SELECT, INSERT, UPDATE, DELETE` on new tables of `tenant` and `erp_admin` the same on new
tables of `auth`, `staff` and `platform`; a narrower table (`audit_log`, `config_versions`,
`staff_audit`) revokes and grants again in its own migration. `pnpm db:setup` also creates a
login superuser `local_superuser` for local tests only (`unsafeDbEnv('superuser')` and the
role-safety tests); no application URL names it.

### Platform tables

`auth.*` belongs to the client sign-in instance (§11): `user`, `session` (it carries the
tenant it was issued for, and the extra columns `support_staff_id`, `handoff_id`), `account`, `verification`, `organization` (its id is the
tenant id), `member`, `invitation`, `subscription`. `staff.*` belongs to the staff sign-in
instance: `user` (extra column `role_key`), `session`, `account`, `verification`,
`two_factor`, and `staff.roles(key, permissions text[])`.

`platform`:

| Table | Columns (key first) |
| --- | --- |
| `databases` | `id text`, `region`, `note`; the migration inserts the row `main` |
| `tenants` | `id uuid`, `name`, `subdomain` unique, `status` (`active`, `closed`), `region`, `database_id`, `plan_key`, `branding jsonb` (`logoFileId`, `colors`), `created_at`, `closed_at` |
| `tenant_domains` | `hostname text`, `tenant_id`, `kind` (`subdomain`, `custom`), `status` (`active`, `pending`), `verified_at` |
| `features` | `key text`, `description`, `created_at` |
| `plans`, `plan_features` | `key`, `name`, `stripe_price_id`, `limits jsonb`; (`plan_key`, `feature_key`) |
| `tenant_overrides` | `tenant_id`, `features jsonb` (key to boolean), `limits jsonb`, `grace_days` (default 14), `grace_until` |
| `tenant_billing` | `tenant_id`, `billing_user_id`, `past_due_since`, `updated_at` |
| `signups` | `id`, `email`, `user_id`, `company_name`, `subdomain`, `plan_key`, `seats`, `status` (`started`, `paid`, `provisioned`), `tenant_id`, `created_at` |
| `funnel_events` | `id`, `signup_id`, `tenant_id`, `event`, `at`; unique (`signup_id`, `event`) |
| `handoffs` | `id`, `token_hash` unique, `kind` (`self`, `support`), `user_id`, `tenant_id`, `staff_id`, `expires_at`, `used_at` |
| `usage_daily` | (`tenant_id`, `day`, `metric`), `value bigint` |
| `templates`, `template_versions` | `id`, `key` unique, `name`; (`template_id`, `version`), `status` (`draft`, `published`), `doc jsonb`, `published_at`, `published_by`. A trigger refuses any change to a published row. |
| `staff_audit` | `id`, `at`, `staff_id`, `action`, `target`, `detail jsonb`; append-only |
| `job_cursors` | `name`, `cursor`, `updated_at` |

Foreign keys tie `tenants` to `databases` and `plans`, and the tenant-owned platform tables to
`tenants`. Migrations: `packages/db/migrations/platform/0001` to `0003` (schemas and grants,
these tables, the functions below); Drizzle definitions in `packages/db/src/schema/platform.ts`.

### Narrow functions (`platform_api`, `SECURITY DEFINER`, fixed `search_path`)

The whole list the client role may execute. Arguments are named `p_<name>` in SQL (a plain
name would shadow a column) and passed by position; `platformApi()` maps camelCase fields to
them. `signup_create` and `signup_create_staff` share the helper `platform.signup_insert`, which
no app role may execute. Ids of hand-offs and funnel events are made in SQL with
`gen_random_uuid()`, as the functions take no id argument for them. A test compares the role's real privileges with
`packages/db/test/contract/client-role.allow.json` plus `packages/db/test/client-role.extras.json`
(empty; extended only by a step whose brief says so).

| Function | Returns / does |
| --- | --- |
| `resolve_host(host)` | tenant id, status, database id, region, name, branding for an active `tenant_domains` row |
| `tenant_runtime(tenant_id)` | status, database id, plan key, effective features and limits (plan plus overrides), billing state (`past_due_since`, `grace_until`, `billing_user_id`), `locked` |
| `template_version(template_id, version)`, `latest_template(key)` | a published template document; the newest published version of a template |
| `signup_create(...)`, `signup_get(id)`, `signup_mark_paid(id)` | signup rows. `signup_create_staff(...)` (for `erp_admin` only) creates one already marked paid |
| `provision_tenant(signup_id, tenant_id, owner_user_id, hostname)` | creates `tenants`, `tenant_domains` (the given hostname), `tenant_billing`; idempotent per signup |
| `billing_set_past_due(tenant_id, since)` | sets or clears (`NULL`) the non-payment clock |
| `handoff_create(user_id, tenant_id)`, `handoff_redeem(token_hash)` | a `self` hand-off; one-time redeem of either kind |
| `branding_set(tenant_id, branding)` | logo and colours |
| `usage_add(batch jsonb)` | adds to `usage_daily` |
| `funnel_track(signup_id, tenant_id, event)` | idempotent funnel event |
| `sweep_tenants(after, limit)` | ids of active tenants, for scheduled jobs |
| `job_cursor_get(name)`, `job_cursor_set(name, cursor)` | where a scheduled job continues |
| `domain_request(tenant_id, hostname)`, `domain_activate(tenant_id, hostname, remove = false)` | a tenant's custom domains (S097): add a pending `custom` row; activate it (after the app verified its DNS) or delete it; the answer lists the tenant's custom domains (`hostname` null only lists) |

### Tenant tables (`tenant`)

Every table has `tenant_id uuid` as the first primary-key column, row-level security enabled
and forced, and one policy from the helper `tenant_fn.protect(table)`:
`USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)` with the same
`WITH CHECK`. The `nullif` matters: on a pooled connection that served a tenant before, the
setting is an empty string, not null. An unset tenant yields no rows. `packages/db/test/contract/rls-catalog.test.ts` reads the
catalog and fails on any table in `tenant` that differs.

`audit_log`, `outbox`, `files` and `user_roles` exist since the tenancy milestone
(`packages/db/migrations/tenant/0001` to `0003`, Drizzle definitions in
`packages/db/src/schema/tenant.ts`); `records`, `rt_sample`, `config_versions` and
`config_state` are added by the records and configuration steps, each protected in its own
migration file.

| Table | Columns after `tenant_id` |
| --- | --- |
| `records` | `id`, `type_id`, `owner_id`, `created_at`, `created_by`, `updated_at`, `updated_by`, `version int`, `deleted_at`, `data jsonb` |
| `rt_sample` | the one typed table (§6): the same system columns, plus one real column per supported column kind and `extra jsonb` |
| `config_versions` | `version int`, `doc jsonb`, `pins jsonb`, `source` (`provision`, `publish`, `rollback`, `upgrade`), `note`, `created_by`, `created_at`; never updated or deleted by app roles |
| `config_state` | `published_version`, `draft jsonb`, `draft_pins jsonb`, `draft_base_version`, `draft_rev int`, `draft_updated_by`, `draft_updated_at` |
| `search_index` | `type_id`, `record_id`, `tsv tsvector` (`simple`; extra `records.search`, kept by the record store in the record's own change; a copy of record data, read only through `getMany`, permissions.md §5.2) |
| `user_roles` | `user_id`, `role_id` |
| `audit_log` | `id`, `at`, `actor_user_id`, `actor_staff_id`, `action`, `object_kind`, `object_id`, `detail jsonb`, `request_id` |
| `outbox` | `id`, `topic`, `payload jsonb`, `created_at`, `available_at`, `attempts`, `processed_at` |
| `files` | `id`, `kind`, `content_type`, `size`, `bytes bytea` (at most 524288 bytes, a check constraint), `created_at` |

`tenant_fn.purge_tenant(tenant_id)` deletes every row of one tenant; only `erp_admin` may run it.
It is `SECURITY DEFINER`, sets the tenant for its own transaction (the forced policy binds the
owner too) and deletes table by table in repeated passes, so tables that reference each other
are emptied whatever their order.

### IDs, money, time

`newId()` from `@erp/db/id` returns a UUID version 7 and uses only Web Crypto, so the browser
creates record ids. Money is `{ amount: <integer minor units>, currency: 'EUR' }`. Date-times
are `timestamptz` in UTC, serialized as ISO strings ending in `Z`. Dates are `YYYY-MM-DD`.

## 4. Tenant context and request path

```ts
// @erp/db (types in packages/db/src/contract.ts)
getTenantDb(tenantId: string, role?: DbRole): TenantDb   // routes by tenants.database_id, cached 60 s
setDbRole(role: 'client' | 'admin' | 'migrator'): void  // the process role; `client` until called
interface TenantDb {
  tenantId: string
  read<T>(fn: (tx: TenantReadTx) => Promise<T>): Promise<T>   // BEGIN READ ONLY + SET LOCAL
}
interface TenantReadTx { tenantId: string; query(text, params?): Promise<Row[]> }
resolveTenant(hostname: string, opts?: { previewTenant?: string }): Promise<TenantRef | null>
platformApi(role?: DbRole): PlatformApi           // typed wrappers of the functions in §3
assertSafeDbRole(kind: 'client' | 'admin'): Promise<void>
```

`getTenantDb` throws `TypeError` at once for an id that is not a UUID; `read` rejects with
`TenantNotFoundError` for a tenant `tenant_runtime` does not know. The database of a tenant is
looked up through `tenant_runtime` and cached for 60 seconds; each tenant database URL of the
role has one pool (`packages/db/src/tenant-db.ts`). `read` opens a transaction, runs
`select set_config('app.tenant_id', $1, true)` (the `SET LOCAL` form, safe with pooled
connections) and marks it read-only. `tx.query` always uses the extended protocol, so one text
is one statement and `commit; ...` cannot leave the transaction. There is no Drizzle handle on
`tx`; the Drizzle files under `packages/db/src/schema/` describe the tables only. Writes exist
only inside `commitChange` (§5) and the outbox processor. No other export of `@erp/db` hands out
a tenant connection; the online-step runner reaches tenants through an internal form of
`getTenantDb` with role `migrator`. Without a role, `getTenantDb`, `platformApi` and
`poolProbe` read the process role at each call.

`resolveTenant` lower-cases the host, strips the port, and calls `resolve_host`. The labels
`admin`, `app`, `api`, `www`, `staging` under `APP_DOMAIN` never resolve to a tenant and cannot
be registered. `previewTenant` (query `__tenant` or header `x-tenant`) is used only when
`APP_ENV`, read at call time, trimmed and in lower case, is set and is not `production` (unset
or blank counts as `production`); it then replaces the hostname with
`<previewTenant>.<APP_DOMAIN>`, with no fall-back to the real hostname.

Client API, one Hono app made by `createApp(deps)` in `packages/server/src/app.ts`, mounted at
`/api` on every hostname; `apps/client/server/index.ts` serves it (and refuses to start with an
unsafe database role). Order of middleware:

1. request id, error mapping, Sentry (only when `SENTRY_DSN` is set);
2. build check: header `x-build-id` older than `MIN_CLIENT_BUILD` gets `409 REFRESH_REQUIRED`.
   A build id is `<UTC timestamp>-<short hash>`, for example `20261205T101500Z-ab12cd3`;
   ids are compared as strings; a request without the header passes;
3. host (`middleware/host.ts`): `resolveTenant`. `app.<domain>` has no tenant (scope `app`); an
   unknown host and a closed tenant are `404`. `APP_DOMAIN` is compared without its port
   (`appDomain()` in `src/domain.ts`), so the local `APP_DOMAIN=localhost:3000` makes
   `app.localhost` the app host; the sign-in instance reads it the same way;
4. `/api/auth/*`: only paths on the allow-list reach the sign-in library (§11);
5. session from the host-only cookie (`middleware/session.ts`). The session row carries the
   tenant it was issued for (set at sign-in and at hand-off redeem); no session, or a session
   whose tenant differs from the host's tenant, is `401 UNAUTHENTICATED`; then membership of the
   resolved tenant is asked of the sign-in library, and a user who is not a member gets
   `403 FORBIDDEN`. Procedures of scope `public` skip this item;
6. tenant state from `tenant_runtime` (cached 30 s): a closed tenant is `404`; a locked one
   answers `402 TENANT_LOCKED` to every procedure not marked `lockExempt`;
7. the oRPC router (`middleware/rpc.ts`). Each procedure's `meta` is `{ feature, scope:
   'tenant' | 'app' | 'public', lockExempt?, grant? }`, read from the contract for every path
   under `/api/rpc` before the handler is looked up, so items 5 to 8 run for a procedure whose
   handler a later step adds. A procedure whose feature the tenant lacks answers `404`, exactly
   like an unknown path, as does a procedure of scope `app` on a tenant host and one of scope
   `tenant` or `public` on `app.<domain>`, and a contract procedure without a handler yet. A
   `grant` is checked after item 8 against `ctx.grants`, the member's grants in the published
   configuration (`holdsGrant` in `src/context.ts`); not held is `403`;
8. per request the handler gets `ctx` (type `RequestContext` in `middleware/context.ts`):
   `{ requestId, scope, host, tenant, user, actor, headers, auth, features, limits, db, session,
   runtime, config, schema, policy, store, configVersion, grants }`. `withAccess` in `src/context.ts`
   fills `config` (the resolved configuration, §8), `schema`, `policy` (the access policy, §7)
   and `store` (the record store bound to both) for a member of a tenant; a tenant with no
   published configuration gets an empty access (no record type, no right, no grant,
   `configVersion` 0). The header `x-config-preview` (`1` or `live`) asks for a preview, honoured
   only for a tenant with the feature `builder` whose user holds one of the five `config.*`
   grants in the published configuration (`previewOptions`, T04S03): a holder of
   `config.publish` gets the whole draft, anyone else the published configuration with the
   draft's pages and navigation items (`previewDoc`); `policy` and `store` are read-only
   (`readOnlyPolicy`: every record write is `FORBIDDEN`) unless the header is `live` and the
   user holds `config.publish`. `grants` is the user's own
   grants of the access loaded without preview (the published configuration; all `false`
   without one, all `true` in the staff context of `tenantConfig.*`): `holdsGrant` and `me.get`
   read it and nothing else (T04S02). Role assignments are cached
   30 s per tenant and user, the published configuration per tenant and version. Handlers reach
   record data only through `ctx.store`;
9. usage (`middleware/usage.ts`), mounted right after item 3: the counters of a request of a
   tenant are written with one `usage_add` call when the request ends, awaited before the
   answer leaves (no timer, no flush at shutdown: the server may be a short-lived function).
   Requests without a tenant (app host, health, cron) and requests refused before item 3 are
   not counted.

Other routes of the client API are route modules listed in `packages/server/src/routes/index.ts`
(`RouteModule`, stage `open`: mounted after item 2, before the host; stage `host`: after items 3
and 9, without a session): `GET /api/health` and `GET` or `POST /api/internal/cron` (open; needs
`CRON_SECRET`; runs the outbox processor and the daily usage sweep of seats and record counts
over `sweep_tenants`), `GET /api/files/:id` (host; logos of the host's tenant, also before
login) and `GET /api/handoff/redeem` (host). `apps/client/server/index.ts` adds one host-stage
module, `GET /api/branding/colors` (the colours of the host's tenant for the sign-in page,
because `branding.get` carries none). Anything else under `/api` is `404`. Static files and the
start page are served by the host; `index.html` is never cached.
(Part 4 added the host-stage route `GET /api/manifest.webmanifest`, the file kind `app_icon`
and the cache of resolved configurations: section "Part 4 (track T04): one app per role".)

## 5. Write path, audit, outbox

```ts
// @erp/db
interface Change<T> {
  actor: { userId: string | null; staffId: string | null; requestId: string }
  action: string                                   // 'record.update', 'config.publish', ...
  object: { kind: string; id: string }
  authorize(tx: TenantWriteTx): Promise<void>      // throws ForbiddenError
  validate(tx: TenantWriteTx): Promise<void>       // throws ValidationError
  apply(tx: TenantWriteTx): Promise<T>
  audit(result: T): Json                           // stored in audit_log.detail
  events(result: T): { topic: string; payload: Json }[]   // at least one
}
commitChange<T>(db: TenantDb, change: Change<T>): Promise<T>
registerPreCommitCheck(check: (change, tx) => Promise<void>): () => void   // returns its removal; list is empty today
processOutbox(opts: { handlers, batchSize?: number, tenantId?: string }): Promise<{ processed, failed }>
```

`commitChange` is the only code that opens a writable tenant transaction. Inside one
transaction it runs: authorize, the pre-commit checks, validate, apply, one `audit_log` row,
the `outbox` rows. Any throw rolls everything back and reaches the caller as it was thrown; a
change whose `events` returns no event is refused with `InvalidChangeError`. Records, configuration, role assignments,
files and the sign-in library's hooks (member, invitation and organization changes) all write
through it. Staff actions on platform data write `platform.staff_audit` in the same
transaction as the change.

`processOutbox({ handlers, batchSize = 50, tenantId? })` in `@erp/db` works per tenant (the
given one, or every active tenant from `sweep_tenants`). In one tenant transaction it claims up
to `batchSize` due rows (`processed_at` null, `available_at` reached, fewer than 10 attempts)
with `FOR UPDATE SKIP LOCKED`, calls `handlers[topic]`, else the longest `<prefix>.*` handler,
and sets `processed_at` (also when no handler exists); a failed row gets `attempts + 1` and
`available_at = now() + least(2 ^ attempts, 1440)` minutes. Handlers run inside the claiming
transaction, so a crash leaves the row unprocessed: delivery is at least once, and handlers
must be repeatable: each receives the outbox row id as its idempotency key. This transaction is
the one writable tenant transaction besides `commitChange`; it is internal to `@erp/db`
(`runOutboxTransaction` in `write-path.ts`), touches only outbox rows and gives the handlers no
connection.

Adapters live in `packages/server/src/adapters` (`@erp/server/adapters`):
`sendEmail(message)` (Resend when `RESEND_API_KEY` is set, sender `EMAIL_FROM`; otherwise the
fake inbox, JSON files under `FAKE_INBOX_DIR`, read by `readFakeInbox(to)` in tests);
`enqueueJob(tx, name, payload)` (an outbox row with topic `job.<name>`, written with the `tx`
of the caller's `commitChange`); `storeFile(db, actor, { kind, contentType, bytes })` (PNG, JPEG
or WebP, the first bytes must match the type, at most 512 kB; one `commitChange` with action
`file.store` and event `file.stored`; its `authorize` is empty, so the calling procedure checks
permission first) and `readFile(db, id)` (through `read`);
`addDomain(hostname)`, `checkDomain(hostname)`, `removeDomain(hostname)` (the hosting project's
domains: the provider's API when `HOSTING_API_TOKEN` is set, otherwise a mock driven by
`setMockDomains`; `addDomain` and `checkDomain` answer `{ record, verified }`, the DNS record to
create and whether it verifies).

## 6. Records and expressions

Pinned by `docs/contracts/records.md`.

- A record type has `storage: 'json' | 'table'`. `json` rows live in `tenant.records` with
  custom values in `data`, keyed by field id. `table` rows live in a typed table created by a
  migration (today only `tenant.rt_sample`); a field that names a `column` is stored there,
  any other field in `extra` as `json` stores it in `data`.
- `fieldSql(type, ref)` in `packages/records/src/sql/field-sql.ts` is the only place that
  turns a field into SQL for filters, sorting, totals, labels and permission conditions. Only a
  field id that is a UUID and a column or table name matching `^[a-z][a-z0-9_]{0,62}$` enter
  SQL text; every value is a parameter.
- Expressions are JSON, `{ v: 1, root: Node }`. `@erp/records/expr` holds the schema,
  `parseExpr` and `evaluate(expr, record, scope)` for the browser;
  `compileExpr(expr, resolve, scope, { firstParam? })` in `packages/records/src/sql/compile.ts`
  returns parameterized SQL over the row alias `r`. Both run the cases in
  `packages/records/test/contract/expr-cases.json`.
- `@erp/records/model` holds field types, `SchemaView` (the record types and fields a store
  works with), value validation (`normalizeValue`, `validateValues`), schema checks
  (`schemaIssues`, `schemaChangeIssues`) and the `AccessPolicy` types of §7. Types and
  constants of the whole package are in `packages/records/src/contract.ts`.
- Entry points: `@erp/records` (the store, server only), `/expr` and `/model` (browser-safe),
  `/system` (`systemPolicy()`, §7) and `/testing` (`sampleSchema()`, `insertRawRecord()`, for
  tests and tools only).

```ts
// @erp/records
createRecordStore(deps: { db: TenantDb; schema: SchemaView; policy: AccessPolicy; actor: Actor; now?: () => Date }): RecordStore
interface RecordStore {
  list(q: { typeId; filter?: Expr; sort?: Sort[]; cursor?: string; limit?: number; scope?: QueryScope }): Promise<{ rows: RecordRow[]; nextCursor: string | null }>
  get(typeId, id): Promise<RecordRow | null>
  getMany(typeId, ids: string[]): Promise<RecordRow[]>       // the re-check of §7
  totals(q: { typeId; filter?: Expr; groupBy?: GroupBy; measures: Measure[]; scope?: QueryScope }): Promise<TotalsResult>
  labels(typeId, ids: string[]): Promise<Record<string, string>>
  create(typeId, input: { id?: string; values }): Promise<RecordRow>
  update(typeId, id, input: { expectedVersion: number; values }): Promise<RecordRow>
  remove(typeId, id, input: { expectedVersion: number }): Promise<void>     // soft delete
}
```

Errors are `ForbiddenError` and `ValidationError` of `@erp/db` (re-exported by
`@erp/records`), and `NotFoundError` and `ConflictError` (carries the current row as the
caller may see it) of `contract.ts`. Paging is keyset on the sort keys plus `id`; a cursor is
`base64url` JSON with a fingerprint of type, filter and sort (`store/cursor.ts`).

Inside the store (`packages/records/src/store/`):

- Every read is one statement inside `db.read` (`get.ts`, `list.ts`, `totals.ts`,
  `labels.ts`). Each read transaction first sets planner settings local to it: `jit` off, and
  for `totals` also `enable_sort` off so a grouped total over a whole type groups by hashing
  (K3, `docs/KPI_LOG.md`). `list` chooses the ids of the page in an inner query (filter, read
  condition, keyset position, order, limit) and builds the row columns only for those ids.
  The read condition is written after the query's own filter, which usually admits fewer rows.
  `totals` reads the rows once: one statement aggregates by key and by the currency of every
  money measure and derives groups and money totals from that.
- Every write is one `commitChange` (`write.ts`): `authorize` (for `update` and `remove` the
  row is found as `get` would find it and locked `for update`), `validate`, `apply` (the
  writing statement carries the version check), `audit`, `events`.
- `FieldDef.indexed` changes nothing yet: no index table exists and no frozen K3 field is
  `indexed`. The `indexed` run of the frozen suites (`pnpm test:contract:indexed`) therefore
  exercises the same SQL.

## 7. Permissions

Pinned by `docs/contracts/permissions.md`.

- A role (a configuration object, §8) holds `grants` (`customize`, `manageMembers`) and
  `rules`: per record type, `read`, `create`, `update`, `delete` as `{ allow, when?: Expr }`,
  and per field `hidden` or `readonly`.
- `buildAccessPolicy(roles, user: { id: string | null })` in `@erp/permissions`
  (`packages/permissions/src/policy.ts`) is pure, browser-safe and returns the `AccessPolicy`
  the store requires; `user.id` null allows nothing. Several roles combine by union: an action
  is allowed if any role allows it, conditions are OR-ed in role-id order, a field is hidden
  only if every role that grants read hides it, read-only only if every role that grants
  create or update locks it. A condition `parseExpr` refuses never allows. Conditions keep the
  variable `user.id`; the store resolves it from `actor.userId`. `grantsOf(roles)` gives the
  two grants. (Part 4: seven grants, `customize` implying the five `config.*` ones, and
  `intersectPolicies`, `readOnlyPolicy`: section "Part 4 (track T04): one app per role".)
- Enforcement is inside the record store and nowhere else, in three files of
  `packages/records/src/store/`. `readAccess` / `readAccessOrNull` (`get.ts`) is the one place a
  policy meets a read: every query asks it once, before anything of the query is validated, for
  the field resolver (a hidden field resolves like an unknown one), the read condition and the
  visible values. `writeAccessOrNull` (`access.ts`) gives a write its permission, condition and
  locked fields. `compileCondition` (`condition.ts`) compiles every rule condition through
  `compileExpr` and `fieldSql` with the scope `{ user.id, now }` only, so a condition means the
  same on a read and on a write.
- Reads: the read condition is part of the SQL `WHERE` of every query, never a filter over
  fetched rows; hidden fields are removed from every row that leaves the store; `labels`
  resolves through the policy of the target type. Writes: submitted values of hidden and
  read-only fields are dropped before validation; write conditions are tested in SQL on the
  row inside the write's own transaction (the stored row, and for `create` and `update` the
  new row after the writing statement, which a false check rolls back); conflict replies carry
  the row as `get` returns it.
- `store.getMany(typeId, ids)` returns only the visible rows without hidden fields. It is the
  re-check that any copy of record data (search index, totals, a sync feed) must pass.
- `systemPolicy()` (import `@erp/records/system`) allows everything. Only provisioning, the
  usage sweep, template upgrade, export, the performance harness and the seed may import it;
  `packages/permissions/test/contract/system-importers.allow.json` lists them and
  `system-importers.test.ts` fails for any other importer.
- Role assignments: `tenant.user_roles`, read and written through `@erp/permissions/server`
  (`getUserRoleIds`, `setUserRoles` as one `commitChange`, `createRoleCache` with a 30 s TTL
  and at most 10 000 entries; its types are in `src/server/contract.ts`, the only part of the
  package that imports `@erp/db`). `setUserRoles` clears no cache; a role change therefore
  reaches every answer within 30 s and a signed-in user's screen within 60 s. `me.get` returns
  a `permissionsVersion` hash; when it changes the client clears its data cache.

## 8. Configuration

Pinned by `docs/contracts/configuration.md`.

```ts
type ConfigDoc = { schemaVersion: number; objects: ConfigObject[] }
type ConfigObject = {
  id: string                       // permanent
  kind: 'record_type' | 'field' | 'nav_item' | 'page' | 'role'
  key: string                      // short key, never changes; a tenant's own keys start with x_
  rev: number                      // raised by the owning layer on every change
  base?: { layer: string; rev: number }   // on an override or tombstone: the template object it replaces
  removed?: true                   // a tombstone: hides a lower layer's object, has no body
  body?: RecordTypeBody | FieldBody | NavItemBody | PageBody | RoleBody   // absent only on a tombstone
}
type PageBody = { title: LocalizedText; params: Param[]; vars: Variable[]; root: BlockNode; roles?: string[]; feature?: string }
type BlockNode = { id: string; type: string; v: number; settings: Json; on?: Record<string, Action>;
                   visibleWhen?: Expr; children?: BlockNode[]; slots?: Record<string, BlockNode[]> }
type LocalizedText = Record<string, string>      // language to text; 'en' always present
```

(Format 2 of part 4 adds the kind `theme`, `roles` on a node, `homePageId` and `order` on a role
and the patch entry: section "Part 4 (track T04): one app per role".)

- **Code.** `@erp/config` (browser-safe, pure): `src/contract.ts` (types, limits, errors),
  `src/format/` (`migrateConfigDoc`, `parseConfigDoc`, `effectiveConfig`, `toSchemaView`,
  `rolesOf`, `referencedIds`, `stackIssues`, `changeIssues`), `src/resolve.ts`
  (`resolveConfig`), `src/ops.ts` (`applyOps`, `rebaseDraft`), `src/diff.ts` (`planUpgrade`).
  `@erp/config/server`: `src/server/tenant-store.ts` (the tenant version store) and
  `src/server/loader.ts` (`loadConfigInput`, `loadAccess`).
- **Layers.** A tenant runs `pins` (an ordered list of `{ templateId, version }`, one entry
  today) plus its own document. A field added by a tenant is its own `field` object pointing
  at the record type's id. An override is an object with the template object's id and `base`;
  bodies are replaced whole, never merged (storage 1; in storage 2 an override is a patch
  merged per unit since part 4: section "Part 4 (track T04): one app per role"). `effectiveConfig` overlays the layers;
  `toSchemaView` turns the result into the record store's `SchemaView` (hidden fields included)
  and `rolesOf` into the `RoleDef`s of `buildAccessPolicy`.
- **`resolveConfig(input, roles, user)`** in `@erp/config` is pure and reads nothing but its
  arguments: it migrates and checks each document (`parseConfigDoc`), overlays the layers,
  drops pages whose `feature` is not in `input.features`, drops pages and navigation items
  limited to roles the user does not hold (and groups left empty), drops record types on which
  the user may do nothing, and drops the fields hidden from this user; a rule condition that
  names a hidden field becomes `{ allow: true, opaque: true }`. The server sends only its result
  to the browser.
- **Versions.** `tenant.config_state.draft` is the one working draft per tenant, with
  `draft_base_version`, `draft_pins` and a `draft_rev` that every draft write must name.
  Every write (`applyDraftOps`, `discardDraft`, `publish`, `rollback`, `commitVersion`) is one
  `commitChange` with `object: { kind: 'config', id: <tenant id> }` that locks the state row
  first. Publishing writes a new immutable `config_versions` row and moves `published_version`;
  it never changes pins, and a publish from a draft whose base version is no longer the
  published one is refused with `CONFLICT`. Rollback writes a new version that copies an
  earlier one. `commitVersion` writes version 1 (`provision`) or a version with new pins
  (`upgrade`). Upgrade and rollback rebase an open draft in the same transaction: its document
  with `rebaseDraft`, its pins and its base version. (This is storage 1; storage 2, rows per
  object, and the dispatcher `store.ts` came with part 4: section "Part 4 (track T04): one app
  per role".)
- **Loader.** `loadAccess({ tenantId, user, features, preview?, roles? })` in
  `@erp/config/server` returns `{ config, schema, policy }` for one user; it is the one call
  the request context makes. `loadConfigInput(tenantId, { preview })` gives the stack with its
  `version`, `pins` and `draft` flag. The published stack is kept per tenant and version (and
  since part 4 the resolved configuration per tenant, version, features and role set: section
  "Part 4 (track T04): one app per role");
  template documents are read with `platformApi().template_version` and kept for the life of
  the process (a published template version never changes); role assignments come from the
  30-second role cache of `@erp/permissions/server`. Preview: a request is answered from the
  draft (`preview: { stack: 'full' | 'pages', readOnly }`, T04S03) only when it carries
  `x-config-preview: 1` or `live`, the tenant has the feature `builder` and the user's roles
  give one of the five `config.*` grants in the published configuration; the caller checks
  these (`previewOptions` in `packages/server/src/context.ts`), otherwise the header is
  ignored. `full` is the whole draft, for a holder of `config.publish`; `pages` is the
  published stack with `previewDoc(published, draft)` as its document, so roles, record types
  and fields stay the published ones. With `readOnly`, `loadAccess` returns
  `readOnlyPolicy(policy)`; only `live` with `config.publish` is not read-only. A preview as roles
  (`preview.asRoles`, from the header `x-config-preview-roles` with the feature
  `builder.role_preview`, T04S04) resolves the configuration as the live roles named and
  returns `readOnlyPolicy(intersectPolicies(<own policy>, <their policy>))`, both on the
  preview stack, whatever `live` says.
- **Builder.** `packages/builder` is browser code that the client app loads lazily for
  `/builder`; the route and the user menu entry "Customize" (`shell:builder`) exist only when
  `me.get` lists the feature `builder` and one of the five `config.*` grants
  (`canOpenBuilder`, `apps/client/src/views/builder-access.ts`), else `/builder` is "Page not
  found". The server checks the feature and the grant of each `builder` procedure from its
  `meta` (no feature: `NOT_FOUND`; no grant: `FORBIDDEN`), and `builder.draftApply` checks
  every operation against the grant of the kind it touches (`grantOfKind`, run by the store
  under its lock on the draft it writes); the builder shows a section only with its grant and
  the publish, discard and rollback buttons only with `config.publish`; `packages/server/src/procedures/builder.ts` only calls
  the tenant store and maps its errors (`ConfigConflictError` to `CONFLICT`, format and
  validation errors to `VALIDATION`). `builder.draftGet` returns the draft view with the
  documents of its pinned layers (`{ draft, layers }`). `Builder({ api, registry, source?,
  previewApi?, sections? })` edits one document through a `DraftSource` (`load`, `apply`,
  `discard`, `publish`, optional `versions` and `rollback`); `tenantSource(api)` is the
  tenant's draft through the `builder` procedures. The sections (`defaultSections`) are pages,
  navigation, data (record types and fields), roles and versions; each reads `useBuilder()` and
  changes the document only through `useDraftStore`: `applyOps(DraftOp[])` for navigation,
  record types, fields, roles and new pages, `editPage` for a page's body, sent as `update`
  operations (typing debounced) with the `rev` of the write before. An edit that is not valid
  yet (block settings the block's Zod schema refuses, a half-typed page name) stays on screen,
  holds its page back from the draft and blocks publishing until it is valid or removed. A
  refused write reloads the draft. Block settings forms are generated from each block's
  settings schema. The preview draws the open page through `previewApi`, a client whose
  requests carry `x-config-preview: 1`; it is read-only, and with `previewApiFor` a holder of
  `config.publish` can switch on "Live actions" (`x-config-preview: live`), off again each
  time the preview opens (T04S03). With the feature `builder.role_preview`, "View as" ticks
  the draft's roles and draws through `previewApiFor({ roles })` (`x-config-preview-roles`);
  "Live actions" is off and disabled meanwhile (T04S04). Publish and rollback go through the source; the
  version history lists versions newest first, and a rollback writes a new version.
- **Templates.** Staff edit a `draft` row of `platform.template_versions` and publish it; a
  published row never changes. A tenant changes only when its pins change. The template
  store is staff-only code: `packages/server-admin/src/config/template-store.ts`, on one
  `erp_admin` connection to the platform database, writing a `platform.staff_audit` row in
  the transaction of every write. Tenant code reads template documents only through
  `platformApi().template_version`; nothing joins platform and tenant tables.
- **Upgrade.** `planUpgrade(current, target)` in `@erp/config` is pure and returns the change
  list: objects that will change, and objects kept because the tenant overrode them
  (`base.rev` older than the new template `rev`), plus the adopted objects the tenant still
  needs. `applyUpgrade(tenantIds, target, actor)` in
  `packages/server-admin/src/config/upgrade.ts` plans each tenant through `getTenantDb` and
  writes a new tenant version with the new pins through `commitVersion` (`source: 'upgrade'`);
  one tenant's failure does not stop the others; rolling it back is an ordinary rollback.
  (Part 4: `planUpgrade(current, target, choices?)` merges a patch inside an object, with units
  and staff choices: section "Part 4 (track T04): one app per role".)
- **Formats.** `migrateConfigDoc` runs on every read. Every published `schemaVersion` keeps
  fixtures under `packages/config/fixtures/v<n>/`, and the fixture suite opens all of them.
  (Format 2 since part 4, `fixtures/v2/`: section "Part 4 (track T04): one app per role".)
- The CRM is `templates/crm/` (`template.json` and `objects/*.json`) and nothing else.
  `pnpm seed:templates` (`tools/seed/templates.mjs`) creates each template under `templates/`
  through the template store and publishes a new version only when its content changed.

## 9. Blocks and runtime

```ts
// @erp/blocks
interface BlockDefinition<S> {
  type: string; version: number; feature: FeatureKey
  settings: z.ZodType<S>                              // forms are generated from it
  migrate(settings: unknown, fromVersion: number): S
  data?(settings: S, scope: Scope): DataNeed[]        // each need names source: 'records'
  events?: readonly string[]
  slots?: 'children' | readonly string[]
  print?(props: BlockProps<S>): PrintNode
  component: () => Promise<{ default: ComponentType<BlockProps<S>> }>   // lazy
}
type Action =
  | { do: 'openPage'; pageId: string; params?: Record<string, Operand> }
  | { do: 'openDrawer'; pageId: string; params?: Record<string, Operand> }
  | { do: 'createRecord'; typeId: string; values: Record<string, Operand> }
  | { do: 'updateRecord'; typeId: string; id: Operand; values: Record<string, Operand> }
  | { do: 'setVariable'; name: string; value: Operand }
createRegistry(): BlockRegistry        // register(def), get(type), list()
```

(Part 4 adds the action `openModal` and the address `modal=<pageId>`, and the server removes a
node whose `roles` the user does not hold: section "Part 4 (track T04): one app per role".)

- `@erp/blocks` exports the hooks `useRecords` (pages, `hasMore`, `loadMore`), `useRecord`,
  `useTotals`, `useLabels` (labels of referenced records), `useAction` (the five actions and
  `createRecord`, `updateRecord`, `removeRecord`) and `usePageScope` (page id, scope, the
  record types and fields the user sees, `setVariable`). They read `BlockRuntimeContext`,
  which `@erp/runtime` provides; blocks import nothing else to get data, and keep no record
  data of their own beyond the edits a form holds until it saves.
- The runtime keeps record data in an in-memory TanStack Query cache only (no persistence).
  It refetches visible queries every 30 s (`POLL_MS`) and on window focus, so a change made
  by another user shows within about 30 s without a reload; it applies creates and updates
  at once and rolls them back when the server refuses, and clears the cache on sign-out,
  tenant switch and a changed `permissionsVersion`.
- Pages are routes `/p/<pageId>` with page parameters in the query string; a drawer is the
  query parameter `drawer=<pageId>` with its parameters as `drawer.<name>`. Navigation items
  nest (`parentId`) into sidebar groups and subpages; a group may hold a group.
- The standard blocks (`registerStandardBlocks`): `list`, `form`, `detail`, `board`,
  `figure`, `chart`, `text`, `tabs`, `button`, one folder each under
  `packages/blocks/src/blocks/<type>/` (docs/BLOCKS.md). There is no separate layout block:
  `text` and `figure` take child blocks (`slots: 'children'`), so a page of several blocks
  has a `text` root; `tabs` takes one named slot per tab, named by the tab ids of its
  settings (its definition lists no static slots). The active tab is a page variable that the
  tabs block also writes to the address (`?<variable>=<tab id>`), so a reload keeps the tab.
- Settings schemas label every property for the generated settings form: `title`,
  `x-label` (a catalog key `records:<type>.settings.<key>`) and, where the type alone is not
  enough, `x-widget`: `recordType`, `field`, `expression`, `operand` or `markdown`.
- An unknown block type, a failed `migrate`, a failed lazy load or a render error shows a
  placeholder block; the rest of the page keeps working. A block whose feature the tenant
  lacks renders nothing.
- Each app composes its registry: the client registers the standard blocks; the admin app
  registers the standard blocks plus `registerStaffBlocks` from `blocks-staff` once it shows
  pages.

## 10. API contracts

`packages/config/src/features.ts` lists every feature key (`FEATURES`, re-exported by
`@erp/api-contract`; blocks import it from `@erp/config`). The seed copies them into
`platform.features`; a key is on for a tenant only through its plan or an override. Keys
today: `core`, `builder`; extras add their own, all off by default. (Part 4 adds
`builder.role_apps`, `builder.role_preview` and `builder.theme`, and four limit keys: section
"Part 4 (track T04): one app per role".) Admin procedures use
`admin.core` and also name a staff permission.

Tenant procedures (oRPC, all under `/api/rpc`):

| Group | Procedures |
| --- | --- |
| `me` (lock-exempt) | `get` (user, tenant, roles, grants, features, `permissionsVersion`, `configVersion`, `billingAlert`, `locked`, `support`) |
| `tenants` (scope `app`) | `mine`, `handoff` (`mine` lists `id`, `name`, `subdomain` and `host` of each active workspace of the user) |
| `signup` (scope `app`) | `start`, `status` |
| `branding` (scope `public`) | `get` (`name`, `logoUrl`; the colours come from `GET /api/branding/colors`, §4) |
| `config` | `resolved` |
| `records` | `list`, `get`, `totals`, `labels`, `create`, `update`, `remove` |
| `records` (feature `records.csv`) | `exportCsv`, `importCsv` |
| `records` (feature `records.search`) | `search` (`query`, `typeIds?`, `limit?`; at most 50 rows, each through `getMany`, matches tested again on the visible fields) |
| `ai` (feature `ai.chat`) | `ask` |
| `domains` (feature `domains.custom`, grant `customize`) | `list`, `request`, `verify`, `remove` |
| `members` (grant `manageMembers`) | `list`, `invite`, `revokeInvitation`, `remove`, `setRoles` |
| `builder` (feature `builder`; grants by procedure, design part 4, 4.5: `draftGet`, `versions` any of the five `config.*` keys, `draftApply` any of the four edit keys and then per operation, `draftDiscard`, `publish`, `rollback` `config.publish`) | `draftGet`, `draftApply`, `draftDiscard`, `publish`, `versions`, `rollback` |
| `builder` (feature `builder.theme`, grant `config.edit.pages`; the handler also needs `builder`) | `themeUpload` (`purpose`, `contentType`, `data` in base64, at most 512 kB; `fileId`) |
| `billing` (lock-exempt) | `status`, `portal` |

The theme (T04S21, design part 4, 2.11 and 2.12): `brandingOf` (`packages/server/src/branding.ts`)
gives the host's tenant's name, short name, logo, colours and icons from its published theme
(`loadTheme` of `@erp/config/server`) over `platform.tenants.branding`, which it never writes.
`branding.get` also answers `shortName` and `iconUrl`; `GET /api/branding/colors` and the route
`GET /api/manifest.webmanifest` (stage `host`, `cache-control: public, max-age=300`, `vary:
host`, no cookie read or set) answer from it. `GET /api/files/:id` serves kinds `logo` and
`app_icon` of the host's tenant; every other kind is `404`.

The contract is `packages/api-contract` (`contract`, `contractToJson`); every other procedure
uses feature `core`. Handlers live in `packages/server/src/procedures/<group>.ts` and are
listed in `procedures/index.ts`; today `me`, `tenants`, `branding`, `config`, `records`,
`members` and `builder` have them. `signup` (S065) and `billing` (S064) answer `404` until
their steps add a handler. Each `records` handler is one call of `ctx.store`; the store's
errors map to the contract's `CONFLICT`, `NOT_FOUND`, `FORBIDDEN` and `VALIDATION`.

The client app calls the API with one oRPC client, `api` in `apps/client/src/api.ts`
(TanStack Query on top): every request carries `x-build-id`, and the answers
`REFRESH_REQUIRED` and `UNAUTHENTICATED` become app events the shell listens to.

Compatibility (S078): `pnpm contract:export` writes `contracts/<date>-<buildId>.json`;
`pnpm check:contract` fails when the current contract removes or renames a procedure or
field, or adds a required input, relative to any export of the last 30 days.

## 11. Sign-in, sessions, hand-off

- Client instance (`packages/server/src/auth`): Better Auth with the email-code,
  organization and Stripe plugins on schema `auth`. `docs/research/sign-in-library.md` lists
  the tables, columns and endpoints both instances really generate. Email texts live in
  `packages/server/src/emails/locales/en.json`. Sessions last 30 days, cookies are
  host-only, ids come from `newId()`. Users cannot create organizations; an organization is
  created only by provisioning. The member limit is the tenant's seat limit. Better Auth's own
  roles are ignored: access comes from `tenant.user_roles`. Users created by server code
  (`findOrCreateUser`: provisioning, seeds) start with an unproven address; their first
  sign-in by code makes the library reserve a `verification` row under a key it derives
  itself, which the adapter (`auth/adapter.ts`) stores under `keyUuid(key)`, a version 8 uuid
  of its SHA-256, because every id column is a uuid.
- Sign-in from the browser: `POST /api/auth/email-otp/send-verification-otp` emails a six-digit
  code (the fake inbox `FAKE_INBOX_DIR` when `RESEND_API_KEY` is unset), `POST
  /api/auth/sign-in/email-otp` sets the session cookie of that host; the client's `/login`
  page does both, and `POST /api/auth/sign-out` ends the session.
- Containment: `packages/server/src/auth/allow-list.ts` names the reachable endpoints;
  everything else under `/api/auth` is `404`. A test lists every route the library registers
  and fails on one that is neither allowed nor explicitly blocked.
- Hand-off between hostnames (signup to workspace, tenant picker to workspace): the app host
  calls `handoff_create` (`tenants.handoff`), the browser opens `https://<tenant
  host>/api/handoff/redeem?token=`, the tenant host redeems it once (valid 60 s) and sets its
  own session cookie. The hostname of a workspace is the one provisioning stored in the
  organization's `metadata` (`{host}`), confirmed with `resolve_host`. The URL carries no port;
  the local picker keeps the scheme and port of the page it runs on. A refused redemption
  (also a token of another tenant) spends the token.
- Staff instance (`packages/server-admin/src/auth`): separate tables (`staff`), secret
  `ADMIN_AUTH_SECRET`, cookie `erp_admin`, 12-hour sessions, email code followed by a
  mandatory authenticator-app code. The admin API accepts a session only if it comes from
  this instance and has passed the second factor.
- Support sign-in: the admin API creates a `support` hand-off for a tenant user; the tenant
  host redeems it into a session with `support_staff_id` set and an expiry of at most one
  hour that is never extended. `me.get` reports it, the client shows a banner, and
  `actor.staffId` goes into every audit row.

## 12. Billing, plans, usage, funnel

- `packages/server/src/billing`: Stripe through `@better-auth/stripe` on the client sign-in
  instance; subscriptions owned by the organization (`auth.subscription.reference_id` = tenant
  id), quantity equal to seats, one plan `standard` whose Stripe price is found by the lookup key
  `standard` (the client role cannot read `platform.plans`). With `STRIPE_SECRET_KEY` unset in a
  local environment (`APP_ENV` `development` or `test`) the Stripe client points at
  `tools/stripe-mock` (`STRIPE_MOCK_URL`, default `http://127.0.0.1:12111`: a fake Checkout page
  with "Pay" and "Fail", a fake billing portal, and webhooks built from recorded fixtures and
  signed with the public secret `whsec_erp_local_stripe_mock`). A hosted environment without a key
  fails every Stripe call and refuses every webhook.
- Webhook: `POST /api/auth/stripe/webhook`, the one plugin route on the allow-list, answered by a
  `before` hook of the client instance (`receiveWebhook`): the `stripe-signature` header is
  always verified (`STRIPE_WEBHOOK_SECRET`; no secret, no webhook), then `onBillingEvent`
  applies the event. The plugin's own handlers never run. Events: `checkout.session.completed`
  and `checkout.session.async_payment_succeeded` (an `unpaid` session marks nothing),
  `invoice.payment_failed`, `invoice.paid`, `customer.subscription.updated` and
  `customer.subscription.deleted`.
- A payment event is processed once: `platform_api.billing_event_once(event_id)` (table
  `platform.billing_events`) returns false for an event id seen before, and is called before the
  event is applied; the handlers are each safe to repeat.
- Signup on `app.<domain>`: `signup.start` (signed-in user, who becomes the owner; funnel
  `signup_started`) validates the name and subdomain, creates the signup and a Checkout session
  of `seats` units (`client_reference_id` and metadata name the signup) and returns its URL.
  The paid webhook runs `signup_mark_paid` and then `provision(signupId)`: tenant, domain and
  billing user (`provision_tenant`), organization, owner as member, first configuration version
  pinned to the newest CRM template, the owner's `admin` role, funnel `payment_completed`; then
  the subscription row is written. Every part is skipped when done, so a repeated run completes
  the same tenant; runs for one signup in one process share one run. `signup.status` answers
  `started`, `paid` or `provisioned` (with a hand-off URL once the owner is a member); for a paid
  signup that is still not ready after `RESUME_AFTER_MS` (15 s) it runs `provision` again
  (`resumeProvision`), because the webhook's retry would be skipped as already processed. A
  signup that is not paid is never provisioned. The first `me.get` on the tenant host records
  `workspace_first_opened`.
- Non-payment: a failed-payment webhook sets `past_due_since` (`billing_set_past_due`);
  `locked` is computed as `now > coalesce(grace_until, past_due_since + grace_days)` (default
  14). Only `billing_user_id` gets `me.get.billingAlert` (with `daysLeft` and `lockAt`); other
  members see the payer in `billing.status`. A paid invoice clears the clock. Each payment or
  subscription change bumps a process-local counter (`noteBillingChange`) that makes the request
  path drop its 30 s tenant-state cache, so unlocking and new seat counts apply at once in that
  process (other instances within 30 s).
- Features and limits: effective set = plan features, then per-tenant overrides. Seat limit =
  the quantity of the newest `active`, `trialing` or `past_due` subscription, capped by the
  plan's and overrides' `limits.seats` when present; a tenant without a subscription (staff or
  seed made) keeps its plan limits. Seats in use = members plus open invitations;
  `members.invite` refuses with `SEAT_LIMIT` (402, `{ used, limit }`) and the organization
  plugin's `membershipLimit` uses the same limit.
- Usage metrics in `usage_daily`: `api_calls` (one batch per request, §4), `seats` and
  `records` (daily sweep).

## 13. Admin boundary

`apps/admin` serves `admin.<domain>`: a static app and its own Node entry
(`apps/admin/server/index.ts`, `createAdminApp` of `@erp/server-admin` at `/api`), which sets the
process database role to `erp_admin` (`setDbRole('admin')`) and refuses to start with an unsafe
role or without its own `ADMIN_AUTH_SECRET`. Staff sign in through the staff instance at
`/api/auth` (email code, then an authenticator code; R21).

The staff contract (`adminContract` of `@erp/api-contract-admin`, under `/api/rpc`) has one
handler per procedure in `packages/server-admin/src/procedures/`; every procedure names the
feature `admin.core` and one staff permission (`adminProcedure`):

| Procedures | Permission |
| --- | --- |
| `staff.me`; `tenants.list`, `get`, `plans`; `overrides.get` | `tenants.read` |
| `tenants.create`, `close`, `export`, `delete` | `tenants.write` |
| `templates.list`, `get`, `draftGet`, `versions` | `templates.read` |
| `templates.create`, `draftApply`, `publish` | `templates.write` |
| `upgrades.candidates`, `plan`, `apply`, `rollback` | `upgrades.run` |
| `tenantConfig.draftGet`, `draftApply`, `draftDiscard`, `publish`, `versions`, `rollback` | `config.edit` |
| `overrides.setPlan`, `setFeature`, `setLimit` | `plans.write` |
| `overrides.setGrace` | `billing.override` |
| `support.start` | `support.signin` |
| `audit.list` (one tenant's `audit_log`, keyset paging, record values removed) | `audit.read` |
| `usage.daily` (`platform.usage_daily` of one tenant) | `usage.read` |

`staff.roles` holds `owner` (all eleven permissions, `audit.read` and `usage.read` included) and
`support` (`tenants.read`, `templates.read`, `support.signin`, `audit.read`, `usage.read`,
`billing.override`); the gate reads them from `STAFF_ROLES`, the list the seed writes. The gate
answers 401 without a staff session with its second factor and 403 when the role lacks the
procedure's permission. Every procedure not in `READ_ONLY_PROCEDURES` (`server-admin/src/audit.ts`)
leaves one `platform.staff_audit` row, written in the handler's own transaction or by the app
after a successful answer; a refused or failed call leaves none.

- **Tenants**: platform tables on the admin role; members through `@erp/server/auth`. `create`
  is a paid signup made by staff (`signup_create_staff`, then `provision`). `export` streams a
  `.tar.gz` of every row of the tenant (tenant tables through `getTenantDb(id, 'admin')`,
  platform and sign-in rows), answered by `createAdminApp` on the procedure's path because an
  oRPC answer cannot carry a stream. `delete` takes only a closed tenant and its typed subdomain,
  runs `purgeTenantData`, removes its platform and sign-in rows and records the Stripe ids in the
  audit row; cancelling at Stripe is a human action.
- **Templates and upgrades**: the template store of `server-admin/src/config/`; `upgrades.plan`
  writes nothing, `apply` runs `applyUpgrade` per tenant, `rollback` undoes only the newest
  upgrade of one tenant.
- **Tenant configuration**: the tenant `builder` handlers of `@erp/server`, called for the chosen
  tenant with a staff actor and nobody's access (no role, so no record type and no right).
- **Overrides**: plan, single feature (never `admin.core`) and limit overrides and the grace
  period, in `platform.tenants` and `platform.tenant_overrides`; the client server sees a change
  within its 30 s cache.
- **Support sign-in**: `support.start` makes a one-time hand-off into the tenant's workspace.

The builder works on exactly one configuration document at a time, given to `Builder` of
`@erp/builder` as a `DraftSource`: a tenant's draft (`tenantSource(api)`, the default), or in the
admin app a template draft through a source of its own (keys without the `x_` prefix; without
`versions` and `rollback` the version history says it has none; without `previewApi` there is no
preview). The admin preview shows no tenant records, and no staff procedure except
`tenants.export` returns record data.

The boundary is proved by: `check:imports` (`apps/client` reaches no staff package),
`check:markers` (no staff marker in `apps/client/dist`), `server-admin/test/coverage.test.ts`
(every procedure has a handler; `support` is refused each procedure outside its permissions),
`server-admin/test/overrides/no-record-data.test.ts` (the whole contract is called on a tenant
whose record holds a sentinel; only the export archive contains it) and `e2e/admin/`.

## 14. Client platform

- **Installable app.** (Since part 4 the server answers the manifest per hostname and the build
  writes none: section "Part 4 (track T04): one app per role".) `vite-plugin-pwa` writes the manifest and builds the service worker
  `apps/client/src/pwa/sw.ts` (`injectManifest`, without Workbox: its peer `workbox-build`
  fails the licence check). The `precache` plugin of `apps/client/vite.config.ts` writes the
  list of every file of the build (lazy chunks and locale files included) into the built
  `sw.js`. Each build has its own cache, `erp-precache-<build id>`. Navigations go to the
  network first and fall back to the precached `/index.html` only offline; `/api/*`, any
  non-GET and any cross-origin request are never answered or cached by the worker. Only a
  production build registers it (`src/pwa/register.ts`). A new worker waits; when a page loads
  online while one waits, it takes over, removes the caches of other builds, and the page
  reloads once.
- **Build id and refresh.** `tools/build/build-id.mjs` makes the id `<UTC timestamp>-<short
  hash>` (`BUILD_ID` keeps a given one). The page sends it as `x-build-id`; the client API
  answers `REFRESH_REQUIRED` (409) below `MIN_CLIENT_BUILD`. That answer, a failed preload
  (`vite:preloadError`) and a failed dynamic import show the refresh prompt
  (`src/pwa/refresh-prompt.tsx`).
- **Code splitting and prefetch.** Each block's component is its own chunk, loaded through the
  block boundary (`preloadBlock` of `@erp/blocks`); the builder is one chunk,
  `builder-<hash>.js`, loaded only by users who open it. Hovering or focusing a navigation item
  loads the page's block chunks and reads the data its blocks declare into the query cache
  (`packages/runtime/src/nav/prefetch.ts`; a list with `knownSort`, section "Part 4 (track
  T04): one app per role"). `pnpm bundle:report` sums the gzipped shell (the
  entry and its static imports) into `apps/client/dist/bundle-report.json`.
- **Languages.** Built-in text comes from `packages/i18n/locales/<lang>.json`, served as
  `/locales/<lang>.json` and loaded at run time. `ar-XB` is the generated test language
  (`pnpm i18n:test-language`): right-to-left, every text replaced. `pnpm check` (literal text)
  refuses JSX text and literal `title`, `placeholder`, `aria-label`, `alt` and `label` values in
  screens, and email-template keys missing from the catalog.
- **Accessibility.** `e2e/a11y` scans the client and admin screens with axe
  (`pnpm test:a11y`; `pnpm test:e2e` runs the same files).
- **Theme.** Tenant colours are CSS variables set from `branding`. (Since part 4 `branding`
  comes from `brandingOf`, the published theme over the stored branding: section "Part 4
  (track T04): one app per role".)
- **Hosting.** `apps/client/vercel.json` and `apps/admin/vercel.json` (region `fra1`, every
  other path rewritten to `index.html`, `index.html` and `sw.js` not cached, hashed assets
  immutable, `/api/*` to the one function `api/index.ts`; the client one has the cron entry,
  which calls `GET /api/internal/cron` with `Authorization: Bearer <CRON_SECRET>`). `pnpm check`
  (deploy config) verifies them; `docs/RUNBOOK.md` (checked by `pnpm check`, runbook) has the
  owner's steps.
- **API compatibility.** `pnpm contract:export` writes `contracts/<date>-<build id>.json` and
  `…-admin.json`; `pnpm check` (contract) compares the current contracts with every export of
  the last 30 days (section 10).

## 15. Migrations and rehearsals

- SQL migrations live in `packages/db/migrations/{platform,tenant}/NNNN_name.sql`.
  `pnpm db:migrate` takes an advisory lock, sets `lock_timeout`, retries, and records applied
  files in `meta.schema_migrations` of each database. It uses the direct database URL and
  refuses a pooler host. Targets: `dev`, `test`, `split`, `e2e`, `perf` (`pnpm kpi:k3` migrates
  and runs the online steps on `erp_perf` before every timing) and `rehearsal`
  (`erp_rehearsal`, rebuilt by each rehearsal). `--extra <platform|tenant>=<file>` applies one
  more file after the folder's own (the upgrade rehearsal's
  `tools/rehearse/migrations/9999_rehearsal.sql`). `pnpm check:migrations` runs squawk and
  rejects table rewrites and blocking index builds.
- Online steps live in `packages/db/online/NNNN_name.ts` and are resumable; their context
  offers `forEachTenant(fn)`, which runs `fn` inside each tenant's context; `pnpm db:online`
  runs them and tracks them in `meta.online_steps` of the platform database.
- `pnpm rehearse:upgrade` (`tools/rehearse/upgrade.mjs`) rebuilds `erp_rehearsal`, starts
  build A's client API behind the switch proxy (`REHEARSAL_PORT`, default 3400; the APIs take
  the port plus 10 and plus 11), puts load on it (`LOAD_RATE` per second, 30% writes), migrates
  under load, switches to build B while A drains its open requests (`shutdown` in
  `apps/client/server/index.ts`), checks that an open browser session of build A keeps working,
  and prints `K4_RESULT {...}`. It stops every process it started, also on failure.
- `pnpm rehearse:restore` (`tools/rehearse/restore.mjs`) rebuilds `erp_rehearsal`, dumps it
  and restores it into `erp_rehearsal_copy` as the local superuser, compares every table's row
  count, then exports, closes and deletes tenant `acme` and checks that `globex` is unchanged.
  Both rehearsals use `erp_rehearsal`: run them one after the other, never together.

## 16. Commands

| Command | Does |
| --- | --- |
| `pnpm verify` | installs packages if `node_modules` is absent, database check (starts PostgreSQL, runs `pnpm db:setup` if the roles or databases are missing), typecheck, lint, `pnpm check`, fast tests; about two minutes |
| `pnpm check` | every check of `tools/checks/index.json`: layout, pins, licences, imports, database access, auth imports, migrations, markers, no eval, logical CSS, literal text, no CRM code, CLAUDE.md, CI workflow, deploy config, runbook, `.env.example`, feature keys, API contract, pending contracts (`pending --none`), and the self-test of every check against its fixtures |
| `pnpm test`, `pnpm test:contract <paths>`, `pnpm test:collect <paths>` | fast tests; frozen contract tests including pending ones; collection only |
| `pnpm test:contract:indexed <paths>` | the same with every sample field marked `indexed` (`SAMPLE_FORCE_INDEXED=1`) |
| `pnpm test:split` | the database tests with platform, tenant and one tenant in three databases |
| `pnpm test:e2e` | Playwright suite of `e2e/` except `e2e/pwa` and `e2e/perf` (the `e2e/a11y` scans included) on the development servers |
| `pnpm test:a11y` | only the accessibility scans of `e2e/a11y` |
| `pnpm test:pwa`, `pnpm test:perf` | the installable-app tests (`e2e/pwa`) and the K6 navigation timing (`e2e/perf`), each on a production build of the client app (`pnpm preview:client`, through `pnpm dev:stack --client preview`) |
| `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:online`, `pnpm seed` | local roles and databases; migrations; online steps; templates, plans and a demo tenant |
| `pnpm dev:stack [--target <t>] [--no-seed] [--client preview]` | client and admin apps with their APIs on `*.localhost` (ports 3000, 3001, 3100, 3101) and the Stripe stand-in (12111) |
| `pnpm preview:client` | builds the client app for production and serves it with `/api` sent to the client API |
| `pnpm kpi:k1` … `pnpm kpi:k7`, `pnpm kpi` | one KPI reading each; all of them |
| `pnpm kpi:k1:selftest` | plants three leaks and requires the isolation suite to fail on each (S087) |
| `pnpm accept:run [--extras]` | runs every suite, records pass, fail or "not built" in `docs/acceptance/suites.json`, exits 0 (S105) |
| `pnpm perf:seed`, `pnpm rehearse:upgrade`, `pnpm rehearse:restore` | volume data; rehearsals (section 15) |
| `pnpm contract:export`, `pnpm bundle:report` | API export (section 14); gzipped client shell size |
| `pnpm i18n:test-language`, `pnpm test:live <name>` | regenerates `ar-XB` from `en`; one live check (`packages/*/test/live/<name>.live.test.ts`) with the variables of the environment |

The browser suites (`test:e2e`, `test:a11y`, `test:pwa`, `test:perf`) and `pnpm kpi:k5` and
`pnpm kpi:k6` each drop, migrate and seed database `erp_e2e`, free the stack's ports first
(`tools/e2e/reset.mjs`) and start their own servers, which Playwright stops at the end. They
share those ports, the database and `apps/client/dist`, so they run one at a time, and never
while `pnpm dev:stack` runs with `--target e2e`. `pnpm test` and `pnpm test:split` use
`erp_test*` and may run beside them.

Frozen contract tests are written by the design steps before the code exists. Their paths
are listed in `tools/contract-pending.json` and skipped by `pnpm test` until the implementing
step removes its entry; `pnpm test:contract` always runs them. They live in
`packages/{db,records,permissions,config,server,server-admin}/test/contract/` and are never
edited by a build step or its reviewer. What such a suite needs per table or procedure
lives in registries outside the frozen folders: `packages/db/test/tenant-rows.ts` (one row
factory per tenant table) and `packages/server/test/isolation-inputs/*.ts` (one valid call
per procedure and platform function). A step that adds a tenant table, a procedure or a
platform function adds its entry; the suites fail on a missing one.

Local data for browser tests comes from `pnpm seed`: tenants `acme` and `globex` (CRM, users
`admin@`, `sales@`, `viewer@<name>.test`), `gallery` (a record type `item` with every field
type and one page per file in `e2e/fixtures/gallery/`), and staff users `owner@staff.test`
and `support@staff.test`.

## 17. KPI measurement

Each command merges its reading into `autobuild/kpi.json` as
`{ "K1": { "value": 0, "target": "0", "pass": true } }` and exits 0 whenever it measured.
`node tools/kpi/validate.mjs` has `--has <id>`, `--pass <id>` (the reading exists and
passes), `--complete`, and `--reported [id]` (a null reading is allowed only when it carries
`notBuilt: "<step id>"`). Whether a step is built is read from `autobuild/state.json` (the run in
progress) and from `autobuild/archive/<run>/state.json` (each finished run)
(`steps[id].status === "done"`, or a done rescue replacement `<id>` plus lowercase letters),
never from a report; `node tools/kpi/if-built.mjs <KPI> <step>` measures or records "not
built", and `pnpm accept:run` uses the same rule.

| KPI | Command | Reading |
| --- | --- | --- |
| K1 | `pnpm kpi:k1` | leaks found by the isolation suite (`packages/server/test/isolation`), with the case count |
| K2 | `pnpm kpi:k2` | share of passing cases of the generated permission matrix |
| K3 | `pnpm kpi:k3` | p95 of a filtered, sorted list page and time of a grouped total on database `erp_perf` |
| K4 | `pnpm kpi:k4` | failed requests during `pnpm rehearse:upgrade` (at least 5,000), with latency and whether the old session kept working |
| K5 | `pnpm kpi:k5` | seconds from signup start to a usable workspace; provisioning seconds |
| K6 | `pnpm kpi:k6` | `{ navP95Ms, shellKb }`: the slower of the p95 to visited and to hovered pages (`pnpm test:perf`, production build), and the gzipped shell from `pnpm bundle:report` |
| K7 | `pnpm kpi:k7` | share of configuration fixtures that open |
| K8 | none in the build | funnel events in `platform.funnel_events`; a test proves they are written |

Each command that writes a row to `docs/KPI_LOG.md` labels it with a step id: `K3_STEP` …
`K6_STEP` set it (each has a default), `K4_NOTE` adds a note to the K4 row.

## 18. Environment variables

`.env.example` is complete: each variable has a line saying which hosting project needs it
(client, admin, both, or none for local and CI only), and `pnpm check` fails on a variable
read in `apps/**` or `packages/**` but missing there. Each process reads
`PLATFORM_DATABASE_URL`, `TENANT_DATABASE_URL` and `TENANT_DATABASE_URL_<ID>`; locally the
role-prefixed forms (`CLIENT_…`, `ADMIN_…`, `MIGRATOR_…`) win, and migrations use
`MIGRATOR_PLATFORM_DATABASE_URL` and `MIGRATOR_TENANT_DATABASE_URL` with the direct URL.
Application: `APP_DOMAIN`, `APP_ENV`, `PORT`, `BUILD_ID` (empty: the build makes its id),
`MIN_CLIENT_BUILD`, `FAKE_INBOX_DIR`, `EMAIL_FROM`, `STRIPE_MOCK_URL`. Secrets: `AUTH_SECRET`,
`ADMIN_AUTH_SECRET`, `CRON_SECRET`, `RESEND_API_KEY`, `STRIPE_SECRET_KEY`,
`STRIPE_WEBHOOK_SECRET`, `SENTRY_DSN`. Tools and tests only: `LIVE_EMAIL_TO`,
`SAMPLE_FORCE_INDEXED`, `ERP_TEST_ENV`, `ERP_CONTRACT`, `LOAD_RATE`, `REHEARSAL_PORT`,
`K3_STEP` … `K6_STEP`, `K4_NOTE`. The browser suites read `.env.e2e`, the split tests
`.env.test.split`. Secrets exist only in the environment; none is needed by `pnpm verify`.

## Part 4 (track T04): one app per role

Built by steps T04S01 to T04S24 of track T04 (design `docs/design/part-04.md`, spec
`autobuild/specs/T04/SPEC.md`, Q4.1 to Q4.22); the frozen clauses are in
`docs/contracts/configuration.md` and `docs/contracts/permissions.md`. This section states what
the code does; where it differs from the design, the code is described and the line in
`docs/DECISIONS.md` names the difference.

### Grants

- `GRANT_KEYS` (`packages/permissions/src/contract.ts`) holds seven grants: `customize`,
  `manageMembers`, `config.edit.pages`, `config.edit.data`, `config.edit.workflows`,
  `config.edit.roles` and `config.publish` (`CONFIG_EDIT_GRANT_KEYS` the four edit keys,
  `CONFIG_GRANT_KEYS` the five `config.*` keys). `grantsOf(roles)`
  (`packages/permissions/src/policy.ts`) gives a `config.*` key `true` when a held role has it
  or has `customize`; no stored role changed. `config.edit.workflows` gates nothing yet.
  `@erp/config` re-exports the keys for `packages/builder`, which may not import
  `@erp/permissions`.
- `ctx.grants` (`RequestContext.grants`, filled by `withAccess` in
  `packages/server/src/context.ts`) is the only place a grant is read: the user's own grants
  in the published configuration, all `true` in a staff context. `holdsGrant` and `me.get` read
  it; a preview never changes it, so a grant written into a draft counts only once published
  (`packages/server/test/permissions/published-grants.test.ts`).
- `ProcedureMeta.grant` (`packages/api-contract/src/meta.ts`) is one key or a list (any of);
  the request path checks it with `holdsAnyGrant` (`packages/server/src/middleware/rpc.ts`).
- The builder procedures (`packages/api-contract/src/contract/builder.ts`): `draftGet` and
  `versions` need any of the five `config.*` keys; `draftApply` any of the four edit keys and
  then, per operation, the grant of the object's kind; `draftDiscard`, `publish` and `rollback`
  need `config.publish`; `themeUpload` needs `config.edit.pages` with the feature
  `builder.theme`.
- The grant per object kind is one table, `grantOfKind` in
  `packages/server/src/procedures/builder.ts`: `page`, `nav_item`, `theme` need
  `config.edit.pages`; `record_type`, `field` need `config.edit.data`; `role` needs
  `config.edit.roles`; any other kind no grant opens. The check runs inside the store's write,
  under the state row's lock, on the draft it writes (`applyDraftOps(db, actor, input, check)`);
  the kind is the one of the stored entry, and an entry over a live object of another kind asks
  for both grants. One operation without its grant refuses the whole call with `FORBIDDEN`.
- The client opens the builder with the feature `builder` and one of the five grants
  (`canOpenBuilder`, `apps/client/src/views/builder-access.ts`); each section of
  `packages/builder/src/sections.ts` names its grant (and the theme section the feature
  `builder.theme`). Tested by `packages/server/test/permissions/builder-grants.test.ts`.

### Preview

- Header `x-config-preview` is `1` (read-only) or `live`. `previewOptions`
  (`packages/server/src/context.ts`) makes a request a preview only when the tenant has
  `builder` and `ctx.grants` holds one of the five `config.*` keys; otherwise the header is
  ignored without an error.
- Two stacks (`PreviewOptions.stack` of `packages/config/src/server/loader.ts`): `full`, the
  whole draft, for a holder of `config.publish`; `pages` for anyone else: the published stack
  with `previewDoc(published, draft)` (`packages/config/src/preview.ts`), which takes from the
  draft only the entries of kinds `page`, `nav_item` and `theme` (`PREVIEW_DRAFT_KINDS`), so
  roles, record types and fields stay the published ones.
- Every preview is read-only (`readOnlyPolicy`: every record write is `FORBIDDEN`) unless the
  header is `live` and the user holds `config.publish`. The builder's preview bar
  (`packages/builder/src/preview/`) has "Live actions", off each time the preview opens, shown
  only with `config.publish`; `previewApiFor` (`apps/client/src/api.ts`) keeps one client per
  header value. The resolved configuration of a read-only preview keeps the user's own access,
  so the preview draws the same blocks and actions; the store refuses the writes.
- Header `x-config-preview-roles` (1 to 50 lower-case role ids, comma-separated; anything else
  makes the whole header ignored) counts only in a preview and with the feature
  `builder.role_preview`. Ids that name no live role of the preview stack are ignored. The
  configuration is resolved as those roles and record access is
  `readOnlyPolicy(intersectPolicies(own policy, policy of those roles))`, both on the preview
  stack; `live` has no effect and the user id stays the previewer's. `intersectPolicies` and
  `readOnlyPolicy` are pure functions of `@erp/permissions` (`policy.ts`; permissions.md §2.9
  and §2.10); a condition that reads a field the other side hides gives `{ allow: false }` for
  its action unless both sides have the same condition.
  The bar's "View as" picks roles with the role picker. Proven by
  `packages/permissions/test/preview-matrix.test.ts` (every ordered pair of roles over the
  frozen matrix), which `pnpm kpi:k2` runs beside the frozen suite.

### Storage 1 and storage 2

- Two migrations: `packages/db/migrations/tenant/0400_config_objects.sql` (tables
  `tenant.config_object_revs`, insert and select only, one row per object revision written,
  and `tenant.config_draft_entries`, the open draft's entries; both keyed by `tenant_id` first
  and protected by `tenant_fn.protect`) and `0401_config_state_storage.sql`
  (`tenant.config_state.storage smallint not null default 1`, 1 or 2).
- Storage 1 is the MVP form, `packages/config/src/server/tenant-store.ts`: every version a
  whole document in `config_versions.doc`, the draft one value in `config_state.draft`.
  Storage 2 is `object-store.ts`: a version written there has the marker
  `{"schemaVersion": 2, "stored": "rows"}` (`ROWS_MARKER`, `version-doc.ts`) in
  `config_versions.doc` and its objects in `config_object_revs`; an open draft has the same
  marker in `config_state.draft` and its entries in `config_draft_entries`. `readVersionDoc`
  reads a version in either form.
- The dispatcher `store.ts` reads `storage` and calls the store of that form; each store
  re-checks the form under the state row's lock and refuses a tenant in the other form
  (`ConfigStorageMoved`). The eight store functions (`getPublished`, `listVersions`,
  `getDraft`, `applyDraftOps`, `discardDraft`, `publish`, `rollback`, `commitVersion`) keep
  their inputs, results, refusals, audit details and events (configuration.md §7.3 to §7.16);
  `getStoredDraft` is added for the upgrade. Nobody reads `config_versions.doc` or
  `config_state.draft` directly: only the stores, `version-doc.ts` and `convert.ts` do.
- New tenants are provisioned in storage 2 (`packages/server/src/provision.ts`); `pnpm seed`
  takes `--storage 1|2` (default 2). A publish of one changed page among 5000 objects inserts
  1 row into `config_object_revs` and 1 into `config_versions` (KF9c,
  `packages/config/test/server/object-store.test.ts`). The frozen lifecycle suite runs on both
  storages.

### Cache of resolved configurations

`loadAccess` (`packages/config/src/server/loader.ts`) keeps each `resolveConfig` result per
process: key the JSON text of `[tenant id, version, sorted feature keys, sorted held role ids]`,
at most 500 entries, least recently used out first, a result over 2 MB not kept, a kept result
frozen. A preview never reads or fills it. Tested by
`packages/config/test/server/resolve-cache.test.ts` (KF9d) and
`packages/server/test/isolation/resolved-cache.test.ts`.

### Format 2

- `CONFIG_SCHEMA_VERSION = 2` (`packages/config/src/contract.ts`); the migration from 1 changes
  only `schemaVersion`, so every format-1 document is read unchanged (the stores hand it back
  as format 2); version 3 is refused. `fixtures/v1/` is unchanged and still opens;
  `fixtures/v2/` holds nine documents.
- New shapes: kind `theme` (`ThemeBody`: `appName`, `shortName`, `colors.primary`,
  `colors.accent`, `logoFileId`, `icons` `{ s192, s512, maskable512? }`; at most one live theme
  per stack, `duplicate_theme`); `roles?` on a `BlockNode`; action `openModal` (the members of
  `openDrawer`); `homePageId?` and `order?` on a role; a patch entry (`PatchEntry`, tenant
  documents only): an entry with `base` and `patch` (`ObjectPatch`) in place of `body`.
  Issues `stale_patch` and `duplicate_theme`; references for block `roles`, `openModal` and
  `role.homePageId`.
- `resolveConfig` (`packages/config/src/resolve.ts`) removes, in every kept page, a node whose
  `roles` name no held role, with everything under it; a page whose root goes is dropped; the
  member `roles` is not sent. `ResolvedConfig.homePageId` is the home page of the first held
  role, sorted by `order` (absent 0), then key, then id, that names a page the user keeps; `/`
  goes there (`apps/client/src/views/home.tsx`) and the home page always opens
  (`packages/runtime/src/render/reach.ts`). Block roles are layout, not access control.
- `openModal` is drawn by `packages/runtime/src/render/ModalHost.tsx` at the address
  `modal=<pageId>` with `modal.<name>` (`location.ts`); Escape closes the modal before the
  drawer, focus returns to the opener.

### Merge functions and patches

- `packages/config/src/merge.ts`: `diffBody(kind, base, edited)`, `applyPatch(kind, base,
  patch)`, `rebasePatch(kind, from, to, patch, choices?)` and `materialize(layers, doc)`; the
  unit table is `MEMBERS` there (a node, an option, a text per language, a grant, a rule, a
  colour; order is stored as "after sibling X"). Their laws, proven on 2000 generated cases per
  kind with a fixed seed by `packages/config/test/merge-laws.test.ts` (KF9a; `gen.ts` makes the
  cases): L1 `applyPatch(k, b, diffBody(k, b, e))` gives back `e` with nothing skipped; L2
  `diffBody(k, b, b)` is null; L3 patches on different units commute; L4 after `rebasePatch`
  without choices every unit the tenant changed keeps the tenant's value; L5 `applyPatch` never
  throws on a patch that passes `isObjectPatch`.
- The overlay (`effectiveConfig`, `packages/config/src/format/`) applies a patch to the body
  below; a patch that does not apply cleanly leaves the body below live, unpatched, and
  `stackIssues` reports `stale_patch`. In storage 2 `applyOps` (target `patches: true`)
  stores an `update` of a template object as `diffBody` against the body below (a legacy whole
  body becomes a patch at its next `update`, a null diff removes the entry). The API keeps
  whole bodies both ways: the draft view materializes (`wholeDoc` in `object-store.ts`). When
  the pins change (upgrade, rollback) the store rebases the patches the draft touched
  (`rebaseDraftPatches`, `packages/config/src/diff.ts`). Storage 1 behaves as before.
- Upgrade: `planUpgrade(current, target, choices?)` (`diff.ts`) lists a patch override whose
  template object changed as `merged` with `units` (`{ unit, status: 'tenant' | 'both' |
  'gone', take, base?, template?, tenant? }`); without choices the tenant's value wins on `both`
  and a `gone` unit is kept as the tenant's own; staff may choose `template` or `drop` per unit
  and a choice the plan does not offer is refused (`choices`, `invalid_shape`).
  `applyUpgrade(tenantIds, target, actor, choices?)`
  (`packages/server-admin/src/config/upgrade.ts`); `upgrades.plan` returns the units,
  `upgrades.apply` takes `choices` per tenant and refuses that tenant's upgrade for a choice on
  an object it does not have. Staff review it item by item in
  `apps/admin/src/routes/upgrades/review.tsx`.

### Limits and feature keys

- Four limit keys (`packages/config/src/limits.ts`): `config.objects` (default 5000),
  `config.rolesPerItem` (500), `config.pageNodes` (2000), `config.navDepth` (8), read from
  `ctx.limits` by `configLimitsOf` and raised per tenant by the staff override
  (`overrides.setLimit`). They are checked only in `applyOps` with owner `tenant` (`too_large`,
  the message names the key), never in `parseConfigDoc` or `stackIssues`, so no stored
  document, template or upgrade is refused for size. `builder.draftGet` returns `limits`; the
  builder uses them; the admin plan tab (`apps/admin/src/views/tenants/plan.tsx`) lists the
  four with their defaults. The old constants of `contract.ts` stay and are not enforced.
- Three feature keys (`packages/config/src/features.ts`), all off: `builder.role_apps`
  (changing block `roles`, `homePageId` or `order`: `VALIDATION` `feature_off`, decided with
  `roleAppUnits`, `packages/config/src/role-apps.ts`), `builder.role_preview` (the header
  `x-config-preview-roles`) and `builder.theme` (editing the theme, `builder.themeUpload`).
  They gate editing only: what a template or a published document already holds is drawn
  whatever the keys are. The seed gives them to the demo tenants acme and globex.

### Theme, branding and the manifest

- `brandingOf(tenant)` (`packages/server/src/branding.ts`) gives the name, short name, logo,
  colours and icons from the published theme (`loadTheme`) over `tenant.name` and
  `platform.tenants.branding`, per member; it never writes `platform.tenants.branding`.
  `branding.get`, `GET /api/branding/colors` and the manifest read it.
- `builder.themeUpload` stores a logo or an app icon through `storeFile` (at most 512 kB of
  base64, checked in the handler); an icon is a PNG of 192 or 512 pixels square whose first
  chunk is `IHDR`, read with `image-dimensions`. `GET /api/files/:id` serves the kinds `logo`
  and `app_icon` (`PUBLIC_FILE_KINDS`, `packages/server/src/routes/files.ts`).
- `GET /api/manifest.webmanifest` (`packages/server/src/routes/manifest.ts`, stage `host`,
  before sign-in, `cache-control: public, max-age=300`, `vary: host`): `id`, `start_url`,
  `scope`, `display` and `background_color` static; `name`, `short_name`, `theme_color` and
  `icons` from `brandingOf`, the static defaults otherwise. Without a theme, `theme_color` is
  the tenant's stored `platform.tenants.branding.colors.primary` when it has one, else the
  static `#0f172a`. `apps/client/index.html` links it, `vite.config.ts` has `manifest: false`,
  and `apps/client/src/pwa/install-meta.ts` sets the Apple icon, the theme colour and the title.
- The theme editor is `packages/builder/src/theme-editor/ThemeEditor.tsx` (contrast of each
  colour shown); the preview takes its colours from the draft.

### Online steps and the storage tool

- `packages/db/online/0400_config_object_rows.ts` moves each tenant to storage 2 (copy every
  version's entries to rows, move the draft, read every version back and compare it deep-equal
  before `storage` becomes 2). `0401_config_overrides.ts` turns each legacy override of a
  tenant in storage 2 into a patch against the template object as it is now, after proving the
  live objects and issues equal, in one new version (`source: 'upgrade'`, same pins); a tenant
  in storage 1 is reported as skipped. Both are thin files over `tools/config/online.ts` and
  `packages/config/src/server/convert.ts` (`toRows`, `toDocuments`, `toPatches`): one
  transaction per tenant through `commitChange` as the migrator; a failing tenant is rolled
  back, recorded in the step's state and does not stop the others; stoppable, resumable, and a
  second run changes nothing. No row of `config_versions` is ever changed.
- `tsx tools/config/storage.ts` does it by hand: `--to-rows`, `--to-patches`, `--to-documents`
  (the way back: one new version with the full document, overrides as whole bodies) each with
  `[--tenant <id>]`, and `--check rows|patches` (changes nothing, exits 1 naming the tenants
  not done). `docs/RUNBOOK.md` has the owner's steps.

### Lists and the prefetch

`knownSort(type, sort)` of `@erp/blocks` (`packages/blocks/src/blocks/list/query.ts`) keeps the
sort entries on fields the user's record type has (and system fields) and drops the rest. It is
the one sort the list block and the prefetch (`packages/runtime/src/nav/prefetch.ts`) read a list
with, so a hover prefetches exactly the query the click asks.

### Tests and KPIs

- Pure: `packages/config/test/{merge,merge-laws,patches,limits,preview-doc,resolve-roles,upgrade-merge}.test.ts`;
  `packages/permissions/test/{grants,intersect,read-only,preview-matrix}.test.ts`.
- Stores: `packages/config/test/server/{object-store,resolve-cache,convert}.test.ts`,
  `packages/config/test/loader/theme.test.ts`, the frozen lifecycle suite on both storages,
  `tools/config/test/{online,storage}.test.ts`.
- Server: `packages/server/test/permissions/{builder-grants,published-grants,preview-stack,preview-roles,preview-conditions,preview-escalation,block-roles}.test.ts`,
  `packages/server/test/branding/{theme,theme-feature}.test.ts`,
  `packages/server/test/request-path/grant-check.test.ts`; isolation:
  `packages/server/test/isolation/{config-rows,config-conversion,resolved-cache,theme-public}.test.ts`.
- Q4.21 (nothing changes for a tenant that uses none of it) is proven by
  `packages/server/test/procedures/role-apps-unchanged.test.ts`: without a home page, block
  roles, theme or patch, `config.resolved` equals `resolveConfig` of the stack with no
  `homePageId` or `roles`, `branding.get` and the manifest give the stored values, the roles
  header is ignored, the gated operations answer `feature_off`, `builder.themeUpload` answers
  `404`, and the one difference is the read-only preview (403 there, 200 outside it and with
  `live`).
- Browser: `e2e/builder-permissions.spec.ts`, `builder-preview.spec.ts`,
  `builder-many-roles.spec.ts` (60 roles), `builder-theme.spec.ts`, `home.spec.ts`,
  `modal.spec.ts`, `e2e/admin/upgrade-review.spec.ts`, the scans of `e2e/a11y/role-apps.spec.ts`;
  `pnpm test:pwa` (`e2e/pwa/pwa.spec.ts`): installable before sign-in, the manifest on a tenant
  hostname carries that tenant's name and icon.
- K1 (`pnpm kpi:k1`) now covers 11 tenant tables (with `config_object_revs` and
  `config_draft_entries`) and 36 procedures (with `builder.themeUpload`); K2 (`pnpm kpi:k2`,
  `tools/kpi/k2.mjs`) runs the frozen matrix and `preview-matrix.test.ts`; K4 (`pnpm kpi:k4`)
  runs `pnpm db:online` in the rehearsal database under load (`tools/rehearse/upgrade.mjs`
  step 6); K7 (`pnpm kpi:k7`, `tools/kpi/k7.mjs`) opens the fixtures of `v1`, `v2` and runs
  `convert.test.ts` over `fixtures/convert`. KF9a to KF9d run in full with `KF9_FULL=1`
  (`pnpm test packages/config/test/merge-laws.test.ts packages/config/test/server`).
