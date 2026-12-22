# Spec of track TS6B: databases created through the host, migrations on every database

Part 30 of `docs/plan/BUILD_ORDER.md` (groups that wait for a trigger), work group S6 of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-30.md` (sections 2.9, 2.10, 2.13, 3.3,
4.2, 5.2); it holds the exact names. Step ids `TS6BS01` to `TS6BS10`. Migration: platform
`3010`; no online step. Branch `claude/final-build-ts6b`.

Words: the *registry* is `platform.databases` with the columns of track TS6A; a *target* is one
database `pnpm db:migrate` migrates; an *owner URL* is the connection of the host's owner role
of a new, empty database; the *stand-in* for Neon is `tools/neon-mock/server.mjs`.

## Where the track starts

Track TS6A is merged. From it this track uses (design section 4.1): the registry columns
(`kind`, `host`, `state`, `accepts_new`, `max_tenants`, `max_bytes`, `provider_ref`,
`size_bytes`, `touched_at`), `platform.database_credentials` and the sealing of
`packages/db/src/seal.ts`, `packages/db/src/registry.ts` (`listDatabases`,
`tenantDatabaseIds`, `databaseUrl`, `openTenantPool`), schema `hosting` with
`hosting.settings.database_id` written by `pnpm db:migrate` and `DatabaseIdentityError`, the
local target `multi`, `pnpm db:databases`. From T00: the frozen-contract guard, `--gate`,
`pnpm accept:run`. The first thing the planner does is compare these names with the code.

The code today: `packages/db/src/migrate.ts` migrates the platform URL and every tenant URL of
the environment, each file in one transaction under an advisory lock, recording
`meta.schema_migrations` in each database; CI's `migrate` job runs `pnpm db:migrate` against the
hosted URLs when its secrets exist (`.github/workflows/ci.yml`); databases are made by hand
(`docs/HUMAN_TODO.md` sections 2 and 3). Part 1 (T01A) adds a `deploy` job that needs `migrate`.

## Requirements

- **Q30.20 Versions table.** Platform migration `3010_database_versions.sql` creates
  `platform.database_versions` as design 3.3. `pnpm db:migrate` passes twice; the migration
  check passes.
- **Q30.21 One ordered list of targets.** `migrationTargets(env)` in
  `packages/db/src/migrate-targets.ts` returns the platform database, the environment's tenant
  databases, then every registry row of kind `shared`, `dedicated` or `restore` in state
  `preparing`, `active` or `draining` not already named, each with its migrator URL. Nothing
  else in the code decides the order.
- **Q30.22 Migrate everything.** `pnpm db:migrate --all` migrates every target, four at a time
  (`--parallel <n>`), and writes one `platform.database_versions` row per registry database
  (applied count, last name, SHA-256 over the sorted `name:checksum` list). `--database <id>`
  migrates one. Without either flag the behaviour is exactly today's. A failure on one database
  makes the command exit non-zero after the others finished, naming it.
- **Q30.23 Versions and the gate.** `pnpm db:versions [--gate] [--json]`
  (`tools/db/versions.mjs`, `databaseVersions()` in `packages/db/src/versions.ts`) reads each
  target's `meta.schema_migrations` and reports `ok`, `behind`, `changed`, `ahead` or
  `unreachable` with the missing and unknown file names. `--gate` exits 1 on `behind`,
  `changed` or `unreachable`; `ahead` is a warning (design 2.9: a rollback must stay possible).
  KDB3: a test builds 12 local databases (registry rows, `local` host), migrates them with
  `--all`, then leaves one behind and expects `--gate` to exit 1.
- **Q30.24 The release waits.** CI's `migrate` job runs `pnpm db:migrate --all` then
  `pnpm db:versions --gate`, with `DATABASE_SECRET_KEYS` from the secrets;
  `tools/checks/ci-workflow.mjs` requires both commands in that job. The job stays skipped while
  its secrets are missing.
- **Q30.25 Roles of a new database.** `DATABASE_ROLES` in `packages/db/src/hosts/roles.ts` lists
  every login role with its attributes (today `erp_migrator`, `erp_client`, `erp_admin`, and
  those of T02A and T01C if merged). A test fails when a role of `tools/db/lib.mjs` is missing
  from it. Roles are created by SQL as the owner, never through a host API; app roles `login
  nosuperuser nobypassrls nocreaterole nocreatedb noreplication`, member of no role.
- **Q30.26 Hosts.** `packages/db/src/hosts/` with `hostFor(host)` and the three adapters of
  design 2.10: `local` (`create database erp_db_<id> owner erp_migrator` as the local
  superuser), `neon` (Neon API through `fetch`, base URL `NEON_API_URL` or
  `https://console.neon.tech/api/v2`, key `NEON_API_KEY`; create a project in the region's Neon
  region with PostgreSQL 16 and the suspend setting; remove; `provider_ref` with project, branch
  and endpoint ids), `postgres` (owner URL from standard input). `regions.ts` maps `eu` to
  `aws-eu-central-1`; `--host neon` with a region Neon lacks (such as `ca`) is refused. The
  builder checks the Neon API documentation if it can be reached; otherwise keeps the stand-in's
  shapes and adds the line of design section 8.
