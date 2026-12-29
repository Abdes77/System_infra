# TIMPCS02 · The table

## Outcome

Every workspace's database has `tenant.intake_setup`: one row a project with what the workspace lacks and what the person chose. A restore, an
export, the removal of a project and the isolation suite know it.

## Read

- autobuild/SPEC.md (Q40.516); autobuild/steps/DIFFERENCES.md (D1 to D8); docs/design/part-40-settings.md section 3 (`4010`)
- docs/HOWTO.md, "Add a migration", "Add a tenant table"
- packages/db/migrations/tenant/4000_intake_projects.sql and 4006 (form), packages/db/src/{tenant-tables.ts,schema/tenant.ts} (search `intake`)
- packages/server-admin/src/restore/versions.ts (head and `versionedTables`), packages/server/src/jobs/intake-sweep.ts (part 6, `sweepRemoved`, `project.delete`),
  packages/server/src/intake/store.ts (`ORDER`, `deleteRows`)

## Owns

- packages/db/migrations/tenant/4010_intake_setup.sql (new). 4013 to 4019 stay free for repairs. No online step
- Lines for the table in: packages/db/src/{tenant-tables.ts,schema/tenant.ts}, packages/db/test/{tenant-tables.test.ts,tenant-rows.ts,
  intake-tables.test.ts,client-role.extras.json}, packages/server-admin/src/lifecycle/export-columns.ts,
  packages/server/src/intake/store.ts (`ORDER`), packages/server/src/jobs/intake-sweep.ts, packages/server/test/intake/sweep.test.ts,
  packages/server/test/isolation/intake-cases/support.ts (`INTAKE_TABLES`)

## Do not change

- `packages/server/src/procedures/builder.ts` and `publishing.ts`, `packages/config/**`, `packages/permissions/**`, `packages/records/**`,
  `packages/intake/**`, `packages/server/src/intake-setup/**` (a defect there: report it, do not repair it), `docs/contracts/**`,
  every `test/contract/**`, every screen. No row in `autobuild/UI_DEFERRED.md`.
- Files of tracks TIMPS and TIMPS2, built now on other branches: `intake/{load,rows,undo}.ts`, `contract/intake/{load,undo}.ts`,
  `intake/settle.ts`, the jobs of a load and an undo.
