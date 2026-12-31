# Review: T14E merge of main 25c73fd5 (T06C) (commit d6caf44fd) and commit 8403a839b

Independent review (docs/REQUIREMENTS.md section 12) of merge d6caf44fd on
`claude/final-build-c-t14e`: main 25c73fd50 (track T06C, tenant limits) into track T14E (legal
entities, currencies, exchange rates) at 5086d71a3, plus commit 8403a839b (`autobuild/kpi.json`,
K1 measured again). I did not see the merging work; I read only the diffs named in the brief, the
files they touch and `tools/checks/frozen.mjs`.

I recomputed the raw merge with `git merge-tree --write-tree 5086d71a3 25c73fd50`: five files
conflicted (`docs/ARCHITECTURE.md`, `docs/RUNBOOK.md`, `packages/db/test/tenant-tables.test.ts`,
`packages/server/test/billing-stage/matrix.test.ts`, `tools/contract-frozen.json`). The committed
tree differs from the raw merge tree only in those five files and in `docs/DECISIONS.md` (the two
lines of finding 8); every auto-merged file (among them `docs/contracts/tenancy.md`,
`packages/db/test/client-role.extras.json`, `packages/db/src/tenant-tables.ts`,
`packages/server/test/isolation/world.ts`, `packages/server/test/isolation-inputs/types.ts`,
`packages/server/src/middleware/rpc.ts`) is git's merge, untouched.

**Verdict: APPROVE.** Both tracks' work is kept, the counts are the true totals, tenant isolation,
the limits and the permissions hold, and the frozen-contract record is right by precedent. No
change needed; two notes (findings 11 and 12) need no action.

## Findings

1. **`packages/db/test/tenant-tables.test.ts:104-105`: the restore count 53 is the true total.**
   Counting `restore: 'restore'` in `packages/db/src/tenant-tables.ts` at each commit: merge base
   94e5a6a55 48 (the test there says 48, line 98), T14E 5086d71a3 51 (+ `legal_entities`,
   `currencies`, `exchange_rates`, lines 92-94 of the merged file), main 25c73fd50 50 (+ `imports`,
   `import_chunks`, lines 150-151), merge 53 = 48 + 2 + 3. The `keep` counts (lines 101 and 107)
   are unchanged from both sides. No case or assertion removed.

2. **`packages/server/test/billing-stage/matrix.test.ts:139-148`: the read list holds both
   tracks' readers.** Main's `records.importStatus` and `limits.status` and T14E's five
   `money.context`, `money.entities.list`, `money.currencies.list`, `money.rates.list`,
   `money.rates.table`; every name of either parent is still there (the reflow only moved words
   between lines). The test that the list names every `read` procedure passes.

3. **Migrations: every new tenant table's key starts with `tenant_id` and is protected.**
   `packages/db/migrations/tenant/1410_money_legal_entities.sql:24,38` (`primary key (tenant_id,
   id)`, `tenant_fn.protect`, `revoke delete` line 39), `1411_money_currencies.sql` (key
   `(tenant_id, code)`, protect), `1412_money_exchange_rates.sql` (key `(tenant_id, rate_type, base,
   quote, day)`, protect), `0621_imports.sql:21,24,32,34` (`imports` and `import_chunks`). No
   number clash (platform 0620, tenant 0621, tenant 1410-1412, online 1415).

4. **`packages/db/test/client-role.extras.json:3,53-54,141-143`: correct for both tracks.** Main's
   `EXECUTE on platform_api.usage_now` and the four verbs on `tenant.imports` /
   `tenant.import_chunks`; T14E's `SELECT, INSERT, UPDATE` (no `DELETE`) on `tenant.legal_entities`
   and the four verbs on `tenant.currencies` / `tenant.exchange_rates`. `packages/db/test/contract/
   client-role.test.ts` and `rls-catalog.test.ts` pass. `packages/db/test/tenant-rows.ts` has row
   factories for all five tables.

5. **Isolation world and types cover both tracks.** `packages/server/test/isolation-inputs/
   types.ts:165` (`importId`) and `:193-200` (`entityId`, `entityVersion`, `manualRateDay`);
   `packages/server/test/isolation/world.ts:1128-1145,1234-1252,1581` build the import with its
   chunk and the default entity with its manual rate. `isolation/part-14.test.ts` and
   `isolation/limits.test.ts` pass. Commit 8403a839b's K1 line (`autobuild/kpi.json:6`: tables
   96 of 96, procedures 220 of 220, jobs 49 of 49) is consistent: 94 + 2 tables, 216 + 4
   procedures (`records.importStart`, `importStatus`, `importCancel`, `limits.status`), 46 + 3 jobs
   (`records.import`, `records.import.sweep`, `limits.measure`).

6. **`packages/server/src/middleware/rpc.ts`: T14E's money procedures pass through T06C's limits,
   sign-in first.** The file is main's byte for byte (`git diff d6caf44fd^1 d6caf44fd` is empty for
   it). `money` is in the contract (`packages/api-contract/src/contract/index.ts:24`) and the
   router (`packages/server/src/procedures/index.ts:23`), so each call goes: tenant state read →
   `setTenantWorkLimit` → session looked up and a switched-off session answered 401 (lines
   ~219-225) → front door → `rate.tenant` charge → session refusal → `rate.user` charge → status,
   stage, feature, access, grant → quota. The handlers reach data only through the request's
   `ctx.db` or `getTenantDb(tenantId)` (`packages/server/src/money/rates.ts:257`, with the
   tenant-id check of T14ES12), so their transactions take the database cap's place.
   `signin-before-limits.test.ts` and `main-paths.test.ts` pass on the merged tree.

