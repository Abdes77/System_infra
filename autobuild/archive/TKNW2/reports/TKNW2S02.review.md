No changes needed.

Independent review (tenant isolation) of ad309cf98..420ce3559. The builder's report was read only after the
findings below were formed.

## What was checked

- **Tenant table (3710):** `tenant_id` is first in the primary key, no foreign key, `tenant_fn.protect` is called. Read
  from the catalog of `erp_test`: the `tenant_isolation` policy covers all verbs with both `using` and `with check`.
  Columns, nine sections, limits and defaults match the brief.
- **Platform table (3711):** columns, checks, both partial unique indexes and the runner's index match the brief. In
  the catalog, only `erp_migrator` and `erp_admin` hold privileges on it; `erp_client` holds none.
- **Definer function:** `search_path = pg_catalog, platform, pg_temp`; every type is schema-qualified; the table is
  schema-qualified; EXECUTE is held by name by `erp_client` and `erp_admin`, not by `public`. It answers `version` and
  `document` of the published row of the exact segment, nothing else.
- **Wiring:** the Drizzle descriptions agree with the SQL (names, checks, indexes); `restore` is the right kind; row
  factory, two client-role lines, isolation arguments, `SURFACE` line and the `CF-8 (TKNW2S02)` row are in place.
- **Tests:** each refused row breaks only the check it names (by reading, not by removing constraints); limits are also
  tested at the accepted value. The count 53 to 54 in `tenant-tables.test.ts` follows the new table and loosens nothing.
- **Duplicates (rule 15), scope, frozen files, copied code:** no table or function on main does this already; no code
  of a later step; no frozen contract file changed; no copied file, so no `THIRD_PARTY.md` row is due.

## Notes, no change made

- Minor: a JSON `null` in `document` passes the document check, and `sources` has no size check. Both are as the brief
  lists the checks; the writers (TKNW2S05b, TKNW2S06) must validate them. The builder's report says the same.
- Minor: K1 plants no published playbook, so its swap case for the function answers nothing for either tenant. That
  another segment's row is not returned is proven by `knowledge-playbook-tables.test.ts`.

## Commands run

- `pnpm db:migrate` twice and `--target test` twice: 0 files applied each time (already applied before this review).
  `pnpm check:migrations`: 148 files, ok. `node tools/checks/findings.mjs --schema`: exit 0.
- `pnpm test` of the step's test, `tenant-tables.test.ts`, `packages/db/test/security`, `client-functions.test.ts`,
  `isolation/platform-api.test.ts` and `restore/outside.test.ts`: 11 files, 703 tests passed.
- `pnpm test:contract` of the four named files: 4 files, 1043 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Not run: the full `pnpm verify` (no code changed; the builder's report gives exit 0 in 1435 s), K1 and K4 (left to the
  gate, as the brief says).
