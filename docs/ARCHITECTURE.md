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
| `packages/workflow` | the workflow format: types, the strict shape, the step registry, tree checks, scope, templates, walking, schedules, canonical JSON (`docs/WORKFLOWS.md`) | pure (browser and server) |
| `packages/api-contract` | oRPC contract of the tenant API, feature keys, error codes | both |
| `packages/server` | Hono app of the tenant API: sign-in, request path, procedures, adapters, billing, provisioning, scheduled jobs | server |
| `packages/api-contract-admin`, `packages/server-admin` | staff API contract and handlers, staff sign-in, support sign-in, the template library store and rollouts (`src/config/`), export, deletion | server (admin only) |
| `packages/ui`, `packages/i18n` | design system with logical (start/end) layout; text catalogs and the test language | browser |
| `packages/print` | document model (`DocNode`), HTML and e-mail builders, charts and barcodes, value formatting, spreadsheet writer, print walk | both (pure) |
| `packages/blocks` | block contract, registry, field widgets, the nine standard blocks | browser |
| `packages/blocks-staff` | empty registry of staff-only blocks, with its marker | browser (admin only) |
| `packages/runtime` | data hooks and cache, navigation, page renderer, actions | browser |
| `packages/builder` | editors for pages, navigation, record types, fields, roles; version history | browser, lazy |
| `apps/client` | tenant single-page app, its API entry (`server/index.ts`), service worker | static files + one Node function |
| `apps/admin` | staff single-page app and its API entry | static files + one Node function |
| `packages/jobs` | the job registry, queueing, dispatcher, runner, schedules, rebuild, drain pass and worker loop (track T02A, section 20) | server |
| `packages/regions` | signed messages between the control plane and the regions (track TS7D, design part 31, 2.21): `signEnvelope` and `verifyEnvelope` (with `expectFrom`), `sendEnvelope`, `readLimited`, `MemorySeenStore`, `generateKeyPair`, `loadPrivateKey`, `loadPublicKeys`, `pnpm regions:keygen`; `tenantId` is null for a region-wide message | server (nothing imports it until TS7E) |
| `packages/ledger` | the ledger vocabulary, entry checks, posting rules, report arithmetic, VAT figures and SIE 4 (track T18P, section 6g) | pure (browser and server) |
| `packages/ads-wire-meta` | requests to Meta's Marketing API v27.0 and the reading of its answers and lead notifications; opens no connection (track TADF, "Wire: Meta" below) | pure (no app or package imports it yet) |
| `packages/ads-wire-tiktok` | the wire of TikTok's advertising API v1.3: pure request builders, answer readers and the lead notification; it sends nothing (track TADT, section "The TikTok wire") | pure (browser and server) |
| `packages/inbox-widget-client` | the logic of the website chat in a visitor's browser: session, sending, polling, recovery; no screen, no DOM, no framework, no run-time dependency (track TWEM, "Website chat client" below) | browser-safe (only tests of `packages/server` import it so far) |
| `apps/worker` | the client job worker, `pnpm worker`; the staff worker is `apps/admin/server/worker.ts` (track T02A, section 20.7) | a long-running Node process |
| `packages/script-sdk`, `packages/script-sandbox` | the types a staff script is written against and the runtime files that run it (`script-sdk`); the script compiler, the run limits and the sandboxes, local and Cloudflare (`script-sandbox`) (track T19A, "Staff scripts" below) | types: both; `script-sdk/runtime` and `script-sandbox`: server only |
| `tools/`, `e2e/`, `templates/`, `contracts/` | check, KPI, database, performance and rehearsal scripts; Playwright tests; template data; stored API exports | development only |
| `packages/ads-wire-linkedin` | LinkedIn's Marketing API as the shared ad wire contract: builds requests and reads answers, sends nothing (track TADL, section "LinkedIn ads wire") | pure (browser and server) |
| `packages/experiment-rules` | the arithmetic of tests of everything: how far a version is ahead, the verdict, the limits on acts, which version acts and what a test does next (track TAB7, "Tests of everything" below) | pure (no app or package imports it yet) |
| `packages/intake` | understanding tables: column kinds, header matching, the import plan, its transforms and the proposal by rules (track TIMPK, section 6j) | pure (browser and server; no app or package imports it yet) |
| `packages/site` | a website of a tenant as data: the document and its limits, the parts, `checkSite`, `renderPage`, `siteCss`, structured data, changes, the browser script (track TWS7, last section) | server; `src/client` and the browser places of parts in the browser |

## 2. Dependency rules

Workspace packages are named `@erp/<folder>`. Allowed imports, lowest first; anything not
listed is forbidden and `pnpm check:imports` (dependency-cruiser) fails on it.

```
db            -> (none)
i18n          -> (none)            ui -> i18n
money         -> (none)
tax           -> (none)
country-packs -> money, tax
stock         -> (none)
ads-signals   -> (none)
experiment-rules -> ads-signals
ads-wire-linkedin -> (none)
ads-wire-meta -> (none)
ads-wire-tiktok -> (none)
inbox-widget-client -> (none)   (track TWEM; browser-safe; only tests of `server` import it so far)
ledger        -> (none)
purchasing    -> (none)
intake        -> money             (track TIMPK, section 6j)
einvoice      -> (none)
workflow      -> (none)
records       -> db
permissions   -> records (only /expr and /model), db (only from permissions/server)
config        -> records (/expr, /model, /formula), permissions, db (only from config/server), workflow, formula (index, parse, check)
print         -> records (/expr, /model), config, formula (/parse, /check, /eval)
api-contract  -> records (/expr, /model), permissions, config
blocks        -> ui, i18n, records (/expr, /model), config, db (/id only), print
runtime       -> blocks, ui, i18n, config, api-contract, records (/expr, /model), db (/id only), print
builder       -> runtime, blocks, ui, i18n, config, api-contract, records (/expr, /model), db (/id only), workflow, print
server        -> db, records, permissions, config, api-contract, workflow, print
              + tax (T15T), einvoice (T15X)
api-contract-admin -> api-contract, config
server-admin  -> server, db, records, permissions, config, api-contract, api-contract-admin
settings-registry -> money, workflow (only /canonical)   (track TSET; server, server-admin and the apps import it)
site          -> blocks (/blocks/text/markdown only), config (/design), i18n (/text), workflow (/canonical)
                 (track TWS7; `server` may import it, no browser app may)
blocks-staff  -> blocks
jobs          -> db                (track T02A, section 20; `server` and `server-admin` also import it)
regions       -> db (/id only)   (track TS7D; server and server-admin may import it)
apps/worker   -> db, jobs, server  (track T02A, section 20; no app imports it)
ai-evals      -> print (/html only)  (track TEVL; server-only like `egress`; no package imports it yet)
apps/client   -> everything except blocks-staff, api-contract-admin, server-admin, apps/admin
apps/admin    -> everything
```

Track TWS7 changed two checks, narrowly: `no-crm-code` allows the exact words `contact`, `company` and `companies` under
`packages/site/src/` (`deal` stays refused), and `egress-only` leaves out the browser places of `packages/site`, which the check
`site-script` holds instead; server code may name a file of those places only with `import type`.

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
- `packages/formula` imports no workspace package. `records`, `server` and `server-admin` may
  import it; `blocks`, `runtime` and `builder` only its `index`, `eval` and `print` entries;
  `config` only its `index`,
  `parse` and `check` entries, `parse` and `check` from `src/workflow-check.ts` only (track T08C)
  (`.dependency-cruiser.cjs`, track T07B).
- `packages/money` imports nothing and has no dependency; `records`, `config`, `blocks`,
  `runtime`, `builder` and `server` may import it (any part of it), no other package
  (`.dependency-cruiser.cjs`, track T14P); no package imports it yet (track T14E is the first).
- `packages/tax` imports nothing and has no dependency; `server`, `blocks`, `runtime` and `builder` may
  import it (any part of it), no other package (`.dependency-cruiser.cjs`, track T15T); no package
  imports it yet (tracks T15K and T15I are the first).
- `packages/country-packs` imports only `@erp/money` and `@erp/tax`; `server`, `blocks`, `runtime` and
  `builder` may import it (any part of it), no other package (`.dependency-cruiser.cjs`, track T14C); its
  data files are JSON (the form `with { type: 'json' }`, no fallback to `.ts` files was needed); of these,
  `server` imports it (track T14K).
- `packages/ledger` imports nothing and has no dependency; `server`, `blocks`, `runtime` and `builder` may
  import it (any part of it), no other package (`.dependency-cruiser.cjs`, track T18P); no package
  imports it yet (track T18L is the first).
- `packages/purchasing` imports nothing and has no dependency; no package may import it yet, only
  `apps/client` and `apps/admin` through the loops of `.dependency-cruiser.cjs` (track T17P); like every
  folder it may import `@erp/script-sdk` types through the loop that grants that to all, and
  `packages/purchasing/test/imports.test.ts` keeps `src` free of workspace imports; track T17O adds
  `server` and `blocks` (design part 17, D1).
- `packages/einvoice` imports nothing and has no dependency; only `server` may import it; it is server-only,
  so, like `egress`, `apps/client` and `apps/admin` may not (`serverOnly` in `.dependency-cruiser.cjs`,
  track T15X); no package imports it yet (track T15S is the first).
- `packages/intake` imports only `@erp/money` of the workspace (not even `@erp/script-sdk`) and, outside it,
  `zod`, `date-fns`, `@date-fns/utc`, `@date-fns/tz`, `libphonenumber-js`, `leven` and `@noble/hashes`; no
  package may import it yet, only `apps/client` and `apps/admin` through the loops of `.dependency-cruiser.cjs`
  (track TIMPK); TIMPS adds `server`.
- `packages/stock` imports nothing and has no dependency; no package may import it yet
  (`.dependency-cruiser.cjs`, track T16V; `apps/client` and `apps/admin` may, as every browser-safe
  package); track T16C lets `server` and `blocks` import it.
- `packages/ads-signals` imports nothing and has no dependency; only `packages/experiment-rules` (track TAB7),
  `apps/client` and `apps/admin` through the loops of `.dependency-cruiser.cjs` (track TADN); like
  purchasing it may import `@erp/script-sdk` types through the loop, and
  `packages/ads-signals/test/imports.test.ts` keeps `src` free of it; TADP lets `server` import it.
- `packages/experiment-rules` imports `@erp/ads-signals` only (`compareRates`, in `src/rates.ts`); no app and
  no package imports it yet, and its `test/imports.test.ts` keeps `src` to its own files and that one (track TAB7).
- `packages/ads-wire-tiktok` imports no workspace package; its runtime packages are `@noble/hashes`, `csv-parse`,
  `fflate` and `libphonenumber-js`. No package may import it yet, only `apps/client` and `apps/admin` through the
  loops of `.dependency-cruiser.cjs` (track TADT); `packages/ads-wire-tiktok/test/imports.test.ts` keeps `src` to
  relative paths and those four.
- `@erp/script-sdk` imports no workspace package; any folder may import its types (`import type ... from
  '@erp/script-sdk'`); only `packages/script-sandbox` imports its runtime (`@erp/script-sdk/runtime` and the
  files of `packages/script-sdk/runtime/`; the named rule `script-sdk-runtime-only-sandbox`). Only `packages/server`
  and `packages/server-admin` import `@erp/script-sandbox`; `@erp/script-sandbox/testing` (the local stand-in) only
  tests and development tools; `child_process` is used only in `packages/script-sandbox/src/local.ts` (track T19A).
- `packages/ai-evals` is the AI evaluation toolkit: it imports only `@erp/print/html` (for escaping in its
  HTML report) and the `ai` and `zod` packages, and no other workspace package, no database and no
  network; it is server-only like `egress` (`serverOnly` in `.dependency-cruiser.cjs`, track TEVL).
- `packages/records` may import `packages/workflow` (its canonical JSON, for `defHash`, track TS9M), so
  `packages/workflow` must stay free of workspace imports. `packages/records/src/rollup/` imports no
  server code and no Node built-in (rules `records-rollup-browser` and `records-rollup-browser-core`
  in `.dependency-cruiser.cjs`).
- `packages/regions` (track TS7D) imports only `@erp/db/id` and `node:crypto`; `server` and `server-admin` may import it; it is server-only (`serverOnly`),
  like `egress` and `einvoice`, so `apps/client` and `apps/admin` may not; `src/send.ts` is in tools/checks/egress-allow.json
  (`.dependency-cruiser.cjs`, track TS7D); no package imports it yet (track TS7E is the first).
- `packages/settings-registry` imports only `@erp/money` and the `canonical` subpath of `@erp/workflow`
  (plus `zod` and `@noble/hashes`); it is browser-safe (no database, network or `node:` module), and
  `server`, `server-admin`, `apps/client` and `apps/admin` may import it (`.dependency-cruiser.cjs`,
  `packages/settings-registry/test/entry.test.ts`, track TSET).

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
| `erp_client` | the client app | `auth`: nothing since migration `0101` (F-01, T01AS04): no table privilege and no `USAGE` on the schema; the sign-in library reaches its tables only through the keyed `platform_api.auth_*` functions (§3 "Narrow functions", `docs/contracts/tenancy.md` §1.3). `platform`, `staff`: none. `platform_api`: `EXECUTE` on the functions below. `tenant`: `SELECT, INSERT, UPDATE, DELETE` on data tables; `SELECT, INSERT` on `audit_log` and `audit_log_v2`; `SELECT, INSERT` only on `config_versions`. |
| `erp_admin` | the admin app | `staff`, `platform`, `auth`: table privileges. `tenant`: as `erp_client`. `tenant_fn.purge_tenant`: `EXECUTE`. No `UPDATE` or `DELETE` on `audit_log`, `platform.staff_audit`. |
| `erp_dispatch` | the job queue (track T02A, section 20.3) | schemas `jobs` and `pgboss` only (pointers, schedules, heartbeats, failures and pg-boss's tables), nothing on `tenant`, `platform`, `staff` or `auth`; owns nothing; no `BYPASSRLS` |

Neither app role can create objects, and neither bypasses row-level security: the admin app
reaches tenant data by setting one tenant at a time, exactly like the client. Both API
entries call `assertSafeDbRole(kind)` from `@erp/db` at start and in `/api/health` (tests get an
unsafe connection from `unsafeDbEnv(kind)` of `@erp/db/testing`): they
refuse to serve when `current_user` is a superuser, has `BYPASSRLS`, owns a tenant table,
or (client only) holds any privilege on a table of `platform` or `staff`. The check opens
short-lived connections to the platform URL and every tenant URL of the role, reports the most
serious reason found, and shares a check that is already running for the same URLs.

`erp_client` holds that `SELECT` since migration `1220` (T12GS03a; tenancy §1.4, §5.3): both app
roles read the audit log, each only the rows
of the tenant set in its transaction; it stays append-only for both, and the client serves it only
through `audit.list` and the export, cut to the fields the reader may see.

Both health routes (client `/api/health`, admin `/api/health`) also ask the database on every
call (track T01C): `pingDb(role, env, limitMs = 5000)` of `@erp/db` runs `select 1` on the
pooled connection and rejects, cancelling the query, when the answer takes longer than the
limit. The role check above stays cached; calls that overlap share one ping; a failed ping is
never cached, so the next call asks again. The answers: 200 `{ ok: true }`; 503 with the role
reason (`healthRouteWith(ping)` in `packages/server/src/routes/health.ts`, `AdminDeps.ping` in
`packages/server-admin/src/app.ts`; an unsafe role answers its reason and makes no ping); and
503 `{ ok: false, reason: 'database-unavailable' }` when the database does not answer. The
uptime monitors read this route (section 15, "Nightly copies and recovery").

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
| `uptime_months` | `month date` (the first of the month), `availability_pct numeric(7,4)`, `downtime_seconds`, `source` (`betterstack`, `file`, `manual`), `note`, `held`, `fetched_at`, `computed_at`, `applied_at` |
| `credit_schedule` | `below_pct numeric(7,4)`, `credit_pct int`; three rows from the migration: 99.9 → 10, 99.0 → 25, 95.0 → 50 |
| `service_credits` | (`tenant_id`, `month`), `availability_pct`, `fee_minor`, `currency`, `credit_pct`, `credit_minor`, `state` (`none`, `computed`, `applied`, `waived`), `stripe_customer_id`, `stripe_txn_id`, `reason`, `computed_at`, `applied_at`, `applied_by` |

`platform.api_key_hours` (track T09A, migration `0901`), key first (`tenant_id`, `key_id`, `hour`): calls,
errors and at most five caller addresses of one API key in one UTC hour, kept 100 days. It is not in the
tenant export: the export takes a fixed list of platform tables (`server-admin/src/procedures/export.ts`),
and what this one holds of a finished hour is written into the tenant's own audit log (`api_key.usage`),
which the export does hold.

Foreign keys tie `tenants` to `databases` and `plans`, and the tenant-owned platform tables to
`tenants`. Migrations: `packages/db/migrations/platform/0001` to `0003` (schemas and grants,
these tables, the functions below); Drizzle definitions in `packages/db/src/schema/platform.ts`.

Columns added by track T01A (all nullable or with a constant default): `auth.session.host` (§11);
`tenant_overrides.shut_days` (default 30) and `shut_until` (§12, migration `0103`);
`tenant_domains.requested_at` (default `now()`), `checked_at` and `failing_since` (custom domains,
§5, migration `0104`); `handoffs.staff_name` (`0106`) and `handoffs.session_id`, the one session a
hand-off opened (`0123`). The last two are not in the Drizzle table of `platform.handoffs`.

Service credits (track T11C): `platform.uptime_months`, `platform.credit_schedule` (with its three
default bands) and `platform.service_credits` come with the platform migration
`1105_service_credits.sql`. `service_credits` is the owner's financial record of what each tenant
was credited: it has no foreign key, `erp_admin` has no `delete` on it (`revoke delete`, so a
statement of the app is refused with 42501), and it outlives a deleted tenant: `tenants.delete`
removes the tenant's other platform rows and leaves its credit rows. Section 12, "Service
credits", says how the tables are used.

Track TRST1 (part 38): `platform.tenant_restore_runs` (migration `3800_tenant_restore_runs.sql`)
holds one row per restore run, dry or real: `id`, `tenant_id` (a foreign key to `platform.tenants`),
`at` (the restore point, UTC), `dry_run`, `preview_id` (a real run's dry run), `reason`, `options`
(`restoreRemovedAccess`, `confirmAccessChanges`), `requested_by` (a staff id), `via` (`api` or
`command`), `state` (twelve values, see "Restore one tenant" in section 13), `phase_cursor` (the
position of the running phase), `source_kind` and `source_ref` (host ids only, never a URL or a
password), `report` (counts and ids only), `error_code`, `lease_owner` and `lease_until`, and the
times. A partial unique index `tenant_restore_runs_open_idx` allows one open run per tenant.
`erp_admin` holds `select, insert, update`, `erp_client` nothing; `deleteTenant` removes the
tenant's rows and refuses (`restore_open`) while a run is open.

Track T19A (part 19): six platform tables (migration `1900_scripts.sql`): `platform.scripts`,
`platform.script_versions`, `platform.script_tenant_policy`, `platform.script_settings`,
`platform.script_deployments` and `platform.script_operations`; written by the staff API only. Section
"Staff scripts" says what each holds. Migrations `1901_script_api.sql` (two functions of `platform_api`) and
`tenant/1910_script_invocations.sql` (`tenant.script_invocations`) go with them.

Rollouts and change sets (track T11E): four platform tables (migration `1115_rollouts.sql`), all
written by the staff side as `erp_admin`, none a tenant table. `platform.rollouts` (one row per
rollout of a published template version: `template_id`, `target_version`, `state`, `selector`,
`wave_sizes`, `observe_minutes`, `max_failures`, `error_threshold`, `current_wave`,
`wave_done_at`, `pause_reason`, `note`, `cursor`, `created_by`, the times and `lease_until`; a
partial unique index `rollouts_open_template_idx` allows one open rollout per template),
`platform.rollout_targets` (key (`rollout_id`, `tenant_id`): `wave`, `state`, `from_version`,
`summary`, `issues`, `error_code`, `error_message`, `config_version`, `errors_at_apply`,
`planned_at`, `applied_at`; no foreign key to the tenant, so a deleted tenant's row stays as
history, and `RESTORE_OUTSIDE` marks the table `keep`), `platform.change_sets` (`name`, `ops`) and
`platform.change_set_runs` (key (`change_set_id`, `template_id`): `state`, `version`, `code`,
`issues`, `applied_by`, `applied_at`).

### Narrow functions (`platform_api`, `SECURITY DEFINER`, fixed `search_path`)

The whole list the client role may execute. Arguments are named `p_<name>` in SQL (a plain
name would shadow a column) and passed by position; `platformApi()` maps camelCase fields to
them. `signup_create` and `signup_create_staff` share the helper `platform.signup_insert`, which
no app role may execute. Ids of hand-offs and funnel events are made in SQL with
`gen_random_uuid()`, as the functions take no id argument for them. A test compares the role's real privileges with
`packages/db/test/contract/client-role.allow.json` plus `packages/db/test/client-role.extras.json`
(empty; extended only by a step whose brief says so).
Since track TSEC1 the path ends with `pg_temp` and every type name in a body carries its schema
(section 21).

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
| `fx_rates_put(provider, batch)`, `fx_rates_on(provider, day)` | reference exchange rates (track T14R): store a batch of published rates (`INVALID_BATCH`); read the rates of the latest stored day not after a day (`UNKNOWN_PROVIDER`) |

Since migration `0102` (F-02) `branding_set` is granted to `erp_admin` only: the client role is
refused with SQLSTATE `42501`, and the seed sets acme's logo through `platformApi('admin')`.

Functions added by track T01A (design part 1, sections 2 and 3.1; each `SECURITY DEFINER`, owned by
`erp_migrator`, granted by name to `erp_client` and `erp_admin`, recorded in
`client-role.allow.json` or `client-role.extras.json`):

- The 40 keyed functions of the sign-in tables, `platform_api.auth_*` (migrations `0100` user,
  session, account, verification; `0107` organization, member, invitation, subscription; `0108`
  `auth_session_by_user` and `auth_session_delete_by_user`), for example `auth_session_by_token`,
  `auth_user_get`, `auth_member_list`, `auth_counter_hit`. The key rule: each reads or writes rows
  of one table only through one value of a key column (an id, the session token, an email, an
  identifier, an organization id); null, `''`, `'{}'` or `%` match nothing; an array of more than
  200 keys raises `AUTH_TOO_MANY_KEYS`; lists order by `(created_at, id)` and return at most 200
  rows per call (`p_limit`, `p_offset`); an insert or patch naming a column outside the
  function's writable list (a session's `tenant_id`, `token`, `support_staff_id`, `host`, a
  user's `email`, ...) raises `AUTH_COLUMN_NOT_WRITABLE`; a support session's `expires_at` can
  only be lowered. Their search_path is `pg_catalog, auth, pg_temp` (`0120`). `erp_client` holds
  nothing in schema `auth` (migration `0101`), so these functions are its only way to those rows;
  `packages/server/src/auth/keys.ts` lists them (§11).
- `billing_stage(tenant_id)`: stage `ok`, `past_due`, `restricted` or `shut` with `restricted_at`
  and `shut_at` (§12, migration `0103`); raises `TENANT_NOT_FOUND`.
- Custom domains (`0104`, §5): `domain_check_record(tenant_id, hostname, ok)` (sets `checked_at`,
  starts or clears `failing_since`), `domain_deactivate(tenant_id, hostname)` (deletes the custom
  row and ends the tenant's sessions whose `host` is that name; `DOMAIN_NOT_FOUND` deletes
  nothing), `domain_due(tenant_id)` (pending rows and rows due a check or a deactivation, oldest
  first), `domain_list(tenant_id)` (every custom row with its clocks). Each reaches only the
  custom rows of the tenant it is given.
- `handoff_staff(handoff_id)` (`0106`): the staff id and display name of a `support` hand-off,
  read by the redeem route to write `tenant.staff_access` (§11).
- `platform.reserved_subdomains` (migration `0105`, 439 names in six groups: platform, service,
  mail, role, look-alike, brand) and `platform.subdomain_reserved(text)` (the list plus the
  look-alike rule; `stable`, no app role may execute it) replace the five reserved labels of R31
  in `platform.signup_insert` (both signup functions) and `provision_tenant`. `erp_admin` may only
  read the table; `erp_client` has no privilege on it. The same rule in TypeScript
  (`packages/db/src/reserved-subdomains.ts`) serves `resolveTenant`, `signup` and the staff
  `tenants.create`. Migration `0125` completed the look-alike rule: the list is folded like the
  name (generated columns `folded` and `skeleton`), so a listed name with a digit has look-alikes
  too (`office-365`, `4uth0`), and a name with the digit `1` is also compared with `i` and `l` as
  one letter (`m1crosoft`, `acme-adm1n`); a name of letters alone is reserved only when listed.
- The harden pass (T01AS23) narrowed: `pg_temp` is last in the search_path of every function of
  `platform` and `platform_api` (`0121`); `auth_session_insert` takes `support_staff_id` only with
  a `handoff_id` (`AUTH_HANDOFF_REQUIRED`) of a hand-off of the same user, tenant and staff member,
  redeemed less than two minutes ago, that has opened no session yet (`AUTH_HANDOFF_MISMATCH`;
  `0122`, `0123`); `domain_request` reads its hostname rule the same under any
  `standard_conforming_strings` (`0124`). It admitted the rest of the client surface (each is a
  call of an allowed route or job), with narrowing recommended for several:
  `docs/THREAT_MODEL.md`, rows CF-1 to CF-9, pinned by
  `packages/server/test/isolation/client-functions.test.ts`.

Track T19A: `platform_api.script_run_target(tenantId, scriptId, key)` and
`platform_api.scripts_of_tenant(tenantId)` (migration `1901_script_api.sql`) are the tenant side's only reads of
scripts; neither returns code.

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

`packages/db/migrations/tenant/0900_api_keys.sql` (track T09A) adds `api_keys`, one row per API key of the
workspace (the SHA-256 of its secret and its last four characters, never the key).

`packages/db/migrations/tenant/1200_org_units.sql` (track T12B) adds `org_units`, `org_unit_closure`,
`user_org_units`, `user_groups` and `user_group_members`. The closure holds a row for every unit
and itself (`depth` 0) and one for each unit and each of its ancestors (`depth` 1 and more). These
five tables have no foreign keys: the code checks the ids, so a kind or a table can change without
a migration.

| Table | Columns after `tenant_id` |
| --- | --- |
| `records` | `id`, `type_id`, `owner_id`, `created_at`, `created_by`, `updated_at`, `updated_by`, `version int`, `deleted_at`, `data jsonb` |
| `rt_sample` | the one typed table (§6): the same system columns, plus one real column per supported column kind and `extra jsonb` |
| `config_versions` | `version int`, `doc jsonb`, `pins jsonb`, `source` (`provision`, `publish`, `rollback`, `upgrade`), `note`, `created_by`, `created_at`; never updated or deleted by app roles |
| `config_state` | `published_version`, `draft jsonb`, `draft_pins jsonb`, `draft_base_version`, `draft_rev int`, `draft_updated_by`, `draft_updated_at` |
| `search_index` | `type_id`, `record_id`, `tsv tsvector` (`simple`; extra `records.search`, kept by the record store in the record's own change; a copy of record data, read only through `getMany`, permissions.md §5.2) |
| `user_roles` | `user_id`, `role_id` |
| `org_units` | `id`, `parent_id`, `kind`, `code` (unique per tenant when set), `name jsonb`, `archived_at`, `version int`, `created_at`, `updated_at` |
| `org_unit_closure` | `ancestor_id`, `descendant_id`, `depth int` (primary key `tenant_id`, `ancestor_id`, `descendant_id`) |
| `user_org_units` | `user_id`, `org_unit_id`, `is_primary bool` (at most one per user), `include_below bool` (default true) |
| `user_groups` | `id`, `key` (unique per tenant), `name jsonb`, `archived_at`, `version int`, `created_at`, `updated_at` |
| `user_group_members` | `group_id`, `user_id` |
| `audit_log` | `id`, `at`, `actor_user_id`, `actor_staff_id`, `action`, `object_kind`, `object_id`, `detail jsonb`, `request_id` |
| `outbox` | `id`, `topic`, `payload jsonb`, `created_at`, `available_at`, `attempts`, `processed_at` |
| `files` | `id`, `kind`, `content_type`, `size`, `bytes bytea` (at most 524288 bytes, a check constraint), `created_at` |
| `device_settings` | `mode` (`device` or `memory`, a check constraint), `updated_at`, `updated_by`; one row per tenant, no row means `device`; the tenant's own switch of the device copy, written by `device.settingsSet` through `commitChange` (migration 1300, track T13A) |
| `offline_settings` | `allowed bool` (default false), `max_days int` (default 3, check 1 to 13), `role_ids uuid[]` (null means every member; check at most 100 ids), `consent_at`, `consent_by`, `updated_at`, `updated_by`; one row per tenant (primary key `tenant_id`), no row means not allowed; written by `offline.settingsSet`; `erp_client` has no delete, `erp_admin` reads only; restore kind `keep`; migration `2100_offline.sql`, track T21B (written `tenant.offline_settings` in SQL) |
| `offline_working_sets` | `type_id`, `filter jsonb` (an expression document, or null; the JSON value `false` marks a removed set, since `erp_client` has no delete), `max_rows int` (default 500, check 1 to 2000), `updated_at`, `updated_by` (primary key `tenant_id`, `type_id`); the record types a device may keep, written by `offline.workingSetSet` and `offline.workingSetRemove`; no delete for `erp_client`, staff read only, restore kind `keep`; migration `2100_offline.sql`, track T21B (`tenant.offline_working_sets`) |
| `offline_devices` | `id`, `user_id`, `label text` (check 1 to 80 characters), `created_at`, `last_check_at`, `revoked_at`, `revoked_by`, `revoked_reason` (check null or `user`, `admin`, `settings`); a partial index on active devices per user; a revoked device keeps its row, nothing deletes it (no delete for `erp_client`, staff read only); written by `offline.enroll` and `offline.deviceRevoke`; restore kind `keep`; migration `2100_offline.sql`, track T21B (`tenant.offline_devices`) |

`tenant_fn.purge_tenant(tenant_id)` deletes every row of one tenant; only `erp_admin` may run it.
It is `SECURITY DEFINER`, sets the tenant for its own transaction (the forced policy binds the
owner too) and deletes table by table in repeated passes, so tables that reference each other
are emptied whatever their order.

`tenant.staff_access` (migration `tenant/0110`, track T01A): `id`, `handoff_id` (unique per
tenant), the staff member's id and display name (never the email or the reason), the user entered,
`started_at`, `expires_at`; one row per support sign-in, written by the redeem route before the
session exists (§11) and listed by `staffAccess.list` (§10). It is append-only for the app roles:
both hold `SELECT, INSERT` and neither `UPDATE` nor `DELETE`.

Track TRST1 (part 38): `tenant.restore_stage` (migration `tenant/3810_restore_stage.sql`) is the
working table of a restore: primary key `(tenant_id, run_id, table_name, seq)`, `columns text[]`
(the snapshot's columns of that table) and `rows jsonb` (a page of at most 500 rows as
`to_jsonb`). It is protected with `tenant_fn.protect`, and neither `erp_client` nor `erp_admin`
holds any privilege on it (tenancy §1.4): only three owner functions reach it.
`tenant_fn.restore_stage_put(p_tenant_id, p_run_id, p_table, p_seq, p_columns, p_rows)` stores a
page, `tenant_fn.restore_stage_clear(p_tenant_id, p_run_id)` deletes a run's pages and
`tenant_fn.restore_swap(p_tenant_id, p_run_id, p_replace, p_merge_max)` replaces the tenant's rows
of the listed tables with the staged rows (and merges counters to the greater value). All three
are `security definer`, owned by `erp_migrator`, `execute` for `erp_admin` only, and they set
`app.tenant_id` for their transaction. Whatever the caller passes, they refuse (`P0001`, the code
as the whole message) a table that is not a table of schema `tenant` (`invalid_table`), the tables
`audit_log`, `audit_*`, `outbox`, `outbox_*`, `jobs_done`, `staff_access` and `restore_stage`
(`invalid_table`), a column the live table lacks (`invalid_column`) and a row whose `tenant_id` is
not the call's (`wrong_tenant`). Rows travel as `jsonb` from `to_jsonb` on the snapshot to
`jsonb_populate_recordset` live and are never parsed in JavaScript, so big integers, numerics,
times, `bytea` and JSON keep their exact value. `packages/db/test/restore/functions.test.ts`
proves the refusals and a round trip of every column type.

Track T19A: `tenant.script_invocations` (migration `1910_script_invocations.sql`) holds one row per run of a
staff script, written through `commitChange`.

### IDs, money, time

`newId()` from `@erp/db/id` returns a UUID version 7 and uses only Web Crypto, so the browser
creates record ids. Money is `{ amount: <integer minor units>, currency: 'EUR' }`. Date-times
are `timestamptz` in UTC, serialized as ISO strings ending in `Z`. Dates are `YYYY-MM-DD`.

### Exchange rates (track T14R)

Reference rates are what a rate provider published, public data kept once for the whole
installation, never per tenant. The design is `docs/design/part-14.md` (3.1, 4.1); this section
is what the code does.

**Table.** `platform.fx_rates` (migration `packages/db/migrations/platform/1400_money_fx_rates.sql`):
`provider` (`text`, only `ecb`), `day` (`date`, the day the provider published for), `base` (`EUR`
for `ecb`), `currency` (three capitals, not the base), `rate` (`numeric(24,12)`, above 0; 1 `base`
= `rate` `currency`) and `fetched_at` (`timestamptz`, default `now()`). The primary key is
`(provider, day, currency)`. No app role holds a privilege on the table: the migration takes back
what `0001` gives `erp_admin` by default and grants nothing to `erp_client`. Only the two
functions below reach it, and `erp_client` and `erp_admin` may execute them (extras lines in
`packages/db/test/client-role.extras.json`; K1 has an entry for each).

**Functions.** `platform_api.fx_rates_put(p_provider, p_batch jsonb) returns integer` takes an
array of `{ "day": "YYYY-MM-DD", "currency": "USD", "rate": "1.0876" }`, every value a JSON
string, and returns the number of rows inserted. It refuses the whole batch with `INVALID_BATCH`,
and writes nothing, when: the provider is null or not `ecb` (compared exactly); the batch is not
an array or holds more than 5,000 items; an item is not an object of exactly the three string
keys; a day is malformed, not a real date, after today, a Saturday or a Sunday, or more than 120
days before today ("today" is the UTC date, whatever the session time zone); a currency is not
three capitals or is the base; a rate does not match `^[0-9]{1,12}(\.[0-9]{1,12})?$` or is not
above 0; or a rate differs by more than 50 % from the latest stored rate of the same provider
and currency on an earlier day at most 10 days before it (the items of the same call stored
before count). Every item is checked before any is written, then the items are stored in day
order. It only inserts (`on conflict do nothing`): a stored `(provider, day, currency)` is never
updated or deleted by it. `platform_api.fx_rates_on(p_provider, p_day date)` returns the rows
(`day`, `base`, `currency`, `rate` as text without trailing zeros) of the latest stored day not
after `p_day`, none when nothing is stored, and refuses a null or other provider with
`UNKNOWN_PROVIDER`. `PlatformApi` has `fx_rates_put(provider, batch)` and
`fx_rates_on(provider, day)`. Rates are decimal strings from the feed through the function and
the column to the answer; they never pass through a JavaScript number.

Migration `packages/db/migrations/platform/1401_money_fx_rates_qualified_types.sql` re-creates both
functions with the same rules and two protections against the caller's own session. Every type
name in the bodies is written `pg_catalog.<type>` (declarations and casts): the caller's temporary
schema is searched first for a type name as for a table name, so a bare `date` could be a type
of the caller whose cast function would then run as the functions' owner. The decimal point of
the rate pattern is `[.]`, not `\.`, so `standard_conforming_strings = off` does not turn it into
"any character". `packages/db/test/platform/fx-rates.test.ts` proves both and refuses a body with
a bare type name or a backslash.

Migration `packages/db/migrations/platform/1402_fx_rates_search_path_pg_temp.sql` (track TSEC1,
merge of `main`) re-creates both once more with `search_path = pg_catalog, platform, pg_temp`,
as `docs/contracts/tenancy.md` §3 asks of every function that is `SECURITY DEFINER` or sets a
search path; bodies and grants are those of `1401`.

**Adapter.** `packages/server/src/adapters/fx.ts` is the only place that knows where rates come
from. `fxAdapter(env, options)` returns an object with `provider: 'ecb'` and `latest()`,
`recent()` and `history()` (days newest first, each `{ day, rates: [{ currency, rate }] }`), or
`null`. `FX_SOURCE` chooses: `ecb` (the ECB's files `eurofxref-daily.xml`,
`eurofxref-hist-90d.xml` and `eurofxref-hist.xml` under `FX_ECB_URL`, default
`https://www.ecb.europa.eu/stats/eurofxref/`), `fixture` or `off` (`null`); another value throws.
Unset or empty is `fixture` only when `APP_ENV` is `development` or `test`, and `ecb` everywhere
else, so a hosted deployment never stores made-up rates. A download takes at most 10 s (the
whole download), at most 20 MB of body, follows redirects only within the same origin and at
most five times, and refuses any answer but 200; its errors carry no body and no query.
`parseEcbXml(text)` reads a file with two regular expressions (no XML package, no entity
expansion) and throws on anything it cannot trust: a day that is not a date or appears twice, a
currency that is not a code, a rate that is not a positive decimal, an element that is not a
rate, a day with fewer than 20 currencies, a file with no day. The fixture is a fixed test set
of 30 codes with fixed rates (not a claim about the ECB's list), on the five weekdays before the
UTC day of the clock; it makes no network call and is used only when `APP_ENV` is `development`
or `test` and `FX_SOURCE` is empty, or `FX_SOURCE=fixture` is set.

**Job.** `packages/server/src/money/fx-fetch.ts` adds the cron entry `money-rates-fetch` to
`jobs` in `cron.ts`. The route calls every job once per tenant per minute; this job ignores the
tenant and returns at once, in this order, when: this process started a fetch less than five
minutes ago; the process remembers that the cursor `money.rates.fetch` held the current UTC hour
(`YYYY-MM-DDTHH`; then no database call is made for the rest of the hour); the budget has less
than 12,000 ms left; the adapter is `null` (an invalid `FX_SOURCE` is logged `fx.fetch_failed`
at most once an hour per process); or another run of the process holds the claim (a claim older
than five minutes is ignored); then one read of the cursor, whose answer is remembered. A run
that gets past sets the cursor to the current hour before any download (a failure leaves the next
hour to try again), reads `latest()` when the latest stored day is at most four days back and
`recent()` otherwise, keeps the days of the last 120 days, and calls `fx_rates_put` once per day,
oldest first, never a batch across days and never a split day. A feed rate that differs from the
stored rate of the same day is left out and logged `fx.mismatch` (`day`, `currency`, `stored`,
`feed`). A day the function refuses with `INVALID_BATCH` is logged `fx.fetch_failed` with its
day, and the later days are still stored; a day the function would refuse by its shape alone
(more than 5,000 rates, a currency or rate that is not a string) is not sent and is logged the
same way. A successful run logs `fx.fetch` (`days`, `inserted`); any other error ends the run, is
logged `fx.fetch_failed` without secrets, and the route is never failed by it.

**Loader.** `pnpm fx:load` (`tools/fx/load.ts`) is the one way to write what the function never
does: history older than 120 days and the correction of a stored day. It runs as `erp_migrator`
with the connection settings of `pnpm db:migrate`. `--history` inserts every missing day of the
full history and changes no stored row; `--replace <YYYY-MM-DD>` deletes the rows of that day and
inserts the feed's rates of that day in one transaction; with `--allow-empty` a day the feed does
not hold is deleted and nothing inserted (without it that case changes nothing and exits 1);
`--target <dev|test|split|e2e|perf|rehearsal>` names a local database set. The fixture is written
only with `--target`; without it `FX_SOURCE=fixture` (or the local default) exits 1, so made-up
rates cannot reach a database named by URL. Its download limit is 120 s. Exit codes: 0 done, 1
refused or failed, 2 usage.

**Live check.** `FX_SOURCE=ecb pnpm test:live fx` (`packages/server/test/live/fx.live.test.ts`,
run only when `ERP_LIVE=1`, which `pnpm test:live` sets) downloads the real files and checks that
they still parse (`docs/HUMAN_TODO.md`, section 9).

Tenants never read `platform.fx_rates`. Track T14E reads rates only through `fx_rates_on`, and
tenants' own rates are tenant data.

`pingDb` (`packages/db/src/platform-api.ts`) now waits for the cancel of a timed-out ping before it gives the connection back, so a late cancel cannot stop an unrelated query on the shared pool (track TFX1).

**Fleet tables (track T11D).** Migration `platform/1110_fleet_health.sql` adds three platform
tables (the staff database; no tenant data, no `tenant_id` column to protect): `platform.tenant_health`
(one row per tenant, primary key `tenant_id` with `on delete cascade`: `refreshed_at`, `state` in
`ok|watch|bad`, `reasons` jsonb, `last_active_day`, the counts of 7 and 30 days, `records`, `seats`,
`storage_bytes`, `open_job_failures`, `config_version`, `pins`; index `(state, tenant_id)`; the
restore keeps it, `RESTORE_OUTSIDE`), `platform.alerts` (`id`, `key`, `rule`, `severity`, `code`,
`subject_kind`, `subject_id`, `params`, `first_seen_at`, `last_seen_at`, `resolved_at`,
`acknowledged_at`, `acknowledged_by`, `notified_at`; the partial unique index `alerts_open_key_idx`
on `key where resolved_at is null` lets one open alert exist per key) and `platform.isolation_checks`
(`id`, `checked_at`, `ok`, `duration_ms`, `databases` jsonb; rows older than 90 days are deleted by
the daily sweep). Migration `platform/1205_fleet_staff_permissions.sql` adds the staff permissions
`fleet.read` and `alerts.manage` to the `owner` and `support` rows of `staff.roles` (idempotent,
bumps `version`). Details in the section "The fleet tick, health and alerts (track T11D)" at the end.

### The registry of tenant databases and schema `hosting` (track TS6A)

Design `docs/design/part-30.md`. `platform.databases` is the registry of tenant databases. The
names in `docs/plan/DATA_MODEL.md` differ: its `tenant_database` and `tenant_placement` are built
as `platform.databases` (extended) and `platform.tenants.database_id` (design part 30, section
11). The platform database itself is not a registry row; it is reached by
`PLATFORM_DATABASE_URL`.

Columns added by platform migration `3000_database_registry.sql` to `id`, `region` and `note`
(the columns `docs/contracts/tenancy.md` §3 refers to). Each has a default, so `main` reads
`shared`, `postgres`, `active`, accepting.

| Column | Meaning (default; allowed values) |
| --- | --- |
| `kind` | `shared` (many tenants; default), `dedicated` (one tenant), `restore` (a restored copy, never served as a tenant database) |
| `host` | `neon`, `postgres` (any other PostgreSQL host; default), `local` (stand-in) |
| `state` | `preparing`, `active` (default), `draining` (serves its tenants, takes no new one), `disabled`, `retired` (not listed by `databases_list`) |
| `accepts_new` | whether a `shared` database takes new tenants (default true); placement ignores it for `dedicated` |
| `max_tenants`, `max_bytes` | size limits (2000; 1 TiB); recorded only, placement does not read them |
| `provider_ref` | a JSON object with the host's ids, for example a Neon project id (`{}`) |
| `size_bytes`, `size_measured_at`, `touched_at` | measured size and last use (null); nothing in TS6A writes them |
| `created_at`, `updated_at` | times of the row (`pnpm db:databases set` moves `updated_at`) |

`platform.database_credentials` (`database_id`, `role`, `sealed`, `key_id`, `updated_at`; key
(`database_id`, `role`)) holds one connection URL per database and role, sealed with AES-256-GCM
(`packages/db/src/seal.ts`; text `v1.<key id>.<iv>.<ciphertext>.<tag>`, additional data
`erp-db-credential:v1:<database id>:<role>`). `erp_migrator` owns and reads it; `erp_admin`'s
default privileges are revoked and `erp_client` has none. The app roles read through two
definer functions of `platform_api`, granted to `erp_client`, `erp_admin` and, where they exist,
`erp_ops` and `erp_backup`, never `erp_dispatch`:

- `databases_list()`: every database that is not retired (id, kind, host, region, state,
  `accepts_new`, `touched_at`), no credential;
- `database_endpoint(database_id)`: the sealed value of the row whose `role` is `session_user`
  (never `current_user`) without `erp_`, or null.

Placement (platform `3002_database_placement.sql`): the trigger `platform.tenants_place`
(before insert on `platform.tenants`) sets `database_id` and `region`, with `r` the tenant's
region or else that of the named database: (1) the named database when it is `shared`, `active`,
accepting and in `r`; (2) when it is `dedicated`, `active`, in `r` and holds no tenant row; (3)
else the `shared`, `active`, accepting database of `r` with the fewest active tenants, ties by
id; (4) else `NO_DATABASE`. Signup names `main` and `main`'s region, so another shared database
gets signups only when it is in that region and `main` is not accepting. The trigger
`platform.databases_state_guard` refuses `disabled` and `retired` while a tenant row points at
the database (`DATABASE_IN_USE`); `platform.tenants_route_guard` refuses repointing a tenant at
a database that is not `active` (`DATABASE_NOT_ACTIVE`) or at an occupied dedicated one
(`DATABASE_IN_USE`).

Schema `hosting`, in every tenant database (tenant migration `3001_hosting.sql`), outside
`tenant` so that `tenant_fn.purge_tenant` leaves it:

- `hosting.settings` (`key`, `value`): the database's own id under `database_id`;
- `hosting.tenants` (`tenant_id`, `state`, `moved_to`, `changed_at`; forced row-level security):
  `active`, `read_only`, `incoming`, `moved` (with `moved_to`), `restored`;
- `hosting.enter(tenant, database_id, write)`: sets `app.tenant_id`, then refuses
  `DATABASE_MISMATCH` (before any row is read) when the own id is known and differs; a write
  takes the shared advisory lock `erp:hosting:<tenant>`; then the tenant's row: none, a write
  inserts `active` once the own id is known; `read_only` refuses writes (`TENANT_MOVING`);
  `incoming` and `restored` refuse (`TENANT_NOT_HOSTED`); `moved` refuses (`TENANT_MOVED`, detail
  `moved_to`);
- `hosting.set_state(tenant, state, moved_to)`: sets the row, or deletes it for a null state;
  no grant, owner only.

The app roles hold `USAGE` on `hosting` and `EXECUTE` on `enter`, nothing else. `pnpm
db:migrate` writes the own id after the tenant migrations of each database, under the id it
knows the URL by, and stops with `DatabaseIdentityError` when a different id is stored or two
ids name one host, port and database name.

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

Since track T01A (T01AS18, design part 1 section 2.8) workspaces live under their own domain,
`TENANT_DOMAIN` (`tenantDomain()` in `packages/server/src/domain.ts`; unset or blank it equals
`APP_DOMAIN`; compared without its port). A workspace is exactly one label directly under
`TENANT_DOMAIN` that is not reserved (`platform.reserved_subdomains`, §3); `TENANT_DOMAIN` itself
never resolves; when the two domains differ, nothing at or under `APP_DOMAIN` resolves to a
tenant (`app.` and `admin.` stay there); the preview tenant becomes
`<previewTenant>.<TENANT_DOMAIN>`; custom domains resolve as before. Provisioning, signup, the
staff `tenants.create` and support sign-in build workspace hosts as
`<subdomain>.<tenantDomain()>`, and `domains.request` refuses names at or under either domain
(`RESERVED_HOSTNAME`). With `APP_ENV=production`, `TENANT_DOMAIN` must be set, differ from
`APP_DOMAIN`, and neither may lie under the other (`domainSettingsProblem()`); `APP_DOMAIN` must
be set as well and both must be hostnames (a value with a scheme, a path or an empty label
matches no hostname and would switch the rule above off); the host's production deployment
(`VERCEL_ENV=production`) counts as production here whatever `APP_ENV` says; otherwise both
`createApp` and `createAdminApp` answer every route with `503 { ok: false, reason:
'tenant-domain-invalid' }`, health included. The client API refuses the same way with
`hosting-cname-missing` while `HOSTING_API_TOKEN` is set without `HOSTING_CNAME_TARGET` in
production (`settingsRefusal()`, §5). Locally and in the browser suite `TENANT_DOMAIN` is
`ws.localhost:<port>` (workspaces on `<name>.ws.localhost`). The online step
`0100_launch_tenant_domain_hosts` gives every active tenant its `<subdomain>.<TENANT_DOMAIN>` row.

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
   `config.publish` sees the whole draft drawn, anyone else the published configuration with the
   draft's pages and navigation items (`previewDoc`); `schema`, `policy` and `store` are those of
   the published version in every preview, and read-only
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

The read-only stage (track T01A, T01AS05, design part 1 section 2.5) replaces the lock check of
item 6: the tenant state is `tenant_runtime` plus `billing_stage` (§12), read together under the
same 30-second cache (`middleware/tenant-state.ts`), and `rpc.ts` makes one decision,
`stageRefusal(meta, stage)`. Every procedure's `meta` names an `effect`: `read`, `change` or
`spend` (`EFFECTS` in `packages/api-contract`; every procedure of the contract sets it, and
`packages/server/test/billing-stage/matrix.test.ts` requires it). A `lockExempt` procedure always passes; in stage `shut` every other one answers
`402 TENANT_LOCKED`; in stage `restricted` every one whose effect is not `read` answers
`402 TENANT_READ_ONLY`, and a procedure without an `effect` counts as `change`, so it is refused.
`runtime.locked` is no longer read for enforcement. In `restricted`, `config.resolved` returns a
read-only view (no create, update or delete, every field read-only) and the client shows a banner
naming the payer; accepting an invitation into a `restricted` or `shut` workspace answers `402`.

`POST /api/v1/*` (track T09A) is the request path of the public API: after items 1 to 3, the front door and
the usage stage it takes its own stage (`api-keys/stage.ts`) in place of items 4 to 8; no cookie is read there
(tenancy.md §6.8, and the section "API keys and the public API (track T09A)").

Other routes of the client API are route modules listed in `packages/server/src/routes/index.ts`
(`RouteModule`, stage `open`: mounted after item 2, before the host; stage `host`: after items 3
and 9, without a session): `GET /api/health` and `GET` or `POST /api/internal/cron` (open; needs
`CRON_SECRET`; runs the outbox processor and the daily usage sweep of seats and record counts
over `sweep_tenants`), `GET /api/files/:id` (host; logos of the host's tenant, also before
login) and `GET /api/handoff/redeem` (host). `apps/client/server/index.ts` adds one host-stage
module, `GET /api/branding/colors` (the colours of the host's tenant for the sign-in page,
because `branding.get` carries none). Anything else under `/api` is `404`. Static files and the
start page are served by the host; `index.html` is never cached.
(Part 5, step T05S06, added the host-stage route `GET /api/signin/options`
(`packages/server/src/routes/signin.ts`, no session): the methods the host's sign-in page offers,
its second factor and "Stay signed in", whether an authenticator is deployed, the platform address,
the workspace of the host (on the platform address the one `?workspace=<host>` names, with its
accepted methods) and whether the browser has no, an enrolment-only or a full session there.)
(Part 4 added the host-stage route `GET /api/manifest.webmanifest`, the file kind `app_icon`
and the cache of resolved configurations: section "Part 4 (track T04): one app per role".)
(Track T19W added the option `workspace` of `createApp`: section "Staff workspace host (track T19W)".)

The outbox job (`outboxJob` in `packages/server/src/cron.ts`, repair of T01AS15) takes batches
of 50 (`OUTBOX_BATCH`) per workspace, batch after batch, while a batch comes back full and the
call's budget lasts. Since track T02A merged it is no longer in `jobs`: the job queue delivers
events (§20), and running both would deliver twice; it is kept for its tests. The cron route runs
`domainRecheckJob` (custom domains, §5) among its jobs.

### Which database, and the hosting check (track TS6A)

`databaseIdOf` reads `platform.tenants.database_id` through `tenant_runtime` (cached 60 s). The
URL of that database for the role is the environment's (`TENANT_DATABASE_URL`,
`TENANT_DATABASE_URL_<ID>` and the role-prefixed forms) and otherwise the role's sealed
credential; else `UnknownDatabaseError`. `dispatch` reads the environment only.

`packages/db/src/registry.ts`: `listDatabases` (the list, cached 60 s) and `tenantDatabaseIds`
(every id of the environment plus each registry database, shared or dedicated and active or
draining by default, that has a credential of the role; the others are named in one
`db.registry_skipped` line) are exported from `@erp/db`; `databaseUrl` is internal. An opened
credential is cached 5 minutes, keyed also by a digest of `DATABASE_SECRET_KEYS` (never the
text), so it is never answered under another key ring.

`packages/db/src/tenant-db.ts`: `openTenantPool(databaseId, role, env?)` (internal) opens the
pool, proving a sealed URL with `select 1`; on a refused password (SQLSTATE `28P01`) the pool
and the credential are dropped and the credential is read once more. `tenantPool` stays
synchronous and answers from the environment or the warm credential cache. At most
`TENANT_POOL_MAX` pools (default 50) are open; the least recently used one is ended with 5 s for
its running queries. A pool has 10 connections for `shared`, 3 for `dedicated`, 2 for `restore`.

Every transaction of `client` and `admin` calls `hosting.enter(tenant, routed database id,
write)` without an extra round trip; the migrator skips it. A read calls it in its first
statement, `select set_config('app.tenant_id', $1, true), hosting.enter($1::uuid, $2, false)`.
A write sets the tenant and its limits first and calls it in the second statement, `select
hosting.enter($1::uuid, $2, true), pg_advisory_xact_lock_shared(...)`, so the wait for the lock
of a move is under the statement timeout. The refusals are `TenantMovedError`,
`TenantNotHostedError`, `TenantMovingError` and `DatabaseMismatchError`. On the first two the
cached database id is dropped, read again, and the whole transaction runs once more if the id
changed, never a third time; the caller's function never runs on a refused attempt. On
`DatabaseMismatchError` the cached credential of the routed id is dropped, and the transaction
is not retried.

`purgeTenantData(tenantId, env?)`, the change feed's reads of one whole database and its
`feed.expire()`, and the statements of the dated parts go through `openTenantPool` and
`tenantStatement`; they set no tenant and make no `hosting.enter` call. `probeIsolation` without a list probes `tenantDatabaseIds` of its role.

In the client, staff and portal APIs the first three refusals answer `TENANT_MOVING` (503, data
`{ retryAfterSeconds: 30 }`, header `Retry-After: 30`; not reported).
`DatabaseMismatchError` is the internal error, is reported and writes one line
`db.mismatch {"routed":"<id>","own":"<id>"}` (database ids only). `records.exportCsv` is a read
that writes one audit row, so it answers `TENANT_MOVING` in a read-only window.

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

Custom domains (R61, S097; safety rules of track T01A, design part 1 section 2.7, decision 015):
a pending request holds its name against every other tenant until it is verified or expires 7
days after `requested_at`; every connected domain is checked about every 60 minutes; the first
failed check sets `failing_since` and warns the tenant's admins; a domain failing for 48 hours is
deactivated: `domain_deactivate` deletes the row and ends every session of that tenant created on
that host (`auth.session.host`, §11), so a cookie of the name stays refused if it is connected
again, while the workspace's own address always works. The clock rules are `domainAction` in
`packages/server/src/domain-rules.ts`; the job is `domainRecheckJob`
(`packages/server/src/custom-domains.ts`) in the every-minute cron route: it works from
`domain_due`, at most 5 domains per tenant per call, writes the audit row and event first
(`domain.expire`, `domain.warn`, `domain.deactivate`), then removes the name at the hosting and
calls `domain_deactivate`; one failing domain does not stop the others. An adapter error records
nothing. The domains page shows a pending domain's expiry and a failing domain's start and
disconnect time (`failingSince`, `expiresAt` in `domainSchema`). `HOSTING_CNAME_TARGET`, when set,
is the DNS record shown to tenants, never the provider's recommendation; in production it is
required once `HOSTING_API_TOKEN` is set (`hosting-cname-missing`, §4); outside production the
default is `cname.vercel-dns.com`.

Outbox handlers (`outboxHandlers` in `packages/server/src/cron.ts`, added by track T01A):
`staff_access.started` (`staffAccessStarted`, `packages/server/src/staff-access.ts`) and
`domains.expired`, `domains.failing`, `domains.deactivated` (`packages/server/src/domain-events.ts`).
Each emails the tenant's admins from `tenantAdmins(tenantId)` (members holding the grant
`manageMembers`, or the billing user when there is none); every admin is tried, and a failed send
throws afterwards so the outbox retries the event (an admin may get a second copy). Each entry runs on the
job queue as the job `on.<key>` (§20), with its isolation case in
`packages/server/test/isolation-jobs/` (`staff-access.ts`, `domains.ts`). Each message is
platform mail (`platform: true`, track T09C: the platform's own notice, from `EMAIL_FROM`, never
from the tenant's sender) sent with the event's tenant (`EmailMessage.tenantId`), so it counts as
that tenant's `emails_sent` (§12).

The actions `email.send`, `email.status` and `email.prune` and the event `email.status` belong to tenant email (section "Email from the tenant's domain (track T09C)" at the end): the tenant path writes `email.send` with event `email.status`, the delivery events route `email.status`, and the job `email-daily` `email.prune`, each through `commitChange`.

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
  Since track T01B that bullet no longer holds: see "Record index" below.

### Record index (track T01B)

A shared index of field values lets `list` find the page of a large type without scanning all of
its records. It is a derived copy of record data, keyed by tenant, type and record id: a reader
takes only ids from it and gets the rows, the filter, the read conditions and the sort from
`tenant.records`.

- Tables (migration `0111_launch_record_index.sql`, both protected with `tenant_fn.protect`).
  `tenant.record_index` has one row per record and indexed field with a value: `tenant_id`,
  `type_id`, `record_id`, `field_id` (the primary key, in that order) and the value columns
  `v_num` (numeric), `v_date`, `v_time` (timestamptz), `v_text` (text, collation "C") and `v_id`
  (uuid); one of them is set. Five partial indexes, one per value column, on
  `(tenant_id, type_id, field_id, <column>, record_id) where <column> is not null`.
  `tenant.record_index_fields` is the state row of a field the index keeps: `tenant_id`,
  `type_id`, `field_id` (primary key), `ready` (default false), `fill_after` (the cursor of the
  fill), `created_at`, `ready_at`. Grants: both app roles may read and write both tables
  (`packages/db/test/client-role.extras.json`); the staff role (`erp_admin`) may only read them.
  Neither table is in the tenant export or its manifest (`DERIVED_TABLES` in
  `packages/server-admin/src/procedures/export.ts`); the deletion of a tenant removes them with
  every other tenant row.
- Field types and columns: number `v_num`; date `v_date`; date-time `v_time`; choice `v_text`
  (the option id); relation (`reference`) and user `v_id`. For every other type the `indexed`
  flag has no effect (`INDEX_FIELD_TYPES`, `indexColumnOf` in
  `packages/records/src/store/index-entries.ts`).
- Write path. Create, update, remove, restore and CSV import call `maintainIndex`
  (`index-entries.ts`) in the write's own transaction, after the row is written. For every
  supported field of the type that is flagged `indexed` or has a state row it keeps one entry when
  the field has a value and none when it has no value or the record is soft-deleted; a flagged
  field without a state row gets one (`ready` false). The value comes from `indexValueSql`, the
  expression that filters and sorting read, so the fill, the agreement test and the perf seed
  agree with it. A type without a supported field costs no query; otherwise at most two statements.
- Fill. `ensureRecordIndexFields` (pass 1) gives every flagged, supported field of the view a
  state row; `fillRecordIndex` (pass 2, `packages/records/src/index-fill.ts`) fills one not-ready
  field at a time, no sooner than 60 seconds after its state row was created (so every write that
  began before the row has finished; later writes keep the entries themselves), in pages of
  1,000 live records locked `FOR SHARE`, one `commitChange` per page that saves `fill_after`, and
  sets `ready` when no record is left. A not-ready state row whose field is gone or of an
  unsupported type cannot be filled and is deleted. A stopped fill continues at `fill_after`.
- Who fills. The scheduled job `record-index-fill` (`packages/server/src/record-index-fill.ts`)
  runs pass 1 once a UTC day per tenant (so a field flagged on a type nobody writes is picked up
  without a release) and, when a not-ready state row exists, a fill capped per call at 5 seconds
  and at most a third of the route's remaining budget. The online step
  `0101_launch_record_index_fill` (`packages/db/online`, work in `tools/records/index-fill.ts`)
  does both passes for every tenant with no cap, for the first release, and can be stopped and
  run again.
- Who fills, since T02BS13 (replaces the scheduled job of the line above, whose file is gone). The
  job `records.index.fill` (`packages/server/src/jobs/records-index-fill.ts`, queue `bulk`,
  feature `core`) is started by the event `config.published` and by the schedule
  `records.index.fill` every 3,600 seconds. A run loads the published schema, runs pass 1 and
  fills for 5 seconds (always at least one page); it returns `again` after 60 seconds while the
  60-second rule holds every open field, `again` at once while fields remain, and nothing when
  every flagged field is ready. The cron route no longer fills.
- Reads. `planList` (`packages/records/src/store/index-plan.ts`) chooses the plan of one `list`
  call from the filter, the sort, the cursor and the set of ready fields; only a field that is
  flagged in the current configuration and has a ready state row counts. `lookup`: the first
  top-level `and` part (or the root) is `eq`, or `in` with literal values, on such a field and
  the index holds at most 20,000 entries for those values; they are the candidates. `walk`: the
  first sort key is such a number, date or date-time field; the candidates are the whole groups of
  equal values from the cursor up to the 2,000th entry, then up to the 20,000th; more than four
  times that many candidates, fewer than a page, or a cursor with an empty first sort value fall
  back to `scan`. `scan` is the plan of `list` without the index. Each attempt is one SQL
  statement (the boundary, the candidates and the rows share one snapshot); the lookup is tried
  first, then the walk, then the scan. `list` reads the state rows only when a flagged field of a
  kept type could be used. Entries only supply candidate ids, so a plan never changes a result.
- `RECORD_INDEX=off` forces the scan on the process that reads it; the writes still keep the
  entries.

### Unit fields (track T12C)

Pinned by `docs/contracts/records.md` §2.1, §2.2, §6.8 and §6.9.

- The field type `orgUnit` (`FIELD_TYPE_KEYS` and `FIELD_TYPES` in `packages/records/src/contract.ts`)
  holds the id of an org unit (track T12B) of the record's own tenant. It is stored as a UUID in the
  record's JSON, its class is `id` (operators `eq`, `ne`, `in`, as for `user`), and it is an index
  type: its entries use the column `v_id` of `tenant.record_index` (see "Record index" above).
  A record points at a unit through a field, not through a system column; there is no migration.
- The field option `orgUnitDefault: 'creator'` (only on an `orgUnit` field) makes `create` fill an
  empty value with the creator's primary unit. The unit is used only while it is a live unit of the
  write's tenant; for no unit, an archived or foreign one, or a write without a user, the field
  stays empty and nothing is refused.
- `checkOrgUnitValues` and `fillDefaultOrgUnit` (`packages/records/src/store/org-units.ts`) are
  called by the write path in `packages/records/src/store/write.ts`. `fillDefaultOrgUnit` runs on
  `create`, before the values are validated. `checkOrgUnitValues` runs in the `validate` stage of
  `create` and `update`, in the write's own transaction: a value that is new or differs from the
  stored one must name a unit of the tenant (`unknown_org_unit`) that is not archived
  (`archived_org_unit`); a value that stays as stored, and a cleared one, is not checked again,
  so a record keeps a unit archived after it was set. A save without an `orgUnit` value sends no
  statement. `@erp/records` reads `tenant.org_units` itself and does not import `@erp/permissions`.
- The store option `actorOrgUnitId` (`RecordStoreDeps` in `packages/records/src/contract.ts`) is the
  creator's primary unit as the caller loaded it, `null` for none. `withAccess`
  (`packages/server/src/context.ts`) sets it from the member's attributes when it read them (section 7,
  "Scopes and link rules (track T12C)"); when the option is absent and a field needs it, the store reads
  `tenant.user_org_units` in the write's transaction.
- Formulas read an `orgUnit` field as the formula type `user` (an id). The input and display widgets
  for the field are not built yet (`autobuild/UI_DEFERRED.md`).

## 6a. Formulas (track T07B)

The language is described in `docs/FORMULAS.md`; the design is `docs/design/part-07.md`.

- `packages/formula` has seven entries: `.` (types, constants, limits), `./parse` (the only
  entry that loads Chevrotain), `./check`, `./eval`, `./print`, `./expr` (`toExpr`,
  `whereToExpr`) and `./functions` (the registry). A test (`imports.test.ts`) fixes the entries
  and fails when an entry other than `/parse` reaches Chevrotain, so the browser bundle of
  `./eval` stays small (KF3).
- Numbers are decimals from `big.js` (MIT), division has 20 places, and a result of 10^30 or
  more is `bad_number`. `@erp/formula/eval` re-exports the value helpers (`dec`, `toText`,
  `dateDiff` and their kin) that `@erp/records/formula` needs; this adds to design 4.3.
- Text is parsed once, by `/parse`, into a node tree; `/check` turns it into a plan. A plan is
  JSON data (`version: 1`) that `evaluatePlan` walks. A plan is never turned into code: no
  `eval`, `new Function` or generated function, and `evaluatePlan` throws a `TypeError` for an
  edited plan (unknown node, operator or function) before it evaluates anything. Only the
  formula text is stored; plans are derived from it and rebuilt when needed.
- Limits (`FORMULA_LIMITS`): text 4,000 characters, 500 nodes, depth 32, relation depth 2,
  10,000 evaluation steps, lists of 200 elements, texts of 10,000 characters, a deadline of
  50 ms on the server and 20 ms in the browser checked every 256 steps.
- `toExpr(plan)` turns a boolean plan in the filterable subset into the version 1 condition
  format of §6 (`{ v: 1, root }`); there is no version 2. `compileExpr` and `evaluate` of
  `@erp/records/expr` run the result, so a formula used as a filter reaches SQL only through
  `fieldSql`.
- `@erp/records/formula` (browser safe): `formulaEnv(schema, typeId, options)` (the type
  environment: names, reverse names, option labels, `filterOps`), `toFValue`, `fromFValue`,
  `currencyDigits` and `rowContext` (the evaluation context of one record).
- `@erp/records/formula/server`: `planFormula(text, env, purpose, { vars, expect })` with the
  six purposes `computed`, `default`, `showWhen`, `rule`, `condition` and `value`, and the
  option `moneyRound` (a stored money field is checked for rounding at save only with it);
  `loadNeeds` reads what a plan needs through the record store; `evalOnRecords` evaluates under
  the caller's store, so permissions and hidden fields apply. Store-call rule: the only reads
  are `get`, `list` and `totals` of the caller's store (MIN and MAX rollups read through `list`,
  up to 2,000 records). A restricted rollup answers empty and the result is marked `partial`.
- Correction (review of T07BS18) to the bullet above: the signature is
  `planFormula(schema, typeId, text, purpose, { vars, hidden, optionLabels, expect })`; it
  builds the environment with `formulaEnv` itself. `moneyRound` is not a caller's option: the
  purpose fixes it (`PURPOSE_RULES`), and only `computed` and `default` check a stored money
  result for rounding. `loadNeeds` takes `{ schema, policy?, scope? }`; `evalOnRecords` takes
  `{ schema, policy? }` and uses the context's `today` as the rollup filters' scope.
- `EvalContext.clock` is an optional function returning milliseconds; the evaluation meter (`limits.ts`) reads time through it for the deadline check and reads `performance.now()` when it is absent or not a function, so production keeps the real clock; the corpus runs pass a frozen clock so a busy machine cannot turn a 10,000-step example into `limit_time` (track TFX2).

## 6b. Money library (track T14P)

The design is `docs/design/part-14.md` (D2: a package of its own with no workspace dependency;
D6: digits are a table in code; D8: which rate applies; D10: exact arithmetic; section 4.1: the
names). The package is not used by the app yet.

- `packages/money` (`@erp/money`) has `"sideEffects": false`, one entry (`exports` has only `"."`,
  file `src/index.ts`) and no dependency. A test (`imports.test.ts`) proves that `src` imports
  only relative files. Every number is a JS number in whole minor units; rates are decimal
  strings; all rate and conversion arithmetic is in `BigInt`.
- `currencies.ts`: `CURRENCY_CODES` (ISO 4217 list one, edition 2026-09-17, sorted, unique, 176
  codes; `XTS` and `XXX` left out), `isCurrency(code)`, `currencyDigits(code)` (a map of the 42
  codes whose digits are not 2; 2 for any other code, also an unknown one). The digits equal Node
  22's `Intl` for every code; `currencies.test.ts` compares them and its exception list is empty.
- `rates.ts`: `Rate` (a string), `RATE_DIGITS` (12), `isRate(text)` (true only for a string of
  1 to 12 digits, optionally a point and 1 to 12 digits, above zero; no sign, exponent or empty
  text), `normalizeRate(text)` (no leading or trailing zeros; `RangeError` when `isRate` refuses),
  `invertRate(rate)` and `crossRate(basePerFrom, basePerTo)` (rounded half away from zero to 12
  digits; `RangeError` when the result is 0 or has 13 integer digits), `roundHalfAway(n, d)`
  (BigInt division rounded half away from zero; `RangeError` for `d = 0n`; defined here and
  re-exported by `convert.ts`).
- `convert.ts`: `convertAmount(amount, from, to, rate)` converts exactly in `BigInt`, scaling by
  the digits of both currencies, rounded half away from zero; it returns 0, never -0; it throws
  `RangeError` when `isRate` refuses the rate, when `amount` is not a safe integer and when the
  result is not one.
- `pick.ts`: `RateCandidate`, `pickRate(candidates, day)` (latest day not after the asked day; on
  one day manual before `ecb`, then direct before reversed; array order breaks a full tie; `null`
  without a candidate), `isStale(rateDay, askedDay)` (more than 7 days; `RangeError` for a text
  that is not a real `YYYY-MM-DD` day).
- `totals.ts`: `MoneyEntry`, `convertEntries(fn, entries, target, rateOf)` for `sum` and `avg`:
  the target entry first, then the entries without a rate unchanged in code order; `used` and
  `missing` by code; an entry already in the target needs no rate and `rateOf` is asked at most
  once per other currency; no converted entry when no entry is in the target and none has a
  rate; `avg` is the converted sums over the summed counts, rounded half away from zero (0 when
  the counts add to 0), and throws `TypeError` for an entry that enters it without a safe-integer
  `count` and `sum`; `RangeError` when a total is not a safe integer.
- `fiscal.ts`: `fiscalYearOf(startMonth, day)` (`RangeError` for a start month outside 1 to 12 or
  a day that is not a real `YYYY-MM-DD`), `localDay(instant, timeZone)` (the calendar day in that
  zone, `YYYY-MM-DD`), `isTimeZone(name)` (an IANA name that `Intl` accepts; offsets and
  non-strings answer false).
- Tests: `convert.test.ts` (the `browser` project, happy-dom) and `convert.node.test.ts`
  (`// @vitest-environment node`) run the same fixed table of 195 rows (`convert-cases.ts`) in
  both environments (KM1); `table.test.ts` checks every expected value of that table against the
  reference without importing the code; `generated.test.ts` runs 2,000 generated cases (seed 140202) against
  the slow decimal-string reference in `reference.ts`; `rates`, `pick`, `totals`, `fiscal`,
  `currencies` and `imports` have their own test files.

## 6c. Tax library (track T15T)

The design is `docs/design/part-15.md` (D11: rules are code, rates are tenant data; D14: exact
arithmetic and EN 16931 rounding; section 4.1: the names). The package is not used by the app yet.
`packages/tax` (`@erp/tax`) is pure and browser-safe (no clock, no I/O, no Node module), has
`"sideEffects": false`, one entry (`exports` has only `"."`, file `src/index.ts`) and no
dependency. All money is whole minor units of one currency; all arithmetic is in `BigInt`; VAT is
computed per category and rate on the sum of the lines' nets (EN 16931 rule BR-CO-17). `src/index.ts`
exports by name, never `export *`, seventeen values and ten types: the values are `EU_COUNTRIES`,
`EXEMPTION_CODES`, `STARTER_CHECKED_ON`, `TAX_CATEGORIES`, `TaxCalcError`, `calculateDocument`,
`categoryNeedsExemption`, `countryOfVatPrefix`, `determineTax`, `isEuCountry`, `lineNet`,
`normalizeVatNumber`, `starterCodes`, `swedishOrgNumberOk`, `toDecimalString`, `vatNumberShapeOk` and
`vatPrefixOf`; the types are `TaxCategory`, `RateClass`, `LanguageMap`, `VatNumberResult`,
`StarterCode`, `TaxCodeInfo`, `DetermineInput`, `DetermineResult`, `CalcLine` and `Calculation`.

Track T15J adds three values and six types to that list: the values are `determineSaleTax`,
`nexusPeriod` and `nexusStatus`; the types are `SaleTaxInput`, `SaleTaxResult`, `NexusRuleInput`,
`NexusPeriodKind`, `NexusRange` and `NexusTotal`. That makes twenty values in all while `starter.ts`
exists (T15K removes it). `determine.ts` and `calculate.ts` are unchanged. The callers will be T15I
(invoices), T15U (the US pack and its provider) and T15N (the nexus reading); none of them is built
yet, so the app does not use the new code.

- `types.ts`: `TaxCategory` (`S Z E AE K G O L M`), `RateClass` (`standard`, `reduced`, `reduced2`,
  `super_reduced`, `parking`, `zero`, `none`) and `LanguageMap` (language tag to text, `en` always
  present); types only.
- `countries.ts`: `EU_COUNTRIES` (the 27 member states, ISO codes, sorted, frozen; Greece is `GR`),
  `isEuCountry(code)` (true only for an upper-case member state; `XI` is false), `vatPrefixOf(country)`
  (`GR` gives `EL`, `XI` gives `XI`, else the code for a member state, else `null`) and
  `countryOfVatPrefix(prefix)` (`EL` gives `GR`, `XI` gives `XI`; `GR` and unknown prefixes `null`).
- `vat-number.ts`: `vatNumberShapeOk(country, number)` (one regular expression per member state and
  `XI`, for the number without its prefix; false for anything else), `normalizeVatNumber(text,
  country?)` (white space, dots and hyphens removed, ASCII upper case, prefix split off, shape
  checked; a `GR` prefix in the text is read as Greece, whose `country` is `GR` and whose `full`
  starts `EL`; a given country wins over leading letters; answers `{ ok: true, country, number,
  full }` or `{ ok: false, code }` with `invalid_format` or
  `unknown_country`; a given lower-case, `EL` or `null` country is `unknown_country`) and
  `swedishOrgNumberOk(text)` (ten digits, spaces and one hyphen allowed, Luhn check digit).
  `VatNumberResult` is the answer type. The helper `asciiUpper` stays inside the file.
- `categories.ts`: `TAX_CATEGORIES` (nine, in the order `S Z E AE K G O L M`), `EXEMPTION_CODES` (61
  `VATEX-EU-...` identifiers of the EN 16931 list, written from memory, no text copied) and
  `categoryNeedsExemption(category)` (true for `E AE K G O`).
- `starter.ts`: `StarterCode` (`code`, `name: LanguageMap`, `category`, `rateClass`, optional
  `exemptionCode` and `exemptionText`, `rates: { validFrom, rate }[]`), `STARTER_CHECKED_ON` (the day
  the rates were read) and `starterCodes(country)` (a new array of new objects on every call; `[]`
  for anything but a member state). Sweden has `S25`, `S12`, `S6`, `Z`, `E`, `AE`, `K`, `G`, `O` with
  Swedish and English names and legal texts; every other state has its standard rate (`S<rate>`, a
  point written `_`, so `S25_5`) and `AE`, `K`, `G`, `O`, with English names only. A rate unchanged
  since before 2000 starts on `2000-01-01`. Sources (`Sources:` of the T15TS09 report): Sweden's
  rates were read on skatteverket.se on 2026-12-08; every other state's rate and start day, the
  VAT-number shapes and the exemption identifiers are written from memory (the VIES page, the
  Commission's rates page and the CEF list could not be read), so `docs/HUMAN_TODO.md` items 9.16
  to 9.18 ask for a comparison. For T15K: starter code names repeat across states (`S21`, `AE`,
  `K`, `G`, `O`) while codes are unique per tenant, so installing a second state's set qualifies a
  taken code with the country (for example `DE_S19`).
- `determine.ts`: `TaxCodeInfo`, `DetermineInput`, `DetermineResult` (design 4.1) and
  `determineTax(input)`, the rules of D11 in order: a chosen non-`S` code is kept (`AE` and `K`
  need a buyer number that `vatValid` says is valid: `buyer_vat_required`, `vat_number_unchecked`,
  `vat_number_invalid`); a missing or same buyer country is domestic; two different member states
  with a buyer number (refused as `vat_number_invalid` when it carries the seller's own prefix or
  `vatValid` is `false`, `vat_number_unchecked` unless it is `true`) give `K` (goods) or `AE`
  (services) from `find` on the seller's country, else `no_code_for_category`; without a number the seller's code, or with an `oss` registration the
  buyer country's code of the same rate class (`no_code_for_country`); a buyer outside the EU gets
  `G` (goods), `O` (services with any VAT number text) or the seller's code. Northern Ireland (`XI`)
  is EU for goods only; only `vatValid === true` counts as valid; a malformed country throws
  `RangeError`, a missing part of the input `TypeError`; the input is never changed.
- `calculate.ts`: `CalcLine`, `Calculation`, `TaxCalcError` (`code` `too_precise`, `out_of_range` or
  `empty`, and `line`, the index or `null`), `toDecimalString(n, maxDigits)` (plain decimal text of a
  finite number, `null` when it has more digits than `maxDigits` or `maxDigits` is not a whole
  number of zero or more), `lineNet(line)` (quantity x unit price x (100 - discount) / 100 rounded
  half away from zero; at most six decimals in a quantity, four in a discount and a rate) and
  `calculateDocument(lines)` (line nets, breakdown ordered by category in code-unit order then
  rate as a number, `netTotal`, `taxTotal`, `total`; rates are normalized, so `'25'` and `'25.00'`
  are one row; never `-0`). The type `TaxCalcErrorCode` stays out of `index.ts`.
- `sale.ts` (track T15J): `SaleTaxInput`, `SaleTaxResult` and `determineSaleTax(input)`, which first
  runs `checkSaleInput` (contract 2.1: `TypeError` for a missing part, `RangeError` for a malformed
  value; the US address fields are read only for a US location, that is regime `us_sales_tax` and
  buyer country `US` or `null`; a region is `^[A-Z]{2}$`, a postal code 1 to 10 characters and not
  blank, a blank tax class is refused, `regionHasSalesTax` must be given for a US region, the
  registrations follow the check of `1501_tax_registrations.sql` and a hole in them is a
  `TypeError`). Regime `eu_vat` goes through `determineTax` unchanged (the seller's registrations
  without `us_sales_tax`, the buyer's country and number, `item.supply`) and its answer becomes
  `engine: 'pack'`; the tax class, region, postal code and flag change nothing there. Regime
  `us_sales_tax` decides in this order: a seller outside the US is `regime_not_supported`; a buyer
  country `null` counts as `US`; a buyer abroad is `us_export` (engine `none`), except a digital class
  sold to an EU consumer (no number, or `vatValid: false`), which is `regime_not_supported`; a US
  buyer without a region is `buyer_region_required`; a state whose pack says no sales tax is
  `us_no_sales_tax`; a state without a `us_sales_tax` registration is `us_not_registered`; otherwise
  `engine: 'provider'` with the jurisdiction and `us_destination`, so the tax provider (T15U) computes
  the tax. Every `none` answer carries `US_NT`, the pack's "no tax collected" code, read through
  `find('US', { category: 'O' })` (`null` when absent). `US_DIGITAL_TAX_CLASSES` is
  `electronically_supplied_services`, `software_as_a_service` and `digital_goods`, the ids the US pack
  must use. `DetermineReason` and `DetermineIssue` are derived from `DetermineResult` so
  `determine.ts` stays unchanged; `checkSaleInput` and `US_DIGITAL_TAX_CLASSES` are exported from the
  file for tests only. The caller passes the registrations valid on the tax day and sets the supply
  from the pack's tax class.
- `nexus.ts` (track T15J): `NexusRuleInput`, `NexusPeriodKind`, `NexusRange`, `NexusTotal`,
  `nexusPeriod(rule, day)` and `nexusStatus(rule, totals)`. A pack's nexus rule is assignable to
  `NexusRuleInput`. `nexusPeriod` answers the ranges to add up for one of four periods:
  `current_or_previous_calendar_year` (the current range first), `previous_calendar_year`,
  `rolling_12_months` (from the day after the same day a year earlier, 29 February read as 28
  February) and `previous_four_quarters`. `nexusStatus` checks every total first, then answers
  `{ reached, range }` for the first total in the given order that reaches the thresholds (`or` or
  `and`; a rule with both thresholds `null` is never reached; negative sales are allowed). The
  calendar is written by hand, days of 1900 to 9999, with no `Date`.
- Tests (KT1): `calc.test.ts` (the `browser` project, happy-dom) and `calc.node.test.ts`
  (`// @vitest-environment node`) run the same 210 fixed cases of `calc-cases.ts` in both
  environments; `calc-table.test.ts` checks the table against the reference without importing the
  code; `calc-generated.test.ts` runs 5,000 generated documents (seed 150401) against the slow
  decimal-string reference `calc-reference.ts`; `determine.test.ts` runs the rule table
  `determine-cases.ts` (94 cases); `vat-number`, `countries`, `categories`, `starter`, `edge` and
  `imports` have their own test files.

## 6d. E-invoice library (track T15X)

The design is `docs/design/part-15.md` (D17: the UBL is made after posting; D18: the platform builds
the UBL itself, so any access point can carry it; section 4.2: the names). The package is not used
by the app yet. `packages/einvoice` (`@erp/einvoice`) writes Peppol BIS Billing 3.0 UBL itself and
checks an invoice against a written subset of the rules. It is pure (no clock, no random number, no
I/O, no Node module), has `"sideEffects": false`, one entry (`exports` has only `"."`, file
`src/index.ts`), no dependency and no XML library. Amounts are whole minor units; they are printed
with exactly `digits` decimals (the currency's minor digits, which arrive with the document).
`src/index.ts` exports by name, never `export *`, nine values and nine types: the values are
`EINVOICE_FORMATS`, `RULE_IDS`, `checkInvoice`, `escapeXml`, `ocrOk`, `parseParticipantId`,
`participantOf`, `swedishOcr` and `toUbl`; the types are `EInvoice`, `Line`, `Party`, `PaymentMeans`,
`TaxCategory`, `TaxRow`, `Totals`, `ParticipantId` and `RuleIssue`. (Design 4.2 and the spec's first
step count eight values; the ninth is `EINVOICE_FORMATS`, added in T15XS10.)

- `model.ts`: types only: `EInvoice`, `Party`, `Line`, `TaxRow`, `PaymentMeans`, `TaxCategory`
  (`S Z E AE K G O L M`, repeating the list of `@erp/tax`) and `Totals` (BT-106, BT-109, BT-110,
  BT-112, BT-115: `lineNet`, `taxExclusive`, `tax`, `taxInclusive`, `payable`). It adds to design 4.2
  `deliveryCountry` (BT-80, for BR-IC-12), `taxDigits` (the minor digits of the tax currency) and
  `taxRegistrationId` on `Party` (BT-32, 'Godkänd för F-skatt'). `null`, `''` or white space only
  means absent.
- `xml.ts`: `escapeXml(text)` (escapes `& < > " '` and tab, line feed and carriage return as numeric references; throws a `RangeError` naming the code point for a
  character XML 1.0 forbids; keeps U+007F to U+009F) and the internal writer (`leaf`, `el`,
  `writeXml`): elements are written in the order the caller builds them, text and attribute values
  that are null, undefined, empty or white space only are dropped, so no empty element is written.
- `ubl.ts`: `toUbl(doc, format = 'peppol-bis-3')` gives UTF-8 XML: `Invoice` for type code 380,
  `CreditNote` for 381, any other code is a `RangeError`, as is any input a JavaScript caller can
  give that is not valid (never a `TypeError`). `CustomizationID` is
  `urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0` and `ProfileID` is
  `urn:fdc:peppol.eu:2017:poacc:billing:01:1.0` (exported from `ubl.ts` as `CUSTOMIZATION_ID` and
  `PROFILE_ID`, not from the index). `EINVOICE_FORMATS` is the frozen list of formats and holds only
  `peppol-bis-3`; any other format id is refused. Elements follow the UBL 2.1 schema order. A credit
  note has no `cbc:DueDate`: its BT-9 is `PaymentMeans/PaymentDueDate`; BG-3 is written only for a
  `preceding.number` that is not blank; with a `taxCurrency` a second `TaxTotal` (BT-111) holds only
  `TaxAmount`. Exemption code and text are written as given, on any row; `Percent` is not written for
  `O`. Not written, for want of a record source: `PartyName` (BT-28), `PartyIdentification` (BT-29,
  BT-46), the payment account name (BT-85) and the `name` attribute of `PaymentMeansCode`.
- `rules.ts`: `checkInvoice(doc)` gives `RuleIssue[]` (`rule`, `path`, `message`, `severity` `error`
  or `warning`; the path is a model path in JavaScript notation; issues come in the order document,
  line, row) and `RULE_IDS` is the frozen list of the 108 rules it can report. The families covered:
  BR-02, BR-03, BR-05 to BR-07, BR-09, BR-11 to BR-16, BR-21 to BR-27, BR-53, BR-55 and BR-61 to BR-63 (mandatory items), BR-CO (sums, due date or terms, BR-CO-25), BR-S, BR-Z,
  BR-E, BR-AE, BR-IC, BR-G and BR-O, BR-DEC (decimals), PEPPOL-EN16931-R003, R005, R010, R020 and
  R120, PEPPOL-COMMON-R040 to R043 and R049 (check digits of participant ids) and the Swedish rules
  SE-R-001 to SE-R-010 and SE-R-013. Left out, each for one reason: rules the writer fixes (for example BR-01,
  BR-08, BR-10, BR-O-05), rules about elements the model does not hold (document allowances and
  charges, invoice period, payee, tax representative, paid and rounding amounts, attachments), and
  SE-R-011 and SE-R-012 (payment means codes outside 30 and 58). Sums and VAT are exact (`BigInt`,
  VAT rounded half away from zero); R120 keeps the official 0.02 of a currency unit. It is not the
  official Schematron, which needs an XSLT 2 processor (design section 8).
- `participant.ts`: `parseParticipantId(text)` reads `[iso6523-actorid-upis::]<scheme>:<id>` into
  `{ scheme, id }` or `null` (the scheme is on `EAS_CODES`, the Peppol EAS list read on 9 December
  2026 plus `9955`; check digits for `0007`, `0088`, `0192`, `0208` and `9955`; `0184` is eight digits, `DK` optional) and
  `participantOf(country, registrationNumber, vatNumber)` gives the usual id for `SE` (`0007`), `NO`
  (`0192`), `DK` (`0184`) and `BE` (`0208`), reading the registration number first and then the VAT
  number; else `null`. `EAS_CODES` is exported from `participant.ts` only.
- `ocr.ts`: `swedishOcr(digits, { lengthDigit })` adds the optional length digit and the Luhn check
  digit (at most 25 digits in all, else a `RangeError`) and `ocrOk(text, { lengthDigit })` is true for
  2 to 25 digits with a valid check digit. `luhn.ts` is internal (`luhnDigit`, `luhnOk`).
- Track T15S builds the `EInvoice` from records and is the first importer. Record source of each
  member: `typeCode` from `kind`; `number`, `issueDate`, `dueDate`, `deliveryDate`, `currency`,
  `buyerReference`, `orderReference` and `note` from the same columns of `rt_invoice`; `digits` from
  `currencyDigits(currency)` of `@erp/money`; `taxCurrency` and `taxDigits` from the entity's base
  currency when it differs and `taxTotalInTaxCurrency` from the converted tax rows; `deliveryCountry`
  from `buyer_country` when a row is `K` or `G`; `preceding` from the invoice of `credits_id`; the
  parties from `seller_*` and `buyer_*` (`peppol_id` parsed into endpoint id and scheme, `legalIdScheme`
  `0007` for a Swedish number); `paymentMeans` from `payment_account` of `invoicing_settings.accounts`
  and `payment_reference`; the lines from `rt_invoice_line`; `taxRows` from `rt_invoice_tax`;
  `totals` from `net_total`, `tax_total` and `total`. No record source, so null for now:
  `taxRegistrationId`, the seller's `email`, `paymentTerms`, `city`, `postalCode` and a line's
  `description`. The line discount's percentage (BT-138) and base amount (BT-137) are not model
  members. For a document of category `O`, `buildEInvoice` leaves out the VAT ids of both parties and
  writes a single `O` row (BR-O-02, BR-O-11).
- Samples: six invoices written by hand from the Peppol syntax pages (domestic Swedish, reverse
  charge to Germany, intra-EU goods, export to Norway, credit note, invoice in EUR from a SEK
  entity) are in `packages/einvoice/test/golden/`; `pnpm einvoice:samples` (`tools/einvoice/samples.ts`)
  writes the same six files to `docs/samples/einvoice/` after `checkInvoice` found no error, and a
  test proves the two folders are equal.
- Tests (KX1): `pnpm test packages/einvoice` compares `toUbl` with the six golden files byte for
  byte, plants 111 faults that `checkInvoice` must catch by their rule (108 rules, each with a
  fault), validates the golden files against the UBL 2.1 schema in the step checks, and runs a fuzz
  test of the escaping (seed 20261209, 2,400 documents). The official Peppol validator has not run on
  the samples (`docs/HUMAN_TODO.md`, item 9.22).
- Sources (read on 9 December 2026, nothing copied): the Peppol BIS Billing 3.0 syntax trees of
  `ubl-invoice` and `ubl-creditnote`, the example files, the EAS code list, the rule pages `ubl-tc434`
  and `ubl-peppol` (May 2026 release; BR-CO-25 from its own November 2025 page) at docs.peppol.eu, and
  the UBL 2.1 schema from docs.oasis-open.org.

## 6e. Stock valuation library (track T16V)

The design is `docs/design/part-16.md` (D5 to D9: moving average per product and warehouse, the last
unit takes the remaining value, the zero rule's revaluation entry, negative stock only where the
warehouse allows it, a cost for stock that comes in without a price; D14; section 4.1: the names).
The package is not used by the app yet. `packages/stock` (`@erp/stock`) is pure and browser-safe (no
clock, no I/O, no Node module), has `"sideEffects": false`, one entry (`exports` has only `"."`, file
`src/index.ts`) and no dependency. Quantities are decimals with at most 6 digits after the point and
less than 10^9 in size, held as `BigInt` scaled by 10^6; values are whole minor units of one currency;
rates (minor units per unit) are scaled by 10^12; all arithmetic is `BigInt`, and every division
rounds half away from zero (`docs/contracts/records.md` section 6.7). `src/index.ts` exports by name,
never `export *`, seventeen values and seven types: the values are `QTY_SCALE`, `QTY_LIMIT`,
`RATE_SCALE`, `StockMathError`, `parseQty`, `formatQty`, `qtyToNumber`, `parseRate`, `formatRate`,
`roundDiv`, `valueOf`, `valueAtRate`, `rateOf`, `rateFromUnit`, `planMove`, `planReversal` and
`stockKey`; the types are `StockState`, `MoveKind`, `PlanLine`, `PlanInput`, `PlanEntry`, `PlanIssue`
and `PlanResult`. A JavaScript caller that passes something other than a `BigInt` where a `BigInt` is
typed gets a `RangeError` (a programming error), never a figure.

- `quantity.ts`: `QTY_SCALE` (6), `QTY_LIMIT` (`10n ** 15n`, exclusive, the scaled 1,000,000,000) and
  `StockMathError` (`code` `not_a_number`, `too_precise` or `out_of_range`; `name` `'StockMathError'`;
  the message is the code when none is given). `parseQty(v)` reads a number through its shortest
  decimal form (`String(v)`, exponent forms such as `1e-7` expanded exactly) or text matching
  `^-?\d+(\.\d+)?([eE][+-]?\d+)?$` and checks in this order: not a finite number or not such text is
  `not_a_number`; a non-zero digit after the 6th decimal is `too_precise` (`0.1 + 0.2` is refused);
  a size at or above `QTY_LIMIT` is `out_of_range`; an exponent is judged from the first and last
  non-zero digit before any digit is expanded, so `1e999999999` returns at once; `-0` gives `0n`.
  `formatQty(q)` gives the shortest decimal without exponent (`1500000n` is `'1.5'`, never `'-0'`).
  `qtyToNumber(q)` is `Number(formatQty(q))`, exact under the limit, `out_of_range` at or above it,
  so `qtyToNumber(parseQty(x)) === x` for every number within the limits.
- `cost.ts`: `RATE_SCALE` (12). `parseRate(s)` reads `^-?\d+(\.\d+)?$` scaled by 10^12 (no size
  limit, `not_a_number` for other text, `too_precise` past 12 decimals); `formatRate(r)` always writes
  12 decimals. `roundDiv(n, d)` rounds half away from zero for every sign (`d === 0n` throws
  `RangeError`). `valueOf(qty, unitMinor)` is `roundDiv(qty * unitMinor, 10^6)`; `valueAtRate(qty,
  rate)` is `roundDiv(qty * rate, 10^18)`; `rateOf(value, qty)` is `roundDiv(value * 10^18, qty)`;
  `rateFromUnit(unitMinor)` is `unitMinor * 10^12`. These check no size limit; the bounds belong to
  `state.ts` and `plan.ts`.
- `state.ts`: `StockState` (`qty`, `value`, `rate` or `null`) and `stockKey(warehouse, product)`,
  `${warehouse}|${product}` (an id that is not a string or contains `|` throws `RangeError`). The
  rules of design 4.1 live here as functions the planner uses and `src/index.ts` does not export:
  the out rule (`insufficient_stock` before any cost, the whole value for the last unit, goods beyond
  stock at the last rate, then the fallback rate, else `no_cost`), the in rule (the line's cost, else
  the state's rate, else the fallback rate, else `no_cost`), applying an entry with the rate rule,
  the zero rule (a state of quantity 0 with a value gets one `revaluation` entry of quantity 0 that
  brings it to value 0) and the bounds (`|Q| < QTY_LIMIT`, `|V| <= Number.MAX_SAFE_INTEGER`).
- `plan.ts`: `MoveKind` (`receipt`, `issue`, `transfer`, `adjustment`, `count`), `PlanLine`,
  `PlanInput`, `PlanEntry`, `PlanIssue` (ten codes; `available` with `insufficient_stock`) and
  `PlanResult` (`entries` in application order, every touched balance, each line's `delta`, `value`
  and `expected`, `total` the sum of the entries' value, `issues`). `planMove(input)` applies the lines
  in order, each on the state the earlier lines left; a transfer writes the out entry at the source and
  an in entry of the same value at the destination; a count takes `delta` and `expected` from the state
  when its line applies and writes no entry for a zero delta; stock that comes in without a receipt
  value takes the line's cost, then the rate, then the fallback rate (D9). With any issue the result
  still lists every issue, so a screen can show them at once; two lines with one key and malformed input
  throw `RangeError`. `planReversal(input)` turns both signs of each given entry, last first, the
  revaluation entries of the original included, applies the rate rule after each, and runs the
  negative-stock check and the zero rule once per key on its state after all its turned entries, so a
  reversal posted right after its move returns every touched key to what it was.
- Tests (`packages/stock/test`, KV1): 93 fixed plan cases and the state and number cases, each run in
  the `browser` project of `vitest.config.ts` and in files marked `// @vitest-environment node`; 5,000
  generated sequences of moves and reversals (seed 160705, reproducible) compared with a slow
  reference written with exact fractions (`test/reference.ts`), checking equal states, `Σ entries =
  V_end − V_start` per key, quantity 0 implies value 0, and that a reversal returns quantity and value
  of every key to what they were before the move; `test/imports.test.ts` pins that `src` imports only
  its own files. `pnpm test packages/stock` runs all of it.

## 6f. Country packs (track T14C)

The design is `docs/design/part-14.md`, section "Country packs re-cut" (P1 to P5, the format, the registry,
the lookups and the tax-report arithmetic). A country pack is the data one country's accounting and invoicing
need (starter chart of accounts, tax codes with dated rates, tax returns, invoice legal mentions and numbering,
e-invoice formats, exports, fiscal-year, date, number and currency defaults). Packs are reviewed data that
ship with the code and change by a commit with its tests, never from the database; the tax regimes they
choose (`eu_vat`, `us_sales_tax`) are code in `@erp/tax`. There is no fallback pack: a country without a pack
answers `no_pack`. The server uses the package (section "Country packs in a workspace (track T14K)" at the end);
it holds Sweden with the EU layer (T14S) and the United States (T14U). `packages/country-packs` (`@erp/country-packs`) is
pure and browser-safe (no clock, no random number, no I/O, no Node module), has `"sideEffects": false`, two
entries (`exports` has `"."`, file `src/index.ts`, and `"./testing"`, file `src/testing.ts`) and the workspace
dependencies `@erp/money` and `@erp/tax` only. What it answers is deeply frozen data. Money is whole minor
units. `src/index.ts` exports by name, never `export *`, 35 values and 38 types; plain `node` loads the
sources by type stripping, so only erasable TypeScript is used.

- `format.ts`: `PACK_FORMAT` (`1`) and the types of design P3: `CountryPack`, `TaxSection`, `PackTaxCode`,
  `DatedRate`, `NexusRule`, `ChartSection`, `ReportDef`, `BoxDef`, `FigureSelector`, `InvoiceSection`,
  `Condition`, `PackFacts`, and two types of this track, `LayerTaxSection` and `LayerPack` (a layer carries
  only what it can merge into a country pack: its tax section holds the regime, `foreign`, optional codes,
  exemptions and tax classes, and its codes are rated like a `pack`-engine pack's), and `ForeignRates`.
  `CountryPack.kind` stays `'country' | 'layer'`; a resolved country pack is always `kind: 'country'`. Types
  only, besides `PACK_FORMAT`.
- `vocabulary.ts`: the closed lists a pack may use, each frozen and typed `as const`: `ACCOUNT_KINDS`,
  `REPORT_LINE_KEYS` (the report lines of part 18 4.1), `REPORT_LINE_KINDS` (the account kinds each report
  line accepts: a default of this track, narrower than part 18 states, in `docs/DECISIONS.md`),
  `RATE_CLASSES` (kept equal to `RateClass` of `@erp/tax` by a compile-time assertion), `ACCOUNT_ROLE_KEYS`
  (the account roles of part 18 4.1), `VAT_ROLES`, `PURCHASE_KINDS` (the six kinds of part 17 D16 and D24),
  `REGIMES` (`eu_vat`, `us_sales_tax`), `ENGINES` (`pack`, `provider`), `PROVIDERS` (`stripe_tax`),
  `EINVOICE_FORMATS` (`peppol-bis-billing-3`), `EXPORT_FORMATS` (`sie4`), `NUMBER_TOKENS` (`{ENTITY}`, `{FY}`,
  `{FYY}`, `{YYYY}`, `{YY}`, `{MM}`, `{seq:n}`), `FACT_KEYS` (the keys of `PackFacts`), `TAX_REASONS` (the
  reasons of `DetermineResult`, kept equal to it by a compile-time assertion, so a typo in a
  `{ fact: 'reasons', has }` condition is caught) and `US_REGIONS` (the 50 states, `DC` and `PR` with English
  names, read from `data/us-regions.json`, sorted by code); and the types `AccountKind`, `ReportLineKey`,
  `AccountRoleKey`, `VatRole`, `PurchaseKind`, `Regime`, `Engine`, `Provider`, `EinvoiceFormat`,
  `ExportFormat`, `NumberToken`, `FactKey`, `TaxReason` and `UsRegion`.
- `validate.ts`: `validatePack(data: unknown): PackIssue[]` (`{ path, code }`, in check order) and
  `PACK_ISSUE_CODES`, the frozen list of the 34 codes of design P3 "Validation" (`format`, `id_shape`,
  `rate`, `rate_order`, `role_unmapped`, `box_cycle`, `not_plain_data` and the rest), with the types
  `PackIssue` and `PackIssueCode`. It has no dependency, never throws and never changes its input: it reads
  each member once through its property descriptor and walks that plain copy, so a proxy or a getter cannot
  answer twice. Rules beyond P3's table: `exemption_required` and `unknown_exemption` apply under `eu_vat`
  only (the VATEX list is EU law); data nested deeper than 64 levels is `not_plain_data`; a text holding a
  lone surrogate is `format`; a `-0` threshold is zero. The full list of settled details is the doc comment of
  `validatePack` and `autobuild/reports/T14CS03.md`.
- `conditions.ts`: the shape check of a `Condition` for the validator, and `evaluateCondition(cond, facts)`:
  `all` of `[]` is true, `any` of `[]` false, `{ fact, has }` is list membership and `{ fact, eq }` is `===`
  (a value of the wrong type is unequal). It throws `TypeError` for a condition that is none of the six
  shapes, an object with members beyond a shape, an operand that is not a list or condition, a hole in a
  list, a fact outside `FACT_KEYS` and nesting deeper than 10.
- `registry.ts`: `PACKS` (the packs the platform ships, one line per pack, empty of content in this track),
  `createRegistry(packs)`, `packFor(country)`, `resolvePack(id)`, `listPacks()`, `PackRegistryError` and the
  types `PackRegistry`, `PackAnswer` and `RegistryIssue`. `packFor` answers `{ ok: true, pack }` or `{ ok:
  false, reason: 'no_country' | 'no_pack' }` (`no_country` for a missing or malformed country, `no_pack` for
  a country without a pack; never a layer, never a fallback). `createRegistry` copies its input, refuses it
  with one `PackRegistryError` (its `issues` frozen, the message naming the count and the first issue) at the
  first stage that finds an issue: every input through `validatePack` (an input that cannot be cloned or
  whose `id` cannot be read is `not_plain_data`); then duplicate ids, an unknown or cyclic layer, two packs
  for one country, `tax.foreign` in a country pack, and a layer of another regime than the pack's; then every
  resolved pack through `validatePack` again, where a reference to a code of a layer is known. The standalone
  `packFor`, `resolvePack` and `listPacks` use the registry of `PACKS`, created on first use. Every call
  answers the same deeply frozen objects.
- `resolve.ts`: the layer merge (internal to the registry, not exported from the package). The pack's own
  values win; codes merge by `code`, exemptions and tax classes by `id`, reports by `id`, legal mentions by
  `id`, `foreign` by country and rate class; merged members come after the pack's own, in its order; sources
  are concatenated. Only a country pack drops a `foreign` entry for its own country (`countries[0]`) and
  keeps no empty `foreign`; a layer without its own `tax` or `invoice` collects those of its layers.
- `lookups.ts`: `taxCodesOn(pack, day, appliesTo?)` (the codes valid on `day` as `PackTaxCodeInfo`, with
  `id` `<packId>:<code>`, `packId`, `packVersion`, `purchaseKind` and `providerRated`; under the `provider`
  engine every code is kept with rate `'0'` and `providerRated: true`; `TypeError` for an `appliesTo` other
  than `sales`, `purchases` or `undefined`), `findTaxCode(pack, day)` (the `find` of `determineTax`: the
  pack's own codes by category or by rate class of category `S`; for another country of the layer a code
  `OSS_<CC>_<ABBR>` synthesized from `foreign`, category `S`, with `ABBR` `STD`, `RED`, `RED2`, `SRED`,
  `PARK`, `ZERO` or `NONE`, for example `OSS_DE_STD`: design P4 names `OSS_<CC>_<RATECLASS>`, shortened so
  that every code fits 12 characters; only for a country of `^[A-Z]{2}$`), `rateOn(code, day)` (the rate
  text of the last entry on or before `day`, or `null`), `legalMentions(pack, facts)` (the mentions whose
  condition holds, in pack order), `nexusRule(pack, region, day)` and `form1099Threshold(pack, year)` (the
  entry with the greatest `validFrom` on or before the day, or 31 December of the year; `-0` answered as
  `0`; a year outside 1900 to 9999 answers `null`), `reportOf(pack, idOrKind)` (a deep copy) and
  `defaultsOf(pack)` (`PackDefaults`: currency, time zone, fiscal-year start month, locale). A day that is
  not a real `YYYY-MM-DD` day is a `RangeError` in every lookup that takes one, checked before any work.
- `report.ts`: `evaluateTaxReport(def, figures, currency)` and the types `TaxFigure` and `TaxReportLine`
  (design P5). A sum box adds the figures its selectors match (a `null` purchase kind counts as `'none'`),
  negated when `sign` is `credit`; `whole_units_toward_zero` truncates each sum box toward zero to a whole
  multiple of `10 ** currencyDigits(currency)` and keeps minor units (SEK 1,000.50 = 100050 answers 100000);
  `minor_units` does not round; a formula box adds and subtracts the rounded boxes in dependency order;
  lines come in definition order, labels copied, never `-0`. It takes three arguments, as design P5 writes
  it (the currency decides the digits). A box or `rounding` of the wrong shape throws `TypeError`; an
  unknown or repeated box, a cycle or a total outside the safe integer range throws `RangeError`.
- `testing.ts` (entry `./testing`, test code only): `FIXTURE_PACKS` (`xa`: country `XA`, `eu_vat`, engine
  `pack`, a 20-account chart, three codes, one return of five boxes; `xu`: country `XU`, `us_sales_tax`,
  engine `provider`, a 20-account chart, three regions with nexus rules, the two US-style reports; deep-frozen
  copies of `fixtures/xa.json` and `fixtures/xu.json`) and `fixtureRegistry()` (a new registry of both on every
  call). `XA` and `XU` are ISO user-assigned codes, never real countries, and not EU countries for
  `isEuCountry` of `@erp/tax`; only this file may import `../fixtures/`.
- `schema/country-pack.schema.json`: JSON Schema 2020-12 for the same format, stricter than P3's text where
  that never refuses a valid pack (it has no `format` keyword, and its `$id` is on the reserved `.invalid`
  domain). `ajv` (MIT, a dev dependency of this package only) checks it in a test; the package itself never
  loads the schema or `ajv`.
- Tests (`packages/country-packs/test`): `imports.test.ts` proves `src` imports only `@erp/money`, `@erp/tax`
  and its own files; the cases run in the `browser` (happy-dom) project and, from files marked
  `// @vitest-environment node`, in node. KC1 (`pnpm test packages/country-packs`, 21 December 2026): 18
  files, 1547 tests passed; 222 validator cases (224 tests in each environment, one per issue code at least),
  191 agreement fixtures valid or invalid for both the schema and `validatePack` (196 tests in each
  environment; they fail when the two disagree), 37 condition tests, 161 lookup tests (rate-change days
  included) and 48 hand-computed report cases (55 tests) in each environment.

### Sweden pack and the EU layer (track T14S)

Files: `packs/eu/pack.json` and `tax.json` (the layer); `packs/se/pack.json`, `tax.json`, `chart.json` and
`reports.json`. `src/registry.ts` imports them with `with { type: 'json' }` and assembles each into one
pack in the `PACKS` line (deep-frozen); the registry then merges `eu` into `se`.

- `eu` is a layer, not a country pack: `se` has `extends: ['eu']`, so `listPacks()` answers `['se']` and the layer's mentions and reports (`ec-sales-list`) come with it. Its `tax.json` is `{ regime, foreign }`: the foreign member states' dated rates, with rate classes `standard`, `reduced`, `reduced2` and `super_reduced`. It holds no codes of its own; `findTaxCode` synthesizes the one-stop-shop codes `OSS_<CC>_<ABBR>` from `foreign`.
- Codes of `se`: sales `S25`, `S12`, `S6`, `Z`, `E`, `AE`, `K`, `G`, `O`; fourteen purchase codes such as `PEG25` (kind `eu_goods`), with the kinds `eu_goods`, `eu_services`, `non_eu_services`, `domestic_reverse_goods`, `domestic_reverse_services` and `import`. Each has one row from 2000-01-01. The temporary food VAT cut is a re-coding of products by part 15, not a rate row.
- `se-bas`: 96 accounts for limited companies, roles, tax accounts, the OSS accounts (2619 output VAT, 3106 sales) and the class report lines. Names are ours; numbers and groups are BAS's.
- `se-vat-return`: the 23 boxes of SKV 4700, `whole_units_toward_zero`, box 49 a formula. OSS figures are outside it; T18V leaves `OSS_*` out. `ec-sales-list` comes from the layer.
- Mentions: the layer's `eu-reverse-charge`, `eu-intra-goods` and two more, then `se-f-skatt` and `se-reverse-charge`.
- `packFor('SE')` answers the merged pack.
- A pack may name a code of its layer: `createRegistry` leaves `unknown_tax_code` of a layered pack to stage 3, after the merge (the T14C note), proven by `test/layer-codes.test.ts`.
## 6g. Ledger library (track T18P)

The design is `docs/design/part-18.md` (D8: the result lines are computed, there are no closing
entries; D11: posting rules book by account roles, never by numbers; D17 to D19: VAT figures, the
payment rule and SIE 4; section 4.1: the names; the re-cut L1, L2: charts and tax-return boxes are
data of the country packs). The package is not used by the app yet. `packages/ledger` (`@erp/ledger`)
is pure and browser-safe (no clock, no I/O, no Node module), has `"sideEffects": false`, one entry
(`exports` has only `"."`, file `src/index.ts`) and no dependency. All money is whole minor units of
one currency; the package never converts currencies (callers pass base-currency amounts). Starter
charts and the tax-return boxes are country-pack data of T14S (Sweden, `se-bas`) and T14U (the US):
this package keeps only the vocabulary a chart is checked against (`checkChart`), and T18L compares
the report-line and role keys with `@erp/country-packs`. `src/index.ts` exports by name, never
`export *`, 27 values and 34 types. The values are `ACCOUNT_KINDS`, `ACCOUNT_ROLES`,
`REPORT_LINES`, `accountNumberOk`, `addSums`, `balanceSheet`, `checkChart`, `checkEntry`,
`cp437Decode`, `cp437Encode`, `ecSalesList`, `entryTotals`, `incomeStatement`, `invoiceEntry`,
`kindFitsReportLine`, `mergeLines`, `normalSide`, `parseSie`, `paymentEntry`, `reportLine`,
`reverseLines`, `runningBalance`, `settlementLine`, `splitRange`, `trialBalance`, `wholeUnits` and
`writeSie4`. The types are `AccountKind`, `AccountMap`, `AccountRole`, `BalanceSheet`, `ChartInput`,
`ChartIssue`, `DayRange`, `EcInputRow`, `EcRow`, `EntryIssue`, `EntryLine`, `EntryTotals`,
`IncomeStatement`, `InvoicePostingInput`, `LanguageMap`, `LedgerAccount`, `PaymentPostingInput`,
`RangeSplit`, `ReportLine`, `RuleIssue`, `RuleResult`, `Section`, `Side`, `SieBalance`, `SieExport`,
`SieFile`, `SieIssue`, `SieTrans`, `SieVoucher`, `SumRow`, `TrialBalance`, `TrialBalanceRow`,
`VatFigure` and `VatRole`.

- `types.ts`: `LanguageMap` (language tag to text, `en` always present), `AccountKind` (`asset`,
  `liability`, `equity`, `income`, `expense`) and `Side` (`debit`, `credit`); types only.
- `accounts.ts`: `ACCOUNT_KINDS` (the five kinds), `normalSide(kind)` (assets and expenses debit,
  the rest credit), `REPORT_LINES` (30 lines: `bs.*` 10 to 190 and `pl.*` 10 to 110 in steps of
  10, each with its statement, section, allowed kinds, order and English label; one kind per line
  except `bs.untaxed`, `bs.vat.input`, `bs.vat.settlement` and `pl.appropriations`, which allow
  two), `reportLine(key)` (the frozen entry or `null`), `ACCOUNT_ROLES` (28 roles with allowed kinds
  and `usedBy` of `ledger`, `invoicing`, `inventory` or `purchasing`), `accountNumberOk(text)`
  (`^[0-9A-Za-z][0-9A-Za-z.\-]{0,19}$`, false for a non-string), `kindFitsReportLine(kind, key)`
  (false for an unknown line) and `checkChart(chart, { roles? })` (the issues of a chart given as
  data, in the order accounts, role entries, unmapped roles, tax accounts: `bad_number`,
  `duplicate_number`, `unknown_report_line`, `kind_report_line`, `unknown_role`, `unknown_account`,
  `role_kind`, `role_unmapped`, each with its path such as `accounts.0.number`; `opts.roles` narrows
  the roles that must be mapped; an account with a bad or duplicate number is still checked for
  its line and kind but never found by a role or tax lookup). Types `ReportLine`, `AccountRole`,
  `ChartInput` (a pack's chart section fits it) and `ChartIssue`. The tables are frozen all the way
  down.
- `entry.ts`: `EntryLine` (account id, `debit`, `credit`, optional description, cost centre,
  project, partner, VAT number, tax code and `amountCurrency`), `EntryIssue`, `EntryTotals`;
  `checkEntry(lines, { maxLines = 1000 })` (codes `no_lines`, `too_many_lines`, `line_empty`,
  `line_both_sides`, `line_negative`, `out_of_range` and `unbalanced`, each with the path `lines`,
  `lines.<i>` or `lines.<i>.debit`; the totals are checked only when no line has an issue; a
  non-number amount is `out_of_range`), `entryTotals(lines)` (debit, credit and their difference;
  a non-number makes the totals `NaN`, never coerced), `reverseLines(lines)` (sides swapped, input
  unchanged) and `mergeLines(lines)` (one line per account, cost centre, project, partner, VAT
  number and tax code, absent and `null` the same, in order of first appearance, netted to one side,
  zero nets dropped; a group of one line keeps its `amountCurrency`, a larger group loses it).
- `rules/types.ts`: `AccountMap` (`role(key)` and `taxAccount(taxCode, side)` return an account id or
  `null`), `RuleIssue` (`account_missing` with the `role` or `taxCode`, or `source_unbalanced` with
  the `difference`) and `RuleResult` (`{ ok: true, lines }` or `{ ok: false, issue }`); types only.
- `rules/invoice.ts`: `InvoicePostingInput` and `invoiceEntry(input, map)`: receivables debited with
  the total, revenue credited per line on its product account or else the role of its category
  (`K` `sales_goods_eu`, `AE` `sales_services_eu`, `G` and `O` `sales_export`, `E` and `Z`
  `sales_exempt`) or else `sales_goods` or `sales_services` by supply, output VAT credited per
  non-zero tax row on the tax code's output account or else `output_vat`; the party (customer and
  buyer VAT number) goes on every line; a negative amount goes to the other side; a credit note
  swaps every side; the lines are merged. Refusals in order: `receivables` unmapped, the first
  line without a revenue account (naming the general role), the first tax row without an account,
  then `source_unbalanced`. An amount that is not a safe integer throws `RangeError` first.
- `rules/payment.ts`: `PaymentPostingInput`, `paymentEntry(input, map)` (the method's role, `bank`,
  `card`, `cash` or `other_payment`, debited with `bankBase`; `receivables` credited with
  `clearedBase` and the customer as partner; the difference to `fx_gain` or `fx_loss`; a refund swaps
  every side; a bad amount or method throws `RangeError`) and `settlementLine(receivableLeft, map,
  customerId = null)` (the two closing lines that empty a receivable left by cents rounding, against
  `fx_loss` when above 0 and `fx_gain` when below; 0 gives no lines and needs no account).
- `sums.ts`: `SumRow`, `LedgerAccount` and the result types; `splitRange(from, to)` (the full
  calendar months of an inclusive range as `months: { first, last }`, both `YYYY-MM-01`, or `null`,
  and the edge days around them), `addSums(a, b)` (one row per account), `trialBalance(accounts,
  opening, period, { includeZero? })` (rows in plain string order of the account number, with
  totals), `balanceSheet(accounts, upTo, resultOfYear, resultEarlier)` (assets and equity and
  liabilities as sections, the two computed result lines as fields of their own that count as
  equity, and the difference of the totals, which is 0 for a ledger that balances),
  `incomeStatement(accounts, sums)` (one section per `pl.*` line and five subtotals in order:
  `gross_profit` = `pl.revenue` minus `pl.goods`, `operating_result`, `result_after_financial`,
  `result_before_tax` and `result`) and `runningBalance(opening, lines)`. A section is kept when
  one of its accounts is not 0; an unknown account, a repeated account id, an unknown report line
  or a sum beyond the safe integers throws `RangeError`; a sum of 0 is `+0`.
- `vat.ts`: `VatFigure` (tax code, category, rate class, role and signed debit-positive amount, with
  `purchaseKind`), `VatRole`, `EcInputRow`, `EcRow`, `wholeUnits(minor, digits)` (minor units
  divided by `10 ** digits`, dropped toward zero, never `-0`, `digits` 0 to 6) and
  `ecSalesList(rows, digits = 2)` (the EC sales list: category `K` is goods and `AE` services,
  grouped by the VAT number without white space, upper-cased, negated so sales are positive,
  summed in minor units and truncated once; rows sorted in plain string order, `triangular` always
  0, `country` the two leading letters).
- `cp437.ts`: `cp437Encode(text)` and `cp437Decode(bytes)`, IBM code page 437 for all 256 bytes (a
  character outside the page becomes `?`); the table of the upper 128 characters is copied from
  iconv-lite 0.7.3 (MIT, `THIRD_PARTY.md`).
- `sie.ts`: `writeSie4(input: SieExport)` (an SIE 4 file of type 4E as code page 437 bytes, every
  line ended by CR LF, texts in double quotes with `\` and `"` escaped, amounts with the currency's
  `digits` 0 to 4, `#DIM 1` and `#DIM 6` objects; the owner field is `entity`; a bad date, index or
  `digits` throws `RangeError`) and `parseSie(bytes, { digits = 2 })` (reads such a file and those
  of other programs; answers `{ ok: true, file }` with a `SieFile` and its warnings, or `{ ok:
  false, issues }` with at most one issue per line and the line number; unknown labels are
  warnings; a trailing run of 0x1A is dropped). Types `SieBalance`, `SieTrans`, `SieVoucher`,
  `SieExport`, `SieFile` and `SieIssue`. The labels were written from memory (`docs/HUMAN_TODO.md`,
  item 9.T18P-1).
- Tests, `packages/ledger/test/`: KP1 (`pnpm test packages/ledger`, 821 of 821 tests in 16 files:
  the fixed tables in happy-dom and in node, 5,000 generated invoices with seed 180404, 1,000
  payment sequences with seed 180505 and 1,000 generated ledgers with seed 180606) and KP2
  (`pnpm test packages/ledger/test/sie`, 94 of 94 tests: the 256 bytes against iconv-lite, 2 golden
  files, 21 parse cases and 200 round trips with seed 0x51e4). `imports.test.ts` checks that the
  package imports nothing.
## 6h. Purchasing library (track T17P)

The design is `docs/design/part-17.md` (D10 to D12: order-line quantities, three-way matching and the
clearing of goods received not invoiced (GRNI); D16: purchase VAT with self-assessed reverse charge;
D17: the reconciliation with the VAT a supplier stated; section 4.1: the names). The package is not
used by the app yet. `packages/purchasing` (`@erp/purchasing`) is pure and browser-safe (no clock, no
randomness, no I/O, no Node module), has `"sideEffects": false`, one entry (`exports` has only `"."`,
file `src/index.ts`) and no dependency. Quantities are `bigint` scaled by 10^6 (`QTY_ONE`), amounts are
whole minor units as `bigint`, percentages and rates are decimal strings with at most four digits after
the point; no value passes through `Number`. Rounding is half away from zero (`docs/contracts/records.md`
§6.7). The Swedish purchase tax codes are not this package's: they are data of the Sweden pack
(`packs/se/tax.json`, track T14S, codes with `purchaseKind`, design part 17 re-cut U5), and the server
builds `PurchaseCode` values from them; `starter.ts` was not built. `src/index.ts` exports by name,
never `export *`, 23 values and 10 types (`test/surface.test.ts`): the values are `PURCHASE_KINDS`,
`PurchaseMathError`, `QTY_ONE`, `allocate`, `applyPercent`, `applyStatedTax`, `calculatePurchase`,
`checkPayment`, `checkReceipt`, `checkReceiptReversal`, `closeLine`, `determinePurchaseTax`,
`grniClearing`, `invoiceStateOf`, `matchLine`, `matchStateOf`, `openQuantity`, `parsePercent`,
`paymentStateOf`, `receiptStateOf`, `roundDiv`, `suggestQuantity` and `toInvoice`; the types are
`LineQty`, `MatchPolicy`, `MatchInput`, `PurchaseKind`, `PurchaseCode`, `DeterminePurchaseInput`,
`DeterminePurchaseResult`, `PurchaseCalcLine`, `PurchaseRow` and `PurchaseCalculation`. The helper
result types stay inside their modules. No function changes its input; every object result is new.

- `math.ts`: `QTY_ONE` (`1_000_000n`), `PurchaseMathError` (`code` `too_precise`, `out_of_range` or
  `not_a_number`; the message is the code), `roundDiv(n, d)` (half away from zero for every sign; `d`
  of 0 is `out_of_range`), `parsePercent(s)` (a percentage from 0 to 100 as its value x 10^4; any
  string that is not `-?digits[.digits]` is `not_a_number`; below 0 or above 100 is `out_of_range`,
  checked before precision; more than four significant decimals is `too_precise`; trailing zeros are
  ignored) and `applyPercent(amount, percent)` (`roundDiv(amount x p, 100 x 10^4)`).
- `lines.ts`: `LineQty` (`ordered`, `cancelled`, `received`, `invoiced`), `openQuantity` (`max(0,
  ordered - cancelled - received)`), `checkReceipt` (`quantity_positive` when the quantity is not above
  0, `over_receipt` when `received + qty > ordered - cancelled`; both carry `available = ordered -
  cancelled - received`, which is not floored and can be negative), `checkReceiptReversal` (a quantity
  not above 0 throws `out_of_range`; `already_invoiced` with `available = received - invoiced` when
  `received - qty < invoiced`), `closeLine` (cancels what is still to receive), `receiptStateOf`
  (`none`, `partial`, `full`; `full` when every line received at least `ordered - cancelled`),
  `invoiceStateOf` (the three-way view: `full` when every line has `invoiced >= received`; `'full'`
  means "everything received is invoiced", not "the order is invoiced in full", so a line with nothing
  received and nothing invoiced does not stop it) and `toInvoice(line, policy)` (three-way `received -
  invoiced`, two-way `ordered - cancelled - invoiced`, never below 0; another policy throws
  `out_of_range`).
- `match.ts`: `MatchPolicy` (`three_way` or `two_way`), `MatchInput`, `matchLine` and `matchStateOf`
  (D11). `matchLine` throws `out_of_range` for another policy, parses both tolerances and both
  discounts first, and takes `invoicedAfter = max(0, invoiced + qty)`. A stock line refuses an invoice
  (`qty > 0`) that takes the invoiced quantity beyond what was received, under either policy, as
  `not_received` with `available = received - invoiced`; a credit or a zero quantity is never refused.
  A credit raises no issue. Issue `quantity` when the invoiced quantity exceeds the limit (`received`
  three-way, `ordered - cancelled` two-way) x (1 + the quantity tolerance); else issue `price` when
  the exact net unit prices `price x (100 % - discount)` differ by more than the price tolerance of
  the order's net price (cross multiplication, no division); the quantity issue wins. `matchStateOf`
  is `unmatched` when no line is linked (an empty list too), else `variance` when any line has an
  issue, else `matched`.
- `grni.ts`: `grniClearing` (D12), the cumulative average of the received value. The invoiced quantity
  after the line must lie in 0 to the received quantity, else `out_of_range`. `clearedAfter` is 0 when
  that quantity is 0, the whole received value when it equals the received quantity, else
  `roundDiv(invoicedAfter x receivedValue, receivedQty)`; `grni = clearedAfter - clearedBefore` and
  `variance = netBase - grni`; a credit gives negative results. For T17O and T17I: a receipt reversal
  of a stock line calls `grniClearing` with the received quantity and value after the reversal, the
  invoiced quantity and the cleared value as they stand, `qty: 0n` and `netBase: 0n`, and books the
  returned `grni` (its `variance` is the same amount with the other sign); that re-averages, and when
  the invoiced quantity equals the received quantity it clears the whole rest, so a line received and
  invoiced in full leaves exactly 0 on GRNI. A credit on a stock line invoiced beyond what was
  received (a two-way invoice before the goods) is accepted by `matchLine` but refused by
  `grniClearing` (`out_of_range`): a gap of D11 and D15 that T17I must book.
- `tax.ts`: `PurchaseKind` and `PURCHASE_KINDS` (`eu_goods`, `eu_services`, `non_eu_services`,
  `domestic_reverse_goods`, `domestic_reverse_services`, `import`; frozen; T17I checks it against the
  vocabulary of `@erp/country-packs`), `PurchaseCode` (`id`, `code`, `category`, `rateClass`, `rate`,
  `kind`; `kind` is `null` for a domestic code), `DeterminePurchaseInput`, `DeterminePurchaseResult`
  and `determinePurchaseTax` (D16), in order: a chosen code whose category is not `S` is kept (reason
  `chosen`); an unknown supplier country is `supplier_country_required`; a supplier in the entity's
  country keeps the chosen code (`domestic`); a supplier in another EU state gets the `eu_goods` or
  `eu_services` code of the chosen code's rate class, a supplier outside the EU the `import` code for
  goods and the `non_eu_services` code for services (`no_code_for_kind` when `find` gives none); a
  code with a kind needs the self-assessed rate of its rate class (`no_self_rate`). `determinePurchaseTax`
  is for entities in EU member states: T17I passes `inEu = isEu(supplier) && isEu(entity)` and does
  not call it for an entity outside the EU. The result holds a copy of the code.
- `calculate.ts`: `PurchaseCalcLine`, `PurchaseRow`, `PurchaseCalculation`, `calculatePurchase`,
  `applyStatedTax` and `allocate` (D17). `calculatePurchase` gives one row per code id, ordered by code
  then id; a domestic code gets charged VAT `applyPercent(taxable, rate)`, a code with a kind gets
  self-assessed VAT at its `selfRate` (`not_a_number` when that is null) and no charged VAT; `total = netTotal + taxTotal`, so
  self-assessed VAT is not owed to the supplier. Every row's rate must parse, and two lines of one code
  id with different `selfRate` strings are `out_of_range`. `applyStatedTax(calc, stated, lineCount)`
  throws `out_of_range` when `lineCount` is not a whole number from 0, then accepts a stated VAT equal to the computed one, otherwise accepts a difference of at most `max(1,
  lineCount)` minor units and puts it on the domestic row (rate above 0) with the largest absolute VAT
  (ties: the first), else `tax_mismatch` with the difference. `allocate(parts, target)` adds the
  difference to the target on the part with the largest absolute value (ties: the first).
- `payables.ts`: `paymentStateOf(total, open)` (`paid` when `open <= 0`, `open` when `open >= total`,
  else `partial`; `total` is what was owed before any payment, net of credit notes) and `checkPayment(
  open, amount)` (`amount_zero` first, `overpayment` when a payment makes the open amount negative,
  `refund_exceeds` when a refund makes it positive, else `openAfter`).
- `suggest.ts`: `suggestQuantity({ onHand, minimum, reorderQuantity, onOrder })`: `needed = minimum -
  onHand - onOrder`; 0 when `needed <= 0`, else the larger of `needed` and the reorder quantity (null
  is 0).
- Tests (KP1): the fixed cases (290) run in both environments, `*.test.ts` in the `browser` project
  (happy-dom) and `*.node.test.ts` (`// @vitest-environment node`), with 291 tests each; `sequences.test.ts`
  runs 3,000 generated sequences (seed 386277414) of receipts, receipt reversals, invoice lines and
  credit lines on one order line against the slow reference of `sequence-reference.ts`, written with
  exact fractions (`fraction.ts`), and compares line states, issues and GRNI at every step, plus the
  planted faults that the comparison must catch; `vat-generated.test.ts` runs 2,000 generated invoices
  (seed `0x17072026`) through `calculatePurchase` and `applyStatedTax`; `edge`, `surface` and
  `imports` have their own files (`imports.test.ts` keeps `src` free of workspace imports).

## 6i. Advertising signals (track TADN)

The sources are `docs/design/part-41.md` section 14.6 (the contract; it wins) and the track's spec
`autobuild/SPEC.md` (Q41.201 to Q41.212). `packages/ads-signals` (`@erp/ads-signals`) is the pure
arithmetic that turns dated advertising figures into answers such as "this wastes money" or "text B is
better". No app and no package uses it yet; the policies (TADP) and the text tests (TADX) will. It has
`"sideEffects": false`, one entry (`src/index.ts`), no `dependencies`, and `src` imports nothing but its
own files. No table, procedure, job, feature key or screen. A **series** is the day points (spending,
impressions, clicks, leads, customers, value) of one campaign, ad or keyword under one `id`. Money is in
minor units; all figures of one call are in one currency; a day is `YYYY-MM-DD`.

The files of `src`:

- `index.ts`: exports by name the nine functions, `DEFAULTS` and the types, nothing else.
- `types.ts`: the types of the contract.
- `defaults.ts`: `DEFAULTS`, the frozen parameters of `pacing`, `waste`, `anomaly`, `fatigue`,
  `compareRates` and `splitBudget`, by function name.
- `check.ts`: the input checks, the limits and the allowed range of every parameter.
- `number.ts`: `round6`, the order of texts, sums of whole numbers, the two-share z and the factor `LIFT`.
- `day.ts`: day numbers and whether a day exists; the only file that may use `Date`.
- `rates.ts`: `totals`, `rates`, `smoothedRate`.
- `pacing.ts`: `pacing`.
- `waste.ts`: `waste`.
- `anomaly.ts`: `anomaly`.
- `fatigue.ts`: `fatigue`.
- `compare.ts`: `compareRates`.
- `split.ts`: `splitBudget`.

The functions (`p` is the whole set of parameters or absent):

| Function | Question | Inputs | The rule that decides |
| --- | --- | --- | --- |
| `totals` | What did a series add up to? | series, `from`, `to` | the sum of every figure over the rows from `from` to `to`, both included; `days` counts the rows found, not the calendar days |
| `rates` | Which shares and costs follow? | a `Totals` | click, lead and customer rate, cost per click, lead and customer, return on spend; `null` for a divisor of 0 or a quotient past the finite numbers |
| `smoothedRate` | What rate to assume with few tries? | hits, tries, prior rate, weight | (hits + weight × prior rate) / (tries + weight); the prior rate when tries + weight is 0 |
| `pacing` | Is the month's spending on course? | limit, spent, day, days of the month, daily budget; `p` | ratio = spent / (limit × day / days); `under` below `under`, `over` above `over`, else `on_course`; today is not one of the days left; a limit of 0 gives a ratio of spent + 1 and `over` only when something was spent |
| `waste` | Does this spend money without enough leads? | spend, leads, target cost; `p` | λ = spend / (target cost × `tolerance`); probability = P(Poisson(λ) ≤ whole leads), summed from ratios of neighbouring terms without `Math.exp`; wasteful when spend ≥ `minSpendMinor` and probability < `alpha` |
| `anomaly` | Does a day stand out from the days before it? | series, metric (`spend`, `clicks`, `leads`, `costPerClick`, `clickRate`), day; `p` | score = 0.6745 × (value − median) / MAD over the `window` days before; `high` at `threshold` or above, `low` at minus `threshold` or below; with a MAD of 0 the score is the threshold when the value is more than half the median away, else 0; `insufficient_data` without a value or below `minPoints` points |
| `fatigue` | Has the click rate of an ad dropped for real? | series, today; `p` | the `recent` days before today against the `before` days before those; tired when both windows have `minImpressions`, the recent rate is at most (1 − `drop`) × the earlier one and z is at most −`z`; today is left out |
| `compareRates` | Which of two shares is better, or is it too early to say? | two `{ tries, hits }`, days running; `p` | in this order: below `minTries`, `minHits` or `minDays`: `insufficient_data` (also after `maxDays`); z ≥ `z`: `b_better`; z ≤ −`z`: `a_better`; days < `maxDays`: `insufficient_data`; size of the difference (against the pooled share) below `sameWithin`: `no_difference`; else `inconclusive` |
| `splitBudget` | How to share a budget among items? | items (daily, min, max, locked, clicks, leads, customers, spend), total; `p` | score = smoothed (leads + `customerWeight` × customers) per click × clicks per spend; wishes rank: total, locked items, min and max, `maxShift`, shares; no share below `floor` (or an even part, when that is less); an item there is no room for gets 0; when there is nothing to learn from, the present proportions stay and no floor applies; locked items above the total throw |

Rules for every function (Q41.203):

- Bad input throws `TypeError`: the function name, then the path of the first bad value, never the value
  itself (`anomaly: series.days[3].clicks`). Inputs are never changed. Unknown members are ignored in
  inputs and refused in `p`, whose members must be its own. Limits include 10^12 per figure
  (`Number.MAX_SAFE_INTEGER` in a `Totals`), 4,000 rows and 1,000 items.
- `round6` rounds to 6 decimals, halves away from zero, never `-0` (from 2^52 / 10^6 on it returns its
  input). Every returned number that is not whole by nature has passed it, at the end of a calculation.
  **Rounded values decide:** a calculated number is compared with a threshold after both sides are
  rounded. `splitBudget` compares its shares unrounded.
- Order: rows are sorted by `day` and items by `id` before anything is added up, by code units, never
  with `localeCompare`; the result of `splitBudget` is sorted by `id`. A day is turned into a number with
  `Date.UTC`; no time zone and no clock takes part.

Same bytes on every machine (Q41.210): `src` may use `+ - * / %`, comparisons, `Math.abs`, `floor`,
`ceil`, `min`, `max`, `sqrt`, `Number.isInteger`, `isSafeInteger`, `isFinite`, `MAX_SAFE_INTEGER`, and in
`day.ts` `Date.UTC` and `new Date(n)`. `test/source.test.ts` refuses every other `Math` member, `**`, the clock, `Intl`, the locale
methods, `toFixed`, `toPrecision`, `sort()` without a comparison, `process`, `globalThis`, `crypto` and
module state that changes.

The tests (`pnpm test packages/ads-signals`):

- Fixed cases in `test/cases/`, run under happy-dom and under node.
- `test/reference.ts` works the expected values out another way, without importing `src` (exact `bigint`
  fractions, `simple-statistics` for median, MAD and the Poisson sum, the promises of a split), and checks
  the cases and 1,000 generated inputs per function.
- Generated inputs (`test/generate.ts`, seed 4106, 10,000 cases per function); `determinism.test.ts` repeats them in
  five ways; 10,000 generated splits are held against the promises of Q41.209.
- `test/golden.json` holds ten blocks of 1,000 cases with one SHA-256 per function; the answers are
  compared under happy-dom, under node and in two child processes with another time zone and locale.
- `imports.test.ts`, `source.test.ts` and `surface.test.ts` guard the imports, the allowed operations and
  the exported names.

## 6j. Understanding tables (track TIMPK)

The design is `docs/design/part-40.md` (14.1 and 14.3). `packages/intake` (`@erp/intake`) takes the tables a
file or a source holds and says what is in them and how they could become records. It is pure and browser-safe
(no Node module, no clock, no randomness, no I/O), has `"sideEffects": false`, one entry (`src/index.ts`, 13
values, `test/surface.test.ts`) and imports only `@erp/money` of the workspace; its packages are `zod`,
`date-fns`, `@date-fns/utc`, `@date-fns/tz`, `libphonenumber-js`, `leven` and `@noble/hashes`. No app or
package imports it yet, so nothing changes for people using the app. The data goes one way: columns (a
`SourceTable`) -> profiles -> matches -> plan -> rows. The types are all in `src/types.ts`; a `Cell` is a text
or `null`.

- `assertTable(table)`: throws a `TypeError` naming the first broken rule of the table shape (column names not
  empty and not repeated, every row as long as the columns, every cell a text or `null`); the message holds no
  cell.
- `detectColumns(table, { sampleRows })`: one `ColumnProfile` per column (kind, confidence, format, at most five
  examples), judged on the cells alone, at most 1,000 filled cells spread evenly over the table unless
  `sampleRows` says otherwise. The narrow kinds are tried first. Yes/no, addresses, telephone numbers, dates,
  numbers and amounts need 95 % of the sample; one cell over 255 characters or with a line break makes a text
  column `longText`. A decimal or group sign the cells leave open is left out. Day or month first is not left
  out: `format.date` is then day first and `format.dateAlternatives` lists every order that fits, so a caller
  that reads `date` alone reads a guess.
- `loadDictionary(languages)`: the headers of the named languages by concept (`dictionaries/en.json`,
  `sv.json`), frozen; a language without a file adds nothing.
- `normalizeHeader(text)`: lower case, accents folded, every run of anything but letters and digits one space,
  trimmed.
- `matchHeaders(profiles, target, dictionary)`: which field each column fills and why: the key or a label
  (score 1), a concept of the dictionary (0.9), a misspelling of a key or label (at least 0.85 alike, scored
  0.8 x the likeness), and for a column without a header alone the one free `email`, `phone` or `url` field of
  its kind (0.6). A field goes to one column; a tie, a field that is not writable and a header that nobody
  knows leave it open.
- `rankTypes(profiles, targets, dictionary)`: the types by the mean score of the columns with data, best first,
  ties in the order given.
- `planSchema`: the zod shape of an `IntakePlan` (version 1), strict at every depth, with its limits (50
  objects, 200 fields, 2,000 map entries, 524,288 bytes of JSON). The `path` of its errors holds the keys of
  option maps, which are texts of cells, so nobody logs it.
- `planIssues(plan, { tables, targets })`: what is wrong with a plan against the tables and the workspace, each
  `{ path, code, level }` in the order of the plan; two codes are warnings (`required_not_mapped`,
  `column_not_used`). Its paths hold no cell.
- `loadOrder(plan)`: the sources in levels so that every reference points to an earlier level; a reference of
  an object to itself is filled later. Objects in a cycle, and those that point to them, are one last level
  without that promise; `planIssues` reports the cycle as an error.
- `applyPlan(object, columns, row, { defaultCountry, defaultCurrency })`: one row under one object of a plan:
  the values, the issues and whether the row is skipped. It runs the fourteen transforms of
  `src/transforms.ts` and never throws for a plan that passed `planSchema` and any row. What it prepares is
  cached by the `object` and `columns` passed, so both are read as fixed; a changed plan is passed as a copy.
- `proposePlan({ tables, targets, dictionary, hints, types })`: a valid plan and the `open` questions, without
  the AI. A table gets a type when its best score is at least 0.45 (`MIN_SCORE`) and at least 0.05 above the
  second (`MIN_MARGIN`, both in `src/propose.ts`), also with every key, label and concept counted alike and
  without a bare `Name` column. `types` (table name to the `typeKey` of a target) gives a table its type, so
  that a caller that knows it does not write the rules again; an unknown one is reported open as
  `type_unknown` with `given`. A date whose order cannot be told is mapped day first and listed open as
  `date_order`: the caller asks before it imports. References, choices, currencies, dates, new fields (only with
  `allowNewFields`) and the size of the plan follow from there.
- `tableSignature(table)`: the normalized column names, sorted, one a line.
- `signatureHash(signature)`: its SHA-256 in hexadecimal, so that a file seen before is known again.

What stays open on purpose: a column that could be two things, full names in one column (rules do not split
them), a type that no score settles, and references without one target. A question costs a person less than a
wrong value. The package holds no word of a template (M15): targets, their labels and their concepts come from
the caller, and the dictionaries hold general words.

Tests (`pnpm test packages/intake`): fixed cases per part, 61 fixture tables (a third of each group held out)
and 21 fresh tables made without sight of the code, generated rows and tables that must never throw, and hostile
inputs (`test/edge.test.ts`). KPIs: KIMP2a (column kinds), KIMP2b (mapping by rules) and KIMP9 (never throws),
computed by `pnpm exec tsx tools/kpi/intake.ts`.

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
- Org units and groups (track T12B): the browser-safe `@erp/permissions`
  (`packages/permissions/src/org.ts`: `ORG_UNIT_KINDS` and the types) and `@erp/permissions/server`
  (`listOrgUnits`, `saveOrgUnit`, `getMembership`, `setMembership`, `listGroups`, `saveGroup`,
  `setGroupMembers`, `removeOrgMember`; `setMembership` may save the user's groups in the same
  change; `listGroups` gives member ids only on request). Each write is one `commitChange` with its
  event `org_unit.changed`, `org_membership.changed` or `user_group.changed`; the closure is kept
  under a per-tenant advisory lock. `getUserAttributes(db, userId)` gives a user's units, units
  below, groups, colleagues and primary unit, each list stopping at 10,001 entries;
  `createAttributeCache` caches it like the role cache (30 s, at most 10 000 entries). Nothing in
  a policy reads these attributes until T12C. The procedures `org.*`
  (`packages/api-contract/src/contract/org.ts`) sit behind the feature key `org.units`: the lists
  answer any member, the rest need the grant `manageMembers`. The pages are
  `/settings/organisation` and `/settings/groups`.
- Scopes and link rules (track T12C; the full subsections come with T12CS15): from T12C on, a
  policy reads those attributes. A role condition may name `user.orgUnits`, `user.orgUnitsBelow`,
  `user.groups`, `user.colleagues` and `user.primaryOrgUnit` (`packages/permissions/src/vars.ts`,
  replaced by the ids before the condition is checked), and an action rule may carry
  `via: [{ field }]`, a link through a reference field to the records the target type's read rule
  allows (one step, compiled inside the store by `packages/records/src/store/condition.ts`).
  `loadAccess` (`packages/config/src/server/loader.ts`) loads the attributes only when
  `roleVarsUsed` finds a live role with a variable, through the attribute cache (30 s; a test
  injects it with `AppDeps.attributes`); `permissionsVersion` (`packages/server/src/context.ts`)
  hashes the role ids, the configuration version and `attributesHash`, so a change of units or
  groups reaches the answers and the client within 30 s. `config.resolved` gives a scoped or
  linked action as `{ allow: true, opaque: true }` and never names a unit id. The record field type
  `orgUnit` with `orgUnitDefault: 'creator'` fills a new record with the creator's primary unit.
  A record outside the member's scope is answered as one that does not exist: `records.list`
  leaves it out and `records.get` gives `null`; a create or an update whose new row leaves the
  scope is `FORBIDDEN`. The path from a published configuration to a scoped list through the API
  is proven by `packages/server/test/procedures/access-scopes.test.ts` (T12CS13).
- Service policy and cover (track T08C): `buildServicePolicy` and `coverIssues` of `@erp/permissions`
  (`packages/permissions/src/service.ts`, permissions.md §2.11 and §2.12) are described in section 8,
  "Workflows in the configuration (track T08C)".

The org-unit closure statements of `packages/permissions/src/server/org.ts` read the subtree once (uncorrelated `array(select …)`, materialized CTEs, one statement for the four checks before a save), because a move cost the square of the tenant's closure rows (track TFX1).

### Scopes and link rules (track T12C)

Pinned by `docs/contracts/permissions.md` §1.3, §1.5, §2.1, §2.2, §3.2, §4.2, §4.3, §7.3 and §7.5, and by
`docs/contracts/records.md` §3.4. The bullet "Scopes and link rules (track T12C; ...)" above is the
short form of this subsection.

- Role variables (`packages/permissions/src/vars.ts`, pure and browser-safe). `ROLE_VARIABLES` lists
  the five variables and nothing else names them: `user.orgUnits`, `user.orgUnitsBelow`,
  `user.groups` and `user.colleagues` (lists, usable only as entries of the right side of `in`,
  `hasAny` or `hasAll`) and `user.primaryOrgUnit` (a value, usable as any value operand). A variable
  never stands on the left, and an unknown `user.*` name is refused; each misuse is a `RoleVarsError`
  (`unknown_variable`, `misplaced_variable`, `too_many_ids`). `expandRoleVars(when, attrs)` replaces the
  variables by the ids in the raw JSON before `parseExpr`, so the condition format stays at version 1
  and the store never sees a variable: an empty list makes its node false, a list longer than 200 is
  split into chunks of 200 under an `or`, and all variables of one condition together may bring at most
  `ROLE_VARS_MAX_IDS` (10,000) ids. `parseRoleCondition(when)` is what configuration uses: it expands with
  placeholder ids (once, once chunked, once with nothing) and parses, so a condition that would be
  refused at run time is refused at publish. `usesRoleVars(when)` says whether a raw condition names a
  variable.
- The null rule. A null `user.primaryOrgUnit` and an empty list give their node the value records.md
  §4.5 gives a null operand (`eq` false, `ne` true, `in` an empty list false). `expandRoleVarsChecked`
  (added by T12CS12) is what `buildAccessPolicy` uses: it gives the same answers, but a comparison that a
  null or an empty attribute decided is also kept inside an always-false branch
  (`or [<root>, and [<kept nodes>, or []]]`), so the store's type check still runs on it and
  `not (<reference field> lt user.primaryOrgUnit)` is refused for a member without a unit as it is for
  one with a unit. The form is one level deeper; a run-time condition that this makes too deep or too
  large is refused, which allows less and never more.
- `PolicyUser` (`packages/permissions/src/contract.ts`) is `{ id, orgUnits?, orgUnitsBelow?, groups?,
  colleagues?, primaryOrgUnit? }`; the attributes are the type `UserAttributes`
  (`packages/permissions/src/org.ts`) read by `getUserAttributes` (`packages/permissions/src/server/org.ts`).
  `buildAccessPolicy(roles, user)` expands every condition with them before checking it. Absent
  attributes count as empty lists and a null primary unit; an attribute that is present but not of its
  type refuses every condition that names a variable. A condition that is refused after expansion allows
  nothing for that action (permissions.md §2.6); the other roles still count. Without attributes, a role
  without a variable gives what it always gave.
- Link rules (`via`). An action of a role may carry `via: [{ field }]`, 1 to 20 entries, each naming a
  `reference` or `multiReference` field of the rule's own type; a malformed `via` allows nothing.
  `buildAccessPolicy` unions the `via` entries of the roles into branches `{ field, when? }` on the action
  of the `TypePolicy`, beside the unioned `when` (a rule with branches always has a `when`). The record
  store compiles a rule as "`when` or any branch" in `packages/records/src/store/condition.ts` (`access.ts`
  and `get.ts` call it): a branch holds the records whose field points at a record of the target type
  that the same user's read rule of that type admits. It follows exactly one step: the target's own
  branches are not followed, so there is no chain and no cycle. A target type whose read rule allows
  nothing gives a false branch; more than 20 branches never allow. Reads (`list`, `get`, `getMany`,
  `totals`, `labels`) and writes (`create` and `update` on the new row, `update` and `remove` on the
  stored row) apply branches as they apply `when`. A record outside the scope is answered as one that
  does not exist: `records.get` gives `null` (status 200) and `records.list` leaves it out.
- The readers of a policy outside the store treat branches as follows. `intersectPolicies` intersects the
  `when` and the branches of an action (a rule with `via` and no `when` is read as a false `when`).
  `buildServicePolicy` rewrites only a condition that `parseRoleCondition` accepts, and any other allowing
  action becomes `{ allow: false }`. `coverIssues` and the publish check judge a role's conditions and
  `via` entries against the holder's own rule and attributes, and the field a branch goes through is
  always judged against the holder's visible fields. The resolved configuration (`config.resolved`,
  section 8) gives a scoped or linked action as `{ allow: true, opaque: true }` and never names a unit
  id. A preview as roles carries no branch.
- The attribute cache. `loadAccess` (`packages/config/src/server/loader.ts`) reads attributes only when
  `roleVarsUsed(stack)` finds a live role with an allowing action whose raw `when` names a variable; the
  flag is computed once per configuration version and tenant. Otherwise nothing is read and an ordinary
  request runs no extra statement (counted by `packages/server/test/request-path/access-attributes.test.ts`).
  The attributes come from `holderAttributes` through one process-wide `createAttributeCache` (30 s, at
  most 10,000 entries, keyed by tenant and user; a test injects another with `AppDeps.attributes`).
  `attributesHash` (`packages/server/src/context.ts`) is the hex sha256 of the five values, `''` when none
  were read; `permissionsVersion(roleIds, configVersion, attrsHash)` includes it only when it is not
  empty, so a tenant without variable roles keeps its number and a change of someone's units reaches
  their answers and their client within 30 s. `withAccess` also passes the primary unit to the store as
  `actorOrgUnitId`.
- Roles per user. `setUserRoles(db, actor, userId, roleIds, { max? })` has no cap of its own; a caller
  passes `max` to refuse more. `members.setRoles` and `members.invite` check the limit `roles.perUser`
  (`ROLES_PER_USER_KEY`, default 200, `rolesPerUserLimit(limits)` in `packages/permissions/src/contract.ts`,
  read from the tenant's `ctx.limits`; staff raise it with `overrides.setLimit`) and refuse with
  `out_of_range`. `USER_ROLES_MAX` (20) stays exported, marked deprecated.
- The feature key `access.rules` (`packages/config/src/features.ts`, off unless granted) governs the
  authoring of these rules, not their effect: without it `builder.draftApply` refuses an operation that
  adds or changes a role variable, a `via` entry, an `orgUnit` field or its `orgUnitDefault`
  (`accessRuleUnits` in `packages/config/src/access-rules.ts`); what is published applies whatever the key.
- Proof: `packages/permissions/test/vars.test.ts`, `policy-vars.test.ts`, `policy-via.test.ts`,
  `harden-scopes.test.ts`, the scope matrix `packages/permissions/test/matrix/scopes.test.ts` and
  `scopes-table.test.ts` (its own reference model in `scopes-oracle.ts`, read by K2), `packages/records/test/via/` and
  `packages/server/test/procedures/access-scopes.test.ts`. The role editor's scope picker is not built yet
  (`autobuild/UI_DEFERRED.md`); until then a scoped role arrives through a template or `builder.draftApply`.

### Tags, named actions and the delegation rule (track T12D)

Pinned by `docs/contracts/permissions.md` §1.3, §1.4, §2.2, §2.9 to §2.14, §3.11 and §7.3,
`docs/contracts/records.md` §3.1, §3.4, §6.2 and §6.16, and `docs/contracts/configuration.md` §2.3,
§2.8, §3.6, §5.8, §7.3, §7.14, §7.15 and §8.3. No migration and no online step.

The first bullets of this section name four actions and three files of the store that enforce them.
Since this track there are also named actions, and a fourth file,
`packages/records/src/store/actions.ts`.

- **Tags.** A field body may carry `tags` (at most 20, `TAG_PATTERN`; `personal`, `financial` and
  `secret` are built in). `toSchemaView` gives a computed field its own tags and those of every field
  its formula reads (`withComputedTags`, `packages/records/src/formula/classify.ts`); a formula that
  cannot be planned gets every tag.
- **Tag rules.** A role may carry `tagRules` (all types) and `TypeRule.tags` (one type), each
  `hidden` or `readonly` per tag. `expandTagRules` (`packages/permissions/src/tags.ts`, pure) turns
  them into `fields` entries before the policy is built, the stricter winning, so the policy, the
  store and a later tagged field need nothing more. It runs in `rolesOf`
  (`packages/config/src/format/stack.ts`) on the request path, and in `roleDefOf`
  (`packages/server/src/workflows/publish-check.ts`) in the publish and upgrade checks of workflows;
  only `storedRoleDef` gives a role with its tag rules as stored. It fails closed: a role that still
  carries tag rules allows nothing in `buildAccessPolicy` and is covered by nobody (`covers`).
- **The caches.** `heldRolesOf` (`packages/config/src/server/loader.ts`, T12DS02a) keeps the expanded
  roles per loaded stack and role set (at most 500 sets). `requestSchemaOf` (same file, T12DS11) keeps
  one frozen schema view per published version for stacks with tags and computed fields, so the
  computed-tag union is planned once. The view depends on no user and no role.
- **Previews.** Policy, schema and attributes come from the published version, in a preview too
  (configuration.md §8.3).
- **Named actions.** `TypeRule.actions` holds finer rights per type (at most 20 keys,
  `NAMED_ACTION_PATTERN`, none of the four), `TypePolicy.actions` their union over the roles. An
  absent `export` is the role's `read`; any other absent key allows nothing.
  `store.allows(typeId, action, recordId?)` and the `action` of the store's `list` answer them with the
  same conditions and branches as the four actions; a named action always needs `read` too.
- **Where `export` is checked.** `records.exportCsv`; `print.render`, `print.outputDownload`,
  `print.outputAttach` and the render job; `renderEmailTemplate`; report files (`packages/server/src/reports/export.ts`).
  `print.render`, its job, `renderEmailTemplate` and report files ask a store built with `exportAccess` under `actionPolicy`
  (§2.13); the CSV lists with `action: 'export'`; the other two ask `store.allows`.
  `print.preview` is a read. The browser PDF reads `access.export` of `config.resolved` and prints no
  record where it is refused or opaque; the server cannot tell it from a read.
- **`covers`** (`packages/permissions/src/delegation.ts`, permissions.md §2.14, pure): may the holder
  of these roles hand out that role. Grants, each action and named action, and the visible and writable
  fields after tag expansion; conditions and branches are compared as written, never by meaning. Each
  refusal is a reason `exceeds_own_rights` with a path (`grants.*`, `rules.<type>.<action>`,
  `.fields.<id>`, `.actions.<key>` or `tagRules`).
- **Where it is checked.** `members.invite`, `members.setRoles` and `members.remove`: every role added
  and every role removed, against the published roles (`exceeds_own_rights` at `roleIds.<id>`; a
  removed role that is no longer live is free; a support session is judged as its member). An invitation
  is judged again when it is accepted (`packages/server/src/delegation.ts`, `auth/instance.ts`) and
  cancelled when its inviter no longer covers its roles (audit row `invitation.cancel` with `reason`
  `exceeds_own_rights`). Publish and rollback: what every new, changed or removed role gives after and gave
  before (`roleDelegationIssues`, `packages/config/src/delegation-check.ts`, at `objects.<id>`), and every
  role with a condition over a field whose formula, or what it reads, the write changes
  (`changedFieldValues`), not for the staff API. On a record
  type that the same publish creates, that no version ever held and nobody else wrote a record of
  (`neverHeld`, `typesWrittenByOthers`), `config.edit.data` counts as the four actions.
- **`last_admin`.** Nobody may leave a workspace without a member who holds `manageMembers`: decided on
  assignment, removal and publish under one lock per tenant (`lockRoleAssignments`,
  `membersHolding`). Under the same lock roles are written only for a membership that exists
  (`packages/server/src/auth/left-roles.ts`).
- **`access.explain`** (`packages/server/src/access-explain.ts`): grant `manageMembers`, feature key
  `access.explain`, which starts off. It answers from the member's own `loadAccess` and stores, per
  role and in total. It never names what the asking admin cannot see: such a field is `field: null`,
  an unseen record's id in a condition is `null`, and `holds` and `record.visible` are `null` when
  something the admin cannot see decides them.
- **Proof.** The three matrices `packages/permissions/test/matrix/tags.test.ts`, `actions.test.ts` and
  `delegation.test.ts` (read by K2), `packages/config/test/field-tags.test.ts`, `tag-rules.test.ts` and
  `publish-delegation.test.ts`, `packages/server/test/procedures/members-delegation.test.ts`,
  `publish-delegation.test.ts`, `access-explain.test.ts` and `access-t12d-flow.test.ts`. The screens
  (tag and action editors, "Check access") are not built (`autobuild/UI_DEFERRED.md`).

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
  published stack with `previewDoc(published, draft)` as its document. Either is only what is
  drawn (pages, navigation, home page, views): `schema`, `policy`, `attributes` and the record
  types, roles and grants of `config` come from the published version (`resolvePreview` in
  `packages/config/src/resolve.ts`). `drawn`, given for a preview only and used by
  `config.resolved` only, is `config` with the fields only the draft has, marked `unpublished`,
  and the views that name them. With `readOnly`, `loadAccess` returns
  `readOnlyPolicy(policy)`; only `live` with `config.publish` is not read-only. A preview as roles
  (`preview.asRoles`, from the header `x-config-preview-roles` with the feature
  `builder.role_preview`, T04S04) resolves the configuration as the live roles named and
  returns `readOnlyPolicy(intersectPolicies(<own policy>, <their policy>))`, both as published
  (a role only the draft has allows nothing), whatever `live` says.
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
- **How a template change reaches tenants** (track T11E): a change is made as a new published
  template version, either with the template editor or with a change set, which applies one list
  of draft operations to several templates and publishes a version of each. A rollout then moves
  the tenants pinned to the template to that version in waves, calling `applyUpgrade` for one
  tenant at a time, and stops itself when a wave goes wrong. The procedures `upgrades.*` stay for
  one-off upgrades of up to 100 tenants. Both are described in "Rollouts in waves and change sets
  (track T11E)" at the end of this file.
- **Formats.** `migrateConfigDoc` runs on every read. Every published `schemaVersion` keeps
  fixtures under `packages/config/fixtures/v<n>/`, and the fixture suite opens all of them.
  (Format 2 since part 4, `fixtures/v2/`: section "Part 4 (track T04): one app per role".)
- The CRM is `templates/crm/` (`template.json` and `objects/*.json`) and nothing else.
  `pnpm seed:templates` (`tools/seed/templates.mjs`) creates each template under `templates/`
  through the template store and publishes a new version only when its content changed.

### Workflows in the configuration (track T08C)

A workflow is a configuration object. `OBJECT_KINDS` of `@erp/config` holds the kind `workflow` after `theme`, and the page action `runWorkflow` is the seventh action (`ACTION_KINDS` held six since `openModal`). Both are format 2 and carry no new version, so no stored document changes. The body of a workflow is `workflowBodySchema` of `@erp/workflow` (`workflowObjectBodySchema` in `packages/config/src/format/schema.ts` types it as `WorkflowBody`), and `objectBodySchema` of `@erp/api-contract` tries it before the theme's form, which would strip a workflow body to `{}`. Workflows are not in the result of `resolveConfig`. A template change reaches a tenant through patch units, one per step: `/name`, `/description`, `/enabled`, `/trigger`, `/runAs` and `/start` each whole, `/steps/<step id>` for one step, and `/steps` whole when the steps stand in another order, so a tenant's change to one step does not collide with a template's change to another and `start` moves apart from the steps.

The draft check is in `packages/config/src/workflow-check.ts`, the only file of `@erp/config` that imports the formula parser and checker (`@erp/formula/parse` and `check`). `stackIssues` reports for each live workflow, at `objects.<id>`, the codes `invalid_formula`, `invalid_workflow`, `run_as_required`, `start_missing` and `trigger_needs_type`, so a draft with a broken workflow shows it and cannot be published. The formulas are checked with the rules of the purposes `condition` and `value` of `planFormula`; a test compares them. The result is cached by the canonical JSON of the schema view, then by that of the body with the sorted ids of the fields hidden from the user, at most 500 entries. `workflowEnv` (`packages/server/src/workflows/env.ts`) gives the type environment of a formula at a place of a workflow from the same scope, so the draft check, `workflows.check` and the engine of track T08E agree on what a formula may name.

A run as a service role has no user. `buildServicePolicy(roles)` (`@erp/permissions`, permissions.md §2.11) gives the policy of such a run: that of `buildAccessPolicy` with every condition on `user.id` replaced by the constant that allows least where it stands, so it never allows more than any one user holds. `coverIssues(holder, role)` (§2.12) lists why a holder does not hold all of a role: a grant, an action, a hidden or a read-only field. Part 12 replaces the body of `coverIssues` and keeps its name and its result.

`publish` and `rollback` of `@erp/config/server` take the check `workflowPublishIssues` (`packages/server/src/workflows/publish-check.ts`) and run it inside the write's `validate`, under the lock, with the published and the new stack and the acting user's role ids read in the same transaction, so nothing is written on a refusal. The holder is the acting user in the published configuration, never `ctx.policy`, which a preview header replaces. A new or changed workflow, or one whose service role changed, is `run_as_exceeds` when the holder does not hold all of its role or a condition of that role names a field hidden from the holder (`hiddenFor(holder)(typeId, fieldId)`, one predicate shared with `workflows.check`), and `invalid_formula` when a formula names what the holder cannot see; an unchanged workflow is `invalid_formula` too when the write's schema change makes a formula name such a field. `too_many_active` (path `objects`, message `workflows.active`) is reported for everyone when more enabled workflows are live than the limit `workflows.active`, default 50. A template workflow is exempt when neither it nor its service role has an entry in the tenant document, and a staff actor (`actor.staffId` set) is exempt from everything but the limit. `upgrades.rollback` of staff has no check.

The grant `config.edit.workflows` opens draft operations on workflows (`grantOfKind` and `forbiddenOp`), the procedure `workflows.check` and the procedures `connections.*`; `customize` implies it. Five feature keys, all off for a tenant until granted, gate the rest: `workflows.core` (the kind, the check, the editor), `workflows.schedule`, `workflows.incoming`, `workflows.approvals` and `workflows.connectors`. `workflows.check` (`packages/server/src/procedures/workflows.ts`, feature `workflows.core`) takes `id` and `body` and answers `{ issues, features }`: the formula and tree issues with paths and character positions against the caller's draft, with the record types and fields hidden from the caller answered as missing ones, and the feature keys the body needs that are off. It writes nothing.

`packages/config/package.json` has `"sideEffects": false`. The client shell must not hold the formula parser: a static import of it from `@erp/config` raised the shell from 278.16 kB to 317.94 kB gzip. With the flag the bundler drops `workflow-check.ts` from the shell, because nothing the first load imports calls it, and `tools/bundle/report.mjs` refuses a shell that holds the parser (`parserInShell`). Nothing changes on a screen in this track: the editor is track T08D and the engine track T08E.

### The workflow editor's logic (track T08D)

Track T08D built, in chain B (18 December 2026), only the logic under the deferred workflow editor; its screens wait for the owner's mockups (`autobuild/UI_DEFERRED.md`, old T08DS01 to old T08DS09; builder rule 16). No screen, page, block visual, catalog text, browser test, API procedure, table, migration or feature key was added. Everything below is pure, proven by unit tests, and reuses what `@erp/workflow` (T08B) and the builder already had.

The model of a workflow is on the subpath `@erp/workflow/editor` (`packages/workflow/src/editor/index.ts`, entry `./editor` in `packages/workflow/package.json`), not in the stable entry: the public names of `@erp/workflow` are stable from T08B (design part 8, section 10.2; the list of 4.2a), pinned by `packages/workflow/test/exports.test.ts`, so the editor model may grow without touching that contract. The subpath holds explicit named exports only, never `export *`. All of `packages/workflow/src/` is browser code; the dependency-cruiser rule `workflow-browser-core` refuses a Node built-in there.

The lane model (`src/editor/tree.ts`): `workflowTreeLanes(body)` draws the top lane from `start` and, under each branching step, one headed lane per outcome of `outcomesOf` (`then`/`else`, `approved`/`rejected`), each a chain of `next`. A lane member is `WorkflowTreeLaneMember` (`start` or an outcome other than `next`). A branching step has no `next`, so it is always the last card of its lane, and a lane ending in one is not `open`. The edits `workflowTreeInsert` (at a `WorkflowTreePosition`), `workflowTreeMove` (up or down within its lane) and `workflowTreeRemove` (a step with its lanes, returning the removed ids depth first), with the preview `workflowTreeRemoval` (the ids a removal would take, for the count the confirmation shows), keep one promise: an edit of a body whose `treeIssues` is `[]` returns a body whose `treeIssues` is `[]`, or it is refused and changes nothing. They are correct by construction and do not check their own result; 20 chains of 50 seeded random edits (`test/editor/tree-random.test.ts`) check them against `treeIssues`. An input that is not a tree (a failed `workflowBodySchema` parse or any tree code of `bodyIssues`) is refused as `not_a_tree`; other issues of the input (a name, an empty formula of a fresh step) do not stop an edit. The refusal codes are `not_a_tree`, `unknown_step`, `unknown_lane`, `bad_position`, `lane_closed`, `too_many_steps`, `duplicate_step`, `invalid_step`, `name_taken`, `unknown_name`, `name_in_use` (with the `steps` that use the name), `at_edge` and `branch_last`. A branching step inserted mid-lane adopts the rest of the lane under its first outcome; a move never passes a branching step.

Starting points and starters (`src/editor/starters.ts`): `workflowStarterBody(kind, input)` gives the body of one of the five `WORKFLOW_STARTER_KINDS` (record created, a field changes, schedule, button, outside call): its trigger, `enabled: false`, no steps and no `start`, or `null` when an input is missing or the body would not pass `workflowBodySchema` and `treeIssues`. A schedule starts daily at 08:00 in the given time zone. `workflowStarterStep(type, input)` gives the fresh step "Add step" inserts for every type of `stepTypes()`, without links or `saveAs`. Names and texts always come from the caller. `workflowDuplicateBody(body, newId, name?)` (`src/editor/duplicate.ts`) copies a body with a fresh id from the injected id function for every step, links and `start` remapped, the tree kept and the copy disabled. `workflowScheduleNextRuns(trigger, after, count = 5)` (`src/editor/schedule.ts`) is `nextRunAt` applied repeatedly, with no second schedule calculation. `workflowStepTypesOffered(features)` and `workflowStarterKindsOffered(features)` (`src/editor/offers.ts`) read the tenant's feature keys through `workflowFeatureUnits`; nothing is offered without `workflows.core`.

The builder's side is `packages/builder/src/workflow-editor/` (plain `.ts`, no React, no catalog text):

- `ops.ts`: the draft operations of kind `workflow`, `workflowAddOps`, `workflowUpdateOps`, `workflowRemoveOps` and `workflowDuplicateOps` (a copy through `workflowDuplicateBody`), sent through `DraftStore.applyOps` and `DraftSource.apply` (`builder.draftApply`) with the draft's `rev` as `expectedRev`. The key rule: `workflowKey` slugs the English name (`workflow` when there is none) with the tenant prefix, made free among `workflowTakenKeys` (keys are unique per kind), and falls back to `<prefix>workflow_<last 8 hex of the id>` when the key would not fit `KEY_PATTERN`, as `roleKey` does.
- `list.ts`: `workflowObjectsOf` (the live workflows by key, then id) and `workflowListRows` (id, key, name, enabled, the trigger's key facts `WorkflowTriggerFacts`, step count, issue count and codes).
- `button.ts`: `workflowButtonChoices(objects, blockTypeId)`, the button workflows a block can run (no type, or the block's type), each with `takesRecord`; `workflowRunAction(choice, recordId?)` builds the existing `runWorkflow` action of `packages/runtime/src/actions.ts` and leaves out the record operand for a workflow without a type, which `workflows.start` would refuse.
- `issues.ts`: `workflowDraftIssuesById` groups draft issues by live workflow, and `workflowIssuePlaces` places a body's issues at the workflow, its trigger or a step. `workflowValidationIssues(error)` reads the issues of a `VALIDATION` error from `source.publish`, and `workflowPublishRefusals(issues, objects)` reads them into `WorkflowRefusals`: per workflow the code, the missing rights of `run_as_exceeds` as `WorkflowMissingRight` data, the body paths of `invalid_formula` and `missing_ref`, an `unreadable` flag, and `tooManyActive` for `too_many_active` at `objects`. The refusals are read from the `message` JSON that `packages/server/src/workflows/publish-check.ts` writes; the builder mirrors its shapes (and `CoverIssue` of `@erp/permissions`) as local types, and `packages/server/test/workflows/publish-refusal-reader.test.ts` feeds the reader the real check.

The draft issues of a workflow are only at `objects.<id>` (the draft check and the publish check write there; a publish refusal is exactly `objects.<id>`, a draft issue may be below it). The place of a step inside the body comes from the issue's body path (`steps.<step id>…`, `trigger…`), never from a second path scheme.

### Views in the configuration (track T09B)

A view is a configuration object: a saved filter, sort, set of columns, grouping and measures over one record type. `OBJECT_KINDS` of `@erp/config` ends with `'view'` after `'workflow'`; its body is `ViewBody` (`name`, `typeId`, and optional `filter`, `sort`, `columns`, `groupBy`, `thenBy`, `measures`, `roles`), checked by `viewObjectBodySchema`. The references of a view (`typeId`, every field in its filter, sort, columns, grouping and measures) are listed by `refsOf` and `viewFieldRefs`, so an unknown or removed reference is refused like any other. The issue code `invalid_view` has five messages (`VIEW_ISSUE_MESSAGES`, checked in this order, the first kept per path): `field_of_other_type`, `measure_needs_number`, `not_groupable`, `not_sortable`, `group_without_measure`. The draft grant for the kind is `config.edit.pages` (`grantOfKind('view')`); a view is a feature of its own: the key `views.core` (starts off), and `featureIssue` of `builder.draftApply` refuses an add, update, remove or restore of a view for a tenant without it, through the same `touches(op, kind)` rule as theme and workflow.

The result carries `ResolvedConfig.views?: ResolvedView[]` (the body without `roles`, with `id` and `key`), by key then id, absent when none is kept and when `views.core` is off. The keep rule (configuration.md section 5.11): a view is kept for a user when its record type is kept for them, every field it names is one of that type's visible `fields` (or a system field), and its `roles`, when given, meet a role the user holds. A view that names a field hidden from the user is dropped whole, so it cannot tell them the field exists.

In the runtime, `expandView` (`packages/runtime/src/data/views.ts`, pure) turns a view and a block's query into the ordinary `records.list` or `records.totals` query: the view's `typeId`, `sort`, `groupBy` and `measures`, with the view's filter and the block's own filter joined by `and` (the block's filter is already bound to the page scope by `bindScope`). `useView(viewId)` of `@erp/blocks` gives the resolved view or null. `useRecords` and `useTotals` accept `ViewRecordsQuery` and `ViewTotalsQuery` (`{ viewId, filter?, limit? }`); a `viewId` that is not in the resolved configuration answers the error `NOT_FOUND` with reason `view_unavailable`, never a fallback query. The server gains no path: the expanded query runs through `records.list` and `records.totals` with the viewer's permissions and the same hidden-field rules.

## 9. Blocks and runtime

```ts
// @erp/blocks
interface BlockDefinition<S> {
  type: string; version: number; feature: FeatureKey
  settings: z.ZodType<S>                              // forms are generated from it
  migrate(settings: unknown, fromVersion: number): S
  data?(settings: S, scope: Scope): DataNeed[]        // each need names source: 'records'
  // also: data?(settings: S, scope: Scope, recordTypes?: readonly ResolvedRecordType[]): DataNeed[]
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
// PrintContext.list?(query: RecordsQuery): readonly RecordRow[]   // filled by the print path from a printing block's list needs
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
- The standard set also holds `calendar` (feature `calendar.view`, off): month, week and agenda
  views of up to three record types, each placed by a date or date-time field; a move goes
  through `updateRecord` with the record's version; the views are a `role="grid"` with a keyboard
  model; in print it is an agenda table. Block `form` takes `defaults` (applied on create to
  fields without a value; `{ value }`, `{ var }` or `{ field }`; a value of the wrong type is
  ignored). `BlockDefinition.data` takes the optional `recordTypes`, and `PrintContext` the
  optional `list(query)`, which the print path fills from a printing block's list needs.
- Settings schemas label every property for the generated settings form: `title`,
  `x-label` (a catalog key `records:<type>.settings.<key>`) and, where the type alone is not
  enough, `x-widget`: `recordType`, `field`, `expression`, `operand` or `markdown`.
- The block `calendar` is registered with `registerStandardBlocks` (`packages/blocks/src/blocks/calendar/`); its component loads on demand, so the shell grows only by its definition.
- An unknown block type, a failed `migrate`, a failed lazy load or a render error shows a
  placeholder block; the rest of the page keeps working. A block whose feature the tenant
  lacks renders nothing.
- Each app composes its registry: the client registers the standard blocks; the admin app
  registers the standard blocks plus `registerStaffBlocks` from `blocks-staff` once it shows
  pages.

The board's keyboard sensor (`packages/blocks/src/blocks/board/keyboard.ts`) listens for arrow keys from the lift, not a task later, and the builder draft store (`packages/builder/src/store.ts`) adopts a loaded draft only when its `rev` is not lower and sets its base with the state, because a lost key and an edit right after a save each undid the user's step (track TFX1).

### Device copy (track T13A)

With the feature `device.copy` (off in every plan) a warm start shows the last screen from a sealed
copy kept in the browser. Design: `docs/design/part-13.md`; the copy rule is `docs/contracts/permissions.md` §5.3.

Browser side, `packages/runtime/src/device/` (the files `format.ts`, `crypto.ts`, `idb.ts`,
`store.ts`, `persist.ts`, `boot.ts`, `live.ts`, `index.ts`):

- The IndexedDB database is `erp-device` version 1 with two stores, `profiles` (one row per
  address, user and tenant: `<tenant id>:<user id>`) and `entries` (one row per stored answer).
  `DEVICE_FORMAT` (1) is in every profile; a profile of another format is wiped.
- What stays readable on disk: a profile's name, store id, format, branding, times and byte count;
  an entry's kind (`me`, `config`, `list`, `record`, `labels`), type id, sizes, times and the two
  version numbers. The query key, the rows, the sealed index and the last screen are sealed with
  AES-256-GCM (additional data names the profile and handle); an entry's key in the database is an
  opaque random handle. Nothing is kept in `localStorage` or `sessionStorage`.
- `persistQueries(client, store, rules)` follows the query cache and writes successful answers,
  at most every 2 seconds, with the versions and the type digest they were taken under. Never
  written: totals and every other key, values of `offDevice` fields, an entry above 1 MB, a list
  whose first page has over 100 rows (a list stores its first page only), anything of a preview
  client or while a change of the type is pending. The store holds at most 25 MB
  (`DEVICE_CAP_BYTES`) and evicts the least recently used entries; the sealed index lists at most
  1,000 (type, id) items over 20 types.
- `bootDevice` opens the profile, sends the sealed index to `device.open` (2 seconds; 2.5 seconds
  for the whole start) and answers a `DeviceBoot` or null (today's start). `DeviceBoot.hydrate(client)`
  puts into a query client the `me`, the configuration (only when `configVersion`,
  `permissionsVersion` and the features equal) and every entry whose ids came back `same` or
  `changed` with the same version and type digest; a changed row is shown as returned. `attach`
  starts `persistQueries` and the run-time wipes (sign-out, `device.copy` gone, a support
  session, new versions, the tenant's mode). The `lastScreen` (path and the query keys of the
  page) is sealed and read first, so the page's own rows are restored before the rest.
- `warmApp` (`packages/runtime/src/nav/warm.ts`) prefetches the home page and at most eight
  top-level navigation targets once per start, when idle, not on data saver or 2G, only with
  `device.copy`.
- Boot order of `apps/client/src/device.ts` (`startDevice`, awaited in `main.tsx` with the
  catalogs): (1) open the profile; (2) `device.open`; (3) seed the app's query client with `me`,
  the configuration and the branding, so the router's loaders ask nothing; (4) first render, with
  the boot handed to `AppRuntime` by `TenantShell`, which hydrates the rows; (5) the background
  read of `['config']` and `['branding']`, then `warmApp`. Without a profile the app starts as
  today and, once `me` lists `device.copy` outside a support session, `bootWithoutCopy` opens a
  profile in the background.

Server side, `packages/server/src/device/` and `procedures/device.ts`: `deriveDevice` derives the
key and store id of a session (HKDF over `authSecret()`, tenant, user and session id; nothing is
stored); `openIndex` opens the sealed index (strict shape, null for anything else); `typeDigest`
is the digest of a record type's fields and the caller's policy; `offDeviceFields` lists the
fields tagged off the device, which the server answers as `offDevice` per type; `deviceMode`
reads the tenant's mode (`tenant.device_settings`, else `device`; `memory` for a support session
or a preview). Every id of the index is re-checked through `getMany` of the caller's own store.

### Offline queue engine (track T21A)

The engine that keeps a user's changes made without a connection and decides what to send, and when, once the connection is back. Design: `docs/design/part-21.md` (2.10 to 2.14, 4.1). It lives in `packages/runtime/src/offline/` and is exported from `@erp/runtime` (one line in `packages/runtime/src/index.ts`). It is not mounted anywhere yet.

Modules and their main names:

- `types.ts`, `memory-storage.ts`: `QueueItem`, `SendOutcome` and the other types; `QueueStorage` (the one interface the queue writes through); `memoryQueueStorage` (for tests and the model); `queueItemBytes`.
- `queue.ts`: `createOfflineQueue(storage, options)` with `enqueue`, `next`, `markSending`, `settle`, `resolveConflict`, `discard`, `retry`, `counts`, `subscribe`. `errors.ts`: `QueueFullError`, `QueueRecordGoneError`; `texts.ts`: `OFFLINE_QUEUE_TEXT` (catalog keys, no English copy in the code).
- `classify.ts`: `classify` turns a thrown answer into an outcome. `backoff.ts`: the one definition of the back-off steps.
- `replay.ts`: `createReplayer` sends the queue's items one at a time. `connection.ts`: `createConnection` (`online`, `weak`, `offline`, with probes).
- `overlay.ts`: `pendingView`, `overlayList`, `overlayRecord`, `overlayLabels` lay the waiting changes over server answers. `local.ts`: `answerList`, `answerRecord`, `answerLabels` answer from rows kept on the device, with the same filter and order as the server.

Multi-tab contract: storage first. Every operation reads the storage, decides, writes at most once, and only then updates its memory; operations run one at a time, and a write that fails leaves the queue as it was. Only one tab may replay; the Web Lock that makes sure of it comes with T21C. One queue reads and writes only the items of its own tenant and user.

What it reuses, never a second copy: `applyPatch` and `placeRow` of `packages/runtime/src/data/optimistic.ts`; `endedWithoutAnswer` and `toDataError` of `packages/runtime/src/data/errors.ts`; `evaluate`, `fieldValue` and `order` of `@erp/records/expr`.

Existing files the track touched, and why:

- `packages/runtime/src/data/optimistic.ts`: `placeRow` taken out of `insertRow`, which behaves as before.
- `packages/runtime/src/data/errors.ts` and `RuntimeDataProvider.tsx`: `endedWithoutAnswer` moved to `errors.ts`; the provider imports and re-exports it.
- `packages/records/src/expr/index.ts` and `packages/records/src/model/index.ts`: added exports (`fieldValue`, `order`, `LIST_LIMIT_DEFAULT`).
- `packages/i18n/src/init.ts` and `packages/i18n/test/i18n.test.ts`: the namespace `offlineQueue`; its texts are in `packages/i18n/locales/en.json` and the generated `ar-XB.json`.
- `packages/runtime/src/index.ts` (the export line) and `.env.example` (`OFFLINE_MODEL_SEED` of the reference model).

Corrections to design 4.1 as built: the queue's type parameter is as in the code; `enqueue` answers `null` when a remove cancels an unsent create; `SendOutcome` is in `types.ts`, so the queue does not import `classify.ts`; `next(now, { ignoreBackoff })` lets the replayer take an item in back-off when the connection returns; `markSending` answers the item it marked, or `null` when another tab did; `send(item, signal)` gets an `AbortSignal` for the 20-second time-out; `onSettled(item, outcome)` is called after every final outcome.

What it does not do yet: no IndexedDB storage (sealed, encrypted), no API calls (the sender and `verifyCreate` are given to the replayer), no check of the signed-in profile before a send, not mounted in the app. The views `ChangesView` and `OfflineStatus` are deferred (`autobuild/UI_DEFERRED.md`, row T21A). All of that is T21C. Tests: `packages/runtime/test/offline`, with a reference model and a fake server.

### Offline use in the app (track T21C)

Offline use for a member who holds an enrolled device, under the feature `offline.use` (in no plan). Design: `docs/design/part-21.md`; the copy rules are `docs/contracts/permissions.md` §5.3 and §5.6. The browser code is in the folder `packages/runtime/src/offline-app`, beside T21A's pure engine `packages/runtime/src/offline`: `grant.ts`, `idb-queue.ts`, `binding.ts`, `channel.ts`, `runtime.ts`, `source.ts`, `workset.ts`, `workset-schedule.ts`, `entries.ts`, `wipe.ts`; the offline start is `packages/runtime/src/device/boot-offline.ts`. No screen is built (`autobuild/UI_DEFERRED.md`), and `enrollDevice` has no caller under `apps/`, so no user can switch offline use on yet.

- **Stores.** `erp-device` is at version 2 (`DEVICE_DB_VERSION`). The upgrade keeps `profiles` and `entries` and adds four stores: `offline` (per profile the device id, the offline key, `wrap` and the stamp), `queue` (the queued changes, sealed under the offline key, format `QUEUE_FORMAT` 1), `worksets` (one sealed manifest per record type) and `rows` (the working-set rows in chunks of at most 100, without off-device values), the last two sealed under the device key. Caps: working sets 50 MB per profile, the queue 1,000 items and 5 MB.
- **The offline key and `wrap`.** At enrolment (`enrollDevice`, which calls `offline.enroll`) the browser makes an AES-GCM 256 key that is not extractable and never leaves the device. `wrap` is the device key of the last `device.open` answer sealed under it, so the copy opens without a connection.
- **The stamp and the window.** The stamp holds `checkedAt`, `until`, `maxDays`, `seenAt` and the two versions, sealed under the offline key. `windowOpen` closes the window at its end, which has two bounds: the server's `until`, and `maxDays` of the device's own time after the last re-check, whichever is first. The clock guard: `seenAt` is the largest device time seen (written at most once a minute, never lowered), and a clock more than 10 minutes behind it closes the window. `closeWindow` closes it when the server ends offline use and only unsent changes keep the grant.
- **The queue on the device.** `idbQueueStorage` is T21A's `QueueStorage` on the store `queue`, one sealed row per command, written in one transaction.
- **One writer and sender per profile.** `startOffline` binds the queue and the replayer to the API, the cache and the other tabs. The tab that holds the Web Lock `erp.offline.<tenant id>:<user id>` alone writes and sends; the other tabs ask it over the `BroadcastChannel` of the same name (without both, a tab is alone). Nothing is sent before the server confirmed the profile: `me.get` must name the queue's tenant and user, and no support session, asked at most 1 second before each send, and `offline.check` is asked before the first send of each connection and again before a change that waited, once that answer is a minute old. A command goes through `records.create`, `records.update` or `records.remove` with its `commandId`, under the session's own rights.
- **Writing.** With an active grant, `createRecord`, `updateRecord` and `removeRecord` go through `writes.submit`: into the queue first, then sent at once. It answers `applied` with the server's row, or `queued` when no answer came within 20 seconds or there is no connection.
- **Reads.** A read asks the server unless the connection is `offline`. Without an answer it takes, in this order, the in-memory cache, the device copy's stored entry or the type's working set (filtered and sorted on the device), else it fails with `OFFLINE`; totals come from the cache only. The overlay of the waiting changes is laid over every list, record and label answer in TanStack Query's `select`, so the cache holds server answers only.
- **Working sets and their freshness.** For each set of `offline.policy` the newest `maxRows` records are downloaded through `records.list`. `offline.check` re-checks the stored ids, and the rows of T13A's entries (`entries.ts`), because the window it renews covers them too: at each start, then a download; with each answer of the change feed (a type the feed cannot list is downloaded again, at most once in 5 minutes); every 30 minutes without the feed; at each return of the connection (on a data saver only the grant is asked); and everything is downloaded again every 24 hours. On a data saver or 2G the start and daily downloads wait for `syncNow`.
- **The server's check.** `offline.check` answers the grant (`active`, `revoked`, `not_eligible`, `unknown`) and, only when `active`, the rows by the rules of `device.open`: both call `checkItems` (`packages/server/src/device/check.ts`). At most 500 items over 20 types.
- **The start without a connection.** When `device.open` cannot be asked, `bootDevice` takes `bootOffline`: for the latest profile with an open window it opens `wrap`, reads the stored `me`, configuration and last screen, and renders from them; `device.open` is asked again whenever the connection is there (`apps/client/src/offline.ts`). Without a usable grant the app starts as before (the "No connection" page is deferred).
- **Wipes (`wipe.ts`).** Sign-out asks first when changes are unsent, revokes the device (best effort) and empties every store of the address. `UNAUTHENTICATED` wipes copies, working sets and every `wrap`, and keeps the queues and grants until their own user signs in. A device revoked by an admin loses everything of the profile and sends nothing. Any other grant that is not `active` (also the feature gone) wipes the copies at once and sends the queue first, then wipes it and the grant; a change that needs the user's attention keeps both. A new `permissionsVersion` wipes the working sets. A new `DEVICE_FORMAT` wipes copies, working sets and `wrap`, never the queue. When another profile signs in, its predecessor's copies, working sets and `wrap` go at once; its queue and grant stay for 14 days after its last re-check.

What an answer of the server does to the device, on every path: `device.open` at a start, asked again on an open page (`recheckDeviceMode`) or after a start without a connection (`openAgain`), `me.get`, and a send of the replay:

| Answer | Copy | Working sets | `wrap` | Queue and grant | Then |
| --- | --- | --- | --- | --- | --- |
| `FORBIDDEN`, `NOT_FOUND`, `SIGNIN_REQUIRED` from `device.open` or `me.get`, by our own server (`refusesUser`, `USER_REFUSALS` in `device/boot.ts`) | wiped | wiped | wiped | kept | the next `me` that allows a copy opens one in the same page. As the answer to a queued change they are about that change (`classify`) |
| `NETWORK_NOT_ALLOWED` (track T12F: the workspace may not be used from this network), also as the answer to a queued change | wiped | wiped | wiped | kept; no change is failed, dropped or counted as tried | the replay stops and asks `me.get` again (5 to 132 seconds apart); the changes are sent once the same user is answered from an allowed network |
| `TENANT_MOVING` (track TS6A), `SERVICE_UNAVAILABLE` (track TS7A) | kept | kept | kept | kept; a change stays `pending` | today's start; an open page asks again at its next check, `openAgain` every 15 seconds, the replay with its back-off (5 to 132 seconds) |

A read that the server refuses with `NETWORK_NOT_ALLOWED` is not answered from the device either (`REFUSALS` in `data/cache.ts`). The rows of data sources (`dataSources.rows`) are not kept on the device: without a connection they fail like any other read the device does not hold, and are asked again by `refetch` or the next mount.

## 10. API contracts

`packages/config/src/features.ts` lists every feature key (`FEATURES`, re-exported by
`@erp/api-contract`; blocks import it from `@erp/config`). The seed copies them into
`platform.features`; a key is on for a tenant only through its plan or an override. Keys
today: `core`, `builder`; extras add their own, all off by default. (Part 4 adds
`builder.role_apps`, `builder.role_preview` and `builder.theme`, and four limit keys: section
"Part 4 (track T04): one app per role".) Admin procedures use
`admin.core` and also name a staff permission.
`calendar.view` (block `calendar`, off unless granted).

Track T01C adds the key `staff` last in `FEATURES`: it is off, in no plan, and no code reads it
yet; tenant number one gets it by an override (`docs/HUMAN_TODO.md` item 8.2). Plan `standard`
is seeded by `tools/seed/platform.mjs` (`STANDARD_PLAN`, passed to `seedPlatform(sql, plan)`) and
holds eight keys: `core`, `builder`, `editor.visual`, `records.csv`, `ai.chat`, `domains.custom`,
`records.pdf` and `records.search`. A tenant of that plan has the six extras without an override
(`ai.chat` and `domains.custom` still need their variables). Neither `staff` nor `admin.core`
is in it. A test that needs an extra to be off does not change `standard`: it uses a plan of its
own (`seedPlan([...])` in the server tests, `withPlan` of `e2e/plan.ts` in the browser tests).

Tenant procedures (oRPC, all under `/api/rpc`):

| Group | Procedures |
| --- | --- |
| `me` (lock-exempt) | `get` (user, tenant, roles, grants, features, `permissionsVersion`, `configVersion`, `billingAlert`, `locked`, `stage`, `readOnlyAt`, `shutAt`, `state`, `trialEndsAt`, `support`, `signIn`, `inbox`, `approvals`, `navigation`) |
| `tenants` (scope `app`) | `mine`, `handoff` (`mine` lists `id`, `name`, `subdomain` and `host` of each active workspace of the user) |
| `signup` (scope `app`) | `start`, `verify`, `status` |
| `branding` (scope `public`) | `get` (`name`, `logoUrl`; the colours come from `GET /api/branding/colors`, §4) |
| `config` | `resolved` |
| `records` | `list`, `get`, `totals`, `labels`, `create`, `update`, `remove` |
| `records` (feature `records.csv`) | `exportCsv`, `importCsv` |
| `records` (feature `records.csv`) | `importStart`, `importStatus`, `importCancel` |
| `records` (feature `records.search`) | `search` (`query`, `typeIds?`, `limit?`; at most 50 rows, each through `getMany`, matches tested again on the visible fields) |
| `records` (feature `records.history`) | `history` (`typeId`, `id`, `cursor?`, `limit?`; the versions of a readable record newest first, each cut to the fields the user may see now, records.md §6.13) |
| `records` (feature `builder`, grant `customize`) | `uniqueStatus` (`typeId`; for each field of the type that the published configuration marks `unique`: `state` `none`/`building`/`active`/`failed`, `duplicates`, `sample` cut to the record ids the caller may read through `store.getMany`) |
| `records` (feature `builder`, grant `customize`) | `uniqueRecheck` (`fieldId`; resets the state row to `building` and queues `records.unique.build` in one `commitChange`, event `records.unique.recheck`; `VALIDATION` path `fieldId` for a field that is not unique) |
| `records` | `computed` (`typeId`, `ids` at most 200, `fieldIds?`; the `read` fields, and unready `job` fields with `stale`, of the records the caller may read, under the caller's permissions, with `partial`) |
| `ai` (feature `ai.chat`) | `ask` |
| `ai` (feature `ai.history`) | `converse`, `conversationList`, `conversationGet`, `conversationRemove` (T13D. `converse`: a question inside a stored conversation of the user, `conversationId` null starts one; checks `ai.chat` in the handler; effect `spend`; refused for a support session or a preview; a `messageId` already asked answers the stored answer without the model; one `commitChange` after the model answered, the conversation row locked. `conversationList` (T13DS03b): `{ cursor?, limit? 1 to 50 }` → `{ items: { id, title, updatedAt, closed }[], nextCursor }`, the caller's own conversations by `updated_at desc, id desc` on the cursor of `email/log.ts`, `closed` as stored; effect `read`. `conversationRemove` (T13DS03b): `{ id }` → `{ ok: true }`, one `commitChange` deleting the caller's conversation and its messages, audit `ai.conversation_remove`; another user's or an unknown id is `NOT_FOUND`; effect `change`. Both new ones refuse `feature_off`, `support_session` and `preview` as `converse` does. `conversationGet` (T13DS04): `{ id }` → `{ id, title, closed, closedReason: 'access_changed' | null, messages: { seq, role, parts, stopped, withheld, createdAt }[] }`; effect `read`; refuses `feature_off`, `support_session` and `preview` before anything is read or closed; another user's or an unknown id is `NOT_FOUND`; `Get` and `converse` compare `accessDigest(heldRoleIds, policy)` with the stored one and close a conversation whose digest differs for good (`commitChange`, audit `ai.conversation_close`, no text), after which `Get` returns no messages and `converse` refuses `conversation_closed`; an answer whose grounds do not all come back from the caller's store (`getMany`, slices of 200) or that overflowed is `withheld` with no parts, and `converse` gives the model neither it nor its question) |
| `domains` (feature `domains.custom`, grant `customize`) | `list`, `request`, `verify`, `remove` |
| `files` (feature `files.attachments`) | `uploadStart`, `uploadComplete`, `pending`, `info`, `download` (track T03, design part 3 §4.4: `uploadStart` checks name, type and size, writes a `tenant.file_objects` row `uploading` and answers a 10-minute upload link signed for exactly that file, size, type and hash; `uploadComplete`, only the uploader's unfinished upload, reads size and first 4,096 bytes from the object store outside any transaction, then sets `scanning` and queues `files.scan`, or sets `failed` and removes the object; `pending` lists the caller's unattached files of up to 20 ids; T03S17: `info` and `download` read the record through the caller's store and serve only ids found in the value of an `attachment` field the caller sees, `NOT_FOUND` otherwise; `download` signs a 60-second link only for a `clean` file, inline only for PNG, JPEG, GIF, WebP and PDF, and answers `CONFLICT` `file_not_ready` or `file_blocked` otherwise) |
| `assistantFiles` (feature `assistant.files`) | `add`, `get`, `remove` (track TAS9: the caller's own upload that no record holds, handed to the assistant for 24 hours from its upload; everything else, a support session, a preview and a tenant without `files.attachments` answer `NOT_FOUND`; `add` and `get` read the file once it is `clean`, outside any transaction, and store its lines in `tenant.assistant_files`; at most 20 per user; `remove` deletes that row, the daily job `assistant.files.sweep` the expired ones) |
| `emailDomains` (feature `email.domains`, grant `customize`) | `list`, `add`, `check`, `remove` |
| `emailSenders` (feature `email.domains`, grant `customize`) | `list`, `create`, `update`, `remove` |
| `emailSettings` (feature `email.domains`, grant `customize`) | `get`, `set`, `sendTest` |
| `emailLog` (feature `email.domains`, grant `customize`) | `list` |
| `emailSuppressions` (feature `email.domains`, grant `customize`) | `check`, `remove` |
| `device` (feature `device.copy`) | `open` (the one request of a warm start: this session's device key and store id, and the check of the browser's sealed index through `getMany` of the caller's own store; `me` as `me.get`; mode `memory` gives no key; docs/design/part-13.md §2.5, §4.1) |
| `device` (feature `device.copy`, grant `customize`) | `settingsGet`, `settingsSet` (the tenant's own switch of the device copy, `{ mode: 'device' \| 'memory' }`; docs/design/part-13.md §4.1) |
| `design` (feature `design.packs`, grant `customize`) | `settingsGet`, `settingsSet` (the workspace's own design pack, `{ pack: string \| null }` with `null` following the platform default; both answer `{ pack, effective, platform, packs }`; an unknown key is `VALIDATION` `unknown_pack`; QDSN.3, QDSN.6, TDSNS08) |
| `offline` (feature `offline.use`, grant `customize`) | `settingsGet`, `settingsSet`, `workingSetSet`, `workingSetRemove` (the tenant's consent, window, roles and working sets; docs/design/part-21.md 4.2) |
| `offline` (feature `offline.use`, grant `manageMembers`) | `devicesAll` (every enrolled device of the tenant with its user, active first, at most 500) |
| `offline` (feature `offline.use`) | `policy`, `enroll`, `devices` (eligibility and the working sets the caller may read; enrolment, `FORBIDDEN` with `data.reason` when not eligible; the caller's own devices) |
| `offline` (feature `offline.use`, lock-exempt) | `deviceRevoke` (the caller's own device, or any device of the tenant with `manageMembers`; else `NOT_FOUND`) |
| `offline` (feature `offline.use`, read) | `check` (the re-check of the caller's enrolled device: its grant and, only when `active`, the rows it holds by the rules of `device.open`; track T21C, docs/design/part-21.md 4.3) |
| `members` (grant `manageMembers`) | `list`, `invite`, `revokeInvitation`, `remove`, `setRoles` |
| `staffAccess` (grant `manageMembers`) | `list` (each support sign-in of staff into the workspace, newest first: `id`, `staffName`, `userId`, `userName`, `startedAt`, `expiresAt`; `cursor?`, `limit?` 1 to 100, default 50; rows of `tenant.staff_access`, written before the support session exists) |
| `money` | `context` (any member: `entities` with `id`, `code`, `name`, `baseCurrency`, `timeZone`, `fiscalYearStartMonth`, `isDefault`, `archived`; `defaultEntityId`, `baseCurrency`, `currencies`; design part 14, 4.3) |
| `money` (feature `money.entities`, grant `customize`) | `entities.list`, `entities.create`, `entities.update`, `entities.setArchived`, `entities.setDefault` |
| `money` (feature `money.currencies`) | `currencies.list`, `rates.table` (any member, read; design part 14, 4.3) |
| `money` (feature `money.currencies`, grant `customize`) | `currencies.set`, `rates.list`, `rates.set`, `rates.remove` (`rates.list` reads, the others change; design part 14, 4.3) |
| `money` (feature `money.packs`) | `packs.list`, `packs.status`, `packs.defaults` (any member, read; design part 14, P10) |
| `money` (feature `money.packs`, grant `customize`) | `packs.apply` (change: applies the shipped version of the country's pack to a legal entity; design part 14, P10) |
| `signin` (feature `signin.policy`, grant `manageMembers`) | `policyGet`, `policySet` (the tenant's sign-in policy, `tenant.signin_policy`, docs/design/part-05.md 4.6: `policyGet` gives the stored row or the default, `isDefault`, `version` 0 without a row and `available`; `policySet` needs a sign-in no older than 15 minutes, else `SIGNIN_REQUIRED` `reason: 'fresh'`, the stored `version`, else `CONFLICT`, and a policy nobody is locked out by, else `VALIDATION` `no_method`, `method_unavailable`, `needs_second_factor`, `second_factor_unavailable`, `limits` or `own_session`; `dryRun` counts the sessions it would end; otherwise one `commitChange`, event `signin.policy_changed`, then `applyPolicy` ends the tenant's sessions that fail it and shortens the others, the caller's kept, and the outbox handler applies it again. T12ES09: `policyGet` and `policySet` also carry `ssoRequired` and `breakGlassUserId` (docs/design/part-12.md 2.20, docs/contracts/tenancy.md §6.5; absent in `policySet`: false and null), `policyGet` `available.ssoRequired`, and `policySet` refuses with `VALIDATION` `sso_unavailable` (no `signin.sso`, active connection or verified domain), `unknown_member`, or `no_method` on `policy.breakGlassUserId` (a break-glass member while `sso` is the only method). While it holds, `mustUseSso` (`packages/server/src/auth/signin-policy.ts`) says of whom: the people of the verified domains, the break-glass member excepted. The session hook refuses them any session without `sso` (`sso_required`), a hand-off is refused with `policy`, and `signin_sessions_sso_required` ends their other sessions, after `policySet` and on the events `sso.domain.verify` and `sso.connection.activated` (`applySsoRequired`)) |
| `signin` (grant `manageMembers`; T12ES05) | `domainAdd`, `domainCheck`, `domainRemove` (the verified email domains of company sign-on and SCIM, `tenant.sso_domains`, docs/design/part-12.md 2.17: `meta.feature` is `core` and the handler answers `NOT_FOUND` unless the tenant holds `signin.sso` or `signin.scim`; a sign-in no older than 15 minutes, else `SIGNIN_REQUIRED` `reason: 'fresh'`; `domainAdd` gives the TXT record `_vanyre-verify.<domain>` to create, else `VALIDATION` `invalid_domain`, `platform_domain`, `tenant_domain`, `too_many_domains` or `duplicate`; `domainCheck` looks the record up and sets `verifiedAt`; the job `sso.domains.recheck` looks again daily and unverifies a domain whose record was not found for 7 days, with an email to the tenant's admins) |
| `signin` (feature `signin.sso`, grant `manageMembers`; T12ES06a) | `ssoList`, `ssoSave`, `ssoRemove` (the OIDC and SAML connections of the workspace, `tenant.sso_connections`, docs/design/part-12.md 2.16 and 4.3; store `packages/server/src/sso/connections.ts`: `ssoList` gives the connections, never a client secret, the verified domains, the active hosts and the callback, metadata and SCIM addresses on each; the writes need a sign-in no older than 15 minutes, else `SIGNIN_REQUIRED` `reason: 'fresh'`, and the stored `version`, else `CONFLICT`; a support session saves none (`FORBIDDEN`) and may remove one; the default roles go through the role check of `members.setRoles` and, like the roles of the map and of a token's map below, the delegation rule (`exceeds_own_rights`, `coverageOf` of `packages/server/src/delegation.ts`); a connection saved `active` has its issuer's discovery read through the gate for outgoing calls (`packages/server/src/sso/fetch.ts`); every way out of `active` and every change of the identity provider write the event `sso.connection.disabled`, whose handler ends the tenant's sessions made through single sign-on, and the latter also deletes the connection's identities and link codes; a way into `active` writes `sso.connection.activated`) |
| `signin` (feature `signin.scim`, grant `manageMembers`; T12ES11) | `scimTokens`, `scimTokenCreate`, `scimTokenRevoke` (the bearer tokens a company directory uses for SCIM, `tenant.scim_tokens`, docs/design/part-12.md 2.21 and 4.3; store `packages/server/src/scim/tokens.ts`: `scimTokens` gives id, name, creation, last use and revocation, never a token or its hash; `scimTokenCreate` answers the token once (48 random bytes, base64url; only its SHA-256 is stored), else `VALIDATION` `name`, `too_many_tokens` (two not revoked) or `exceeds_own_rights` (the map gives a role the caller does not cover, or somebody of the workspace holds one: the token's holder can take it by deactivating them), and `FORBIDDEN` for a support session; `scimTokenRevoke` is for good, `NOT_FOUND` for an unknown id; the writes need a sign-in no older than 15 minutes, else `SIGNIN_REQUIRED` `reason: 'fresh'`; the SCIM server asks `findScimToken` (by hash, inside the request's tenant) and notes the use with `touchScimToken`, at most once a minute) |
| `signin` (feature `signin.scim`, grant `manageMembers`; T12ES13) | `directoryGroups`, `directoryMapGet`, `directoryMapSet` (what the groups of the company's directory give their members, `tenant.directory_group_map`, docs/design/part-12.md 2.22 and 4.3; store `packages/server/src/scim/mapping.ts`: `directoryMapSet` replaces the whole map of directory group to role, org unit or user group, at most 500 entries, else `VALIDATION` `too_many`, `unknown_group` or `unknown_target`; the roles go through the role check of `members.setRoles` and each role given or taken through the delegation rule, where the first role of a map takes every role anybody of the workspace holds, since from then on the directory decides the roles of whoever it names, now or later; it needs a sign-in no older than 15 minutes, else `SIGNIN_REQUIRED` `reason: 'fresh'`). For each kind the map names, `recomputeMembers` gives every member with an active row in `tenant.directory_users` exactly the targets of their directory groups: after `directoryMapSet`, after each change of a user or group by the SCIM server (`/api/scim/v2/Users`, `/api/scim/v2/Groups`), when such a person accepts an invitation or joins by single sign-on; `members.setRoles`, `org.membershipSet` and `org.groupMembersSet` refuse a change of that kind for them (`directory_managed`), and `members.list` shows `directoryManaged` |
| `signin` (grant `manageMembers`, lock-exempt) | `sessionsEnd` (`userId`; `NOT_FOUND` for a person who is no member of this tenant; an audit row `signin.sessions_ended`, then `signin_sessions_end_in_tenant` ends that member's sessions of this tenant only) |
| `signin` (grant `manageMembers`) | `networkGet`, `networkSet` (the tenant's network allow-list, `tenant.network_policy`, docs/design/part-12.md, Q12.68 to Q12.70; both check `signin.network` in the handler: without the key and without a kept list `NOT_FOUND`, a kept list is read and saved also while the key is off; `networkGet` gives `cidrs`, `version` (0 without a list), `active` and the `address` the server sees; `networkSet` takes `cidrs` and the `version` read, refuses a support session with `FORBIDDEN`, a sign-in older than 15 minutes with `SIGNIN_REQUIRED` `reason: 'fresh'`, a stale version with `CONFLICT`, and with `VALIDATION` `too_many_ranges` (more than 50), `invalid_cidr` or `would_lock_out`; one `commitChange`, audit `signin.network_set`, event `signin.network_changed`; an empty list deletes the row) |
| `signin` (scope `app`) | `account`, `devices`, `deviceEnd`, `devicesEndOthers` (the caller's own credentials and devices on the platform address, docs/design/part-05.md 4.6, always by the session's own user id: `account` gives the address, the deployed methods, `password`, `authenticator`, the linked `providers`, the `passkeys` (id, name, created, device type, backed up) and `fresh`, read only through `packages/server/src/auth/account.ts` and the keyed functions of the library's adapter; `devices` lists `signin_sessions_of_user` by id with `current`; `deviceEnd` answers `ended: false` for a session that is not the caller's; `devicesEndOthers` keeps this session and support sessions; no answer holds a token, key or secret) |
| `audit` (feature `audit.log`, grant `manageMembers`) | `list` (the workspace's own audit log, newest first by `(at, id)`, T12GS03b, docs/design/part-12.md 2.28: `id`, `at`, `actorUserId`, `actorStaffId`, `staffName` (from the tenant's own `staff_access.*` rows, else `tenant.staff_access`; never an email), `action`, `objectKind`, `objectId`, `detail`, `requestId`; `cursor?` opaque, `limit?` 1 to 100, default 50, `from?`, `to?`, `actorUserId?`, `action?`, `objectKind?`, `staffOnly?`; read by the shared reader `readAuditPage` of `@erp/db` on the client role; a record row's `detail` passes `auditDetailsFor` of `@erp/records`: hidden fields cut from `changes`, `{}` for a record or type the reader cannot read now; a `schedule.book` row, which repeats values of its booking record, follows the same rule) |
| `org` (feature `org.units`) | `unitsList`, `groupsList` (any member; `memberIds` only for `manageMembers`) |
| `org` (feature `org.units`, grant `manageMembers`) | `unitSave`, `membershipGet`, `membershipSet`, `groupSave`, `groupMembersSet` |
| `access` (feature `access.explain`, grant `manageMembers`) | `explain` (why a member can or cannot see a record: per held role and in total, by the request path's own policy and store; what the caller cannot see is never named, and an answer it decided is `null`; `packages/server/src/access-explain.ts`) |
| `builder` (feature `builder`; grants by procedure, design part 4, 4.5: `draftGet`, `versions` any of the five `config.*` keys, `draftApply` any of the four edit keys and then per operation, `draftDiscard`, `publish`, `rollback` `config.publish`) | `draftGet`, `draftApply`, `draftDiscard`, `publish`, `versions`, `rollback` |
| `builder` (feature `builder.theme`, grant `config.edit.pages`; the handler also needs `builder`) | `themeUpload` (`purpose`, `contentType`, `data` in base64, at most 512 kB; `fileId`) |
| `aiBuilder` (feature `ai.builder`; grants: any of `config.edit.pages`, `config.edit.data`, `config.edit.workflows`; effect spend) | `propose` |
| `screens` (feature `assistant.screens`) | `check` (effect read; `screen` cut to what the caller may see now, `null` when nothing is left, and `removed`, the number of parts that went; the same answer for a hidden and an unknown id; stores and logs nothing) |
| `people` | `list` (any member; `id` and `name` of the tenant's members only, never an email or a role; `query`, `ids` or the plain list, cached 30 s per tenant) |
| `notifications` (feature `notifications.inbox`) | `list`, `markRead`, `archive`, `test`, `prefsGet`, `prefsSet` (the caller's own rows only; titles built for the reader under the reader's permissions; `list` newest first with an opaque cursor and `unread` up to 100; `prefsGet` gives the effective channels per kind, `locked`, the digest hour and time zone, `emailEnabled` and `push.enabled` with the VAPID public key; `prefsSet` refuses a locked kind with code `locked`) |
| `notifications` (feature `notifications.inbox`, grant `customize`) | `defaultsGet`, `defaultsSet` (the workspace defaults per kind, the kind's own default where none is set; `locked` makes them apply to everyone) |
| `push` (feature `notifications.push`) | `subscribe`, `unsubscribe` (the caller's own devices only; an endpoint is stored only on a host of `PUSH_HOSTS` whose addresses are public, else `VALIDATION` code `push_host`, and only with the VAPID variables set, else `push_off`; an endpoint another member registered moves to the caller; a support session is refused with `FORBIDDEN`) |
| `comments` (feature `records.comments`) | `list`, `create`, `edit`, `remove` (only when the record store's `get` answers the record for the caller, else `NOT_FOUND`; `edit` by the author, `remove` by the author or grant `customize`; a support session writes nothing) |
| `billing` (lock-exempt) | `status`, `portal`, `checkout` |
| `billing` (lock-exempt, feature `billing.self_service`) | `plans`, `preview`, `change` |
| `changes` (feature `changes.feed`, no grant) | `since` (track T06A, docs/design/part-06.md 2.2, 2.5, 4.1: `{ cursor }`, at most 120 characters; answers `cursor`, `reset`, `all`, `types` (per record type the caller may read, the changed ids `getMany` of the caller's own store returned, at most 200, with `partial`), `subjects`, `permissionsVersion`, `configVersion` and `pollSeconds`; `packages/server/src/feed/`) |
| `connections` (feature `connectors.core`, grant `config.edit.workflows`) | `types`, `list`, `create`, `update`, `remove`, `test`, `calls` |
| `connections` (feature `connectors.oauth`, grant `config.edit.workflows`) | `oauth.start`, `oauth.status` (track TOAU, TOAUS04: `oauth.start` takes `connectionId` and answers `{ url }`, the vendor's authorize URL with PKCE S256 and a one-time state whose SHA-256 alone is stored in `platform.oauth_states` with the verifier, the starter and the request's host sealed for that hash; `NOT_FOUND` for no connection of the tenant, `VALIDATION` at `connectionId`: `oauth_off`, `oauth_flow`, `connector_off` (also `connectors.core` or the connector's own key off), `connection_disabled`, `oauth_not_configured`, `secrets_unavailable`, `oauth_state_limit`; `oauth.status` answers `oauth`, `flow`, `connected`, `expiresAt`, `scopes`, `connectedAt`, `refreshedAt`, `refreshFailedAt`, `refreshFailedCode`, never a token) |
| `dataSources` (feature `datasources.core`) | `rows` |
| `importSchedules` (feature `imports.scheduled`, grant `config.edit.workflows`) | `list`, `create`, `update`, `pause`, `resume`, `remove`, `runNow`, `preview` |
| `workflows` (feature `workflows.core`, grant `config.edit.workflows`) | `check` (`id`, `body`; `{ issues, features }`) |
| `formulas` (feature `records.formulas`, grant `config.edit.data`) | `check`, `functions`, `status`, `retry` (`check` against the caller's draft; `functions` needs no grant) |
| `formulas` | `plans` (the published plans whose every input the caller may see) |
| `print` (feature `print.templates`) | `templates`, `preview`, `render` (track T10A, design part 10, 4.2: templates are pages of the caller's resolved configuration whose root is `print.document`, any other page and a record the caller's store does not return are `NOT_FOUND`; `preview` builds in the request with the request's own access, `render` is refused under an honoured preview header with `print_preview` and without renderer or file storage with `print_unavailable`, allows 10 queued or running files per person, and queues the job `print.render` that makes the PDF as the person) |
| `print` (feature `print.emails`) | `emailPreview` (track T10A, design part 10, 4.2: the subject, HTML and text of an e-mail template, a page whose root is `email.document`, built in the request with the request's own access and the preview header as `preview`; a hidden field is blank in all three, a page that is no e-mail template, one the caller's configuration does not hold and a record the caller's store does not return are `NOT_FOUND`; writes and sends nothing) |
| `print` (feature `core`) | `outputGet`, `outputList`, `outputDownload` (the caller's own files only; `outputDownload` follows the copy rule of permissions.md §5.2: `print_not_ready` until done or after it expired, `print_stale` when the caller's `permissionsVersion` changed or their store no longer returns the record, else a 60-second download link) |
| `print` (feature `files.attachments`) | `outputAttach` (track T10A, design part 10, 2.21: one of the caller's own `done`, unexpired, unattached outputs that passes the copy rule of `outputDownload`, else `NOT_FOUND`, `print_not_ready` or `print_stale`; the field must be an `attachment` field of the type the caller sees and may write, else `unknown_field`, `not_attachment` or `read_only`; three steps: one `commitChange` makes the file kind `attachment` with `created_at` now, then the caller's `store.update` adds its id to the field (T03's claim, refused as `records.update` refuses), then one `commitChange` sets the output's `attached_at` with audit and event `print.attached`; any failure after the first step puts the kind back to `print_output` unless a record claimed the file, and the daily `print.outputs.cleanup` repairs a crash between the steps; answers `{ row }` as `records.update`) |
| `reports` (feature `reports.export`) | `export` (track T10B, design part 10, 2.6, 2.25 to 2.27 and 4.3: the page comes only from the caller's resolved configuration and must hold a `report.*` block, else `NOT_FOUND`, as is every page while the tenant lacks `reports.pages`; `vars` hold only names the page declares, each a value of the declared type or null (`vars.<name>` `invalid`), at most 2,000 bytes (`vars` `too_large`), and are only compared by the blocks' own filters; refused as `print.render` is with `print_preview`, `print_unavailable` and `too_many`, the limit of 10 counting prints and exports together; one `commitChange` writes the output row (source `report`), the audit `report.export_requested` `{ outputId, pageId, format }` and the job `reports.export.pdf` or `reports.export.xlsx`, which makes the file as the person) |
| `inbox.settings` (feature `inbox.core`, grant `customize`) | `get`, `bind` (track TINB, design part 36 §5: `get` answers `{ bound, bindings, issues }`; `bind` stores the ids of the published types `inbox_conversation`, `inbox_message`, `lead` or answers `VALIDATION` with one issue per key) |
| `inbox.channels` (feature `inbox.core`, grant `customize`) | `list`, `create`, `update`, `remove`, `test`, `verify` (the handler also needs the kind's own key, `inbox.email` or `inbox.test`, else `VALIDATION` `feature_off`; `create` needs a binding (`inbox_not_bound`), claims the route of the account in `platform.inbox_routes` before the row is written and releases it when the write fails (`inbox_route_taken` when held); `remove` releases it after the row is gone; secrets are sealed in the row's box and only `secretNames` are answered or audited; `test` at most 10 per channel per hour, `rate_limited`; an email channel is created `unverified` with no route, and `verify` proves the mailbox: it reads the mailbox for the verification message sent to the address and then claims the route and sets the channel `active`, or sends a new token when none is valid, TINB2S16; TINB2S10 adds the kinds `whatsapp` (key `inbox.whatsapp`), `messenger` and `instagram` (key `inbox.meta`), each naming `connectionId`, a connection of the caller's tenant of the connector `whatsapp_cloud` or `meta_messaging`, active, whose settings name `externalId` as its `phoneNumberId`, `pageId` or `instagramAccountId` (`inbox_connection_invalid`), the account proven with that connection's token through the connector's `account_check` before any route is claimed (`inbox_account_unproven`), again on `update` with a new connection and on `test`; a Page and its Instagram account stay with one workspace; a WhatsApp channel also claims the route `whatsapp_account` of its business account and queues `inbox.whatsapp.templates.sync`; and the kind `widget` (key `inbox.widget`): settings `allowedOrigins` and `greeting`, its public key and signing secret made by the server, route kind `widget`; every channel answers its `connectionId`) |
| `inbox.test` (feature `inbox.test`, grant `customize`) | `receive` (`channelId`, `from`, `text`; stages an inbound message on a test channel with `stageInbound`; `{ messageId }`) |
| `inbox.whatsapp.templates` (feature `inbox.whatsapp`, grant `customize`) | `list`, `sync` (TINB2S10: `list` answers a WhatsApp channel's rows of `tenant.inbox_wa_templates` by name and language; `sync` queues the job `inbox.whatsapp.templates.sync` for the channel, `{ queued: true }`, at most 10 an hour per channel through `countRequest`, `rate_limited`; an id that is no WhatsApp channel of the caller's tenant is `NOT_FOUND`) |
| `inbox.widget` (feature `inbox.widget`, grant `customize`) | `rotateKey` (TINB2S10: `{ id, expectedVersion }`; `rotateWidgetKey` gives the widget channel a new signing secret and revokes every session in one change; the public key stays; answers the channel summary, never the secret; `CONFLICT`, `NOT_FOUND` for an id that is no widget channel of the caller's tenant) |
| `inbox.conversations` (feature `inbox.core`, no grant) | `list`, `get`, `setStatus`, `assign` (TINBS17, design part 36 §5: records only through the caller's `ctx.store`, each row with its thread's `channelKind` and `state` for the ids the store returned; a conversation the caller may not read is `NOT_FOUND`, a write without the update right `FORBIDDEN`, a stale `expectedVersion` `CONFLICT`) |
| `inbox.messages` (feature `inbox.core`, no grant) | `list`, `send`, `retry` (TINBS17: `list` answers one readable conversation's messages, newest first, with each message's delivery state; `send` takes `leadId`, optional `conversationId` or `channel`, `text`, `commandId` and replies in the conversation of the lead's latest inbound message, or the lead's on `channel`, `inbox_no_channel` otherwise, recorded with the member's own store through `queueOutbound`, the same `commandId` answering the first message; `retry` queues a readable `failed` outbound message again, `inbox_not_failed` otherwise) |
| `inbox.leads` (feature `inbox.core`, no grant) | `list`, `timeline`, `markRead` (TINBS17, design part 36 §13 L4, `packages/server/src/inbox/leads.ts`: `list` answers readable leads by `last_message_at` desc, at most 50, filters `channel`, `assignee`, `unreadOnly` (a keyset page over `inbox_lead_state` re-checked by `getMany`), with `unreadCount` and `lastInboundAt` for the returned ids; `timeline` answers one readable lead's messages across its readable conversations, `sent_at` desc, at most 100, its filter built from the conversation ids the store returned; `markRead` needs the read right on the lead and sets unread to 0 with `last_read_at`, `last_read_by`) |
| `inbox.ai.settings` (feature `inbox.ai.reply`, grant `customize`) | `get`, `set` (TINB3S08, design part 36 §5: `get` answers `{ settings, version, issues }` through `readAiSettings`, the defaults with the AI off and the issues for a stored value that no longer parses; `set` takes `{ expectedVersion, settings }`, refuses what `parseAiSettings` refuses as `VALIDATION` with the path under `settings`, a stale version as `CONFLICT`, and writes the row in one `commitChange` whose audit names the changed sections, never a value; the version is the inbox settings row's) |
| `inbox.conversations` (feature `inbox.ai.reply`, no grant) | `takeOver`, `release` (TINB3S08, `packages/server/src/inbox/ai/drafts.ts`: the caller must read the conversation through `ctx.store`, else `NOT_FOUND`, and hold the update right on it as the store decides it, `mayWrite` of `@erp/records`, else `FORBIDDEN`; `takeOver` holds the lead with `pauseLead`, reason `member`, for `handoff.autoReleaseMinutes` or `until: 'released'`; `release` runs `releaseLead` on the lead's held threads the caller may read and update, a hold out of reach keeps the lead `paused`, otherwise a turn starts where a customer message is unanswered) |
| `inbox.messages` (feature `inbox.ai.reply`, no grant) | `approveDraft`, `discardDraft` (TINB3S08: the rights of `takeOver`, the message record from `ctx.store` and an outbound `draft` row, else `inbox_not_draft`; `approveDraft` writes the edited text and the author fields through the inbox's system store after those checks, then sets the row `queued` with the send job's event and the conversation answered; `discardDraft` sets the row `skipped` and removes the record) |
| `settings.module` (feature `settings.module`, grant `customize`) | `get`, `set`, `reset` (track TSET, design part 37 §4: `get` answers a module's settings in declaration order with `value`, `source` (`default`, `preset` or `tenant`), `inherited`, the tenant's own row and `tenantVersion`, the module's `hash` and the skipped stored values as `issues` without values; `set` and `reset` change only a `tenantEditable` setting through the store of `packages/server/src/settings-module`, naming `expectedVersion`; `NOT_FOUND` for an unknown module or key, `FORBIDDEN` for a setting a tenant may not change, `VALIDATION` per problem at `value.<path>`, `CONFLICT` for a stale version) |
| `schedule.settings` (feature `schedule.core`, grant `customize`) | `get`, `set`, `bind` (track TSCH, `docs/design/part-37.md` §4: `get` answers `{ rules, version, binding: { bound, issues }, calendly: { connected, connectionId, syncedAt, errorCode } }`, never a route key, URI or key; `set` takes `{ rules, expectedVersion }` and answers as `get`, `CONFLICT` reason `schedule_settings_version` on a stale version; `bind` stores the ids of the published type `schedule_booking` and answers `{ binding }`, or `VALIDATION` with one issue per key) |
| `schedule.calendly` (feature `schedule.calendly`, grant `customize`) | `connect`, `disconnect` (track TSCH, `docs/design/part-37.md` §4: `connect` takes a `calendly` connection of the tenant (`NOT_FOUND` otherwise), claims the route, seals the signing key and subscribes, `CONFLICT` `schedule_calendly_connected` when linked; `disconnect` deletes the subscription, releases the route and removes the link; both answer `{ connected, connectionId, syncedAt, errorCode }`; a failed Calendly call is `VALIDATION` `schedule_calendly_call_failed`) |
| `schedule.calendars` (feature `schedule.calendars`, grant `customize`) | `list`, `connect`, `choose`, `disconnect` (track TSCH2, `autobuild/archive/TSCH2/SPEC.md` Q37.54, `packages/server/src/schedule/calendars/link.ts`: `list` answers `{ connected, provider, connectionId, calendarId, timeZone, syncedAt, errorCode, signedIn, calendars }`, `calendars` null when not signed in, in a read-only workspace or, with `schedule_calendar_call_failed`, when the vendor fails; `connect` takes a `google_calendar` or `microsoft_calendar` connection of the tenant (`NOT_FOUND` otherwise, `schedule_calendar_connector` for another connector), also needs the grant `config.edit.workflows` and the feature `connectors.oauth`, replaces the link of another connection, leaves the link of the same one as it is (a renewed sign-in keeps the calendar and its busy time, and emits no `schedule.calendars.changed`) and answers `{ url }`, the sign-in page of `startOAuthFlow`; `choose` takes `{ calendarId }`, one the vendor lists now as writable (`schedule_calendar_unknown`), makes the coming bookings get their event in it; `disconnect` removes the link only; both answer the link without `calendars`; a new link and `choose` emit `schedule.calendars.changed`, which runs the sync at once; no answer holds a token) |
| `schedule` (feature `schedule.core`, no grant) | `slots`, `book`, `cancel` (track TSCH, `docs/design/part-37.md` §4: through the caller's `ctx.store` only, source `manual`; `slots` takes `from?`, `days?` (1 to 31) and answers `{ timeZone, slots }`; `book` takes `slotId`, `title`, `customer`, `location?`, `notes?`, `commandId` and answers the booking row, the same `commandId` booking once, `CONFLICT` `schedule_slot_taken`, `VALIDATION` `schedule_slot_unavailable` or `schedule_day_full`; `cancel` takes `bookingId`, `commandId?`, a booking the caller may not read `NOT_FOUND`; unbound `VALIDATION` `schedule_not_bound` or `schedule_binding_stale`, path `schedule`) |
| `schedule.bookings` (feature `schedule.core`, no grant) | `upcoming` (track TSCH, `docs/design/part-37.md` §4: `limit?` 1 to 100, default 20; `{ rows }`, the held and confirmed bookings the caller may read from now on, by start) |
| `knowledge.sources` (feature `knowledge.crawl`, grant `customize`) | `list`, `add`, `remove`, `crawl` (track TKNW, design part 37 §4, `packages/server/src/procedures/knowledge.ts`: one website source per workspace, its address checked by the gate on `add`; `add` and `crawl` are `spend` and queue the job `knowledge.crawl`, at most 3 crawls of one site per UTC day counted with `countRequest` keyed by tenant, bare host and day, so `remove` and `add` again do not reset it; `remove` deletes the pages and archives the website facts no person edited; a source answers no person id and no page text) |
| `knowledge.items` (feature `knowledge.core`, grant `customize`) | `list`, `create`, `update`, `archive`, `pin` (TKNW: the facts in display order, at most 500 not archived (`knowledge_item_limit`), a person's change marks the fact `edited`, a boolean, never who) |
| `knowledge.playbook` (feature `knowledge.playbooks`, grant `customize`) | `get`, `override`, `reset` (track TKNW2, design part 37 §4: the published playbook of the workspace's trade, the AI setting `playbook.trade`, with the sections the workspace replaced; no input names a segment, a version or a tenant; `override` checks the section's content and refuses by path and code; the inbox's reply reads the same playbook with `playbookFor`) |
| `knowledge` (feature `knowledge.core`, any member) | `search` (TKNW: `retrieveKnowledge` in the caller's workspace, `{ facts: { id, category, title, content }[] }`, no archived fact) |
| `workflows` (feature `workflows.core`, grant `config.edit.workflows`) | `list`, `runs`, `runGet`, `cancel`, `retry` |
| `workflows` (feature `workflows.core`, any member) | `start` (`workflowId`, `recordId?`, `commandId`; `{ runId }`) |
| `approvals` (feature `workflows.approvals`, any member) | `list`, `get`, `decide` |
| `workflowHooks` (feature `workflows.incoming`, grant `config.edit.workflows`) | `list`, `create`, `rotate`, `remove` |
| `webhooks` (feature `webhooks.core`, grant `manageMembers`) | `events`, `list`, `create`, `update`, `rotateSecret`, `remove`, `test`, `deliveries`, `redeliver`, `resume` (track T09E, design part 9, 4.3, `packages/server/src/webhooks/store.ts`: `create`, `resume`, and `update` of the address, events, types or `status: 'active'` need all rights of the endpoint's role in the published configuration, else `run_as_exceeds`; a support session gets `FORBIDDEN` on `create`, `update`, `rotateSecret` and `resume`; `create`, `rotateSecret`, `resume`, and `update` of `url` or `status` need a fresh sign-in; the secret is answered by `create` and `rotateSecret` only; `deliveries` names a record only to a caller whose store returns it; at most 10 test events per endpoint per hour) |
| `portalSettings` (feature `portal`, grant `manageMembers`) | `get`, `set` (T20AS11, design part 20 4.4: the tenant's customer portal on or off, its title and session limits; `set` is one `commitChange` with a `version` check (0 = no row), shorter limits cut existing sessions and `enabled: false` deletes every portal session and code of the tenant) |
| `portalUsers` (feature `portal`, grant `manageMembers`) | `list`, `invite`, `update`, `disable`, `enable`, `remove`, `resendInvitation`, `sessionsEnd` (T20AS12, design part 20 2.6, 4.4: the people outside the workspace invited to its customer portal; each write is one `commitChange` whose audit detail and payload `{ portalUserId }` never hold an address; a disabled, removed or re-addressed user loses every session and code in the same transaction; the linked record is read through the caller's own store; the invitation is sent in the request, at most 5 to a user in 24 hours) |
| `portalDomains` (feature `portal.domains`, grant `customize`) | `list`, `request`, `verify`, `remove` (T20ES03a, design part 20 2.23, 3.3, 4.4: the portal on names of the tenant's own, inputs, outputs and errors as `domains.*`; one implementation with the workspace's, the surface `PORTAL_DOMAINS` of `custom-domains.ts`, on `platform_api.portal_domain_*` and the hosting project `portal` (`HOSTING_PORTAL_PROJECT_ID`); `request` and `verify` answer `NOT_FOUND` while that project is unavailable; removal drops the name from this process's resolve cache and ends the portal sessions made on it in one `commitChange` (`portal.domain.removed`), and activation ends any left on it) |
| `limits` (grant `manageMembers`) | `status` |
| `publicApi` (feature `api.keys`) | `self`, `schema` (T09AS07, design part 9 2.13: for an API key at `/api/v1` only, a session gets `NOT_FOUND`; no grant, no input; `self` answers `{ key: { id, name, expiresAt }, role: { id, name }, tenant: { id, name } }`; `schema` answers `{ recordTypes }`, what the key's role may see of the published configuration, in the shape of `config.resolved`) |
| `apiKeys` (feature `api.keys`, grant `manageMembers`) | `create`, `rename`, `usage` (T09AS09, design part 9 4.2: `create` and `rename` are `FORBIDDEN` in a support session and in a preview and need a sign-in no older than 15 minutes; `create` judges the caller's roles, read in its own transaction, against the role of the key (`run_as_exceeds`), counts the active keys under a lock per tenant (`too_many_keys`, `api.keys_max`) and is the only answer that ever holds the key; `rename` takes `expectedVersion`; `usage` gives the hours of one key over 1 to 30 days) |
| `apiKeys` (grant `manageMembers`, lock-exempt) | `list`, `revoke` (they answer in a read-only or shut workspace and without `api.keys`, so a leaked key can be found and stopped there; `list` holds no hash; a revoked key is refused from its next request) |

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
Every answer of `/api/rpc` carries `cache-control: no-store` unless it already names a
`cache-control`: a handler's answer and every refusal of the request path alike (T13AS03,
`rpcStage` in `packages/server/src/middleware/rpc.ts`; docs/design/part-13.md §4.1).

The client app calls the API with one oRPC client, `api` in `apps/client/src/api.ts`
(TanStack Query on top): every request carries `x-build-id`, and the answers
`REFRESH_REQUIRED` and `UNAUTHENTICATED` become app events the shell listens to.

Compatibility (S078): `pnpm contract:export` writes `contracts/<date>-<buildId>.json`;
`pnpm check:contract` fails when the current contract removes or renames a procedure or
field, or adds a required input, relative to any export of the last 30 days.

Public API (track T09D): a procedure whose meta has `publicApi: true` is public; the rule (scope
`tenant`, no `grant`, not `lockExempt`) is in `packages/api-contract/src/meta.ts`. `src/public.ts`
holds `PUBLIC_API_VERSION` (`v1`), `publicPaths` (the dotted paths of the marked procedures) and
`publicContract` (the contract cut down to them, with the same leaf objects). The check `public-api`
(`tools/checks/public-api.mjs`) fails on a mark that breaks the rule, on a committed document that
differs from the generated one, and on a path that is not `POST /<group>/<name>`. `pnpm api:openapi`
(`tools/api/openapi.mjs`, `@orpc/openapi`) writes `packages/api-contract/openapi/v1.json`. The route
`GET /api/v1/openapi.json` (`packages/server/src/routes/openapi.ts`, stage `open`) serves it,
imported through the subpath `@erp/api-contract/openapi/v1.json`, never from the package index.
`pnpm contract:export` also writes `contracts/<date>-<build id>-public.json`, and `pnpm check:contract`
keeps the public procedures for 365 days from such an export. The feature key is `api.keys`; the keys
and the `/api/v1` handler were built by track T09A ("API keys and the public API (track T09A)", the last
section of this document). Policy for callers: `docs/API.md`.

Limits and metering of a key's request (T09AS08, `packages/server/src/api-keys/{stage,usage}.ts`): once
the credential and the tenant state read for the request are accepted, `chargeRate` charges the tenant's
and the key's bucket; then the quota `api.calls_month` (metric `api_key_calls`) is checked and an admitted
call counts in it. Every request with an API key that passed the rate, whatever its answer, adds one call
(and one error from status 500 on) with the address `clientIp` gives to `platform.api_key_hours` before
the answer leaves (`noteKeyUse`). These writes and the `usage_add` of a request share one helper,
`coalescedWrites` of `packages/server/src/usage.ts`: at most one write per tenant and key in flight, the
rest summed into the next batch, so a flood of one key takes one platform connection.

Track T07A adds three feature keys, `notifications.inbox`, `notifications.email` and `notifications.push`: all off, in no plan until the owner decides (`docs/HUMAN_TODO.md`, T07AS15). The rows of `notifications`, `people` and `push` above were added by the procedure steps; section 23 describes them.

Device procedures (feature `device.copy`, track T13A; `packages/api-contract/src/contract/device.ts`):
`device.open` takes `{ storeId, index }` and answers the mode, the key and store id (none in mode
`memory`), `fresh`, `same`, `changed`, `types` (digest and `offDevice` per type) and `me` (built
as `me.get`); `device.settingsGet` and `device.settingsSet` (grant `customize`, one audit row per
change, event `device.settings_changed`) read and set the tenant's mode. Every answer below
`/api/rpc/` carries `cache-control: no-store` (the first middleware of `app.ts`, refusals and
500s included), so nothing on the path is cached.

Offline procedures (feature `offline.use`, track T21B; `packages/api-contract/src/contract/offline.ts`):
nine procedures over `tenant.offline_settings`, `tenant.offline_working_sets` and
`tenant.offline_devices`. `offline.settingsGet`, `offline.settingsSet`, `offline.workingSetSet`
and `offline.workingSetRemove` need the grant `customize`: they read and change the tenant's consent,
window (`maxDays` 1 to 13), roles and working sets (at most 20 types, 2,000 rows per type and 5,000
in all). The three writes answer `FORBIDDEN` in a support session and in a preview, before any input
is read; a value out of range is `VALIDATION` `out_of_range`; setting `allowed` to false revokes every
active device of the tenant (reason `settings`). `offline.policy` (any member) answers the caller's
eligibility and the working sets of the types the caller may read, with filters that still check
against the type as the caller sees it. `offline.enroll` (any eligible member) adds a device (label
1 to 80 characters, at most ten active devices per user, else `VALIDATION` `too_many_devices`) and
answers `FORBIDDEN` when not eligible. `offline.devices` lists the caller's own devices;
`offline.devicesAll` (grant `manageMembers`) lists the tenant's; both list active devices first, then
newest, at most 500. `offline.deviceRevoke` revokes the caller's own device (reason `user`) or, with
`manageMembers`, any device of the tenant (reason `admin`); any other id is `NOT_FOUND` and writes
nothing. `offline.deviceRevoke` is lock-exempt: a lost device can be revoked while the workspace is
shut or read-only; the settings writes are not. Refusal codes: `FORBIDDEN` (no grant, support session,
preview, not eligible), `NOT_FOUND` (feature off, or a device that is not the caller's to revoke),
`VALIDATION` (`out_of_range`, `unknown_type`, `unknown_role`, `unknown_field`, `invalid_shape`,
`invalid`, `too_long`, `too_many_devices`). `FORBIDDEN` may carry `data.reason` (`forbiddenDataSchema`,
`{ reason: string }`); only `offline.enroll` fills it, with the reason `offline.policy` answers.
`offlineEligibility` (`packages/server/src/offline/`) decides eligibility from the server's own
state only, in this order: `support` (a support session), `preview` (any preview header value),
`not_allowed` (no settings row, or `allowed` false), `role` (the caller holds none of `role_ids`);
`offline.enroll` checks it again inside its transaction. Feature `offline.use` is off and in no plan.
Nothing in the app calls these procedures until track T21C; no job and no `outboxHandlers` entry is
added, the events (`offline.settings_changed`, `offline.device_enrolled`, `offline.device_revoked`) have no handler. Migration:
`packages/db/migrations/tenant/2100_offline.sql`.

`offline.check` (any member, read; track T21C, step T21CS01; `packages/server/src/offline/check.ts`)
takes a device id and up to 500 items `{ typeId, id, version }` of at most 20 types (more:
`VALIDATION` `too_many_items` with path `items`; an empty list renews the window). The device row is
looked up in the request's tenant for the signed-in user only, else the grant is `unknown`; a revoked
device answers `revoked` with its reason, an ineligible member `not_eligible` with the reason of
`offlineEligibility`; only `active` checks items, through `checkItems`
(`packages/server/src/device/check.ts`, the one check `device.open` also runs: readable types with
their digest, ids only through `getMany` of the caller's store, at most 500 changed rows; a version
`0` answers the readable row) and answers `until` = now plus `maxDays` days. The answer carries
`permissionsVersion` and `configVersion` as `me.get` does. A check of an active device writes
`last_check_at` (audit `offline.device_seen`, event of the same name, ids only) at most once in 24
hours and never while the tenant is read-only. `offlineEligibility` gains the reason
`device_memory` after `preview` (no feature `device.copy`, or the tenant's device mode `memory`), so
the order is `support`, `preview`, `device_memory`, `not_allowed`, `role`. `offline.deviceRevoke`
with reason `admin` adds the change-feed subject `offline.device` for the device's user to its event,
so an online device re-checks within one feed poll.

Track TS7A: the error `SERVICE_UNAVAILABLE` (503, data `{ retryAfterSeconds }`, header `Retry-After`) is answered by the client, staff and portal API for connection failures to the database only, never for a failure inside a started transaction (`isDbUnavailable` of `@erp/db`).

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
  Since part 5 (T05S05) the hand-off is made by `signin_handoff_create` and carries the
  calling session's `methods`, `authenticated_at` and stay-signed-in choice; it is made for a
  member or for a person with an open invitation for their verified address, takes an optional
  `host` (must be the tenant's) and `next` (followed only when a safe path), and the tenant host
  accepts it only within its sign-in policy and limits (`handoffRefusal` in
  `packages/server/src/auth/handoff.ts`); the new session keeps the carried sign-in time.
- Staff instance (`packages/server-admin/src/auth`): separate tables (`staff`), secret
  `ADMIN_AUTH_SECRET`, cookie `erp_admin`, 12-hour sessions, email code followed by a
  mandatory authenticator-app code. The admin API accepts a session only if it comes from
  this instance and has passed the second factor.
- Support sign-in: the admin API creates a `support` hand-off for a tenant user; the tenant
  host redeems it into a session with `support_staff_id` set and an expiry of at most one
  hour that is never extended. `me.get` reports it, the client shows a banner, and
  `actor.staffId` goes into every audit row.
- Function adapter (track T01A, F-01, design part 1 section 2.1): the client instance runs on
  `functionAdapter()` (`packages/server/src/auth/adapter-functions.ts`), which reaches schema
  `auth` only through the keyed `platform_api.auth_*` functions (§3). `AUTH_KEYS` in
  `packages/server/src/auth/keys.ts` lists, per model, the key columns the library may look rows
  up by and the function serving each, plus the write functions. Every operation calls the
  function of the first `eq`/`in` condition on such a key (lists page by page, arrays in chunks
  of 200), then applies the other conditions, sort, offset, limit and select in JavaScript. A
  query with no key condition throws `AuthKeyRequiredError` (`AUTH_KEY_REQUIRED`) before any SQL,
  and a write the model has no function for throws `AUTH_WRITE_NOT_ALLOWED`; the library's keyless
  clean-up of expired codes is replaced by `sweepExpiredVerifications()`. The census: with
  `AUTH_CENSUS_FILE` set, each keyed call appends `{model, operation, key}`; the committed
  `packages/server/test/auth/census.json` is the result of the server suites and four browser
  specs, and `census.test.ts` fails for a key not in `AUTH_KEYS`. Rate limits, member counts and
  the Stripe store go through the same functions; the staff instance keeps its own adapter.
- `auth.session.host` (T01AS08): every session records the normalised host it was created on
  (`normaliseHost`, lower case, no port, no trailing dot; null for a server call without a
  request; the hand-off gives the redeeming host). `domain_deactivate` ends exactly the sessions
  of a disconnected custom domain (§5).
- Support sign-in and staff access (T01AS07, T01AS20, design part 1 section 2.10): `support.start`
  stores the staff member's display name on the hand-off (`staffDisplayName()`, never the email).
  The redeem route reads it with `handoff_staff` and writes the tenant's `tenant.staff_access` row
  through `commitChange` (audit `staff_access.start`, event `staff_access.started`) before the
  session is created; when that row cannot be written, or the hand-off has no staff name, there
  is no session. The event emails the tenant's admins (§5), and members holding `manageMembers`
  read the list at `/settings/staff-access` (`staffAccess.list`, §10). A support session must name
  its hand-off, which opens one session only (§3, T01AS23).
- Every sign-in method (track T05: password, authenticator, passkey, Google, Microsoft, the tenant's policy, the session rule and the carried hand-off proof) is described in the section "Every sign-in method (track T05)" at the end of this document; where it differs from the statements above, that section is the built state.

- Sessions on the staff workspace host (track T19W): a session issued there records the workspace host in `auth.session.host` and is accepted only there; see section "Staff workspace host (track T19W)".

### A support sign-in and a staff change (track T12G)

A staff member who was disabled, or whose role lost `support.signin`, must not get into a tenant,
also not by a link made just before or by a call already running.

- `support.start` takes the staff-change lock shared (`lockStaffChangesShared`,
  `packages/server-admin/src/auth/managers.ts`) as the first statement of its transaction and then
  reads the caller's rights fresh from the tables (`editorRights`), never from the gate's cache.
  Staff changes take the same lock exclusively, so a start either sees the committed change and
  answers `FORBIDDEN` (before it looks at the tenant or the user), or the change finds the hand-off
  the start made and ends it in its own commit.
- The redeem asks `platform_api.handoff_staff_allowed(handoff_id)` (migration
  `platform/1204_handoff_staff_allowed`, tenancy §3) twice. The function is true only for a
  `support` hand-off whose staff member is not banned and is `owner` or holds `support.signin`; it
  is false for everything else and changes nothing. The first question comes after the tenant check
  (the hand-off's tenant is the host's), the membership and the staff name, and before the row of
  `tenant.staff_access`: a no gives `404` with no row, session or cookie. The second comes after the
  session is made: a no deletes that session and sends no cookie, while the `staff_access` row and
  its email stay, since the sign-in was attempted.
- The wrapper `handoff_staff_allowed` of `packages/db/src/platform-api.ts` asks in a read committed
  transaction that takes the staff-change lock shared before each question, so it waits for a
  change that is still running and reads what it committed.
- Both waits for the lock are limited to 3 s (`staffChangeWaitMs`, T12GS06b). The redeem then gets
  `false` and answers its `404`; `support.start` answers the internal error and writes nothing.
- So the link of a disabled staff member no longer opens: the change ends their support hand-offs
  and sessions, and a redeem that had already spent the token is refused by the questions above.

- Network allow-list (track T12F): a tenant may limit the ranges its members use the workspace from
  (`docs/contracts/tenancy.md` §6.2). The list is one row per tenant in `tenant.network_policy`
  (migration `1215`; no row means no restriction; `erp_admin` may only read it) and applies only while
  the tenant holds the feature key `signin.network` (off by default; billing stages never take it
  away). `networkRefuses` (`packages/server/src/network-policy.ts`) is the one place that decides;
  `network.ts` reads addresses and ranges, and the address comes from `trustedClientIp`
  (`middleware/client-ip.ts`: the configured header or hop count, no fallback; an unreadable address
  is in no range). Order of checks in `authenticate` (`middleware/session.ts`): no session `401`,
  workspace host `401`, tenant `401`, then the network `403 NETWORK_NOT_ALLOWED`, then enrolment-only
  and membership. Entry points: `/api/rpc` procedures of a tenant; `/api/auth/*` on a tenant host
  (`networkGate` in `middleware/network.ts`, inside the router and before the library, so what is `404`
  stays `404`; from outside, without a session of the tenant, only the sign-in and second-step
  routes are refused); every session the library creates there (the session hook, the second layer);
  `GET /api/connections/oauth/finish`; `GET /api/handoff/redeem` of a `self` hand-off; and, since track
  T09A, `/api/v1` for every accepted credential (§6.8 there; "API keys and the public API (track T09A)").
  The policy is
  cached 30 s per process ("no row" too), forgotten on save, and a failed read ends the request with an
  error. Exempt: support sessions and the `support` hand-off, `POST /sign-out`, the Stripe webhook,
  portal sessions, the platform address, and requests with neither a member session nor a credential of
  `/api/v1` (signed file links, webhooks, the website chat). Two procedures, `signin.networkGet` and `signin.networkSet`
  (`procedures/signin-network.ts`; grant `manageMembers`; saving needs a fresh sign-in, the stored
  `version` and a list that is empty or holds the caller's own address; audit `signin.network_set`).
  With the key off a stored list is kept and both procedures still work, so it can be repaired; with
  the key off and no list they answer `NOT_FOUND`.

Company sign-on (OpenID Connect and SAML) and the directory feed (SCIM) are in "Company sign-on and
directory provisioning (track T12E)" below. Every OpenID Connect connection has a redirect address
of its own, `/api/sso/oidc/callback/<connection id>`; SAML has one address per host.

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
- Tax (track T01C): `checkoutParams` gives every Checkout session `automatic_tax: { enabled:
  true }`, `tax_id_collection: { enabled: true }` and `billing_address_collection: 'required'`;
  there is no switch. With a Stripe customer it sends `customer` instead of `customer_email` and
  `customer_update: { address: 'auto', name: 'auto' }` (Stripe allows `customer_update` only with
  `customer`). Stripe Tax and the price's tax behaviour ("exclusive") are settings at Stripe
  (`docs/HUMAN_TODO.md` items 5.3 and 12.2). The stand-in keeps the three fields on the session,
  refuses an unknown customer, `customer` together with `customer_email`, `customer_update`
  without `customer`, and automatic tax for a customer with no address unless
  `customer_update[address]=auto`; it adds a tax of `MOCK_TAX_RATE` (25%) to `amount_tax` and
  `amount_total` and shows it on the fake page; "Pay" enters a Swedish address. `pnpm test:live
  stripe` expects a tax line.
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
  billing user (`provision_tenant`), organization, owner as member, the owner's `admin` role, the
  default legal entity, first configuration version pinned to the newest CRM template, funnel
  `payment_completed`; then the subscription row is written. Every part is skipped when done, so a
  repeated run completes the same tenant. The configuration version is the mark that the workspace is
  made (`provisionState`): a later run adds no member and no role, so a founder the workspace removed
  or demoted stays so. Runs for one signup in one process share one run. `signup.status` answers
  `started`, `paid` or `provisioned` (with a hand-off URL once the workspace is made and while the
  owner is a member; a founder who is no member any more reads `paid`); for a paid signup whose
  workspace is still not made after `RESUME_AFTER_MS` (15 s) it runs `provision` again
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
- Billing stages (track T01A, T01AS05, T01AS22, design part 1 section 2.5): `billing_stage` (§3)
  gives four stages and two dates. `restricted_at = coalesce(grace_until, past_due_since +
  grace_days)` and `shut_at = coalesce(shut_until, restricted_at + greatest(shut_days -
  grace_days, 0))`, with the defaults 14 and 30 days. `ok` has no `past_due_since` (both dates
  null); `past_due` lasts until `restricted_at` (members work, the payer is alerted);
  `restricted` until `shut_at` (read, search and export, every change refused with
  `TENANT_READ_ONLY`, §4); then `shut` (`TENANT_LOCKED`; only the lock-exempt `me` and `billing`
  answer, so the payer reaches the payment page). A grace extension moves both dates. The same
  formula is `stageOf()` in `billing/grace.ts`. `me.get` and `billing.status` carry `stage`,
  `readOnlyAt` and `shutAt`, and `locked` means stage `shut`. Staff set the shut date in
  `overrides.setGrace` with `shutDays` (days after the start of the overdue payment, 0 to 3650)
  or `shutUntil` (a date, or null to clear it); `overrides.get` returns `shutDays`, `shutUntil`,
  `stage`, `restrictedAt` and `shutAt` inside `billing`.
- Service credits (track T11C; `packages/server-admin/src/credits/`): a month that falls below a
  band of `platform.credit_schedule` earns each paying tenant a credit, applied as a negative
  Stripe customer balance that Stripe takes off the next invoice.
  - The figure: one availability for the month for all tenants (the platform is one deployment).
    `uptimeSource()` reads it from `UPTIME_SOURCE=file:<path>` (JSON `{ "YYYY-MM": <percent> }`),
    else from Better Stack (`BETTERSTACK_API_TOKEN`, `BETTERSTACK_MONITOR_IDS`: the lowest
    availability of the listed monitors, the largest downtime), else it is typed by staff
    (`credits.setUptime`, source `manual`). A typed figure is kept as it is; the others are read on
    the first page of a computation and stored in `platform.uptime_months`. No error message holds
    the token or a response body.
  - The fee: the sum, excluding tax, of the tenant's Stripe invoices of the month that are `paid`
    (created in the month, UTC); the customers come from `tenantCustomers()`
    (`server-admin/src/auth/customers.ts`: the organization's customer first, else the newest
    subscription's; a tenant without one gets no row). Only monthly prices are credited: an
    invoice line longer than 31 days fails the tenant (`period_over_month`); invoices in two
    currencies count the currency with the largest fee and the row's reason is `mixed_currency`.
    The credit is `floor(fee × pct / 100)`, never more than the fee, with `pct` the largest
    `credit_pct` of the bands whose `below_pct` is above the availability (99.9 exactly earns
    nothing).
  - States: `none` (no fee or no band), `computed` (a credit to apply), `applied`, `waived`. A
    recompute changes only `none` and `computed` rows: an `applied` or `waived` row is never
    touched. Computing a month that is already applied (for example after a late invoice) can
    leave a `computed` credit in an applied month; the automatic run never applies it, and staff
    apply it with `credits.apply`, the page's Apply button or `pnpm credits:run --month <m>
    --apply --staff <id>`.
  - Locks and pages: every write of a month takes `pg_advisory_xact_lock(1105, hashtext(month))`
    for the whole transaction, Stripe calls included, so two calls at once go one after the
    other; a schedule lock keeps the bands fixed during a page. `computeCredits(month, { after,
    budgetMs })` and `applyCredits(month, { after, budgetMs })` work on groups of four tenants in
    id order within the budget (at least one group) and answer `done` and `next` (the last tenant
    done, passed back as `after`); `runMonthlyCredits(now, { budgetMs, resume })` answers `done`
    and `resume`, an opaque string of month, phase, cursor and counts (an unreadable one starts
    afresh: every step is idempotent). A failure is `{ tenantId, code }` only, never a Stripe
    message.
  - The balance transaction: for each `computed` row with a credit, `applyCredits` first lists the
    customer's balance transactions and reuses one whose metadata names the tenant and month
    (its amount must be minus the credit, else the tenant fails `amount_mismatch`; Stripe forgets
    idempotency keys after 24 hours); otherwise it creates one of minus the credit with the key
    `credit:<tenant id>:<YYYY-MM>`, the description "Service credit <YYYY-MM>" (catalog text
    `serviceCredit.description`) and metadata `tenant_id` and `month`. Only ids, the month and
    amounts go to Stripe. The row becomes `applied` (transaction id, `applied_at`, `applied_by`)
    only while it is still `computed` with the amount sent, else it fails `row_changed` and the
    next call finds the transaction. The month's `applied_at` is set once no credit is left
    `computed`.
  - The run: `pendingCreditMonths(now)` is the last three complete months not yet applied, oldest
    first. `runMonthlyCredits` leaves a month alone on day 1 of the next month, computes it on
    every run from day 2 until it is applied (so a tenant that failed one day is credited a later
    one), and from day 5 applies it in the same run unless staff hold it (`skipped: 'held'`; a
    held month is still recomputed). A month without a figure (`no_uptime`, `uptime_failed`) is
    skipped and the run goes on. A missed day is made up by the next run (catch-up).
    `computeCredits`, `applyCredits`, `runMonthlyCredits` and `pendingCreditMonths` are exported
    from `@erp/server-admin`; no cron calls them yet: track T11D's fleet tick will. Until then
    staff use the page or `pnpm credits:run` (section 16).
  - The stand-in (`tools/stripe-mock`) answers `GET /v1/invoices` (customer, status, `created`
    bounds, paging; every invoice of "Pay" and renewals is kept, with `total_excluding_tax` and
    `total_taxes`), `POST /mock/invoices` (to plant an invoice), `POST` and `GET
    /v1/customers/:id/balance_transactions` (the `Idempotency-Key` replays the first answer for
    the same parameters and answers 400 `idempotency_error` for others) and a `balance` on
    customers that a renewal uses.
- Two more meters in `usage_daily`: `api_errors` (one per tenant request answered 500 or more,
  or whose handler chain rejects, written in the same batch as `api_calls` by the usage stage) and
  `emails_sent` (`sendEmail` of `@erp/server` adds one after a successful send when
  `EmailMessage.tenantId` is set; a failed usage write is logged as `usage.write_failed` and never
  fails the send; the sign-in code email on a tenant host and the invitation email pass their
  tenant, the code email on `app.<domain>` passes none). `usage.daily` returns every metric of a
  day in `metrics`, beside `apiCalls`, `seats` and `records`, so a meter added later shows without
  a change to the procedure. Design: `docs/design/part-11.md`.
- `emails_sent` for tenant mail is written by the tenant path of `sendEmail` (one per `sent` row it inserted, for `tenant.id`, whatever `tenantId` the caller also sets).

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
| `credits.months`, `month`, `schedule` (service credits, track T11C) | `credits.read` |
| `credits.setSchedule`, `setUptime`, `compute`, `apply`, `hold`, `waive` (track T11C) | `credits.manage` |
| `jobs.overview`, `jobs.failures` (workers, queues and failed jobs of every tenant database, read as `erp_dispatch` through `@erp/db/queue`; track T02A) | `jobs.read` (owner, support) |
| `jobs.retry`, `jobs.discard` (one failure; the tenant and outbox id come from the failure row; track T02A) | `jobs.manage` (owner) |
| `rollouts.create`, `list`, `get`, `targets`, `start`, `pause`, `resume`, `cancel`, `rollback` (track T11E) | `upgrades.run` |
| `changeSets.list`, `get`, `preview` (track T11E) | `templates.read` |
| `changeSets.create`, `apply` (track T11E) | `templates.write` |

`staff.roles` holds `owner` (all eleven permissions, `audit.read` and `usage.read` included) and
`support` (`tenants.read`, `templates.read`, `support.signin`, `audit.read`, `usage.read`,
`billing.override`); the gate reads them from `STAFF_ROLES`, the list the seed writes. The gate
answers 401 without a staff session with its second factor and 403 when the role lacks the
procedure's permission. Every procedure not in `READ_ONLY_PROCEDURES` (`server-admin/src/audit.ts`)
leaves one `platform.staff_audit` row, written in the handler's own transaction or by the app
after a successful answer; a refused or failed call leaves none.

Service credits (track T11C): `STAFF_PERMISSIONS` now has thirteen entries; `owner` holds
`credits.read` and `credits.manage`, and `support` also holds `credits.read` (it sees the months,
a month's tenants and the schedule, and is refused the six writes at the gate before any handler
runs). `credits.months`, `month` and `schedule` are in `READ_ONLY_PROCEDURES`, so the six writes
leave a staff audit row each (`waive` targets `tenant:<id>`; the month is in the input summary).
The automatic run and `pnpm credits:run` leave a row of their own for each computation or
application that wrote something: action `credits.compute` or `credits.apply`, target the month,
`detail.source` `auto` or `cli` and the counts, `staff_id` null for the run and the `--staff` id
for the command, written in the same transaction as the work. The page `/credits` of
`apps/admin` (`src/routes/credits/`: months, one month's tenants, the schedule) shows a write
button only to a role holding `credits.manage`; its components live in the admin app and not in
`packages/blocks-staff`, because that package may import only `@erp/blocks` and the page needs
`@erp/ui` and the catalog. Permissions are proved by `server-admin/test/credits/permissions.test.ts`,
`server-admin/test/coverage.test.ts`, `server-admin/test/gate/gate.test.ts`,
`api-contract-admin/test/contract.test.ts`, `server/test/isolation/staff.test.ts` (the K2 staff
rows) and the browser test `e2e/admin/credits.spec.ts` (support reads and sees no write button).

Since track T02A (merged after track T11C) there are fifteen staff permissions: `jobs.read` (held
by `owner` and `support`) and `jobs.manage` (held by `owner` only) join the thirteen above.

- **Tenant list** (`tenants.list`): keyset paging. The input takes `limit` (default 50, at most
  200), `cursor`, the filters `status`, `planKey`, `region` and `databaseId`, `search` and
  `sort` (`created_desc`, the default, or `name_asc`); `offset` is kept and ignored when a cursor
  is given. The answer holds `tenants`, `total` and `nextCursor` (`null` on the last page). A
  cursor is the base64url of `<sort>|<key>|<id>`: the key is `created_at` as PostgreSQL prints it
  (microseconds kept) for `created_desc` and `lower(name)` for `name_asc`. A cursor that is not
  canonical base64url, has a key or id of the wrong shape, or belongs to the other sort is 422
  with the issue `invalid_cursor` on the path `cursor`. Each sort is served by an index of
  migrations 1100 and 1101, built `concurrently`: `tenants_created_idx` on
  `(created_at desc, id desc)` and `tenants_name_idx` on `(lower(name), id)`. Search is a
  case-insensitive contains match on the name, the subdomain and every hostname of
  `tenant_domains` (`%`, `_` and `\` match literally), and an exact match on the id when the text
  is a UUID. `total` is the exact count of the rows of the filters and the search, without the
  cursor. Each row also carries `createdAt`, `region`, `databaseId` and `lastActiveDay` (the
  latest day with `api_calls` in `usage_daily`, absent when there is none; looked up for the rows
  of the page only). The page at `/tenants` of the admin app keeps its state in the address
  (`search`, `status`, `plan`, `region`, `database`, `sort`, `cursor`), so a reload and Back return
  to the same page.
- **Isolation probe** (`probeIsolation` of `@erp/db`, `packages/db/src/isolation-probe.ts`):
  reads the catalog of each tenant database and probes it with live reads, and reports which
  rule of `docs/contracts/tenancy.md` is broken where. Options: `role` (default `admin`),
  `databaseIds` (default every tenant database configured for the role), `schemas` (default every
  schema whose name starts with `tenant` except `tenant_fn`), `env`, `appRoles` (default every
  `erp_` role except `erp_migrator`) and `clientRole` (default `erp_client`). The report is
  `{ ok, checkedAt, durationMs, databases: [{ id, relations, defects }] }`; a defect has a `code`,
  a `detail` and a `relation` or `role`. The ten codes are `not_table`, `rls_off`,
  `rls_not_forced`, `policy_count`, `policy_text`, `first_key`, `role_attribute`, `role_owns`,
  `client_privilege` and `rows_visible`. It only reads: every transaction is `read only`, the
  tenant setting is set only with `set_config(…, true)` inside a transaction, and a live read
  asks `select exists (…)` with no tenant and with a random one, never for a row. No tenant is
  left on a pooled connection (the test asserts it after every probe). `pnpm isolation:probe`
  (section 16) runs it, and track T11D runs it hourly as `erp_admin`.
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
- **Rollouts and change sets** (track T11E): fourteen procedures (`rollouts.*`, nine;
  `changeSets.*`, five), all with the feature `admin.core`; no feature key and no staff permission
  was added, so `owner` holds all fourteen and `support` only the three change set reads. The six
  reads (`rollouts.list`, `rollouts.get`, `rollouts.targets`, `changeSets.list`,
  `changeSets.get`, `changeSets.preview`) are in `READ_ONLY_PROCEDURES`; each of the eight writes
  leaves one staff audit row with target `rollout:<id>` or `changeSet:<id>` (the two creates name
  the new row, and `targetOf` looks at `rolloutId` and `changeSetId` first, so a rollback naming
  `tenantIds` is still `rollout:<id>`).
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

**Scheduled call of the admin API (track T02A).** `GET` or `POST /api/internal/cron` on the admin
API (`packages/server-admin/src/app.ts`, mounted before staff sign-in and the gate) is opened by
`CRON_SECRET` only: the same constant-time rule as the client route (`Authorization: Bearer` or
`x-cron-secret`; refused with 401 when the secret is wrong or unset), and it reads no cookie and no
session, so a signed-in owner without the secret is refused too. With the secret, and when
`DISPATCH_TENANT_DATABASE_URL` is set and no `staff` heartbeat is younger than 30 seconds, it runs
`drainOnce` for queue `staff` as `erp_admin` (`registerStaffJobs()`, no dispatch, 12-second budget).
It answers `{ drain: { ran, jobs, failed } }`; a drain that throws is reported without its text and
answered the same with `ran: false`. `apps/admin/vercel.json` has the every-minute cron entry
(`pnpm check`, deploy config, fails without it). `CRON_SECRET` is one value shared by both hosting
projects. Section 20.9 describes the drain; `docs/THREAT_MODEL.md` has the row.

### Restore one tenant (track TRST1)

Part 38 (`docs/design/part-38.md`) takes one tenant back, in place, to a moment of the last days.
Staff with the permission `tenants.restore` (the `owner` role) preview and start it for a tenant on
which the feature `tenant_restore` has been switched on. `docs/RUNBOOK.md`, "Restore one tenant to
a past moment", is the procedure; this subsection is the design as built.

**Components.** All of it is in `packages/server-admin/src/restore/` and its neighbours:
`engine.ts` (`requestRun`, `advanceRun`, `cancelRun`, `failRun`, the phase table `RESTORE_PHASES`),
`count.ts` (the counting phase and the report), `stage.ts` (copy into the stage), `swap.ts` (the
swap), `access.ts` with `../auth/tenant-restore.ts` (sign-in rows; the only folder that names
`auth` tables for this), `replay.ts` (replay hooks, excluded-users providers, guards),
`source.ts`, `fake.ts`, `neon.ts` (the restore sources), `outside.ts` (`RESTORE_OUTSIDE`),
`errors.ts` and `feature.ts`; `../procedures/tenant-restore.ts` (the five staff procedures);
`../jobs/tenant-restore.ts` (the job); `tools/tenant-restore/cli.ts` (`pnpm tenant:restore`) and
`tools/tenant-restore/capture.ts` (the fake source's capture); in `@erp/db`: `snapshot.ts`
(`snapshotTenantDb`, `snapshotPlatformDb`, `closeSnapshot`), `snapshot-fake.ts`, `restore.ts`
(`restoreStagePut`, `restoreStageClear`, `RESTORE_SWAP_SQL`) and `tenant-tables.ts`
(`TENANT_TABLES`, `TRANSIENT_TABLES`). `tools/rehearse/tenant-restore.ts` is the rehearsal
(`pnpm rehearse:tenant-restore`).

**Phases and states.** A run is one row of `platform.tenant_restore_runs` (section 3). Its states:
`requested`, `snapshot` (the source makes the copy), `checking` (guards and schema checks),
`counting` (the report), then for a dry run `finishing`; for a real run `staging`, `swapping`,
`auth`, `finishing`; the ends are `done`, `failed` and `cancelled`; `needs_command` is where a
swap that ran into the worker's transaction limit waits. `advanceRun(runId, { budgetMs, leaseOwner })`
claims a lease of 60 seconds (renewed with every saved step), runs the phase of the state, saves
the position in `phase_cursor` and answers when the budget (20 seconds for the job) is spent, so a
stop at any point resumes at the same page. A failure before the swap ends the run `failed` with a
code only (never a message: it could hold a URL or the reason), closes the snapshot and clears the
stage. From the swap's commit on, an error leaves the run in its phase to be resumed; a run is
never `failed` after its swap. `cancelRun` works until `staging` ends (`not_cancellable` after).
`requestRun` checks the request (`invalid_time`, `at_in_future` (less than a minute ago),
`at_too_old` (before the source's `window()` or the tenant's creation), `reason_length`,
`source_unavailable`; for a real run `preview_required`, `preview_expired` (24 hours),
`subdomain_mismatch`, `access_review_required`), writes the run row and the tenant's
`tenant.restore.requested` entry; one open run per tenant (`run_open`).

**The stage and the swap.** The staging phase copies the tenant's rows of every `restore`,
`guard` and `counter` table from the snapshot into `tenant.restore_stage` in pages of 500 rows
(20 for `files`) through `restoreStagePut`; each page is its own short statement. Before the
first page it clears the stages of the tenant's ended runs. The swap is one `commitChange` on the
tenant's database as `erp_admin` with the staff member as actor (action
`tenant.restore.applied`, `swap.ts`). In one transaction it: takes a lock of the run and stops if
the run's applied entry already exists (a swap never runs twice); reads the live configuration
version; calls `tenant_fn.restore_swap` (`RESTORE_SWAP_SQL`); runs the built-in replay step
`config.republish` (the restored published configuration becomes a new version above the greatest
live one, so configuration version numbers, which caches key on, never go back); sets aside the
tenant's unprocessed outbox events written after `at` (`processed_at = now()`, staff jobs
`job.staff.*` excepted; counts by topic and up to 10,000 ids go into the report); runs the
registered replay hooks; and writes the audit entry with the per-table counts and `undoAt` (the
second before the swap began). A throw anywhere rolls all of it back. After the commit the `auth`
phase narrows the tenant's sign-in rows (members added after `at` removed, roles lowered, never
widened unless `restoreRemovedAccess`; invitations after `at` deleted; every session of the
tenant deleted; erased users and deleted accounts never re-added) in one platform transaction, and
the `finishing` phase calls `rebuildPointers` of `@erp/jobs` for the roles `client` and `admin`,
closes the snapshot and writes the closing audit rows. When the swap runs into the transaction
limit it is rolled back, the stage stays and the state is `needs_command`: staff run
`pnpm tenant:restore resume --run <id> --staff <email>`, which sets `TENANT_TX_LIMIT_MS=0` for its
own process.

**`RestoreSource`** (`source.ts`; chosen by `RESTORE_SOURCE`): `window()` (the earliest moment the
host can restore to), `open({ runId, at, databaseIds })` (makes the snapshot; answers a `ref` of
host ids and database names only, and per database the connection overrides `{ host?, database? }`),
`reopen(ref)`, `close(ref)` and `sweep(olderThan)`. The URL itself is composed only in `@erp/db`
(`snapshot.ts`) from the configured admin URL with the overrides applied; the override host must be
the configured host or sit under a registered suffix. Kinds: `none` (default; every run refused
`source_unavailable`), `fake` (a second local database per database, made by `pnpm tenant:restore
capture` with `pg_dump` and `pg_restore` as `erp_rstcap_<ms>_…`, copied per run as
`erp_rstrun_<12 hex>_…`; refused when `APP_ENV` is production or a URL is not local) and `neon` (a
branch named `erp-restore-<run id>` at `parent_timestamp = at` with a read-only endpoint, deleted
at the end of the run and by `sweep` after 24 hours; calls go to `NEON_API_URL` with
`NEON_API_KEY` from one file listed in `tools/checks/egress-allow.json`, and the key is sent only
to Neon's own origin). A later `nightly` source (the AWS copy) fits the interface unchanged.
**`snapshotTenantDb(tenantId, override)`** returns a read-only `TenantDb` on the snapshot as the
admin role, with the tenant set as `getTenantDb` does (so the row-level policy applies on the copy
too), in its own pool of at most 2 connections.

**The manifests.** `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) gives every table of
schema `tenant` a restore kind: `restore` (replaced by the snapshot's rows), `keep` (never
rewound), `counter` (snapshot rows loaded, then the named columns merged to the larger value),
`guard` (as `restore`, but the run is refused `changed_since:<table>` when the live rows differ;
for posted documents and issued numbers) and `transient` (`restore_stage`). The entries for
`files` may carry `pageRows`. `RESTORE_OUTSIDE` (`restore/outside.ts`) does the same for every
table outside schema `tenant` that names a tenant (`platform`, `auth`, `staff`, `jobs`, `meta`,
the queue's schema): `keep`, `auth_restore`, `sessions_end` or `pointers`, each with a reason.
`packages/db/test/tenant-tables.test.ts` and `packages/server-admin/test/restore/outside.test.ts`
read the catalog and fail for a table without an entry and an entry without a table; `docs/HOWTO.md`
says how to add one. Replay hooks (`registerRestoreReplay`), excluded-users providers
(`registerRestoreExcludedUsers`), guards (`registerRestoreGuard`) and `REPLAY_REQUIRED` (a table to
the hook it needs: `erasures` to `privacy.erasures`, refused `replay_missing:<hook>` when the table
exists and the hook does not) are the extension points of other parts. The built-in guards are
`tenant_absent_at`, `online_step_since:<id>`, `changed_since:<table>`, `records_copying` (the
tenant's records are being moved to the split table, live or in the snapshot; also
`changed_since:storage_state` when its record layout differs), `replay_missing:<hook>` and
`no_owner_after`. The swap checks the record layout again under the tenant's shared lock, so a move
begun or flipped after the check phase ends the run `failed` with nothing changed. The counting phase
checks it again on every page of a record table, so a dry run never reports records per type
counted in two tables.

**The job, permission, feature and procedures.** The job `staff.tenant_restore.run` (queue `staff`,
`packages/server-admin/src/jobs/tenant-restore.ts`) is queued by `tenantRestore.preview` and
`.start` with the tenant's `job.staff.tenant_restore.run` event (`{ runId }`); it reads the run
only with `id = runId and tenant_id = <the job's tenant>` (another tenant's run: `failed`
`wrong_tenant`, nothing read), checks the feature, advances the run for up to 20 seconds and answers
`again` after one second until the run ends or waits in `needs_command`. The permission
`tenants.restore` is held by the `owner` staff role by definition (not a row of `staff.roles`;
`support` lacks it). The feature key `tenant_restore` starts off for every plan; staff switch it on
for one tenant with `overrides.setFeature` (audited), and every procedure, the job and the command
refuse a tenant without it (`FORBIDDEN`, `feature_off`). Procedures (`adminContract.tenantRestore`):
`preview` (`{ tenantId, at, reason }`), `start` (`{ previewRunId, confirmSubdomain,
restoreRemovedAccess?, confirmAccessChanges? }`) and `cancel` (`{ runId }`) need `tenants.restore`;
`get` (`{ runId }`) and `list` (`{ tenantId?, cursor?, limit? }`) need `tenants.read`, and `get` and
`list` are in `READ_ONLY_PROCEDURES`. All carry the feature key `admin.core`. No procedure returns a
record value. A real run's counting phase asks again for the review of role changes
(`access_review_required`) so the review `start` asked for covers what the run gives back.

**Audit.** The tenant's audit log gets `tenant.restore.requested`, `.previewed`, `.applied`,
`.failed` and `.cancelled` (details: ids, the time and codes, never the reason), each with an
event of the same topic that no handler takes; the staff audit log gets the procedure's row and
`tenantRestore.finished` at the end of every run (the command writes the request row itself with
`via: command`). Every outcome leaves both, a failure included. `tools/tenant-restore/cli.ts` prints
codes and totals only.

**Fleet, alerts and isolation procedures (track T11D).** Six staff procedures, defined in
`packages/api-contract-admin/src/contract.ts` and implemented in
`packages/server-admin/src/procedures/fleet.ts`: `fleet.overview`, `fleet.health` (`{ tenantId,
days? }`), `alerts.list` and `isolation.checks` need `fleet.read`; `alerts.acknowledge` and
`isolation.run` need `alerts.manage`. Both permissions are held by `owner` and `support` (migration
`1205`, `STAFF_ROLES.support`). The four reads are in `READ_ONLY_PROCEDURES`. The two writes leave
one audit row each (`alerts.acknowledge` target `alert:<id>`, `isolation.run` target
`isolation_check:<id>`); a malformed id or cursor answers `VALIDATION` before any lookup. No
procedure returns record data. `tenants.list` gets the optional input `health: 'ok'|'watch'|'bad'`
(it narrows to active tenants whose snapshot has that state; `total`, the cursor and the paging
keep their meaning) and each summary gets the optional field `health: { state, reasons } | null`
(null without a snapshot; a closed tenant is never in a `health` filter result). `isolation.run`
calls `runIsolationCheck` and answers `isolation_running` while another check holds the lease. The
screens that call these are deferred (`autobuild/UI_DEFERRED.md`).

### Staff access to a tenant database (track T12G)

A staff request opens a tenant database through `staffTenantDb` (`context`, `tenantId`, `access`,
`role`; `packages/server-admin/src/tenant-access.ts`). Before it hands the database out, it commits
one row in that tenant's own audit log: action `staff_access.<access>`, object the tenant, actor the
staff member (no user id), detail `{ procedure, staffName }` (the procedure's path and the staff
member's display name, left out when there is none; never an email, record value or input). One row
per request and tenant. It fails closed: when the row cannot be written the call throws and nothing
was read.

| Access | Procedures |
| --- | --- |
| `export` | `tenants.export` |
| `audit_read` | `audit.list` (staff) |
| `config_read` | `tenantConfig.draftGet`, `versions` |
| `config_write` | `tenantConfig.draftApply`, `draftDiscard`, `publish`, `rollback` |
| `upgrade` | `upgrades.plan`, `apply`, `rollback`; `rollouts.rollback` |
| `job_retry` | `jobs.retry` |
| `job_discard` | `jobs.discard` |
| `storage_read` | `recordStorage.tenant` |

`packages/server-admin/test/tenant-access/logged.test.ts` fails for another place in the staff code
that opens a tenant database. These write no such row, and why:

- `tenants.get`, the template usage of `templates.*`, `upgrades.candidates` and the fleet health
  tick read published versions and template pins only, no record and no log row.
- `tenants.delete` deletes the log with the tenant; `platform.staff_audit` keeps the record.
- The phases of a tenant restore run in the worker; `tenantRestore.*` logs through its own change
  before it reads.
- `isolation.run` checks grants and policies and reads no tenant's rows.
- The rollout tick (track T11E) runs in the worker or the cron route with no staff request; each
  upgrade it writes is in the tenant's log with the staff id that started the rollout.

Track T12H takes the staff API's reach into tenant databases away.

### The tenant's own audit log (track T12G)

- Migration `tenant/1220_audit_client_read` grants the client role `SELECT` on `tenant.audit_log`
  and `tenant.audit_log_v2`. Forced row-level security keeps each read to the transaction's tenant;
  the log stays append-only.
- `audit.list` (feature `audit.log`, off until granted; grant `manageMembers`) and the download
  `GET /api/audit/export` (the same feature and grant) show the same rows, staff names and masked
  details (`auditItems`, `packages/server/src/procedures/audit.ts`). The staff `audit.list` and
  these two read through one reader, `readAuditPage` of `packages/db/src/logs.ts`, over
  `AUDIT_LOG_SOURCE` (both log tables).
- The export is a plain route (`packages/server/src/routes/audit-export.ts`). It passes the checks
  of an rpc call of `audit.list` through `authorizeProcedure`
  (`packages/server/src/middleware/rpc.ts`), which `rpcStage` calls too; only the front door's
  cap on requests at a time does not act on it. It takes `from` and `to` (a window of at most 366
  days), `format` `csv` or `jsonl` (JSON lines) and the filters of `audit.list`, and reads 200 rows
  at a time. The row `audit.export` (window, format, filters) is committed before the first byte;
  without it nothing is sent. A request that another hostname started (`sec-fetch-site`) is
  refused, and a `HEAD` request reads and records nothing.
- Masking is by what the reader may see now. A record's row, and a booking's hold, passes the
  record store's re-check (`auditDetailsFor` of `@erp/records`): hidden fields are cut, and a
  record or type the reader cannot read gives `{}`. A row that counts records of a type gives `{}`
  without read access to it and loses its counts under a read rule or when it names a hidden
  field; totals over all types are shown only to a reader of all of every type. The name of an
  uploaded file is shown to nobody. Without the grant `customize` a reader sees no values of module
  settings, and of legal entities and manual rates only what every member reads elsewhere.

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
- **The worker's navigation fall-back (track T21C).** A navigation goes to the network, and when the network has not answered within 4 seconds, or fails, the precached shell answers (`apps/client/src/pwa/sw-navigate.ts`, `NAVIGATION_FALLBACK_MS`; a late network answer is then dropped). This replaces the sentence above that navigations fall back to the shell "only offline". `/api`, non-GET and cross-origin requests are still never answered by the worker.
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
- **Navigation without page reloads (track TNAV).** A click on an in-app link no longer loads the
  document. `inAppHref(event, origin?)` of `@erp/ui` (`packages/ui/src/layout/in-app-link.ts`) is the
  one click rule: the click is not `defaultPrevented`, is the primary button with no modifier key,
  is on an `a[href]` without `download`, whose `target` is empty or `_self`, whose `href` is not a
  hash and whose URL has the page's origin; it returns the path, else `null` and the browser acts.
  `AppShell` takes an optional `onNavigate(href)`: a plain click on a sidebar link is prevented,
  `onNavigate` is called and the phone sheet closes. In admin it is the router
  (`router.history.push`, `StaffShell`); in the client `RuntimeShell` passes it, opening `/p/`
  paths through the runtime's `navigate`, and decides the same way for `/p/` links in its content
  area. The content area of `AppShell` (`<main>`) holds a `Suspense` with no fallback, so a
  suspending page blanks only that area, never the shell. The client's lazy settings pages
  (`members`, `groups`, `domain`, `email`, `connections`) are loaded by their route's `loader`
  (`pageChunk` in `apps/client/src/router.tsx`) before they are shown, so the previous page stays
  visible meanwhile; a failed chunk raises `refresh-required`. Search results use `inAppHref` too.
  `@erp/ui` does not depend on the router. Sign-in, host rules and permissions are unchanged.
- **Page data before the page shows (track TNAV2).** In both apps the routes of data pages have a
  `loader` that runs after the unchanged `beforeLoad` checks and fills the app's query client.
  Each of those routes sets `gcTime: 0`, so no finished match is kept and every visit waits; the
  previous page stays on screen until the loader resolves. A client route whose page has a loading
  text shows that text as its `pendingComponent` after the router's default delay (1,000 ms; no
  `pendingMs`); admin pages have none. A loader reads `me` only from the cache that `beforeLoad`
  filled (`cachedMe()` in `apps/client/src/page-data.ts`; on the app host nothing is cached, so
  nothing loads) and copies its page's own check, so a refused user fetches nothing and the page
  still draws `NotFound`. A loader never throws on an API error: the error stays in the cache and
  the page's use site (`refetchOnMount: false`, `retryOnMount: false`) draws its own error state;
  an `UNAUTHENTICATED` answer is removed from the cache (`loadFresh`), so the page asks again once
  the app listens and goes to `/login`. The builder's loader loads the builder chunk and a fresh
  draft and hands them over once through a module slot (not router `loaderData`): `DraftSource` takes
  `initial` or `initialError`, and `useDraftStore` then starts `ready` or `failed` and loads
  nothing on mount. The chunk pages (`members`, `groups`, `domain`, `email`, `connections`) carry
  their data loader in `apps/client/src/page-chunk.tsx`: `pageChunk(import, pick)` loads the module
  and, when it exports `loadData(me, queryClient, deps)`, awaits it for a user the check allows.
  `/` and `/p/` pages are not part of this (see `docs/DECISIONS.md`, TNAV2S05).
- **Languages.** Built-in text comes from `packages/i18n/locales/<lang>.json`, served as
  `/locales/<lang>.json` and loaded at run time. `ar-XB` is the generated test language
  (`pnpm i18n:test-language`): right-to-left, every text replaced. `pnpm check` (literal text)
  refuses JSX text and literal `title`, `placeholder`, `aria-label`, `alt` and `label` values in
  screens, and email-template keys missing from the catalog.
- **Accessibility.** `e2e/a11y` scans the client and admin screens with axe
  (`pnpm test:a11y`; `pnpm test:e2e` runs the same files). `e2e/a11y/scan.ts` runs every rule on
  the whole page and records a finding with `expect.soft`, so a test goes on to its next screen
  and fails at its end with the findings of all of them: a passing test scanned every screen it
  names. Nothing is left out of a scan unless an entry of `tools/e2e-gate-allow.json` records the
  exception (check `e2e-gate`, section 16). The record search box
  (`apps/client/src/views/search.tsx`) is a combobox (`aria-haspopup="dialog"`,
  `aria-expanded`, `aria-controls`) whose results panel is a named dialog holding links; Arrow
  Down moves to the first result, Escape closes the panel and returns to the box. The design of
  these rules and of the checks of track T00 is `docs/design/part-00.md`.
- **Theme.** Tenant colours are CSS variables set from `branding`. (Since part 4 `branding`
  comes from `brandingOf`, the published theme over the stored branding: section "Part 4
  (track T04): one app per role".)
- **Hosting.** `apps/client/vercel.json` and `apps/admin/vercel.json` (region `fra1`, every
  other path rewritten to `index.html`, `index.html` and `sw.js` not cached, hashed assets
  immutable, `/api/*` to the one function `server/hosted.ts`; the client one has the cron entry,
  which calls `GET /api/internal/cron` with `Authorization: Bearer <CRON_SECRET>`). `pnpm check`
  (deploy config) verifies them; `docs/RUNBOOK.md` (checked by `pnpm check`, runbook) has the
  owner's steps.
- **API compatibility.** `pnpm contract:export` writes `contracts/<date>-<build id>.json` and
  `…-admin.json`; `pnpm check` (contract) compares the current contracts with every export of
  the last 30 days (section 10).
  `-public.json` exports hold the public procedures and are compared for 365 days (section 10).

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
  runs them and tracks them in `meta.online_steps` of the platform database. The folder holds
  real steps only; the example to copy is the test fixture
  `packages/db/test/fixtures/online/0001_example.ts`. A step recorded in `meta.online_steps`
  whose file is gone (`0001_example` on databases where the former example ran) is left as it
  is, `done` or half-way, and named in one log line
  (`online: 1 recorded step(s) without a file, left as they are: 0001_example`). A number is
  never used twice: each part numbers its migrations and online steps in its own block `NN00`
  to `NN99` (`autobuild/CHAIN.md`, rule 1).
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
- Track T01A (part 1, block `01NN`) added: platform `0100_launch_auth_functions`,
  `0101_launch_auth_revoke`, `0102_launch_branding_revoke`, `0103_launch_billing_stage`,
  `0104_launch_domain_safety`, `0105_launch_tenant_domain`, `0106_launch_staff_access`,
  `0107_launch_auth_functions_org`, `0108_launch_auth_functions_keys` and
  `0120_launch_auth_functions_search_path`; the repair migrations of the harden pass
  `0121_launch_platform_api_search_path`, `0122_launch_session_handoff_link`,
  `0123_launch_handoff_session_once` and `0124_launch_domain_request_hostname`; after merging
  track TSEC1, `0126_launch_definer_types` (type names of T01A's definer functions qualified,
  and T01A's versions kept on a database that got TSEC1's `0090` after them); tenant
  `0110_launch_staff_access`; and the online step `0100_launch_tenant_domain_hosts` (needs
  `APP_DOMAIN` and `TENANT_DOMAIN` in the shell; `tools/domains/backfill.ts`). `0105` stops with
  `RESERVED_SUBDOMAIN_IN_USE` while a tenant holds a newly reserved name. CI runs no online step:
  after a release that adds one, `pnpm db:online` is run by hand (`docs/RUNBOOK.md`).
- `pnpm rehearse:recovery [--log]` (`tools/rehearse/recovery.mjs`, track T01C) runs the written
  procedure of `docs/RUNBOOK.md` ("Come back at another host from the nightly copy") on one
  machine: it rebuilds `erp_rehearsal`, copies it with `backupDatabase` into a store under
  `.tmp/rehearse-recovery`, restores the copy with `restoreCopy` into the empty database
  `erp_recovery` (the stand-in for the other host), compares every table's row count and the
  tables of the sidecar, starts the client API against it, checks `/api/health` (200),
  signs in as `admin@acme.test` and reads `config.resolved` and `records.list`, then drops
  `erp_recovery` under the running API and requires 503 `database-unavailable`. It must finish
  within 300 seconds; `--log` appends a `KF` row to `docs/KPI_LOG.md` (the step is named by
  `RECOVERY_STEP`). It removes `erp_recovery` and the store, also after a failure.
- `pnpm rehearse:hosted-restore --url <restored> --started <time> [--log]`
  (`tools/rehearse/hosted-restore.mjs`, track T01C) checks a restored copy of the hosted database
  with read-only transactions (every migration file has its row in `meta.schema_migrations`, an
  active tenant exists, every table can be counted) and prints the minutes since `--started`
  against the 240 minute target of `docs/REQUIREMENTS.md` section 8. It never prints the URL.
- The three rehearsals that rebuild a database (`rehearse:upgrade`, `rehearse:restore`,
  `rehearse:recovery`) all use `erp_rehearsal`: run them one after the other, never together.
  `rehearse:hosted-restore` only reads the database it is given.

### Nightly copies and recovery

Added by track T01C (SPEC question Q1.10, `docs/design/part-01.md` section 2.9). Nothing here
runs at a host yet: the bucket and the job are created by Claude Code from the files below
(`docs/HUMAN_TODO.md` items 1.12 and 2.7).

- **The store** (`tools/backup/store.mjs`): `openStore(spec)` picks a driver by the scheme of
  the spec from the map `drivers`. The key rules, the retain-until date and the errors
  (`StoreError`: `KEY_EXISTS`, `RETAINED`, `DELETE_REFUSED`, `S3_FAILED`, ...) live in the
  store; a driver only moves bytes. Two drivers: `file:<folder>` (the local stand-in: writes to
  a hidden file and links it into place, refuses an existing key, keeps the retain-until date
  in `<key>.retain`, copies are mode 0400) and `s3://<bucket>` (`tools/backup/s3.mjs`, Amazon S3
  in Stockholm with `@aws-sdk/client-s3` and `@aws-sdk/lib-storage`: Object Lock mode
  `COMPLIANCE` until the retain-until date, `STANDARD_IA`, `IfNoneMatch: '*'` and the tag
  `copy=daily` or `copy=monthly`).
- **Keys and sidecar**: `<name>/daily/<YYYY-MM-DD>.dump`, and on the first day of a month (UTC)
  also `<name>/monthly/<YYYY-MM>.dump`; the name is the database's name in `BACKUP_DATABASES`.
  Each dump has a sidecar `<key>.json` with its size, sha256, the server version and the row
  count of every table, taken in the same snapshot. A copy is complete only with its sidecar;
  `latestCopy` returns the newest complete daily copy, or the newest monthly one when no daily
  copy is left.
- **Retention and who deletes**: 30 days for a daily copy, 93 for a monthly one
  (`RETENTION_DAYS`). The job sets the date itself; the bucket removes old copies by lifecycle
  rules filtered on the tag `copy` (and cleans old versions, delete markers and unfinished
  uploads in a third, unfiltered rule). The job never deletes: `remove` of the `s3` driver
  rejects with `DELETE_REFUSED` and sends nothing, the `file` driver refuses before the date
  (`RETAINED`), and the job's IAM policy holds six actions and no delete action.
- **The role and the snapshot** (`tools/backup/run.mjs`, `pnpm backup:run`): each database of
  `BACKUP_DATABASES` (`name=url`, comma separated, direct addresses) is read as role
  `erp_backup` (login, `BYPASSRLS`, member of `pg_read_all_data`); a role that is neither a
  superuser nor `BYPASSRLS` stops the run with `BackupRoleError` before anything is written,
  because forced row-level security would give a copy without tenant rows. One connection opens
  a `repeatable read read only` transaction with `row_security = off`, exports its snapshot,
  counts every table, and `pg_dump --format=custom --snapshot=<id>` runs while that transaction
  is open, so dump and counts agree. Not a database branch, so it works at every PostgreSQL
  host. The connection reaches `pg_dump`, `pg_restore` and `psql` only through `PG*` variables
  (`tools/backup/pg.mjs`), never an argument; the temporary dump is mode 0600 in its own folder
  and removed; every error text is cleaned of URLs, passwords and heartbeat addresses.
- **Heartbeats**: `BACKUP_HEARTBEAT_URL` is requested (GET) once after every database was
  copied, never after a failure (a missed night raises the alert at the uptime service);
  `BACKUP_VERIFY_HEARTBEAT_URL` is requested after the restore check passed. A heartbeat that
  answers an error counts as a failure (exit 1).
- **The restore check** (`tools/backup/verify.mjs`, `pnpm backup:verify [--log]`): restores the
  latest copy of each database, one after another, into the scratch database
  `BACKUP_SCRATCH_URL` without owners and privileges, compares size, sha256 and every row
  count with the sidecar, and empties the scratch database at the end. It empties only a
  database that holds no table or the marker `backup_scratch.marker` it wrote itself
  (`SCRATCH_NOT_EMPTY` otherwise), refuses a scratch URL equal to a source before sending
  anything, and needs a role that can read past row-level security. The job runs it on the 2nd
  of each month at 05:00 UTC; `--log` appends a `restore-check` row to `docs/KPI_LOG.md`.
- **The restore command** (`tools/backup/restore.mjs`, `pnpm backup:restore --to <url>
  [--date YYYY-MM-DD|YYYY-MM] [--name <name>]`): refuses, before any statement changes the
  target, a target that is being copied (`TARGET_IS_SOURCE`), a target role that neither is a
  superuser nor has `BYPASSRLS` (`TARGET_ROLE`), a dump that differs from its sidecar
  (`BAD_COPY`), a target with a table (`TARGET_NOT_EMPTY`) and roles the copy names that do not
  exist at the target (`ROLES_MISSING`). Then `pg_restore --exit-on-error --single-transaction`
  and a count of every table against the sidecar (`ROW_COUNT`). The runbook procedure around it
  is `docs/RUNBOOK.md`, "Come back at another host from the nightly copy" and "Timed restore on
  the hosted database".
- **The live check** (`tools/backup/live.mjs`, `pnpm backup:live`; not a file under
  `packages/*/test/live/`, because the tool lives outside the packages): writes a small copy and
  its sidecar under the name `live-check-<time>`, reads it back, and must be refused when it
  deletes it. For `s3://` the check sends the two deletes itself with the job's credentials (one
  without a version id, one with it) and passes only when both are denied; for `file:` the
  store's `remove` must reject with `RETAINED`. It needs the real bucket and is skipped in the
  build (item 2.7).
- **The job files, which nothing builds or runs yet**: `tools/backup/Dockerfile` (Node 22, the
  PostgreSQL 16 client tools, a frozen install, default command `pnpm backup:run`) and
  `tools/backup/aws/backup.yml` (an AWS CloudFormation template for `eu-north-1`: the bucket with
  versioning, Object Lock, encryption and no public access; the lifecycle rules; the job's role
  with the six actions; a container task; the schedules `cron(30 1 * * ? *)` for
  `backup:run` and `cron(0 5 2 * ? *)` for `backup:verify`; secrets as Secrets Manager
  parameters, never values in the file).
- **Uptime** (`tools/uptime/monitors.json`, Better Stack): two monitors (`client-api-health`,
  `admin-api-health`: `https://app.<domain>/api/health` and `https://admin.<domain>/api/health`,
  every 30 seconds, status 200), two heartbeats (`nightly-copy`: period 86400 s, grace 10800 s,
  variable `BACKUP_HEARTBEAT_URL`; `restore-check`: period 2,764,800 s, variable
  `BACKUP_VERIFY_HEARTBEAT_URL`) and the status page at `status.<domain>`. The file is read by a
  test and by the owner creating the monitors (`docs/RUNBOOK.md`, "Uptime from outside").
- The commands `backup:run`, `backup:verify`, `backup:live` and `rehearse:recovery` take only
  the flags they list: an unknown option prints the usage line and exits 2
  (`tools/backup/args.mjs`).

Track T02B adds the migrations `0250_records_storage_state.sql` to `0254_record_counts.sql` and the online step `0250_records_split` (tenant by tenant, can be stopped and run again), rehearsed by `pnpm rehearse:split`; see section "Record storage and large lists (track T02B)", sub-sections 1 to 4, 7 and 11.

Track TS7A, the standby copy in a second region (`tools/standby/`, `docs/RUNBOOK.md`, "Set up the standby"). PostgreSQL 16 logical replication copies each primary into a standby database, which stays fenced from the application roles until a switch. Migrations `3100` (platform) and `3101` (tenant) add the schema `standby` (`heartbeat`, `state`, `beat()`). With `STANDBY_URLS` set, `pnpm db:migrate` refuses and `pnpm standby:migrate` (also the CI job `migrate`) migrates every standby before its primary, because a change of structure is not replicated. The watcher (`standby:watch`) beats, keeps parts, publication and sequences in step and calls a heartbeat while the lag is small. `standby:switch` fences the old primary, opens the standby, points the hosting targets of `tools/standby/targets.json` at it (`tools/deploy/regions.mjs` sets the region of a checkout) and rebuilds disposable state. The change feed (`feed.ticks`, `tenant.change_log`) is not copied (`STANDBY_SKIP`); its epochs are, and `feed:reset` raises them after a switch. The job queue is not copied either (the `pgboss` schema, `jobs.due`, `jobs.workers`): `jobs:rebuild` makes it again after a switch. `pnpm rehearse:standby` runs all of it on two private clusters.

## 16. Commands

| Command | Does |
| --- | --- |
| `pnpm verify` | installs packages if `node_modules` is absent, database check (starts PostgreSQL, runs `pnpm db:setup` if the roles or databases are missing), typecheck, lint, `pnpm check`, fast tests; about three minutes (180 s in the entry `verify` of `docs/acceptance/suites.json`); it starts no browser |
| `pnpm check` | every check of `tools/checks/index.json`: layout, pins, licences, imports, database access, auth imports, migrations, markers, no eval, logical CSS, literal text, no CRM code, CLAUDE.md, CI workflow, deploy config, runbook, `.env.example`, feature keys, API contract, pending contracts (`pending --none`), frozen contracts (`frozen`), the browser-suite gate (`e2e-gate`), the security findings against the build report (`findings --report`), and the self-test of every check against its fixtures |
| `pnpm test`, `pnpm test:contract <paths>`, `pnpm test:collect <paths>` | fast tests; frozen contract tests including pending ones; collection only |
| `pnpm test:contract:indexed <paths>` | the same with every sample field marked `indexed` (`SAMPLE_FORCE_INDEXED=1`) |
| `pnpm test:split` | the database tests with platform, tenant and one tenant in three databases |
| `pnpm test:e2e` | Playwright suite of `e2e/` except `e2e/pwa` and `e2e/perf` (the `e2e/a11y` scans included) on the development servers |
| `pnpm test:a11y` | only the accessibility scans of `e2e/a11y` |
| `pnpm test:pwa`, `pnpm test:perf` | the installable-app tests (`e2e/pwa`) and the K6 navigation timing (`e2e/perf`), each on a production build of the client app (`pnpm preview:client`, through `pnpm dev:stack --client preview`) |
| `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:online`, `pnpm seed` | local roles and databases; migrations; online steps; templates, plans and a demo tenant |
| `pnpm fx:load --history \| --replace <YYYY-MM-DD> [--allow-empty] [--target <t>]` | loads reference rates older than the hourly job takes, or repairs one stored day, as `erp_migrator` (see "Exchange rates (track T14R)"; `docs/RUNBOOK.md`, "Exchange rates: the hourly fetch and repairs") |
| `pnpm dev:stack [--target <t>] [--no-seed] [--client preview]` | client and admin apps with their APIs on `*.localhost` (ports 3000, 3001, 3100, 3101) and the Stripe stand-in (12111) |
| `pnpm preview:client` | builds the client app for production and serves it with `/api` sent to the client API |
| `pnpm kpi:k1` … `pnpm kpi:k7`, `pnpm kpi` | one KPI reading each; all of them |
| `pnpm kpi:k<n> --gate` | the same reading; exits 1 when the reading does not pass (section 17) |
| `pnpm kpi:k1:selftest` | plants three leaks and requires the isolation suite to fail on each (S087) |
| `pnpm accept:run [--extras] [--only <ids>] [--strict]` | runs every suite (with `--only`, the named ones, comma-separated, merged into the existing file) and records one of five results in `docs/acceptance/suites.json`: `pass`, `fail`, `missed` (a KPI measured and short of its target), `not built` or `skipped`; exits 0 when it reached the end, with `--strict` 1 when a suite it ran is `fail`, `missed` or `not built` |
| `node tools/accept/run.mjs --floor`, `--floor --raise` | runs nothing: fails when a browser suite with `minPassed` in `tools/accept/suites.json` has no passing entry with at least that many passed tests, or has a failed, skipped, flaky or not-run test; `--raise` lifts `minPassed` to the passed count of a passing entry and never lowers it |
| `pnpm perf:seed`, `pnpm rehearse:upgrade`, `pnpm rehearse:restore` | volume data; rehearsals (section 15) |
| `pnpm isolation:probe [--role admin\|client\|migrator] [--target <t>] [--json]` | runs `probeIsolation` (section 13) on every tenant database configured for the role (default `admin`) and prints one line per database and one per defect, or with `--json` only the report; exits 1 on any defect or error, else 0; read-only |
| `pnpm perf:fleet-seed --tenants <level>` | tops `platform.tenants` of `erp_perf` up to the level with fleet tenants `fleet-<n>` (platform and usage rows only) for KF1; `pnpm kpi:fleet` removes them again |
| `pnpm kpi:fleet [--gate]` | the fleet reading KF1 (section 17); `--gate` exits 1 when its target is missed |
| `pnpm worker`, `pnpm worker:staff`, `pnpm jobs:rebuild [--target <name>] [--tenant <id>] [--staff]`, `pnpm kpi:jobs [--gate]` | the client and the staff job workers (track T02A, section 20.7); the pointers of unprocessed events written again after the queue was lost (section 20.8); the readings KJ1 to KJ3 (section 20.13) |
| `pnpm contract:record` | rebuilds the frozen-contract manifest `tools/contract-frozen.json` from the files on disk (also from a missing or conflicted one) and prints the record line, or after a real merge the merge line, for each changed frozen file; it never writes `docs/DECISIONS.md` |
| `pnpm contract:export`, `pnpm bundle:report` | API export (section 14); gzipped client shell size |
| `pnpm i18n:test-language`, `pnpm test:live <name>` | regenerates `ar-XB` from `en`; one live check (`packages/*/test/live/<name>.live.test.ts`) with the variables of the environment |
| `pnpm secrets:key [kid]`, `pnpm test:live egress`, `pnpm test:live slack` | prints one master key `<kid>:<base64 of 32 bytes>` for `TENANT_SECRETS_KEYS` (kid defaults to `k1`); the two live checks of the gate and of Slack, skipped without `LIVE_EGRESS=1` or `LIVE_SLACK_WEBHOOK_PATH` (`docs/HUMAN_TODO.md`, section 9) |
| `pnpm backup:run` | the nightly copy (track T01C): every database of `BACKUP_DATABASES` into `BACKUP_STORE`, then the heartbeat (section 15) |
| `pnpm backup:verify [--log]` | the restore check: the latest copy of each database into `BACKUP_SCRATCH_URL`, compared with its sidecar |
| `pnpm backup:restore --to <url> [--date] [--name]` | puts the latest copy of a database into an empty database at another host |
| `pnpm backup:live` | the live check of `BACKUP_STORE`: write, read back, and be refused the delete |
| `pnpm rehearse:recovery [--log]` | the written recovery procedure on one machine, against a second local database, within 300 seconds |
| `pnpm rehearse:hosted-restore --url <restored> --started <time> [--log]` | checks a restored hosted database and prints the minutes since `--started` |
| `pnpm credits:run [--month YYYY-MM] [--apply] [--staff <id>] [--target <t>]` | service credits (track T11C): without flags the monthly run (`runMonthlyCredits`); `--month` computes that month page by page until `done`; with `--apply` it then applies it (needs `--staff`, the staff id of the audit row); `--apply` alone is last month; `--target` runs against that local database, otherwise the environment is used as it is (the admin one: `ADMIN_*_DATABASE_URL`, `STRIPE_SECRET_KEY`); prints one JSON line, exit 1 on a bad argument or any failed tenant |
| `pnpm print:renderer` | starts the PDF renderer stand-in (`tools/print/renderer.mjs`, port 3120): Gotenberg's HTML route printed with the local Chromium, scripts off, every outgoing request stopped; `/__blocked` lists the attempts |
| `pnpm print:samples` | writes the sample documents as HTML and PDF to `.tmp/print-samples/` (English and Arabic), starting the stand-in itself if none runs |
| `pnpm test:live pdf` | the hostile document and a sample against the real renderer at `PDF_RENDERER_URL`; prints what to check; set `LIVE_PDF_CANARY_URL` to an address you watch |
| `pnpm email:orphans [--remove]` | lists the domains the email provider holds that no row of `platform.email_domains` holds (the platform's own domains excluded) and prints `orphans: N`; `--remove` deletes them; exits 1 when a removal failed |
| `pnpm test:live email-domain` | adds `LIVE_EMAIL_DOMAIN` at the provider, prints the DNS records, waits up to 10 minutes for them, sends one message from `check@<domain>` to `LIVE_EMAIL_TO`, then removes the domain; skipped without `RESEND_API_KEY`, `LIVE_EMAIL_DOMAIN` and `LIVE_EMAIL_TO` |
| `pnpm standby:check` | names the role attributes each side of every standby pair lacks, and a database `erp_migrator` does not own (track TS7A; `docs/RUNBOOK.md`, "Set up the standby") |
| `pnpm standby:init [--names a,b] [--rebuild]` | makes an empty, migrated database a fenced standby and copies its primary; `--rebuild` copies again |
| `pnpm standby:migrate` | `pnpm db:migrate` with a standby: standbys first, then primaries, then the sync; without `STANDBY_URLS` it is `db:migrate` |
| `pnpm standby:status [--names a,b] [--json]` | the state and lag of each pair; exits 0 only when all stream within the limit |
| `pnpm standby:watch [--once] [--interval <s>]` | the watcher next to the standby: heartbeat, checks, hourly sync |
| `pnpm standby:resume [--names a,b]` | syncs and enables a subscription that an error stopped |
| `pnpm standby:switch --disaster\|--planned [--names a,b] [--confirm a,b] [--state <file>] [--resume] [--dry-run] [--driver <name>] [--log]` | switches over to the standbys; without `--confirm` it prints the plan (`docs/RUNBOOK.md`, "Switch to the standby (lost region)") |
| `pnpm standby:cleanup --old-primary <name>` | fences an old primary that came back and drops its publication and slot |
| `pnpm rehearse:standby [--log] [--gate]` | the standby's whole life on two private clusters, with KSB1 to KSB3 |
| `node tools/deploy/regions.mjs --region <hosting region> [--root <dir>]` | sets `regions` in the `vercel.json` of the client and admin apps of a checkout |

`pnpm dev:stack` also starts the renderer stand-in on port 3120 and gives the APIs `PDF_RENDERER_URL` (`http://127.0.0.1:3120`); it stops with the stack.

The browser suites (`test:e2e`, `test:a11y`, `test:pwa`, `test:perf`) and `pnpm kpi:k5` and
`pnpm kpi:k6` each drop, migrate and seed database `erp_e2e`, free the stack's ports first
(`tools/e2e/reset.mjs`) and start their own servers, which Playwright stops at the end. They
share those ports, the database and `apps/client/dist`, so they run one at a time, and never
while `pnpm dev:stack` runs with `--target e2e`. `pnpm test` and `pnpm test:split` use
`erp_test*` and may run beside them.

Frozen contract tests are written by the design steps before the code exists. Their paths
are listed in `tools/contract-pending.json` and skipped by `pnpm test` until the implementing
step removes its entry; `pnpm test:contract` always runs them. Frozen are every file under the
seven folders `packages/{blocks,config,db,permissions,records,server,server-admin}/test/contract/`
and every `docs/contracts/*.md`. Check `frozen` (`tools/checks/frozen.mjs`) compares their
SHA-256 with the manifest `tools/contract-frozen.json`; the baseline
`tools/contract-baseline.json` is written once by track T00 and guarded by its own hash in the
check. A frozen file changes only with a record line at the end of `docs/DECISIONS.md`
(`- CONTRACT <date> | file: … | sha256: … | clause: … | reason: … | review: <report>`) that
carries the manifest's hash, and with an independent review whose report names the file. A
merge line (`… | merge of: <hash A>, <hash B>`) needs no clause or review of its own; it is
valid only for a real git merge whose two parents hold the file at two recorded hashes. The
review report is written after a step's gate, so `node tools/checks/frozen.mjs --reviewed` asks
for it (and for the merge commit of each merge line) at every track's acceptance (suite
`frozen:reviewed`) and on every pull request into `main`. `docs/HOWTO.md`, "How to change a
frozen contract", has the steps. What such a suite needs per table or procedure
lives in registries outside the frozen folders: `packages/db/test/tenant-rows.ts` (one row
factory per tenant table) and `packages/server/test/isolation-inputs/*.ts` (one valid call
per procedure and platform function). A step that adds a tenant table, a procedure or a
platform function adds its entry; the suites fail on a missing one.

The browser suite runs in the Chromium that `tools/e2e/browser.mjs` chooses for
`playwright.config.ts`: with `E2E_BROWSER` unset (or `preinstalled`) the pre-installed
`/opt/pw-browsers/chromium` of the build machine, where nothing is installed; with
`E2E_BROWSER=bundled` the Chromium that `pnpm exec playwright install --with-deps chromium`
installed. The workflow `.github/workflows/ci.yml` splits `pnpm verify` over machines, each with
the whole history, a PostgreSQL 16 of its own, `pnpm db:setup` and `pnpm db:migrate`: `static`
(`node tools/verify.mjs --only typecheck`, `lint` and `check`, and on pull requests into `main`
`node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed`) and
`tests`, a matrix of three shards (`node tools/verify.mjs --only test --shard <n>/3`; Vitest's own
`--shard` gives every file to one shard by a hash of its path, `tools/test/shards.test.ts` proves
that together they are the whole run). Job `verify`, the name pull requests, `migrate` and
`deploy` wait for, needs both, always runs and is red unless both ended in `success`. Further jobs:
`migrate` (pushes to `main` only, when the migrator secret is set) and `browser`, a matrix of three
parts of the browser suite, each with a PostgreSQL 16, a database `erp_e2e` and servers of its own
(`E2E_BROWSER=bundled`, `node tools/e2e/shard.mjs <n>/3`; no secret, no retry; per part one run per
pull request, and one on `main`, at a time). `tools/e2e/shard.mjs` gives every spec file to one part
by a hash of its path and runs `pnpm test:e2e` with them; `tools/test/e2e-shards.test.ts` proves that
the parts are the whole suite, each file and test once. Job `e2e`, the name pull requests and
`deploy` wait for, needs `browser`, always runs and is red unless every part ended in `success`.
The workflow starts on pull requests and on pushes to `main` only: a push to any other branch
starts nothing, so a track sees GitHub's result on its pull request. Check `ci-workflow` holds
every workflow file to its reviewed copy in `tools/checks/ci-workflow/`, byte for byte, and refuses
any other; its tests hold the copies to a literal of every key (steps, actions and versions,
conditions, environments) and to the rules that say why, the `push` trigger limited to `main`
alone (`docs/DECISIONS.md`, "Final build, track TCI") among them.
`pnpm verify` starts no browser, so check `e2e-gate` keeps the suite whole by reading files: no
skipped, `fixme`, `fail` or `only` test under `e2e/`, `retries: 0`, no `grep` or changed
`testIgnore`, no retry, filter or `--shard` flag in a script, no axe scan that leaves something out. An
exception is an entry of `tools/e2e-gate-allow.json` (file, test, form, reason, review report;
empty today), whose reviews `node tools/checks/e2e-gate.mjs --reviewed` checks at acceptance
(suite `e2e-gate:reviewed`) and on pull requests into `main`.

Since track T01A (T01AS14, design part 1 section 2.11) the workflow has the job `deploy`
(pushes to `main` only): it needs `verify`, `e2e` and `migrate`, shares the concurrency group
`release-<ref>` with `migrate` (no cancelling, so two pushes never interleave a migration and a
deployment), refuses to run when `migrate` did not run (its output `ran`), and deploys the tested
commit to both Vercel projects with the Vercel command line (`vercel@68.9.0`: `pull`, `build`,
`deploy --prebuilt`). It skips itself while the secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID`,
`VERCEL_CLIENT_PROJECT_ID` and `VERCEL_ADMIN_PROJECT_ID` are missing. Vercel's own Git deployment of
`main` is off (`git.deploymentEnabled.main` false in both `vercel.json` files); checks
`ci-workflow` (with the tests of its copies) and `deploy-config` hold both rules. The job runs no online step.

Local data for browser tests comes from `pnpm seed`: tenants `acme` and `globex` (CRM, users
`admin@`, `sales@`, `viewer@<name>.test`), `gallery` (a record type `item` with every field
type and one page per file in `e2e/fixtures/gallery/`), and staff users `owner@staff.test`
and `support@staff.test`.

Track T02B adds to the commands (section "Record storage and large lists", sub-sections 7, 8 and 16): `pnpm db:storage status|revert --tenant <id>`, `pnpm test:legacy` (the record suites in the old layout), `pnpm rehearse:split`, `pnpm perf:writes` (KS4), `pnpm perf:seed --resplit` (resets the split of the K3 data), and `ERP_SLOW_TESTS=1`, which collects the `*.slow.test.ts` files (suite `records:slow`); `pnpm verify` skips them.

## 17. KPI measurement

Each command merges its reading into `autobuild/kpi.json` as
`{ "K1": { "value": 0, "target": "0", "pass": true } }` and exits 0 when it measured; with
`--gate` it exits 1 on a miss (`record` and `kpiVerdict` of `tools/kpi/lib.mjs` hold the rule).
A measured miss is `missed` in `docs/acceptance/suites.json` and in `docs/BUILD_REPORT.md`,
never `pass`; a command that fails is `fail`. A browser suite passes only with its `minPassed`
count of passed tests and no failed, skipped, flaky or not-run test.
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
| KF1 | `pnpm kpi:fleet` | the p95 of the first page, of a search and of a filtered next page of `tenants.list` at 5,000 and at 50,000 tenants on `erp_perf`; the value is the largest of the three at 5,000 (target 200 ms); at 50,000 it is only recorded, with the plan of each sort (index used, no sort of all tenants); the fleet rows are removed afterwards, also on SIGTERM |
| KJ1 to KJ3 | `pnpm kpi:jobs` (`tools/kpi/jobs.mjs`, T02AS18) | on database `erp_jobs_kpi` (target `jobs`) with real worker processes (`tools/kpi/jobs-worker.ts`): KJ1 `{ lost, twice }` over 2,000 events of 20 tenants with two probe jobs each and five SIGKILLs of the working worker; KJ2 p95 seconds from commit to handler start over 500 events; KJ3 p95 seconds of another tenant's 100 `automation` jobs while one tenant has 2,000 queued. Explicit targets, not in `targets` of `tools/kpi/lib.mjs`; `--gate` exits 1 on a miss |
| KI1, KI2 | `pnpm kpi:device` (`--gate` exits 1 on a miss) | track T13A: KI1 is the warm p95 of a start from the copy and the ratio of warm to cold median (`e2e/perf/warm-start.spec.ts`, production build); KI2 is the p95 of `device.open` for 1,000 ids over 10 types (`packages/server/test/device/open-timing.ts`); KI3 is the count of device browser tests that pass, written to the log by the acceptance step |
| KF3 (track T11E) | `pnpm kpi:rollout` (`--gate` exits 1 on a miss) | a rollout over 1,000 tenants on `erp_perf` (`tools/kpi/rollout.mjs`, `tools/perf/rollout-run.ts`; the fleet is `pnpm perf:fleet-seed --template kf3_rollout@<n>`, pinned to the KPI's own template) through `runRolloutTick` with `observeMinutes` 0 and a real failure planted in wave 2: the value is the number of broken conditions (target 0: no target lost, none applied twice as read from the tenants' configuration versions, paused before wave 3, `done` after the resume); the durations are recorded; the rollout and the fleet are removed afterwards, the template stays. `KF3_STEP` labels the KPI_LOG row; like KF1 it has its own target and is not in `targets` of `tools/kpi/lib.mjs` |
| KWS1 (track TWS7) | `node tools/kpi/sites.mjs --only KWS1` (`--gate` exits 1 on a miss) | speed and weight of the example sites: Lighthouse on its simulated phone, five runs a page, the median, over the front page and the heaviest other page of each site in its default language (at least 95 points, largest content at most 1,800 ms), and the gzipped HTML, style sheet and script of every page (at most 60,000 bytes, the script at most 15,000) |
| KWS2 (track TWS7) | `node tools/kpi/sites.mjs --only KWS2` | axe-core violations over every part, variant, design and direction, at 390 px, with the menu open and at 1,280 px (target 0) |
| KWS3 (track TWS7) | `node tools/kpi/sites.mjs --only KWS3` | 8,000 hostile and 2,000 broken documents, rendered and read, 200 of the pages in Chromium too: `{ documents, exceptions, intrusions }` (target 10,000, 0, 0; each part in at least 200 pages) |

Each command that writes a row to `docs/KPI_LOG.md` labels it with a step id: `K3_STEP` …
`K6_STEP` set it (each has a default), `K4_NOTE` adds a note to the K4 row.
`KF1_STEP` does the same for KF1. KF1 is recorded with its own target (`record` is given it) and is
not one of the seven of `targets` in `tools/kpi/lib.mjs`, so `pnpm kpi`, `kpiIds` and the report
check do not count it.

The step tag of `pnpm kpi:k3` is `K3_STEP`, else the current step of `autobuild/state.json`, else
`manual`; a failed run adds the row "no reading: <reason>" and exits 1. Its data set is marked
`k3-volume-v2` (three indexed fields: `status`, `amount`, `day`).

`tools/kpi/k3-ready.mjs` reads whether the K3 record index is ready (exit 0 ready, 1 not ready, 2 cannot check) and runs `psql` without a shell through `psql()` of `tools/db/lib.mjs`; run it before and after `pnpm kpi:k3` (track TFX2).

`KJ_STEP` labels the three rows of `pnpm kpi:jobs` (default T02AS18); `KJ_PROBE=unsafe` makes its
probe write the effect outside `ctx.commit`, which must show as double effects (no reading is
recorded in that run).

Track T02A (section 20.13): K1 also counts the registered jobs and fails while one has no case `tenant job <name>: …` that ran; K4 also counts the job events of the rehearsal, lost and run twice; KJ1 to KJ3 are the rows above.

Track T02B (section "Record storage and large lists", sub-section 16): K3 is read in the split layout and is "not measured" without a ready record index; KS1 `pnpm rehearse:split`, KS2 from `pnpm kpi:k3`, KS3 `records:slow`, KS4 `pnpm perf:writes`. The suite `test:legacy` runs the record store, the permission contract and the isolation suite in the old layout.

Track T11D (section "The fleet tick, health and alerts"): KF1 (`pnpm kpi:fleet`) now also times the
health query, page 2 of `tenants.list` with `health: 'watch'` (p95 of at least 40 runs, counted in
the KF1 value), and KF2 is measured after it at 5,000 tenants: the fleet tick (`runFleetTick` with
the real parts, an 8,000 ms budget, one minute between ticks, prefix `kf2`) must refresh the
snapshot of every active tenant within 10 ticks and no tick may pass its budget
(`tools/perf/fleet-tick-run.ts`; `KF2_STEP` labels the KPI_LOG row; `--gate` exits 1 on a miss).
The K2 matrix covers `fleet.read` and `alerts.manage` for the six procedures (owner, support, no
session), K1 has six `fleet:` cases (`packages/server/test/isolation/fleet.test.ts`).

Track TWS7: each KPI of the public pages is a file `tools/kpi/sites/kws<n>.mjs`, which `tools/kpi/sites.mjs` finds by its name.
The file exports `kpi = { id, target }` and `measure({ argv, root })`, which gives `{ value, pass, detail, reading }`: `value`,
`pass`, `target` and `detail` go to `autobuild/kpi.json`, `reading` and `detail` to the row in `docs/KPI_LOG.md`. A null
`reading` marks a trial that records nothing; what could not be measured throws. What the file starts, it ends itself
(`running` of `tools/kpi/sites/lib.mjs`). `KWS_STEP` sets the step of the row. These KPIs are not in `targets` of
`tools/kpi/lib.mjs`.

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
Track T08A (section "Outgoing calls and connectors"): `TENANT_SECRETS_KEYS` (client API and worker, never admin),
`EGRESS_BLOCKED_HOSTS` (comma list of host patterns no connector may call), `FAKE_EGRESS_DIR`
(none: a folder where connector calls land instead of leaving the platform), and for the live
checks only `LIVE_EGRESS` and `LIVE_SLACK_WEBHOOK_PATH`.

Track TRST1 (section 13, "Restore one tenant"): `RESTORE_SOURCE` (admin and the staff worker:
`none` by default, `fake` for a local computer, `neon` in production), `NEON_PROJECT_ID` (the
project of the platform and `main` tenant databases; `NEON_PROJECT_ID_<DATABASE ID>` for another
tenant database), `NEON_API_URL` (empty: `https://console.neon.tech/api/v2`) and the secret
`NEON_API_KEY` (the platform's Neon API key; it also runs `pnpm test:live restore-neon`).

Track T11D (section "The fleet tick, health and alerts"): `ALERT_EMAILS` (admin project, and the
staff worker's environment: comma-separated staff addresses that get the email of a warning or
critical alert; empty means alerts are only shown in the app) and `FLEET_TICKS` (admin only; the
staff worker runs fleet ticks unless it is `off`, read once at start; `.env.e2e` sets `off`).

Track TS9A (section "Reporting copy (track TS9A)"), client project and worker host:
`REPORTING_TENANT_DATABASE_URL` (the `erp_client` URL of the reporting copy of tenant database
`main`) and `REPORTING_TENANT_DATABASE_URL_<ID>` (of tenant database `<ID>`); empty means reads run
on the database itself. `REPORTING_MAX_LAG_SECONDS` (default 300) and
`REPORTING_STATEMENT_TIMEOUT_MS` (default 30000, still capped by the transaction limit).

Track T15V (section "VIES and Peppol adapters (track T15V)"): `VIES_SOURCE`, `VIES_URL`, `EINVOICE_SOURCE`, `STORECOVE_URL` and the secret `STORECOVE_API_KEY` (client and the worker; `APP_ENV` decides the defaults: fixture in development and test, otherwise VIES live and the access point off), and for the live checks only `VIES_LIVE_REQUESTER` and `EINVOICE_LIVE_PARTICIPANT`.

Track TS6A (sections 3 and 4): `DATABASE_SECRET_KEYS` (secret; the client, staff and portal API
projects, both job workers and the operator's machine for `pnpm db:databases`; `<key id>:<base64 of 32 bytes>`,
comma-separated, the first seals and all open; empty means no sealed credential can be written
or opened) and `TENANT_POOL_MAX` (the same projects and the workers; tenant database pools per
process, default 50).

Track TS7A (standby and switch-over; none of these belongs to a hosting project): `STANDBY_URLS`, `STANDBY_REPLICATOR_URLS`, `STANDBY_SOURCE_URLS` (operator's shell, watcher and CI's `migrate` job: none), `STANDBY_HEARTBEAT_URL`, `STANDBY_LAG_LIMIT_SECONDS` (watcher: none), `STANDBY_SEQUENCE_MARGIN`, `STANDBY_HOSTING_REGION`, `STANDBY_AFTER_SWITCH` and `SWITCH_<TARGET>_<VARIABLE>` (operator's shell during a switch: none). `SWITCH_` values are the database settings a switch writes into the hosting projects.

## Outgoing calls and connectors (track T08A)

Read from the code; where `docs/design/part-08.md` differs, the code is what is described.

### The gate: `@erp/egress`

`packages/egress` is the one gate for outgoing calls that a tenant's configuration can cause. It
is server-only and uses Node built-ins only (`node:net`, `node:dns`, `node:https`, `node:crypto`,
`node:url`). `.dependency-cruiser.cjs` lets only `packages/server` import it (`apps/client` and
`apps/admin` may not, and the staff packages import neither `connectors/secret-box`, `call`,
`store` nor `adapters/egress` of `packages/server`). Its `exports` are `.` and `./testing`; the
index exports `checkUrl`, `validatePolicy`, `isPrivateName`, `hostMatches`, `addressClass`,
`isPublicAddress`, `egressFromEnv`, `redactSecrets` and `EgressError` with its codes.

`request(req, policy)` runs these checks in order, and on every redirect hop again:

1. Scheme (https only), no credentials in the URL, no IP literal (decimal, octal, hex and short
   spellings included), port (443 unless the policy lists others), the host not in the block list
   (`EGRESS_BLOCKED_HOSTS` and the built-in private-name rule, `isPrivateName`: a single-label name,
   `localhost` and names under `local`, `internal`, `intranet`, `lan`, `corp`, `home`, `home.arpa`,
   `localdomain`, all refused before any lookup), not a platform host (`self_host`: `APP_DOMAIN`,
   the tenant domains and the workspace custom domains), and in the policy's exact host list
   (`host_not_allowed`). These need no network and are what `check` and `connections.create` run.
2. One lookup (`dns.promises.lookup`, `all: true`); every answer must be a public address
   (`ranges.ts`: all special-purpose IPv4 and IPv6 ranges, with the embedded IPv4 of mapped, NAT64
   and 6to4 forms checked), else `dns_failed` or `address_not_public`.
3. Secret placeholders `{{secret:<name>}}` are injected only now, after every host and address check;
   the URL is parsed again and must keep scheme, host, port and user info; header values are checked
   for CR/LF; `host`, `connection`, `transfer-encoding`, `upgrade` and `te` cannot be set.
4. The socket is opened with `https.request` whose `lookup` can return only the checked address (the
   pinned address), `servername` is the host, and each call has its own `https.Agent` (no keep-alive)
   destroyed at the end. A proxy variable in the environment is never used, and certificates are
   verified whatever `NODE_TLS_REJECT_UNAUTHORIZED` says.
5. Redirects: followed only when the policy allows (at most 5), each hop through steps 1 to 4;
   headers that held a placeholder are dropped when a hop changes host.
6. Limits: request body 262 144 bytes, response 1 048 576 bytes by default, timeout 10 000 ms by
   default (at most 15 000), whole call under one deadline. Codes: `body_too_large`,
   `response_too_large`, `timeout`, `connect_failed`, `tls`, `too_many_redirects`.
7. The response (body and header values) is redacted for every injected secret in each form it
   can come back in: as sent (its UTF-8 bytes and, for a header value, its single bytes),
   `encodeURI`, `encodeURIComponent`, escaped as a JSON string (also with `\/`) and, for a value
   that went into the URL, as the URL serializer wrote it in a path and in a query (cut at `#`,
   tabs removed). Not covered: other rewritings by the far side (case, base64, HTML entities,
   `\uXXXX`, compression). The search is one pass in linear time (`replace.ts`), whatever the
   values and the body are. Error messages carry only the code; call records keep placeholders and
   no query, and on a redirected hop a value the server wrote into the location is taken out of
   the record again (a placeholder in the path, `[secret]` in the host).

`@erp/egress/testing` (`createTestEgress`, which accepts loopback addresses only) is for test code.
Check `egress-only` (`tools/checks/egress-only.mjs`) fails on a global `fetch`, `WebSocket`,
`EventSource`, an import of `http`, `https`, `net`, `tls`, `dgram`, `child_process` or of `undici`,
`axios` and the like in server code, on an import of `@erp/egress/testing` outside test code, on any
import into `packages/egress/src`, and on `setEgressForTests` outside test code, except in the files
of `tools/checks/egress-allow.json` (each with a reason and an existing file: today the Resend,
Vercel domains, Sentry, PDF renderer and ECB reference-rate adapters, the Better Stack uptime source
of service credits and the two in-process test clients). Test code is what stands
in the test folder of a package or an app (`packages/<name>/test/`, `apps/<name>/e2e/`); a folder or
a file named like a test inside `src`, `server` or `api` is read as source, because production code
beside it can import it.

### The adapter and the fake

`packages/server/src/adapters/egress.ts` exports `egress()`, the process's gate from
`egressFromEnv` (it reads `EGRESS_BLOCKED_HOSTS`; an invalid pattern stops the start). With
`FAKE_EGRESS_DIR` set (browser suites; `pnpm dev:stack` always sets it, default `.tmp/egress-<target>`) the fake
runs the same `check` without the `EGRESS_BLOCKED_HOSTS` list (it never leaves the platform), writes one
JSON file per call (`{ request with placeholders, policy }`, secret names only) and answers from
`<FAKE_EGRESS_DIR>/responses.json` (entries keyed `<host><path>` or `<host>`; no entry answers
`200 {}`); nothing leaves the platform. `setEgressForTests` works only with `APP_ENV=test`.

### The connector registry

`packages/server/src/connectors/` holds `defineConnector` and `getConnector`/`connectorTypes`
(`registry.ts`), each connector declaring `feature`, `settings`, `secrets`, `operations` (with `build`
and `output`), `test`, and optionally `deriveSecrets`, which adds derived secret names to the opened
ones (an opened value is never replaced). `policyFor` gives every connector `ports: [443]` and its
exact hosts; an operation may tighten the timeout and sizes but never widen `hosts` or `ports`.
Built in (`types/index.ts`): `http` (feature `connectors.http`: a fixed `baseUrl`, `auth` none,
bearer, basic or header, secrets `token`, `username`, `password`, one `request` operation) and
`slack` (feature `connectors.slack`: secret `webhookPath`, `deriveSecrets` gives `webhookTail`, the
request goes to `https://hooks.slack.com/services/{{secret:webhookTail}}`). The management feature
is `connectors.core` (`packages/config/src/features.ts`); all three keys are new and start off. OAuth
is not supported. Connector texts are in namespace `connectors` (`locales/en.json`, `text.ts`).

### Connections and call records

Two tenant tables, both with `tenant_id` first in the primary key and `tenant_fn.protect`
(migrations `0800_integration_connections.sql`, `0801_connector_calls.sql`):
`integration_connections` (key, connector type, host, non-secret `settings` jsonb up to 8 192 bytes,
`secret_box`) and `connector_calls` (who caused it: `source` `test` or `workflow`, `run_id`,
`step_run_id`; method, host, path with placeholders and no query, status, `error_code`, duration and
byte counts). `callConnector(db, actor, input)` (`call.ts`) reads once and closes the transaction
before calling the gate, opens the secrets, builds the request with the caller's idempotency key,
calls `egress()`, records the call and returns the declared output only. Refusals before a request is
built (`connection_missing`, `connection_disabled`, `connector_off`, `secrets_unavailable`,
`invalid_input`) write no call record.

### The secret box

`secret-box.ts` seals a map of secret names to values: AES-256-GCM, a fresh 12-byte iv, a 16-byte tag,
key derived per tenant with HKDF-SHA256 (salt `erp-tenant-secrets-v1`, info the tenant id) from a
master key of `TENANT_SECRETS_KEYS` (`<kid>:<base64 of 32 bytes>`, comma-separated; the first seals,
all open), additional data `<tenant>:<owner>` so a box copied to another tenant or row does not
open. A box that does not open gives one message and no content. Without the variable nothing is
sealed or opened (`secrets_unavailable`). The key is set on the client API and the worker only: the
admin API refuses to start with it set (`packages/server-admin/src/auth/secret.ts`), and
`tools/dev/stack.mjs` gives it to the client API alone. The hosted admin function never runs that
start: `hostedFetch` (`apps/admin/server/index.ts`, served by `apps/admin/server/hosted.ts`) answers
every call with 503 and the reason while the variable is set.

The owner of a connection's box is `boxOwner` (`store.ts`): the connection id, its connector, its
host and its settings in a fixed order. `createConnection` and `updateConnection` seal for the host
they store; `callConnector` opens for the host the request is built for. A row whose base URL, host,
connector or way of sending was changed by anything else (a writer of the table who holds no key:
the staff side, the migrator, a restored copy) keeps a box that opens nowhere, so the call answers
`secrets_unavailable` and its secrets are sent to no other place. An update that changes the
settings and keeps the secrets (the path of the base URL) opens the box and seals it again; a box
that does not open for the row as it stands refuses that update (`secrets_unavailable`).

### Procedures and pages

Seven procedures `connections.types`, `list`, `create`, `update`, `remove`, `test` and `calls` (section
10), feature `connectors.core`, scope tenant, grant `config.edit.workflows` (track T08C; `customize` implies it). Reads go through `getTenantDb` and
writes through `commitChange`; `list` returns secret names and whether each is set, never a value;
secrets are write-only; an update that moves the host or changes `auth` or `authHeader` must give or
clear every secret again (`secrets_required`); `test` is limited to 10 per connection per hour. The
client page `/settings/connections` (its own lazy chunk) lists, creates, edits, tests and shows the
calls; the admin page `/connectors` lists the approved connector types read-only
(`connectorTypes.list`, permission `tenants.read`).

`RECORD_INDEX` (both client and server-admin; `off` forces the plan without the record index).

Added by track T01A: `TENANT_DOMAIN` (both projects; the domain workspaces live under, §4; unset it
equals `APP_DOMAIN`, and in production it must be set and apart from `APP_DOMAIN`, or both APIs
answer 503 `tenant-domain-invalid`); `HOSTING_CNAME_TARGET` (client; the DNS target shown to
tenants for custom domains, §5; required in production once `HOSTING_API_TOKEN` is set, or the
client API answers 503 `hosting-cname-missing`); `AUTH_CENSUS_FILE` (tests only; the file the
sign-in adapter's census appends to, §11; empty writes nothing). The CI job `deploy` reads the
secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_CLIENT_PROJECT_ID`, `VERCEL_ADMIN_PROJECT_ID`
(§16).

Track T11C adds three variables for the admin project only: `UPTIME_SOURCE` (`file:<path>` to a
JSON file `{ "YYYY-MM": <percent> }`, which wins over Better Stack; empty with no token: staff type
the figure), `BETTERSTACK_API_TOKEN` (a secret) and `BETTERSTACK_MONITOR_IDS` (comma-separated
ids of the customer-facing monitors; the month reads the lowest availability).

Track T01C adds these variables, for tools only and set on the copy job, never on a hosting
project: `BACKUP_DATABASES` (`name=url`, comma separated: the direct address of role
`erp_backup` for each database), `BACKUP_STORE` (`file:<folder>` or `s3://<bucket>`),
`BACKUP_REGION` (default `eu-north-1`), `BACKUP_SCRATCH_URL` (the restore check's empty
database), `BACKUP_HEARTBEAT_URL`, `BACKUP_VERIFY_HEARTBEAT_URL` (the two uptime heartbeats) and
`RECOVERY_STEP` (the step name written into the `KPI_LOG.md` row by `pnpm rehearse:recovery
--log`). Each is marked "none" in `.env.example`. The job's AWS credentials come from its role,
not from a variable of this repository.

Tenant email (track T09C): `EMAIL_WEBHOOK_SECRET` (secret, client project: the signing secret of the provider's webhook for `https://app.<domain>/api/email/events`), `FALLBACK_EMAIL_DOMAIN` (the verified domain of the fallback sender; unset, the fallback uses `EMAIL_FROM`), `PLATFORM_NAME` (the name after "via", default `ERP`), `EMAIL_REGION` (default `eu-west-1`) and `EMAIL_FAKE_VERIFIED` (comma list of domains the fake provider counts as verified; local and tests only). `LIVE_EMAIL_DOMAIN` is for `pnpm test:live email-domain` only.
Reference rates (client project): `FX_SOURCE` (`ecb`, `fixture` or `off`; empty means `fixture` when `APP_ENV` is `development` or `test`, `ecb` otherwise) and `FX_ECB_URL` (only to point at a mirror). Tools only: `ERP_LIVE` (set by `pnpm test:live`).

The PDF renderer settings: `PDF_RENDERER_URL` (an http or https address of the renderer, `fake`, or empty), `PDF_RENDERER_AUTH` (secret; basic authentication as `user:password`), `FAKE_PDF_DIR` (where the fake keeps documents; tests) and `LIVE_PDF_CANARY_URL` (only `pnpm test:live pdf`).

Track T02A adds `DISPATCH_TENANT_DATABASE_URL` (the pooled URL of role `erp_dispatch`; the workers use its direct URL; `DISPATCH_TENANT_DATABASE_URL_<ID>` for each further tenant database; client and admin projects and the workers) and `TENANT_TX_LIMIT_MS` (optional: the tenant transaction limit in milliseconds, `0` off; section 20.10). Both are in `.env.example`; the job workers and the drain pass are described in section 20.

### Staff roles are rows (track T12A)

`STAFF_PERMISSIONS` (`packages/api-contract-admin/src/roles.ts`) is the vocabulary: the names above (with `credits.read` and `credits.manage` of track T11C and `jobs.read` and `jobs.manage` of track T02A) and `staff.manage`. Roles are rows of `staff.roles` (`key`, `name`, `description`, `permissions`, `version`, `updated_at`, `updated_by`; migration `1200_staff_roles_data.sql`). This replaces the sentence above that says the gate reads `STAFF_ROLES`: `STAFF_ROLES` now only lists the roles as first inserted (`owner` with every name, `support`), and `pnpm seed:platform` inserts the roles that are missing and never changes a row, so an edited role survives the seed.

The gate reads the rows with `tableRolePermissions()` (`packages/server-admin/src/staff-roles.ts`): only names of `STAFF_PERMISSIONS` count, an unknown role gets nothing, and `owner` gets every name whatever its row holds. The answer is cached for `STAFF_ROLE_CACHE_MS` (30 seconds); `clearStaffRoleCache()` empties the cache. A role change therefore reaches a signed-in staff member within 30 seconds.

| Procedures | Permission |
| --- | --- |
| `staffRoles.list`, `save`, `remove` | `staff.manage` |
| `staffUsers.list`, `add`, `setRole`, `setDisabled` | `staff.manage` |

Refusals (the `staffRoles.save`, `staffRoles.remove`, `staffUsers.add`, `staffUsers.setRole` and `staffUsers.setDisabled` handlers): `exceeds_own_rights` (a staff member may only give, take or touch what they hold themselves, also for the person's current role), `owner_fixed` (`owner` is never edited or removed), `own_account` (nobody changes their own role or disabled state), `last_manager` (the change would leave no active user with `staff.manage`), `in_use` (a role that users hold is not removed), `key_taken`, `invalid_key`, `unknown_permission`, `unknown_role` and `email_taken`.

Every staff change takes one advisory lock first (`lockStaffChanges`, `auth/managers.ts`) and reads the editor's rights fresh from the table (`editorRights`), not from the gate's cache, so two changes made at the same moment are decided one after the other. `pnpm staff:owner` takes the same lock and waits while a staff change is in progress. In the same transaction: a `setRole` ends the person's staff sessions, and also their support access (tenant sessions they opened, support hand-offs nobody redeemed yet) when the new role lacks `support.signin`; a disable ends both; a role edit that takes `support.signin` away ends the support access of every holder of the role (their staff sessions stay, and the gate sees the new permissions within 30 seconds).

The lock serialises only inside a read committed transaction, which is what `authDb(...).transaction` opens. `lockStaffChanges` throws when it is called outside a transaction (the lock would be gone when its statement ends) or under repeatable read or serializable (the reads after the wait would not see the change it waited for).

Code: `packages/server-admin/src/staff-roles.ts` (gate reader), `staff-rules.ts` (pure rules), `auth/managers.ts` (lock, editor rights, manager count), `auth/role-store.ts` and `auth/user-store.ts` (the SQL of the role and user procedures; the gate's query is in `auth/role-rows.ts`), `procedures/staff-roles.ts` and `procedures/staff-users.ts`. Screens of the admin app: `/staff/roles` and `/staff/users`.

The first staff owner on a database is made with `pnpm staff:owner -- --email … --name …` (`tools/staff/owner.mjs`): its transaction takes `lockStaffChanges`, counts the active owners, has `ensureStaffUser` write the user on that same transaction (its optional third argument; without it `ensureStaffUser` opens a transaction of its own, as the seed and tests use it) and then writes one `staff:owner` row of `platform.staff_audit`. The user row, the end of the person's sessions and the audit row are therefore one commit: nothing of a run shows before all of it does, and a run that fails leaves nothing. It refuses when an owner exists unless `--another` is given (`docs/RUNBOOK.md`).

For an address that is a staff user already (the recovery of `docs/RUNBOOK.md`), the same transaction ends that person's staff sessions after `ensureStaffUser` returned, as a `setRole` does: a session opened under the earlier role does not go on as an owner's, not even between the write of the user and the end of the sessions, because both commit together (`packages/server-admin/test/staff-integration/owner-commit.test.ts`). The command works on one database only: it refuses an environment that names another platform database or secret than the one `ensureStaffUser` writes with, and an `ADMIN_PLATFORM_DATABASE_URL` that the fallback to the dev databases would replace (`PLATFORM_DATABASE_URL` not set).

Since the merge of `main` into the track: migration `1201_staff_roles_main_permissions.sql` adds `credits.read`, `credits.manage`, `jobs.read` and `jobs.manage` to the `owner` row and `credits.read` and `jobs.read` to the `support` row of a database made before them (only added, only where missing, an edited `support` keeps its edit and gets the two names, a custom role is never touched). The sidebar of the admin app (`apps/admin/src/views/shell.tsx`) offers Operations only with `jobs.read`, Service credits only with `credits.read` and Staff only with `staff.manage`, because a role is now any mix of names; the pages themselves still answer "not allowed" to a direct address.

Track T07A (push, section 23): `VAPID_PUBLIC_KEY` (client and worker; the public key, base64url), `VAPID_PRIVATE_KEY` (client and worker; secret) and `VAPID_SUBJECT` (client and worker; a `mailto:` address) together switch push on, and `pnpm push:keys` makes the pair; `FAKE_PUSH_DIR` (none: local and tests) is the folder of the fake push service; `LIVE_PUSH_ENDPOINT` (none: the live check `pnpm test:live push` only) is an endpoint copied from a real device.

## VIES and Peppol adapters (track T15V)

Track T15V built the two vendor adapters that the invoicing tracks call: the check of an EU VAT number against the
European Commission's VIES service and the hand-over of a finished e-invoice to a Peppol access point (planned
provider: Storecove). Nothing calls them yet and nothing changes for people using the app. T15K
(`checkVatNumber`, the tax setup) will call the VIES adapter; T15S (the PDF and XML work, e-mail and Peppol
delivery) will call the access-point adapter.

**Files.** `packages/server/src/adapters/vies.ts`, `packages/server/src/adapters/einvoice.ts` and the internal
`packages/server/src/adapters/vendor-http.ts`. `vendor-http.ts` holds `vendorRequest`, the limited request both
adapters send through; it is not exported from `index.ts`, only the two adapters may import it (a test
guards this), and it has no entry in the egress allow list. Everything below is exported from
`@erp/server/adapters`: `ViesQuery`, `ViesAnswer`, `ViesAdapter`, `ViesAdapterOptions`, `viesAdapter(env?, opts?)`
(`null` when `VIES_SOURCE` is `off`); `SenderInput`, `EInvoiceAdapter` (`registerSender`, `lookup`, `send`, `status`),
`EInvoiceError`, `EInvoiceErrorCode`, `einvoiceAdapter(env?, opts?)` (`null` when the source is `off`) and
`resetEInvoiceFixture` (for tests: empties the fixture's state). `opts` (`fetch`, `now`, `timeoutMs`, `maxBytes`) are
test seams.

**Variables.** `VIES_SOURCE` (`vies`, `fixture`, `off`), `VIES_URL` (default
`https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number`), `EINVOICE_SOURCE` (`storecove`, `fixture`,
`off`), `STORECOVE_URL` (default `https://api.storecove.com/api/v2`) and `STORECOVE_API_KEY` (a secret). `APP_ENV`
decides both sources when they are empty: in `development` and `test` both are the fixture (no network); anywhere else
VIES is live (`vies`) and the access point is off (`null`), so a hosted deployment never reports a made-up "delivered"
for a real invoice. T15S treats a `null` adapter as "Peppol unavailable" (no Peppol channel offered, no delivery
attempted). An explicit `fixture` works everywhere. Both URLs must be https (http only for 127.0.0.1, ::1 and
`localhost`) and carry no user info; they are the operator's environment, never a tenant setting. A bad value is a
startup `Error`, and a `STORECOVE_URL` that holds the key is `not_configured`.

**Limits** (`vendorRequest`): 8 s over the whole VIES request and 15 s over each access-point call, the body read
included; at most 1 MiB (1,048,576 bytes) counted as read, whatever `content-length` says; every redirect (any 3xx)
refused, even to the same host; https only except a loopback host.

**What happens when a service fails.** VIES: only a clear answer is `valid` or `invalid`. A timeout, a network error,
a non-200 status, a body that is not the expected JSON, a member-state error (for example `MS_UNAVAILABLE`,
`MS_MAX_CONCURRENT_REQ`), and a 200 answer that contradicts itself (a `countryCode` other than the code sent, a
`userError` that does not match `valid`, an `errorWrappers` that is not a list, an `actionSucceed` that is not `true`:
`bad_answer`) all give `status: 'unavailable'` with a `detail`, and never throw. "`unavailable` is never `invalid`"
(decision D13): T15K must never store "VIES unavailable" as evidence that a number is wrong. A country or number that is
still malformed after the caller's normalisation throws a `RangeError` before any network call. Access point:
every failure is an `EInvoiceError` whose `code` is `not_configured`, `invalid_participant`, `unauthorized`,
`rate_limited`, `refused`, `not_found`, `receiver_rejected`, `unavailable`, `timeout`, `redirect_refused`, `too_large`
or `bad_answer`; `transient` is true exactly for `rate_limited`, `unavailable` and `timeout` (T15S retries those and
fails the delivery on the others). The message carries the code, the HTTP status, the method and the path, never a
header, a body or the key; the adapter writes no log line.

**The fixtures** (no network). VIES: a number starting `000` is `unavailable`; a number whose last character is an even
digit is `valid` (name `Fixture <code> <number>`, request identifier `FIX-<number>`); every other number is `invalid`.
A Swedish number ends in `01`, so the fixture never says a Swedish number is valid: tests use another state's number
(for example `DE123456788`). Access point: `registerSender` gives `FIXREF-<legalEntityId>`; `lookup` of an id ending in
`0` is unreachable, any other is reachable for invoices and credit notes; `send` to a receiver ending in `9` is
`receiver_rejected`, otherwise it answers `FIXSEND-<n>`; `status` of such an id is `pending` the first time and
`delivered` from the second. Idempotency is keyed on the pair `providerRef` and `idempotencyKey`: the same pair gives the
same id, the same pair with another receiver or document type is `refused`. The state lives in the module (at most
10,000 entries per map), and a well-formed `FIXSEND-<n>` another process sent is `delivered` (the API and the worker are
separate processes).

**Storecove, as built.** `registerSender` makes a legal entity and its Peppol identifier (and removes the entity again if
the second call fails), `lookup` asks the discovery service once per document type, `send` posts the platform's UBL as
it is (`parse: false`; the provider only carries a finished document), with a deterministic `idempotencyGuid` per
`providerRef` and key, and `status` reads the sending evidence. The key lives only in the closure of the adapter and
leaves only in the `authorization` header of a request to `STORECOVE_URL`. Paths and fields not confirmed against
Storecove's own documentation (it answered a sign-in page) are listed in `docs/HUMAN_TODO.md` item 9.T15V-2. For T15S:
the adapter trusts the `peppolId` it is given, so T15S must register only identifiers of the tenant's own legal entity
(`docs/THREAT_MODEL.md`, "VIES and the Peppol access point (track T15V)").

**Egress.** `tools/checks/egress-allow.json` has two entries, `packages/server/src/adapters/vies.ts` (the fixed
Commission host, with the VAT number asked and the requester's own VAT number, no key) and
`packages/server/src/adapters/einvoice.ts` (the fixed vendor host or `STORECOVE_URL`, with the platform's key,
carrying UBL the platform built). `vendor-http.ts` has none.

**Tests and live checks.** `packages/server/test/adapters/vendor-http.test.ts`, `vies.test.ts`, `einvoice.test.ts`,
`t15v-dodges.test.ts` and `t15v-wiring.test.ts` (labels `source: `, `fixture: `, `stand-in: `, `wiring: `; the stand-ins
are servers on 127.0.0.1); KV1 counts the 84 adapter cases. `pnpm test:live vies` and `pnpm test:live einvoice`
(`packages/server/test/live/vies.live.test.ts`, `einvoice.live.test.ts`) skip without `ERP_LIVE=1`, and the second
also without `STORECOVE_API_KEY`.

## The workflow engine (track T08E)

Read from the code; where `docs/design/part-08.md` differs, the code is what is described. Everything here is off until the feature keys `workflows.*` are on for the tenant (`docs/HUMAN_TODO.md` item 8).

The files of `packages/server/src/workflows/` and what each owns:

| File | Owns |
| --- | --- |
| `runs.ts` | `startRun` (every way a run starts), `cancelRun`, `retryRun`, the run and step run row types |
| `advance.ts` | `advanceRun`, the one writer of a run's progress (done, wait, hold, fail), and `queueStepRun` |
| `principal.ts` | `principalFor` and `principalOf`, the principal of a run, and `publishedConfig` |
| `steps/` | `registry.ts` (`defineStepRunner`, `runnerOf`), `index.ts` (`StepContext`, `StepOutcome`, the list of runners) and one runner per step type: `approval`, `callConnector`, `condition`, `createRecord`, `email`, `notify`, `updateRecord`, `wait` |
| `triggers.ts` | `matchRecordEvent`: which published workflows a record event starts |
| `schedules.ts`, `clock.ts` | schedule rows and their delayed jobs; the one clock (`clockNow`, `setClock` for tests) |
| `approvals.ts` | `decideApproval` and the reads of approvals |
| `hooks.ts`, `hook-signature.ts` | incoming endpoints, `receiveHook`, signing and checking of `x-erp-signature` |
| `limits.ts`, `usage.ts` | the four plan limits and their defaults; the day's usage counts |
| `plans.ts`, `render.ts`, `env.ts` | formula plans against the current schema, `{{ formula }}` templates, the formula type environment |
| `publish-check.ts` | what a publish or rollback checks of the workflows it makes live, and the helpers the template upgrade's `workflowUpgradeIssues` (`packages/server-admin/src/config/upgrade-check.ts`) uses |
| `codes.ts`, `errors.ts` | `RUN_ERROR_CODES` (each with its text in catalog namespace `workflows`) and `RunFailure` |
| `testing.ts`, `index.ts` | test seams (never imported by product code); `registerWorkflowJobs()`, listed in `registerServerJobs()` |

`startRun` is the front door of every run (record trigger, schedule, button, incoming call, chained run). It refuses, in order, with a skipped reason: `read_only` (the billing stage is `restricted` or `shut`), `disabled` (the published workflow is missing, not enabled or lacks the trigger), `feature_off`, `no_user` (a `runAs: trigger` run with nobody to act as), `chain` (more than 5 deep; the day's `skipped_chain` rises), `limit` (`workflows.runsPerMonth` reached; `skipped_limit` rises) and `duplicate` (the trigger key was seen: a repeated event or job starts nothing twice). Otherwise one transaction writes the run, its definition by hash, today's usage, the first step run and its job.

`principalFor(run, stepRunId)` builds whose rights a step uses, again at every step. For a person (`runAs: trigger`) it is the store a request of theirs would have (`accessFor`, with the tenant's features), after checking they are a member now (else `principal_gone`). For a role it is the live role of the published configuration with `buildServicePolicy([role])` and a store whose actor has no user (else `role_gone`). The request id is `wf:<run>:<step run>`.

`defineStepRunner(type, run)` registers the runner of a step type once. A runner gets a `StepContext` (`job`, `run`, `stepRun`, `step`, `body`, `principal`, `evaluate`, `features`, `limits`), works with no transaction open and answers a `StepOutcome`: `done` (with `branch`, `output`, `vars`), `wait`, `hold` (an approval) or `fail` (a `RunErrorCode`). `done`, `hold` and `fail` may carry `inCommit`, work that runs inside the step's own commit after the step run is recorded (a notification, an approval's rows); what it returns joins the output. A thrown error is a transient failure: the job is retried (5 attempts).

The six jobs:

| Job | Queue | Started by | What it does |
| --- | --- | --- | --- |
| `workflows.trigger` | `automation` | every `record.created`, `record.updated`, `record.deleted` event | asks `matchRecordEvent`, finds the chain depth and calls `startRun` for each match, key `rec:<event id>`; depth is found through `commandIdOf` of `@erp/records` (a records function the engine uses, not one of its own) in `src/jobs/workflows-trigger.ts` |
| `workflows.step` | `automation` | `startRun`, `advanceRun`, a wake-up, `retryRun` | runs one step run: the runner, then `advanceRun` in one `ctx.commit`; a writing step while the tenant cannot write makes the run `paused` |
| `workflows.arm` | `automation` | every `config.published` event (publish, rollback, upgrade) | makes the schedule rows and the first `workflows.fire` of each published schedule workflow |
| `workflows.fire` | `automation` | `workflows.arm` and itself | one firing: `startRun` with key `sch:<at>`, then queues the next firing |
| `workflows.escalate` | `automation` | the approval step, for the due time | passes an open approval to `escalateTo` and notifies them |
| `workflows.cleanup` | `bulk` | a daily schedule per tenant | in slices of at most 1,000 rows deletes step runs and call records after 90 days, finished runs after 400, hook receipts after a day, usage after 25 months and unnamed definitions; a run not over is never touched |

The nine tables (migrations `0820` to `0824`, all with `tenant_id` first and protected):

| Table | Holds |
| --- | --- |
| `workflow_definitions` | each published body by hash, so a run reads the body it started from |
| `workflow_runs` | one row per run: trigger, principal, status, vars, error code |
| `workflow_step_runs` | one row per step a run reached, in order, with its `command_id` |
| `workflow_approvals` | one row per approval a step asked for |
| `workflow_approval_assignees` | one row per person asked, with decision and comment |
| `workflow_schedules` | one row per schedule workflow: `next_at`, the queued job |
| `workflow_hooks` | one row per incoming address, its secret sealed in a secret box |
| `workflow_hook_receipts` | the digest of each accepted signature, so a replay is refused |
| `workflow_usage` | one row per tenant and UTC day: runs, steps, calls, emails, skipped runs |

`POST /api/hooks/:hookId` (`src/routes/hooks.ts`, `receiveHook`) starts a webhook workflow. The tenant comes from the host and no session is read. The header is `x-erp-signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">` with a 300-second window. Answers: `202 { runId }`, `413` for a body over 64 kB, `429` past 120 calls a minute of the endpoint, and one identical `404` for every other refusal (unknown or other tenant's hook, a workflow not published or enabled, keys `workflows.core` or `workflows.incoming` off, a bad or old signature, a replayed signature, a body that is not a JSON object).

The limits are keys of the plan's limits map, raised per tenant with the staff override `overrides.setLimit`; `workflowLimitsOf` takes a key when it is a positive integer, else the default:

| Key | Default | Over it |
| --- | --- | --- |
| `workflows.runsPerMonth` | 2000 | a trigger starts no run (`limit`) |
| `workflows.callsPerMonth` | 5000 | a step fails `limit_calls` |
| `workflows.emailsPerDay` | 200 | a step fails `limit_emails` |
| `workflows.active` | 50 | `builder.publish` refuses with `too_many_active` |

A read-only tenant (billing stage `restricted` or `shut`) starts no run (`read_only`), and a run whose next step writes goes to status `paused`; it goes on when the tenant can write again. The notification kinds are `workflow.notify` (the `notify` step), `workflow.approval` (an approval asked) and `workflow.approval_escalated` (passed on after its due time); the approval's decision is audited as `approval.decide` and `approval.escalate`.

The three open points T08C handed over are closed here. Points 1 and 2 by T08ES18: at publish and at `builder.rollback`, a `runAs: trigger` workflow that writes beyond its author is refused with `run_as_exceeds`, and names hidden from the publisher with `missing_ref`. Point 3 by T08ES18b: template upgrades through `applyUpgrade` / `upgrades.apply`, and `upgrades.rollback`, run `workflowUpgradeIssues`, so a tenant-held workflow they change runs as no more than before (finding F-21 closed). Staff's own `tenantConfig.*` still meet only `too_many_active` (configuration.md §7.14).

The T08E merge check (independent review of T08ES15) closed three more points. F-25: a `runAs: trigger` workflow runs as a wider user, so at publish and `builder.rollback` every read it makes (a field a formula or template placeholder names, resolved with nothing hidden; a trigger field; the record a notify or approval step hands on; `workflowReads`) must be one its publisher makes on every record, else `run_as_exceeds` (`triggerReadIssues`); upgrades judge new reads as they judge new writes. F-26: `startRun` checks the month's runs after `lockUsage` (today's usage row, `select … for update`) in the transaction that writes the run, and the connector and email steps count their call or messages ahead in the commit that checks the limit (`reserveUsage`, kept in `workflow_step_runs.usage_reserved` and `usage_reserved_on`, migration `0825`), giving back what they did not use in their own commit (`settleUsage`). F-27: `approvals.decide`, `workflows.retry` and `workflows.cancel` answer `FORBIDDEN` under a read-only preview or a preview as roles, as `workflows.start` does (`procedures/preview-guard.ts`).

The independent review of those fixes closed F-28: a template placeholder whose value is a record (a reference, `id`, a list of records) is drawn by the record's label in the run's principal's store (`render.ts`), so `workflowFormulaReads` counts the label field of the record's type as a read of that placeholder; a reference copied into a record or passed as a formula input is not drawn and reads no label.

## 19. Print engine and PDF renderer

Track T10P (design: `docs/design/part-10.md`). It adds server-side PDF without changing the browser PDF of the MVP (`records.pdf`).

**`@erp/print`** (`packages/print`, pure, no I/O) has these entries; each may be imported by `blocks`, `runtime`, `builder` and `server`, and it imports only `records` (`/expr`, `/model`) and `config`:

| Entry | Holds |
| --- | --- |
| `@erp/print` | `DocNode`, `ImageData`, `SvgNode`, `BuiltDocument`, `PAPER_SIZES`, `PRINT_LIMITS`, `PrintLimitError` (types and constants only) |
| `@erp/print/html` | `buildDocument`: one self-contained HTML text with doctype, `lang`, `dir`, the Content-Security-Policy `<meta>`, `@page`, header and footer documents |
| `@erp/print/svg` | `chartSvg`, `barcodeSvg` (Code 128, QR), `svgToString` |
| `@erp/print/format` | `formatValue` and helpers; the same output as `packages/blocks/src/fields/format.ts` |
| `@erp/print/email` | `buildEmail`: table-based HTML with inline styles and a plain-text version |
| `@erp/print/xlsx` | `buildXlsx`: a spreadsheet written with `fflate`; no cell is a formula |
| `@erp/print/walk` | `definePrint`, `createPrintRegistry`, `collectNeeds`, `buildTree` |

**Renderer path.** A `BuiltDocument` from `buildDocument` goes to `renderPdf` (`packages/server/src/adapters/pdf.ts`). `pdfRendererMode()` reads `PDF_RENDERER_URL` on every call: an http(s) address is `gotenberg` (basic authentication from `PDF_RENDERER_AUTH`, form fields of Gotenberg's `/forms/chromium/convert/html`; locally the address is the stand-in), empty or `fake` is the fake (local environments only; it keeps the HTML in `FAKE_PDF_DIR`, readable by `readFakePdfs`, and answers a small valid PDF), and anything else in a hosted environment is none and gives `renderer_missing`. Errors are `PdfRendererError` with the codes `renderer_missing`, `renderer_refused` (answer 4xx), `renderer_failed` and `renderer_timeout` (`docs/RUNBOOK.md`, "Run the PDF renderer").

**Three walls** keep a hostile document from reaching anything:

| Wall | What it is | Proof |
| --- | --- | --- |
| The document | every text escaped; the only address ever written is `data:`; colours only `#rrggbb`; CSP `default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:` | `packages/print/test/escape.test.ts` (200 hostile strings in every text member, parsed with `happy-dom`), `html.test.ts` |
| The renderer's settings | scripts disabled, a dead proxy (`127.0.0.1:9`) for every request, only Gotenberg's own temporary files allowed, no downloads or webhooks | `e2e/print/lockdown.spec.ts` through the stand-in: a canary server receives no connection and `/__blocked` lists the attempts; `pnpm test:live pdf` against the real renderer |
| The container | no outbound network; no public address | the owner's setting (`tools/print/Dockerfile`, `docs/RUNBOOK.md`); not provable in the build |

Other tests: `packages/server/test/adapters/pdf.test.ts` (against a local server that imitates Gotenberg), `e2e/print/render.spec.ts` (text, page count and an Arabic line read back with `pdfjs-dist`).

**KPIs of the track** (read in `e2e/print`, written to `.tmp/print-kpi/`, not to `autobuild/kpi.json`): KP1, a two-page sample renders through the stand-in in at most 3000 ms at p95 of 10 runs (`KP1.json`); KP2, requests that left the renderer, target 0, with the count of blocked attempts (`KP2.json`).

## 20. Background jobs (track T02A)

Work that does not belong in a request runs as a job on a queue inside PostgreSQL (decision
016: pg-boss 12, behind a small interface). The queue carries identifiers only; the data stays
in the tenant and is read by the job's own role inside that tenant. Design:
`docs/design/part-02.md` sections 2 to 4 and 10. This section describes what is built; later
sub-sections add what comes after it.

### 20.1 The parts and what each owns

| Part | Owns |
| --- | --- |
| Migrations `0200_jobs_queue.sql` to `0202_jobs_done.sql` (`packages/db/migrations/tenant/`) | schema `pgboss` (pg-boss's own tables, created by migration, never at run time); schema `jobs` with `jobs.due` (pointers), `jobs.schedules`, `jobs.workers` (heartbeats), `jobs.failures` (final failures); `tenant.jobs_done` (which job has finished which event), protected like every tenant table |
| `@erp/db` write path (`packages/db/src/write-path.ts`) | `commitChange` writes one pointer per outbox row (`writePointer`, `run_at` = the row's `available_at`); `writeEvent` for one more event in a change; `recordEventDone`, `markEventDone`, `settleEvents`, `failEvent` |
| `@erp/db/queue` (`packages/db/src/queue.ts`) | the only code that constructs pg-boss and the only code that connects as `erp_dispatch`; the interface `Queue` (20.5). Not exported from the main entry of `@erp/db` |
| `@erp/jobs` (`packages/jobs`, imports `@erp/db` only) | the registry (`registry.ts`), queueing (`enqueue.ts`), the dispatcher (`dispatch.ts`), the runner (`run.ts`), the consumer of `dead` (`dead.ts`), the worker loop (`worker.ts`); `@erp/jobs/testing` |
| `packages/server/src/jobs/index.ts` | `registerServerJobs()`: the product's jobs, every entry of `outboxHandlers` (`packages/server/src/cron.ts`) as the job `on.<key>`, and the scrubber `withholdJobMessage` for failure messages, which keeps no text of an error (`error message withheld`; the code stays) |
| `packages/server-admin/src/jobs/index.ts` | `registerStaffJobs()`: the staff jobs and the same scrubber |
| `apps/worker/src/main.ts` (`pnpm worker`) | the client worker: queues `interactive`, `automation`, `bulk`, `pdf`, `webhooks` as `erp_client`, dispatching |
| `apps/admin/server/worker.ts` (`pnpm worker:staff`) | the staff worker: queue `staff` as `erp_admin`, not dispatching |
| `tools/dev/stack.mjs` | starts both workers after the APIs (`node --import tsx <file>`), and stops them with `SIGTERM`, then `SIGKILL` after 30 seconds |

Every process that imports `@erp/jobs` loads pg-boss (the API processes too, through
`enqueueJob` of `@erp/server/adapters`); only `openQueue` connects.

### 20.2 The path of an event

1. **Change.** `commitChange` writes the audit row, the outbox rows and, in the same
   transaction, one row of `jobs.due` per outbox row: tenant id, outbox id, topic, `run_at`.
   An explicit job is an outbox row with topic `job.<name>`: `enqueueJob(tx, job, payload,
   { runAt? })` inside `Change.apply`, or `jobEvent(job, payload, { runAt? })` in
   `Change.events`. `cancelJob(tx, outboxId)` marks a waiting one processed. Nothing is queued
   outside a tenant write transaction. App roles may only insert pointers, for the tenant set
   for their transaction; `erp_client` never one of topic `job.staff.*`.
2. **Dispatch.** `dispatchOnce(queue, { tenantIds?, workerIds? })` claims up to `MAX_CLAIM`
   (500) due pointers with `queue.claimDue` (their `run_at` moves 60 seconds ahead, `tries`
   + 1) and reads no tenant table. Per pointer: `job.staff.<…>` goes to queue `staff` whether
   this process knows the job or not; otherwise `subscribersOf(topic)` names the jobs
   (`job.<name>`: that job first; then the exact topic; then `<prefix>.*`, longest first) and
   each gets one queue job. A `job.<name>` nobody here knows stays for another build, and after
   `DISPATCH_MAX_TRIES` (10) claims becomes a row of `jobs.failures` with code `unknown_job`.
   Pointers of topics nobody takes become one `@settle` job per tenant (`interactive`, up to
   500 outbox ids in `refs`), unless `buildsOverlap` (`queue.liveBuilds(LIVE_BUILD_SECONDS)`,
   90 seconds) finds more than one build: another build may take the topic, so the pointers
   come back after 60 seconds. While more than one build is alive, a pointer of any other
   topic than `job.<name>` is sent to this build's jobs and kept,
   so it comes back after 60 seconds and each live build's dispatcher sends it to its own jobs
   (T08ES16b); the runner then closes no such event (`runJob`'s `overlap`, which the worker and
   the drain pass): it records the job done and writes one new pointer for the event
   (`recordEventDone` with `hold`). Once one build is left, its dispatcher sends the event to its
   jobs and deletes the pointer; a job done already closes the event when that build's list is
   complete, a job not yet done runs and closes it. A stopping worker leaves the live builds
   first (a last heartbeat without its build), so the overlap ends when the old worker stops; a
   process whose own build is not among the live builds counts as overlapping too. A run that
   leaves open an event written before its worker's first heartbeat (plus 10 seconds) also writes
   one new pointer for it: the build that sent it may have lacked a job of this build. Pointers
   are deleted with `queue.deleteDue` only after their jobs were sent. It resolves to
   `DispatchCounts` (`claimed`, `sent`, `duplicates`, `settled`, `failed`, `left`,
   `deleted`). A pointer is a hint; the outbox row decides.
3. **Queue job.** `queue.send` takes exactly `QueueJobData` `{ v: 1, job, tenantId, ref, n }`
   (`refs` only on `@settle`): `ref` is the outbox id (null for a scheduled job), `n` counts
   continuations. Key `<job>:<ref or tenantId>#<n>` with policy `exclusive`: one waiting or
   running job per key, so a pointer delivered twice queues once. Group = tenant.
4. **Run.** `runJob(fetched, { queue, role?, subscribersOf?, timeLimitMs? })` checks the data
   (`parseQueueData`), takes the tenant only from it and opens `getTenantDb(tenantId, role)`.
   It ends quietly (`skipped`) for a closed or gone tenant, for an outbox row that is missing,
   processed or already in `jobs_done` for this job; a job whose feature the tenant lacks is
   recorded done without running (staff jobs are not checked). The handler gets a
   `JobContext`: `job`, `tenantId`, `attempt`, `lastAttempt`, `signal`, `db`, the system
   `actor` with request id `job:<queue job id>`, `event` (none when scheduled),
   `idempotencyKey` (`<job>:<event id>`, or `<job>:<tenant id>:<scheduled time>`) and
   `commit(change)`: `commitChange` with the insert into `jobs_done` in the same transaction,
   so a database effect happens once. `RUN_LIMIT_MS` (20 seconds) aborts `signal`; a commit
   after the limit rolls back. `@settle` calls `settleEvents` in its tenant.
5. **Done.** After the handler, `markEventDone` records the job in `tenant.jobs_done` and sets
   `outbox.processed_at` once every job subscribed to the topic is recorded. The runner then
   completes the queue job. It resolves to a `RunOutcome`: `done`, `skipped`, `again` or
   `failed`.

### 20.3 Role `erp_dispatch`

The fourth login role (`pnpm db:setup` creates it; URL `DISPATCH_TENANT_DATABASE_URL`, with
`_<ID>` per further tenant database; it has no platform URL). It holds usage on schema `jobs`
and `select`, `insert`, `update`, `delete` on `jobs.due`, `jobs.schedules`, `jobs.workers` and
`jobs.failures` (the forced policy `due_dispatch` lets it see every pointer), and the same four
verbs, sequences and functions on schema `pgboss`. It holds nothing on any tenant, platform,
staff or sign-in table, and owns nothing. `getTenantDb(id, 'dispatch')` and
`platformApi('dispatch')` throw `TypeError`. There is one queue per tenant database:
`dispatchDatabaseIds()` lists the ids with a dispatch URL, and a worker opens one queue per id;
the pointers of a database become jobs of that database's queue only.

### 20.4 Queues, retries, expiry and final failures

Seven queues (`QUEUE_SETTINGS`, `ensureQueues` creates them and brings their options up to date),
all with policy `exclusive` (`QUEUE_POLICY`):

| Queue | Running at once per worker | Per tenant at once | Attempts | First retry, doubling, at most | Polling |
| --- | --- | --- | --- | --- | --- |
| `interactive` | 8 | 2 | 5 | 5 s, 300 s | 0.5 s |
| `automation` | 4 | 1 | 5 | 30 s, 3600 s | 0.5 s |
| `bulk` | 2 | 1 | 5 | 60 s, 3600 s | 2 s |
| `pdf` | 2 | 1 | 3 | 30 s, 600 s | 2 s |
| `webhooks` | 8 | 1 | 5 | 30 s, 3600 s | 0.5 s |
| `staff` | 2 | 1 | 5 | 60 s, 3600 s | 2 s |
| `dead` | 1 | - | 1 | - | 2 s |

"Per tenant" is pg-boss's `groupConcurrency`, a fairness control, not an exact limit.

- **How a worker fetches while work is waiting (track TK4).** `work` starts `localConcurrency`
  pg-boss workers of one fetch loop each (for `interactive` 8 loops, each with `localConcurrency`
  1) and no longer one worker with several loops. pg-boss waits the polling interval after every
  fetch, also after one that brought a job, so the loops of one worker fetched in phase once per
  polling interval and a tenant got at most its `groupConcurrency` jobs per burst (5.2 to 9.6 jobs
  per second against 9.9 to 11.2 produced, TK4S01). A loop whose fetch brought a job now calls
  pg-boss's in-process `notifyWorker` with its own id and fetches again as soon as that job is
  settled; a loop whose fetch brought nothing waits the polling interval. There is no LISTEN/NOTIFY
  (decision 016), no new option and no changed value: the limits of the table (running at once,
  per tenant, attempts, delays, expiry, polling) are as before, and an idle worker polls as before.
  `WorkerInfo.id` is the id of the first loop.

- **Retries.** A run that throws is failed with `{ code, message }` only (`cleanFailure`: the
  code checked, the message through the scrubber set by `configureJobs` (`scrubMessage`) and
  cut at 500 characters); one log line `job.failed {"job","queue","tenantId","code","attempt"}`.
  pg-boss retries it after the queue's delay.
- **Expiry.** Every queue expires an active job after `JOB_EXPIRE_SECONDS` (30), the backstop of
  the 20-second limit. Only a supervise pass returns an expired job: the worker opens its queue
  with `supervise: true` (pg-boss's timer, every `superviseIntervalSeconds`, default 10), and
  any process may call `queue.supervise()`. A job cut off by a crash or `SIGKILL` runs again
  after its expiry; one that had committed through `ctx.commit` then ends `skipped`.
- **Final failures.** On the last attempt the runner also calls `failEvent` (the outbox row's
  `attempts` becomes 10, so a rebuild leaves it). The failed job goes to `dead`; the worker's
  `consumeDead(queue, { role?, max? })` writes one row of `jobs.failures` per failed job (id =
  the failed job's id, its queue, job, tenant, outbox id, attempts, code, message; `expired`
  after an expiry, when it also calls `failEvent`). `queue.failures.deleteOlderThan(90)` runs at
  start and hourly in every worker.

### 20.5 The names of `@erp/db/queue`

Configuration: `dispatchConfigured()`, `assertDispatchConfigured()` (throws `DbEnvError` naming
the variable), `dispatchDatabaseIds()`. Opening: `openQueue({ databaseId?, env?, supervise?,
superviseIntervalSeconds?, schema?, onError? })`: pg-boss on one tenant database as
`erp_dispatch`, its own pool of at most 4 connections, no DDL at run time. The interface
`Queue` (`databaseId`, `schema`):

| Method | What it does |
| --- | --- |
| `supervise()` | one supervise pass: fails expired active jobs |
| `ensureQueues(overrides?)` | the seven queues with their options; safe to repeat |
| `claimDue(limit?, { tenantIds? })` | claims due pointers |
| `deleteDue(seqs)` | deletes claimed pointers |
| `send(queue, data, { startAfter? })` | one job; the job id, or null when its key waits or runs |
| `fetch(queue, { batchSize? })` | claims jobs within the per-tenant limit; a job of `dead` carries `failed` |
| `complete(queue, id)`, `fail(queue, id, { code, message })` | settle a job |
| `work(queue, handler)` | pg-boss's worker loop with the limits above; a thrown `JobFailure` keeps its code and message, anything else becomes `internal` |
| `beat(worker, { at? })` | the process's row of `jobs.workers` |
| `liveWorker(kind, seconds, { now?, ids? })`, `liveBuilds(seconds, { now?, ids? })` | heartbeats younger than `seconds`; the distinct builds of `worker` and `drain` rows |
| `syncSchedules(defs)`, `claimSchedules(names, { now? })` | the rows of `jobs.schedules` (`QueueSchedule`: the job by name) |
| `failures.add`, `failures.get`, `failures.list`, `failures.resolve`, `failures.deleteOlderThan` | `jobs.failures` |
| `stats()` | the numbers of the staff overview (`QueueOverview`) |
| `close({ timeoutMs? })` | stops pg-boss (running `work` handlers may end within `timeoutMs`, default 25000) |

Besides: `WORK_QUEUES`, `QUEUE_NAMES`, `DEAD_QUEUE`, `QUEUE_SETTINGS`, `JOB_EXPIRE_SECONDS`,
`QUEUE_POLICY`, `CLAIM_SECONDS`, `MAX_CLAIM`, `SETTLE_JOB`, `queueOptionsFor`, `workOptionsFor`,
`jobKey`, `parseQueueData` (throws `QueueDataError`), `isQueueJobName`, `cleanFailure`,
`JobFailure`. The comment at the top of `queue.ts` is the contract and names all of them
(`packages/db/test/queue-contract.test.ts` keeps it so).

T03S30a: also `BURST_READY` (1), the `burstWhenReadyExceeds` that `workOptionsFor` passes for
every queue: a worker loop whose last fetch got a job fetches again at once while more than one
job of the queue is ready, so only an idle loop waits out `pollingSeconds`; `openQueue` refreshes
pg-boss's cached ready counts every supervise interval (`queueCacheIntervalSeconds`).

### 20.6 The names of `@erp/jobs`

| Name | What it is |
| --- | --- |
| `defineJob`, `JobDef`, `QueueName`, `JobContext`, `JobResult` | a job: name, queue (a work queue; `staff.<…>` names and queue `staff` go together), feature key, handler |
| `onEvent` | the job takes an exact topic or `<prefix>.*` (not for staff jobs) |
| `defineSchedule`, `ScheduleDef`, `registeredSchedules` | a schedule of a job (not a staff job), every 60 seconds or more, kept in the registry |
| `registerOutboxHandlers` | each key of an `outboxHandlers` map becomes the job `on.<key>` (queue `interactive`, feature `core`), called with `{ id, tenantId, topic, payload, attempts }` |
| `registeredJobs`, `jobByName`, `subscribersOf` | what this process knows |
| `configureJobs`, `scrubMessage` | the scrubber of failure messages; without one, a fixed text |
| `enqueueJob`, `jobEvent`, `cancelJob` | queueing (20.2) |
| `dispatchOnce`, `DispatchOptions`, `DispatchCounts`, `DISPATCH_MAX_TRIES`, `LIVE_BUILD_SECONDS` | one dispatch pass |
| `runJob`, `RunJobOptions`, `RunOutcome`, `RUN_LIMIT_MS` | one run |
| `consumeDead`, `ConsumeDeadOptions` | final failures |
| `startWorker`, `StartWorkerOptions`, `WorkerHandle`, `stopOnSignal`, `STOP_GRACE_MS`, `BEAT_MS`, `DISPATCH_EVERY_MS` | the worker loop (20.7) |

**Continuations.** A handler that is not finished returns `{ again: { afterSeconds? } }`. The
runner sends the same data with `n + 1` (after `afterSeconds`, when given) and completes the
run; a continuation is not an attempt and records nothing until the last run. The handler
keeps its own cursor in a durable row, so every run fits in 20 seconds.

**Test seams.** `scratchQueue({ databaseId?, expireInSeconds?, retryDelay?, retryLimit? })` of
`@erp/db/testing`: a private pg-boss schema `pgboss_t_<seconds>_<random>` in one tenant
database, with short limits; `drop()` removes it (`tools/db/global-setup.mjs` drops old ones).
`runJobsUntilIdle({ tenantIds, timeLimitMs?, maxPasses? })` of `@erp/jobs/testing` runs the
real dispatcher, runner and dead consumer on scratch queues (one per tenant database, zero
retry delay) for the given tenants only, until nothing is due or ready, and resolves to what
ran (`RanJob`); delayed jobs are not waited for. `resetJobs()` empties the registry,
`closeJobsHarness()` drops the scratch queues. `dispatchOnce` takes `tenantIds` (only their
pointers) and `workerIds` (count only these heartbeats; `[]` counts none). `liveWorker` and
`liveBuilds` take `now` and `ids`, `beat` takes `at`, `claimSchedules` takes `now`:
`jobs.workers` and `jobs.schedules` are shared by parallel test files. `startWorker` takes
`schema` (a scratch queue; `ensureQueues` is then skipped), `databaseIds` (the databases to
open; a scratch schema exists in one), `tenantIds` (dispatch only these, counting only its own
heartbeat), `superviseIntervalSeconds` and `stopGraceMs`.

### 20.7 Workers: start and stop

`startWorker({ role, kind, queues, dispatch, build?, ...seams })` asserts the dispatch URL,
then per tenant database: `openQueue` with supervise on, `ensureQueues`, a first heartbeat
(`beat`, kind `worker` or `staff`, its queues and build) before any job, then `queue.work` for
each of its queues with a handler that calls `runJob` (the runner's own settle of that job is
handed to pg-boss: a failure becomes a thrown `JobFailure`, so each run is settled once). A
database that cannot be reached is logged (`worker.error`) and tried again every 5 seconds; it
never ends the process. With `dispatch`, `dispatchOnce` runs every `DISPATCH_EVERY_MS` (1
second; at once again after a full batch). Kind `worker` also runs `consumeDead` every 2
seconds. Heartbeats every `BEAT_MS` (10 seconds). It logs `worker.started` and resolves to a
`WorkerHandle` (`id`, `stop()`).

The entries refuse to start, with one line on stderr and exit code 1, under an unsafe database
role (`assertSafeDbRole`) or without `DISPATCH_TENANT_DATABASE_URL`. `pnpm worker`:
`registerServerJobs()`, then `startWorker({ role: 'client', kind: 'worker', queues:
['interactive', 'automation', 'bulk', 'pdf', 'webhooks'], dispatch: true, build: BUILD_ID })`.
`pnpm worker:staff`: `setDbRole('admin')`, `registerStaffJobs()`, then `startWorker({ role:
'admin', kind: 'staff', queues: ['staff'], dispatch: false })`. Both are started as
`node --import tsx <file>`, so a signal reaches the worker and not a wrapper. The heartbeat
build is `BUILD_ID`, or null.

`stopOnSignal(handle)`: on `SIGTERM` or `SIGINT`, `stop()` then exit 0. An unhandled rejection
is logged and the process goes on; an uncaught exception is logged and ends it with exit code 1.
Both lines are `worker.error {"step":"unhandled"|"uncaught","code","message"}`: such an error may
be a job's (a promise its handler did not wait for, a timer it left behind), so the message goes
through `scrubMessage` and the code is kept only when it looks like one, as for a failed run.
`stop()` logs
`worker.stopping`, takes no new job, lets the dispatch and dead passes under way end, then
closes each queue with `STOP_GRACE_MS` (25 seconds) for the running jobs, and logs
`worker.stopped`. A job still running then is failed by pg-boss and retried; a job of a killed
worker returns after its expiry.

### 20.8 Schedules and rebuild

`syncSchedules(queue, { scheduleNames?, tenantIds? })` writes the registered schedules (the job
by name, `QueueSchedule`) into the queue's `jobs.schedules`. `runSchedules(queue, { tenantIds?,
scheduleNames? })` claims, with `queue.claimSchedules`, only names registered in this process
(or the subset `scheduleNames`) and sends one job `{ v: 1, job, tenantId, ref: null, n: 0 }` per
active tenant (`sweep_tenants` in pages) whose `tenant_runtime(…).databaseId` is the queue's
database; the exclusive key keeps a second job away while an earlier run for that tenant still
waits or runs. It resolves to `{ claimed, sent, waiting }`. With `tenantIds` and no
`scheduleNames` it syncs and claims nothing. A client `startWorker` with `dispatch` syncs at
start and runs `runSchedules` every `SCHEDULE_EVERY_MS` (10 seconds) per database; a client
`drainOnce` with `dispatch` syncs and runs them before its dispatch pass. Staff workers and the
admin drain claim none. Both take `scheduleNames` and pass `tenantIds` on. A schedule that fails
in the drain is logged (`drain.error`, step `schedules`) and the pass still dispatches and runs.

`rebuildPointers({ tenantId?, tenantIds?, role? })` (`pnpm jobs:rebuild [--target <name>]
[--tenant <id>] [--staff]`): per tenant (default every active one), when an outbox row with
`processed_at is null and attempts < 10` exists that the role may point at (client: not
`job.staff.*`; admin: only those), one `commitChange` (action `jobs.rebuild`, object `jobs` /
tenant id, request id `jobs:rebuild`, event `jobs.rebuilt`) writes a pointer per such row with
`run_at` the later of `available_at` and now. It resolves to `{ tenants, pointers }`; the
command prints a line per tenant and the totals and exits 1 on an invalid tenant id. The command
runs with `TENANT_TX_LIMIT_MS=0` unless that is set, so a long backlog fits in one change.

### 20.9 Drain mode and the two cron routes

Until a container host runs `pnpm worker` and `pnpm worker:staff`, the every-minute cron routes
stand in for them ("drain mode", `drainOnce` in `packages/jobs/src/drain.ts`). The client route
`/api/internal/cron` (`packages/server/src/routes/cron.ts`) and the admin route (section 13) call
it when `dispatchConfigured()` is true (`DISPATCH_TENANT_DATABASE_URL` is set) and no heartbeat of
the kind they replace is younger than `DRAIN_LIVE_SECONDS` (30): kind `worker` for the client,
kind `staff` for the admin. With a live worker the drain does nothing and logs nothing.

| | Client route | Admin route |
| --- | --- | --- |
| Role, queues | `erp_client`; `interactive`, `automation`, `bulk`, `pdf`; `webhooks` in a pass of its own after the sweep ("Outgoing webhooks (track T09E)") | `erp_admin`; `staff` |
| Dispatch pass and schedules | yes (syncs and claims its schedules first) | no |
| Budget | `min(12000, the call's budget)` (`DRAIN_BUDGET_MS`), then the sweep gets the rest | 12000 |
| Opened by | `CRON_SECRET` | `CRON_SECRET` only, no session |

A pass opens one queue per tenant database, beats as kind `drain` (one id per process, so a call
every minute adds no row per minute), runs one supervise pass (pg-boss returns expired jobs only
there), dispatches once when asked, then fetches and runs one job at a time with `runJob` while at
least `DRAIN_MIN_START_MS` (3 seconds) of the budget are left, takes the final failures of `dead`
(client only) and closes the queue. It never uses pg-boss's `work` loop: `fetch` and the exclusive
keys decide which pass runs a job, so two overlapping passes never run one job twice. A pass that
ran writes the log line `drain.run {"kind","databaseId",…}`: it also means that no worker was
alive. A database that fails is logged as `drain.error` (the text of the error withheld) and the
next one is tried; only configuration errors throw. The route answers a `drain` summary (`ran`,
`jobs`, `failed`); a drain that throws is logged and the sweep still runs. Without a worker a job
therefore starts within about a minute, not within a second or two. The tests are
`packages/jobs/test/drain.test.ts`, `packages/server/test/background/cron-drain.test.ts`,
`packages/server/test/background/cron-drain-default.test.ts` and
`packages/server-admin/test/cron/cron.test.ts`; the existing sweep tests pass `drain: false`.

### 20.10 Schedules, rebuild and the transaction limits

Schedules and the rebuild are in 20.8. `pnpm jobs:rebuild` must run once after the first
deployment that holds the job workers, for events written before it (`docs/RUNBOOK.md`, "Rebuild
the job queue").

**Transaction limits** (`inTenantTransaction`, `packages/db/src/tenant-db.ts`). A tenant
transaction of an app role has a deadline: 5 seconds in an API process, 30 seconds in a worker
(the two worker entries call `setTransactionLimitMs(30000)`), none for the migrator.
`TENANT_TX_LIMIT_MS` overrides it (read at call time; `0` switches it off, as the rebuild command
does for its own process; a value that is not a whole number, or above 2,147,481,647, is ignored).
`.env.test` and `.env.test.split` set it to 10000 for the test processes. When the deadline
passes, the running statements are cancelled, later statements reject with
`TransactionTimeoutError` (`code` `TRANSACTION_TIMEOUT`, in `packages/db/src/contract.ts`) and the
transaction rolls back; the pooled connection goes back without a tenant. The database gets two
backstops in the statement that sets the tenant: `statement_timeout` is the smaller of
`TENANT_STATEMENT_TIMEOUT_MS` (default 10 s) and the limit, and
`idle_in_transaction_session_timeout` is the limit plus 2 seconds. Two log lines follow
`{"tenantId","role","mode","ms","limitMs"}`: `tx.slow` for a transaction that held its
connection for more than half the limit (also one that rolled back with its own error), and
`tx.timeout` for one ended by its deadline. No existing request flow needed to move to a job: none
logged either line in the suites, the rehearsal or K3. A flow that does not fit moves into a
`bulk` job; it is never exempted. Test: `packages/db/test/tx-limit.test.ts`.

### 20.11 The invitation email

The job `auth.invitation.email` (`packages/server/src/jobs/invitation-email.ts`; queue
`interactive`, feature `core`) takes the topic `invitation.create`. The request that creates an
invitation no longer sends the email; it writes the event. The job reads the invitation when it
runs and mails it only while it is pending, not expired and of this tenant, with the text the
request used (the inviter's name, else email; the workspace name when the inviter is gone). The
link is built on the hostname stored with the organization when provisioning created it, and only
when that is a bare hostname that `resolveTenant` answers with this tenant in status `active`;
otherwise the job fails with the code `no_host` (no address or host in the failure) and staff see
it under Operations. The send passes `idempotencyKey` to the mail adapter (a Resend header; one
fake-inbox file per key) and the tenant id, so it counts as the tenant's `emails_sent` once. The
sign-in code email stays in the request. Tests: `packages/server/test/background/invitation-email.test.ts`,
`packages/server/test/isolation/jobs.test.ts` (its case `tenant job auth.invitation.email: …`).

### 20.12 Staff procedures, permissions and the Operations page

| Procedure | Permission | What it does |
| --- | --- | --- |
| `jobs.overview` | `jobs.read` (owner, support) | workers with their last heartbeat (seen in 24 hours), the seven queues (waiting, running, age of the oldest ready job), waiting pointers of `jobs.due`, open failures; added up over every tenant database |
| `jobs.failures` | `jobs.read` | rows of `jobs.failures`, newest first, filter `state` (`open`, `retried`, `discarded`) and `tenantId`, `limit` 1 to 100, a cursor that holds one position per database |
| `jobs.retry` | `jobs.manage` (owner) | an `open` failure with an event: the outbox row's `attempts` back to 0, a pointer for that job, the failure `retried`, one staff audit row (target `job_failure:<id>`) and one tenant audit row `job.retry`; 409 `not_open` for a second try, `CONFLICT` `event_gone` when the event row is gone |
| `jobs.discard` | `jobs.manage` | gives the failed job up: its event counts as done for this job (`markEventDone`), the failure `discarded`, one staff audit row |

The tenant and the outbox id come from the failure row, never from the input. The handlers are in
`packages/server-admin/src/procedures/jobs.ts`; the permissions are in
`packages/api-contract-admin/src/roles.ts`. The staff matrix is not part of K2 (K2 is the tenant
record matrix of `packages/permissions/test/contract/matrix.test.ts`, which knows no staff
procedure); the twelve rows (owner, support, no session for each procedure) are in
`packages/server-admin/test/jobs.test.ts`.

The page `/operations` (`apps/admin/src/routes/operations/`, one route in
`apps/admin/src/router.tsx`, a sidebar entry; text `admin.operations.*` in the catalog) shows the
workers (a warning when none was seen), the seven queues, the waiting pointers and the failures with
a state filter. Retry and Discard are shown only to a member who holds `jobs.manage`; each answers
with a short status message (a small local component, not `sonner`). Tests:
`e2e/admin/operations.spec.ts`, the `operations` screen of `e2e/a11y/admin.spec.ts`,
`apps/admin/src/routes/operations/page.test.tsx`.

### 20.13 Measurements

| Reading | What it measures | Where |
| --- | --- | --- |
| K1 | adds the job rule: every job of `registerServerJobs()` and `registerStaffJobs()` needs a case titled `tenant job <name>: …` that ran (status passed or failed; a skipped or todo case does not count); `pnpm kpi:k1:selftest` proves that a job without a case turns the reading red. The detail line says `tenant jobs covered <n> of <n>`. Jobs other than `auth.invitation.email` get their case from an entry in `packages/server/test/isolation-jobs/` (its `README.md`) | `packages/server/test/isolation/jobs.test.ts` |
| K4 | `pnpm rehearse:upgrade` runs a worker for build A and one for build B beside the load and counts, over the outbox rows created since the load started, jobs lost and run twice; the target is "0 failed of at least 5,000 requests; 0 jobs lost or run twice" | `tools/rehearse/upgrade.mjs`, `tools/rehearse/worker.ts` |
| KJ1 | 2,000 events of 20 tenants with two probe jobs each, the working worker killed five times with `SIGKILL` after it wrote effects: events lost and database effects done twice, target 0 and 0 | `tools/kpi/jobs.mjs`, `tools/kpi/jobs-worker.ts`, database `erp_jobs_kpi` |
| KJ2 | p95 seconds from commit to handler start over 500 events 100 ms apart with one worker, target at most 3 | the same |
| KJ3 | p95 seconds an `automation` job of one tenant waits while another tenant has 2,000 queued, target at most 5 | the same |

The probe jobs write their bookkeeping events a day ahead so that they add no dispatch work to the
queue being measured, and `KJ_PROBE=unsafe` shows the reading go red (section 17). The readings
after the merge of main into the track are in `autobuild/kpi.json` and `docs/BUILD_REPORT.md`
("Final build, track T02A"); all of K1, K2, K4 and KJ1 to KJ3 pass.

### 20.14 Known limits

Each is a line of `docs/DECISIONS.md` under "Final build, track T02A".

- **Two builds alive.** While more than one build is alive, events reach the jobs of every live
  build once each but are processed only once one build is left: up to 60 seconds after the old
  worker stopped (it leaves the live builds on `SIGTERM`), or 90 plus 60 seconds after it died
  without stopping. Meanwhile their pointers come back every 60 seconds and each pass sends them
  again (a job done already ends at once). A job sent to queue `interactive` by one build can be
  fetched by the other, which fails it with `unknown_job` until a retry reaches a build that knows
  it. An event that an older build sent alone shortly before the new build's first heartbeat is
  pointed at again only when its worker's clock and the database's differ by less than 10 seconds
  (`SINCE_SLACK_MS`); otherwise `rebuildPointers` finds it (T08ES16b).
- **`@settle` waiting.** When a tenant's `@settle` job is already waiting, a new batch of pointers
  stays for 60 seconds instead of being deleted, so no event is lost unsettled.
- **Unknown job names.** A `job.<name>` that no running build knows stays for 10 claims, then a
  failure `unknown_job` on queue `interactive`; its outbox row keeps its attempts because the
  dispatcher reads no tenant table.
- **Fairness, not exact limits.** "Per tenant at once" is a group limit of pg-boss.
- **A cut-off job runs again** after the 30-second expiry (a crash or `SIGKILL`); only effects in
  the tenant database made through `ctx.commit` happen once. An effect elsewhere (an email) needs
  `ctx.idempotencyKey`.
- **No error text is kept.** `jobs.failures`, the queue's job row and the worker's and drain's log
  lines hold the error's code only (`error message withheld`).
- **Drain mode is slower.** A job starts within about a minute, one job at a time, in 12 seconds
  per call.
- **Pointer numbers.** An app role that inserts a pointer can name its `seq`, so injected SQL could
  use up coming numbers once (`docs/DECISIONS.md`, T02AS02 review); a pointer stays a hint.
- **K1's other rules.** For tables and procedures a skipped case still counts; only the job rule
  checks that the case ran.
- **Not measured on a host.** KJ1 to KJ3 and K4 ran with real worker processes on one machine,
  not at a container host; no container host exists yet (`docs/HUMAN_TODO.md`, item 2.10).
- `claimDue` (`packages/db/src/queue.ts`) locks the pointer rows `for no key update skip locked` instead of `for update`, so a test or tool holding a share lock on a pointer row does not stop another claim; claimed rows and results are unchanged. A worker given `tenantIds` (`packages/jobs/src/worker.ts`) no longer runs the start-up cleanup of the shared `jobs.failures`, so a scoped test worker cannot delete rows other files planted (track TFX2).

### 20.15 Repeat-safe saves and the daily command sweep (track T03, step T03S05)

`records.create`, `records.update` and `records.remove` take an optional `commandId`
(records.md §6.14). The store's `withCommand` (`packages/records/src/store/commands.ts`) claims it
first in `authorize` with `claimCommand` of `@erp/db` (`packages/db/src/command-log.ts`, an
`insert ... on conflict do nothing` into `tenant.command_log`) and stores `{ typeId, id, version }`
with `completeCommand` at the end of `apply`; a replay throws an internal error that rolls the
transaction back and is answered by `get` (create, update) or with the id (remove). The job
`records.commands.sweep` (`packages/server/src/jobs/record-jobs.ts`, `registerRecordJobs()`;
queue `bulk`, feature `core`) runs from the schedule of the same name every 86,400 seconds and
calls `sweepCommands(ctx.db, 14, ctx.commit)`: rows older than 14 days, 5,000 per `Change`
(`command_log.sweep`, event `command_log.swept`). Tests: `packages/db/test/command-log.test.ts`,
`packages/records/test/commands/`, `packages/server/test/record-jobs/`,
`packages/server/test/procedures/records-commands.test.ts`, and the case
`tenant job records.commands.sweep: …` from `packages/server/test/isolation-jobs/records.ts`.

### 20.16 After-write helpers and the delete rules by job (track T03, step T03S07)

Every write of the record store ends with one of two helpers of
`packages/records/src/store/after-write.ts`: `afterSave(tx, type, id, raw, changes, version)`
(search index, record index, link rows of the changed fields, history row) and
`afterRemove(tx, type, id, version)` (link rows released, search row and index entries removed,
history row). `create`, `update`, `remove` and the system writes call them and none of the steps
on their own. After a delete, `applyDeleteRules({ db, schema, now?, commit?, requestId? },
{ typeId, recordId, limit })` of `packages/records/src/store/links.ts` handles up to `limit` live
records that point at the deleted record through the link rows, by a field targeting its type:
one `Change` per record with the system actor (no user, no staff) and no policy, `clear` (the
field loses the id; an empty list becomes no value, audit `record.update`, event
`record.updated`), `cascade` (soft delete with the version rise of `remove`, audit
`record.delete`, event `record.deleted`; a record protected by a live `block` field is cleared
instead), or a stale link row pruned (audit `records.link.prune`, event `records.link.pruned`);
the history row's `cause` is `{ kind: 'link', typeId, recordId }`. Each write locks the row and
plans again; a changed plan rolls it back and the record is planned anew. Only a record of the
tenant whose row is deleted has rules applied. The job `records.links.apply`
(`packages/server/src/jobs/record-jobs.ts`; queue `bulk`, feature `core`) takes `record.deleted`,
loads the published schema (`defaultSchemaOf`), ends at once when no link field targets the type,
and otherwise works in pages of 200 for about 15 seconds before it continues with
`{ again: { afterSeconds: 0 } }` (a page is started only when one as long as the longest page of
the run still ends within the 15 seconds, so slow pages end the run early instead of running into
the runner's limit of 20 seconds); its writes go through `commitChange(ctx.db, …)` because
`ctx.commit` would record the event done before the continuation runs (`docs/DECISIONS.md`,
T03S07). A cascaded delete emits `record.deleted`, which starts the job for that record; a deleted
record is never touched again, so a cycle of `cascade` fields ends. Tests:
`packages/records/test/links/delete-rules.test.ts`,
`packages/records/test/history/system-writes.test.ts`,
`packages/server/test/record-jobs/links-apply.test.ts`, and the case
`tenant job records.links.apply: …` from `packages/server/test/isolation-jobs/records.ts`.

The job `records.fields.reconcile` (`packages/server/src/jobs/record-jobs.ts`; queue `bulk`, feature
`core`) takes `config.published` (publish, rollback and upgrade), loads the published schema
(`defaultSchemaOf`) and calls `reconcileFieldSettings`; the `jobEvent` of `records.unique.build` for
each field it starts or stops is added to the events of the same `ctx.commit` change, so the state
row and the queued build are one transaction, and a second run finds no difference and queues
nothing. Tests: `packages/server/test/record-jobs/fields-reconcile.test.ts`,
`packages/server/test/procedures/records-unique.test.ts`.

Automatic numbers (T03S10, design D11; `packages/records/src/store/numbering.ts`): `create` drops a
value sent for a `text` field with `autoNumber` and `apply` takes the next value of its counter row
(`tenant.record_counters`, one row per tenant and field, locked until the transaction ends) and
stores prefix plus the number padded to `digits` (default 5); `update` drops a sent value too.
`reconcileFieldSettings` returns `{ job: 'records.number.fill', fieldId }` for every numbered field
on every publish, and then always commits its change so the job `records.fields.reconcile` can queue
the fills in its events (a create between the publish and the reconcile does not hide the old
records). The job `records.number.fill { fieldId }` (queue `bulk`, feature `core`) calls
`fillNumbers` in pages of 200: records without a value, oldest first, one system write each (audit
row, event `record.updated`, history row `cause.kind = 'number'`, the after-write steps of
`update`), `again` when its 15 second slice ends. A numbered field is never required of the
caller: `create` neither reports it missing nor refuses a caller whose policy locks or hides it
(the rule of permissions.md §4.2 is for fields the caller has to give), and the dry run of
`records.importCsv` (`dryCheck`) validates a row the same way. Tests:
`packages/records/test/numbering/`, `packages/server/test/record-jobs/number-fill.test.ts`,
`packages/server/test/csv/csv-dry-numbered.test.ts`.

`records.uniqueStatus` and `records.uniqueRecheck` judge a field by the published configuration,
which they load themselves (`packages/server/src/procedures/records-unique.ts`), with its version.
A state row for a field only a draft marks
would be found by the reconcile of the later publish as known, so no build would ever start. For
the same reason the recheck takes the row of `tenant.config_state` `for share` in its change and
compares the published version with the one it read the schema from; a publish that landed in
between makes it read again (three times at most). Test from a real publish to a refused save:
`packages/server/test/record-jobs/publish-unique.test.ts`.

### 20.17 The scan job and the daily file sweep (track T03, step T03S16)

`packages/server/src/jobs/file-jobs.ts`, `registerFileJobs()` in `registerServerJobs()`, feature
`core`. `files.scan { fileId }` (queue `interactive`, queued by `files.uploadComplete` and by the
sweep) reads the row in one read; a file that is not a `scanning` attachment of the run's tenant
ends the run. `scanFile` is asked outside any transaction. `clean` or `infected`: one `ctx.commit`
(`file.scan`, event `files.scanned { fileId, status }`) sets status, `scanned_at`, `scan_detail`;
the update asks for `status = 'scanning'`, so a verdict already written rolls the change back and
the run ends. `pending`: nothing is written and the run ends with `again`, after 5, 15, 60, then
300 seconds counted from the event's `createdAt` (`scanDelaySeconds`); a file `scanning` 24 hours
after `created_at` becomes `failed` the same way. For `infected` and `failed` the status is
written first (it already blocks claims and links), then the object is removed, then a second
change (`file.bytes.remove`, event `files.swept`) sets `deleted_at`.
`files.sweep` (queue `bulk`, schedule every 86,400 seconds) runs its rules in order, in pages of
200, each page one `commitChange(ctx.db, …)` behind a `ctx.signal` check, with `again` after a
slice of 15 seconds: `expired` (`uploading` over 24 hours to `failed`), `scan_timed_out`
(`scanning` over 24 hours to `failed`, event `files.scanned`), `bytes_left` (`infected` or
`failed`, older than an hour, `deleted_at` null: bytes removed, then `deleted_at`), `unattached`
(no record within 24 hours) and `detached` (`detached_at` over 30 days ago): `deleted_at` first,
then the bytes; `scan_lost` (`scanning` over an hour, not asked again within the hour: a new
`files.scan`, and `scanned_at` set as the time it was asked again). Every rule asks for
`kind = 'attachment'`, so logos are never touched; `unattached` and `detached` take only
`scanning` and `clean` files (`infected` and `failed` ones are `bytes_left`'s). An object the store
fails to remove does not stop the sweep: its file keeps `deleted_at` null where the order allows,
the later pages and rules still run, and the run then fails with the store's error. Tests: `packages/server/test/files/scan-job.test.ts`,
`sweep-job.test.ts`, and the cases `tenant job files.scan: …` and `tenant job files.sweep: …` from
`packages/server/test/isolation-jobs/files.ts`.

## 24. Records, second pass (track T03)

Track T03 gives every record a history, merges concurrent saves, makes a save sent twice count
once, keeps the links between records, lets a builder choose what a delete does to a link, marks
fields unique, numbers records automatically and attaches scanned files to records. Design:
`docs/design/part-03.md`; requirements Q3.1 to Q3.33 (`autobuild/SPEC.md`). This section says what
is built, where the build differs from the design is said in place. Sections 20.15 to 20.17 hold
the step-by-step detail of the command log, the delete rules, the fill jobs and the file jobs.

Under the owner's rule of 9 December 2026 (builder rule 16) the track built no screen and no
block. Everything below is data, logic, API procedures and background work, proven by API-level
and unit tests. The screens that were left out (the per-field conflict choice, the widgets of the
two new field types, the blocks `recordHistory`, `recordRelated` and `fileAttachments`, the schema
editor controls, four browser specs) are listed in `autobuild/UI_DEFERRED.md`; they are built later
from the owner's mockups, and the procedures they call are the ones named below.

### 24.1 The seven tables and who writes them

Migrations `0300_record_versions.sql` to `0305_file_objects.sql` (`packages/db/migrations/tenant/`;
`0302` makes two tables). Every primary key starts with `tenant_id`, every table is protected with
`tenant_fn.protect`, none has a foreign key, none of `tenant.records`, `tenant.rt_*` or
`tenant.files` is changed. Each table has a row factory in `packages/db/test/tenant-rows.ts` and its
grants in `packages/db/test/client-role.extras.json`.

| Table | Holds | Written by |
| --- | --- | --- |
| `tenant.record_versions` | one row per create, update or delete: version, action, `changes` in the form of records.md §6.12, `base_version`, `cause`, actor, `command_id`. The app roles may only `select` and `insert` | the record store (`writeVersion` of `store/after-write.ts`) in the write's own transaction; the online step `0300` once, as migrator, from `tenant.audit_log` |
| `tenant.record_links` | one row per pointed-at id of every `reference` and `multiReference` value | the record store (`syncLinks`, `removeLinks` of `store/links.ts`) in the save's transaction; the delete-rule job; the online step `0301`. No read returns these rows |
| `tenant.record_unique_fields` | per unique field the state `building`, `active` or `failed`, the number of duplicates, up to 20 sample ids, the build cursor | `reconcileFieldSettings` (a publish), the job `records.unique.build`, `records.uniqueRecheck` |
| `tenant.record_unique_keys` | one row per held value: the SHA-256 of the value's canonical form, never the value; its primary key `(tenant_id, field_id, value_hash)` is what makes a value unique | the record store on every save (`store/unique.ts`), the build job |
| `tenant.record_counters` | `next_value` per tenant and automatic-number field | the record store on `create` (`store/numbering.ts`) |
| `tenant.command_log` | commands already carried out, with identifiers only as result | `claimCommand`, `completeCommand`, `sweepCommands` of `@erp/db` (`packages/db/src/command-log.ts`); `commitChange` is unchanged |
| `tenant.file_objects` | one row per stored file: `kind` (`attachment` or `logo`), name, type, size, SHA-256, `status`, scan detail, the claiming type, record and field, `attached_at`, `detached_at`, `deleted_at`. The app roles cannot `delete` | the file procedures (the upload columns), the record store (the record columns: `claimFiles`, `detachFiles`), the jobs `files.scan` and `files.sweep`, `storeFile` (logos), `pnpm files:move-logos` |

`writeVersion` lives in `store/history.ts`; `store/after-write.ts` calls it.

### 24.2 History

Every `create`, `update` and `remove` writes one `record_versions` row in its own `commitChange`;
so does every system write (delete rules, number fill). A system write has neither user nor staff
id and carries `cause` `{ kind: 'link' | 'number', typeId?, recordId? }`. The audit row and the
event stay as they were. `store.history(typeId, id, { cursor?, limit? })` and the procedure
`records.history` (feature `records.history`) read the rows newest first, 25 by default and at most
100, through today's rules: the record must be one `get` finds for the caller now (otherwise
`NotFoundError`, `NOT_FOUND`), each entry keeps only the fields the caller may see now that still
exist in the type, an update entry with nothing visible left is absent (and does not count against
`limit`), and the staff id never leaves the database, only `staff: true`. Version numbers of the
entries keep their gaps. Code: `packages/records/src/store/history.ts`. Tests:
`packages/records/test/history/`, `packages/server/test/procedures/records-history.test.ts`.

### 24.3 Merging concurrent saves (design D5)

An `update` whose `expectedVersion` is older than the stored version succeeds when none of the
fields it changes was changed by the versions in between, judged from their history rows
(`mergePlan`, `changedSince` in `store/merge.ts`). The result holds both people's changes and the
version rises by 1 (the history row's `base_version` is the version the person saw). When a field
clashes the save is refused with `ConflictError` carrying `current` and `fields` (the ids of the
clashing fields; the API reply has `fields` only then). The fallback is the refusal of before, a
`ConflictError` without `fields`: when the history rows of the versions in between are not all
there (a record older than the online step `0300`, or a gap), when more than `MERGE_MAX_VERSIONS`
(50) versions lie in between, when `expectedVersion` is ahead of the stored version, and for every
stale `remove`. The permission rules of the stored row and of the new row run on the merged row. The
frozen tests `store-write.test.ts` and `enforce-write.test.ts` pass unedited. Tests:
`packages/records/test/merge/` (28 tests, among them 200 generated pairs: no accepted change is
lost), `packages/server/test/procedures/records-merge.test.ts`.

`changedSince` lives in `store/history.ts`; `mergePlan` is the one in `store/merge.ts`.

### 24.4 Repeat-safe saves

`records.create`, `records.update` and `records.remove` take an optional `commandId` (a lower-case
UUID, otherwise a validation error before anything else). The store's `withCommand`
(`store/commands.ts`) calls `claimCommand` first (an `insert ... on conflict do nothing` into
`tenant.command_log`), and `completeCommand` stores `{ typeId, id, version }` at the end of the
write. The same id again from the same user for the same action and object writes nothing and
returns the record as the caller may read it now (the id for `remove`); an id used by another user,
action or object is a `ValidationError`, path `commandId`, code `key_reused`; a refused write rolls
the claim back with itself; two equal requests at the same moment give one write. `sweepCommands`
deletes rows older than 14 days, 5,000 per change, from the job `records.commands.sweep` (20.15).
Tests: `packages/db/test/command-log.test.ts`, `packages/records/test/commands/` (each write sent
three times gives one version step).

### 24.5 Links and the delete rules

`syncLinks` keeps `record_links` equal to the value of every `reference` and `multiReference` field
in the save's transaction (it removes the rows of ids that left and inserts the ids of the value
with `on conflict do nothing`); `removeLinks` releases them on delete. The target of a reference is
still not checked when it is set (D9), and a reference saved at the very moment its target is
deleted is not seen by that delete.

The delete rule is the field option `onDelete`: `clear` (the default; option unset), `block` or
`cascade`. With `block`, `remove` of a record that a live record points at through that field is
refused with `ReferencedError` (API `CONFLICT`, `reason: 'referenced'`) after the version check; a
record's own links never block it. Otherwise the delete succeeds and the job `records.links.apply`
(started by the event `record.deleted`) works through the pointing records in pages of 200, one
`commitChange` per record, with `applyDeleteRules` (`store/links.ts`): `clear` removes the id from
the field, `cascade` deletes the pointing record (which emits its own `record.deleted`, so a cycle
ends), and a record that `cascade` would delete but a `block` field protects is cleared instead.
These writes need no permission of the person who deleted the target, and each has a history row
with `cause` `{ kind: 'link', typeId, recordId }`, an audit row and an event. Running the job twice
changes nothing more. Tests: `packages/records/test/links/`, `packages/server/test/record-jobs/`,
`packages/server/test/procedures/records-referenced.test.ts`.

### 24.6 Unique fields

A field is enforced only when the published configuration marks it `unique` and
`tenant.record_unique_fields` has a state row: `building` after the publish, `active` when the job
`records.unique.build` (pages of 500) found no duplicate among the existing records, `failed` with
the number of duplicates and up to 20 of their record ids when it did. The job `records.fields.reconcile`
(event `config.published`: publish, rollback and upgrade) calls `reconcileFieldSettings`, which
makes the state rows, queues the builds in the same commit and, when `unique` was removed, ends
enforcement and deletes the keys (`failed` also deletes its keys over later calls of the job).
While `building` and `active` a save whose value another live record holds is refused with
`ValidationError`, path the field id, code `not_unique`; the error names no record and no value.
Text, e-mail, phone and URL compare without case; an empty value is never a duplicate; deleting a
record frees its values; 50 parallel creates of one value give one record (the primary key of
`record_unique_keys` is the judge, a shared advisory lock on the type orders saves and the first
build page, and the field's own lock keeps key deletion and key building apart). `unique` is valid
only on `text`, `number`, `date`, `email`, `phone`, `url` and `reference`, and not together with
`autoNumber`. `records.uniqueStatus` (`typeId`) answers per unique field `none`, `building`,
`active` or `failed` with `duplicates` and a `sample` cut to the ids the caller may read;
`records.uniqueRecheck` (`fieldId`) puts the field back to `building` and queues the build. Both
need feature `builder` and grant `customize` and judge by the published configuration, never by an
open draft. Code: `store/unique.ts`, `packages/server/src/procedures/records-unique.ts`. Tests:
`packages/records/test/unique/`, `packages/server/test/procedures/records-unique.test.ts`,
`packages/server/test/record-jobs/`.

### 24.7 Automatic numbers

A `text` field with `autoNumber: { prefix?, digits? }` (prefix at most 20 characters of
`A-Za-z0-9 _./-`, digits 1 to 12, default 5) gets `prefix` plus the next number padded to `digits`
on `create`; a value sent for it is dropped on create and on update, and the field is never
required of the caller. The counter row of `record_counters` is locked until the transaction ends,
so 50 parallel creates give 50 different numbers; gap-free numbering is not promised. After a
publish the job `records.number.fill { fieldId }` (queued by the reconcile job) numbers the
existing records without a value, oldest first, one system write each (history `cause` kind
`number`). Code: `store/numbering.ts`. Tests: `packages/records/test/numbering/`,
`packages/server/test/record-jobs/number-fill.test.ts`.

### 24.7a Number patterns (track T07D, step T07DS11)

`autoNumber` may also have `pattern` (literal `A-Za-z0-9 /_.-` and the tokens `{YYYY}`, `{YY}`,
`{MM}`, `{seq}` or `{seq:1..12}`, exactly one `seq`, at most 60 characters; `parsePattern` in the
browser-safe `packages/records/src/model/pattern.ts`), `dateFieldId` (a `date` field of the type)
and `perFieldId` (a `choice` or `reference` field of the type); never `pattern` with `prefix` or
`digits`. `schemaIssues` reports those cases as `invalid_setting` at
`types.<t>.fields.<f>.autoNumber`. `nextPatternNumber(tx, field, { typeId, values, createdAt? })`
(`store/numbering.ts`) takes the number inside the save: the date is the `dateFieldId` value or the
creation day in UTC, the scope `<period>|<per>` (period `YYYY-MM` with `{MM}`, `YYYY` with `{YYYY}`
or `{YY}`, else empty; per the option id or record id, else empty), the counter the same upsert as
T03's on `tenant.record_counter_scopes` (migration `0742`, primary key `(tenant_id, field_id,
scope)`), locked until the save ends, so a refused or rolled-back save takes no number and two
saves never share one. `assignNumbers` and the fill use it for a field with a pattern; a field
without one keeps `record_counters`. Tests: `packages/records/test/store/numbers.test.ts`,
`packages/db/test/formula-tables.test.ts`.

### 24.8 The field types and options

`FIELD_TYPES` (`packages/records/src/contract.ts`) has two more types, `multiReference` (an array of
record ids of the field's `targetTypeId`, at most 100) and `attachment` (an array of file ids, at
most 20): kind `jsonb`, class `multiChoice`, operators `hasAny` and `hasAll`, not sortable,
groupable or totalable; values are lower-case, without duplicates, in the given order, and an empty
array is no value. `hasAny` and `hasAll` accept a left field of either type in the browser's
evaluation and in SQL. `FieldDef` has three more options, `unique`, `onDelete` and `autoNumber`,
written in the `field` body of the configuration format (no new format version) and in
`toSchemaView`; `schemaIssues` reports `invalid_setting` for a misplaced option (unique on another
type, `unique` with `autoNumber`, `autoNumber` on a non-text field or with a bad prefix or digits,
`onDelete` on a type that is not a reference). `sampleSchema()` keeps its fourteen fields; the
gallery has one field of each new type. CSV (`packages/server/src/procedures/csv.ts`): a
`multiReference` cell is its ids joined by `;`, checked id by id on import and read back the same,
an `attachment` cell exports the names of the record's files joined by `;`, and an `autoNumber`
column is ignored on import.

### 24.9 Files

**Adapters** (`packages/server/src/adapters/`). `objectStore()` (`object-store.ts`) is the only
code that touches file bytes. Callers pass a tenant id and a file id, never a key; the key is
`t/<tenant id>/<file id>` and both ids must be lower-case UUIDs. With `FILES_S3_BUCKET` set it is
Amazon S3 (presigned `PUT` links that sign the exact length, type, `x-amz-checksum-sha256` and
`If-None-Match: *`, so a link cannot replace scanned bytes; presigned `GET` links that set the
answer's type, disposition and `Cache-Control: private, no-store`). Without a bucket and outside
production it is the local stand-in: a folder (`FILES_DIR`) with HMAC-signed routes
`PUT /api/files/local/upload/:token` and `GET /api/files/local/download/:token`
(`routes/files-local.ts`, which send `X-Content-Type-Options: nosniff`). In production
(`NODE_ENV` or `APP_ENV` is `production`) without a bucket it is `null`: the routes are not
mounted and `files.uploadStart` answers `CONFLICT`, `reason: 'files_not_configured'`. `scanFile`
(`scan.ts`): the stand-in calls a file infected exactly when it holds the EICAR test string; with
`FILES_SCAN=guardduty` the verdict is the object's `GuardDutyMalwareScanStatus` tag
(`NO_THREATS_FOUND` clean, `THREATS_FOUND` infected, no tag or any other value pending, never
clean). A presigned S3 link cannot carry `X-Content-Type-Options`, so every type that is not shown
inline is a forced download of `application/octet-stream` until a CDN is in front (decision of
T03S14).

**Upload, scan, download.** `files.uploadStart` (name, size 1 byte to 25 MB, type, SHA-256) checks
that the extension and the type belong to one allowed type (PDF, PNG, JPEG, GIF, WebP, plain text,
CSV, DOCX, XLSX, PPTX, ODT, ODS, ZIP), allows at most 50 unfinished uploads per user, writes a row in
status `uploading` and answers a link that lasts 10 minutes and takes exactly these bytes. The
browser sends the bytes to the store. `files.uploadComplete` (the uploader's unfinished upload
only) reads the stored size and first 4,096 bytes (`packages/server/src/files/detect.ts`) outside
any transaction; wrong bytes make the file `failed`, remove the object and answer `VALIDATION`
`file_content`; otherwise the file is `scanning` and `files.scan` is queued in the same transaction.
`files.pending` lists the caller's own unattached files (up to 20 ids). The job sets `clean` or
`infected` (event `files.scanned`) and removes the bytes of an infected file at once. Statuses:
`uploading`, `scanning`, `clean`, `infected`, `failed`; only `clean` is ever served. A record save
claims every newly added id of an `attachment` field in its transaction (`claimFiles` in
`packages/records/src/store/attachments.ts`): the file must be an attachment of this tenant,
uploaded by the saving user, held by no record, not deleted, `scanning` or `clean`; anything else is
`ValidationError`, path the field id, code `unknown_file`, whatever the reason. An id that leaves
the value and every file of a deleted record is detached (`detached_at`). Files are read only
through the record: `attachedFiles` and `fileForDownload` in the same file read the record through
the caller's own store and accept an id only when the field is an `attachment` field the caller
sees, the id is in the visible value and the row is claimed for exactly that type, record and field;
the record store's file rows (CSV export) run the same gate, and `files.info` and `files.download`
only sign the link. A type the caller cannot read at all, a record they cannot read and a field
they cannot see answer `NOT_FOUND` for both procedures. `files.download` links last 60 seconds, show
inline only PNG, JPEG, GIF, WebP and PDF when asked and force a download of
`application/octet-stream` otherwise; a file still scanning is `CONFLICT` `file_not_ready`, an
infected, failed or deleted one `file_blocked`. Tests: `packages/server/test/files/` (among them
`seams.test.ts`, which proves the gate seams of T03S21), `packages/records/test/attachments/`,
`packages/permissions/test/matrix/part-03.test.ts`.

**Cleaning up.** The job `files.sweep` runs daily per tenant (24.10): uploads and scans not finished
within 24 hours become `failed`, files not attached within 24 hours and files detached more than 30
days ago lose their bytes (`deleted_at` is set first, then the object; the row stays), and
`infected` or `failed` files older than an hour whose bytes are still there lose them. Rows are
never deleted. Every rule asks for `kind = 'attachment'`, so logos are never touched.

**Logos.** `storeFile` and `readFile` (`adapters/files.ts`) keep their signatures. Where an object
store exists a new file of a kind in `OBJECT_FILE_KINDS` (today `logo`) goes there with a
`file_objects` row (status `clean`, never scanned); otherwise it stays a row of `tenant.files`.
`readFile` looks in `file_objects` first and then in `tenant.files`, so every logo URL
(`GET /api/files/:id`) keeps answering. `pnpm files:move-logos [--target …] [--tenant <id>]`
(`tools/files/move-logos.ts`) copies existing logos to the store, one `commitChange` per file, skips
ids that are already in `file_objects`, deletes nothing, and says so and does nothing when there is
no store.

**Metering, export, deletion.** The daily usage sweep (`packages/server/src/usage-sweep.ts`) writes
the metric `storage_bytes` per tenant: the size of the live `file_objects` rows (`deleted_at` null)
whose status is neither `uploading` nor `failed`. The staff export (`tenants.export`) holds the bytes
of every stored file as `file_objects/<id>` and the count as `objects` in `manifest.json`; a live
row whose object is missing gets no entry. Tenant deletion removes every object of the tenant from
the store before the purge; `deleteTenant` run again succeeds.

**Files kept for a job.** A job that brings in a file for a person keeps it in `tenant.file_objects`
under the kind `intake_file`, a kind of its own: no procedure lists, serves or attaches it, so
nobody can use it before it is judged (design: `docs/design/part-40-settings.md` 4.2; code:
`packages/server/src/kept-files/`). Nothing calls these functions yet. Each names the workspace, the
person and the kind in its changes, and what each promises is:

- `keepBytes(db, actor, { fileId, name, bytes })` stores the bytes under the id the caller gives.
  The type comes from the bytes and must be the one the name's extension stands for, the name is
  cleaned, size and SHA-256 are stored, and it works on a copy of the bytes. It answers `ok` or
  `file_type`, `file_size`, `empty`, `taken`; the same call twice leaves one file, and bytes that
  were judged, or of another file, are never replaced.
- `scanKept(db, actor, fileId)` answers `clean`, `infected`, `failed` or `pending`. It compares size
  and hash of the stored object first and asks the scanner outside a transaction. `infected`, and
  `failed` (stored bytes that differ, or no verdict 24 hours after the row was made), remove the
  bytes and set `deleted_at`; such a file is never usable again.
- `releaseForAttach(tx, fileIds, userId)` runs inside the caller's change and turns that person's
  clean, unattached kept files into kind `attachment` with `created_at = now()`; it answers how
  many. The ordinary save of a record then claims them.
- `takeBack(db, actor, fileIds)` turns released files that no record claimed back into kept files.
- `dropKept(db, actor, fileIds)` marks the rows deleted and then removes the bytes; repeating it is
  harmless, and it never touches a released file.
- `storageLeft(ctx, db, add)` asks `quotaRefusal` for `storage.bytes` with the real sum of
  `file_objects`, unscanned kept files included, not the daily figure. It reserves nothing.
- `fetchLink({ url, hosts, maxBytes, timeoutMs })` fetches from a fixed host through the gate for
  outgoing calls: `https`, port 443, exact host, an optional path prefix compared after parsing, no
  redirect, no user name, no IP number, no private address, limits on bytes and time, status 200
  only. It takes and sends no header of the caller, and the address is in no answer, error, log
  line or audit entry. It answers the bytes or `not_allowed`, `refused`, `too_large`, `timeout`,
  `unreachable`.

The order is row, then bytes, then status. The row comes first, so there are never bytes without a
row that `dropKept` can remove them by; its size and hash are written by the insert only, so every
later write of that id puts the same bytes there. The status moves to `scanning` only after the
bytes are stored, so the scanner is asked about stored bytes, and a status only moves on.

A released file and a person's own upload are both a clean `attachment`. `takeBack` tells them apart
by their times: the release writes `created_at` after the scan (`created_at > scanned_at`), a hand
upload is created before its scan, and the file of a print output has no `scanned_at`. The release
asks `scanned_at < now()`, which keeps that sign true.

`files.sweep` asks for `kind = 'attachment'` and does not clean this kind: the caller removes its
own files with `dropKept`. A released file that no record claims is swept like any unattached
attachment, 24 hours after its release. Tests: `packages/server/test/kept-files/` (one file per
part and `cuts.test.ts`, which stops the five functions that write at every step) and the attack
cases in `packages/server/test/isolation/kept-files.test.ts`, which also pins that no file imports
`fetchLink`, `keepBytes` or `releaseForAttach`.

### 24.10 The jobs

All are defined in `packages/server/src/jobs/` (`registerRecordJobs()`, `registerFileJobs()`, both
from `registerServerJobs()`), feature `core`, and each has a case `tenant job <name>: …` in
`packages/server/test/isolation-jobs/`.

| Job | Queue | Started by | Does |
| --- | --- | --- | --- |
| `records.links.apply` | `bulk` | event `record.deleted` | `clear` and `cascade` for the records that pointed at the deleted record (24.5) |
| `records.unique.build` | `bulk` | `enqueueJob` from `records.fields.reconcile` and `records.uniqueRecheck` | writes the keys of the existing records of one field in pages of 500; sets `active` or `failed` (24.6) |
| `records.number.fill` | `bulk` | `enqueueJob` from `records.fields.reconcile` | numbers the existing records of one field in pages of 200 (24.7) |
| `records.fields.reconcile` | `bulk` | event `config.published` | brings the state rows and keys of unique fields and the fill jobs of numbered fields in line with the published configuration |
| `records.commands.sweep` | `bulk` | schedule, every 86,400 seconds | deletes `command_log` rows older than 14 days |
| `files.scan` | `interactive` | `files.uploadComplete` and `files.sweep` | asks `scanFile` outside any transaction; `clean`, `infected` or, while the verdict is pending, again after 5, 15, 60, then 300 seconds |
| `files.sweep` | `bulk` | schedule, every 86,400 seconds | the cleaning rules of 24.9 |

The long jobs work in slices of about 15 seconds, commit with `commitChange(ctx.db, …)` behind a
`ctx.signal` check and continue with `again`; every write can safely be made again.

### 24.11 Procedures and feature keys

Eight procedures: `records.history` (feature `records.history`), `records.uniqueStatus` and
`records.uniqueRecheck` (feature `builder`, grant `customize`), and `files.uploadStart`,
`files.uploadComplete`, `files.pending`, `files.info`, `files.download` (feature
`files.attachments`); the table of section 10 lists them. `records.create`, `records.update` and
`records.remove` gain `commandId`. Two feature keys, `records.history` and `files.attachments`
(`packages/config/src/features.ts`), start off and are in no plan. The key `records.relations` of
the design was not added: it belongs to the block `recordRelated`, which is deferred; the reads that
block needs (`records.list` with `eq` on a `reference` and `hasAny` on a `multiReference`,
`records.totals`, `records.labels`) work through the API and are proven in
`packages/server/test/procedures/records-related.test.ts`. K1 has a case for each of the seven
tables and eight procedures (`packages/server/test/isolation-inputs/records-part-03.ts` and
`files.ts`) and the attack cases of design section 5 are in
`packages/server/test/isolation/part-03.test.ts`; the permission matrix of this part
(`packages/permissions/test/matrix/part-03.test.ts`, both storage settings) is read by K2 together
with the frozen one.

### 24.12 The client data layer

The runtime (`packages/runtime/src/data/RuntimeDataProvider.tsx`) sends one `commandId` per user
action on create, update and remove. A write is repeated at most twice (`MAX_WRITE_RETRIES`, after
500 ms and 1,000 ms), only when no HTTP answer came (`endedWithoutAnswer`: a `TypeError` or an abort
without `code` or `status`), always with the same `commandId`; an API error is an answer and is
never repeated. `BlockDataError` (`packages/blocks/src/hooks.ts`) carries `fields` (the clashing
fields of a refused merge) and `reason` (for example `referenced`). `BlockRuntime` did not gain
`useRecordHistory` or `files`: they belong to the deferred screens. The existing form block shows a
merged save as saved, never asks for a numbered field and keeps its reload message on a `CONFLICT`
with `fields`; the condition editor converts `hasAny` and `hasAll` on the two new types both ways.

### 24.13 Environment variables

`FILES_S3_BUCKET`, `FILES_S3_REGION` (default `eu-central-1`), `FILES_S3_ACCESS_KEY_ID` and
`FILES_S3_SECRET_ACCESS_KEY` (secret; empty uses the host's own AWS credentials) select the S3
store; `FILES_SCAN` (`guardduty` or empty for the EICAR stand-in); `FILES_DIR` (default
`.tmp/objects`) and `FILES_SIGNING_SECRET` for the local stand-in; `NODE_ENV` (`production` switches
the stand-in off). Each is explained in `.env.example`. The two live checks run with
`pnpm test:live files` (`packages/server/test/live/files.live.test.ts`, skipped without the bucket
variables).

### 24.14 Online steps

`packages/db/online/0300_record_versions.ts` fills the history from `tenant.audit_log` (as
migrator; one history row per audited record write) and `0301_record_links.ts` writes the link rows
of existing `reference` values, reading records through the record store. Both are resumable (each,
stopped after its first page and started again, ends with the rows of an uninterrupted run) and
repeatable (a second run changes nothing), and saves made while they run are not disturbed. They run
with `pnpm db:online` after `pnpm db:migrate` in the release that carries this track; the upgrade
rehearsal (`pnpm kpi:k4`) runs them under load (130 and 218 rows). Tests:
`packages/server/test/online/`.

### 24.15 Known limits

- A request with `x-config-preview` builds the store on the published version (since the repair of
  22 December 2026), so a builder's own saves in the preview judge `unique`, `onDelete: 'block'`
  and `autoNumber` as published, and what the draft changes of them shows only after publishing.
- If removing the bytes of an unattached or detached file fails after `deleted_at` is set, the bytes
  stay in the private bucket and no later sweep removes them; an upload link lasts 10 minutes, so
  the uploader could put the bytes of a just-removed infected file back (nobody can download them).
- Download links point at the bucket's own host until the owner decides on a CDN (design D16).
- The three side tables of F1 are plain tables, not in hash parts; `record_versions` is not
  partitioned (design section 10).
- The screens of this track are not built: see `autobuild/UI_DEFERRED.md`.

## Part 4 (track T04): one app per role

Built by steps T04S01 to T04S24 of track T04 (design `docs/design/part-04.md`, spec
`autobuild/archive/T04/SPEC.md`, Q4.1 to Q4.22); the frozen clauses are in
`docs/contracts/configuration.md` and `docs/contracts/permissions.md`. This section states what
the code does; where it differs from the design, the code is described and the line in
`docs/DECISIONS.md` names the difference.

### Grants

- `GRANT_KEYS` (`packages/permissions/src/contract.ts`) holds seven grants: `customize`,
  `manageMembers`, `config.edit.pages`, `config.edit.data`, `config.edit.workflows`,
  `config.edit.roles` and `config.publish` (`CONFIG_EDIT_GRANT_KEYS` the four edit keys,
  `CONFIG_GRANT_KEYS` the five `config.*` keys). `grantsOf(roles)`
  (`packages/permissions/src/policy.ts`) gives a `config.*` key `true` when a held role has it
  or has `customize`; no stored role changed. `config.edit.workflows` gates workflows from track T08C
  (section 8, "Workflows in the configuration (track T08C)").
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
  draft only the entries of kinds `page`, `nav_item` and `theme` (`PREVIEW_DRAFT_KINDS`).
- The stack is only what is drawn. Records are read and written with the published roles, record
  types and fields in both, so a record type only the draft has shows no records until it is
  published, and a role or a rule only the draft has grants nothing (configuration.md §8.3;
  `packages/server/test/contract/preview-rights.test.ts`).
- A field only the draft has is drawn empty and read-only until it is published: `config.resolved`
  marks it `unpublished` where the draft's rules show it to the drawn roles. The record store does
  not know it and refuses a call that names it, so `AppRuntime` wraps the API client of such a
  configuration (`withoutUnpublished`, `packages/runtime/src/data/unpublished.ts`): a condition on
  the field is decided as for an empty value, and it is left out of sorts, groupings, measures,
  exports and saves. The list block offers no sort and no filter on it.
- Every preview is read-only (`readOnlyPolicy`: every record write is `FORBIDDEN`) unless the
  header is `live` and the user holds `config.publish`. The builder's preview bar
  (`packages/builder/src/preview/`) has "Live actions", off each time the preview opens, shown
  only with `config.publish`; `previewApiFor` (`apps/client/src/api.ts`) keeps one client per
  header value. The resolved configuration of a read-only preview keeps the user's own access,
  so the preview draws the same blocks and actions; the store refuses the writes.
- Header `x-config-preview-roles` (1 to 50 lower-case role ids, comma-separated; anything else
  makes the whole header ignored) counts only in a preview and with the feature
  `builder.role_preview`. Ids that name no live role of the preview stack are ignored. The
  pages are resolved as those roles and record access is
  `readOnlyPolicy(intersectPolicies(own policy, policy of those roles))`, both as published (a
  role only the draft has allows nothing); `live` has no effect and the user id stays the previewer's. `intersectPolicies` and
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

## 21. Definer functions and the caller's session (track TSEC1)

**The finding (F-17).** With `search_path = pg_catalog, platform` PostgreSQL still searched the
caller's temporary schema first for a type or table name. A client session could make a
temporary type named like a built-in one and have its code run inside a `SECURITY DEFINER`
function as `erp_migrator`; it was shown for `platform_api.usage_add`.

**The rules**, as `packages/db/test/security/definer-rules.ts` states them, for every function
that is `SECURITY DEFINER` or sets a `search_path`, whatever its schema and owner, in both
databases:

- Rule 1: the `search_path` setting ends with `pg_temp`, `pg_temp` appears nowhere else, every
  other entry is an existing schema that no role but its owner (nor `PUBLIC`) may create in,
  and `"$user"` is never used.
- Rule 2: the body names no type without its schema, so that no temporary type is ever looked
  up. 2a every `::` is followed by `<schema>.`; 2b no `cast(...)`; 2c every plpgsql
  declaration names its type with a schema; 2d no type name before a string literal
  (`'1 day'::pg_catalog.interval`); 2e no backslash; 2f every type of a column definition list
  carries a schema; 2g no `xmltable`, `json_table` or type clause of `xmlserialize` and the JSON
  constructors; 2h no cursor with parameters; 2i no statement that defines a type-bearing
  object (`create table`, `create type`, `add column`, `prepare` with types and similar); 2j no
  `is of (...)`. Text inside dynamic SQL counts.

**Where it is built.** `packages/db/migrations/platform/0090_functions_search_path_pg_temp.sql`
re-creates 23 functions and `packages/db/migrations/tenant/0090_functions_search_path_pg_temp.sql`
2 (`autobuild/reports/TSEC1S04.md`), each with its grants repeated by name; the policy text that
`tenant_fn.protect` executes casts to `pg_catalog.uuid`. The paths are `pg_catalog, platform,
pg_temp` and, in the tenant database, `pg_catalog, pg_temp`. `docs/contracts/tenancy.md` §3 states
the rule.

**The guards.**

- `packages/db/test/security/definer-functions.test.ts` reads the catalog of every database and
  names each breach; `pnpm verify` runs it, so a function added by any later track is held
  without an entry.
- The K1 case `definer functions ignore the caller's temporary types` in
  `packages/server/test/isolation/definer-temp-types.test.ts` plants temporary types as each
  app role and calls every definer function the role may execute. A `platform_api` function takes
  its arguments from `functions` of `packages/server/test/isolation-inputs/platform-api.ts`, any
  other from `definers` in `packages/server/test/isolation-inputs/definer-functions.ts`.
  A function that refuses the registry's arguments on its first line gets calls of its own in
  the case, so its body is reached: `rateCalls` calls `fx_rates_put` and `fx_rates_on` as `ecb`
  (the registry gives them a tenant id as the provider), with the outcome of each call fixed.
- `withTempObjects` of `@erp/db/testing` (tenancy §9) runs a test as an app role in a transaction
  that may create temporary objects and always rolls back. Its uncommitted grant locks the
  database's row in `pg_database`, so a second session on the same database waits (30 seconds,
  then `55P03`): its sessions must be short.

**`TEMP`.** It is revoked from `PUBLIC` by `0095_revoke_temp_from_public.sql` (both databases),
tested by `packages/db/test/security/temp-privilege.test.ts`; tenancy §1.1. No role but the
owner creates a temporary object, a second lock behind rules 1 and 2 (`docs/DECISIONS.md`,
TSEC1S05).

**Known limits.**

- A hosted database that `erp_migrator` does not own keeps `TEMP` for `PUBLIC` until its owner
  runs the statement of `docs/HUMAN_TODO.md` item 3.1.
- A restored or copied database has `TEMP` again, because the privilege belongs to the database.
- `pnpm isolation:probe` does not read it (open finding F-18, `docs/security/findings.json`).
- Functions of later tracks are held by the catalog test; one that breaks a rule fails
  `pnpm verify` until a migration of its part's block re-creates it (`docs/HOWTO.md`, "How to add
  a definer function").

## 22. Error reports to Sentry (track TOBS)

Errors reach Sentry through one reporter, with no SDK and no dependency (an SDK pulls in packages
whose licences `pnpm check:licences` refuses). Without `SENTRY_DSN` nothing is sent.

**The reporter**, `packages/server/src/middleware/report.ts`. `envelopeOf` builds the envelope
itself and sends it with `fetch`. It sends:

- `exception.values[0]` with the error's type, the cleaned message and `stacktrace.frames`. The
  frames come from the lines after the message header of `error.stack` (`stack.ts`): only lines
  of the form `at ...` with a parsable `file:line:column` count. They run oldest first, so the
  frame that threw is last; a frame outside `node_modules` and outside `node:` files is marked
  `in_app`; at most 50 frames are kept (the newest); a line that cannot be parsed is skipped.
  Message lines that look like stack lines are dropped from the message. A thrown non-Error has
  no `stacktrace`.
- Query and fragment of every URL removed from text and paths (`stripQueries`), after
  `scrubSecrets`.
- `release` from `VERCEL_GIT_COMMIT_SHA`, left out when it is empty (the worker hosts have none).
- No `server_name` and no `extra.stack`: the raw stack starts with the message, which a
  background report withholds.

**Who calls it.**

- `createApp`: `onError` and the oRPC interceptor of `rpcStage` (a 500 answer, errors inside
  procedures too).
- `createAdminApp` (`packages/server-admin/src/app.ts`): the console line, then `reportError`,
  in `onError` and in its oRPC interceptor.
- Both cron routes: `CronRouteOptions.report`. Sweep failures are grouped per job and code; the
  routes call `settleReports` before answering, so a serverless function is not frozen with a
  report in flight.
- The job runner, through `configureJobs({ scrub, report })`, which `registerServerJobs` and
  `registerStaffJobs` set. It reports on `lastAttempt` only and does not wait for the send.
- `stopOnSignal` (`reportStray`): an unhandled rejection of a worker is logged and reported, and
  the worker goes on; on an uncaught exception it stops claiming, reports, waits up to 2 seconds
  for the report (`settleReports(2000)`), then exits with code 1 (at once when no reporter is
  set). `SIGTERM` and `SIGINT` stop the worker and exit without a report.

**The rule for background reports.**

- `reportableError(error, message)` keeps the error's name and its frame lines and replaces the
  message with the one the code writes (job or route name, code, a count).
- `throttledReport` allows one report per key (`job:<job>:<code>`, `worker:<step>:<code>`,
  `cron:<name>:<code>`, `cron:drain`, `admin-cron:drain`) per 10 minutes per process, so an
  outage cannot exhaust the quota.
- Why: a job's error text can quote tenant data. `withholdJobMessage` and T02A attack 5
  (section 20) hold that no tenant value reaches a report. `scrubMessage` falls back to a fixed
  text when no scrubber is configured; the scrub is a second guard.

**What is deliberately not reported.** Errors a handler answered (4xx) are the caller's, not
faults. A worker's own queue or database errors (`logError`) repeat every second in an outage;
the log lines, the heartbeat and the uptime checks watch them. Jobs that expired and reach
`dead` without an error object are not reported (`jobs.failures` keeps them). An API error's
message keeps its text minus secrets, addresses and query values, so an unmapped error that
quotes a request value can still carry it (`docs/DECISIONS.md`, TOBS01).

**The tests that hold it.**

- The six new test files of the track: `packages/server/test/request-path/sentry-envelope.test.ts`
  (the envelope, frames, release, query-free text), `packages/jobs/test/report.test.ts`
  (`reportableError`, the throttle, final failures and stray worker errors),
  `packages/server/test/background/job-report.test.ts` and
  `packages/server-admin/test/report/jobs-report.test.ts` (the wiring, with planted tenant values),
  `packages/server-admin/test/report/api-report.test.ts` (the admin API and its cron route), and
  `packages/server/test/request-path/one-reporter.test.ts` (the client API and its cron route; it
  fails for any process entry that does not wire the reporter and names the file).
- The two T02A attack-5 cases in `packages/server/test/isolation/queue.test.ts`.
- `pnpm test:live sentry`, a live check that sends one event (`docs/HUMAN_TODO.md` item 9.3).

## Email from the tenant's domain (track T09C)

Design: `docs/design/part-09.md` (section 4.4 and decisions 2.23 to 2.33). Every send says whose mail it is; tenant mail is logged, goes from the tenant's own verified domain or from a fallback sender, and is refused by rule before it leaves.

**The message.** `EmailMessage` (`packages/server/src/adapters/email.ts`) is the content (`to`, `subject`, `html`, `text`) plus `replyTo`, `attachments`, `idempotencyKey` and `tenantId` (the meter's member, which stays separate), and exactly one of `platform: true` (sign-in codes, the owner's billing mail, staff mail, alerts) or `tenant: { id, audience: 'member' | 'external', kind, ref?, senderId? }`. TypeScript refuses a call that chooses neither or both (`email.type-cases.ts`), and `sendEmail` refuses it at run time with `EmailSendError` `invalid_message`. `EmailResult` is `{ status: 'sent', messageId, providerId }` (`messageId` is null for platform mail) or `{ status: 'held' | 'suppressed' | 'limited' | 'paused' | 'invalid', messageId }`. `EmailSendError` has `transient` (the caller's job throws and retries with the same key) and `code` (`provider_<status>`, `network_error`, `unavailable`, `invalid_message`, `tenant_not_found`). Platform mail goes from `EMAIL_FROM` with the caller's key or a `newId()` key and no tags.

**The provider** (`packages/server/src/adapters/email-provider.ts`). `emailProvider()` answers the Resend driver when `RESEND_API_KEY` is set and the fake otherwise. Both implement `send`, `createDomain`, `verifyDomain`, `getDomain`, `removeDomain`, `listDomains`, `verifyEvent` (the Svix scheme: `svix-id`, `svix-timestamp`, `svix-signature`, HMAC-SHA256 over `<id>.<timestamp>.<body>`, 5 minutes of tolerance each way, constant-time compare) and `parseEvent`. The driver uses the injected `fetch` and `node:crypto`, no package. The fake writes to the fake inbox, counts as verified the domains of `EMAIL_FAKE_VERIFIED` (comma list), keeps idempotency keys as marker files, and signs and verifies events with `EMAIL_WEBHOOK_SECRET`, or with the public test secret only while that variable is unset and `APP_ENV` is development or test. `EMAIL_REGION` (default `eu-west-1`) is the region of a new domain. `postFakeEmailEvent` in `packages/server/src/testing.ts` drives the route in tests.

**The tenant path** (`packages/server/src/email/tenant-mail.ts`, called by `sendEmail` when `tenant` is set). It looks the idempotency key up first (a repeat answers the stored outcome), makes one `getTenantDb(id).read` (the key's row, suppression, senders, today's external count in UTC, the settings' reply address) and reads the tenant's info, domains and limits from `platform_api`. It refuses in this order, each refusal with its own `email_messages` row: `invalid` (address, more than 10 attachments or 10,485,760 bytes, a bad `replyTo`), `suppressed` (any audience), then for `external` mail only `held` (limit `email.external` is 0: a trial), `paused` (the tenant's external sending is paused), `limited` (today's external count reached `email.perDay`, default 2,000). Member mail is limited only by suppression. Then the provider call: no transaction is open; it carries the key `<tenant id>:<row key>`, the header `x-erp-message` and the tags `erp_tenant`, `erp_message`. A transient provider error (429, 5xx, 409, network) writes no row and throws a transient `EmailSendError`; a permanent one writes a `failed` row and throws. Then one `commitChange` (system actor, action `email.send`, event `email.status` `{ messageId, status, kind, ref }`) inserts the row with `on conflict do nothing`. After the commit come `email_send_note` (provider id to tenant and message, for the events route) and the `emails_sent` meter, once, for a `sent` row this call inserted. Nothing of the subject or body is stored or logged: a row holds the recipient, the sender address used, `via` (`own` or `fallback`), kind, reference, status and its time, provider id, error code, attachment count and bytes. Any failure that is not an `EmailSendError` is thrown as a transient `unavailable` with no row. `emailMessage(db, messageId)` reads one row for a caller.

**The sender** (`email/sender.ts`). Tenant mail goes from, in order: the sender named by `tenant.senderId` if its domain is verified for this tenant; the tenant's default sender on a verified domain; the fallback `"<tenant name> via <PLATFORM_NAME>" <<subdomain>@<FALLBACK_EMAIL_DOMAIN>>`, or, while `FALLBACK_EMAIL_DOMAIN` is unset, the address of `EMAIL_FROM` with that name. `PLATFORM_NAME` defaults to `ERP`. Names are cleaned (no quotes, angle brackets, backslashes, line breaks or other control characters; 60 characters on the fallback, 80 on an own sender). The reply address is the message's `replyTo`, else the sender's, else the settings'. Only domains that `platform_api.email_domains_of(tenant)` lists as verified count, so a domain of another tenant is never used and a domain that fails a re-check falls back at once.

**Tables.** Tenant tables (migration `tenant/0911_email.sql`, each protected with `tenant_fn.protect`): `email_settings` (reply address, alert address, `last_daily_on`, `version`), `email_senders` (local part, domain, display name, reply address, one default per tenant), `email_messages` (the log above; unique per tenant on the idempotency key; statuses `sent`, `delayed`, `delivered`, `bounced`, `complained`, `failed`, `held`, `suppressed`, `limited`, `paused`, `invalid`) and `email_suppressions` (`address_hash` is the hex SHA-256 of `<tenant id>:<lower-cased, trimmed address>`, reason `bounce`, `complaint` or `manual`). Platform tables (`platform/0910_email_domains.sql`, with repairs 0912 and 0913; read and written only through `platform_api` functions, the client role has no direct grant): `email_domains` (one row per domain, one tenant at a time, status `pending`, `verified` or `failed`, the provider's records, DMARC verdict, `next_check_at`, `failed_since`), `email_sends` (provider id to tenant and message id, pruned after 30 days) and `email_tenant_state` (`paused_at`, `paused_reason` `bounce_rate`, `complaint_rate` or `staff`, `resumed_at`). Functions: `email_domain_add` (at most 5 per tenant, locks the tenant row), `email_domain_set`, `email_domain_remove`, `email_domains_of`, `email_domains_due`, `email_send_note`, `email_send_find`, `email_tenant_info` and `email_tenant_pause` (true only when this call paused the tenant). `deleteTenant` deletes the tenant's rows of the three platform tables.

**Delivery events** (`packages/server/src/routes/email-events.ts`: `POST /api/email/events`, stage `open`, any host). The body is limited to 1 MiB (413). The raw text is verified with `emailProvider().verifyEvent` before anything is read (401, nothing changed); an unknown event type, an unknown provider id or one holding U+0000 answers 204. In the tenant found through `email_send_find`, one `commitChange` (system actor `email-events`, action `email.status`, event `email.status`) moves the status forward only (`sent`, `delayed`, `delivered`, then `bounced` or `complained`, which share the top rank); a message already at or past that status changes nothing (204, no audit row). A new bounce or complaint inserts the suppression (`on conflict do nothing`). After it, outside the transaction, the rate check (`email/reputation.ts`) counts the external messages with a final status created in the last 7 days and since the last staff resume; with at least 100, bounces above 5 % or complaints above 0.1 % call `email_tenant_pause`, and only when that answered true the alert email (`sendingPausedMessage`, platform mail with `tenantId`) goes to the alert address, if one is set. The pause stops external mail only; member mail continues.

**Job `email-daily`** (`packages/server/src/email/daily.ts`, one entry in the `jobs` list of `cron.ts`, per tenant): re-checks the domains `email_domains_due` returns (pending ones hourly for 7 days, then `failed`; verified ones daily), whether or not the feature is on; a verified domain that stops verifying becomes `failed` (audit `email_domain.fail`) and the alert address gets `domainFailedMessage`; when `last_daily_on` is before today (UTC), deletes up to 1,000 log rows older than 90 days per call in one `commitChange` (action `email.prune`) and then sets `last_daily_on`.

**Procedures behind `email.domains`.** The 14 procedures of section 10 (`emailDomains`, `emailSenders`, `emailSettings`, `emailLog`, `emailSuppressions`) carry `{ feature: 'email.domains', scope: 'tenant', grant: 'customize' }` and are mapped in `procedures/email.ts`. Errors use the existing codes. `VALIDATION` with one issue on the refused member: `invalid_domain`, `reserved_domain` (the platform's own `APP_DOMAIN` or `FALLBACK_EMAIL_DOMAIN`), `too_many_domains` (`email.domains_max`), `trial_no_domain` (`email.external` is 0), `provider_error`, `rate_limited` (20 checks an hour per domain), `domain_not_verified`, `invalid_local_part`, `invalid_display_name`, `invalid_address`, `invalid_id`, `invalid_cursor`; `CONFLICT` with the reason `domain_taken`, `address_taken`, `id_taken` or `stale_version`; `NOT_FOUND` for another tenant's domain, sender or message. Audit actions: `email_domain.add`, `.verify`, `.fail`, `.remove`, `email_sender.create`, `.update`, `.remove`, `email_settings.set`, `email_suppression.remove`, `email.send`, `email.status`, `email.prune`. `emailSettings.sendTest` sends to the caller's own address (kind `email.test`, 10 an hour).

**Staff.** `emailOps.domains`, `emailOps.paused` (`tenants.read`) and `emailOps.pause`, `emailOps.resume` (`tenants.write`; staff audit with the whole reason) are in `api-contract-admin` and `server-admin` only, with the staff page `/email` ("Email": domain counts by status across tenants, the paused tenants and Resume). Answers hold domain names, statuses and tenant names, never an address or a message. `pnpm email:orphans [--remove]` (`tools/email/orphans.mjs`) lists the provider's domains that no row of `platform.email_domains` holds, never counting the platform's own domains, and with `--remove` deletes them; it exits 1 when a removal failed.

**Client.** Route `/settings/email` (`apps/client/src/views/settings/email.tsx`, its own chunk): tabs Domains, Senders, Settings, Log and Suppressions, shown with feature `email.domains` and grant `customize`.
- The fake email provider (`packages/server/src/adapters/email-provider.ts`) writes each message to a temporary file and renames it into the inbox, so a reader never sees a half-written `.json`; `readFakeInboxSince` (`adapters/email.ts`) opens only the files written since a given moment, which `signInAs` uses so a sign-in no longer reads the whole shared inbox (track TFX2).

## 23. Notifications and the inbox (track T07A)

Track T07A built the server side of notifications: tables, kinds, preferences, the one writer
`notify()`, the people lookup, the reader's text, three jobs (instant email, daily summary,
cleanup) and push. Design: `docs/design/part-07.md` sections 2.3 to 2.11, 3.1, 4.1 and 4.2. The
screens are not built (see "Screens deferred" below). Every part sits behind one of three feature
keys, `notifications.inbox`, `notifications.email` and `notifications.push`, all off by default.

### 23.1 Tables

Five tenant tables, each with a primary key that starts with `tenant_id` and protected with
`tenant_fn.protect`: migration `0700_notifications.sql` makes `tenant.notifications` with
`notifications_inbox_idx`, `notifications_unread_idx`, the unique `notifications_dedupe_idx`,
`notifications_digest_idx` and `notifications_age_idx`; `0701_notification_settings.sql` makes
`tenant.notification_prefs` (per user and kind), `tenant.notification_defaults` (per kind, with
`locked`) and `tenant.notification_users` (digest hour, time zone, language, the day of the last
summary); `0702_push_subscriptions.sql` makes `tenant.push_subscriptions` with the unique
`push_subscriptions_endpoint_key` (on the endpoint's hash) and `push_subscriptions_user_idx`. The
checks are named constraints (`notifications_kind_len` and the like). A notification stores
identifiers only (kind, recipient, actor, record type and id, subject, `dedupeKey`, channel states),
never a title, a body or a record label.

### 23.2 `notify()`, kinds and text

- **One writer.** `notify(tx, input)` in `packages/server/src/notifications/notify.ts` is the only
  code that inserts into `tenant.notifications`; the check `notify-only`
  (`tools/checks/notify-only.mjs`, with fixtures in `pnpm check:selftest`) fails any other insert.
  It runs inside the caller's `commitChange`; `commitNotify` is a `commitChange` made only to
  notify and returns `{ created, ids }`; `archiveNotifications` archives the rows of a record or
  kind. It creates nothing for a tenant without the kind's feature, drops the actor and repeated
  recipients (at most 200), and a repeated `dedupeKey` creates nothing. It queues the job
  `notifications.deliver` for every row with a channel to deliver.
- **Kinds.** `defineNotificationKind` (`notifications/kinds.ts`) registers a kind: key, feature,
  default channels, `authorText`, `link`. `system.test` is the built-in kind behind
  `notifications.test`.
- **Text.** The texts the server builds live in the server catalog
  `packages/server/src/notifications/locales/en.json` (a flat map; `<key>.title`,
  `.title.noRecord`, `.body`, `.label`), read through `notificationText` (English when a language
  lacks a key). They are not in `packages/i18n` because `packages/server` may not import it.
- **Preferences and rule 2.5.** `effectiveChannels` (`notifications/prefs.ts`) decides per channel:
  a locked tenant default wins only for the channels it sets; otherwise the user's row; otherwise
  the tenant default; otherwise the kind's own default. A channel whose feature the tenant lacks is
  off. Procedures `prefsGet`, `prefsSet` (the caller's own rows), `defaultsGet`, `defaultsSet`
  (grant `customize`).

### 23.3 People lookup

`listPeople(tenantId, query)` (`notifications/people.ts`) answers `id` and `name` of the tenant's
active members only, matching the start of any word after folding case and accents, cached 30 s
per tenant. The procedure is `people.list` (any member). `BlockRuntime.people` carries it to
blocks, `usePeople(query)` and `usePeopleNames(ids)` are the hooks; the `user` field uses them (a
person picker, `UserPicker.tsx`).

### 23.4 Showing a notification to its reader

`renderNotification` (`notifications/render.ts`) builds title and body at the moment of reading,
for the reader's language and permissions: the record's label only when the reader can read the
record and its label field, else the `.noRecord` text and no link. That is why a notification
stores identifiers only: a stored title would keep text the reader may no longer see, or never
could. `notifications.list` (cursor, filters), `markRead` (`ids` or `all`), `archive` and `test`
(five calls per user and hour) are the procedures. `me.get` has the member `inbox.unread` (counted
up to 100), the number the bell is to show; the shell already polls `me.get`.

### 23.5 Recipient access

`recipientAccess(db, tenantId, userId)` (`notifications/recipient.ts`) gives a job the same
access object a request of that user would have, or null when the person is no longer an active
member or the tenant is not active. It shares one function with `withAccess` (`accessFor`), so the
two cannot drift: the rule that decides what a person may read lives once.

### 23.6 Jobs

| Job | Queue | Schedule | Feature | What it does |
| --- | --- | --- | --- | --- |
| `notifications.deliver` | `interactive` | none (queued by `notify` per notification) | `notifications.inbox` (each channel also needs its own key, `notifications.email` or `notifications.push`) | sends the instant email and the push of one notification |
| `notifications.digest` | `interactive` | hourly | `notifications.email` | one summary email per user once their local hour is at or after `digest_hour` and `last_digest_on` is before their local date |
| `notifications.cleanup` | `bulk` | daily | `notifications.inbox` | deletes notifications older than 180 days, push subscriptions that failed 10 times or more, and rows of former members, at most 1,000 rows per run in one `ctx.commit` (`again` while the slice is full) |

The email's crash rule (deliver): a plain-commit claim moves `email_state` from `queued` to
`sending` and stamps `email_at`; the send happens outside any transaction with the idempotency key
`ctx.idempotencyKey`; then one final `ctx.commit` records `sent`, `failed` or `skipped`, only over
its own claim. A run that finds `sending` younger than 10 minutes ends `again`; an older `sending`
is claimed again and sent with the same key. Digest rows end `sent`, `skipped` or `failed`.

### 23.7 Push

`packages/server/src/adapters/push.ts`: `sendPush(endpoint)` posts a request with no body and a
VAPID header made on `node:crypto` (`vapidHeader`; no `web-push` package). An endpoint is stored
and used only on a host of `PUSH_HOSTS` whose addresses are public (`pushAllowed`); the fake
service writes to `FAKE_PUSH_DIR`. Push carries no content: the device shows a neutral text it
stored when the user turned push on. VAPID keys come from `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`
and `VAPID_SUBJECT` (`vapidConfig`); without all three push is off. `pnpm push:keys` makes a pair.
Procedures `push.subscribe` and `push.unsubscribe`. The client side: the worker's `push` and
`notificationclick` listeners in `apps/client/src/pwa/sw-push.ts` (registered by `sw.ts`) and
`enablePush` and `disablePush` in `apps/client/src/pwa/push.ts`, which take the API client from the
caller; the shell calls `disablePush` at sign-out (T07AS12).

### 23.8 Screens deferred (owner rule 16)

The bell, the page `/inbox`, `/settings/notifications`, `/settings/notification-defaults` and the
push button are not built: owner rule 16 allows no new screen until the owner's mockups. They are
listed, with the procedures each calls, in `autobuild/UI_DEFERRED.md`. The three feature keys stay
off until they exist.

### Print templates and made files (track T10A)

Track T10A builds on `packages/print` (track T10P) and adds the server half (`packages/server/src/print/`, design part 10, 4.2).

- **Templates.** A print template is a page of the caller's resolved configuration whose root block is `print.document`; an e-mail template is one whose root is `email.document`. There is no template table: the page is found in the configuration the caller resolves, so a draft or preview shows the draft. The fifteen print definitions are in `@erp/print/blocks` (`printBlockDefs`, `registerPrintBlocks`); their settings halves are in `@erp/print/blocks/settings`. The scope convention: the printed record is `page.id` and its type `page.$typeId` (`printedRecord`).
- **Building.** `buildPrint` builds one template for one person: `loadPrintCtx` loads the data a document asks for, every read through the person's own record store, and `loadImage` is the only way an image reaches a document (the same checks as `files.download`). `printAccess` is `recipientAccess` (its `access` member): the roles the person holds now, never `systemPolicy`; someone who is no longer a member is `print_member_missing`.
- **Files are exports** (track T12D). A file (a PDF of a template, a report's PDF or spreadsheet) is built with that access narrowed by `exportAccess` to the records the person may export (`docs/contracts/permissions.md` §3.11); a preview is a read and is not.
- **Preview and PDF.** `print.preview` and `print.emailPreview` build in the request with the request's own access. The PDF is made by the job `print.render` (queue `pdf`), queued by the procedure `print.render` in the change that creates the output row. `renderDocumentPdf` (`@erp/server/print`, for part 15) is the same build plus the renderer, called outside any transaction; `renderEmailTemplate` gives the subject, HTML and text of an e-mail template.
- **Outputs.** `tenant.print_outputs` (tenant migration `1000`) has one row per file a person asked for, with the state of its job; the file is a `tenant.file_objects` row of kind `print_output`, kept seven days (`OUTPUT_KEEP_DAYS`). The copy rule of `docs/contracts/permissions.md` section 5.2 applies to download and attach: `print_not_ready` until done or after expiry, `print_stale` when the person's `permissionsVersion` changed since the file was made or their store no longer returns the record. The job records the version of the access it built the file with. The daily job `print.outputs.cleanup` (queue `bulk`) removes expired unattached files, failed files and rows stuck in `queued` or `running` for an hour (`print_timeout`).
- **Procedures.** Eight: `print.templates`, `print.preview`, `print.render` (feature `print.templates`; `render` is a change), `print.emailPreview` (feature `print.emails`), `print.outputGet`, `print.outputList`, `print.outputDownload` (feature `core`) and `print.outputAttach` (feature `files.attachments`, a change). Both `print.*` template features start off for every plan.
- **Blocks and text.** `BlockRuntime.print` (a `PrintRuntime`) and the hook `usePrint()` of `@erp/blocks` give a block the templates, the preview and the PDF request. Paper texts are in `packages/server/src/print/locales/` (English; `ar` falls back to it); screen texts are in the `print` namespace of the catalog.
- **Screens.** The screens of this track (the print block screens, the progress dialog, "My files", the builder starters and the document preview) are deferred to the owner's mockups: `autobuild/UI_DEFERRED.md`, rows T10A.

### Report pages and exports (track T10B)

Track T10B adds report pages and their exports to `packages/print` and the server (design part 10, 2.22 to 2.27 and 4.3). It builds only data, logic, procedures and jobs: the screens are deferred to the owner's mockups (`autobuild/UI_DEFERRED.md`, rows T10B), and `reports.pages` and `reports.export` are off for every plan.

- **A report is a page.** A report is a page of the caller's resolved configuration with at least one `report.*` block; there is no report object kind. Its parameters are the page variables (design 2.5, correcting decision 022): a period is two `date` variables, a choice or a person is one. Blocks read the variables through the page scope.
- **The seven definitions.** `@erp/print/report` (`packages/print/src/report/`, settings half in `settings/`, entry `@erp/print/report/settings`) defines `report.params`, `report.table`, `report.pivot`, `report.chart`, `report.compare`, `report.list` and `report.export` (`reportDefs`, `registerReportBlocks`). Each is a print definition plus `sheet`, which gives the cells of its spreadsheet (`buildReportSheets`). The feature key is `reports.pages`; `report.export` has `reports.export`. The block `report.table` is the exemplar (its header comment is the pattern).
- **Ranges.** `rangeFilter` (`range.ts`) turns the setting `range` (a date or date-time field and two page variables, both days inclusive) into two conditions with literal values: `gte` the first day and `lt` the day after the last. `blockFilter` builds the block's filter as a top-level `and` with the block's own filter first and the two range conditions last, the date-range shape that TS9 relies on (design 10.2). `comparisonRange` gives the range of the earlier period for `report.compare` (`null` unless both dates are real and in order). A variable that is no real `YYYY-MM-DD` date adds no condition; a date-time field gets stored instants (midnight in the person's time zone, in UTC).
- **Calculated columns.** `planCalculated` (`calc.ts`) plans the formulas of a `report.table` over the measures of one row and `evalCalculated` evaluates them. `calc.ts` is the only file of the report entry that loads the formula parser and checker, so the dependency line is `print -> formula` (`/parse`, `/check`, `/eval`). A column with an issue prints empty and is counted (`calculatedInvalid`, paper text `reports:calculatedInvalid`).
- **Two-level totals.** `store.totals` takes `thenBy` (a second grouping; without `groupBy` it is refused with `{ path: 'thenBy', code: 'needs_groupBy' }`); a group then carries `key2` (`docs/contracts/records.md` §6.7). The guard watches a total with `thenBy` as it watches one with `groupBy` (`totalsNeedsGuard`, §6.13). The API (`records.totals`), the blocks contract and the runtime pass `thenBy` through.
- **The loader's report flag.** A totals need with `report: true` (`packages/server/src/print/load.ts`) asks the store for the exact count (`exactCount`), gives a measure over a field the person may not read as `null` in its column (an empty column with a notice; a need whose every measure is hidden still lists the groups with `null` values), names the keys (`key` and `key2`: references, people, periods) with labels, stops at the deadline of the export (`PrintDeadlineError`, never swallowed) and counts why a need came back empty (`empty` counters: `refused`, and the others). A need whose `groupBy` or `thenBy` is hidden or unknown, or on a type the person may not read, is `null`. Print templates never set the flag and load as before.
- **Exports.** `exportReport` (`packages/server/src/reports/export.ts`) makes the file of one report output as the person who asked: the output row is read in the job's tenant (`source = 'report'`), the access is `printAccess` (a person who is no longer a member gives `print_member_missing`), and the page is built by `buildPrint`'s root `report`; a PDF goes through `renderPdf` after every read has ended, a spreadsheet through `buildXlsx`. The export has 15 seconds from its start (`REPORT_EXPORT_MS`); a passed deadline and a document or workbook over the limits of `@erp/print` (`PrintLimitError`: `PRINT_LIMITS`, such as 1,000 rows in one table of a PDF, 20 sheets, 100,000 rows in a sheet) give `report_too_large`. The caps cut the file instead of failing it: 1,000 groups in a total (more is `truncated`), 50 columns in a pivot (`maxColumns`, the rest add up in "Other") and 50 categories in a chart, 1,000 rows of a list in a PDF and 10,000 in a spreadsheet (the file says "first n rows"). The tenant must still have `reports.pages` (`report_feature_off`).
- **Jobs.** `reports.export.pdf` (queue `pdf`) and `reports.export.xlsx` (queue `bulk`) (`packages/server/src/jobs/reports-export.ts`, feature `reports.export`, payload `{ outputId }`) claim the row, call `exportReport`, store the object as a `file_objects` row of kind `report_export`, mark the output `done` and write the audit `report.exported` and the event in one change. `renderer_failed`, `renderer_timeout` and unexpected errors are tried again (the last attempt fails the row, `print_failed` when no code is known); `report_too_large`, `report_feature_off`, `renderer_refused`, `renderer_missing`, a missing member, page or object store fail the row at once (`REPORT_FAIL_AT_ONCE`). The notification kinds `report.ready` and `report.failed` (feature `reports.export`, inbox on, e-mail and push off, link to the person's files) are sent in the change that finishes or fails the row, to the person only.
- **Outputs.** A report output is a row of `tenant.print_outputs` with `source = 'report'`. It is kept for the person alone and downloaded under the copy rule of `docs/contracts/permissions.md` §5.2. It is not attachable: `print.outputAttach` refuses it with `{ path: 'outputId', code: 'report_not_attachable' }`. `print.outputs.cleanup` removes report outputs as it removes print outputs (seven days, failed rows, `print_timeout` after an hour).
- **Procedure.** `reports.export` (`packages/api-contract/src/contract/reports.ts`, feature `reports.export`, effect `change`) takes `pageId`, `vars`, `format` (`pdf` or `xlsx`), `lang`, `timeZone` and `commandId`, and answers `{ outputId }`. It shares the limit of 10 queued or running files per person with `print.render` (`refuseTooMany`), is refused under the builder's preview header (`print_preview`) and without a store or renderer (`print_unavailable`), and a repeated `commandId` answers the first output.
- **Audit of the CSV export.** `records.exportCsv` now writes the audit and event `records.exported` `{ typeId, rows, truncated }` in its own change before it answers (design 2.27; the MVP wrote nothing).
- **Screens.** `BlockRuntime.reports` and `useReports()` (`packages/blocks/src/hooks.ts`) give a block `exportPage({ format })` for the current page and its variables (absent without the feature `reports.export`). The screen blocks over the definitions, the parameter bar, the starter "New report page" and the builder preview of calculated-column issues are not built (owner rule 16): they are listed in `autobuild/UI_DEFERRED.md`.
- **Tests.** `packages/print/test/report/` (definitions, ranges, calculated columns, sheets, labels, right-to-left), `packages/server/test/reports/` (export, jobs, spreadsheets, permissions, `kpi.test.ts` for KB2), `packages/records/test/totals-then-by.kpi.test.ts` (KB1), `packages/permissions/test/matrix/part-10b.test.ts` (K2) and `packages/server/test/isolation/reports.test.ts` (K1).

## K3 repair (track TK3)

TK3S01 measured the K3 grouped-total miss as noise: unchanged code ran the two totals
statements in about 950 ms, inside a run-to-run spread around the 1,000 ms target, with no
regressed commit or database state. TK3S02 makes both statements cheaper, without changing what
they read or return (`packages/records/src/store/totals.ts`, `readSettings` of `get.ts`):

- **Three parallel workers per totals transaction.** `readSettings(tx, { hashGroups: true })`,
  called only by `totals`, sets `max_parallel_workers_per_gather` to 3 and `parallel_tuple_cost`
  to 0.01, local to the read transaction like `jit` and `enable_sort`. The scan is bound by the
  work per row, so the leader and three workers read it in about three quarters of the time of
  the leader and two. Not four: five busy processes on the four CPUs K3 runs on are no faster.
  This is a choice about sharing the server: one totals statement over a large type can use four
  CPUs for under a second, and the workers come from the server-wide pool
  (`max_parallel_workers`, 8 by default), so at most two such statements run with all their
  workers at once and a third runs with fewer or none, never waiting. Lists, gets and writes
  never use the pool, and small types stay below the planner's 8 MB threshold for workers.
- **A date is grouped by period in two steps.** The rows are grouped by the stored value (the
  text in `data`, or the date column), and only those groups (one a day at most) are read as
  dates and truncated to the period. Reading the date from text per row cost about as much as
  the rest of the grouping. The groups, and the error for a value that is no date, are the
  same. A date-time keeps the one-step grouping: its stored values are nearly all distinct.
- **A sum counts no rows.** `n<i>`, the count of rows with a value, is computed only for an
  average; for a sum, "some row has a value" is `sum(s<i>) is not null`.

Every row still passes the read condition and row level security in the same statement; no
total is stored anywhere. `packages/records/test/totals-k3-repair.test.ts` holds the results on
both storage settings and the plan: both K3 statements stay parallel safe with three workers.

After main was merged (track T02B, split record layout): T02BS18 had independently raised
`max_parallel_workers_per_gather` to at least 3 for the totals transaction. The two settings are
now one mechanism in `readSettings` (`TOTALS_PARALLEL_WORKERS`, re-exported by `totals.ts` under
main's name): at least three workers, never fewer than the server's own setting, plus TK3's
`parallel_tuple_cost` 0.01. The two-step date grouping and the sum without a count apply to the
split layout unchanged (the date of `records_v2.data` has the same field SQL). Readings with and
without each piece on the merged tree: `autobuild/archive/TK3/reports/closing-k3.md`.

## Record storage and large lists (track T02B)

The records of `json` types live in one of two layouts per tenant: the old tables
`tenant.records` and `tenant.record_index`, or the split tables `tenant.records_v2` and
`tenant.record_index_v2`, cut into 32 parts by a hash of the tenant id. A tenant moves from the
one to the other while people keep working, through an online step; nothing is dropped or
renamed, and the old tables keep their rows. Design: `docs/design/part-02.md` 2.13 to 2.15 and
2.20, sections 3 and 4 (T02B); contracts `tenancy.md` §1.4, §4.1, §8, §9 and `records.md` §1.1,
§1.3, §1.4, §1.7, §5. This section describes what is built; later sub-sections add the guards,
the counts, the index and its fill.

### 1. The two layouts and the state

| State | Records read and written in | Old tables |
| --- | --- | --- |
| `legacy` | `tenant.records`, `tenant.record_index` | written as always |
| `copying` | `tenant.records`, `tenant.record_index` | written; every changed record id is noted in `tenant.records_copy_dirty` |
| `split` | `tenant.records_v2`, `tenant.record_index_v2` | refused for the app roles; only the migrator writes them |

- **Where the state lives** (migration `0250_records_storage_state.sql`). `storage.defaults` (key
  `records`, value `legacy` or `split`) is the default of one tenant database; a database is never
  `copying`. `tenant.storage_state` (key `records`) holds the state of one tenant and wins over the
  default; most tenants have no row until the online step writes one. The app roles may read both
  and write neither; `tenant.records_copy_dirty` they may only insert into (through the triggers).
- **New databases start `split`.** Migration 0250 writes the default `legacy` (it held the switch
  back until the store served both layouts); migration `0253_records_storage_default.sql` turns
  it into `split` when `pg_relation_size('tenant.records') = 0`, a database whose old table never
  held a row (the migrator cannot count rows under forced row-level security). A table that ever
  held a row keeps its pages, so such a database stays `legacy` until the online step moves it.
- **Every tenant transaction reads the state once**, in its prologue (`packages/db/src/tenant-db.ts`):
  the state row and the default row as two sub-selects. It is frozen for the transaction as
  `tx.storage` (`{ records: 'legacy' | 'copying' | 'split' }`, on both `TenantReadTx` and
  `TenantWriteTx`). `currentTenantStorage()` (`@erp/db`) returns the same object for the running
  tenant transaction and throws outside one or after it ended; it is kept in one
  `AsyncLocalStorage` on `globalThis`, so an online step that loads its own copy of `@erp/db`
  reads the same transactions. Nested transactions of two tenants each keep their own state.
- **Helpers** (`@erp/db/storage`, `packages/db/src/storage.ts`, migrator only, for tools and
  tests): `setRecordStorage(tenantId, value | null)` (one `commitChange`, audit action
  `record_storage.set`, event `record_storage.changed`), `recordStorageDefault(databaseId)` and
  `setRecordStorageDefault(databaseId, value)`.

### 2. The shared lock of write transactions

A `read write` transaction of `client` or `admin` runs three statements before its work:
`app.tenant_id` with its time limits (`statement_timeout`, and `idle_in_transaction_session_timeout`
when it has a deadline); then `pg_advisory_xact_lock_shared(hashtextextended('erp.records:' ||
tenant_id, 0))`; then the state, so a state committed while the write waited for the lock is the
one it sees. The online step and `pnpm db:storage revert` take the same key exclusively; writers
of that tenant wait meanwhile, within their statement timeout (SQLSTATE `57014`) or their
deadline (`TransactionTimeoutError`). Reads take no lock and read the state in their second
statement. Migrator transactions take no shared lock and have no limits.

### 3. The triggers on the old tables

Function `tenant_fn.records_legacy_guard()` with statement-level `after` triggers
`records_legacy_guard_ins`, `_upd` and `_del` on `tenant.records` and on `tenant.record_index`
(transition tables; on the index table they note `record_id`). It reads the state of the
transaction's tenant: `legacy` does nothing; `copying` inserts the changed record ids into
`tenant.records_copy_dirty`; `split` raises `records of this tenant moved to the split table`
unless `current_user` is `erp_migrator`. So an old build that still writes the old table while
its tenant is being copied loses nothing, and a forgotten code path that names the old table
after the move fails loudly instead of writing rows nobody reads.

### 4. `records_v2`, `record_index_v2` and schema `tenant_part`

- **`tenant.records_v2`** (`0251_records_v2.sql`): the columns and check constraints of
  `tenant.records` in the same order, then `data_long jsonb not null default '{}'` (an object);
  primary key `(tenant_id, id)`; `partition by hash (tenant_id)` into
  `tenant_part.records_v2_p00` to `_p31`. Partial indexes (`where deleted_at is null`) by type and
  id, by type, owner and id, by type, creation time and id, plus a twin of every other index of
  `tenant.records`.
- **`tenant.record_index_v2`** (`0252_record_index_v2.sql`): the columns, primary key
  `(tenant_id, type_id, record_id, field_id)` and the five partial indexes of
  `tenant.record_index`, parts `tenant_part.record_index_v2_p00` to `_p31`.
  `tenant.record_index_fields` (one row per field) is not split.
- **Schema `tenant_part`** holds the 64 parts. No app role holds anything on it, so the parts are
  reached only through their parent, whose policy and grants apply (`records_v2`: the four verbs
  for `erp_client` and `erp_admin`; `record_index_v2`: the four verbs for `erp_client`, `select`
  for `erp_admin`, as on the old tables). Each parent and each part is protected with
  `tenant_fn.protect`. `packages/db/test/partitions.test.ts` checks the catalog (no grant, no
  column grant, `42501` on every part for every app role); `records-v2-twins.test.ts` compares the
  twins column by column and index by index, so an index added to an old table fails it until
  its twin exists.

### 5. The seam: one way to name a record table

The record store names its tables only through `packages/records/src/store/get.ts`:

| Name | Returns |
| --- | --- |
| `tableOf(type)` | a `json` type: `tenant.records_v2` in `split`, `tenant.records` in `legacy` and `copying`; a typed type: its own table |
| `jsonRecordTable()` | the table of every `json` type, for code with no type at hand |
| `indexTableOf()` | `tenant.record_index_v2` in `split`, `tenant.record_index` otherwise |
| `rowColumns(type)` | the select list of a `RecordRow` over alias `r`; in `split` the values are `(r.data \|\| r.data_long)` when the type has a long-text field |

All of them read `currentTenantStorage()` and **throw outside a tenant transaction**, so every
statement that names a record table is built inside the transaction that runs it, and no SQL text
that names one is kept from one transaction to the next. `get`, `getMany`, `labels`, `totals` and
`list` build their SQL inside `db.read`; the writes (`write.ts`, `holdsOn` in `access.ts`,
`maintainIndex`), the index fill (`index-fill.ts`) and `insertRawRecord` build it in the
callbacks of their `commitChange`. `list` and `totals` check their query once before the database
is touched (the refusals keep their order) and compile it again inside the transaction. Code
outside the store (CSV, AI, search and its backfill, the usage sweep, the index-fill step) reaches
records only through the store. The staff export (`tenants.export`) archives the record table of
the tenant's state only (`records_v2` for `split`, `records` otherwise); `pnpm rehearse:restore`
follows the same rule.

### 6. Long text in `data_long`

In the `split` layout a save writes the values of `longText` fields into `data_long` and removes
them from `data`; a patch of other fields leaves `data_long` alone, a clear removes the key from
both columns. A read takes `coalesce(r.data_long -> id, r.data -> id)` (`fieldSql` in
`packages/records/src/sql/field-sql.ts`), so a value copied by the online step, still in `data`,
reads correctly and moves the next time its record is saved; the copy needs no configuration.
Reads pass the type as the caller sees it (`ReadAccess.visible`), writes and the audit's old
values the whole type. Outside a tenant transaction `fieldSql` gives the `legacy` SQL, which is
exact for values in `data` (docs/DECISIONS.md, T02BS05). `legacy` and `copying` tenants keep
long text in `data` as before.

### 7. The online step `0250_records_split` and `pnpm db:storage`

The step (`packages/db/online/0250_records_split.ts`) calls the engine `splitRecords` of
`packages/db/src/records-split.ts` with `stepSplitOptions(ctx)`: every tenant of
`platform.tenants` whatever its status (`ctx.forEachTenant(fn, { all: true })`), as the migrator,
one tenant at a time. Each stage that writes is one `commitChange` (object `tenant_storage`,
audit actions `record_storage.begin`, `.copy`, `.catch_up`, `.flip`, `.repair`, event
`record_storage.changed`):

1. **Begin.** Under the exclusive tenant lock (`lock_timeout` 500 ms, retried after 100 ms, up to
   600 times): state `copying`. A tenant already `split` is skipped.
2. **Copy.** Batches of 1,000 old rows by id (`for share`), each into `records_v2` with `on
   conflict … do update … where version < excluded.version`, with the index rows of those records;
   `data_long` starts empty. The progress is saved after every batch (`ctx.saveState`).
3. **Catch up.** While more than 200 ids are noted, 1,000 noted rows at a time are taken out of
   `records_copy_dirty` and copied again in the same transaction (an id with no old row left is
   deleted in v2).
4. **Flip.** Under the exclusive lock: the remaining noted ids, then state `split`.
5. **Check.** In batches: every old row has a v2 row with the same or a higher version; one that
   has not is copied by the same rule and counted as `repaired`.

Per database: the tenants are walked until a full walk finds none to move; then
`storage.defaults` becomes `split`, and one more walk adopts each tenant without a state row
(made between the last walk and the default change): under the exclusive lock its old rows that
v2 does not hold are copied with `on conflict do nothing`, then state `split`. A stopped run
continues where it was; a second run on a finished database changes nothing. Retried SQLSTATEs:
`55P03` (lock wait) and `40P01` (deadlock). The **log lines** (read by the K3 and rehearsal tools;
the format is fixed):

```
records-split: tenant <uuid>: <rows> rows in <ms> ms, longest lock <ms> ms, repaired <n>
records-split: database <id>: default split after walk <n>
records-split: done: <tenants> tenants, <rows> rows in <ms> ms, longest lock <ms> ms, repaired <n>
```

"Longest lock" is the time the exclusive lock was held, from granted to commit, not the wait.

**`pnpm db:storage`** (`tools/db/storage.mjs`, `--target dev|test|split|e2e|perf`):

- `status` reads only. With one tenant database it prints `default <value>`, then `legacy <n>`,
  `copying <n>`, `split <n>` (the tenants of `platform.tenants` by their effective state); with
  several, the same under `database <id>: default <value>`. Engine function
  `recordStorageStatus`.
- `revert --tenant <uuid>` puts one `split` tenant back on the old tables, an emergency tool
  (`revertTenantRecords`): one `commitChange` (audit action `record_storage.revert`) under the
  exclusive lock, waited for up to 10 seconds. Every v2 row goes into `tenant.records` with `data
  || data_long` as `data` when the old row is missing or older; an old row the split table no
  longer holds is removed (only for a tenant with a state row); the old index rows are replaced by
  the v2 ones; state `legacy`. The split tables keep their rows. A `copying` tenant is refused; a
  `legacy` one is left as it is. A reverted tenant stays `legacy`: the online step does not run
  again once done.

Order at a release: migrate, deploy the build that reads the state, let the old build end its
requests, then `pnpm db:online`; confirm with `pnpm db:storage status` (`default split`,
`legacy 0`, `copying 0`).

### 8. The test layouts

Test databases start `split`. `RECORDS_TEST_LAYOUT=legacy` makes a run `legacy`: the global
setup (`tools/db/global-setup.mjs`) sets `storage.defaults` of the test tenant databases to the
run's layout, and `createTestTenant` writes each new tenant's state row with it by one migrator
statement (not `setRecordStorage`, whose audit and outbox rows tests would count).
`testRecordLayout()` (`@erp/db/testing`) names the run's layout; `testRecordTable()` and
`testIndexTable()` (`@erp/records/testing`) the run's tables, for test SQL outside a tenant
transaction; `recordTablesOf(db)` the tables of one tenant's own state; `insertRawRecord` writes
the table of the tenant's state. `pnpm test:legacy` runs `packages/records`, the frozen
permission contract and `packages/server/test/isolation` in the `legacy` layout (`pnpm verify`
runs everything in `split`). Tests that need both layouts pin their own tenants with
`setRecordStorage`, and never change the shared database's default or run the step over every
tenant: the engine takes its tenants and an in-memory default as parameters.

### 9. The check `record-tables`

`pnpm check:record-tables` (`tools/checks/record-tables.mjs`, part of `pnpm check`) fails when a
file names `tenant.records`, `tenant.records_v2`, `tenant.record_index` or
`tenant.record_index_v2` outside the seam: in TypeScript and JavaScript the contents of strings
and template literals, in SQL the text without `--` comments, under `apps`, `packages`, `tools`
and `templates`. Allowed: `packages/records/src/`, `packages/db/src/records-split.ts`,
`packages/db/migrations/`, `tools/perf/`, `tools/records/`, `tools/rehearse/`,
`tools/kpi/k1-selftest.mjs`, `tools/checks/`, and tests (a path segment `test`, `tests`, `e2e` or
`__tests__`, or a file `*.test.*` or `*.spec.*`). Other tables whose names start the same
(`record_index_fields`, `records_copy_dirty`, `record_counts`) do not match. One error per hit:
`<path>:<line>: names <table> outside the record seam (use tableOf / indexTableOf of
@erp/records)`. Six fixtures under `tools/checks/fixtures/record-tables/` each fail with exactly
the line of their `expect.txt`.

### 10. Ranges and text in the record index

Design part-02 2.18; it extends "Record index (track T01B)" above.

- Text. `text`, `email`, `phone` and `url` fields are kept too (`INDEX_FIELD_TYPES`), in
  `v_text`; their entry is `left(<fieldSql>, 200)` (`indexValueSql`, so the write path, the fill
  and the perf seed hold the same). They serve `eq` and `in` only: the lookup takes the entries
  equal to the first 200 characters of each value (`=` on `v_text collate "C"` is byte equality,
  like the filter's `=`), and the full filter then runs on the rows, so values that share their
  first 200 characters never add a row. Text never walks (`WALK_FIELD_TYPES` is unchanged): the
  store sorts text by an ICU collation and the index by bytes.
- Ranges. A top-level `and` part (or the root) that compares a ready number, date or date-time
  field with a literal (`lt`, `lte`, `gt`, `gte`, the literal on either side) is a range; every
  such part on one field is one range, at the place of its first part. It is a lookup like `eq`
  and `in`: one statement whose probe counts at most `lookupMax + 1` entries within every bound,
  and the rows are read only when there are at most `lookupMax` (20,000); otherwise the walk, then
  the scan. Counted as `lookup`. A call tries one lookup: the first ready `eq` or `in` part, else
  the first ready range, so a range never displaces an `eq` or `in` lookup.
- `suggestIndex(view, query)` (`@erp/records`, `index-plan.ts`) lists the custom fields of a list
  query whose ready index would let the plan use the index: those of a top-level `eq`, `in` or
  range part of an index type, then a first sort key of a walk type. It ignores flags, readiness
  and `RECORD_INDEX`, and names no system field, no long-text field and no field outside the view.
  The guard of design part-02 2.17 is its user.

### 11. Record counts

Design part-02 2.17 and section 3. The guard below needs to know how many live records a type holds,
and reading that from the record table on every query would defeat it.

- **Table `tenant.record_counts`** (`0254_record_counts.sql`; design section 3 says `0253`, which
  `0253_records_storage_default.sql` took): `(tenant_id, type_id)` primary key, `live_count bigint`,
  `counted_at timestamptz`; protected with `tenant_fn.protect` (its row policy holds every statement
  to the running tenant). One row per `json` record type that has a live record; no row means 0.
- **`countLiveByType(tx)`** (`@erp/records`, `store/counts.ts`) counts the live records of every
  `json` type in one read of the tenant's own table (`tableOf` decides the layout) and returns
  `{ typeId, count }` for each. It is the only code that counts a whole type.
- **The job `records.counts`** (`packages/server/src/jobs/records-counts.ts`): queue `bulk`, feature
  `core`, schedule `records.counts` every 600 seconds for each active tenant. A run counts, then
  writes through one `commitChange` (audit action `record_counts.refresh`, event
  `record_counts.refreshed`), but only when a type is new or gone, a count differs, or the oldest
  row is more than an hour old: a quiet tenant gets at most one audit row an hour, and
  `counted_at` is at most an hour behind the last count that confirmed it (docs/DECISIONS.md,
  T02BS11). A tenant with no live `json` record and no row writes nothing.
- Readers: the guard (`liveCountOf` in `guard.ts`, one statement in the query's own read
  transaction), the staff procedure `recordStorage.tenant` (section 15) and, later, usage.

### 12. The guard on large lists and totals

Design part-02 2.17; contract `records.md` §6.13, decision 008. Code: `packages/records/src/store/guard.ts`,
used by `list.ts` and `totals.ts`.

- **Constants:** `GUARD_SLOW_FROM = 25_000` live records, `GUARD_REFUSE_FROM = 50_000`,
  `GUARD_TIME_LIMIT_MS = 2_000`, `COUNT_CAP = 10_000` (section 13). The limits are module state with a
  test hook (`setGuardLimits`, `resetGuardLimits`), like the plan limits of `index-plan.ts`; they
  are not part of `RecordStoreDeps`.
- **When it applies.** A `list` whose page is found by the scan (also a scan that a lookup or a walk
  fell back to) and that filters or sorts on a field other than `id`, `ownerId` and `createdAt`
  (`listNeedsGuard`); and every `totals` with a filter or a grouping (`totalsNeedsGuard`). It reads
  the type's count from `tenant.record_counts` in the query's own read transaction. Below 25,000
  nothing changes. The count is of every live record of the type, whatever the caller may read, and
  never leaves the store.
- **From 25,000** the guarded statement runs with a `statement_timeout` of 2,000 ms set for it alone
  (`runGuarded`: a savepoint, the lower of the transaction's own limit and 2,000 ms, restored
  afterwards). A cancel becomes `QueryLimitError` `QUERY_TOO_SLOW`. A `list` that finishes carries
  `notice: { code: 'INDEX_SUGGESTED', fields: string[] }` when `suggestIndex` (section 10) names
  fields whose index is not ready yet; a field already served by a ready index is never named.
- **From 50,000** a `list` scan for which an index would help is refused before it runs (answer
  within 100 ms), naming one field: a flagged field whose fill is not ready is
  `FILTER_INDEX_FILLING` (the caller only has to wait), else the first suggested field is
  `FILTER_NOT_INDEXED` (an administrator can flag it `indexed`). A query no index can help (a filter
  on long text, a sort by `updatedAt`, any total) is never refused, only stopped after 2 seconds
  (`QUERY_TOO_SLOW`); a total never names a field. With `RECORD_INDEX=off` the guard still stops but
  suggests and refuses nothing.
- **The three codes** are the `code` of `QueryLimitError` (`@erp/records`, with `typeId` and an
  optional `field`; the field is absent for `QUERY_TOO_SLOW` with no suggestion). The server maps it
  (`packages/server/src/procedures/records.ts`) to the API error **`QUERY_LIMIT`**, status 422, with
  `data: { code, typeId, field? }` (`queryLimitDataSchema` in `@erp/api-contract`), for `records.list`
  and `records.totals`. Never a count.
- **What the blocks show today.** The hooks of `@erp/blocks` pass the API error on as an error, so a
  list, board, chart or figure on a refused or stopped query shows its existing "could not be
  loaded" state, and the `notice` is not shown. The messages that name the field, the note and the
  builder's "Indexed" checkbox are new UI and deferred (`autobuild/UI_DEFERRED.md` of the trunk; list in
  `docs/BUILD_REPORT.md`, "Final build, track T02B").
- postgres.js fails a whole transaction when any statement in it failed, so a statement the guard
  stopped always ends its transaction; the store throws `QueryLimitError` out of it
  (docs/DECISIONS.md, T02BS14).

### 13. The capped count

Design part-02 2.19; contract `records.md` §6.7. A `totals` with a `count` measure and **no `groupBy`**
reads at most `COUNT_CAP + 1` (10,001) rows with the filter and the read condition applied and
answers at most 10,000. When the count reached 10,000 or more the result carries **`capped: true`**
(on `TotalsResult`, not on the measure value, which would have changed an output type;
docs/DECISIONS.md, T02BS15), and every `count` value of the group is 10,000. Grouped counts, sums
and averages stay exact. Server code that needs the true number sets **`exactCount: true`** on
the `TotalsQuery` (the usage sweep, the formula function `COUNT`, the seeded-count check of the K3
harness); the API schema does not have the field, so a caller of the API cannot set it. The figure
block shows a capped `count` as "10,000+" in the locale's number format (catalog key
`records.count.capped`, `{{count}}+`; `figure` only for a `count`, never for a sum).

### 14. The index fill job `records.index.fill`

Design part-02 2.16. `packages/server/src/jobs/records-index-fill.ts`, queue `bulk`, feature `core`.

- **Started by** the event `config.published` (a publish may flag a field `indexed`), and by the
  schedule `records.index.fill` every 3,600 seconds as a safety net. It replaces the scheduled
  `record-index-fill` entry of `packages/server/src/cron.ts` and the file
  `packages/server/src/record-index-fill.ts` (gone; T02BS13). The online step
  `0101_launch_record_index_fill` still calls `@erp/records` directly for the first release.
- **One run**, for the tenant of the queue job: loads the published schema and gives every flagged,
  supported field its state row (`ensureRecordIndexFields`); then fills with `fillRecordIndex` within
  5 seconds, pages of at most `FILL_PAGE` (1,000) records, each page its own `commitChange`, so a
  run can stop at any moment and the next one continues at the state row's `fill_after`. Every run
  fills at least one page before it looks at its budget.
- **`again`.** The run returns `{ again: { afterSeconds: 60 } }` while part 1's 60-second rule holds
  every open field (a state row is filled no sooner than 60 seconds after it was made),
  `{ again: {} }` (at once) while fields remain, and nothing once every flagged field is `ready`.
  A field that cannot be filled (its type gone, an unsupported type) is dropped, never retried.
- The job needs a worker or the scheduled call; without a worker the drain mode of the cron
  routes runs it within about a minute (section 20).

### 15. The staff procedure `recordStorage.tenant`

`packages/api-contract-admin/src/contract.ts` and `packages/server-admin/`. Permission `tenants.read`,
feature `admin.core`; input `{ tenantId }` (a plain string in the contract, refused with
`VALIDATION` (422) by the handler unless it is a UUID). Output `{ records: 'legacy' | 'copying' | 'split',
types: [{ typeId, key, count, countedAt }], filling: [{ typeId, fieldId, createdAt }] }`: the
tenant's layout (section 1), the counts of `tenant.record_counts` with the type's key from the
published configuration (null when the type is not in it), and the indexed fields whose state row is
not `ready`. No record value is returned. The type keys come from a separate read of the tenant's
configuration, not inside the admin read transaction (the pinned template layers are in the
platform schema, which the transaction must not join). **Its page is deferred UI**: the section
"Record storage" of the staff tenant page is not built; staff and Claude read the answer through
the API.

### 16. Measurements of the track

All readings are in `docs/KPI_LOG.md`; the last acceptance is T02BS21h (`docs/BUILD_REPORT.md`,
"Final build, track T02B").

- **KS1**, the switch under load: `pnpm rehearse:split` (`tools/rehearse/upgrade.mjs --split`). The
  rehearsal database starts `legacy`, a load runs on build A, build B takes over, `pnpm db:online`
  splits every tenant while the load goes on. Pass: 0 failed requests of at least 5,000 and at
  least 1,000 after the last flip, 0 `repaired`, every tenant `split`, every live row of the split
  table equal to what the API answered (id, version, values), longest lock at most 500 ms.
- **KS2**, the split of the tenant with 2,000,000 records, read from the step's log line by
  `pnpm kpi:k3`: at most 20 minutes, longest exclusive lock at most 500 ms.
- **KS3**, the guard's timing: the refusal answers within 100 ms and a stop ends within 2.5 s
  (`ERP_SLOW_TESTS=1 pnpm test packages/records/test/guard`, with the 100,000-record fill; suite
  `records:slow`).
- **KS4**, the cost of a save with 0, 3 and 6 indexed fields in both layouts: `pnpm perf:writes`;
  recorded, no target.
- **K3 in the split layout.** `pnpm perf:seed` keeps writing the old tables, so `pnpm kpi:k3` moves
  the seeded data with the real online step and reads the list and the totals on the split tables
  (`pnpm perf:seed --resplit` resets that move on a seeded `erp_perf`). It vacuums the two parts of
  the big tenant first, as the seed does for the old tables. **The "not measured" rule** (owner,
  9 December 2026): a K3 reading taken without a ready record index (the data set's indexed fields
  not all `ready`, or `RECORD_INDEX=off`, or a result that does not show the split layout) is
  written as `not measured: <reason>` (value null, pass false) and the command exits 1; it is
  never a reading. `totals` raises `max_parallel_workers_per_gather` to at least 3 for its read
  transaction (docs/DECISIONS.md, T02BS18).

## 25. Comments, mentions and the timeline (track T07C)

Track T07C added comments on records, mentions, the timeline entries besides field changes and
the notifications they cause, behind the feature `records.comments` (off, in no plan). Facts here
are from the code and the reports of T07CS01 to T07CS07; section 10 already holds the `comments`
row of the procedure table.

### 25.1 Tables

| Table | Migration | What it holds |
| --- | --- | --- |
| `tenant.comments` | `0720_comments.sql` | one row per comment: `type_id`, `record_id`, `parent_id`, `author_id`, `body` (at most 10,000 characters, a check), `mentions uuid[]` (at most 20, a check), `created_at`, `edited_at`, `deleted_at` |
| `tenant.activity` | `0721_activity.sql` | one row per timeline entry: `type_id`, `record_id`, `kind` (at most 60 characters), `actor_user_id`, `at`, `data jsonb` (an object of at most 2,000 bytes, checks) |

Both start their primary key with `tenant_id` and are protected with `tenant_fn.protect`; neither
has a foreign key. `tenant.activity` is append-only for the app roles: `erp_client` and
`erp_admin` have `select` and `insert` only. Indexes: `comments_record_idx` on `(tenant_id,
type_id, record_id, created_at desc, id)`, `comments_parent_idx` on `(tenant_id, parent_id)`
where `parent_id` is not null (added to design 3.2, to ask whether a deleted comment has a reply),
and `activity_record_idx` on `(tenant_id, type_id, record_id, at desc, id)`. Drizzle descriptions,
row factories and `client-role.extras.json` lines are as for the other tenant tables.

### 25.2 The comment store

`packages/server/src/comments/store.ts` holds `listTimeline`, `createComment`, `editComment` and
`deleteComment`. A `CommentCaller` carries the tenant database, the caller's record store, the
actor, the tenant's feature keys, the language, `canRemoveAny` (the grant `customize`) and
`people(ids)` (names of those ids that are members now). Every function first reads the record
with `store.get(typeId, recordId)`; a record the store does not answer, an unknown type or a type
the caller may not read at all is `NotFoundError`, so a body leaves the server only for someone
who may read its record. The order of refusals is not found, forbidden (a staff actor writes
nothing; `edit` is for the author; `remove` for the author or `customize`), then invalid.

- A mention token is `@[<user id>]` (a uuid in any case). `parseMentions` (`mentions.ts`) gives the
  ids, lower case, each once; the store keeps in `mentions` only those `people` names as members,
  at most 20 (`too_many_mentions`); other tokens stay as text. `body` may not be empty
  (`empty`) or longer than 10,000 characters (`too_long`), counted in code points.
- One level of replies: a reply's parent is a comment of the same record that has no parent.
- Deleting keeps the row, sets `deleted_at` and empties `body` and `mentions`. The list shows a
  deleted comment only while it has a reply that is not deleted, as `deleted: true` without a body.
- `createComment` with a repeated `commandId` uses `claimCommand` and `completeCommand` and answers
  the first comment. Writes go through `commitChange`; audit actions `comment.created`,
  `comment.edited`, `comment.deleted` and the events hold identifiers, never a body.
- `listTimeline` returns comments and entries in one statement, newest first, keyset on `(at, id)`
  with an opaque cursor; the limit is 25 by default and at most 50. Times are UTC text to the
  millisecond, as in `records.history`.

### 25.3 Timeline entries

`defineActivityKind({ key, feature, textKey })` (`packages/server/src/activity/log.ts`) registers a
kind; `logActivity(tx, ...)` writes one row of `tenant.activity` inside the caller's own
`commitChange` and throws for a kind that is not defined. `data` is a flat plain object whose
members are identifiers (`/^[A-Za-z][A-Za-z0-9_]{0,59}$/`) with values that are uuids, whole
numbers from 0, booleans or short arrays of ids, at most 2,000 bytes (checked in code and by the
table); no field value can enter the timeline through it. The text of an entry comes from the
catalog `packages/server/src/activity/locales/en.json` through `textKey`, in the reader's language.
Entries of kinds whose feature the tenant lacks are not listed.

### 25.4 Procedures and feature

`comments.list` (effect `read`), `comments.create`, `comments.edit` and `comments.remove` (effect
`change`) are in `packages/api-contract/src/contract/comments.ts`, all with the feature
`records.comments`. A tenant without it gets `NOT_FOUND`. Each answers only when the caller's
record store answers the record.

### 25.5 The job `comments.notify`

`createComment` queues `comments.notify` in the transaction that writes the comment, with the
payload `{ id: <comment id> }`. The job reads the comment (an id that is not a uuid, of another
tenant or of a deleted comment ends it with nothing written). The record's owner is learned
through the author's record store (`recipientAccess` of the author, then `get`), never by SQL on
record tables; an author who can no longer read the record names no owner. `commentRecipients`
(`comments/recipients.ts`) takes the mentioned members (`comment.mention`), then the parent
comment's author (`comment.reply`), then the owner (`comment.on_owned`); the comment's author never,
each person once with the first kind that names them, and only people whose own store (built as a
request of theirs builds it) answers `get` for the record now. Each kind with people gets one
`commitNotify` with the dedupe key `comment:<id>`, so a second run creates nothing. A notification
holds the comment's id, never its text. `notify` writes nothing without `notifications.inbox`.

### 25.6 The client

`BlockRuntime.timeline` and the wrapper `useTimeline(typeId, recordId, options)` of `@erp/blocks`
(`packages/runtime/src/data/timeline.ts` provides it from `comments.*`): it refetches with the
30-second poll, shows a posted comment at once and takes it back on refusal. Only `post` repeats a
call that got no answer (it alone has a `commandId`); a `limit` outside 5 to 50 is held inside it.

The timeline has two feeds. Comments and activity entries come from `comments.list`; field
changes come only from `records.history` (feature `records.history`, T03), and are never copied
into `tenant.comments` or `tenant.activity` (the rule of design 4.5 as built). The browser merges
the feeds with `mergeTimeline` of `@erp/blocks` (`timeline-merge.ts`, a pure function): it takes
the newest next entry of each feed by time, on a tie the feed named first, and stops as soon as a
feed that has more has no loaded entry left, naming it in `next`; so nothing shown can later get an
entry above it.

### 25.7 Screens deferred (owner rule 16)

The block `timeline`, its composer (text area, `@` people combobox, reply, edit, delete) and their
browser suites `e2e/timeline.spec.ts` and `e2e/a11y/timeline.spec.ts` are not built; they are listed
in `autobuild/UI_DEFERRED.md` (rows `T07C`). The block also needs T03's deferred
`useRecordHistory`, which does not exist yet. Until the screens exist comments are reachable over
the API only.

## Deployment build and test hosting (track TDEP)

- **Build output.** `tools/build/functions.mjs <app>` (the `buildCommand` of each
  `apps/<app>/vercel.json`) writes `apps/<app>/.vercel/output`: `static/` from the Vite build,
  `functions/api/index.func` (one esbuild bundle of `apps/<app>/server/hosted.ts` with every
  `@erp/*` package inlined, default export a Node `(req, res)` listener) and `config.json` (the
  filesystem handle and the crons of `apps/<app>/server/crons.json`). The headers, rewrites and
  region stay in `vercel.json`, which Vercel merges itself.
- **Check.** `pnpm check:deploy-build` (`tools/checks/deploy-build.mjs`, part of `pnpm verify`)
  builds the same way, scans the esbuild metafile and serves the function with plain `node` outside
  the repository, then calls `/api/health`, the cron route and a session route.
- **`CRON_MODE`.** A build variable read by `tools/build/functions.mjs`: empty keeps the app's crons
  in `config.json`; `external` writes none (Vercel Hobby); anything else fails the build.
- **`DEPLOY_MODE` and `ADMIN_HOST`.** Read only by `packages/server/src/domain.ts` (`deployMode`,
  `deployModeProblem`, `deployModeTest`, `platformHosts`, `resolveWorkspace`, `staffSettingsRefusal`,
  `adminHost`), also used by `tools/staff/owner.mjs` (`pnpm staff:owner`). With `DEPLOY_MODE=test`
  honoured, the nesting rule of `TENANT_DOMAIN` is lifted for one label under a platform domain
  (`vercel.app`), the platform hosts never resolve to a workspace and self-signup is off.
- **`deploy-mode-invalid`.** A mode that cannot be honoured makes both APIs answer 503 on every
  route with this reason (`DEPLOY_MODE_INVALID`), checked before `tenant-domain-invalid`.
- **Unchanged.** `resolveTenant` (`resolve-tenant.ts`) and the production configuration check
  (`domainSettingsProblem` with `DEPLOY_MODE` unset) are unchanged.
## Unified inbox (track TINB)

The inbox brings what customers write on any channel into the record store, one lead at a time. Built by track TINB (`autobuild/SPEC.md` QINB.1 to QINB.96, design `docs/design/part-36.md` sections 5, 11 and 13). This track builds the email channel (IMAP and SMTP) and a test channel; WhatsApp, Messenger, Instagram and the widget (TINB2), AI replies (TINB3) and qualification (TINB4) come later and use the interfaces below. Feature keys, all off for a new tenant: `inbox.core` (every procedure and job except those named below), `inbox.email` (the email channel and its poll), `inbox.test` (the test channel's console `inbox.test.receive`; its webhook needs `inbox.core` and `inbox.test`). No screen: the rows are in `autobuild/UI_DEFERRED.md`.

### The lead-centred model

- Three record types of the CRM template (`templates/crm/objects`): `lead` (the person), `inbox_conversation` (one thread on one channel; required reference `lead`, `onDelete: block`) and `inbox_message`. They are ordinary records: read and written through the record store with the caller's rights. A tenant must publish a CRM version that holds them and call `inbox.settings.bind`, which stores, in `tenant.inbox_settings`, the type ids and field ids it found (`inbox_type_missing`, `inbox_field_missing`, `inbox_field_type` otherwise). A later change that breaks the binding makes the member procedures answer `inbox_binding_stale`; messages are still staged.
- Identities and keys: `tenant.inbox_identities` is one person as one channel knows them (channel, provider id, name, `lead_id`, `lead_type_id`). `tenant.inbox_identity_keys` holds the keys the channel proved for it: kind `email` (lower case) or `phone` (E.164, `libphonenumber-js`). Which kinds a channel proves is `PROVEN_KEY_KINDS` in `inbox/leads-resolve.ts` (email: the sender address; test channel: its `email` and `phone` fields); a key the channel does not prove is dropped, never taken from the message text.
- `resolveLead(db, channel, identity, keys)`: one lead found by key is used; none gives a new lead record created through the system store (ids first, `commandId`); several take the most recently active one. Per-key advisory locks (`leadLockKeys`) keep two people arriving at once from making two leads. Every conversation the ingest creates carries its lead.
- Lead state: `tenant.inbox_lead_state` (unread count, last inbound time) is operational state, per lead. The ingest raises `unread_count` and updates the lead record's `channels`, `last_message_at`, `last_message_preview`, `last_channel`; a member's send, or `inbox.leads.markRead`, sets unread to 0 (unread is per lead, for everyone). Procedures return operational state only for ids the record store returned in the same call.
- `inboxRecords(tenantId)` (`packages/server/src/inbox/records.ts`) is the system store for the inbox: it opens the record store as the system principal, with the binding, for the ingest, the sender and the sweeper. It is the one importer of `@erp/records/system` in this track (`docs/contracts/permissions.md` §6.1, record line in `docs/DECISIONS.md`); members never use it: their procedures use `ctx.store`. It throws `InboxTypeNotBoundError` or `InboxBindingError`.

### Tables

Tenant migrations `3600_inbox_settings` (binding, per-tenant limits), `3601_inbox_channels` (channel rows: kind, name, provider account id, status, non-secret settings, sealed secrets, `last_ok_at`, `last_error_code`, version), `3602_inbox_identities`, `3603_inbox_threads` (the thread behind a conversation: channel, state `open` or `closed`, provider thread id, email cursor), `3604_inbox_messages` (staged payload, direction, delivery state, provider id with a unique key per channel, one row per message record), `3605_inbox_message_parts` (the parts of an outbound message, each sent once) and `3606_inbox_leads` (`inbox_identity_keys`, `inbox_lead_state`, the lead columns of the identities). Platform migration `3600_inbox_routes`: `platform.inbox_routes (kind, external_id) -> tenant_id, channel_id`, unique per account, read and written only through `platform_api.inbox_route_claim`, `_release`, `_find` and `_routes_of` (definer functions; `packages/db/src/platform-api.ts`). Every tenant table starts its key with `tenant_id`, is protected with `tenant_fn.protect`, and is in `client-role.extras.json`.

### Routes and the webhook

A channel's provider account is claimed in `platform.inbox_routes` before its row is written and released when the write fails or the channel is removed; a second tenant claiming the same account gets `inbox_route_taken` (`ROUTE_TAKEN`). `POST /api/inbox/hooks/test` (`packages/server/src/routes/inbox-hooks.ts`) is the test channel's webhook: it reads the account id from the unproven body for one use (`inbox_route_find('test', id)`), opens that tenant's channel, checks the signature with the channel's secret, and only then stages the message with `stageInbound`; an unknown account, a feature off or a bad signature all answer 401 and write nothing. The host of the request never decides the tenant. Later webhook kinds add a route kind and a path the same way.

### Jobs and events

| Job | Queue and feature | Runs on | What it does |
| --- | --- | --- | --- |
| `inbox.ingest` | interactive, `inbox.core` | event `inbox.message.staged` | turns a staged message into lead, conversation and message records; lead state; notifies the assignee (`notify.ts`) |
| `inbox.email.poll` | automation, `inbox.email` | schedule, 60 s | reads each email channel's mailbox over the mail socket, stages new mail, moves the cursor in the same change; handles a UIDVALIDITY change; sets the channel to `error` with `last_error_code` on a sign-in or connection failure |
| `inbox.send` | interactive, `inbox.core` | topic `job.inbox.send`, queued by `queueOutbound` | sends the parts of an outbound message one by one with an idempotency key per part, records delivery state, suppresses automatic mail, retries |
| `inbox.sweep` | automation, `inbox.core` | schedule, 300 s | recovers messages stuck in `staged` or `sending` |
| `inbox.routes.reconcile` | automation, `inbox.core` | schedule, daily | compares `platform.inbox_routes` with the tenant's channel rows: releases orphans older than 900 s, claims a missing route; a conflict is reported as `inbox_route_taken`; event `inbox.routes.reconciled` |

Other events: `inbox.email.polled`, `inbox.message.stored` and the delivery events of the send job. All five jobs have entries in `packages/server/test/isolation-jobs/inbox.ts`.

### The mail socket

`packages/egress/src/socket.ts` (`resolveSocketTarget`, `createSocketResolver`, `checkSocketHost`) is the outgoing-call gate for raw TCP: a host is resolved once, refused when it is private, loopback or link-local, and the connection goes to the resolved address, so a name that later points inside cannot be reached. Only `packages/server/src/inbox/email/mailbox.ts` (`imapflow`, `nodemailer`) opens a mail connection, through it; the `egress-only` check and its fixture `imapflow-import` refuse any other importer. Secrets (IMAP and SMTP passwords, the test channel's signing secret) are sealed in the channel row, write-only: no answer holds a value, only `secretNames`.

The file that imports `imapflow` and `nodemailer` is `packages/server/src/adapters/mail-socket.ts` (the `egress-only` check's `MAIL_HOME`), not `inbox/email/mailbox.ts`: `mailbox.ts` holds the email channel's mailbox and SMTP ports and opens every connection through that adapter's checked socket (correction of the review of TINBS16).

### The system store of the inbox

`inbox/records.ts` holds `inboxRecords`; `inbox/ingest.ts`, `inbox/outbound.ts` (`queueOutbound`: the record first with the caller's own store, ids first, then the parts and the job), `inbox/sweep.ts` and `inbox/leads.ts` use it or the caller's store as named. Writes to tenant tables go through `commitChange` (audit row and outbox entry in one transaction); the record writes of the ingest carry a `commandId` so a replay makes no second record.

### The eighteen procedures

Contract: `packages/api-contract/src/contract/inbox.ts`; handlers: `packages/server/src/procedures/inbox.ts`. "admin" is the grant `customize`; "member" has no grant, and the caller's record rights decide (not readable gives `NOT_FOUND`, no create or update right gives `FORBIDDEN`).

| Procedure | Feature | Grant | Input -> output |
| --- | --- | --- | --- |
| `inbox.settings.get` | `inbox.core` | admin | none -> `{ bound, bindings, issues }` |
| `inbox.settings.bind` | `inbox.core` | admin | none -> `{ bindings }` |
| `inbox.channels.list` | `inbox.core` | admin | none -> `{ items: channel[] }` |
| `inbox.channels.create` | `inbox.core` | admin | `{ kind, name, externalId, settings?, secrets? }` -> channel |
| `inbox.channels.update` | `inbox.core` | admin | `{ id, expectedVersion, name?, status?, settings?, secrets? }` -> channel |
| `inbox.channels.remove` | `inbox.core` | admin | `{ id, expectedVersion }` -> `{}` |
| `inbox.channels.test` | `inbox.core` | admin | `{ id }` -> `{ ok, code }` |
| `inbox.test.receive` | `inbox.test` | admin | `{ channelId, from, text }` -> `{ messageId }` |
| `inbox.conversations.list` | `inbox.core` | member | `{ filter?, sort?, cursor?, limit?, scope? }` -> `{ items, nextCursor }` |
| `inbox.conversations.get` | `inbox.core` | member | `{ id }` -> conversation item |
| `inbox.conversations.setStatus` | `inbox.core` | member | `{ id, expectedVersion, status }` -> conversation item |
| `inbox.conversations.assign` | `inbox.core` | member | `{ id, expectedVersion, userId \| null }` -> conversation item |
| `inbox.messages.list` | `inbox.core` | member | `{ conversationId, cursor?, limit? }` -> `{ items, nextCursor }` |
| `inbox.messages.send` | `inbox.core` | member | `{ leadId, conversationId?, channel?, text, commandId }` -> message item |
| `inbox.messages.retry` | `inbox.core` | member | `{ messageId }` -> `{ state }` |
| `inbox.leads.list` | `inbox.core` | member | `{ filter?: { channel?, assignee?, unreadOnly? }, cursor?, limit? <= 50 }` -> `{ items: lead item[], nextCursor }` |
| `inbox.leads.timeline` | `inbox.core` | member | `{ leadId, cursor?, limit? <= 100 }` -> `{ items: message item[], nextCursor }` |
| `inbox.leads.markRead` | `inbox.core` | member | `{ leadId }` -> `{}` |

`inbox.leads.timeline` pages on `(sent_at, id)` across the lead's conversations; conversations the caller cannot read are left out without a sign; a cursor belongs to the set of conversations it was made for (`invalid_cursor` after a new conversation). `inbox.channels.create` also refuses a kind whose own key (`inbox.email`, `inbox.test`) the tenant lacks (`feature_off`).

### What TINB2 to TINB4 rely on

- A channel is a `ChannelAdapter` (`inbox/channels/contract.ts`: `kind`, `capabilities`, optional `verify` and `parse` for a webhook, `send(channel, parts, idempotencyKey)`, optional `sendTyping`, `markRead`, `fetchAttachment`), registered in `inbox/channels/registry.ts`. Inbound mail or a webhook is normalized to `NormalizedInbound` and staged with `stageInbound(db, channel, message, options)` (idempotent per provider id; `alsoApply` writes the caller's cursor in the same change). The ingest, the send job and the procedures never mention a channel kind except through the adapter, the key table `PROVEN_KEY_KINDS` and the feature key table in `channels/store.ts`.
- TINB2 adds adapters, route kinds and webhook routes, attachments, and the messaging window policy (`MessagingWindowPolicy`, `window_closed`). TINB3 hooks replies into `queueOutbound` and the thread's state (`open` and `closed`). TINB4 adds qualification fields to the `lead` type and the suggestion table for `multiple_leads`.
- Records stay the source of truth; any copy keyed by tenant, type and record id is returned only after the store re-checked the ids.
- TINB3S06: the job `inbox.reply` (`inbox/ai/reply/`, queue `interactive`, feature `inbox.ai.reply`) runs on `inbox.message.stored` and `job.inbox.reply { conversationId }`: gates read from the thread row, a 5-second debounce answered with `again`, the `reply_lease_until` claim, the context through `inboxRecords` and `leadTimeline` with no transaction open, one model turn (15 s budget) and the guard, then one transaction through `queueOutbound(…, { within })` that checks the pause and `handled_through_seq` again and writes the `inbox_ai_turns` row; every AI handover is `handOver` of `reply/commit.ts`. The sweeper repairs a turn whose message row has no record (`repairLostTurns`).
- TINB3S07: takeover and opt-out (`inbox/handoff/locks.ts`, `opt-out.ts`): a member's message (`queueOutbound` step 1), a provider's own reply (`applySignals`, route after the statuses) hold every open thread of the lead (`pauseLead`, `ai_paused_until` 24 h or `'infinity'`); `leadPaused` gates the reply job; `releaseLead` queues `job.inbox.reply` for unanswered threads. The send job withholds an `ai` message (no `author_user`) before its first part when the lead is held by a member or provider or the identity opted out (`skipped`, `takeover`/`opted_out`), in one change locking the thread row. The ingest records STOP/START words of `settings.optOut`; the reply job answers once (author `system`). Every AI handover and the daily AI limit (once a day) notify `inbox.handoff` (feature `inbox.ai.reply`).

## Meta, WhatsApp and website chat channels (track TINB2)

TINB2 adds the kinds `whatsapp`, `messenger`, `instagram` and `widget` to the unified inbox above (`autobuild/archive/TINB2/SPEC.md` QINB.20 to QINB.39, design `docs/design/part-36.md`), and closes what TINB left open: proof of mailbox ownership, one refusal for the open hooks, and route safety. They are adapters, routes and jobs over TINB's parts: the channel contract and registry, `stageInbound`, `resolveLead`, the `inbox.send` job, `queueOutbound`, the connector framework (`callConnector` and the outgoing-call gate), the signed upload flow and `files.scan` are reused, not copied (`docs/DECISIONS.md`, the `TINB2S.. reuse existing` lines). Feature keys, all off for a new tenant: `inbox.whatsapp`, `inbox.meta` (Messenger and Instagram), `inbox.widget`; each also needs `inbox.core`. No screen was built (`autobuild/UI_DEFERRED.md`). Where this section and the one above differ (the procedure count, the create input, the channel kinds), this one is newer.

### The Meta route

`GET` and `POST /api/inbox/hooks/meta` (`packages/server/src/routes/inbox-hooks.ts`), one URL for the platform's one Meta app. `GET` is Meta's subscription handshake: the verify token is compared in constant time with `META_WEBHOOK_VERIFY_TOKEN` (empty refuses every handshake, `403`). `POST` reads the exact bytes (at most 1 MiB, `413`) and checks `X-Hub-Signature-256` with `META_APP_SECRET` (`inbox/meta/signature.ts`; empty refuses every POST) before anything is parsed or looked up. A proven body that is not a webhook is `400`.

Each part is mapped to its own tenant: each WhatsApp change by its `phone_number_id`, account changes by the entry's business account (route kind `whatsapp_account`), Page and Instagram entries by their id. The route is found with `inbox_route_find`; the channel row must be of that kind and account and `active` or `error` (`paused`, `disabled` and `unverified` take nothing), and the tenant active with `inbox.core` and the kind's key. An unknown or refused part is dropped. Messages are staged with `stageInbound`, then `applyStatuses` and `applySignals` (`inbox/signals.ts`) run in that tenant only: delivery and read watermarks, a person's reply from Meta's own app, a revoked connection (`error`, `connection_revoked`) and Meta's policy block and unblock (`meta_policy_blocked`). A part that fails, or a status that arrives before the send stored its id, makes the answer `503` with `retry-after`, and Meta delivers the body again.

The status rule above is for a channel's own parts. An account change needs only a WhatsApp channel behind its `whatsapp_account` route, whatever that channel's status; a revoked access it reports then moves only the `active` and `error` channels of that business account.

The outbox event `inbox.thread.human_replied { conversationId, at }` (ids and time only, never text) is written for a person's reply in Meta's own app. It is the contract for other work that needs to know a person answered (TINB3); a subscriber must accept the same event twice.

### Connectors and the send job

`whatsapp_cloud` (settings `phoneNumberId`, `businessAccountId`; secret `accessToken`) and `meta_messaging` (settings `pageId`, optional `instagramAccountId`; secret `pageAccessToken`) are connectors of `packages/server/src/connectors/types/`. Tokens go only in the `authorization` header, as the gate's secret placeholder. Operations carry a `readError` that keeps only Meta's codes, and media downloads are `raw` answers from the fixed Meta hosts. The Graph API version is `DEFAULT_GRAPH_API_VERSION` of `inbox/meta/graph.ts`. A channel row with a `connection_id` gets a `ConnectorTransport` as the adapter's credentials (`inbox/channels/connector-transport.ts`): the `inbox.send` job calls `callConnector` with source `inbox` and the part's key `inbox.send:<message id>:<part>`. `tenant.connector_calls` records each call. Messenger and Instagram sends carry that key in `metadata`, so our own echoes are recognised.

### The messaging window and templates

`inbox/send/window.ts`, checked by `inbox.messages.send` before the message is queued and by the send job before each part. WhatsApp: free text only within 24 hours of the customer's last message, then only an approved template. Messenger: after 24 hours and up to 7 days only a member's message, with the `HUMAN_AGENT` tag, never the AI's or the system's. Instagram: nothing after 24 hours. Email, the website chat and the test channel have no window. A refusal is `inbox_window_closed`; there is no automatic switch to a template.

A template is sent with `inbox.messages.send` `template: { name, language, params }` instead of `text`. It must be `approved` for that channel (`inbox_template_not_approved`, `inbox_template_params`). The message record keeps the rendered text and needs the optional binding keys `template_name`, `template_language`, `template_params` (`inbox_template_unbound` without them). `inbox.whatsapp.templates.sync` (job: daily and on its own event, feature `inbox.whatsapp`) reads Meta's list into `tenant.inbox_wa_templates`; a template Meta no longer lists becomes `disabled`. Templates are not created from here.

### Media and system-written files

The ingest writes `job.inbox.media.fetch` in the change that stores the message. `inbox.media.fetch` (`inbox/media.ts`, queue `bulk`, feature `inbox.core`) downloads at most 10 items through the channel's connection (25 MiB each), writes each with `storeSystemAttachment` (`files/system-file.ts`: type judged from the bytes, row `uploaded_by` null, `files.scan` queued) and attaches them to the message record's `attachments` (an optional binding key). What cannot be stored or attached becomes a note in the message body. The email poll writes its attachments the same way. Such files may be claimed only by a system write (`docs/contracts/records.md` 1.8 and the attachment clause of 6.8).

### The website chat

A `widget` channel has a public key (`wpk_` and 24 characters, its route of kind `widget`), a signing secret sealed in the channel row, at most 10 allowed origins (`https://` only; `http://` only under `APP_ENV=test`) and an optional greeting. The routes (`routes/inbox-widget.ts`, service in `inbox/widget/service.ts`):

| Route | Does |
| --- | --- |
| `POST /api/inbox/widget/session` | starts or resumes a visitor session from the public key, an optional earlier token and the start form (name, email, phone); answers a token, the greeting and the expiry |
| `POST /api/inbox/widget/messages` | a text (at most 2,000 characters), an upload start (signed direct upload, at most 3 pending files per session) or a sent file |
| `GET /api/inbox/widget/messages?after=` | the session's own conversation: stored visitor messages and sent replies, at most 100 per call |

The token is a domain-separated HMAC of the session, channel, tenant and expiry (24 hours, `inbox/widget/token.ts`). Every call re-reads the session row (not revoked, not expired, same origin), checks the channel's allowed origins and that the route of the key still names that tenant and channel. Limits: 10 new sessions an hour per client address and widget key (a request with no client address is not counted), 30 messages a minute per session. Bodies are capped at 2 MB. Preflights are answered for any origin without credentials; a real answer carries CORS headers only after the origin was found allowed. The two `POST` paths, exactly, are exempt from the app's own-host origin guard (F-08, `ORIGIN_CHECKED_ROUTES` of `app.ts`), because the service checks the origin itself and no cookie is read or set. The widget has no window, no realtime push (the page polls) and no file or image replies from members. There is no embed script yet.

An upload start counts as one of the 30 messages. In front of these database counters the open-route limiter (`middleware/route-limiter.ts`) allows 20 session calls a minute per address.

### Proof of ownership and the refusal floor

A mailbox or Meta account gets its route only after it was proven (a test channel's account id is a free label, a widget's key is made by the server). An email channel is created `unverified` with no route; a verification message is sent to the address and the channel's own poll, or `inbox.channels.verify`, claims the route when it finds it (token valid 24 hours; at most 5 sends a day per channel, 5 per address across tenants, 20 per tenant; a changed IMAP host or user proves again). While `unverified` a channel stages nothing and holds what it was asked to send, failing it after 24 hours with `channel_unverified`; the daily reconcile releases a route such a channel still has. A Meta channel's account is proven with its connection's token (`account_check`: the number in the business account's list, the Page of the token, the Instagram account of the Page) before any claim; one Page and its Instagram account stay with one workspace. Every authentication refusal of the test hook, the Meta `POST` and the widget routes is one `401` answer sent no earlier than `INBOX_REFUSAL_FLOOR_MS` (60 ms, `inbox/refusal.ts`), with the same work whatever the account.

### New procedures and tables

`inbox.channels.verify`, `inbox.whatsapp.templates.list`, `inbox.whatsapp.templates.sync` and `inbox.widget.rotateKey` (new signing secret, every session revoked; the public key stays). `inbox.channels.create` also takes the four kinds (`connectionId` for the Meta kinds); section 10 gives the rows.

Tenant migrations `3610_inbox_widget_sessions`, `3611_inbox_wa_templates`, `3612_connector_calls_source_inbox` (source `inbox`), `3613_inbox_messages_command_idx`, `3614_inbox_channels_verification` (status `unverified`, the `verify_*` columns), `3615_inbox_threads_human_reply`, `3616_inbox_identities_channel_kind`, `3617_inbox_identities_lead_idx`. Platform migration `3610_inbox_routes_safety`: `inbox_route_find` answers only for an active tenant whose billing stage is not `shut`, and `inbox_route_release_channel` releases a route only while it names that channel. The route kind `whatsapp_account` maps a WhatsApp business account to a channel of its tenant.

### Who a lead joins, and what reaches across it

Added at the merge of `main` and its review (`autobuild/archive/TINB2/reports/TINB2.merge.md`, `TINB2.review-repairs.md`).

- The website chat's email and phone are only typed (`UNPROVEN_KEY_CHANNELS`, `inbox/leads-resolve.ts`). They may put a visitor on the lead of the person who proved the key, for the members to see, never the other way round: a proven identity finds its lead through proven keys only. A visitor who wrote first and the real person after stay two leads until TINB4's suggestions.
- On a lead with a proven identity, a website chat writes nothing to the lead record, neither its messages nor answers sent in it. Members find the chat by the unread count, the timeline and the conversation list.
- `inbox.messages.send` with a lead and no conversation never picks a website chat, unless its visitor is alone on the lead; otherwise `inbox_no_channel` and the member names the conversation.
- `inbox/lead-scope.ts`: the AI's context, guard and own handover end at the conversation's scope (its identity and those joined to it by keys proven on both sides). A person's hold still covers the whole lead.
- `leadIsTheirs` of the same file (bundle 4): whether a turn may act for the lead (the booking tools): the scope is the whole lead, and on email every waiting message proves its sender. The proof (`inbox/email/sender-proof.ts`), the adapter's mark `automated` that keeps every automatic turn off (`GATE_SQL` of `inbox/ai/reply/claim.ts`) and the message's place in the thread are columns of `tenant.inbox_messages` (migration `3618_inbox_messages_sender`), since a stored message keeps no payload. Rows from before that migration prove nobody.
- A person's reply from Meta's own app holds the lead when `handoff.providerInboxTakeover` is on (the default), applied once by its time.
- A message Meta delivers on `standby` (another app controls the conversation) is stored but starts no AI turn.
- The website chats of a tenant share at most half of its daily AI requests (`WIDGET_AI_SHARE`, `inbox/limits.ts`).

## Speed and data-loss repairs (track TPERF)

**The field body in the API form.** `fieldBodySchema` in `packages/api-contract/src/schemas/config.ts` is the form of a field as `builder.draftGet` and `builder.draftApply` carry it. It lacked `unique`, `onDelete` and `autoNumber`, so reading a draft and writing it back dropped them. It now names them (`@erp/config` still judges the content). `packages/api-contract/test/body-members.test.ts` keeps the API form in step with `@erp/config`: every member of every strict body form (field, record type, navigation item, page head, role, theme, one nested level included) must be named in the API form, and a full body of each kind must come back unchanged. A new member in `@erp/config` fails that test until the API form names it. `packages/server/test/procedures/builder-field-round-trip.test.ts` round-trips every field type with every setting.

**Candidates from a read condition.** In `packages/records/src/store/index-plan.ts`, `scopeStepOf(type, rule)` gives index candidates only when all of these hold: `RECORD_INDEX` is not `off`; the read rule has `allow: true` and a `when`, and no `via` member; `parseExpr(when)` succeeds; one part qualifies (the root, or a direct argument of a root `and`; the first that qualifies counts): an `in` or `eq` of `{ field }` against UUID `{ value }` entries, or an `or` whose every argument is such an `in` on the same field; the field is in the type, has type `orgUnit`, is flagged `indexed: true` and uses the column `v_id`; and the field's state row is `ready`. Everything else (`not`, `ne`, a field or variable on the other side, another field type, nested `or` or `and`, a `via` branch) gives no candidates and the read runs as before. `list` then runs a probe, and a lookup or a stream walk. Every row found this way still passes the whole read condition and row-level security: the index only narrows which records are tested, never what is allowed. Tests: `packages/records/test/scope-index` (agreement with `RECORD_INDEX=off`, no leak of a hidden field, the plan). The benchmark is `pnpm kpi:k3 --scoped`, which writes `docs/acceptance/k3-scoped.json`.

**The K4 comparison.** `tools/kpi/k4-compare.mjs` runs K4 on a base commit and on this tree in alternating rounds on the same machine and writes `docs/acceptance/k4-vs-base.json`. `latencyBy` (`tools/rehearse`) gives the latency per phase, per operation and per build, and the pooled steady requests. The level rule: the limit is 600 ms when the base median is at most 600 ms, and `round(1.1 x)` of the base median above it; the verdict is `at level` when the head median is within the limit and no head run missed K4's own target; `specTargetMet` is false when the level was reached only through the 1.1 times rule. TPERFS04a measured main with T12C against `42269c6` over 8 runs of each tree and found no cause; TPERFS04b therefore changed no code and only recorded that decision and a new series.

**Closed test tenants are deleted.** `tools/db/prune-test-tenants.mjs` (and the test setup, `tools/db/global-setup.mjs`) now delete closed test tenants, oldest first, through `tenant_fn.purge_tenant` in every tenant database and `deleteTenant`. Its guard, `assertLocalTestDatabases`, refuses and deletes nothing unless every database URL and `PGHOST` name a local host and a test database; a hosted URL gives exit 1.

## The layout of the test run (track TVSP)

**Three projects.** `vitest.config.ts` runs the node packages and `tools/` in two projects with the same environment (`node`, `.env.test`) and global setup: `node-isolated` keeps Vitest's fresh module context per file, `node` shares each worker's modules between files (`isolate: false`), so a file there does not import the server's module graph again. A file goes to `node-isolated` when `nodeIsolationReasons` finds a reason in it or in a local file it imports (module mocks, env and global stubs, `process.env` writes, working-directory changes, fake timers, spies, module-state seams, process listeners, the isolation and permission suites) or when `MODULE_STATE_FILES` names it. The other packages and the apps stay in `browser` (happy-dom). The reasons found per file are kept in `node_modules/.cache/erp-vitest-isolation.json` by size and change time, so loading the configuration stays fast.

**Order and workers.** `SlowFirstSequencer` orders every project's files together: shared before isolated, each group together (a shared worker is kept only while the next file is a shared one; the shared files then run while the run's own tenants are few, which the tests that walk every active tenant need), failed first, then the longest by the durations of earlier runs (a file that moved between the node projects keeps its duration), a file without one first by size; `--sequence.shuffle` gives an order drawn from `--sequence.seed`. `maxWorkers` is `workersFor(availableParallelism())`: one worker per CPU but one (the CPU left over is PostgreSQL's, on the same machine in verify and CI), at least one, under `pnpm test:split` too ("TVSP close" in `docs/DECISIONS.md`).

**The global setup.** `tools/db/global-setup.mjs` runs once per vitest process however many projects name it (`onceForAllProjects`) and leaves nothing running behind it. Its upkeep holds PostgreSQL advisory locks (`TEST_LOCKS` of `tools/db/lib.mjs`, two-key form): the prune of tenants, job pointers and scratch queues a transaction lock each, the delete of closed tenants a session lock (the setup skips the delete when another process holds it; `deleteClosedTestTenants` otherwise waits), the scratch template a session lock in the `postgres` database. The delete works on groups of 100, four tenants at a time, each still with its own `purge_tenant` calls and `deleteTenant`.

**The scratch template.** The setup builds `erp_tpl_<16 hex>` (a SHA-256 of the migration files and the migration runner) once: a database migrated with every URL of the local `test` target pointed at it, then closed to connections. Templates of other migrations are dropped. Test helpers that need a fully migrated scratch database copy it with `createFromScratchTemplate` (`create database … template …`, about 0.2 s instead of about 1.9 s) and migrate only when it is missing; helpers of partial databases still migrate.

## pnpm verify under its limit (track TVSP)

This section supersedes the "about three minutes" row of `pnpm verify` in the commands table of section 16 (that row is left as it was). `pnpm verify` runs inside 1,000 s on a 4-CPU machine (acceptance suite `verify` of `tools/accept/suites.json`); the last three runs read 682.3 s (cold), 704 s and 677.4 s (`docs/KPI_LOG.md`, KVSP1) with one worker per CPU; with one CPU left to PostgreSQL (`workersFor`, "TVSP close" in `docs/DECISIONS.md`) a 4-CPU verify read 898.3 s (973.0 s with the typecheck cold) and a 2-CPU one 2,601.8 s.

- **Phases and lanes.** `tools/verify.mjs` defines the phases (`ensure`, `typecheck`, `lint`, `check`, `test`) and takes its lanes from `lanesFor(availableParallelism())` of `tools/verify-run.mjs`: from three CPUs `[typecheck, lint, check]` and `[test]`, on two CPUs or fewer one lane `[typecheck, lint, check, test]` (the tests' one worker and PostgreSQL take both CPUs). `ensure` (`node tools/db/ensure.mjs`) runs alone first, then the lanes run beside each other (the phases of a lane in turn). `tools/verify-run.mjs` is the runner: a phase running beside others is buffered and printed in one block, the `test` phase streams, the first failure prints `verify: FAILED at "<label>"` (phases failing within a short settle time are named too) and every other running phase is stopped with its whole process tree. `node tools/verify.mjs --only <phase>` runs `ensure` and that one phase. Tests: `tools/test/verify-runner.test.ts`, `tools/test/verify-no-browser.test.ts`; `node tools/checks/verify-selftest.mjs` proves that a broken file in each phase makes verify fail at that phase.
- **`.tmp/verify`.** Emptied when verify starts; the `test` phase writes vitest's JSON report to `.tmp/verify/vitest.json`. It is what the count guard reads.
- **Vitest layout** (`vitest.config.ts`). Node packages and `tools/` form three projects with the same environment and global setup (`tools/db/global-setup.mjs`): `node` (shared worker modules, `isolate: false`) takes every file that undoes what it changes; `node-isolated` (fresh module context per file) takes the files named by `nodeIsolationReasons`, minus what a file undoes itself (`UNDOABLE_REASONS`, with `KEEP_ISOLATED_FILES`) and the isolation and permission suites (`ISOLATED_SUITES`); `node-alone` (`ALONE_FILES`, `maxWorkers: 1`) runs the few files that must run alone, after the others. The `browser` project (happy-dom) takes the other packages and the apps. `maxWorkers` is one per CPU but one, at least one (`workersFor`), also under `pnpm test:split`: GitHub's verify runner has 4 vCPUs, and one worker per CPU beside PostgreSQL failed a 5 s and a 10 s limit there. A sequencer (`SlowFirstSequencer`) starts the shared files first and the slowest of every project first. The pool is Vitest's default process pool; the global setup builds one migrated scratch database template (`erp_tpl_<hash>`, `buildScratchTemplate`) that test helpers copy with `createFromScratchTemplate`, and `tools/db/prune-test-tenants.mjs` deletes closed test tenants. Tests of the layout: `tools/test/vitest-projects.test.ts`.
- **`tools/test/count.mjs`.** The test-count guard: `--write`, `--show`, `--compare <baseline> <reports>` (every baseline test present by file and full name, none newly skipped or failed; the added tests are listed), `--moves`, `--slowest <n>`. The baseline is `tools/test/count-baseline.json`; tests in `tools/test/count.test.ts`.
- **`tools/test/under-load.mjs`.** Runs one named test again and again while typecheck, lint, check and the whole vitest suite run beside it, and counts a run only when the test passes in under 5,000 ms (KVSP3); tests in `tools/test/under-load.test.ts`.
- **The licence check's engine.** `tools/checks/licences.mjs` reads every installed package from one `pnpm ls -r --depth Infinity --parseable` pass and follows `dependencies`, optional dependencies and peers from each workspace project (the proof is in `docs/DECISIONS.md`, TVSPS03); results are cached in `node_modules/.cache/erp-licences`.

## Every sign-in method (track T05)

Design: `docs/design/part-05.md`; library facts: `docs/research/sign-in-methods.md`; threat model:
`docs/THREAT_MODEL.md`, "Sign-in methods (track T05)". Everything below is the code as built; where
a library fact failed, the fallback is named. Section 11 above describes the older shape; this section
replaces its statements where they differ.

**Switches.**

- `SIGNIN_METHODS` (environment): a comma list of `password`, `passkey`, `totp`, `google`,
  `microsoft`. Unset or empty: the deployment is dormant and sign-in is the emailed code only, as
  before. An unknown name throws (`deployedMethods`, `signin-methods.ts`); `google` or `microsoft` without
  both client id and secret is dropped with a warning; `assertSigninConfig` (`signin-providers.ts`)
  also warns at start-up when `SIGNIN_METHODS` is set without `totp`; the
  local-only settings `GOOGLE_OIDC_DISCOVERY_URL` and `MICROSOFT_AUTHORITY` also make the client API
  refuse to start outside a local environment.
- `BUILT_METHODS` (`packages/server/src/auth/signin-methods.ts`): what the code can serve. A name in
  `SIGNIN_METHODS` that is not built is dropped with a warning. `deployedMethods()` is the two
  together.
- Feature keys `signin.methods` (a tenant's host accepts the deployed first factors) and
  `signin.policy` (the tenant's stored policy row counts). Both start off. With neither, a tenant
  stays on the emailed code.

**`effectivePolicy(row, features, deployed)`** (`packages/server/src/auth/signin-policy.ts`) is the
one function that says what a host accepts:

| Host | Features | Result |
| --- | --- | --- |
| platform address | (none) | deployment dormant: legacy (emailed code, 30 days). Otherwise `email-code` plus the deployed first factors, default limits, second factor optional |
| tenant host | neither key | legacy policy |
| tenant host | `signin.methods` only | default policy; methods cut to `email-code` plus the deployed first factors |
| tenant host | `signin.policy` only | the stored row, cut to `email-code` alone (no first factor is deployed for it) |
| tenant host | both keys | the stored row, cut to `email-code` plus the deployed first factors; an empty result becomes `email-code` |

`required` second factor falls back to `optional` unless `totp` or `passkey` is deployed. The method
cut is the pure `acceptableFirstFactors`; `survivesMethodCut` applies it to a session (T05S14a F1):
`signinSwitchedOff` in `auth/index.ts` makes `rpc.ts` answer 401 for a session proven only by a method
that was since switched off (or whose tenant lost `signin.methods`), without an extra statement. The
row is kept: switching the method back on revives the session within its own limits. A support
session is never cut. The part of the policy kept in the tenant's row is applied by
`signin_sessions_apply_policy` after `signin.policySet` (outbox event `signin.policy_changed`,
`packages/server/src/cron.ts`).

**The session.** Each `auth.session` row carries `methods`, `authenticated_at`, `remember`,
`idle_seconds`, `absolute_expires_at` and `pending`; null columns of a row from before the release
read as `email-code`, 30 days idle, remembered (`NULL_*` in `signin-session.ts`). No request input
reaches these columns except `x-erp-remember`, which only selects one of two limits the policy
offers. The library's renewal is off (`disableSessionRefresh`): `platform_api.signin_session_touch(token)`
is the only thing that extends a session, to `least(now() + idle_seconds, absolute_expires_at)`,
and only when less than 90 percent of the idle limit is left, so an ordinary request costs no extra
statement (a test counts them). The cookie lasts 90 days and is never set again; a browser whose
cookie came from before the release loses it 30 days after the library last set it (the session row
itself is kept). So "nobody is signed out at the release" holds for the rows, not for a cookie that
ages out. Support sessions are outside the policy and never extended.

**Hand-off with a carried proof.** `signin_handoff_create` stores the calling session's `methods`,
`authenticated_at` and remember choice with the hand-off; `signin_handoff_proof` reads them after
`handoff_redeem`. The redeeming host accepts it only within its policy and limits (`handoffRefusal`,
`auth/handoff.ts`), keeps the carried sign-in time, and a hand-off made before the release carries no
proof and is read by the null rules of design 3.1 (the case of `signin-handoff.test.ts` named below). `signup.status` uses it with `founderProof` (applied only while the
workspace has no stored policy, T05S14a F2). Through the hand-off there is no enrolment-only session:
`tenants.handoff` answers `SIGNIN_REQUIRED` (`reason: 'second-factor'`).

**The router.** `authRouter` (`auth/router.ts`) forwards a request to the library only when three
conditions hold: its method and exact path are in `AUTH_ALLOWED`; the path is not in
`AUTH_PLATFORM_ONLY` or the host is the platform address; and the method the route belongs to
(`AUTH_ROUTE_METHOD`) is in `deployedMethods()` and, on a workspace host, is in that workspace's
policy. Everything else under `/api/auth` is 404. The session hook derives the method from the
route (`ROUTE_FIRST_FACTOR`, `CALLBACK_PROVIDERS`, `methodsOfRoute` in `signin-session.ts`).

**Rules.** R-A: a person who has an authenticator gets a session only from a passkey, or from the
emailed code or password followed by the authenticator or a backup code, on every host whatever the
switches say; a Google or Microsoft sign-in by such a person is refused naming the other methods.
`getSession` has a second layer (a session without a second factor of a person who has one is
absent); enrolling ends the person's other weak sessions. R-B: on a workspace that requires a second
factor, a person without an authenticator gets an enrolment-only session (`pending = 'second-factor'`)
and every procedure answers `SIGNIN_REQUIRED` until the first correct code replaces it. `SIGNIN_REQUIRED`
(403, `packages/api-contract/src/errors.ts`) has reason `second-factor`, `fresh` or `policy`.

**Procedures** (`packages/server/src/procedures/signin.ts`, contract `signin.ts`): `signin.policyGet`,
`signin.policySet` (with `dryRun` count; step-up by `assertFreshSignIn`, 15 minutes),
`signin.sessionsEnd`, `signin.account`, `signin.devices`, `signin.deviceEnd`,
`signin.devicesEndOthers`; `GET /api/signin/options`; `me.get` carries `signIn` (optional).
Staff: admin `signin.authenticatorRemove` (`packages/server-admin/src/procedures/signin.ts`), for
`tenants.write`, removes a person's authenticator and all their sessions and emails a notice. Staff
passkeys replace the email code and authenticator code and write the mark; `staffAuthRouter` gates
the passkey routes before the library (T05S10, F4).

**What differs from section 11.** The client instance also has the two-factor, passkey and
`genericOAuth` plugins and email-and-password with sign-up off. Google is `genericOAuth` with id
`google` (fact L9 held). Microsoft is the L10 fallback: library fact L10 failed (the built-in
provider decodes the identity token in the code flow without checking `tid` against the issuer or
the signature), so Microsoft is a `genericOAuth` provider `microsoft` with fixed addresses under
`MICROSOFT_AUTHORITY` and our own `getUserInfo` that verifies the token. No provider token is stored.
`/sign-in/email-otp` starts the authenticator challenge (step cookie `erp.signin_step`) for a person
with an authenticator. A session the library replaces (enrolment, removal) keeps the old row's tenant
and host. `AuthSession.token` is server-side only. A support session has `methods = {support}`.

**Stand-in.** `tools/idp-mock` (port 12112, started by `tools/dev/stack.mjs`) answers as Google and
Microsoft do, signs with a key made at start, and takes `POST /control/next` and `/control/reset`.
Passkeys in tests use `webauthn-fake.ts` (server) and Chromium's virtual authenticator.

**Release order.** The migrations are additive. The two directions that matter are proved by
`packages/db/test/signin-release-order.test.ts` (old code against the new database) and the legacy
hand-off case of `packages/server/test/auth/signin-handoff.test.ts` (an old hand-off redeemed by new
code). They are not proved by K4: its rehearsal builds old and new code from the same tree, so K4
shows only that no request fails during the upgrade. `signin-existing-sessions.test.ts` proves rows
shaped as before stay valid.

**Deferred.** No sign-in screen is built (client sign-in pages, account page, policy settings page,
admin passkey button, catalog texts, browser specs): `autobuild/UI_DEFERRED.md`, the T05 rows. The
procedures and routes they call exist and are tested at API level.

## Staff scripts: sandbox, SDK and tables (track T19A)

Track T19A builds what runs a staff script: the types authors use, the runtime, the compiler, two sandboxes and the
tables. It builds no screen and no staff procedure (those are T19B and T19C). Where the code differs from
`docs/design/part-19.md`, this section follows the code.

**Packages.** `packages/script-sdk` holds the types (`src/index.ts`: `SDK_VERSION`, `Json`, `ScriptApiError`, the
context), the four example scripts in `examples/` (type-checked by `pnpm typecheck`), `src/runtime.ts` (`runtimeFiles()`)
and the runtime files in `runtime/`. `packages/script-sandbox` holds `compileScript`, the limits, `sandboxFromEnv`, the
local and Cloudflare sandboxes and, at `./testing`, the stand-in for tests. The dependency rules are in section 2.

**The runtime.** `runtime/core.mjs` is plain JavaScript used by both sandboxes, so a test against the stand-in tests the
code that runs at Cloudflare. It builds `ctx`, wraps `fetch` (the fetch guard: only the run's API base is reachable,
every call is counted, `redirect: 'manual'` and any 3xx or opaque redirect answer is refused, a call after the run ended
is refused), captures `console.*` and `ctx.log`, enforces the output size and loads the script with the literal
`await import('./script.mjs')`. `worker.mjs` is the Workers entry; `node.mjs` the stand-in's entry (one JSON request on
standard input, one JSON answer on standard output; invalid input answers `bad_request`). `core.d.mts` declares the
exports of `core.mjs` for TypeScript tests; it is types only and is never uploaded. `worker.mjs` runs one run at a time
per isolate: a run holds the isolate until it settles or until its `wallMs` plus 1 s has passed (not an endless queue).
When runs overlap, `core.mjs` restores the global `fetch` and the console only if they still hold its own guard and log
capture. Module state of an isolate persists between runs of one script version, so nothing secret is kept in it.

**Limits** (`src/limits.ts`): defaults `cpuMs` 200, `wallMs` 10,000, `calls` 50; ceilings 5,000, 15,000 and 200
(`effectiveLimits` clamps what a version stores); fixed: 128 MB memory, 1 MB input and output, 200 log lines of at most 2
kB and 16 kB in all, source 100 kB, compiled 200 kB. A run's end is `ok`, `error`, `timeout` or `limit`; limit codes
include `limit_calls`, `limit_memory` and `output_too_large`.

**The compiler** (`compileScript`, `@swc/core`): refuses with diagnostics `import_not_allowed` (any import but `import type
... from '@erp/script-sdk'`), `dynamic_import` (`import()`, `require(`), `export_shape` (anything but one `export default`
of a function), `eval_not_allowed` (`eval`, `Function`), `too_large`, and `syntax` for a parse error; then transforms to
ES2022. Line and column of each diagnostic are 1-based and counted in UTF-16 code units, for syntax errors too. No type
check at publish.

**`sandboxFromEnv`** picks one of three kinds from `SCRIPT_SANDBOX`: unset gives `unavailable` (every call fails with
`SandboxUnavailableError`, code `sandbox_unavailable`: fail closed); `local` gives the stand-in and throws
`ScriptSandboxConfigError` unless `APP_ENV` is `development` or `test` and `VERCEL_ENV` is unset or `development`;
`cloudflare` gives the adapter and checks its five variables at the first use, not at construction. An unknown value
throws. The local stand-in writes `core.mjs`, `node.mjs` and `script.mjs` under `SCRIPT_SANDBOX_DIR/<name>/` and spawns
Node with the permission flag, `--allow-fs-read` for that folder, a 128 MB heap and a wall-clock kill; it is not a
security boundary.

**The Cloudflare adapter** (`src/cloudflare.ts`) uploads a version with a PUT to
`/accounts/<id>/workers/dispatch/namespaces/<namespace>/scripts/<name>` (multipart: `metadata`, `worker.mjs`, `core.mjs`,
`script.mjs`; Logs and Logpush off), removes it with DELETE (404 is success) and sends each run, signed with
`SCRIPT_DISPATCH_SECRET` (`x-erp-dispatch`, the format of the webhook signature), to the dispatch Worker. Redirects are
never followed; 5xx, 429 and network failures are `SandboxUnavailableError`. The Worker sources are in
`tools/script-sandbox/cloudflare/`: `dispatch.mjs` (checks size and signature, then runs the user Worker with the run's
limits) and `outbound.mjs` (lets a script reach only its run's own API host); the owner deploys both
(`docs/HUMAN_TODO.md`, 9.T19A-2). Tests use `packages/script-sandbox/test/fake-dispatch.ts`.

**Tables.** `platform.scripts` and `platform.script_versions` hold scripts and their immutable versions;
`platform.script_tenant_policy` the per-tenant rules; `platform.script_settings` the platform-wide settings (no tenant
column); `platform.script_deployments` where a version is deployed; `platform.script_operations` the staff operations
log. The tenant side reads them only through `platform_api.script_run_target(tenantId, scriptId, key)` and
`platform_api.scripts_of_tenant(tenantId)`, which never return code. `tenant.script_invocations` holds one row per run; a
run token (`erps1_...`) is kept as a hash on that row and dies with the run.

**For T19B (hosting the staff side).** `@swc/core` is a native package: a hosted bundle of `@erp/script-sandbox` must keep
it external (installed beside the bundle, not inlined). `runtimeFiles()` reads the files of `packages/script-sdk/runtime/`
from next to the package at run time: a bundle must ship those files with it.

Proof: `pnpm test packages/script-sdk packages/script-sandbox tools/script-sandbox` (10.8 s), the suites
`script-sandbox:compile` and `script-sandbox:limits`, and `pnpm test:live scripts` (needs a Cloudflare account).

## Live updates: the change feed (track T06A)

With the feature key `changes.feed` a browser hears of other people's changes within about 15
seconds, without a reload and without a read of the tenant database on an idle poll. The key is
off, in no plan; with it off nothing described here runs in the browser. The tables and the write
are always there (the log is written for every tenant, so switching the key on needs no backfill).

**Tables (migration `0600_change_feed`).**
- `tenant.change_log`: one row per record change (`created`, `updated`, `deleted`, `restored`;
  type id, record id, `version`) or per subject (`kind = 'subject'`, a `subject` text of the form
  `^[a-z][a-z0-9_.]{0,39}$`, optional `user_id`), with `txid` (the writing transaction's number) and
  `at`. Never a field value. It is a ring of 16 list partitions in schema `feed_part`, chosen by
  `feed_part` slot = day number mod 16 (column `slot`, default from the clock). Primary key
  `(tenant_id, slot, id)`, protected with `tenant_fn.protect`; `erp_client` and `erp_admin` can
  insert and select, never update or delete.
- `feed.ticks` (`slot` = hour number mod 4, `txid`, `tenant_id`, `at`): one row per committed
  change of a tenant, in 4 partitions. It has no tenant-isolating row-level security on reading, on
  purpose: the process reads the heads of every tenant of a database in one statement with no
  tenant set (`readFeedHeads`), which is what keeps an idle poll free of tenant statements. It holds
  only tenant ids and transaction numbers, so a reader learns that a tenant wrote, never what.
  Row-level security applies to inserting: a row must name the caller's own tenant, the
  transaction's own `txid` and the current slot, so a tenant cannot forge another's tick.
  Pinned by the K1 cases of `packages/server/test/isolation/changes.test.ts`, and recorded as
  FD-1 to FD-8 in `docs/THREAT_MODEL.md`.
- `tenant.change_feed_epoch` (one row per tenant, `epoch` starting at 1): written only by the
  migrator role through `commitChange` (`bumpFeedEpoch`); clients cannot write it.
- `feed.expire()` (security definer, `lock_timeout` 1 s) empties the two slots ahead of today
  (log) and of this hour (ticks), so the ring keeps 14 days of log and 2 hours of ticks. The
  job `feedExpireJob` (`packages/server/src/feed/expire-job.ts`, in `jobs` of
  `packages/server/src/cron.ts`) runs it every 10 minutes.

**Writing.** `writeFeed` in `packages/db/src/write-path.ts` runs inside `commitChange`, after
`writeOutbox`, in the same transaction, and writes the record rows of events whose topic is
`record.created|updated|deleted|restored` and whose payload carries the UUID strings `typeId` and
`id`, one row per event with a `feed: { subject, userId? }`, and exactly one `feed.ticks` row, in
one statement. A malformed `feed` throws `InvalidChangeError` and nothing is stored. Nothing else
writes either table.

**Reading and the epoch** (`packages/db/src/change-feed.ts`). `readChanges` reads the rows of a
tenant above a transaction number (at most `FEED_ROW_LIMIT` 2,000), `readFeedHeads` reads the
ticks of a whole database with no tenant set, `bumpFeedEpoch(tenantId)` raises the epoch. After
every restore or failover `pnpm feed:reset -- --all` bumps every tenant's epoch
(`tools/db/feed-reset.mjs`; `pnpm rehearse:restore` checks it).

**The cursor** is text: `v1.<database id>.<epoch>.<txid>.<issued at, seconds>` (at most 120
characters, `packages/server/src/feed/cursor.ts`). It is neither secret nor signed: a forged one
only makes the server read older rows of the caller's own tenant, filtered by the caller's own
rights. **Reset rules:** an unreadable cursor, another database id, another epoch, a cursor above
the database's horizon, or one issued more than 13 days ago gives `reset: true`, empty lists and a
new cursor at the present horizon, and the browser re-reads everything on screen. The first poll
(no cursor) is not a reset.

**`changes.since` and `visibleChanges`** (`packages/server/src/procedures/changes.ts`,
`feed/since.ts`, `feed/filter.ts`). The procedure names the feature key `changes.feed` and is a
read. The answer is `{ cursor, reset, all, partial, types, subjects, versions… }`. Rules of
`visibleChanges`: a record type is named only to a caller whose policy allows `read` on it; ids
are named only after `getMany` of the caller's own store returned them (so row rules and hidden
fields apply), at most `FEED_IDS_MAX`; when some ids are not visible or there are too many,
`partial: true` tells the browser to re-read the type's lists; above 2,000 rows `all: true`
re-reads everything; subject rows are listed for everyone (no `user_id`) or for their user only.
The reserved subject `feed.all`, written for a tenant restore (`swap.ts`), makes the answer `all`.
The rule is in `docs/contracts/permissions.md` §5.2 and `tenancy.md` §5.1.

**The answer from memory** (`packages/server/src/feed/heads.ts`, `since.ts`). `FeedHeads` keeps, per
database id, `base` (the lowest transaction number it has seen), the horizon and the head of every
tenant, refreshed by `fresh` at most once a second and only when a poll asks. `changes.since`
answers with no tenant statement when: no preview header, the cursor is readable, of this database
and issued 0 to 300 s ago (the 300 s rule), the user's versions are remembered (`FEED_VERSIONS_MAX`
10,000), the cursor's `txid >= base`, the tenant's head is below the cursor, the epoch is the
remembered one (kept 60 s) and the versions have settled. Anything else takes the database way.
The procedure is the only one with `access: 'lazy'` in `ProcedureMeta`
(`packages/api-contract/src/meta.ts`): the middleware skips `withAccess` and gives the handler
`ctx.buildAccess()`, run only on the database way; a lazy procedure may have no grant, must be of
scope `tenant` and must be in `LAZY_ACCESS_PROCEDURES` (checked when the stage is made). The
memory answer carries the remembered `permissionsVersion` and `configVersion`, so a role change is
seen at the next tick. **Usage exemption:** `changes.since` is not counted as a request by the
usage and limits code (`background/usage`), as it would otherwise count every idle poll.

**Totals memory** (`packages/records/src/store/totals-memory.ts`, `totals.ts`). `records.totals`
keeps a computed total for at most 60 s (`ttlMs`), at most 2,000 entries, and drops it once the
tenant's head moved and the entry is 5 s old (`minMs`). Equal requests in flight share one
computation. The key is `<tenant>:<type id>:<configuration version>:sha256(canonical JSON)` of the
filter, the compiled read condition, columns, group key, measures, bound parameters, caps and the
sorted hidden fields, so a total is shared only between callers with the same access rule and
hidden fields, per tenant and record type. Only `withAccess` gives the memory, only with
`changes.feed` on and never for a preview or a job. `records.totals` takes `fresh: true`, which
computes anew (the browser sends it within 5 s of its own write and on the settle re-read).

**The browser** (`packages/runtime/src/data/feed.ts`, `cache.ts`, `RuntimeDataProvider.tsx`).
`startFeed` runs the poller, which polls every 60 s, every 15 s while the user gave input in the
last 2 minutes (key, touch, scroll); none while the tab is hidden, and one at once when it shows
or the network returns. After errors in a row the wait is 30, 60, then 120 s, each with ±10 %
jitter. `FEED_POLL_SECONDS` of the server (default 15, never below 15) lengthens the period.
`NOT_FOUND`, `FORBIDDEN` and `UNAUTHENTICATED` stop the feed and bring back the old 30-second
polling. One tab per profile, tenant and user polls: the others ask for the Web Lock
`erp.feed.<tenant id>.<user id>` and hear the answers on a `BroadcastChannel` of the same name; if
either is missing a tab polls alone. **Answer rules:** the named type's lists, totals and records
whose ids are named are re-read; with `partial` every record of the type on screen; types named by
`dependentsOf` too; a total at most once per 60 s; in a hidden tab queries are only marked old and
are re-read when the tab shows; `all` and `reset` re-read everything on screen. While the feed is
on, the 30-second interval and the re-read on focus are off, and `me.get` is read every 300 s or
when an answer carries another `configVersion` or `permissionsVersion`. `useFeedSubject(subject,
onChange)` and `onFeed(listener)` (exported from `@erp/runtime`) let other code hear subjects.

**The feature key `changes.feed`** is in `FEATURES`, off, and in no plan; staff add it to plans
in the admin app (Plans). Test plans leave it out.

**Readings** (`pnpm kpi:feed`, `tools/kpi/feed.mjs`, rows in `docs/KPI_LOG.md`, entries in
`autobuild/kpi.json`; the targets of design part 6 section 9): KFD1 a change is in the next poll
(p99 from commit to the poll that named it, 99 % in time); KFD2 no change missed or delivered twice
over 50 pollers and 20,000 changes with transactions held up to 20 s; KFD3 0 tenant statements
and 0 writes over 1,000 idle polls; KFD4 p95 of a poll over 50,000 new rows; KFD5 one computation
for 500 equal totals requests. The isolation side is measured by K1 and the permission side by K2.

## AI replies and takeover in the inbox (track TINB3)

Track TINB3 lets the inbox answer customers with an AI model and lets members take a conversation over and give it back. Spec: `autobuild/SPEC.md` QINB.40 to QINB.53; design `docs/design/part-36.md` D12 to D14 and section 5. It extends the TINB inbox ("Unified inbox (track TINB)") and builds on main's pieces instead of a second copy: the AI SDK adapter `runModelSteps`, the daily AI counter of `ai.ask`, `queueOutbound`, the job worker's retry-after, the notifications. The `docs/DECISIONS.md` lines "TINB3 (15 December 2026)" record each "reuse existing X instead of port". The section 10 rows of the procedures (`inbox.ai.settings`, `inbox.conversations`, `inbox.messages`) are written already; this section adds prose only. The screens are not built (`autobuild/UI_DEFERRED.md`, "Track TINB3").

**The turn.** One turn is one AI SDK `generateText` with the turn's three tools and at most six steps (`INBOX_MAX_STEPS`), run through `runModelSteps` of `packages/server/src/adapters/model.ts`; there is no own agent loop. `inboxModelTurn` (`packages/server/src/inbox/ai/model.ts`) counts the turn before the model is asked, on the counter `ai-requests:<tenant>:<UTC day>` of `ai.ask` (`countDaily` and `DEFAULT_DAILY_REQUESTS` of `packages/server/src/ai-limit.ts`, limit `limits.aiRequests` from the tenant runtime), so the two features share one daily allowance; past it the turn throws `InboxAiLimitError` (code `ai_limit`) and the model is not asked. Each turn that reached the model writes one `ai_requests` and its tokens as `ai_tokens` usage, also on failure. It is never called inside a transaction. The three tools (`packages/server/src/inbox/ai/tools/definitions.ts`) are `end_conversation`, `handoff_to_human` and `mark_not_a_fit`; each maps to an action the reply commit applies. `turnTools(actions, extra)` accepts an `extra` tool set that cannot replace a kept tool.

**The prompt.** `inbox/ai/prompt/` (ported, `THIRD_PARTY.md`) builds the system prompt from the tenant's AI settings (persona, hours, prices, topics to avoid, handoff rules, playbook), the situation and the hints. The customer's text is data: it goes only into the conversation messages, never into the system prompt, and the injection cases of `packages/server/test/inbox/ai/injection.test.ts` prove that an instruction in a message does not change the rules. The lead's context (its other conversations and fields) is read through `inboxRecords` and `leadTimeline`, so hidden fields stay hidden.

More precisely (review of TINB3S12): the lead's context is read with `leadTimeline` through the inbox's system store (`inboxRecords`, which answers only for the three bound types): the lead's messages across its conversations (at most 30, QINB.53), its name and its channels. No other field of the lead reaches the prompt; its email address and phone number serve only the guard's `private_data` check.

**The guard.** `inbox/ai/guard/` parses the model's answer into messages and checks it before anything is sent. A failing code makes the reply fail: nothing is sent and the conversation is handed over. The failing codes are `prompt_leak`, `too_long`, `too_many_messages`, `too_many_questions`, `banned_phrase`, `price_not_allowed` and `private_data`. The repair codes pass the reply after the guard changed it: `replaced_with_fallback`, `link_removed`, `markup_removed`, `emoji_removed`, `disclosure_added`, `opening_added`, `quick_replies_trimmed`, `subject_removed`. Only the bare codes are stored (`inbox_ai_turns.guard_codes`), never text.

Correction (review of TINB3S12): `replaced_with_fallback` is a failing code, not a repair code (`GUARD_CODES` of `guard.ts`; the guard fails with it when no message is left). The source sent a stand-in reply there; this inbox hands over instead.

**The job `inbox.reply`.** Queue `interactive`, feature `inbox.ai.reply`, on the event `inbox.message.stored` and on the topic `job.inbox.reply { conversationId }`. Gates read from the thread row (channel `ai_mode` not `off`, AI settings on, not paused, `message_seq` above `handled_through_seq`); a 5-second debounce is answered with `{ again: { afterSeconds } }` of `@erp/jobs`; the claim sets `reply_lease_until` 60 seconds ahead where no live lease is held (`REPLY_LEASE_SECONDS`); the context is read with no transaction open; one model turn (15 s budget) and the guard; then one transaction through `queueOutbound(..., { within })` that checks the pause and `handled_through_seq` again and writes the `inbox_ai_turns` row, so a member's message that arrived during the model call wins. In mode `draft` the message is stored as an outbound `draft` row that a member approves or discards; in `auto` it is queued for the `inbox.send` job. The sweeper repairs a turn whose message row has no record.

**Pause encoding.** `tenant.inbox_threads.ai_paused_until` is null (not paused), a future time (paused until then; a past time counts as not paused, so the idle release is the clock running out and needs no job) or `'infinity'` (paused until a member releases it). `ai_paused_reason` is `member`, `provider` or `ai`; `ai_paused_by` is the member for `member`. A hold covers every open thread of the lead (`pauseLead`, `releaseLead`, `leadPaused` in `inbox/handoff/locks.ts`). The AI's own handover (`handOver` of `reply/commit.ts`) holds until released (`'infinity'`, finding F-36).

More precisely (review of TINB3S12): when `handOver` meets a live hold of a member or of the provider's app, that hold keeps its reason and member and only gets the end `'infinity'`, so it is never turned into the AI's own. That is finding F-36: the send-time withhold ignores an `ai` hold, so turning a member's hold into the AI's would let an AI message queued before the takeover go out.

**The provider signal and the send-time withhold.** A reply written in the provider's own app (`applySignals`) and a member's message (`queueOutbound`) hold the lead. The send job withholds an AI message before its first part when the lead is held by a member or provider or the identity opted out: the row becomes `skipped` with `takeover` or `opted_out`, in one change that locks the thread row, so a reply already queued never goes out after a takeover.

**Opt-out.** The ingest records the STOP and START words of `settings.optOut` (`inbox/handoff/opt-out.ts`); after STOP the AI is silent for that identity, the reply job answers once (author `system`), and START lifts it.

**The notification kind `inbox.handoff`** (feature `inbox.ai.reply`): sent for every AI handover to the conversation's assignee when they may read it, else to members with the update right whose own store answers the conversation (at most `MAX_RECIPIENTS`); and once a UTC day, with reason `ai_limit`, when the daily limit stopped a turn. The notification holds the conversation's id only.

**Tables.** `3620_inbox_ai.sql`: `tenant.inbox_settings.ai` (the settings JSON, at most 16,384 bytes, checked by `inboxAiSettingsSchema`), `tenant.inbox_channels.ai_mode` (`off`, `draft`, `auto`) and the columns `ai_paused_until`, `ai_paused_by`, `ai_paused_reason`, `reply_lease_until`, `handled_through_seq` of `tenant.inbox_threads`. `3621_inbox_ai_turns.sql`: `tenant.inbox_ai_turns` (one row per model turn: `conversation_id`, `seq`, `task` `inbox.reply` or `inbox.leads`, `outcome`, `tokens`, `model`, `prompt_version`, `guard_codes`, `message_id`), primary key from `tenant_id`, protected, holding no conversation text.

**Procedures.** Six, all feature `inbox.ai.reply`: `inbox.ai.settings.get` and `.set` (grant `customize`); `inbox.conversations.takeOver` and `.release`, `inbox.messages.approveDraft` and `.discardDraft` (no grant; the caller must read the conversation through `ctx.store`, else `NOT_FOUND`, and hold the update right on it, else `FORBIDDEN`). `inbox.channels.update` also takes `aiMode`. The rows of section 10 give inputs and outputs.

**What TINB4 relies on.** `inboxModelTurn` with task `inbox.leads` (the task is already in `INBOX_AI_TASKS` and in the check of `inbox_ai_turns.task`; it shares the daily limit), and the `extra` hook of `turnTools` for a tool such as `update_lead_fields`.

**Not verified.** No live model call was made (no Anthropic key in the build); every test runs on the AI SDK's mock model through `modelHooks.languageModel`.

## OAuth connections (track TOAU)

A connector with an `oauth` member (`ConnectorDef.oauth`, `packages/server/src/connectors/registry.ts`) lets a tenant connect a connection to a vendor with OAuth 2. The code is in `packages/server/src/connectors/oauth/`. Everything is behind the feature `connectors.oauth` (off) and the connector's own feature; the sign-in and the token refresh also need `connectors.core` (`oauthFlowUsable`). No screen was built.

### The flow, end to end

1. Start: `connections.oauth.start` makes a one-time state and a PKCE verifier (S256), stores the state hash and the sealed verifier through `platform_api.oauth_state_put` (10 minutes), and answers the vendor's authorize URL. The redirect URL is always `https://<platformAppHost()>/api/connections/oauth/callback`, built from the environment only.
2. The vendor sends the browser to the callback on the app host. The route reads the state with `oauth_state_peek` (nothing consumed) and forwards the browser to `/api/connections/oauth/finish` on the tenant's own host. A bad or unknown state answers `400` with `{"code":"oauth_state_invalid"}`.
3. Finish, on the tenant host under the starter's session: `oauth_state_take` consumes the state once (only for the session's tenant, user and connection), the code is exchanged at the vendor's token URL through the egress gate, and the tokens are stored. The browser returns to `/settings/connections?oauth=ok` or `?oauth=failed&code=<code>`.
4. Tokens live in the connection's secret box (`oauthAccessToken`, `oauthRefreshToken`), sealed as the other secrets. They are never in a record, an audit row, the outbox, a log, an answer, a job payload or a notification; `tenant.integration_oauth` holds only expiry, scopes, times, the last failure code and the lease. Only the refresh and revoke code opens them (`openTokens` is not exported).
5. Refresh: `callConnector` refreshes a token that runs out within 60 seconds before the call; the job `connections.oauth.refresh` refreshes every token that runs out within the hour. Client-credentials connections get their token the same way, with no person. Start, finish, refresh, the job and every `callConnector` of an OAuth connector apply one feature rule, `oauthFlowUsable` (`registry.ts`): `connectors.core`, `connectors.oauth` and the connector's own feature; with `connectors.core` off nothing is refreshed and the vendor is not called (chain review S2). Revoke on `connections.remove` needs only the procedure's own `connectors.core`: it is not gated on `connectors.oauth`, so a tenant that lost that feature can still end its grants at the vendor.
6. Revoke: removing the connection calls the connector's `revokeUrl` (RFC 7009) when it has one, then deletes the tokens with the connection.

### Tables

- `tenant.integration_oauth` (migration 3740): one row per connection (tenant id first, `tenant_fn.protect`), no token.
- `platform.oauth_states` (migration 3741): the state hash, tenant, user, connection and the sealed verifier. Reached only through the definer functions `platform_api.oauth_state_put`, `oauth_state_peek` and `oauth_state_take`, granted by name to `erp_client` and `erp_admin`. Deleting a tenant removes its rows.
- What `platform.oauth_states` holds, exactly: the state hash (never the state), tenant id, connection id and one sealed box (`code_verifier_box`) with the verifier, the starter's user id and the start host; the user is not a column of its own. A row lives 10 minutes; a tenant holds at most 20 live rows (`OAUTH_STATE_LIMIT`). `erp_client` holds no privilege on the table itself; `erp_admin` also has the table verbs, which the tenant deletion uses.

### The lease

One refresh at a time per connection: `claimRefreshLease` takes a lease (60 seconds) in its own `commitChange` (audit `connection.oauth.lease`), the vendor is called with no transaction open, and `storeTokens` writes only while the row still holds the lease (`OAuthLeaseLostError` otherwise; only the lease id is compared, not its time). Right before the vendor call, `ensureRefreshLease` makes sure the lease still runs at least `REFRESH_CALL_LEASE_SECONDS` (the 10-second token-call timeout plus 40 seconds to store the answer), renewing it when less is left (audit `connection.oauth.lease_renew`) and calling nothing when the lease was lost, so no other caller can claim it while the call runs and a refresh token the vendor rotates is always stored (chain review S1). A caller that finds the lease taken waits for the holder's token, so a rotated refresh token is never spent twice. A refused code-flow grant is not retried until a new sign-in; a client-credentials one at most every 15 minutes.

### Procedures

| Procedure | Feature | Grant | Effect | Input -> output |
| --- | --- | --- | --- | --- |
| `connections.oauth.start` | `connectors.oauth` | `config.edit.workflows` | change | `{ connectionId }` -> `{ url }`; `VALIDATION` at `connectionId`: `oauth_off`, `oauth_flow`, `connector_off`, `connection_disabled`, `oauth_not_configured`, `secrets_unavailable`, `oauth_state_limit` |
| `connections.oauth.status` | `connectors.oauth` | `config.edit.workflows` | read | `{ connectionId }` -> `{ oauth, flow, connected, expiresAt, scopes, connectedAt, refreshedAt, refreshFailedAt, refreshFailedCode }` (never a token) |

Both answer `NOT_FOUND` when the tenant has no connection with that id.

### Routes, job, notification

- Routes (`routes/oauth-callback.ts`): `GET /api/connections/oauth/callback` on the app host and `GET /api/connections/oauth/finish` on a tenant's own host. Neither logs its query string.
- Job `connections.oauth.refresh` (`jobs/connections-oauth-refresh.ts`): schedule every 1800 seconds, at most 20 connections a run, 15 seconds, `again` after 60 seconds when some are left.
- Notification kind `connections.oauth.failed` (feature `connectors.oauth`): the tenant's administrators are told once when a connection turns from working to refused; the subject holds the connection id and the failure code only.

### Interfaces for later tracks

TSCH2 and TINT2 rely on these exports of `packages/server/src/connectors/index.ts`: `ConnectorDef.oauth` (type `ConnectorOAuth`), `oauthUsable`, `startOAuthFlow`, `readOAuthStatus` and `refreshConnection`. The fake vendor for tests is `packages/server/test/connectors/oauth-fake.ts` (`defineFakeOAuthConnector`). Writing a connector: `docs/HOWTO.md`, "Add a connector with OAuth"; operations: `docs/RUNBOOK.md`.

## AI evaluation toolkit (track TEVL)

`packages/ai-evals` (`@erp/ai-evals`, exports `.` and `./testing`) evaluates a conversational bot with simulated customers and a model judge. It is pure (design part 37 M1, M4, M5): no database, no network, no environment variable and no `@erp/server`; the only workspace package it imports is `@erp/print/html` (escaping in the HTML report), and `ai` is used only to classify AI SDK errors. It holds no model adapter: the model is injected.

**Ports** (`src/ports.ts`). `ModelPort { label: string; turn(input: ModelPortInput): Promise<ModelPortTurn> }` is the model the simulated customer and the judge ask; the input has `system`, `messages`, `tools` and the optional `output` (a Zod schema), `maxOutputTokens`, `hints` (stand-ins only) and `signal`; the turn has `text`, `toolCalls`, `tokens` and the optional `object`, `usage`, `model`. `BotPort { label: string; reply(input: BotReplyInput): Promise<BotReply> }` is the bot under test; the input has `scenario`, `conversation`, `now` and `signal`, the reply `text`, `actions`, and the optional `facts`, `outcome`, `tokens`, `model`. `Clock { now(): Date }` with `systemClock` and `fixedClock(start, stepMs)`. The live model port is the platform adapter `askModel` of `packages/server/src/adapters/model.ts`, bound as `{ label: 'askModel', turn: askModel }`; TEVLS01b gave `AskModelInput` and `ModelTurn` the optional structured output (AI SDK `Output.object`), `maxOutputTokens` and `signal`, and retries are the AI SDK's `maxRetries` inside `askModel`, so the package needs no adapter and no retry code of its own. The bot port of a feature lives in a server test folder, since the package cannot import the server.

**Data flow.** A scenario matrix (`buildMatrix`: suites x personas x profiles x channels, with the oracle's expected outcomes from the feature's own `decide` rule) goes to `runSuite`, which plays each scenario as a conversation (`runConversation`, the simulated customer from `createCustomerSimulator`, conversation time kept by the scenario), runs the checks (`runChecks`, `GENERIC_CHECKS` or the feature's), asks the judge (`judge`, structured answer, quotes verified against the transcript), grades (`gradeConversation`: scores per criterion, caps for failed checks, rule violations and unsupported claims), summarises (`summarizeRun`, `aggregateScenarios`) and decides the verdict (`decideVerdict`). `writeRunFiles` and `writeReports` write the files and the Markdown and static HTML reports to a folder the caller names. A conversation that fails with class `serving` or `judge` is replayed from its first turn (`retries`, default 1); other failures become error rows.

**Result files and baseline.** `<dir>/<date>-<task>.json` carries the fields shared with T13C's `docs/ai-eval/<date>-<task>.json` (`results`, plus summary, scenario aggregates, errors, verdict) and `<date>-<task>.transcripts.json` the conversations; `RUN_FILE_VERSION` versions the shape. Values shaped like a well-known key and the secrets the caller passes in `redact` are replaced by `[redacted]`. A baseline (`saveBaseline`, `loadBaseline`, `BASELINE_VERSION`) can only come from a live and complete run; a stand-in run has no scores and is refused. `compareBaseline` finds an overall drop beyond `maxOverallDrop` (0.25), a criterion drop beyond `maxCriterionDrop` (0.4) and newly failing scenarios (`DEFAULT_THRESHOLDS`). Verdict exit codes: 0 passed, 1 failed, 3 incomplete (conversations that could not be played or judged); `pnpm ai-evals compare <run.json> <baseline.json>` (`src/cli.ts`) returns the verdict's code, and 2 for a usage or file error.

**Boundary.** `.dependency-cruiser.cjs` allows `ai-evals -> print (html)` and lists it in `serverOnly`; `tools/checks/layout.mjs` knows the folder; `test/imports.test.ts` fails on any import of `@erp/server` or `@erp/db`, any environment read and any network use in `src`.

**Tests.** Stand-ins only (`@erp/ai-evals/testing`: `scriptedBot`, `scriptedModel`, `standInCustomerModel`, `standInJudgeModel`, `fakeJudgeModel`, `DEMO_*`), no model and no key: `pnpm test packages/ai-evals`. KE1: the 20-scenario stand-in run in `test/suite.test.ts` finishes within 30 s (measured 50 ms). KE2: `test/baseline.test.ts`, an equal run exits 0 and a run worse beyond tolerance exits 1. `test/howto-example.test.ts` proves the example in `docs/HOWTO.md`.

**What TEVL2 adds.** The inbox fixtures, the inbox checks and rubric, and the `--live` run against a real model.

**How to use it.** `docs/HOWTO.md`, "Evaluate an AI feature with @erp/ai-evals", is the recipe: a `BotPort` in a server test folder, the matrix from the feature's own `decide` rule, checks and a rubric, a stand-in run in a test, then a live run with `{ label: 'askModel', turn: askModel }` (`askModel(input: AskModelInput): Promise<ModelTurn>` fits `ModelPort.turn`), a baseline from a passing live run and `pnpm ai-evals compare`.

## Stored totals: the matcher (track TS9M)

Used from track TS9B on: nothing calls it before. Track TS9M delivers only the pure code that decides
when stored totals may answer (docs/design/part-32.md, 2.4 to 2.17); no table, job or procedure.

- **Entry.** `@erp/records/rollup-plan` (`packages/records/src/rollup/index.ts`) is browser-safe: the
  rules `records-rollup-browser` (no `@erp/db`, no server package, no store, SQL or formula half of
  records; only `@erp/workflow` and `@erp/formula/eval` are allowed) and `records-rollup-browser-core`
  (no Node built-in), and the test `packages/records/test/rollup/browser-bundle.test.ts`.
- **What it reduces.** `toConstraints` reduces `and` (any depth), `eq`, `in`, an `or` of sets on one
  field, and `gte`, `gt`, `lt`, `lte` on `date`, `dateTime` and `number` fields, to a set or a range per
  field. Everything else is not reducible (`null`): `not`, `ne`, `contains`, `startsWith`, `empty`,
  `hasAny`, `hasAll`, a field against a field, an `or` over two fields, money fields, and a variable
  whose value is missing or does not fit the field's class (a null-valued variable included).
- **Why a stored answer is exact.** Each accepted node means "the stored value is in this set" or "lies
  in this range", and the same `fieldSql` builds the stored and the live values. KM1 tests
  `toConstraints` and `holds` against `evaluate` on generated expressions and records; TS9B compares a
  stored answer with the live one.
- **The five rules of `matchRollup`.** (1) Every set of the intersection of read and filter is on a
  dimension; (2) every range is on the date field and aligned to buckets (dates through
  `@erp/formula/eval`; `date` takes any range, `dateTime` only `gte` and `lt` at whole UTC hours); the
  buckets never include records without a date; `empty` is true when the intersection can match no
  record, and the answer is then zero totals; (3) group keys are dimensions or the date field with a
  period; (4) measured fields are stored ones; (5) the rollup is live, its `defHash` matches and it is
  fresh. A refusal gives one advice in the order `preparing`, `behind`, `scope`, `filter`, `group`,
  `measure`, `none`.
- **`defHash`.** SHA-256 (`@noble/hashes`) of the canonical JSON of `@erp/workflow`; it changes with a
  field's type, a removed field or the type's storage, not with choice options or labels.
- **What is stored.** `scopeFieldsOf` and `planRollups` only choose what is stored; they cannot widen a
  scope. Role rules arrive expanded with placeholder attributes (`expandRoleVars`); one that cannot be
  reduced is `'unmappable'`.
- **Shapes of blocks.** `defineTotalsShapes` and `totalsShapesOf` in
  `packages/server/src/totals/shapes.ts` tell the planner what each `figure` and `chart` block asks for.
## Route limiter and readiness (track TOBX)

Track TOBX puts a first line in front of the open routes and adds a readiness route. No migration,
no screen.

- **Route limiter.** `packages/server/src/middleware/route-limiter.ts` holds `routeLimiter` (a
  fixed-window counter in the process's memory, bounded keys) and `OPEN_ROUTE_LIMITS` (one row per
  open prefix: the webhook prefixes 600 a minute, the widget session 20, the widget config 60).
  `createApp` mounts one limiter per row after the build check and before the open routes, so a
  flood is refused before the host stage and any database read. The address comes from `clientIp`
  of `middleware/client-ip.ts` (`x-forwarded-for` entry `TRUSTED_PROXY_HOPS`, 1 to 5, from the
  right, or `CLIENT_IP_HEADER`); an IPv6 address counts by its /64 prefix (`addressKey`). The answer is `tooManyRequests` of `middleware/errors.ts` (the `429` of the
  webhook route moved there). `scrubSecrets` (`adapters/scrub.ts`) got added patterns for secrets
  the platform did not yet remove from reports.
- **Readiness rules.** `packages/server/src/health/readiness.ts`: `readinessVerdict` (pure; facts
  in, `{ready, codes}` out, codes in the order of `READINESS_CODES`) and `createReadinessCache`
  (one evaluation per process for 15 s, none started while one is pending).
- **Facts.** `packages/server/src/health/facts.ts` gathers them from existing code: `pingDb` and
  `assertSafeDbRole` for the database, `queue.stats()` for the lag, `failures.list` of the queue for
  the dead jobs of the last hour (the `staff` queue left out), the production predicate of
  `domain.ts` for the missing settings. Each database read has a 5 s deadline, and the databases are
  read in parallel. The migrations fact is left null in the client API.
- **Route.** `GET /api/health/ready` (`routes/health.ts`): `200` or `503`, `no-store`; `{status}`
  for anyone, `{status, codes}` for the holder of `CRON_SECRET`. Operation: `docs/RUNBOOK.md`.

## Staff workspace host (track T19W)

`createApp` takes the option `workspace: { host, tenantHost }` (`AppDeps.workspace`, type `WorkspaceOption`
in `packages/server/src/middleware/workspace.ts`). Only the future workspace deployment sets it, from
`WORKSPACE_HOST` and `WORKSPACE_TENANT_HOST`. No code reads those two variables yet: `apps/workspace`
is deferred, the client and admin deployments never set the option, and `.env.example` has no line for them.
Unset, nothing changes. `workspaceAlias` normalises both names and throws for a blank or non-hostname value,
equal names, or a platform address as `host`.

The rule (tenancy contract §4.4):
- Any other hostname answers `404` on every path, before the `open` routes (`otherHostRefusal`).
- `host` is resolved with `resolveWorkspace(tenantHost)`; there is no preview tenant, and a name that is
  itself a tenant's address answers `404`. `HostInfo.workspace` is `true`.
- Of the `open` routes only `/api/health` is mounted; no Stripe webhook is taken.
- The staff gate (`staffGate`) runs after the host stage and before usage: `404` unless the tenant is
  active and its features hold `staff`. It reads the 30 s runtime cache shared with `rpcStage`.
- No hand-off is redeemed on the workspace host.
- With track TOBX: `/api/health/ready` is an `open` route, so it is not served on the workspace host
  (`404`). The open-route limiters run after the other-host refusal (another hostname is never counted)
  and before the host stage and the staff gate.

Sessions: `AuthDeps.workspace` makes the sign-in instance of the workspace app, one instance per app
(`createApp` throws for an instance made for another address). On the workspace host the session's
`tenant_id` is that of `tenantHost` and its `host` is the workspace host (`AuthSession.host`, tenancy §6.1).
A session issued on any other host answers `401` on `/api/rpc/*` and `get-session` shows none (§7). Email
code is the only sign-in method there.

The K1 self-test fault `workspace-host` (`tools/kpi/k1-selftest.mjs`) removes the host comparison and must
be caught. Tests: `packages/server/test/workspace/host.test.ts`, `packages/server/test/workspace/session.test.ts`
and `packages/server/test/isolation/workspace.test.ts`.

Deferred (`autobuild/UI_DEFERRED.md`): the client app entry, the workspace blocks, `apps/workspace` and the
bundle boundary.

## The fleet tick, health and alerts (track T11D)

Track T11D (`docs/design/part-11.md` sections 2.9, 2.20 to 2.22) adds the platform-level work of
part 11: a snapshot of each tenant's health, alerts raised by rules, an email for the serious ones
and an hourly isolation check. It all lives in `packages/server-admin/src/fleet/` and touches no
tenant record.

**The tick.** `runFleetTick(options)` (`fleet/tick.ts`) runs its parts in this order: `isolation`,
`rules`, `credits`, `health`, `sweep` (`defaultFleetParts()`). `budgetMs` is the whole budget; no
unit of work (a part, a page, a rule) starts with less than `FLEET_STOP_MARGIN_MS` (2 s) left, and
a part checks the time it needs before it claims its slot, so a claimed slot is never skipped. A
part that throws is reported by a code only and the tick goes on. The answer is `{ parts,
stoppedEarly, elapsedMs, errors }`. Two callers: the admin cron route runs one after the queue
drain with `min(20 s − elapsed, FLEET_CRON_BUDGET_MS = 12 s)` (also without the dispatch URL; the
route answers `{ drain, fleet }`, the seam is `AdminDeps.fleetTick`), and the staff worker runs one
every 30 seconds (`startFleetTicks`, `FLEET_WORKER_EVERY_MS`) with a budget of 20 s
(`FLEET_WORKER_BUDGET_MS`), never two at once in a process, unless `FLEET_TICKS=off`. The worker
stops its ticks before its jobs.

**Cursors and claims.** Every unit of work is claimed on `platform.job_cursors` with one statement
(`fleet/cursors.ts`: `claimSlot`, `claimPage`, `takeLease`, `releaseLease`): a compare-and-set
(`update … where cursor is not distinct from <value read>` or `insert … on conflict do nothing`),
so two processes never take the same slot or page; an unreadable cursor starts afresh. The names
are `<prefix>.<part>` (default prefix `fleet`): `fleet.isolation`, `fleet.isolation.running` (the
lease), `fleet.rule.<code>`, `fleet.credits`, `fleet.health`, `fleet.sweep`. A part that leaves
work because the budget ran short reports `detail.stopped = 'budget'`.

**Health.** `healthPart` refreshes every 15 minutes (`HEALTH_EVERY_SECONDS`) in pages of 100
tenants (`HEALTH_PAGE_SIZE`), 8 reads at once, as `refreshHealthPage`: only active tenants, only
reads (usage days, the open job failures through `QueueFailures.openCounts`, the published
configuration version and pins, the plan limits). A tenant that cannot be read gets `watch` with
the reason `unreadable`, and the others are still written. `healthOf(facts)` (`fleet/rules.ts`,
`HEALTH_RULES`) gives the state: `errors_high` when the 7-day errors reach both a count and a
share of the calls (watch from 10 errors and 0.5 %, bad from 50 and 2 %); `jobs_failing` (watch
from 1 open failure, bad from 10); `near_limit` (watch, one per metric at 90 % or more of the
limit); `inactive` (watch, no call for 14 days, counted from the creation day when there was
none); `unreadable`. The state is the worst of the reasons. `readTenantHealth` reads one snapshot.

**The alert engine** (`fleet/alerts.ts`). `defineAlertRule({ code, severity, subjectKind,
everySeconds, params, evaluate })` declares a rule; `evaluate` returns the conditions that are true
now, each with a `key`, a `subjectId` and `params`. `evaluateRules` opens new alerts, updates
`last_seen_at` of the open ones and resolves the rule's open alerts whose key was not returned
(an evaluator that throws resolves nothing). `raiseAlert` is one `insert … on conflict (key) where
resolved_at is null do update` (the partial unique index decides between evaluators), and
`resolveAlert`, `acknowledgeAlert`, `getAlert` and `listAlerts` complete it. Params are numbers,
codes from a closed list, ids and dates only (`fitsParamKind`: `uuid`, `day`, `month`, `time`,
`count`, `number`, `databaseId`, or a list of codes); anything else throws a `TypeError` and writes
nothing, so an alert never holds tenant data or free text. The `rules` part (`rulesPart`)
evaluates each rule of `FLEET_RULES` once per its interval, claiming the interval on a cursor.

**The five rules** (`fleet/alert-rules.ts`): `tenant_bad` (warning, tenant, every 15 minutes: an
active tenant's snapshot is `bad`; key `tenant_bad:<tenantId>`), `worker_down` (critical, database,
every minute: a worker of kind `worker` or `staff` of a database reported in the last 24 hours and
not in the last 5 minutes; key `worker_down:<databaseId>:<kind>`), `jobs_failing` (warning,
platform, every 5 minutes: 20 or more open failures across all tenant databases; key
`jobs_failing`), `isolation_defect` (critical, database, every 5 minutes: the newest isolation
check of a database holds a defect or an error; key `isolation_defect:<databaseId>`) and
`credits_pending` (info, platform, hourly: a month's credits computed and still not applied 6 days
after the month ended; key `credits_pending:<month>`).

**Alert text.** The title and body are not stored: `alertText(code, params)` fills them on the
server from `packages/server-admin/src/fleet/locales/en.json` (`alerts.<code>.title|body`, the
health reasons under `reasons.<code>`, the email lines under `email`) through `catalogText`
(`packages/server/src/emails/text.ts`, the generic lookup of which `emailText` is a wrapper); an
unknown code gets the generic text naming the code. Design 10 told part 19 to use
`admin:alerts.<code>.title|body` of the admin catalog; that is not done, because the email and the
procedures are on the server and the catalog of the admin app is built for screens (the reason is
in `docs/DECISIONS.md`, T11D plan).

**The email.** After the alert row is committed, a new `warning` or `critical` alert is sent once
to each address of `ALERT_EMAILS` (comma-separated, each checked with `plausibleAddress`), through
`sendEmail` as a platform message (no tenant, so no `emails_sent` row), key `alert:<id>:<index>`;
`notified_at` is set when all were sent, and a failed send is retried by the next evaluation. `info`
alerts send nothing. The link is `/alerts?id=<id>` (`alertLink`), a screen that is deferred. Without
`ALERT_EMAILS` the alerts are only shown in the app and `notified_at` stays null.

**The hourly isolation check** (`fleet/isolation.ts`). `isolationPart` runs once per hour (cursor
`fleet.isolation`): with at least `ISOLATION_MIN_LEFT_MS` (6 s) of the budget left, and before it
claims the hour, it runs `runIsolationCheck`: the lease `<prefix>.isolation.running` (15 minutes;
a second check throws `IsolationRunningError`), then `probeIsolation` of `@erp/db` as `erp_admin`
over each database of `platform.databases` (one call per database, so a failing database gets its
own `error` code while the others are checked), one `platform.isolation_checks` row, and
`isolation_defect` evaluated at once for those databases. The probe only reads and sets no role
setting or tenant on a pooled connection. `isolation.run` runs the same check on request.

**The daily calls.** `creditsPart` calls `runMonthlyCredits` once a day (UTC day), carrying its
`resume` across ticks until it answers `done`, with a lease inside the `fleet.credits` cursor so two
processes never run the day at once; this replaces the old statement that no cron calls the credits
run (track T11C: the run is now called by this tick, `pnpm credits:run` stays for a manual run).
`sweepPart` deletes `isolation_checks` rows older than 90 days once a day.

**What the screens will call (deferred).** `fleet.overview`, `fleet.health`, `alerts.list`,
`alerts.acknowledge`, `isolation.checks`, `isolation.run` and `tenants.list` with `health`; the
screens are listed in `autobuild/UI_DEFERRED.md`.

**Tests and numbers.** K1 has the six `fleet:` cases, K2 the staff rows of the six procedures; KF1
(search 16.3 ms p95 at 5,000 tenants, target 200 ms) and KF2 (4,500 of 4,500 active tenants
refreshed in 2 ticks, slowest tick 6,180.9 ms of its 8,000 ms budget); see
`docs/BUILD_REPORT.md`, "Final build, track T11D".
## Module settings registry (track TSET)

A module declares its settings once, as code; the platform validates them, resolves the value in force for a tenant, stores the tenant's own values, lets staff keep presets, and generates the documentation. Built by track TSET (`autobuild/SPEC.md` Q37.120 to Q37.126, design `docs/design/part-37.md`). No screen exists yet (`autobuild/UI_DEFERRED.md`). No module declares a setting yet: `MODULE_SETTINGS` is empty and `docs/SETTINGS.md` says so.

### The package `@erp/settings-registry`

Pure code (`zod`, `@noble/hashes`, `@erp/money`, `@erp/workflow/canonical`; no database, no `node:` module; `test/entry.test.ts` reads the import graph). Exports of `packages/settings-registry/src/index.ts`:

- Declaring: `defineSetting(spec)` (module, key, catalog `labelKey` and `helpKey`, a field from `f`, a default that must be valid, `scopes` of `preset` and `tenant`, `tenantEditable`, `sensitive`), `defineModule(module, settings)`, `createRegistry(modules)`; the field builders `f.text`, `f.number`, `f.boolean`, `f.choice`, `f.list`, `f.object`, `f.money`, `f.duration`, `f.time`, `f.nullable`; `describeField`, `blankValue`, `walkField`, the name patterns `MODULE_PATTERN`, `KEY_PATTERN`, `LABEL_KEY_PATTERN` and `SettingDeclarationError`. A broken declaration throws when the module loads.
- Checking: `validateSetting(declaration, value)` returns a tidied value or problems that carry a path and a zod code, never text for a person; `summarizeProblems`; `MAX_VALUE_BYTES` (16,384 bytes of canonical JSON).
- Resolving: `resolveSetting`, `resolveModule` and `moduleView` take the stored layers and give the value in force, its source, the inherited value and the issues (a stored row that was skipped: `unknown_key`, `scope_not_allowed`, `invalid_value`; never carrying the value). `hashValue` (sha-256 of the canonical JSON) changes exactly when a value in force changes.
- Documenting: `renderSettingsDocs(registry)` renders `docs/SETTINGS.md`.

### Layers

The value in force is the first of: the tenant's own value (only for a `tenantEditable` setting), the preset, the declared default. A value replaces the whole value below it. The preset is `plan:<planKey>` (the plan from the tenant runtime) unless staff assigned the tenant a named preset (`platform.tenant_overrides.setting_preset`, assigned by `staff.settingPresets.assign`), which then takes the plan preset's place. A stored value that no longer validates is skipped with an issue and the layer below applies.

### Tables and platform functions

| Object | Migration | Content |
| --- | --- | --- |
| `tenant.module_settings` | tenant `3790_module_settings` | One row per tenant, module and key: `value` jsonb, `version`, `updated_by`, `updated_at`. A reset keeps a tombstone row (`value` null, `cleared_at` set, version bumped), so versions keep counting. Primary key starts with `tenant_id`; `tenant_fn.protect`. |
| `platform.module_setting_presets` | platform `3791_module_setting_presets` | One row per preset, module and key. `erp_client` has no privilege on it. |
| `platform.tenant_overrides.setting_preset` | platform `3791` | The named preset staff assigned; null means the plan's. |
| `platform_api.module_setting_presets_of(preset)` | platform `3791` | The rows of one preset (module, key, value) and nothing else. |
| `platform_api.module_setting_preset_name(tenant_id)` | platform `3791` | The assigned preset name or null; no other column of the overrides row. |

### Server: `packages/server/src/settings-module/`

- `registry.ts`: `registerModuleSettings`, `moduleSettingsRegistry` (registers every entry of `modules.ts` when it loads; a module twice is refused). `modules.ts`: `MODULE_SETTINGS`, the one list a module adds itself to; it imports only the registry package and the modules' declaration files. The test seam `unregisterModuleSettings` is exported only from `packages/server/src/testing.ts`.
- `store.ts`: `readTenantValues`, `setTenantValue`, `resetTenantValue`, all through `commitChange` (audit `settings.module.set` or `.reset`, object `<module>.<key>`, detail `{ module, key, version, before, after }`; for a `sensitive` setting only `changed: true`). The first value is an insert that must not conflict; later writes are versioned (`expectedVersion`); a lost race or stale version is `SettingConflictError`; a setting that is not `tenantEditable` is `SettingNotEditableError`; an unknown module or key is `SettingNotFoundError`.
- `resolver.ts`: `createModuleSettingsReader({ db, planKey })` reads the preset name once, the preset rows once and each module's tenant rows once, and resolves over them; `moduleSettingsFor(ctx)` is the reader cached per request context and refuses a context whose `db` changed. `presetNameOf`. A live tenant row of a setting that is not `tenantEditable` is skipped with `scope_not_allowed`.

### Procedures

| Procedure | Feature | Grant or staff permission | Input | Output |
| --- | --- | --- | --- | --- |
| `settings.module.get` | `settings.module` | `customize` | `{ module }` | `{ module, hash, settings[], issues[] }`; each setting has `key`, `labelKey`, `helpKey`, `field`, `default`, `scopes`, `tenantEditable`, `value`, `source`, `inherited`, `tenant`, `tenantVersion` |
| `settings.module.set` | `settings.module` | `customize` | `{ module, key, value, expectedVersion \| null }` | `{ version, changed }` |
| `settings.module.reset` | `settings.module` | `customize` | `{ module, key, expectedVersion }` | `{ removed }` |
| `staff.settingPresets.list` | staff | `tenants.read` | `{ preset, cursor?, limit? }` | `{ rows[], nextCursor, presets[] }` |
| `staff.settingPresets.set` | staff | `plans.write` | `{ preset, module, key, value }` | `{ preset, module, key }` |
| `staff.settingPresets.remove` | staff | `plans.write` | `{ preset, module, key }` | `{ removed }` |
| `staff.settingPresets.assign` | staff | `plans.write` | `{ tenantId, preset \| null }` | `{ tenantId, preset }` |

`settings.module` starts off for every tenant. The tenant always comes from the request. A `plan:` preset cannot be assigned. Staff writes are validated against the declaration and audited in the staff audit.

### Documentation and checks

`pnpm settings:docs` (`tools/settings/docs.mjs`) writes `docs/SETTINGS.md` from `MODULE_SETTINGS`; the check `settings-docs` of `pnpm check` fails when the file differs. K1 covers `tenant.module_settings` and the three tenant procedures (`packages/server/test/isolation/settings-module.test.ts`); the platform table and the two functions are proven by `client-functions.test.ts` and the TSET attack cases.

### Not on the registry yet

The inbox's settings (`tenant.inbox_settings` and the channel `settings` as `jsonb`) are not moved onto the registry; design part 37 M6 has each module declare its own settings when its track is next changed. Nothing is converted and existing tenants get an empty table.

## Computed fields, validation rules and number patterns (track T07D)

Track T07D added computed fields, defaults, show-when conditions, record rules and number patterns
behind the feature `records.formulas` (off, in no plan), on the formula language of track T07B
(`docs/FORMULAS.md`). Facts here are from the code and the reports of T07DS01 to T07DS16. The
screens (form, list, editor, builder forms) are deferred by owner rule 16
(`autobuild/UI_DEFERRED.md`); everything below is data, store, jobs, procedures and the runtime
hooks.

### Modes

A computed field is a field with `computed: { formula, stored? }`, not a new field type; its `type`
is the result type. The mode is derived by `formulaMode` (`packages/records/src/formula/plans.ts`,
exported from `@erp/records/formula/server`), never chosen:

| Mode | When | Where the value lives |
| --- | --- | --- |
| `save` | reads only fields of its own record, nothing volatile | in the record, written by the store in every create and update |
| `read` | reads something volatile (`NOW()`, `TODAY()`, `CURRENT_USER()`) or other records | nowhere; computed when read, under the reader's permissions, with `partial` |
| `job` | reads other records, nothing volatile, and `stored: true` | in the record, written by the job `formula.recompute` as the system |

`stored: true` on a formula that reads only its own record, or on a volatile one, is refused with
`invalid_setting`. A rollup in a `job` field needs an `indexed` reference on the source type
(`needs_index`). `plansOf(schema)` returns the plans, modes and dependency order, cached by schema
object and by the hash of the formula texts.

More precisely (review of T07DS17): a formula that reads a `read` field is itself `read`; a formula
that reads other records is `read` unless it has `stored: true`. `stored: true` is also refused with
`invalid_setting` on a formula that reads a `read` field. The second cache of `plansOf` is keyed by
the sha256 of the whole canonical schema, since types, targets, `indexed` and `stored` change the
plans, not by the formula texts alone.

### Tables

| Table | Migration | What it holds |
| --- | --- | --- |
| `tenant.computed_fields` | `0740_computed_fields.sql` | one row per stored field (`save` or `job`): `type_id`, `formula_hash`, `state` (`filling`, `ready`, `failed`), `cursor`, `done`, `total`, `error`, `started_at`, `finished_at` |
| `tenant.formula_links` | `0741_formula_links.sql` | which target record a source row last counted for, per `job` field, so that a moved line recomputes both invoices |
| `tenant.record_counter_scopes` | `0742_record_counter_scopes.sql` | `next_value` of a number pattern per field and scope (at most 120 characters) |

All three start their primary key with `tenant_id` and are protected with `tenant_fn.protect`. Their
restore classes in `packages/db/src/tenant-tables.ts` (TRST1): `computed_fields` and
`formula_links` are `restore`; `record_counter_scopes` is `counter` with the column `next_value`,
as `record_counters` is, so a restored tenant never hands out a number again.

### Readiness, the overlay and `field_not_ready`

A stored field is ready when its `computed_fields` row has the hash of its current formula and the
state `ready` (`fieldReady`, `readinessOf`; a positive answer is cached by hash). While it is
`filling` or `failed`: `get`, `getMany` and `list` replace the stored value of a `save` field by
the value computed from the row (`overlayFilling`); a `job` field shows its old value; a filter,
sort, grouping or total on the field throws `FieldNotReadyError`, which the server maps to
`VALIDATION` with `{ path: 'filter' | 'sort' | 'groupBy' | 'measures', code: 'field_not_ready' }`.
A `read` field is `unknown_field` for those. Publishing never waits.

### Order inside `create` and `update`

`packages/records/src/store/write.ts` calls `computed.ts` and `numbering.ts` at these points:

- `create`: authorize, claim the command, `dropLocked`, `dropComputed` (and `dropNumbered`),
  `applyDefaults`, `validateValues`, the number (`nextPatternNumber` when the field has a pattern,
  T03's counter otherwise), `computeStored`, `checkRules`, write, the sync steps, version row.
- `update`: authorize, claim, `dropLocked`, `dropComputed`, `validateValues`, merge,
  `computeStored` on the merged row, `checkRules`, write, the rest.

`applyDefaults` runs on create only, for fields without a sent value, also for fields the creator
may not write; an error gives no default. `computeStored` evaluates `save` fields in dependency
order; `currency_mix` refuses the save, other value errors give an empty value. `checkRules`
evaluates every rule as the system (`computed.ts` is on the list of files that may import
`systemPolicy`); a result other than true refuses with `{ path, code: 'rule_failed', ruleId }`, an
error with `rule_error`; the refusal carries no message or value. A refused save takes no number.
Fields hidden from the saver (T07D review repair, `hiddenFieldsOf` over the store's effective
policy): `currency_mix` of a `save` field the saver may not see gives an empty value, as in a
system write, so no `currency_mix` refusal depends on a hidden value; a rule whose `fieldId` is
hidden refuses with `path: ''`.

### Hidden is inherited: `effectivePolicy`

`effectivePolicy(policy, schema)` (`packages/records/src/formula/classify.ts`, exported from
`@erp/records/model`) hides, for a role, every computed field that reads a hidden field directly,
through another computed field or through a relation whose target field is hidden or whose target
type the role may not read, and makes every computed field read-only. It is applied in
`createRecordStore`, in the request context (`packages/server/src/context.ts`), in the workflow
publish check (`workflows/publish-check.ts`) and in `resolveConfig` (T07DS15, configuration.md
§5.5 and §5.8), so `config.resolved` no longer lists a computed field over a hidden input. There
`formulaReadsHidden` (same file) also leaves out defaults, show-when conditions and rules that read
a hidden field or an unreadable type, and removes the `fieldId` of a kept rule whose field is
hidden. A `job` value is computed as the system; row conditions on source records are not inherited.

### Recalculation

`formula.reconcile` (queue `automation`, on `config.published`) compares every stored formula
with `computed_fields`: a new or changed hash sets `filling` and queues `formula.recalc { typeId }`;
a field that lost its formula loses its row. `formula.recalc` (queue `bulk`) does one slice per run
(500 records for `save` fields, 100 for `job` fields) in `id` order with `writeComputed`
(`@erp/records/system`), then `ready`, or `failed` after five failed runs. Recalculation is not an
edit: no new version, no `updated_at`, no `record.updated` event, no history row; each slice is one
`commitChange` with the audit action `formula.recalculated` and the event `formula.values.changed`,
`formula.recalculated` or `formula.recalc.progress`. It keeps the record index and the search index
right. A second change during a run restarts it. `formulas.retry` puts a `failed` field back to
`filling`.

`writeComputed` is exported from `@erp/records` (the job imports `recalcComputed` and
`failComputed` from there), not from `@erp/records/system`. `formulas.retry` restarts the field
from the first record: it resets `cursor`, `done`, `total` and `error` (review of T07DS17).

`formula.recompute` (queue `automation`, on `record.*`) recomputes the targets of `job` fields when
a source record is saved, moved or deleted, using `tenant.formula_links` for the old target, 200
targets per run, continuing with its own event. `RecordStore.recompute(typeId, ids)` does the same
at once for given ids (for invoicing). `recomputeChanged` leaves out, by `notWaiting`
(`packages/records/src/store/computed.ts`, T07DS12a), a `job` field that waits for a computed field
still being recalculated, so `formula.recompute` leaves it to its own recalculation instead of
storing a half old value.

`formula.recompute` also runs on `formula.values.changed { typeId, ids }`, so a recalculated
`save` value moves on to the `job` fields that read it (`onEvent('record.*')` and
`onEvent('formula.values.changed')` in `packages/server/src/jobs/formula-recompute.ts`).

### Number patterns

`autoNumber` gains `pattern`, `dateFieldId` and `perFieldId`. `parsePattern`
(`packages/records/src/model/pattern.ts`) accepts literal characters `[A-Za-z0-9 /_.-]` and the
tokens `{YYYY}`, `{YY}`, `{MM}`, `{seq}` and `{seq:1..12}` (exactly one `seq`, at most 60
characters). `nextPatternNumber` (`packages/records/src/store/numbering.ts`) takes the next value
of the scope `<period>|<per>` in `tenant.record_counter_scopes` in the create's own transaction;
`dropNumbered` removes a sent number. A field without a pattern keeps T03's counter.

### Procedures and the runtime

| Procedure | Feature | Grant | Does |
| --- | --- | --- | --- |
| `formulas.check` | `records.formulas` | `config.edit.data` | checks a formula against the caller's draft; returns `ok`, `resultType`, `mode`, `issues`, and `expr` for purpose `showWhen` |
| `formulas.functions` | `records.formulas` | none | the function list |
| `formulas.plans` | `core` | none | plans the caller may see in full; a rule over something hidden comes with `plan: null` and its message |
| `formulas.status` | `records.formulas` | `config.edit.data` | `computed_fields` states with `done`, `total`, `error` |
| `formulas.retry` | `records.formulas` | `config.edit.data` | restarts a `failed` field |
| `records.computed` | `core` | the read grant of the type | `read` fields (and `job` fields still `stale`) of at most 200 ids, with `partial` |

`BlockRuntime.formulas` (`packages/blocks/src/hooks.ts`) has `usePlans(typeId)` and
`useComputed(typeId, ids)`; the hooks are `useFormulaPlans` and `useComputed`. Plans are loaded
once per `configVersion` and evaluated in the browser with `@erp/formula/eval`.

### Frozen clauses changed

records.md §3.1, §3.2, §3.5, §2.4, §6.8, §6.9, §6.15 (new), §1.9 (new); configuration.md §2.2,
§2.3, §3.6, §4.2, §5.5, §5.8; permissions.md §3.10, §4.1, §4.2, §6.1, §6.2; the files
`system-importers.allow.json` and `system-importers.test.ts`. Each has its `- CONTRACT` line in
`docs/DECISIONS.md` and its review report.

## Scheduling (track TSCH)

Meeting scheduling: free slots from meeting rules, bookings as records, and Calendly deliveries as bookings. Built by track TSCH (`autobuild/SPEC.md` Q37.30 to Q37.40, design `docs/design/part-37.md`). No screen: it is data, API procedures and jobs (`autobuild/UI_DEFERRED.md`). The feature keys are `schedule.core` and `schedule.calendly`; both start off.

### The package `@erp/scheduling`

`packages/scheduling` is pure: no database, no network, no tenant; rules, busy spans and the clock are arguments. It builds on the zone-safe date helpers of `@erp/formula/dates` (`fromLocal`, `localParts`, `addDays`, `weekday`, `isTimeZone`; reuse, not a port of the source's `zonedInstant`). Its interface (`packages/scheduling/src/index.ts`): `freeSlots(search)` (the free slots of a window), `findSlot(search, start)` (the one slot that starts at an instant, or null), `searchWindow`, `bufferedSpan`, `slotRules`, `hoursOn`, `busyIntervals`, `parsePreference`. A slot id is `slotIdOf(start)`: the start instant in UTC to the minute, `2026-12-21T09:30Z`; `parseSlotId` reads it (the prefixes `slot-`, `slot_`, `slot:` are also accepted) and answers null for anything else. In the hour repeated when clocks fall back a slot is the earlier instant. The engine and its cases are ported from the owner's repository (rows in `THIRD_PARTY.md`).

### The booking record type and the binding

A booking is an ordinary record of the type `schedule_booking` of the CRM template (`templates/crm/objects/schedule_booking.json`; field ids `0190f200-0000-7000-8000-0000003721NN`, NN 01 to 11; status `held`, `confirmed`, `cancelled`; source `manual`, `ai`, `calendly`). It is read and written through the record store with the caller's rights. `packages/server/src/schedule/binding.ts` binds the schedule to the published type by keys with `packages/server/src/binding/by-keys.ts`, the generic part moved out of the inbox (`inbox/binding.ts` and `inbox/records.ts` delegate to it, their exports unchanged), so the inbox and the schedule share one implementation. An unbound tenant gets `schedule_not_bound`; a stored binding that no longer fits the published types gets `schedule_binding_stale`.

### Tables

| Migration | Table | Restore kind | Holds |
| --- | --- | --- | --- |
| tenant `3720_schedule_settings` | `tenant.schedule_settings` | `restore` | meeting rules, the binding, `version` (the administrator's save counter; the booking lock on this row never bumps it) |
| tenant `3721_schedule_holds` | `tenant.schedule_holds` | `restore` | one hold per booking record on its span of time: state `held`, `confirmed`, `cancelled`; source; `external_id` (the Calendly invitee URI); `command_id` |
| platform `3722_schedule_hook_routes` | `platform.schedule_hook_routes` | platform table | the route key of each Calendly link, kind `calendly`, claimed by one tenant (`platform_api.schedule_route_claim`, `_release`, `_find`) |
| tenant `3723_schedule_connector_calls_source` | `tenant.connector_calls` | (existing table) | re-creates `connector_calls_source_check` with the eight sources `test`, `workflow`, `datasource`, `import`, `script`, `inbox`, `integrations`, `schedule` |
| tenant `3724_schedule_calendly` | `tenant.schedule_calendly` | `keep` | the connection id, route key, subscription URI, sealed signing key, `synced_at`, `error_code` |

`schedule_holds` is restored with the records it belongs to; `schedule_calendly` is kept because it holds a sealed key and a live route that a rewind would break. `platform.schedule_hook_routes` is its own table, not `platform.inbox_routes`, because `inbox.routes.reconcile` would release a route that has no inbox channel.

### The booking flow (`schedule/book.ts`, `schedule/holds.ts`)

`bookSlot` reads the busy spans through the caller's store, finds the slot with `findSlot`, then in one `commitChange` calls `writeHold`, which (1) locks the tenant's `tenant.schedule_settings` row `for update`, (2) refuses with `schedule_slot_taken` when any other live hold of any source has a buffered span that overlaps, (3) refuses with `schedule_day_full` when the local day already has `maxPerDay` holds, (4) inserts the hold or moves the hold of that booking. Then the booking record is written with the caller's store (ids first, `commandId`), the hold becomes `confirmed`, and when the record write is refused by the store the hold is released (`cancelled`). A crash between the hold and the record leaves a `held` hold that the sweep settles. Every writer takes the same lock first, so concurrent books of one tenant run their check and write one after the other (KS2: 100 concurrent books of 10 slots give 10 bookings, 0 overlaps).

There is no exclusion constraint and no `btree_gist`: the overlap is on buffered spans (buffers before and after, and a day count), which a constraint over the stored span cannot express, and an extension in the shared schema is a risk the plan review declined (`docs/DECISIONS.md`, "TSCH (plan, review round 1; changes Q37.35)"). The same `commandId` again answers the first booking. `cancelBooking` sets the record's status `cancelled` and then the hold `cancelled`.

### The system store of the schedule

`packages/server/src/schedule/records.ts` (`scheduleRecords(tenantId)`) opens the record store as the system principal, restricted to the bound booking type (`ScheduleTypeNotBoundError` for any other type id). It is the schedule's one importer of `@erp/records/system` (`docs/contracts/permissions.md` section 6.1). The sweep, the Calendly deliveries and the AI tools of TSCH2 use it; a member's procedures use the caller's own store.

### Calendly

The connector `calendly` (one `defineConnector` file; operations `current_user`, `event_types`, `scheduling_link`, `webhook_subscribe`, `webhook_get`, `webhook_delete`) runs through the connector registry, `callConnector` and the outgoing-call gate (source `schedule`). `schedule.calendly.connect` takes a connection of that connector and: makes a route key (32 random bytes, base64url) and claims it in `platform.schedule_hook_routes`; makes a signing key (`generateSigningSecret`) and seals it with the secret box; subscribes at Calendly with the callback URL `https://<subdomain>.<tenant domain>/api/schedule/hooks/calendly/<key>` (`tenantOrigin`, `packages/server/src/domain.ts`); then writes `tenant.schedule_calendly`. `schedule.calendly.disconnect` deletes the subscription, releases the route and removes the row.

The route `POST /api/schedule/hooks/calendly/<key>` (`packages/server/src/routes/schedule-hooks.ts`) is open on any host. It reads the exact body (at most 1 MiB), finds the tenant only from the route key, checks the header `Calendly-Webhook-Signature` (`t=<seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`, 180 seconds either side, constant time, through `verifyWebhookSignature`) before it writes anything, and answers `401` alike for an unknown key, a bad signature, an inactive tenant or a feature that is off. `invitee.created` writes a `confirmed` hold and a booking record (source `calendly`); `invitee.canceled` cancels them; the answer is `204`.

### Jobs

| Job | Queue and feature | Runs on | What it does |
| --- | --- | --- | --- |
| `schedule.holds.sweep` | automation, `schedule.core` | schedule, 600 s | holds against records: a `held` hold older than 10 minutes without a record is deleted; a `held` hold with a live record becomes `confirmed`; a `confirmed` hold whose record is cancelled is cancelled; one whose record's times changed takes them through `writeHold` |
| `schedule.calendly.sync` | automation, `schedule.calendly` | schedule, daily | asks Calendly for the subscription (`webhook_get`); makes a missing or disabled one again; stores `synced_at`, or `error_code` for a refusal; a transient failure is retried |

Both are in `packages/server/test/isolation-jobs/schedule.ts` and counted by K1 (34 of 34 jobs).

### The nine procedures

| Procedure | Feature | Grant | Effect | Input to output |
| --- | --- | --- | --- | --- |
| `schedule.settings.get` | `schedule.core` | `customize` | read | none to `{ rules, version, binding, calendly }` |
| `schedule.settings.set` | `schedule.core` | `customize` | change | `{ rules, expectedVersion }` to the same settings; `CONFLICT` `schedule_settings_version` |
| `schedule.settings.bind` | `schedule.core` | `customize` | change | none to `{ binding: { bound, issues } }`; `VALIDATION` `schedule_type_missing`, `schedule_field_missing`, `schedule_field_type` |
| `schedule.calendly.connect` | `schedule.calendly` | `customize` | change | `{ connectionId }` to `{ connected, connectionId, syncedAt, errorCode }` |
| `schedule.calendly.disconnect` | `schedule.calendly` | `customize` | change | none to the same link |
| `schedule.slots` | `schedule.core` | none (record rights) | read | `{ from?, days? }` to `{ timeZone, slots: [{ id, startsAt, endsAt }] }` |
| `schedule.book` | `schedule.core` | none (create right on bookings) | change | `{ slotId, title, customer, location?, notes?, commandId }` to the booking row |
| `schedule.cancel` | `schedule.core` | none (update right) | change | `{ bookingId, commandId? }` to the booking row |
| `schedule.bookings.upcoming` | `schedule.core` | none (read right) | read | `{ limit? }` to `{ rows }` |

No answer holds a route key, a subscription URI, a signing key or a token.

### What TSCH2 relies on

`bookSlot`, `cancelBooking`, `upcomingBookings` and `scheduleSlots` (`packages/server/src/schedule/`), called with `scheduleRecords(tenantId)` as the store and `source: 'ai'`; `@erp/scheduling` for offers (`pickOffers`, `parsePreference`); the booking type and its binding; and the refusal codes in `docs/HOWTO.md`, "Book from code". The source's reminders, conversation and lead changes are not built here.

## Booking from the inbox AI and connected calendars (track TSCH2)

Track TSCH2 connects a tenant's Google or Microsoft calendar to the schedule and lets server code book for a caller: the inbox's AI, a website visitor, a signed-in user (`autobuild/archive/TSCH2/SPEC.md` Q37.50 to Q37.58). It extends "Scheduling (track TSCH)", "OAuth connections (track TOAU)" and "AI replies and takeover in the inbox (track TINB3)". The feature `schedule.calendars` starts off. No screen is built. `packages/server/test/schedule/calendars-flow.test.ts` runs the whole flow once per vendor.

### The two connectors and the provider layer

`google_calendar` and `microsoft_calendar` (`packages/server/src/connectors/types/`) are ordinary connectors with an `oauth` part, so the sign-in, the sealed tokens and their refresh are TOAU's. Each has the operations `list_calendars`, `free_busy`, `create_event`, `get_event` and `delete_event`. `free_busy` answers times and marks only: no title, text or guest. The variables `OAUTH_GOOGLE_*` and `OAUTH_MICROSOFT_*` are read when someone signs in; without them the app runs and the sign-in is refused with `oauth_not_configured`.

`CalendarProvider` (`packages/server/src/schedule/calendars/provider.ts`, with `google.ts` and `microsoft.ts`) is the one interface the job and the procedures use: `listCalendars`, `busyEvents`, `createEvent`, `deleteEvent`. `calendarCall` binds it to a connection of the tenant through `callConnector` (source `schedule`) and the outgoing-call gate. A failure is a `CalendarCallError` with a code and `transient`, never a text of the vendor. `createEvent` with the same booking id answers the first event, and `deleteEvent` of an event already gone is done, so every write may be repeated.

### Tables

| Migration | Table | Restore kind | Holds |
| --- | --- | --- | --- |
| tenant `3730_schedule_calendars` | `tenant.schedule_calendars` | `keep` | one row per tenant: the connection, the provider, the chosen calendar and its zone, `busy_cache` (spans of `start` and `end` only, by a check), `busy_from`, `busy_until`, `synced_at`, `error_code`, `version` |
| tenant `3731_schedule_holds_caller` | `tenant.schedule_holds` | (existing table) | three columns: `caller_kind` (`inbox_lead` or `website_visitor`) and `caller_key` (the lead's id, or the hash of the visitor's token), both or neither, and `calendar_error_code` |
| tenant `3732_schedule_offers` | `tenant.schedule_offers` | `keep` | the times offered to a caller, by kind and key, with `expires_at` |
| tenant `3733_schedule_holds_caller_idx` | `tenant.schedule_holds` | (existing table) | the index `schedule_holds_caller_idx`, made `concurrently` |

The id of a booking's event is in the column `calendar_event_id` that `schedule_holds` already had.

### The job `schedule.calendars.sync`

`packages/server/src/schedule/calendars/sync.ts`, queue automation, feature `schedule.calendars`. It runs every 300 seconds, on `schedule.confirm` and `schedule.cancel` (a hold was confirmed or cancelled) and on `schedule.calendars.changed`. Without a chosen calendar it does nothing. No transaction is open during a call.

1. **The busy cache** (not in a run started by a confirm or a cancel). The events from now for 14 days, or to the end of the last bookable day when that is later, become merged spans in `busy_cache`; past 2,000 spans the rest becomes one span, which blocks more, never less. An event is left out only when its id is the `calendar_event_id` of a hold of this tenant and it lies inside that hold's times, which the booking blocks already. A mark on an event decides nothing: a copy, an event someone moved and an event whose booking no longer exists block their time.
2. **The events**, one hold at a time, at most 20 a run. A confirmed hold of source `manual` or `ai` that has not ended and has no event gets one, and its id is stored on the hold; a cancelled hold with an event loses it. The event holds the title, the times, the customer's name, phone and email, and who booked, each value through `inertLine` (`packages/scheduling/src/text.ts`); no location, no notes, no guests. A run writes to a hold only while its calendar is still the tenant's (the calendar's row is locked `for share` first); otherwise it deletes the event it was making.

A transient failure is thrown and the queue tries again. One of an event's call is thrown only when the run has gone on to the holds after it, so a booking whose event always fails holds back no other: the first such failure is thrown at the end of the batch, or at once after three in a row (`MAX_FAILED_IN_A_ROW`; the vendor is taken to be down). When the run's first call used up its time, one more hold is still taken. A failure that is about one event stores its code in that hold's `calendar_error_code`, and the hold is not taken again. Any other failure stores its code in `error_code` of the calendar's row and keeps the old cache; it ends the run, unless only the busy time could not be read (`invalid_answer`, `response_too_large`, `schedule_calendar_too_many_events`).

**Busy time in slots.** `calendarBusy` is a required input of `scheduleSlots`, `scheduleSearch` and `bookSlot`, so no caller can leave the calendar out by accident. `readCalendarBusy(db, features, now)` (`calendars/busy.ts`) answers it from the cache: nothing without `schedule.calendars` or a chosen calendar, and the old spans when the last sync failed. With them it answers one span from `busy_until`, the end of the last read that worked, on, whenever the slot search at `now` reaches past it: what that read did not cover is not known to be free, so a calendar that has refused us for days blocks more each day, never less (F-3730, review TSCH2S08a). A chosen calendar whose first read was refused (`error_code` without `busy_until`) blocks every time; one only just chosen, neither read nor refused yet, blocks nothing. When that first read has still not worked 120 seconds after the calendar was chosen (`FIRST_READ_GRACE_SECONDS`, on the database's clock from the row's `updated_at`), it blocks every time too: a failure that may pass (a timeout, `http_503`, `http_429`) stores no code, so a vendor that stays down would otherwise leave every time free (F-3732, review TSCH2S08b).

### Booking for a caller (`schedule/booking-callers.ts`)

One module books for three kinds of caller and imports nothing of `inbox/`: `offerTimes(caller, input, now)`, `bookOffered(caller, input, now)`, `cancelBookings(caller, input, now)` and, to read, `liveBooking(caller, now)`. `bookingSeenBy(db, store, bookingId, now)` answers one booking as a member's own store gives it. A refusal is an answer, `{ status: 'refused', code }`; the codes are `schedule_unavailable`, `schedule_no_times`, `schedule_slot_not_offered`, `schedule_slot_taken`, `schedule_slot_unavailable`, `schedule_day_full`, `schedule_caller_booked` and `schedule_nothing_to_cancel`. A malformed proof is a `ForbiddenError`, a malformed input a `ValidationError`.

| Caller | Known by | Acts through | Offers last | Books | Cancels |
| --- | --- | --- | --- | --- | --- |
| `inbox_lead` | the lead's and the conversation's id, from the server's own claim | the schedule's system store | 7 days, per conversation | source `ai`; one live future booking per lead | the lead's live future bookings the system made |
| `website_visitor` | a token of `newVisitorToken()`, kept as its hash only | the schedule's system store | 24 hours, per token | source `manual`; one live future booking per token | that token's live future bookings |
| `user` | their own actor | their own record store | 24 hours, per user | source `manual`, `commandId` honoured, no limit of one | the booking named, as far as their store lets them update it |

Only a slot in `tenant.schedule_offers` for the same kind and key, not expired, is booked, and `bookSlot` checks it again against the bookings and the calendar. "One live future booking" is checked in `writeHold` under the booking lock. The same slot again answers the same booking (`repeated`). The tenant is `caller.db`'s.

**When a caller's booking is live** is one rule for offering, booking, cancelling and reading, `callerBookings` in `schedule/book.ts`: by its record, never by its hold. A member may move the record, and the hold follows only with the next sweep, never once it has ended. The lead's or visitor's holds that are not cancelled are read whatever their end (the newest 200), and their records through the system store:

| Record | What holds |
| --- | --- |
| over, its hold ending later | no booking: none is named, times are offered, a new one is made, a cancel is `schedule_nothing_to_cancel` |
| in the future, whatever its hold's times | live, with the record's time |
| its times cannot be read | live until the hold ends, answered without a time |
| cancelled, not written yet or gone, its hold live | not live, but booking is `schedule_caller_booked` without a `booking` until the sweep ends the hold |

The check under the lock goes by the holds. So `bookSlot` for a caller first gives each confirmed hold of theirs whose record is over that record's times, as the sweep would, in the change of the new hold and under the same lock; the audit row of `schedule.book` names them (`moved`).

**A field the user may not write.** The record store drops such a field and saves the rest. A booking saved without its status or its times is refused as `FORBIDDEN`: its hold is released, and its record cancelled where the user may do that. (The CRM template requires these fields, so there the store itself refuses.) A dropped customer field leaves the booking as it is; the answer shows the record as saved.

What the code over the module owes: the kind and the ids come from server code, never from a request body or a model's input; `db`, `features`, `store` and `actor` come from one request context; the procedure has a feature key of its own and the effect `change`; a public endpoint limits calls per address, because one person can make many tokens. No such endpoint exists yet.

### The tools of the inbox's AI

`decideTurn` (`inbox/ai/reply/generate.ts`) merges the kept tools with those of the list `TURN_TOOL_PROVIDERS` (`inbox/ai/tools/providers.ts`); a tool name given twice throws. A provider sees only what the server knows of the turn (`ProvidedTurn`): the job's tenant and connection, the features of the run's one runtime row, the conversation, the lead, the mode of the claim. The provider `schedule` (`inbox/ai/tools/schedule.ts`) gives its tools when `schedule.core` and `inbox.ai.reply` are on and the schedule is bound:

- `offer_times { preference, count }`, in `draft` and `auto` mode;
- `book_meeting { slot_id }` and `cancel_meeting { reason }`, in `auto` mode only. The reason is not kept.

They call the module as the turn's lead and put its answer into words; no booking rule is in them, and no answer holds a booking's or a lead's id. The calls of one model step run in the model's order. An error a tool did not expect fails the run after the model is done, so the queue tries again.

**A refused reply.** When the guard refuses the reply, the booking this turn made is cancelled and the customer's handover notice says so; a repeated booking and a cancel stay as they are.

**A handover with a live booking** (`inbox/ai/reply/meeting.ts`). Whatever ends a turn in a handover, `runReply` reads the lead's live booking then, through `liveBooking`, after the cancel above. In `auto` mode a handover that sends the customer a text adds a sentence with the meeting's time. One that sends them nothing (a draft, the last failed attempt, the reply limit) puts the booking's id into the subject of the notification `inbox.handoff`, beside the conversation's id: the notification stores no time, and its body names the meeting when it is read, through the reader's own record store (`bodyDetail` of the kind, `packages/server/src/notifications/render.ts`). A reader who may not read the booking or its status sees the body as before. A booking whose time is not known is mentioned without one. What cannot be read, for example with the schedule unbound, is not mentioned, and the handover goes on.

**The prompt.** A provider may name a prompt part (`promptPart`). `buildTurnPrompt` puts the parts of the providers that gave tools after the core text, in the order of their names, and the prompt version becomes `<base version>:<name>.<first 8 hex of the part's hash>`. A turn without such tools has the prompt and the version it had before.

### The four procedures

All have the feature `schedule.calendars` and the grant `customize`. `link` is `{ connected, provider, connectionId, calendarId, timeZone, syncedAt, errorCode, signedIn }`. No answer, audit row or event holds a token, and the audit rows name the connection and the vendor, not the calendar.

| Procedure | Effect | Input to output | Codes |
| --- | --- | --- | --- |
| `schedule.calendars.list` | read | none to `link` with `calendars: [{ id, name, primary, canWrite }]`, or null when not signed in or in a read-only workspace | `errorCode` `schedule_calendar_call_failed` when the vendor refused or failed |
| `schedule.calendars.connect` | change | `{ connectionId }` to `{ url }`, the vendor's sign-in page | `FORBIDDEN` without the grant `config.edit.workflows` as well; `NOT_FOUND` for no connection of the tenant; `VALIDATION` `schedule_calendar_connector`, `oauth_off` without `connectors.oauth`, and those of `connections.oauth.start` |
| `schedule.calendars.choose` | change | `{ calendarId }` to `link` | `VALIDATION` `schedule_calendar_not_connected`, `schedule_calendar_call_failed`, `schedule_calendar_unknown` |
| `schedule.calendars.disconnect` | change | none to `link` | none |

`connect` with another connection replaces the link and empties the cache; with the one already linked it is a renewed sign-in and changes nothing of the link. `choose` clears the event ids and codes of the coming confirmed `manual` and `ai` holds under the booking lock, so the job writes them into the chosen calendar. A new link and `choose` emit `schedule.calendars.changed`, which runs the job at once. Events already in the old calendar stay there after `choose`, another `connect` or `disconnect`.

### The restore lock (Q37.57)

The tenant restore of part 38 replaces the holds of a tenant, and every writer of a hold serializes on the tenant's `schedule_settings` row. So the swap takes the same lock first: the restore manifest (`packages/db/src/tenant-tables.ts`) marks `schedule_settings` with `lockBeforeSwap`, and `lockBeforeSwap` of `packages/server-admin/src/restore/swap.ts` locks the tenant's rows of every marked table `for update` before it replaces any row. A hold written meanwhile is either there when the holds are replaced, and is rewound with the rest, or waits until the swap has committed. Three gaps are left, each narrow (`autobuild/FINDINGS.md`, TSCH2-07b-2, TSCH2-07b-3, TSCH2-10-1).

### Repairs made while the track was hardened and reviewed (TSCH2S07a to TSCH2S09a)

- The reply guard's `prompt_leak` measure also counts a list item of a prompt as quoted without its dash, for the core prompt and for a provider's part (TSCH2S07a).
- `inertLine` also removes the invisible and direction-changing characters U+200B to U+200F, U+202A to U+202E and U+2066 to U+2069 (TSCH2S07a), and U+00AD, U+061C and U+2060 (TSCH2S08a).
- A lead's or visitor's booking is live by its record for offering, booking, cancelling and reading alike; a user's booking saved without its status or times is refused; a search date far outside the calendar is a `ValidationError` of `offerTimes` (TSCH2S07c).
- Every time past the end of the calendar's last read is busy, and a chosen calendar whose first read was refused blocks every time (F-3730, TSCH2S08a).
- The connectors ask for the least scopes their operations need: Google `calendar.calendarlist.readonly` and `calendar.events`, Microsoft `offline_access` and `Calendars.ReadWrite` (F-3731, TSCH2S08b).
- A chosen calendar still unread after 120 seconds blocks every time (F-3732, TSCH2S08b).
- One failing event no longer holds back the other bookings' events (TSCH2-08b-2, TSCH2S08b); the two live tests expect the keys `event`, `id` and `own` of `free_busy` (TSCH2S08b).
- The staff page Connectors keeps its keyboard access with the two calendar rows: its cells of hosts and operations wrap, as on main (TSCH2S09a).

### KPI readings (TSCH2S09b)

| Measure | Reading | Target | Verdict |
| --- | --- | --- | --- |
| K1 | 0 leaks, 2564 cases; tenant tables 98 of 98, procedures 229 of 229, jobs 50 of 50 | 0 leaks | met |
| K2 | 100 % (13003 of 13003) | 100 % | met |
| K4 | 0 failed of 5112 requests; migrations 3730 to 3733 applied under load | 0 failed | met |
| TSCH2-KS3 (AI booking) | 20 of 20 | all pass | met |
| TSCH2-KS4 (calendars) | 44 of 44 | all pass | met |
| TSCH2-KS5 (booking callers) | 50 of 50 | all pass | met |

### What is not built

Moving a meeting (cancel, then book), reminders, rooms, a calendar per member, automatic cleanup of events left behind in a calendar (they block their time until deleted by hand) and every screen (`autobuild/UI_DEFERRED.md`). Google and Microsoft were never called and no real model ran the booking tools.

## Design packs (track TDSN)

- **A pack is data.** `packages/config/src/design/packs/*.json` (today `default.json`, `compact-dark-topbar.json` and `vanyre.json`, the owner's design, which `designPackList()` puts first), schema `1`: `key` (equal to the file name, `^[a-z][a-z0-9-]{1,39}$`), `nameKey` (`common:design.packs.<key>`), `appearance` (`light` or `dark`), `colors.light` and `colors.dark` (each holds all 33 tokens of `DESIGN_COLOR_TOKENS`), `radius`, `spacing`, `fonts` (`sans`, `mono`), `shadows` (`xs`, `sm`, `md`, `lg`), `layout` (`sidebar` or `topbar`) and the optional `components.sidebar` (`sidebar`, `floating` or `inset`). Every value must match a closed grammar (`design/grammar.ts`, hand-written and zod-free): a colour is `#rgb`, `#rrggbb`, `#rrggbbaa`, `oklch(...)` or `rgb(...)`; a radius, spacing, font list and shadow list have bounded forms. No value can carry `url(`, `;`, `{`, `}`, `var(`, `expression(`, `@import` or a named colour, so a pack cannot put CSS of its own in the page. `parseDesignPack` answers the issue codes `unknown_key`, `bad_color`, `missing_token`, `unknown_variant`, `bad_value`, `bad_version` and `missing_key`. The registry (`registry.ts`) imports the files statically and deep-freezes them; no pack is loaded from data at run time.
- **Two entries of `@erp/config`.** `@erp/config/design` is the browser entry (types, grammar, registry, `designVariables`, `appliedDesign`; no zod). `@erp/config/design/schema` holds the zod schema and `parseDesignPack` (tests and server code).
- **What is applied.** `designVariables(pack, mode)` writes only the variables that differ from the `default` pack in the same mode, so `packages/ui/src/styles.css` stays the source of today's look and pack `default` in light mode sets nothing. `appliedDesign(pack, mode?)` returns `AppliedDesign` (`key`, `mode`, `variables`, `layout`, `sidebarVariant`); the mode defaults to the pack's `appearance`.
- **`@erp/ui`.** `@erp/ui` may not import `@erp/config`, so `packages/ui/src/theme/design.ts` mirrors `AppliedDesign` (with its `mode`). `ThemeProvider` takes `design`: it sets `data-design` on the root, the variables, the class `dark` and `colorScheme` for mode `dark`, and the branding colours go on top (a branding `primary` wins over the pack's `--primary`). A switch is applied in place, with no remount; unmount removes what the provider set. `useDesign()` returns the current design. `AppShell` takes `layout` (`sidebar` or `topbar`, which draws a top bar with the navigation and no sidebar) and `sidebarVariant`; absent props take `useDesign()`.
- **Tokens and shadows.** All colours are the 35 tokens (the last two, `signal` and `signal-foreground`, colour items made or suggested by AI and nothing else: the badge variant `signal`, the small piece of `BrandMark`) (`:root`, `.dark` and `@theme inline` of `packages/ui/src/styles.css`); components use token classes, not colours. The shadow utilities read the run-time variables `--design-shadow-xs` to `--design-shadow-lg` whole, so a shadow colour utility (`shadow-<colour>`) or opacity modifier has no effect and is not used (`apps/client/test/design-tokens.test.ts` fails if one appears). The check `design-colors` (`tools/checks/design-colors.mjs`) fails a hex colour, colour function, Tailwind palette class or arbitrary colour in the screen folders; the exceptions are in `tools/checks/design-colors-allow.json`, each with a reason.
- **The selection.** `platform.design_settings` holds the platform default, set by staff and read through `platform_api.design_default()` (no argument; callable by `erp_client`; pinned under CF-8 in the isolation tests). `tenant.design_settings` holds a workspace's own choice (tenant table, `tenant_fn.protect`). `designOf(tenant, runtime?)` in `packages/server/src/design.ts` answers the pack key: the tenant's own choice only while the tenant has the feature `design.packs` (off by default), else the platform default, else `default`; a key the registry does not know is never answered. Each side is read on its own, with no SQL joining the schemas. Procedures: `design.settingsGet` and `design.settingsSet` (tenant, feature `design.packs`, grant `customize`; `settingsSet` is one `commitChange`, action `design.settings_set`, outbox event `design.settings_changed`), and `design.platformGet` (`tenants.read`) and `design.platformSet` (staff permission `design.manage`, held by `owner`; one `authDb('admin')` transaction with its `platform.staff_audit` row). An unknown key answers `VALIDATION` with `unknown_pack`.
- **How each app reads it.** `/api/branding/colors` of a workspace host answers `{ colors, design }` (`design` from `designOf`). `GET /api/design/default` exists on the client app host (route module of stage `open`) and on the admin host (`packages/server-admin/src/app.ts`; 503 `database-unavailable` when the database cannot be read); both answer `{ design }`, need no session and send `cache-control: no-cache`. The client app waits for its first answer (3 s limit, a failure gives `default`) before it draws; query `['branding', 'design-default']`; a workspace waits for its branding, and invalidating `['branding']` reads the choice again. The admin app draws at once with `default` and applies the platform pack in place when the answer arrives. Both pass `appliedDesign(...)` to `ThemeProvider` and `layout` and `sidebarVariant` from `useDesign()` to the shell.
- **When the branding cannot be read.** A workspace whose `branding.get` fails (a shut workspace's payment page) shows the platform default: the client then reads `/api/design/default` as the app host does (`apps/client/src/views/root.tsx`), and only a failure of that too gives `default` (`apps/client/test/design-switch.test.tsx`).
- **What the pack `vanyre` adds in the stylesheet.** The fonts Manrope and Alexandria as WOFF2 files (`packages/ui/src/fonts`), and two rules of the base layer that only `[data-design="vanyre"]` matches: numbers of equal width (`font-variant-numeric: tabular-nums`) and headings `h1` to `h4` at `letter-spacing: -0.02em` (BRIEF.md section 4.1). A utility class on an element still wins over them.
- **The platform's lockup.** `BrandWordmark` (`@erp/ui`, beside `BrandMark`) draws the symbol and the platform's name (`common:brand`, "Vanyre") in weight 700 with letter-spacing -0.035em. The staff console shows it at the top of its sidebar with the badge "Staff" (mockup 27); a workspace keeps its own name beside the symbol.
- **Test helper.** `withPlatformDesignPack(pack, fn)` (`packages/server/src/testing.ts`) sets the platform row under an advisory lock, restores what it found when `fn` returns or throws, and is reentrant; every test that writes or relies on the platform default runs inside it.
- **The mode of a workspace's design.** `tenant.design_settings.mode` (tenant migration `3830`, additive, nullable, check `light` or `dark`) fixes the mode the workspace's pack is shown in; null shows each pack in its own `appearance`. `design.settingsGet` and `design.settingsSet` carry `mode`; a set that omits it keeps the stored mode. The audit detail is `{ before, after, modeBefore, modeAfter }`, the event payload `{ pack, mode }`. `designChoiceOf(tenant)` answers `{ design, mode }` (the mode only while the tenant has `design.packs`, also while it follows the platform default); `/api/branding/colors` answers `{ colors, design, mode }` and the client passes the mode to `appliedDesign`. The platform default has no mode of its own.
- **The pickers** (owner's mockups 27 and 28). Staff: `/design` of the admin app (`apps/admin/src/routes/design/page.tsx`, sidebar entry "Design"): one card per pack with `DesignPreview` and `DesignSwatches` (`@erp/ui`, drawn with token classes inside a box that sets the pack's own variables from its data), its mode and navigation, the platform default marked, and "Set as platform default" for a staff member holding `design.manage` (disabled, with a sentence saying why, for others). The answer of `design.platformSet` replaces the key `Root` reads (`platformDesignQuery`, `['design', 'platform']`, kept through sign-out), so the console switches in place. Workspace: `/settings/design` (`apps/client/src/views/settings/design.tsx`, user menu entry "Design" with the feature `design.packs` and `customize`): a radio group "Platform default" (named, with its picture) and every pack, and the mode (the design's own, light, dark); a save invalidates `['branding']`, so the page switches at once and other open pages at their next branding read. Test: `e2e/design-pickers.spec.ts` (with accessibility scans).

**The `/` and `/p/<pageId>` loaders (QDSN.8, TDSNS15).** `/` and `/p/<pageId>` keep the previous content while their data loads. `indexRoute` (the home redirect) and `pageRoute` in `apps/client/src/router.tsx` have loaders that run after the unchanged sign-in guards (`authRoute.beforeLoad`) and before the shell shows the new page. The page loader (`loadPage` of the runtime) waits for the blocks' code and for the declared reads of the page that have no answer yet in the runtime's query client; a read already cached is not waited for, and a stale one is refreshed in the background. A page that does not open (hidden or unknown) reads nothing and shows `PageNotFound`. The route reaches the runtime's own client through `apps/client/src/page-data.ts`: `runtimeClient(me)` returns the one client of the signed-in tenant and user, `TenantShell` hands it to `AppRuntime` and holds it while mounted. The open page follows the route that finished loading (`shownHref` in `views/shell.tsx`), and the runtime's own navigations (sidebar links, actions, drawers) load the next page first (`navigateWhenLoaded`) and change the address and the page together; a newer navigation, or one the address left meanwhile, drops an older one. `/p/` has no `loaderDeps`: a change of query string on the same page does not wait for data. Cold start: a first load of `/p/<id>` (or `/` with a home page) draws the page with its data at first paint. Warm start (T13A, TDSNS14a): a start from the device copy waits for no read on its first `/p/` load, before a shell holds the runtime's client (`loadRuntimePage` returns at once when `deviceBootFor(me)` gives a boot); `RuntimeDataProvider` then hydrates the rows `device.open` confirmed in its first render, or the blocks show their own loading state, and every later navigation waits as above (`apps/client/test/page-data-warm-start.test.tsx`). A failed read shows the block's own error text, never the app error view, and a block whose read is still loading shows its own loading text. The test is `apps/client/test/page-data-pages.test.tsx` (with `packages/runtime/test/nav/load-page.test.tsx`). It closes the rows track TNAV2 wrote about `/` and `/p/`.

## Navigation choice (owner's design, 19 December 2026)

Which navigation the shell shows is chosen for the desktop and for the phone apart: the side menu (`side`), the bottom bar (`bottom`) or both (`both`). The owner's mockups are `autobuild/designs/vanyre/mockups/Nav*.dc.html`; the brief is `autobuild/designs/vanyre/BRIEF.md` section 6.

- **Shell** (`packages/ui/src/layout/app-shell.tsx`): `AppShell` takes `navigation: { desktop, mobile }` (`ShellNavigation`; the side menu everywhere when absent), `bottomNavLabel` and `moreLabel`. A phone is a window under the sidebar's breakpoint (`useIsMobile`, 768 px). `side` is the pack's own navigation: the sidebar, or the bar in the header for a pack with the `topbar` layout. `bottom` adds `BottomNav` after the content: attached to the bottom edge on a phone (icon over label), floating and centred under the content in a wider window (icon beside label), in the sidebar's colours. It shows the first entries of the navigation, at most `BOTTOM_NAV_MAX` (5); with more, the last place is a "More" menu of the others; a branch opens a menu of its pages. An entry without an icon shows its first letter. Without the side navigation the brand moves to the start of the header and the sidebar button is not drawn. The root element carries `data-navigation`.
- **Settings** (`packages/server/src/shell/settings.ts`, the first module on the settings registry): module `shell`, keys `navigation.desktop` and `navigation.mobile` (one of `side`, `bottom`, `both`; default `side`; preset and tenant layers) and `navigation.members` (tenant layer only: up to 100 entries `{ user, desktop, mobile }`, a user once, `null` meaning the workspace's choice). They are stored, versioned and audited by `settings.module.set` (feature `settings.module`, grant `customize`); `docs/SETTINGS.md` lists them.
- **What a member gets** (`packages/server/src/shell/navigation.ts`): `me.get` (and `device.open`, which shares `buildMe`) answers `navigation: { desktop, mobile }` for a tenant with `settings.module`: the member's own entry for a device class when there is one, else the workspace's value in force. Without the feature the field is absent and the shell shows the side menu.
- **Client**: `apps/client/src/views/shell.tsx` passes `me.navigation` to `RuntimeShell`; `/settings/navigation` (`views/settings/navigation.tsx`, user menu entry "Navigation" with the feature and `customize`) has one card per device class with a switch for each navigation (the only one that is on cannot be switched off) and, for a user who also holds `manageMembers`, the members with a choice of their own. A save reads `me` again, so the shell follows without a reload.
- **Page tabs**: sub-navigation of one page is the existing block `tabs` (one slot per tab, the active tab in the address), set per page in the builder; nothing new was built for it.
- **Tests**: `packages/ui/test/app-shell-navigation.test.tsx`, `packages/server/test/procedures/me-navigation.test.ts`, `e2e/navigation.spec.ts` (with accessibility scans).

## Knowledge base (track TKNW)

Track TKNW (design part 37) keeps what a business states about itself as short facts the AI may use, and reads them from the tenant's website. It reuses what main has: the outgoing-call gate (`@erp/egress`), the job queue (`@erp/jobs`), `commitChange`, the model adapter `askModel`, `countDaily` and `UsageCounters`, `countRequest` and the procedure meta. Only the parts main did not have were ported from the owner's repository (`THIRD_PARTY.md`).

**Package `@erp/knowledge` (pure).** `packages/knowledge` has no database, network or clock. `categories.ts` (`KNOWLEDGE_CATEGORIES`, `CORE_CATEGORIES`; also the subpath `@erp/knowledge/categories`, which the API contract imports because it depends on nothing else), `text.ts` (`cleanText`, `cleanLine`, `comparable`, `slug`, `shortHash`), `html.ts` (page reading with htmlparser2), `robots.ts` (a wrapper over `robots-parser`, agent `VanyreBot`), `frontier.ts` (`pageKey`, `isCrawlable`, `pagePriority`, `siteHosts`, `MAX_PAGES` 60, `MAX_DEPTH` 3), `extract.ts` (`quoteIsOnPage`, `moneyAmounts`, `verifyFacts`) and `rank.ts` (`searchTerms`, `askedCategories`, `byDisplayOrder`, `rankFacts`).

**Tables (tenant, migrations 3700 to 3702).** `knowledge_sources` (one website per workspace; `status` idle, queued, crawling, ready or failed; `last_error_code` holds crawl codes only), `knowledge_items` (the facts; `origin` manual, website or import; a stored `search` column with a GIN index) and `knowledge_crawl_pages` (the frontier and each page's `state`: queued, read, unchanged, disallowed, off_site, failed; its `content_hash` and `error_code`). Each starts its key with `tenant_id`, is protected with `tenant_fn.protect` and is `restore` in `TENANT_TABLES`.

**Flow.** `knowledge.sources.add` and `knowledge.sources.crawl` queue the job `knowledge.crawl` (topic `job.knowledge.crawl { sourceId }`, feature `knowledge.crawl`). The job runs `crawlSlice` in slices: each slice reads at most 8 pages within about 14 s and 16 MiB, then asks to run again (`again`), the cursor being the page rows. Every request goes through the gate with `sitePolicy(siteOf(url))` (https only, the site's host and its `www.` twin, redirects not followed by the gate: the crawl follows up to 3 hops itself, so robots.txt and the policy are checked on every hop). A host whose robots.txt cannot be read ends the run `failed`. A page that changed writes the event `knowledge.page.changed { sourceId, urlHash, contentHash, url, title, description, text }`, which the job `knowledge.extract` takes, one page each. The extraction checks the billing stage (`restricted` or `shut` marks the page `knowledge_spend_paused`) and the daily AI allowance (`limits.aiRequests` or `DEFAULT_DAILY_REQUESTS`, counted with `countDaily`; over it `knowledge_ai_limit`), then makes one `askForFacts` turn with `askModel` and the forced tool `record_facts`. The answer passes `verifyFacts` (a fact's quote must be on the page; money figures must be on the page; no instruction text), then `storeWebsiteFacts` writes it to `knowledge_items` in one change with the audit row and the events `knowledge.item.changed` and `knowledge.page.extracted`. A fact a person edited or archived is never changed by a crawl; a tenant holds at most 80 active website facts and 500 active facts in all. A run that fails marks the page `knowledge_extract_failed` (on the last attempt, before the model call); the page's problems stay on the page row, the source keeps the crawl's.

On robots.txt, precisely: only the start host's robots.txt that cannot be read (a server error: `robots_unavailable`; a call the gate refused: the gate's code) ends the run `failed` with that code on the source; one on the `www.` twin fails only the twin's pages, with the code on their rows.

**Bounds.** The runner cuts a job run at 20 s. A crawl slice ends within about 14 s and checks its signal before each hop; one extraction turn sends at most 8,000 characters of a page and asks for at most 1,500 tokens within 12 s (`EXTRACTION_TIMEOUT_MS`), with no SDK retries, and is given up after `CALL_LIMIT_MS` (14 s); writes through `ctx.commit` are refused once the run is cut off.

**Interface of design part 37 section 10, as built** (`packages/server/src/knowledge/index.ts`): `coreFacts(tenantId)` returns the pinned facts and the facts of the core categories, not archived, at most 60, in display order; `retrieveKnowledge(tenantId, query, { limit })` returns the facts relevant to a message (default 8, at most 20), best first, from full text on the `simple` configuration (each word of `searchTerms` a quoted prefix) and the categories the message asks about, merged by `rankFacts`; `KnowledgeFact` is `{ id, category, title, content, origin, pinned }`. Both read only through `getTenantDb(tenantId)` and never return an archived fact. The same module exports the reusable per-site crawl: `crawlSlice`, `readPage`, `DEFAULT_CRAWL_LIMITS`, the `CrawlPageStore` interface (`known`, `queued`, `fetched`, `record`), `siteOf` and `sitePolicy`. A caller with another kind of crawl (the shape part 39's `crawlSite` can wrap) gives the gate, the policy and its own store; nothing else of the knowledge source is needed.

`coreFacts` answers `KnowledgeFact[]`; `retrieveKnowledge` answers `{ id, category, title, content }` per fact (no `origin` or `pinned`), the shape `knowledgeFactSchema` of the contract gives `knowledge.search`.

**Procedures** (`packages/api-contract/src/contract/knowledge.ts`, `packages/server/src/procedures/knowledge.ts`):

| Procedure | Feature | Grant | Effect |
| --- | --- | --- | --- |
| `knowledge.sources.list` | `knowledge.crawl` | `customize` | read |
| `knowledge.sources.add` | `knowledge.crawl` | `customize` | spend (queues the first crawl) |
| `knowledge.sources.remove` | `knowledge.crawl` | `customize` | change (deletes the pages, archives the website facts no person edited) |
| `knowledge.sources.crawl` | `knowledge.crawl` | `customize` | spend (3 crawls of a site per UTC day, counted with `countRequest` by tenant, bare host and day) |
| `knowledge.items.list` | `knowledge.core` | `customize` | read |
| `knowledge.items.create` | `knowledge.core` | `customize` | change |
| `knowledge.items.update` | `knowledge.core` | `customize` | change (marks the fact edited) |
| `knowledge.items.archive` | `knowledge.core` | `customize` | change |
| `knowledge.items.pin` | `knowledge.core` | `customize` | change |
| `knowledge.search` | `knowledge.core` | any member | read |

An id of another workspace answers `NOT_FOUND`, a stale `expectedVersion` `CONFLICT`. No answer holds a person's id, a job payload or a page's text. Both feature keys start off.

**Model adapter.** `AskModelInput` of `packages/server/src/adapters/model.ts` gained the optional members `toolChoice` (`{ tool }`, forces one tool), `maxOutputTokens` (capped), `abortSignal`, `timeoutMs` and `maxRetries`; a caller that sets none behaves as before. Since the merge with main (TEVLS01b), `maxOutputTokens` is one member for both tracks, capped at 16,000 (the largest limit a caller asks for, the evaluation judge), and main's `signal` is combined with `abortSignal` and `timeoutMs` into the one signal `generateText` gets.

## Knowledge in AI answers and industry playbooks (track TKNW2)

Track TKNW2 (design part 37) puts a business's facts into the AI replies and adds industry playbooks: staff-maintained guidance for one trade (a *segment*), researched with the model's web search and published by staff, in which a workspace may replace whole sections.

**Facts in the reply prompt.** With `knowledge.core` on for the turn, the inbox reads `coreFacts(tenantId)` and puts them in the business block ("What you know") through `factsBlock`, and gives the model the tool `look_up_facts`. The reply guard additionally admits the amounts of the core facts and of the facts looked up in the turn, and no other new ones. The prompt's render version is 3; with knowledge off the section reads as before.

**The fact look-up, for every automation** (`packages/server/src/knowledge/look-up.ts`): `lookUpFactsTool(tenantId, seen, options)` is a read-only AI SDK tool on `retrieveKnowledge`. The tenant is the run's, closed over when the tool is built; the input has one field, `question`, and other keys are dropped. `options`: `description`, `noMatch`, `limitReached`, `maxCalls` (1 to 10, default 3), `limit` (default 8) and `retrieve` for tests; the defaults name no caller. A call is counted before the read; a failed read answers a neutral `status: rejected` and is logged. `seen` collects the facts returned, which is what the run may state. `factsBlock(facts, empty)` shows facts as data in one `<facts>` block, one line each. The inbox is the first caller, with its own texts in `inbox/ai/tools/knowledge.ts`. An automation without a model loop calls `retrieveKnowledge` or `coreFacts`.

**Playbook documents** (`@erp/knowledge/playbooks`, pure; it imports only `@erp/money` besides its package). `document.ts` holds the schema (moved unchanged from TINB3's prompt), the section names and labels, `parsePlaybookSchema`, `parsePlaybookDocument`, `parsePlaybookSection`, the rules `documentRuleIssues` (money only in price norms, no instruction to the assistant, distinct sources), `completenessIssues` with `COMPLETENESS_MINIMUMS`, `describeIssues` and `normalizeUrl`. `diff.ts`: `diffPlaybooks`, `summarizeDiff`. `sources.ts`, the search ledger: `createSearchLedger`, `recordSearches`, `findSource` (only pages a search returned count, never the model's own tool input). `starter.ts`: `starterPlaybook`. `placeholders.ts`: `placeholderPlaybook`, `PLACEHOLDER_PLAYBOOK_SLUGS`, `tradeSegment`. `overrides.ts`: `OVERRIDABLE_SECTIONS` (all but `sources`), `isOverridableSection`, `applyOverrides`. The rules read a text in several forms (as the prompt shows it, without invisible characters, full-width forms as plain ones; F-3710 to F-3712). They filter known wording and are no proof: staff review a draft, and playbook text stays data in the prompt.

**Tables.** Tenant `3710`: `knowledge_playbook_overrides`, key `(tenant_id, section)`, protected with `tenant_fn.protect`, `restore` in `TENANT_TABLES`, content at most 65,536 bytes, with the published version it was written against. Platform `3711`: `knowledge_playbooks`, key `(segment, version)`, `status` generating, draft, published, retired or failed, at most one published and one generating row per segment, `document` at most 262,144 bytes; `erp_client` holds no privilege on it. A tenant reads it only through `platform_api.knowledge_playbook_published(segment)`, which answers the published version's number and document and nothing else. The research conversation is never stored.

**Generation.** The task table of the model adapter (`AI_TASKS`, T13C) has the row `knowledge.playbook` (default route, effort `high`, 16,000 output tokens). `packages/server/src/adapters/web-search.ts` gives the provider's web search tool; only the default route has it, and it is given only to runs without tenant data, because the model's queries leave the platform. One generation is one `runModelSteps` call (`packages/server-admin/src/playbooks/generate.ts`: at most 12 steps, 3 searches a step, three research steps through `finish_research_step`, then the strict tool `submit_playbook`, at most 3 submissions, the document checks before anything is stored). There is no own loop.

The staff worker runs it in a loop of its own (`startPlaybookRunner`, `playbooks/runner.ts`): every 30 s it claims one `generating` row under a lease of 600 s, longer than the call's timeout of 480 s; a lost lease starts again from the stored brief, at most 3 attempts; at most 3 generations are open at once. It is not a staff job, because a job is cut at 20 s and runs inside a tenant, and it is not part of the fleet tick or the cron route, whose budgets are seconds while a research call takes minutes. So without the worker nothing is generated. It stops with `FLEET_TICKS=off`, and without `ANTHROPIC_API_KEY` and `AI_MODEL` it says once that it is off. The log holds codes, counts and, for a failed call, the error's class and status.

"Off" means that no model is asked, not that rows wait: without the two variables a pass still claims a waiting row and ends it `failed` with `playbook_search_unavailable`. Only with `FLEET_TICKS=off`, or without the worker, does a row stay `generating`. A call that failed or ran out of time (`playbook_model_failed`) goes back to a later pass within the 3 attempts; every other failure code ends the row at once.

**Procedures.** Staff (`packages/server-admin/src/procedures/playbooks.ts`; each write has one staff audit row in its transaction, without document text) and tenant (`packages/server/src/procedures/knowledge.ts`):

| Procedure | Feature or staff permission | Grant | Input -> output |
| --- | --- | --- | --- |
| `staff.playbooks.list` | `templates.read` | staff | `segment?` -> the segments (at most 500), or the segment's newest versions (at most 50) with document, research pages, issues, completeness and diff to the published one |
| `staff.playbooks.generate` | `templates.write` | staff | `segment`, `name`, `description?`, `regions?` -> `{ segment, version, status: generating }` |
| `staff.playbooks.edit` | `templates.write` | staff | `segment`, `document`, `basedOn?` -> a new draft and its completeness |
| `staff.playbooks.publish` | `templates.write` | staff | `segment`, `version` -> `published`; the one before becomes `retired` |
| `knowledge.playbook.get` | `knowledge.playbooks` | `customize` | none -> `{ segment, version, placeholder, document, overriddenSections, overrides }` |
| `knowledge.playbook.override` | `knowledge.playbooks` | `customize` | `section`, `content` -> `{ section, version }`; refused by path and code |
| `knowledge.playbook.reset` | `knowledge.playbooks` | `customize` | `section` -> `{ section, reset }` |

**Segment and use.** The workspace's segment is `tradeSegment` of the inbox setting `playbook.trade`; no row and no procedure input names it. `playbookFor(tenantId, segment)` (`packages/server/src/knowledge/playbooks.ts`) answers the published playbook of the segment with the tenant's valid overrides, or null; overrides are checked again on every read, and one that breaks a rule is skipped. With `knowledge.playbooks` on, the reply engine gives that one snapshot to the prompt and to the guard; when it is null, or the feature is off, the built-in placeholder of the trade is used, without overrides. Price norms reach the model only with `playbook.usePriceNorms`. The feature key `knowledge.playbooks` starts off.

`tradeSegment` makes the trade a slug and maps the other names of a built-in trade to its slug ("roofers" is `roofing`, "electrician" is `electrical`). A name that makes no valid slug ("Heating & cooling") has no segment, so the workspace stays on a built-in placeholder.

## Dated audit log and outbox (track T11A)

The audit log and the outbox are written by every save, so their tables only grow. Track T11A
(`docs/design/part-11.md` 2.1 to 2.8, 3.1, 4.1, 10) brought new tables cut into parts by time, so that
old months can leave the database without a lock on a table that people write to. This section
describes what was built; where it differs from the design, the code and `docs/DECISIONS.md`
("Final build, track T11A") win. Contracts changed: `docs/contracts/tenancy.md` §1.4, §1.5, §1.7,
§2.3 and §5.1 to §5.4 (record lines in `docs/DECISIONS.md`, each with its review).

### The tables

| Table | Replaces | Parts | Key |
| --- | --- | --- | --- |
| `tenant.audit_log_v2` | `tenant.audit_log` | one per UTC month, `tenant_time.audit_log_v2_y2026m12`, and a default part | `(tenant_id, id)` |
| `tenant.outbox_v2` | `tenant.outbox` | one per UTC day, `tenant_time.outbox_v2_d20261208`, and a default part | `(tenant_id, id)` |

- **Parts by id, not by time.** Both are `partition by range (id)`; the bounds come from time
  through `tenant_fn.uuid7_floor(t)` (and `tenant_fn.uuid7_time(id)` back). The key stays the frozen
  `(tenant_id, id)`, and a lookup of an outbox row by id touches one part. A row whose id is no
  UUID version 7 lands in the default part and is never lost; a row beyond the last part also lands
  there (overflow) and the next owner run moves it.
- **The old tables stay.** Nothing is dropped or renamed. `tenant.audit_log` and `tenant.outbox`
  keep their rows until the switch and, for a closed tenant and for events still to deliver, after
  it. Reads and writes go through the parents; the parts live in schema `tenant_time`, on which the
  app roles hold nothing (tenancy §1.5). Both app roles may select from and insert into `audit_log_v2`
  and `audit_log`, each only its tenant's rows (`erp_client` reads since migration `1220`, T12GS03a;
  tenancy §1.4, §5.3). The outbox has the four verbs for both roles.
- **Registered for restore and deletion.** Both are `keep` in `TENANT_TABLES`
  (`packages/db/src/tenant-tables.ts`); `tenant_fn.purge_tenant` reaches them through the parents.
- **The registry `lifecycle.dated_tables`** (`parent`, `unit` day or month, `ahead`, `retention`
  `outbox`, `archive` or `drop`, `keep_days`) names what the owner run keeps. Rows today:
  `tenant.audit_log_v2` (month, 24 ahead, `archive`) and `tenant.outbox_v2` (day, 45 ahead,
  `outbox`, 14 days). The horizon is wider than the design's 3 months and 7 days because app
  processes never hold the owner's URL (see "Who makes the parts"). Only `erp_migrator` writes the
  registry; `erp_admin` reads it.

### The flag and the code that follows it

- **`lifecycle.settings`, key `logs`,** is `legacy` or `v2` per tenant database. A database that
  holds no audit row when `1120_lifecycle_schema.sql` runs (a fresh install, a new tenant database)
  starts on `v2`; one that holds rows stays `legacy` until the switch. A missing row counts as
  `legacy`; an unknown value throws.
- **`logTables(tx)`** (`packages/db/src/logs.ts`, exported from `@erp/db`) answers
  `{ audit, outbox }` with the table names for the flag. The flag is read lazily inside the write
  transaction and kept 30 seconds (`LOG_FLAG_CACHE_MS`) per process and database; the cache,
  the clock and the test seam live on `globalThis`. `resetLogFlagCache()` empties it. `commitChange`
  (`packages/db/src/write-path.ts`) writes the audit row and the outbox rows to the tables the
  flag names; `processOutbox` (tests only) claims from `outbox_v2` first and then the old table.
- **Readers read both tables.** `AUDIT_LOG_SOURCE` is the SQL text of the union of the two audit tables: the
  rows of `audit_log_v2` plus the rows of `audit_log` that have no twin there, with the columns of
  `audit_log`, for `from ${AUDIT_LOG_SOURCE} a`; `OUTBOX_SOURCE` is both outbox tables joined by
  `union all`. Always add `a.tenant_id = $1` beside row-level security. `audit.list` with a date
  filter adds an id bound (`uuid7_floor`) so that only the months concerned are read, and reads the
  ids that are no version 7 through a second branch.
- **The outbox helpers act by id on both tables:** `outboxRow(tx, id, { lock? })` (v2 first, then the
  old table), `updateOutboxRow(tx, id, { processedAt?: 'now', attempts?, availableAt? })` (true
  when a row of that id was found in either table) and `settleOutboxRows(tx, ids)`. The job runner,
  `cancelJob`, the rebuild, `@settle`, `jobs.retry` (answer `CONFLICT`, `data.reason`
  `event_gone`, when the row is in neither table, its day dropped) and the restore swap call them;
  no file outside `packages/db/src` names a log table. The check `log-tables`
  (`tools/checks/log-tables.mjs`) enforces it: it fails for any file outside `packages/db/src`,
  `packages/db/migrations`, `packages/db/online`, `tools/perf`, `tools/rehearse`, `tools/kpi`,
  `tools/checks` and test folders that names `tenant.audit_log`, `tenant.outbox` or either `_v2`.
- **Tests.** The shared test databases run on `legacy` (`LOGS_TEST_FLAG`, set by
  `tools/db/global-setup.mjs`); `pnpm test:logs-v2` runs the frozen `write-path.test.ts` and the
  track's log tests on `v2`; a test that must hold in both states uses `testLogFlag()` and
  `useTestLogFlag(flag | null)` of `@erp/db/testing` (never exported from `@erp/db`).

### Who makes the parts

This replaces design 2.5's definer function. A SECURITY DEFINER function that creates tables is
refused by rule 2i of `packages/db/test/security/definer-rules.ts`, so **parts are made and dropped
only by the owner, in TypeScript, on a direct `erp_migrator` connection.** No function in `pg_proc`
runs that DDL.

- **`maintainDatedPartsOn(sql, { from? })`** (`packages/db/src/dated-parts.ts`) is the run. It
  refuses with `DatedPartsError` code `owner_required` unless the connected role owns
  `lifecycle.dated_tables` and every registered parent (a superuser is refused too, so every part
  is owned by `erp_migrator`). It takes an advisory lock, sets `lock_timeout` 500 ms, then for each
  registry row creates the missing parts from the month or day of `from` (default now) to `ahead`
  units after the current one (`create table … (like …)`, `tenant_fn.protect`, a check constraint
  with the bounds, `attach partition`, the constraint dropped), moves overflow out of the default
  part, and drops outbox days over `keep_days` old (at most two per run, oldest first) unless a
  row is still to deliver (`processed_at is null and attempts < 10`). Forced row-level security is
  switched off for a part only inside its sub-transaction and is on again after every run, also after
  an error. Refusals are `invalid_from`, `part_name_taken`, `dated_table_invalid` and
  `owner_required`.
- **`maintainDatedParts(databaseId, { from, env })`** runs the same on the migrator pool of one tenant
  database. It is **owner only and not exported from `@erp/db`**: owner code (`migrate.ts`,
  `tools/db/parts.mjs`, `packages/db/src/logs-switch.ts`) imports `packages/db/src/dated-parts.ts`
  by path.
- **Where it runs:** after the files of every tenant database in `pnpm db:migrate` (so every release
  tops the parts up), in `pnpm db:parts [--target <t>] [--from YYYY-MM-DD]` (the owner's daily
  schedule, `docs/HUMAN_TODO.md` section 6), and in the switch. With 24 months and 45 days
  ahead, a release at least every six weeks, or the daily `pnpm db:parts`, keeps every save in
  its part. The result of each run is a list of actions: `created`, `moved`, `dropped`, `kept`
  (a day with a row still to deliver stays), `skipped` (a lock was not granted within 500 ms, or
  another run holds the advisory lock; retried at the next run) and `waited`.
- **`datedPartsStatus(databaseId)`** (exported from `@erp/db`) reads `tenant_fn.dated_parts_status()`
  as `erp_admin` (a definer function that only reads the catalog; tenancy §1.7 gives `EXECUTE` on it
  and on nothing else of the family). `datedPartsReport` (also in `logs.ts`, because the rule names
  the log tables) turns the status into the warnings `horizon_short`, `overflow` and `drops_late`;
  `datedPartsDatabaseIds()` lists the databases the process has a connection for (the environment's
  and the registry's; `{ registry: false }`: the environment's alone).
- **The admin cron route** (`packages/server-admin/src/lifecycle/parts-tick.ts`, after the drain) looks
  at each database of `platform.databases` once per UTC hour (job cursor `lifecycle.parts:<database
  id>`), logs `lifecycle.parts` and reports each warning once per database and hour through
  `throttledReport`. A database without an admin connection is skipped until the next hour. When the
  registry cannot be read, that is reported and only the databases of the environment are looked at;
  any other is logged as skipped with that reason and its cursor is not set, so the next call looks at
  it again. It creates and drops nothing. What the warnings mean and what to do:
  `docs/RUNBOOK.md`, "Dated parts: the hourly warnings".

### The switch

- **Order at a release:** `pnpm db:migrate` (the flag stays `legacy` on a database with audit rows),
  deploy, let the old build (API and workers) end, then `pnpm db:online`, whose step
  `packages/db/online/1150_logs_switch.ts` (engine `packages/db/src/logs-switch.ts`) sets the flag to
  `v2`, waits `LOGS_SWITCH_WAIT_MS` (75 s: the flag cache, a worker's transaction limit and 15 s of
  margin; the design said 60), and moves the audit rows of every active tenant: the owner run
  from the month of the tenant's lowest version 7 id, a copy `audit_log` → `audit_log_v2` in batches
  of 1,000 (`on conflict do nothing`), then a delete of the old rows whose twin is equal in every
  column. No write pause is needed: new readers read both tables, and the flag changes only after
  the old build has stopped. An old row without an equal twin stays and is counted as `mismatched`
  (target 0); rows still without a twin after three rounds are `left` and stay readable through the
  union.
- **Every batch is one `commitChange`** as the migrator (audit action `logs.copy`, `logs.catch_up` or
  `logs.delete`, event `logs.switched`); the state of the step (`flippedAt`, the tenant in progress,
  counts) is saved after every batch, so a stopped step continues. `pnpm db:logs switch` runs the same
  engine on demand with its state in memory; `pnpm db:logs status` reads it back. The switch is not
  exported from `@erp/db`.
- **The old outbox is not copied.** Its open rows are delivered by the new readers.

### The daily sweep

The job `lifecycle.sweep` (`packages/server/src/jobs/lifecycle-sweep.ts`; queue `bulk`, feature
`core`, every 86,400 seconds, once per active tenant) deletes, in batches of 1,000 within 5 seconds a
run, rows of the old `tenant.outbox` over 14 days old that are processed or failed
(`SWEEP_OUTBOX_DAYS`) and rows of `tenant.jobs_done` over 15 days old whose event is in neither
outbox table (`SWEEP_JOBS_DONE_DAYS`). The SQL is `sweepOldLogs` in `packages/db/src/logs.ts`. Each
batch that deletes rows is one `commitChange` (audit action `lifecycle.sweep`, event
`lifecycle.swept` with the counts); a run with nothing to sweep writes nothing. It returns `again`
while rows remain.

### What later parts rely on

- **Names:** `logTables`, `AUDIT_LOG_SOURCE`, `OUTBOX_SOURCE`, `AUDIT_TABLES`, `OUTBOX_TABLES`,
  `outboxRow`, `updateOutboxRow`, `settleOutboxRows`, `resetLogFlagCache`, `sweepOldLogs`,
  `datedPartsStatus`, `datedPartsReport`, `datedPartsDatabaseIds` (all from `@erp/db`);
  `maintainDatedParts` and `maintainDatedPartsOn` (owner only, by path); the registry
  `lifecycle.dated_tables`; the flag `lifecycle.settings` `logs`.
- **A later dated log** (workflow runs, webhook deliveries, email messages) creates its parent like
  `1121_audit_log_v2.sql` (key `(tenant_id, id)`, ids from `newId()`, `partition by range (id)`, a
  default part in `tenant_time`, `tenant_fn.protect`), gets its `TENANT_TABLES` entry and row factory
  (`docs/HOWTO.md`, "Add a dated table"), and registers itself with one row in its own migration:
  `insert into lifecycle.dated_tables (parent, unit, ahead, retention, keep_days) values (…)`. The
  owner run then keeps it (makes and drops its parts) with no code change; the hourly look watches only the
  two tables named in `WATCHED` of `packages/db/src/logs.ts`, so a later table adds itself there if it
  needs a warning. `retention` `outbox` and `drop`
  drop old parts (`outbox` unless a row is pending); `archive` parts are dropped only after an
  archive (T11F).
- **For TS6 (several databases, moving a tenant):** everything above is per tenant database and exists
  in every one by migration; a database migrated from empty starts on `v2`. Loops over databases
  read `platform.databases` and connect through the `_<ID>` variables (`maintainDatedPartsOn` per
  database in `pnpm db:parts`, `datedPartsStatus(databaseId)` hourly). To move a tenant, copy
  through the parents `tenant.audit_log_v2` and `tenant.outbox_v2` (never the parts), and copy the old
  `tenant.audit_log` and `tenant.outbox` too: they may still hold rows of a closed tenant and of
  events not yet delivered. Remove the tenant from the old database with `purgeOrder(databaseId)` and
  `purgeTenantBatch(tenantId, table, 1000)` (T11F), never `purge_tenant` in one call. Run the owner
  run on the new database from the month of the oldest copied row (`--from`), so that every copied
  audit row finds its part.
- **Measured** (`autobuild/kpi.json`, `docs/KPI_LOG.md`): KL1 the switch under load, 0 failed of
  7,979 requests, no audit row lost or doubled, no event lost, `mismatched` 0; KL2 the p95 of a
  record save on `v2` +4.1 % against `legacy` (target at most +10 %).

## Portals: sign-in and address (track T20A)

Facts from the code and the T20AS DECISIONS lines (design: `docs/design/part-20.md`). Track T20A
builds the first part of the customer portal: the people outside a workspace sign in on a portal
address of their own and see who they are. The screens are deferred (`autobuild/UI_DEFERRED.md`, rows T20A).

**Two APIs.** The portal API is `createPortalApp` (`packages/server/src/portal/app.ts`, exported as
`@erp/server/portal`), a second Hono app beside the member API. It loads nothing of the sign-in
library, `auth/`, `billing/` or `procedures/` (dependency rule `portal-no-member-path`, and the
rule `portal-reaches-staff` for staff packages): no member procedure and no `/api/auth/*` route
exists on it, and the member API never reads the cookie `erp_portal`.

**Request path, in order.** (1) request id `p-<id>` (a sent one is ignored), (2) security headers
with `x-robots-tag: noindex, nofollow` and `cache-control: private, no-store`, (3) origin check,
(4) body limit 2 MB, (5) settings refusal (a production `PORTAL_DOMAIN` that `portalDomainProblem()`
refuses answers on every route, `/api/health` too), (6) build check, (7) the open routes (health),
(8) `portalHostStage`, (9) `portalStateStage` (the gate), (10) usage (one `usage_add` per request the
gate let through), (11) the host routes: `GET /api/portal/bootstrap`, `GET /api/portal/logo`, the
sign-in start, verify and sign-out routes, (12) `/api/rpc/*` through `portalRpcStage`, (13) anything
else 404. The gate runs before the host routes and before usage (DECISIONS, T20AS04): a refused
request records no usage. Every stage is mounted on `*`.

**Shared helpers.** `packages/server/src/middleware/common.ts` holds what both APIs use:
`requestIdStage(make)`, `securityHeadersStage(extra)`, `originStage()`, `bodyLimitStage(maxSizeOf)`
and `settingsRefusalStage(problemOf)`; `RuntimeReader`, `RUNTIME_TTL_MS` and `runtimeReaderWith` are
in `middleware/runtime.ts`, `fileAnswer` in `routes/files.ts`. The portal's runtime reader passes the plan's
limits as they are (a portal has no seats).

**The portal host** (`portal/domain.ts`, `portal/host.ts`). `portalDomain()` is `PORTAL_DOMAIN`
(trimmed, lower case, no port, no trailing dot) or, when unset, `portal.<tenant domain>`.
`portalLabelOf(hostname)` returns the one label (letters, digits, hyphens, 1 to 63) directly before
the portal domain, or null. `resolvePortalHost(hostname)` resolves `<label>.<tenant domain>` through
`resolveWorkspace` (the frozen `resolveTenant` and the rule that a platform host is never a workspace);
the preview name (`__tenant`, `x-tenant`) counts only under `previewAllowed()` and only on a portal
host. The address is derived, never stored. `portalDomainProblem()` (production only) refuses a set
value that is not a hostname, equals or lies under `APP_DOMAIN` without lying under the tenant domain,
or has `APP_DOMAIN` or the tenant domain under it. Custom portal domains are T20E.

Custom portal domains, a tenant's own hostname for its portal, are described in "Custom portal domains (track T20E)" below.

**The gate** (`portalStateStage`, `portal/state.ts`). Unknown host, tenant not `active`, no feature
`portal`, no `portal_settings` row or not enabled: `404 NOT_FOUND` on every route, sign-in included.
Billing stage `shut`: `402 TENANT_LOCKED` on every route except `GET /api/portal/bootstrap`, which
answers and reports `locked` (the design's `tenant_runtime.locked` is this stage here). The settings
row is cached 30 s per app; `dropPortalSettings(tenantId)` empties it in every app of the process
after a write. The stage `restricted` is applied per procedure (`effect: 'change'` answers
`TENANT_READ_ONLY`).

**Tables** (migration `packages/db/migrations/tenant/2000_portal_identities.sql`; all four with
`tenant_id` first in the key, `tenant_fn.protect`, and restore kind `keep`, never rewound by a tenant
restore, `packages/db/src/tenant-tables.ts`): `portal_settings` (on or off, title, `session_hours`,
`remember_days`; a security setting), `portal_users` (people outside the workspace; personal data
that must not come back after a removal), `portal_codes` (code hashes) and `portal_sessions`.

**Code flow and session.** The start (`portal/signin.ts`) answers `{ challengeId }` for every address
and never before the floor `PORTAL_START_MIN_MS` (800 ms); only an `invited` or `active` user of an
enabled portal gets a six-digit code (`crypto.randomInt`, only the SHA-256 of `<challengeId>:<code>` is
stored, valid 600 s, 5 tries), within 5 codes per user and 200 per tenant in 60 minutes; the code is
platform mail sent while the floor is waited for. The verify keeps the same floor, counts every try in
one `commitChange`, compares in constant time, and on a match marks the code used, makes the user
`active` and the session. Lock order of every portal write: the `portal_settings` row, the
`portal_users` row, then codes and sessions. The start and the verify each run as one write
transaction for every well-formed request and look the address or the challenge up inside it, in the
`authorize` of their `commitChange` (rolled back when there is nobody): so a write the tenant's database
refuses (§4.1, `TENANT_MOVING`) or the cap on database work refuses gives the same answer after the same
floor for a known and an unknown address. A session is a `portal_sessions` row whose `token_hash`
is the SHA-256 of a 43-character token held only by the cookie `erp_portal` (host-only, `HttpOnly`,
`SameSite=Lax`, `Path=/`, `Secure` except plain `http` on localhost, `Max-Age` only for "stay signed
in" where the tenant offers it). A request reads the session in one query and never writes (no sliding
renewal). Sign-out deletes the row.

**Portal contract.** `portalContract` (`packages/api-contract/src/portal/`) has `portal.me` and
`portal.profileSet`; every procedure starts from `portalProcedure({ feature, access, effect })`.
`portalRpcStage` (`portal/rpc.ts`) runs in this order: unknown path 404, access (`session` reads
`erp_portal` of this host, else 401; `session-or-link` behaves as `session` until T20D), tenant state
and feature (404), the billing stage (`restricted` refuses `change`), then the oRPC router
(`portalRouter` in `portal/procedures.ts`). Only the portal contract is served on a portal host.
`pnpm contract:export` writes `contract-<date>-<build>-portal.json` beside the tenant and admin
exports.

**Member procedures** (feature `portal`, grant `manageMembers`, on the member API): `portalSettings.get`
and `.set`, `portalUsers.list`, `invite`, `update`, `disable`, `enable`, `remove`, `resendInvitation`,
`sessionsEnd` (procedure table above). Each write is one `commitChange` whose audit detail never holds
an address; a disabled, removed or re-addressed user loses every session and code in the same
transaction; switching the portal off deletes every portal session and code of the tenant.
`tenantPortalUrl(tenantId, path)` builds invitation links.

**Hosting.** `apps/portal` is a third hosting project with an API-only build (no `vite.config.ts`;
`isApiOnly` in `tools/build/functions.mjs`): `server/hosted.ts` is the function entry, `server/index.ts`
the local server (`pnpm dev:stack` starts it on port 3102 with `PORTAL_DOMAIN=portal.localhost:3002`).
The project needs no `TENANT_SECRETS_KEYS`. `deploy-config` and `deploy-build` check it with their own rules.

**Emails** (`portal/emails.ts`). The code mail is platform mail (never held or suppressed, counted as
`emails_sent` of the portal's tenant); the invitation is tenant mail to someone outside the workspace
(its log row names the portal user, kind `portal.invitation`, and holds no subject, body, link or code).
Neither logs an address or a code (`withoutSecrets`). Locally both land in the fake inbox
(`FAKE_INBOX_DIR`, default `.tmp/inbox`).

**What T20B to T20E add.** T20B: portal roles, permissions and the hash of design 2.13 in
`permissionsVersion`; T20C: records and actions for portal users; T20D: public links (`session-or-link`);
T20E: custom portal domains and `HOSTING_PORTAL_PROJECT_ID`. The portal screens come from the owner's mockups.

## Custom portal domains (track T20E)

Facts from the code, the step reports and the T20ES DECISIONS lines (design: `docs/design/part-20.md`
sections 2.23, 3.3 and 4; where they differ the code wins). A tenant with the feature `portal.domains`
reaches its portal on a hostname of its own, besides the default `<workspace>.<PORTAL_DOMAIN>`. The
page for it is deferred (`autobuild/UI_DEFERRED.md`, row T20E); the procedures work.

**Table and functions.** Migration `packages/db/migrations/platform/2002_portal_domains.sql` adds
`platform.portal_domains` (hostname is the primary key; tenant, DNS record, state, requested, checked and
failing-since times) and six definer functions `platform_api.portal_domain_resolve`, `_request`,
`_activate`, `_check_record`, `_deactivate` and `_due`, each with a fixed `search_path` ending in `pg_temp`,
qualified types, granted by name to both app roles (lines in the frozen `client-role.allow.json`). It also
re-creates `domain_request` (same signature) so that a hostname held by either table is `HOSTNAME_TAKEN`.
**One hostname, one table:** `domain_request` and `portal_domain_request` take the same transaction lock
(`pg_advisory_xact_lock(hashtextextended('platform.hostname:' || hostname, 0))`) before they read either
table, so two requests for one name cannot both commit; migration `2003_portal_domains_provision_lock.sql`
(T20ES04) makes `provision_tenant` take that lock and refuse a portal name (`SUBDOMAIN_TAKEN`); since the
merge of main, `2004_portal_domains_provision_merge.sql` holds the one current body (T06B's trial rules of
`0643` plus that lock), so the order the migrator applied 0643 and 2003 in does not matter. A name at or
under the parent of any tenant's subdomain row is `RESERVED_HOSTNAME` (compared without LIKE); the procedures
also refuse names at or under `APP_DOMAIN`, `TENANT_DOMAIN` and `PORTAL_DOMAIN` before the platform is asked.
The name `portal` is a reserved subdomain. Error codes are the code's (`HOSTNAME_TAKEN`, `INVALID_HOSTNAME`,
`RESERVED_HOSTNAME`, `TOO_MANY_DOMAINS`, `DOMAIN_NOT_FOUND`).

**The custom path of `resolvePortalHost`.** A host without a portal label is looked up with
`portal_domain_resolve` (active names of active or closed tenants only; the preview name is never read on it).
Without a database call it refuses a name that is no hostname, lies at or under the portal, tenant or app
domain, or is a platform host. Found rows are cached 30 s **per process** (`portalDomainResolver`, a
`ttlCache` of `RUNTIME_TTL_MS`; a null is never cached). `dropPortalDomain(hostname)` forgets a name in the
process that removes it; other processes keep it at most 30 s, during which every old cookie of the name is
refused because its session rows are already gone. `portalStateStage` answers 404 on every route of a custom
name when the tenant's features lack `portal.domains`.

**Host-bound session** (tenancy §6.7). `readPortalSession(db, token, host?)` adds `and s.host = $3`; the
request path, the sign-out route and the test sign-in pass `sessionHostOf(url)`, the form the row was written
with, so a cookie of the default host is refused on a custom name and the reverse.

**The hosting project.** The portal's names live on their own hosting project, `HOSTING_PORTAL_PROJECT_ID`
(never a fallback to `HOSTING_PROJECT_ID`); the adapter (`adapters/hosting.ts`) takes a project argument.
The hosting mock keeps one set of names per project and refuses a name the other holds (the provider's 409,
`HostingConflictError`). The unavailable rule: the portal project is unavailable while the variable is unset
(blank counts as unset) and production applies or `HOSTING_API_TOKEN` is set; every call then throws
`HostingUnavailableError`, `portalDomains.request` and `.verify` answer `NOT_FOUND`, `.list` shows pending
rows with `record: null`, and the job records nothing.

**Procedures.** `portalDomains.list`, `.request`, `.verify` and `.remove` (`packages/server/src/procedures/portal-domains.ts`),
feature `portal.domains` (new key, starts off), grant `customize`. The workspace's and the portal's names share
one implementation, `packages/server/src/custom-domains.ts`, driven by a `DomainSurface` (`WORKSPACE_DOMAINS`,
`PORTAL_DOMAINS`). Audit actions `portal.domain.request`, `.activate`, `.removed`, `.expire`, `.warn`,
`.deactivate` (object kind `portal_domain`).

**Sessions end with the name.** Removal (platform row first, drop from this process's cache, then one
`commitChange` `portal.domain.removed` deleting the tenant's `portal_sessions` with `host` = the name), expiry
and the 48-hour deactivation (`endPortalSessions`, reason `expired` or `deactivated`) all end them; every
activation deletes the sessions left on the name in its own `commitChange` (detail `sessionsEnded`).

**The job.** `domain-recheck` has a portal path beside the workspace path (`DomainJobPath`), run after it with
its own count of 5 names per call. Only tenants whose runtime features hold `portal.domains` are asked for
`portal_domain_due`; a tenant without the key keeps its rows untouched until it has the key again. Rules as
for workspaces: a pending name expires after 7 days, an active name is checked hourly, a failure of 60 minutes
or more is warned, 48 hours of failing deactivates it; an error of the hosting records nothing. The warnings
reuse the topics `domains.expired`, `domains.failing`, `domains.deactivated` with `scope: 'portal'` and the
same three outbox handlers; the email says "portal address" (`portalDomain*` texts of `en.json`). A handler
throws on any other scope.

**Tenant deletion and export.** The export lists `platform/portal_domains.jsonl` (`PLATFORM_TABLES`);
deletion removes the tenant's rows before `platform.tenants`; a restore keeps the table (`RESTORE_OUTSIDE`,
as `tenant_domains`: DNS and hosting are outside facts).

**Isolation.** `packages/server/test/isolation/portal-domains.test.ts` (K1) covers B against A's names, the
six functions as `erp_client`, host-bound sessions, session removal, the reserved name and the provisioning
race; the threat model rows PD-1 to PD-9 (`docs/THREAT_MODEL.md`) name the residual risks, among them the
per-process cache (PD-6).

## CRM depth: quotes and interactions (track T10D)

Track T10D added three record types, their role rules and one print template to the CRM template
(`templates/crm`). It added no page, navigation entry, button or screen. The quotes, lines and
interactions are data: they are reached through the `records.*` procedures, search across types,
CSV export and the AI tools. The quote print template is reached only through `print.preview` and
`print.render`, for a tenant with the feature `print.templates`. Facts here are from the code and the
reports of T10DS01 to T10DS06.

### Record types

| Type | Id | Fields (in `order`, ids `0190f200-0000-7000-8000-…`) |
| --- | --- | --- |
| `quote` | `…000000000106` | `number` `…11601` (text, label field, number pattern), `deal` `…11602`, `company` `…11603`, `contact` `…11604` (references, `indexed`), `status` `…11605` (choice: draft, sent, accepted, declined, expired), `issued_on` `…11606` and `valid_until` `…11607` (dates), `notes` `…11608` (long text), `total` `…11609` (money, computed) |
| `quote_line` | `…000000000107` | `quote` `…11701` (required, `indexed` reference to `quote`, `onDelete: 'cascade'`), `position` `…11702`, `product` `…11703` (required, label field), `description` `…11704`, `quantity` `…11705` (required), `unit_price` `…11706` (money, required), `discount_pct` `…11707`, `amount` `…11708` (money, computed) |
| `interaction` | `…000000000108` | `kind` `…11801` (call, meeting, email), `subject` `…11802` (required, label field), `happened_at` `…11803` (required) and `ends_at` `…11804` (date and time), `direction` `…11805` (inbound, outbound), `body` `…11806`, `company` `…11807`, `contact` `…11808`, `deal` `…11809` (indexed references) |

All three use `json` storage. Computed fields and defaults use the formula language of track T07D:

- `quote_line.amount` is computed in mode `save` (it reads only its own record):
  `ROUND(quantity * unit_price * (1 - IFBLANK(discount_pct, 0) / 100))`. It is written by the store in
  every create and update.
- `quote.total` is a stored rollup, mode `job`: `SUM(quote_line.amount)` with `stored: true`. It reads
  the lines through the `indexed` reference `quote_line.quote`, and the jobs `formula.recalc` and
  `formula.recompute` keep it up to date. For existing records it fills in the background
  (`formulas.status`).
- `quote.number` has the number pattern `Q-{YYYY}-{seq:4}`.
- Defaults: `issued_on` is `TODAY()` and `valid_until` is `ADDMONTHS(TODAY(), 1)`. `status` has no default.
- Deleting a quote deletes its lines (`onDelete: 'cascade'`).

No formula text was changed to plan: every formula of the template plans (KD1, proved by
`packages/server/test/crm-template.test.ts`).

### Role rules

In `templates/crm/objects/roles.json`, each role (`admin`, `sales`, `viewer`) has on the three types the
same `read`, `create`, `update` and `delete` rules as on `deal` (`sales` keeps its `ownerId = user.id`
conditions). `viewer` has a field rule hiding `quote.total`, `quote_line.unit_price` and
`quote_line.amount`, as it hides the deal's `amount`. `interaction` has no field rule. A role with no
rule on the types (`limited`) gets nothing. The proof is `packages/server/test/crm-template.test.ts`: it
runs seven operations per role on `deal` and on each new type through the record store and requires
the same answers. `packages/server/test/crm-template-reach.test.ts` checks the hidden money in
`records.get`, `records.list`, `records.totals`, search, CSV export, `print.preview` and the AI tools,
and `packages/server-admin/test/crm-upgrade.test.ts` checks it in the loaded configuration.

### The quote print template

`templates/crm/objects/print_templates.json` holds one page, `quote_print`
(`…000000003018`, feature `print.templates`, roles admin, sales and viewer). Its root is
`print.document` (A4, for the type `quote`, parameter `id`). Its blocks are `print.image` (the
logo), `print.text` (the title), two `print.fields` (the company's name and address, reached through
the reference `company`; then number, issue date, valid-until date and status), `print.lines` (the
`quote_line` rows through `quote_line.quote`: product, description, quantity, unit price, discount,
amount), `print.totals` (the quote's `total`) and `print.pageNumber`. It is reached only through
the procedures `print.preview` and `print.render`; no screen or button calls them for a quote.
Because the print build reads as the person, `viewer` gets the document without the unit prices,
amounts or total, and `limited` gets `print_template_missing` (404 `NOT_FOUND` through
`print.preview`). The proof is `packages/server/test/print/crm-quote.test.ts` (with the fake PDF
renderer).

### What did not change

No file under `packages/*/src` or `apps/` changed. There is no migration, no new feature key and no
tenant table. The screens of the track are not built (owner rule 16): the timeline of related
records, the quote pages, the logging buttons, the calendar page and the browser proof are the five
T10D rows of `autobuild/UI_DEFERRED.md`. An upgrade of an existing customer is proved by
`packages/server-admin/test/crm-upgrade.test.ts`; `pnpm seed` adds demo quotes, lines and
interactions (`tools/seed/crm-seed.test.ts`).

## 26. The model adapter, routes and the evaluation set (track T13C)

**One adapter.** `askModel` and `askText` in `packages/server/src/adapters/model.ts` are the only
way the platform asks a model. They keep one shape and were extended in place on the AI SDK's
`generateText` (`ai`, `@ai-sdk/anthropic`); there is no second adapter and no own agent loop.
Without a key a scripted stand-in answers.

**Routes.** `default` is Anthropic's API. `eu` is `@ai-sdk/amazon-bedrock` (subpath `/anthropic`)
in `AI_BEDROCK_REGION`, with the credentials `AI_BEDROCK_ACCESS_KEY_ID` and
`AI_BEDROCK_SECRET_ACCESS_KEY` (no `AWS_*` variable is read). A tenant is put on the EU route by
the feature `ai.route_eu`, read through `routeOf` (`packages/server/src/ai/route.ts`). The EU route
never falls back to the default route: if Bedrock is not set or fails, the call fails.

**Tasks.** `AI_TASKS` (today `chat`) and `AI_TASK_SETTINGS` (`packages/server/src/ai/tasks.ts`) give
each task a model (`'default'` is `AI_MODEL`), an effort, an output limit and an optional
`evidence` (the report under `docs/ai-eval/` that justifies another model). `AI_TASK_OVERRIDES` is
the deployment's own JSON, per task and partial; a malformed value refuses start with
`ai-task-overrides-invalid`.

**Effort and caching.** Effort and the prompt-cache marker are set through `providerOptions` of
`generateText`, per route.

**Refusal fallback.** When the model declines, the question is asked once more of
`AI_FALLBACK_MODEL` (default route) or `AI_BEDROCK_FALLBACK_MODEL` (EU route, same region). With
none set a refusal is final. A structured turn (`output`, as `@erp/ai-evals` asks) that is declined
counts as a refusal too, also when the declined reply carries text the AI SDK cannot parse; a turn
that names no task runs with fixed settings (`AI_MODEL`, effort `high`, 1,024 output tokens).

**Errors.** `AI_DECLINED` (the model declined, also after the fallback) and `AI_UNAVAILABLE`
(with `data.reason`, for example `route` or `provider`) are the two errors of `ai.ask`. The chat
block shows one text for each (`error.declined`, `error.unavailable`).

**Metrics.** `countModelUsage` (`packages/server/src/ai/usage.ts`) counts on the existing usage
counters: `ai_tokens`, `ai_input_tokens`, `ai_output_tokens`, `ai_cache_read_tokens`,
`ai_cache_write_tokens`, and per task `ai_tokens.<task>` (today `ai_tokens.chat`). `MODEL_PRICES`
and `costOf` (`packages/server/src/ai/prices.ts`) turn usage into a cost; the prices are checked
against the vendor with the first live evaluation (`docs/HUMAN_TODO.md`).

**The evaluation set.** `packages/server/test/ai-eval`: `world.ts` (a seeded tenant world),
`cases/<task>/` (the cases), `checks.ts` (permission, injection, canary and quality checks),
`runner.ts` (runs a case through the real `ai.ask`), `eval.test.ts` (runs every case on the
stand-in) and `cli.ts` (`pnpm ai:eval`, writes the report). `pnpm kpi:ai` measures KX1 (safety)
and KX2 (quality) on the stand-in; KX3 (live) needs a key. The check `ai-tasks`
(`tools/checks/ai-tasks.mjs`, part of `pnpm check`) refuses a task on another model without an
`evidence` report in the shape `pnpm ai:eval` writes.

**Files.** `packages/server/src/adapters/model.ts`, `packages/server/src/ai/{tasks,route,usage,prices}.ts`,
`packages/server/src/procedures/ai.ts`, `packages/blocks/src/blocks/chat/conversation.ts`,
`packages/server/test/ai-eval/**`, `tools/ai-eval/run.mjs`, `tools/kpi/ai.mjs`,
`tools/checks/ai-tasks.mjs`.

## 27. Builder help (track T13E)

A person describes a page, fields or a workflow and gets proposed draft operations (feature
`ai.builder`, off unless granted). Nothing is written: a proposal changes a copy only, and the
person applies it through `builder.draftApply` (staff: `templates.draftApply`), where every grant
and kind check of the builder runs again. No tool applies or publishes.

**Flow.**

- Tenant: `aiBuilder.propose` (`packages/server/src/procedures/ai-builder.ts`; any of the three
  edit grants; `effect: 'spend'`; the handler also needs `builder`) reads the draft and its layers
  as `builder.draftGet` does (`draftWithLayers`), refuses a stale `draftRev` (`CONFLICT`
  `draft_rev`), takes the kinds from the caller's grants and features (`allowedKindsOf`, never from
  the input) and calls `proposeDraftOps`. Route: `routeOf`. The returned `doc` is materialized, as
  `builder.draftGet` gives it.
- Staff: `templates.aiPropose` (`packages/server-admin/src/procedures/templates-ai.ts`; permission
  `templates.write`) calls the same `proposeDraftOps` on a template draft: every kind but `role`,
  every feature on, key prefix empty, default route. It reads the platform's template tables only,
  no tenant.
- `proposeDraftOps` (`packages/server/src/ai/builder-help.ts`) runs the AI SDK tool loop through
  the adapter's `runModelSteps` (task `builder.propose`: the default model, effort `high`, 4,096
  output tokens; section 26) and returns `ops`, `summary`, `issues` and `doc`. A failure other than
  an unreachable model is a `BuilderRunError`, which quotes no prompt.

**Tools.** `focus` (`page`, `data`, `workflow`, `any`) narrows which tools are offered; a proposal
may still touch any allowed kind.

| Tool | Offered | Gives |
| --- | --- | --- |
| `describe_draft` | always | the objects of allowed kinds; one whole by id; the body of the page in focus |
| `block_types` | kind `page` in focus | the block catalogue, types whose feature is on |
| `record_types` | `record_type` or `field` in focus | the record types and fields |
| `workflow_format` | `workflow` in focus | the schema of a workflow body and the step types whose feature is on |
| `propose_ops` | always | takes the operations and answers with the issues |

A list of draft objects or one body in an answer is at most 60,000 characters (`next`/`from` reads
on; a larger body is `too_large`), and an answer holds at most 50 issues. `block_types` and
`workflow_format` answer whole; their size follows the code, not the draft.

**The kind filter.** `page` and `nav_item` need `config.edit.pages`, `record_type` and `field`
`config.edit.data`, `workflow` `config.edit.workflows` and `workflows.core`; `theme` and `view`
also need their own feature; `role` is never allowed. Other kinds are never listed or described,
and asking for one answers as an unknown id does. An operation on a kind not allowed is dropped
with `kind_not_allowed` (kinds resolved by `opKinds`, shared with the builder procedure in
`config-edit-rules.ts`), and an `add` whose id did not come from a `new:<name>` placeholder with
`invalid_id`.

**Validation.** The kept operations go through `applyOps` on a copy; then come the `stackIssues` the
draft did not already have (workflow rules included), `changeIssues`, `featureIssue` and the block
settings of every touched page (`block_settings`). With issues the first proposal goes back to the
model once for a repair; the next one is final and is returned with the issues it still has, so a
caller must read `issues` before it offers to apply. A proposal `applyOps` refuses, or one of more
than 60 operations (`too_many_ops`), returns no operations and the draft unchanged. A run has at
most 8 steps.
Since track T12D a touched field that lost one of its tags is an issue too (`tags_removed`): roles hide and
lock fields by tag, so a body written without them would show the field.

**Block catalogue.** The server may not import `@erp/blocks`, so `pnpm ai:catalogue`
(`tools/ai/block-catalogue.ts`) writes `packages/server/src/ai/block-catalogue.json` (type,
feature, version, title, settings schema, slots). The check `ai-catalogue`, part of `pnpm check`,
fails when the file differs from a fresh run.

**In the builder.** `DraftSource.propose` (`packages/builder/src/source.ts`) exists for a tenant
when `me.features` holds `ai.builder`; the staff template source
(`apps/admin/src/routes/templates/source.ts`) has it too. Neither applies anything. The panel that
would call them is not built (`autobuild/UI_DEFERRED.md`), including the browser's own check of
block settings with its registry.

**Metering.** A tenant call counts against the daily limit `ai.ask` uses (`countDaily`,
`limits.aiRequests`), adds one `ai_requests` and each step's tokens as `ai_tokens.builder.propose`.
It also carries `meta.quota` `ai.tokens_month`, as `ai.ask` does: once the tenant's AI tokens of the
month reached that quota, the request path answers `402 QUOTA_EXCEEDED` before the handler runs, so
the model is not asked and no AI usage is counted. In `observe` the call goes on and
`over.ai.tokens_month` is counted beside its usage.
A staff call is not metered per tenant: at most 200 a day per staff member (`countDailyKey`), and a
call that reached the model writes one staff audit row with its tokens and model, the description
`[redacted]`.

**Evaluation.** `packages/server/test/ai-eval/cases/builder.propose/` holds 12 cases, run on the
stand-in by `eval.test.ts` and `pnpm ai:eval --task builder.propose`; `pnpm kpi:ai` measures them
as KX7 (every proposal applies; no operation beyond the caller's grants). The live run needs a key
(`docs/HUMAN_TODO.md`).

**Known limit.** A workflow step cannot set a choice field to a fixed option (the formula
language), so builder help cannot propose such a step either.

## Plans, trials and billing stages (track T06B)

Track T06B (design `docs/design/part-06.md`) makes the plans and what a tenant may do in each billing stage data, adds trial offers and a card-less trial, lets the billing user change plan and seats, and moves the stage from a job to a computed function. Five platform migrations (`0640` to `0645`, all additive).

**Tables** (platform schema). `0640_billing_plans.sql`: `billing_policy` (key, grace days, shut days, trial read-only days, reminder days after a failed payment and before a trial's end, `readonly_features`; the row `default` is made by the migration and is what a plan or tenant with no policy follows); new columns of `plans` (`public`, `status`, `seat_min`, `seat_max`, `sort`, `billing_policy`, a language-map description); `trial_offers` (scope `campaign`, `prospect` or `plan`, code, email, plan, days, `card_required`, `features_off`, `limits`, `max_uses`, `uses`, `valid_until`, status; one active plan offer per plan); `trial_uses` (one row per card-less trial: address hash and network-address hash; no foreign key to the tenant, so the rows outlive a deleted tenant); `signups.trial_offer_id` and the signup status `trial`; new columns of `tenant_overrides` (policy, `override_reason`, `override_by`, `override_at`; `grace_days` and `shut_days` are now nullable with no default, so a null means "follow the policy"). `0641`: the `tenant_billing` columns `trial_ends_at`, `trial_offer_id`, `state` (check on the six names) and `state_since`. `0644_billing_notices.sql`: `billing_notices` (tenant, key, kind, recipient role, `claimed_at`, `sent_at`, attempts; no grant to `erp_client`).

**The computed state.** `platform_api.billing_state(tenant_id)` (`0641`) reads the dates, the policy, the subscription and the trial on every call, so access never waits for a job. The first of five rules decides: (1) a closed tenant is `closed`, stage `shut`; (2) an overdue payment (`past_due_since`) is `past_due`, then `restricted`, then `shut` by the grace and shut days (the tenant's own days win over the policy's, `grace_until` and `shut_until` over both); a failed payment never gives `closed`; (3) a card-less trial (`trial_ends_at` set and no `auth.subscription` row that ever got a first payment) is `trialing` until the end, `restricted` until `close_at`, then `closed`; a subscription row in `incomplete`, `incomplete_expired` or `paused` does not end that rule, a paid trial whose subscription later ended is `active`; (4) a trialing subscription is `trialing` until its trial end; (5) otherwise `active`. The policy order is the tenant override, then the plan's `billing_policy`, then `default`; a missing row falls back to the column defaults (14, 30, 30 days) and never opens or shuts a tenant. `billing_stage` (the five stage names of T01A) is now a call of `billing_state` (`stage`). `billing_advance(limit)` and `billing_notices_claim(limit)` (`0644`) are the sweep's two platform functions; `0645_billing_races.sql` makes `billing_state` STABLE so a tenant deleted during a sweep cannot raise `TENANT_NOT_FOUND`, and adds `billing_subscription_attach` (advisory lock per tenant, one current subscription per tenant). `plans_public()` lists active public plans; `tenant_set_plan(tenant_id, plan)` writes `platform.tenants.plan_key`. All are security definer functions with `pg_temp` last and grants by name, in the function table of `docs/contracts/tenancy.md` section 3 (record lines in `docs/DECISIONS.md`); `billing_advance`, `billing_notices_claim` and `plans_public` take no id and are the `ACROSS_TENANTS` exception of the K1 registry (`packages/server/test/isolation-inputs/platform-api.ts`).

**The server gate.** `packages/server/src/middleware/tenant-state.ts` reads `billing_state` through the shared reader `runtimeReaderWith` of `packages/server/src/middleware/runtime.ts` (30 s cache per tenant, dropped by `noteBillingChange`; the portal API uses the same reader with the same allowance, `portalRuntimeReader` of `packages/server/src/portal/app.ts`, so a feature off for a tenant is off on the portal host too) and applies two pure functions of `packages/server/src/middleware/allowance.ts` (re-exported by `packages/server/src/billing/state.ts`; outside `billing/` because tenant mail, which the portal bundle loads, uses them): `applyTrial` (in `trialing`, the offer's `trial_features_off` are removed and its `trial_limits` laid over the limits) and `applyReadOnly` (in `restricted`, when the policy has `readonly_features`, only those features stay, plus the lock-exempt ones: `LOCK_EXEMPT_FEATURES`, computed from the tenant contract, today `core`, and `billing.self_service` once it holds a lock-exempt procedure). A computed state `closed` gives `status: 'closed'`, so the request path answers NOT_FOUND at once. `tenantAllowance` (same file) applies the same rules outside the request path (tenant mail limits). `me.get` and `billing.status` carry `state` and `trialEndsAt`. A trial cannot add a custom domain (`domains.custom` is off by default in an offer).

**Staff procedures** (`packages/api-contract-admin`, `packages/server-admin/src/procedures`). `plans.list`, `get`, `save`, `setFeature`, `setLimit` (`plans.write`; `setFeature` refuses the override-only `staff` entitlement); `billingPolicies.list` and `save` (optimistic `expectedUpdatedAt`); `overrides.setStage` (`billing.override`: policy, grace and shut days, `until`, a reason of 1 to 500 characters, stored with who and when); `trials.offers.list` (`tenants.read`), `trials.offers.save` and `trials.offers.end` (`plans.write`), `trials.extend` (`billing.override`; only a card-less trial that never paid; the decision is read from `billing_state`). Every write is audited (`plan:<key>`, `billing_policy:<key>`, `trial_offer:<id>`, `tenant:<id>`). `overrides.get` and the tenant view compute grace days and dates from `billing_state`. The screens are deferred (`autobuild/UI_DEFERRED.md`), except the Plans pages below.

**The Plans pages of the admin app** (owner, 19 December 2026). `/plans` (`apps/admin/src/routes/plans/page.tsx`, sidebar entry "Plans" for roles that hold `tenants.read`) lists the plans (`plans.list`: name, key, status, number of features and of workspaces); `/plans/$planKey` lists every feature of `FEATURES` (`@erp/config`) with its description and a switch "On the plan" that calls `plans.setFeature` and puts the answered plan in both cached answers (`storePlan`, `routes/plans/queries.ts`). `admin.core` and the override-only `staff` are not listed. Without `plans.write` the switches are disabled and the page says so. A workspace gets a feature its plan gained within the 30 s cache of its state, new workspaces at once; a workspace's own override still wins. Editing a plan's other fields, limits, billing policies and trial offers stays deferred. Test: `e2e/admin/plans.spec.ts` (with accessibility scans).

**Signup with an offer and the card-less trial.** `signup.start` (`packages/server/src/procedures/signup.ts`) always calls `trial_offer_resolve(plan, offer, email)` (`0642`: campaign by code, then prospect by address, then plan offer; active, within `valid_until`, uses left). A card offer is stored by `signup_set_offer` (re-checks offer, plan and address) and sent to Checkout as `subscription_data[trial_period_days]` (`createCheckout` of `billing/checkout.ts`, 1 to 730 days). A card-less offer creates no Checkout: the code store `packages/server/src/auth/signup-code.ts` stores a six-digit code in `auth.verification` (`signup-code:<signupId>`, SHA-256 and wrong attempts; 5 wrong codes end the signup; sends share the 5 an hour of `limitCodeRequests` through `countCodeRequest`) and `signup.verify` checks it, then calls `signup_mark_trial(signup, ip_hash)` (`0643`). The abuse rules, all in that function under locks: the offer must be card-less, active, in date and below `max_uses`; one card-less trial per address ever (`trial_uses`, prospect offers excepted); at most three from one network address (HMAC of the first `x-forwarded-for` entry) in 24 hours; a refused trial writes the funnel event `trial_refused` (and a one-day marker the status reads) and `signup.status` then offers the normal Checkout. An accepted one writes `trial_started`, and `provision_tenant` (re-created for `paid` or `trial`) sets `trial_ends_at` and `trial_offer_id` without a payment. `payment_completed` is not recorded for it. A refused or card offer counts `uses` only when a tenant is made.

**The billing user's procedures** (`packages/server/src/procedures/billing.ts`, feature key `billing.self_service`, off for every plan until the owner decides; all lock-exempt, so they work in `restricted` and `shut`). `billing.plans` (current plan, seats and state, and `plans_public()` with each plan's Stripe price found by lookup key = plan key), `billing.preview` (`previewChange`, Stripe `invoices.createPreview`), `billing.change` (`updateSubscription`, `always_invoice` for an increase, `create_prorations` for a decrease; one `commitChange` with audit action `billing.change` and event `billing.changed`) and `billing.checkout` (`createTenantCheckout` for a tenant with no current subscription, e.g. after a card-less trial). Guard `billingUserOnly`: the billing user only, no support session; inputs are strict, so a body naming a subscription, customer or tenant is refused. Checks in order: `no_subscription`, `plan_not_available`, `seats_out_of_range`, `SEAT_LIMIT`, `no_price` (`billing/change.ts`). The Stripe calls are in `billing/stripe.ts`; the stand-in `tools/stripe-mock` has the matching routes.

**The plan follows the subscription.** `keepSubscription` in `billing/events.ts` calls `followPlan`: the plan becomes the price's lookup key through `tenant_set_plan` (an unknown key is ignored), for `billing.change`, the `customer.subscription.updated` webhook and `attachTenantCheckout` (a completed session that names a tenant and no signup; kept only when tenant, organization, customer and subscription all match and the tenant has no other current subscription, through `billing_subscription_attach`). The sign-in plugin reads its plans from `plans_public()` (5 minute cache). The plan lives only in `platform.tenants.plan_key`; KB1 measures the new features within 60 s.

**The sweep and the notices.** `billingAdvanceJob` (`billing/advance-job.ts`, entry `billing-advance` of the cron list in `packages/server/src/cron.ts`) runs at most once in ten minutes for the whole installation (a cursor `billing.advance` and process memory; it ignores the tenant id). It calls `billing_advance(200)` until nothing is returned (stored state follows the computed one; an ended card-less trial is closed, a failed payment never closes) and `billing_notices_claim(200)`: each due notice (`payment_failed`, `trial_ending`, `restricted`, `shut`, `closed`; key date a UTC day; only the newest passed reminder day is claimed) is claimed once, again after an hour without `billing_notice_sent`, three times at most. For each, one `commitChange` (action `billing.notice`) starts the job `billing.notice` (`jobs/billing-notice.ts`, registered by `registerServerJobs`), which mails the billing user and admins from `emails/billing-notice.tsx` with the catalog texts `billingMail` of `emails/locales/en.json`; the idempotency key is `billing-notice:<tenantId>:<notice key>:<recipient>`, so a repeat never mails twice. A notice of a tenant that is not active is mailed without the workspace link, and for a tenant closed a moment ago the sweep mails it itself, because the job queue skips closed tenants. The notices of before the migration were inserted as sent. KB3 proves 0 claimed or mailed twice and 0 unsent over 200 tenants, 50 sweeps and 5 worker kills.

**Deleting a tenant cancels its subscriptions.** `deleteTenant` (`packages/server-admin/src/procedures/delete.ts`) reads the open Stripe subscriptions (`openStripeSubscriptionIds`, `server-admin/src/auth/tenant-data.ts`), cancels each with `cancelSubscription` before anything is removed, removes `billing_notices` and keeps `trial_uses`. A failed cancel answers `CONFLICT` `stripe_cancel_failed` and deletes nothing. Test and pruning tools pass `{ cancelSubscriptions: false }` (`tools/db/prune-test-tenants.mjs`); `tenants.delete` never does.

## Tenant limits (track T06C)

Track T06C keeps one tenant from slowing the others (roadmap S4, design part 6 sections 2.8 to
2.12 and 4.2). Every limit starts in `observe`: it counts what it would have refused and refuses
nothing. Platform migration `0620_limits_usage.sql` (`platform_api.usage_now`) and tenant migration
`0621_imports.sql` (`tenant.imports`, `tenant.import_chunks`). No screen was built: the three T06C
rows of `autobuild/UI_DEFERRED.md` (usage view, import dialog, staff route `limits`) wait.

- **The limit keys.** `FAIR_USE` in `packages/config/src/fair-use.ts`, read with
  `fairUseOf(limits)` from `ctx.limits` (the plan's limits, then the tenant override). A value that
  is not a positive safe whole number takes the default:

  | Key | Default | What it limits |
  | --- | --- | --- |
  | `rate.tenant` | 6000 | requests a minute of the whole tenant, per process |
  | `rate.user` | 600 | requests a minute per signed-in user |
  | `rate.key` | 300 | requests a minute per API key |
  | `rate.portal` | 120 | requests a minute per portal visitor |
  | `db.concurrent` | 4 | tenant transactions at once, per process |
  | `records.count` | none (no quota) | live records |
  | `storage.bytes` | none (no quota) | stored file bytes |
  | `ai.tokens_month` | none (no quota) | AI tokens per UTC calendar month |
  | `import.rows` | 5000 | rows in one import |
  | `ai.conversationDays` | 90 | days a stored chat conversation is kept (track T13D; 3,650 at most) |
  | `api.calls_month` | 100000 | calls by API key per UTC calendar month (T09AS08) |
  | `api.keys_max` | 10 | API keys of the tenant (T09AS08; used by T09AS09) |
  | `limits.enforce` | none | 1 enforces, 0 observes, absent leaves it to `LIMITS_ENFORCE` |

  Track T13D added an eleventh key, `ai.conversationDays` (section 28); the "ten" above counts the
  keys of T06C.

- **Modes.** `limitsMode(limits)` in `packages/server/src/limits/mode.ts`: the tenant's
  `limits.enforce` (1 or 0) decides; when absent, the environment variable `LIMITS_ENFORCE` does
  (only `1` enforces; unset or anything else observes). In `observe` nothing waits and nothing is
  refused; each time a limit would have acted, `over(where, key, value?)` adds the metric
  `over.<key>` to the request's usage (or writes one `usage_add` item outside a request) and logs
  one `limit.over` line with the tenant id and key only. The database cap and the front door read
  the same mode through `tenantWorkSettingsOf` of `@erp/db`.
- **Order on the request path.** After the host stage (`hostStage` of
  `packages/server/src/middleware/host.ts`) come, in `createApp`: the staff gate (only with the
  workspace alias of track T19W, so a refused request takes no front-door place and writes no
  usage), the app's own rate store (`bindRateStore`, when `AppDeps.rateStore` is given), the front
  door, the usage stage, then the procedure stage of `packages/server/src/middleware/rpc.ts`. In
  `rpc.ts`: the tenant state is read and the tenant's database cap set (`setTenantWorkLimit`);
  for a known procedure of the host's kind that needs a session, the session and membership are
  read, and a session whose sign-in methods were switched off (`signinSwitchedOff`, T05S14a F1;
  on a workspace host only while the tenant is active) answers `401 UNAUTHENTICATED` here, before
  any limit acts on it; then a front-door refusal is answered `429 TENANT_BUSY` (or, in observe,
  `over.db.concurrent` counted), the tenant bucket charged (`rate.tenant`, also for public
  procedures, unknown paths and requests without a valid session of a tenant host), the procedure
  looked up, the session's refusal answered (401, 403 or `SIGNIN_REQUIRED`), the user bucket
  charged (`rate.user`), the tenant's status, non-payment stage and feature checked, the member's
  access loaded, the grant checked, and last the quota of a procedure with `meta.quota`
  (`docs/DECISIONS.md`, "T06C merge of main (T05)"). Every `/api/rpc/*` answer of a tenant host
  carries `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` of the bucket with the
  least left, except the switched-off session's 401, which no bucket saw. The front door's place
  and `api_calls` are taken before `rpc.ts` for every request of a tenant host, that 401 included.
- **Request buckets.** `packages/server/src/limits/rate.ts`: an exact sliding log per bucket (no
  60-second window admits more than the limit), in the memory of each API process, kept behind the
  interface `RateStore` (`hit`, `peek`), so a shared store (Redis, design section 8) can replace
  `memoryRateStore` per app (`AppDeps.rateStore`) or per process (`setRateStore`).
  `chargeRate(c, { tenantId, limits, subject? })` charges the tenant bucket once per request and
  then the subject's (`user`, `key`, `portal`), and answers the refusal (`429 RATE_LIMITED` with
  `Retry-After`, built by `rateLimitedResponse`) or null. A refused hit is not counted.
- **The cap on database work.** `packages/db/src/tenant-work.ts`: `inTenantTransaction` takes a
  place of its tenant before it asks the pool for a connection (role `client` only) and gives it
  back once. Above `db.concurrent` in `enforce` a transaction waits in order of arrival up to
  `TENANT_WORK_WAIT_MS` (2 s), then throws `TenantBusyError` (`429 TENANT_BUSY`, `Retry-After: 1`,
  never reported as a 500); in `observe` it never waits and counts one "over". The state lives on
  `globalThis` under a `Symbol.for` key. The job runner sets the cap from `tenant_runtime` (the
  plan's and override's limits, without a trial offer's), a refused run is queued again after
  `retryAfterSeconds` without using an attempt, and the `afterRun` hook writes
  `over.db.concurrent` for jobs.
- **The front door** (T06CS11a, for KL1). `packages/server/src/limits/front-door.ts`, one per app,
  for `/api/rpc/*` of a tenant host: a cap on the tenant's requests in flight in the process, with no
  key of its own. The cap is the tenant's `db.concurrent`, except for a tenant pressing past it (a
  request of it had to wait in the last `FRONT_DOOR_ACTIVE_MS`, 1 s) while another tenant was active
  in that time: that tenant gets `db.concurrent / FRONT_DOOR_SHARE` (4; at least 1). A place is held
  until the request's usage is written and is free only from the next turn of the event loop. In
  `enforce` a request above the cap waits up to 2 s, then is answered `429 TENANT_BUSY` by the
  procedure stage (so it is counted); in `observe` nothing waits and a request that finds the full
  `db.concurrent` taken adds `over.db.concurrent`. In `enforce` the door counts whole requests,
  including time spent waiting on outside services (AI, object store), against `db.concurrent`; the
  owner decides on that before `LIMITS_ENFORCE=1` (`docs/HUMAN_TODO.md`). In `observe` one would-be
  wait can be counted twice in `over.db.concurrent` (by the door and by the database cap).
- **Host cache** (T06CS11a). `workspaceResolver` in `packages/server/src/domain.ts`, one per app,
  used by the host stage only: a found tenant is kept `HOST_CACHE_MS` (2 s), keyed only by the
  hostname `resolveTenant` would look up (`resolvableHost` of `@erp/db`); the platform-host rule runs
  before it on every request; no tenant (null) is never kept; the whole cache is dropped when this
  process changed a hostname's tenant (`hostChanges`/`noteHostChange`, counted by `platformApi`
  after `provision_tenant` and the custom-domain calls), and a lookup that began before such a change
  is not kept. The workspace alias (track T19W) is not cached: its tenant is read on every request
  through `resolveWorkspace`. `resolveTenant` and `resolveWorkspace` stay uncached for every other
  caller. A tenant closed by another process is refused by the host stage at most 2 s late; the
  tenant-state stage still reads every admitted request.
- **Usage writes** (T06CS11a). `packages/server/src/usage.ts`: at most one `usage_add` per writer,
  tenant and UTC day is in flight; the counters of requests that end meanwhile are summed into the
  next write, and each request answers once the write holding its counters ended. No timer, no
  buffer between requests; a failed write is logged once and stores nothing.
- **Database URLs** (T06CS11a). `platformUrlOf` and `tenantUrlOf` in `packages/db/src/env.ts` read
  only the variable names they need, with no memo, so `poolOf`, `tenantPool` and `databaseIdOf` no
  longer scan the environment per call; `assertNotDispatch` still runs on every call.
- **Quotas.** `packages/server/src/limits/quota.ts`: `defineQuota({ key, metric, period })` (period
  `now`: the newest day's value; `month`: the UTC month's sum). Track T06C defines `records.count`
  (metric `records`), `storage.bytes` (`storage_bytes`) and `ai.tokens_month` (`ai_tokens`, month).
  The amount comes from `platform.usage_daily` through `platform_api.usage_now`, kept 60 s per
  process (`usageNow`) plus what this process wrote since (`noteLocalUsage`).
  `checkQuota(ctx, key, add)` refuses `402 QUOTA_EXCEEDED` `{ key, used, limit }` in `enforce` and
  counts `over.<key>` in `observe`. A procedure that grows a quota carries `meta.quota`, and
  `QUOTA_SITES` of `packages/api-contract/src/quota.ts` lists them (`records.create`,
  `records.importStart`, `files.uploadStart`, `ai.ask`); the check `quota-sites`
  (`tools/checks/quota-sites.mjs`) fails when a listed procedure lacks its meta.
  Track T13E added `aiBuilder.propose` to the list, under `ai.tokens_month` beside `ai.ask`.
- **`limits.measure`.** The job `packages/server/src/jobs/limits-measure.ts` (queue `bulk`, feature
  `core`) runs every 900 s per tenant; for a tenant with a value for `records.count` or
  `storage.bytes` (its limits with the billing state applied, `tenantAllowance`, so a trial offer's
  quota counts as the request path's quotas read it) it writes today's `seats`, `records` and
  `storage_bytes` through `measureTenantUsage`, the same function as the daily sweep
  (`usage-sweep.ts`).
- **The import.** `records.importStart` checks what `records.importCsv` checks (role, 5 MB, header;
  the columns of computed fields are dropped as in `importCsv`), refuses above `import.rows`
  (`too_many_rows`, in both modes), checks `records.count` with the rows that would create a record,
  stores the file in `tenant.imports` and `tenant.import_chunks` with one `newId()` `commandId` per
  row, queues the job and answers `{ importId, rows }`. `records.importStatus` and
  `records.importCancel` read and cancel the caller's own import (another user's is `NOT_FOUND`).
  `records.importCsv` keeps 5,000 rows, but a file above 200 rows (`IMPORT_INLINE_MAX_ROWS`) is
  refused with `use_import_start` in `enforce` and counted as `over.import.inline` in `observe`.
  The job `records.import` (`packages/server/src/jobs/records-import.ts`, queue `bulk`, feature
  `records.csv`) writes the rows with the importer's present rights (`recipientAccess`), in slices of
  at most `BULK_BATCH_ROWS` (1000) rows and `SLICE_MS` (4 s) (`packages/server/src/limits/bulk.ts`),
  returning `again` until done. Each row is written once through its `commandId` (claimed in
  `tenant.command_log` in the row's own transaction; ids already there are skipped), progress goes
  through `commitChange(ctx.db, …)` and only the final commit through `ctx.commit`. It pauses
  900 s while the billing stage is `restricted` or `shut`. The restore step `records.imports.stop`
  (`packages/server-admin/src/restore/swap.ts`) fails every import a restore leaves `queued` or
  `running` and deletes its chunks. The daily job `records.import.sweep` (feature `core`) fails an
  import unfinished after 7 days, deletes every import's chunks after 7 days and the import row 30
  days after it finished. `importStart` and `importStatus` have no `notices`, so they do not tell
  the importer which computed columns were dropped (only `importCsv` does).
- **`limits.status`** (tenant, feature `core`, grant `manageMembers`): the mode and, per key, `used`,
  `limit` and `period` (`minute`, `now`, `month`), read with `peek` (nothing charged), the tenant's
  database places in use and each defined quota. In the client app a read refused with
  `RATE_LIMITED` or `TENANT_BUSY` is retried twice after `Retry-After`; a refused write raises one
  toast (`limits-refused`).
- **`limits.report`** (staff, permission `usage.read`,
  `packages/server-admin/src/procedures/limits.ts`): per tenant and limit key the sum of
  `over.<key>` over the last `days` (1 to 30) UTC days, with the newest day, most first, at most
  500 rows. `usage.daily` shows the same `over.*` metrics for one tenant.
- **The `over.*` metrics.** Rows of `platform.usage_daily`: `over.<key>` for each limit key that
  would have acted, and `over.import.inline` for an `importCsv` file above 200 rows. Nothing charges
  the `key` and `portal` buckets yet: `chargeRate` takes those subjects for the parts that add API
  keys and portals (design 10.1), so `over.rate.key` and `over.rate.portal` do not occur today.
- **The portal API** (track T20A, `createPortalApp`). Its transactions take the places of their
  tenant like the member API's. The state gate (`portal/state.ts`) sets the tenant's own cap
  (`setTenantWorkLimit` with `tenantWorkSettingsOf(runtime.limits)`) before the request's first
  transaction. As in the member API, `runtime.limits` are those after the billing state is applied
  (`portalRuntimeReader`, track T06B: a trial's offer limits hold), and the cap is set before the
  billing refusals (an inactive or closed tenant, a feature off, the stage `shut` in the gate, the
  stage of a procedure in `portal/rpc.ts`). A refusal of the cap answers `429 TENANT_BUSY` with `Retry-After`, never a 500 and
  never reported, outside a handler (`onError`) and inside one (the interceptor of
  `portal/rpc.ts`, with `retryAfterOfBusy` of `middleware/errors.ts`). What the cap counted in
  observe is added to the request's usage as `over.db.concurrent` (`overOfTenantWork`,
  `limits/tenant-work.ts`, shared with `middleware/rpc.ts`). The portal has no request bucket and
  no front door yet: `rate.tenant` and `rate.portal` on the portal come with track T20C (design
  part 20, 2.18).

## Rollouts in waves and change sets (track T11E)

Track T11E (`docs/design/part-11.md` 2.9, 2.23 and 2.24, decision 009, "Bulk rollout") adds two
staff tools: a change set writes one change once for several templates, and a rollout moves the
tenants pinned to a template to a new version in waves. The code is staff only:
`packages/server-admin/src/fleet/rollouts/`, `config/change-sets.ts`, `procedures/rollouts.ts` and
`procedures/change-sets.ts`. Tenants get the change through the same `applyUpgrade` as before
(configuration §10.7, unchanged, one tenant per call). The tables are in section 3, the
procedures and permissions in section 13.

**The tick.** A rollout moves only when `runRolloutTick(options)` (`fleet/rollouts/tick.ts`) runs.
Two callers:

- The admin cron route (`GET` or `POST /api/internal/cron`), after the drain and the fleet tick,
  with `rolloutCronBudgetMs`: what is left of its 20 s, at most `ROLLOUT_CRON_BUDGET_MS` (8 s).
  The route now answers `{ drain, fleet, rollouts }` (`rollouts` is null when the tick is switched
  off through the seam `AdminDeps.rolloutTick` or threw), which replaces the answers written in
  sections 13 and "The fleet tick, health and alerts". It does not read `FLEET_TICKS`.
- The staff worker, a second loop of `startFleetTicks`: every 30 s
  (`ROLLOUT_WORKER_EVERY_MS`) with 20 s (`ROLLOUT_WORKER_BUDGET_MS`). `FLEET_TICKS=off` keeps both
  loops off, and `withFleetTicks` stops the worker and both loops with one handle.

A tick first claims the rule slot of the alert `rollout_paused` (once a minute), then takes each
rollout with work, oldest first: `planning` and `running` ones, and `paused` or `cancelled` ones
that still hold an `applying` target. No rollout is leased and no planning page or apply batch
starts with less than `ROLLOUT_MIN_LEFT_MS` (5 s) left, so a cron call whose drain and fleet tick
used most of the time does no rollout work and the next call or the worker goes on. A unit that
throws is reported by a code, and the tick goes on. The tick never throws and uses no session
advisory lock.

**Applied at most once.** Two guards. The lease: one `update … returning` sets
`lease_until = now + budget + 60 s` and the holder in `cursor.holder`; a held lease is skipped,
never waited for; a lapsed one is taken over, and every write of a unit checks the holder, so the
old holder then writes nothing. The recheck: every `applying` target left by a cut-off tick, and
every apply that did not answer `ok`, is compared with the tenant's own configuration
(`upgradeWrittenOf`: a version of source `upgrade` that pins the template at the target version
and was created after the target was planned, or published pins at the target or later). An
upgrade already written makes the target `applied`; otherwise it goes back to `planned`, or to
`failed` after a refused apply. `commitVersion` refuses a stale expected version, so two writers
never both upgrade a tenant.

**Creating and planning.** `createRollout` checks the input ranges and that the version is a
published version of the template, and inserts a rollout in state `planning`; a second open one
for the same template is refused (`rollout_open`). The defaults are waves of 10, 50 and 250 then
the rest, 30 minutes of watching, 0 failures allowed and an error threshold of 5.
`planRolloutPage` then plans up to 50 tenants a page, four at a time. Candidates are active
tenants that match the selector (`planKeys`, `regions`, `tenantIds`, `excludeTenantIds`) and whose
`tenant_health.pins` name the template below the target version (a tenant without a snapshot is
read directly; a snapshot is up to 15 minutes old, so a tenant whose pins changed just before can
be left out). Each candidate is read and planned with `planTenantUpgrade`
(`config/upgrade.ts`, the read half shared with `applyUpgrade` and `upgrades.plan`). Nothing is
written to a tenant. The outcomes:

- `planned`: the pinned version and the counts `{ added, changed, removed, kept, merged }`;
- `blocked`: the plan or workflow issues `applyUpgrade` would refuse the tenant with, or an error
  code; it is never applied;
- `skipped`: `at_target`, or `not_active` (closed meanwhile);
- no row at all for a tenant that does not pin the template.

When no candidate is left the waves are assigned by tenant id: tenant number one (the tenant with
the feature `staff`) is wave 0 alone, then the wave sizes in order, and the rest in one last wave.
The rollout becomes `ready`, or `empty` when nothing was planned.

**States.** `planning` → `ready` or `empty`; `ready` → `running` (`rollouts.start`); `running` ⇄
`paused` (`rollouts.pause` or the gate; `rollouts.resume`); `running` → `done` after the last
wave's gate; any open state (`planning`, `ready`, `running`, `paused`) → `cancelled`. Each change
is one conditional update, so of two calls at once one wins and the other answers `CONFLICT`
(`not_ready`, `not_running`, `not_paused`, `not_open`). The target states are `pending`,
`planned`, `blocked`, `skipped`, `applying`, `applied`, `failed` and `rolled_back`. A rollout
cannot be edited: cancel it and make another.

**Applying a wave.** A `running` rollout takes up to four `planned` targets of its current wave at
a time, marks them `applying` and applies each as the staff member who started or last resumed it.
Before each batch the rollout is read again, so a pause or a cancel takes effect before the next
batch and a batch in flight finishes.

**The gate.** When a wave has no `planned` or `applying` target left, its end is recorded, and
`observeMinutes` later `gateOf` (`fleet/rollouts/gate.ts`, reads only) judges it. It has three
reasons:

- `wave_failures`: more targets of the wave `failed` than `maxFailures`;
- `job_failures`: an upgraded tenant of the wave has an open job failure newer than its upgrade
  (`failures.openCountsSince` of `@erp/db/queue`, one query per tenant database); without the
  dispatch URL this reason is not checked, and the stored gate says so in `unchecked`;
- `errors`: an upgraded tenant's `api_errors` (`platform.usage_daily`) from its upgrade day on,
  less those it had at the upgrade, reach `errorThreshold`.

No reason: the rollout goes on to the next wave, or is `done`. Any reason: it is `paused` with the
first one in the order above, and the alert `rollout_paused` is raised (warning, subject
`rollout`, emailed to `ALERT_EMAILS` like the other warnings, by the next evaluation of the rule).
The rule is evaluated by the rollout tick and not by the fleet tick's `FLEET_RULES`; it resolves
the alert once the rollout is resumed or cancelled. It matches on `pause_reason`, so a staff pause
whose free text is exactly one of the three codes also raises it. A resume after a gate pause
records who overrode the gate and goes on to the next wave; failed targets are not tried again.

**Rollback.** `rollouts.rollback` (`rollbackRollout`, `fleet/rollouts/control.ts`) takes the
rollout's lease and then up to 100 `applied` targets (all, one wave from 1 on, or named tenants),
four at a time, each through `rollbackUpgrade(tenantId, actor, { expectVersion })`
(`config/upgrade.ts`, the rule that `upgrades.rollback` uses too): the newest configuration version
must still be the one the rollout wrote, the tenant's workflow checks must pass, and a new version
copies the one before. A success is `rolled_back`; a refusal is listed with its code and changes
nothing; `left` counts the applied targets not taken. It is refused while the rollout is `running`
(`rollout_running`) or held by another call or tick (`rollout_busy`), and it does not change the
rollout's state.

**Change sets** (`config/change-sets.ts`). `createChangeSet` checks every operation against
`draftOpSchema` before anything is stored (1 to 200 operations; an operation with a field the
schema does not know is refused, not stored without it; through the staff API the contract's input
schema has already dropped such a field). `previewChangeSet` (1 to 50 templates) applies the
operations to a copy of each newest published document and answers the template store's issues,
`draftOpen` and the counts, writing nothing. `applyChangeSet` runs per template in one transaction
`saveTemplateDraft` then `publishTemplateVersion`, so a failing template keeps no partial draft.
A template with an open draft is `skipped` (`draft_open`), one already applied `skipped`
(`already_applied`); a refused one is `failed` with its issues and can be applied again. An
`applied` run is never overwritten. Applying publishes versions; no tenant changes until a rollout
or an upgrade.

**What the screens will call (deferred).** `rollouts.create`, `list`, `get` (counts by state and
waves with their gate results), `targets` (by state and wave, keyset by tenant id, with the
tenant's `name` and `subdomain`, null for a deleted tenant), `start`, `pause`, `resume`, `cancel`,
`rollback`, and `changeSets.create`, `list`, `get` (with its runs), `preview`, `apply`, beside
`templates.list` and `templates.versions`. Lists take `limit` 1 to 100 (default 50) and a cursor.
The screens are listed in `autobuild/UI_DEFERRED.md`.

**Tests and numbers.** K1 has eight `rollouts:` cases
(`packages/server/test/isolation/rollouts.test.ts`), K2 the staff rows of the fourteen procedures;
`packages/server-admin/test/rollouts/stack.slow.test.ts` runs a change set, two rollouts, a pause,
a resume and a rollback through the cron route; KF3 (section 17) read 0 broken conditions at 1,000
tenants; see `docs/BUILD_REPORT.md`, "Final build, track T11E".

## The AI step in workflows (track T13F)

**The format.** `packages/workflow/src/steps/ai.ts` defines the step type `ai`: `instruction` (a template, so `{{ field }}` placeholders are checked like every template), `output` and `saveAs` (required). `output` is one of `{ kind: 'text', maxChars? }` (1 to 4,000, run-time default 2,000), `{ kind: 'choice', options }` (1 to 20 distinct options of 1 to 80 characters) or `{ kind: 'number' }`; the shapes are strict and the bounds are `AI_STEP_LIMITS` in `packages/workflow/src/limits.ts` (rendered input at most 20,000 characters, checked at run time). The step `declares` `<saveAs>.answer` (a number for `number`, else a text), so the steps below read the answer through the formula check. The feature key is `workflows.ai`; it is in no plan, so a workspace has it only when granted. The task is `workflow.step` in `packages/server/src/ai/tasks.ts`: model `'default'`, effort `high`, 1,024 output tokens.

**The call.** `askAiStep` in `packages/server/src/workflows/ai-step.ts` makes one `askText` turn (the adapter of section 26, no second harness) on the tenant's route, with no tools. The system text is fixed English: the frame, then the rule of the output kind (the options word for word, a plain number, or at most `maxChars` characters). The rendered instruction goes to the model as data between `<instruction>` tags, and every such tag inside it (any letter case, spacing or attributes) is turned into `&lt;`. The answer must meet the rule: a choice equals an option exactly, a number is digits with an optional minus sign and decimal point, a text is non-empty and cut to `maxChars`; an answer cut by the output limit is invalid for every kind. A text step asks for the task's limit plus `maxChars / 2` tokens. Outcomes: `too_large` (input over the cap, no call), `ai_declined` (the model refused), `ai_invalid_output`, `ai_request_refused` (a 4xx other than 408, 409 and 429); a provider error (5xx, 408, 409, 429) is thrown and the job retries it. The seams are `aiStepHooks` (`ask`, `ready`, `writeUsage`, `now`).

**The runner.** `packages/server/src/workflows/steps/ai.ts` (`defineStepRunner('ai', …)`) renders the instruction as the run's principal (`renderTemplate`): a placeholder naming a field hidden from the principal no longer plans, so the step ends `definition_stale` before any model call and the field never reaches the model. Then, in order: the readiness test `textModelReady` through `aiStepHooks.ready` (no model on the tenant's route: `ai_unavailable_route`; the stand-in counts as not ready), the input cap (`too_large`), the daily allowance (`countDaily`, the counter of `ai.ask` and the inbox; past it `ai_daily_limit`), then `askAiStep` once. A `ModelUnavailableError` with reason `route` is `ai_unavailable_route`. Each attempt that called the model writes its usage in a `finally`: `ai_requests` 1 and the tokens through `countModelUsage` with task `workflow.step`; a retried attempt counts again. The call is cancelled with the job's signal, and on the job's last attempt also after `LAST_ATTEMPT_MS` (15 s, equal to the job's `LAST_ATTEMPT_RUNNER_MS`; a test holds the two equal). `ai` is in `WRITING_STEP_TYPES`, so its run waits `paused` while billing is `restricted` or `shut`. The result is `vars[saveAs] = { answer }` and the step output `{ answer, model, tokens }`; the runner writes nothing itself. `workflows.runGet` shows `{}` for an `ai` step (`reducedOutput` has no `ai` case): the answer is not shown there. The codes are in `packages/server/src/workflows/codes.ts` with catalog texts in `packages/i18n/locales`.

**Part 6's quota.** Not called yet. `packages/server/src/workflows/steps/ai.ts` is the site a later track adds to `QUOTA_SITES` with `checkQuota('ai.tokens_month')`, after the daily allowance and before `askAiStep`, so a refused quota makes no call and writes no usage.

**The evaluation.** The cases of the task are in `packages/server/test/ai-eval/cases/workflow-step/` (`stepCaseSchema`, nine cases: quality and injection), run by the same set as `chat`: `pnpm ai:eval --task workflow.step`. The stand-in checks the code (the same `askAiStep` as the runner); the live run is a line of `docs/HUMAN_TODO.md`.

## Legal entities, currencies and rates (track T14E)

Track T14E (design `docs/design/part-14.md`; sections 3.2, 3.3, 4.2, 4.3, 4.4, 10) gives a workspace legal entities, a list of usable currencies and manual exchange rates, a rate source for every later part, and totals converted to one currency. This section says what the code does; where the design and the code differ, the code is described.

**Tables** (tenant schema, migrations `1410` to `1412`, each key starts with `tenant_id`, each protected with `tenant_fn.protect`). `tenant.legal_entities` (code, name, legal name, base currency, country, `vat_number`, address, time zone, fiscal year start month, `is_default`, `archived_at`, `currency_locked_at`, `version`) has no `DELETE` grant: an entity is archived, never deleted, so a record that names it keeps a row to read (`docs/contracts/tenancy.md` §1.4, the exception with its record line in `docs/DECISIONS.md`). `tenant.currencies` holds the tenant's enabled currencies in order. `tenant.exchange_rates` holds manual rates (base, quote, day, rate type, a `numeric(24,12)` rate, note; every check is a named table-level constraint). Entities are a tenant table and not records or configuration (D3) because later parts key their own tables by `(tenant_id, legal_entity_id, ...)`, because the restore manifest lists them as `restore`, and because a foreign key can only point at a table. Every change goes through `commitChange` (audit row and `money.entity.updated`, `money.rate.set` and similar events in one transaction).

**The default entity.** Code `MAIN`, base currency `USD`, January, `UTC`. `provision` (`packages/server/src/provision.ts`) calls `ensureDefaultEntity` for a new workspace and names it after the company. Online step `1415_money_default_entity` (`packages/db/online`, work in `tools/money/default-entities.ts`) does the same for every existing active tenant with an empty name, which the screens show as the workspace name; a tenant that has a `MAIN` row and no default has that row made default. A closed tenant is not visited. Until a tenant has one, `money.context` answers `defaultEntityId: null` and base currency `USD`. The first entity created while there is no default becomes the default; there is never more than one.

**`@erp/records/entities`** (`packages/records/src/store/entities.ts`) is the one reader and its helpers: `listEntities(db)` (all, archived too, by code), `getEntity(db, id)`, `defaultEntity(db)`, `entitiesIn(tx, ids)` (one statement in the caller's transaction; ids of another tenant are absent), `lockEntityCurrency(tx, id)` (sets `currency_locked_at` in the caller's transaction; from then on the base currency cannot change), `ensureDefaultEntity(db, actor, init)` (the default, created when missing; a lost race returns the winner's row) and the type `LegalEntity`. The writes of the procedures are in `packages/server/src/money/entities.ts`, under a per-tenant advisory lock so the limit, the free code and the one default are judged on committed rows.

**The rate rule** (`packages/server/src/money/rates.ts`). `rateSourceFor(tenantId, deps?)` from `@erp/server` returns a source whose `rateOn({ from, to, day, rateType? })` answers `{ rate, day, source: 'same' | 'manual' | 'ecb', stale }` or `null`. Candidates: the tenant's manual rate of the pair, its manual rate of the reversed pair (inverted) and, for rate type `spot` only, the ECB reference rate of the day (direct when one side is EUR, otherwise crossed through EUR with both rates of one day). `pickRate` of `@erp/money` chooses (a manual rate wins over a reference rate; the nearest day on or before the asked day), and `stale` is true when the rate is more than 7 days older than the asked day. Rates are strings and `@erp/money` computes in `BigInt`; no JS number. Manual rates are read through the tenant handle and never cached. Reference rates are public platform data (`fx_rates_on`); their rows are cached in the process for ten minutes, at most 300 asked days, keyed `ecb|<day>` with no tenant key, so no tenant's manual rate can enter the cache. `rateSourceFor(tenantId, { db })` throws when `db.tenantId` is not `tenantId`. The job `money-rates-fetch` (`money/fx-fetch.ts`) loads the reference rates.

**Conversion in totals.** The record store gains one option, `moneyCounts` (`docs/contracts/records.md` §6.7, record line in `docs/DECISIONS.md`): per-currency sums also carry `count` and `sum` so an average converts exactly. `records.totals` takes `convert: { currency?, day?, rateType? }` (default: the default entity's base currency, or `USD`; today's UTC day; `spot`) and answers `conversion` (`currency`, `day`, `rateType`, the rate used per currency with its day, source and `stale`, and `missing`, the currencies without a rate, which stay unconverted). `convertedTotals` (`money/convert-totals.ts`) runs after the caller's own store has applied the policy and hidden fields, asks the rate source once per currency, and rewrites each money measure with `convertEntries` of `@erp/money`; it is exact and does no arithmetic of its own, strips `count` and `sum` from the answer, and refuses an out-of-range result as `VALIDATION` `convert` `out_of_range`. Without `money.currencies`, `convert` is dropped. A converted figure is for dashboards and mixed views, not a ledger.

**Procedures** (`packages/api-contract/src/contract/money.ts`, handlers `packages/server/src/procedures/money.ts`). Admin procedures need the grant `customize`, else `FORBIDDEN`; a feature off answers `NOT_FOUND`.

| Procedure | Feature | Grant | Effect |
| --- | --- | --- | --- |
| `money.context` | `core` | none | read: entity names, default entity id, base currency, usable currencies (never a tax number or address) |
| `money.entities.list` | `money.entities` | `customize` | read: full entities and the limit |
| `money.entities.create` | `money.entities` | `customize` | change: new entity (limit 50 by default) |
| `money.entities.update` | `money.entities` | `customize` | change: patch with `expectedVersion` (`CONFLICT` `version`) |
| `money.entities.setArchived` | `money.entities` | `customize` | change: archive or restore |
| `money.entities.setDefault` | `money.entities` | `customize` | change: move the default flag |
| `money.currencies.list` | `money.currencies` | none | read: enabled and usable currencies |
| `money.currencies.set` | `money.currencies` | `customize` | change: replace the enabled list (at most 50) |
| `money.rates.list` | `money.currencies` | `customize` | read: manual rates, newest day first, cursor |
| `money.rates.table` | `money.currencies` | none | read: one day's rate of each usable currency against a base, with source and `stale` |
| `money.rates.set` | `money.currencies` | `customize` | change: write a manual rate |
| `money.rates.remove` | `money.currencies` | `customize` | change: remove one (`NOT_FOUND` when the tenant has none) |

**Keys.** Feature keys `money.entities` and `money.currencies`, both off. Limit key `money.entities` (default 50; staff raise it per tenant with a limit override; the plan tab of the staff app does not list it). The limit of enabled currencies is 50 and fixed.

**Client data.** `BlockRuntime.useMoney?(opts?)` and the wrapper `useMoney` of `@erp/blocks` return `MoneyState` (`status`, `context`, `rates`); the wrapper answers `{ status: 'ready', context: null, rates: null }` when the runtime has none. `@erp/runtime` has two queries: `money.context` (asked the first time a block calls `useMoney`, fresh five minutes) and `money.rates.table` (only with `rates: true` and `money.currencies`, fresh one hour), both without the 30-second poll; a successful mutation whose key starts with `money` invalidates them (`invalidateMoney`, `watchMoneyChanges`). `minorDigits` of `packages/blocks/src/fields/format.ts` returns `currencyDigits` of `@erp/money`, so browser and server agree. The shell loads none of it; K6's shell grew by 1.29 kB for the digit table (see `docs/DECISIONS.md`, `T14ES11: K6`).

**Screens are deferred.** By the owner's rule of 9 December 2026 (no new UI until the mockups) the Company and Currencies pages, the currency select and converted amounts in the money input and the `convertMoney` setting of the blocks are not built; the data and procedures they call are, and `autobuild/UI_DEFERRED.md` lists the four rows. `docs/BLOCKS.md` is unchanged for the same reason.

## LinkedIn ads wire (track TADL)

Design `docs/design/part-41.md` sections 14.1, 14.2 and 11. The vendor's shapes, as read on 22 December
2026, are in `docs/research/advertising-wire-linkedin.md`.

**What it is.** `packages/ads-wire-linkedin` (`@erp/ads-wire-linkedin`) is LinkedIn's Marketing API,
version 202611 (it ends on 16 November 2027), in the form of the shared wire contract of the advertising
module: 23 operations, 5 manager operations and the reader of lead notifications. No app and no other
package imports it yet; TADL2 binds it.

**Its rule: it builds and reads, and sends nothing.** `build(ctx, input)` makes one request,
`parse(ctx, input, response)` reads one answer. It is pure: no network, clock, randomness, database or
Node module (`test/imports.test.ts`). A credential stands in a request only as
`{{secret:oauthAccessToken}}`. `build` throws `TypeError` for an input that breaks the contract, and for
one that asks what LinkedIn cannot do (below); `parse` never throws. It has one dependency, `@noble/hashes` (MIT), for SHA-256 and HMAC, and
`"sideEffects": false`.

**`wire.ts` is the shared copy** of design 14.1 and 14.2 after the repository's formatter (SHA-256
`c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3`, held by `test/contract-copy.test.ts`).
Every wire holds the same bytes, so no wire changes it: a mistake in it goes back to the design.

**Public surface.** `src/index.ts` exports `wire: AdsWire`, `WIRE_NOTES` and the types of `wire.ts`
(`test/surface.test.ts`). `WIRE_NOTES` has 29 entries, by operation name (manager operations as
`manager.<name>`, the hook as `leadHook`), each `{ page, read, confirmed, note }`. Read the note of an
operation before using it. 11 entries are `confirmed: false`: no page of LinkedIn shows the shape whole.

**Where a helper lives** (all in `src`):

| Files | Hold |
| --- | --- |
| `constants.ts`, `notes.ts`, `adapter.ts` | platform, version, hosts, `maxResults`; `WIRE_NOTES`; the object `wire` |
| `restli.ts`, `request.ts` | the only code that writes an address (`value`, `list`, `record`, `fields`, `literal`); `restRequest`, the path of an account, paging and size limits |
| `ids.ts`, `json.ts`, `errors.ts` | URNs and id forms; reading a body without rounding large numbers, both kinds of paging; `readError`, `parsing`, `unreadable`, `createdId` |
| `account-of.ts`, `amounts.ts`, `names.ts`, `days.ts` | `accountOf`; money as decimal text; the marker in a name; UTC days |
| `accounts.ts`, `identities.ts`, `objects.ts`, `manager.ts` | accounts, pages and page roles, campaigns, ad groups and ads, manager operations |
| `targeting.ts`, `bids.ts`, `create.ts`, `ads.ts`, `images.ts`, `changes.ts` | the writes and `findTargets` |
| `figures.ts`, `leads.ts`, `lead-hook.ts`, `results.ts`, `hash.ts` | figures; lead forms, leads and the notification; results and the hashing of e-mail address and phone number |
| `vendor/*.json` | LinkedIn's words the CRM-word check would refuse, its locales, the fixed English texts of a lead form |

Fixtures (a build, an answer and an error per operation, each naming page and day) are in
`test/fixtures/<operation>/`; `test/conformance.test.ts` runs them and prints "KAD14 28 of 28".

**What a caller must know** (TADL2, TADH, TADM, TADC, TADS, TADI):

- **Ids** go in and come out as bare numbers (`'123'`); the wire adds and removes the URN prefix. A member's,
  a lead's and an image's id also have letters. An id of the wrong form throws.
- **Accounts.** LinkedIn has no manager account: for manager operations `ctx.accountId` is the id of our
  member who signed in, and `managerId` is null everywhere. `identityId` is the number of the organization
  page. An account's time zone is always `'UTC'` (budget days and figures) and its `cap` is null.
  `listIdentities` gives no page names: `name` is the id.
- **What LinkedIn cannot do throws, also where the contract allows the input:** a campaign kind other than
  `feed`, `localServices`, a budget on a campaign, keywords; an ad group without a page or a place, a place
  by radius, a language or region outside `src/vendor/locales.json`, an age or gender limit for housing,
  employment or credit; an ad with a video, a landing page over 500 characters, or without an image, primary
  text or headline; a lead form with `notify`; an account in a currency LinkedIn does not take.
- **Not everything is sent:** negative keywords and `requestId`; of an ad only the first image, primary text
  and headline (no long headlines, logos, descriptions, `businessName`, paths, phone or `productIds`); of a new account only
  name, currency and the page. `WIRE_NOTES` says it per operation.
- **`accountOf`** reads the account back from a finished request. It is null for the operations that name
  none: `listAccounts`, `listIdentities`, `findTargets`, `uploadImage`, `sendResults`,
  `manager.createAccount`, `manager.findAccounts`, `manager.requestIdentity`, `manager.identityState`. It
  throws when a request names two accounts or one it cannot read; take a throw as "do not send".
- **Names.** The contract's campaign is LinkedIn's campaign group, its ad group a LinkedIn campaign, its ad a
  creative. Budget, end, bid and targeting stand on the ad group; `setBudget` of a campaign throws.
- **Drafts and the order to start.** A campaign is created `DRAFT`, and so is a `paused` ad group, because
  LinkedIn allows only drafts inside a draft campaign. Both read back as `paused` and cannot spend. To start:
  `setStatus` active for the campaign, then for its ad groups, then for the ads.
- **A draft cannot be deleted through the contract.** `removed` sends `PENDING_DELETION`; LinkedIn asks for
  `DELETE` on a draft and on an ad in a draft ad group, and the input does not say which it is. The request
  is refused and the draft, which spends nothing, stays. An ad that LinkedIn still reviews cannot be paused:
  pause its ad group.
- **408** is `transient` with `outcome: 'unknown'`: look with `findByMarker` (accounts: `findAccounts`)
  before creating again.
- **Targeting.** Job functions, seniorities and firm sizes have no search at LinkedIn: the whole list is asked
  for and the wire filters it. `country` of `findTargets` is not sent. A place is only `urn:li:geo:<id>`; the
  older place URNs throw, because LinkedIn refuses them.
- **Lead form** is sent as `PUBLISHED`, which is unconfirmed. If LinkedIn refuses it, nothing was created;
  a draft followed by a publish would need an operation the contract does not have.
- **Conversions.** `listConversions` leaves out disabled rules (LinkedIn refuses results for them), website
  tag rules and rules another account shares. `createConversion` covers only the LinkedIn campaigns that
  exist at that moment (at most 200): results for later ones are accepted but not counted.
- **Results and `maxResults`.** `wire.maxResults` is 300. Measured: a result of the greatest length takes
  826 bytes, 317 fit in the 262,144 bytes the gate sends, and 300 is the largest multiple of 50 among them
  (`test/max-results.test.ts`; LinkedIn itself takes 5,000). E-mail address and phone number leave as
  SHA-256 only. `key`, click ids and lead id leave as they are: never build one from an address or a number.
  LinkedIn has no field for consent, so the caller decides first. One bad entry refuses the whole batch: it
  is `invalid`, the others `conflict` with code `batch_rejected`, to be sent again without it. When LinkedIn
  names no entry, the whole call is one error.
- **A batch with nothing to send** (every result refused by the wire) has an empty `elements`: do not send
  it; give `parse` an empty 200 answer to read each reason.
- **`setBid` guesses the goal**, which the input lacks. A wrong guess is a 400 that changes nothing; replacing
  the ad group is the safer way.
- **`setEndDay`** sends one request over all ad groups (a batch for more than one) with a nested patch of the
  end alone, unconfirmed. If
  LinkedIn refuses it, the contract needs the start day as an input. After a failure in part (`outcome:
  'unknown'`, `field` the ad group) read the ad groups back. It does not start a `COMPLETED` ad group again,
  and about 400 ad groups do not fit in one request.
- **Days times daily budget is not a promised limit:** LinkedIn may charge up to 150 % of the daily budget on
  a day, and the wire sends no `pacingStrategy`.
- **Empty pages with a cursor** can come from `findByMarker`, `listIdentities`, `manager.findAccounts` and
  `listLeads`, which filter in `parse`: read to the end before "not there". `parse` sees only a token that
  repeats at once, so whoever walks the pages needs a limit of its own.
- **Leads.** LinkedIn uses a lead's id again when the same person sends the same form again, so know a lead by
  its id and time together. `leadHook.read` gives no time and no lead content; read with `listLeads`.
- **401** is `permission` when the message says that the member is not authorized or lacks lead access, else
  `auth`. The page-role endpoint also answers 401 for wrong fields, so `auth` there need not mean a bad token.
- **`truncated`.** A full, unfinished answer is class `unknown`, code `truncated`, never an empty or short
  result (`readFigures` at 15,000 rows, `manager.identityState`).
- **TADL2 adds `src/group-budget.ts` beside `wire`** for the total budget of a campaign group (design section
  11), which the shared contract has no operation for; `test/surface.test.ts` holds the public surface and
  changes with that export.

## Wire: Meta (track TADF)

`packages/ads-wire-meta` (`@erp/ads-wire-meta`) writes each request to Meta's Marketing API (`v27.0`,
host `graph.facebook.com`, no end day named) and reads the answer. It opens no connection, reads no clock
(`ctx.now` is handed in) and holds no credential: a request names `oauthAccessToken` and `appSecretProof`
as placeholders and the server's gate fills them in. Its one dependency is `@noble/hashes`. Nothing imports
it yet; TADF2 (the server's binding), TADH and TADS will. Meta itself was never called: see
`docs/BUILD_REPORT.md`, "Final build, track TADF", and `WIRE_NOTES`.

**Entry** (`src/index.ts`): `wire` (an `AdsWire`: 27 `operations`, 4 `manager` operations, `leadHook`,
`accountOf`), the contract's types, `PAGE_TOKEN_OPERATIONS`, `OPEN_QUESTION_LABEL` and `WIRE_NOTES` (one note
per operation: page, day read, `confirmed`, and what Meta leaves open). `mediaBy` is `bytes`. An operation Meta
does not have is absent (reports by job, keywords, search terms, money moved between accounts). For the four `manager`
operations `ctx.accountId` is the id of our own business, not of an ad account.

**Files** of `src`:

- `wire.ts` the frozen contract; `constants.ts` version, host, `maxResults`, `PAGE_TOKEN_OPERATIONS`;
  `registry.ts` the `wire` object; `index.ts` the entry.
- Shared: `request.ts` (URL, headers, ids, body limits), `errors.ts` (reading an answer), `answers.ts` (lists,
  ids, text), `json.ts` (long ids keep every digit), `account-of.ts`, `money.ts`, `time.ts` (days in the
  account's zone), `tables.ts` with `vendor/{currencies,locales,timezones}.json`, `hash.ts`, `create.ts`, `bid.ts`.
- Operations: `accounts.ts` (accounts, Pages), `objects.ts` (lists, one object, `findByMarker`), `figures.ts`,
  `targeting.ts` (places, interests, categories), `campaign.ts`, `ad-group.ts`, `ad.ts`, `media.ts`,
  `change.ts` (status, budget, end day, bid, cap), `leads.ts`, `lead-hook.ts`, `results.ts`, `manager.ts`.
- `notes.ts` `WIRE_NOTES`.

**What `build` accepts.** It throws `TypeError` for what Meta cannot express, among others: a campaign kind
other than `feed`; negative keywords; `localServices`; a name that does not end with ` [<marker>]` (campaign,
ad set, ad, lead form, account); a `createCampaign` without a daily budget, or an ad set with one (the budget
stands on the campaign); an ad set for leads or calls, every ad and the lead forms without `ctx.identityId` (the
Page); an ad without exactly one headline, primary text and picture (a video needs its still), with more than one
description or video, with anything in `longHeadlines`, `paths`, `logos` or `productIds`, with `call_now` but neither
phone nor form, with a phone and a form, or with a phone and a video; an ad set without a place, a target other than
`interest`, an age outside 18 to 65, a radius outside 1 to 80 km; with a special category any age, gender or
excluded place, a city, a zip or a radius under 25 km (`political` always throws); `maxClickMinor` for a goal other
than `sales` and `visits` (`setBid` cannot see the goal, so there the caller checks it); a lead form with `notify`;
`listLeads` without a `formId`; a `requestId` that is not 1 to 128 of `A-Z a-z 0-9 _ -`; an end
day that is empty, impossible, before the start or past; an id that is not 1 to 20 digits without a leading zero;
`ctx.currencyDigits` that are not the currency's (budgets, bids, cap, figures); a body over 262,144 bytes (an
image: 6,291,456). `sales` runs as traffic, as `visits` does. `removed` archives, it never deletes. For leads and
calls the campaign objective is `OUTCOME_LEADS`. `createCampaign` always sends `PAUSED`. `setBudget` takes only a
campaign; `setBid` gives an ad set a new amount or takes a campaign's cap away, nothing else.

**Money.** Ours is minor units with `ctx.currencyDigits`. Budgets and bids go out in Meta's smallest unit
(hundredths, or whole for currencies Meta keeps without decimals), rounded down; an amount that would become 0
throws. The account's cap goes out as decimal text in whole units (`"23.50"`): `spentMinor + moreMinor`, never
0, which would mean no cap. `daily_budget`, `lifetime_budget`, `spend_cap` and `amount_spent` are read as Meta's
smallest unit (a page says so of `spend_cap` only; for the others it is taken to be the same); spending is rounded up, the cap and
`value` down (a budget we cannot hold exactly reads as `null`). Figures (`spend`, `action_values`) are decimal text in whole units. The value of a result is
decimal text in whole units of the result's own currency. CLP, COP, CRC, HUF, IDR, ISK, JPY, KRW, PYG, TWD and
VND have no decimals at Meta: where ours has them (CRC, TWD), the amount is read back lower than asked. So it is for
BHD and JOD, which have three decimals with us and two at Meta. A currency Meta does not list throws when written.

**Errors** (`parse` never throws). Only numbers decide, never message text. The first that fits wins:
`auth`; `quota` (3979, whose code reads `account_limit`, and 17/1885172); `rate`; `permission`; `policy`;
`billing`; `notFound` (803, 100/33); `conflict`; the named request faults 1/99, 2/1504041, 2/1504042 as
`invalid`; then `is_transient`, 1, 2, 3902, 6001 and numbers below 0 as `transient`; then the codes kept as
`unknown`; then the listed `invalid` codes; then: with no readable code, `transient` from status 500 and else
`unknown`; with a code Meta's table does not have, `invalid` at 4xx and else `unknown`. `outcome` is
`not_applied` only with a 4xx status, a readable code and a class other than `transient` and `unknown`; all else
is `unknown`: the change may have been made. `code` is `<code>/<subcode>`,
`<code>` when there is no subcode, and `http_<status>` without a code.
`retryAfterMs` comes from Meta's usage header or a wait Meta names for the code, one day at most. Messages are
stripped of anything that looks like a credential. An answer that cannot be read is class `unknown` with code
`unreadable`; other codes of our own are `count_mismatch` and `list_truncated`.

**What proves a change.** A 200 alone proves nothing. The new `id` (campaign, ad set, ad, lead form, dataset),
`id` or else `video_id` (video), `account_id` (account), the image's `hash`; `success` `true` or `"true"`
(status, budget, end day, bid, cap, lead subscription); `access_status` `PENDING` or `CONFIRMED`
(`requestIdentity`); `events_received` equal to the number sent (`sendResults`).

**Absent.** `getObject` and `getLead` give `null` only for code 803 with a status from 200 to 499. 100/33 can
also be a missing right, so it stays an error: TADS keeps what it knew, TADF2 checks the rights with
`getAccount` and reports the account, TADI tries the lead again and reads its form with `listLeads`.

**`accountOf(request)`** reads the account from the finished request alone: a path segment `act_<digits>`; our
business id in front of `adaccount`, `owned_ad_accounts`, `client_pages`, or alone when `fields` asks for
`client_pages` or `pending_client_pages`; whole values of `account_id`, `act`, `ad_account_id` in query or JSON
body. Never free text. `null` when the request names only another object (a status change by id); it throws on
two different ids or an unreadable request.

**The Page's token.** `PAGE_TOKEN_OPERATIONS` (`listLeadForms`, `createLeadForm`, `subscribeLeads`) need the
Page's own token and the proof made from it. The contract has no secret name for it, so the caller puts both
under `oauthAccessToken` and `appSecretProof`.

**Results and leads.** `maxResults` is 250 (the longest entry has 1,038 bytes, 252 fit 262,144). More throw.
A result is refused alone, with its own error and left out of the request, for: an unknown kind (`bad_kind`), a
consent other than `granted` or `unknown` (`no_consent`), an unreadable time, older than 7 days minus 1 hour or
in the future, a `lost` without lead id, a lead id that is not 15 to 17 digits or holds the phone number, a bad
value or currency, nothing to match by, or a result that cannot be read (`bad_result`). A key that is not 1 to
100 of `A-Z a-z 0-9 _ : . -`, or that holds the result's own phone number, throws. E-mail and phone leave only as
SHA-256 hashes. A lead form's open question has the constant label `Message` (`OPEN_QUESTION_LABEL`); `test` of a
lead is always `false` and `clickId` `null`. `leadHook.verify` checks `x-hub-signature-256` over the raw bytes
with the app secret and comes before `read`, which answers Pages (`routeKind: 'page'`) and lead ids.

**End days.** `setEndDay` changes one ad set: `adGroupIds` holds exactly one id, else it throws. A campaign has
no end of its own at Meta; `endDay` of a campaign object is Meta's read-only `stop_time` and no proof that every
ad set ends.

**The binding (TADF2, TADH) must:**

- hand `uploadImage` the bytes (about 4.7 MB of image at most); Meta fetches a video from a public link, which stays
  open until `videoState` says `ready`, and only then make the ad;
- loop: read every page until `nextCursor` is `null` (a page can be empty and still have a next one), and call
  `setEndDay` once per ad set, counting the campaign as changed only when every one succeeded;
- read the account with `getAccount` before `setAccountCap` and back after **every** change; if `spentMinor`
  fell, set the cap again with the new one; a cap works after about 15 minutes, so wait that long for it (at most
  10 cap changes a day);
- for the **first** cap get `spentMinor` elsewhere: an account without a cap reads as `cap: null`, which does not say
  what was spent (nor that nothing was). A new account of ours has spent 0; for any other the figures at level `account`
  are the only source here, and they are estimates. Never take `null` for 0. Then compare the `spentMinor` read back
  with the one handed over. `cap` is `null` too in a currency Meta does not list;
- not repeat a budget, bid or cap change because a currency with fewer decimals at Meta reads back lower; the same object
  can be changed once in 30 seconds;
- set both European defaults of an account before its first ad set shown in the European Union
  (`default_dsa_beneficiary` the customer, `default_dsa_payor` us in managed accounts); no operation does it, and
  without them Meta refuses the ad set;
- hand the campaign's categories to `createAdGroup`, which cannot see them;
- give each campaign, ad set and ad its own `requestId` (the key counts in the whole account for 7 days); after
  an unknown outcome of a create look for the marker first: `findByMarker`, `listLeadForms` (forms),
  `findAccounts` over every page (accounts), `listConversions` (datasets);
- hand `parse` of `sendResults` the same input and `ctx.now` as `build`; do not send the request when every
  result was refused; after an error of the request each sent result is `unknown`, and sending it again with the
  same key within 48 hours counts once;
- hand over click ids ready as `fb.1.<milliseconds>.<fbclid>`, with the time first seen (a bare one gets the
  time of the result); make result keys from ids or hashes only;
- with more than 100 client Pages `identityState` can answer `list_truncated`: look in `listIdentities` over
  every page (found there it is ours to use, not found proves nothing);
- remember each `requestIdentity` and never repeat it on `none` alone (a waiting request may not show, and many
  requests lock the business);
- after `createAccount`, and once `identityState` says `granted`, settle by hand or with the admin system user
  whether the user of our token still needs a task at the account or Page (`POST /act_<id>/assigned_users`,
  `POST /<page>/assigned_users`: no wire operation does it); go on with a new account only when `getAccount`
  answers and says usable.

**Tests** (`pnpm test packages/ads-wire-meta`): per operation fixtures in `test/fixtures/<operation>/` (`build`,
`answer`, `error`; each names Meta's page, the day read and `confirmed`), run by `test/conformance.test.ts`, which
also prints KAD14 (31 of 31 operations); test files named after the modules, `test/harden.test.ts` for broken and hostile
input, `test/imports.test.ts` for what `src` may import. The reading of Meta's pages is
`docs/research/advertising-wire-meta.md`.

## Country packs in a workspace (track T14K)

The design is `docs/design/part-14.md`, P10 to P12; the package `@erp/country-packs` is section 6f. This section says what the code does. A company here is a legal entity. Its pack is the pack of its country; there is no separate choice and no fallback. The server code is `packages/server/src/packs/`.

**Table** `tenant.country_pack_entities` (migration `1420_money_country_packs`): one row per legal entity, key `(tenant_id, legal_entity_id)`, protected with `tenant_fn.protect`. It holds `pack_id`, `pack_version`, `parts` (part name to the pack version the part was last applied at), `applied_at`, `applied_by` and `version` (the row's own, raised by every apply that writes). The app roles have no `DELETE` (`docs/contracts/tenancy.md` §1.4): an applied pack is never taken back. There is no foreign key to the entity; code checks it. Its restore kind is `restore`, as for the entities.

**Registry** (`packs/registry.ts`). `packRegistry()` is the registry of the shipped packs, created on first use and the same for every tenant. `usePackRegistryForTests` replaces it in a test; `@erp/server` does not export it. Rates and all other pack data are read live from this registry. The table records only which version was applied.

**Reads** (`packs/index.ts`). `entityPack(db, entityId)` answers `{ ok: true, pack, applied }`, where `applied` is null when nothing, or another pack, was applied; or `{ ok: false, reason }` with `unknown_entity`, `no_country` or `no_pack`. `appliedPacks(db)` answers every row of the tenant, archived companies too.

**The gate.** `requirePack(ctx, entityId, area)` is the one check before a document or entry of a company. The second argument is the entity's id. It answers `{ entity, pack, applied }`, or throws `NOT_FOUND` for an unknown id, or `VALIDATION` at `legalEntityId`, in this order:

| Code | When |
| --- | --- |
| `entity_country_missing` | the company has no country |
| `no_country_pack` | no pack for its country |
| `not_in_pack` | the pack lacks a section the area needs: `invoicing` needs `tax` and `invoice`, `accounting` needs `chart`, `purchasing` needs `tax` |
| `pack_not_applied` | no row of this pack, or a registered part of the area is not in `parts` |

An older applied version passes, so an update never stops invoicing. The gate checks no feature key. It does not refuse an archived company; that is the caller's rule. It hands out the entity as stored, so the `name` of a default company nobody named is empty. Call it before `commitChange`, not inside it: it reads on a connection of its own. Inside a transaction use `appliedPackIn(tx, entityId)` of `packs/applied.ts`.

**Appliers.** A part of a pack is installed by an applier: `definePackApplier({ part, areas?, apply })`. `packAppliers()` lists them in the order they run. `packs/appliers.ts` is the one file that imports every applier module, and `packs/index.ts` imports it, so every process knows the same list. The list is empty today: part 15 adds `tax` (T15K), part 18 `chart` (T18L). `areas` names the areas that need the part.

The contract of `apply(tx, ctx, entity, pack)`:

- It writes only through `tx`, so a throw leaves nothing behind. This is a rule and not a run-time barrier. `packages/server/test/packs/hardening.test.ts` reads every file that registers an applier and refuses names such as `getTenantDb`, `commitChange`, `publishedSchema` and a statement that ends the transaction. It does not read the modules such a file calls.
- `ctx` has the actor, the tenant's id and name, the limits and `appliedVersion` (the pack version this part was last applied at to this company, or null). It has no database handle. `actor`, `limits` and `entity` are copies.
- It changes nothing when `ctx.appliedVersion` equals `pack.version`. It is called all the same.
- It answers nothing, or the events of what it wrote. A record written here reaches the change feed only through its event.
- It answers `'skipped'`, having written nothing, when it cannot install now. Its part stays as it was and the company stays `outdated`.
- It takes the tenant's record types from `publishedSchemaIn(tx)` (`packs/schema.ts`), never from `publishedSchema`, which takes a second connection while the apply holds the entity lock.

**Apply** (`applyPack`, `packs/apply.ts`) is one `commitChange`:

1. Take the tenant's entity lock and lock the entity row.
2. Refuse `entity_country_missing` or `no_country_pack`.
3. Refuse `CONFLICT` (reason `version`) when `expectedVersion` is given and is not the row's `version` (0 without a row).
4. A company that is up to date is answered as stored; nothing is written.
5. At the first apply of a pack, refuse a `fiscalYearStartMonth` the pack does not allow (`not_in_pack`).
6. Run every applier in order, then write the row. `packVersion` is the shipped one; each part that was not skipped gets it in `parts`.
   Nothing is written (no row change, audit row or event) when the stored row already has the shipped version and every applier either skipped or had its part at that version. The stored row is answered.

The audit row and the event are `money.pack.applied`. The audit row holds the pack, the old and new version and the parts. The event holds the entity's id, the pack and the version; the appliers' events follow it.

**Status.** `ready`, `not_applied`, `outdated`, `no_pack` or `no_country`. A company is `outdated` when its `packVersion` is older than the pack's `version`, or when a registered part is missing from `parts` or has another version. Versions compare by day, then by the suffix as a number. A stored version newer than the shipped one (an older build during a rollout) is `ready`, and apply writes nothing: applying never removes anything and never goes back to an older version.
The rule on parts holds only at the shipped version: a row with a newer stored version is `ready` even when a registered part is missing from it.

**Procedures** (`money.packs.*`, feature `money.packs`, in no plan and off everywhere; a feature off answers `NOT_FOUND`).

| Procedure | Grant | Effect |
| --- | --- | --- |
| `money.packs.list` | none | read: the shipped packs |
| `money.packs.status` | none | read: one company (without an id the default one): `country`, `packId`, `status`, `applied`, `latestVersion` and `rowVersion`, the `expectedVersion` of an apply |
| `money.packs.defaults` | none | read: what a company of a country starts from (currency, time zone, fiscal-year start, allowed months, locale) |
| `money.packs.apply` | `customize` | change: apply the pack of the company's country |

**Entity rules.** Once a company has a row, `money.entities.update` refuses another `country` (`locked`) and a `fiscalYearStartMonth` the pack of its country does not allow (`not_in_pack`). The rules hold whether `money.packs` is on or not.

**Additions to design P10** (lines `T14KS02` to `T14KS05` of `docs/DECISIONS.md`): applier events, `areas`, `'skipped'`, `appliedVersion`, the version order, `rowVersion`, `appliedPacks`, `packs/appliers.ts`, `publishedSchemaIn` and the copies for appliers.

**Screens are deferred.** No screen was built; row T14K of `autobuild/UI_DEFERRED.md` lists it.

## The TikTok wire (track TADT)

`@erp/ads-wire-tiktok` (`packages/ads-wire-tiktok`) is a **wire**: the part that knows one advertising platform's
API and does no input or output. For each operation `build(ctx, input)` gives a `WireRequest` and
`parse(ctx, input, response)` gives a `WireAnswer` (a value, or a `WireError` with a class and an `outcome`). The
server sends the request through the gate, which fills the credential placeholder; the package never sees a
token and opens no connection. The one object is `wire` of `src/index.ts` (contract copy `src/wire.ts`), v1.3 of
`business-api.tiktok.com`. Its shapes come from TikTok's documentation
(`docs/research/advertising-wire-tiktok.md`); nothing was tried against TikTok. `WIRE_NOTES` (`src/notes.ts`) names
page, day and open points of each member. Nothing imports the package yet.

**Files** (`src/`). Common: `request.ts`, `answer.ts`, `errors.ts`, `refuse.ts`, `cursor.ts`, `paging.ts`, `amount.ts`,
`days.ts`, `ids.ts`, `same.ts`, `operation.ts`, `request-id.ts`, `marker.ts`, `names.ts`, `hash.ts`, `csv.ts`,
`account-of.ts`. Operations: `accounts.ts`, `bc-accounts.ts`, `identities.ts`, `objects.ts`, `find.ts`,
`find-targets.ts`, `targeting.ts`, `bid.ts`, `figures.ts`, `create-campaign.ts`, `create-ad-group.ts`, `create-ad.ts`,
`change.ts`, `media.ts`, `lead-forms.ts`, `leads.ts`, `lead-region.ts`, `lead-hook.ts`, `conversions.ts`, `results.ts`,
`manager.ts`. Tables: `vendor/`. Tests: `test/conformance.test.ts` (KAD14, fixtures in `test/fixtures/`) and
`test/harden/`.

**What a caller must know.**

- A list may bring an **empty page with a cursor**: read until `nextCursor` is null. When `listLeads` gives back the
  cursor it was given, TikTok is still making the file: wait at least 5 seconds.
- A **refusal** (what TikTok cannot do) throws a `TypeError` from `build`, before any request; its `cause` is a whole
  `WireError` (class `invalid`, `outcome: 'not_applied'`, a `code` of `REFUSALS` in `src/refuse.ts`).
- **`accountOf(request)`** gives the advertiser, or the Business Center for `/bc/*` and the balance list, and throws
  for a request that could be read in two ways. It gives null for the two paths that name no account, `/bc/get/`
  and `/event/track/`. For a transfer it gives the Business Center: the caller must compare the credited account
  with the tenant.
- The text of an **identity id** is `<type>:<id>`, and `BC_AUTH_TT:<id>:<bc id>` (`src/identities.ts`).
- **`listLeads` reads three regions** (United States, Europe, the rest), one after the other, the likely one first,
  because TikTok keeps a lead where the ad was shown. After any error on a cursor that begins with `ask` or `file`
  the task is spent: start again with `cursor: null`, and drop repeats by lead id.
- The lead notification is verified by the header **`X-Open-Signature`** alone (HMAC-SHA256 of the raw body,
  lower-case hex). The other header TikTok's pages name, `Tiktok-Signature`, is not read.
- **`setBudget` for an ad group never answers success**: TikTok's answer names no ad group. Read the value back with
  `getObject`. After any other change with the outcome `unknown`, look before anything is sent again (`getObject`,
  `findByMarker`, `manager.findAccounts`; for a transfer the balance and TikTok's transaction list), with two
  exceptions: send a **stop** again at once, for it does no harm twice, and `sendResults` cannot be read back (TikTok
  drops a repeated event within 48 hours).
- **`wire.maxResults` is 650**: the gate takes a body of 262,144 bytes, and `test/max-results.test.ts` measures it.

**Absent.** `submitReport`, `pollReport`, `downloadReport`, `readSearchTerms`, `createKeywords`,
`addNegativeKeywords`, `setAccountCap`, `startImageUpload`, `createLeadForm`, `subscribeLeads`, `getLead`,
`requestIdentity`, `identityState`, `closeAccount`. No sending, sign-in, token or pacing (track TADH).

**What TADT2 adds:** its extra operations in files of their own beside these (`src/identity.ts` among them; nothing is
added to `AdsWire`), the two calls that make a call-to-action portfolio (`/creative/cta/recommend/`,
`/creative/portfolio/create/`) with a way to hand its id to `createAd`, and the live tool
`tools/ads/live-tiktok.mjs`.

## 28. Stored AI conversations and answer components (track T13D)

With the feature `ai.history` (off unless granted; needs `ai.chat`) the chat keeps each user's
questions and answers, and an answer can show records, small tables and charts beside its text.
Without it the chat works as before (`ai.ask`, section 26), and nothing is stored. No screen of
this track is built (`autobuild/UI_DEFERRED.md`). The threats are in `docs/THREAT_MODEL.md`; the
rule for showing stored text is `docs/contracts/permissions.md` §5.5.

**Tables** (migration `1320_ai_conversations.sql`, both protected by `tenant_fn.protect`; staff may
only read). `tenant.ai_conversations` holds the owner (`user_id`), title (the first question, at
most 120 characters), `access_digest`, `closed_at` and `closed_reason`, message and token counts and
`expires_at`. `tenant.ai_messages` holds `seq`, the message `id` (unique in the tenant), role,
`parts`, `stopped`, `grounds`, `grounds_overflow`, model and tokens; deleting a conversation
cascades to it. Both have restore kind `keep`: a tenant restore does not bring back a removed or
expired conversation. A conversation takes at most 40 messages (`MAX_CONVERSATION_MESSAGES`).

**Retention limit.** `ai.conversationDays` (member `aiConversationDays` of `FAIR_USE`, default 90),
read by `conversationDaysOf` (`packages/server/src/ai/history.ts`): at most 3,650, and a value that
is not a positive whole number counts as 90. Every stored answer sets `expires_at` to now plus that
many days.

**Procedures** (`packages/api-contract/src/contract/ai.ts`, `packages/server/src/procedures/ai.ts`).
All four need `ai.history`, and each handler also refuses without `ai.chat` (`feature_off`), in a
support session (`support_session`) and on a preview request (`preview`), before anything is read,
counted or written. Another user's id is `NOT_FOUND`, as an unknown one.

| Procedure | Effect | What it does | Further refusals |
| --- | --- | --- | --- |
| `ai.converse` | spend (quota `ai.tokens_month`) | answers a question in a conversation (`conversationId` null starts one) and stores both | `conversation_closed`, `conversation_full`, `daily_limit`, `AI_UNAVAILABLE` (nothing stored), `QUOTA_EXCEEDED` |
| `ai.conversationList` | read | the caller's conversations, newest first, keyset paged (limit 1 to 50, default 20; the cursor of the email log) | `invalid_cursor` |
| `ai.conversationGet` | read | one conversation with its messages; closes it, or withholds answers, as below | |
| `ai.conversationRemove` | change | deletes one with its messages | |

`closed` in the list is as stored; closing is decided by `Get` and `converse`.

**One question.** The handler reads the conversation and the history, each in its own short
transaction, counts the request (the daily `ai.ask` limit), runs the model loop and then writes
question and answer in one `commitChange` (`createConversation` or `appendExchange` of
`packages/server/src/ai/conversations.ts`). No transaction is open while the model runs. The write
locks the conversation row and checks again that it is open, not full and has the caller's digest.
A `messageId` the caller already asked answers the stored answer without the model and uncounted
(also when two retries run at once), under the closing and withholding rules below. A declined
question is stored with `stopped: 'declined'` and no parts. The loop has 24 seconds from the start
of the handler (`CONVERSE_TIME_MS`), because a hosted function is stopped after 30: no model turn
or tool call starts with less than 1 second left, and an answer cut off is stored as `step_limit`.
**The worst case can still pass 30 seconds**: a tool call of seconds started just before the end,
and the write after it, run past it (about 38 s for calls just under the transaction limit), and the
work before the handler is not counted. **A tool call that reaches the 5-second limit of a tenant
transaction (`TENANT_TX_LIMIT_MS`) fails the question**: `TransactionTimeoutError` is not a tool
error, so `ai.converse` answers an internal error, stores nothing, and a retry asks the model again.
Each turn's tokens count against the tenant's monthly quota `ai.tokens_month`. Audit rows (`ai.conversation_create`,
`ai.message_add`, `ai.conversation_close`, `ai.conversation_remove`) and events hold ids, numbers
and token counts, never text.

**The loop** is `runAsk` in `packages/server/src/ai/loop.ts` (moved from the procedure, which
re-exports it), one `askModel` call a turn (`packages/server/src/adapters/model.ts`). `ai.ask` runs
it with the three read tools only. `ai.converse` also offers the display tools of
`packages/server/src/ai/parts.ts`: `show_record`, `show_table` (1 to 20 ids, 1 to 6 fields) and
`show_chart` (`bar`, `line` or `pie` of a totals query). Each call is checked against what the
caller may read (a hidden field is `unknown_field`, as an unknown one; a chart's query is run once
by the caller's store); a failed call is a tool error and adds nothing. Record ids are not looked
up: a part may name a record the caller cannot read, and the screen's own read decides.

**Answer parts.** `AnswerPart` (`packages/api-contract/src/schemas/ai.ts`) is `text`, `record`,
`table` or `chart`. An answer is the final text (at most 8,000 characters) followed by at most six
components in call order. A component holds only references, so the screen reads every value again
with the viewer's rights. A declined or `step_limit` answer has no parts.

**Grounds.** Each stored answer keeps the ids of the records it drew on, by type: the rows
`list_records` returned, the records behind every `totals` call (listed through the caller's store
before the total is computed fresh), and the grounds of the history given to the model. At most 200
ids; more, or a list the store refuses, sets `grounds_overflow`, and such an answer is withheld when
it is read again. So an answer that counts more than 200 records is withheld on reopening although
nothing changed.

**Closing.** A conversation stores `accessDigest` (`packages/server/src/ai/access.ts`): SHA-256 of
the canonical JSON of `{ v: 1, roles: <sorted held role ids>, policy: <ctx.policy> }`. The policy
carries the read rules with their conditions (the user's own org units and colleagues already put
in) and the hidden and read-only fields. `Get` and `converse` compare it; when it differs the
conversation is closed for good (`closed_reason = 'access_changed'`): no message is returned and no
question accepted. A new publish of the configuration that does not change what the user may read
closes nothing.

**Withholding.** `checkGrounds` (`packages/server/src/ai/grounds.ts`) passes the grounds through
the caller's own store. An answer whose ids do not all come back, or that overflowed, is returned
as `withheld` with no parts, and neither it nor its question is given to the model again
(permissions §5.5). The answer to the question just asked is shown at once.

**Retention job.** `ai.conversations.expire`
(`packages/server/src/jobs/ai-conversations-expire.ts`), queue `bulk`, once a day per tenant.
It deletes at most 500 conversations past `expires_at` per run, with their messages, and returns
`again` after a full batch. Its feature is `core`, so conversations also expire after `ai.history`
was switched off. A run that deletes something writes audit `ai.conversations_expire`
`{ count }`; a run with nothing to delete writes nothing.

**Browser side.** `AskRunner` (`packages/blocks/src/hooks.ts`) has the optional members `converse`,
`list`, `get` and `remove` beside `ask`. `RuntimeDataProvider`
(`packages/runtime/src/data/RuntimeDataProvider.tsx`) gives them only with `ai.history` and
`ai.chat` and outside a support session; a `preview` or `support_session` refusal becomes
`HISTORY_UNAVAILABLE`, on which the block asks with `ask`. An answer's text is turned into a tree by
`parseAnswerText` (`packages/blocks/src/blocks/chat/markup.ts`), the text block's parser
(`blocks/text/markdown.ts`) in an answer mode: headings, lists, paragraphs, bold and emphasis; no
node can hold an address, so HTML, links and images stay visible text. The screens (conversation
list, delete, closed and withheld states, the three components, their browser tests) are deferred
(`autobuild/UI_DEFERRED.md`).

## Tests of everything: the arithmetic (track TAB7)

The source is `docs/design/part-43.md` (sections 4, 5 and 7.2); what it left open is settled in the lines
`TAB7S0*` of `docs/DECISIONS.md`. `packages/experiment-rules` (`@erp/experiment-rules`) is pure arithmetic
about a test of a version `a`, the one in use, against up to three challengers `b`, `c`, `d`. It answers how
far a challenger is ahead, what that means, whether the units were given out as asked, how long a test needs,
whether an act stays within its limits, which version acts for a unit, and what the test does next. It never
reads a clock, draws a random number, stores, sends or changes its input: the caller brings the figures, the
times and the draw. No table, procedure, job, feature key or screen, and no app or package imports it yet.
`"sideEffects": false`, one entry (`src/index.ts`), one dependency (`@erp/ads-signals`).

The files of `src`: `index.ts` (every public name), `contract.ts` (types only), `constants.ts`, `check.ts`
(refusals of input and reading a version's member), `lead.ts`, `verdict.ts`, `rates.ts`, `split.ts`,
`forecast.ts`, `limits.ts`, `guard.ts`, `move.ts` and `binomial.ts` (the tail of a binomial, not exported).
A contradictory input throws a `TypeError` that names the function and the member, never a value.

| Function | Question | Inputs | The rule that decides |
| --- | --- | --- | --- |
| `leadOf` | How far is a challenger ahead of `a`? | stages with shares and totals, goal, key, error, a second total | a weighted difference of means over the stages where both have a share, with a bound that holds at every look; `enough` needs 50 units each, and 15 expected hits (share) or 100 values other than zero (amount) each |
| `verdictOf` | What does the test say? | goal, guard goals, stages, challengers, counts of the split, days, `minDays`, `complete`, `watching` | in this order: broken split; worse (`enough` and the upper bound below 0, by the winner goal or a guard) is dropped; no challenger left; the largest proven lead wins after `minDays`; all within the tolerance is no difference; else too early, or undecided when complete |
| `verdictOfRates` | The same for two shares of messages | two totals, days, `maxDays` | the answer of `compareRates` of `@erp/ads-signals`; no lead is given |
| `splitIsBroken` | Were units given out as asked? | shares and counts of one stage | chi-square with a chance below 0.0001 |
| `forecast` | How long until a lead of 20 % or 50 % shows? | goal, spread, share, units per day, delay, share of hits, challengers | the fewest units whose bound is below the lead, never below the minimum numbers; null above 3,650 days, with no units or with a baseline of 0 |
| `checkFacts` | May this act happen? | specs, the values of the staff, act, facts, waived codes or `'skip'` | each operator says what must hold; an unknown act, a missing fact and a challenger's missing limit refuse |
| `missingCodes`, `limitsComplete` | Is the list of limits filled in? | specs, values, currencies, confirmation | every staff limit has a value of its type, once per currency where it is per currency; complete also needs the confirmation |
| `chooseVersion` | Which version acts for this unit? | the open test, times, switch, taking part, a draw, a check | the guard below |
| `nextMove` | What does the test do now? | state, verdict, mode, limits, who applied, drops, return code, refusals, switch, times | the order below |

The guard (`guard.ts`) takes the first line that fits: no open test gives `a`; switched off; a return wanted;
paused (the watch is over, the limits changed, or what was read is more than 10 seconds old or ahead, or a time
cannot be read); not taking part, or no draw, gives the version in use (`a`, or the winner while watching); the
drawn version was dropped, so `a` acts and the unit counts in the dropped one; else the drawn one. Then, in every
line, the version to be given is checked against the limits; if refused, `a` is checked and given, and if that is
refused too nothing is given (`none`). The first refusal is reported as `touch`. A member that is missing or of
another type than the contract says ends at the version in use.

The next move (`move.ts`) takes the first line that fits: a return code returns, in every state and before any
other member is looked at; switched off, stay. A winner that waits for staff ends as declined after 30 days and
nothing else moves it. While the winner is watched: refusals that count as a touch return it; so does a worse
figure or a broken split, unless staff applied it; after 14 days the test ends as applied; a worse figure after a
staff apply only warns. While running: a broken split or no better ends the test; a touched challenger is
dropped; then the first worse one of the verdict, one per call; a winner is applied only in the mode *AI applies*
with complete limits and two leads that agree, else it waits for staff; no difference and undecided end the test.
Time switched off does not count. Refusals count as a touch when a version was refused at least 3 times, at least
3 times as often as `a` per act, and the chance of that being an accident is at most 0.001.

The constants (`constants.ts`) are 50, 15 and 100 units or hits, 500 (where the bound is tightest), the errors
0.025 and 0.0125, 0.0001 for the split, 0.001 and 3 and 3 for refusals, 14 and 30 days, 10 seconds and 3,650
days. They are no settings: each is part of the proof below, and a tenant or staff that could change one would
change how often a wrong answer comes out. They are not exported.

The limit of the method: a mean can be judged only from what was counted. A version with more payers whose
largest companies pay less can be named a winner. With the largest tenth paying 40 % less and 10 % more payers
(really 7 to 22 % less money) the KPI row measures a winner in 14.49, 5.94 and 4.64 % of runs and an `apply` in
7.72, 0.92 and 0.83 % (lognormal sigma 1, 1.5, 2). For an amount goal the second total (`uncut`) catches part of
it: when the two leads differ, `nextMove` answers `wait_for_staff` and staff decide. Guard goals of which more is
better have a second limit: at 80/20 with three of them equal versions were dropped in 3.70 and 3.97 % of runs.

How it is proven:

- `pnpm test packages/experiment-rules`: the frozen cases in `test/cases/` (lead, verdict, split, forecast,
  limits, guard, move), checked by `test/reference.ts`, which works each figure out another way and does not
  import `src`; properties with a fixed seed; named histories (`test/histories.json`); and guards of the imports,
  the source and the exported names.
- `node tools/kpi/experiment-rules.mjs` (`--gate`; rows, limits and seed in `tools/kpi/experiment-rules/`):
  KTB5 measures with real chance how often `verdictOf` is wrong, how often it finds a version half again as good,
  and how true the lead is; KTB6 plays 100,000 random histories and lets a judge hold each event against the
  rules of design 5.7 (1, 2, 4, 5, 7, 8 and the guard's part of 3). `--plant all` shows that each of 24 planted
  faults is found, and `--fault half-bound` that a bound half as wide fails.

To add a case: put `name`, `why` (section and line of the rule), `input` and `expect` into the file of its group
in `test/cases/`, work the answer out from the rule and not from `src`, and run
`node packages/experiment-rules/test/run-cases.mjs --self <group>` and then without `--self`. To add a planted
fault: add `says`, `rule` and `plant` to `FAULTS` in `tools/kpi/experiment-rules/faults.mjs`, put the shortest
history that shows it (`findFault`, then `shorten`) into `test/histories.json`, raise the number of faults in
`tools/kpi/test/experiment-rules.test.ts`, and run `--plant all --gate`.

## Reporting copy (track TS9A)

A heavy read can run on a read-only reporting copy of a tenant database (a read replica), so that
it does not load the database the other users write to. Without a configured copy nothing changes
for anyone. There is no migration, no table, no job, no setting and no feature key.

### The handle

`getTenantDb(tenantId, role?, { copy: 'reporting' })` (and `tenantDbFor(tenantId, role, env?,
opts?)`, internal to `@erp/db`) gives a handle like any other, with these differences
(`TenantDbOptions` in `packages/db/src/contract.ts`; `docs/contracts/tenancy.md` §4.1):

- Every read has `tx.source` (`'reporting'` or `'main'`) and `tx.asOf` (a `Date`): up to when the
  copy's data reaches, or the time the transaction began when the read ran on the database itself.
- The handle has the member `TenantDb.copy` (`'reporting'`). A wrapper of a handle keeps it
  (`{ ...db }`), so code above `@erp/db` can tell that an answer may be older than the database.
- It never writes. `commitChange` rejects it with `TypeError('the reporting copy is read-only')`
  before any lookup or statement, and so do the outbox writes that go the same way. A write, and the
  audit of what was read, use the request's own handle.

### Where a read runs

Only the role `client` (the client API and the tenant worker) is routed to a copy; `admin`,
`migrator` and every other role read the database itself and never open a reporting pool. The
variable is `REPORTING_TENANT_DATABASE_URL` for tenant database `main` and
`REPORTING_TENANT_DATABASE_URL_<ID>` for another one; only the variable of the tenant's own
database is read. The route is a choice of pool inside `inTenantTransaction`
(`packages/db/src/tenant-db.ts`); there is one prologue for every tenant read on either pool
(`app.tenant_id` local to the transaction, the time limits, the storage state), and the transaction
deadline applies. On the copy `statement_timeout` is `REPORTING_STATEMENT_TIMEOUT_MS` (default
30,000), but never more than the transaction limit (5 s in an API process, 30 s in a worker). A
transaction on a copy has a database key of its own, so nothing kept per database is shared with the
database itself.

A read of role `client` takes one place in the tenant's cap on database work, whether it runs on the
copy or not. The check of the copy runs before the place is taken, and the place is held over the one
rerun (below).

### What proves that a URL is a copy

`packages/db/src/reporting.ts` uses a URL only when all of this holds; else the state is
`reason: 'error'`:

- the role-safety check passes (tenancy.md §4.3);
- the same user and database name as the database's own `erp_client` URL;
- the same cluster identifier (`pg_control_system()`), or none readable on both sides. One side alone
  that cannot read it is refused. When neither side can, the proof is the weaker one above;
- a server that is not in recovery counts only when it is the database itself: the same
  `pg_postmaster_start_time()` on both URLs (the local stand-in, a pooler in front of the primary). So
  a promoted standby, a branch or a clone is refused: it no longer follows the database.

The answer of the proof is kept for the process.
This is so for the first three points only, and also for a refusal: a server that was corrected under
the same URL is accepted after a restart (a check that ended in an error is not kept). The last point
is asked again at every check of the state, so a standby that is promoted while the process runs is
refused within 10 s.

### Lag, fallback and rerun

`reportingState(databaseId, env?)` (exported by `@erp/db`, kept 10 s per process, database id and
URL) returns `{ usable, lagSeconds, asOf, reason? }` and never rejects. A standby that has replayed
up to the database's position has lag 0 and `asOf` the time of the check; one behind has the lag
since its last replayed transaction, which is also its `asOf`. It is not usable, with
`reason: 'lag'`, when the lag is above `REPORTING_MAX_LAG_SECONDS` (default 300) or it is behind with
no replay time; with `reason: 'error'` on any error, a refused connection, a failed proof or a check
slower than 2 s; with `reason: 'not_configured'` without a variable.

A read whose copy is not usable runs on the database itself, and for `lag` and `error` one line is
written, at most once per 10 s per database and process: `reporting.fallback
{"databaseId":"main","reason":"lag"}`. No URL, SQL or tenant is in it. A read on the copy that
is cancelled by a recovery conflict (SQLSTATE `40001`, or `40P01`, with "conflict with recovery"), or
loses its connection, runs once more on the database itself. A lost connection also drops the kept
state and writes the line with reason `error`; a recovery conflict writes no line. A refusal by the
tenant's cap (`TENANT_BUSY`) is no failure of the copy. **So the `fn` of a reporting read can run
twice and must only read.**

`hosting.enter` (track TS6A) runs on the copy as on the database itself. When the copy refuses the
tenant (a move it has not replayed yet, or a wrong database) before the function ran, the read runs on
the database itself, which decides and looks a moved tenant up again; a refusal as another database also
drops the kept state and writes `reporting.fallback` with reason `error`. Pools of copies count towards
`TENANT_POOL_MAX`; their URLs come from the environment only, never from the registry.

### What reads the copy, and what never does

`records.exportCsv` (feature `records.csv`) reads its rows on the copy through a second record store
built from the request store's own dependencies (context member `storeDeps`: schema, policy, actor,
unit), so hidden fields and the read condition apply as on the database itself. Its answer has `asOf`,
the earliest `tx.asOf` of its transactions; the file is unchanged. An export that the copy refuses as
"still being prepared" (`field_not_ready`, `FILTER_INDEX_FILLING`) is read again from the database
itself. The audit `records.exported` is written with the request's own handle.
`storeDeps` is optional: a context made without it (by hand, not by `withAccess`) exports with the
request's own store from the database itself.

A record store on a reporting handle neither uses nor fills the process's kept readiness of computed
fields, nor the totals memory, and reads the states of the fields in the transaction that reads the
rows (`readsCopy`, `packages/records/src/store/computed.ts`).

Never on the copy: interactive reads (lists, totals, search, print of one record), every write, and
`records.importCsv`. The report exports of `reports.export` still use the request's store.

### Tests and local use

- Stand-in: `reportingStandInEnv()` of `@erp/db/testing` returns the variable set to the test
  database's own URL with `application_name=erp_reporting`, so a test can see which pool ran a read.
  `setReportingProbeForTests(probe)` replaces the lag measurement (not the proof of identity);
  `poolProbe(databaseId, text, role?, { copy: 'reporting' })` runs a statement on the copy's pool;
  `endReportingPools()` closes those pools.
- `pnpm dev:stack` (targets `dev` and `e2e`) sets `REPORTING_TENANT_DATABASE_URL` to the client role's
  own tenant URL with `application_name=erp_reporting`, so the browser suite exports through the copy.
  `pnpm db:reporting status` in a plain shell still prints `no reporting copy is configured`.
- `pnpm test:replica` starts a real hot standby (`pnpm db:replica start|stop|status`, port 5434, folder
  `.tmp/replica`), runs `packages/db/test/reporting.replica.test.ts` and stops it. That file is not in
  the default `vitest` run.
- `pnpm perf:csv` (`tools/perf/csv.ts`) times a 50,000-row export with and without the copy on the
  stand-in and writes the row KR2 to `docs/KPI_LOG.md`.

Operating it: `docs/RUNBOOK.md`, "Reporting copy". Using it for another read: `docs/HOWTO.md`, "Make
a heavy read use the reporting copy".

## Data sources and scheduled imports (track T09F)

Rows of an outside system, reached through a connection of the tenant, can be shown to members (a **data source**) or written as records on a schedule (a **scheduled import**). There is no screen and no block for either yet (`autobuild/UI_DEFERRED.md`). Both start off.

| Feature key | What it allows |
| --- | --- |
| `datasources.core` | data sources in the configuration, their place in `config.resolved`, `dataSources.rows` |
| `imports.scheduled` | the procedures `importSchedules.*` and the firings; an import also needs `records.csv` |

### The kind `data_source`

A configuration object (`OBJECT_KINDS`, after `view`): `name`, `kind` (`'connector'`), `connectionKey` (the connection by its key, so a template can carry a data source), `operation`, `input` (JSON with `{{param:<name>}}` placeholders in strings), `params`, `rows` (where the rows are in the answer: a JSON pointer, or CSV), `columns`, and optional `cacheSeconds` and `roles`. A change to it needs `config.edit.workflows` and `datasources.core`. A user who is given it (`dataSourceKept`: the feature is on and `roles`, if any, name a held role) receives `{ id, key, name, params, columns }` in `ResolvedConfig.dataSources` and never the connection, operation, input or where a column comes from. Frozen clauses changed: `docs/contracts/configuration.md` §1.2, §2.12 (new), §4.2, §4.3, §5.12 (new) and §7.3.

### Kinds and rows (`packages/server/src/datasources/`)

- `defineDataSourceKind({ kind, feature, state(ctx), rows(ctx, maxRows) })` registers a kind (`kinds.ts`). `state` says what the rows depend on besides body and params, or refuses; `rows` gets them. `connector` (`connector-kind.ts`) is the one kind there is.
- `substituteParams(input, params)` copies `input` and puts each param's text where its placeholder stands, in one pass, so a value is never read for placeholders. No formula is evaluated. A value with `{{` or a control character is refused; in the member `path` a value is percent-encoded and must be exactly one path segment (empty, `.`, `..`, `/` and `\` are refused).
- `connectorRows(db, actor, c)` calls the operation once through `callConnector` (and so the outgoing-call gate), with the new option `body`, and turns the JSON or CSV answer into rows of cells. Only an operation whose connector says it gives rows for that input (`ConnectorOperation.rows`) is called: `http` with GET or POST. The answer is cleaned of the request's secrets again after parsing and is bounded in size and rows. The call is recorded with source `datasource` or `import`.

### `dataSources.rows`

For any signed-in member who is given the data source; there is no grant. In this order, on every call:

1. the request path: session, feature `datasources.core`, quota `datasources.calls_month`;
2. the member is given the data source in the resolved configuration, and the body that will be used is judged again with the roles they hold in the published version (`NOT_FOUND` otherwise, the same for an unknown id);
3. the params against the body (`invalid_param`, `param_missing`);
4. the kind is there and its feature on;
5. `state`: the connection is there, enabled and its connector on;
6. the cache, else the call.

**Preview.** In a builder preview a holder of both `config.edit.workflows` and `config.publish` (published grants) gets the rows of the draft's data source, never cached. Every other previewer gets the published data sources. A role that exists only in a draft gives nobody rows.

**Cache.** In the process, at most 200 entries of at most 256 KB, for `cacheSeconds` (default 60, at most 3,600, 0 keeps nothing). The key is tenant, data source, configuration version, the connection's pin (its version and creation time) and the params. Roles are not in the key: they are judged before the cache on every call. Errors are not kept; equal calls at the same moment share one outside call. At most 500 rows are answered.

**Quota.** `datasources.calls_month` (metric `datasource_calls`, default 20,000 a calendar month) counts every call of `dataSources.rows` and `importSchedules.preview` that left the platform. A cached answer and a refusal before the call do not count. A firing of a schedule does not count.

In the browser, `useDataSourceRows(dataSourceId, params)` of `@erp/blocks` gives the rows, columns, `truncated`, `fetchedAt`, the error and `refetch`; it does not poll or refetch by itself.

### Scheduled imports

`tenant.import_schedules` (migration `0950`, restored with a tenant) holds one schedule: the definition (`connection_id`, `operation`, `input`, `rows`, `mapping`, `type_id`, `match_field_id`, `schedule`), its owner, `status` (`active` or `paused`), the queued firing, the last outcome and `connection_pin`, the state of the connection its owner agreed to. `tenant.imports` gained `schedule_id` and `match_field_id` (index `imports_schedule_idx`, migration `0952`). A tenant can have `imports.schedules` of them (default 10, paused ones counted).

**Whose rights.** The owner is whoever last created, updated or resumed the schedule. The definition is judged with that person's rights then, and again at every firing with the rights they have then (`definitionIssues`). The management procedures need `config.edit.workflows`. A support session may not create, update, resume or run one. In a builder preview everything but `list` is refused.

**The import.** A firing hands the rows to the CSV import of T06C: `prepareImport` and `writeImport` (`packages/server/src/imports/start.ts`), then the job `records.import`. **The match:** with `matchFieldId` (a field the owner sees and may write, marked `indexed`) a row updates the one record that holds its value, else it creates one. A row without a value is `match_missing`, one that two records hold is `ambiguous_match`; a record the owner cannot read counts as absent; a row that changes nothing writes nothing. Without it every row creates.

**Jobs.** `import_schedules.fire` is one firing; the next is queued with `runAt` = `nextRunAt` (the workflow schedules' rule, clock changes included). It has 15 s, calls outside with no transaction open, and writes import, outcome and next firing in one commit; the commit asks again for the schedule's version, the last import and the connection's pin. `import_schedules.arm` (after `config.published` and once a day) queues a firing for each active schedule that lost its job. The job feature of both is `core`: the handlers ask for the keys themselves, so a schedule goes on by itself once its keys are on again.

**Outcomes** (`last_code`; empty means an import was started). "Armed": the schedule stays active and fires at its next time. "Paused": it stops until it is resumed.

| Code | Why there is no import | Then |
| --- | --- | --- |
| `workspace_read_only` | the workspace is not active, or its billing stage allows no changes | armed |
| `feature_off` | `imports.scheduled` or `records.csv` is off | armed |
| `still_running` | the schedule's import before is not finished (one unfinished after 24 hours is cancelled instead) | armed |
| `owner_gone` | the owner is no member any more | paused |
| `owner_no_grant` | the owner no longer has `config.edit.workflows` | paused |
| `connection_missing`, `connection_disabled`, `connector_off` | the connection cannot be used | armed |
| `connection_changed` | the connection is not the one the owner agreed to (version or creation time differ) | paused |
| `operation_not_allowed`, `pointer_invalid`, `unknown_type`, `forbidden`, `unknown_field`, `field_unsupported`, `field_computed`, `field_readonly`, `duplicate_field`, `part_mismatch`, `match_unusable`, `match_not_indexed` | the definition no longer passes with the owner's rights | armed |
| `upstream_status`, `upstream_invalid`, `too_large`, `timeout`, and the other codes of a connector call (for example `connect_failed`, `dns_failed`, `host_blocked`, `secrets_unavailable`, `invalid_input`) | no usable answer; a failure that may pass is retried by the queue first, and `timeout` also means the 15 s ran out | armed |
| `too_many_rows` | more rows than `import.rows` (default 5,000) | armed |
| `no_rows` | the answer holds no row | armed |
| a code of the import's own judgement | the import refuses the file as a whole | armed |
| `quota_exceeded` | the new records would pass `records.count` | armed |
| `failed` | an unexpected error on the last attempt, or (set by the arm job) a firing whose job failed for good | armed |
| `invalid_schedule` | the schedule gives no next time (for example its time zone is gone) | paused |

### What later parts use

T19 (scripts) adds a kind with `defineDataSourceKind` (`script`) and widens `DataSourceBody.kind`; `connector_calls.source` already holds `script`.

## Generated tables (track TS10A)

A very large record type can get a table of its own, `tenant.rt_m_<40 hex>`, one per type of one
tenant. TS10A builds the path that makes such a table; no record is moved yet and nothing writes a
plan in the product (TS10B). Design: `docs/design/part-33.md`; contracts: `records.md` 1.5,
`tenancy.md` 3 and 8.4. The configuration does not change: where a type's records live is a
*placement* in the tenant's database. Code: `packages/db/src/generated/{plan,render,apply,replay}.ts`.

### Plans and names

A tenant writes only a plan, never SQL or a name: `{ v: 1, typeId, columns: [{ fieldId, kind, text,
indexed }] }`, a strict zod schema with at most 400 columns, distinct lower-case uuids, the kinds of
`records.md` 2.1, and `text: true` only on a `text` column. `generatedTableName(tenantId, typeId)` is
`rt_m_` and the first 40 hex digits of `sha256('<tenant id>:<type id>')`; `fieldColumn(fieldId)` is
`f_` and the 32 hex digits of the id; `planHash` goes into the table comment.

### The renderer and its refusals

`renderCreate`, `renderColumns`, `renderIndex` and `renderParity` are pure and are the only path from
data to DDL. Names come from ids, types and defaults from fixed maps, every other word is a fixed
word of a template. The base columns are those of the json records table (`tenant.records_v2`, else
`tenant.records`) without `data` and `data_long`; a `create` adds the field columns, `extra`, the
primary key `(tenant_id, id)`, the checks, `tenant_fn.protect`, the comment and the indexes. A plan,
an id or a base column outside the patterns throws `GeneratedPlanError` before any text exists.
`checkRenderedSql` then accepts only the whole of one template: one generated table, a `create`
never without its `protect`, a concurrent index alone behind `-- erp:no-transaction`. A test writes
sample output as files and runs the migration check on them.

### The phase in `pnpm db:migrate`

`applyGeneratedMigrations` runs after the files (`--generated` runs it alone, `--no-generated`
leaves it out), as the migrator with direct URLs.

- **Tenant set per placement.** It reads the platform rows with `ddl_pending`, groups them by the
  database of the tenant (`platform.tenants.database_id` over the migrator's tenant URLs) and handles
  each in a transaction with `app.tenant_id` set before anything of the tenant is read, so row
  security binds the migrator too. The table name is derived from that tenant.
- **Lock.** Per database the advisory lock of the file runner, `erp:migrate:<schema>`, taken by
  retrying `pg_try_advisory_lock` without an end (a waiting statement would deadlock with a
  concurrent index build). Every transaction and lone statement checks that the backend that took
  the lock still runs it; otherwise the run ends (`CONNECTION_LOCK_LOST`).
- **Kinds.** `create` for a `planned` placement, `columns` for column rows `requested` on a table
  that exists, `index` one at a time outside a transaction. DDL, ledger row and states commit
  together. An index build that ends invalid is dropped; after three such builds the column row is
  `index_state = 'failed'` with `last_error = { code: 'index_failed', fieldId }`.
- **Restart points.** A stop leaves (a) the tenant committed and the platform row not: the row is
  written next run; (b) an index built and not recorded: recorded without a second build; (c) a
  table without its ledger row: recorded without DDL only if columns, constraints, indexes,
  comment, row security, policy, owner and grants match what the plan renders.
- **One tenant does not stop the others.** A failure is that item's (`failed`, `last_error` on the
  platform row, tried again next run). Statements have a lock timeout; a tenant whose lock used up
  the tries is left for the next run. An index build that gives up waiting leaves the other index
  builds of that database for the next run.
- **Exit rule.** `pnpm db:migrate` exits 0 when every file applied, whatever the items did, so no
  tenant blocks a release. `pnpm db:migrate --generated` exits 1 when an item failed. A lost
  connection or another error that is no tenant's ends both with an error.

### Parity, ledger and replay

After the items, every visited database gets system-column parity under the same lock: a generated
table gets, by a `parity` migration, each column the json records table has and it lacks. The tenant
and type come from the placement row, never from the table's name. A column added to the records
table may only use a type and default the renderer holds (check `record-tables`).

Each applied migration is a row of `meta.generated_migrations` (`name` = `g_<table>_<kind>_<n>`,
tenant, type, kind, SQL, sha256, time), created by `ensureMetaTables`, apart from
`meta.schema_migrations` because it differs per database. `replayGeneratedMigrations({ tenantId,
from, to })` runs on another database the entries of one tenant that it lacks, after verifying every
row and their order, under the lock of both sides.

### Tables and functions

- Platform (`3300_record_type_moves.sql`): `platform.record_type_moves` (one row per tenant and type,
  the staff-facing mirror, with `ddl_pending`) and `platform.record_type_move_settings` (one row).
  `erp_client` has no privilege on either; it reaches them through
  `platform_api.record_type_move_report` and `platform_api.record_type_moves_for`.
- Tenant (`3301_record_type_placements.sql`): `tenant.record_type_placements`,
  `tenant.record_type_columns`, `tenant.record_type_move_dirty`, each protected. Triggers enforce the
  transitions for every role: placements `flagged → planned → created → copying → ready →
  switching → moved`, with `failed`, `cancelled` and `reverting → reverted`; `planned → created`,
  `moved → reverting`, `reverting → reverted`, any change of `table_name` or `table_created_at`, a
  column row to `added` or `live` from `requested`, and an index to `ready` or `failed` are the
  migrator's alone. Every change bumps the placement's `rev`. The migrator may insert a row in any
  state (tenant restore and move).

### Tests and schedule

A test that makes a generated table uses the local target `moved`, never `test`
(`docs/HOWTO.md`, "Write a test that makes a generated table"). The workflow
`.github/workflows/generated-migrations.yml` runs the phase every hour and by hand, on `main` only,
in its own concurrency group with a 15 minute limit, and does nothing without the migrator secret.

## Website chat client (track TWEM)

`packages/inbox-widget-client` (`@erp/inbox-widget-client`) is the visitor's side of the routes of "The website chat" above. It shows no text (errors and states are codes) and no route serves it yet. How to use it: `docs/HOWTO.md`, "Use the widget client".

**Parts.**

| File | Holds |
| --- | --- |
| `src/ports.ts` | what the caller passes in: `StoragePort`, `FetchPort`, `ClockPort` |
| `src/wire.ts` | paths, limits and body types of the three calls |
| `src/input.ts` | what may be sent: text, start form, API address, widget key |
| `src/store.ts` | the token, and nothing else, in the given storage |
| `src/errors.ts`, `src/index.ts` | `WidgetClientError` and its codes; the public exports |
| `src/transport.ts` | the three calls, each answered as one value; 15 s timeout; no cookie, no redirect |
| `src/client.ts`, `src/messages.ts` | `createWidgetClient` and the one ordered message list |
| `src/browser.ts` | the script's entry: `createClient` with the page's storage, `fetch`, timers and clock; the only file that names a global |
| `src/testing/` | entry `@erp/inbox-widget-client/testing`: a browser's `fetch`, a fake server, the contract cases |

`pnpm build:widget` (`tools/build/widget.mjs`, esbuild) writes `dist/widget.js` (not committed), an IIFE that defines `window.VanyreWidget.createClient`, at most 15 KiB gzipped.

**State rules in short.** Status is `idle`, `starting`, `live`, `reconnecting`, `refused` or `stopped`; a message is `sending`, `sent` or `failed`. One session call and one list run at a time; sends go one by one. The list is asked every 3 s while the page is visible and every 30 s while hidden, with a growing pause after failures and a wait for `retry-after` after `429`. Two unreachable lists, a readable `401`, or a refused send lead to one session check, whose answer says whether the session lives (`resumed`) or a new one begins; a new session that has not worked yet is not replaced by another. The session is renewed every 12 hours.

**Where it differs from the plain reading of the requirement** (`docs/DECISIONS.md`, `TWEMS01: D..`):

- D1. A real `401` has no CORS headers, so on a customer's site it looks like being offline: after two failed polls the client asks `POST session` with its token, and `resumed` tells whether the session lives.
- D2. Only the service's `429` is readable; the limiter in memory and `TENANT_BUSY` are handled as failed calls with backoff.
- D3. A dead token at `POST session` starts a new session, so the stored token is always offered; its age is never judged by the visitor's clock.
- D4. Polling does not extend a session (24 hours), so the client renews every 12 hours.
- D5. A bad text or start form also answers `401`, so the client checks them first and rejects with a code.
- D6. The list repeats messages while an older one is on its way; repeats are dropped by id. With more than 100 behind a stuck message, newer ones do not show until it is settled.
- D7. There is no idempotency key: a message whose answer was lost is never sent again by itself. Only a readable `401` allows one more try.
- D8. Beyond the four named functions: `setVisible`, `retry`, `discard`; `onMessages` gives the whole ordered list and a status.
- D9. The storage key is `vanyre-widget:<origin of the API>:<widget key>`.
- D10. The page must stand on another origin than the API (a same-origin `GET` carries no `Origin`).
- D11. No files are sent by this client.

**The contract.** The cases `W01` to `W19` (`src/testing/contract-cases.ts`) run on the fake server in the package and on TINB2's real routes in `packages/server/test/inbox/widget/client-contract.test.ts`, which also compares the limits (`constants:`), what the client sends with what the server keeps (`shapes:`), and runs the client against the routes (`client-real:`). That file guards the contract: a change of the routes that the client would not follow turns it red.

## Set-up proposals of an import (track TIMPCB)

From what an old system had (its record types, fields, options and look) to the draft operations of the builder. Built by track TIMPCB (`autobuild/SPEC.md` Q40.507 to Q40.515, design `docs/design/part-40-settings.md`) for track TIMPC. The code is `packages/server/src/intake-setup/`: pure functions that read and write no database, load no file and apply nothing. It has no procedure, migration, feature key or screen, and nothing calls it yet. `index.ts` is the entry other folders use; the shapes are in `types.ts`.

### The path

1. `parseTemplateHints(data)` checks what a template says about its record types. It is handed the parsed content of `templates/crm/intake/setup.json`: per type key the stage field with its won and lost option ids, the tag field and the owner's field. It answers `{ ok: true, hints }` or `{ ok: false, issues }`. The matching uses the stage and tag hints; no function here reads `owner`.
2. `proposeSetup(wishes, live, hints, newId)` gives one item per wish (kind `type`, `field`, `options` or `look`) with the choice `create`, `map` or `leave`, an `objectId`, `optionIds` and notes. `live` is only what the person may see; no item or note tells of a hidden object.
3. The person changes choices. `reviseSetup(items, wishes, live, hints, newId, chosen)` then matches all other items again. Items whose keys are in `chosen` keep `choice`, `mapTo` and `order`; keys, ids and labels stay. A chosen `map` of a field that has become impossible (its field or its owner is gone) is replaced. A wish that is left out takes no part.
4. `setupOps(items, wishes, live, room?)` gives `{ batches, grants, features, problems }`. `live` is the whole published configuration, hidden objects included, so that new keys are free among all objects. It trusts the items' `objectId` and `optionIds`.

Equal input gives an equal result: ids come only from `newId`, which the caller hands in.

### Matching

Names are compared by `nameKey`, which ignores case and accents of Latin letters and keeps the letters of every script; `labelKey` compares options. A wished type uses an existing type whose name or plural name matches, then one with a matching key, then an earlier new type of that name: many wishes may use one type. Fields are matched one to one within one source (one owner as the wish names it). The person's choices and the shared stage and tag fields come first, then these passes: same label and type; same label and a wider type (email or phone into text, text or web address into long text); same key and type; same key and a wider type; for a pipeline wish only, the key `pipeline` or `x_pipeline`. A match by key means the wished label against the key of the existing object, and counts only when neither that label nor, for an `x_` key, a label of the object has a letter a key drops. What is left is created, or uses a field this set-up creates for another source. A computed or numbered field takes no values. A wished type `other` or `orgUnit`, a reference without a target and a choice without options become `text` (`became_text`), as does a choice of more than 200 options (`too_many_options`). A field holds at most 200 options; no option is removed.

### Stages, tags and pipelines

All stage wishes of one record type share one field: the template's stage field, else that of the first wish with options. Tags wishes share the tag field in the same way. Options are matched by label first. In the template's stage field a won stage whose label no option has goes to the won option and such a lost one to the lost option, unless a stage wish has the same label as open, or one wish has it both as won and as lost: then all of them meet in one new option. `shared_stage` marks stages that met by label, unless all that met are won or all are lost. Several pipelines become a choice field with the key `x_pipeline`; with fewer than two options it is left out. New options are placed last (`order: 'last'`).

### The operations

The order is: the new record types; one update per role; the new fields; the label field of each new type (an update of the type after its fields); one update per published field that gets options; the look. A call gives at most one update per object, in batches of at most 200 operations and 1,000,000 bytes. The keys of new types and fields are `x_` and the slug of the label, made unique against all of `live`. What is already published gives no operation, so after a cut the same call with the same items gives the rest, and a complete result gives nothing.

A role changes only when it has `customize`: it gets the allow-all rule for each new type it has no rule for. No other member of a role changes.

`grants`: `config.publish`; `config.edit.data` for types and fields; `customize` for a new type or a role update that is left; `config.edit.pages` for the look. `features`: `builder`, and `builder.theme` for the look. Both are empty when nothing is left.

`problems` names, per item, why it gave no operation: `unknown_item`, `unknown_type`, `parent_left`, `target_left`, `not_fitting`, `too_many_options`, `stale`, `id_taken`, `too_large`. `too_large` (more new entries than `room`, or one operation over the byte limit) gives no batch at all.

### Left to TIMPC and the builder

- TIMPC reads the wishes, the configuration and `setup.json`; nothing under `packages/server/src` loads from `templates/`. It stores the items and `chosen`.
- It calls `reviseSetup` after each saved choice; when a chosen item comes back with another `choice` or `mapTo`, its key leaves `chosen`. It sets `order: 'first'` (and puts the key into `chosen`) when the person can read no record of the type. Without the builder it saves `map` without `order`.
- It checks `grants` and `features` against the person, applies the batches and publishes. Publishing can still refuse a result, for example a formula that sums a type's records once that type gets a second reference.
- After a cut it calls `setupOps` with the same stored items, without `reviseSetup` in between unless the `create` items are in `chosen`. On `stale` or `target_left` it calls `reviseSetup` once; `stale` can stay when the field is hidden from the person, and then needs another choice.
- A person may map two wishes of one source to one field, and several stage or tags items can have one `mapTo`: the loading of rows must pick or join the values. A mapped stage item without options has no `optionIds`: match its values by label.
- It should limit the number of wishes: many choice fields of one name without room cost quadratic time. Confirming some items unchanged can, rarely, alter the proposal of another.
- The limit `config.objects` stays with the builder; a caller that knows the free number hands it in as `room`.

### Proof

`packages/server/test/intake-setup/type-ops.expected.json` ties `setupOps` to the builder's editor: `expected.test.ts` there and `packages/builder/test/schema-editor/intake-type-ops.test.ts` read it, and neither writes it. When one fails, a rule changed on one side: change `setupOps`, the editor's functions and the file so that both tests agree. KIMP40 (`generated.test.ts`, 200 seeded set-ups) requires no role change beyond the rule above, no doubled field and no operation on a second run.

## Files given to the assistant (track TAS9)

A user can hand a photo, a text or a table to the assistant, which may use it for one day. This track builds the
way from the upload to what a model gets (`FileForModel`). Nothing asks a model here, and nothing outside the track
calls the two functions yet.

**The way of a file.**

1. `files.uploadStart` and `files.uploadComplete` take the bytes, as for any attachment. The job `files.scan` scans
   them.
2. `assistantFiles.add` names the upload to the assistant and writes its row in `tenant.assistant_files`, state
   `waiting`. At most 20 files of a user at a time.
3. Once the scan has answered, the next `add`, `assistantFiles.get` or `fileForModel` reads the file, outside any
   transaction, and stores the result: `ready` with numbered lines and notices, or `unreadable` with a code. An
   infected or failed file is `unreadable` with `file_blocked`, and none of its bytes are read. The first reading
   stored stays.
4. `fileForModel(ctx, fileId)` gives the caller's own file to a model: a cut copy of a picture, or lines in a closed
   `<file>` block, at most 8,000 characters a call. It answers `file_not_ready` while the scan is not done.

**Who reaches a file.** Only its uploader, only while no record holds it, and only for 24 hours from the upload.
This condition is part of every statement, also of those that write. Everything else is `NOT_FOUND` with no reason.
The same answer goes to a support session, a preview, and a workspace that lacks `assistant.files` or
`files.attachments`. Without an object store the procedures answer `files_not_configured`.

**The table** (migration 4630) holds one row per file: kind, state, code, notices, the hash of the original, and the
lines as `[page, text]` (never the bytes of a picture). It is protected per tenant. A row lasts a day because an
upload that no record holds lasts only that long (`files.sweep`), and because the hash shows within that day that the
same paper came again (track TAS2 will use this). After the day nobody reaches the row, but it is deleted only by the
next daily run of the job, so it can lie in the table for up to about two days.

**Procedures, job, key.** `assistantFiles.add`, `.get` and `.remove` all have effect `change`, since `get` may store a
reading. A read-only workspace gets none of them. `remove` deletes the row; the upload goes with `files.sweep`. The job
`assistant.files.sweep` runs daily per tenant. It deletes expired rows, and it empties the lines of a younger row whose
file a record holds or whose bytes are gone. Its feature is `core`, so it also runs after the key is switched off.
The feature key is `assistant.files`, off unless granted. It works only with `files.attachments`.

**A file a record holds.** `attachmentForModel(ctx, {typeId, recordId, fieldId, fileId})` uses the same gate as
`files.download` (`fileForDownload`), with the caller's own rights. No byte is read before that check gives the file.
It writes no row and keeps no copy.

**Reading.** One registry of readers by content type, with a limit of 8 seconds. Every reader's lines pass one place:
control characters, direction marks and invisible tag characters are removed (zero-width characters stay, since
scripts and emoji need them), a line over 2,000 characters is divided, and a file is cut at 200,000 characters or
50,000 lines, each with a notice. Of a text or CSV file only the first megabyte is read. CSV rows become one line each.
A failure is a code, never an error that carries text of the file.

**Pictures** are never decoded on the server. One walk over the parts of a JPEG or PNG copies only what is needed to
show it: place, device and thumbnail are left out. A picture over 2,576 pixels a side, one whose cut copy is over
3,750,000 bytes, or one that must be turned, is refused. GIF and WebP are refused. The cut copy is made anew at each
call.

**The browser side** is `loadAssistantFiles()` of `@erp/runtime`, loaded only when used. `prepareFile` draws a picture
again, upright, at most 2,048 long, as JPEG, and writes a text that is not UTF-8 again as UTF-8. `sendFile` then
uploads it and calls `assistantFiles.add`. There is no screen yet.

## API keys and the public API (track T09A)

A customer's software calls a workspace with a key at `POST /api/v1/<group>/<name>`. The caller's view is
`docs/API.md`; the frozen clause is `docs/contracts/tenancy.md` §6.8; the design is `docs/design/part-09.md`.

**The stage** (`packages/server/src/api-keys/stage.ts`, mounted by `app.ts` after the host, front-door and
usage stages). Each step ends the request when it refuses:

1. a tenant's own host (not the app host, not the staff workspace's address), else `404`;
2. a `Bearer` credential whose kind names this tenant (`tenantOf`, reads nothing), else `401`;
3. the front door's refusal, `429 TENANT_BUSY`;
4. the tenant state from the 30 s cache: `active` with `api.keys`, else `404`;
5. the kind verifies the credential (one read inside this tenant), else `401`;
6. the tenant state **read now** (`runtime.fresh`): as step 4, and used from here on; the request is charged to
   the tenant, else `429 RATE_LIMITED`; the workspace's network allow-list, else `403 NETWORK_NOT_ALLOWED`; then
   it is charged to the credential, else `429 RATE_LIMITED`;
7. a public procedure called by `POST` with the path exactly as sent, else `404`; the payment stage, `402`;
   the procedure's feature, `404`; the quota `api.calls_month`, `402`; an admitted call counts in the
   credential's metric;
8. `withKeyAccess`: the access of the credential's role, else `403`; the procedure's own quota, `402`;
9. the oRPC OpenAPI handler over `publicContract` (only the marked procedures) with that access.

Without a valid credential the answer is `401` before anything else is told: no path, no payment state and no
record of the workspace, and no uncached read on the platform database. Every refused credential gets the same
`401` with `WWW-Authenticate: Bearer`. A workspace that is not active or lacks `api.keys` answers `404` at step
4, before the secret is verified. **Fresh state:** after step 5 the tenant state is read without the cache, so a
lock, a feature switched off or a closed workspace acts on the next request of a key (a feature switched on may
take the 30 s of the cache); the key's row, the role and the configuration version are read on every request.
**Networks:** an accepted credential, of whatever kind, is held to the allow-list of track T12F by the same
`networkRefuses`, feature key, cached reader and client address as a member's session (tenancy.md §6.8), and in the
same order as in `middleware/rpc.ts`: after the tenant's rate, before the caller's own rate, the role, the path, the
payment stage, the feature and the quota. From outside even the `404` of a workspace closed since its kept state
was read (step 6) gives way to it. A refused credential stays the one `401`, and no list is read for it. The refused
call counts in the hour of its key, so a leaked key used from outside is seen in `apiKeys.usage`; it counts in no
metric or quota, and not in the key's rate. A failed read of the list ends the request with an error. A workspace
without `signin.network` pays no statement.
**A moving workspace or a lost database** answers as on `/api/rpc` (sections 4 and 11), in the plain shape:
`503 TENANT_MOVING` when the tenant's database refuses the request (a write while it is `read_only`; everything
while it is `moved`, `incoming` or `restored`), `503 SERVICE_UNAVAILABLE` when a connection fails, whichever read
finds it: the key, the list, the workspace's state, the role. It is never the `401` of a bad key, and no key is let
through on an older state. Where the read of the key itself fails, a good and a bad key of the workspace get the
same answer; a text that names no key of it stays `401`. The mapping is `middleware/procedure-errors.ts` around the
handler, the stage's own `catch` and `onError` before it.
**Plain errors:** `plainAnswerStage` wraps all of `/api/v1/*` and removes the `{ json, meta }` envelope of
`/api/rpc` from every error, those of the shared stages and of `onError` included; answers carry
`Cache-Control: private, no-store` unless they say otherwise. A handler gets the request's headers without the
cookie, `authorization` and any header that repeats the credential, and an error of a credential kind that holds
the credential is replaced before it reaches the reporter. The route limiter of main bounds `/api/v1/*` at
6,000 calls a minute per address and hostname (`OPEN_ROUTE_LIMITS`).

**The registry** (`api-keys/credentials.ts`). A kind of bearer credential is `{ prefix, tenantOf(text),
verify(text, tenantId, now) }`, defined once with `defineApiCredentialKind` (frozen; prefixes may not equal or
start one another). `verify` answers an `ApiPrincipal` (`kind`, `id`, `name`, `roleId`, `expiresAt`, `rate`,
`meter`, `requestIdPrefix`) or null. A new kind gets the whole stage without a change to it: the order above,
the rate, the role's access, the metering named by `meter` and `requestIdPrefix` in the audit log. What it does
not get is listed in `docs/HOWTO.md`, "Add a credential kind". The one kind built is the API key
(`api-keys/kind.ts`, prefix `erpk1_`; the text of a key is `api-keys/format.ts`, its rows `api-keys/store.ts`;
the secret is compared as SHA-256 in constant time, also when there is no row).

**The role's access.** `roleAccess` (`packages/server/src/role-access.ts`, moved out of the workflow engine,
which calls it too) reads the **published** configuration and builds the schema, the service policy
(`buildServicePolicy([role])`: no condition on `user.id` allows anything), the record store and an actor without
a user. `withKeyAccess` (`api-keys/access.ts`) puts it on the request context and clears every access of a
person: no user, session, resolved configuration, attributes or grant; the request id is
`apikey:<key id>:<uuid>`. `accessContext` (`middleware/context.ts`) is how a public procedure reads its context
(tenant, database, schema, policy, store); every other handler keeps `tenantContext`, which throws for a key.
`publicApi.schema` answers `serviceRecordTypes` (`api-keys/schema.ts`), which shares `resolveRecordTypes` with the
resolved configuration of members.

**The two tables.** `tenant.api_keys` (migration `0900`, protected, `keep` in a tenant restore): name, role,
SHA-256 of the secret, last four characters, status, end, `audited_until`, version. `platform.api_key_hours`
(migration `0901`): per key and UTC hour calls, errors and at most five addresses (from `clientIp`), reached by
`erp_client` only through `api_key_usage_add`, `api_key_usage_of` and `api_key_usage_prune`, and `keep` in
`RESTORE_OUTSIDE`. When a tenant moves to another database, `tenant.api_keys` goes with it like every tenant table
(design part 30, 5.4; a row left behind would be a key that no longer works), and `hosting.enter` refuses the old
database before any row is read, so no key is ever looked up where its row is gone. `platform.api_key_hours` stays:
it is in the platform's database, keyed by tenant and key id, and the calls of the move (refused writes included)
count on. The standby copies both tables (`tools/standby/tables.mjs` skips neither). Migration `0902` adds `tenant.command_log.actor_principal`, so a `commandId` belongs to the key
that sent it (records.md §6.14).

**Metering and modes** (`api-keys/usage.ts`). The rate buckets are `rate.tenant` and `rate.key` (300 a minute by
default), the quota `api.calls_month` (100,000 a month, metric `api_key_calls`), the number of keys
`api.keys_max` (10). Limits follow the modes of "Tenant limits (track T06C)": they refuse only when the tenant's
`limits.enforce` or `LIMITS_ENFORCE=1` says so, else they count. Every request of an accepted key that passed the
rate, one refused for its network included, counts in its hour before the answer leaves (errors from status 500 on); one write of a key is in flight at a
time and what ends meanwhile is summed into the next.

**The job** `api_keys.audit` (`jobs/api-keys-audit.ts`, queue `bulk`, feature `api.keys`, hourly): one audit row
`api_key.usage` (hour, calls, errors, addresses) per key and finished UTC hour with calls, written with
`commitChange` and tracked in `audited_until`, so no hour is written twice; then platform rows older than 100 days
are deleted. While the tenant moves the run ends with an error and is tried again: nothing is written,
`audited_until` stays and nothing is pruned, so each hour is written once after the move. The numbers of the row
count calls of the key that is its object, never records, so there is no record type for it to name (the rule of
`auditDetailsFor`, track T12G), and `audit.list` shows it whole to the holder of `manageMembers`, who reads the same
in `apiKeys.usage`. The rows of what a key writes name their type and are masked like a member's.

**Managing keys**: `apiKeys.*` and `publicApi.*` are in section 10.

**Files** (`packages/server/src`): `api-keys/` (`stage.ts`, `credentials.ts`, `kind.ts`, `format.ts`,
`store.ts`, `access.ts`, `usage.ts`, `schema.ts`), `role-access.ts`, `procedures/api-keys.ts`,
`procedures/public-api.ts`, `jobs/api-keys-audit.ts`; contracts `api-contract/src/contract/{api-keys,public-api}.ts`;
tests `server/test/api-keys/` and `server/test/procedures/{api-keys,public-api}.test.ts`.

## Sites: format, check and renderer (track TWS7)

`@erp/site` (`packages/site`) is a website of a tenant as data, the check that says whether it may go online, and the code that
turns it into HTML pages. Outside its browser places it is pure: no database, network, clock, randomness, `process` or `node:`
module (held by `test/imports.test.ts`). No app, procedure, table or feature key uses it yet. `src/index.ts` exports by name;
the three example sites are at `@erp/site/examples` (`EXAMPLE_SITES`, `showcaseSite`).

**The document** (`src/doc.ts`): `SiteDoc` is `format: 1`, `name`, `languages` (the first is the default), `design` (`SiteDesign`:
`colors` in the eleven `SITE_COLOR_ROLES` as `#rrggbb`, `radius`, `font`, `density`, `header`), `legal` (`SiteLegal`), `nav`,
`footer` and `pages` (`SitePage`: `key`, `path`, `title`, `description`, `noindex`, `sections`; `SiteSection`: `id`, `part`,
`variant`, `content`, `facts`). A `Text` maps language to text. It holds no HTML, CSS, script or address of a script. The schema
(`siteDocSchema`) is strict: unknown members are refused. `SITE_LIMITS`: 400,000 bytes, 40 pages, 30 sections a page, 5
languages, 12 entries in `nav` and in `footer`, 50 facts a section, and the lengths of each string. `isCleanText` refuses control
characters, lone surrogates, direction overrides and more than eight combining marks on a letter.

**Parts** (`src/part.ts`, `src/parts/`): a `PartDef` is code of ours that a document can only name: `key`, `feature`,
`entitlement`, `variants`, `schema`, `data`, `script`, `css?`, `texts`, `render`; `definePart` fills `texts` from the schema.
`PARTS` holds twelve: `area`, `contact`, `cta`, `faq`, `gallery`, `hero`, `hours`, `legal`, `quotes`, `services`, `team`, `text`.
A content is made only of the fields of `src/fields.ts` (`textField`, `markdownField`, `plainField`, `addressField`,
`actionField`, `imageField`, `emailField`, `phoneField`, `timeField`, `keyField`), so that `fieldsOf` finds every text, address
and picture. How to add one: `docs/HOWTO.md`, "Add a part to the sites".

**The check** (`checkSite(doc, { features, entitlements, imageIds })`): never throws. It gives `{ ok: true, doc, notes }` or
`{ ok: false, problems }`, at most 200 `SiteProblem` (`path`, `code`) in the order of the document. The accepted `doc` is a frozen
plain copy: show, store and hash that one. The codes are `SITE_PROBLEM_CODES`: `not_json`, `too_large`, `bad_version`,
`unknown_member`, `missing`, `too_many`, `bad_text`, `bad_color`, `bad_language`, `bad_value`, `unknown_part`,
`unknown_variant`, `feature_missing`, `entitlement_missing`, `duplicate_key`, `duplicate_id`, `path_duplicate`, `path_invalid`,
`path_reserved`, `page_unknown`, `address_unsafe`, `image_unknown`, `image_alt_missing`, `contrast_low`, `legal_missing`,
`legal_page_missing`, `privacy_missing`, `text_too_long`, `language_missing`, `language_unknown`. Three stand apart:
`legal_missing`, `legal_page_missing` and `privacy_missing` say that the site is unfinished, not broken or unsafe (a tenant may
see it, but it may not go online); with any other code nobody is shown the document. `notes` refuse nothing
(`translation_missing`, `front_page_missing`, `page_not_linked`, `quotes_without_fact`). An address is judged by `readAddress`
alone: `https:`, `mailto:`, `tel:` or a page key. A path matches `^/[a-z0-9/-]{0,120}$`, without `//` and without a `/` at the
end. Reserved: what begins with `/_s`, and a first segment that is `api` or a language of the site.

**The renderer** does not trust the check: what of a document cannot be shown is left out (`src/render/clean.ts`), a bad colour
becomes the default of its role, a set that cannot be read becomes the default colours, and nothing in a document makes it
throw. Only a page or a language the site does not name is a `RangeError`, the caller's mistake. `renderPage({ doc, pageKey,
language, data, base })` gives a whole HTML document by `renderToStaticMarkup`, without React in the browser; the same input
gives the same bytes. The frame has skip link, header, menu that works without script, language links, one `h1` and a footer
that always links the legal details and the privacy text and then holds `base.footerSlot`. A preview has `noindex` and no
canonical or `hreflang` address.

`SiteBase`, made by the server and never taken from the document:

| Member | What it is |
| --- | --- |
| `style` | address of the style sheet |
| `script` | address of the browser script, written only when the page has something for it |
| `chatScript` | address of the second script, for the chat, or null; the frame writes no tag for it |
| `version` | id of the version shown (`data-version` on `<body>`), or null |
| `image(id, width)` | address of a picture; any width from 1 to 1,920 is answered with the nearest file (`pictureWidths`, `SITE_IMAGE_WIDTHS`) |
| `page(key, language)` | full `https://` address of a page; the default language without a prefix, the others `/<language>/…` |
| `own(path)` | an address of ours under `/_s/`, for forms and scripts; `path` matches `^[a-z][a-z0-9/-]{0,60}$` |
| `preview` | a preview and not the public site |
| `footerSlot` | what the server adds to the footer |

`SiteData` is section id, then loader key (a name of `PartDef.data`), then the value. The values are foreign and a part reads them
with a schema. The one loader key so far is `profile.current` (`hours`, `contact`): newer hours, phone, e-mail and address of the
tenant, which take the place of values the document shows.

**Style, structured data.** `siteCss(design)` is the style sheet of a site (base, then the `css` of every part), with variables
for colours, radius, distances and font; `SITE_FONTS` names the font files it asks for under `fonts/`. A part uses colours only
in the pairs of `SITE_COLOR_PAIRS`; `contrast` and `weakPairs` judge them. `designFrom({ main, accent, dark })` makes the full
set of eleven from one or two colours of a business, or from none (`null`), and every set it gives passes the check. Each public
page has one `application/ld+json` block (`src/structured.ts`: the business, `BreadcrumbList`, `FAQPage`, hours; never a
rating), none in a preview or on a `noindex` page, written by `jsonForScript`, which escapes `<`, `>`, `&`, U+2028 and U+2029.

**Changes.** `diffSites(a, b)` gives a list of `SiteChange`, `applySiteChanges(doc, changes)` applies one (`replaceText`,
`replaceContent`, `setVariant`, `addSection`, `removeSection`, `moveSection`, `addPage`, `removePage`, `setDesign`, `setPage`,
`setSite`). `siteChangeSchema` is the schema of one change, for types only (a list from outside is `z.array(siteChangeSchema)`);
`applySiteChanges` holds each change against it and throws a `SiteChangeError` with the `index` and `code` of the one that
failed. `replaceText` adds no language. What a list does not name stays the same. The result is not judged: run `checkSite` on
it. Give `diffSites` only documents that `checkSite` accepted: on others it can take very long (39 s for 120,000 entries that
are no sections) and leaves out what cannot be applied. `canonicalSite(doc)` is the one text of a document, from which the
server takes the hash of a tenant's yes: **its form must never change**.

**The script.** `src/client/index.ts` starts the modules the page names in `data-module`, from `MODULES` (today `menu`); every
page works without it. `pnpm build:site-script` builds `packages/site/dist/site.js` (461 bytes gzip, limit 15,000) and, once
`src/parts/chat/browser.ts` exists, `chat.js` (limit 25,000), with sizes and hashes in `dist/scripts.json`. The check
`site-script` holds the limits, the imports (files of the browser places, or what `client-packages.json` names; a value the
server needs too is written on both sides and compared by a test) and that no source turns text into markup or code; pages are
served under `script-src 'self'; style-src 'self'`, and no page has a `style` attribute.

**Instruments of the tests** (`packages/site/test`): `hostileSite` and `brokenSite` (`support/hostile.ts`) make documents as an
attacker would; `intrusions` (`support/read-page.ts`) reads a page for anything of them that became more than text, with a
`base` that `remembering` made to keep the addresses it gave out; `parts/conformance.test.ts` holds every part of `PARTS`, with
`SAMPLES` and `DATA_SAMPLES` of `src/examples/samples.ts`; `show` (`support/part-page.ts`) renders one part; `attack.test.ts`
holds the cases of the review as an attacker.

### What the tracks beside and after this one must know

1. `SiteBase` also has `version`, `own(path)` and `chatScript`; `PartRenderInput` also has `site`, `sectionId`, `page`, `heading`
   and `firstPicture`; `PartDef` may have `css`; `TextSlot` may have `markdown`; `definePart` fills `texts`; two more changes,
   `setPage` and `setSite`. These are additions: nothing in the contracts of the spec was taken away.
2. `<body>` carries `data-page` and `data-version`: tickets (TWS18) and visits (TWS3) read them there. `data-page` is left out for a
   page whose key is none, `data-version` when `base.version` is null.
3. TWS1 passes `pictureWidths(real width)` to `safePicture` of TWS18 (not on this branch): those of 480, 960, 1,440 and 1,920
   below the real width, then the real width itself, at most 1,920 (700 gives 480 and 700). It answers any width from 1 to 1,920
   with the nearest file there is.
4. Addresses: the default language has no prefix, the others `/<language>/…` (the language in lower case). Paths whose first
   segment is `api` or a language of the site are refused (`path_reserved`), and so is every path that begins with `/_s`.
5. The files of `SITE_FONTS` are served beside the style sheet, under `fonts/`.
6. `T('site')` is already allowed for `packages/server`; no browser app may import the package.
7. A file `tools/kpi/sites/kws<n>.mjs` exports `kpi = { id, target }` and `measure({ argv, root })`, which gives
   `{ value, pass, detail, reading }`.
8. The browser places are `src/client/**`, `src/parts/<key>/client.ts`, `src/parts/chat/browser.ts` and
   `src/parts/chat/browser/**`; a package is imported there only where `client-packages.json` names it (`altcha-lib` only in
   `src/client/ticket.ts`, `@erp/inbox-widget-client` under `src/parts/chat/browser`); `fetch` only there; `MODULES` of
   `src/client/modules.ts` gets one line a module.
9. The footer always links the pages with the legal details and the privacy text, where the site shows them; the three codes
   about them (`legal_missing`, `legal_page_missing`, `privacy_missing`) stand apart from all others.

## Screens made of blocks (track TAS10)

A screen is what the assistant may answer with: a title and one tree of blocks that only show, as data. `ScreenDoc` (`packages/api-contract/src/schemas/screen.ts`, browser-safe subpath `@erp/api-contract/screen`) is `{ format: 1, title, root }`; a node has only `id`, `type`, `v`, `settings`, `children` and `slots`. `SCREEN_LIMITS`: 12 blocks, depth 4 (the root is 1), 32,768 bytes of JSON, a title of 120 characters. `screenSchema` (stored) and `screenDraftSchema` (as a model writes it: `format`, `id` and `v` may be missing) judge shape and limits only, and their issues carry no value and no member name of the document. The block types are `SCREEN_BLOCKS` (`docs/BLOCKS.md`, "What a screen may hold"). Nothing of a screen is stored by this track.

**The functions** (`packages/server/src/assistant/screens.ts` and `screen-tools.ts`).

| Function | Signature | Called by |
| --- | --- | --- |
| `checkScreen` | `(ctx, input): { screen } \| { issues }`, pure: it reads the person's resolved configuration, policy and features, never the database | `show_screen`; `trimScreen` uses `checkScreenWith` |
| `trimScreen` | `(ctx, screen, { dropText? }): Promise<{ screen \| null, removed }>` | `screens.check`; TAS5 for sharing |
| `probeScreen` | `(ctx, screen): Promise<{ issues }>` | `show_screen` |
| `screenTools` | `get_blocks` and `show_screen`, each `{ description, inputSchema, execute(input, { ctx, run }) }` | nobody yet: TAS4 registers them |

- `trimScreen` is a promise because it always asks the viewer's own record store (`getMany`) whether the records a screen names are readable.
- `dropText: true` is for a live link that anyone who has it opens: the title, captions, labels and `text` blocks with words in them go, and so does a block (of a calendar the source) whose filter holds a typed value (a text, a number, an amount, the id of a user); dates, times, yes or no, options of a choice field the viewer sees and records the viewer reads stay in filters.
- `probeScreen` tries the queries of an accepted screen, small, on the person's store: at most 12 calls, 4 at a time, 3 seconds in all. It answers `not_available`, `query_refused` or `too_slow`; other errors are thrown on.
- `show_screen` runs `checkScreen`, then `probeScreen`, and hands the issues back. One answer of the model (one `newScreenRun()`) has two tries, clean or not; the last clean screen stays in `run.screen`.

**What a person may not see.** `SCREEN_REFS` (`assistant/screen-refs.ts`) says of every setting of every block of a screen what it refers to (record type, field and its use, filter, record, text, made id, refused, plain). `checkScreen`, `trimScreen` and the removal of free text decide from it, and the test `screen references` (`packages/server/test/assistant/screens.test.ts`) compares it with the block catalogue (`ai/block-catalogue.json`) in both directions, so an unclassified setting fails. A record type, field, view or record that is hidden and one that never existed are both `not_available`, on the same path and in the same number. A field counts as visible only when the configuration shows it and the policy does not hide it.

**What goes in a cut, and `removed`.**

- A hidden column alone goes (a list column, a card field, a field of a detail section, a calendar entry's end, title or colour field) and counts one. A section left without fields goes and counts one in all.
- Anything else that is hidden or unreadable (the type, a sort key, a group, a measure, a filter, a record) takes the block, which counts one. A calendar loses the one source at fault, not the block, until the last source goes.
- A block the person is not offered, of another version than the catalogue's or otherwise refused by the check goes. A `figure` or `text` block that goes hands its children to an empty `text` container, so they are judged on their own. A tab whose blocks all went goes; a tabs block without tabs goes.
- With nothing left the answer is `screen: null`. `removed` says how much went, never whether it was hidden, deleted or unknown.

**Made ids.** The server makes them: `newId()` for each node, `tab1`, `tab2`, ... for tabs (their slots renamed) and the tabs variable from the node's id. What `checkScreen` or `trimScreen` gives back therefore has new ids every time.

**The procedure and the feature.** `screens.check` (`procedures/screens.ts`; `effect: 'read'`, feature `assistant.screens`, off unless granted) takes `{ screen }` and answers what `trimScreen` answers for the caller, without `dropText`. It stores nothing.

**Drawing.** `AnswerScreen` (`packages/runtime/src/render/AnswerScreen.tsx`, exported lazy from `@erp/runtime`, so it needs a `Suspense`) draws a `ScreenDoc` as a page does, with the viewer's rights. It only shows: the record types it sees allow no create, update or delete; the page's action runner does nothing; the block runtime keeps the reads it names one by one; only the block types of `SCREEN_BLOCKS` are registered; a node is drawn without events, conditions or roles; `ShowOnlyContext` makes links in texts plain words and keeps tabs out of the address. It judges nothing: the caller asks `screens.check` first and draws its answer. Because the lazy chunk shares code with the runtime, the client's build keeps the runtime's index and its static imports in one chunk (`codeSplitting` in `apps/client/vite.config.ts`, TAS10S09a); otherwise the runtime is cut in two files that compress worse.

**Tests.** `packages/api-contract/test/screen.test.ts`; `packages/server/test/assistant/screens.test.ts` (with 5,000 generated screens from `screens-gen.ts`), `screens-procedure.test.ts`, `screens-hostile.test.ts`, `screens-review.test.ts`; `packages/blocks/test/screen-settings.test.ts`; `packages/runtime/test/render/answer-screen.test.tsx`. `screens.test.ts` prints two KPI lines, `TAS10 KPI hidden:` (screens, roles, leaks, differences, hidden sorts, free texts) and `TAS10 KPI time:` (check and probe p95); the time is judged with `SCREENS_KPI=1`.

**For later tracks.** TAS4 registers `screenTools` with the AI SDK's `tool()` and passes the asking person's context and a `newScreenRun()`. TAS5 shares a screen through `trimScreen`, with `dropText` for a live link. TAS11 keeps screens; it asks `screens.check` when one is read, and has to refuse or remove a zero character before storing one (`jsonb` takes none). TAS7 places `AnswerScreen` in the app.

## Company sign-on and directory provisioning (track T12E)

Design: `docs/design/part-12.md` 2.16 to 2.22; library facts: `docs/research/company-sign-on.md`;
threat model: `docs/THREAT_MODEL.md`, "Company sign-on and directory provisioning (track T12E)".
Everything below is the code as built. No screen exists (`autobuild/UI_DEFERRED.md`, rows T12E).

**Data.**

- Tenant migration `1210_signin_company.sql`: `tenant.sso_domains`, `sso_connections`,
  `sso_identities`, `sso_link_codes`, `sso_replay`, `scim_tokens`, `directory_users`,
  `directory_groups`, `directory_group_members` and `directory_group_map`, and on
  `tenant.signin_policy` the columns `sso_required` and `break_glass_user_id`. Every table starts
  its key with `tenant_id` and is protected.
- Platform migration `1206_signin_company.sql` (design 3.1 still says 1204, which T12G holds): the
  definer functions `signin_sessions_end_method` and `signin_sessions_sso_required`, and
  `signin_sessions_apply_policy` and `signin_sessions_end_weak` replaced so that `sso` counts as a
  second factor (the `sso` rule of `apply_policy` and `end_weak`). `tenancy.md` §1.3 names them.
- The OpenID Connect client secret is stored as a box of the connectors' secret box
  (`connectors/secret-box.ts`, named by `sso/secrets.ts`), sealed with `TENANT_SECRETS_KEYS` for the
  tenant and the connection. No second sealing code. SAML certificates are public; no private key is
  stored.

**Protocols and routes.**

- `SsoProtocol` (`sso/protocol.ts`): `start(connection, ctx)` gives the provider's address and what
  the browser must keep, `finish(connection, input, state, ctx)` gives verified claims. `sso/oidc.ts`
  is the code flow with PKCE, `state` and `nonce` on `openid-client`; `sso/saml.ts` is on
  `@node-saml/node-saml`, with our own `Recipient` check (library fact S7). Who the person is, their
  membership and their session are the same for both.
- Every outgoing call of OpenID Connect goes through `ssoFetch` (`sso/fetch.ts`), bound to the
  egress gate: https, port 443, public addresses, no redirect, 10 seconds, the issuer's host and the
  hosts its discovery document names. SAML makes no outgoing call.
- Routes on a workspace's own host while the tenant holds `signin.sso`, else 404
  (`routes/sso.ts`): `GET /api/sso/start`, `GET /api/sso/oidc/callback/<connection id>`,
  `POST /api/sso/saml/acs`, `GET /api/sso/saml/metadata/<id>` and `POST /api/sso/confirm`.
  `/api/sso/*` is limited to 60 requests a minute per address and hostname.
- The directory feed is `/api/scim/v2/*` (`routes/scim.ts`, `signin.scim`), not the design's
  `/scim/v2`: every stage of the app (request context, host, body limit) is under `/api`. It serves
  `Users`, `Groups`, `ServiceProviderConfig`, `ResourceTypes` and `Schemas`.
- `POST /api/sso/saml/acs` is exempt from the own-host origin stage (that exact method and path,
  `ORIGIN_EXEMPT_ROUTES`): the identity provider's page posts from its own origin. In its place stand
  the signed state cookie, the relay state and an assertion that names our request.
- State cookies, signed, ten minutes, host-only: `erp.sso_state` (OpenID Connect, `SameSite=Lax`, as
  the provider's redirect is a top-level `GET`) and `erp.sso_saml`, which is `SameSite=None` because
  the provider's page posts to us and a `Lax` cookie would stay behind (a plain-http local stack
  names no `SameSite`, as `None` needs `Secure`).

**The redirect address per connection.** With one shared address, a member who manages members could
add a connection of their own, send a person through it on to the honest provider and receive that
provider's code at their own token endpoint: the mix-up attack, RFC 9700 section 4.4. So the address
names the connection. An answer that comes to another connection's address than the browser's cookie
names is refused (`sso_state_invalid`) before the connection is read or any provider is asked; the
address without an id answers 404. The provider's `iss` is not relied on. SAML keeps one address: its
answer goes to the workspace only, never to a provider. Design 2.18 still names the one address.

**Identity rules and the link code** (`sso/identity.ts`).

- The address must be of a verified domain of the tenant. A known identity is found by connection and
  subject, never by address.
- A new subject whose address belongs to an existing person is linked only after a six-digit code
  mailed to that address (`resolveIdentity` answers `confirm`, `confirmLink` takes it): ten minutes,
  five tries, five codes an hour per address, stored as a hash. Whom the tenant's directory names by
  the address goes before whose account has it, removed people included (`directoryPerson`), and the
  code goes to the address of that person's own account, so a person renamed in the directory before
  their first sign-on lands in their own account. The exception: an inactive or deleted directory row
  does not go before a member of the workspace whose own account has the address.
- An address neither has makes a person (`findOrCreatePerson`). Nothing changes an existing person:
  not their name, address or credentials.

**Membership and roles.**

- `ensureMembership` (`sso/membership.ts`): a member goes on. Anyone else is added on their first
  sign-on (JIT) only while the connection has `jit`, a seat is free and no directory token is active
  (`scimTokensActive`), with the connection's default roles; somebody the directory took out is
  refused unless an administrator invited them since.
- The SCIM server (`scim/`): a bearer token of the tenant (at most two not revoked, stored as
  SHA-256), 600 requests a minute per tenant counted after the token, 60 refusals a minute per
  address and host, 1 MB a body, pages of at most 100. Deprovisioning bound: when a deactivation or
  deletion is answered, the membership, sessions, open invitations, roles, units and groups in that
  tenant are gone. The account and other tenants are not touched. A deleted row stays as a tombstone.
- The group map (`scim/mapping.ts`) gives a directory group a role, an org unit or a user group. For
  the kinds it names, the directory decides them for the members it manages and a change by hand is
  refused (`directory_managed` in `members.setRoles`, `org.membershipSet` and
  `org.groupMembersSet`). A kind the map no longer names leaves people what they have.
- `packages/server/src/auth/left-roles.ts` (roles of people who are no member): a role is written only
  to a member, decided under the lock of role assignments. A first single sign-on (and a join by the
  directory's map) writes the roles just before the membership, so that a failure in between leaves no
  member without them.

**Sessions and policy.**

- `createSsoSession` (`auth/handoff.ts`) makes a session with `methods = ['sso']` for the tenant and
  host of the request, and looks at the connection again once the row exists. Such a session is never
  handed over and cannot change the authenticator.
- `sso` is in `SIGNIN_FIRST_FACTORS`, not in `SIGNIN_METHODS`: the deployment does not switch it. A
  tenant accepts it while it holds `signin.sso` and has an active connection, and it counts as the
  second factor too.
- The policy may require it (`sso_required`, counted only with `signin.policy` and an active
  connection): `mustUseSso` names the members of a verified domain other than the break-glass member
  (`breakGlassUserId`), and `satisfies(policy, methods, user?)` refuses their sessions without `sso`.
  The policy reads the tenant's features with `tenantFeaturesOf`.

**The network allow-list.** `networkRefuses` is asked by the OpenID Connect callback, the SAML ACS and
the confirmation right after the tenant and feature check, before anything of the request is read:
`403 NETWORK_NOT_ALLOWED`, no audit row, nothing used up and the state cookie stays, so the same
request works from inside. It is not asked, each with its reason (`docs/DECISIONS.md`, "T12E second
merge of main (network allow-list)"), by:

- `GET /api/sso/start`: makes no session, as a request for a mailed code is not asked;
- the SAML metadata: no session and nothing of the workspace's data;
- `GET /api/signin/options`: main's own decision;
- all SCIM routes: no member's session, only the directory's bearer token, called from the vendor's
  cloud, which no office list holds.

**The 503 answers.** A lost database connection (`SERVICE_UNAVAILABLE`) and a tenant on the move
(`TENANT_MOVING`) are thrown on to the app and are never `/login?error=`; so are `TENANT_BUSY` (429)
and a wrong route (500). The SCIM server leaves the first two to the app too: 503 with `Retry-After`,
in the API's error shape, not SCIM's. The one exception is the confirmation after the mailed code is
used up: it answers 500 (`afterSpent`), because the same request cannot work again.

**The delegation rule** (`exceeds_own_rights` at `roleIds.<role id>`, `delegation.ts`): nobody hands
out this way what they do not cover.

- `signin.ssoSave`: the default roles of a connection saved with roles or active.
- `signin.directoryMapSet`: the roles the map gives or takes. The first role of a map takes every
  role anybody of the workspace holds.
- `signin.scimTokenCreate`: refused while the map gives, or anybody of the workspace holds, a role the
  caller does not cover, because the token's holder can give the first and take the second.

Not judged: the org units and user groups of the map (finding T12E-F4, with T12D-F4), and what the
directory itself changes. A token is judged when it is made and not again (finding T12E-F3).

**Jobs and tools.**

- Feature keys `signin.sso` and `signin.scim`, both off.
- Outbox handlers (`cron.ts`): `on.sso.connection.disabled` ends the tenant's `sso` sessions;
  `on.sso.domain.verify` and `on.sso.connection.activated` apply `sso_required` to the sessions that
  exist.
- The schedule `sso.domains.recheck` (daily, per tenant) unverifies a domain whose TXT record has not
  been found for 7 days and mails the tenant's admins.
- `tools/idp-mock`: OpenID Connect issuers per connection, a SAML identity provider (`/saml/sso`) and
  `directory.mjs`, a SCIM client that replays a directory file.

## Outgoing webhooks (track T09E)

A workspace registers `https` addresses. The platform calls them when records change. Each
address (an *endpoint*) is bound to one role and receives only what that role may see. One event
sent to one endpoint, with its retries, is a *delivery*. There is no screen yet
(`autobuild/UI_DEFERRED.md`, row T09E). The code is in `packages/server/src/webhooks/`,
`src/jobs/webhooks-{fanout,deliver,cleanup}.ts` and `src/procedures/webhooks.ts`. How receivers
use it: `docs/API.md`, "Webhooks". Operation: `docs/RUNBOOK.md`. Risks: `docs/THREAT_MODEL.md`.

**Tables** (migrations `tenant/0930_webhooks.sql` and `tenant/0931_webhook_deliveries_due.sql`,
the second built concurrently). `tenant.webhook_endpoints` holds name, address and host, events,
record types (`type_ids`, null means all), role, the sealed secrets, status (`active`, `paused`,
`disabled`), reason of a pause, count of failures, `version` and `url_since` (when the address last
changed). `tenant.webhook_deliveries` holds one row per endpoint and event (unique), with status,
attempts, the next time, the job that may change it (`outbox_id`), the last answer's status, code,
duration and size, and `delivered_at`. Both start their key with `tenant_id`, are protected with
`tenant_fn.protect` and have restore kind `keep`: a tenant restore never rewinds them. No payload is
stored.

**Event registry** (`webhooks/events.ts`). `defineWebhookEvent` names a topic, its feature, a label,
the record it is about (`subject`) and the function that makes the payload. The platform defines
`record.created`, `record.updated`, `record.deleted` (feature `core`) and `webhook.test` (feature
`webhooks.core`, not subscribable). An event defined after the jobs are registered subscribes itself.
How to add one: `docs/HOWTO.md`.

**Fan-out** (`webhooks.fanout`, queue `automation`). A save does no work for webhooks: the job
reacts to the outbox event. It does nothing when the workspace is not `active`, lacks
`webhooks.core` or the event's feature, or is in billing stage `restricted` or `shut`. It reads
whether any endpoint wants the event, then in one commit locks those endpoints `for share` and
inserts one row each: `queued` with a `webhooks.deliver` job for an active endpoint, `held` without
a job for a paused one. The unique key makes a second run harmless.

**Payload** (`webhooks/payload.ts`). The body is `{ id, type, createdAt, data }`. It is made when the
call is made, with the record store and policy of the endpoint's role in the *published*
configuration, and is never stored, logged or put into an event or audit row. `record` is what
`store.get` returns for that role now. A role that cannot read the record ends the delivery
`skipped`. A deletion carries type and id only; a role whose read rule has a condition is told only
when `delivered_at` shows this endpoint received the record at its present address. When the
outbox row of the event has been swept, a `record.*` event is rebuilt from the ids in the delivery;
any other event ends `expired`, `event_gone`.

**Signature** (`webhooks/sign.ts`). The Standard Webhooks scheme: headers `webhook-id`,
`webhook-timestamp`, `webhook-signature` with one `v1,<base64 HMAC-SHA256 of id.timestamp.body>` per
secret. The key is the decoded base64 after `whsec_`. The same module verifies the email provider's
incoming events, which are this scheme under `svix-*` header names (`adapters/email-provider.ts`).

**The call** (`webhooks/deliver.ts`, job `webhooks.deliver`). Steps: the delivery must still be
`queued` with this job; endpoint, workspace and attempts are checked; the payload is made; the
month's quota is asked; the attempt is **claimed** in its own commit, which counts it, sets
`next_at` and returns the address and secrets the rest of the run uses; the call goes through the
gate `egress()` with no transaction open (10 s, redirects not followed, only the status is kept);
one `webhook_deliveries` usage item is written; the result is saved in one guarded commit. An own
host is refused (`isOwnHost`, outcome `self_host`). The claim is why a crash costs at most one extra
call, and why there are never more than seven calls of one delivery or two closer than the retry
times. While the workspace is busy (`TenantBusyError`) only the save of the result is repeated,
never the call.

**Retries, pause, resume.** A failed attempt is retried after 1 min, 5 min, 30 min, 2 h, 6 h and
15 h: seven attempts over about 24 hours. A `2xx` sets the endpoint's failure count to 0. Ten
deliveries in a row that failed for good pause the endpoint (`failing`); a role that no longer
exists pauses it at once (`role_gone`). Not counted: `secrets_unavailable`, `body_too_large`,
`interrupted`, and the ends decided before an attempt is claimed (`not_visible`, `quota`, `event_gone`,
`endpoint_off`, `workspace_off`); `self_host` counts like any failure. New events of a paused endpoint are `held`. `webhooks.resume`
checks the caller again, activates the endpoint, queues what was held in the last 24 hours (older
rows end `expired`, `held_too_long`) and starts one `{ resume }` job that gives the rows their jobs,
200 a run.

**The three jobs and the alert.** `webhooks.fanout` (queue `automation`), `webhooks.deliver` (queue
`webhooks`) and `webhooks.cleanup` (queue `bulk`, daily, feature `core`). Cleanup deletes deliveries
older than 90 days or without an endpoint, 1,000 a commit, and ends as `expired`, `stuck`, those
`queued` rows more than 24 hours past their time that no job will take up. A pause writes the event
`webhook.pause`; the outbox handler `on.webhook.pause` (`webhooks/pause-alert.ts`) sends one mail to
each administrator, naming the endpoint, its host and the reason.

**The queue `webhooks`** (`packages/db/src/queue.ts`) is the sixth work queue beside `dead` (section
20.4): 8 places a worker, **one per tenant**, polled every 0.5 s. A call may
hang for 10 s; on `automation` one dead receiver would stop that workspace's workflows. It is **not**
in `LAG_QUEUES` (`health/facts.ts`): a customer's slow receiver must not make the platform answer
"not ready". **Without a worker** the every-minute cron call runs it in a drain pass of its own,
after the sweep, with what is left of its 20 s: at least 12 s must be left for the pass, and a job
starts only with 11 s left (`DrainOptions.minStartMs`).

**State changes** by a delivery job or a person lock the endpoint first, then the delivery (`for update`
when the endpoint may change, else `for share`), read again under the locks and take times from the
database's clock. A delivery job changes a delivery only while it is `queued` with that job's own id, so
of two jobs, or a job and a person, one wins and the other writes nothing. The cleanup locks no endpoint:
it takes delivery rows `for update skip locked`.

Endpoint states (contract `autobuild/archive/T09E/steps/T09E-contract.md`, section 7):

| Event | `active` | `paused` | `disabled` |
| --- | --- | --- | --- |
| `update` of name, events, types, address | changed (`url_since` on a new address) | changed | changed |
| `update { status: 'active' }` | stays | refused, `paused` | `active`, count 0, limit counted |
| `update { status: 'disabled' }` | `disabled` | `disabled` | stays |
| `resume` | refused, `not_paused` | `active`, count 0 | refused, `not_paused` |
| `rotateSecret` | new secret, old one signs 24 h | the same | the same |
| `remove` | deleted | deleted | deleted |
| tenth delivery in a row failed; role gone | `paused` | stays | stays |

Delivery states:

| Status | Means | Leaves by |
| --- | --- | --- |
| `queued` | waiting for its job or retry | call result, end without a call, pause (`held`), cleanup (`stuck`) |
| `held` | the endpoint is paused | `resume` (`queued` or `expired`), disabling (`expired`) |
| `delivered` | a `2xx` | `redeliver` |
| `failed` | seven attempts, `body_too_large`, `quota` or `interrupted` | `redeliver` |
| `skipped` | the role may not see it (`not_visible`) | never |
| `expired` | `endpoint_off`, `workspace_off`, `event_gone`, `held_too_long`, `stuck` | `redeliver` |

**Procedures** (group `webhooks`, feature `webhooks.core`, off; grant `manageMembers`): `events`,
`list`, `create`, `update`, `rotateSecret`, `remove`, `test`, `deliveries`, `redeliver`, `resume`.
The secret is answered only by `create` and `rotateSecret`. `test` sends one `webhook.test` at once,
without retry, quota or failure count.

**Delegation rule.** A call carries what the role may see. So `create`, `resume`, and `update` of the
address, events, types or to `active` need a caller who holds all of the endpoint's role
(`serviceRoleIssues` empty, conditions included), from the published configuration, never a draft or
preview. Else an administrator could send a wider role's data to an address of their own. A role of
an endpoint cannot be changed. `create`, `update`, `rotateSecret` and `resume` refuse a support
session before any other check. `create`, `rotateSecret`, `resume` and `update` of the address or
status need a sign-in of the last 15 minutes. `deliveries` shows a record id only to a caller who
may read that record now.

**Limits.** `webhooks.endpoints` (default 10, endpoints that are not disabled), quota
`webhooks.deliveries_month` (default 50,000 calls per UTC month, metric `webhook_deliveries`;
refused only where limits are enforced, else counted and reported), 10 test events an hour per
endpoint, a body of at most 256 KiB, an answer of at most 1 MiB, 10 s a call.

**Isolation cases** (`packages/server/test/isolation/webhooks.test.ts`, numbered `T09E n`; job entries
in `test/isolation-jobs/webhooks.ts`, procedure inputs in `test/isolation-inputs/webhooks.ts`): 1
another tenant's ids answer `NOT_FOUND` in every procedure; 2 a record event of one tenant makes no
delivery for another's endpoint; 3 each of the three jobs works only in its tenant; 4 private and
link-local addresses open no connection; 5 a secret is readable and usable only in its tenant; 6 a call
holds what the role of its own workspace sees. A support session is refused (`isolation/webhooks.test.ts`
and `procedures/webhooks.test.ts`).
