STATUS: DONE

# TDSNS09: design selection, staff side

Built:
- Staff permission `design.manage` in `STAFF_PERMISSIONS` (`packages/api-contract-admin/src/roles.ts`). `owner` holds it because it holds every name; `support` does not, so no migration was needed. Its label and description are under `admin.permissions["design.manage"]` in `en.json`, and `ar-XB.json` was regenerated with `pnpm i18n:test-language`.
- Staff contract group `design` (`packages/api-contract-admin/src/contract.ts`):
  - `platformGet: adminProcedure('tenants.read')`
  - `platformSet: adminProcedure('design.manage')`, input `{ pack: string (max 100) }`
  - Both return `{ pack, packs: { key, nameKey }[] }`, defined in `platformDesignSchema`. That schema and the type `PlatformDesign` are exported from `@erp/api-contract-admin`.
- Handlers in `packages/server-admin/src/procedures/design.ts`, registered in `procedures/index.ts`:
  - `platformSet` refuses a key the registry does not know with `VALIDATION`, issue `{ path: 'pack', code: 'unknown_pack' }`.
  - Otherwise it upserts `platform.design_settings` with `updated_by` = the staff id, inside one `authDb('admin').transaction` that also calls `context.audit.record(tx, { target: 'design:platform', detail: { previous } })`.
  - `design.platformGet` was added to `READ_ONLY_PROCEDURES`.
- `GET /api/design/default` on the admin host (`packages/server-admin/src/app.ts`, beside `/api/health`):
  - No session, `cache-control: no-cache`, and the same settings refusal as `/api/health`.
  - Answers `{ design }`: the default read with `authDb('admin')`; a key the registry does not know is answered as `default`.
  - If the database cannot be read it answers 503 `database-unavailable`.
- Test `packages/server-admin/test/design/platform.test.ts`. Every case that sets or checks the default runs inside `withPlatformDesignPack`.

## Done when

1. `pnpm verify` exits 0.
   - Command: `pnpm verify`, run in the background and waited for.
   - Output: `Test Files 900 passed | 17 skipped (917)`, `Tests 32561 passed | 30 skipped`, `verify: pnpm test ok in 948.2 s`, `verify: ok in 948.3 s`, exit 0.
   - The run before that failed once, in `packages/server/test/record-jobs/number-fill.test.ts`: a Postgres `deadlock detected` inside `purgeTenant` in its `afterAll`. That file has nothing to do with this step, all 5 of its tests had passed, and run alone it passed again (`Test Files 1 passed`, `Tests 5 passed`). The full verify after that was green.

2. `platform.test.ts` proves each required behaviour (10 tests, all pass):
   - `owner` sets the default. The stored row is `{ pack, updated_by: owner id }`, and exactly one `platform.staff_audit` row has action `design.platformSet`, target `design:platform` and `previous: 'default'`. A later `platformGet` returns the new default and writes no audit row.
   - `support` and a custom role holding only `tenants.read` get 403 `FORBIDDEN`, leave no audit row, and the stored row is unchanged.
   - A tenant user's session (the client app's cookie from `signInAs`) gets 401 with no `pack` from both `design.platformGet` and `design.platformSet`, and the row is unchanged.
   - Unknown keys (`no-such-pack`, `''`, `Default`, `../default`) get 422 `VALIDATION` / `unknown_pack`, and the row is unchanged.
   - `platformGet` answers `owner`, `support` and the custom `tenants.read` role with `{ pack, packs: designPackList() }`. It answers `default` when there is no row and when the stored key is not in the registry.
   - `/api/design/default` without a session returns 200 `{ design: <stored> }` with `cache-control: no-cache`. It returns `default` when there is no row or the stored key is unknown, and the same answer with a tenant cookie. With `DEPLOY_MODE=preview` it returns 503 like `/api/health`.

3. The first check of the step passes.
   - Command: `pg_ctlcluster 16 main start; pnpm test packages/server-admin/test/design packages/server-admin/test/coverage.test.ts packages/server-admin/test/staff-roles packages/server-admin/test/gate packages/api-contract-admin/test`
   - Output: `Test Files 11 passed (11)`, `Tests 336 passed (336)`.
   - The same command together with the three extra test files listed under Deviations: `Test Files 14 passed (14)`, `Tests 355 passed (355)`.

## Deviations

- Besides the three test edits the brief names (coverage, gate, contract; each made exactly as described), three more tests had to name the new permission or procedures. Each is recorded in `docs/DECISIONS.md` and follows the TRST1S08 precedent; no assertion was removed or loosened:
  - `packages/db/test/platform/staff-roles.test.ts` and `tools/seed/platform.test.ts`: `design.manage` added to `OWNER_BY_DEFINITION`. `owner` holds it by definition, so no migration writes it into the existing row.
  - `packages/server-admin/test/overrides/no-record-data.test.ts`: this test must list every staff procedure. I added `design.platformGet` and `design.platformSet`. The `platformSet` call uses an unknown key and is asserted to be refused with 422 `unknown_pack`, so the shared platform row is never written there.
- `platformSet` stores `detail.previous` (the pack before the change) in the audit row. The brief does not ask for it; it makes the row useful on its own.
- `/api/design/default` answers 503 `database-unavailable` when the database read fails, the same way `/api/health` does, instead of guessing `default`.
- `platformDesignSchema` and `PlatformDesign` are exported from `@erp/api-contract-admin` for the admin app (TDSNS12).

## Skipped

- No live check. Everything runs on the local database; no `docs/HUMAN_TODO.md` entry was needed.

## Rule 14

- Not applicable: staff permissions, staff audit and platform settings are platform-specific, as the brief says. Nothing was searched and nothing was copied.

## UI deferred (line for `autobuild/UI_DEFERRED.md`)

- TDSNS / TDSNS09 (picker built in TDSNS13): the admin app's design-default picker.
  - It lists the registry packs by catalog name and marks the current default, using `design.platformGet` (any role with `tenants.read`).
  - It stores a new default with `design.platformSet` (`design.manage`; shown read-only without it).
  - The staff sign-in page shows the default from `GET /api/design/default` (no session).
