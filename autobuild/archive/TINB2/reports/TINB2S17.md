STATUS: DONE

# TINB2S17: KINB1, the index-fill exception removed and the cause of the p95 rise found

## Done when

1. **`pnpm verify` exits 0 within 900 s.**
   `pnpm verify` printed `verify: pnpm check ok in 50.6 s`, `Test Files 892 passed | 17 skipped (909)`, `Tests 32487 passed | 30 skipped`, `verify: pnpm test ok in 854.5 s`, `verify: ok in 854.7 s` and exited 0 (wall clock 14m14.955s).

2. **`pnpm test packages/server/test/inbox/kpi.test.ts` passes, and `grep -n "outcome === 'again'" packages/server/test/inbox/kpi.test.ts` finds nothing.**
   - The test passes (`Tests 1 passed (1)`).
   - The grep finds nothing (exit 1).
   - Every `runJobsUntilIdle` asserts `ran.filter((r) => r.outcome !== 'done')` equals `[]`, with no job name excepted. That covers the setup run and every batch loop, in both forms.
   - The test also checks that the seam took effect: each tenant's last `records.index.fill` run (from the `onRun` seam) has `fill.done === true`.

3. **`INBOX_KPI=1 pnpm test packages/server/test/inbox/kpi.test.ts` passes with the targets and prints the reading and the breakdown.**
   Run with `--silent=false` so the console shows, as earlier TINB steps did. Exit 0, 88.5 s.
   ```
   KINB1 600 messages (1000 posts): lost 0, duplicates 0, wrong tenant 0; webhook answer p95 16.4 ms; to stored record p95 3613.0 ms
   KINB1 breakdown, mean of all 600: 2313 ms = posting 467 + otherIngest 1569 + indexFill 0 + otherJobs 0 + runner 252 + ownRun 25
   KINB1 breakdown, mean of the 32 at or over the p95 (3613 ms): 3921 ms = posting 123 + otherIngest 3336 + indexFill 0 + otherJobs 0 + runner 430 + ownRun 32
   KINB1 breakdown, batches: 14 of 15 messages per tenant x 3 tenants (75 posts), posting p50 907 ms max 1075 ms; loop p50 5050 ms p95 7402 ms max 7402 ms; index fill runs 3 (3 done, 235 ms)
   KINB1 breakdown, inbox.ingest run p50 by step: assign 11 ms, records 19 ms, updates 27 ms, commit 12 ms
   KINB1 breakdown, job runs: inbox.ingest 600 runs 43187 ms (p50 69, p95 93); workflows.trigger 1920 runs 50 ms (p50 0, p95 0)
   ```
   The targets are unchanged and met: 0 / 0 / 0, answer p95 at most 150 ms, stored p95 at most 5 s.

4. **`docs/DECISIONS.md` and `docs/KPI_LOG.md` hold the `TINB2S17` lines.**
   - `docs/DECISIONS.md` has three new lines at its end. The first is `TINB2S17: KINB1 p95 cause: …` with both breakdowns; the other two cover the setup run with the seam, and the measuring wrapper.
   - `docs/KPI_LOG.md` has one new KINB1 row for step TINB2S17.
   - `node tools/checks/kpi-log.mjs KINB1` prints `kpi-log ok`.

5. **The report gives both breakdowns, the cause, and what was repaired or handed on.** See below.

## The two breakdowns (same machine, fresh databases, same breakdown code, run one after the other)

| | TINB acceptance tree `6f3f955e` | Current tree before this step (seam off, no setup run) |
|---|---|---|
| stored p95 | 2297 ms | 3608 ms |
| top 5 %, mean | 2753 = posting 208 + other ingest runs 1977 + index fill 0 + other jobs 10 + runner 530 + own run 28 | 4004 = posting 170 + other ingest runs 3199 + index fill 20 + other jobs 20 + runner 561 + own run 34 |
| all 600, mean | 1587 = 403 + 907 + 0 + 1 + 259 + 17 | 2306 = 462 + 1553 + 2 + 2 + 263 + 25 |
| `inbox.ingest` run | p50 39 ms, p95 58 ms; steps assign 10, records 9, updates 12, commit 7 | p50 69 ms, p95 88 ms; steps assign 11, records 19, updates 26, commit 12 |
| batch shape | 14 batches of 15 per tenant x 3 tenants (75 posts); posting p50 775 ms | the same; posting p50 871 ms |

