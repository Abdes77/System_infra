No changes needed.

**Is the hole closed?** Yes, but for the exception the brief leaves open on purpose. `erp_admin` can no longer write
`storage_state` through the restore functions, nor any of the other tables it may not write itself, except the ten a
restore must replace. Those ten (histories, indexes, archived rows) stay writable through the functions by design.

## What was checked

- **3811 against 3810, both big functions by `diff`.** New are only the rule, the comparison, leaving `compare` and
  `leave` tables out of the delete and insert lists, and the earlier `app.tenant_id`. Signature, owner, search path and
  grants are the same; the rule is executable by its owner alone.
- **Can a caller make the comparison pass and still change the row?** No. A compared table is in neither the delete nor
  the insert list, so there is no write path once the comparison passes. Tried as `erp_admin` on `erp_test`, rolled
  back: a page that names only `tenant_id` and hides another `value` passes and the row stays `split`; naming the table
  in both arguments is `invalid_argument`.
- **Does a run that worked before now end with `invalid_table`?** No. The engine stages only the kinds `restore`,
  `guard` and `counter`; the rule refuses none of them (read from the catalog, and held by the manifest case). The
  comparison takes the same columns as the guard of the check phase, so it refuses only a layout row changed after it.
- **Other ways to a refused table.** The foreign keys of schema `tenant` that cascade go only from `portal_users` to
  `portal_sessions` and `portal_codes`, both writable by `erp_admin`. No table has a rewrite rule, and no row policy of
  schema `tenant` is narrower for `erp_admin`.
- **`definer-temp-types.test.ts`** (outside "Owns", named under "Deviations"): the change is right and not a weakening.
  Only 55P03 is tried again, the same in the baseline and both shadow forms; shadows are counted over all tries, and a
  lock that stays is compared as before. I read the cause in the report and did not reproduce it.
- **`swap.test.ts`** has the hash of the plan; nothing else in that folder differs from `ce54a0724`. No frozen contract
  file changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## The hole left open on purpose

I agree with leaving it to TS10BS09a. Confirmed on `erp_test`: for a `split` tenant `restore_swap` takes `record_index`.
`records_legacy_guard` (0250, 0255), on `records` and `record_index`, is the only trigger in schema `tenant`, and the
only place there where `current_user` narrows a right; I found no other such table.

One correction for TS10BS09a: "nobody reads them there" is not true for every tenant. For one without a `storage_state`
row, on a database whose default is `split`, `revertTenantRecords` (`packages/db/src/records-split.ts`) keeps old
records that the new table lacks, so a planted row would show after an emergency revert. For a tenant with a state row
the revert removes them. It is a narrow case and gives little: `erp_admin` may write `records_v2` directly.

## Commands run

- The gate's test paths with `ts10b-tests.mjs` (`ERP_CONTRACT=1`), without its list of titles: 1729 passed, exit 0.
- `pnpm db:migrate --target split`, which applied 3811 to `erp_test_tenant` and `erp_test_tenant_b` (they were still
  without it), then `pnpm test:split` on the restore tests of `packages/db`, `tenant-restore`, `client-functions`,
  `definer-temp-types` and `tenant-tables`: 81 passed.
- With `RECORDS_TEST_LAYOUT=legacy`: `packages/db/test/restore`, `tenant-restore`, `swap.test.ts`: 60 passed.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`; `pnpm check:migrations`; `pnpm db:migrate`, also with
  `--target test`: exit 0.
- Not run: the full `pnpm verify`. The brief gives reviewers the three `--only` commands instead, and nothing changed.
