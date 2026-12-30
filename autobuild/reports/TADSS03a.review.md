# Review of TADSS03a: Tables: settings, accounts, limits, months

No changes needed.

No code or test was changed, so the builder's full run still counts (`verified TADSS03a`: ok). The only edit is the
"Fable owed" line at the end of `autobuild/FABLE_OWED.md`, as the brief asks. No frozen contract file changed. Nothing was
copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## What was checked

- **Columns, keys and lists** of the migrations against the brief, Q41.1111 to Q41.1113 and design section 7: nothing missing.
- **By hand in `psql`** (`erp_test`, as `erp_client`, one transaction, rolled back), with values other than the test's:
  - 45 of the 46 checks refused their wrong value by name. The 46th, `ads_accounts_origin_check`, was not reached: on my managed row
    `ads_accounts_connection_check` answered first. The builder's test reaches it by name.
  - Both unique indexes refused a second row; for `ads_accounts_external_idx` that was an update that reopens a closed account.
- **Tenant isolation.** Row security is on and forced with the policy of `protect`. By hand, tenant B saw 0 rows of tenant A,
  changed 0 rows of `ads_limits`, and could not insert a row of A there, also not with `on conflict do update`.
- **Privileges** in the catalog: `erp_client` and `erp_admin` hold SELECT, INSERT and UPDATE only. DELETE and TRUNCATE were refused by
  hand as `erp_client`; `erp_dispatch` does not reach the schema.
- **Restore kind.** `keep` for all four is right: a rewind would raise a limit again or forget money spent.
- **Drizzle against SQL.** `base-tables.test.ts` compares only the names of the checks, so I compared the texts by script: all 46
  are the same. The two partial indexes were compared by eye: the same.
- **The builder's deviations** are acceptable. For the revoked DELETE I searched the briefs of TADSS11 to 14, 18 to 20, 22, 23 and
  25: none deletes such a row.

## Commands run

- `pnpm db:migrate` and `pnpm db:migrate --target test`, twice each: `0 file(s) applied` every time.
- `tads-checks.mjs tests` with the three paths of the brief: 175 passed.
- `pnpm test packages/db`: 108 files, 3056 tests passed.
- `pnpm kpi:k1 --gate`: 0 leaks, 2526 cases, tenant tables covered 100 of 100.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (typecheck answered from its cache).
- `tads-checks.mjs` `free`, `scope`, `attacks --step TADSS03a`, `owed`, `verified`: ok.
- Not run: the full `pnpm verify` (contract section 1), and the split run the builder reports.

## Known limits, left as they are

- **For TADSS11a and TADSS11b.** The database accepts an `active` account without `external_id`, and two such connected rows do not
  collide. The brief names no check for it, so the code that writes accounts must refuse it.
- **For TADSS12a.** "A stored rate never changes" and "`first_active_at` is set once" (TADSS16) are rules of the code; both roles can
  update these columns.
- The test has no case for an empty `parent_external_id`, an empty `identity_id`, a `terms_version` of 61 characters or a `stop_cause`
  of 61 characters. All four were refused by hand; each constraint has another case in the test.
