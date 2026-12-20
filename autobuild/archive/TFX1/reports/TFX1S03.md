STATUS: DONE

# TFX1S03: the 500-operation closure case of units.test.ts, made fast

## Cause (for TFX1S08)

The slow part was `closureMove`'s delete in `packages/permissions/src/server/org.ts`. It used
`c.descendant_id in (select … ancestor_id = $2)` and `c.ancestor_id not in (select …)`. The
planner works out how many rows one tenant has from `tenant.org_unit_closure`'s statistics. After
the server and database suites those statistics cover 139 rows spread over about 25 tenants, so
for the test's new tenant it expected 1 row. On that estimate it picked a nested loop and ran the
`in` sub-select again for every closure row of the tenant. Each move therefore cost the square of
the tenant's closure rows.

I logged every statement and turned on auto_explain for one slow run (18.0 s, old code, after the
suites):
- Database time: 15.7 s in total, 14.1 s of it in this delete (215 calls, up to 282 ms each).
- The plan of one 160 ms delete: `Nested Loop`, then `Index Scan using org_unit_closure_desc_idx on org_unit_closure s (actual rows=5 loops=862)` with a filter on `ancestor_id` (864 rows removed per loop), and `Buffers: shared hit=521296`.
- Every other statement of the save stayed under 2 ms.

On a fresh database the table has never been analysed, the planner picks a different plan, and
the case takes about 3 s. That is why the time depended on the state of the database. Dead rows
and housekeeping were not the cause. With the new statements, closure index scans per run drop
from about 104,000 to about 3,500, even with 3,600 to 10,800 dead rows present.

**Product bug: yes.** This is a performance bug in the store. In a production database with many
small tenants, one large tenant would pay the same quadratic cost on every move. Results were
always correct.

**The cleanup deadlock the coordinator reported has the same cause.** When the case runs past 30 s,
vitest moves on to `afterAll` while the timed-out case's last `saveOrgUnit` transaction is still
running. Then two things lock the same rows in opposite orders:
- `purgeTenant` calls `tenant_fn.purge_tenant`, which deletes tenant tables in name order:
  `org_unit_closure` before `org_units`.
- A move first updates (and locks) its `org_units` row, then deletes `org_unit_closure` rows.

The purge locks closure rows and waits on the `org_units` row; the move holds that row and waits
on the closure rows. That is a deadlock. It needs the timeout first, so it goes away with the
slowness. There was no "deadlock detected" in this machine's PostgreSQL log, so this explanation
comes from reading the lock order, not from a captured deadlock.

## Change

`packages/permissions/src/server/org.ts`:
- **`closureMove` delete:** reads the subtree once, through uncorrelated
  `c.descendant_id = any (array(select …))` and `c.ancestor_id <> all (array(select …))`. These run
  once each as InitPlans. The rows deleted are the same as before.
- **`closureMove` insert:** reads the new parent's ancestors and the subtree through two
  `materialized` CTEs, each run once, then takes their cross product. Same rows as before.
- **Checks before a save:** the four reads (parent row, cycle via `isInSubtree`, `heightOf`,
  `levelOf`) are now one statement, `parentFactsOf`, made of uncorrelated sub-selects. The order
  of the checks and the issue codes are unchanged: unknown_org_unit, then cycle, then too_deep,
  then archived_org_unit. `unitById` is still used for `before`; `levelOf` and `isInSubtree` were
  removed because nothing else used them.
- `closureAdd`, `closureMove` and `parentFactsOf` are exported from `org.ts` for the tests only.
  They are not re-exported from `src/server/index.ts`, which names its exports explicitly.
- No index, no migration, no change to `packages/db`, the housekeeping tools or any contract file.

Test: a new case in `packages/permissions/test/org/units.test.ts`, "reads each set of closure rows
once per statement, whatever plan the planner picks".
- It builds a 39-unit tree, then opens a rolled-back `inTenant('client', …)` transaction with hash
  join, merge join, material, seqscan and bitmapscan switched off.
- Inside it, it runs `parentFactsOf`, `closureMove` (to a deeper unit and to the root) and
  `closureAdd` through a runner that wraps each statement in `explain (analyze, format json)`.
- It asserts that every scan of `org_unit_closure` ran at most once, and that the facts read back
  in the same transaction are correct.
- **Against the old code it fails:** with the old delete put back temporarily, the case failed
  with closure index scans of 49 and 151 loops.
- All 46 existing cases and every `expect` are kept; the file now has 47 cases.

## Readings, before and after

How long the case took (one test process, file alone). Each "after the suites" row is a separate
sequence: fresh database (`dropdb erp_test`, `pnpm db:setup`), one run, then
`pnpm test packages/server/test packages/db/test` (1971 passed), then three runs.

