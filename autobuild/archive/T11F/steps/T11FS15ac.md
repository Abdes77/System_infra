# T11FS15ac · Saves stay fast while an old month is copied and dropped (KL5): find the cause, repair it

## Why this step exists

KL5: 0 failed of at least 5,000 requests and no save over 500 ms during the drop (`pnpm rehearse:archive`).
Readings since the merge of main: 668, 328, 141, 296, 292, 796, 347, 468 (T11FS14a), 1,950 with one failed
request, 565 (T11FS15a). So it is met often and not every time. What is known:
- not the drop's lock order: with a probe on `pg_locks` the drop asks for its first lock only in the last 53 to
  106 ms of its window and no lock wait was over 41 ms (T11FS14a review);
- saves are already slow while the month is copied (p95 about 1.1 to 1.2 s in a run that passed), and a save
  that began before the drop and ends in its window counts;
- in the reading of 1,950 ms the whole load was slow (median 561 ms against 78 ms);
- before the merge of main (commit 20cb8bd3f) the builder read 151 to 412 ms five times, a reviewer one miss
  (522 ms) in five. Whether the merge made it slower was not measured.

## Outcome

1. **The cause, with numbers.** Measure in a scratch copy, with nothing of it left in the tree:
   - the same rehearsal on 20cb8bd3f and on HEAD in turn (a `git worktree` outside the repository, removed
     afterwards), at least five each, so a change by the merge is seen or ruled out;
   - who uses the 4 processors and the disk while saves are slow (the API, the worker and its jobs, the tick
     with the copy, PostgreSQL's processes, the load itself, the start of `pnpm db:parts`), and what a slow
     save waits for (`pg_stat_activity` wait events, the event loop of the API).
2. **The repair, in the product, where the product is the cause.** For example: the archive copy works
   steadily instead of flat out (a short rest between tenants or pages in proportion to the work done, bounded
   so a run of 1,000 tenants still ends within a few ticks), fewer round trips per tenant, a cheaper query, or
   whatever the merge made slower. One slow neighbour must not take the database from the saves.
3. **A test in `pnpm verify`** for what you changed, which fails on the old code and does not measure time
   on the clock.
4. If the cause is proven to lie outside the product (the 4 processors shared by the load, the API, the
   worker and the database, or the start of the command), do not bend the product or the tool to it: write
   the proof and end with `KL5 verdict: missed`. That is an honest result of this step, not a failure.

**Must stay true:** the copy's files, counts, lease, cursor and resume; the budget of the tick and the share
other parts get; every point of "Must stay true" in `autobuild/steps/T11FS14a.md`; the target of 500 ms and
what `tools/rehearse/**` and `tools/kpi/**` measure.

## Read

- `autobuild/reports/T11FS14a.review.md`, `autobuild/reports/T11FS15a.md` (finding 2)
- `packages/server-admin/src/lifecycle/archive.ts`, `retained.ts`, `writer.ts`, `tick.ts`
- `tools/rehearse/upgrade.mjs` lines 1440-1720, `tools/rehearse/load.mjs`

## Owns

- `packages/server-admin/src/lifecycle/**` and its tests, `packages/db/src/dated-parts.ts`,
  `packages/db/src/archive-drop.ts` and `packages/db/test/lifecycle/**`, `tools/db/**` (how the command
  starts), `autobuild/kpi.json`, `docs/KPI_LOG.md`, `docs/DECISIONS.md` (lines appended). A cause in another
  package is described under `Findings:` with its numbers and not repaired here.

## Do not change

- `tools/rehearse/**`, `tools/kpi/**`, `tools/perf/**`, `tools/accept/**`, migrations, contracts, `e2e/**`.

## Done when

- after the last code change `pnpm rehearse:archive` ran at least **eight times in a row** (about 4 min each),
  every reading is in the report, none left out
- the report has one line `KL5 verdict: met` (all of those met it; the gate runs it three times more) or
  `KL5 verdict: missed` (with `<met> of <runs>`, the longest saves and the proof of the cause)
- `pnpm verify` exits 0, `ERP_SLOW_TESTS=1 pnpm test packages/db/test/lifecycle packages/server-admin/test/lifecycle` passes
- the line `- T11FS15ac: ...` of `docs/DECISIONS.md` says cause, repair and verdict

## Review (independent)

Opus at high, by an agent that did not see the work: the numbers support the cause, the copy still copies every
row once under stop, resume and a lost lease, no reading was left out, the verdict matches the readings, no
worktree or probe is left.

Rules: builder rule 14 does not apply. Work on this for at most about four hours, then report what stands.

**Processes.** Never start `pnpm verify` or a test run in the background; a call that the tool moves to the
background at 600 s is waited for. Before you write the report, `ps -ef | grep -c "[v]itest"` must print 0.

**pnpm verify (owner rule of 18 December 2026).** This machine runs `pnpm verify` in about 1,700 s, over the
gate's 1,000 s limit, so the gate does not run it again: run `pnpm verify` once in the foreground after your
last code change and before the report, and give its exit code and time in the report. The gate checks that
`.tmp/verify/vitest.json` from that run passed and is newer than the step base, and runs
`pnpm typecheck && pnpm lint && pnpm check`. A test that fails is yours to fix; only the time may be over
1,000 s. A test outside this step that fails once (for example `packages/server/test/connectors/call.test.ts`,
deadlock `40P01`, a known flake of `autobuild/FINDINGS.md`): run verify again once and say so in the report.
**The reviewer too:** after its last fix, and even with no fix, the reviewer runs `pnpm verify` once in the
foreground, because the gate reads `.tmp/verify/vitest.json` and needs it newer than the builder's commit.
