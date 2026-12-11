# TDSNS08 · Design selection API: tenant `design.settingsGet/settingsSet` behind `design.packs`, staff `design.platformGet/platformSet` with `design.manage`, the pack on the branding route

## Outcome

Staff choose the platform default and a workspace with the feature chooses its own pack, through API
procedures that name feature keys and check permissions; every change leaves its audit row (QDSN.3,
QDSN.6). No screen: the pickers go to `autobuild/UI_DEFERRED.md` (TDSNS13).

1. **Tenant contract** `packages/api-contract/src/contract/design.ts`, registered in
   `contract/index.ts`, shaped like `contract/device.ts`:
   `const manage = { feature: 'design.packs', scope: 'tenant', grant: 'customize' } as const;`
   - `design.settingsGet`: `procedure({ ...manage, effect: 'read' })`, output `{ pack: string | null,
     effective: string, platform: string, packs: { key: string; nameKey: string }[] }` (`pack` the
     tenant's stored choice, `platform` the platform default, `effective` what the host shows).
   - `design.settingsSet`: `procedure({ ...manage, effect: 'change' })`, input `{ pack: string |
     null }` (`null` = follow the platform default), the same output.
2. **Tenant handlers** `packages/server/src/procedures/design.ts`, registered in `procedures/index.ts`:
   an unknown key answers `VALIDATION` with the issue `{ path: 'pack', code: 'unknown_pack' }`
   (`isDesignPackKey`); the write is one `commitChange` on `getTenantDb` exactly like
   `device.settingsSet` (insert first, then lock and update; never delete): action
   `design.settings_set`, object `{ kind: 'design_settings', id: <tenant id> }`, audit `{ before,
   after }`, one outbox event `design.settings_changed` with `{ pack }`. Without the feature the
   request path answers `NOT_FOUND`; without `customize`, `FORBIDDEN`; in the read-only stage the set
   is refused by its `effect`. Isolation inputs in `packages/server/test/isolation-inputs/design.ts`
   (no id to swap, like `device.ts`), registered where the others are.
3. **Staff permission** `design.manage` in `STAFF_PERMISSIONS`
   (`packages/api-contract-admin/src/roles.ts`; `owner` holds it at once; `support` does not, so no
   migration), its label and description under `admin.permissions["design.manage"]` in
   `packages/i18n/locales/en.json`, then `pnpm i18n:test-language` (`docs/HOWTO.md` "Add a staff
   permission").
4. **Staff contract** in `packages/api-contract-admin/src/contract.ts`, group `design` in
   `adminContract`: `platformGet: adminProcedure('tenants.read')` (every staff role that can open the
   admin app may read it), output `{ pack: string, packs: { key: string; nameKey: string }[] }`;
   `platformSet: adminProcedure('design.manage')`, input `{ pack: string }`, the same output.
   **Handlers** `packages/server-admin/src/procedures/design.ts`, registered in `procedures/index.ts`:
   `platformSet` refuses an unknown key (`VALIDATION`, `unknown_pack`) and upserts
   `platform.design_settings` in one `authDb('admin').transaction` that also calls
   `context.audit.record(tx)` (the staff side's audit row, as `overrides.ts` does; the platform has no
   `commitChange` and no outbox); `'design.platformGet'` goes into `READ_ONLY_PROCEDURES`
   (`packages/server-admin/src/audit.ts`).
5. **The pack reaches the browser before sign-in:** `GET /api/branding/colors`
   (`apps/client/server/index.ts`) answers `{ colors, design: await designOf(tenant) }`; the shape of
   `colors` is unchanged. Extend `packages/server/test/isolation/theme-public.test.ts` with a case:
   tenants A and B with different packs; A's host answers A's pack, never B's (keep every existing
   assertion as it is, adding `design` where a whole body is compared).

Rule 14 of `autobuild/RULES.md` does not come into play (permissions, procedures, audit: platform-specific).

## Read

- `packages/api-contract/src/contract/device.ts`; `packages/server/src/procedures/device.ts` lines 130
  to 175; `packages/server/test/device/settings.test.ts` (how a test grants a feature, signs in, reads
  `tenant.audit_log` and `tenant.outbox`); `packages/server/test/isolation-inputs/device.ts`
- `packages/api-contract-admin/src/roles.ts`, `meta.ts`; `packages/server-admin/src/procedures/overrides.ts`
  lines 150 to 230; `packages/server-admin/src/audit.ts` lines 1 to 50
- `docs/HOWTO.md` "Set `effect` on a new procedure", "Add a staff permission"
- `packages/server/src/design.ts` (TDSNS07); `apps/client/server/index.ts` lines 1 to 30

## Owns

- `packages/api-contract/src/contract/design.ts`, `contract/index.ts`; `packages/server/src/procedures/design.ts`,
  `procedures/index.ts`; `packages/api-contract-admin/src/roles.ts`, `contract.ts`;
  `packages/server-admin/src/procedures/design.ts`, `procedures/index.ts`, `src/audit.ts`;
  `apps/client/server/index.ts`; `packages/i18n/locales/en.json`, `ar-XB.json`
- Tests: `packages/server/test/design/settings.test.ts`, `packages/server-admin/test/design/platform.test.ts`,
  `packages/server/test/isolation-inputs/design.ts`, `packages/server/test/isolation/theme-public.test.ts` (the added case)
- `docs/DECISIONS.md`: `- TDSNS08:` lines at the end

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: frozen contract files, the
  browser suite, the owner's documents; the staff matrix and coverage tests and the billing-stage
  matrix (they cover the new procedures by walking the contracts; make the code satisfy them).

## Interfaces

- Consumes: `designOf`, `platformDesignPack`, `tenantDesignPack`, the tables (TDSNS07);
  `isDesignPackKey`, `designPackList` (TDSNS01).
- Provides: the four procedures and the `design` member of `/api/branding/colors`, used by TDSNS11
  (the apps) and reviewed by TDSNS09.

## Done when

- `pnpm verify` exits 0.
- `settings.test.ts` proves: without `design.packs` both procedures answer `NOT_FOUND`; with it but
  without `customize`, `FORBIDDEN`; an unknown key, `VALIDATION` `unknown_pack` and nothing written;
  a set writes the row, one audit row `design.settings_set` and one outbox event in one transaction;
  `null` resets to the platform default; `effective` follows the platform default when the tenant has
  no choice.
- `platform.test.ts` proves: `owner` sets the default and one `platform.staff_audit` row names
  `design.platformSet`; `support` and a custom role without `design.manage` get `FORBIDDEN` and
  change nothing; a tenant session (cookie of the client app) gets no answer from the staff API;
  an unknown key is refused.
- The first check of this step passes (these tests, the staff coverage and matrix tests, the
  billing-stage matrix, `theme-public`); `pnpm kpi:k1 --gate` passes (the new table and procedures
  covered).

## Out of scope

- The apps reading the pack (TDSNS11); any screen (picker rows: TDSNS13).
