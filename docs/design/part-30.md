# Part 30: several databases and dedicated databases (S6)

Group S6 of `docs/plan/ROADMAP.md`, the first of the groups that wait for a trigger
(`docs/plan/BUILD_ORDER.md`, "Groups that wait for a trigger"). Written 8 December 2026 for the
unattended build. Migration numbers `3000` to `3099` (`autobuild/CHAIN.md`, rule 1); requirement
ids `Q30.<n>`.

The part is five tracks. Each has its own spec under `autobuild/specs/<id>/SPEC.md`.

| Track | What | Needs | Steps | Migrations | Sections here |
| --- | --- | --- | ---: | --- | --- |
| TS6A | Database registry, sealed credentials, connections, the hosting check, placement of new tenants | nothing unmerged | 13 | platform `3000`, `3002`, tenant `3001` | 2.1 to 2.8, 2.11, 3.1, 3.2, 4.1, 5.1, 6.1 |
| TS6B | Databases created through the host's API; migrations on every database; versions and the release gate; staff page | TS6A | 11 | platform `3010` | 2.9, 2.10, 2.13, 3.3, 4.2, 5.2 |
| TS6C | The job worker, the nightly copies and the capacity tick follow the registry; idle dedicated databases sleep | TS6A, T02A, T01C | 8 | platform `3020` | 2.12, 2.14, 2.15, 3.4, 4.3, 5.3, 6.2 |
| TS6D | Moving a tenant while it keeps working; draining a database; the platform database gets its own project | TS6A, T02A, T06A, T11A, T11F | 18 | platform `3030` | 2.16 to 2.24, 3.5, 4.4, 5.4, 6.3 |
| TS6E | Restoring one tenant side by side, and copying records back | TS6B, TS6D, T11F | 10 | platform `3040` | 2.25 to 2.27, 3.6, 4.5, 5.5, 6.4 |

No online step: nothing existing is converted. Moves and restores are operations with their own
resumable state, not online steps (2.17).

Words used below:

- A **tenant database** is a PostgreSQL database holding tenant schemas (`tenant`, and the
  schemas later parts add). Today there is one, id `main`; tests have a second, `b`.
- The **platform database** holds `platform`, `platform_api`, `auth`, `staff`. At launch it is the
  same physical database as `main`, kept apart by schemas and roles.
- A **shared** database holds many tenants; a **dedicated** database holds exactly one; a
  **restore** database holds the restored copy of one tenant (TS6E).
- The **registry** is the list of tenant databases in `platform.databases`, with where each
  lives and how each role connects to it.
- A **sealed** value is a secret encrypted with a key that only the running app holds (2.2).
- The **hosting row** is the row of `hosting.tenants` in a tenant database that says whether
  that database currently serves a tenant (2.4).
- A **move** copies one tenant from one tenant database to another and switches the tenant
  over (2.16).

## 1. What this part delivers

The platform can run any number of tenant databases, shared and dedicated, at Neon or at any
other PostgreSQL 16 host (a Canadian host included), and the code does not change between
these cases. A registry in the platform database lists every tenant database and points to its
credentials, stored sealed, so hundreds of databases need no environment variable each. The
running app opens and closes connection pools per database by itself. New tenants are placed
by a rule. Every tenant database knows its own id and which tenants it serves, and refuses a
request for a tenant it does not serve, so a stale route cannot write in the wrong place.
Migrations run on every database and the release waits until all are done. Dedicated databases
are created through the database host's API (Neon) or registered by hand (another host), and
an idle dedicated database is allowed to sleep. A tenant moves to another database while it
keeps working: copy, catch up, a read-only window of minutes announced in advance, a check by
counts and checksums, then the switch; the old database answers "moved". One tenant can be
restored side by side from a point in time, and chosen records copied back. The platform
database gets a project of its own by draining the tenants out of the first database.

Stays out: routing requests to a region, copies of entitlements and sessions per region, file
storage and email per region (S7, part 31, TS7B); the standby copy (S7, TS7A); serving many
dedicated databases from their own API and worker processes (decision 006, "when to revisit");
a tenant-facing screen for restored copies (staff only here, 2.27); customer-managed keys.

## 2. Design decisions

### 2.1 The registry lives in `platform.databases`

Decided by the roadmap (S6: "a registry of databases that points to stored secrets") and
decision 006 ("a tenant directory in the platform database"). The table exists with `id`,
`region`, `note` and holds `main` (tenancy §3). Choice: add columns to it, never a second
table, so every reader that already uses `platform.databases.id` (part 11's loops, the fleet
list) keeps working. Columns and their meaning are in 3.1. Kinds `shared`, `dedicated`,
`restore`; hosts `neon`, `postgres` (any other PostgreSQL host, the Canadian one included),
`local` (the stand-in); states `preparing`, `active`, `draining`, `disabled`, `retired`. All
values are allowed by the check constraints from the first migration, so later tracks never
alter a constraint. The platform database itself is not a registry row: it is reached by
`PLATFORM_DATABASE_URL` as today, because the registry cannot be read before the platform is
reached.

Rejected: a table of its own (`platform.tenant_databases`, the name of `docs/plan/DATA_MODEL.md`):
two places would name databases; a key-value store outside PostgreSQL: one more vendor, and
the credentials would leave the database the backups already cover.

### 2.2 Credentials are stored sealed in the platform database

Fork: where the connection secrets of hundreds of databases live. Today each URL is an
environment variable (`TENANT_DATABASE_URL_<ID>`), which does not scale (a hosting project
holds a limited amount of environment).

Choice: a table `platform.database_credentials (database_id, role, sealed, key_id)`. `sealed`
is the URL encrypted with AES-256-GCM under a key from the environment variable
`DATABASE_SECRET_KEYS` (format `k1:<base64 of 32 bytes>[,k0:<…>]`; the first key seals, all
keys open, so a key can be rotated). The additional authenticated data is
`erp-db-credential:v1:<database id>:<role>`, so a sealed value copied to another row does not
open. Text form: `v1.<key id>.<iv>.<ciphertext>.<tag>`, each part base64url. Code:
`packages/db/src/seal.ts` (`loadSecretKeys(env)`, `sealSecret(text, aad, keys)`,
`openSecret(sealed, aad, keys)`).

Who reads what: a role reads only its own credential, through
`platform_api.database_endpoint(p_database_id text) returns text`, which maps `session_user`
(`erp_client` to `client`, `erp_admin` to `admin`, any `erp_<name>` to `<name>`) to the row's
`role`. `erp_admin` loses its default table privileges on `platform.database_credentials`
(`revoke all`), so the staff API cannot read the client's or the migrator's credential. The
migrator owns the table and reads it directly (migrations, moves, creation).

An environment variable still wins: `databaseUrl(databaseId, role)` returns the URL of
`loadDbEnv(role)` when that names the id (`TENANT_DATABASE_URL`, `TENANT_DATABASE_URL_<ID>`,
role-prefixed forms), else the opened sealed credential, else throws `UnknownDatabaseError`.
So every local target, CI and today's hosted setup work unchanged, and a database is moved to
sealed credentials one at a time.

