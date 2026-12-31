# Spec of track TS7A: the standby copy in a second region (engine, switch-over, rehearsal)

Part 31 of `docs/plan/BUILD_ORDER.md` (groups that wait for a trigger), work group S7, standby
part, of `docs/plan/ROADMAP.md`. The design is `docs/design/part-31.md`; it holds the exact
names (tables, functions, files, variables, stages), and this spec points at its sections.
Step ids `TS7AS01` to `TS7AS13`. Migrations: platform `3100`, tenant `3101`; no online step.
Branch `claude/final-build-ts7a`.

Words: *primary*, *standby*, *pair*, *lag*, *fence*, *switch-over* (disaster and planned) as in
the design's word list.

## Where the track starts

Needs nothing that is not merged: `main` holds the MVP, T00, TCI and T01C. From T00 it uses the
frozen-contract guard, `--gate` on KPI commands and `pnpm accept:run`; from T01C the backup tool
(`tools/backup/`: the `name=url` maps, the cleaning of secrets from errors, the role check), the
recovery rehearsal helpers (`tools/rehearse/lib.mjs`, `recovery.mjs`) and the runbook section
"Come back at another host from the nightly copy".

The code today: one database holds platform and tenant data locally and at launch;
`packages/db/src/migrate.ts` migrates the platform URL and every tenant URL of the environment
(`assertDirectUrl` refuses a pooler); `apps/*/vercel.json` set region `fra1`, checked by
`tools/checks/deploy-config.mjs`; `.github/workflows/ci.yml` has jobs `verify`, `e2e`, `migrate`;
the write path opens `begin read write` explicitly (`packages/db/src/tenant-db.ts`). The shared
local cluster runs with `wal_level = replica`; PostgreSQL 16 binaries are in
`/usr/lib/postgresql/16/bin`.

Tracks running beside it touch some of the same files: T01A adds a `deploy` job to `ci.yml`
and changes `ci-workflow.mjs`; TS6A adds `TENANT_MOVING` to `packages/api-contract/src/errors.ts`
and the server's error mapping; TS6B rewrites target selection in `migrate.ts`. Whichever merges
second keeps both changes. This track's change to `migrate.ts` is one refusal in its command
entry.

## Requirements

- **Q31.1 Schema `standby`.** Platform `3100_standby.sql` and tenant `3101_standby.sql`, the same
  idempotent statements of design 3.1 (`standby.heartbeat`, `standby.state`, `standby.beat()`),
  no grant to any application role. `pnpm db:migrate` passes twice on targets `dev`, `test` and
  `split`; `pnpm check:migrations` passes; the frozen catalog and role tests pass unchanged.
- **Q31.2 Private clusters for tests.** `tools/standby/pg-local.mjs` as design 2.11: `initdb`
  (through `runuser -u postgres` when root), scram for host connections, `wal_level=logical`, a
  free port, the roles of `pnpm db:setup` plus `erp_replicator` and `erp_backup` with the
  attributes of design 2.3; `url(db, role)`, `stop()`, `kill()`. Missing binaries fail with a
  message naming `PG_BINDIR`, never a skip; the builder checks that the GitHub runner of the
  `verify` job has the PostgreSQL 16 server binaries and adds an install step to `ci.yml` if not. A test starts two clusters, migrates both with `migrate()` and
  stops them; nothing is left running or on disk.
- **Q31.3 Tables.** `standbyTables(sql)` and `STANDBY_SKIP` (design 2.2) and
  `checkPublishable(sql)`. KSB4: `tools/standby/test/tables.test.ts` migrates a database and fails
  when a table is neither listed nor skipped with a reason, when a partition is listed, or when a
  listed table has no primary key and no `replica identity full`.
- **Q31.4 Configuration and secrets.** `loadStandbyConfig(env)` (design 4.1): the three maps, the
  primaries by name from the database environment, one pair `main` when the platform and `main`
  are one database, direct URLs only, names checked; every error and log line cleaned of URLs and
  passwords. KSB5: `tools/standby/test/no-leak.test.ts` runs every command with a marker password
  and scans output, logs and thrown messages.
