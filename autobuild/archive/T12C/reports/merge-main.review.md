# Review: merge of main into T12C (4537f3e9)

Independent review (docs/REQUIREMENTS.md section 12) of the merge commit 4537f3e9 (parents
4184067d = T12C, a0e19813 = main with TK3, T07C, T02B). Scope: what the merge changed beyond
either parent (`git diff 4184067d 4537f3e9 -- packages/` against `git diff a0e19813 4537f3e9 --
packages/`, and `git show --cc 4537f3e9`). Focus: `packages/records/src/store/condition.ts`
(`compileBranch`, `branchTable`), `get.ts`, `index-entries.ts`, and the tests moved to main's
split tables.

## Answers

1. **Does every link-rule branch still bind the tenant and the target type and apply the target's
   read rule, on both layouts?** Yes. `compileBranch` still emits
   `select r.id from <table> r where r.tenant_id = $n and r.type_id = $m and r.deleted_at is null
   and <target read condition>`, and the `multiReference` form still binds `l.tenant_id` and
   `l.field_id` on `tenant.record_links` (not split by main). The only change is where the table
   is named: `branchTable(target)` calls `tableOf` when the closure runs. `tableOf` reads the
   running transaction's layout (`currentTenantStorage`), so the table is `tenant.records_v2`
   (split), `tenant.records` (legacy and copying) or `tenant."<table>"` (typed), and the target's
   `read.when` is compiled again inside the same closure (`compileCondition`), so its `fieldSql`
   sees the same layout (`data_long` for long text in split). The typed-table check moved from
   `tableOf` at compile time to the `TABLE` pattern, which is the same as `IDENT` in get.ts, so a
   bad typed table still makes the branch false (as before the merge).
   Evidence: new `packages/records/test/via/via-layouts.test.ts` pins, for a `legacy` and a
   `split` tenant in one run (set with `setRecordStorage`) and both type storages: the branch
   names the written-out table of that layout (not derived through `tableOf`), the tenant id and
   the target type id are parameters, reads (`list`, `get`, `totals`) admit only contacts of
   readable accounts, and a contact whose reference points at another tenant's readable account
   is not admitted. The existing T12C suites (`via/*`, `org-unit-field/*`,
   `server/test/isolation/access-scopes.test.ts`) pass on both layouts: default run (split) in
   `pnpm verify`, and `RECORDS_TEST_LAYOUT=legacy` run below.

2. **Can the placeholder table name reach a query that runs? Does it fail closed?** No running
   statement gets it, and if one did it would fail with an error. Every caller that runs a read
   condition builds it inside the tenant transaction that runs it: `get`/`getMany`
   (`selectRows(build)`), `list` and `totals` (`listParts`/`totalsParts` called again inside
   `db.read`), `labels`, `history`, `lockRow` and `holdsOn` (inside the write transaction). The
   texts built outside a transaction are discarded: the `withinBound` parameter probe in
   `compileRule`, and the refusal passes of `list` and `totals`. No code outside
   `packages/records/src/store/` calls `compileRule`, `readAccessOrNull`, `writeAccessOrNull` or
   `.conditions(` (grep over `packages/*/src`). The placeholder `"no tenant transaction"` is an
   unqualified relation; the app roles (`erp_client`, `erp_admin`, `erp_dispatch`) have no CREATE
   on `public` and the search path is `"$user", public`, so no role of the product can make it
   resolve. The new test proves: built outside a transaction the rule still compiles (the branch
   is not dropped, so the refusal pass refuses exactly what the real pass would), its text differs
   from the in-transaction text only by the placeholder with identical parameters, and running it
   in a tenant transaction is rejected by PostgreSQL with `42P01` (no row returned).

3. **Were test assertions weakened in the merge?** No. Checked every test file changed relative
   to both parents:
   - `via-compile.test.ts`: now builds the SQL inside a real tenant's read transaction; the pinned
     text, parameters and tenant/type binding are unchanged (the table comes from `tableOf`, as
     before the merge, so it was tautological on the table name; the new test closes that).
   - `via-read.test.ts`: only a 30 s limit added on the 20,000-parameter case; assertions
     unchanged.
   - `via-write.test.ts`, `org-unit-field/index.test.ts`, `org-unit-field/statements.test.ts`,
     `permissions/test/org/attributes.test.ts`, `server/test/isolation/access-scopes.test.ts`,
     `server/test/procedures/access-scopes.test.ts`: table names now from the tenant's layout,
     counting wrappers pass `storage` on; no expectation removed or loosened.
   - `request-path/access-attributes.test.ts`: word diff shows only `tenant.records` to
     `tenant.records_v2`, `r.data` to `(r.data || r.data_long)`, the `data_long` insert column,
     `tenant.record_index` to `_v2`, and one added index-entry tuple for the deal's indexed text
     field (main's T02BS12). Statement count unchanged.
   - `index-entries.test.ts`: T12C's "text and email have no index column" replaced by main's
     assertions that they do (main indexes text types since T02BS12); `orgUnit` kept.
   - `index-plan-statements.test.ts`: main's `count` kind and `startsWith` filters, T12C's
     full-sample `analyze` kept over the layout tables.
   - `server/src/testing.ts`, `server/test/billing/support.ts`: both sides' off-by-default
     feature exclusions kept.

4. **Does `pnpm verify` pass?** Yes (see commands).

## Findings

- **Low (test gap, fixed):** after the merge no test proved that a branch names the right table
  per layout, nor that the out-of-transaction placeholder fails closed; `via-compile` compared
  against `tableOf` itself, and a branch run only on the default layout. Added
  `packages/records/test/via/via-layouts.test.ts` (14 cases). Mutation check: replacing
  `branchTable(target)` with a fixed `tenant.records` fails 10 of them; dropping the
  `r.tenant_id` condition fails 8.
- **Informational:** the placeholder is an unqualified name resolved through `search_path`;
  safe today because no product role can create a relation in `public` (checked with
  `has_schema_privilege`). Not changed.
- No correctness or security defect found in `condition.ts`, `get.ts`, `index-entries.ts` or the
  merged `write.ts` (main's split-layout write path auto-merged with T12C's org-unit and
  link-rule write checks intact).

## Changes

- Added `packages/records/test/via/via-layouts.test.ts`. No source file changed. No frozen
  contract file changed by this review. Nothing copied from elsewhere.

## Commands and results

- `pg_ctlcluster 16 main start`: already running.
- `pnpm exec vitest run packages/records/test/via/via-layouts.test.ts`: 14 passed (also with
  `RECORDS_TEST_LAYOUT=legacy`: 14 passed).
- `RECORDS_TEST_LAYOUT=legacy ERP_CONTRACT=1 pnpm exec vitest run packages/records/test/via
  packages/records/test/org-unit-field packages/server/test/isolation/access-scopes.test.ts`:
  11 files, 136 passed, 1 skipped (`it.runIf(storage === 'table')` in `org-unit-field/writes`,
  pre-existing).
- Mutation runs as above (source restored; `git diff` on `condition.ts` empty).
- `pnpm verify`: ok (typecheck, lint, check, test: 733 files passed, 14 skipped; 29,972 tests
  passed, 24 skipped). The new file is collected (`vitest list --filesOnly`).
