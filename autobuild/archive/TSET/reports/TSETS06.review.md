# TSETS06 review: staff presets (`staff.settingPresets.*`)

This was an independent review: I formed my findings before reading `autobuild/reports/TSETS06.md`.

No changes needed.

## What I checked

- **Permissions.** `list` uses `adminProcedure('tenants.read')`. `set`, `remove` and `assign` use `'plans.write'`. No new staff permission was added, and `STAFF_PERMISSIONS`/`STAFF_ROLES` are unchanged. The staff matrix (`test/staff-roles`) and `coverage.test.ts` pick up all four procedures from the contract. The step's own test shows that support may `list` and gets 403 on each write.
- **Staff-only.** The procedures exist only in `@erp/api-contract-admin` and `@erp/server-admin`. Nothing outside the four staff packages imports or names them (searched for `settingPresets` and `setting-presets`). The tenant contract is untouched.
- **Validation before write (`set`).**
  - The preset name is checked against the same patterns as the check in migration 3791.
  - The module and key must be declared in `moduleSettingsRegistry().find`; the lookup goes through a `Map`, so no prototype keys can match.
  - The `'preset'` scope is required.
  - `validateSetting` caps the value at 16,384 bytes, under the table's 32,768-byte check, so an oversized value is refused as VALIDATION and never reaches the database as a 500. It also builds the per-problem `value.<path>` issues and returns the tidied value, which is what gets stored.
  - A `plan:` name whose plan does not exist is refused with `unknown_plan`.
  - `updated_by` is the staff id.
  - All SQL is parameterised.
- **`assign`.**
  - It checks the UUID, then refuses `plan:` names (`plan_preset_not_assignable`) and bad names (`invalid_preset`).
  - An unknown tenant gets NOT_FOUND, raised inside the transaction, so it rolls back.
  - The upsert touches only `tenant_overrides` where `tenant_id = $1`. The test shows that a second tenant on the same plan keeps resolving the plan's value.
- **Audit.**
  - Each write calls `context.audit.record(tx)` inside its own transaction.
  - `list` is in `READ_ONLY_PROCEDURES`.
  - `summarizeInput` replaces `value` with `"[redacted]"` for `staff.settingPresets.set` only, and uses `Object.hasOwn`, so procedure names like `constructor` are safe.
  - The audit scope is the only caller that passes the procedure, and the gate reads the input only for audited procedures.
  - The HTTP-level test confirms one row each for set, remove and assign, and none for list, with the secret absent from every row.
- **Resolve path.** TSETS04's reader reads `platform_api.module_setting_preset_name` and then `plan:<planKey>` on each request. The test covers plan preset, then assigned preset wins, then clear returns to the plan.
- **List paging.** The keyset cursor `(module, key) > (...)` uses the same collation as the `order by`. The query fetches `limit + 1` rows to compute `nextCursor`. A bad cursor is refused with VALIDATION.
- **Other.**
  - The two tests the builder edited outside "Owns" (`gate.test.ts` and `no-record-data.test.ts`) were only extended with the new procedures, as each of those tests requires.
  - The `docs/DECISIONS.md` lines are at the end, including the required reuse line.
  - Nothing was copied, so no `THIRD_PARTY.md` row is needed.
  - No screen was built.
  - No frozen contract file changed.

Minor, not changed:
- `set` checks that the plan exists outside the write transaction. A plan deleted in between would leave an orphan preset row. That is harmless, and `overrides.setPlan` uses the same pattern.
- `remove` does not check the format of `module` or `key`. A malformed pair matches no row and answers `removed: false`.

## Commands run

- `pnpm test packages/server-admin/test/settings-presets packages/server-admin/test/staff-roles packages/server-admin/test/coverage.test.ts packages/server/test/settings-module packages/server-admin/test/gate packages/server-admin/test/overrides packages/server-admin/test/boundary`: 19 files, 405 tests passed.
- `pnpm verify` (run in the background, because the first foreground run hit the shell timeout): `verify: ok in 773.5 s`, exit 0.

## Other changes

- Added the TSETS06 row to the table in `autobuild/FABLE_OWED.md`, as the brief asks the reviewer to do.
