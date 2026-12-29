# Part 31: the standby copy in a second region, and the North American region (S7)

Group S7 of `docs/plan/ROADMAP.md`, both parts, one of the groups that wait for a trigger
(`docs/plan/BUILD_ORDER.md`, "Groups that wait for a trigger"). Written 8 December 2026 for the
unattended build. Migration numbers `3100` to `3199` (`autobuild/CHAIN.md`, rule 1); requirement
ids `Q31.<n>`; KPI ids `KSB1` to `KSB6` (standby) and `KRG1` to `KRG9` (regions).

The part is six tracks. Each has its own spec under `autobuild/specs/<id>/SPEC.md`.

| Track | What | Needs | Steps | Migrations | Sections here |
| --- | --- | --- | ---: | --- | --- |
| TS7A | The standby engine: continuous copy of each database named by the environment, lag watch, switch-over and switch-back, the hosting switch, the rehearsal | nothing unmerged | 13 | platform `3100`, tenant `3101` | 2.1 to 2.12, 3.1, 4.1, 5.1 |
| TS7D | Signed messages between the control plane and the regions (a package that stands alone) | nothing unmerged | 4 | none | 2.21, 4.2, 5.2 |
| TS7C | The standby for every registry database; the worker and the files join the switch-over | TS7A, TS6A, TS6B, T02A, T03 | 7 | platform `3105` | 2.13, 2.14, 3.2, 4.3, 5.3, 6.1 |
| TS7B | North America: regions as data, region at signup, the region guard, loops per region, hostnames on the region's hosting project, the second deployment | TS6A, TS6B, T01A, TS7A | 11 | platform `3110`, `3111` | 2.15 to 2.20, 3.3, 4.4, 5.4, 6.2 |
| TS7E | The split between the control plane and the regions: copies in the region, signed delivery within a minute, hourly reconciliation, sessions checked in the region, usage sent back | TS7B, TS7D | 13 | platform `3120`, `3122`, tenant `3121` | 2.22 to 2.30, 3.4, 3.5, 4.5, 5.5, 6.3 |
| TS7F | Across regions: a tenant moved to another region with its files; export and deletion that know regions | TS7E, TS6D, T03, T11F | 8 | none | 2.31, 2.32, 4.6, 5.6 |
| TS7G | Messages of Meta reach the region that serves the company (finding TS7B-F2); its spec `autobuild/specs/TS7G/SPEC.md` is the design | TS7E | 7 | one platform table | 2.18 |

No online step: nothing that exists is converted. Every table added is new, and every column
added has a default.

Words used below:

- The **control plane** is the platform database and the code that manages all tenants
  (signup, billing, staff console). It runs in the EU (`CONTROL_PLANE_REGION = 'eu'`).
- A **region** is where tenants' databases and the programs serving them run: `eu` and, with
  this part, `na`. A **database region** is the `region` of a registry row (`eu`, `na`, and
  `ca` for a dedicated database at a Canadian host); its **serving region** is the region whose
  programs serve it (`ca` is served by `na`).
- A **regional deployment** is a hosting project whose `APP_REGION` is not the control plane's
  region. The EU deployments are **local**: they read the platform database directly, as today.
- The **primary** is the database the platform writes to; its **standby** is a database at
  another host, in another region, kept up to date by PostgreSQL's logical replication (the
  primary sends every row change; the standby applies it). A **pair** is a primary with its
  standby. The **lag** is how far the standby is behind, in seconds.
- **Switch-over** points the platform at the standby. **Disaster** mode is used when the
  primary is lost; **planned** mode when both are healthy (switching back, rehearsals).
- A **fence** stops the application roles from connecting to a database.
- The **home database** of a region is the shared tenant database of that region that also
  holds the region's copies (`REGION_HOME_DATABASE`).
- An **envelope** is one signed message between the control plane and a region.

## 1. What this part delivers

**Standby (TS7A, TS7C).** Every production database gets a standby at another PostgreSQL 16
host, given only by connection strings, so the owner can choose where it lives later (open
question D10). The standby is fed by logical replication, migrations reach it first, a watcher
running next to it measures the lag every ten seconds and stops sending its heartbeat to the
uptime service when the copy falls more than a minute behind. One command switches the
platform over: it fences what is left of the old primary, detaches the copy, advances the
sequences, opens the standby to the application roles, rewrites the database settings of every
hosting project and redeploys them in the hosting region next to the standby, with no DNS
change; then it runs the commands that rebuild disposable state (the job queue, the change
feed). Another command switches back after the old side is rebuilt as the new standby. A
rehearsal on the build machine times both against the targets, and the procedure is written in
`docs/RUNBOOK.md` for the timed rehearsal on staging and then twice a year. TS7A does this for
the databases the environment names (today one database holding everything); TS7C extends it to
every database of the registry of S6, stores the standby credentials sealed like the registry's,
makes `pnpm db:migrate --all` migrate each standby before its primary, and adds the job worker
and file storage to the switch-over. Everything stays switched off until the owner sets the
variables.

**North America (TS7B, TS7D, TS7E, TS7F).** Regions become data (`platform.regions`). A new
tenant chooses its region at signup when more than one is open; it is placed in a database of
that region by S6's placement trigger. A second hosting project serves North America; each
tenant hostname is attached to the hosting project of its region, so requests reach the right
region without a router in front. A regional deployment serves only tenants of its region and
runs its scheduled work only for them. The control plane keeps the tenant list, billing, sign-in
identities and the staff console in the EU; each region keeps a copy of what it needs on every
request (hostnames, tenant state, entitlements, billing stage, members, sessions) in its home
database, refreshed by signed messages delivered within about a minute and reconciled every
hour, and sends usage and session activity back every hour. A signed-in user of a North
American tenant keeps working when the EU is unreachable. A tenant can move between regions
with its files; export and deletion store and remove data in the tenant's own region.

**Stays out.** Choosing where the standby lives (D10) and creating any hosted resource. Read
traffic on the standby (it serves nothing until a switch-over). Automatic switch-over: it is
started by hand, because a wrong automatic switch splits the platform in two. A router in
front of the hosting provider (2.17). Copies of the template library and of member management
screens in the region beyond what the request path reads (2.27). A staff console per region:
the staff console stays in the EU and reaches North American databases through the registry
until F12 (T12H) takes that reach away; a regional executor of staff operations is a later
improvement (section 11). A tenant-facing screen for regions. The Canadian region as a
hosting region: Canadian tenants have a dedicated database at a Canadian host (S6) served by the
North American programs.

## 2. Design decisions

### TS7A: the standby engine

#### 2.1 Logical replication of whole databases, built as a tool

Decided by the roadmap, decision 005 ("Standby copy in a second region") and decision 025
(section 4): logical replication, migrations on the standby first, an alert past one minute,
one switch-over command, one switch-back command, a timed rehearsal, any PostgreSQL host.

Choice: the engine is a tool, `tools/standby/`, run by the operator and by a small watcher
process, like `tools/backup/` (T01C). Tools may use the `postgres` driver directly
(`tools/checks/db-access.mjs` checks `apps/**` and `packages/**` only). No request path changes,
so the standby costs the running app nothing. Rejected: physical streaming replication (it
needs the same host and superuser access to the server's files, which a managed host does not
give, and it cannot cross from Neon to another host); Neon's read replicas (same region only,
decision 005); a copy written by the application (every write path would change).

#### 2.2 Which tables are copied

A publication on the primary, `erp_standby`, lists tables explicitly, owned by `erp_migrator`
(which owns every table). Rejected: `FOR ALL TABLES` and `FOR TABLES IN SCHEMA`, which need a
superuser that a managed host does not give.

`standbyTables(sql)` (`tools/standby/tables.mjs`) lists every ordinary and partitioned table
of the database that is not a partition, minus `STANDBY_SKIP`:

| Skipped | Why |
| --- | --- |
| `meta.schema_migrations` | the standby is migrated by itself, first (2.4); copying the rows would collide |
| `standby.state` | each side keeps its own role (3.1) |
| every table of schema `pgboss` | the job queue is disposable and rebuilt after a switch (decision 016); pg-boss also makes partitions at run time |
| `jobs.due`, `jobs.workers` | pointers and worker heartbeats, rebuilt or rewritten after a switch (part 2, 2.12) |

