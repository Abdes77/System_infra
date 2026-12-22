# Spec of track TS7C: a standby for every registry database; the worker and the files join the switch-over

Part 31 of `docs/plan/BUILD_ORDER.md` (groups that wait for a trigger), work group S7, standby
part, of `docs/plan/ROADMAP.md`. The design is `docs/design/part-31.md`, sections 2.13, 2.14,
3.2, 4.3, 5.3, 6.1. Step ids `TS7CS01` to `TS7CS07`. Migration: platform `3105`; no online
step. Branch `claude/final-build-ts7c`.

Words as in the design; the *registry* is S6's `platform.databases` with sealed credentials in
`platform.database_credentials`.

## Where the track starts

Needs TS7A (the standby engine: `tools/standby/`, `standby:*` commands, `targets.json`,
`STANDBY_AFTER_SWITCH`, the private clusters), TS6A (registry, `seal.ts`, `tenantDatabaseIds`,
`openTenantPool`), TS6B (`migrationTargets(env)`, `pnpm db:migrate --all`, `pnpm db:versions`,
`pnpm db:create` with `hosts/*`, `DATABASE_ROLES`, `tools/neon-mock`), T02A (the job worker
`apps/worker`, the staff worker, `pnpm jobs:rebuild`) and T03 (`objectStore()` with
`FILES_S3_BUCKET`, `FILES_S3_REGION`). The planner compares every name here with the code as
merged; where a detail differs, the code wins and the step report says so.

## Requirements

- **Q31.30 Tables.** Platform `3105_database_standbys.sql` exactly as design 3.2.
  `erp_client` and `erp_admin` get `42501` on any statement against
  `platform.standby_credentials`; tenancy §1.7 gets the appended sentence of design 6.1 with its
  record line. `pnpm db:migrate --all` passes twice; `pnpm check:migrations` passes; the Drizzle
  description matches.
- **Q31.31 Pairs from the registry.** `tools/standby/registry.mjs` with `registryPairs({ region?
  })` (design 2.13): every registry database of kind `shared` or `dedicated`, state `active` or
  `draining`, with a standby not `retired`, plus the environment's pairs (the platform database's
  pair stays in `STANDBY_*`). Standby credentials sealed under
  `erp-standby-credential:v1:<database id>:<role>`; a value moved into `database_credentials` does
  not open. Every TS7A command accepts `--registry` and `--region <serving region>`; `pnpm
  standby:watch --registry` writes `state`, `lag_seconds`, `checked_at`, `error`.
