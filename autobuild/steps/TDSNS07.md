# TDSNS07 · Design selection storage: feature key `design.packs`, migrations 0060, `platform_api.design_default()`, and `designOf(tenant)`

## Outcome

The platform keeps one default design pack chosen by staff, a tenant may keep its own choice, and
the server can tell which pack a tenant's host shows (QDSN.3). No procedure yet (TDSNS08).

1. **Feature key** `design.packs` in `FEATURES` (`packages/config/src/features.ts`), description
   "A workspace chooses its own design pack instead of the platform default; off unless granted". It
   starts off: no plan gets it, and `packages/server/src/testing.ts` leaves it out of the test plan
   like `builder.theme` (add it to the list and to the comment above it).
2. **Platform migration** `packages/db/migrations/platform/0060_design_settings.sql` (part 0 block
   `0000`–`0099`; `0001`–`0007`, `0090`, `0095` are taken and the other running part-0 track, TNAV,
   adds none; `0060` is far from the next free numbers other repair tracks would pick):
   - `platform.design_settings`: one row at most (`id boolean primary key default true check (id)`),
     `pack text not null` with a check `pack ~ '^[a-z][a-z0-9-]{1,39}$'`, `updated_at timestamptz not
     null default now()`, `updated_by uuid` (the staff id, null for the seed). No row means `default`.
   - `platform_api.design_default() returns pg_catalog.text`: the stored pack or `'default'`. Written
     by the rules of `docs/HOWTO.md` "How to add a definer function" (security definer,
     `set search_path = pg_catalog, platform, pg_temp`, every type schema-qualified, revoke from
     public, grant execute to `erp_client, erp_admin`). It takes no argument and returns only a pack
     key, so it can reveal nothing of a tenant.
   - The client role holds nothing on the table (`docs/contracts/tenancy.md` §1.5); state every
     grant and revoke in the file itself: on a fresh database this file runs before `0090`, `0095` and
     the `01xx` files, on an existing one after them, and both orders must give the same catalog.
3. **Tenant migration** `packages/db/migrations/tenant/0060_design_settings.sql`, shaped like
   `1300_device_settings.sql`: `tenant.design_settings (tenant_id uuid not null primary key, pack text
   null` with the same pattern check, `updated_at`, `updated_by uuid)`, `select
   tenant_fn.protect('tenant.design_settings')`; `erp_client` keeps `select, insert, update` (no
   delete: a reset stores `null`); `erp_admin` only `select`.
4. **Wiring:** the Drizzle tables in `packages/db/src/schema/platform.ts` and `tenant.ts`; the typed
   wrapper `design_default(): Promise<string>` in `packages/db/src/platform-api.ts` and its line in
   `packages/db/src/contract.ts`; the privilege lines in `packages/db/test/client-role.extras.json`
   (`EXECUTE on platform_api.design_default`, `SELECT, INSERT, UPDATE on tenant.design_settings`);
   the table in `packages/db/test/tenant/base-tables.test.ts` and a row factory in
   `packages/db/test/tenant-rows.ts`; the function's call in `functions` of
   `packages/server/test/isolation-inputs/platform-api.ts` (K1 fails without it).
5. **`packages/server/src/design.ts`:** `platformDesignPack(): Promise<string>` (the function's answer
   when `isDesignPackKey`, else `'default'`); `tenantDesignPack(tenantId): Promise<string | null>`
   (the stored choice, read through `getTenantDb(tenantId)`, `null` when none or unknown);
   `designOf(tenant: TenantInfo): Promise<string>`: the tenant's choice when the tenant has the
   feature `design.packs` (its features as the request path reads them, `tenant_runtime` through
   `packages/server/src/middleware/tenant-state.ts`) and a valid choice is stored; otherwise the
   platform default. No SQL joins the two schemas. Export it from `@erp/server` for TDSNS08.

Rule 14 of `autobuild/RULES.md` does not come into play (platform storage, platform-specific).

## Read

- `docs/HOWTO.md` "Add a feature key", "Add a migration", "How to add a definer function"
- `packages/db/migrations/tenant/1300_device_settings.sql`; `packages/db/migrations/platform/0910_email_domains.sql`
  lines 55 to 75 and 240 to 250 (a definer function and its grants)
- `packages/server/src/device/mode.ts` (reading a tenant setting); `packages/server/src/branding.ts`
- `packages/server/src/testing.ts` lines 55 to 85; `packages/db/test/tenant-rows.ts` (the
  `device_settings` line); `packages/server/test/isolation-inputs/platform-api.ts` lines 1 to 20

## Owns

- The two migration files; `packages/db/src/schema/**`, `packages/db/src/platform-api.ts`,
  `packages/db/src/contract.ts`; `packages/db/test/client-role.extras.json`,
  `packages/db/test/tenant/base-tables.test.ts`, `packages/db/test/tenant-rows.ts`
- `packages/config/src/features.ts`, `packages/server/src/testing.ts`, `packages/server/src/design.ts`,
  `packages/server/src/index.ts` (the export); `packages/server/test/isolation-inputs/platform-api.ts`
- `packages/server/test/design/resolve.test.ts` (new); `docs/DECISIONS.md`: `- TDSNS07:` lines

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: frozen contract files (the
  frozen `client-role.allow.json` and `platform-api.test.ts` stay as they are: the new privileges go
  in the extras file), the browser suite, the owner's documents. Any migration already applied.

## Interfaces

- Consumes: `isDesignPackKey`, `DEFAULT_DESIGN_PACK_KEY` (`@erp/config/design`, TDSNS01).
- Provides: the tables, `platformApi().design_default()`, `platformDesignPack`, `tenantDesignPack`,
  `designOf`: used by TDSNS08 (procedures and the branding route) and reviewed by TDSNS09.

## Done when

- `pnpm verify` exits 0.
- The first check of this step passes: `pnpm db:migrate`, then the definer and tenant-table tests of
  `packages/db/test/security` and `packages/db/test/tenant`, the frozen `client-role` and
  `platform-api` tests unchanged, and `packages/server/test/design`.
- `resolve.test.ts` proves: no rows → `default`; a platform row → that pack for every tenant; a
  tenant row without the feature → ignored; with the feature (an override, as other tests grant
  features) → the tenant's pack; an unknown key in either row → the fallback; tenant A's row never
  changes tenant B's answer.
- `node tools/checks/migrations.mjs` exits 0.

## Out of scope

- Procedures, the staff permission, the branding route (TDSNS08); any screen.
