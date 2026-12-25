# Spec of track TS10A: generated tables (plans, migrations and the runner)

Part 33 of `docs/plan/BUILD_ORDER.md` (the groups that wait for a trigger), first track of work
group S10 of `docs/plan/ROADMAP.md`. The design is `docs/design/part-33.md`; it holds the exact
names and shapes, and this spec points at its sections. Requirement ids `Q33.1` to `Q33.12`; step
ids `TS10AS01` to `TS10AS11`. Migrations: platform `3300`, tenant `3301`; no online step. Branch
`claude/final-build-ts10a`. Later tracks TS10S and TS10B need this one.

Words: a *plan* is JSON describing one generated table (type id, and per field a kind and an
indexed flag). A *generated migration* is SQL rendered from a plan by fixed templates and applied
by the migration runner as `erp_migrator`. A *generated table* is `tenant.rt_m_<40 hex>`, one per
type of one tenant. A *placement* is the per-tenant record of where a type's records live.

## Where the track starts

- `main` holds the MVP and tracks T00, TCI and T01C. From T00: the frozen-contract guard (`pnpm
  contract:record`, the record lines in `docs/DECISIONS.md`, `node tools/checks/frozen.mjs
  --reviewed`), `--gate` on the KPI commands, `pnpm accept:run --only … --strict`, the findings
  check with `--closed <step id>`.
- Migrations: `packages/db/src/migrate.ts` applies every file of
  `packages/db/migrations/{platform,tenant}` not yet in `meta.schema_migrations`, per database, under
  the advisory lock `erp:migrate:<schema>`, as the migrator with a direct URL; `-- erp:no-transaction`
  marks a one-statement file run outside a transaction. `tools/checks/migrations.mjs` runs squawk
  and gates seven rules; it takes a root folder as its first argument.
- `tenant_fn.protect` (`0001_schemas_and_protect.sql`) and the default privileges of schema
  `tenant` (both app roles get `SELECT, INSERT, UPDATE, DELETE` on every table the migrator
  creates there). `tenant_fn.purge_tenant` reads schema `tenant` from the catalog.
- The frozen tests `client-role`, `rls-catalog` and `sql-isolation` read every table of schema
  `tenant` on the `test` target; `packages/db/test/tenant-rows.ts` and
  `packages/db/test/client-role.extras.json` are where a new tenant table registers.
- Local targets are listed in `dbTargets` (`packages/db/src/env.ts`) and in `tools/db/lib.mjs`;
  `pnpm db:setup` creates them; `ERP_TEST_ENV=<target>` points `vitest` at one (`pnpm test:split`).
- `platform_api` functions follow `usage_add` in `0003_platform_api.sql`: `security definer`,
  `search_path` fixed, granted by name to `erp_client` and `erp_admin`, never overloaded.
- `.github/workflows/ci.yml` has the `migrate` job with the secrets
  `MIGRATOR_PLATFORM_DATABASE_URL` and the tenant URL; GitHub runs no jobs today (billing), so
  the workflow of this track is written and checked, not run.
- If track T02B is merged when this track starts, the json records table is `tenant.records_v2`;
  otherwise `tenant.records`. The renderer reads whichever exists (design 2.5). If T02B's check
  `record-tables` is merged, the file that names those tables joins its allowed list (rule 10 of
  `autobuild/CHAIN.md`).

## Requirements

- **Q33.1 Platform tables and functions.** Migration `3300_record_type_moves.sql` creates
  `platform.record_type_moves`, `platform.record_type_move_settings` (one row, defaults of design
  3.1) and the functions `platform_api.record_type_move_report(uuid, jsonb)` and
  `platform_api.record_type_moves_for(uuid)` with the behaviour of design 3.1. `report` refuses a
  malformed batch with `INVALID_BATCH`, accepts at most 50 items, and never writes a request or
  confirmation column. `moves_for` returns the settings, `tablesInDatabase` and only the rows of
  the tenant asked for.