Rejected: a secrets manager (AWS Secrets Manager or Vercel's environment API): a network call
outside PostgreSQL on the first request to each database and a vendor the stand-in cannot
reproduce; the decision records ask for managed services, but this adds a dependency to the
request path for no gain over a sealed column. Plain URLs in the table: a read of the platform
database (a backup, a support query) would expose every tenant database.

### 2.3 Connections: one pool per URL, at most `TENANT_POOL_MAX` open

Today `tenant-db.ts` keeps one pool per URL forever. Choice: the same map, with a limit
(`TENANT_POOL_MAX`, default 50 pools per process) and least-recently-used eviction (an evicted
pool ends with `sql.end({ timeout: 5 })`). Pool size by kind: shared 10 (today's `POOL_SIZE`),
dedicated 3, restore 2. Idle connections close after 20 seconds as today. Decision 005 asks
the API and worker to connect through the host's pooler; a sealed credential of an app role is
therefore the pooled URL, of the migrator the direct URL (2.10).

`tenantPool(databaseId, role, env?)` stays synchronous, as callers on `main` and in other
designs use it. It answers from the environment or from the registry cache, and throws
`UnknownDatabaseError` for a sealed database not yet loaded. New:
`openTenantPool(databaseId, role, env?): Promise<Sql>` loads the registry entry first.
`inTenantTransaction`, `purgeTenantData` and `poolProbe` use `openTenantPool`. A loop over
databases calls `tenantDatabaseIds()` first, which also warms the cache for the process role,
so their later `tenantPool` calls work. Registry list cached 60 seconds; an opened credential
5 minutes; on an authentication failure (SQLSTATE `28P01`) the credential is dropped from the
cache and fetched once more (a rotated password).

### 2.4 Every tenant database knows its id and which tenants it serves

Decided by decision 006: "Every database also knows which tenants it currently hosts and
refuses requests for any other (it answers 'moved'), so a stale routing entry cannot cause a
write in the wrong place."

Choice: a new schema `hosting` in every tenant database:

- `hosting.settings (key, value)`: the row `database_id` is the database's own id, written by
  the migration runner (2.5).
- `hosting.tenants (tenant_id, state, moved_to, changed_at)`: one row per tenant that this
  database serves or served. States: `active` (served here), `read_only` (served, writes
  refused: the window of a move), `incoming` (a move is filling it; refused), `moved` (left for
  `moved_to`; refused), `restored` (a restored copy, TS6E; refused to app roles).
- `hosting.enter(p_tenant_id uuid, p_database_id text, p_write boolean) returns void`,
  `SECURITY DEFINER`, owned by `erp_migrator`, executable by `erp_client` and `erp_admin`.
  It sets `app.tenant_id`, then, in this order:
  1. `DATABASE_MISMATCH` when `hosting.settings.database_id` exists and is not `p_database_id`
     (the app's routing and the database disagree: a wrong URL in the registry);
  2. when `p_write`: `pg_advisory_xact_lock_shared(hashtextextended('erp:hosting:' || tenant, 0))`;
  3. the tenant's row: none: a write with a known own id inserts `active` (`on conflict do
     nothing`), a read does nothing; `active`: nothing; `read_only`: `TENANT_MOVING` for a
     write; `incoming` and `restored`: `TENANT_NOT_HOSTED`; `moved`: `TENANT_MOVED` with
     `moved_to` in the error's detail.
  Errors are `raise exception` with SQLSTATE `P0001` and the code as the whole message, like
  `platform_api`.
- `hosting.set_state(p_tenant_id uuid, p_state text, p_moved_to text)`: owner only (no
  grant); `p_state` null deletes the row. Used by the move and restore tools as the migrator.

`hosting.tenants` starts its key with `tenant_id` and is protected with `tenant_fn.protect`
(the CLAUDE.md rule), though it is outside schema `tenant`: it must survive
`tenant_fn.purge_tenant` and part 11's `purge_tenant_batch`, which empty schema `tenant` only, so
that the `moved` row of a tenant whose old copy was purged still refuses a stale route. App roles
hold no table privilege in `hosting`; only `USAGE` on the schema and `EXECUTE` on `enter`.

**A missing row is "served" for reads and becomes `active` at the first write.** Fork: a strict
list (every tenant must have a row, filled by an online step and by every path that creates a
tenant) or this lazy rule. Choice: lazy. Reason: the only route to a database that has no row
for a tenant is the platform's own `tenants.database_id` together with a matching own id (step
1), which is exactly the legitimate case; every stale route comes from a move, which leaves a
`moved` row. Rejected: the strict list, because tenant rows are created by provisioning, the
staff console, `createTestTenant`, the seeds and the perf seed; a path forgotten later would lock
a new tenant out, and nothing would be safer.

**One round trip, not two.** `inTenantTransaction` keeps the frozen first statement and adds
the call to it: `select set_config('app.tenant_id', $1, true), hosting.enter($1::uuid, $2,
$3)` (database id, write flag). `enter` sets the tenant itself too, so the evaluation order of
the two calls does not matter. The migrator skips `enter` (tools know which database they
address; the move tool writes into an `incoming` copy). `getTenantDb(..., 'dispatch')` throws as
part 2 says; the future `erp_ops` role (part 12, T12H) needs `EXECUTE` on `enter` (section 10).

**A refused tenant is retried once.** Because `enter` runs before the caller's function, a
`TENANT_MOVED` or `TENANT_NOT_HOSTED` can be retried safely: `inTenantTransaction` drops the
tenant's cached database id, reads `tenant_runtime` again, and runs the whole transaction on
the new database if the id changed; otherwise it throws. Errors in `@erp/db`
(`packages/db/src/contract.ts`): `TenantMovedError` (code `TENANT_MOVED`, `movedTo`),
`TenantMovingError` (`TENANT_MOVING`), `TenantNotHostedError` (`TENANT_NOT_HOSTED`),
`DatabaseMismatchError` (`DATABASE_MISMATCH`, never retried).

**The client API** answers `TENANT_MOVED`, `TENANT_NOT_HOSTED` and `TENANT_MOVING` with a new
error code `TENANT_MOVING` (HTTP 503, header `Retry-After: 30`, data `{ retryAfterSeconds }`),
and `DATABASE_MISMATCH` as an internal error with the log line `db.mismatch` (database ids only).
The client shows the catalog text of `TENANT_MOVING` where it shows other error codes; TS6D adds
the banner (2.22).

### 2.5 The migration runner writes each database's id

`pnpm db:migrate` knows the id of every tenant URL it migrates (the key of `tenantUrls`, later
the registry row). After the tenant migrations of a database it runs `insert into
hosting.settings (key, value) values ('database_id', $1) on conflict do nothing` and reads the
row back. A different value stops the run with `DatabaseIdentityError` ("the database at
<host>/<name> says it is <a>; this run calls it <b>"). So two ids that point at one database,
or a URL pasted under the wrong id, fail at migration time, before any request. The value is
never changed by code afterwards; a database that is really renamed is not a case (ids are
never reissued).

### 2.6 Placement of a new tenant is a trigger, not a new `provision_tenant`

The roadmap asks for "a rule that places new tenants in a database". `provision_tenant` inserts
`database_id = 'main'` (tenancy §3), and part 1 (T01A, platform `0105`) and part 6 (T06B) replace
its body. A third replacement in `3000` would depend on the order in which tracks merge: the
migrator applies files in name order on an empty database but in merge order on a live one, so
the last body written would differ between them. Choice: a `BEFORE INSERT` trigger on
`platform.tenants`, `platform.tenants_place()`, which works whatever body `provision_tenant` has.

Rule, with `d` the row of `new.database_id` (locked `for update`) and `r :=
coalesce(new.region, d.region)`:

1. `d.kind = 'shared'`, `d.state = 'active'`, `d.accepts_new`, `d.region = r`: keep.
2. `d.kind = 'dedicated'`, `d.state = 'active'`, `d.region = r`, and no tenant row has
   `database_id = d.id`: keep (a dedicated database holds one tenant).
3. Otherwise the database of kind `shared`, state `active`, `accepts_new`, region `r` with the
   fewest tenants of status `active`, ties by id.
4. None: `raise exception 'NO_DATABASE'`.

The trigger sets `new.database_id` and `new.region` (a tenant's region is its database's
region). With one shared database (`main`, accepting) nothing changes for anyone: the frozen
`platform-api.test.ts` still sees `database_id = 'main'`. When staff set `main` to stop
accepting (TS6B's page, or TS6C's capacity tick of 2.12), new tenants go to the next shared
database. Rejected: a placement function that `provision_tenant` calls (the order problem
above); placement in the server's `provision.ts` (staff creation and tests insert tenants by
other paths).

### 2.7 Error code, feature keys, names

- API error `TENANT_MOVING` (503). No new feature key in TS6A: nothing new is offered to a
  tenant. Later: `hosting.notice` (TS6D) runs under the existing key `core`, because a notice of
  maintenance must reach every tenant; staff procedures use `admin.core` with the new staff
  permissions `databases.read`, `databases.manage` (TS6B), `databases.move` (TS6D),
  `databases.restore` (TS6E), all held by the seeded role `owner` only.
- Names start with the group's subject (`CHAIN.md` rule 3): schema `hosting`, procedures
  `hosting.*` (client), `databases.*`, `moves.*`, `restores.*` (staff), commands `db:databases`,
  `db:create`, `db:versions`, `db:move`, `db:restore`, KPI ids `KDB1` to `KDB10`.

### 2.8 A local target with two tenant databases for every test run

Moves and hosting need two tenant databases in plain `pnpm test`, not only under
`pnpm test:split`. Changing the `test` target would change what `tenantDatabases()` returns,
which tenancy §9 pins. Choice: a new local target `multi` (`erp_multi_platform`, `erp_multi_a`
as id `main`, `erp_multi_b` as id `b`) in `localDbEnv` and in `tools/db/lib.mjs`'s list, created
by `pnpm db:setup`. Tests of this part build their environment with `localDbEnv('multi')`, migrate
it in `beforeAll` (`migrate({ target: 'multi' })`, fast when nothing is new) and pass `env` to
`tenantDbFor` and the tools. Nothing else in the run sees it.

### 2.9 Migrations on every database, versions recorded, the release held back (TS6B)

Decided by the roadmap and decision 004: "a migration runner applies each migration database by
database, records the version of each, and refuses to deploy code to a region whose databases
are too old or too new". Today `migrate()` migrates the platform URL and every
`TENANT_DATABASE_URL*` of the environment.

Choice:

- `migrationTargets(env)` (`packages/db/src/migrate-targets.ts`) returns the ordered list:
  the platform database, then the tenant databases of the environment, then every registry row
  of kind `shared`, `dedicated` or `restore` in state `preparing`, `active` or `draining` that the
  environment does not already name, with the migrator credential. It is the one place that
  decides the order (S7's standby adds its databases there, section 10).
- `pnpm db:migrate --all` migrates every target (four at a time, `--parallel <n>`); without
  `--all` the behaviour is today's (environment only), so every local command is unchanged.
  `--database <id>` migrates one.
- After each tenant database, a row of `platform.database_versions` (3.3) records the count of
  applied tenant files, the last name and a SHA-256 over the sorted `name:checksum` list.
- `pnpm db:versions [--gate]` (`tools/db/versions.mjs`) reads each target's
  `meta.schema_migrations` directly (not the recorded row, which only serves the staff page) and
  compares with the build's files: `behind` (a file of the build is missing), `changed` (a
  checksum differs), `ahead` (the database has a file the build does not know), `ok`. `--gate`
  exits 1 on any `behind` or `changed`.
- **"Too new" is reported, not refused.** Decision 004 asked to refuse a build older than its
  databases. That would block a code rollback, which the additive-migration rule exists to make
  safe (`docs/ARCHITECTURE.md` section 15, expand and contract). So `ahead` is a warning.
- CI's `migrate` job runs `pnpm db:migrate --all` then `pnpm db:versions --gate`, with the
  secret `DATABASE_SECRET_KEYS`. Part 1's `deploy` job needs `migrate`, so a release waits until
  every database is done; one database that fails holds the release (roadmap). A database that
  must not hold it is set to state `disabled` by staff, which the page allows only when it holds
  no tenant.
- Online steps need nothing new: `forEachTenant` routes each tenant through `getTenantDb(...,
  'migrator')`, which reaches sealed databases through the registry (2.3).

### 2.10 Creating a database through the host (TS6B)

Fork: who creates a dedicated database. The staff console cannot: creating roles needs the
host's owner credential and migrating needs the migrator's, and decision 006 keeps such
credentials out of request handlers. Choice: a command, `pnpm db:create`, run by the operator
like `pnpm db:migrate` and `pnpm db:online` (`docs/RUNBOOK.md`). The staff console shows the
result and edits the non-secret settings.

`pnpm db:create --id <id> --kind dedicated|shared --region <region> --host neon|postgres|local
[--owner-url-stdin] [--note <text>]`, resumable by `--id` (every stage checks what exists):

1. registry row in state `preparing` (`accepts_new` false for `dedicated`);
2. the host makes an empty database and gives an owner URL: `neon` through the Neon API
   (`packages/db/src/hosts/neon.ts`: create a project in the region's Neon region, PostgreSQL
   16, compute suspend after 300 s for `dedicated`, never for `shared`; `provider_ref` keeps the
   project, branch and endpoint ids); `postgres`: the operator passes the owner URL of an empty
   database made by hand (the Canadian case, an Amazon RDS instance in `ca-central-1`);
   `local`: `create database erp_db_<id> owner erp_migrator` as the local superuser;
3. as the owner: every role of `DATABASE_ROLES` (`packages/db/src/hosts/roles.ts`: name,
   attributes) is created when missing, with a random 32-byte password, `login nosuperuser
   nobypassrls nocreaterole nocreatedb noreplication` (except where a role's line says
   otherwise, as part 1's backup role); the database is owned by `erp_migrator`. Roles are made
   by SQL, never by the host's API, because Neon makes API-created roles members of its own
   administrative role (to check, 8);
4. the credentials are sealed and stored: app roles with the pooled host, the migrator and the
   backup role with the direct host;
5. the tenant migrations run on it and `hosting.settings.database_id` is written (2.5);
6. `assertSafeDbRole('client')` and `assertSafeDbRole('admin')` against it;
7. state `active`.

The local stand-in also stands in for Neon in tests: `tools/neon-mock/server.mjs` answers the
four Neon calls the adapter uses (create project, get project, delete project, create branch for
TS6E) and makes local databases behind them; `NEON_API_URL` points the adapter at it. The live
test (`packages/db/test/live/neon.live.test.ts`) runs only with `NEON_API_KEY`. Region map in
`packages/db/src/hosts/regions.ts`: `eu` to Neon `aws-eu-central-1`; `ca` has no Neon region,
so `--host neon --region ca` is refused (`docs/REQUIREMENTS.md` section 3, B2).

Deleting a database: `pnpm db:create --remove <id> --confirm <id>` only for a database in
state `retired` that holds no tenant row in `platform.tenants` and whose every `hosting.tenants`
row is `moved` or absent. The data was moved away first; nothing tenants own is dropped. Used
for retired restore databases (TS6E).

### 2.11 One registry command for operators (TS6A)

`pnpm db:databases` (`tools/db/databases.mjs`), as the migrator:
`list`; `add --id <id> --kind <kind> --region <region> --host <host> [--note]` (state `active`);
`set --id <id> [--accepts-new true|false] [--state <state>] [--max-tenants <n>] [--max-bytes <n>]
[--host <host>] [--provider-ref <json>]`; `set-credential --id <id> --role <role>` (the URL is
read from standard input, never from an argument, so it stays out of shell history);
`reseal` (re-encrypts every credential with the first key). No command prints a URL or a
password. TS6B's `db:create` uses the same functions.

### 2.12 Capacity (TS6C)

`platform.databases.max_tenants` (default 2,000) and `max_bytes` (default 1 TiB), the triggers
of decision 006 for opening another shared database. An hourly tick in the admin cron route
(part 2's T02A adds that route; hence this sits in TS6C, which needs T02A),
`databaseCapacityTick()` (`packages/server-admin/src/databases/capacity.ts`), measures each
active shared or dedicated database (`pg_database_size(current_database())` as `erp_admin`;
tenants counted from `platform.tenants`), writes `size_bytes` and `size_measured_at`, and sets
`accepts_new = false` on a shared database at 90 % of either limit, with the log line
`db.capacity_full`. It never sets it back: opening a database again is a staff decision. A
dedicated database whose `touched_at` is older than its last measure is skipped, so the tick
does not wake a sleeping one (2.15). The alert rule comes with TS6D (it needs part 11's
alerts).

### 2.13 Staff page "Databases" (TS6B)

`apps/admin`, route `/databases`: one row per registry database (id, kind, host, region, state,
accepting new tenants, tenants, size and when measured, schema status from
`platform.database_versions`, last touched), and a form per row for `accepts_new`, `state`,
`max_tenants`, `max_bytes`, `note`. Never a credential. Procedures in 4.2.

### 2.14 The worker serves every registry database (TS6C)

Part 2's worker opens one queue per configured database id. Choice: the worker refreshes
`tenantDatabaseIds()` every 60 seconds, opens a queue for each new id with the `dispatch`
credential (environment or sealed), and closes the queue of an id no longer listed (retired,
disabled). The drain pass of the cron route does the same. `openQueue` takes a database id
instead of an environment. Restore databases are never served (no job runs on a copy).

### 2.15 An idle dedicated database sleeps (TS6C)

Decided by decision 016: "for a dedicated database whose tenant has nobody signed in and nothing
due soon, the dispatcher notes the next due time, stops checking, and lets the database
suspend; a new request or the due time wakes it." Neon suspends a compute after its suspend
time without queries (300 s, set at creation, 2.10).

Choice:

- The API marks activity: after a successful write transaction on a database of kind
  `dedicated`, `inTenantTransaction` calls `platform_api.database_touch(p_database_id)` after the
  commit, at most once per 60 seconds per process and database, without waiting and without
  failing the request (an error is logged `db.touch_failed`). It sets
  `platform.databases.touched_at = now()`.
- The dispatcher of a dedicated database counts empty passes. After 10 minutes without a claimed
  pointer and without a newer `touched_at`, it reads the earliest `run_at` of `jobs.due` once,
  notes it as `wakeAt`, and stops querying that database. It starts again when `wakeAt` is
  reached or when `platform_api.databases_list()` (read every 10 seconds, one query for all
  databases, on the platform database) shows a `touched_at` newer than the moment it slept.
  Shared databases never sleep.
- What still wakes a sleeping database: the tenant's own requests (wanted), the nightly copy
  (part 1, 2.9, once a day), the hourly loops of parts 6 and 11 over every database (feed
  expiry, dated parts, health, isolation probe). The hourly loops keep a dedicated database
  awake about 5 of every 60 minutes. Accepted and written down (section 11): teaching those
  loops to skip a sleeping database touches four tracks' code for a cost that is small next to
  a tenant in daily use, which keeps its database awake all working day anyway (decision 005).

### 2.16 Moving a tenant: the shape (TS6D)

Decided by decision 006 ("Moving a tenant") and the roadmap: copy while the tenant works, catch
up, a read-only window of minutes for the last catch-up, announced in advance, a check by counts
and checksums, then the switch; the old database answers "moved"; waits and schedules travel as
ordinary rows; the job queue is rebuilt; open change-feed cursors are invalidated; files stay
within a region. Below, the forks the records leave open.

### 2.17 Who runs a move, and where its state lives

The copy needs the migrator: only it may run with `session_replication_role = replica` (2.19)
and only it is exempt from the hosting check, so it can fill an `incoming` copy. Decision 006
keeps such credentials out of request handlers. Choice: a command, `pnpm db:move`
(`tools/db/move.mjs`, engine in `packages/db/src/copy/`), run by the operator like the other
`db:` commands; staff schedule, watch and cancel moves in the console. State lives in
`platform.tenant_moves` (3.5): one row per move with a `state`, a JSON `cursor` saved after every
batch, and `stats`. A stopped run continues from the cursor (`pnpm db:move run --id <id>`).
`--watch` runs every due move, one at a time. Rejected: an online step (it walks every tenant
of a release, a move is one tenant at a chosen hour); a staff job in 20-second slices (it would
need migrator credentials in the staff API).

### 2.18 The table list and the copy policy of each table

A move must copy every table that holds the tenant's rows, including tables that tracks merged
later add. Choice: a list in code, `MOVE_POLICIES` (`packages/db/src/copy/policies.ts`), one entry
per table that has a `tenant_id` column, keyed by `schema.table`, with a policy:

| Policy | Bulk copy | While working (catch-up rounds) | In the window | Examples on `main` today |
| --- | --- | --- | --- | --- |
| `record` | yes | the rows of the record ids the change log names (2.20) | final round, then verify | `tenant.records`, typed tables (`tenant.rt_*`), `tenant.search_index` |
| `append` | yes | rows whose time-ordered id is at or after the round's start minus 2 minutes, `on conflict do nothing`; with `open`, also the rows matching the open condition, both sides | final round, then verify | `tenant.audit_log`, `tenant.config_versions`; `tenant.outbox` with `open: 'processed_at is null'` |
| `whole` | yes | the whole table of the tenant again (upsert, then delete rows the source no longer has) | again, then verify | `tenant.user_roles`, `tenant.config_state`, `tenant.files` |
| `skip` | no | no | no | `tenant.change_log` and `feed.ticks` (the target starts empty, 2.21), `jobs.due` (rebuilt, 2.21), `hosting.tenants` (written by the tool) |

`record` entries name their record-id column (`id` or `record_id`, or a list for link tables).
Partitions are never listed: a parent (a partitioned table such as part 11's `audit_log_v2`) is
copied through the parent and the database routes rows to its parts. A table whose column takes
its default from a sequence or an identity names it with `sequence: '<column>'`; the switch
advances the target's sequence past the copied maximum (2.21).

A test (`packages/db/test/copy/policies.test.ts`) reads the catalog of the migrated test
database and fails for any table with a `tenant_id` column (any schema, partitions excluded)
that has no entry, for an entry whose table does not exist, and for a sequence column that is
not declared. That is the check that grows (`CHAIN.md` rule 10): a later track that adds a
tenant table adds its line. The tool runs the same comparison in its preflight and refuses to
start on a database whose catalog has an unlisted table.

The `whole` policy has a size guard: a `whole` table holding more than 50,000 rows of the
tenant at preflight makes the tool refuse with a message to give the table a better policy,
so the window stays short.

### 2.19 How rows are copied

- Every transaction on either side sets `app.tenant_id` to the moving tenant, so row-level
  security confines reads to that tenant and refuses (`42501`, `WITH CHECK`) any write of
  another tenant's row: the copy cannot touch a neighbour by construction.
- Reads on the source are short read-only transactions of at most 5,000 rows, by primary key
  order (keyset, never offset). Writes on the target are one transaction per batch:
  `insert … on conflict (<primary key>) do update set <every column> = excluded.<column>`.
- Writes on the target run with `set local session_replication_role = replica`, so triggers
  (part 2's legacy guard, any later one) and foreign-key checks do not fire: the target gets the
  rows exactly as they are, in any table order. The verification (2.21) is what proves the
  result. The migrator needs `SET` on that parameter: `pnpm db:setup` grants it locally (`grant
  set on parameter session_replication_role to erp_migrator`, PostgreSQL 15 and later); on the
  host it is a line of `docs/HUMAN_TODO.md` (8). The preflight tries it on both databases and
  stops with that line's text if refused.
- Both sessions set `TimeZone = 'UTC'`, `DateStyle = 'ISO'`, `IntervalStyle = 'postgres'`,
  `extra_float_digits = 3`, so the text of a row is the same on both sides (needed by the
  checksums).
- Load on neighbours: the bulk copy reads at most `--rows-per-second` (default 20,000) and pauses
  while the source's `pg_stat_activity` shows more than `--max-active` (default 20) active
  backends. K4-style measure in 9.
- Only columns present on both sides are copied (migrations are additive and the preflight
  requires the same applied set, so in practice all; TS6E reads older branches).

### 2.20 Catching up while the tenant works

Decided by the roadmap: "the move tool finds the changes made during the copy through the change
feed of S3". Part 6 guarantees (its section 10.4) that every record write through the record
store writes one `tenant.change_log` row with its transaction number, that the migrator writes
none, and that the horizon below which every row is committed is readable.

Choice: before the bulk copy the tool notes the source horizon `h0`. A catch-up round reads the
change-log rows of the tenant with `txid >= h` and below the current horizon, takes the distinct
record ids, and for each `record` table re-copies the rows of those ids (delete on the target,
then insert from the source). `append` and `whole` tables are handled as the table of 2.18 says.
Rounds repeat while the tenant works until a round names fewer than 1,000 record ids or took less
than 30 seconds; the move then waits in state `ready` until its window.

Writers that leave no change-log row: online steps (the migrator) and background fills that
write derived tables. Rule: the preflight refuses to start while an online step is `running` in
`meta.online_steps`, and `pnpm db:online` refuses to start while a move of the same database is
between `copying` and `switched` (it reads `platform.tenant_moves`). Fills that write derived
rows outside the change log are caught by the verification in the window, which repairs what
differs (2.21). The catch-up only makes the window short; the verification makes it right.

### 2.21 The window, the verification and the switch

At `window_at` (the tool sleeps until then; `--now` skips the wait when the move was scheduled
with no notice):

1. **Read-only.** Platform: state `read_only`, `read_only_started_at`. Source, in one transaction:
   `pg_advisory_xact_lock(hashtextextended('erp:hosting:' || tenant, 0))`, then
   `hosting.set_state(tenant, 'read_only')`, which takes no lock itself. Every write transaction
   holds the shared form of that lock from its first statement (2.4), so when the exclusive lock is
   granted every write that began before has ended, and every later write sees `read_only` and is
   refused. Reads go on. Every other hosting state a move sets is set the same way. A deletion past
   its line sets the same state for good (part 11, 2.10): a move is refused for a tenant for which
   `removalBegun` holds (`openOperations`, asked when it is scheduled, for a tenant that is `active`
   under the lock on its row, and again before the copy and before the window), and for one whose
   source is `read_only` already; it never takes that state over. The other way round no deletion
   passes its line while a move is open, asked under `lockTenant` (`beginRemoval`).
2. **Final round** of 2.20, up to the source's current transaction number.
3. **Verify.** For every copied table, on both sides in parallel (four connections each): per
   bucket (`hashtextextended(<primary key as text>, 0) & (B-1)`, `B` = 64, or 1,024 above
   1,000,000 rows), the row count and the sum of
   `('x' || left(md5(row_to_json(t)::text), 16))::bit(64)::bigint` as `numeric`. A sum does not
   depend on row order, so no sort is needed. Buckets that differ are copied again (delete the
   bucket's rows on the target, insert the source's), then checked again; at most three repair
   rounds. Still different: the window is abandoned (source back to `active`, platform state
   `ready`, `error` written, log line `db.move_verify_failed`), and staff decide.
   **Always every row.** Fork: check every row, or sample for large tenants. Choice: every row.
   Reason: a sample can pass a wrong copy; hashing in PostgreSQL runs at hundreds of MB per
   second per connection, so a tenant at decision 008's trigger (about 50 GB) verifies in a few
   minutes. The expected window is computed before scheduling (`pnpm db:move plan`, 2.23) from a
   timed sample, and the notice states it.
4. **Switch**, in this order: advance on the target each declared sequence past the copied
   maximum; write `tenant.change_feed_epoch` on the target as the source's epoch plus one (the
   statement part 6's `bumpFeedEpoch` runs, executed on the target in the tenant's context);
   target `hosting.set_state(tenant, 'active')`; platform, in one transaction:
   `platform.tenants.database_id` and `region` to the target's, move state `switched`,
   `switched_at`; source `hosting.set_state(tenant, 'moved', <target id>)`. A process that still
   routes to the source gets `TENANT_MOVED` and retries on the target (2.4); between the platform
   update and the source update it reads the source's read-only rows, which equal the target's.
5. **Rebuild the queue** for the tenant on the target: part 2's rebuild for one tenant
   (`rebuildJobs({ tenantId })`, which writes `jobs.due` pointers again for unprocessed outbox
   rows). Pointers left in the source's queue are harmless: a pointer is a hint and the run
   routes to the target, where `jobs_done` was copied (part 2, 2.2 and 2.4).
6. `read_only_ended_at`; `cleanup_after = switched_at + 7 days` (`--keep-days`).

The window ends at step 4's platform update. Target for a tenant of 1,000,000 records on the
build machine: at most 300 seconds (KDB6).

**Cleaning.** After `cleanup_after`, `pnpm db:move run` (or `--watch`) empties the tenant from
the source, never `purge_tenant` in one call (part 11, section 10), and never with part 11's
`purgeTenantBatch`: that function looks up the tenant's current database, after the switch the
target, and would delete the live rows (corrected 23 December 2026). The move has a purge of its
own (`packages/db/src/copy/purge.ts`): it is given the source's database id, opens that database
directly and calls the owner functions `tenant_fn.purge_order()` and
`tenant_fn.purge_tenant_batch(tenant, table, 1000)` there until every table is empty. It refuses
unless the registry (`platform.tenants.database_id`) names another database and the source's own
hosting row for the tenant is `moved`. Every batch is one transaction that first takes the
exclusive lock `erp:hosting:<tenant>` in the source, then reads both again, while a share lock on
the tenant's platform row keeps the route as it was read until the batch has committed; so both
hold for the rows that batch deletes. The `moved` row stays. State `done`. Until then the old copy
is the fallback: a move back is a new move, allowed only after the cleaning, because the source
must not hold rows of the tenant.

**Abort.** `pnpm db:move abort --id` (or staff "Cancel" before the window) at any state before
`switching`: source back to `active` (only from the `read_only` this move set itself, never while
`removalBegun` holds), the target emptied with the same purge (there the hosting row must be
`incoming`), its hosting row put back to what it was before the move (deleted when there was none),
state `aborted`.
After the switch there is no abort.

**What moves with the tenant.** Every row of every listed table: records, configuration,
roles, audit, outbox (open rows go on being delivered from the target), files' rows,
`jobs_done`, workflow waits and approvals of later parts. Stored file objects stay where they
are (one bucket per region, decision 021). What does not move: platform rows (sessions,
billing), which stay in the platform database, so nobody signs out.

**Cross-region.** A move whose target is in another region is refused (`CROSS_REGION`) when
the tenant has stored file objects (a row in the file-object table of part 3, or in
`tenant.files` today), because copying objects between regions is S7's work. A tenant without
files may move: this is how a new tenant that requires Canada reaches its dedicated database at
the Canadian host. S7 lifts the refusal through a move hook (section 10).

### 2.22 Announced in advance

Decided by decision 006 and `docs/plan/BUILD_ORDER.md` ("announced in advance").

- A move is scheduled with a `window_at` at least `notice_hours` ahead (default 48; staff may set
  0 with a reason, for a tenant nobody uses yet, such as the Canadian case).
- **Email.** A sweep in the client API's every-minute `jobs` list, `hostingNoticeSweep`
  (`packages/server/src/hosting/notice-sweep.ts`), reads due notices through
  `platform_api.tenant_moves_due_notices()`, writes in each tenant a `commitChange` with audit
  action `hosting.move_scheduled` and event `hosting.move_scheduled` (payload: move id, window,
  expected minutes), then `platform_api.tenant_move_notice_sent(p_move_id)`. The outbox handler
  `hosting.move_scheduled` (an `outboxHandlers` entry) emails the tenant's admins (`tenantAdmins`,
  part 1) with the time in UTC and the expected duration. So the tenant's own audit log shows
  the notice, and the client role does all of it.
- **Banner.** Client procedure `hosting.notice` (feature `core`, effect `read`, no input):
  `{ windowAt, expectedMinutes, state } | null` for the caller's tenant, non-null from 24 hours
  before the window until the switch. The shell calls it at load and every 10 minutes, and at
  once after any `TENANT_MOVING` answer. Before: "Planned maintenance on <date> at <time>: this
  workspace will be read-only for about <n> minutes." During: "This workspace is being moved.
  You can read everything; saving is paused for a few minutes." Texts from the catalog
  (namespace `hosting`), layout with `start`/`end`.

### 2.23 Scheduling, planning, draining

- `pnpm db:move schedule --tenant <id> --to <database> --window <ISO time> --reason <text>
  [--notice-hours <n>]` and the staff procedure `moves.schedule` write the same row after the
  same checks: target `active`, a shared target accepting new tenants or an empty dedicated
  target, not the tenant's current database, no other open move of the tenant, same region
  unless 2.21's file rule allows, window far enough ahead.
- `pnpm db:move plan --id <id>`: rows and bytes per table, the expected window from a timed
  verification of a 1 % sample of buckets, written to `expected_minutes` (shown in the notice).
- `pnpm db:move drain --from <database> --to <database> --start <ISO time> --per-hour <n>
  --reason <text>`: one scheduled move per active tenant of the source, windows spread `n` per
  hour from `start`, each with its own notice; the source is set to `accepts_new = false`
  first.

### 2.24 The platform database gets its own project

The roadmap lists it under S6; at launch the platform and the tenant data share database `main`
(decision 005). Fork: move the platform schemas out, or move the tenants out. Choice: move the
tenants out. The operator creates a new shared database (`pnpm db:create --kind shared`), drains
`main` into it (2.23) over a day or more, and when `main` serves no tenant sets it `retired`.
The original database is then the platform database, alone in its project; no environment
variable of the platform changes. Reason: it reuses the move, with its notice and its read-only
window per tenant; the platform itself never pauses. Rejected: `pg_dump` of the platform schemas
to a new project (every request reads the platform, so the whole app would pause for the copy
and two redeploys); logical replication of the platform schemas (needs logical replication
switched on for the shared project, which restarts it and cannot be undone, plus a write
conflict window at the switch). The procedure goes into `docs/RUNBOOK.md` (TS6D's documents
step); `docs/HUMAN_TODO.md` says when (8).

### 2.25 Restoring one tenant side by side (TS6E)

Decided by decision 025: "a copy of the database as it was at the chosen moment is created (a
branch, in seconds); that tenant's rows are extracted with the same filtered-copy tool used to
move a tenant and loaded beside the live data as a 'restored copy' for comparison. The tenant
or staff then copy back the records they want. Other tenants are never touched."

Fork: keep the branch as the restored copy, or copy the tenant out of it. Choice: copy the
tenant out, into a new database of kind `restore`, then delete the branch. Reason: a branch of a
shared database holds every tenant's data; keeping it for days would keep other tenants' data
alive in one more place (and outside their own deletion). The restore database holds one tenant,
with hosting state `restored` (no app role reaches it), and expires after 14 days.

`pnpm db:restore create --tenant <id> --at <ISO time> --reason <text>` (and the staff procedure
`restores.request`, which only writes the row the command then runs):

1. **Source as it was.** Host `neon`: a branch of the tenant's database at that time, through
   part 11's `branch.ts` (with a `parentTimestamp` argument added, and the project id read from
   the registry's `provider_ref`); deleted at the end. Host `postgres`: the operator restores the
   host's own backup to a new instance by hand and passes `--from-url` (stdin). Host `local`
   (stand-in): a `pg_dump` of the current database restored into a scratch database, so the
   restore point is "now" and tests change data afterwards.
2. **Restore database**: `db:create` with kind `restore` (same region, `accepts_new` false).
3. **Copy** with TS6D's engine in bulk mode (no catch-up: the source does not change), the
   verification of 2.21, hosting row `restored`.
4. **Report** (3.6): per record type, the count in the copy and live, and up to 10,000 ids each
   of records changed since (versions differ), deleted since (present in the copy, deleted or
   absent live) and created since (live only). Ids and counts only, never values: staff do not
   see tenant data on this page (decision 006; F12 makes staff reach a grant).
5. State `ready`, `expires_at = now() + 14 days`.

### 2.26 Copying records back

`pnpm db:restore copy-back --restore <id> --type <typeId> (--ids <a,b,…> | --deleted |
--changed)` and the staff procedure `restores.copyBack` (which writes a request row the command
runs). For each record: read the row from the restore database; in the live tenant, through the
record store with `systemPolicy()` and the requesting staff member as actor (audit detail
`{ restoredFrom: <restore id>, at: <time> }`): a record deleted since is brought back by the
store's restore operation (part 3's `record.restored`) and then updated; a changed record is
updated to the copy's values whatever its current version (an intentional overwrite; the
history keeps the version it replaces); a record that no longer exists at all (purged) is
reported `purged` and skipped. Results per id in the request row. The store keeps the derived
rows (index, search, links) right, which a raw row copy would not.

`systemPolicy()` may be imported only by the files permissions §6.1 lists. The copy-back file
(`tools/db/restore/copy-back.ts`) is added to that list: a frozen change (6.4).

### 2.27 Expiry and deletion of restored copies

`pnpm db:restore expire` sets every restore past `expires_at` to `expired`, its database to
`retired`, and removes the database at the host (`db:create --remove`). A tenant's deletion
(part 11, T11F) does not finish while a restore of that tenant is not `expired`: its `purge`
phase waits and the staff page says to run `pnpm db:restore expire --tenant <id>`. A tenant
screen for restored copies is out of scope: staff act on the tenant's request.

Exports from a branch: part 11's `exportSourceFor(databaseId)` answers `branch` when the
registry row's host is `neon` and `provider_ref` has a project id, else `live`, and `branch.ts`
reads the project id from the registry before `NEON_PROJECT_ID_<ID>`.

## 3. Data

### 3.1 Platform migration `3000_database_registry.sql` (TS6A)

`platform.databases`, columns added (each with a default, so `main` and the test rows of
`createTestTenant` stay valid):

| Column | Type | Default | Check |
| --- | --- | --- | --- |
| `kind` | `text not null` | `'shared'` | in (`shared`, `dedicated`, `restore`) |
| `host` | `text not null` | `'postgres'` | in (`neon`, `postgres`, `local`) |
| `state` | `text not null` | `'active'` | in (`preparing`, `active`, `draining`, `disabled`, `retired`) |
| `accepts_new` | `boolean not null` | `true` | |
| `max_tenants` | `int not null` | `2000` | `> 0` |
| `max_bytes` | `bigint not null` | `1099511627776` | `> 0` |
| `provider_ref` | `jsonb not null` | `'{}'` | `jsonb_typeof = 'object'` |
| `size_bytes` | `bigint` | null | |
| `size_measured_at` | `timestamptz` | null | |
| `touched_at` | `timestamptz` | null | |
| `created_at` | `timestamptz not null` | `now()` | |
| `updated_at` | `timestamptz not null` | `now()` | |

`state` `draining` means: serves its tenants, takes no new one (the placement trigger treats it
as not accepting). `disabled` and `retired` are allowed only while no `platform.tenants` row
points at the database (a trigger `platform.databases_state_guard`, `BEFORE UPDATE`, raises
`DATABASE_IN_USE`).

New table:

```sql
create table platform.database_credentials (
  database_id text not null references platform.databases (id),
  role text not null,
  sealed text not null,
  key_id text not null,
  updated_at timestamptz not null default now(),
  primary key (database_id, role),
  constraint database_credentials_role_check check (role ~ '^[a-z]{2,16}$')
);
revoke all on platform.database_credentials from erp_admin;
```

Functions (`SECURITY DEFINER`, `set search_path = pg_catalog, platform`, owned by
`erp_migrator`, never overloaded):

- `platform_api.databases_list()` returns `table (id text, kind text, host text, region text,
  state text, accepts_new boolean, touched_at timestamptz)`: every row whose state is not
  `retired`, ordered by id. `EXECUTE`: `erp_client`, `erp_admin`, and every other existing
  `erp_*` login role except the migrator (a `do` block grants to those of `erp_dispatch`,
  `erp_ops`, `erp_backup` that exist).
- `platform_api.database_endpoint(p_database_id text)` returns `text`: the `sealed` of
  `(p_database_id, <role of session_user>)`, or null. Same grants.
Platform migration `3002_database_placement.sql` (TS6A, a file of its own so that the step
that builds it does not change an applied file): `platform.tenants_place()` and
`platform.databases_state_guard()`, trigger functions, no grant; trigger `tenants_place`
`BEFORE INSERT ON platform.tenants FOR EACH ROW` (rule of 2.6); trigger `databases_state_guard`
`BEFORE UPDATE OF state ON platform.databases FOR EACH ROW`.

### 3.2 Tenant migration `3001_hosting.sql` (TS6A)

```sql
create schema hosting;
grant usage on schema hosting to erp_client, erp_admin;
create table hosting.settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
create table hosting.tenants (
  tenant_id uuid primary key,
  state text not null,
  moved_to text,
  changed_at timestamptz not null default now(),
  constraint hosting_tenants_state_check
    check (state in ('active', 'read_only', 'incoming', 'moved', 'restored')),
  constraint hosting_tenants_moved_check check ((state = 'moved') = (moved_to is not null))
);
select tenant_fn.protect('hosting.tenants');
```

Then `hosting.enter(uuid, text, boolean)` (2.4), `grant execute … to erp_client, erp_admin`, and
`hosting.set_state(uuid, text, text)` with no grant. No table privilege for any app role in
`hosting` (the default privileges of `0001` cover schema `tenant` only; the migration revokes
explicitly anyway). The migration adds nothing to schema `tenant`, so the frozen catalog test
and part 11's purges are untouched. Existing databases: no row anywhere; every tenant is served
as today (lazy rule of 2.4); `hosting.settings` gets its row at the next `pnpm db:migrate`.

### 3.3 Platform migration `3010_database_versions.sql` (TS6B)

```sql
create table platform.database_versions (
  database_id text primary key references platform.databases (id),
  applied int not null,
  latest text not null,
  files_sha256 text not null,
  migrated_at timestamptz not null default now()
);
```

`erp_admin` reads it through its default table privileges (the staff page). Written by the
migrator only. Database ids of the environment that are not registry rows (`b` in tests) get no
row; `db:versions` reads the databases themselves anyway.

### 3.4 Platform migration `3020_database_activity.sql` (TS6C)

`platform_api.database_touch(p_database_id text) returns void`: `update platform.databases set
touched_at = now() where id = p_database_id and kind = 'dedicated'`. `EXECUTE` for `erp_client`
and `erp_admin`. Nothing else (the column exists since `3000`).

### 3.5 Platform migration `3030_tenant_moves.sql` (TS6D)

```sql
create table platform.tenant_moves (
  id uuid primary key,                       -- newId()
  tenant_id uuid not null references platform.tenants (id),
  from_database_id text not null references platform.databases (id),
  to_database_id text not null references platform.databases (id),
  state text not null default 'scheduled',
  window_at timestamptz not null,
  notice_hours int not null default 48,
  expected_minutes int,
  reason text not null,
  requested_by_staff_id uuid,
  notice_sent_at timestamptz,
  cursor jsonb not null default '{}',
  stats jsonb not null default '{}',
  read_only_started_at timestamptz,
  read_only_ended_at timestamptz,
  switched_at timestamptz,
  cleanup_after timestamptz,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tenant_moves_state_check check (state in ('scheduled', 'copying', 'ready',
    'read_only', 'verifying', 'switching', 'switched', 'cleaning', 'done', 'aborted', 'failed')),
  constraint tenant_moves_databases_check check (from_database_id <> to_database_id),
  constraint tenant_moves_reason_check check (length(reason) between 3 and 500)
);
create unique index tenant_moves_one_open_idx on platform.tenant_moves (tenant_id)
  where state not in ('done', 'aborted', 'failed');
create index tenant_moves_state_window_idx on platform.tenant_moves (state, window_at);
```

Functions for the client role (same rules as 3.1):

- `platform_api.tenant_move_notice(p_tenant_id uuid)` returns `table (window_at timestamptz,
  expected_minutes int, state text)`: the open move of the tenant when `now() >= window_at -
  interval '24 hours'` and its state is before `switched`; else no row.
- `platform_api.tenant_moves_due_notices(p_limit int)` returns `table (id uuid, tenant_id uuid,
  window_at timestamptz, expected_minutes int)`: open moves with `notice_sent_at is null`, at
  most `p_limit` (1 to 100, else `INVALID_LIMIT`).
- `platform_api.tenant_move_notice_sent(p_move_id uuid)` returns `void`: sets `notice_sent_at`
  once.

`erp_admin` reads and writes `platform.tenant_moves` through its default privileges (the staff
procedures).

### 3.6 Platform migration `3040_tenant_restores.sql` (TS6E)

```sql
create table platform.tenant_restores (
  id uuid primary key,
  tenant_id uuid not null references platform.tenants (id),
  source_database_id text not null references platform.databases (id),
  restore_database_id text references platform.databases (id),
  at timestamptz not null,
  state text not null default 'requested',
  reason text not null,
  requested_by_staff_id uuid,
  cursor jsonb not null default '{}',
  report jsonb,
  expires_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tenant_restores_state_check check (state in ('requested', 'branching', 'copying',
    'reporting', 'ready', 'expired', 'failed')),
  constraint tenant_restores_reason_check check (length(reason) between 3 and 500)
);
create table platform.tenant_restore_copybacks (
  id uuid primary key,
  restore_id uuid not null references platform.tenant_restores (id),
  type_id text not null,
  selection jsonb not null,          -- { ids: [...] } | { deleted: true } | { changed: true }
  state text not null default 'requested',
  result jsonb,
  requested_by_staff_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tenant_restore_copybacks_state_check
    check (state in ('requested', 'running', 'done', 'failed'))
);
```

`report` shape: `{ types: [{ typeId, copyCount, liveCount, changed: string[], deleted:
string[], created: string[], truncated: boolean }] }`.

### 3.7 Existing data and configuration

Nothing is converted. `main` gets the column defaults (`shared`, `postgres`, `active`,
accepting); the operator later sets `host neon` and its project id (8). Tenants keep their
database. No credential moves into the table until the operator chooses to. No configuration of
any tenant changes. A moved tenant's rows are copied exactly, verified, and the old copy is kept
seven days before it is emptied in batches; nothing is dropped.

## 4. Server, API and client

### 4.1 TS6A

**`packages/db`**

- `seal.ts` (2.2). `registry.ts`: `listDatabases(opts?: { role?, env? }): Promise<DatabaseEntry[]>`
  (from `databases_list`, cached 60 s; `DatabaseEntry = { id, kind, host, region, state,
  acceptsNew, touchedAt }`); `tenantDatabaseIds(opts?: { kinds?: DatabaseKind[]; states?:
  DatabaseState[]; region?: string; role?: string; env?: Env }): Promise<string[]>` (default kinds
  `shared`, `dedicated`; states `active`, `draining`; the environment's own ids are always
  included; warms the credential cache of `role`); `databaseUrl(databaseId, role, env?):
  Promise<string>`; `openTenantPool(databaseId, role, env?): Promise<Sql>`; errors
  `UnknownDatabaseError`, `DatabaseIdentityError`. `tenant-db.ts`: pools with the limit of 2.3;
  `inTenantTransaction` with `hosting.enter` and the retry of 2.4. `contract.ts`: the four error
  classes of 2.4, `DatabaseKind`, `DatabaseState`, `DatabaseEntry`. `env.ts`: target `multi`.
  `migrate.ts`: 2.5. `index.ts` exports the new names; `@erp/db/registry` for tools.
- The platform API's TypeScript side (`platform-api.ts`): `databasesList()`, `databaseEndpoint(id)`.

**`tools/db`**: `databases.mjs` (`pnpm db:databases`, 2.11); `lib.mjs`: the three `multi`
databases; `setup.mjs` unchanged otherwise.

**`packages/api-contract`**: `errors.ts` gains `TENANT_MOVING: { status: 503, message: 'The
workspace is being moved', data: z.object({ retryAfterSeconds: z.number().int() }) }`.
**`packages/server`**: the error mapping turns the three `@erp/db` errors into `TENANT_MOVING`
with `Retry-After: 30`; `DATABASE_MISMATCH` into the internal error with log `db.mismatch`.
**Client**: the catalog key for `TENANT_MOVING` where the app shows error codes (the builder
finds the existing place, `packages/runtime` or `apps/client`).

No procedure, block, page, job or event in TS6A.

### 4.2 TS6B

**`packages/db`**: `migrate-targets.ts` (2.9); `migrate.ts` options `all`, `databaseId`,
`parallel`, and the versions row; `versions.ts`: `databaseVersions(env?)` returning `{ id, kind,
state, status: 'ok' | 'behind' | 'changed' | 'ahead' | 'unreachable', missing: string[],
unknown: string[] }[]`; `hosts/index.ts` (`hostFor(host): DatabaseHost` with `create`,
`remove`), `hosts/neon.ts`, `hosts/postgres.ts`, `hosts/local.ts`, `hosts/roles.ts`
(`DATABASE_ROLES`), `hosts/regions.ts`; `create.ts`: `createDatabase(opts, deps)` with the seven
stages of 2.10.

**Commands**: `pnpm db:create`, `pnpm db:versions`, `pnpm db:migrate --all | --database <id>`.
**Stand-in**: `tools/neon-mock/server.mjs` (port in `PORTS`, started by tests that need it, not
by `dev:stack`).

**Staff API** (`packages/api-contract-admin`, `packages/server-admin/src/procedures/databases.ts`;
feature `admin.core`):

| Procedure | Permission | Input | Output |
| --- | --- | --- | --- |
| `databases.list` | `databases.read` | none | `{ rows: [{ id, kind, host, region, state, acceptsNew, maxTenants, maxBytes, tenants, sizeBytes, sizeMeasuredAt, touchedAt, schema: { status, applied, latest, migratedAt } \| null, note }] }` |
| `databases.update` | `databases.manage` | `{ id, acceptsNew?, state?: 'active' \| 'draining' \| 'disabled', maxTenants?, maxBytes?, note? }` | `{ ok: true }`; `CONFLICT` with `DATABASE_IN_USE` when disabling a database that serves tenants |

Each update writes a staff audit row (`databases.update`, before and after). The staff roles
file gains `databases.read` and `databases.manage` (role `owner`).

**Page**: `apps/admin/src/views/databases/list.tsx`, route `/databases`, menu entry; catalog
namespace `admin` keys `databases.*`.
**CI**: `.github/workflows/ci.yml` job `migrate` (2.9); `tools/checks/ci-workflow.mjs` learns
the two commands.

### 4.3 TS6C

- `packages/db/src/queue.ts`: `openQueue({ databaseId })` resolving the `dispatch` credential
  through the registry.
- `packages/jobs`: the worker and the drain pass keep a map of open queues, refreshed every 60
  seconds from `tenantDatabaseIds({ role: 'dispatch' })`; `sleep.ts` with the rule of 2.15
  (`IDLE_AFTER_MS = 600000`, platform poll 10 s); log lines `db.sleep` and `db.wake` (database id,
  reason `due` or `touched`).
- `packages/db/src/tenant-db.ts`: the throttled `database_touch` after a committed write on a
  dedicated database.
- `tools/backup`: `BACKUP_DATABASES=registry` (with `BACKUP_PLATFORM_URL`) backs up the platform
  database and every registry database of kind `shared` or `dedicated` in state `active` or
  `draining`, with the `backup` role's credential; `pnpm backup:verify --registry` fails when one
  of them has no copy younger than 26 hours.
- `packages/server-admin/src/databases/capacity.ts`: `databaseCapacityTick()` (2.12) in the admin
  cron route of T02A, hourly (cursor `databases.capacity` through `job_cursor_get/set`).

No procedure, page or tenant-visible change.

### 4.4 TS6D

**`packages/db/src/copy/`** (exported as `@erp/db/copy`; only `tools/` and tests import it):
`policies.ts` (`MOVE_POLICIES`, `catalogTables(sql)`, `comparePolicies(catalog)`), `session.ts`
(the settings of 2.19, replica mode), `bulk.ts` (`copyTable`), `catchup.ts` (`catchUpRound`),
`verify.ts` (`verifyTable`, `repairBuckets`), `switch.ts`, `move.ts` (`runMove(id, deps)`: the
state machine of 2.20 and 2.21, resumable), `hooks.ts` (`registerMoveHook`, section 10),
`plan.ts`.

**Command** `pnpm db:move` with `schedule`, `plan`, `run`, `abort`, `drain`, `list`, and
`--watch`. **KPI** `pnpm kpi:move [--gate] [--log]` (`tools/kpi/move.mjs`).
`pnpm db:online` refuses while a move is between `copying` and `switched` (2.20).

**Client API** (`packages/api-contract/src/contract/hosting.ts`, `packages/server/src/procedures/hosting.ts`):

| Procedure | Meta | Input | Output |
| --- | --- | --- | --- |
| `hosting.notice` | feature `core`, scope `tenant`, effect `read` | none | `{ windowAt: string, expectedMinutes: number \| null, state: 'scheduled' \| 'copying' \| 'ready' \| 'read_only' \| 'verifying' \| 'switching' } \| null` |

**Sweep and handler**: `hostingNoticeSweep` in the `jobs` list of `packages/server/src/cron.ts`;
`outboxHandlers['hosting.move_scheduled']` sends `hosting-move-notice` email (template in
`packages/server/src/emails/`, catalog text) to `tenantAdmins(tenantId)`.

**Shell**: a banner component in `packages/runtime` (the shell's top area), visible when
`hosting.notice` is non-null or after a `TENANT_MOVING` answer. It does not disable buttons: a
save in the window gets `TENANT_MOVING`, and the banner explains it.

**Staff API** (feature `admin.core`):

| Procedure | Permission | Input | Output |
| --- | --- | --- | --- |
| `moves.list` | `databases.read` | `{ tenantId?, state?, cursor?, limit? }` | `{ rows: [{ id, tenantId, tenantName, from, to, state, windowAt, expectedMinutes, progress: { tables, tablesDone, rowsCopied }, readOnlySeconds, error, createdAt }], nextCursor }` |
| `moves.schedule` | `databases.move` | `{ tenantId, to, windowAt, reason, noticeHours? }` | `{ id }`; `VALIDATION` with codes `same_database`, `target_not_active`, `target_full`, `target_not_empty`, `cross_region`, `too_soon`, `open_move` |
| `moves.reschedule` | `databases.move` | `{ id, windowAt }` | `{ ok: true }`; only in `scheduled`, `copying`, `ready`; a new notice is sent |
| `moves.cancel` | `databases.move` | `{ id }` | `{ ok: true }`; in `scheduled`: `aborted` at once; later and before `read_only`: marks `abort_requested` in the cursor, the runner aborts |

Each writes a staff audit row. Pages: `apps/admin/src/views/databases/moves.tsx` (route
`/databases/moves`) and a "Move to another database" action on the tenant page. Alert rule
`database.capacity` (part 11's `defineAlertRule`) raised by TS6C's capacity tick when it
closes a database, and `database.move_failed` when a move ends `failed` or abandons its window.

### 4.5 TS6E

**Command** `pnpm db:restore` with `create`, `run`, `copy-back`, `expire`, `list`
(`tools/db/restore.mjs`, copy-back in `tools/db/restore/copy-back.ts`). Part 11's `branch.ts`:
`parentTimestamp` and the registry's project id; `exportSourceFor(databaseId)` (2.27). Part 11's
deletion: its `purge` phase waits for open restores of the tenant.

**Staff API** (feature `admin.core`):

| Procedure | Permission | Input | Output |
| --- | --- | --- | --- |
| `restores.list` | `databases.read` | `{ tenantId?, cursor?, limit? }` | `{ rows: [{ id, tenantId, at, state, expiresAt, reason, createdAt }], nextCursor }` |
| `restores.get` | `databases.read` | `{ id }` | the row with `report` and its copy-back requests |
| `restores.request` | `databases.restore` | `{ tenantId, at, reason }` | `{ id }`; `VALIDATION` `at_in_future`, `at_too_old` (older than the host's restore window: 30 days on Neon's Scale plan, the registry's `provider_ref.historyDays` when set) |
| `restores.copyBack` | `databases.restore` | `{ restoreId, typeId, ids?: string[] (at most 1,000), deleted?: true, changed?: true }` (exactly one) | `{ id }` |

Page `apps/admin/src/views/databases/restores.tsx` (route `/databases/restores`). Each procedure
writes a staff audit row; the tenant's own audit log gets the copied-back changes through the
record store.

## 5. Isolation, sign-in and permissions

### 5.1 TS6A

What changes: a new schema reachable by the app roles (one function), two new platform
functions for every app role, credentials of every database in the platform database, the
first statement of every tenant transaction, and the database a new tenant lands in. Sign-in
does not change. Tenant permissions do not change.

Attack cases (K1, `packages/server/test/isolation/hosting.test.ts` and
`packages/db/test/hosting/enter.test.ts`):

1. A tenant with a `moved` row is refused for `erp_client` and `erp_admin`, read and write, in
   the old database; `getTenantDb` then reaches the new database and reads only its rows.
2. A database id passed to `hosting.enter` that is not the database's own is refused
   (`DATABASE_MISMATCH`) before any row is read; the same through `tenantDbFor` with a registry
   entry whose URL points at the other database.
3. `incoming` and `restored` rows refuse every app-role transaction.
4. `read_only` refuses every write and allows reads; a write that began before the flip ends
   before the mover's exclusive lock is granted (two connections, a held transaction).
5. No row is inserted by a read, nor while `hosting.settings` has no `database_id`, nor over an
   existing row.
6. `erp_client` and `erp_admin` get `42501` on `select`, `insert`, `update`, `delete` of
   `hosting.tenants` and `hosting.settings`, and on `hosting.set_state`.
7. `database_endpoint` as `erp_client` returns the `client` row only; as `erp_admin` the
   `admin` row only; both get `42501` selecting `platform.database_credentials`.
8. A sealed value copied to another `(database, role)` row does not open (AAD); a value sealed
   under a removed key does not open.
9. Placement: two concurrent inserts naming one empty dedicated database: one keeps it, the
   other is placed elsewhere or refused; a `draining`, `disabled` or full database never gets a
   new tenant.
10. Two ids that resolve to one database: `pnpm db:migrate` stops with `DatabaseIdentityError`.

K2: no change. The reviewer (Fable, independent) reads the two migrations, `seal.ts`,
`registry.ts`, `tenant-db.ts`, and checks: `session_user` (not `current_user`) in
`database_endpoint`; `hosting.enter` cannot be made to insert for another tenant (the tenant it
sets is the one it checks); the retry cannot loop or run the caller's function twice; no URL or
password reaches a log line, an error message or an API answer; the lazy rule of 2.4 holds for
every route a stale cache can produce.

### 5.2 TS6B

Changes: databases created with roles by code; the staff console can change registry settings.
Attack cases: a database created by `db:create` passes `assertSafeDbRole` for client and admin
and the frozen role tests' attribute checks (run against it in the test); `erp_client` on a
created database holds exactly what it holds on `main` (the comparison of tenancy §1.2 run
against both); `databases.update` refuses `disabled` for a database serving a tenant; staff
without `databases.manage` get `FORBIDDEN` (staff matrix); no procedure returns a credential (a
test greps every answer for `postgres://` and the seal prefix `v1.`). Review (Fable): role
creation SQL, `DATABASE_ROLES`, credential handling in `create.ts` and the Neon adapter.

### 5.3 TS6C

Changes: the worker opens a queue per registry database with the `dispatch` credential; the
API calls `database_touch` after a write; the capacity tick connects to every database as
`erp_admin` and reads only `pg_database_size` (no tenant table). Cases: the worker never opens a
queue on a `restore` database; `database_touch` changes only `touched_at` of a `dedicated` row
(a test calls it for a shared id: no change); a sleeping database's pointers are all run after
the wake (none lost, KDB9); the capacity tick's SQL touches no table of schema `tenant` (a test
runs it with a statement log). Review: opus (no change to isolation rules; the dispatch
credential path was reviewed in TS6A).

### 5.4 TS6D

Changes: a tool writes every tenant table of one tenant in another database; the platform's
`database_id` changes; a new client procedure; a new email to tenant admins.

Attack cases (`packages/server/test/isolation/hosting-move.test.ts`, `packages/db/test/copy/*`),
with canary tenants B in the source and C in the target:

1. After a move of A, B and C have the same per-table counts and bucket sums as before (no row
   of a neighbour read into the copy or changed).
2. The copy engine run with a forged batch holding a row of B is refused by `WITH CHECK`
   (`42501`) and the move fails without writing.
3. During `read_only`, every write of A through the API answers `TENANT_MOVING`; B's writes on
   the same database succeed; A's reads succeed.
4. Before the switch, an app request routed to the target (a forged routing) is refused
   (`incoming`).
5. After the switch, every app role is refused for A in the source; a process with a stale
   route reaches the target through the retry.
6. Abort leaves no row of A in the target and C untouched; cleaning removes A only from the
   source and keeps the `moved` row.
7. `hosting.notice` answers for the caller's tenant only (no input carries a tenant).
8. `tenant job on.hosting.move_scheduled`: the email goes to A's admins only, and only for A's
   move.
9. `hostingNoticeSweep` writes the notice event into the move's tenant only.
10. Staff matrix: `moves.schedule`, `moves.reschedule`, `moves.cancel` need `databases.move`;
    `moves.list` needs `databases.read`.

K1 grows by the procedure `hosting.notice` (a case named `hosting.notice: …`) and the job case.
Review (Fable): the copy engine (tenant set on every transaction, replica mode confined to the
target's write transactions, no statement built from table data), the switch order, the lock
protocol of the window, the cleaning.

### 5.5 TS6E

Changes: a database holding one tenant's past data; staff-triggered writes into a live tenant
with `systemPolicy()`. Attack cases: the restore database holds rows of the requested tenant
only (canary: every tenant table scanned for another tenant id: 0 rows); its hosting row is
`restored` and every app role is refused there; copy-back writes only into the restore's tenant
and only the selected type and ids; a copy-back request naming a type or ids of another tenant
changes nothing (ids are looked up in the restore's tenant only); the branch is deleted at the
end, also after a failure (`finally`); staff without `databases.restore` get `FORBIDDEN`; the
report holds ids and counts only (a test fails if any value of a canary field appears in
`report`). Review (Fable): the restore command, the copy-back file, the change to permissions
§6.1.

## 6. Frozen contract clauses changed

Each change gets its `- CONTRACT` line in `docs/DECISIONS.md` (`pnpm contract:record`), and
the step that changes it has an independent review report.

### 6.1 TS6A

- **`docs/contracts/tenancy.md` §1.4**, append to the `erp_client` list: "`hosting`: `USAGE` on
  the schema and `EXECUTE` on `hosting.enter` (S6)." The new functions go into
  `packages/db/test/client-role.extras.json` (not frozen); `client-role.allow.json` does not
  change.
- **§1.7**, append: "`erp_admin` holds no privilege on `platform.database_credentials`; it reads
  its own credential through `platform_api.database_endpoint` like every role (S6)."
- **§3**, the sentence "`platform.databases` holds the row `main`" becomes "`platform.databases`
  holds the row `main` and any further tenant databases, with the columns of
  `docs/ARCHITECTURE.md` section 3 (S6)". The `provision_tenant` row: "`database_id = 'main'`
  and that database's region" becomes "`database_id` from the placement rule of the trigger
  `platform.tenants_place` (with only `main` accepting, `main`) and that database's region".
  Two rows added: `databases_list()` and `database_endpoint(database_id text)` as in 3.1.
- **§4.1**, appended after the description of `read`: "The pool is chosen by
  `platform.tenants.database_id`; its URL comes from the environment, else from the sealed
  credential of the registry (`platform_api.database_endpoint`). For the client and admin roles
  the first statement also calls `hosting.enter(tenant, database id, write)`, which refuses a
  tenant the database does not serve (`TenantMovedError`, `TenantNotHostedError`), a write while
  it is read-only (`TenantMovingError`), and a database whose own id differs
  (`DatabaseMismatchError`). On `TenantMovedError` and `TenantNotHostedError` the tenant's
  database is looked up again and the transaction runs once more if it changed."
  `tenant-context.test.ts` passes unchanged (the test creates its tenants by `createTestTenant`
  and reads; `enter` lets them through).

### 6.2 TS6B, TS6C

TS6B: none expected. TS6C: tenancy §3, one row added: `database_touch(database_id text)` (3.4).

### 6.3 TS6D

- **tenancy §3**, three rows added: `tenant_move_notice`, `tenant_moves_due_notices`,
  `tenant_move_notice_sent` (3.5).
- **tenancy §8**, append: "`pnpm db:online` refuses to start while a move of a tenant database
  is between `copying` and `switched` (S6)."

### 6.4 TS6E

- **`docs/contracts/permissions.md` §6.1 and §6.2**: `tools/db/restore/copy-back.ts` added to the
  files that may import `@erp/records/system`, and to `system-importers.allow.json` (seven
  entries). Reason: copying a record back must pass through the record store (2.26) and is a
  staff action on the tenant's request, recorded in both audit logs.

## 7. What people using the app notice

| Track | Who | What | How it is kept small |
| --- | --- | --- | --- |
| TS6A | nobody | nothing; `TENANT_MOVING` never appears without a move | the hosting call is in the existing first statement (KDB1) |
| TS6B | staff | a "Databases" page; releases wait for every database to migrate | migrations run four databases at a time |
| TS6C | a tenant with a dedicated database | the first click after a long idle time can take about a second longer while the database wakes | only dedicated databases sleep, after 10 idle minutes |
| TS6D | the moving tenant | an email at least 48 hours before; a banner from 24 hours before; read-only for minutes at the announced time; lists reload once afterwards (the change feed starts over) | catch-up while working; the window holds only the last round and the check; nobody is signed out; other tenants notice nothing (KDB7) |
| TS6D | every tenant of the first database, once | when the platform gets its own project, each tenant is moved once, with its own notice | spread over a day or more, at quiet hours |
| TS6E | a tenant that asked for a restore | records copied back appear as edits by staff, "restored from a copy of <time>", in the record history | only the records chosen |

`docs/plan/BUILD_ORDER.md` already says "moving a tenant … makes that one tenant read-only for
minutes during the switch, announced in advance". Nothing else.

## 8. Stand-ins and owner work

| What is missing | Stand-in | Line for `docs/HUMAN_TODO.md` |
| --- | --- | --- |
| A key to seal credentials | tests generate one | "Before the first database with stored credentials: generate 32 random bytes (`openssl rand -base64 32`), set `DATABASE_SECRET_KEYS=k1:<value>` in both Vercel projects and as a GitHub Actions secret. Keep a copy in the password manager: without it the stored credentials cannot be opened." |
| Neon API key with project creation | `tools/neon-mock` | "For `pnpm db:create --host neon`: a Neon API key of the organization (`NEON_API_KEY`); check the project limit of the plan (open question E3) and ask Neon for more before it is near. Then run `pnpm test:live` for `packages/db/test/live/neon.live.test.ts`." |
| `main`'s host details | `host` = `postgres` | "Run `pnpm db:databases set --id main --host neon --provider-ref '{\"projectId\":\"<id>\"}'` once (branches for exports and restores)." |
| Replica mode for the migrator on the host | granted by `pnpm db:setup` locally | "On each hosted database, as the owner role: `grant set on parameter session_replication_role to erp_migrator;` Check Neon's documentation that its owner role may grant it; if it may not, ask Neon support, because moves need it." |
| A host with a Canadian region | `--host local` | "When the first tenant requires Canadian hosting: create an Amazon RDS for PostgreSQL 16 instance in `ca-central-1` (smallest size that fits, encrypted, automated backups 30 days), an empty database, and run `pnpm db:create --host postgres --region ca --kind dedicated --id <id> --owner-url-stdin`." |
| A place to run long commands | the operator's terminal | "Moves and restores run with `pnpm db:move run --watch` and `pnpm db:restore run` from a machine with the migrator credentials, like `pnpm db:online`." |
| When to give the platform its own project | — | "At about 2,000 tenants or 1 TB in `main`, or before the first dedicated database is sold: follow `docs/RUNBOOK.md`, 'Give the platform database its own project'." |

Vendor details written from memory, each step's builder checks the vendor's documentation where
it can be reached and otherwise keeps the stand-in and adds the line above: the Neon API paths
and fields (`POST /api/v2/projects` with `project.region_id`, `pg_version`,
`default_endpoint_settings.suspend_timeout_seconds`; `DELETE /api/v2/projects/{id}`; branches with
`parent_timestamp`), that roles made through Neon's API join its administrative role, the
pooled host name form (`-pooler`), whether Neon's owner may grant `SET` on
`session_replication_role`, and Amazon RDS's settings.

## 9. Tests and measurements

Suites: `pnpm test` (all new tests use target `test` or `multi`); `pnpm test:split` (the
existing three-database run stays green); `pnpm test:e2e` (TS6B `e2e/admin/databases.spec.ts`;
TS6D `e2e/hosting-move.spec.ts`, `e2e/admin/moves.spec.ts`; TS6E `e2e/admin/restores.spec.ts`);
`pnpm test:a11y` for the new pages; `pnpm test:live` for Neon (skipped without a key).

KPIs:

| KPI | Target | Command | Track |
| --- | --- | --- | --- |
| K1 | 0 leaks; every tenant table and procedure covered; the cases of section 5 | `pnpm kpi:k1 --gate` | all |
| K2 | 100 % | `pnpm kpi:k2 --gate` | all |
| K3 | not worse than at the start | `pnpm kpi:k3` | TS6A, TS6C |
| K4 | 0 failed of at least 5,000 during an upgrade | `pnpm kpi:k4 --gate` | every track (migrations) |
| KDB1 | 0 extra statements per tenant transaction (the hosting call rides the first statement) | `pnpm test packages/db/test/hosting/round-trips.test.ts` | TS6A |
| KDB2 | 100 % of the hosting matrix (states × roles × read/write) | `pnpm test packages/db/test/hosting` | TS6A |
| KDB3 | `db:migrate --all` brings 12 local databases to `ok`; `db:versions --gate` exits 1 when one is behind | `pnpm test packages/db/test/migrate/all.test.ts` | TS6B |
| KDB4 | a dedicated database from `db:create` (local and Neon stand-in) is `active` and safe in under 60 s | `pnpm test packages/db/test/hosts` | TS6B |
| KDB5 | after a move under write load: 0 differing rows (counts and every bucket sum), neighbours unchanged | `pnpm kpi:move --gate` | TS6D |
| KDB6 | read-only window at most 300 s for a tenant of 1,000,000 records on the build machine | `pnpm kpi:move --gate` | TS6D |
| KDB7 | during a move: 0 failed requests of other tenants of at least 5,000; 0 failed reads of the moving tenant; its writes refused only inside the window | `pnpm kpi:move --gate` | TS6D |
| KDB8 | a restored copy holds 0 rows of other tenants; records copied back equal the copy | `pnpm test packages/db/test/restore tools/db/test/restore` | TS6E |
| KDB9 | a dedicated database with no activity gets 0 queries from the worker after 10 idle minutes; a touch wakes it within 10 s | `pnpm test packages/jobs/test/sleep.test.ts` | TS6C |
| KDB10 | 0 credentials in logs, errors and answers of the new commands and procedures | `pnpm test packages/db/test/registry/no-leak.test.ts` | TS6A, TS6B |

`pnpm kpi:move` seeds a tenant of 1,000,000 records into `multi`'s `main` with the perf seed's
generator (`tools/perf/seed.ts`, its tenant-size option), two canary tenants, runs a load of
reads and writes for all three for the whole move (the load generator of `pnpm kpi:k4`), moves
the big tenant to `b` with `--now`, and reports the window, the verification result, the
neighbours' sums and the request counts. With `--log` it appends a row to `docs/KPI_LOG.md`.

Acceptance commands per track are in the specs (`pnpm accept:run --only <suites> --strict`,
the suites each track adds to `tools/accept/suites.json`).

## 10. Interfaces other parts rely on

### 10.1 For part 31, TS7B (second region: North America)

- **Regions.** `platform.databases.region` is free text; today `eu`; TS7B adds `na` (and the
  Canadian dedicated databases use `ca`). `packages/db/src/hosts/regions.ts` maps a region to
  the Neon region id; TS7B adds `na`.
- **Placement.** The trigger `platform.tenants_place` places a new tenant in region
  `coalesce(new.region, <region of new.database_id>)`. To place a tenant in North America,
  TS7B's signup sets `new.region = 'na'` (through whatever `provision_tenant` body is current);
  the trigger picks an accepting shared database there, or raises `NO_DATABASE`.
- **Registry and connections.** `listDatabases()`, `tenantDatabaseIds({ region, kinds,
  states, role })`, `databaseUrl(id, role)`, `openTenantPool(id, role)`, `tenantPool(id, role)`
  (sync, warm cache); credentials per role in `platform.database_credentials`, readable only
  by the role itself through `platform_api.database_endpoint`. A regional deployment holds
  `DATABASE_SECRET_KEYS` and reaches only the databases of its region by filtering
  `tenantDatabaseIds({ region })`.
- **Creating databases.** `pnpm db:create --region na --host neon --kind shared|dedicated`
  once the region is in `regions.ts`.
- **Moves across regions.** `registerMoveHook({ name, crossRegion?: boolean, preflight?(move,
  ctx), beforeSwitch?(move, ctx), afterSwitch?(move, ctx) })` in `@erp/db/copy`. A move whose
  target is in another region is refused while the tenant has stored file objects, unless a
  registered hook has `crossRegion: true`; TS7B registers one that copies the tenant's file
  objects between regional buckets in `beforeSwitch` (verified by content hash) and deletes the
  old ones after the cleaning. `move` carries `{ id, tenantId, from: DatabaseEntry, to:
  DatabaseEntry }`; `ctx` carries `log` and a `signal`. The switch sets
  `platform.tenants.region` to the target's region.
- **The hosting check** is per database and needs nothing regional: a regional API that routes
  to a database of another region gets `DATABASE_MISMATCH` only if the registry is wrong.
- **Sessions and entitlements** stay in the platform database here; their copy per region is
  TS7B's.

### 10.2 For part 31, TS7A (standby copy in a second region)

- **Every database to protect**: the platform database (`PLATFORM_DATABASE_URL`) plus
  `tenantDatabaseIds({ kinds: ['shared', 'dedicated'], states: ['active', 'draining'] })` with
  the migrator or backup credential. Restore databases need no standby.
- **Migrations on the standby first**: `migrationTargets(env)` in
  `packages/db/src/migrate-targets.ts` is the one ordered list `pnpm db:migrate --all` follows;
  TS7A inserts each standby before its primary there. `hosting.settings.database_id` is
  replicated with the data, so a standby carries its primary's id and a switch-over keeps ids;
  the switch-over replaces the registry credentials (`pnpm db:databases set-credential`) or the
  environment URLs.
- After a switch-over, part 6's `pnpm feed:reset -- --all` (unchanged).

### 10.3 For tracks merged before or after these

- **T02A (job worker).** `DbRole` gains `'dispatch'` there; the registry takes the role as a
  string, so `databaseUrl(id, 'dispatch')` works whichever merges first. `erp_dispatch` gets
  `EXECUTE` on `databases_list` and `database_endpoint` in `3000` if it exists; if T02A merges
  after TS6A, T02A's track adds the grant in a migration of its own block (a test in TS6A,
  `packages/db/test/registry/grants.test.ts`, fails for an `erp_*` login role without it).
- **T12H (`erp_ops`).** The same for `erp_ops`, plus `USAGE` on schema `hosting` and `EXECUTE` on
  `hosting.enter` in every tenant database, and `'ops'` skips nothing in `inTenantTransaction`
  (only `'migrator'` skips the hosting call). `erp_admin` stops calling `enter` when it stops
  reaching tenant data.
- **T01C (nightly copies).** `BACKUP_DATABASES=registry` (TS6C); the `backup` role's credential
  is a registry row like any other; `DATABASE_ROLES` gets its line from whichever of T01C and
  TS6B merges second.
- **T06A (change feed).** `tenantDatabaseIds()` is defined by TS6A in `registry.ts`. If T06A
  merged first with its own environment-based `tenantDatabaseIds()`, the TS6A builder keeps the
  name and replaces the body with the registry; `readFeedHeads` and `expireFeed` switch to
  `openTenantPool`. TS6D relies on part 6 section 10.4 (change log, horizon, epoch table).
- **T11A, T11B, T11D, T11F.** Their loops over `platform.databases` keep working; they should
  call `tenantDatabaseIds()` (kinds `shared`, `dedicated`) so restore databases are skipped. TS6E
  makes that change where it finds a raw read of `platform.databases`. TS6D relies on the owner
  functions `tenant_fn.purge_order` and `tenant_fn.purge_tenant_batch`, called on the database it
  names (2.21), not on `purgeTenantBatch`; TS6E on `branch.ts`, `snapshotTenantDb`,
  `exportSourceFor`, and the deletion's `purge` phase.
- **Any later tenant table**: one line in `MOVE_POLICIES` (`packages/db/src/copy/policies.ts`),
  or the policies test fails (`CHAIN.md` rule 10). A table outside schema `tenant` with a
  `tenant_id` column counts too.
- **Any later login role**: a line in `DATABASE_ROLES` (`packages/db/src/hosts/roles.ts`), or the
  roles test of TS6B fails.

### 10.4 Assumed about parts not built yet

- Part 6 (T06A): `tenant.change_log (tenant_id, …, txid)` with an index `(tenant_id, txid)`;
  `tenant.change_feed_epoch`; a horizon readable as part 6 section 2 says; the migrator writes
  no change-log row. If a name differs, TS6D follows the code.
- Part 11 (T11F): the owner functions `tenant_fn.purge_order()` and
  `tenant_fn.purge_tenant_batch(tenant, table, limit)` (a move never calls `purgeTenantBatch` of
  `@erp/db`, which acts in the tenant's current database, 2.21),
  `branch.ts` creating and deleting a Neon branch with a read-only endpoint, the deletion's
  phases. Part 11 (T11A): dated parents in schema `tenant`, their parts elsewhere.
- Part 2 (T02A): a rebuild for one tenant; if `pnpm jobs:rebuild` has no tenant option, TS6D
  adds `--tenant <id>` to it.
- Part 3 (T03): the record store restores a deleted record (event `record.restored`). If no
  restore exists when TS6E is built, copy-back of a deleted record is reported `not_supported`
  and the rest works.
- Part 1 (T01A): `tenantAdmins(tenantId)`, the `deploy` job that needs `migrate`.

## 11. Corrections

- **Split and needs.** `autobuild/tracks.json` has one track, TS6, 10 steps, needing T06A, T11A,
  T11F. The work is 60 steps in five tracks:
  - **TS6A** (13 steps), needs nothing that is not merged: it can start today.
  - **TS6B** (11), needs TS6A.
  - **TS6C** (8), needs TS6A, T02A, T01C.
  - **TS6D** (18), needs TS6A, T02A, T06A, T11A, T11F (T01A through T06A).
  - **TS6E** (10), needs TS6B, TS6D, T11F.
  TS6B and TS6C run beside each other and beside TS6D. TS6D does not need TS6B: its tests use the
  `multi` target and a production target can be registered by hand.
- **Shared files** where two of these tracks add lines: `packages/db/src/registry.ts` (TS6A
  creates; TS6B, TS6C add), `packages/db/src/tenant-db.ts` (TS6A, TS6C), `packages/db/src/migrate.ts`
  (TS6A, TS6B), `packages/db/src/index.ts`, `packages/db/src/contract.ts`,
  `packages/db/src/platform-api.ts`, `packages/db/test/client-role.extras.json` (TS6A, TS6C,
  TS6D), `packages/api-contract-admin/src/contract.ts` and `roles.ts` (TS6B, TS6D, TS6E),
  `packages/server-admin/src/procedures/index.ts`, `apps/admin/src/router.tsx` and the admin
  menu (TS6B, TS6D, TS6E), `packages/server-admin/src/databases/` (TS6C creates, TS6D adds the
  alert rules), `tools/neon-mock/server.mjs` (TS6B, TS6E), `tools/db/lib.mjs` (TS6A),
  `.env.example`, `package.json` scripts, `tools/accept/suites.json`, the catalogs,
  `docs/contracts/tenancy.md` (TS6A, TS6C, TS6D), and the shared documents (added lines only).
- **Part 31's needs.** TS7B needs TS6A, TS6B and TS6D (regions in the registry, databases
  created in North America, moves with the hook of 10.1), not TS6 as one track. TS7A should also
  need TS6A and TS6B (the list of every database and the ordered migration targets of 10.2);
  today it needs only T02A and T01C.
- **The platform database's own project** (`docs/plan/BUILD_ORDER.md`, "design items that had
  no group") is done by draining `main`, not by moving the platform schemas (2.24).
- **Decision 004's "refuse a build older than its databases"** is reported, not enforced
  (2.9).
- **`docs/plan/DATA_MODEL.md`** names `tenant_database` and `tenant_placement`; the built names are
  `platform.databases` (extended) and `platform.tenants.database_id` with
  `platform.tenant_moves` as history. The documents step of TS6A says so in
  `docs/ARCHITECTURE.md`; `DATA_MODEL.md` is a plan document and is left as it is.
- **Known cost**: the hourly loops of parts 6 and 11 wake a sleeping dedicated database for a
  few minutes each hour (2.15). A later small track can teach them to skip a sleeping database.
- **`autobuild/audit/code-facts-and-contracts.md`** says S6 changes tenancy §4.1 and §9. §9 does
  not change (the `multi` target is separate, 2.8); §1.4, §1.7, §3 and §8 do (section 6).
