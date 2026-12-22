# TDSN merge of main (after TOAU), commit 9a3d1455: independent review

No changes needed. No MUST or SHOULD findings.

## What was checked

Compared the merge with both parents (`git diff 9a3d1455^1 9a3d1455` and `git diff 9a3d1455^2
9a3d1455`) for every file both sides changed since the merge base `6f44455e` (22 files, the
list in the prompt plus `packages/db/src/platform-api.ts` and the shared documents).

- `packages/config/src/features.ts` and `packages/api-contract/test/contract.test.ts`: against
  TDSN the merge adds only `connectors.oauth` (end of the list, after `settings.module`); against
  main only `design.packs` (after `email.domains`). The test's key list and title equal the
  source order. Both keys keep their "off unless granted" description.
- `packages/db/src/tenant-tables.ts`: counted myself, 74 entries: 43 restore, 26 keep, 2 counter,
  2 transient, 1 guard; no duplicate key. `integration_oauth` (TOAU) and `design_settings` (TDSN)
  are both `keep`. `packages/db/test/tenant-tables.test.ts` goes from 25 to 26 keep against each
  parent (each parent counted its own new table in 25), asserts both tables by name, and keeps
  every other assertion unchanged: the exact union.
- Tenant migrations: `tenant/3740_integration_oauth.sql` and `tenant/0060_design_settings.sql`
  both start the primary key with `tenant_id` and call `tenant_fn.protect`. Their row factories
  are both in `packages/db/test/tenant-rows.ts`; their grants are both in
  `packages/db/test/client-role.extras.json` (with `EXECUTE` on `oauth_state_put/peek/take` and
  `design_default`).
- Platform side: `packages/db/src/schema/platform.ts` holds both `oauth_states` and
  `design_settings`; `packages/db/src/contract.ts` and `packages/db/src/platform-api.ts` hold
  `design_default`, the three `oauth_state_*` methods, `OAuthState` and the error code
  `OAUTH_STATE_LIMIT`. Both platform migrations revoke from public, grant EXECUTE to
  erp_client/erp_admin only by name, and use `security definer` with `pg_temp` last.
- Isolation coverage: `packages/server/test/isolation-inputs/platform-api.ts` has TOAU's three
  swapping entries and TDSN's `design_default: { args: [] }`; TDSN's no-argument case in
  `packages/server/test/isolation/platform-api.test.ts` excludes only entries with zero
  arguments from the swapless check, so TOAU's entries are still forced to swap an id.
  `packages/server/test/isolation/client-functions.test.ts` has all four functions in CF-8 and
  keeps both sides' extra assertions. `docs/THREAT_MODEL.md` CF-8 row names both sides'
  functions, and TOAU's four OAuth rows are kept.
- `packages/server/test/billing-stage/matrix.test.ts`: the reads list has both
  `connections.oauth.status` and `design.settingsGet`; nothing removed.
- Shared documents (`docs/DECISIONS.md`, `ARCHITECTURE.md`, `BUILD_REPORT.md`, `KPI_LOG.md`,
  `HOWTO.md`, `autobuild/FABLE_OWED.md`, `autobuild/UI_DEFERRED.md`): no line of either parent
  lost; the single line of `docs/HOWTO.md` that differs from TDSN is TOAU's own rewording
  ("OAuth is not supported" replaced by the OAuth connector pointer).
- No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) changed against
  either parent.
- Nothing changes tenant isolation, sign-in or permissions beyond the union of both sides.

## Commands run

- `pnpm test packages/db/test/tenant-tables.test.ts packages/api-contract/test
  packages/db/test/client-role packages/server/test/isolation/platform-api.test.ts
  packages/server/test/isolation/client-functions.test.ts
  packages/server/test/billing-stage/matrix.test.ts`: 9 files, 473 tests passed.
- `pnpm test packages/db/test/oauth-tables.test.ts packages/server/test/isolation/oauth.test.ts`:
  47 passed; `pnpm test packages/db/test/security/design-settings.test.ts
  packages/db/test/tenant/base-tables.test.ts packages/server/test/design
  packages/server-admin/test/design packages/server/test/procedures/connections-oauth.test.ts
  packages/server-admin/test/export-delete`: 10 files, 82 passed.
- `pnpm kpi:k1 --gate`: 0 leaks, 1713 cases, tenant tables 74 of 74, tenant procedures 153 of
  153, tenant jobs 36 of 36 (matches `autobuild/kpi.json` of the merge).
- `turbo run typecheck` for @erp/db, @erp/server, @erp/api-contract, @erp/config: 13 of 13 pass.

## Note (not a finding)

The merge adds no `docs/DECISIONS.md` line of its own; none was needed, as every conflict was
two additions in one place kept on both sides.
