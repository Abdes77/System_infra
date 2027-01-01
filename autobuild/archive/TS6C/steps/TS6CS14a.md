# TS6CS14a · The job KPI measures its delay on an empty queue

## Outcome

The first acceptance run missed `kpi:jobs`: KJ2 p95 3.01 s against 3 s. A comparison with main (24 December, alternating rounds) shows that
this track did not slow jobs: on an empty queue main 1.313 s and the track 1.315 s (8 rounds each), whole runs main 1.38 to 2.61 s and the track 1.44 to 1.77 s (4 each).
The miss comes from the tool, on main as well: KJ1 kills the worker five times, which leaves 1,200 to 2,400 jobs queued twice; `measureKj1` stops as soon as every effect is
recorded, and the first events of KJ2 then wait behind those left-overs. KJ2 is defined as the delay of an event, not of an event behind the wreck of KJ1.

1. `tools/kpi/jobs.mjs`, `measureKj1`: after every run is recorded, wait until no job of KJ1 is left (no pointer of its topic in `jobs.due`, no job in state `created`, `retry` or
   `active` in `pgboss.job`), with a limit of 120 s that **fails** the KPI with a clear message when it is passed. Only then stop the worker and read KJ1's effects: that makes KJ1 stricter,
   since a duplicate that runs late is now counted.
2. Nothing else changes: no target, sample count, gap, kill, percentile or timeout.
3. A test beside the tool's own tests (`ls tools/kpi/test | grep -i job`) for the new wait: left-over jobs hold KJ2 back, and a queue that never empties fails. If the logic needs a small exported function for that, make one.
4. One line in docs/DECISIONS.md: the cause, the figures above, and that main has the same fault.

## Read

- tools/kpi/jobs.mjs: the header, `measureKj1`, `measureKj2`, `until`; its test
- docs/design/part-02.md: the lines that define KJ1 and KJ2 (`grep -n "KJ1\|KJ2"`)
- autobuild/steps/TS6C-common.md sections 1 and 3

## Owns

- tools/kpi/jobs.mjs, its test; docs/DECISIONS.md (added lines); autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance/** as `pnpm kpi:jobs` writes them

## Do not change

- packages/**, apps/**, every other tool

## Done when

- the test passes; `pnpm kpi:jobs --gate` (or the way tools/accept/suites.json calls it) runs **three times** in a row and every reading of KJ1, KJ2 and KJ3 stands in the report, whatever it is. A miss is reported, never run away.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0. The full verify is TS6CS14b's.
- the report has `Rule 14:`, `Decided:`, `Deviations:`, `UI:` and `Readings:`

## For the reviewer

- Does KJ2 still measure what the design says, and could the wait hide a real delay or a lost job? Is any reading easier to pass than before for a worker that is really slow?