- packages/server-admin/src/restore/**, and every existing migration.

## Interfaces

Key `(tenant_id, project_id)`, no foreign key, `select tenant_fn.protect('tenant.intake_setup')`, the default grants:

| Column | Type | Notes |
| --- | --- | --- |
| `project_id` | `uuid not null` | |
| `revision` | `uuid not null` | the lock of a save: a new id with every write. **Not `version`** (D2); say why in the file |
| `state` | `text not null` | check in `('proposed','settled')` |
| `wishes` | `jsonb not null` | an object, at most 1,048,576 bytes (`octet_length(wishes::text)`) |
| `items` | `jsonb not null` | an array of at most 500, at most 2,097,152 bytes |
| `chosen` | `jsonb not null default '[]'` | an array: keys of the items the person set |
| `counts` | `jsonb not null default '{}'` | an object: `more`, `passedOver` |
| `plan_version` | `int not null` | `intake_projects.version` the proposal was made for |
| `plan_before` | `jsonb` | the plan before the last settling |
| `made` | `jsonb not null default '[]'` | an array, at most 2,097,152 bytes: what the last settled round made, by item: `{ item, objectId?, options?: ids, look?: { appName?, logoFileId? } }` |
| `base_version`, `published_version` | `int` | configuration versions: before it, and found at settling |
| `created_at`, `updated_at` | `timestamptz not null default now()` | |

- `comment on column` "Personal data possible: ..." for `wishes`, `items`, `plan_before`, `made` (labels and options come from the customer's file).
- **Restore class** `restore`, `pageRows` 3 with the reason. The pins of `tenant-tables.test.ts` move from 65 to 66 `restore`, with the line above that says
  why. Count from what the file says now; a merge of another track changes both sides. The counts are corrected, never loosened.
- **No column `version`**: `versionedTables` then never sees the table, so `EMPTY_FORMS`, `HARMLESS_KEYS` and `REMOVALS` stay as they are. A test
  proves it from the catalog.
- **Removal**: the commit of part 6 that deletes the `intake_projects` row deletes the set-up row too, by `deleteRows`, not an earlier slice; the 30 days of
  staging leave it alone.
- **Row factory**: a `proposed` row whose labels carry the tenant's id. The restore's tests fill every `restore` table from the factories.
- **Export**: one line in `export-columns.ts` with every column.

**Shared with TIMPS and TIMPS2** (built at the same time elsewhere). Add single lines only, reorder and reformat nothing:
`tenant-tables.ts`, `tenant-tables.test.ts`, `tenant-rows.ts`, `schema/tenant.ts`, `client-role.extras.json`, `export-columns.ts`, `store.ts`, `intake-sweep.ts`.

## Working on this machine

- It has 4 processors and 15 GB. Split slow commands that do not depend on each other and share no database, port or output file, and run
  them side by side in one call. `node autobuild/steps/timpc-checks.mjs static` does so for typecheck, lint and check (about 90 to 180 s). Two vitest runs may not
  (one test database). Every check still runs as often as planned. A script you write to measure or check ends within about a minute.
- `pg_ctlcluster 16 main start` first. Format: `pnpm exec biome check --write <paths>`.
- A test file that changes something process-wide (environment, a registry, module mocks) undoes it at its end, as `whole-path.test.ts` does.
  Never touch `tools/test/count-baseline.json`; name a renamed test in the report under `For the chain session:`.
- **The whole `pnpm verify` comes last and you do not wait for it**: it takes 2,300 to 4,300 s here. First everything of "Done when". Then count the tenants of `erp_test` (`platform.tenants`), run
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, `vacuum analyze` the database, count again; both counts go into the report.
  Then write the report, with `Log: /tmp/TIMPCS02-verify.log` and, alone on a line, `Verify: runs`. Then start the run, with nothing heavy beside it, and end:
  `setsid nohup node autobuild/steps/timpc-checks.mjs whole TIMPCS02 > /dev/null 2>&1 &`. This is your leave for one command after the report (RULES rule 13). Change no file after it.
  The track session waits, writes `Verify: exit 0` when the log says so, and runs the gate. Never write that line yourself.
- **After a red run** you are a fresh builder and get the failing part of the log. A failure this step caused is yours to repair. A time limit outside the
  step: run that file alone and say so in the report. Then end as above, with a new whole run.
- **Reviewer:** never a whole `pnpm verify`. Changed code: the tests of "Done when", then `static`, and in the review the line
  `Verify: tests of the changed parts, typecheck, lint, check exit 0` and a list `Changed after the whole run:` with the path of every file you changed or added (the next
  step's run covers them). Changed only `docs/`: `Verify: documents only, check exit 0`. Changed nothing: neither.
  For each refusal ask: would its test still pass without the check it names? Take it out once, see the test fail, put it back.
- The report has `Rule 14:` (what was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).

## Done when

- `pnpm db:migrate` exits 0, and a second run applies nothing
- one run passes, all files together: `pnpm test packages/db/test/tenant-tables.test.ts packages/db/test/intake-tables.test.ts packages/db/test/tenant/base-tables.test.ts
  packages/db/test/contract/client-role.test.ts packages/server/test/isolation/tables.test.ts packages/server/test/isolation/client-role.test.ts
  packages/server/test/intake/sweep.test.ts packages/server/test/export/export-secrets.test.ts packages/server-admin/test/restore/record-version.test.ts
  packages/server-admin/test/restore/swap.test.ts packages/server-admin/test/export-delete/export-delete.test.ts`
- `intake-tables.test.ts` proves columns, key, checks at their limit and one over, comments, and that a row of B is neither seen, changed, deleted nor written with A's id set
- `sweep.test.ts` finds the row gone with its project and there after the staging sweep
- `pnpm contract:record` prints no line (D30)
- `node autobuild/steps/timpc-checks.mjs static` exits 0, run once, before the whole verify; the whole verify is started last and the report says `Verify: runs`

## Out of scope

- Any code that fills the table (TIMPCS04 on).

## Note for the reviewer

Tenant isolation (docs/REQUIREMENTS.md section 12). Compare every column with the table above. A missing column costs a second migration: read
TIMPCS04 to TIMPCS06a and say whether they can store what they need.
