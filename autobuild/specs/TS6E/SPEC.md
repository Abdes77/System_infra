# Spec of track TS6E: restoring one tenant side by side, and copying records back

Part 30 of `docs/plan/BUILD_ORDER.md` (groups that wait for a trigger), work group S6 of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-30.md` (sections 2.25 to 2.27, 3.6,
4.5, 5.5, 6.4); it holds the exact names. Step ids `TS6ES01` to `TS6ES09`. Migration: platform
`3040`; no online step. Branch `claude/final-build-ts6e`.

Words: the *restore point* is the moment the tenant is restored to; the *source as it was* is a
copy of the tenant's database at that moment (a Neon branch, a restored instance, or the local
stand-in's dump); the *restore database* is a registry database of kind `restore` holding only
the tenant's restored rows; *copy-back* writes chosen records from the restore database into the
live tenant.

## Where the track starts

Tracks TS6B, TS6D and T11F are merged (with them TS6A, T03 and the rest of part 11).

- From TS6A: the registry, sealed credentials, hosting state `restored` (refused to app roles),
  `hosting.set_state`, `tenantDatabaseIds` (kinds `shared` and `dedicated` by default).
- From TS6B (design 4.2): `createDatabase` and `pnpm db:create` with kind `restore` and
  `--remove`, the host adapters, `tools/neon-mock/server.mjs`, `migrationTargets` (restore
  databases in state `active` are migrated with the others).
- From TS6D (design 4.4): `@erp/db/copy` (`copyTable`, `verifyTable`, `repairBuckets`,
  `MOVE_POLICIES`, `session.ts`), the copy preflight.
- From T11F (`docs/design/part-11.md`, section 10): `branch.ts` (creates and deletes a Neon
  branch with a read-only endpoint), `snapshotTenantDb`, `exportSourceFor`, the deletion's phases
  in `packages/server-admin/src/lifecycle/delete.ts`.
- From T03: the record store's restore of a deleted record (`record.restored`).

The first thing the planner does is compare these names with the code.

## Requirements

- **Q30.80 Restore rows.** Platform migration `3040_tenant_restores.sql` creates
  `platform.tenant_restores` and `platform.tenant_restore_copybacks` as design 3.6.
  `pnpm db:migrate` passes twice; the migration check passes.
- **Q30.81 Branches at a moment.** `branch.ts` takes a `parentTimestamp` and reads the project id
  from the registry's `provider_ref.projectId` before `NEON_PROJECT_ID_<ID>`;
  `exportSourceFor(databaseId)` answers `branch` for a registry database with host `neon` and a
  project id, else `live`. The Neon stand-in answers branch creation with `parent_timestamp` and
  branch deletion. The builder checks Neon's documentation for the branch fields if it can be
  reached; otherwise keeps the stand-in's shape and adds the line of design section 8.
- **Q30.82 Create a restore.** `pnpm db:restore create --tenant <id> --at <time> --reason <text>`
  and `pnpm db:restore run [--id <id>]` (`tools/db/restore.mjs`) follow design 2.25: the source
  as it was (host `neon`: branch at the time; `postgres`: `--from-url` on standard input;
  `local`: a dump of the current database into a scratch database), a restore database through
  `createDatabase` (kind `restore`, same region, `accepts_new` false), the tenant's rows copied
  in bulk with TS6D's engine and verified, the hosting row `restored`, the branch or scratch
  database removed in a `finally`, state `ready`, `expires_at` 14 days on. Resumable by id.
  Columns missing in an older source are left to their defaults; nothing else differs.
- **Q30.83 Report.** The report of design 2.25 step 4 and 3.6 in `tenant_restores.report`: per
  record type the counts and up to 10,000 ids each of changed, deleted and created records, with
  `truncated`. Ids and counts only (a test with marker values in every field of a canary record
  fails if a marker appears in the report).
- **Q30.84 Copy back.** `pnpm db:restore copy-back --restore <id> --type <typeId> (--ids … |
  --deleted | --changed)` and the requests written by `restores.copyBack` (run by
  `pnpm db:restore run`), in `tools/db/restore/copy-back.ts`, as design 2.26: through the record
  store with `systemPolicy()` and the requesting staff member as actor, audit detail
  `{ restoredFrom, at }`; deleted records restored then updated; changed records overwritten;
  purged records reported `purged`; results per id in the request row. Only ids of the restore's
  tenant and the named type are touched. permissions §6.1 and §6.2 and
  `system-importers.allow.json` gain the file, with a record line.
- **Q30.85 Expiry and deletion.** `pnpm db:restore expire [--tenant <id>]` sets restores past
  `expires_at` (or all of the tenant's) to `expired`, their databases to `retired`, and removes
  them at the host (`db:create --remove`). Part 11's deletion does not finish its `purge` phase
  while the tenant has a restore that is not `expired` (the operation waits and says why). Loops
  of parts 6 and 11 that read `platform.databases` directly read `tenantDatabaseIds()` instead,
  so no loop visits a restore database.
- **Q30.86 Staff.** `restores.list`, `restores.get`, `restores.request`, `restores.copyBack`
  with the permissions, inputs, outputs and codes of design 4.5; `databases.restore` in
  `STAFF_PERMISSIONS` (role `owner`); a staff audit row each; staff matrix cases. The page
  `/databases/restores` (list, request form, report with counts and id lists, copy-back form),
  `e2e/admin/restores.spec.ts` and its accessibility scan are deferred to UI_DEFERRED.md (owner,
  9 December 2026).
- **Q30.87 Isolation cases.** The cases of design 5.5: the restore database holds rows of the
  restore's tenant only (every table with a `tenant_id` column scanned); every app role is
  refused there; copy-back touches only the restore's tenant, type and ids; a request naming
  another tenant's ids changes nothing; the branch is removed after a failure too; staff without
  `databases.restore` get `FORBIDDEN`. KDB8. K1 0 leaks.
- **Q30.88 Documents.** Added lines only: `docs/ARCHITECTURE.md` (restore databases, the report,
  copy-back), `docs/RUNBOOK.md` ("Restore one tenant side by side" next to the whole-database
  restore, "Copy records back", "Expire restored copies"), `docs/THREAT_MODEL.md`,
  `docs/HUMAN_TODO.md` (the host's restore window for `postgres` hosts; running `pnpm db:restore
  expire` daily from the machine that runs the long commands).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; every tenant table and procedure covered; the cases of design 5.5 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse than at the start | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |
| KDB8 restore | 0 rows of other tenants in a restored copy; records copied back equal the copy | `pnpm test packages/db/test/restore tools/db/test/restore` |
| Browser and accessibility | 100 % pass; 0 serious findings (existing screens; no new screen, owner 9 December 2026) | `pnpm test:e2e`, `pnpm test:a11y` |

## What changes for people using the app

Nothing, unless a tenant asks for a restore. Then staff restore the tenant's data as it was at
the chosen moment beside the live data, and copy back the records the tenant names; those
records change as an edit by staff, noted "restored from a copy of <time>" in their history.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/permissions.md` | §6.1 and §6.2 (seven files may import `@erp/records/system`, `tools/db/restore/copy-back.ts` added) | TS6ES05 |
| `packages/permissions/test/contract/system-importers.allow.json` | the entry | TS6ES05 |

