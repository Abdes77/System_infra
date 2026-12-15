STATUS: DONE

# TRST1S12: Independent review of the whole track against design section 5

I reviewed the track's source diff (`base=12eaa7f`, `git diff ${base}~1..HEAD -- packages tools ':!**/test/**' ...`) against docs/design/part-38.md sections 2.5, 2.7, 2.13, 4.4, 5 and 6 and docs/REQUIREMENTS.md section 12. I found three problems and fixed each one in the code. Each fix has a new test that fails without the fix and passes with it.

Tenant boundary:
- I checked `packages/db/migrations/tenant/3810_restore_stage.sql`, all three owner functions:
  - `restore_stage_put` refuses the never-rewound names and any table that is not a catalog table of schema `tenant` (`relkind in ('r','p')`, not a partition).
  - It checks each column against `pg_attribute`, refuses any row whose `tenant_id` is not the caller's tenant (`wrong_tenant`), then sets `app.tenant_id` with `set_config(..., true)` and puts the prior value back.
  - `restore_stage_clear` deletes `where s.tenant_id = p_tenant_id and s.run_id = p_run_id` with the tenant set.
  - `restore_swap` checks every table and merge column before it sets the tenant. It re-checks each staged row's `tenant_id` through `jsonb_populate_recordset` (`wrong_tenant`), deletes `where t.tenant_id = $1`, inserts only from the stage rows of `(tenant, run, table, seq)`, and its counter `on conflict` uses the table's primary key, which starts with `tenant_id`. The forced policy (`tenant_fn.protect`) applies on top.
- `packages/db/src/snapshot.ts`: every read transaction is `read only` and runs `set_config('app.tenant_id', $1, true)`, so the policy also applies on the snapshot. The override host must be the configured host or sit under a registered suffix.
- `packages/server-admin/src/auth/tenant-restore.ts`: every statement names the organization id:
  - member delete by `organization_id and id`;
  - role update by `organization_id and id and role = from`;
  - insert with `$1` as `organization_id`;
  - invitation delete by `organization_id and id and created_at > at`;
  - session delete by `tenant_id or active_organization_id`.
  The dual-member case is recorded in DECISIONS (TRST1S10).
- `packages/server-admin/src/jobs/tenant-restore.ts` reads the run `where id = $1 and tenant_id = $2` (the job's tenant). Another tenant's run gives `wrong_tenant` with nothing read.
- `packages/server-admin/src/restore/swap.ts`: the outbox set-aside and the config republish statements all filter on `tenant_id = $1`.
- Found: nothing to fix.

Never-rewound tables:
- In 3810, `restore_stage_put` and `restore_swap` (both the replace list and the merge keys) refuse `audit_log`, `audit_*`, `outbox`, `outbox_*`, `jobs_done`, `staff_access` and `restore_stage` whatever the input. `restore_stage_clear` only touches `restore_stage`.
- `keep` tables are never handed to the swap (`packages/db/src/tenant-tables.ts`, `stage.ts`). The outbox is only updated (`processed_at`), never emptied.
- Found: nothing to fix.

Secrets and URLs:
- `errors.ts` `failureCode` returns a refusal's code, a known code, or `internal`, never a message. That code is the only thing that reaches `error_code`, the audit rows and the answers.
- `snapshot.ts` `scrubbed` removes `postgres://` URLs and the password from any error.
- `neon.ts`:
  - The source ref holds ids only.
  - The key goes only in the `Authorization` header, and only when `url.origin === base.origin` (https, or loopback for a local stand-in).
  - The endpoint host must end in the Neon suffix.
- `cli.ts` prints codes and totals only, never a URL or the reason.
- The procedures' answers contain the report (counts and ids) and the staff reason (staff only).
- Found: nothing to fix.

Access narrowing:
- `auth/tenant-restore.ts` `planTenantAccess`:
  - Members added after `at` are removed.
  - Roles are lowered to the snapshot's.
  - A role is raised, or a member added back, only with `restoreRemovedAccess`, and never for an excluded user (the `access.ts` providers). A member is added back only when the account exists live, and `apply` checks `auth."user"` again.
  - `ownerAfter` feeds `no_owner_after` in the check phase (`engine.ts` `checkingPhase`).
- Problem found: the tenant's own role tables (`user_roles`, groups, units) are `restore`. `tenantRestore.start` asked for `confirmAccessChanges` based only on the dry run's list. A role row that changed between the dry run and the start was given back unreviewed (finding 2).

Permission and feature:
- `packages/api-contract-admin/src/contract.ts`: `preview`, `start` and `cancel` need `tenants.restore`; `get` and `list` need `tenants.read`. `roles.ts` gives `tenants.restore` to `owner` only.
- `procedures/tenant-restore.ts` calls `assertRestoreFeature` on every procedure (for a run id, the run's tenant; for `list` without a tenant, an `exists` on `tenant_runtime` features).
- The job checks the feature, and with it off it ends the run `failed` `feature_off`.
- The command's `preview`, `start`, `resume` and `cancel` check the staff member (exists, not banned, holds `tenants.restore` via `tableRolePermissions`) and the feature.
- Problem found: the command's `status` and `list` did not check the feature, unlike `get` and `list` (design 2.13: the command refuses a tenant whose feature is off) (finding 3).

Audit:
- `engine.ts`:
  - `requestRun` writes `tenant.restore.requested`.
  - `finishingPhase` writes `tenant.restore.previewed` (dry run) and `tenantRestore.finished`.
  - `Worker.fail`/`finishFailure` writes `tenant.restore.failed` and `tenantRestore.finished`, and this resumes after a crash (the cursor `failing` plus the staff row id).
  - `cancelRun`/`finishCancel` writes `tenant.restore.cancelled` and `tenantRestore.finished`.
  - `failRun` (job, feature off) uses the same failure path.
  - The `tenant.restore.applied` entry is written in the swap's own `commitChange` (`swap.ts`).
- The tenant entries' details are `{ runId, at, dryRun }`, `{ runId, code }` or totals, never the reason. The procedures write their staff rows (`context.audit.record`) and the command writes its own (`via: 'command'`).
- Problem found: a run that `requestRun` ended `failed` `internal` because its `tenant.restore.requested` entry could not be written left only the run row: no tenant failed entry and no staff `tenantRestore.finished` (finding 1).

Findings:
1. Medium (audit, design 4.4).
   - Problem: when `requestRun` closes a run `failed` `internal` because the tenant's request entry failed, the run leaves no audit rows.
   - Fix: `packages/server-admin/src/restore/engine.ts`. The update now returns the row, then writes (best effort, the original error is still thrown) the tenant entry `tenant.restore.failed` `{ runId, code: 'internal' }` and the staff row `tenantRestore.finished` of the requester.
   - Test: `packages/server-admin/test/restore/request-audit.test.ts` (fails without the fix: `expected [] to deeply equal [['tenant.restore.failed', …]]`).
2. Medium (access narrowing, design 2.7).
   - Problem: a real run restored tenant role rows that changed after its dry run without anyone reviewing them, with or without `confirmAccessChanges`.
   - Fix: `packages/server-admin/src/restore/count.ts` `checkAccessReviewed`. At the end of a real run's counting phase, the run's own `access.tenantRolesChanged` must be empty, or it must be a subset of the dry run's list (read `where id = previewId and tenant_id = run tenant and dry_run`) and the run must have been started with `confirmAccessChanges`. Otherwise the run is refused `access_review_required` before staging: nothing is staged or swapped, and the run ends `failed` with its audit rows.
   - Test: `packages/server-admin/test/restore/access-review.test.ts` (two cases; both fail without the fix: the run ended `done`).
3. Low (permission and feature, design 2.13).
   - Problem: `pnpm tenant:restore status` and `list` printed runs of a tenant whose feature `tenant_restore` is off.
   - Fix: `tools/tenant-restore/cli.ts`. `status` asks the feature for the run's tenant. `list --tenant` asks it for that tenant. `list` without a tenant shows only the runs of tenants whose feature is on, the same `exists` as `tenantRestore.list`.
   - Test: `tools/tenant-restore/cli-read.test.ts` (three cases; all fail without the fix).
- I proved "fails before the fix" by putting back the `HEAD` versions of `count.ts`, `engine.ts` and `cli.ts`: all 6 new cases failed. I then restored the fixes: all 6 pass.
- No owner function needed a fix, so there is no new migration.
- I recorded the decisions in `docs/DECISIONS.md` (four `TRST1S12 (review)` lines).

Frozen files the track changed (TRST1S01):
- /home/user/System_infra/docs/contracts/tenancy.md (§1.4, §1.7, §2.5). Its record line is in `docs/DECISIONS.md` ("CONTRACT 2026-12-10 | file: `docs/contracts/tenancy.md` | sha256: aa72905f… | review: autobuild/reports/TRST1S01.review.md").
- Its hash entry in /home/user/System_infra/tools/contract-frozen.json was updated to match.
- `git diff --name-only ${base}~1..HEAD | grep -E "test/contract|docs/contracts|contract-frozen"` shows no frozen test changed (`packages/api-contract*/test/contract.test.ts` are not in the manifest).
- `node tools/checks/frozen.mjs` → `frozen ok: 52 frozen files match the manifest`.

Fable lines of the earlier steps: `grep -n "Fable owed" autobuild/reports/TRST1S0{1,3,4,6,7,8,9}.md autobuild/reports/TRST1S10.md` finds a line in each of the eight reports (TRST1S01:55, S03:82, S04:84, S06:14, S07:67, S08:27, S09:44, S10:79). Each of them also has a row in `autobuild/FABLE_OWED.md`.

Done when:
- `pnpm verify` → `Test Files 678 passed | 15 skipped (693)`, `Tests 25478 passed | 25 skipped`, `verify: ok`, exit 0.
- `pnpm test packages/server-admin/test/restore packages/db/test/restore packages/db/test/tenant-tables.test.ts packages/db/test/snapshot tools/tenant-restore packages/server/test/isolation/tenant-restore.test.ts` → `Test Files 19 passed (19)`, `Tests 198 passed (198)`, exit 0.
- `pnpm test:split packages/server-admin/test/restore/other-tenants.test.ts packages/db/test/restore` → `Test Files 3 passed (3)`, `Tests 28 passed (28)`, exit 0.
- `pnpm check:auth-imports` → `auth-imports ok: 756 files outside the sign-in folders`.
- `pnpm check:db-access` → `db-access ok: 1659 files outside packages/db`.
- `node tools/checks/frozen.mjs` → `frozen ok: 52 frozen files match the manifest`.
- This report has the seven headings, and every earlier report holds its Fable line (above).
- `psql -Atc "select datname from pg_database where datname ~ '^erp_(rstcap|rstrun|trst1)_'"` → no rows.

Deviations:
- The command's test sits beside `cli.ts` (`tools/tenant-restore/cli-read.test.ts`) instead of in `tools/tenant-restore/test/`, because that folder is frozen for this step. Recorded in `docs/DECISIONS.md`.
- Finding 2 adds a refusal at the real run's counting phase, beyond the brief's request-time check, so that the review `start` asks for covers what the run gives back.

Skipped: none (the Neon live check belongs to TRST1S04's existing `docs/HUMAN_TODO.md` entry; this step adds none).

Search (rule 14): none; this is a platform-specific review, not a generic piece.

UI deferred: none.

Fable owed:
| TRST1 | TRST1S12 | second look at the independent review of the whole track (isolation, sign-in, permissions; design section 5) (done on Opus at high) | git log --oneline --grep '^TRST1S12' |
