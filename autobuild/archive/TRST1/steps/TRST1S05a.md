# TRST1S05a · Engine: run, lease, phases, requestRun, cancel, failure, audit, guards

## Outcome

The restore engine exists as a resumable phase machine: a run can be requested, claimed with a
lease, moved through its phases in slices, cancelled before the swap, refused by its checks and
guards, and every outcome leaves its audit rows (design 2.11, 2.12, 4.1, 4.2, 4.4). TRST1S05b adds
the counting phase and the report; TRST1S06 and TRST1S07 add the real-run phases.

In `packages/server-admin/src/restore/`:
- `engine.ts`:
  - `requestRun(input, actor, opts?)`: input `{ tenantId, at, reason }` for a dry run or
    `{ previewRunId, confirmSubdomain, restoreRemovedAccess?, confirmAccessChanges? }` for a real
    run; throws `RestoreError { kind: 'VALIDATION' | 'FORBIDDEN' | 'CONFLICT' | 'NOT_FOUND', code }`
    with the codes of design 4.1: `invalid_id`, `invalid_time`, `at_in_future` (later than one
    minute ago), `at_too_old` (before `source.window()` or the tenant's `created_at`),
    `reason_length` (3 to 500), `source_unavailable`, `run_open` (CONFLICT; the partial unique
    index decides under races); for a real run `preview_required` (not a `done` dry run of that
    tenant), `preview_expired` (finished more than 24 hours ago), `subdomain_mismatch`,
    `access_review_required` (the dry run's `report.access.tenantRolesChanged` not empty and no
    `confirmAccessChanges`; TRST1S05b fills that list); a real run takes `at` and `reason` from
    its dry run. It writes the run row (`newId()`, `via` from the actor), then one `commitChange`
    on `getTenantDb(tenantId, 'admin')` with the staff member as actor (as `jobs.ts` does with
    `actorOf`), action `tenant.restore.requested`, detail `{ runId, at, dryRun }` (never the
    reason), an event of the same topic, plus `opts.events` (TRST1S08 passes the job event).
  - `advanceRun(runId, { leaseOwner, budgetMs?, now?, source? })`: claims the 60-second lease in
    one `update ... where lease_until is null or lease_until < now() or lease_owner = $owner`
    (another owner's live lease: no work), renews it per page, and moves through a phase table:
    `requested` → `snapshot` (`source.open`, or `reopen` from `source_ref` on a resumed run;
    `source_kind`, `source_ref`, `started_at`) → `checking` (the guards) → `counting`
    (TRST1S05b; until then a no-op phase) → for a dry run `finishing` → `done`, keeping its
    position in `phase_cursor` so a stop at any point resumes there; returns `{ state, done }`.
    Build the phase table so TRST1S05b, TRST1S06 and TRST1S07 plug their phases in.
  - `cancelRun(runId, actor)`: before `swapping` ends `cancelled`; from `swapping` on
    `not_cancellable`.
  - Failure before the swap: the run ends `failed` with a code (a known code, else `internal`),
    the snapshot is closed, `restoreStageClear` runs, `tenant.restore.failed` (detail
    `{ runId, code }`) and the staff row are written; cancel writes `tenant.restore.cancelled`.
    `finishing` of a dry run: `durations`, `finished_at`, source closed, `tenant.restore.previewed`
    (totals), and the staff row `tenantRestore.finished` with `staffAudit` (`staff_id` = the
    requester; detail state, dry run, totals). Every outcome writes its tenant entry and staff row.
    Error codes and messages that reach the run row, an audit row or a log are codes only.
  - `now` and `source` are injectable.
- `replay.ts` (design 2.10, 2.12): `registerRestoreGuard(name, check)`,
  `registerRestoreReplay({ name, run })`, `registerRestoreExcludedUsers(provider)`,
  `REPLAY_REQUIRED = { erasures: 'privacy.erasures' }`, and the guards of `checking`:
  `tenant_absent_at` (no `platform.tenants` row in the snapshot), `online_step_since:<id>` (done
  live, not in the snapshot, either database), `changed_since:<table>` (a `guard` table whose
  tenant rows differ), `replay_missing:<name>` (a `REPLAY_REQUIRED` table present live with no
  hook of that name). `no_owner_after` is TRST1S07's. The manifest and `REPLAY_REQUIRED` are
  injectable, so tests mark a table `guard` or require a hook for an existing table (never create
  a real table named `erasures`: the coverage tests run beside yours).
- `packages/server-admin/test/restore/support.ts`, the shared helpers every later restore test
  uses (TRST1S05b to TRST1S11a): tenants made with `seedTenant` of `@erp/server/testing` with an
  owner user (so `no_owner_after` of TRST1S07 passes for them), `platform.tenants.created_at`
  backdated by at least 5 minutes as the migrator, a staff owner, a fake capture through
  `captureFakeSnapshot` with the file's own tag and a `takenAt` before the `at` the test uses,
  and a `fakeSource({ tag })` for the engine; clean-up of its captures and copies.

Tests in `packages/server-admin/test/restore/guards.test.ts`: each refusal of `requestRun` and
each guard above, one case each, and that every refused or failed run leaves its audit rows;
the lease (a second owner does nothing while it lives, takes over after it ends); a stop after
each phase then a resume reaches `done`; a failing `source.open` ends `failed` with its code;
cancel before the swap; no audit detail holds the reason or a URL.

## Read

- `docs/design/part-38.md` sections 2.10 to 2.12, 3.1, 4.1, 4.2, 4.4
- `packages/server-admin/src/restore/source.ts`, `fake.ts`; `packages/db/src/snapshot.ts`,
  `packages/db/src/tenant-tables.ts`, `packages/db/src/restore.ts`; `tools/tenant-restore/capture.ts`
- `packages/server-admin/src/procedures/jobs.ts` lines 355-385, `packages/server-admin/src/audit.ts`
  lines 90-115 (`staffAudit`)
- `packages/server/src/testing.ts` lines 120-170 (`seedTenant`)

## Owns

- `packages/server-admin/src/restore/engine.ts`, `replay.ts`, `errors.ts` (if wanted)
- `packages/server-admin/test/restore/guards.test.ts`, `packages/server-admin/test/restore/support.ts`

## Do not change

- The test files of TRST1S01 to TRST1S04; frozen files; migrations.

## Interfaces

- Consumes: TRST1S01 to TRST1S03.
- Provides: `requestRun`, `advanceRun`, `cancelRun`, `RestoreError`, the phase table, the
  registries of `replay.ts` (design section 10), and `support.ts`.

## Done when

- `pnpm verify` exits 0; the report gives its total time
- `pnpm test packages/server-admin/test/restore/guards.test.ts` passes within 60 seconds, with at
  most one capture in the file
- `pnpm test:split packages/server-admin/test/restore/guards.test.ts` passes
- `pnpm check:auth-imports && pnpm check:db-access` pass
- after the tests no `erp_rstcap_...` or `erp_rstrun_...` database is left

## Out of scope

- The counting phase and report (TRST1S05b), staging and swap (TRST1S06), sign-in rows
  (TRST1S07), procedures, job and feature (TRST1S08), the command (TRST1S09).