7. **`packages/server/src/provision.ts:193-195`: the default entity goes through `getTenantDb`.**
   `ensureDefaultEntity(db, …)` uses the provisioning run's `getTenantDb` handle, so it runs in
   `inTenantTransaction` under the per-tenant cap (role `client`; a new tenant has the default
   cap, `TENANT_WORK_DEFAULT` 4, in observe). Provisioning is not an `/api/rpc` request of a
   tenant host, so no request bucket applies, as before T14E. `provision-entity.test.ts` passes.

8. **Feature keys, grants and quota sites unchanged.** `packages/config/src/features.ts:290-299`:
   `money.entities` and `money.currencies` as T14E had them, off unless granted; the merge changes
   no feature or grant of either side. `packages/api-contract/src/quota.ts` is main's; money
   procedures grow no records, storage or AI quota, so none belongs in `QUOTA_SITES`.
   `records.create` (`packages/api-contract/src/contract/records.ts:84`) and `records.importStart`
   (`:163`) keep `quota: 'records.count'`. `tools/checks/quota-sites.mjs` is main's file unchanged.

9. **`docs/contracts/tenancy.md`: both tracks' clauses kept.** Merged by git without a conflict.
   Against main (sha 6fb99a5e…) the only change is T14E's §1.4 exception for
   `tenant.legal_entities` (line 39); against T14E (23bf21ae…) the only changes are main's
   `usage_now` row in §3 (line 89) and the `db.concurrent` sentence of §4.1 (line 111). Hashes
   verified with `git show <commit>:docs/contracts/tenancy.md | sha256sum`: ^1 23bf21ae…, ^2
   6fb99a5e…, merge 3c7d1a6a…, the last equal to `tools/contract-frozen.json`.

10. **`docs/DECISIONS.md:5376` and `:5415`: the record lines are right.**
    - Line 5415 is the new merge line `3c7d1a6a… | merge of: 23bf21ae…, 6fb99a5e…`; merge
      d6caf44fd holds the file at exactly those two hashes in its parents.
    - Line 5376 was `merge of: d848d93f…, f60de132…` (T14E's merge of main, commit 19e21c090).
      Main's T06C merge line (line 4977, 6fb99a5e…) also names f60de132… as a parent, and
      `recordLineErrors` in `tools/checks/frozen.mjs` refuses a hash that is a parent of two merge
      lines. Turning the T14E line into a change record (clause §1.4, a reason, review this file)
      is exactly the repair of the precedents: T10B (line 2868), T11A (lines 4217, 4308, 4320),
      T19A (line 4319) and T20A (line 4434, same wording). I checked the content it records:
      `git diff 1daf4b8a6:docs/contracts/tenancy.md 19e21c090:docs/contracts/tenancy.md`
      (f60de132… → 23bf21ae…) is the one §1.4 line of T14ES01 (d848d93f…, reviewed in
      `autobuild/reports/T14ES01.review.md`), nothing else. I approve that file and the merged file
      3c7d1a6a….
    - `tools/checks/frozen.mjs` is unchanged (last changed by P00S02, cc1a69bbd); the explanatory
      line 5414 names the reason and says the check is unchanged.

11. **Note, `docs/DECISIONS.md:302-303`: older text, now outdated, kept as history.** The T14E
    merge of 20 December says "the four T14E readers" and "51 restore tables"; both were true
    then, and line 5414 gives the current five readers and 53. No action.

12. **Note, `docs/ARCHITECTURE.md` and `docs/RUNBOOK.md`: both sections kept whole.** Main's
    "Tenant limits (track T06C)" section first, then T14E's "Legal entities, currencies and rates
    (track T14E)" (and the runbook's two sections in the same order); no line of either parent
    lost. `autobuild/FABLE_OWED.md` keeps both tracks' rows (git's merge).

## Runs (on the merged tree, stray vitest processes killed first)

- `node tools/checks/frozen.mjs`: `frozen ok: 52 frozen files match the manifest`, exit 0.
- `node tools/checks/quota-sites.mjs`: `quota-sites ok: 4 quota sites carry their meta.quota (0
  listed procedures not in the contract yet)`, exit 0.
- `pnpm vitest run packages/db/test/tenant-tables.test.ts packages/server/test/billing-stage
  packages/api-contract`: 15 files, 244 tests passed.
- Extra: `packages/db/test/contract/client-role.test.ts`, `packages/db/test/tenant/
  money-tables.test.ts`, `packages/server/test/money/provision-entity.test.ts`,
  `packages/server/test/limits/signin-before-limits.test.ts`, `packages/server/test/limits/
  main-paths.test.ts`: 5 files, 75 tests passed; `packages/server/test/isolation/part-14.test.ts`,
  `packages/server/test/isolation/limits.test.ts`, `packages/db/test/contract/rls-catalog.test.ts`:
  3 files, 40 tests passed.
- `node tools/checks/frozen.mjs --reviewed` with this report in place: `frozen ok: 52 frozen
  files match the manifest and are reviewed`, exit 0.