- **Q31.32 Migrations.** `migrationTargets(env)` puts each standby right before its primary;
  `pnpm db:migrate --all` runs `standbySync` for every pair after the primaries; `pnpm
  db:migrate` without `--all` keeps TS7A's refusal while a standby is configured; `pnpm
  db:versions` lists standbys with their status. A test on private clusters (platform, `main`,
  `b`, each with a standby) checks the order from the migrator's statement log.
- **Q31.33 Creating with a standby.** `pnpm db:create … --with-standby --standby-host
  neon|postgres|local --standby-region <r> [--allow-restart]` (design 2.13): the standby
  database, `erp_replicator` on both sides with the attributes of TS7A, migrations, sealed
  credentials, `standby:init`; Neon through `tools/neon-mock` (project in the standby region; the
  logical-replication setting on the primary's project only with `--allow-restart`). Resumable
  by `--id` like the rest of `db:create`. `DATABASE_ROLES` gets `erp_replicator`.
- **Q31.34 Switch-over of a region.** `pnpm standby:switch --region <r>` switches every pair of
  that serving region and then swaps each registry database's credentials with its standby's in
  one transaction per database (design 2.14), sets the standby rows to `switched`, and runs
  `jobs:rebuild`. `targets.json` gets the target `worker` (driver `manual`, the worker's database
  variables) and the variables `FILES_S3_BUCKET`, `FILES_S3_REGION` on the client and admin
  targets. A test on private clusters with the registry: after the switch, a tenant of `b` reads
  and writes through `getTenantDb` on the former standby within one registry refresh; the old side
  refuses application roles.
- **Q31.35 Rehearsal across the registry.** `pnpm rehearse:standby --registry [--gate] [--log]`:
  three databases, each with a standby, a disaster switch of region `eu`, a switch back; KSB6.
- **Q31.36 Isolation.** The cases of design 5.3; KSB5 extended to the new commands.
- **Q31.37 Documents.** Added lines only: `docs/RUNBOOK.md` ("Set up the standby" and "Switch to
  the standby" gain the registry and the region, the worker and the files), `docs/ARCHITECTURE.md`
  (section 3: the two tables), `docs/HOWTO.md` ("Create a database with its standby"),
  `docs/HUMAN_TODO.md` (the TS7C lines of design section 8), `docs/THREAT_MODEL.md` (standby
  credentials, the swap).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KSB6 every registry database protected | 100 % streaming after `standby:init --registry`; each standby migrated before its primary; after a region's switch every database reached through the swapped credentials | `pnpm rehearse:standby --registry --gate` |
| KSB5 secrets in output | 0 | `pnpm test tools/standby/test/no-leak.test.ts` |
| KSB1 to KSB4 | as TS7A, not worse | `pnpm rehearse:standby --gate`, `pnpm test tools/standby` |
| K1, K2 | 0 leaks; 100 % | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K4 | 0 failed of at least 5,000 (one migration) | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing while the standby is off. Once on, a switch-over also moves the job worker (emails,
workflows wait in the outbox until it runs again, nothing is lost) and points the apps at the
replica of the files.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §1.7, appended: `erp_admin` holds no privilege on `platform.standby_credentials` | TS7CS01 |

## Out of scope

- Creating any hosted standby; switching logical replication on at Neon in production.
- A staff page for standbys (the commands and the uptime heartbeat serve).
- Regions other than those the registry names; the North American region itself (TS7B).

## Decisions taken by default

- A standby is a row of `platform.database_standbys`, not a registry row (design 2.13).
- Standby credentials sealed with their own additional data; the platform database's own pair
  stays in the environment.
- The swap of credentials at a switch makes the registry point at the new primaries; ids stay.
- The worker target is `manual` until its host has an API; files switch by variables (2.14).

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TS7CS01 | Tables and pairs from the registry | build | Platform `3105`; `registry.mjs`; sealing of standby credentials; `--registry`, `--region` on the commands; tenancy §1.7 with its record line; `tools/standby/test/registry.test.ts`, the `42501` cases. Proven by those tests, `pnpm db:migrate --all` twice, `pnpm kpi:k4 --gate` | opus, high | fable, high | Q31.30, Q31.31, Q31.36 |
| TS7CS02 | Standbys first in `migrationTargets` | build | `migrate-targets.ts`, the sync after `--all`, `versions.ts`; `packages/db/test/migrate/standby-order.test.ts`. Proven by that test | opus, medium | opus, high | Q31.32 |
| TS7CS03 | `db:create --with-standby` | build | The stage in `create.ts`, host adapters, `DATABASE_ROLES`, `tools/neon-mock` call; `packages/db/test/hosts/standby.test.ts` (local and Neon stand-in). Proven by that test | opus, high | opus, high | Q31.33 |
| TS7CS04 | Switch-over of a region; worker and files | build | `--region` in `switch.mjs`, the credential swap, standby rows `switched`, `jobs:rebuild`; `targets.json` lines; `tools/standby/test/switch-registry.test.ts`. Proven by that test | opus, high | fable, high | Q31.34, Q31.36 |
| TS7CS05 | Rehearsal across the registry | build | `--registry` in `tools/rehearse/standby.mjs`; KSB6 with `--gate` and `--log`. Proven by `pnpm rehearse:standby --registry --gate --log` | opus, medium | opus, medium | Q31.35 |
| TS7CS06 | Acceptance: run and record | accept | The commands of "A track is finished when" (`autobuild/CHAIN.md`) and the KPI table through `pnpm accept:run` with the suites this track adds (`standby-registry`) | sonnet, medium | none | all |
| TS7CS07 | Documents | docs | The added lines of Q31.37 | sonnet, medium | sonnet, medium | Q31.37 |

Order: TS7CS01, then TS7CS02 and TS7CS03 (independent), TS7CS04 (after TS7CS01 and TS7CS02),
TS7CS05 (after TS7CS03 and TS7CS04), TS7CS06, TS7CS07.
