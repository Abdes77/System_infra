# TFX2S01 review

No changes needed.

This is the independent review of `docs/REQUIREMENTS.md` section 12 for this step. `node autobuild/steps/tfx2-proof.mjs sensitive` lists TFX2S01 because it changed `packages/db/src/queue.ts`. The only change there is the lock clause of `CLAIM_DUE`, from `for update skip locked` to `for no key update skip locked`. The tenant predicate (`$2::uuid[] is null or tenant_id = any($2::uuid[])`) is unchanged, so tenant isolation is unaffected. Two claims still exclude each other, because `for no key update` conflicts with itself. The update sets only `run_at` and `tries`, which are not key columns. The step changed no frozen contract file.

## What I checked

### queue-stats
- **Old test fails:** I put the old `queue-tables.test.ts` back and ran a churn aid of my own in `erp_test`. It was a `do` loop that commits a pointer and an open failure, then deletes both. `proof review-qs-churn-old --runs 5` failed at run 4 with `expected 4762 to be greater than or equal to 4763` (`after.due.count`). That is the reported race.
- **Repaired test passes:** with the repaired test and the same aid restarted, `proof review-qs-churn --runs 25` passed all 25 runs. I terminated the aid and deleted its rows.
- **The race is removed, not made rarer.** I checked the lock reasoning:
  - The `SHARE` table lock on `gate` waits for writers already running and admits no new ones.
  - The row locks of `hold` (`ROW SHARE`) and `queue.stats()` (`ACCESS SHARE`) do not conflict with `SHARE`, or with the `ROW EXCLUSIVE` requests queued behind it, so the case cannot deadlock itself.
  - So `before` counts exactly the rows `hold` locked. Deletes, and the update that resolves a failure, conflict with `for key share` and `for share`, so they wait until `hold` rolls back.
- **Assertions:** they are unchanged. `>=` is the strongest bound possible, because other files may add rows.
- **No hidden hang:** nothing in the code runs `select … for update` on `jobs.due` or `jobs.failures`. `purge_tenant` touches only `tenant.*`. No transaction writes `jobs.failures` and then `jobs.due`. So no hang or deadlock can form against the client-side wait of `gate`.
- **Cost of the lock window:** the window is short (about 4 ms for 4,154 pointers). I reran `proof review-queue-stats --load`: 20 runs in a row passed under load (196 runs in all). The full background suite running beside those 196 locking runs passed: 576 files passed, 13 skipped.

### Two other changes: their new tests fail on the old code
- **`claimDue` lock:** I put the old `queue.ts` back. The new case in `queue.test.ts` failed (`expected [] to deeply equal [ '1376191' ]`).
- **Worker cleanup:** I put the old `worker.ts` back. `worker-cleanup.test.ts` failed (`expected [ 90 ] to deeply equal []`).
- I then restored both files. The worker change applies only to the test seam (`tenantIds`, which no product entry point passes). The test is deterministic: the counter is pushed synchronously when the cleanup is called, and an unscoped worker with `dispatch: false` touches only its scratch schema.

### no-record-data
- **No failure in 100 runs:** my rerun on the old test (`proof review-nrd-old --runs 100 --load`) passed all 100 runs, so I did not see the timeout myself. The builder's failing output is in `.tmp/tfx2-nrd-old.out`: `× … 5005ms`.
- **The cause holds:** with 505 active tenants, the case took 1543 ms on the old file and 901 ms on the new one, measured alone. The walk over every tenant costs about 640 ms idle, grows with the number of active tenants, and is multiplied under load.
- **The repair is sound:**
  - The `vi.mock` narrows only the two queries that list active tenants (I checked their text in `upgrades.ts` and `templates.ts`). The real query still runs, and every read of tenant data stays real.
  - The new `expect(owned.narrowed).toBe(2)` adds an assertion; it weakens nothing.
  - The sentinel tenant is still walked.

### jobs-overview
- The report says it was not reproduced, and `jobs.test.ts` is unchanged. Its assertions on the shared tables are lower bounds that only its own fresh rows can satisfy, so the race of key 2 cannot reach it. I agree with that reasoning.

### Guards and checks
- `owned`, `loosen`, `kept` and `report TFX2S01` all exit 0.
- `pnpm verify` exits 0: 577 files passed, 13 skipped; 22118 tests passed.
- `pnpm kpi:k1 --gate` exits 0 (0 leaks). `pnpm kpi:k2 --gate` exits 0 (6627 of 6627).
- Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row. No dependency was added.
- The `docs/DECISIONS.md` lines are appended at the end.

### Left for the chain session
This is a remark, not a defect. While the stats case holds its `SHARE` lock (tens of ms), it briefly delays pointer inserts across the suite. The brief allows this; it is a wait, never an error.