- **Q33.2 Tenant tables.** Migration `3301_record_type_placements.sql` creates
  `tenant.record_type_placements`, `tenant.record_type_columns`, `tenant.record_type_move_dirty`
  exactly as design 3.2, each protected; row factories and extras lines exist; the frozen catalog
  tests pass unchanged.
- **Q33.3 Transitions are enforced by the database.** The triggers of design 3.2 refuse every
  transition outside the table of design 2.10, refuse a change of `table_name`,
  `table_created_at`, a column row to `added`, an index state to `ready` or `failed` by any role
  but `erp_migrator`, and bump the placement's `rev` on every change of the placement or one of
  its column rows. A test makes every allowed transition and at least one refused one per state,
  as `erp_client` and as the migrator.
- **Q33.4 Plans.** `packages/db/src/generated/plan.ts`: `typeTablePlanSchema` (`v: 1`, `typeId`,
  at most 400 `columns` of `{ fieldId, kind, text, indexed }`, field ids distinct lower-case
  UUIDs, kinds from `COLUMN_KINDS`, no other member); `generatedTableName(tenantId, typeId)` =
  `rt_m_` + the first 40 hex digits of `sha256('<tenant id>:<type id>')`; `fieldColumn(fieldId)`
  = `f_` + the 32 hex digits of the id.
- **Q33.5 Rendering.** `packages/db/src/generated/render.ts` renders the four kinds of design
  2.6 (`create`, `columns`, `index`, `parity`) as design 2.5 says: system columns copied from the
  catalog of the json records table (all but `data`, `data_long`), field columns, `extra`, the
  constraints, `tenant_fn.protect`, the comment, the base and field indexes of the table of design
  2.5, `create index concurrently if not exists` alone for `index`. Pure functions; a plan or a
  name outside the patterns throws `GeneratedPlanError` before any text exists; the final check
  refuses any statement kind outside the list of design 4.1. Every identifier in the output
  matches the pattern of design 5.1 or is a fixed word of a template; names are at most 63
  characters.
- **Q33.6 The templates obey the migration rules.** A test renders a set of sample plans (every
  kind, every column kind, 400 columns, money, text with both indexes), writes them as files under
  a temporary root in the layout `tools/checks/migrations.mjs` reads, and the check exits 0.
- **Q33.7 Applying.** `packages/db/src/generated/apply.ts` `applyGeneratedMigrations`: reads the
  platform rows with `ddl_pending`, finds each tenant's database (the URLs `migrate()` uses),
  sets `app.tenant_id`, reads the placement and column rows, renders, applies (in a transaction,
  or alone for `index`), writes `meta.generated_migrations` (design 2.6), sets the placement to
  `created` with `table_name` and `table_created_at`, the column rows to `added` (initial columns:
  `live`), indexes to `ready` (or, when the build ends invalid, drops it concurrently, counts the
  attempt, `failed` after three), and the platform row's `ddl_pending` to false and its state.
  Then parity for every `rt_m_` table. Runs under the lock `erp:migrate:<schema>`. A second run
  changes nothing. A stop between the DDL and the ledger is repaired by the next run (the table
  exists and matches the plan: recorded, not created again).
- **Q33.8 In the migration path.** `pnpm db:migrate` ends with the phase (option `generated:
  'also'`), `pnpm db:migrate --generated` runs it alone; `ensureMetaTables` creates
  `meta.generated_migrations`. `replayGeneratedMigrations({ tenantId, from, to })` applies on
  another database, in name order, the ledger entries of one tenant that it lacks.
- **Q33.9 The schedule.** `.github/workflows/generated-migrations.yml` as design 4.1: hourly and
  by hand, `pnpm db:migrate --generated` with the migrator secrets, skipped with a message when
  the secret is missing. `tools/checks/ci-workflow.mjs` accepts the second file (extended with a
  fixture if it does not).
- **Q33.10 The `moved` target and the guard on `test`.** Target `moved` (`erp_moved_platform`,
  `erp_moved_tenant`) in `dbTargets`, `tools/db/lib.mjs`, `pnpm db:setup`. Every test that
  creates a generated table runs there. A test on the `test` target fails, naming the table, when
  any `tenant.rt_m_` table exists there.