| | old code | new code |
|---|---|---|
| fresh database | 3274 ms | 3175 ms |
| after the suites, run 1 | 20382 ms | 3225 ms |
| after the suites, run 2 | 25052 ms | 3390 ms |
| after the suites, run 3 (autovacuum had analysed meanwhile) | 5431 ms | 3612 ms |
| earlier sequence, after the suites (old) | 18354, 7464, 4158 ms; 18003 ms with logging on | |
| full `pnpm test` | 28.8 s (TSEC1 closing, per the brief) | 4845 ms (`units-full`) |
| 20 runs under load (last run) | | 3939 ms |

Closure scans per run after the suites: old 104,000 to 108,000 index scans; new about 3,500.

Database round trips, counted from the server's statement log for a run of just this case, which
includes `beforeAll` (519 saves and 500 check reads):
- **All client statements in that run:** old 9308, new 8419.
- **Save that creates a unit under a parent:** old 13, new 12 (begin, 2 × set_config, lock,
  count, facts, insert, closure insert, audit, outbox, pointer, commit).
- **Save that moves a unit under a parent:** old 16, new 13. The parent row, `isInSubtree`,
  `heightOf` and `levelOf` became one `parentFactsOf`.
- **Average per save:** old about 13.1, new about 11.4.
- **Check query of `expectExactClosure`:** 5, unchanged (begin read only, 2 × set_config, the one
  select, commit). Its plan was never slow: 509 calls, 342 ms in total.

## Done when

1. `pnpm verify` exits 0. Output: `Test Files 474 passed | 10 skipped (484)`,
   `Tests 19000 passed | 19 skipped (19019)`, `verify: ok`, `EXIT 0`.
2. The slowness was measured before the change: see the cause and the readings above.
3. `node autobuild/steps/tfx1-proof.mjs proof units --load --exclude units.test.ts --assert units -- pnpm test packages/permissions/test/org/units.test.ts`
   printed `units: 20 runs in a row passed under load (1 background runs of pnpm test packages/server/test packages/db/test): pnpm test packages/permissions/test/org/units.test.ts (174 s)`.
   The last run had 47 tests, all passed; the case took 3939 ms.
4. `node autobuild/steps/tfx1-proof.mjs units-full` printed `units-full: in a full pnpm test run the 500-operation case of units.test.ts passed in 4845 ms (limit 30000 ms unchanged, target under 15000 ms)`.
5. `node autobuild/steps/tfx1-proof.mjs owned TFX1S03 && node autobuild/steps/tfx1-proof.mjs loosen TFX1S03 && node autobuild/steps/tfx1-proof.mjs kept TFX1S03` exited 0. Output:
   - `owned: every changed file of TFX1S03 is within its paths (4 files)`
   - `loosen: no added line waits a fixed time, waits longer, retries or skips (TFX1S03)`
   - `kept: every case, title and expect call of packages/permissions/test/org/units.test.ts is still there`
6. `pnpm kpi:k1 --gate` exited 0:
   `K1: 0 leaks (565 cases, 0 failed; tenant tables covered 21 of 21; tenant procedures covered 50 of 50; tenant jobs covered 1 of 1)`.
   `pnpm kpi:k2 --gate` exited 0:
   `K2: 100% (6627 of 6627 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 5890))`.
7. The report covers the cause, the change, the product bug (yes), the durations alone (fresh and
   after the suites) and in a full run before and after, and the round trips per operation before
   and after.

## Deviations

- The cause was in the store's statements, so the test database's housekeeping (`tools/db/*`) and
  `packages/db/src` are unchanged.
- Three functions of `org.ts` are now exported for the new test only. The package entry point
  does not export them.
- I measured on scratch copies:
  - For before/after comparisons I swapped `org.ts` for its HEAD version and back; it now matches
    the new version.
  - Twice I set statement logging, and once auto_explain, on `erp_test` with `ALTER DATABASE`, and
    reset it afterwards. `db:setup` sets no settings on the database, so nothing was lost.
  - `erp_test` was dropped and recreated with `pnpm db:setup` for each measurement sequence.
  - A scratch template database (`scratch_slow_snapshot`) was created and then dropped. Restoring
    from it did not reproduce the slow state (5.4 s with the old code), because a copy starts with
    empty activity counters and autovacuum then runs at different times. So the before/after
    readings above come from full sequences instead.

## Skipped

None.

## Other slow tests

None were seen in these runs. The coordinator's two failures on main today (the 30 s timeout and
the cleanup deadlock) are both explained above.

Rule 14: no generic code was needed (SQL statements of this product's store). No package was
searched for or added.
