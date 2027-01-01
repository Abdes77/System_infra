# TS6DS06 review

Verify: exit 0

Verify time: 1872 s

One full run after my last change: `Test Files 1505 passed | 26 skipped (1531)`, `Tests 57748 passed | 48 skipped (57796)`;
typecheck, lint and check ok in the same run. In it `verify.test.ts` took 9.1 s (32 cases, slowest 2.3 s) and
`engine.test.ts` 3.7 s (3 cases, slowest 2.0 s).

## Fixed

- **Medium: the repair kept to the rate only for the first batch it deleted.** `deleteRows` in `verify.ts` made one pace for
  the whole pass, and its time counted from the listing of the rows. From the second batch on that time had already gone
  by, so all further batches ran without a pause. A repair of many buckets would have deleted at full speed on a target
  that other tenants use. No wrong row could result.
  - Now each batch has a pace of its own. The listing goes through `readTenant` directly: it never needed the wait for a
    quiet source.
  - New test: `keeps to the rate in every batch it deletes` (pauses of 20, 20 and 10 ms for 2, 2 and 1 rows). With the old
    code it fails with one pause of 20 ms.

## Left as it is

- **Minor: `repaired` joins bucket numbers over all rounds.** If a table passes 1,000,000 rows between two rounds, the numbers
  of 64 and of 1,024 buckets are mixed in one list. It is only information, `ok` and `differing` come from the last check.
- **Minor: `bytea_output` is not set in `session.ts`,** as the builder reports. Different values on the two databases would
  make a move give up, never pass a wrong copy. PostgreSQL's default is the same everywhere.
- **For TS6DS07a: an online repair with a very small `batchRows` can run for long.** It reads each table to its present end, and
  a busy tenant adds rows meanwhile. With 7 rows per batch and four writers without pause, my temporary test did not end in
  60 s; with 500 it did. The default is 5,000.

## Checked, no change needed

- A temporary test, removed again: four writers created, changed and deleted records without pause during the bulk copy and
  four times a round with an online pass (`rounds: 1`). Then a `final` round and `verifyAndRepair`: `ok: true` and every
  copied table equal, for 3 of 3 tenants. I did not record how much the last check had to repair.
- **Sums and buckets.** The same column list, in name order, is used for both sides, and `tenantSums` has the same order on
  any database. Adding 1,024 buckets up to 64 is right, because a bucket is the low bits of the hash. Sums are `bigint`.
- **No false "equal".** A side without lanes throws, a stop or a lost lane rejects, and every repair is followed by a check.
- **Delete by address.** The delete also asks for the tenant and the bucket, so an address that got another row cannot remove
  a neighbour's row or one of another bucket. The part of a partitioned table is compared too.
- **A stopped repair** leaves buckets that differ; the cursor is closed on every path.
- **Tenant boundary and SQL text.** Every statement runs in `readTenant` or `writeTenant`; names are quoted, buckets must be
  whole numbers.
- **`bulk.ts`** (outside "Owns"): the two settings are local to the read transaction and only change the plan. The tests of
  the bulk copy and the rounds pass unchanged.
- **Tests** against each "Done when" item: none is empty, weakened or mocks away what it proves. The buckets are computed
  by the test itself, not by `bucketSql`.
- None of the files the brief forbids was touched, no frozen contract file changed, nothing was copied from elsewhere, and
  there are no stubs. `autobuild/state.json` was already modified when I started; I did not touch it.

After the run no `vitest` process and no scratch database of this step is left.
