# TDSNS09 · Design selection, staff side: permission `design.manage`, `design.platformGet/platformSet`, the platform default on the admin host

## Outcome

Staff choose the platform default through staff procedures that check a staff permission, every
change leaving its staff audit row (QDSN.3, QDSN.6); the admin app can read the default before a
staff member signs in. Staff-only code stays in the staff packages (`api-contract-admin`,
`server-admin`). No screen: the picker goes to `autobuild/UI_DEFERRED.md` (TDSNS13).

1. **Staff permission** `design.manage` in `STAFF_PERMISSIONS`
   (`packages/api-contract-admin/src/roles.ts`, which since the merge of main also holds
   `tenants.restore`; `owner` holds every name by definition, `packages/server-admin/src/staff-roles.ts`;
   `support` does not get it, so no migration), its label and description under
   `admin.permissions["design.manage"]` in `packages/i18n/locales/en.json`, then
   `pnpm i18n:test-language` (`docs/HOWTO.md` "Add a staff permission").
   **The three exact edits to shared tests**, nothing else in those files, one `- TDSNS09:` line
   each:
   - `packages/server-admin/test/coverage.test.ts`, "the procedures outside its permissions are the
     write side": add `'design.manage'` to the sorted list (after `'credits.manage'`; the list now
     also names `'tenants.restore'`).
   - `packages/server-admin/test/gate/gate.test.ts`, "answers 501 for every procedure without a
     handler, owner included": add `'design.platformGet'` and `'design.platformSet'` to the sorted
     list of procedures with a handler (after `'credits.waive'`).
   - `packages/api-contract-admin/test/contract.test.ts`, "has the groups …": add `'design'` to the
     list of groups and to the test's title.
2. **Staff contract** in `packages/api-contract-admin/src/contract.ts`, group `design` in
   `adminContract`: `platformGet: adminProcedure('tenants.read')` (every staff role that can open the
   admin app may read it), output `{ pack: string, packs: { key: string; nameKey: string }[] }`;
   `platformSet: adminProcedure('design.manage')`, input `{ pack: string }`, the same output.
3. **Handlers** `packages/server-admin/src/procedures/design.ts`, registered in `procedures/index.ts`:
   `platformSet` refuses an unknown key (`VALIDATION`, `unknown_pack`) and upserts
   `platform.design_settings` (with `updated_by` = the staff id) in one `authDb('admin').transaction`
   that also calls `context.audit.record(tx)`, as `overrides.ts` does; `'design.platformGet'` goes
   into `READ_ONLY_PROCEDURES` (`packages/server-admin/src/audit.ts`). The platform has no
   `commitChange` and no outbox: write the `- TDSNS09:` line saying that the staff audit row in the
   same transaction is the audit of this write.
4. **`GET /api/design/default` on the admin host** (`packages/server-admin/src/app.ts`, beside
   `/api/health`, no session, `cache-control: no-cache`): answers `{ design }` with the platform
   default (read with `authDb('admin')`, a non-registry value answered as `'default'`), so the staff
   sign-in page can show it. It returns a pack key only and passes the same settings refusal as
   `/api/health`.
5. Every test that sets or asserts the platform default runs inside `withPlatformDesignPack`
   (`packages/server/src/testing.ts`, TDSNS07).

Rule 14 of `autobuild/RULES.md` does not come into play (staff permissions and audit: platform-specific).

## Read

- `packages/api-contract-admin/src/roles.ts`, `meta.ts`; `packages/server-admin/src/procedures/overrides.ts`
  lines 160 to 235; `packages/server-admin/src/audit.ts` lines 1 to 55; `packages/server-admin/src/app.ts`
  lines 175 to 240 (`/api/health` at about line 229)
- `docs/HOWTO.md` "Add a staff permission"; `packages/server-admin/test/coverage.test.ts` lines 100 to
  116; `packages/server-admin/test/gate/gate.test.ts` lines 118 to 185;
  `packages/api-contract-admin/test/contract.test.ts` lines 20 to 45
- `packages/server/src/design.ts`, `withPlatformDesignPack` (TDSNS07); `packages/server-admin/test/staff-roles/matrix.test.ts`
  lines 1 to 60 (how a staff test signs in as owner, support or a custom role)

## Owns

- `packages/api-contract-admin/src/roles.ts`, `contract.ts`; `packages/server-admin/src/procedures/design.ts`,
  `procedures/index.ts`, `src/audit.ts`, `src/app.ts` (the one route)
- `packages/i18n/locales/en.json`, `ar-XB.json`
- Tests: `packages/server-admin/test/design/platform.test.ts` (new); the exact edits of
  `packages/server-admin/test/coverage.test.ts`, `packages/server-admin/test/gate/gate.test.ts` and
  `packages/api-contract-admin/test/contract.test.ts` named above
- `docs/DECISIONS.md`: `- TDSNS09:` lines at the end

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: frozen contract files, the
  browser suite, the owner's documents; the staff permission matrix (it covers the new procedures by
  walking the contract), the isolation procedure walk and the definer-function security tests.

## Interfaces

- Consumes: the platform table, `withPlatformDesignPack` (TDSNS07); `isDesignPackKey`,
  `designPackList` (TDSNS01).
- Provides: `design.platformGet`, `design.platformSet`, `design.manage`, the admin host's
  `/api/design/default`, used by TDSNS12 and reviewed by TDSNS10.

## Done when

- `pnpm verify` exits 0.
- `platform.test.ts` proves: `owner` sets the default and one `platform.staff_audit` row names
  `design.platformSet`; `support` and a custom role without `design.manage` get `FORBIDDEN` and
  change nothing; a tenant user's session (the client app's cookie) gets no answer from the staff API;
  an unknown key is refused; `platformGet` answers every role that holds `tenants.read`;
  `/api/design/default` answers the stored default without a session.
- The first check of this step passes (this test, the staff coverage, matrix and gate tests, the
  staff contract tests).

## Out of scope

- The tenant side (TDSNS08); the apps (TDSNS12); any screen (picker rows: TDSNS13).