- **Q30.27 Neon stand-in.** `tools/neon-mock/server.mjs` answers create project, get project,
  delete project with Neon's shapes and makes or drops a local database behind each project; a
  port in `PORTS`; tests start it themselves. `packages/db/test/live/neon.live.test.ts` creates
  and removes a real project, skipped without `NEON_API_KEY`.
- **Q30.28 `pnpm db:create`.** The seven stages of design 2.10 in `packages/db/src/create.ts`
  (`createDatabase`), resumable by `--id` (a run stopped after any stage and started again ends
  `active` with one set of roles and one set of credentials). App-role credentials point at the
  pooled host where the host has one, the migrator's and backup role's at the direct host. The
  new database passes `assertSafeDbRole('client')` and `('admin')`, holds the tenant migrations
  and its own id. `--remove <id> --confirm <id>` only for a `retired` database with no tenant
  row pointing at it and no hosting row other than `moved`. KDB4: `active` and safe in under 60
  seconds with `local` and with the Neon stand-in.
- **Q30.29 A created database is like `main`.** On a database made by `db:create`, `erp_client`
  holds exactly the privileges it holds on `main` (the comparison of tenancy §1.2 run against
  both), the role attributes of tenancy §1.1 hold, and `hosting.enter` refuses a wrong database
  id. No command output, log line or thrown message carries a URL or password (KDB10 extended to
  `db:create`, `db:migrate --all`, `db:versions`).
- **Q30.30 Staff procedures.** `databases.list` and `databases.update` with the permissions,
  inputs and outputs of design 4.2; `databases.read` and `databases.manage` in
  `STAFF_PERMISSIONS`, held by `owner`; a staff audit row per update with before and after;
  `DATABASE_IN_USE` answered as `CONFLICT`. No answer carries a credential (a test searches every
  answer for `postgres://` and `v1.`). Staff matrix cases for both.
- **Q30.31 Staff page.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `/databases` in `apps/admin` with the columns and the edit form of design
  2.13, a menu entry, catalog text, logical directions; `e2e/admin/databases.spec.ts` (list,
  stop accepting new tenants, refused disable while tenants exist) and the page in the
  accessibility scan.
