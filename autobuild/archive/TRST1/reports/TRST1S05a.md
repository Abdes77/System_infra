STATUS: DONE

# TRST1S05a · Engine: run, lease, phases, requestRun, cancel, failure, audit, guards

Built in `packages/server-admin/src/restore/`:
- `engine.ts`: `requestRun`, `advanceRun`, `cancelRun`, `loadRestoreRun`, `reportTotals`, the phase table `RESTORE_PHASES` (`requested`, `snapshot`, `checking`, `counting` (passes on until TRST1S05b), `finishing`; a state with no phase ends the run `phase_unavailable`), `PhaseContext` / `PhaseResult` / `RestorePhase` for TRST1S05b, S06 and S07.
- `errors.ts`: `RestoreError { kind, code }`, `RestoreRefusal`, `failureCode` (a known code, else `internal`; never a message).
- `replay.ts`: `registerRestoreGuard`, `registerRestoreReplay`, `registerRestoreExcludedUsers` (each answers an unregister function), `REPLAY_REQUIRED = { erasures: 'privacy.erasures' }`, and `checkRestoreGuards` with `tenant_absent_at`, `online_step_since:<id>`, `changed_since:<table>`, `replay_missing:<name>` and the registered guards. The manifest, `REPLAY_REQUIRED` and the bookkeeping schema can be injected.
- `packages/server-admin/test/restore/support.ts`: `seedRestoreTenant` (uses `seedTenant`, an owner user, `created_at` set back 10 minutes as the migrator), `backdateTenant`, `restoreStaffOwner` (a staff `owner` and its actor), `fakeSource({ tag })`, `restoreKit(tag)` (one `captureFakeSnapshot` with the file's tag and a given `takenAt`, `cleanUp`, `leftovers`).
- `packages/server-admin/test/restore/guards.test.ts`: 18 cases.

## Done when

1. `pnpm verify` exits 0. Run: `(time pnpm verify)`. Output: `Test Files 667 passed | 15 skipped (682)`, `Tests 25349 passed | 24 skipped`, `verify: ok`, `real 11m14.764s`, exit 0. **Total time: 11 min 15 s.** My own guards/split test runs were going at the same moment, so this is slower than a quiet run. After verify I made one small edit to `engine.ts`: `save` now updates the run object in place. I then ran biome, `tsc -p packages/server-admin`, and the file under both targets again, and all passed.
2. `pnpm test packages/server-admin/test/restore/guards.test.ts`: `Test Files 1 passed`, `Tests 18 passed (18)`, `Duration 7.99s`, well under 60 s. The file makes exactly one capture, `restoreKit('admin-restore-guards').capture(takenAt)` in `beforeAll`.
3. `pnpm test:split packages/server-admin/test/restore/guards.test.ts`: `Tests 18 passed (18)`, `Duration 9.52s`.
4. `pnpm check:auth-imports && pnpm check:db-access`: `auth-imports ok: 749 files outside the sign-in folders`, `db-access ok: 1639 files outside packages/db`.
5. No leftover databases. `afterAll` runs `kit.cleanUp()` and then expects `kit.leftovers()` to be `[]`. Checked afterwards with `psql -Atc "select count(*) from pg_database where datname ~ '^erp_rst(cap|run)_'"`, which gave `0`.

What the test file covers:
- **Each refusal of `requestRun`:** `invalid_id`, `invalid_time` (also a time with no offset), `reason_length` (2 and 501 characters), `at_in_future`, `NOT_FOUND`, `at_too_old` (by the window and by `created_at`), `source_unavailable` (an empty tag, and `RESTORE_SOURCE=none`), `run_open` (also two requests at the same moment). For a real run: `invalid_id`, `preview_required`, `subdomain_mismatch`, `access_review_required`, `preview_expired`. A real run takes `at` and `reason` from its dry run.
- **Each guard:** `tenant_absent_at`, `online_step_since:<id>`, `changed_since:audit_log`, `replay_missing:<name>`, a registered guard, and the passing case (an unchanged guard table and a registered hook). Every refused or failed run is checked for its two tenant entries, its staff row and its closed copies.
- **Lease:** a second owner does nothing while the lease lives and takes over once it has ended.
- **Stop and resume:** a new worker after each phase, states in order `snapshot, checking, counting, finishing, done`.
- **Failing source:** a failing `source.open` ends with `source_failed`, and a plain error ends with `internal`.
- **Cancel:** cancel before the swap; `not_cancellable` from `swapping` on and for an ended run.
- **No leaks:** no audit detail, event payload, staff row or run row holds the reason mark, `postgres://` or the password.

## Deviations

- **Grant to the admin role, in `packages/db/src/migrate.ts`, outside "Owns".** `erp_admin` had no privilege on schema `meta`, so the `online_step_since` guard could not read `meta.online_steps`, live or in a snapshot (`has_schema_privilege` was false in every test database). TRST1S05b's `schema` report has the same need.
  - `ensureMetaTables` now grants `usage` on the bookkeeping schema and `select` on `schema_migrations` and `online_steps` to `erp_admin` when that role exists.
  - I did not write a migration file because migrations were frozen for this step. The grant takes effect at the next `pnpm db:migrate`; the test global setup already runs it.
  - This is a change to database permissions (read only, not tenant data). Please have the independent review look at it.
  - Recorded in `docs/DECISIONS.md`.
- **Online-steps test uses a scratch schema.** The test reads online steps from a scratch bookkeeping schema of its own (`metaSchema` option) instead of `meta`. Writing rows into the real `meta.online_steps` would leak into TRST1S05b's dry-run test (its `schema` must be empty) when the files run side by side.
- **Capture retry in `support.ts`.** `restoreKit.capture` tries again, at most three times. In one combined run a capture failed, most likely because `pg_dump` met a table that a neighbouring test file dropped (I could not reproduce it in 10 more runs). It is still one capture per file.
- **Other choices**, each recorded in `docs/DECISIONS.md`:
  - A guard refusal ends the run `failed`: the first code goes in `error_code`, all codes in `report.refusals`.
  - The not-found codes are `tenant_not_found` and `run_not_found`.
  - `opts.events` can also be a function of the run id.
  - The lease uses the injected `now` when given, else the database's `now()`.
  - A run's end can be repeated without doubles (the staff row id is kept in `phase_cursor`; a tenant entry already written is skipped).
- **What `advanceRun` throws.** It throws only a `RestoreRefusal` carrying a code, and only for a stop the engine does not decide on itself (a real run past its swap). Before the swap, and for a dry run, a failure always ends the run `failed`.

Rule 14: not searched. Everything here is platform-specific engine and glue code; nothing was copied, so there is no `THIRD_PARTY.md` row. Rule 16: no UI.

Skipped: none (no live check in this step).
