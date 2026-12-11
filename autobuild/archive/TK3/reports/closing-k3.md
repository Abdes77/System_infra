# TK3 closing: K3 on merged main (T02B merged)

Branch `claude/final-build-tk3` after `git merge origin/main` (main `a10c716`, with T02B's split
record layout). Merge commit `8e05d0c6`; the K3 code of every variant below is that tree or main's
own, nothing else changed. Machine: 4 CPUs, PostgreSQL 16, stock configuration. Raw readings, in
run order: `autobuild/archive/TK3/reports/closing-k3.json` (24 runs).

## How it was measured

- `erp_perf` was the K3 data set of TK3 (old tables, 2,200,000 rows in `tenant.records`). The first
  `pnpm kpi:k3` of the merged tree migrated it and ran the online steps; `0250_records_split` moved
  it to the split layout (KS2 row: 2,000,000 records in 3.3 min, longest lock 7 ms, 1,001 tenants).
  That run (tag `TK3-merge-prep`) read list p95 38.7 ms, grouped total 589.1 ms. Every later run
  used that same `erp_perf`.
- Every run: wait until no other client statement and no autovacuum runs, `CHECKPOINT`,
  `node tools/kpi/k3-ready.mjs` (exit 0), `node tools/kpi/k3.mjs` in the tree being measured,
  `k3-ready.mjs` again (exit 0). All 24 runs were ready before and after, exited 0, applied the
  read condition and met the target. Nothing else ran on the machine.
- `node autobuild/archive/TK3/steps/tk3-check.mjs series` does not work from the archive (it
  imports `../../tools/db/lib.mjs`, which resolves to a missing `autobuild/archive/tools/...`), so
  the five runs are `node tools/kpi/k3.mjs` five times in a row through a scratch driver doing what
  its `officialRun` did.
- Variants (the three last are scratch git worktrees under the session's scratchpad, removed
  afterwards; their `kpi.json`/`KPI_LOG.md` writes went away with them):
  - **merged**: this branch, all of TK3's repair on T02B's layout (at least 3 workers, never below
    the server's setting; `parallel_tuple_cost` 0.01; two-step date grouping; no row count for a
    sum).
  - **main a10c716**: main as merged, without TK3's additions (T02BS18's 3 workers only).
  - **merged, no parallel setting**: the merged tree with the workers and tuple-cost settings
    removed from `readSettings` (server default 2 workers, tuple cost 0.1); the two statement
    changes kept.
  - **merged, no tuple cost**: the merged tree without `parallel_tuple_cost` 0.01 (3 workers and
    the statement changes kept).

## (a) Merged tree, five official runs in a row (tag `TK3-merge`)

| run | list p95 (ms) | grouped total (ms) | status statement (ms) | month statement (ms) | load average |
| --- | --- | --- | --- | --- | --- |
| 1 | 37.8 | 596.9 | 596.9 | 441.7 | 0.97 |
| 2 | 37.7 | 593.1 | 593.1 | 449.6 | 1.4 |
| 3 | 37.4 | 590.4 | 590.4 | 444.1 | 1.5 |
| 4 | 39.1 | 594.7 | 594.7 | 466.1 | 1.57 |
| 5 | 39.3 | 591.7 | 591.7 | 452.3 | 1.62 |

All five met the target (list p95 at most 300 ms, grouped total at most 1,000 ms): grouped total
median 593.1 ms, max 596.9 ms, margin 403 ms; list p95 median 37.8 ms.

## (b) With and without TK3's pieces, interleaved

Order of the 18 runs: main, merged, no-parallel, no-parallel, merged, main, main, merged,
no-parallel, then no-tuple-cost, merged, main, main, merged, no-tuple-cost, no-tuple-cost, merged,
main.

| variant | runs | list p95 (ms) | grouped totals (ms) | median (ms) | max (ms) | status / month statement median (ms) |
| --- | --- | --- | --- | --- | --- | --- |
| merged, five in a row (a) | 5 | 37.4 to 39.3 | 596.9, 593.1, 590.4, 594.7, 591.7 | 593.1 | 596.9 | 593.1 / 449.6 |
| merged, interleaved | 6 | 37.9 to 44.2 | 644.8, 612.2, 598, 627, 623.5, 614.3 | 618.9 | 644.8 | 618.9 / 473.7 |
| main a10c716 (without TK3) | 6 | 36.9 to 43.5 | 676.2, 668.3, 682.7, 698.8, 692.1, 685.2 | 684.0 | 698.8 | 684.0 / 601.2 |
| merged, no parallel setting | 3 | 39.3 to 47.3 | 795.7, 789, 824.7 | 795.7 | 824.7 | 795.7 / 602.4 |
| merged, no tuple cost | 3 | 40.9 to 43.6 | 606.8, 610.5, 615.5 | 610.5 | 615.5 | 610.5 / 469.7 |

The grouped total is the slower of the two statements; in every run that is the status statement
(count and money sum by status).

## Verdict