With a `- CONTRACT` line and the review report of the step (wording: design 6.4).

## Out of scope

- A tenant screen for restored copies; tenants asking for restores themselves.
- Restoring files' stored objects (their rows come back; objects are kept by part 3's rules).
- Restoring several tenants at once; restoring into a dedicated database as the new live one
  (that is a move after a restore, two operations).
- Running anything against a hosted database.

## Decisions taken by default

- The tenant is copied out of the branch into a database of its own; the branch lives minutes
  (design 2.25).
- The report holds ids and counts, never values (2.25).
- Copy-back goes through the record store with `systemPolicy()`, overwriting the live version
  (2.26).
- Restored copies expire after 14 days; a tenant's deletion waits for its restores to expire
  (2.27).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old TS6ES07 | Admin `/databases/restores`: list, request form, report with counts and id lists, copy-back form; `e2e/admin/restores.spec.ts`; the page in `e2e/a11y` | admin `restores.list`, `restores.get`, `restores.request`, `restores.copyBack` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): TS6ES08 → TS6ES07, TS6ES09 → TS6ES08, TS6ES10 → TS6ES09; removed: TS6ES07.

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review by an agent that
did not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TS6ES01 | Restore rows and staff procedures | build | Platform `3040`; router `restores`, `databases.restore`, `packages/server-admin/src/procedures/restores.ts`, audit rows, staff matrix cases, `packages/server-admin/test/restores.test.ts`. Proven by `pnpm db:migrate` twice, the test, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` | opus, medium | opus, high | Q30.80, Q30.86 |
| TS6ES02 | Branches at a moment | build | `branch.ts` changes, `exportSourceFor`, the stand-in's branch endpoints; `packages/server-admin/test/lifecycle/branch.test.ts`. Proven by that test and part 11's export tests | opus, medium | opus, high | Q30.81 |
| TS6ES03 | Create a restore | build | `tools/db/restore.mjs` (`create`, `run`, `list`), the three sources, the restore database, the copy and verification, `restored` hosting rows, cleanup in `finally`; `packages/db/test/restore/create.test.ts` on `multi` and the Neon stand-in. Proven by the test | opus, high | fable, high | Q30.82 |
| TS6ES04 | Report | build | The report builder; `packages/db/test/restore/report.test.ts` (markers never in the report; truncation). Proven by the test | opus, medium | opus, high | Q30.83 |
| TS6ES05 | Copy back | build | `tools/db/restore/copy-back.ts`, the `copy-back` command and request runner; permissions §6.1, §6.2 and the allow file with a record line; `tools/db/test/restore/copy-back.test.ts` (changed, deleted, purged, another tenant's ids). Proven by the test, `pnpm test:contract` | opus, high | fable, high | Q30.84 |
| TS6ES06 | Expiry and deletion | build | `expire`; the wait in part 11's deletion; the loops on `tenantDatabaseIds()`; tests. Proven by `pnpm test packages/db/test/restore packages/server-admin/test/lifecycle` | opus, medium | opus, high | Q30.85 |
| TS6ES07 | Isolation cases | test | The cases of design 5.5, KDB8; repairs. Proven by `pnpm kpi:k1 --gate`, `pnpm test packages/db/test/restore tools/db/test/restore` | opus, high | fable, high | Q30.87 |
| TS6ES08 | Acceptance: run and record | accept | The commands of "A track is finished when" (`autobuild/CHAIN.md`) and the KPI table above through `pnpm accept:run` with the suites this track adds to `tools/accept/suites.json` (`restore`); K3, K5, K6, K7 read once | sonnet, medium | none | all |
| TS6ES09 | Documents | docs | The added lines of Q30.88 | sonnet, medium | sonnet, medium | Q30.88 |

Order: TS6ES01 and TS6ES02 first (independent); TS6ES03 after TS6ES01 and TS6ES02; TS6ES04 and
TS6ES05 after TS6ES03; TS6ES06 after TS6ES03; TS6ES07 after
TS6ES05 and TS6ES06; then TS6ES08 and TS6ES09.

## Note from TRST1 (10 December 2026, chain session)

TS6E (side-by-side copy, staff copy-back of chosen records) stays as designed and reuses TRST1's restore source (`docs/design/part-38.md`). TS6D's tenant move refuses while a restore is open.