- **Q30.32 Documents.** Added lines only: `docs/ARCHITECTURE.md` (sections 3 and 15: the target
  list, `--all`, versions, creation; section 16: the commands), `docs/HOWTO.md` ("Create a
  dedicated database", "Add a login role": the `DATABASE_ROLES` line), `docs/RUNBOOK.md` ("Create
  a dedicated database", "A database holds a release back", "Retire and remove a database"),
  `docs/HUMAN_TODO.md` (the lines of design section 8 for Neon's API key, the project limit and
  the Canadian host), `docs/OPEN_QUESTIONS.md` (E3: what the build found and that the check stays
  owner work), `.env.example` (`NEON_API_KEY`, `NEON_API_URL`).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; every tenant table and procedure covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse than at the start | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |
| KDB3 migrate and gate across 12 databases | all `ok`; gate exits 1 with one behind | `pnpm test packages/db/test/migrate/all.test.ts` |
| KDB4 a created database | `active` and safe in under 60 s (local and Neon stand-in) | `pnpm test packages/db/test/hosts` |
| KDB10 credentials in output | 0 | `pnpm test packages/db/test/registry/no-leak.test.ts` |
| Browser and accessibility | 100 % pass; 0 serious findings (existing screens; no new screen, owner 9 December 2026) | `pnpm test:e2e`, `pnpm test:a11y` |

## What changes for people using the app

Tenants: nothing. Staff: a "Databases" page. Releases: once databases are registered, a release
waits until every one is migrated; four are migrated at a time.

## Frozen clauses changed

None expected. If a step finds one (for instance the role tests run against a created database
need a helper in `packages/db/test/contract/support.ts`), it is recorded with a `- CONTRACT`
line and reviewed, and named in the step report.

## Out of scope

- The worker, the nightly copies and the capacity tick over the registry (TS6C).
- Moving tenants (TS6D), restores (TS6E).
- A staff button that creates a database: creation needs owner and migrator credentials and
  runs as a command (design 2.10).
- Creating anything at a real host during the build.

## Decisions taken by default

- `--all` is opt-in; plain `pnpm db:migrate` keeps today's behaviour (design 2.9).
- A database newer than the build is a warning, not a refusal (2.9).
- One database that fails holds the release; staff can set an empty database `disabled` (2.9).
- Creation is a resumable command; roles are made by SQL; app roles use the pooled host
  (2.10).
- The Canadian case uses host `postgres` with an instance made by hand (2.10; owner work).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old TS6BS09 | Admin `/databases` with the columns and edit form of design 2.13, a menu entry; `e2e/admin/databases.spec.ts` (list, stop accepting new tenants, refused disable while tenants exist); the page in the accessibility scan | admin `databases.list`, `databases.update` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): TS6BS10 → TS6BS09, TS6BS11 → TS6BS10; removed: TS6BS09.

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review by an agent that
did not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TS6BS01 | Target list and `--all` | build | Platform `3010`; `migrate-targets.ts`; `migrate.ts` options `all`, `databaseId`, `parallel`, versions rows; `packages/db/test/migrate/targets.test.ts`, `all.test.ts` (first half). Proven by `pnpm db:migrate` twice, `pnpm db:migrate --target multi --all`, those tests, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q30.20, Q30.21, Q30.22 |
| TS6BS02 | Versions and the gate | build | `versions.ts`, `tools/db/versions.mjs`, scripts; KDB3 in `all.test.ts`. Proven by `pnpm test packages/db/test/migrate` | sonnet, high | opus, medium | Q30.23 |
| TS6BS03 | The release waits in CI | build | `.github/workflows/ci.yml` job `migrate`; `tools/checks/ci-workflow.mjs` and its fixtures. Proven by `pnpm check`, `pnpm check:selftest` | sonnet, medium | opus, medium | Q30.24 |
| TS6BS04 | Roles and the local host | build | `hosts/roles.ts`, `hosts/index.ts`, `hosts/local.ts`, `create.ts` (stages 1 and 3 to 7 with `local`), `packages/db/test/hosts/roles.test.ts`, `local.test.ts`. Proven by those tests | opus, high | fable, high | Q30.25, Q30.28 |
| TS6BS05 | Neon adapter and its stand-in | build | `hosts/neon.ts`, `hosts/regions.ts`, `tools/neon-mock/server.mjs` with its test, `PORTS` entry, `packages/db/test/hosts/neon.test.ts` against the stand-in, `packages/db/test/live/neon.live.test.ts`. Proven by `pnpm test packages/db/test/hosts tools/neon-mock` | opus, high | opus, high | Q30.26, Q30.27 |
| TS6BS06 | Other hosts and the command | build | `hosts/postgres.ts`; `tools/db/create.mjs` (`pnpm db:create`, `--remove`); resumption test (stop after each stage); KDB4. Proven by `pnpm test packages/db/test/hosts tools/db/test/create.test.ts` | opus, medium | opus, high | Q30.26, Q30.28 |
| TS6BS07 | A created database is like `main` | test | The tenancy §1.1 and §1.2 comparisons run against a created database; `hosting.enter` there; KDB10 extended; repairs. Proven by `pnpm test packages/db/test/hosts packages/db/test/registry`, `pnpm kpi:k1 --gate` | opus, high | fable, high | Q30.29 |
| TS6BS08 | Staff procedures | build | `packages/api-contract-admin` router `databases`, `roles.ts`, `packages/server-admin/src/procedures/databases.ts`, audit rows, staff matrix cases, `packages/server-admin/test/databases.test.ts`. Proven by `pnpm test packages/server-admin/test`, `pnpm kpi:k2 --gate` | opus, medium | opus, high | Q30.30 |
| TS6BS09 | Acceptance: run and record | accept | The commands of "A track is finished when" (`autobuild/CHAIN.md`) and the KPI table above through `pnpm accept:run` with the suites this track adds to `tools/accept/suites.json` (`migrate-all`, `hosts`); K3, K5, K6, K7 read once | sonnet, medium | none | all |
| TS6BS10 | Documents | docs | The added lines of Q30.32 | sonnet, medium | sonnet, medium | Q30.32 |

Order: TS6BS01, TS6BS02, TS6BS03 in that order; TS6BS04 after TS6BS01; TS6BS05 and TS6BS06
after TS6BS04 (TS6BS06 after TS6BS05); TS6BS07 after TS6BS06; TS6BS08 after TS6BS01;  then TS6BS09 and TS6BS10.
