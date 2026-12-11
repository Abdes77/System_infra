STATUS: DONE

# TRST1S05b · Engine: counting phase and the dry-run report

Built `packages/server-admin/src/restore/count.ts` (the `counting` phase, wired into
`RESTORE_PHASES` of `engine.ts`) and `packages/server-admin/test/restore/dry-run.test.ts`.

## Done when

- `pnpm verify` exits 0. Ran it in the background
  (`pnpm verify > scratchpad/verify.log; echo EXIT $?`). It ended with `verify: ok` and `EXIT 0`:
  668 test files passed, 15 skipped; 25360 tests passed, 24 skipped. The whole verify (ensure,
  typecheck, lint, check, test) took about 10 min 40 s. The test step alone took 526.35 s.
- `pnpm test packages/server-admin/test/restore/dry-run.test.ts packages/server-admin/test/restore/guards.test.ts`
  → `Test Files 2 passed (2)`, `Tests 29 passed (29)`, `Duration 10.53s`. Run alone,
  `dry-run.test.ts` → `Tests 10 passed (10)`, `Duration 8.54s`, well under 60 s. The file takes
  one capture (`kit.capture(takenAt)` once in `beforeAll`), and every change the report must show
  is made after it.
- `pnpm test:split packages/server-admin/test/restore/dry-run.test.ts` → `Test Files 1 passed (1)`,
  `Tests 10 passed (10)`, `Duration 6.81s`.
- `pnpm check:auth-imports` → `auth-imports ok: 750 files outside the sign-in folders`.
- No database left: after the tests and after `pnpm verify`,
  `psql -Atc "select datname from pg_database where datname like 'erp_rst%'"` printed nothing.
  The file's `afterAll` also runs `expect(await kit.leftovers()).toEqual([])`.

What the tests prove (`dry-run.test.ts`):
- The report's numbers for prepared tenant A:
  - rows removed, added and kept per table: `records` 1/1/n-1, `file_objects` 1/0/3, `user_roles`
    1/1, `record_counters` (kind `counter`) 0/0/1, and 0/0 for every other table. The table list
    equals the manifest's counted tables.
  - records per type: T1 `{live 1, snapshot 2, removed 0, added 1}`, T2 `{2, 1, 1, 0}`.
  - `keepLive`: every `keep` table.
  - events to set aside: `byTopic {test.dryrun.after: 3, tenant.restore.requested: 1}`,
    `setAside 4` and the exact ids. An event before the point, a processed event and a
    `job.staff.*` event are all left out.
  - `objects`: `{checked: true, missing: 1, missingIds: [F2], newerKept: 1, newerIds: [F4]}`, with
    the local object store in a temporary `FILES_DIR`. A deleted file is not checked.
  - `tenantRolesChanged`: `[U1, U2]`.
  - `schema` empty.
  - No value of a record appears in the report.
  - The totals are on the previewed entry and on the staff row.
- Nothing changed: a key-to-`xmin|md5(row::text)` map is taken before the request and after the run. It covers:
  - every row of A and B in every `tenant.*` table;
  - every row of the `platform`, `platform_api`, `auth`, `staff` and `jobs` schemas whose text names A, B or their owners.
  
  After the run, no row is gone and no row changed. The only new rows are A's audit entries about
  the run, their two outbox events (a `jobs.due` pointer to them would also be allowed), the run
  row and the staff audit rows.
- Stop and resume (tenant S, `countPageKeys: 2`, a manifest with a table missing from the snapshot,
  no object store):
  - The uninterrupted run is compared with a run moved one page per call, each call by a new lease
    owner after the lease ran out: 18 counting calls, and at least one cursor stopped inside
    `records`.
  - The reports are equal apart from the runs' own audit and outbox rows, which differ by exactly +2.
  - `absentAtPoint: true` and `objects.checked: false` are checked as well.
- Q38.16: two runs on tenant Q. In one, the source's `open` fails with
  `could not reach postgres://user:secret@host/db: <reason>`. In the other, the object store's `stat`
  throws that text during counting. Console methods and `process.stdout/stderr.write` are captured
  throughout. The runs end `failed` with `source_failed` and `internal`. None of these holds
  `postgres://`, `secret` or the reason mark:
  - any captured line or caught error;
  - any part of the run rows other than their own `reason` column;
  - any report, audit detail, outbox payload or staff row.

## Deviations

- Page size. A counting page is 500 keys per step, and a step can cross from one table into the
  next. A tenant with fewer keys is counted in one step. This is needed because TRST1S05a's
  `guards.test.ts`, which I may not change, moves a dry run with `budgetMs: 0` and expects
  `counting` to finish in one call. The brief's "page by page (500 keys)" still holds: each step
  reads at most 500 keys, then saves `phase_cursor` with the report, which renews the lease.
- Test options. `EngineOptions` gains `objectStore` (null means no store is configured) and
  `countPageKeys` (default 500), so the tests can inject a failing store and use small pages.
  `PhaseContext` gains `objectStore()` and `countPageKeys`.
- Totals. `reportTotals` also gives `objectsMissing`, `objectsNewer` and `usersChanged`. Only keys
  are added; the existing ones are unchanged.
- Choices the design leaves open, each recorded in `docs/DECISIONS.md`:
  - `newerIds` is capped at 1,000, like `missingIds`.
  - Records per type include soft-deleted rows.
  - `setAside` also counts the run's own `tenant.restore.*` events, because design 2.6 excepts
    only `job.staff.*`.
  - `migrationsSince` lists the migration names from `meta.schema_migrations` of both databases.
  - `onlineStepsSince` reads the engine's `metaSchema`.
- "The logger": server-admin has no logger of its own; its logging is `console`, and the staff
  sign-in's logger also writes through `console.error`. So the test captures every `console`
  method plus the stdout and stderr streams.
- Rule 14: nothing generic or standard is built here (engine-specific counting over our own
  tables), so no package search was done and nothing was copied.
- Rule 16: no screen is built; no UI is deferred.

## Skipped

None. Every check runs locally against the fake source and the local object store.