- **Q33.11 Isolation.** The K1 cases of design 5.1 exist and pass: the three tenant tables;
  the two functions; no privilege of `erp_client` on the two platform tables; the transition
  trigger; the renderer refusals (fixed cases and a property-based test); a generated table on the
  `moved` target protected, forced, one policy, `tenant_id` first, the default privileges only,
  and no cross-tenant read or write; a forged platform row with another tenant's id cannot make a
  table named for that tenant.
- **Q33.12 Status, contracts and documents.** `tools/db/typemoves.mjs` (`pnpm db:typemoves
  status`): generated tables, ledger entries and pending requests per database. The frozen
  clauses below with their record lines. `docs/HUMAN_TODO.md` gets the line of design section 8
  for TS10A.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation leaks | 0; every new tenant table, function and the generated table covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % (unchanged) | `pnpm kpi:k2 --gate` |
| K4 upgrade under load | 0 failed of at least 5,000 requests (two migrations added) | `pnpm kpi:k4 --gate` |
| The generator | every rendered sample passes the migration check; the property test finds no plan that escapes the patterns | `pnpm test packages/db/test/generated` |
| K3, K5 to K7 | not worse than `autobuild/kpi.json` at the start | `pnpm kpi:k3`, `pnpm kpi:k5` to `pnpm kpi:k7` |
| Browser suite | 100 % pass | `pnpm test:e2e` |

## What changes for people using the app

Nothing. Two tables in the platform database and three in each tenant database start empty; the
migration runner gains a phase that does nothing until a type is planned.

## Frozen clauses changed

- `docs/contracts/records.md` §1.5: the sentence of design section 6 (typed tables also by
  generated migrations, named `rt_m_<40 hex>`).
- `docs/contracts/tenancy.md` §3: the two functions, `EXECUTE` for both app roles; new §8.4: the
  generated-migrations phase (wording in design section 6).

Each change has a record line in `docs/DECISIONS.md` and an independent review. Where another
track changed the same file, the merged file gets a merge record line.

## Out of scope

