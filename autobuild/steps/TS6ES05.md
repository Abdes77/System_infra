# TS6ES05 · A tenant's data as it was at a moment, from any registered database

Group 2: tracks TS6A, TS6B, TS6D and T11F are in this branch.

**Words.** A *restored copy* is one tenant's data as it was at a moment, in a database of its own beside the live one
(this track). A *restore* is track TRST1's: the live tenant itself goes back in place (`tenantRestore.*`, `pnpm
tenant:restore`, `platform.tenant_restore_runs`). Never use one word for the other, in names, texts or comments.

## Outcome

`RestoreSource` of track TRST1 opens the past of any tenant database, also one only the registry knows, and the copy tools
can read that past (Q30.81; design 2.25 step 1, 2.27 last paragraph). Reuse, not a second one: the Neon branch at
`parent_timestamp`, its read-only endpoint, its expiry of 24 hours, `close`, `closeRun` and `sweep` exist in
packages/server-admin/src/restore/neon.ts, the shared client in `@erp/db/neon-api`, the local stand-in for a branch in
restore/fake.ts with tools/tenant-restore/capture.ts.

1. **Project of a database.** `provider_ref.projectId` of a registry row with `host = 'neon'` first, then
   `NEON_PROJECT_ID_<ID>`, then today's fallbacks for an id the environment names. `projectIdFor` and `projectIds` of
   `neonSource` may answer a promise. A `provider_ref` that is no Neon id is refused, never sent.
   **Which projects are looked at.** `window(databaseIds?)`: only the projects of these databases and, for the in-place
   restore, the platform's; today it takes the latest start over every listed project, so one project with a short
   history would make every restore `at_too_old`. TRST1's `requestRun` passes its tenant's database. Without ids: as today.
   `sweep` looks at every project of the registry and the environment. The project of a kind `restore` database is never part
   of `window`, `closeRun` or `sweep`: it holds no branch of ours.
   `open` takes `platform: false`, so that a copy does not also branch the platform's project, which it never reads.
   **By run id.** `closeRun(runId, databaseIds?)` becomes part of the common type `RestoreSource`: T11F has it for Neon;
   `fakeSource` drops the run copies `erp_rstrun_<12 hex of the run id>_…` of its tag. A process that died inside `open` left
   no ref; this is how its branch is closed. Nothing to close is done.
2. **`exportSourceFor(databaseId)`** (lifecycle/branch.ts): an id the environment names keeps T11F's answer exactly,
   whatever its registry row says (`main` stands there as host `postgres` until an operator changes it: 3000's default). A
   database only the registry knows is `branch` with host `neon` and a project, else `live`: the fallback to the
   platform's project would export from a branch that does not hold the tenant.
3. **Which source**, `packages/server-admin/src/restored-copies/source.ts`: `pastSourceFor(database, env)`: the environment
   names the database: `restoreSource(env)` as `RESTORE_SOURCE` says; else host `neon`: the Neon source; host `local`:
   `fakeSource` when it can reach it; host `postgres`: none, the operator gives the URL of a restored instance (TS6ES10).
   No source: code `source_unavailable`, or `needs_source_url` for `postgres`.
4. **Which database.** `databaseOfTenantAt(runner, tenantId, at)`: the `from_database_id` of the earliest row of
   `platform.tenant_moves` of the tenant with `switched_at > at`, else `tenants.database_id`. A tenant that moved since then
   was elsewhere at the moment; its present database would answer "no data". `requestCopy` (TS6ES04) stores it as
   `source_database_id`; a source database that is `retired` is refused `source_gone`.
   The in-place restore has the same hole and would empty the tenant: `registerRestoreGuard('hosting.moved_since', …)`
   refuses such a run with `moved_since`, unless track TS6D did it already.
5. **Reading it.** `packages/db/src/snapshot.ts` takes its URL from `databaseUrl(id, 'admin')` of the registry when the
   environment does not name the id (track TS6A left this to this track; docs/DECISIONS.md, "TS6A plan (review round 1)"),
   so `snapshotTenantDb` works for every database, also for TRST1 and exports. New in packages/db/src/copy/open.ts:
   `openPastSide(databaseId, override, env, lanes = 4): Promise<CopySide>`, the same as `openCopySide` as the migrator with
   the override applied by the one rule of snapshot.ts (`hostAllowed`), and `openPastSideAt(url, lanes)` for the
   operator's restored instance (role `erp_migrator`, no pooler, `sslmode=verify-full` unless loopback). Every
   transaction of these lanes is read only (`default_transaction_read_only`).
6. **The stand-in** `tools/neon-mock/server.mjs` answers branch creation with `parent_timestamp` (400 for a moment in the
   future or before the project's history), branch and endpoint reads, and deletion, for projects it made itself too. TS6B
   and T11F both brought calls to this file: keep both, add what is missing. Its branch is the live database: that a
   branch shows the past is proven with the fake source, that it is made and removed with the stand-in.

## Read

- docs/design/part-30.md 2.25, 2.27; docs/design/part-38.md 2.3
- packages/server-admin/src/restore/{source,neon,fake}.ts; packages/server-admin/src/lifecycle/branch.ts;
  packages/db/src/snapshot.ts; packages/db/src/registry.ts (`databaseUrl`, `environmentUrl`); packages/db/src/copy/open.ts
- packages/server-admin/src/restore/replay.ts (`registerRestoreGuard`), and where T11F registers its guard
  (`registerLifecycleRestoreGuard`: called in packages/server-admin/src/index.ts and tools/tenant-restore/cli.ts)
- packages/db/migrations/platform/3030_tenant_moves.sql; tools/neon-mock/server.mjs and its tests
- packages/server-admin/test/restore/support.ts, packages/server-admin/test/lifecycle/branch.test.ts

## Owns

- the files named under Outcome; packages/server-admin/src/restored-copies/requests.ts (the one line of point 4);
  packages/db/test/write-path/exports.test.ts (own lines); packages/server-admin/src/restore/engine.ts (the argument of `window`)
- packages/server-admin/test/restore/past.slow.test.ts, packages/db/test/restored-copy/past-side.slow.test.ts (new); added
  cases in test/restore/neon.test.ts, test/lifecycle/branch.test.ts, test/restore/guards.test.ts and the stand-in's test

## Do not change

- Existing cases of packages/server-admin/test/restore/** and test/lifecycle/branch.test.ts: the environment's databases
  behave exactly as before. packages/server-admin/test/live/**

## Done when

- `node autobuild/steps/ts6e-checks.mjs tests packages/server-admin/test/restore/past.slow.test.ts:12
  packages/db/test/restored-copy/past-side.slow.test.ts:5 packages/server-admin/test/restore/neon.test.ts
  packages/server-admin/test/restore/source.test.ts packages/server-admin/test/restore/guards.test.ts
  packages/server-admin/test/lifecycle/branch.test.ts packages/db/test/copy/runner.test.ts` prints ok: project order; a bad
  `provider_ref`; two projects, one branch each; `sweep` and `window` over registry projects; `exportSourceFor` for each host;
  `window` of 10 days ago with a kind `restore` project of history 0 and another project of one day in the registry, for a
  copy and for `requestRun`; `platform: false` makes one branch; `closeRun` without a ref, for both sources, twice;
  `exportSourceFor` of `main` with the default columns; `databaseOfTenantAt` before, between and after two moves; `moved_since`; a tenant read from the past of a database with a
  sealed credential only; a write through a past side refused; an override host outside the rule refused
- `pnpm test tools/neon-mock` (with `ERP_SLOW_TESTS=1`) passes; no branch is left in the stand-in after any case
- Neon's documentation for `parent_timestamp`, `expires_at` and restore windows was read if it can be reached, else the
  report has the line `HUMAN_TODO:` with the live check of docs/HUMAN_TODO.md item 12.TRST1-1, which covers it
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Copying (TS6ES06b), closing in every case (TS6ES07). A new variable: none. Nothing here may stop an app from starting:
  a missing key or project is a refusal when a source is opened, never at import.

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database or service:
  `unset NEON_API_KEY` in every command you run.
- After your last change, one full `pnpm verify` to its end, in the background with a timeout of 3,600 s, and wait
  for it (12 to 23 minutes). It contains typecheck, lint, check and all ordinary tests: after it passed, run none of
  them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and below it
  `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If tests fail
  that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red twice is
  `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was checked. One
  who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit 0` alone on its
  line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- Ids and counts only in rows, reports, logs, errors and answers: never a value of a record, a URL, a password or a key.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
- No new screen and no new browser test (owner, 9 December 2026).
- A new test file that creates or migrates a database, or copies one, is named `*.slow.test.ts`, so `pnpm verify` stays
  under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>` (without the variable vitest leaves it out without a
  word). The gate runs every named file and fails when one did not run. A case there may take up to 60 s; share one copy
  or database per file where no case changes it. The report has one line `Slow files: <file> <seconds> s` per slow file.
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track TS6E`. Shared
  documents get added lines only.
- Names of other tracks were compared with the merged code before this group began. Where one still differs, the code
  wins; say so under `Deviations:`.

## For the reviewer

This changes what exports and the in-place restore read. Can any path open the past of another database than the one that
held the tenant, or fall back to the live data without saying so?
