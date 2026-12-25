# TS9BS06 · Review

No product code and no contract text changed. One assertion added to a test.

## Found

1. **Low, repaired: the time given while nothing is pending was not tested.** records.md §6.7 promises that `computedAt` is at most 120 seconds ago. The code keeps it (the
   time of the answer when nothing is pending). A fault that gave the time of the last pass instead, up to an hour old, passed all 37 tests. `stale-live:` in
   `packages/records/test/rollup/store-answer.test.ts` now checks the time 50 minutes after the last pass; with that fault put in, it fails in both storages.

Nothing else to correct.

## Frozen files changed by the step

- `docs/contracts/permissions.md`: §3.2 (one sentence), §5.2 (the exception), §6.3 (new)
- `docs/contracts/records.md`: §6.7 (two points)
- `docs/contracts/tenancy.md`: §1.4, §1.7, §2.1

No file under `packages/*/test/contract/` changed. `tools/contract-frozen.json` matches, and each changed clause has its record line.

## Checked by reading

- **Steps 1 to 4 against permissions.md §3:** the rule reduced is the object the SQL is compiled from (`ReadAccess.read`), over all fields, with the scope of `compileCondition` (`ruleScope`). A rule with `via`,
  an empty one included, is `'unmappable'`. The filter is reduced over the visible fields with the scope of the query. The refusals come first, from the same functions in the same order as in `totals`.
- **No answer without `matchRollup`:** `answerFromRollup` is called once, with its plan. `trusted`, pending changes, `fresh` and the 120 seconds are judged by the database's clock, in the transaction of the answer.
- **A save, a rule and a formula stay live:** `systemReader` calls `totals` itself; `readComputed` gets a reader with the live `totals`; the two options are not members of `StoreContext`.
- **Nothing of the caller is kept:** a stored answer does not reach the totals memory. The memory key is unchanged. `advice` is put on a copy and holds the reason only.
- **Contract texts against the code:** permissions.md §5.2 has the exception, the age, the three guards, computed fields, the memory and the deletion; records.md §6.7 agrees with it.
  That stored totals are deleted when the feature is off is the work of a later step, as the common file plans.
- **tenancy.md against migration 3200:** `EXECUTE` on the four functions is granted to `erp_client` and `erp_admin` and revoked from `public`; none is `security definer`; none reads a table.
- **Deviations of the builder:** all accepted. `storedTypeIn` is stricter than the brief; the guard is that of the live statement; `ruleScope` outside "Owns" is small and prevents drift.
- No file copied from elsewhere, no stub, no existing test changed, no second implementation of something that exists.

## Checked by running

- A temporary random comparison, removed again: 1,500 queries per storage over 200 records, with random read rules, filters, hidden fields, callers (nobody signed in too), group keys and
  measures. Every result and every refusal was the same with and without `rollups`; over 100 per storage were answered from stored totals.
- Four faults put in one at a time and taken out: no completed pass taken as not behind (the one the builder had not put in again), the rule reduced over the visible fields only, the filter
  without the variables of the query, and the one of finding 1. The first three made a test fail as they were; the fourth does now.
- Before the added assertion: `pnpm test packages/records/test`: 94 files passed, 1 skipped; 2,963 tests passed, 4 skipped. `pnpm test:contract packages/records/test/contract packages/permissions/test/contract`: 1,810
  passed. `pnpm test:contract:indexed packages/records/test/contract`: 979 passed.
- After it: `ts9b-checks.mjs cases s06` and `cases s06 legacy`: ok. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (with `frozen`): exit 0.
- `ts9b-checks.mjs report TS9BS06`: ok.
- No full `pnpm verify`: no product code changed (common file, "Reviewers").
