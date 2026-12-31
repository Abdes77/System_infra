# TINB2S17 · KINB1: the index-fill exception removed, the cause of the p95 rise found

## Outcome

TINB's ingest KPI (KINB1, `packages/server/test/inbox/kpi.test.ts`) holds without an exception
and its stored-record time is understood. `autobuild/SPEC.md`, must-close items 7 and 8;
requirement QINB.39.

1. **No exception (item 7).** Today the test lets `records.index.fill` end `again` (its 60-second
   rule after a publish, lines 164–172). Replace that with a test that waits for the fill to end
   `done`: register the fill job before `registerServerJobs()` with the seams of
   `registerRecordIndexFillJob(options)` (`packages/server/src/jobs/records-index-fill.ts`:
   `now`, `runMs`, `onRun`; the pattern of
   `packages/server/test/background/records-index-fill-support.ts` and `docs/DECISIONS.md` lines
   "T02BS13 …"), so the rule's clock is past 60 seconds in this test, and assert that **every**
   run of `runJobsUntilIdle` ends `done` (no job name excepted). The short form in `pnpm test`
   and the full form (`INBOX_KPI=1`) both assert it.
2. **The p95 rise (item 8).** After merging `main` the stored-record p95 rose from 2,305 ms
   (`autobuild/archive/TINB/reports/TINBS15.md`) to 4,305 ms (`docs/KPI_LOG.md`, row "TINB merge |
   KINB1"; commit `7eebfe14`). Find out why with measurements, not guesses: break the time from the
   webhook's answer to the stored record into its parts (wait in the queue, `inbox.ingest` runs and
   their record writes, other jobs run in the same `runJobsUntilIdle` loops such as
   `records.index.fill`, batch shape of the test), compare with the tree at TINB's acceptance
   (`git show 6f3f955e:<path>` for the TINB test and code) and `main`'s changes since
   (`git log 6f3f955e..9a883512 --stat` on `packages/records`, `packages/jobs`, `packages/server/src/jobs`).
   Print the breakdown from the full form (`KINB1 breakdown ...`), so a later rise shows its cause.
   If the cause is in this track's code or in the test's own setup (for example the batch waits for
   an unrelated job), repair it with a test; if it is in another part of `main` (the record store,
   the job runner), do not repair it there: write it under `For the chain session:` in the report.

Record: one `docs/DECISIONS.md` line `TINB2S17: KINB1 p95 cause: …` with the evidence (the two
breakdowns), and a `docs/KPI_LOG.md` row (added line) with the new full reading, step
`TINB2S17`. The targets stay: 0 lost, 0 duplicates, 0 in a wrong tenant, answer p95 ≤ 150 ms,
stored p95 ≤ 5 s. A target is never loosened and no wait is lengthened to hide a cost.

Reuse before port (rules 14 and 15): reuse the fill job's existing seams; nothing to port. Verify
time: the short form stays as fast as it is now (state both timings in the report).

Verify limit: this step's `pnpm verify` must finish within 900 s (`verify_timeout_s` of
`autobuild/plan.json`); never raise that or any other limit (a test's size, a timeout, a suite
limit). The report gives the duration of each new test file. The short form of `kpi.test.ts`
stays as fast as it is now: state both timings.

## Read

- `packages/server/test/inbox/kpi.test.ts` (whole), `packages/server/test/inbox/support.ts`
- `packages/server/src/jobs/records-index-fill.ts` lines 80–140; `packages/server/test/background/records-index-fill-support.ts` (helpers list)
- `autobuild/archive/TINB/reports/TINBS15.md` lines 40–60 and 105–125; `docs/KPI_LOG.md` (rows "KINB1")
- `packages/server/src/inbox/ingest.ts` lines 1–160 (the run's order)

## Owns

- `packages/server/test/inbox/kpi.test.ts`, `packages/server/test/inbox/support.ts`
- A repair in `packages/server/src/inbox/**` only when the cause is there, with its test
- `docs/DECISIONS.md`, `docs/KPI_LOG.md` (added lines), `autobuild/kpi.json` (if the measurement writes it)

## Do not change

- Every frozen file; `packages/records/**`, `packages/jobs/**`, `packages/server/src/jobs/**` (another part's code: report, do not repair); `tools/**`; `e2e/**`.

## Done when

- `pnpm verify` exits 0 within 900 s
- `pnpm test packages/server/test/inbox/kpi.test.ts` passes and `grep -n "outcome === 'again'" packages/server/test/inbox/kpi.test.ts` finds nothing
- `INBOX_KPI=1 pnpm test packages/server/test/inbox/kpi.test.ts` passes with the targets, printing the reading and the breakdown
- `docs/DECISIONS.md` and `docs/KPI_LOG.md` hold the `TINB2S17` lines
- the report gives both breakdowns, the cause, and what was repaired or handed to the chain session

## Out of scope

- The Meta ingest KPI (TINB2S06); changes to the record store or the job runner.

## For the reviewer

Check that no job outcome is excepted any more, that the seam does not change what the KPI
measures (the ingest's own time), that the cause is backed by the two breakdowns, and that no
target or timeout was loosened. A repair that duplicates existing code instead of reusing it is a
MUST finding (rule 15).
