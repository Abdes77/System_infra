# TS6DS08a review

Verify: exit 0

Verify time: 1777 s

One full run after my last change: `Test Files 1506 passed | 26 skipped (1532)`, `Tests 57758 passed | 48 skipped (57806)`;
typecheck, lint and check ok in the same run. `plan.test.ts` took 3.6 s in it (10 cases).

## Fixed

- **Medium, test only: nothing proved what the timed sample reads.** The arithmetic cases use a scripted clock and never look
  at the statements. A sample that hashed every bucket instead of 1 % would promise a window about 100 times too long, which
  is what the brief warns of, and all cases would have passed.
  - New case in `plan.test.ts`: `finds the bucket of every row and hashes those of ten buckets only`. Every pass must read
    all 3,000 rows. The counting pass must count, and the hashing pass must sum, exactly the rows of buckets 0 to 9. The
    buckets are written out in the test, not taken from `bucketSql`; the row hash is `rowHashSql`.
  - Tried against a broken `plan.ts` that hashes all buckets: this case fails, the other nine pass. `plan.ts` is
    restored and has no change from this review.

## Measured: the estimate against `verifyTenant`

The builder's report says the final version was not compared with the real check. I did so with a temporary test, removed
again: one table on this machine, data in memory, the target without rows of the tenant, six runs each. Estimates are
without the 30 s floor.

| Rows of `tenant.records` | Estimate | `verifyTenant` |
|---|---|---|
| 300,000 of 500 characters | 1.5 to 10.0 s | 2.1 to 2.8 s |
| 20,000 of 12,000 characters | 1.3 to 1.6 s | 1.4 to 2.0 s |
| 300 of 200,000 characters | 0.40 to 0.47 s | 0.33 to 0.37 s |

## Left as it is

- **Minor: with many small rows the estimate scatters**, here from 0.7 to about 4 times the real time. It follows from the
  brief's formula, which multiplies a small difference by 102. Below a few hundred thousand rows the 30 s floor hides it;
  for a very large tenant it can be minutes. TS6DS13b measures a real move and can correct it.
- **Minor: rows that are not in memory are not covered** (also in the builder's Findings). The quickest pass counts, so a
  tenant larger than the server's memory may be told too short a window. I did not measure this.

## Checked, no change needed

- **Brief.** Names, options and answers are as asked. The deviations (10 of 1,024 buckets, three timings, eight timed tables)
  are explained in the builder's report and keep the formula.
- **Same work as the real check.** The passes use `bucketSql` and `rowHashSql` with 1,024 buckets, and `ctid` rules out an
  index-only scan. Four lanes, largest first, each taking the next table when free, as `verifyTenant` does.
- **Tenant boundary.** Every statement on tenant rows runs in `readTenant` and names the tenant as a parameter; table names
  are quoted; nothing is written or logged.
- **Edge cases.** An empty tenant, tables without rows, a hashing pass quicker than the counting pass, a table that is not
  copied, and a stop before each table are all handled. The caller's `tables` list is not reordered.
- **Tests** against each "Done when" item: none is weakened, skipped or empty.
- No file the brief forbids was touched, no frozen contract file changed, nothing was copied from elsewhere, and there are no
  stubs. `autobuild/state.json` was already modified when I started; I did not touch it.

After the run no `vitest` process and no scratch database of this track is left.