Names that do not exist are ignored, so the list works before and after T02A merges. The
publication is created `with (publish_via_partition_root = true)`: a partitioned table (part
11's dated logs) is published through its parent and its rows land in the standby's matching
part. Every published table must have a primary key (or `replica identity full`), because
updates and deletes are matched by it; `checkPublishable(sql)` lists those that have none, and
`standby:init` and the tables test refuse them (KSB4). That check grows (`CHAIN.md` rule 10):
a later table without a key fails it.

#### 2.3 The roles

Logical replication needs, on the primary, a login with `REPLICATION` that can read every row
under forced row-level security, and on the standby a subscription owner that may write every
table without row-level security getting in the way (PostgreSQL refuses to replicate into a
table whose row security applies to the applying role). One role name serves both sides:

- `erp_replicator` on the primary: `LOGIN REPLICATION BYPASSRLS`, member of `pg_read_all_data`
  (it also reads sequences), `EXECUTE` on `standby.beat()`.
- `erp_replicator` on the standby: `LOGIN BYPASSRLS`, member of `pg_create_subscription`,
  `pg_read_all_data`, `pg_write_all_data`, `pg_monitor`; `CREATE` on the database. The
  subscription is created by it with `run_as_owner = true`, so rows are applied as this role
  and not as the table owner (`erp_migrator`, which is bound by forced row security).
- `erp_migrator` on both, as today, plus membership of `pg_signal_backend` on the primary, so
  the fence can end application connections (2.7).

The tool creates no role. `pnpm standby:check` (`checkRoles`) reads the attributes on both
sides and stops with a message naming what is missing, like `tools/backup` does for
`erp_backup`. Locally the test clusters create them (2.11); at a host the owner's admin role
does (section 8). The new credential is powerful (it reads every tenant); it is held only by
the watcher's environment and the operator's, never by a hosting project, and the tool never
prints it (KSB5).

#### 2.4 Migrations reach the standby first

Logical replication does not copy changes of structure. A primary that has a column the
standby lacks stops the copy. So every migration runs on the standby before its primary.

Choice: `pnpm standby:migrate` (`tools/standby/migrate.mjs`): for each pair it runs `migrate()`
of `@erp/db` against the standby, then against the primaries (one ordinary `migrate()` call
with the process environment), then `standbySync` (2.5). Without `STANDBY_URLS` it is exactly
`pnpm db:migrate`. `pnpm db:migrate` itself refuses to run while `STANDBY_URLS` is set (message:
"a standby is configured: run pnpm standby:migrate, which migrates it first"), so the order
cannot be skipped by habit. CI's `migrate` job calls `pnpm standby:migrate`, with the secrets
`STANDBY_URLS` and `STANDBY_REPLICATOR_URLS` when the owner sets them. Rejected: hooking the
standby into `migrate()` in `packages/db` (TS6B rewrites the target list there; TS7C inserts the
standbys into it once the registry exists, 2.13).

#### 2.5 Keeping the standby in step

`standbySync(pair)` (`tools/standby/sync.mjs`), run by `standby:migrate` after the primaries, by
`standby:init`, and by the watcher every hour:

1. **Parts.** For each partitioned parent in the publication, parts present on the primary and
   missing on the standby are created there (`create table <part> partition of <parent> <bound>`,
   the bound read with `pg_get_expr(relpartbound, oid)`); parts missing on the primary are
   dropped on the standby (part 11's maintenance dropped them after archiving). Only partitions
   of published parents are touched. Part 11 makes parts ahead of time, so an hourly pass is
   in time; a row that finds no part stops the copy and the watcher reports it.
2. **Tables.** Tables of `standbyTables` missing from the publication are added
   (`alter publication erp_standby add table …`), then the subscription is refreshed
   (`alter subscription … refresh publication with (copy_data = true)`), which copies the rows
   a new table already holds.
3. **Sequences.** Logical replication does not copy sequence values. Each `last_value` of
   `pg_sequences` on the primary is set on the standby when larger (`setval`). The switch-over
   adds a margin (2.7).

#### 2.6 Lag, health and the alert

`pnpm standby:watch` (`tools/standby/watch.mjs`) runs next to the standby (a small container,
`tools/standby/Dockerfile`; where is the owner's choice, section 8). Every 10 seconds it calls
`standby.beat()` on each primary (as `erp_replicator`), which increments `standby.heartbeat.seq`
and sets `beat_at = clock_timestamp()`; the row is replicated. Every 60 seconds it reads, per
pair: the newest `beat_at` on the standby (the standby holds every change made up to it), the
subscription state (`pg_stat_subscription`, `pg_subscription.subenabled`), the slot on the
primary (`pg_replication_slots`: `active`, `wal_status`, retained bytes), migrations the standby
lacks, tables missing from the publication. Lag is `now() - beat_at` minus the beat interval,
floored at 0.

`standbyStatus(pair)` returns `{ name, state, lagSeconds, dataUpTo, slot: { active,
walStatus, retainedBytes }, behind: string[], unpublished: string[] }`, `state` one of
`streaming`, `copying` (initial copy running), `disabled` (stopped by an error, 2.8), `broken`
(slot or subscription missing), `unreachable`. When every pair is `streaming` with lag at most
`STANDBY_LAG_LIMIT_SECONDS` (60), the watcher calls `STANDBY_HEARTBEAT_URL`; the uptime service
(Better Stack, part 1) alerts when the heartbeat stops for 2 minutes. Log lines (JSON, no
secret): `standby.status` every minute, `standby.lag_high`, `standby.broken`.

Rejected: lag from `pg_stat_replication` alone (bytes, not seconds, and readable only with
monitoring rights on the primary); an alert rule in the admin app (the admin app runs in the
region that is being protected against, and part 11's alerts are not a need of this track);
a staff page (the standby is operated by commands, like the nightly copies).

#### 2.7 The switch-over

`pnpm standby:switch` (`tools/standby/switch.mjs`), modes `--disaster` and `--planned`, over
the pairs of `--names` (default all). Without `--confirm <names>` repeating the names it only
prints the plan. Each stage is written to a state file (`--state`, default
`standby-switch.json` in the working folder; no secret in it) and `--resume` continues after
the last finished stage. Stages:

1. **Preflight.** Both roles reachable on the standby; `standby.state.role = 'standby'`; the
   subscription exists. Planned: lag at most 5 seconds on every pair, else stop. Prints
   `dataUpTo` per pair.
2. **Fence the old primary.** As `erp_migrator`: `revoke connect on database <db> from public`,
   explicit `grant connect` to `erp_migrator`, `erp_replicator` and `erp_backup`, then
   `pg_terminate_backend` for every backend on that database whose role is not one of these three
   (a superuser's excepted, which `erp_migrator` may not end). Disaster: best effort, 10
   seconds per pair, reported as `fenced` or `unreachable`. Planned: required. Rejected:
   `default_transaction_read_only` (the write path opens `begin read write` explicitly,
   `packages/db/src/tenant-db.ts`, which overrides it).
3. **Final beat** (planned only). One `standby.beat()` after the fence; wait until the standby
   has that `seq` (at most 120 seconds). Then nothing written on the primary is missing.
4. **Detach.** On the standby as `erp_replicator`: `alter subscription … disable`,
   `alter subscription … set (slot_name = none)`, `drop subscription …` (the slot is not
   dropped from a lost primary; 2.9 drops it later).
5. **Sequences.** For every sequence owned by a column: `setval` to the greater of its current
   value and the column's maximum, plus `STANDBY_SEQUENCE_MARGIN` (default 1,000); for a
   sequence owned by nothing: its value plus 100,000.
6. **Open the standby.** `grant connect on database <db> to public` (the default restored);
   `standby.state.role = 'primary'`; the same safety checks as `assertSafeDbRole` for the two
   application roles there (not superuser, no `BYPASSRLS`, own no tenant table).
7. **Hosting.** Every target of `tools/standby/targets.json` through its driver (2.8): new
   database settings, then a redeploy in the hosting region next to the standby.
8. **After.** The commands of `STANDBY_AFTER_SWITCH` (`tools/standby/after-switch.mjs`), each
   run only when `package.json` has the script: `jobs:rebuild` and `jobs:rebuild --staff` (part 2), `feed:reset -- --all`
   (part 6). So the list works before and after those tracks merge.
9. **Health.** Each target's `healthUrl` answers 200 within 10 minutes.
10. **Report.** Per pair: the mode, `dataUpTo`, fence result, stage times, total. `--log`
    appends a `KSB2` (disaster) or `KSB3` (planned) row to `docs/KPI_LOG.md`.

Sessions live in the platform database and are copied with it, so nobody is signed out by a
switch-over. The cron call belongs to the client project and moves with it.

**Lost data.** In disaster mode, changes made after `dataUpTo` may be lost: normally seconds,
at most the lag limit before the alert fires. A gap-free counter (an invoice series, later
parts) may then issue a number again that a lost transaction had used; the report says so and
`docs/RUNBOOK.md` tells staff to compare documents sent after `dataUpTo` with the provider's
copies (email, e-invoicing) before resuming numbered work. Accepted: this is what asynchronous
replication means, and decision 025 sets the target at 5 minutes.

#### 2.8 The hosting switch: targets and drivers

`tools/standby/targets.json` (committed, no secret) lists what runs next to the database:

```json
{ "targets": [
  { "name": "client", "driver": "vercel", "project": "VERCEL_CLIENT_PROJECT_ID",
    "region": "eu", "healthUrl": "https://app.<domain>/api/health",
    "variables": ["PLATFORM_DATABASE_URL", "TENANT_DATABASE_URL", "TENANT_DATABASE_URL_*"] },
  { "name": "admin", "driver": "vercel", "project": "VERCEL_ADMIN_PROJECT_ID",
    "region": "eu", "healthUrl": "https://admin.<domain>/api/health",
    "variables": ["PLATFORM_DATABASE_URL", "TENANT_DATABASE_URL", "TENANT_DATABASE_URL_*"] }
] }
```

`<domain>` is replaced from `APP_DOMAIN`. The new value of each variable comes from the
operator's environment as `SWITCH_<TARGET>_<VARIABLE>` (for example
`SWITCH_CLIENT_PLATFORM_DATABASE_URL`, the pooled address of `erp_client` at the standby host); a
listed variable without a value stops the switch before stage 1. `STANDBY_HOSTING_REGION` names
the hosting provider's region next to the standby (for example `lhr1` or `arn1`).

Drivers (`tools/standby/hosting.mjs`):

- `vercel`: through Vercel's REST API with `VERCEL_TOKEN` and `VERCEL_ORG_ID` (part 1's deploy
  secrets): set each variable for the production target, then create a production deployment of
  the commit currently in production with the functions in `STANDBY_HOSTING_REGION`. If the API
  cannot choose the region of one deployment, the driver deploys with the Vercel command line
  from a temporary checkout of that commit whose `apps/*/vercel.json` carry the region
  (`tools/deploy/regions.mjs`, below). The paths and fields are written from memory: the
  builder checks Vercel's documentation and keeps the stand-in where it cannot (section 8).
- `manual`: prints the variables to set and the redeploy to make, and stops; `--resume` goes
  on once the operator has done it. For a host without an API (the job worker until its host
  exists).
- `local`: the stand-in for tests and the rehearsal: calls a function given by the caller with
  the new variables, which restarts the in-process API.

`tools/deploy/regions.mjs` (`node tools/deploy/regions.mjs --region <hosting region> [--root
<dir>]`): rewrites `regions` in `apps/client/vercel.json` and `apps/admin/vercel.json` of a
checkout. A region is three letters and a digit. The committed files keep `fra1`
(`tools/checks/deploy-config.mjs` is unchanged). TS7B uses the same tool for the North American
project.

**No DNS change** (decision 025): every address points at the hosting provider, which serves
from any of its regions.

#### 2.9 Setting up, rebuilding, cleaning, switching back

- `pnpm standby:init [--names] [--rebuild]` (`tools/standby/setup.mjs`): checks roles (2.3);
  the standby's applied migrations include every one of the primary's; the standby is a standby
  (`standby.state.role` is `none`, and no row in `platform.tenants` nor in any table of schema
  `tenant`, or `--rebuild` with role `standby`), so a wrong address cannot wipe a live database.
  Then: role `standby` on the standby, `primary` on the primary; the standby fenced (`revoke
  connect … from public`, `grant connect` to `erp_migrator`, `erp_replicator`, `erp_backup`);
  every published table truncated on the standby (migrations seed some rows, which would collide
  with the copy); the publication made or completed; parts mirrored; the subscription
  `erp_standby_<name>` created as `erp_replicator` with `copy_data = true`, `run_as_owner =
  true`, `disable_on_error = true`, `slot_name = 'erp_standby_<name>'`, connection
  `STANDBY_SOURCE_URLS[name]`; then it waits until every table is copied
  (`pg_subscription_rel.srsubstate = 'r'`), printing progress.
- `disable_on_error = true`: an error (a missing column, a missing part) stops the copy instead
  of retrying in a loop, the watcher reports `disabled`, and `pnpm standby:resume --names` runs
  `standbySync` then `alter subscription … enable`.
- `pnpm standby:cleanup --old-primary <name>`: on a database that came back after a disaster
  switch, drops the publication and the leftover slot (a slot keeps every write-ahead log file
  on the host until dropped) and sets its role to `none`. Planned switches do it at once.
- **Switch back:** the old primary, cleaned, becomes the standby of the new primary
  (`standby:init --rebuild` with the variables swapped), then `standby:switch --planned`
  at a quiet hour. A planned switch pauses the platform for the duration of stages 2 to 7
  (target at most 120 seconds on the build machine, KSB3), announced in advance (section 7).

#### 2.10 What the API says while the database is fenced

During a planned switch and in the minutes of a disaster, the API's connections are refused.
Today that becomes an internal error. Choice: one new API error, `SERVICE_UNAVAILABLE` (503,
data `{ retryAfterSeconds }`, header `Retry-After: 60`), for the connection failures of
`postgres` (`ECONNREFUSED`, `ECONNRESET`, `ETIMEDOUT`, SQLSTATE `57P01`, `57P03`, and `42501`
or `28000` raised while connecting), mapped in `packages/server`'s error mapping; the client
shows the catalog text "The service is briefly unavailable. Please try again in a minute." Not
mapped: anything inside a transaction that started. `/api/health` keeps answering `503
database-unavailable`.

#### 2.11 Tests on two private clusters

Replication needs `wal_level = logical`, which the shared local cluster does not have and cannot
get without a restart. Choice: `tools/standby/pg-local.mjs` starts private, throwaway PostgreSQL
16 clusters: `initdb` into `.tmp/standby/<random>` (as user `postgres` through `runuser` when the
process is root, which `initdb` refuses), `--auth-local=trust --auth-host=scram-sha-256`
(a subscription owned by a non-superuser must authenticate by password), started with
`pg_ctl` on a free port, `listen_addresses=127.0.0.1`, `wal_level=logical`,
`max_replication_slots=10`, `max_wal_senders=10`, the socket in the cluster's folder. It
creates the roles of `pnpm db:setup` plus `erp_replicator` and `erp_backup` with the
attributes of 2.3, and returns `{ url(db, role), stop(), kill() }`; `kill()` is `pg_ctl stop
-m immediate` (the loss of a region). Binaries come from `PG_BINDIR`, else `pg_config
--bindir`, else `/usr/lib/postgresql/16/bin`; none found is a failure with that message, never
a skip. Every test stops its clusters in `afterAll`. The shared cluster is untouched.

#### 2.12 The rehearsal

`pnpm rehearse:standby [--log] [--gate]` (`tools/rehearse/standby.mjs`): two private clusters
A and B; `standby:migrate` (B first); a seeded tenant with a member (the helpers of
`tools/rehearse/lib.mjs`); `standby:init`; the client API in process against A; a write load of
record creations for 30 seconds, remembering every acknowledged id; the watcher every 2 seconds
(KSB1); `A.kill()`; `standby:switch --disaster --driver local --confirm main`; sign-in and read
of a known record against B; acknowledged ids missing on B, each older or newer than `dataUpTo`
(KSB2); A started again, `standby:cleanup`, `standby:init --rebuild` with A as standby of B;
load on B; `standby:switch --planned --driver local` back to A; acknowledged ids missing (KSB3:
none) and the pause measured. `--log` writes three rows to `docs/KPI_LOG.md`; `--gate` exits 1
on a miss.

### TS7C: every registry database

#### 2.13 Standbys in the registry

Part 30 (10.2) leaves two hooks: the list of every database to protect, and the ordered
migration targets. Choice: the standby of a registry database is a row of a new table
`platform.database_standbys` (3.2), not a registry row: `platform.databases.kind` allows
`shared`, `dedicated`, `restore` and part 30 never alters that check. Its credentials are sealed
in `platform.standby_credentials` with `seal.ts` of TS6A under the additional data
`erp-standby-credential:v1:<database id>:<role>` (so a value cannot be moved into the
registry's table), roles `migrator`, `replicator`, `client`, `admin`, `backup`, `dispatch`
(those the database has). The primary's replicator credential is an ordinary registry
credential, role `replicator`. The platform database's own pair stays in the environment
(`STANDBY_URLS[platform]` and friends), because the registry is read from it.

`tools/standby/registry.mjs`: `registryPairs({ region? })` returns the pairs of every registry
database of kind `shared` or `dedicated`, state `active` or `draining`, with a standby not
`retired`, plus the environment's pairs. Every TS7A command takes `--registry` (all) or
`--region <serving region>`.

`migrationTargets(env)` (TS6B) puts each database's standby right before it. `pnpm db:migrate
--all` then runs `standbySync` for each pair, and `pnpm db:migrate` without `--all` keeps the
refusal of 2.4. `pnpm db:versions` lists standbys with their own status.

`pnpm db:create … --with-standby --standby-host neon|postgres|local --standby-region <r>`
(TS6B's command, one stage added after "active"): creates the standby database at that host
(Neon: a project in the standby region's Neon region, read from `hosts/regions.ts`; Neon's
setting for logical replication switched on for the primary's project, which restarts it once
and cannot be undone, so the command asks for `--allow-restart`), its roles (TS6B's
`DATABASE_ROLES` plus `erp_replicator` with the attributes of 2.3), its migrations, the sealed
credentials, and `standby:init` for it.

#### 2.14 The switch-over of a region, the worker and the files

`pnpm standby:switch --region <r>` switches every pair of that serving region, then, in the new
platform primary when `r` is the control plane's region (otherwise in the platform database),
swaps each registry database's credentials with its standby's (open, reseal under the other
table's additional data, write both rows in one transaction), and sets the standby rows to
`switched`. So `tenantPool` reaches the new primaries at the next registry refresh (60 s), and
the old side is the standby-to-be for the switch back.

The job worker of S2 (T02A, `apps/worker` and the staff worker in `apps/admin/server/worker.ts`)
runs in Frankfurt (decision 025): `targets.json` gets a target `worker` with driver `manual`
(its container host has no API in the build) and the worker's database variables;
`jobs:rebuild` runs after every switch. The files of F2 (T03, `objectStore()`, variables
`FILES_S3_BUCKET`, `FILES_S3_REGION`) have a replica in a second region set up at the bucket
(decision 021): the client and admin targets list those variables, so a switch points the apps
at the replica bucket. Setting up the bucket replication is the owner's (section 8).

### North America

#### 2.15 Regions are data

`platform.regions` (3.3): `id`, `serving_region`, `open`, `hosting_region`. Seeded: `eu` (serves
itself, open, `fra1`), `na` (serves itself, closed, `iad1`), `ca` (served by `na`, closed, no
hosting region: dedicated Canadian databases only). `platform.serving_region(text)` reads it.
`packages/db/src/regions.ts` mirrors it (`REGIONS`, `servingRegion(dbRegion)`,
`appRegion(env)` reading `APP_REGION` at call time with default `eu`,
`CONTROL_PLANE_REGION = 'eu'`, `isRegionalDeployment()`), and a test fails when code and table
disagree. Opening a region is `pnpm regions:set --id na --open true` (`tools/regions/set.mjs`,
as the migrator), done by the owner when the first customer signs (D9). Region names shown to
people come from the catalog (`regions.name.<id>`), never from the table.

#### 2.16 The region of a new tenant

`signup.start` takes `region?: string`; it must be open (`VALIDATION`, code `region_closed`), and
defaults to `eu`. It is stored on the signup: column `platform.signups.region` (default `eu`),
written by `platform_api.signup_set_region(signup_id, region)` (status `started` or `paid`).
The signup page offers the choice only when more than one region is open
(`signup.regions`). Staff creating a tenant choose it the same way.

Fork: how provisioning learns it. `provision_tenant` has been replaced by part 1 and part 6, and
TS6A placed tenants with a trigger for the same reason (part 30, 2.6). Choice: a second `BEFORE
INSERT` trigger on `platform.tenants`, `tenants_choose_region`, that sets `new.region` to the
region of the signup with the same subdomain (status `paid`); none found: unchanged. PostgreSQL
fires triggers of the same kind in name order, and `tenants_choose_region` sorts before TS6A's
`tenants_place`, which then places the tenant in an accepting shared database of that region,
or raises `NO_DATABASE`. Tenants made without a signup (seeds, tests) keep their database's
region.

#### 2.17 Requests reach their region: hostnames on the region's hosting project

The roadmap names "routing in front of it (Vercel middleware or Cloudflare)". Choice: no router.
Each region has its own client project at the hosting provider; each tenant hostname is attached
to the project of the tenant's serving region; the provider sends a request to the project that
holds its hostname. The wildcard `*.<tenant domain>` stays on the EU project; a North American
tenant's subdomain is attached explicitly to the North American project, which takes precedence
over the wildcard for that name (to check, section 8; if the provider does not allow it, every
subdomain is attached explicitly to its region's project, which the provider allows up to 100,000
per project, `docs/plan/STACK.md`). Custom domains go to the project of the tenant's region.
`app.<domain>` (signup, picker, sign-in on the shared address) and `admin.<domain>` stay in the
EU.

Reason: nothing extra runs on every request, the region's apps keep working when the EU is
down, and no new vendor. Rejected: a router in front (it adds a hop to every request, and either
a vendor or a function that itself lives in one region); the EU API forwarding requests (the EU
in the path of every North American request).

Code: `hostingFor(region)` in `packages/server/src/adapters/hosting.ts` reads
`HOSTING_PROJECT_ID_<REGION>` (falling back to `HOSTING_PROJECT_ID` for the deployment's own
region). Provisioning of a tenant whose serving region is not `eu` attaches
`<subdomain>.<tenant domain>` to that region's project; custom domains and the domain re-check
use the tenant's region. Locally, `tools/dev/region-router.mjs` stands in for the provider: it
listens on the public port, asks `platform_api.resolve_host` (as `erp_client`) for the tenant's
region, and forwards to the EU or the North American API process; unknown hosts go to the EU.

#### 2.18 The region guard

A regional deployment must never serve or touch a tenant of another region, even when a hostname
is attached to the wrong project.

- **Host stage**: a tenant whose serving region is not `appRegion()` is answered `404
  NOT_FOUND` (nothing revealed), log line `region.misrouted` (tenant id, both regions).
- **Pools**: for the role `client`, `getTenantDb` refuses a database whose serving region is not
  `appRegion()` with `WrongRegionError` (code `WRONG_REGION`), before any connection is opened.
  One exception, named: `withCrossRegion('provision', fn)`, used by provisioning, which writes a
  new tenant's first configuration from the EU until TS7E moves that part into the region
  (2.26). A test fails when `withCrossRegion` is called from any other file.
- Staff code (`admin` role) is not guarded: the staff console reaches every database until T12H.

#### 2.19 Scheduled work per region

Every loop over tenants in the client API and its jobs uses `sweepLocalTenants(after, limit)`
(`packages/server/src/regions/sweep.ts`), which calls `platform_api.sweep_region_tenants(
appRegion(), after, limit)`: active tenants whose serving region is the deployment's. Loops over
databases use `tenantDatabaseIds({ region })` for each database region the deployment serves.
So the North American cron sends North American tenants' emails with the North American
provider settings, and the EU cron never connects to a North American database.
`tools/checks/region-sweeps.mjs` fails when `sweep_tenants` is called in `apps/client/**`,
`apps/worker/**`, `packages/server/**` or `packages/jobs/**` outside `sweep.ts`; it grows with
every later loop (`CHAIN.md` rule 10). `sweep_tenants` itself is unchanged (frozen §3) and
stays for staff code.

#### 2.20 The North American deployment

A second client project, deployed from the same commit by part 1's `deploy` job, with its
`regions` rewritten to `iad1` by `tools/deploy/regions.mjs` (2.8); it carries the cron entry, so
its scheduled work runs there. Its environment: `APP_REGION=na`; `PLATFORM_DATABASE_URL` (the
EU platform database, pooled; read by sign-in and management screens, and on every request until
TS7E); `DATABASE_SECRET_KEYS` (the registry); its own provider settings for files
(`FILES_S3_BUCKET` of a North American bucket), email (`EMAIL_REGION=us-east-1`, part 9) and AI
(Anthropic's API, decision 023); `AUTH_SECRET` equal to the EU's, so a tenant that changes region
keeps its sessions (2.31). `loadDbEnv` no longer requires `TENANT_DATABASE_URL` when
`APP_REGION` is not the control plane's region: a regional deployment reaches its databases
through the registry (a `main` there would be the EU database). The job `deploy` deploys it when
the secret `VERCEL_CLIENT_NA_PROJECT_ID` is set, and `tools/standby/targets.json` gets its
target (`region: "na"`). The staff console has no North American project.

#### 2.21 Signed messages (TS7D)

Decision 004: calls between the control plane and a region are "authenticated with a signature
and a timestamp (so it cannot be forged or replayed)". Choice: Ed25519 signatures (Node's
`crypto`), not a shared secret: the control plane signs with its private key, each region holds
only the public keys, so a region that is broken into cannot forge an order to another region;
each region signs what it sends back with its own key. A package of its own, `@erp/regions`
(`packages/regions`), with no database and no network besides `fetch`, so it can be built today.

- Envelope: `{ v: 1, id, from, to, kind, tenantId, issuedAt, body }`; `id` from `newId()`;
  `issuedAt` ISO UTC.
- Signed bytes: `"erp-region-v1\n" + <the exact request body>`; header `x-erp-region-signature:
  v1;kid=<key id>;sig=<base64url>`.
- Keys: private `<kid>:<base64url of PKCS#8 DER>`; public lists `<kid>:<base64url of SPKI
  DER>[,…]`; a key id is `[a-z0-9-]{1,32}`. Several public keys are accepted, so keys rotate.
- `verifyEnvelope(rawBody, header, publicKeys, { expectTo, now?, maxSkewSeconds = 300,
  maxBytes = 1048576 })` returns the envelope or throws `RegionMessageError` with code
  `malformed`, `too_large`, `unknown_key`, `bad_signature`, `stale` (outside the skew),
  `wrong_recipient`. Replay is the receiver's job (a store of seen ids, 2.25); the package gives
  the interface and a memory store for tests.
- `sendEnvelope(url, envelope, privateKey, { timeoutMs = 10000 })`: one POST; returns `{ ok,
  status, body }`; retries are the caller's.
- `pnpm regions:keygen [--kid <id>]` prints a new pair once; nothing is stored.

### TS7E: the split between the control plane and the regions

#### 2.22 What a region keeps, and where

The request path of a member today reads the platform database for the hostname
(`resolve_host`), the session and the membership (the sign-in library), the tenant's state,
entitlements and billing stage (`tenant_runtime`, part 1's `billing_stage`), the tenant's
database id (`tenant_runtime`), template versions for the configuration (cached per version),
and it writes usage (`usage_add`). In a regional deployment each of these must be answered in
the region.

Fork: copies in each tenant's own database (decision 019's `tenant_runtime` snapshot; the
roadmap's wording) or in one regional place. Choice: one regional place, schema `region` in the
region's **home database** (a tenant database named by `REGION_HOME_DATABASE`), reached only
through `SECURITY DEFINER` functions, like `platform_api`. Reasons: the hostname must be found
before the tenant is known, so one regional directory is needed anyway; a delivery then writes
one database, not one per tenant; copy writes need no audit row in the tenant's log; a move
within the region does not move copies. The goal of the roadmap, that a region does not read
the EU platform database on every request, holds. Rejected: copies in tenant databases (a
second round trip per request, a fan-out per delivery, and `commitChange` with audit rows for
every sign-in); a memory cache filled from the EU (cold processes depend on the EU).

Tables (3.5): `region.hosts` (hostname → tenant), `region.tenants` (database id, region, status,
name, branding, runtime), `region.members` (user id, email, name), `region.sessions` (session id,
token hash, user, expiry, support staff id), `region.usage`, `region.touches`,
`region.templates` (immutable template versions, read through), `region.inbox`,
`region.parts`. The per-tenant tables start their key with `tenant_id` and are protected with
`tenant_fn.protect`; the functions set `app.tenant_id` themselves after finding the tenant.
`region.hosts`, `region.inbox` and `region.templates` are a directory and bookkeeping, keyed by
hostname, message id and template version; they hold no tenant business data and no application
role has a table privilege on them (the same model as `platform.tenant_domains`).

The schema is created by a tenant migration in every tenant database; only the home databases
of regional deployments hold rows. In the EU nothing reads it.

#### 2.23 What triggers a delivery: marks in the platform database

Decision 004: "the control plane records the change … together with a delivery entry in the same
transaction". Choice: triggers in the platform database, so every writer is covered, the sign-in
library and later tracks included, without touching their code. A trigger calls
`platform.region_mark(tenant_id, kind)`, which upserts `platform.region_pending (tenant_id,
kind, region)` with `marked_at = clock_timestamp()` when the tenant's serving region is not the
control plane's (EU tenants cost one indexed read):

| Source | Kind marked |
| --- | --- |
| `platform.tenants` insert, update | `tenant`; when `region` changes: `removed` for the old serving region and `tenant`, `members`, `sessions` for the new |
| `platform.tenant_domains`, `platform.tenant_overrides`, `platform.tenant_billing`, and every other table read by `platform_api.tenant_runtime`, `platform_api.billing_stage` or `platform_api.resolve_host` | `tenant` |
| `platform.plans` update | `tenant` for every regional tenant on the plan |
| `auth.member` insert, update, delete | `members` |
| `auth.user` update of `name` or `email` | `members` for each regional tenant of the user |
| `auth.session` insert | `sessions` |
| `auth.session` delete | a row of `platform.region_revocations (tenant_id, session_id)` and `revocations` |

`packages/db/test/regions/triggers.test.ts` reads the source of the three functions, finds
every `platform.<table>` it names, and fails when that table has no marking trigger: a later
track that makes the runtime read a new table must add one (`CHAIN.md` rule 10). The
pending table has a natural key, so no id is made in SQL.

#### 2.24 Delivery: snapshots, not events

Fork: send each change, or send the current state. Choice: state. A delivery reads the tenant's
current state at send time (`platform_api.region_snapshot`), so it is always the newest, can be
repeated, and order does not matter: each body carries `version`, the platform database's
`clock_timestamp()` in microseconds when it was read, and the region keeps a copy only when the
version is newer. Kinds and bodies:

| Kind | Body |
| --- | --- |
| `tenant` | `{ version, databaseId, region, status, name, branding, runtime, hosts: string[], setup?: { … } }`; `runtime` is the row of `tenant_runtime` as JSON plus `billingStage`, so columns added later travel without a code change |
| `members` | `{ version, part, parts, members: [{ userId, email, name }] }`, 2,000 per part |
| `sessions` | `{ version, part, parts, sessions: [{ id, tokenHash, userId, expiresAt, supportStaffId, createdAt }] }`, 2,000 per part; `tokenHash` is the SHA-256 of the token, computed in the platform database; the token never travels |
| `revocations` | `{ version, sessionIds: string[] }` |
| `removed` | `{ version }`: the tenant left the region or was deleted |

For `members` and `sessions`, each part marks the rows it names with `seen = version`; when all
parts of a version have arrived (`region.parts` counts them) the rows of the tenant with an
older `seen` are deleted, except sessions created after the snapshot was read (`createdAt` >
the version's time), which a region may have written itself a moment earlier (2.28).

**Sender** (`regionSyncSweep`, `packages/server/src/regions/sync-sweep.ts`), in the client cron's
`jobs` list, only where `appRegion()` is the control plane's: claims up to 50 pending rows
(`platform_api.region_pending_claim`, a 30-second lease, `for update skip locked`), builds each
envelope, signs it with `CONTROL_PLANE_SIGNING_KEY`, posts it to `REGION_ENDPOINTS[region] +
/api/internal/region/apply`, and on `200` calls `region_pending_done(tenant, kind, region,
marked_at)`, which deletes the row only when it was not marked again meanwhile; otherwise
`region_pending_failed` (attempts + 1, retry after `least(2^attempts, 300)` seconds), log line
`region.delivery_failed`. Budget 15 seconds per run. The every-minute cron gives a delivery
within about a minute of a change (KRG4); decision 004 accepts "up to a minute".

**Now, when someone waits.** `regionSyncNow(tenantId, kinds)` delivers at once and waits for the
answer (at most 10 seconds): used by provisioning (2.26) and by staff actions whose effect a
person waits for (suspension, closing a tenant, removing a member from the staff console).

**Hourly reconciliation.** Once an hour (cursor `regions.reconcile` through `job_cursor_get/set`)
the sender marks `tenant`, `members` and `sessions` for every regional tenant
(`platform_api.region_reconcile_mark(after, limit)`, 500 per run), so a lost message or a missed
trigger is repaired within the hour (decision 004).

**Alert.** The sender calls `REGION_SYNC_HEARTBEAT_URL` after a run in which no pending row is
older than 5 minutes (`platform_api.region_pending_oldest()`); the uptime service alerts when the
heartbeat stops (decision 004: "an alert fires after five minutes").

#### 2.25 Receiving

`POST /api/internal/region/apply` (a route module of stage `open`, like the cron route), only in a
regional deployment: verifies the envelope (`CONTROL_PLANE_PUBLIC_KEYS`, `expectTo =
appRegion()`), then calls `region.apply(envelope)` once, which in one transaction records the id
in `region.inbox` (a seen id answers `duplicate`), and applies the body by kind if its version is
newer (`applied` or `stale`). Answer `200 { result }`; a refused envelope `401` with the code,
log line `region.message_refused`. Inbox rows older than 7 days are deleted by the regional cron
(the skew window is 5 minutes, so older ids cannot come back).

A `tenant` body with `setup` makes the region run the tenant part of provisioning before it
answers (2.26).

#### 2.26 Provisioning happens where the tenant lives

Today `provision(signupId)` (EU) writes the platform rows and then, in the tenant's database,
the first configuration version and the owner's role. For a North American tenant the second
half writes into a North American database from the EU (allowed by TS7B's named exception).
Choice in TS7E: the platform half stays in the EU; for a regional tenant `provision` calls
`regionSyncNow(tenantId, ['tenant', 'members'])` with `setup: { templateKey, ownerUserId }`, and
the region runs `provisionTenantDatabase(tenantId, setup)` (the existing second half, extracted
into a function, repeat-safe as today) before it answers; `signup.status` reports `provisioned`
only after that answer. The exception `withCrossRegion('provision')` is removed with it, so no
client process connects to another region's database at all.

#### 2.27 The request path of a regional deployment

The receiver (2.25) works as soon as `REGION_HOME_DATABASE` is set. The request path reads the
copies when, in addition, `REGION_READS=copies` (default `platform`, the behaviour of TS7B). The
owner sets it after the first reconciliation has filled the copies (`pnpm region:status` shows
nothing pending), so switching it on signs nobody out. Then:

- **Host** (`resolveTenant`): `region.resolve_host(host)` in the home database, same row shape
  as `platform_api.resolve_host` (preview tenants as tenancy §4.2). Unknown: no row.
- **Tenant state** (`tenant-state.ts`): the `runtime` of that row, cached 30 seconds as today.
- **Database id** (`getTenantDb`): `region.tenant_database(tenant_id)`, cached 60 seconds as
  today; `packages/db` gets `setTenantDatabaseSource('platform' | 'region')`, chosen at start.
- **Session and membership**: 2.28.
- **Configuration**: published template versions through `region.template_get(template_id,
  version)`; a miss reads `platform_api.template_version` once and stores it with
  `region.template_put` (versions never change, so the copy is never stale).
- **Usage**: the `UsageWriter` is `region.usage_add`.

Procedures that manage control-plane objects (the members screen and invitations, billing,
custom domains) keep calling the platform database; when it cannot be reached they answer
`SERVICE_UNAVAILABLE` (2.10). Accepted: those screens wait for the EU; reading and saving work.
KRG6 proves that an ordinary request of a signed-in member (records list, get, create, update;
`me.get`, `config.get`, `branding.get`) makes no query on the platform database.

#### 2.28 Sessions checked in the region

Sign-in itself stays in the control plane's database (identities and codes live there, decision
014: "the sign-in service is needed only when someone signs in"); a regional deployment runs the
same sign-in library against the EU platform database. The **check** on every request happens in
the region:

- The session middleware reads the library's signed cookie, verifies its signature with
  `AUTH_SECRET` (the builder uses the library's own helper, or the same algorithm proven against a
  cookie the library set), hashes the token (SHA-256), and calls
  `region.session_check(tenant_id, token_hash)`: the session (id, user, expiry, support staff id)
  and the member's email and name, or nothing. The tenant rule of tenancy §6.2 holds by
  construction: copies are keyed by the tenant they were issued for, so a session of tenant A is
  not found under tenant B. No session: `401`; a session whose user is not a member: `403`; as
  today.
- **Written where they happen.** A session made in the region (sign-in by code, the hand-off
  redeem, later sign-in methods that end in a hand-off) is copied at once by the library's
  `databaseHooks.session.create.after` (`region.session_put`); sign-out deletes the copy
  (`region.session_delete`, after the library's route answered); an invitation accepted or a
  member removed in the region writes `region.member_put` or `member_delete`. Changes made in the
  EU (staff removing a member, closing a tenant, revoking sessions, a policy that signs users
  out) arrive by message within a minute, at once when staff act through `regionSyncNow`.
- **Expiry.** Sessions last 30 days as today; the region extends a copy when it is used and more
  than a day old (`region.session_touch`, never for a support session, which ends after at most an
  hour) and records the touch; the hourly push (2.29) extends the platform's row
  (`platform_api.region_sessions_extend`), so the platform does not expire a session the region
  still uses.

Residual risk, stated as for `platform_api` (tenancy §1): the client role can call
`region.session_put` and `member_put`, so code running as the client could forge a session copy
for its region. The functions take keys and trust the caller; the boundary is the client role,
and the copies are overwritten by the next reconciliation.

#### 2.29 From the region back to the control plane

The regional cron, hourly (cursor in `region.state`): reads `region.usage` rows changed since the
last push and `region.touches`, signs one envelope (kind `usage`, `REGION_SIGNING_KEY`) and posts
it to `CONTROL_PLANE_URL + /api/internal/region/usage`. The EU route verifies it with
`REGION_PUBLIC_KEYS[from]`, refuses an `issuedAt` not newer than the last accepted from that
region (`platform.region_inbound`), and calls `platform_api.region_usage_apply(region, batch)`
(each item applied with `set` semantics, decision 019, and only for tenants of that region) and
`platform_api.region_sessions_extend(region, batch)` (only sessions of that region's tenants,
only later expiries). A failed push is sent again next hour with the same rows: repeating it
cannot count twice.

#### 2.30 Scheduled work in a regional deployment

`sweepLocalTenants` (2.19) reads `region.sweep_tenants(after, limit)` in a regional deployment,
so its cron and worker need nothing from the EU. The regional cron also runs:
`region.sessions_expire()` (copies past expiry), inbox cleaning, and the usage push.

### TS7F: across regions

#### 2.31 Moving a tenant to another region

Part 30 refuses a move to another region while the tenant has stored file objects, unless a move
hook with `crossRegion: true` is registered (part 30, 10.1). TS7F registers `regions.cross`
(`packages/server/src/regions/move-hook.ts`, registered by the move command's entry):

- `preflight`: both regions have an object store configured (`objectStoreFor`), the target
  region is open or the move has `--allow-closed-region`, the target region's endpoint answers.
- `beforeSwitch` (the read-only window has started, so no file is added): every object of the
  tenant listed in `tenant.file_objects` is copied from `objectStoreFor(from.region)` to
  `objectStoreFor(to.region)` under the same key, then read back and checked against the row's
  `sha256`; a difference fails the window (the move returns to `ready`, part 30).
- `afterSwitch`: hostnames detached from the old region's project and attached to the new one's
  (`hostingFor`); the platform update of the switch changes `platform.tenants.region`, whose
  trigger marks `removed` for the old region and `tenant`, `members`, `sessions` for the new;
  `regionSyncNow` delivers them before the hook returns. Nobody signs out: the host is the same,
  the cookie's secret is the same (2.20), and the session copies arrive with the `sessions`
  snapshot.
- `afterCleanup` (a hook point TS7F adds to TS6D's runner, called after the old copy is emptied):
  the old region's objects of the tenant are removed (`removeTenant`).

`objectStoreFor(region)` (`packages/server/src/files/object-store.ts`, T03) reads
`FILES_S3_BUCKET_<REGION>`, `FILES_S3_REGION_<REGION>` (and the credential variables with the
same suffix), falling back to the unsuffixed variables for the deployment's own region; the local
stand-in uses `FILES_DIR_<REGION>`. The region is the database region (`ca` has its own bucket in
Canada, decision 021).

#### 2.32 Export and deletion that know regions

Part 11's export and retained archives are written to the ops store; TS7F makes it per region:
`opsStoreFor(region)` reads `OPS_S3_BUCKET_<REGION>` like 2.31, and every export, archive and
deletion certificate of a tenant goes to its database region's store. Deletion of a regional
tenant also: removes its objects from its region's bucket, detaches its hostnames from its
region's project, and sends `removed` (`regionSyncNow`), so its copies leave the home database;
the certificate names the region. The staff operations themselves still run in the EU admin
deployment and reach the tenant's database through the registry (2.18); their output never leaves
the tenant's region except the certificate, which holds ids and counts only.

## 3. Data

### 3.1 Platform `3100_standby.sql` and tenant `3101_standby.sql` (TS7A)

The same statements in both files, each idempotent, because platform and tenant data share one
database at launch:

```sql
create schema if not exists standby;
create table if not exists standby.heartbeat (
  id smallint primary key default 1 check (id = 1),
  seq bigint not null default 0,
  beat_at timestamptz not null default now()
);
insert into standby.heartbeat (id) values (1) on conflict do nothing;
create table if not exists standby.state (
  id smallint primary key default 1 check (id = 1),
  role text not null default 'none' check (role in ('none', 'primary', 'standby')),
  pair text,
  changed_at timestamptz not null default now()
);
insert into standby.state (id) values (1) on conflict do nothing;
create or replace function standby.beat() returns table (seq bigint, beat_at timestamptz)
  language sql security definer set search_path = pg_catalog, standby
  as $$ update standby.heartbeat set seq = seq + 1, beat_at = clock_timestamp()
        where id = 1 returning seq, beat_at $$;
revoke all on function standby.beat() from public;
```

No grant to any application role; `standby:init` grants `EXECUTE` on `standby.beat()` to
`erp_replicator`. Existing databases get the two rows and nothing else. Nothing of schema
`tenant` changes, so the frozen catalog test is untouched.

### 3.2 Platform `3105_database_standbys.sql` (TS7C)

```sql
create table platform.database_standbys (
  database_id text primary key,            -- a registry id, or 'platform'
  host text not null check (host in ('neon', 'postgres', 'local')),
  region text not null,
  state text not null default 'preparing'
    check (state in ('preparing', 'copying', 'streaming', 'disabled', 'switched', 'retired')),
  provider_ref jsonb not null default '{}' check (jsonb_typeof(provider_ref) = 'object'),
  lag_seconds int,
  checked_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table platform.standby_credentials (
  database_id text not null,
  role text not null check (role ~ '^[a-z]{2,16}$'),
  sealed text not null,
  key_id text not null,
  updated_at timestamptz not null default now(),
  primary key (database_id, role)
);
revoke all on platform.standby_credentials from erp_admin;
```

`erp_admin` reads `database_standbys` through its default privileges (none of its procedures
does yet); the migrator writes both. `pnpm standby:watch --registry` writes `state`,
`lag_seconds`, `checked_at`, `error`.

### 3.3 Platform `3110_regions.sql` and `3111_tenants_region.sql` (TS7B)

```sql
create table platform.regions (
  id text primary key check (id ~ '^[a-z]{2,8}$'),
  serving_region text not null references platform.regions (id),
  open boolean not null default false,
  hosting_region text check (hosting_region ~ '^[a-z]{3}[0-9]$'),
  created_at timestamptz not null default now()
);
insert into platform.regions (id, serving_region, open, hosting_region) values
  ('eu', 'eu', true, 'fra1'), ('na', 'na', false, 'iad1'), ('ca', 'na', false, null);
alter table platform.signups add column region text not null default 'eu';
```

Functions (`SECURITY DEFINER`, `set search_path = pg_catalog, platform`, owned by
`erp_migrator`, `EXECUTE` for `erp_client` and `erp_admin`, never overloaded; errors as tenancy
§3):

- `platform.serving_region(p_region text) returns text` (stable; no grant): the
  `serving_region` of the row, or `p_region` when none.
- `platform_api.regions_open() returns table (id text)`: open regions whose id is its own
  serving region, ordered `eu` first, then by id.
- `platform_api.signup_set_region(p_signup_id uuid, p_region text) returns void`:
  `SIGNUP_NOT_FOUND`; `SIGNUP_PROVISIONED` when status is `provisioned`; `REGION_CLOSED` unless
  the region is open and serves itself.
- `platform_api.sweep_region_tenants(p_region text, p_after uuid, p_lim int) returns setof uuid`:
  as `sweep_tenants`, only tenants with `platform.serving_region(region) = p_region`;
  `INVALID_LIMIT` outside 1 to 1000. Index `tenants_region_status_idx on platform.tenants (region,
  status, id)`.
Platform `3111_tenants_region.sql` (a file of its own, so the step that builds it changes no
applied file): trigger function `platform.tenants_choose_region()` (no grant) and trigger
`tenants_choose_region BEFORE INSERT ON platform.tenants FOR EACH ROW` (2.16).

### 3.4 Platform `3120_region_sync.sql` and `3122_region_sync_functions.sql` (TS7E)

```sql
create table platform.region_pending (
  tenant_id uuid not null,
  kind text not null check (kind in ('tenant', 'members', 'sessions', 'revocations', 'removed')),
  region text not null,
  marked_at timestamptz not null default clock_timestamp(),
  attempts int not null default 0,
  next_at timestamptz not null default now(),
  last_error text,
  primary key (tenant_id, kind, region)
);
create index region_pending_next_idx on platform.region_pending (next_at);
create table platform.region_revocations (
  tenant_id uuid not null,
  session_id uuid not null,
  region text not null,
  revoked_at timestamptz not null default now(),
  primary key (tenant_id, session_id)
);
create table platform.region_inbound (
  region text primary key,
  last_issued_at timestamptz not null,
  updated_at timestamptz not null default now()
);
```

`platform.region_mark(p_tenant_id uuid, p_kind text)` (no grant) and the marking triggers of
2.23, each `AFTER … FOR EACH ROW`, named `region_mark_<table>`. Platform
`3122_region_sync_functions.sql` (a file of its own, built by a later step): the functions for
both application roles (rules of 3.3):

| Function | Returns | Behaviour |
| --- | --- | --- |
| `region_pending_claim(p_limit int)` | `table (tenant_id uuid, kind text, region text, marked_at timestamptz, attempts int)` | rows with `next_at <= now()`, oldest first, `for update skip locked`, sets `next_at = now() + 30 s`; `INVALID_LIMIT` outside 1 to 200 |
| `region_snapshot(p_tenant_id uuid, p_kind text, p_part int)` | `jsonb` | the body of 2.24 for that part (1-based), with `parts`; for `revocations` the pending session ids of the tenant (at most 2,000); unknown tenant: `{ "removed": true }` |
| `region_pending_done(p_tenant_id uuid, p_kind text, p_region text, p_marked_at timestamptz)` | `boolean` | deletes the row when `marked_at` equals; otherwise sets `next_at = now()`, false; for `revocations` also deletes the revocation rows it sent (by `revoked_at <= p_marked_at`) |
| `region_pending_failed(p_tenant_id uuid, p_kind text, p_region text, p_error text)` | `void` | `attempts + 1`, `next_at = now() + least(2 ^ attempts, 300) * interval '1 second'`, `last_error` (at most 500 characters) |
| `region_pending_oldest()` | `int` | seconds since the oldest `marked_at`, or 0 |
| `region_reconcile_mark(p_after uuid, p_limit int)` | `setof uuid` | marks `tenant`, `members`, `sessions` for the next regional tenants after `p_after`, returns their ids |
| `region_usage_apply(p_region text, p_batch jsonb)` | `int` | items `{ tenantId, day, metric, value }` of tenants served by `p_region`, applied as `usage_add` with `set`; others skipped; returns the count applied |
| `region_sessions_extend(p_region text, p_batch jsonb)` | `int` | items `{ tenantId, sessionId, expiresAt }`: `auth.session.expires_at = greatest(…)` for sessions of tenants served by `p_region`, never for a support session |
| `region_inbound_accept(p_region text, p_issued_at timestamptz)` | `boolean` | true and stored when newer than the last; else false |

### 3.5 Tenant `3121_region_store.sql` (TS7E)

```sql
create schema region;
grant usage on schema region to erp_client, erp_admin;
create table region.hosts (hostname text primary key, tenant_id uuid not null, version bigint not null);
create index region_hosts_tenant_idx on region.hosts (tenant_id);
create table region.tenants (
  tenant_id uuid primary key, database_id text not null, region text not null,
  status text not null, name text not null, branding jsonb not null default '{}',
  runtime jsonb not null, version bigint not null, synced_at timestamptz not null default now(),
  setup_done_at timestamptz
);
create table region.members (
  tenant_id uuid not null, user_id uuid not null, email text not null, name text not null default '',
  seen bigint not null, primary key (tenant_id, user_id)
);
create table region.sessions (
  tenant_id uuid not null, session_id uuid not null, token_hash text not null,
  user_id uuid not null, expires_at timestamptz not null, support_staff_id uuid,
  created_at timestamptz not null, seen bigint not null, primary key (tenant_id, session_id)
);
create unique index region_sessions_hash_idx on region.sessions (tenant_id, token_hash);
create table region.usage (
  tenant_id uuid not null, day date not null, metric text not null, value bigint not null,
  changed_at timestamptz not null default now(), primary key (tenant_id, day, metric)
);
create table region.touches (
  tenant_id uuid not null, session_id uuid not null, expires_at timestamptz not null,
  primary key (tenant_id, session_id)
);
create table region.parts (
  tenant_id uuid not null, kind text not null, version bigint not null, received int not null,
  primary key (tenant_id, kind, version)
);
create table region.templates (template_id uuid not null, version int not null, doc jsonb not null,
  primary key (template_id, version));
create table region.inbox (message_id uuid primary key, received_at timestamptz not null default now());
create table region.state (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
select tenant_fn.protect('region.tenants');
select tenant_fn.protect('region.members');
select tenant_fn.protect('region.sessions');
select tenant_fn.protect('region.usage');
select tenant_fn.protect('region.touches');
select tenant_fn.protect('region.parts');
```

No table privilege for any application role in `region` (an explicit `revoke all`). Functions
(`SECURITY DEFINER`, `set search_path = pg_catalog, region`, owner `erp_migrator`, `EXECUTE` for
`erp_client` and `erp_admin`; each sets `app.tenant_id` with `set_config(…, true)` before it
touches a protected table):

| Function | Does |
| --- | --- |
| `resolve_host(p_host text)` | row `tenant_id, status, database_id, region, name, branding, runtime` for an exact hostname; none: no row |
| `tenant_database(p_tenant_id uuid)` | the database id, or null |
| `session_check(p_tenant_id uuid, p_token_hash text)` | row `session_id, user_id, expires_at, support_staff_id, is_member, email, name` for an unexpired session; none: no row |
| `session_put(p_tenant_id uuid, p_session jsonb)`, `session_delete(p_tenant_id uuid, p_session_id uuid)`, `session_touch(p_tenant_id uuid, p_session_id uuid, p_expires_at timestamptz)` | 2.28; `session_touch` ignores support sessions and earlier expiries, and upserts `region.touches` |
| `member_put(p_tenant_id uuid, p_user_id uuid, p_email text, p_name text)`, `member_delete(p_tenant_id uuid, p_user_id uuid)` | 2.28 |
| `usage_add(p_batch jsonb)` | as `platform_api.usage_add`, into `region.usage` |
| `usage_take(p_after timestamptz, p_limit int)`, `touches_take(p_limit int)` | rows for the push; `touches_take` deletes what it returns |
| `sweep_tenants(p_after uuid, p_lim int)` | active tenants of `region.tenants`, by id |
| `template_get(p_template_id uuid, p_version int)`, `template_put(p_template_id uuid, p_version int, p_doc jsonb)` | 2.27; put never overwrites |
| `apply(p_envelope jsonb)` | 2.25: `duplicate`, `applied` or `stale` |
| `sessions_expire()`, `inbox_clean()` | housekeeping for the regional cron |
| `state_get(p_key text)`, `state_set(p_key text, p_value jsonb)` | cursors |

## 4. Server, API and client

### 4.1 TS7A

**`tools/standby/`**: `config.mjs` (`loadStandbyConfig(env)`: the maps `STANDBY_URLS`,
`STANDBY_REPLICATOR_URLS`, `STANDBY_SOURCE_URLS` in the `name=url` form of `BACKUP_DATABASES`,
the primaries from the database environment by name, `platform` for the platform database, the
`main` pair alone when both point at one database; every URL direct (`assertDirectUrl`); names
`^[a-z0-9][a-z0-9-]*$`; `STANDBY_LAG_LIMIT_SECONDS`, `STANDBY_SEQUENCE_MARGIN`,
`STANDBY_HEARTBEAT_URL`, `STANDBY_HOSTING_REGION`), `secrets.mjs` (scrubbing of URLs and
passwords, reusing `tools/backup`'s rules), `tables.mjs`, `roles.mjs`, `setup.mjs`, `sync.mjs`,
`status.mjs`, `watch.mjs`, `switch.mjs`, `hosting.mjs`, `after-switch.mjs`, `cleanup.mjs`,
`migrate.mjs`, `pg-local.mjs`, `targets.json`, `Dockerfile`; tests in `tools/standby/test/`.
**`tools/deploy/regions.mjs`**. **`tools/rehearse/standby.mjs`**.
**Scripts**: `standby:check`, `standby:init`, `standby:migrate`, `standby:status`,
`standby:watch`, `standby:resume`, `standby:switch`, `standby:cleanup`, `rehearse:standby`.
**`packages/db/src/migrate.ts`**: the refusal of 2.4 in its command entry only (`migrate()` is
unchanged). **`.github/workflows/ci.yml`**: `migrate` runs `pnpm standby:migrate` with the two
standby secrets; `tools/checks/ci-workflow.mjs` accepts it. **API**: `SERVICE_UNAVAILABLE` in
`packages/api-contract/src/errors.ts`, the mapping in `packages/server` (and the same in
`packages/server-admin`), the catalog text in both apps.

No procedure, block, page, job, event or feature key.

### 4.2 TS7D

`packages/regions` (`@erp/regions`): `src/envelope.ts`, `src/keys.ts` (`generateKeyPair`,
`loadPrivateKey(text)`, `loadPublicKeys(text)`), `src/sign.ts` (`signEnvelope`,
`verifyEnvelope`, `RegionMessageError`), `src/send.ts` (`sendEnvelope`), `src/seen.ts`
(`SeenStore`, `MemorySeenStore`), `src/index.ts`; `scripts/keygen.ts` (`pnpm regions:keygen`).
Dependencies: none beyond Node. The dependency rules (`docs/ARCHITECTURE.md` section 2 and the
import check) allow `packages/server` and `packages/server-admin` to import it, and it imports
no other package.

### 4.3 TS7C

`tools/standby/registry.mjs`; `--registry` and `--region` on every standby command;
`packages/db/src/migrate-targets.ts` (standbys first) and the sync after `--all`;
`packages/db/src/versions.ts` (standbys listed); `packages/db/src/create.ts` and the host adapters
(`--with-standby`; Neon: create the project in the standby region, switch logical replication on
for the primary's project with `--allow-restart`); `DATABASE_ROLES` gets `erp_replicator`
(standby-side attributes; its primary-side attributes are applied by `--with-standby`); the
credential swap in `tools/standby/switch.mjs`; `targets.json` lines `worker` and the files
variables. `tools/neon-mock/server.mjs` answers the project setting call.

### 4.4 TS7B

**Platform**: 3.3; `platform-api.ts` methods `regionsOpen`, `signupSetRegion`,
`sweepRegionTenants`. **`packages/db`**: `regions.ts`; `loadDbEnv` without `main` in a regional
deployment; `WrongRegionError` and `withCrossRegion` in `tenant-db.ts`; local target `regions`
(`erp_reg_platform`, `erp_reg_eu` as `main` in region `eu`, `erp_reg_na` as `na1` in region `na`,
registered in that platform's registry by `pnpm db:setup`); `hosts/regions.ts` gets `na` →
Neon `aws-us-east-1` (to check).

**Client API**:

| Procedure | Meta | Input | Output |
| --- | --- | --- | --- |
| `signup.regions` | feature `core`, scope `app`, effect `read` | none | `{ regions: { id: string; default: boolean }[] }` |
| `signup.start` | unchanged meta | adds `region?: string` | unchanged; `VALIDATION` code `region_closed` |

**Staff API**: the existing tenant-creation procedure gains `region?: string` (same check); the
tenant list shows the region (part 11 already returns it). **Client**: the signup page shows a
radio group "Where your data is stored" (catalog `signup.region.*`, `regions.name.*`) when
`signup.regions` returns more than one; layout with `start`/`end`. **Server**:
`packages/server/src/regions/sweep.ts`; the host-stage guard; `hostingFor(region)`; provisioning
and custom domains by region; every loop converted (2.19); `tools/checks/region-sweeps.mjs` in
`pnpm check`. **Tools**: `tools/regions/set.mjs` (`pnpm regions:set`); `tools/dev/region-router.mjs`;
`pnpm dev:stack --regions` starts the router and two API processes; a Playwright project
`regions` in `playwright.config.ts` started by `pnpm test:e2e`. **CI**: the `deploy` job deploys
the North American project after rewriting its region (2.20). `targets.json`: target
`client-na`.

### 4.5 TS7E

**Platform**: 3.4; `platform-api.ts` methods for its functions. **Tenant**: 3.5;
`packages/db/src/region-store.ts` (`regionStore(env?)`, a pool on `REGION_HOME_DATABASE` with
the process role, one method per `region.*` function); `setTenantDatabaseSource`;
`resolveTenant` and the tenant state from the store in a regional deployment.
**Server**: `packages/server/src/regions/` with `sync-sweep.ts` (sender, reconciliation,
heartbeat, `regionSyncNow`), `apply-route.ts` (`POST /api/internal/region/apply`),
`usage-route.ts` (`POST /api/internal/region/usage`, EU only), `push.ts` (regional hourly push),
`session.ts` (cookie check and touches), `copies.ts` (session and member copies on local
actions); `provisionTenantDatabase` extracted from `provision.ts`; the cron `jobs` list gets
`region-sync` (EU), `region-push`, `region-housekeeping` (regional). **Variables**:
`REGION_HOME_DATABASE`, `REGION_ENDPOINTS` (`na=https://…`), `CONTROL_PLANE_URL`,
`CONTROL_PLANE_SIGNING_KEY` (EU client and admin projects), `CONTROL_PLANE_PUBLIC_KEYS`
(regional), `REGION_SIGNING_KEY` (regional), `REGION_PUBLIC_KEYS` (EU client project),
`REGION_SYNC_HEARTBEAT_URL` (EU client project), `REGION_READS` (regional; 2.27). **Tools**: `pnpm region:status` (pending rows
by age and kind, last reconciliation, per region; read-only, as the migrator);
`pnpm kpi:regions [--gate] [--log]` (`tools/kpi/regions.mjs`); `tools/regions/tcp-gate.mjs`, a
TCP proxy that can be cut, to make the platform database unreachable for one process.

No procedure is added; the staff console's suspend, close and member removal call
`regionSyncNow` after their change.

### 4.6 TS7F

`objectStoreFor(region)` and `opsStoreFor(region)`; `packages/server/src/regions/move-hook.ts`
registered by `tools/db/move.mjs`; the `afterCleanup` hook point in `packages/db/src/copy/hooks.ts`
and `move.ts`; part 11's export, archive and deletion code calls the region's store and, for
deletion, `hostingFor(region)` and `regionSyncNow(tenant, ['removed'])`.

## 5. Isolation, sign-in and permissions

### 5.1 TS7A

What changes: a new role that reads every row (`erp_replicator`), held outside the hosting
projects; the fence and the grants of `CONNECT` at a switch. Tenant isolation inside a database
does not change; sign-in and permissions do not change.

Cases (`tools/standby/test/`): the standby refuses `erp_client` and `erp_admin` connections
until the switch (`42501` at connect); after a switch the standby's application roles pass the
`assertSafeDbRole` checks; the copy of a database holds exactly the primary's rows (per-table
counts and the bucket sums of part 30's verification, reused as a plain function); a fenced
primary refuses both application roles; `standby:init` refuses a database that holds tenants;
no output carries a URL or password (KSB5, with a marker password). Review (Fable): the role
requirements, the publication list, the fence, the order of the switch, the secret handling.

### 5.2 TS7D

What changes: nothing in the platform yet; this is the authentication of every later order
from the control plane. Cases: a changed byte, a body signed by an unknown key, a key id that
names another key, an envelope for another region, one outside the skew, a body over 1 MiB, a
header with two signatures, a replayed id with the memory store: each refused with its code; a
fixed test vector (key, body, signature) checks interoperability. Review (Fable): the signed
bytes, the parsing of the header, constant-time behaviour of the checks (`crypto.verify`), key
loading.

### 5.3 TS7C

What changes: standby credentials in the platform database, a swap of registry credentials at
a switch. Cases: `erp_client` and `erp_admin` get `42501` on `platform.standby_credentials`; a
sealed standby value moved into `database_credentials` does not open (additional data); after a
switch every registry database's client credential reaches the former standby and a stale pool is
refused by TS6A's hosting check (`DATABASE_MISMATCH` cannot happen because ids are copied; the
fence refuses the old side). Review (Fable): the swap and the credential path.

### 5.4 TS7B

What changes: which tenants a deployment serves; a new platform function for the client role
that lists tenant ids by region; the region of a new tenant. Cases (K1,
`packages/server/test/isolation/regions.test.ts`, titles `regions: …`):

1. A host of a North American tenant on the EU API answers `404` for every procedure and route;
   the same the other way.
2. As the client role in an EU process, `getTenantDb` of a North American tenant throws
   `WrongRegionError` before connecting (a statement counter on the North American pool stays 0);
   `withCrossRegion` outside provisioning fails the test that guards it.
3. `sweep_region_tenants('na', …)` returns no EU tenant; the EU cron run touches no North
   American database (statement counter).
4. `signup_set_region` refuses a closed region, a provisioned signup, an unknown signup.
5. A signup with region `na` is provisioned into a database of region `na`, and its subdomain is
   attached to the North American project (mock adapter), never the EU one.
6. `signup.regions` returns only open regions; `signup.start` with a closed one is `VALIDATION`.

K2: no new permission. Review (Fable): the guard, the sweeps, the trigger.

### 5.5 TS7E

What changes: sessions are checked against a regional copy; new functions for the client role in
both databases; a route that takes orders from outside, authenticated by signature; tenant state
from a copy.

Cases (K1, titles `regions: …`):

1. An envelope with a bad signature, an unknown key, another region as recipient, an old
   timestamp, or an id seen before changes nothing (`region.*` rows compared before and after).
2. A session copy of tenant A is not accepted on tenant B's host (`401`), also when A's and B's
   copies are in one home database.
3. A member removed in the EU is refused (`403`) within 65 seconds of the removal (one sweep), and
   at once when staff removed them (`regionSyncNow`).
4. A tenant closed or locked in the EU is `404` or `402` in the region within one sweep.
5. A revoked session (deleted in the EU) is `401` in the region within one sweep.
6. `region.session_check` with another tenant's token hash returns no row; `session_put` for a
   tenant of another region is refused (the tenant is not in `region.tenants`).
7. `region.*` tables: `42501` for both application roles on every table statement.
8. A support session copy expires at its hour and is never extended by a touch.
9. `/api/internal/region/usage` refuses an envelope from a region for a tenant of another region
   (the item is skipped), an older `issuedAt`, and any envelope on a regional deployment.
10. `region_snapshot` of a tenant carries only that tenant's members and sessions.
11. Two deliveries of the same version in either order leave the same copy; a lower version never
    replaces a higher one.

K2: no new permission. Reviews (Fable): the platform functions and triggers; the region store;
the session check in the request path (sign-in); the copies written on sign-in and sign-out; the
whole route of an order from the sender to `region.apply`.

### 5.6 TS7F

Cases: the hook copies only keys listed in the moving tenant's `file_objects` (a planted object
of another tenant under the same prefix shape is not copied; keys are built by
`objectStore`'s own key function from the tenant id and file id); after the switch the old
region answers `404` for the tenant's host and has no copy of its sessions; an export of a North
American tenant writes nothing to the EU ops store (two local folders); deletion removes only that
tenant's prefix in its region's bucket. Review (Fable): the hook and the deletion path.

## 6. Frozen contract clauses changed

Each with its `- CONTRACT` line in `docs/DECISIONS.md` (`pnpm contract:record`) and the review
report of the step. TS7A, TS7D and TS7F change none.

### 6.1 TS7C

- **`docs/contracts/tenancy.md` §1.7**, appended: "`erp_admin` holds no privilege on
  `platform.standby_credentials` (S7)."

### 6.2 TS7B

- **§3**, rows added: `regions_open()`, `signup_set_region(signup_id uuid, region text)`,
  `sweep_region_tenants(region text, after uuid, lim int)`, as 3.3. The `provision_tenant` row,
  appended to its database sentence: "; its region is the region of the signup with the tenant's
  subdomain (`platform.signups.region`, trigger `platform.tenants_choose_region`, which runs before
  the placement trigger) (S7)".
- **§4.1**, appended: "For the role `client`, a database whose serving region
  (`platform.regions.serving_region`) is not the deployment's `APP_REGION` is refused with
  `WrongRegionError` before any connection is opened, except inside `withCrossRegion`, which only
  provisioning uses (S7)."

### 6.3 TS7E

- **§1.4**, appended: "`region` (tenant databases): `USAGE` on the schema and `EXECUTE` on the
  functions of `docs/ARCHITECTURE.md` section 3, 'Regional copies' (S7)."
- **§3**, rows added: the nine functions of 3.4.
- **§4.1**, appended: "In a regional deployment (`APP_REGION` is not the control plane's region)
  the database id and the tenant's state are read from the regional copy
  (`region.tenant_database`, `region.resolve_host`) in the database named by
  `REGION_HOME_DATABASE`, with the same caching (S7)."
- **§4.2**, appended: "In a regional deployment `resolveTenant` calls `region.resolve_host` of
  the home database instead of `platform_api.resolve_host`; the result and the preview rule are
  the same (S7)."
- **§4.1**, the sentence appended by TS7B: a record line saying that the exception
  `withCrossRegion` is removed (provisioning's tenant part runs in the region, 2.26), so the
  refusal has no exception.
- **§6**, a clause added: "**6.4** In a regional deployment the session is checked against the
  regional copy (`region.session_check`, keyed by the tenant the session was issued for and the
  SHA-256 of its token); the rules of §6.1 and §6.2 hold unchanged. The copy is written when the
  session is created or ended in that deployment, and from the control plane's messages
  otherwise (S7)."
- `client-role.extras.json` (not frozen) lists the new functions and the schema.

Expected to pass unchanged in every track: `rls-catalog.test.ts`, `client-role.test.ts`,
`sql-isolation.test.ts`, `tenant-context.test.ts`, `resolve-tenant.test.ts`, `write-path.test.ts`,
`platform-api.test.ts`, `session-tenant.test.ts`, `session-handoff.test.ts`, `auth-routes.test.ts`,
`auth-hooks.test.ts` (they run in an EU deployment, which behaves as today).

## 7. What people using the app notice

| Track | Who | What | How it is kept small |
| --- | --- | --- | --- |
| TS7A, TS7C | nobody, until switched on | nothing | the request path does not change |
| TS7A, TS7C | everyone, in a disaster | the outage lasts until the switch-over is done (target 4 hours; the scripted part takes minutes); changes of at most about a minute before the loss may be gone; nobody is signed out | rehearsed; the lag alert fires at one minute |
| TS7A, TS7C | everyone, at a planned switch (switching back, a production rehearsal) | the app pauses for about two minutes: "The service is briefly unavailable. Please try again in a minute." | announced in advance, at a quiet hour, rare (staging rehearsals twice a year) |
| TS7B | people signing up, once North America is open | a choice "Where your data is stored" on the signup page | shown only when more than one region is open |
| TS7B | North American tenants | until TS7E, each request also reads the EU (slower; down when the EU is down) | TS7E removes it; North America opens only when a customer signs |
| TS7E | North American tenants | a change made by staff or billing reaches them within about a minute; screens that manage members, billing or domains wait for the EU when it is unreachable, the rest keeps working | delivery every minute, at once for staff actions |
| TS7F | a tenant moved to another region | the move's notice and read-only window (part 30); nobody signs out | files copied in the window, verified |

`docs/plan/BUILD_ORDER.md` already lists the move ("S7 for North America"); the planned
switch-over pause is new (section 11).

## 8. Stand-ins and owner work

| What is missing | Stand-in | Line for `docs/HUMAN_TODO.md` |
| --- | --- | --- |
| Where the standby lives (D10) and its host | private local clusters (2.11) | "When you decide where the standby lives (D10): create a PostgreSQL 16 database there (Neon in London, or Amazon RDS in Stockholm, Paris or Dublin), in the hosting region you will switch to; tell Claude Code, which sets it up with `docs/RUNBOOK.md`, 'Set up the standby'." (TS7A) |
| Logical replication on the primary's host | local clusters with `wal_level=logical` | "Neon: switch on logical replication in the project's settings. It cannot be undone and restarts the database once: do it at a quiet hour." (TS7A) |
| `erp_replicator` on both hosts, `pg_signal_backend` for `erp_migrator` | created by the test clusters | "As the host's admin role, create `erp_replicator` on the primary (`LOGIN REPLICATION BYPASSRLS`, `GRANT pg_read_all_data`) and on the standby (`LOGIN BYPASSRLS`, `GRANT pg_create_subscription, pg_read_all_data, pg_write_all_data, pg_monitor`, `GRANT CREATE ON DATABASE`), and `GRANT pg_signal_backend TO erp_migrator` on the primary; run `pnpm standby:check`." (TS7A) |
| The watcher's host next to the standby | `pnpm standby:watch --once` in tests | "Run `tools/standby/Dockerfile` as a small always-on container in the standby's region with the `STANDBY_*` variables; create a heartbeat `standby-lag` (2 minutes) at the uptime service and set `STANDBY_HEARTBEAT_URL`." (TS7A) |
| Vercel API for the switch | driver `local` | "Confirm `pnpm standby:switch --planned --driver vercel` against a staging project once (`docs/RUNBOOK.md`, 'Timed rehearsal of the switch-over'), and write the time into `docs/KPI_LOG.md`; then twice a year." (TS7A) |
| The privacy notice and DPA for a standby in London | none | "If the standby is in London: the privacy notice and the data-processing agreement say that a copy of EU data is kept in the UK (adequacy decision until 27 December 2031)." (TS7A) |
| A standby host for North America | local clusters | "Once North America has tenants and the standby is on: a standby for each North American database in a second North American region (`pnpm db:create --with-standby --standby-region …`)." (TS7C) |
| Bucket replication for files | none | "Set up replication of the files bucket to the standby's region at AWS and put the replica's name into `SWITCH_CLIENT_FILES_S3_BUCKET` and `SWITCH_ADMIN_FILES_S3_BUCKET` of the switch procedure." (TS7C) |
| The worker's second place to run | driver `manual` | "Keep a second place for the job worker in the standby's region (the same container image), stopped, with the standby's database variables; the switch tells you when to start it." (TS7C) |
| The North American hosting project | `tools/dev/region-router.mjs`, two local API processes | "When the first North American customer signs (D9): create a second Vercel project from `apps/client`, set the variables of `docs/RUNBOOK.md`, 'Open the North American region', add the secret `VERCEL_CLIENT_NA_PROJECT_ID`, create the shared database `pnpm db:create --region na --kind shared --host neon --id na1`, then `pnpm regions:set --id na --open true`." (TS7B) |
| Whether a specific subdomain can live on another project than the wildcard | the router | "Check at Vercel that `<name>.vanyre.app` can be attached to the North American project while `*.vanyre.app` stays on the EU one; if not, tell Claude Code (every subdomain is then attached one by one)." (TS7B) |
| North American providers | local folders, fake inbox | "A files bucket in `us-east-1` with malware scanning (as part 3's), `EMAIL_REGION=us-east-1`, the Anthropic key, on the North American project." (TS7B) |
| Signing keys | generated in tests | "Run `pnpm regions:keygen --kid cp1` and `--kid na1`; put the private keys into `CONTROL_PLANE_SIGNING_KEY` (EU projects) and `REGION_SIGNING_KEY` (North American project), the public ones into `CONTROL_PLANE_PUBLIC_KEYS` and `REGION_PUBLIC_KEYS`; keep copies in the password manager." (TS7E) |
| Region addresses and heartbeat | local URLs | "Set `REGION_ENDPOINTS`, `CONTROL_PLANE_URL`, `REGION_HOME_DATABASE=na1`; create a heartbeat `region-sync` (5 minutes) and set `REGION_SYNC_HEARTBEAT_URL`." (TS7E) |
| North American ops bucket | a local folder | "An ops bucket in `us-east-1` (as part 11's) with `OPS_S3_BUCKET_NA`, `OPS_S3_REGION_NA`; `FILES_S3_BUCKET_NA` and friends on the EU projects, so the staff console reaches North American files for exports and deletion." (TS7F) |

Vendor details written from memory; each step's builder checks the vendor's documentation where
it can be reached, and otherwise keeps the stand-in and adds the line above: PostgreSQL 16's
rules for subscriptions owned by a non-superuser (`pg_create_subscription`, `password_required`,
`run_as_owner`, row security on the subscriber) can be checked in the installed server's
behaviour by the tests themselves; Neon's logical replication switch, which attributes its admin
role has (`REPLICATION`, `BYPASSRLS`), whether a non-superuser may own a subscription there, the
slot limit (10) and the removal of a slot unused for about 40 hours, and the Neon region id for
North America; Amazon RDS's `rds.logical_replication` parameter and `rds_replication` role;
Vercel's REST calls for project variables and deployments, choosing a deployment's region, and
attaching one subdomain to another project than its wildcard; Better Auth's cookie format and
`databaseHooks.session.create.after`.

## 9. Tests and measurements

Suites: `pnpm test` (the standby tests start private clusters; the region tests use the local
target `regions`); `pnpm test:split` stays green; `pnpm test:e2e` (TS7B: the Playwright project
`regions`, `e2e/regions/signup-na.spec.ts`; TS7E: `e2e/regions/control-plane-down.spec.ts`);
`pnpm test:a11y` for the signup page with two regions.

| KPI | Target | Command | Track |
| --- | --- | --- | --- |
| K1 | 0 leaks; every tenant table and procedure covered; the cases of section 5 | `pnpm kpi:k1 --gate` | TS7B, TS7E, TS7F |
| K2 | 100 % | `pnpm kpi:k2 --gate` | TS7B, TS7E |
| K4 | 0 failed of at least 5,000 during an upgrade | `pnpm kpi:k4 --gate` | every track with a migration |
| K3, K5, K6, K7 | not worse than at the start | `pnpm kpi:k3` … `pnpm kpi:k7` | TS7B, TS7E |
| KSB1 | lag under the rehearsal's write load: p95 at most 5 s, never above 60 s (build machine) | `pnpm rehearse:standby --gate` | TS7A |
| KSB2 | disaster switch: scripted stages at most 300 s; sign-in and a known record work after; 0 acknowledged writes lost that are older than `dataUpTo` | `pnpm rehearse:standby --gate` | TS7A |
| KSB3 | planned switch back: 0 acknowledged writes lost; pause at most 120 s | `pnpm rehearse:standby --gate` | TS7A |
| KSB4 | every table of every migrated database published or skipped with a reason; every published table has a key | `pnpm test tools/standby/test/tables.test.ts` | TS7A |
| KSB5 | 0 URLs or passwords in the output, logs and errors of the standby commands | `pnpm test tools/standby/test/no-leak.test.ts` | TS7A, TS7C |
| KSB6 | every registry database has a streaming standby after `standby:init --registry`; `db:migrate --all` migrates each standby before its primary; a region's switch reaches every database through the swapped credentials | `pnpm rehearse:standby --registry --gate` | TS7C |
| KRG1 | 100 % of the tampering and replay cases refused | `pnpm test packages/regions` | TS7D |
| KRG2 | 100 % of the region-guard cases (5.4) | `pnpm test packages/server/test/isolation/regions.test.ts` | TS7B |
| KRG3 | a signup in North America ends in a workspace whose records are in the North American database | `pnpm test:e2e --project regions` | TS7B |
| KRG4 | from a change in the platform to the region's copy: at most 65 s with the 60 s cron; delivery itself at most 5 s at p95 | `pnpm kpi:regions --gate` | TS7E |
| KRG5 | platform database unreachable for the North American process for 10 minutes: a signed-in member's reads and saves fail 0 times of at least 1,000 | `pnpm kpi:regions --gate` | TS7E |
| KRG6 | 0 queries on the platform database for the ordinary requests of 2.27 | `pnpm test packages/server/test/regions/no-platform-reads.test.ts` | TS7E |
| KRG7 | removed member, closed tenant, revoked session refused in the region within 65 s; at once after a staff action | `pnpm kpi:regions --gate` | TS7E |
| KRG8 | a tenant with files moved from `eu` to `na`: 0 objects differing; nobody signed out; the old region refuses the host | `pnpm test packages/server/test/regions/move.test.ts` | TS7F |
| KRG9 | export and deletion of a North American tenant write and remove only in North American stores | `pnpm test packages/server/test/regions/lifecycle.test.ts` | TS7F |

`pnpm kpi:regions` runs the EU and North American API processes in process on target `regions`,
with the sender every 60 s (and a fast mode of 5 s for the delivery measure), seeds a North
American tenant with members, makes changes in the platform and polls the region's copy for each,
then cuts the platform database for the North American process with `tools/regions/tcp-gate.mjs`
and runs the load of `pnpm kpi:k4` against the signed-in member for 10 minutes (`--quick`: 1
minute, used by the tests). `--log` appends rows to `docs/KPI_LOG.md`.

## 10. Interfaces other parts rely on

No later part builds on S7. Stable for operators and for later repairs:

- Commands: `standby:check`, `standby:init`, `standby:migrate`, `standby:status`, `standby:watch`,
  `standby:resume`, `standby:switch`, `standby:cleanup`, `rehearse:standby`, `regions:keygen`,
  `regions:set`, `region:status`, `kpi:regions`.
- `STANDBY_SKIP` (`tools/standby/tables.mjs`): a later table that must not be copied gets a line
  with its reason; a later table without a primary key fails KSB4.
- `tools/standby/targets.json`: a later service running next to the database adds a target.
- `STANDBY_AFTER_SWITCH`: a later disposable state adds its rebuild command.
- The marking triggers (2.23): a later table read by `tenant_runtime`, `billing_stage` or
  `resolve_host` gets a trigger, or `packages/db/test/regions/triggers.test.ts` fails.
- `sweepLocalTenants`: a later loop over tenants in client code uses it, or
  `tools/checks/region-sweeps.mjs` fails.
- `regionSyncNow(tenantId, kinds)` for a later staff action whose effect a person waits for.

Assumed about parts not built yet (each track follows the code where a detail differs):

- TS6A: `platform.databases.region`, `tenantDatabaseIds({ region })`, `openTenantPool`, sealed
  credentials (`seal.ts`), the placement trigger `tenants_place` (2.16 relies on its name
  sorting after `tenants_choose_region`). TS6B: `migrationTargets(env)`, `db:create` and its
  stages, `hosts/regions.ts`, `DATABASE_ROLES`, `tools/neon-mock`. TS6D: `registerMoveHook`
  with `crossRegion`, `preflight`, `beforeSwitch`, `afterSwitch`; the switch sets
  `platform.tenants.region`.
- T01A: the `deploy` job of `.github/workflows/ci.yml` and its secrets; `platform_api.billing_stage`;
  the sign-in library reaching `auth` through functions (the triggers of 2.23 are on the tables
  and do not depend on it); `tenantDomain()`.
- T02A: schema `pgboss`, `jobs.due`, `jobs.workers`, `pnpm jobs:rebuild`, `apps/worker`.
- T03: `objectStore()` reading `FILES_S3_*`, `tenant.file_objects` with `sha256`, `removeTenant`.
- T06A: `pnpm feed:reset -- --all`. T11A: dated parts made ahead of time by an hourly tick.
  T11F: the ops store (`OPS_S3_*`), export, archive and deletion phases. T12H: `erp_ops` (fenced
  like the other application roles when it exists).
- Part 9 (T09C): `EMAIL_REGION` read from the deployment's environment.

## 11. Corrections

- **Split, needs and sizes.** `autobuild/tracks.json` has TS7A (3 steps, needs T02A, T01C,
  TS6A, TS6B) and TS7B (8 steps, needs TS6A, TS6B, TS6D). The work is 54 steps in six tracks:
  - **TS7A** (13), needs nothing unmerged: it starts today (T01C is merged; the registry and the
    worker are TS7C's).
  - **TS7D** (4), needs nothing unmerged: it starts today.
  - **TS7C** (7), needs TS7A, TS6A, TS6B, T02A, T03.
  - **TS7B** (11), needs TS6A, TS6B, T01A, TS7A. Not TS6D: moving between regions is TS7F's.
  - **TS7E** (13), needs TS7B, TS7D.
  - **TS7F** (6), needs TS7E, TS6D, T03, T11F.
- **Shared files** where two of these tracks add lines: `tools/standby/*` and `targets.json`
  (TS7A creates; TS7B, TS7C add), `packages/db/src/regions.ts` (TS7B creates; TS7E adds),
  `packages/server/src/middleware/host.ts` and `session.ts`, `tenant-state.ts` (TS7B, TS7E),
  `packages/server/src/cron.ts` (TS7B, TS7E), `packages/server/src/adapters/hosting.ts` (TS7B,
  TS7F), `packages/server/src/regions/` (TS7B creates; TS7E, TS7F add),
  `packages/db/src/tenant-db.ts` (TS7B, TS7E), `packages/db/src/platform-api.ts`,
  `packages/db/test/client-role.extras.json` (TS7B, TS7E), `docs/contracts/tenancy.md` (TS7B,
  TS7C, TS7E), `.github/workflows/ci.yml` and `tools/checks/ci-workflow.mjs` (TS7A, TS7B),
  `packages/api-contract/src/errors.ts` (TS7A, and TS6A outside this part), `.env.example`,
  `package.json` scripts, `tools/accept/suites.json`, the catalogs, and the shared documents.
- **The roadmap's routing** ("Vercel middleware or Cloudflare") and decision 004's edge router:
  replaced by attaching each hostname to its region's hosting project (2.17).
- **Decision 019** keeps the entitlement snapshot in each tenant's database (`tenant_runtime`):
  the copy is in the region's home database (2.22).
- **Part 30, 10.2** says "TS7A inserts each standby before its primary" in `migrationTargets`
  and the switch-over replaces registry credentials: both are TS7C's; TS7A works from the
  environment. **Part 30, 10.1**: the move hook has no point after the cleaning; TS7F adds
  `afterCleanup`.
- **`docs/plan/BUILD_ORDER.md`, "What interrupts people using the app"**: add for S7 a pause of
  about two minutes for everyone at a planned switch-over (switching back after a disaster, a
  rehearsal on production), announced in advance. The S7 rows' sizes stand for code; the steps
  are as above.
- **Known limit, later improvement.** The staff console's operations on North American tenants
  (export, deletion, upgrades) run in the EU and reach the North American databases through the
  registry; a regional executor of staff operations would remove the last EU reach into a
  regional database (decision 011's target), after T12H.
- **Decision 025** names "the worker of S2 … and file storage of F2" as joining the switch-over:
  done by TS7C, which therefore needs T02A and T03.
