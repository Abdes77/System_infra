# Review of TS9CS07: Isolation cases and the permission matrix of reports on stored totals

No changes needed. The step changed no product file and no frozen contract file, and this review changed no file but this one.

## Tried

- The matrix file, `part-10b.test.ts` and the isolation file together: 3 files, 521 tests passed (19 s). The matrix and the isolation file
  once more with times: the slowest matrix case took 80 ms, the slowest isolation case 0.7 s. No case waits for a build or a sync.
- A planted fault the builder had not tried: the read rule left out of the match in `packages/records/src/store/rollup/store-totals.ts`, so that
  stored totals answer as if the person read everything. 50 of the 168 tests failed: matrix cases of both conditional read rules, and both
  "role is narrowed" cases of the isolation file. The source was put back; `git status` shows no change under `packages`.

## Checked by reading

- **The move out of part 10b:** compared with the file before the step. Each assertion is still made, with the same oracle; the count of 352 and the
  titles are unchanged. The only new behaviour of the helpers is which pages and features the tenant gets.
- **State in `part-10b-run.ts`:** the export cache and the sessions belong to the module, and K2 runs files without isolation. `fresh.ts` resets the
  modules before each file, so the two matrix files cannot share a tenant or a file.
- **Matrix:** rollups come from the plan job over the published pages. 160 cases, 45 stored answers and 42 files (33 + 9) are asserted from the
  oracle, and each case asserts its own `computedAt` or "Figures as of", present or absent.
- **Pending rows:** `horizonPast` followed by one sync is enough. It waits until every transaction older than the last change of the tenant
  has ended, and the test asserts that nothing is pending. The isolation file writes no change-log rows for its records, so an open
  transaction of another file cannot make its totals live.
- **Isolation:** B has the same ids, definition and hash and a live rollup with other values. The figures are compared with a calculation by
  hand and with a control without stored totals and without a copy. Each file must say both times once; the controls say neither.
- **`reporting.status`:** asked with both tenants in the database and after a read on the copy; markers, tenant ids and record ids are looked for.
- **`thenby-refusals:`:** both added cases compare the refusal and the statements with those of a store without `rollups`, and a control shows that a
  rollup answers the same query when nothing is refused. The one statement sent for the field that is not ready is the read of
  `tenant.computed_fields`, sent without `rollups` too. The deviation is right and is recorded in `docs/DECISIONS.md`.
- **Design 5.4:** each case is named in the builder's report with the test that proves it.

## Limits

- No leak between tenants was planted: row-level security stands behind the tenant condition, so removing the condition alone shows nothing.
- `kpi:k1`, `kpi:k2`, the legacy layout and the full verify were not run again, as the common file says for a review that changes nothing. The
  builder's numbers stand: `kpi:k1` 249 s (over its 240 s limit, 0 leaks), `kpi:k2` 96 s of 100 s. The next cases added to K2 may exceed it.
