# Independent review: T15VS01, `closureMove` (org-unit closure)

Reviewer: an independent Claude reviewer (docs/REQUIREMENTS.md section 12, docs/plan/decisions/027-independent-review.md) that did not see the work.
Scope: commit `d636cf7e`, the change to `closureMove` in `packages/permissions/src/server/org.ts`, and its line in `docs/DECISIONS.md`. Nothing else of the commit was reviewed.

## Verdict

**Approve.** The new delete removes exactly the same rows as the old one, runs in the same transaction under the same per-tenant org lock, is restricted to the tenant in the same two ways (explicit `tenant_id = $1` on every table reference, and the RLS policy of `tenant_fn.protect` through the `getTenantDb` / `commitChange` transaction), and changes no permission behaviour. No defect found; no code was changed by this review.

## The change

Old:

```sql
delete from tenant.org_unit_closure c
 where c.tenant_id = $1
   and c.descendant_id in     (select s.descendant_id from tenant.org_unit_closure s where s.tenant_id = $1 and s.ancestor_id = $2)
   and c.ancestor_id   not in (select s.descendant_id from tenant.org_unit_closure s where s.tenant_id = $1 and s.ancestor_id = $2)
```

New:

```sql
delete from tenant.org_unit_closure c
 using (select array(select s.descendant_id from tenant.org_unit_closure s
                      where s.tenant_id = $1 and s.ancestor_id = $2) as ids) sub
 where c.tenant_id = $1
   and c.descendant_id = any(sub.ids)
   and c.ancestor_id  <> all(sub.ids)
```

The insert that follows, `closureAdd`, and the callers are unchanged.

## Findings

### 1. Semantic equivalence: no finding

- **NULLs.** `x not in (subquery)` and `x <> all(array)` both become NULL (so the row is not deleted) when the set holds a NULL and no element equals `x`; they behave the same. They cannot differ here anyway: `descendant_id` is `not null` (migration `packages/db/migrations/tenant/1200_org_units.sql`), so neither the subquery nor the array can hold a NULL, and `ancestor_id` is `not null` too. Checked in psql: `1 not in (2, null)` and `1 <> all(array[2,null])` are both NULL.
- **Empty subtree** (an id with no closure rows). Old: `in (empty)` is false, nothing deleted. New: `array(select ... )` of no rows is `'{}'`, not NULL; `= any('{}')` is false, nothing deleted. Same. (In practice `closureMove` is only called for a unit that exists, under the lock, so its self row is always there.)
- **Row multiplication.** `using (select array(...))` is always exactly one row, so each closure row joins at most once; the delete cannot be duplicated or dropped by the join.
- **Empirical check.** In a scratch temp table I built two tenants with random forests of 300 units each (5,785 rows of old-ancestor links in all) and, for every one of the 600 units as the moved id, compared the row sets of the old and the new predicate with `except` both ways: 0 rows in either difference, 0 count mismatches (script in the reviewer's scratchpad; nothing added to the repository).
- The 500-operation property test (`units.test.ts`, "keeps the closure exact through 500 random creates and moves") recomputes the whole closure from `parent_id` after every operation and passed.

### 2. Concurrency and locking: no finding

- The subtree is read inside the same `delete` statement as before (previously as subqueries, now as an init plan). It runs in the same `commitChange` `apply` transaction, after `lockOrg(tx)` (`pg_advisory_xact_lock` per tenant) was taken in `validate`. Under READ COMMITTED one statement has one snapshot, shared by init plans and the main scan, exactly as it was for the subqueries.
- Every write of `tenant.org_unit_closure` is in `org.ts` (`closureAdd`, `closureMove`), and both run only inside `saveOrgUnit`, which takes the org lock first. A concurrent move of the same tenant therefore waits for the lock and cannot change the subtree between the read and the delete, before or after this change. (The only other writer is `tenant_fn.purge_tenant`, a whole-tenant wipe, unaffected by this change.) The concurrent-move tests (cycle, too deep, conflict) passed.

### 3. Tenant isolation: no finding

- All three table references (the delete target `c` and the two init-plan reads of `s`) keep `tenant_id = $1::uuid`, with `$1 = tx.tenantId`; no new table and no platform schema is touched.
- The statement still runs on the `TenantWriteTx` of `commitChange(getTenantDb(...))`, so the `tenant_isolation` RLS policy (`tenant_id = current_setting('app.tenant_id')`, forced) still applies to the delete and to both reads.
- `$2` (the moved id) was checked to be a unit of this tenant in `validate` (`unitById`), as before.

### 4. Permission behaviour: no finding

The closure rows after a move are identical to before (finding 1), so `include_below` scopes and every other closure reader see the same data. No permission check, feature key or authorize step was touched.

### 5. Nit: the code comment says the subtree is "read once"

Severity: nit (comment only, no behaviour). `EXPLAIN` on `erp_test` shows the planner flattens the `using` subquery and evaluates `array(...)` as **two** init plans (one for `any`, one for `all`), each an index scan of the tenant's rows. Both run once per statement with the same snapshot, so the result is the same and the cost is linear in the tenant's closure size, not quadratic; the claim of the fix holds. Only the wording "read once" is slightly inaccurate. Not changed (review is limited to the report file).

```
Delete on org_unit_closure c
  InitPlan 1 (returns $0) -> Index Scan using org_unit_closure_desc_idx on org_unit_closure s   ...
  InitPlan 2 (returns $1) -> Index Scan using org_unit_closure_desc_idx on org_unit_closure s_1 ...
  -> Index Scan using org_unit_closure_desc_idx on org_unit_closure c
       Index Cond: (tenant_id = ...)
       Filter: ((descendant_id = ANY ($0)) AND (ancestor_id <> ALL ($1)))
```

## What I ran

| Command | Result |
| --- | --- |
| `pg_ctlcluster 16 main start` | cluster already running |
| `pnpm db:setup` | ok: 5 roles, 5 databases |
| `pnpm test packages/permissions` | exit 0; 14 files, 1439 tests passed |
| `pnpm vitest run packages/permissions/test/org/units.test.ts --reporter=verbose` | 46 passed; the 500-operation property test took 4.1 s (timeout 30 s) |
| `pnpm vitest run packages/server/test/isolation/org-units.test.ts` (the org-unit isolation suite, incl. "tenant table org_unit_closure: as erp_client with A's tenant set, no row of B's closure is read") | 7 passed |
| psql equivalence script (temp tables, 2 tenants x 300 random units, old vs new predicate for all 600 ids, empty subtree, NULL semantics) | 0 differences |
| `EXPLAIN` of the new delete on `erp_test` (inside `begin` / `rollback`) | plan shown above |

No file other than this report was created or changed; nothing was committed.
