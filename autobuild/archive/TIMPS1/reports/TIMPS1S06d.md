STATUS: DONE

# TIMPS1S06d: collecting files, and looking at a table

Built: the collector of `files` and the reader `tables` (`packages/server/src/intake/collect.ts`), which key a table gets (`placeOf`, `takenAt`, `replacedBy` in `intake/stage.ts`), `nextSource` and `getTable` (`intake/store.ts`), the procedure `intake.tables.get` (contract and server).

## Done when

1. `pnpm test packages/server/test/intake/collect.test.ts`: 47 of 47 passed (17 s in the full run). It covers each case the brief lists; the files are fixtures of `@erp/intake-files` or made with its makers. Some of the refusal codes are reached by a test that lowers the reader's limit further, so that the file stays small.
2. `ERP_SLOW_TESTS=1 pnpm exec vitest run packages/server/test/intake/collect.slow.test.ts`: exit 0, 6 of 6 passed. Output under `Staging:` and `Memory:`. The hash and count after 20 kills equal those of the run that was not killed.
3. `node autobuild/steps/timps1-gate.mjs cases 1 11`: `timps1-gate cases: ok`, exit 0.
4. `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/jobs.test.ts packages/api-contract packages/server/test/billing-stage`, run together with `collect.test.ts`, `isolation/intake.test.ts` and `collect-job.test.ts`: exit 0, 19 files, 1,304 tests passed.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (`verify: ok`). `check` ran before the last change to the slow test; the full run below ran all three again.
6. `Staging:`, `Memory:` and `Verify:` are below.

Verify: exit 0 in 1451 s

That is the run after the review (65,843 tests passed). Before it, my own second full run took 1488 s (1,638 files passed, 26 skipped; 65,839 tests passed). The first ended with exit 1 after 2,043 s, with one failure: `packages/server-admin/test/restore/source.test.ts`, its `beforeAll` over 120 s; the file passed alone right after (9 of 9, 23 s). Probable cause, not proven: that hook copies the whole local test database, which had grown to 3,068 MB, 1,550 MB of it `tenant.intake_rows`, mostly left by my own slow runs. So:
- the slow test now deletes its rows and vacuums the table (72 MB after a run);
- I compacted five tables of the local `erp_test` with `vacuum full` (930 MB after it, no data removed), before the second run. A machine whose test database is large for other reasons may still see this time-out.

Added to verify: 17.4 s

`timps1-gate fences`: ok.

Staging: 250,000 rows of 10 columns as TWO workbooks of 125,000 rows (one file may hold 1,500,000 cells), through upload link, scan and job: 16.5 s of job time (target 600 s), 2 slices, 59 commits; `intake_rows` 59 MB and its indexes 16 MB; peak of the test process 525 MB, 430 MB before the collect. The same collect killed at 20 seeded points (seed 20261223): 95.1 s in 22 runs, same rows and hash. The slices are called directly, one after the other, so the waits of the queue are not in the figure.

## Memory

Memory: largest slice 9,643 ms (limit 18 s), highest rise 201 MB, highest peak of the test process 936 MB, which includes what making the files left in it.

Through the collector, largest file of each shape within the limits (last run):

| Shape | Longest slice | Peak | Before |
| --- | --- | --- | --- |
| long, 75,000 x 20 | 8,347 ms | 587 MB | 416 MB |
| wide, 3,000 x 500 | 8,407 ms | 671 MB | 499 MB |
| shared strings, 75,000 x 20 | 7,625 ms | 773 MB | 716 MB |
| zip of 10 workbooks, 1,500,000 cells | 9,643 ms | 809 MB | 718 MB |
| 99 MB of text in a zip | 5,712 ms | 936 MB | 735 MB |

The rises are lower bounds: memory the process already held can be used again without showing. The limits were therefore taken from the reader alone, each file in a process of its own:

| File | Time | Rise |
| --- | --- | --- |
| workbook 75,000 x 20 (1.5 M cells) | 6.3 s | 156 MB |
| workbook 250,000 x 6 (1.5 M) | 5.9 s | 180 MB |
| workbook 125,000 x 20 (2.5 M) | 9.9 s | 258 MB |
| workbook 250,000 x 10 (2.5 M) | 10.8 s | 260 MB |
| zip of long texts, 100 / 150 / 200 MB unpacked | not noted | 356 / 514 / 660 MB |

Limits from this, one constant each in `collect.ts`: `READ_MAX_CELLS` 1,500,000; `READ_MAX_UNPACKED_BYTES` 100,000,000; `PAGE_BYTES` 5,000,000 (10.5 MB of short cells took 1.5 s in a transaction of 5 s); `ROW_MAX_BYTES` 50,000,000 (2.4 s; 148 MB took 6.9 s). All times are of this machine (4 cores, 16 GB); a worker with one core was not measured.

## What the person sees when a table took another's key

`december.csv` with the columns of `november` replaces that table: it is shown as "december", its key stays `november`. If a later `december.csv` has other columns, neither its name nor its columns find the old table, so it becomes a second table with the key `december`, and the old one stays beside it, also shown as "december", until it is removed.

## Seen, not changed

- Tables of a removed or failed file count towards the limits of the project until the daily sweep empties them, so a replacement near the limit can be refused until then.
- Two workbooks collected at different times, both with a sheet `Sheet1`, replace each other's table: the design makes the name the key.
- Reading a file blocks its process for up to several seconds (no child process, as the brief says).
- `autobuild/FINDINGS.md`, TIMPS1-F1: the gap to the design's limits (5,000,000 cells, 500 MB), for the owner.

Deviations:
- One refusal the brief does not name: `row_too_large`, for a row no commit could write.
- `tables.get` cuts a shown cell at 500 characters and gives no rows unless asked.
- Choices are in `docs/DECISIONS.md`, nine `TIMPS1S06d` lines.

Rule 14: nothing searched, the step has no generic piece. Used: `readSource` of `@erp/intake-files`, `restore` of the CSV import, the fixtures and makers of `@erp/intake-files`.

Rule 16, for `autobuild/UI_DEFERRED.md`: TIMPS1, TIMPS1S06d: a view of one table of an import project (columns, what they hold, first 20 rows) and of the files with their error codes and notices; calls `intake.tables.get` and `intake.projects.get`. The new codes (`row_too_large`, `reader_missing`, `too_many_cells` and the reader's others, `characters_removed`, `more_notices`) need catalog text there.

Skipped: none.
