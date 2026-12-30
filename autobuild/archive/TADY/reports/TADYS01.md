STATUS: DONE

TADYS01: tables, fee table, permissions, feature key.

Verify: exit 0 in 1157 s

## Done when

1. **Migrations run twice on every target; `check:migrations` passes.**
   `node tools/db/ensure.mjs && pnpm db:migrate && pnpm db:migrate && pnpm db:migrate --target test && pnpm db:migrate --target split && pnpm check:migrations`: exit 0. The first runs applied 4105 and 4106, the repeats say `migrate: ok, 0 file(s) applied`; `migrations ok: 141 migration files`.
2. **`packages/db/test/ads-funds-tables.test.ts` passes** with the describes `ads funds tables: checks`, `ads funds tables: unique keys`, `ads funds tables: insert only`, `ads fees`: 46 tests, on the `test` target and with `ERP_TEST_ENV=split`. It covers bad values refused for every check; the same `source_key` and a second open `first` refused in one tenant and allowed in another; a second `renewal` of a month refused unless the older is `void`; update, delete, truncate and upsert on `ads_funds` refused (42501) to `erp_client` and `erp_admin` while `purge_tenant` empties it; `ads_fee_of` null, 0 and 1550; `erp_client` refused on `platform.ads_fees`.
3. **The suites named in the gate pass.** `node autobuild/steps/verify-proof.mjs tests TADYS01 '<the four describes>' <the gate's paths>`: `Test Files 16 passed (16)`, `Tests 1136 passed (1136)`, exit 0. This includes `packages/api-contract/test/contract.test.ts` and `tools/seed/platform.test.ts`.
4. **Frozen files.** `node tools/checks/frozen.mjs`: `frozen ok: 52 frozen files match the manifest`; `git status` shows nothing under `docs/contracts` or `packages/*/test/contract`.
5. **docs/DECISIONS.md** has the last section `## Final build, track TADY` with 27 lines starting `- TADYS01` (22 for contract section 0, 5 for choices of the step).
6. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each.
7. **Full run**: `exit 0 in 1157 s`, 1,383 test files passed, 50,511 tests passed, 46 skipped, 0 failed. It was the second full run. The first (1,159 s) failed on one test, caused by this step: `packages/db/test/tenant/base-tables.test.ts` compares the Drizzle types with the catalog, and Drizzle's `char` prints `char(3)` where PostgreSQL prints `character(3)`. Fixed in `packages/db/src/schema/tenant.ts` with a small custom type; the test was not touched.
   `node autobuild/steps/verify-proof.mjs check TADYS01 packages/db/test/ads-funds-tables.test.ts`: ok.

## Contract:

- **`erp_admin` can still rewrite the ledger through the tenant restore functions.** `tenant_fn.restore_stage_put` and `tenant_fn.restore_swap` (migration 3810) run as the owner, may be executed by `erp_admin` only, and refuse the tables named in `docs/contracts/tenancy.md` 2.5 (`audit_log`, `audit_*`, `outbox`, `outbox_*`, `jobs_done`, `staff_access`, `restore_stage`) but no other `keep` table. I confirmed it in a rolled-back transaction as `erp_admin`: a row of `ads_funds` came back with another `media_minor`. `erp_client` is refused. The restore engine passes only tables that `TENANT_TABLES` marks for restore, and the four tables are `keep`, so no product code does this.
  The gap is not special to this track: other `keep` tables are open in the same way.
  Correction: a migration that adds `ads_funds` (better: all four `ads_*` tables) to the refusals of both functions, with the same names in the frozen clause 2.5 and in `NEVER` of `packages/db/test/restore/functions.test.ts`. It changes a frozen clause and another track's functions, so I left it for the orchestrator to decide. Until then "insert only" is true of the grants, not of everything `erp_admin` can execute.
- Nothing else met in the code contradicts the contract.

## Deviations:

- `platform.ads_fees.plan_key` references `platform.plans`, as every plan key of schema `platform` does. For TADYS04 and TADYS13a: a fee for a plan that does not exist is refused with 23503.
- Checks beyond those the brief names: no negative amounts in `ads_charges`, `ads_funding` and `ads_refunds`, `tries` at least 0, months 01 to 12 in `through_month` and `next_from`. Length limits are in docs/DECISIONS.md.
- `ads_charges.error_code` is checked against the five codes of contract section 6; a new code needs a migration.
- `4106_ads_fees.sql` can run twice as a whole, not only its two updates, so the test runs the file itself.
- `packages/db/test/platform/staff-roles.test.ts`: besides the new cases for 4106, the existing case "brings the rows migration 1200 inserted to the lists of the code" now also runs 4106; its counts and versions follow (3 to 4). It still demands exact equality.

## Rule 14:

Nothing generic or standard is implemented here, so no search was made; contract section 1 has the track's list. Reused: `tenant_fn.protect`, the insert-only form of `0110_launch_staff_access.sql`, the definer recipe of docs/HOWTO.md, the form of `1205_fleet_staff_permissions.sql`, and the helpers of the existing table tests. No dependency added, no file copied.

## Skipped:

None; the step has no live check. No screen was left out.
