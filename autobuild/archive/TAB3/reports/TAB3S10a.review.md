# TAB3S10a: review

Four points, all repaired. None is about permissions or the tenant boundary. No frozen contract file and none of the paths the builder was not allowed to change was changed.

Problems found:

1. **A decision about a tenant's test could stand without its staff audit row** (medium). `experiments.decide` with a `tenantId` read the test for its answer before it wrote the row of `platform.staff_audit`. When that read failed, the winner was in use or the test had ended, the answer was an error, and the app writes a row only after a success. The tenant's own audit row was there. The row is now written before that read, as `stop` does it (`packages/server-admin/src/procedures/experiments.ts`). New case in `procedures-policy.test.ts`: `a decision that stands has its staff audit row, also when its answer cannot be read`; it fails with the old order.
2. **`keep` at once with the watch had no case** (missing test, the brief's second point). Added for both homes and in both orders, through the procedure and the real watch (`watchPlatformTest`, `watchTenantTest`). Both sides have read the running test and wait for a lock before the first goes on, so the order is fixed.
   - The watch first: `keep` answers `changed_since`, the winner stays in use, and staff leave no audit row.
   - `keep` first: the test ends as declined and the watch puts nothing into use.
   - The code was right. When the stop is not given the `rev`, the case "watch first" fails in both homes.
   - Only a running test is covered this way, because the watch never puts the winner of a waiting test into use. For a waiting test the builder's case of two staff at once stands.
3. **`packages/server-admin/test/fleet/experiment-alerts.test.ts`, `use an index over …`, was red** (medium, the brief's first point; seen red here too, alone).
   - Cause: the test, not the statement or an index. The case planned over tables that every test file fills and rolls back. `experiments_open_idx` had 94 pages without a row in it, `experiments_pkey` 36, so with 1,000 rows it looked cheaper to read the whole table by its key. That plan would be bad on a large table, so the assertion was right to refuse it.
   - Repair: the statements are planned over empty temporary copies of the five tables, with the checks and indexes of the migrations under the same names. The schema name is the only thing changed in the statement.
   - The volume is now 20,000 tests in each home, 40 of them open per state (before: 1,000 with 20 per state), and the same 10,000 touches. With 400 open per state the planner read `experiment_applies` whole for `experiment_applied`; I took 40 because ended tests pile up over the years and open ones do not.
   - The case is stricter: `enable_seqscan` is no longer switched off, and an index that is read from end to end without a condition counts as reading the table, but for the two indexes that hold open tests alone. The named indexes are asked for as before.
   - Runs, each 29 of 29 passed: as the database was, after `vacuumdb --analyze -d erp_test`, with 5,000 foreign rows in each of `experiments`, `experiment_applies` and `experiment_index`, and after these were deleted again.
   - Without any one of eight indexes (the seven it names and `experiment_applies_test_idx`) the case fails.
4. **A test helper would have been written twice** (small). `waitsBehind` moved from `apply.test.ts` to `packages/server/test/experiments/planted-tests.ts`, beside `waitsFor`; no case of `apply.test.ts` changed.

`docs/DECISIONS.md` has two new lines, for points 1 and 3; the second replaces the line of TAB3S10b about `enable_seqscan`.

Checked by reading, nothing to change:

- Rules: the handlers hold none. `brokenInUse` and `kindLimits` of policy.ts ask `checkFacts`, `heldTo` and `missingCodes` of `packages/experiment-rules`.
- Permissions: each of the eight new procedures names the one of the brief's table, and the attack lists cover all eighteen.
- Tenants: `staffTenantDb(` and `noteStaffRead(` stand once each in the handlers file; `applies.list`, `decide` and `undo` go through `lookInto` before anything of the test is read, their refusals too. A detail about a tenant's test holds at most the key of a version beside its code.
- Confirmation: `confirm` goes to the store as it was sent, and the store compares codes, `rev` and amounts.
- Audit: no subject, ref, content or `before` in the staff audit.
- Connections: nothing inside a platform transaction asks for a second one; `breaks` are read after the commit.

Ran, after the last change to code or tests:

- `needs TAB3S10a` and `tab2-files TAB3S10a`: pass.
- The long `pnpm test …` of the brief, with `experiment-alerts.test.ts` and `packages/experiment-rules` added: exit 0, 67 files, 2,345 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm kpi:k2 --gate`: exit 0, K2: 100% (23830 of 23830).

Not run: the full `pnpm verify`, as TAB3-common.md says for this review, so the next step's full run is the first over these changes. KTB 6 and the planted faults were not run again either, because `packages/experiment-rules` is unchanged. The files of `packages/server/test/experiments` were not run after `waitsBehind` was added to their shared helper; typecheck and lint cover that.
