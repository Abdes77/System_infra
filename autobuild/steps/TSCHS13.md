# TSCHS13 · Acceptance run of the track

## Outcome

The track meets "A track is finished when" of `autobuild/CHAIN.md` and every KPI of
`autobuild/SPEC.md` on this branch, and the readings are recorded. Run, and record:

1. `K4_STEP=TSCHS13 pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,egress:attacks,connectors:leak,kpi:k1,kpi:k2,kpi:k4 --strict`
   (long: run it in the background and wait). K1: 0 leaks, `tenant tables covered n of n` with
   `schedule_settings` and `schedule_holds`, the nine `schedule.*` procedures, the two schedule
   jobs; `k1.mjs` counts no routes or platform tables, so the route
   `POST /api/schedule/hooks/calendly/<key>` and `platform.schedule_hook_routes` are proven by
   `TSCH attack 1:` to `6:` of `packages/server/test/isolation/schedule.test.ts` (name them in the
   report). K2: 100 % with `part-37.test.ts`. K4: passes with tenant `3720`, `3721`, `3723` and
   platform `3722` (and any `372x` TSCHS12 added).
2. `K3_STEP=TSCHS13 K5_STEP=TSCHS13 K6_STEP=TSCHS13 pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`:
   not worse than `main` (a K3 reading without a ready record index is "not measured", never a
   reading).
3. KS1: `pnpm test packages/scheduling` (the source's cases and the DST cases, 0 differences).
   KS2: `pnpm test packages/server/test/schedule/book.test.ts` (the `KS2` case: 10 bookings, 0
   overlaps).
4. `git diff --stat origin/main -- e2e` is empty (no browser test added; the 2,100 s cap untouched).
5. The latest GitHub `e2e` run: `gh api "repos/Abdes77/System_infra/actions/runs?branch=main&per_page=5"`
   and its jobs; write what it says (or that GitHub started no jobs) in the report.
6. `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/findings.mjs --schema` exit 0;
   no finding of the track open at high.
7. Each independent review happened: `autobuild/reports/<id>.review.md` exists and is not empty
   for TSCHS03, TSCHS04, TSCHS07, TSCHS09, TSCHS12, and `autobuild/FABLE_OWED.md` names each of them.
8. Each requirement of `autobuild/SPEC.md` (Q37.30 to Q37.40): one line in the report naming the
   test or file that proves it.

Write each reading, with target and verdict, as rows of `docs/KPI_LOG.md` (added lines only). A
missed KPI target is reported, not hidden, and does not stop the documents step. A failure caused
by this track's isolation, permission, route or migration code is **not** repaired here (those
paths are protected for this step): record it as an open finding in `docs/security/findings.json`
with its `docs/HUMAN_TODO.md` item and report the step as not done. Other repairs (a flaky wait in
a test of this track) are made with a test. `pnpm verify` may run long; never raise a time limit.

## Reuse before port

Owner rule of 15 December 2026 (builder rule 15, `autobuild/CHAIN.md` "Reuse before port"):
before writing anything, look on main (this branch) for what already does it and reuse or extend
it; port from the source only what is missing; never write a second copy. A piece you drop or
shrink because main has it gets a line at the end of `docs/DECISIONS.md`:
`TSCHS13: reuse existing <thing> instead of port` (short reason). Reviewers treat a duplicate of
existing code as a MUST finding.

## Read

- `autobuild/CHAIN.md` "A track is finished when"; `autobuild/SPEC.md` "Requirements", "KPIs of this track"
- `tools/accept/run.mjs` lines 1–30 (options)

## Owns

- `docs/KPI_LOG.md` (lines); `autobuild/kpi.json` (written by the measurements); small repairs of
  this track's tests; `docs/security/findings.json`, `findings.lock.json`, `docs/HUMAN_TODO.md` (open findings only)

## Do not change

- Every frozen file; `tools/accept/**`, `tools/kpi/**`, `tools/checks/**`, `playwright*.ts`, `e2e/**`;
  the attack and matrix tests of TSCHS11; `packages/server/src/schedule/**`,
  `packages/server/src/binding/**`, `packages/server/src/routes/schedule-hooks.ts`,
  `packages/server/src/procedures/schedule.ts`, `packages/server/src/connectors/**`,
  `packages/egress/src/**`, `packages/db/migrations/**`.

## Done when

- `pnpm verify` exits 0 (run it in the background)
- the accept command of item 1 exits 0
- KS1 and KS2 pass; `git diff --stat origin/main -- e2e` prints nothing
- `node tools/checks/frozen.mjs --reviewed` exits 0; every review report of item 7 exists
- the report has the readings of K1–K7, KS1, KS2, the GitHub `e2e` run, and the requirement lines

## Out of scope

- The documents (TSCHS14); merging `main` (the closing of the track session).
