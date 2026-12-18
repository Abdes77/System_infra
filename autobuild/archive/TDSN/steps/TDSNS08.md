# TDSNS08 · Design selection, tenant side: `design.settingsGet/settingsSet` behind `design.packs`, the pack on the branding route and on the app host

## Outcome

A workspace with the feature chooses its own pack through API procedures that name the feature key
and check the grant, every change through `commitChange` (QDSN.3, QDSN.6); the client app learns the
pack a host shows before anyone signs in, on a workspace host and on the app host. No screen: the
picker goes to `autobuild/UI_DEFERRED.md` (TDSNS13).

1. **Contract** `packages/api-contract/src/contract/design.ts`, registered in `contract/index.ts`,
   shaped like `contract/device.ts`:
   `const manage = { feature: 'design.packs', scope: 'tenant', grant: 'customize' } as const;`
   - `design.settingsGet`: `procedure({ ...manage, effect: 'read' })`, output `{ pack: string | null,
     effective: string, platform: string, packs: { key: string; nameKey: string }[] }` (`pack` the
     tenant's stored choice, `platform` the platform default, `effective` what the host shows).
   - `design.settingsSet`: `procedure({ ...manage, effect: 'change' })`, input `{ pack: string |
     null }` (`null` = follow the platform default), the same output.
2. **Handlers** `packages/server/src/procedures/design.ts`, registered in `procedures/index.ts`: an
   unknown key answers `VALIDATION` with the issue `{ path: 'pack', code: 'unknown_pack' }`
   (`isDesignPackKey`) and writes nothing; the write is one `commitChange` on `getTenantDb` exactly
   like `device.settingsSet` (insert first, then lock and update; never delete): action
   `design.settings_set`, object `{ kind: 'design_settings', id: <tenant id> }`, audit `{ before,
   after }`, one outbox event `design.settings_changed` with `{ pack }`. Without the feature the
   request path answers `NOT_FOUND`; without `customize`, `FORBIDDEN`; in the read-only stage the set
   is refused by its `effect`.
3. **The two exact edits to shared tests** (each with a `- TDSNS08:` line): add `design.settingsGet`
   to the `reads` list of `packages/server/test/billing-stage/matrix.test.ts` ("classifies the
   procedures the design names"; since the merge of main a multi-line template string ending with
   `inbox.leads.list inbox.leads.timeline`); nothing else in that file changes. Isolation inputs in
   `packages/server/test/isolation-inputs/design.ts` (no id to swap, like `device.ts`); the suite
   loads every file of that folder (`packages/server/test/isolation/registry.ts`), so the file needs
   no registration.
4. **The pack reaches the browser before sign-in** (`apps/client/server/index.ts`):
   - `GET /api/branding/colors` on a workspace host answers `{ colors, design: await designOf(tenant) }`;
     `colors` unchanged; a host without a tenant still answers 404 as today.
   - `GET /api/design/default` (a new route module beside it, any host, no session, `cache-control:
     no-cache`) answers `{ design: await platformDesignPack() }`: the app host (`app.<domain>`, where
     the client app shows no tenant's branding) uses it. It returns a pack key only.
   - Extend `packages/server/test/isolation/theme-public.test.ts`: tenants A and B with different
     packs (B's through the feature and a row); A's host answers A's pack, never B's; the app host's
     `/api/design/default` answers the platform default (inside `withPlatformDesignPack`). Keep every
     existing assertion as it is, adding `design` where a whole body is compared.
5. Every test that sets or asserts the platform default runs inside `withPlatformDesignPack`
   (TDSNS07).

Rule 14 of `autobuild/RULES.md` does not come into play (permissions, procedures, audit: platform-specific).

## Read

- `packages/api-contract/src/contract/device.ts`; `packages/server/src/procedures/device.ts` lines 130
  to 175; `packages/server/test/device/settings.test.ts` (how a test grants a feature, signs in, reads
  `tenant.audit_log` and `tenant.outbox`); `packages/server/test/isolation-inputs/device.ts`
- `docs/HOWTO.md` "Set `effect` on a new procedure"; `packages/server/test/billing-stage/matrix.test.ts`
  lines 126 to 148
- `packages/server/src/design.ts`, `withPlatformDesignPack` in `packages/server/src/testing.ts` (TDSNS07);
  `apps/client/server/index.ts` lines 1 to 30

## Owns

- `packages/api-contract/src/contract/design.ts`, `contract/index.ts`;
  `packages/server/src/procedures/design.ts`, `procedures/index.ts`; `apps/client/server/index.ts`
- Tests: `packages/server/test/design/settings.test.ts` (new), `packages/server/test/isolation-inputs/design.ts`,
  `packages/server/test/isolation/theme-public.test.ts` (the added cases), the one line of
  `packages/server/test/billing-stage/matrix.test.ts`
- `docs/DECISIONS.md`: `- TDSNS08:` lines at the end

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: frozen contract files, the
  browser suite, the owner's documents; the isolation procedure walk and the definer-function
  security tests (they cover the new procedures and the function by themselves).

## Interfaces

- Consumes: `designOf`, `platformDesignPack`, `tenantDesignPack`, `withPlatformDesignPack`, the tables
  (TDSNS07); `isDesignPackKey`, `designPackList` (TDSNS01).
- Provides: the two procedures, the `design` member of `/api/branding/colors` and
  `/api/design/default`, used by TDSNS12 and reviewed by TDSNS10.

## Done when

- `pnpm verify` exits 0.
- `settings.test.ts` proves: without `design.packs` both procedures answer `NOT_FOUND`; with it but
  without `customize`, `FORBIDDEN`; an unknown key, `VALIDATION` `unknown_pack` and nothing written;
  a set writes the row, one audit row `design.settings_set` and one outbox event in one transaction;
  `null` resets to the platform default; `effective` follows the platform default when the tenant has
  no choice; in the read-only stage the set is refused and writes nothing.
- The first check of this step passes (these tests, the billing-stage matrix, `theme-public`);
  `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass (the new table and procedures covered).

## Out of scope

- The staff side (TDSNS09); the apps reading the pack (TDSNS12); any screen (picker rows: TDSNS13).