TK3's repair is no longer needed to meet K3 on top of T02B: main as merged (T02BS18's three
workers alone) read 668 to 699 ms, every run within the 1,000 ms target with about 300 ms to
spare, and the merged tree reads 590 to 645 ms. The three workers are the largest single gain:
the merged tree without any parallel setting read 789 to 825 ms, still within the target today
but with the least margin, and TK3S01 measured the old statements at 2 workers at 911 to 1,084
ms. Both TK3 and T02B had added that setting, and the merge keeps it once. TK3's two statement
changes still help, and the difference repeats in every interleaved round. The two-step date grouping takes the month
statement from a median of 601 ms to 474 ms (about −21%). Not counting rows for a sum takes the
status statement, which decides the grouped total, from a median of 684 ms to 619 ms (about −10%).
`parallel_tuple_cost` 0.01 shows no measurable speed gain on top of three workers: 610.5 ms
without it against 618.9 ms with it, inside the spread. It is kept for the plan margin TK3S01
measured: at three workers the default tuple cost leaves the parallel plan only 1.7% cheaper than
the serial one, which ran about 2.4 s. It is not needed for speed. The verdict covers only this
machine and this data set: one session, about 15 minutes, no other load.

## After merging main again (7159fa5e, T07C)

Merge commit `4a9a244e`. T07C changed no file of `packages/records`; it added two tenant
migrations (`0720_comments`, `0721_activity`) and `packages/db/src/schema/tenant.ts`, which are on
the K3 path, so the five-run series was taken again on the same `erp_perf` (the first run applied
the two migrations), same driver, tag `TK3-merge2`, after `pnpm test:e2e`:

| run | list p95 (ms) | grouped total (ms) | status statement (ms) | month statement (ms) | load average |
| --- | --- | --- | --- | --- | --- |
| 1 | 39 | 612.8 | 612.8 | 469.5 | 2.1 |
| 2 | 38.4 | 598.5 | 598.5 | 463.8 | 2.09 |
| 3 | 39.7 | 600.2 | 600.2 | 456.9 | 1.96 |
| 4 | 38.7 | 603.9 | 603.9 | 463.1 | 1.99 |
| 5 | 38.9 | 599.5 | 599.5 | 461.6 | 1.89 |

All five met the target: grouped total median 600.2 ms, max 612.8 ms (margin 387 ms); list p95
38.4 to 39.7 ms. No change against the series before this merge (median 593.1 ms).

## index-plan-statements

Measured at the chain session's request. T07C reported 4 failures of
`packages/records/test/index-plan-statements.test.ts` in `pnpm test:legacy`. Every run below is
`vitest run` on that file alone, on the merged tree, with nothing else running.

| erp_test | layout | result |
| --- | --- | --- |
| accumulated, as found: 643 active and 6,452 closed tenants, 3,716 `record_index` rows, 621 `record_index_v2` rows | default (split) | pass, 22 of 22 |
| accumulated, as found | `RECORDS_TEST_LAYOUT=legacy ERP_CONTRACT=1` (as `pnpm test:legacy`), 3 runs | pass, 22 of 22 each time |
| fresh: `dropdb erp_test`, `pnpm db:setup`, `pnpm db:migrate --target test` (74 files) | default (split) | pass, 22 of 22 |
| fresh | legacy, as `pnpm test:legacy` | pass, 22 of 22 |

- **Result:** no failure reproduced. There are no failing test names to give.
- **Full `pnpm test:legacy` on the fresh `erp_test`:** the file passed there too. The one failure
  in that run was TK3's own plan check in `totals-k3-repair.test.ts` (below).
- **Reason, one line:** the stale-index-rows explanation is not confirmed on this machine. The
  file passes alone on both the accumulated and the fresh database, in both layouts. T07C's
  failure probably depends on what runs beside it (shared-table statistics, as below), not on
  stale rows.

## TK3's own check in the legacy run, fixed

The first full `pnpm test:legacy` failed 1 of 3,719 tests: `totals-k3-repair.test.ts > the K3
totals statements > read the stored date text, count no rows for a sum, and plan three parallel
workers`. The plan had no Gather: expected `[3]`, received `[]`.

- **Cause:** in the legacy layout every test tenant's rows share `tenant.records`. Other files'
  purged tenants leave it with hundreds of mostly empty pages. An `analyze` by a parallel file
  then recorded 769 pages and 97 live tuples. With those statistics, the cost of reading the pages
  outweighs the rows, so the serial plan wins.
- **Reproduced alone** with `analyze tenant.records` followed by the test.
- **Fix:** the stand-in for K3's table in that check also sets `seq_page_cost` to 0 for its
  EXPLAIN. K3's scan reads cached pages and is bound by the work per row (TK3S01). The assertion is
  unchanged: exactly 3 planned workers.
- **After the fix:** the test passes under the bad statistics. Full `pnpm test:legacy` passed
  3,719 of 3,719, exit 0.
- **Recorded in:** `docs/DECISIONS.md`, commit `964c54b4`.
