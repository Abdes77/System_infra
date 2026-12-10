# Independent review: TFX1 org.ts closure rewrite (PR 32, head 62af9a68)

Opus high, did not see the work, 9 December 2026.

# Independent review: org unit closure rewrite (claude/final-build-tfx1)

Scope: `git diff origin/main...origin/claude/final-build-tfx1 -- packages/permissions/src/server/org.ts packages/permissions/test/org/units.test.ts`
(line numbers below are from org.ts on the branch).

## Verdict: APPROVE

No defects found. The rewrite gives the same results as the old SQL, every statement is still limited to one tenant, and locking is unchanged.

## 1. Correctness

- **Delete (org.ts 263-273).** Old: `descendant_id in (subtree) and ancestor_id not in (subtree)`. New: `descendant_id = any(array(subtree)) and ancestor_id <> all(array(subtree))`, where subtree = `select descendant_id ... where tenant_id=$1 and ancestor_id=$2`. The two are equivalent:
  - `descendant_id` is NOT NULL (migration 1200, line 24), so the array holds no NULLs and the NULL trap of `NOT IN` does not apply in either form.
  - The subtree always contains the unit's own depth-0 row, so the array is never empty in normal use.
  - If a unit has no closure rows (the 23505 race test makes one), `= any('{}')` is false and nothing is deleted, which is what the old `in (empty)` did.
  - Each `array(...)` reads its snapshot at the start of the statement, as before.
  - Only rows whose descendant is in the moved subtree and whose ancestor is outside it are removed. No row of another subtree can match, because its descendant is not in the array.
- **Insert (org.ts 275-285).** The materialized CTE `a` holds the ancestors of the new parent, its own row included. The CTE `d` holds the moved subtree. The insert writes their cross product with depth `a.depth + d.depth + 1`, which is the same as the old self-join.
  - The CTEs read after the delete. The parent is never inside the subtree (the cycle check guarantees it), so the delete did not touch the parent's ancestor rows, as before.
- **Moving to the root:** the delete runs, then the function returns at line 274 without inserting. Correct.
- **Moving under itself or under its own descendant:** refused as `cycle` (line 367). `in_subtree` (204-206) finds the row (ancestor=id, descendant=parentId), and the unit's own depth-0 row covers the move under itself. This is the same check as the old `isInSubtree`.
- **parentFactsOf (195-216)** reproduces the old checks:
  - `archived` is null only when the tenant has no such unit, which gives `unknown_org_unit`, matching the old `unitById === null`.
  - `level` is `count(*)` of the parent's rows as descendant, matching `levelOf`.
  - `height` is `max(depth)` of the unit's rows as ancestor, matching `heightOf`. It is ignored when creating.
  - The checks keep their order: unknown, then cycle, then too_deep, then archived.
- **Readers.** Permission rules read the closure only in `ATTRIBUTES_SQL` (org.ts ~1027, the `orgUnitsBelow`/`colleagues` lists for "this unit and below"). That code is unchanged and relies on the closure being exact, which the tests below check.

## 2. Tenant scoping

- Every reference to the closure or units table has `tenant_id = $1::uuid` with `$1 = tx.tenantId`:
  - delete: aliases c, s, s (265, 268, 271)
  - insert: CTEs a and d (278, 281), and the inserted value `$1` (283)
  - parentFactsOf: u, c, c, c (203, 205, 208, 210)
- Both tables are protected by `tenant_fn.protect` (migration 1200, lines 19 and 29), and every write runs through `commitChange(db)` from `getTenantDb`.
- No statement reads or writes another tenant's rows, and none joins the platform and tenant schemas.

## 3. Concurrency

- This is unchanged. `lockOrg` (124-128, a per-tenant `pg_advisory_xact_lock`) is still taken in `validate` before any read of the tree (line 337).
- `validate` and `apply` run in one transaction (`commitChange`, packages/db/src/write-path.ts 127-137).
- Reading the facts in one statement instead of four is no weaker, because the lock serializes the tenant's writers anyway.

## 4. Tests

I ran them in a temporary worktree (`pnpm db:migrate`, then `pnpm vitest run packages/permissions/test/org`): 4 files, 121 tests, all passed.

To check that the tests would catch mistakes, I made deliberate breaking changes in the worktree only:

| Change | Result |
|---|---|
| M1: drop the `ancestor_id <> all(...)` filter from the delete | 5 tests fail, including the 500-operation property test and both concurrency tests |
| M2: depth off by one (`a.depth + d.depth`) | 4 tests fail |
| M3: break `level` in parentFactsOf | the too_deep refusal tests and the property test fail |
| Put back the old `in`/`not in` delete and the plain self-join insert | the new plan test fails, with nested-loop index scans of 49, 4 and 151 loops |

What this shows:
- **Exactness after moves:** the 500-operation test compares the whole stored closure with one recomputed from `parent_id` after every create or move. Its moves include moving to the root, moving subtrees under the deepest unit, cycle refusals and too_deep refusals.
- **Concurrency:** the cycle race, the depth race and the create-limit race tests all compare the exact closure.
- **The speed claim:** the new plan test shows the rewrite reads each set of closure rows once per statement, and it fails with the old SQL.

## Notes (not defects)

- The new plan test ends by checking only aggregate facts (height 2, level 4), not the exact rows. The property test covers exact rows, so this is acceptable. It runs `explain analyze` inside the rolled-back `inTenant` transaction, so it leaves nothing behind.
- `closureAdd`, `closureMove` and `parentFactsOf` are now exported from `src/server/org.ts` for the tests. They are not re-exported from `src/server/index.ts`, and the package `exports` map exposes only `.` and `./server`, so other packages cannot call them and bypass `commitChange` or the lock.
