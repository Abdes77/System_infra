No changes needed. No source file, test or document of the step was changed; the one line the brief asks of the reviewer was added to `autobuild/FABLE_OWED.md`. The builder's full run stays valid, so none was made again.

## Open point, not fixed here

**Medium: `erp_admin` can rewrite a ledger row through `tenant_fn.restore_stage_put` and `tenant_fn.restore_swap` (migration 3810).** The builder reported it under `Contract:`. I confirmed it in a rolled-back transaction on `erp_test`: as `erp_admin`, a row of `tenant.ads_funds` with `media_minor` 100 came back with 999.

- So the review item "no way to change a ledger row as an app role" holds for `erp_client` and for the grants of both roles, but not for everything `erp_admin` may execute.
- `erp_client` may not execute either function. The four tables are `keep` in `TENANT_TABLES`; the builder says the restore engine passes no `keep` table, and I did not read the engine again.
- The gap is older than this step. The functions refuse only the tables named in the frozen clause 2.5 of `docs/contracts/tenancy.md`. The brief freezes `docs/contracts/**` for this step, so I left it.
- For the orchestrator: a migration that adds the four `ads_*` tables to the refusals of both functions, with clause 2.5, its record line in `docs/DECISIONS.md` and the `NEVER` list of `packages/db/test/restore/functions.test.ts`. Best before the ledger holds real money.

## What was checked

Read: the brief, the diff without `autobuild/state.json`, Q41.501, Q41.502 and Q41.525 of the spec, contract sections 0 to 13 and 16, migrations 0110, 1205, 3791 and 3810.

- **Isolation.** Every primary key, unique key and index of the four tables starts with `tenant_id`. In the catalog of `erp_test` all four have row-level security enabled and forced, with the `tenant_isolation` policy of `tenant_fn.protect`.
- **Insert only.** `erp_client` and `erp_admin` hold select and insert on `ads_funds` and nothing else; the test also covers truncate, upsert and column rights. `purge_tenant` empties it for one tenant only. I listed the definer functions of schemas `tenant`, `tenant_fn` and `feed`: `erp_client` may execute only `feed.expire`.
- **`ads_fee_of`.** It follows the definer recipe: qualified types, `pg_temp` last, `public` revoked, granted by name. It takes no tenant id and writes nothing. `erp_client` holds no right on `platform.ads_fees`.
- **Staff permissions.** `support` gets `advertising.read` only, `owner` both, in `STAFF_ROLES` and in the rows. Migration 4106 only adds names, keeps an edited row's other names, leaves custom roles alone and changes nothing the second time.
- **Columns and checks** against contract sections 4, 6, 7, 8, 11 and 12: every state, purpose, cause, `via` and error code the later steps write is accepted. A second `first` or `renewal` after a void fits the unique keys and the partial indexes.
- **Feature key.** `advertising.funds` is in `FEATURES`, off, and left out of both helper plans.
- **Tests.** They assert SQLSTATEs and stored rows, not mocks. The changed counts (`keep` 38 to 42 and 36 to 40, role versions 3 to 4) follow from the new tables and from migration 4106 and are still exact.
- **Third-party code.** Nothing in the diff is marked as copied and no dependency was added, so `THIRD_PARTY.md` needs no row.

## Commands run

- `pnpm db:migrate` twice, `--target test`, `--target split`, `pnpm check:migrations`, `node tools/checks/frozen.mjs`: exit 0; 0 files applied, 141 migration files, 52 frozen files match.
- The gate's `verify-proof.mjs tests TADYS01 ...`: 16 files, 1,136 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/verify-proof.mjs check TADYS01 packages/db/test/ads-funds-tables.test.ts`: ok, before and after the line in `FABLE_OWED.md`.
- `docs/DECISIONS.md` has 27 lines starting `- TADYS01` in the track's section.

Frozen contract files changed by the step: none.