- **Q31.5 Set-up.** `pnpm standby:check` reports missing role attributes on both sides by name.
  `pnpm standby:init [--names] [--rebuild]` does design 2.9 in order: the guard against a live
  database (role `none` and no tenant rows, or `--rebuild` with role `standby`), roles in
  `standby.state`, the standby fenced, published tables truncated on the standby, the publication
  `erp_standby` (`publish_via_partition_root`), parts mirrored, the subscription
  `erp_standby_<name>` (`copy_data`, `run_as_owner`, `disable_on_error`, slot
  `erp_standby_<name>`), and waiting until every table is copied. Tests on two private clusters:
  after `init`, per-table counts and bucket sums equal on both sides; a database with a tenant row
  is refused; a second `init` changes nothing; `--rebuild` copies again.
- **Q31.6 Migrations first on the standby, and keeping in step.** `pnpm standby:migrate` runs the
  standbys' migrations, then the primaries', then `standbySync` (design 2.4, 2.5); without
  `STANDBY_URLS` it equals `pnpm db:migrate`. `pnpm db:migrate` refuses while `STANDBY_URLS` is
  set, with the message of design 2.4. `standbySync` creates missing parts on the standby and
  drops parts the primary dropped, adds new tables to the publication and refreshes the
  subscription, and copies sequence values. CI's `migrate` job calls `pnpm standby:migrate` with
  `STANDBY_URLS` and `STANDBY_REPLICATOR_URLS`; `tools/checks/ci-workflow.mjs` and its fixtures
  learn it. Tests: a migration that adds a table and a column, applied by `standby:migrate` while
  rows are written, leaves the copy streaming and equal; a part made on the primary appears on the
  standby after a sync.
- **Q31.7 Status and watch.** `standbyStatus(pair)` and `pnpm standby:status` (design 2.6) with
  the states `streaming`, `copying`, `disabled`, `broken`, `unreachable`; `pnpm standby:watch
  [--once] [--interval <s>]` beats every 10 s, checks every 60 s, syncs every hour, calls
  `STANDBY_HEARTBEAT_URL` only when every pair is streaming within `STANDBY_LAG_LIMIT_SECONDS`,
  and writes the log lines of design 2.6. `pnpm standby:resume` syncs and enables a disabled
  subscription. `tools/standby/Dockerfile` runs the watcher. Tests: a stopped subscription reads
  `disabled` and gets no heartbeat; a dropped slot reads `broken`; a held lock that blocks the
  apply worker makes the lag grow past the limit and stops the heartbeat (local listener).
- **Q31.8 Switch-over.** `pnpm standby:switch --disaster|--planned [--names] [--confirm] [--state]
  [--resume] [--dry-run] [--driver] [--log]` with the ten stages of design 2.7, each recorded in
  the state file, `--resume` continuing after the last finished stage. Without `--confirm` it
  prints the plan and changes nothing. Tests on two private clusters: disaster after `kill()`
  (the fence reports `unreachable`, the standby opens, sequences pass the copied maximum plus the
  margin, both application roles connect and pass the safety checks); planned (the primary refuses
  application roles, the final beat arrives, no row written before the fence is missing); a run
  stopped after stage 4 and resumed ends the same.
- **Q31.9 Hosting switch.** `tools/standby/targets.json`, drivers `vercel`, `manual`, `local`
  (design 2.8), `SWITCH_<TARGET>_<VARIABLE>` values, refusal before stage 1 when a listed variable
  has no value; `tools/deploy/regions.mjs` rewrites `regions` in both `vercel.json` of a checkout.
  The `vercel` driver is tested against a local stand-in of the REST calls (`tools/standby/test/
  fake-vercel.ts`); the builder checks Vercel's documentation for the calls and records what it
  could not check in `docs/HUMAN_TODO.md`. `STANDBY_AFTER_SWITCH` runs only scripts that exist.
- **Q31.10 Cleanup and switch back.** `pnpm standby:cleanup --old-primary <name>` (design 2.9)
  drops the publication and the leftover slot and resets the role; the planned switch does it at
  once. A test: after a disaster switch, the old primary started again, cleaned, rebuilt as
  standby of the new primary, then a planned switch back: no acknowledged row lost.
