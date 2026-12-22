# Spec of track TS6E: restoring one tenant side by side, and copying records back

Part 30 of `docs/plan/BUILD_ORDER.md` (groups that wait for a trigger), work group S6 of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-30.md` (sections 2.25 to 2.27, 3.6,
4.5, 5.5, 6.4); it holds the exact names. Step ids `TS6ES01` to `TS6ES09`. Migration: platform
`3040`; no online step. Branch `claude/final-build-ts6e`.

**Read this spec with its last section, "Corrections made at planning" (22 December 2026): where the two differ, that
section holds.** The names of tables, procedures, permission and command below were changed there, and the step
outline is replaced by `autobuild/plan.json`.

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

## Corrections made at planning (22 December 2026)

Made by the planning agent after reading the code of `main`, the branches of TS6A and T11F and the plans of TS6B and
TS6D. No requirement is weaker; each line says what is met in another way, or what was added.

**Names.** `main` has track TRST1's in-place restore: `platform.tenant_restore_runs`, router `tenantRestore`, permission
`tenants.restore`, feature `tenant_restore`, command `pnpm tenant:restore`. The names of this spec do not clash letter by
letter, but staff and operators would confuse a tool that replaces the live data with one that never does. So this
track's thing is a **restored copy**:

| In this spec and design part 30 | Built |
| --- | --- |
| `3040_tenant_restores.sql`, `platform.tenant_restores`, `platform.tenant_restore_copybacks` (`restore_id`) | `3040_restored_copies.sql`, `platform.restored_copies`, `platform.restored_copy_backs` (`restored_copy_id`) |
| `restores.list`, `.get`, `.request`, `.copyBack` (`restoreId`) | `restoredCopies.list`, `.get`, `.request`, `.copyBack` (`copyId`) |
| permission `databases.restore` | `databases.restored_copies` (`databases.read` as designed) |
| `pnpm db:restore`, `tools/db/restore.mjs`, `tools/db/restore/copy-back.ts` | `pnpm db:restored-copy`, `tools/db/restored-copy/cli.ts`, `tools/db/restored-copy/copy-back.ts` |
| page `/databases/restores` (deferred) | page `/databases/restored-copies` (deferred) |
| `packages/db/test/restore`, `tools/db/test/restore` (the first holds TRST1's tests) | `packages/db/test/restored-copy`, `tools/db/test/restored-copy`, and the other folders of the suite `restored-copies` |

Database kind `restore` and hosting state `restored` stay: track TS6A made them.

**Reuse instead of a second implementation.**

- Q30.81, Q30.82: reuse existing `RestoreSource` (TRST1: Neon branch at `parent_timestamp`, read-only endpoint, 24-hour expiry,
  `close`, `sweep`; `closeRun` and `branchPrefix` from T11F) instead of a `parentTimestamp` argument of `branch.ts`: `branch.ts` is
  itself built on that source. What is left of Q30.81: the project id from the registry, the answer of `exportSourceFor`
  per database, sealed databases in `snapshot.ts` (left to this track by TS6A), and the stand-in.
- Q30.82: reuse existing fake restore source and `captureFakeSnapshot` (TRST1) instead of a `pg_dump` inside the command, for host
  `local`. The moment is then a capture's, not "now": better for tests, which can change data after it.
- Q30.82, Q30.85: reuse existing `createDatabase` and `removeDatabase` (TS6B), the copy engine, its verification and `emptyTenant`
  (TS6D). `createDatabase` knows only `shared` and `dedicated`; this track adds `restore` to it.
- Q30.83: `count.ts` of TRST1 counts keys per table and knows no versions, so the comparison is new code in the record store.

**What reality differs in.**

- **The record store has no restore of a deleted record** (`docs/contracts/records.md` §6.10: "There is no restore"; T03 built none;
  only the change feed knows the topic `record.restored`). Design 10.4 allows `not_supported` for it; Q30.84 does not. So this
  track builds it (TS6ES01) as an operation for the owner tool only, exported from `@erp/records/system`, whose importers
  permissions §6.1 names, and changes records.md §6.10, §6.12, the second §6.13 (History) and adds §6.16 (§6.15 is taken),
  with a record line (TS6ES03). These clauses join the table "Frozen clauses changed".
- `system-importers.allow.json` has nine entries today, not six; this track adds one. The frozen test beside it,
  `packages/permissions/test/contract/system-importers.test.ts`, holds the same list and changes with it (TS6ES08): a third
  file for the table "Frozen clauses changed".
- "Lists at most 10,000 ids": kept per list, and at most 100,000 per report over all lists, else a row could reach 36 MB. The
  counts are always whole, and `--changed` and `--deleted` never use the lists: they compare again, without a limit.
- A record counts as changed when `version` **or** `updated_at` differs: after an in-place restore an old version number can
  come back with other values.
- Host `postgres` needs two URLs on standard input (`--urls-stdin`), not one: nobody can create the copy's database there but
  the operator. After expiry the copy is emptied; the operator drops the database.
- The command takes `--staff <email>`: a copy-back needs a staff member as its actor, and the permission is checked there too.
- Online steps are recorded in the platform database only, so "done since the moment" is read there (`updated_at > at`), not by
  comparing the two tenant databases; it is asked again before a copy-back, because a step converts live rows only.
- `restoredCopies.get` writes a staff audit row (it answers up to 100,000 record ids); `restoredCopies.list` does not, as no
  list of main does. Design 4.5 asks for a row for each procedure: this is the one place where less is written.
- `window()` of the restore source looked at every project, so one copy with a short history would have shut out every
  restore; it now looks at the projects of the databases asked for.
- `removeDatabase` (TS6B) refuses a half-made or vanished database; for a copy's database it is extended (TS6ES06a).
- KPI K1's command runs no slow file, so the cases of design 5.5 are proven by the suite `restored-copies` beside it.
- A deletion waits in its phase `check`, not in `purge`, so nothing of the tenant is gone before its copies are; it sets their
  `expires_at` itself.
- `requestCopy` and `requestCopyBack` have more refusals than design 4.5 (TS6ES04's table).

**Added for safety and scale.**

- A copied-back record keeps its live numbers, its computed fields and the values of fields that did not exist at the
  moment. Its event is `record.restored`, which starts no workflow: copying thousands of records back must not mail the
  tenant's customers. Files come back while their bytes exist (30 days); missing ones are named in the result.
- The copy's database is closed **before** its first row: no `connect` for any role but the migrator, no stored credential of
  another role, hosting state `restored`.
- The database that held the tenant **at the moment** is used, by `platform.tenant_moves`. The same hole in the in-place
  restore (it would empty a tenant that moved since) is closed by a guard `moved_since`, if TS6D has not done it.
- `replay_missing`: while the live database knows erased persons (track T12I, not merged), a copy is refused, as part 38, 2.10
  does, until that track's redoing exists for copies too.
- One copy of a tenant is made at a time, at most three live beside it; copies stopped for 72 hours are given up, one
  that is only requested never;
  `expire` also sweeps branches and snapshots older than 24 hours.
- The source must say that it is the database that held the tenant (`wrong_source`), and an operator's instance must hold
  nothing later than the moment (`source_newer`).
- A copy-back and an in-place restore of one tenant exclude each other (`restore_open`, `restored_copies.copy_back_open`).
- One rule, `hasLivingCopy`, says whether a database, a branch or a snapshot of a tenant is still there; run, expiry and
  deletion use it.
- An online step done since the moment refuses the copy (`online_step_since`), as TRST1 does, except the two that only
  choose a table layout.

**Steps.** The outline above has nine steps; `autobuild/plan.json` has fifteen, in two groups, because the track starts
before its needs are merged. TS6ES01 and TS6ES02 (group 1) are the record store's part. The requirement ids are unchanged. The one review on Fable is
a read-only agent between TS6ES11a and TS6ES11b (notes of the plan), not a review of each step the outline names `fable` for.
