# TADAS03a: review

No changes needed.

Reviewed on Fable at high effort by an agent that did not see the work, so no line is owed in `autobuild/FABLE_OWED.md`. No frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**` are not in the diff). Nothing was copied, so `THIRD_PARTY.md` needs no row.

## What was checked

- **Every constraint, by hand.** In `psql` on `erp_test`, as `erp_client` with a tenant set, in one transaction that was rolled back: each check of `tenant.ads_briefs` (16) and of `tenant.ads_planner_state` (11) refused its wrong value under its own name, and the values at the limits were taken. Beyond the builder's table I tried: a JSON `null` in `work`, `brief`, `values`, `media` and `claims` (refused), a code with a letter outside a to z and with a capital, a code, a hash and a month that end in a line break (all refused), 21 and 51 list entries, and one byte over each size limit.
- **One open run.** A second open run is refused by `ads_briefs_open_idx`, on insert and on update; ended runs beside it are not.
- **Tenant isolation.** Both tables: row security enabled and forced, the policy `tenant_isolation` with the same condition for reading and writing as `tenant.integration_oauth`, the primary key begins with `tenant_id`, and the grants equal those of the other tenant tables. As tenant B and without a tenant: 0 rows read, 0 changed, 0 deleted, and a row of A cannot be inserted or reached by changing `tenant_id` (42501).
- **The platform table.** Its rights in the catalog of `erp_dev` and `erp_test` are `erp_migrator` (owner) and `erp_admin` with select, insert, update, delete: the same as `platform.design_settings` and `platform.schedule_hook_routes`. Nothing for `public`, `erp_client` or `erp_dispatch`, and no truncate for `erp_admin`. No right too many.
- **The definer function** against docs/HOWTO.md, "How to add a definer function": `security definer`, `search_path = pg_catalog, platform, pg_temp` with `pg_temp` last, both return types by catalog name, the table schema-qualified, no type and no backslash in the body, execute revoked from `public` and granted by name to `erp_client` and `erp_admin`. It answers only `enabled` and `platform_order`. `erp_client` cannot create a temporary table, so it cannot put one in front; `erp_dispatch` cannot call it. `definer-rules.test.ts`, `definer-functions.test.ts` and `with-temp-objects.test.ts` pass (71 tests).
- **`keep` for both tables: right.** `ads_briefs` records AI requests made and plans launched outside. `ads_planner_state` holds `claims`, `pending`, `refreshed` and `month_done`: rewinding them could make a second monthly run or forget a text that still runs. Both hold copies of facts' words, and docs/HOWTO.md asks `keep` (or a replay hook) for such a table, so a restore never brings erased words back. The cost is that `values` and `media`, which staff set, are not rewound either; the spec settles that (Q41.1401).
- **Other lists.** `platform.ads_planner` names no tenant, so `RESTORE_OUTSIDE` (`packages/server-admin/src/restore/outside.ts`) and the tenant delete need no entry. No other list names the older tables of this kind.
- **The tests are honest.** Each check has its row, the refusal is compared by constraint name, and a case compares the list with the catalog, so a check without a row fails. Because `erp_client` may not use schema `platform`, a refused statement proves little; the test also reads the table and column rights from the catalog. The typed method is tested against a scratch database, with and without the row. The counts in `tenant-tables.test.ts` went up by exactly the two tables.
- **Documents.** The two lines of `docs/DECISIONS.md` stand at the end under the track's heading; `docs/THREAT_MODEL.md` has one row `CF-8 (TADAS03a)` and what it says is true; the finding `TADA-F1` is recorded as the contract file asks.

## Commands run (all exit 0)

- `node autobuild/steps/tada-checks.mjs tests` with the five files of the gate: 5 files, 629 tests passed.
- `pnpm db:migrate` twice and `pnpm db:migrate --target test`: `0 file(s) applied` each time.
- `node autobuild/steps/tada-checks.mjs` `free`, `covered TADAS03a packages/db/test`, `scope`, `report TADAS03a 'Rule 14:' 'Provides:' 'Size:'`, `verified TADAS03a`.
- `pnpm kpi:k1 --gate`: 0 leaks, 2520 cases, tenant tables covered 98 of 98.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- The full `pnpm verify` was not run again (contract file, section 1); no code changed after the builder's full run, so it still holds.

## For TADAS10a (no change asked here)

- The size checks measure `jsonb::text`, which puts a space after every colon and comma. A value that `JSON.stringify` makes just under 262,144 bytes (32,768 for `values` and `refreshed`) can still be refused. Code that cuts to fit should leave room or measure the same form.
- `media` and `pending` are limited by count only (20 and 50), as the brief settles; the code must limit the size of each entry.
