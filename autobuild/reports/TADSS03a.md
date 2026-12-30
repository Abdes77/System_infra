STATUS: DONE

TADSS03a: the four tenant tables `ads_settings`, `ads_accounts` (migration 4110), `ads_limits` and `ads_months` (migration 4111). No code reads or writes them yet.

Verify: exit 0 in 1076 s (1558 test files, 59511 tests)

A first full run was cut off by a restart of the container after about 13 minutes, without a result and without a failing test in its log. The database came back clean and the whole run was made again from the start on the same code; the line above is that second run.

## Done when

- `pnpm db:migrate` and `pnpm db:migrate --target test`, each run twice: the second time `migrate: ok, 0 file(s) applied` for both.
- `packages/db/test/ads-accounts-tables.test.ts`, 84 tests:
  - each check refuses its wrong value, and the test compares the **name** of the constraint, not only the error code; one case reads the checks from the catalog and fails for one without a case;
  - every listed value and every value at its limit is accepted; the defaults;
  - both unique indexes, 11 pairs of rows, each also with a second tenant that is never in the way;
  - for `erp_client` and `erp_admin`: tenant B sees 0 and changes 0 rows, cannot insert a row of tenant A, and a row cannot be moved to another tenant; without a tenant nothing is seen; row security is on and forced;
  - both roles hold exactly SELECT, INSERT, UPDATE; a delete is refused.
- The Drizzle definitions equal the catalog: `packages/db/test/tenant/base-tables.test.ts` passes. It compares columns, primary key and the names of the checks, not their text and not the indexes.
- `pnpm test packages/db`: exit 0, 108 files, 3056 tests.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2526 cases, 0 failed; tenant tables covered 100 of 100; ...)`.
- `node autobuild/steps/tads-checks.mjs tests packages/db/test/ads-accounts-tables.test.ts packages/db/test/tenant-tables.test.ts packages/db/test/tenant`: 175 passed, `tads-checks tests: ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/tads-checks.mjs free`, `scope`, `attacks --step TADSS03a`: ok each (no attack case names this step).
- `node autobuild/steps/tads-checks.mjs save TADSS03a`: the Verify line above, `tads-checks save: ok`.
- Extra: with `ERP_TEST_ENV=split` (two tenant databases) the new test and `tenant-tables.test.ts`: 93 passed.

Rule 14: no search made; these are tenant tables, platform code. Reused `tenant_fn.protect`, the restore manifest, the row factories and the helpers of `packages/db/test/contract/support.ts`.

Deviations: three, each with a line in docs/DECISIONS.md.
- DELETE is revoked from `erp_client` and `erp_admin` on all four tables, which the brief does not ask for. A closed account still counts in the money spent and a stored rate never changes. I searched the TADSS briefs and found none that deletes such a row. `tenant_fn.purge_tenant` still removes a deleted tenant's rows (tested by `base-tables.test.ts`). A later step or track that must delete a row needs a grant of its own.
- `currency` is `text` with the check `^[A-Z]{3}$`, as in the other tenant tables, not `char(3)` as design section 7 writes it.
- Left open by the brief and chosen here: `currency`, `time_zone`, `status`, `origin` and `platform` of an account and `set_at` of a limit are required without a default; `external_id` may be null; `usable` starts false; `payable` null means the platform does not say; `domains` must be a JSON list, `bindings` and `rates` JSON objects; `terms_version` 1 to 60 characters; external ids 1 to 200.

Provides: `adsSettings`, `adsAccounts`, `adsLimits`, `adsMonths` in `packages/db/src/schema/tenant.ts` (Drizzle tables; money as `number`, times as `Date`, days as text).
- Unique indexes: `ads_accounts_managed_idx` (one managed account per platform that is not closed) and `ads_accounts_external_idx` (one row per platform and external id that is not closed). A refused row names its constraint in `constraint_name` of the error.
- Row factories of the same table names in `packages/db/test/tenant-rows.ts`. The one of `ads_accounts` is a connected account; for a managed one set `origin: 'managed'` and `connection_id: null`.
- All four are `keep` in `TENANT_TABLES`; the counts in `tenant-tables.test.ts` went from 38 to 42 (and 36 to 40).

For the reviewer:
- No check asks for an `external_id` on an `active` account, since the brief names none. Two connected rows without one do not collide in `ads_accounts_external_idx`; the code that writes accounts (TADSS11a, TADSS11b) must always set it.
- `split_minor` is held to the budget's row by `ads_limits_split_budget_only`.
- `autobuild/kpi.json` changed through `pnpm kpi:k1 --gate`. `autobuild/state.json` was already changed when I started; I did not edit it.

Size: about 420 lines of code (199 SQL, 208 Drizzle, 6 manifest) + about 600 of tests.

Skipped: none. No live check and no screen in this step.
