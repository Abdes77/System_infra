# TRST1S01 review (independent, Opus at high)

## Problems found

1. **Minor, test gap (fixed).** The brief requires the table check to use `relkind in ('r','p')`
   and `not relispartition`. No table in today's test or split databases is a partition or a
   partitioned table, because `records` is not split yet. So nothing proved that a partition
   name, or a view in schema `tenant`, is refused, or that a partitioned parent is accepted.
   - Change: added the case `refuses a partition and a view of schema tenant, and takes the
     partitioned table itself` to `packages/db/test/restore/functions.test.ts`.
   - It runs in a rolled-back migrator transaction and builds a hash-partitioned scratch table,
     one partition and a view. It checks that `restore_stage_put` and `restore_swap` answer
     `invalid_table` for the partition and the view, and accept the parent.
   - Without the `not relispartition` clause, the partition would be accepted and the case
     would fail.
   - Result: passes on `test` and `split` (25 tests per target).

No code change was needed.

## Checked, no change needed

- **Design 5 reviewer list.**
  - *No statement can touch another tenant.*
    - Every delete in `restore_swap` is `where t.tenant_id = $1`, with `app.tenant_id` set to the call's tenant, and the forced `tenant_isolation` policy applies to the owner too. `erp_migrator` is `nobypassrls` (`tools/db/setup.mjs`).
    - Every staged row is checked twice before anything is deleted: in `restore_stage_put` (JSON `tenant_id`) and in `restore_swap` (`jsonb_populate_recordset` with `r.tenant_id is distinct from $1`). The insert's `with check` policy is a third guard.
    - The merge `on conflict` uses the primary key, which starts with `tenant_id`, so it can only meet a row of the same tenant.
    - Stage pages are read and deleted only by `(tenant_id, run_id)`.
  - *The never-rewound tables cannot be emptied.* The literal list (`audit_log`, `outbox`, `jobs_done`, `staff_access`, `restore_stage`) and the `audit_` and `outbox_` prefixes are written into all three bodies. They are checked for every name in `p_replace` and in the keys of `p_merge_max` before any write.
  - *Names cannot be used for injection.*
    - A name must equal a catalog `relname` compared as text, and it is quoted with `%I`, or with `"…"` and doubled quotes.
    - Merged columns must be live, non-generated `attname`s and are quoted with `%I`.
  - *Nothing can empty the tenant twice.* `stage_missing` is checked for every named table before the first delete, so a second call after the commit, whose pages are gone, deletes nothing (tested).
  - *The tenant is set and put back.* All three functions restore `v_prior` as `purge_tenant` does (tested with a tenant set and with none). On error, the transaction or subtransaction abort reverts the setting.
- **Other function details.**
  - Every function is `security definer`, owner `erp_migrator`, with `search_path = pg_catalog, pg_temp`.
  - `revoke ... from public`; `EXECUTE` for `erp_admin` only.
  - The stage table is protected and neither app role holds any privilege on it.
  - The definer-rules test passes. The `null::tenant."%s"` spelling builds the same SQL as `%I` would.
  - The FK retry passes: variable updates happen only after a table's whole block succeeds, so partial counts are never recorded.
- **3800.** Matches design 3.1 exactly. The test asserts `erp_admin` holds exactly `DELETE,INSERT,SELECT,UPDATE`, and nothing for the other roles.
  - Deleting run rows on `deleteTenant` is planned for TRST1S08, not this step.
- **`restore.ts`.**
  - UUIDs are checked before any query.
  - The rows go in as `$6::text::jsonb` and are never parsed in JavaScript.
  - `tenantAdminPool` is internal to `tenant-db.ts`; the package `exports` map exposes neither it nor a database id or URL.
  - The `write-path/exports.test.ts` allow-list additions are narrow and commented.
- **Export.** `restore_stage` is skipped beside `DERIVED_TABLES`. The export test asserts it has rows live and is absent from the archive and the manifest. `tools/rehearse/restore.mjs` compares only manifest keys, so it is unaffected.
- **Frozen contract.**
  - The wording of §1.4, §1.7 and §2.5 matches design section 6.
  - The record line at the end of `docs/DECISIONS.md` carries the clause, the reason and `review: autobuild/reports/TRST1S01.review.md`.
  - No frozen test changed.
- **Tests are honest.** No assertion was weakened. The isolation `tables.test.ts` has the four `tenant table restore_stage: ...` cases, and the definer attack case calls all three functions.
- **Licences.** Nothing was copied (`THIRD_PARTY.md` needs no row).

## Changed frozen files (full paths)

- `/home/user/System_infra/docs/contracts/tenancy.md` (§1.4, §1.7, §2.5)
- `/home/user/System_infra/tools/contract-frozen.json` is the manifest that `pnpm contract:record` rewrote; it is not itself a frozen file.

## Commands run

- `node tools/db/ensure.mjs`, `pnpm db:migrate` (default target, test, split): exit 0.
- `pnpm check:migrations`: `migrations ok: 70 migration files`.
- `pnpm test packages/db/test/restore packages/db/test/security packages/db/test/tenant packages/server-admin/test/export-delete`: 14 files, 144 tests passed, before my added case.
- `pnpm test packages/db/test/restore` and `pnpm test:split packages/db/test/restore`: 25 passed each.
- `pnpm test packages/server/test/isolation/definer-temp-types.test.ts packages/server/test/isolation/tables.test.ts`: 166 passed.
- `pnpm test:contract packages/db/test/contract`: 1501 passed.
- `node tools/checks/frozen.mjs`: `frozen ok: 52 frozen files match the manifest`.
- `pnpm verify` (after the fix): `verify: ok`, 660 files and 25271 tests passed, exit 0.
