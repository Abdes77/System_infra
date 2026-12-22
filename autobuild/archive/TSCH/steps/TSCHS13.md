# TSCHS13 · Acceptance run of the track

## Outcome

The track meets "A track is finished when" of `autobuild/CHAIN.md` and every KPI of
`autobuild/SPEC.md` on this branch, and the readings are recorded. Run, and record:

1. `K4_STEP=TSCHS13 pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,egress:attacks,connectors:leak,kpi:k1,kpi:k2,kpi:k4 --strict`
   (long: run it in the background and wait; it includes `pnpm verify`). K1: 0 leaks, `tenant
   tables covered n of n` with `schedule_settings`, `schedule_holds` and `schedule_calendly`, the nine `schedule.*` procedures, the two schedule
   jobs; `k1.mjs` counts no routes or platform tables, so the route
   `POST /api/schedule/hooks/calendly/<key>` and `platform.schedule_hook_routes` are proven by
   `TSCH attack 1:` to `6:` of `packages/server/test/isolation/schedule.test.ts` (name them in the
   report). K2: 100 % with `part-37.test.ts`. K4: passes with tenant `3720`, `3721`, `3723`,
   `3724` and platform `3722` (and any `372x` TSCHS12 added).
2. `K3_STEP=TSCHS13 K5_STEP=TSCHS13 K6_STEP=TSCHS13 pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`:
   not worse than `main` (a K3 reading without a ready record index is "not measured", never a
   reading).
3. KS1: `pnpm test packages/scheduling` (the source's cases and the DST cases, 0 differences).
   KS2: `pnpm test packages/server/test/schedule/book.test.ts` (the `KS2` case: 10 bookings, 0
   overlaps).
4. `git diff --stat origin/main...HEAD -- e2e` is empty (no browser test added; the 2,100 s cap
   untouched), and `git diff --stat origin/main...HEAD -- apps packages/blocks packages/blocks-staff
   packages/ui packages/builder` is empty (no screen).
5. The latest GitHub `e2e` run: `gh api "repos/Abdes77/System_infra/actions/runs?branch=main&per_page=5"`
   and its jobs; write what it says (or that GitHub started no jobs) in the report.
6. `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/findings.mjs --schema` exit 0;
   no finding of the track open at high.
7. Each independent review happened: `autobuild/reports/<id>.review.md` exists and is not empty
   for TSCHS03a, TSCHS03b, TSCHS04a, TSCHS07a, TSCHS07b, TSCHS09, TSCHS12, and
   `autobuild/FABLE_OWED.md` names each of them.
8. Each requirement of `autobuild/SPEC.md` (Q37.30 to Q37.40): one line in the report naming the
   test or file that proves it. Q37.35 as changed by the plan review is proven by KS2, the race
   cases of `packages/server/test/schedule/book.test.ts` and `TSCH attack 8`.

Write each reading, with target and verdict, as rows of `docs/KPI_LOG.md` (added lines only). A
missed KPI target is reported, not hidden, and does not stop the documents step. This step
repairs nothing: every code and test path of the track is protected. A failure is recorded:
a security cause (isolation, permission, route, migration) as an open finding in
`docs/security/findings.json` with its `docs/HUMAN_TODO.md` item, anything else (a flaky test
included) in the report with the failing command and output; the step is then reported as not
done. `pnpm verify` may run long; never raise a time limit.

## Read

- `autobuild/CHAIN.md` "A track is finished when"; `autobuild/SPEC.md` "Requirements", "KPIs of this track"
- `tools/accept/run.mjs` lines 1–30 (options)

## Owns

- `docs/KPI_LOG.md` (lines); `autobuild/kpi.json` and `docs/acceptance/suites.json` (as the measurements write them)
- `docs/security/findings.json`, `findings.lock.json`, `docs/HUMAN_TODO.md` (open findings only)

## Do not change

- Every frozen file; `tools/accept/**`, `tools/kpi/**`, `tools/checks/**`, `playwright*.ts`, `e2e/**`;
  `packages/server/src/**`, `packages/server/test/schedule/**`,
  `packages/server/test/procedures/schedule.test.ts`, `packages/server/test/isolation/schedule.test.ts`,
  `packages/scheduling/**`, `packages/db/test/schedule-tables.test.ts`, `schedule-routes.test.ts`,
  `packages/permissions/test/matrix/part-37*.ts`, `packages/egress/src/**`,
  `packages/db/migrations/**`, `templates/**`.

## Done when

- the accept command of item 1 exits 0 (it runs `pnpm verify`)
- KS1 and KS2 pass; both `git diff --stat` commands of item 4 print nothing
- `node tools/checks/frozen.mjs --reviewed` exits 0; every review report of item 7 exists
- the report has the readings of K1–K7, KS1, KS2, the GitHub `e2e` run, and the requirement lines

## Out of scope

- The documents (TSCHS14); merging `main` (the closing of the track session).