- **Q31.11 The API while the database refuses.** `SERVICE_UNAVAILABLE` (503, `{ retryAfterSeconds
  }`, `Retry-After: 60`) for the connection failures of design 2.10, in the client and staff APIs;
  catalog text in both apps. A server test drives each failure through a procedure; an error inside
  a started transaction stays an internal error.
- **Q31.12 Rehearsal.** `pnpm rehearse:standby [--log] [--gate]` as design 2.12, measuring KSB1,
  KSB2, KSB3; `--log` writes three rows to `docs/KPI_LOG.md`; `--gate` exits 1 on a miss.
- **Q31.13 Documents.** Added lines only: `docs/RUNBOOK.md` sections "Set up the standby", "When
  the standby falls behind", "Switch to the standby (lost region)", "Switch back to the first
  region", "Timed rehearsal of the switch-over"; `docs/ARCHITECTURE.md` (section 15: the standby,
  `standby:migrate`; section 18: the `STANDBY_*` and `SWITCH_*` variables, marked "none" for the
  hosting projects); `.env.example`; `docs/HUMAN_TODO.md` (the TS7A lines of design section 8);
  `docs/THREAT_MODEL.md` (the replicator credential, the fence); `docs/plan/BUILD_ORDER.md` is a
  plan document and is not edited: the pause of a planned switch goes into `docs/BUILD_REPORT.md`'s
  section of the track.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KSB1 lag under write load | p95 at most 5 s, never above 60 s (build machine) | `pnpm rehearse:standby --gate` |
| KSB2 disaster switch | scripted stages at most 300 s; sign-in and a known record work after; 0 acknowledged writes lost older than `dataUpTo` | `pnpm rehearse:standby --gate` |
| KSB3 planned switch back | 0 acknowledged writes lost; pause at most 120 s | `pnpm rehearse:standby --gate` |
| KSB4 tables | 100 % listed or skipped with a reason; every listed table has a key | `pnpm test tools/standby/test/tables.test.ts` |
| KSB5 secrets in output | 0 | `pnpm test tools/standby/test/no-leak.test.ts` |
| K1, K2 | 0 leaks; 100 % (no case added) | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 (two migrations) | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse than at the start | `pnpm kpi:k3` … `pnpm kpi:k7` |

## What changes for people using the app

Nothing while the standby is off, and nothing on the request path once it is on. A message
"The service is briefly unavailable. Please try again in a minute." replaces the internal error
when the database refuses connections. When switched on: in a disaster the platform comes back on
the standby with at most about a minute of changes lost and nobody signed out; a planned switch
(switching back) pauses the app for about two minutes, announced in advance.

## Frozen clauses changed

None. Expected to pass unchanged: every test of `tools/contract-frozen.json`. A needed change is
recorded with `pnpm contract:record`, a `- CONTRACT` line and a review, and named in the step
report.

## Out of scope

- Standbys for the databases of the registry, the standby credentials in the platform database,
  `db:migrate --all` with standbys, `db:create --with-standby`, the worker and files in the
  switch-over: TS7C.
- Choosing where the standby lives (D10), creating any hosted resource, enabling logical
  replication at Neon.
- Reads from the standby; an automatic switch-over; a staff page for the standby.

## Decisions taken by default

- A tool in `tools/standby/`, not code in the request path (design 2.1).
- An explicit table list owned by the migrator; `STANDBY_SKIP` with reasons (2.2).
- One role `erp_replicator` on both sides with the attributes of 2.3; the tool checks, never
  creates, roles.
- `pnpm standby:migrate` migrates standbys first; `pnpm db:migrate` refuses while a standby is
  configured (2.4).
- Lag measured by a replicated heartbeat every 10 s; the alert is a missing uptime heartbeat
  (2.6).
- The fence revokes `CONNECT` and ends application connections; `default_transaction_read_only`
  is not used because the write path begins `read write` (2.7).
