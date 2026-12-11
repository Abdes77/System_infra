# TRST1S05a review

I reviewed `git diff 8404356..be3c32d`: engine.ts, errors.ts, replay.ts, guards.test.ts, support.ts, the grant in `packages/db/src/migrate.ts`, and docs/DECISIONS.md. I checked them against the brief and design part 38, sections 2.10 to 2.12, 3.1 and 4.1 to 4.4.

## Problems found and fixed

1. **A cancel could race with a failure that was already being finished (medium).** `fail()` saves `phase_cursor.failing` and then writes the failed audit rows. If `cancelRun` came between those two writes, it saw a state before the swap and set the run to `cancelled`. The run then had both `tenant.restore.failed` and `tenant.restore.cancelled`, plus two `tenantRestore.finished` staff rows. That breaks the rule that each outcome writes one tenant entry and one staff row.
   - Fix: `cancelRun` now answers `not_cancellable` when `phase_cursor` holds `failing`. The check is made both before the update and inside the update's `where`, so it holds under a race. The next `advanceRun` finishes the failure.
   - Test: "refuses a run already ending failed, which then ends failed with one set of rows". It fails on the original code, which accepted the cancel.
2. **`reason_length` counted UTF-16 units, but the run row's check counts characters (low to medium).** A reason such as two emoji (4 units, 2 characters) passed the engine and broke `tenant_restore_runs_reason_check`. The raw `PostgresError` was rethrown, and its `detail` ("Failing row contains ...") repeats the reason. The reason must never reach an error or a log.
   - Fix: the length is now counted in code points.
   - Test: the case `'\u{1F600}\u{1F600}'` must be refused with `VALIDATION:reason_length`.
3. **`invalid_time` let an impossible date through (low).** `Date.parse('2026-02-31T00:00:00Z')` rolls the date over to 3 March, so the engine gave `at_too_old` or accepted a moment nobody asked for.
   - Fix: a day the month does not have is now refused with `invalid_time`.
   - Test: that case is added to the requestRun refusal test. It fails on the original code, which answered `at_too_old`.

These choices are recorded in one new line at the end of `docs/DECISIONS.md`.

## Checked, no change needed

- **The grant in `packages/db/src/migrate.ts` (outside "Owns", a permission change).**
  - It gives `erp_admin` usage on the bookkeeping schema and `select` on `schema_migrations` and `online_steps` only. Both are read only, the schema name goes through `quoteIdent`, and nothing on tenant data changes.
  - It is needed because the snapshot reads and the live check of `online_step_since` run as `erp_admin`.
  - Every default run in the test file reads `meta`, so the grant is exercised.
  - Known limit, recorded by the builder: a snapshot taken before the grant was deployed fails with `internal`.
- **Lease claim and save:** the claim, the update guarded by state and owner (`LeaseLost`), and the release on stops the engine does not decide.
- **Resume:** reopening from `source_ref`, a repeatable end (staff row id kept in the cursor, tenant entry written once), and the failure cursor.
- **Codes only:** every audit detail, event, staff row, run row and thrown error carries codes, never messages.
- **SQL names:** the meta schema and the manifest table names are checked against an identifier pattern before they enter SQL.
- **Guards:**
  - `tenant_absent_at`: looks for the tenant's row in the snapshot's `platform.tenants`.
  - `online_step_since`: compares done steps in both databases.
  - `changed_since`: compares a count and a hash of the tenant's rows, with columns added since the restore point left out.
  - `replay_missing`: checks the live table.
  - Registered guards: an answer that is not codes becomes `internal`.
- **Real-run checks:** `preview_required`, `preview_expired`, `subdomain_mismatch` and `access_review_required`, and `at` and `reason` taken from the dry run.
- **Test honesty:** each refusal, each guard, the lease, stop and resume after each phase, a failing source, cancel, and the audit rows of every outcome are asserted against real rows. Nothing is mocked except the failing source's `open`. There is one capture per file, and the leftover check sits in `afterAll`.
- **support.ts:** matches the brief.
- **Rules 7, 14 and 16:** nothing was copied, so `THIRD_PARTY.md` needs no row; no UI was built.
- **Frozen contract files:** none changed (no `packages/*/test/contract/**` or `docs/contracts/**` in the diff).

## Noted, not changed

- **`Worker.lost()` (low).** If `source.open` outlives the 60-second lease and another owner takes the run over before the ref is saved, `lost()` closes the ref it opened only when the run has already ended. Otherwise the copy or branch stays until `sweep` removes it, within 24 hours as design 2.10 says. I left this alone: the fake source names its copies by run id, so closing them here could drop the new owner's copies.

## Commands run after the fixes

| Command | Result |
| --- | --- |
| `pnpm test packages/server-admin/test/restore/guards.test.ts` | 19 passed in 7.3 s |
| `pnpm test:split packages/server-admin/test/restore/guards.test.ts` | 19 passed |
| `pnpm check:auth-imports && pnpm check:db-access` | ok |
| Count of `erp_rstcap_`/`erp_rstrun_` databases left | 0 |
| `pnpm verify` | `verify: ok`, 667 test files passed, 15 skipped; exit 0; real 10 min 11 s |