The current tree on the long-lived `erp_test` gave the same picture: stored p95 3521 ms, ingest p50 67 ms. So the database's own state is not the cause.

**Where the rise is.** Almost all of it is "other ingest runs": a message waits for the ingest runs of the other messages in its batch, up to 45 of them. Each `inbox.ingest` run got about 30 ms slower (p50 39 to 69 ms).

These parts did not change, so they are not the cause:
- posting the batch;
- the runner between runs;
- other jobs;
- the index fill (20 ms at the p95).

The ingest's code is unchanged since `6f3f955e`; the diff of `packages/server/src/inbox/ingest.ts`, `stage.ts` and `records.ts` is empty. Its statement count is unchanged too: 5,400 record reads, 1,200 updates and 720 creates in both runs.

**What made each run slower.** I measured this with a per-statement timer, added only in scratch copies of `@erp/db`'s `tenant-db.ts`, never in the repository. Each figure below is per statement, TINB acceptance tree first, then the current tree:

| Statement | Count | TINB | Current |
|---|---|---|---|
| Record read by id (`get`) | 5,400 | 0.32 ms | 1.94 ms |
| Record update | 1,200 | 0.45 ms | 2.35 ms |
| Create's id check `select 1 from … where id = $1` | 720 | 0.22 ms | 1.25 ms |
| Index-entry write (`with vals …`) | 1,920 | 0.93 ms | 1.26 ms |
| Record insert | 720 | 0.34 ms | 0.60 ms |
| `search_index` insert | 1,920 | 0.29 ms | 0.54 ms |

Together that is about +22 ms per message. Every transaction of `getTenantDb` also gained prologue work: the storage-state read in every transaction, plus the shared records lock in a write. That adds about +0.2 ms per read transaction and +0.3 ms per write transaction.

## Cause

Main's split record layout keeps records in `tenant.records_v2`, which is hash-partitioned by `tenant_id` into 32 parts. The record store's statements filter by type and id and leave the tenant to row-level security. For example, `get.ts` uses `r.type_id = $1 and r.id = $2`, and `write.ts:229` uses `select 1 from … where id = $1`.

Without a `tenant_id` predicate, Postgres cannot prune partitions at plan time. Every statement is therefore planned over all 32 partitions and pruned only at run time (`Subplans Removed: 31`).

`EXPLAIN (ANALYZE)` as `erp_client`, warm session, same query:

| Query | Planning time |
|---|---|
| `tenant.records` (old layout) | 0.04 to 0.08 ms |
| `tenant.records_v2`, no tenant predicate | 1.0 to 1.7 ms (7.5 ms on first use) |
| `tenant.records_v2` with `r.tenant_id = '<tenant>'` | 0.06 ms |

Planning dominates the slower record statements above. Times the 9 reads, 2 updates and 4 writes per message, it accounts for most of the +30 ms per ingest run. That cost is multiplied by the up to 45 runs a message waits behind in its batch.

## What was repaired here, and what was handed on

Repaired in this step's own files:

- **The exception is gone (item 7).** `kpi.test.ts` registers `records.index.fill` before `registerServerJobs()`.
  - It uses `registerRecordIndexFillJob({ now, onRun })`: `now` is the clock `FILL_DELAY_MS` + 1 s ahead, and `onRun` collects the runs. This follows the pattern of `records-index-fill.test.ts` and T02BS13.
  - So the fill finishes `done` at once (3 runs, 235 ms in the full form), and every run of every loop is asserted `done`.
