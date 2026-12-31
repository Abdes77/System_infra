No changes needed.

Checked:

- **The wait.** `KJ1_LEFT_SQL` reads pointers and jobs in one snapshot, so a pointer that is becoming a job is always seen as
  one or the other. A job of a killed worker stays `active` for at most 30 s (`JOB_EXPIRE_SECONDS`), well inside the 120 s.
  Past the limit the tool throws and exits 1 with or without `--gate`, records no reading and stops its worker.
- **Does KJ2 still measure what the design says?** Yes: commit to handler start, 500 events, 100 ms apart, one fresh worker.
  Targets, counts, gaps, kills, percentile and the existing timeouts are unchanged in the diff.
- **Can the wait hide a lost job?** No. Loss is judged by the same `finished()` and `kj1Reading` as before, and a KJ1 that
  lost a run skips the wait and misses.
- **Is a reading easier for a slow worker?** Only KJ2, and only by KJ1's left-overs, as the brief intends. A worker slow to
  clear those passes up to 120 s; the time is in KJ1's detail, not judged. KJ1 is stricter.
- **Whole flow, run by the reviewer** with `KJ_PROBE=unsafe pnpm kpi:jobs --gate` (records nothing): the wait took 4.42 s for
  2,464 left-over jobs, KJ1 then reported 22 effects twice and missed, exit 1. So double effects are still found after the
  wait. In that run KJ2 p95 was 1.29 s and KJ3 p95 1.39 s.
- **The tests prove something.** Dropping `retry` from the SQL, or the pointers from the end condition, each fails one test
  (both edits undone). The place of the wait in `measureKj1` has no unit test; the run above and the builder's logs show it.
- **Readings.** The three runs in the builder's report match their logs (`.tmp/kpi-jobs-1..3.log`), `docs/KPI_LOG.md` and, for
  the last run, `autobuild/kpi.json`. The cause and the comparison with main in `docs/DECISIONS.md` are the brief's figures;
  neither the builder nor this review measured them again.
- **Scope.** Only owned files changed; no frozen contract file, no copied file, no secret.

Commands: `pnpm exec vitest run tools/kpi/test/jobs.test.ts` 20 passed; `node tools/verify.mjs --only typecheck`, `--only lint`,
`--only check` exit 0, 0, 0. The full `pnpm verify` was not run: the brief leaves it to TS6CS14b. The normal `pnpm kpi:jobs`
was not run again, so that no fourth set of readings is recorded.
