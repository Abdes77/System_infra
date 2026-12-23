No changes needed.

What I checked, in step TDSNS10 (diff 267cc700..9cc76a7b):

- The repair to `packages/server-admin/src/procedures/design.ts` (`design.platformSet`). The insert (`on conflict do nothing`) now runs first. If a row already exists, the code locks it (`select … for update`), reads `previous` and updates it, all in the same `authDb('admin')` transaction as the staff audit row. Transactions run at READ COMMITTED (the default; nothing in `@erp/db` sets another level), so once the insert has waited for another open write, the locking select sees that write's committed pack. The fix is correct and uses the same pattern as the tenant side's `design.settingsSet`.
  - Residual case (not fixed): if the row were deleted between the insert and the update, the update would change nothing. No production code deletes `platform.design_settings`; only the test helper `withPlatformDesignPack` does, and it runs serialised. Not a real problem.
- I confirmed that the repair test fails against the old code. With TDSNS09's `design.ts` put back temporarily, `packages/server-admin/test/design/review.test.ts` "names as previous …" fails with `expected [ 'default' ] to deeply equal [ 'compact-dark-topbar' ]`. With the fix it passes. I restored the file afterwards; it is unchanged.
- `packages/server/test/isolation/platform-api.test.ts`: the only change is stricter. A `pronargs = 0` assertion was added for `args: []` entries, and the swap cases and the swapless rule are unchanged. Overloaded names were already listed once per form before this change.
- The new tests, `packages/server/test/design/review.test.ts`, `packages/server-admin/test/design/review.test.ts` and `packages/db/test/security/design-settings.test.ts`:
  - Each asserts real outcomes: status and code, rows, audit and outbox rows, and SQLSTATE 42501/23514.
  - They clean up after themselves (the platform row through `withPlatformDesignPack`, purged tenants, a deleted custom role).
  - They mock nothing that they claim to prove.
- The three `- TDSNS10:` lines in `docs/DECISIONS.md` were appended at the end. I checked their content against the code:
  - The restore engine writes through `tenant_fn.restore_swap` (part-38 2.2).
  - `design_settings` as `keep` sits with the other preference tables (`email_settings`, `device_settings`).
- I spot-checked both `0060` migrations and `packages/server/src/design.ts` against Items 2, 3 and 8: grants, definer search path, `getTenantDb` reads, and no join across schemas.
- No frozen contract file changed: there is no change under `packages/*/test/contract/**` or `docs/contracts/**`, and no protected path of the step changed. `THIRD_PARTY.md` does not apply, because nothing was copied.
- Commands, all exit 0:
  - `node tools/checks/frozen.mjs`: "frozen ok: 52 frozen files match the manifest".
  - The step's test command: 30 files and 1362 tests passed.
  - `pnpm verify`: "verify: ok in 973.0 s".
  - `pnpm kpi:k1 --gate`: 0 leaks, 1514 cases, 66 of 66 tables, 133 of 133 procedures, 32 of 32 jobs.
  - `pnpm kpi:k2 --gate`: 100%, 12134 of 12134.
- The step's report has `Item 1:` to `Item 10:`, `Findings:` and `Changed sensitive files:`. That line names the one sensitive file changed, `packages/server-admin/src/procedures/design.ts`, which matches the diff.
