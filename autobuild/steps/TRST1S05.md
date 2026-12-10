# TRST1S05 · Engine: run, lease, checks, guards and the dry run

## Outcome

Staff can preview a restore: a dry run opens the snapshot, checks that the restore is allowed,
counts what would go, come back and stay, and changes nothing live except its own run row and
audit entries (design 2.11, 2.12, 3.3, 4.2, 4.4). The engine is resumable at every point, so the
staff job (TRST1S08) and the command (TRST1S09) can drive it in slices.

In `packages/server-admin/src/restore/`:
- `engine.ts`:
  - `requestRun(input, actor, opts?)`: input `{ tenantId, at, reason }` for a dry run or
    `{ previewRunId, confirmSubdomain, restoreRemovedAccess?, confirmAccessChanges? }` for a
    real run; checks in this order and throws a `RestoreError { kind: 'VALIDATION' | 'FORBIDDEN'
    | 'CONFLICT' | 'NOT_FOUND', code }` with the codes of design 4.1: `invalid_id`,
    `invalid_time`, `at_in_future` (later than one minute ago), `at_too_old` (before
    `source.window()` or the tenant's `created_at`), `reason_length` (3 to 500), the source's
    `source_unavailable`, `run_open` (CONFLICT; the partial unique index decides under races),
    and for a real run `preview_required` (not a `done` dry run of that tenant),
    `preview_expired` (finished more than 24 hours ago), `subdomain_mismatch`,
    `access_review_required` (the dry run's `access.tenantRolesChanged` not empty and no
    `confirmAccessChanges`); a real run takes `at` and `reason` from its dry run. It writes the
    run row (`newId()`, `via` from the actor), then in the tenant one `commitChange` on
    `getTenantDb(tenantId, 'admin')` with the staff member as actor, action
    `tenant.restore.requested`, detail `{ runId, at, dryRun }` (never the reason), an event of the
    same topic, plus any `opts.events` (TRST1S08 passes the job event).
  - `advanceRun(runId, { leaseOwner, budgetMs?, now?, source? })`: claims the 60-second lease
    in one `update ... where lease_until is null or lease_until < now() or lease_owner = $owner`
    (another owner's live lease: returns without work), renews it per page, and moves through
    the phases `requested` → `snapshot` (`source.open`, or `reopen` from `source_ref` on a
    resumed run; `source_kind`, `source_ref`, `started_at`) → `checking` → `counting` → for a
    dry run `finishing` → `done`, keeping its position in `phase_cursor` so a stop at any point
    resumes there; returns `{ state, done }` when the budget is spent or the run ends. The real-run
    phases (`staging`, `swapping`, `auth`) come in TRST1S06 and TRST1S07: build the phase table
    so they plug in.
  - `cancelRun(runId, actor)`: before `swapping`, ends `cancelled`; from `swapping` on
    `not_cancellable`.
  - Failure: any error before the swap ends the run `failed` with a code (a known code, else
    `internal`), closes the snapshot, calls `restoreStageClear`, writes `tenant.restore.failed`
    (detail `{ runId, code }`) and the staff row; cancel writes `tenant.restore.cancelled`.
  - `finishing` of a dry run: `durations`, `finished_at`, source closed, `tenant.restore.previewed`
    (totals), and the staff row `tenantRestore.finished` with `staffAudit` (`staff_id` = the
    requester; detail state, dry run, totals). Every outcome (done, failed, cancelled) writes
    its tenant entry and its staff row.
  - `now` and `source` are injectable, so tests use a capture taken "two minutes ago".
- `count.ts` (design 3.3, 2.9, 2.11): per `restore`, `guard` and `counter` table of
  `TENANT_TABLES`, `{ kind, live, snapshot, removed, added, kept, absentAtPoint? }` by merging the
  sorted primary keys of live and snapshot page by page (500 keys); `records` per type id;
  `keepLive` counts; `outbox` (unprocessed events of the tenant written after `at`, not
  `job.staff.*`: `setAside`, `byTopic`, up to 10,000 `ids`); `access.tenantRolesChanged` (user ids
  whose rows in `user_roles`, `user_group_members`, `user_org_units` differ); `objects`
  (`objectStore()` of `@erp/server/adapters` `stat` of every restored, not deleted `file_objects`
  row: `missing` and up to 1,000 `missingIds`; live rows not in the snapshot: `newerKept`,
  `newerIds`; no store configured: `checked: false`); `schema` (`migrationsSince`,
  `onlineStepsSince` from `meta.schema_migrations` and `meta.online_steps` of both databases).
  Counts and ids only, never a value of a record.
- `replay.ts` (design 2.10, 2.12): `registerRestoreGuard(name, check)`,
  `registerRestoreReplay({ name, run })`, `registerRestoreExcludedUsers(provider)`,
  `REPLAY_REQUIRED = { erasures: 'privacy.erasures' }`, and the shipped guards of the `checking`
  phase: `tenant_absent_at` (no `platform.tenants` row in the snapshot), `online_step_since:<id>`
  (done live, not in the snapshot, either database), `changed_since:<table>` (a `guard` table whose
  tenant rows differ), `replay_missing:<name>` (a `REPLAY_REQUIRED` table present live and no hook
  of that name). `no_owner_after` is TRST1S07's. The manifest and `REPLAY_REQUIRED` are injectable,
  so tests mark a table `guard` or require a hook for an existing table (never create a real
  table named `erasures`: the coverage tests run beside yours).

Tests (tenants created by the test; a capture of `@erp/db` "two minutes ago" through
`captureFakeSnapshot`; changes made after it):
- `packages/server-admin/test/restore/dry-run.test.ts`: the report's numbers for a prepared
  tenant (rows removed, added, kept per table; records per type; events to set aside; a missing
  object and a newer file with a local object store); nothing changed: every row of A and B in
  every tenant table, and every platform, auth, staff and jobs row naming A or B, has the same
  primary key, `xmin` and `md5(row::text)` except the run row, A's audit entries and their
  outbox events, and the staff audit rows; a stop after each phase then a resume gives the same
  report as an uninterrupted run (durations aside); a second lease owner does no work while
  the lease lives; a failing `source.open` ends `failed` with its code, entries written; cancel.
- `packages/server-admin/test/restore/guards.test.ts`: each refusal of the list above and of
  `requestRun`, one case each, and that each refused run leaves its audit rows.

## Read

- `docs/design/part-38.md` sections 2.9 to 2.12, 3.1, 3.3, 4.1, 4.2, 4.4
- `packages/server-admin/src/restore/source.ts`, `fake.ts`; `packages/db/src/snapshot.ts`,
  `packages/db/src/tenant-tables.ts`, `packages/db/src/restore.ts`
- `packages/server-admin/src/procedures/jobs.ts` lines 355-385 (a staff `commitChange` with
  `actorOf`), `packages/server-admin/src/audit.ts` (`staffAudit`)
- `packages/server/src/adapters/object-store.ts` lines 79-112 (`stat`), `tools/tenant-restore/capture.ts`

## Owns

- `packages/server-admin/src/restore/engine.ts`, `count.ts`, `replay.ts`, `errors.ts` (if wanted),
  `report.ts` (if wanted)
- `packages/server-admin/test/restore/dry-run.test.ts`, `guards.test.ts`, `support.ts` (helpers)

## Do not change

- `packages/db/test/restore/**`, `packages/db/test/tenant-tables.test.ts`,
  `packages/server-admin/test/restore/outside.test.ts`; frozen files; migrations.

## Interfaces

- Consumes: TRST1S01 to TRST1S03.
- Provides: `requestRun`, `advanceRun`, `cancelRun`, `RestoreError`, the report of design 3.3,
  the registries of `replay.ts` (design section 10). TRST1S06 adds the staging and swap phases,
  TRST1S07 the auth phase, TRST1S08 and TRST1S09 drive the engine.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server-admin/test/restore/dry-run.test.ts packages/server-admin/test/restore/guards.test.ts` passes
- `pnpm test:split packages/server-admin/test/restore/dry-run.test.ts` passes
- `pnpm check:auth-imports && pnpm check:db-access` pass (no `auth.` SQL outside the auth folder)
- no audit detail, report, log line or error of a run holds a URL, a password, the reason (in
  the tenant entries) or a record value: a test asserts it on the rows the tests wrote
- after the tests no `erp_rstcap_...` or `erp_rstrun_...` database is left

## Out of scope

- Staging, swap, pointers (TRST1S06), sign-in rows and `no_owner_after` (TRST1S07), procedures,
  the job, the feature check (TRST1S08), the command (TRST1S09).
