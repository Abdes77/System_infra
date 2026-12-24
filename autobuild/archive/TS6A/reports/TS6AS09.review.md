# TS6AS09 review

No changes needed.

## What was checked

- **No `_B` variable, sealed credentials for all three roles.** `sealed-path.test.ts` filters every
  `*TENANT_DATABASE_URL_B` name out of the environment it gives the code under test. Case 1
  asserts that `loadDbEnv(role, env).tenantUrls` is `{ main }` for client, admin and migrator.
  Process-environment fallbacks cannot hide a leak: the process environment is not target `multi`,
  and every path asserts `current_database() = erp_multi_b`.
  - client and admin: covered by `tenantDbFor().read` and `commitChange` (case 3).
  - migrator: covered by `runOnline`'s `forEachTenant` (case 4).
  - All three: covered by the synchronous `tenantPool`, which checks `session_user = erp_<role>` (case 7).
  - The fixture alone uses the full environment, to seal the `_B` URLs, create and remove the
    tenant, and count rows as owner. This is recorded in DECISIONS.
- **Repair 1 (registry.ts: the opened-credential cache is keyed by a SHA-256 digest of
  `DATABASE_SECRET_KEYS`).**
  - The fix is correct. `openedKey` is used consistently by `credentialOf`, `forgetCredential` and
    `cachedDatabaseUrl`. `ringDigest` reads `env ?? process.env`, the same source as
    `loadSecretKeys` in `credentialOf`.
  - Pools in tenant-db.ts are keyed by URL but are reached only after `databaseUrl` or
    `cachedDatabaseUrl`, so a warm pool does not bypass the ring check.
  - Only the digest is held, never logged.
  - The tests are honest. I temporarily removed the digest from the key, and both the new
    registry.test.ts case and sealed-path case 8 failed. I restored the file byte for byte, and
    `git diff` showed no change.
- **Repair 2 (`purgeTenantData(tenantId, env?)`).**
  - This is the smallest change: the default is unchanged, and `env` is passed to
    `databaseIdOf`, `openTenantPool` and `tenantStatement` in their existing argument order.
  - The staff API caller is unaffected.
  - It is tested by cases 6 and 8.
- **No earlier test weakened.** The only edit to an existing test file is one added case in
  registry.test.ts. No frozen contract file changed (`packages/*/test/contract/**` and
  `docs/contracts/**` are not in the diff). There is no migration.
- **The fixture touches only its own tenant and schema.** `forEachTenant` builds lazy
  `tenantDbFor` handles and the step acts only on its own id. Bookkeeping goes to `meta_t_<tag>`,
  and the test asserts that `meta.online_steps` holds nothing for the step id.
  `purgeTenantData` runs only on this file's tenant.
  - No other test file writes credentials on `multi` or uses it without the `_B` URLs (searched).
    So parallel files cannot hit `b`'s sealed rows under another ring.
- **`multi` is left as found.** After the run, `erp_multi_platform` has:
  - 0 rows of `database_credentials` for `b`;
  - 0 `online:meta_t_%` job cursors;
  - no `meta_t_%` schema;
  - 0 tenants on `b`.
- **No credential in the repository.** The ring comes from `randomBytes`, and
  `ts6a-checks nosecret` passes.
- **Duplicates.** None found. No implementation is duplicated: the test's `rowsOf`, `rejection`
  and `thrown` are test-local helpers, and no shared helper for them exists.
- **Licences.** Nothing was copied, so no `THIRD_PARTY.md` row is needed.
- **Plan changes.** The builder's "Plan changes needed" section is present and its notes (cache
  key, `purgeTenantData` `env`) are accurate.

## Commands run

- `pnpm test packages/db/test/registry packages/db/test/hosting tools/db/databases.test.ts`
  (the narrowest run): 14 files and 172 tests passed.
- `pnpm verify`: `verify: ok in 712.3 s`, exit 0 (914 files and 32693 tests passed).
- `pnpm test:split packages/db/test packages/server/test/isolation`:
  - First run: 2 tests timed out at 5 s under load, in `security/F-10-statement-timeout.test.ts`
    and `tenant/for-each-tenant.test.ts`. Neither file is touched by this step, and neither runs
    on `multi`.
  - Second run: exit 0, 116 files and 4141 tests passed.
  - This is the same load flake the builder reported for attempt 1.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (1504 cases, 0 failed; ...)`.
- `node autobuild/steps/ts6a-checks.mjs testtime`: ok, 6.6 s of 90 s in total.
- `node autobuild/steps/ts6a-checks.mjs nosecret`: ok.
