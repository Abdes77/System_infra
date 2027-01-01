STATUS: DONE

# TIMPSS10: Exactly once, and speed

Three seeds of 100 stops each left the same as a load nobody stopped: 0 records twice, 0 lost. A trial of the full size loaded 100,000 records in 16.5 minutes, after a preview of 11 seconds. The measurement that counts is the detached run started after this report; its lines `KIMP4:` and `KIMP5:` are written below by the gate.

One interface of the brief is missing: `KIMP4_SEED` (see Deviations).

## Done when

**1. `pnpm test packages/server/test/intake`**: exit 0, `Test Files 139 passed (139)`, `Tests 7658 passed (7658)`, 484 s.

**2. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each.

**3. `node autobuild/steps/timps-gate.mjs owns TIMPSS10`**: `timps-gate owns: ok`.

**4. KIMP4 and KIMP5 detached**: started as the last act, after this report.

Beside these: `pnpm test tools/kpi/test/intake-load.test.ts`: 21 passed.

## KIMP4: `load-once.slow.test.ts`

- **The load.** 5,000 rows of three tables: 3,334 new and 1,666 updates, then a second pass of 1,000 rows. 21 commits are the load's own, 71 those of T06C's imports, 6,000 write a row.
- **A stop** is an error at a commit: before the transaction, inside it (rolled back), or after it landed. The real queue then runs the job again. The seed draws 35 stops at new rows, 30 at updates, 22 at the import's own commits and 13 at the load's own.
- **What is compared**, by the place of a row in the source, each load in a workspace of its own: every record with values, references and version; every link; every ledger row with its state and how often the history holds its command id; all imports with counts and errors; what the settling commits say they settled; counts and sums of the run; the notice. Then the same file is previewed again and every row must be `unchanged`.
- The load without stops is held against the source itself.

| Seed | Stops | Before / inside / after | Seconds of the load | Differences |
| --- | --- | --- | --- | --- |
| 1 | 100 | 38 / 25 / 37 | 46 | 0 |
| 2 | 100 | 35 / 31 / 34 | 48 | 0 |
| 3 | 100 | 33 / 33 / 34 | 46 | 0 |

The whole file takes 250 s (limit 40 minutes). One seed alone: add `-t 'seed 1'`.

**Faults planted**, each in a temporary copy of the test that replaced one function, now deleted. Both ran with seed 1, before the assertions got their present order:

| Fault | Red |
| --- | --- |
| A settle lost (`settleImport` answers `done` and settles nothing, some of the time) | seed 1, 1 difference: the row of the run. Records, links and ledger were the same at the end, by reading because the end of a load settles what is left |
| A batch handed over twice with new command ids | seed 1, 691 differences |

Limits: a stop is a thrown error, not a killed process, so what a process keeps in memory survives it. A job is stopped at most four times in a row: the queue gives it five runs, and a load whose fifth fails has ended `internal`. T06C's job runs in slices of 100 rows here, so that its commits of progress are among the stops.

## KIMP5: `tools/kpi/intake-load.mjs`

`pnpm kpi:intake [--print] [--gate] [--step <id>] [--records <n>]`. It has its own database, the product's own worker with every job, and the CRM template: 20,000 companies (5,000 with a company above them), 50,000 contacts, 30,000 deals with money in EUR and SEK. Both times run from before the API call to the end seen in the database, waiting in the queue included. Every record, reference and sum is then checked in the database; a wrong one is no reading.

Trials:

| Records | Load | Preview | Staged rows | First / second preview |
| --- | --- | --- | --- | --- |
| 1,000 | 25 s | 1.8 s | 2,500 | 2.1 / 2.1 s |
| 10,000 | 105.5 s | 2.6 s | 25,000 | 4.2 / 3.9 s |
| 100,000 | 991 s (16.5 min) | 10.7 s | 250,000 | 25.9 / 32 s |

- Of the 991 s: prepare 30, T06C's job 766, settle 192, verify 3. 353 s of all that is waiting in the queue, which looks for a job every 2 seconds.
- In the second preview of 250,000 rows no transaction took over 2.5 s, no run failed. That worker had a limit of 5 s; the product logs what takes more than half of the limit. I tried the detection with a limit of 60 ms: it reported 44 ms.
- KIMP4 seeds: 1, 2, 3.

What it does not count:
- **The disk.** PostgreSQL on this machine runs with `fsync` and `synchronous_commit` off, so no commit waits for the disk. A production database will be slower; by how much was not measured. The detail names both settings.
- Reading the files and the proposal: the rows are put into staging with SQL.
- Another workspace at work at the same time, and a database across a network.

`estimatedSeconds`: the constant is now 100 rows a second, from the full trial (it was 28). On a slower database it says too little.

No repair of the load was needed.

Outside Owns: packages/server/src/intake/preview-read.ts, `LOAD_ROWS_PER_SECOND` takes the measured number, as the brief asks
Outside Owns: tools/kpi/test/intake-load.test.ts, tests of the new tool, as every KPI tool has them

Deviations:
- **`KIMP4_SEED=<n>` is not built.** `pnpm check` (env-example) wants every variable a test reads in `.env.example`, and the gate says that file belongs to TIMPSS12a: "Change nothing there". A form the check does not see would have gone round it. The three seeds run alone with `-t 'seed <n>'`; another seed needs a change of `SEEDS`. To build it: the line `KIMP4_SEED=` in `.env.example`, and in the test `const SEEDS = process.env.KIMP4_SEED ? [Number(process.env.KIMP4_SEED)] : [1, 2, 3];`.
- The project of 250,000 rows is in the same workspace as the 100,000 records, not in an empty one.

Skipped: none; no live check belongs to this step.

For S13a: `tools/test/count-baseline.json` gets `tools/kpi/test/intake-load.test.ts` with 21 tests (the slow file is not in the normal run). ARCHITECTURE: the row of `pnpm kpi:intake` in the KPI table. DECISIONS: the constant of 100 rows a second and where it comes from.

`packages/server/test/intake/zz-review.test.ts`, the scratch file of S10b's review, is still in the tree. It waits for a person, so I left it; its tests are in the counts above.

Existing code (rule 14): nothing searched, nothing copied; the step measures this platform's own parts. Reused: the way `load.test.ts` watches commits, `limits.mjs` builds its database, `logRow`, `writeReading`.

NOT FROM BLOCKS: none, no screen.
Tenants: 99 -> 99
KIMP4: exit 0 in 238 s
KIMP5: exit 0 in 1026 s, pass: 100000 records (5000 written twice for their own reference): load 15.9 min (953.8 s, 104.8 records a second), preview 0.17 min (10.4 s); of the load prepare 28.2 s, import 734.1 s, settle 189.7 s, verify 1.6 s, of all that 356.1 s waiting in the queue; 0 runs of jobs failed; 250000 staged rows: first preview 25.4 s, second 25.7 s, no transaction over 2500 ms, 0 runs failed; 4 CPUs (Intel(R) Xeon(R) Processor @ 2.30GHz), PostgreSQL fsync off, synchronous_commit off
