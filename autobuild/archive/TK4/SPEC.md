# Spec of track TK4: an upgrade loses no queued job (K4 on main)

A repair track of priority 1, part 0, started on 8 December 2026 from track T14R's closing
report (`docs/BUILD_REPORT.md`, section T14R, "K4 after the third merge of main", and rows
`T14R-merge3` of `docs/KPI_LOG.md`, on branch `claude/final-build-t14r` and, once T14R is
merged, on main). It needs no other track. Step ids `TK4S01`…; requirement ids `QK4.<n>`;
migrations, if any, in part 0's block (`0080` to `0089`).

## The finding

`pnpm kpi:k4` (the upgrade rehearsal, `tools/rehearse/upgrade.mjs`) misses its gate about half
the time on main itself: no request fails, but jobs are lost. On one machine, alternating runs:
main lost 166, 162, 14 and 0 jobs. The lost jobs are `interactive` jobs of tenant acme still in
state `created` when the rehearsal's 90-second drain ends: two of the three load users write to
acme (about 12 events a second); the worker drained that tenant at about 5 jobs a second (a job
ran in about 25 ms; the wait before it grew from 1 s to 95 s during the load). The per-tenant
queue limits are in `packages/db/src/queue.ts`. Request latency p50 is 2 to 3.5 s on main
because the open-loop load keeps all 128 sockets of API A busy while build B is built beside it.

## Requirements

- **QK4.1 Find the cause, measured.** Read `packages/db/src/queue.ts`, the worker of T02A
  (`docs/design/part-02.md`, `autobuild/archive/T02A/`), `tools/rehearse/upgrade.mjs` and
  `tools/kpi/` (how K4 counts "lost": a job never run, or a job not run by the end of the
  drain). Decide with numbers whether the worker is too slow per tenant (the per-tenant limit
  or concurrency starves one busy tenant), or the rehearsal's drain ends too early for the load
  it creates, or both. Record the measurements in the step report.
- **QK4.2 Repair the cause, never the check.** If the worker cannot keep up with one busy
  tenant at the rehearsal's load, fix the worker (per-tenant fairness that still serves a busy
  tenant at the rate it produces, within the limits design part 2 and S4 allow). The 90-second
  drain, the load, the 5,000-request floor and the "0 jobs lost, 0 run twice" rule of K4 are not
  loosened. If the reading shows the rehearsal counts as lost a job that is merely late and
  later runs exactly once, changing how K4 counts is a change to a check: only with a written
  reason in `docs/DECISIONS.md`, an independent review, and the owner's rule that checks are
  never weakened honoured (a late job that still runs once inside the drain is the target).
- **QK4.3 Stable.** `pnpm kpi:k4 --gate` passes 5 runs in a row on one machine, with the run
  readings (requests, failed, jobs lost, jobs run twice, latency) in `docs/KPI_LOG.md`.
- **QK4.4 Request latency during the switch** is reported, and if the p50 of several seconds
  comes from the rehearsal's own open-loop load rather than the app, say so with numbers; do not
  change the load to hide it.
- **QK4.5 The flaky tests seen by T14R and T10C**, if they touch this area, are noted in the
  report: `packages/db/test/ping.test.ts` (timeout race). Repair it if it is in the queue or db
  package you change, by making it deterministic, never by a longer timeout or a retry.
- **QK4.6 The flaky browser test `e2e/blocks-actions.spec.ts:61`** (added by the chain session,
  priority 1; it failed in two track closings). Track T15T found the cause: the list shows the
  new row optimistically before `records.create` has committed, and the test then calls
  `records.list`. The test waits until the save has committed (the create response or a
  committed marker) before it calls `records.list`, never with a longer timeout or a retry, and
  passes many runs in a row.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K4 | 0 failed of at least 5,000 requests, 0 jobs lost, 0 run twice, 5 runs in a row on the same code | `pnpm kpi:k4 --gate` |
| K1, K2 | 0 leaks, 100 % (if the worker changes) | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| KJ1 to KJ3 | not worse than on main: KJ1 0 lost, 0 twice; KJ2 and KJ3 at target and each p95 at most the worst unchanged-code p95 (rows T02AS18, T02A, TK4S01 of `docs/KPI_LOG.md`) + 0.25 s (rule set at plan review round 1) | `pnpm kpi:jobs --gate` |

## What changes for people using the app

Nothing visible; an upgrade during busy work no longer leaves background work undone.

## Out of scope

Anything else in the worker, the queue or the rehearsal; other browser tests than the one of QK4.6.

## Step outline

Revised by the planning agent after plan review round 1 (`autobuild/PLAN_REVIEW.md`):

1. `TK4S01` (opus, high, no review): measure and find the cause (QK4.1), and the latency (QK4.4);
   two job KPI baseline runs on the unchanged code.
2. `TK4S02` (opus, high, opus review): the reproducing test from those numbers (a busy tenant at
   the rehearsal's rate drained within the window, a backlog, an idle worker), frozen for TK4S03.
3. `TK4S03` (opus, high, independent review on fable at high): the repair (QK4.2), with the job
   KPIs and K4 five runs in a row on the same code in its checks (QK4.3).
4. `TK4S04` (opus, medium, opus review): QK4.5, the ping test, if the track changed the db package.
5. `TK4S05` (opus, medium, opus review): QK4.6, the browser test of the actions block.
6. `TK4S06` (sonnet, medium, no review): acceptance (QK4.3, QK4.4, `pnpm verify`,
   `pnpm test:e2e`, K1, K2, the job KPIs).
7. `TK4S07` (sonnet, medium, opus review): the documents (`docs/BUILD_REPORT.md` section of this
   track, `docs/ARCHITECTURE.md` lines as needed; `docs/KPI_LOG.md` rows are written by the
   measurements).