- **Test setup.** The setup's own jobs (the publishes' index fill, `records.fields.reconcile`, `workflows.arm`) now run in one `runJobsUntilIdle` before the first batch, also asserted all `done`. Before, they ran inside the first batch's loop, so that batch waited for unrelated work.
  - This is small: 20 ms of the top 5 % before. It is the only setup cost found.
  - No wait was lengthened and no target or timeout changed.
- **The breakdown (item 8).** The breakdown is printed in both forms, so a later rise shows its cause.
  - `timeJobRuns()` in `packages/server/test/inbox/support.ts` times each registered job handler. It wraps `JobDef.handler`, passes the same context and result through, and is restored in `afterAll`.
  - It also stamps the ingest's steps through the existing `ingestHooks.afterStep` seam.
  - `partsOf` and `breakdown` in `kpi.test.ts` split each message's time into posting, other ingest runs, index fill, other jobs, runner and own run.

Not repaired here, because it is outside this step's Owns: see "For the chain session".

## For the chain session

- **Records part (`packages/records/src/store/**`).** On the split layout, every record-store statement on `records_v2` (and the index and search tables, if they are partitioned the same way) should carry `r.tenant_id = $n` beside the RLS policy, so Postgres prunes partitions at plan time.
  - The places this step's numbers show: `get.ts` `get` and `selectRows`, the update in `write.ts`, `write.ts:229` `select 1 from ${tableOf(type)} where id = $1::uuid`, and the index-entry `with vals …` statement.
  - Expected gain: about 1 ms of planning per statement. That is about 20 ms per `inbox.ingest` run, which would bring KINB1's stored p95 back toward the 2.3 s of TINB's acceptance. It also helps every other record-store caller.
  - The p95 is within its 5 s target today, so this is a cost to remove, not a failure.
- **DB part (`packages/db/src/tenant-db.ts`), smaller.** The storage-state read in every transaction and the shared records lock in every write add about 0.2 to 0.3 ms per transaction. Merging the state read into the first prologue statement of a read would save one round trip. Report only.
- **Jobs (no action, for information).** Main's `workflows.trigger` runs 3.2 times per message (1,920 runs). They run after the ingests in each loop, so they do not delay the stored record (other jobs 0 ms). They do double the loop time (p50 2.3 to 5.0 s) and the full form's duration (44 to 88 s).

## Timings

- **Short form** of `kpi.test.ts`, alone, measured in alternation on the same database (3 runs each):
  - before (HEAD's test): 9.6 to 10.6 s (also 10.6 s and 10.0 s on `erp_test`);
  - after: 9.6 to 10.9 s (10.9 s and 11.1 s on `erp_test`).
  - Inside `pnpm verify` it took 7.7 s. The difference is within the run-to-run spread; the only work added is the fill really filling (about 0.2 s).
- **Full form:** before 84.4 s, after 88.5 s.
- No new test file was added. `kpi.test.ts` and `support.ts` were changed.

## Deviations

- The full-form readings need `--silent=false` to show on the console, as in TINBS15, TINBS17 and TINBS18.
- **Old-tree measurement.** To compare with the tree at TINB's acceptance, I extracted `6f3f955e` with `git archive` into the scratch folder, installed it offline, and pointed its `test` target at a separate database, `erp_test_old`. The current tree went the same way into `erp_test_new`, and I added the statement timer only in those two scratch copies. Both databases have since been dropped. Nothing in the repository's git state was touched.
- The breakdown wraps the registered `JobDef.handler` objects to time them. `@erp/jobs` has no timing seam, and `packages/jobs/**` is frozen for this step. The wrap only measures and is recorded in `docs/DECISIONS.md`.

## Skipped

- No live check. No account or key is needed.

## Rule 14 and 15 searches

- No search: this step builds no generic piece (no format, protocol or public API), and nothing is ported.
- It reuses the fill job's existing seams (`now`, `onRun`) and the ingest's existing `ingestHooks.afterStep` seam.

## UI deferred

- None. The step adds no screen.