- Writing plans (TS10B's watch job), copying records, the switch, the record store, the trigger on
  the records table (TS10B); the staff page (TS10S).
- Running the workflow (GitHub runs no jobs today) or any migration against a hosted database.
- Dropping a generated table or an index other than an invalid one built by this phase.
- Composite indexes over several fields.

## Decisions taken by default

- Generated tables live in schema `tenant` and never on the `test` target (design 2.3).
- Names come from ids only: table from `sha256(tenant:type)`, columns from field ids (2.3, 2.4).
- A field type without a column kind, and fields beyond the first 400, stay in `extra`.
- The ledger is `meta.generated_migrations`, apart from `meta.schema_migrations` (2.6).
- The phase takes the same advisory lock as the file migrations, so the two never run together.
- An invalid concurrent index is dropped and retried at the next run, three times at most.
- The hourly schedule is a GitHub workflow with the existing migrator secret; no other process
  holds that credential (2.2).

## Step outline

Tier and effort are suggestions. No step is a design step: the forks are decided in the design.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TS10AS01 | The `moved` target | build | `dbTargets`, `tools/db/lib.mjs`, `pnpm db:setup` create and migrate `moved`; `packages/db/test/generated/no-generated-in-test.test.ts`. Proven by `pnpm db:setup`, `pnpm db:migrate --target moved`, the test | sonnet, high | opus, medium | Q33.10 |
| TS10AS02 | Platform tables and functions | build | `3300_record_type_moves.sql`, the two functions in `platformApi()` (`packages/db/src/platform-api.ts`), extras lines, `packages/db/test/platform/record-type-moves.test.ts`, tenancy.md §3 with its record line. Proven by `pnpm db:migrate`, the test, `pnpm test:contract` | opus, high | fable, high (isolation: functions the client role can call) | Q33.1 |
| TS10AS03 | Tenant tables and the transition trigger | build | `3301_record_type_placements.sql`, row factories, extras lines, `packages/db/test/generated/placements.test.ts`. Proven by `pnpm db:migrate`, the test, `pnpm test:contract` | opus, high | fable, high (isolation: new tenant tables and a trigger that guards who writes what) | Q33.2, Q33.3 |
| TS10AS04 | Plans and names | build | `packages/db/src/generated/plan.ts`, exports from `@erp/db`, `plan.test.ts`. Proven by `pnpm test packages/db/test/generated` | sonnet, high | opus, medium | Q33.4 |
| TS10AS05 | The renderer | build | `render.ts`, `render.test.ts` (fixed cases, and generated plans from a seeded generator written in the test: no new dependency), `render-check.test.ts`. Proven by `pnpm test packages/db/test/generated`, `pnpm check` | opus, high | fable, high (isolation: SQL made from data) | Q33.5, Q33.6 |
| TS10AS06 | Applying, the ledger and replay | build | `apply.ts`, `replay.ts`, `ensureMetaTables` with the ledger, `migrate.ts` option and `--generated`, `apply.test.ts` and `replay.test.ts` on the `moved` target (both of its databases where two are needed). Proven by the tests, `pnpm db:migrate` run twice | opus, high | fable, high (isolation: DDL as the migrator per tenant) | Q33.7, Q33.8 |
| TS10AS07 | Status command and the workflow | build | `tools/db/typemoves.mjs` (`status`), the script in `package.json`, `.github/workflows/generated-migrations.yml`, `ci-workflow.mjs` and its fixture if needed. Proven by `pnpm db:typemoves status --target moved`, `pnpm check`, `pnpm check:selftest` | sonnet, high | opus, medium | Q33.9, Q33.12 |
| TS10AS08 | Contracts | docs | records.md §1.5 and tenancy.md §8.4 with record lines (`pnpm contract:record`). Proven by `node tools/checks/frozen.mjs` | sonnet, medium | opus, high | Q33.12 |
| TS10AS09 | Isolation hardening | harden | Every case of design 5.1 in `packages/server/test/isolation/` (or `packages/db/test/security/`), the generated table on `moved`, the forged platform row; K1 registry entries. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k1:selftest` | opus, high | opus, high | Q33.11 |
| TS10AS10 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm kpi:k3`, `pnpm kpi:k5` to `pnpm kpi:k7` compared with the start; `node tools/checks/findings.mjs --closed TS10AS10` | sonnet, medium | none | all |
| TS10AS11 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md` (generated migrations, the ledger, the `moved` target), `docs/RUNBOOK.md` (`pnpm db:migrate --generated`, `pnpm db:typemoves status`), `docs/HOWTO.md` (a test that makes a generated table uses the `moved` target), `docs/HUMAN_TODO.md` (design section 8, TS10A), `docs/BUILD_REPORT.md` | sonnet, high | none | Q33.12 |

Order and dependencies: TS10AS01, TS10AS02, TS10AS03 and TS10AS04 need nothing of this track
and may run in any order (S02 and S03 both add extras lines: one after the other). TS10AS05 needs
TS10AS04. TS10AS06 needs TS10AS01 to TS10AS05. TS10AS07 needs TS10AS06. TS10AS08 after TS10AS06.
TS10AS09 after every build step; then TS10AS10, TS10AS11.

Shared with later tracks: TS10S and TS10B add lines to `tools/db/typemoves.mjs`,
`tools/accept/suites.json`, `package.json` scripts and the two contract files; nothing here is
rewritten by them.

## First step: two test repairs (merge session, 17 December 2026)

Before the track's own work, one step repairs by cause (never a longer timeout, no assertion or
test removed):
1. `packages/records/test/scope-index-review/implies.test.ts` times out at 5 s on GitHub's 4-vCPU
   runner (FINDINGS 17 December; TOBX pull request 53). Find why it is slow and fix that.
2. Add `packages/server/test/security` to the isolated test directories in `vitest.config.ts`
   (TVSP review SHOULD: the node project runs with `isolate: false`), and check verify time stays
   under 1,000 s.