- Hosting targets as data, three drivers; no DNS change (2.8).
- `SERVICE_UNAVAILABLE` for connection failures only (2.10).
- Private throwaway clusters for every test that replicates (2.11).

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TS7AS01 | Private clusters | build | `tools/standby/pg-local.mjs`, `tools/standby/test/support.ts` (a migrated pair), `tools/standby/test/pg-local.test.ts`; `.tmp/standby` ignored. Proven by the test (twice in a row, nothing left running: `pgrep -f .tmp/standby` empty) | opus, high | opus, medium | Q31.2 |
| TS7AS02 | Schema, table list, configuration | build | Platform `3100`, tenant `3101`; `tables.mjs`, `config.mjs`, `secrets.mjs`; `tables.test.ts` (KSB4), `config.test.ts`. Proven by `pnpm db:migrate` twice on `dev`, `test`, `split`; those tests; `pnpm kpi:k4 --gate` | opus, high | opus, high | Q31.1, Q31.3, Q31.4 |
| TS7AS03 | Roles and set-up | build | `roles.mjs` (`standby:check`), `setup.mjs` (`standby:init`), `sync.mjs` (parts mirror, publication refresh, sequences); `setup.test.ts`, `sync.test.ts`. Proven by those tests | opus, high | fable, high | Q31.5, Q31.6 |
| TS7AS04 | Migrations first on the standby | build | `migrate.mjs` (`standby:migrate`); the refusal in `packages/db/src/migrate.ts`'s command entry; `ci.yml` `migrate` job; `ci-workflow.mjs` and fixtures; `migrate.test.ts` (a migration under write load). Proven by that test, `pnpm check` | opus, high | opus, high | Q31.6 |
| TS7AS05 | Status and watcher | build | `status.mjs`, `watch.mjs` (`standby:status`, `standby:watch`, `standby:resume`), `Dockerfile`; `watch.test.ts` with a local heartbeat listener. Proven by that test | opus, medium | opus, medium | Q31.7 |
| TS7AS06 | Switch-over, database stages | build | `switch.mjs` stages 1 to 6 and 10, state file, `--resume`, `--dry-run`; `switch.test.ts` (disaster after `kill()`, planned, resume). Proven by that test | opus, high | fable, high | Q31.8 |
| TS7AS07 | Hosting targets and drivers | build | `targets.json`, `hosting.mjs` (three drivers), `after-switch.mjs`, stages 7 to 9; `tools/deploy/regions.mjs`; `hosting.test.ts` with `fake-vercel.ts`. Proven by that test and `pnpm check` | opus, medium | opus, medium | Q31.9 |
| TS7AS08 | `SERVICE_UNAVAILABLE` | build | `errors.ts` entry; the mapping in `packages/server` and `packages/server-admin`; catalog texts; `packages/server/test/request-path/service-unavailable.test.ts`. Proven by that test, `pnpm check` | sonnet, high | opus, medium | Q31.11 |
| TS7AS09 | Cleanup and switch back | build | `cleanup.mjs` (`standby:cleanup`), the planned switch's own cleanup, `--rebuild` path; `switch-back.test.ts`. Proven by that test | opus, medium | opus, high | Q31.10 |
| TS7AS10 | Rehearsal | build | `tools/rehearse/standby.mjs` (`rehearse:standby`), `--log`, `--gate`. Proven by `pnpm rehearse:standby --gate --log` | opus, high | opus, medium | Q31.12 |
| TS7AS11 | Harden | harden | What the reviews of TS7AS03 and TS7AS06 left open; the no-leak test over every command (KSB5); `docs/THREAT_MODEL.md` lines. The review reads the role requirements, the publication list, the fence, the switch order and the secret handling end to end. Proven by `pnpm test tools/standby`, `pnpm rehearse:standby --gate` | opus, high | fable, high | Q31.4, Q31.5, Q31.8 |
| TS7AS12 | Acceptance: run and record | accept | The commands of "A track is finished when" (`autobuild/CHAIN.md`) and the KPI table above through `pnpm accept:run` with the suites this track adds to `tools/accept/suites.json` (`standby`, `rehearse:standby`) | sonnet, medium | none | all |
| TS7AS13 | Documents | docs | The added lines of Q31.13 | sonnet, medium | sonnet, medium | Q31.13 |

Order: TS7AS01, then TS7AS02, TS7AS03 (after both), TS7AS04 and TS7AS05 (after TS7AS03),
TS7AS06 (after TS7AS03), TS7AS07 (after TS7AS06), TS7AS08 (after TS7AS02; independent of the
rest), TS7AS09 (after TS7AS06), TS7AS10 (after TS7AS05, TS7AS07, TS7AS09), then TS7AS11,
TS7AS12, TS7AS13.
