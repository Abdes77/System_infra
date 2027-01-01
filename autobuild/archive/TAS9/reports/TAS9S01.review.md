No changes needed.

## What was checked

- **Tenant isolation**, read in the migration and in the catalog of `erp_test`: `tenant_id` is first in the primary key and in both indexes; row security is enabled and forced with the standard `tenant_isolation` policy (using and with check). `erp_client` and `erp_admin` hold only the default select, insert, update and delete; the migration adds no grant, function or foreign key.
- **Columns and checks** against the brief's table: every type, null rule, default and limit matches. Null passes only where the brief allows it; the `code` check cannot become null, because `state` is `not null`. The Drizzle definition matches the migration.
- **Size limit of `lines`** against the limits planned in TAS9S03 (200,000 characters, 50,000 lines): by estimate the compact form stays under 2,000,000 bytes, also with escaped characters.
- **Restore kind `keep`** fits `docs/HOWTO.md` ("Add a tenant table"): a table with personal data that an erasure removes must be `keep` or have a replay hook.
- **Feature key** `assistant.files`: last in `FEATURES`, left out of both test plans, in no seeded plan. That it works only with `files.attachments` stands in its description only; nothing uses the key yet, so TAS9S04 must enforce it.
- **Exact lists**: 39 `keep`, 37 without the feed tables, in numbers and titles. No assertion was loosened and no frozen file changed.
- **Tests**: each bad value is matched to the name of the check that refuses it; values at the limit are accepted; the two-tenant, other tenant's id, no foreign key and index cases assert real database results.
- **Duplicates (rule 15)**: no second implementation of something that exists. No file was copied, so `THIRD_PARTY.md` needs no row.

## Commands run

- The three test files of "Done when": 3 files, 48 tests passed.
- The three contract test files: 3 files, 32 tests passed.
- `pnpm check:migrations`: `migrations ok: 147 migration files`. The test runs also migrated `erp_test` again: 0 files applied.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok` each.

Not run by the reviewer: the full `pnpm verify` (the brief says not to), whose log ends in `VERIFY-END exit 0 in 1824 s`; `pnpm kpi:k1 --gate`, `pnpm db:migrate` on `erp_dev` and K4, taken from the builder's report and the KPI files.
