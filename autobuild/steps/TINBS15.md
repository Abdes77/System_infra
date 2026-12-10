# TINBS15 · Acceptance run of the track

## Outcome

The track meets "A track is finished when" of `autobuild/CHAIN.md` and every KPI of
`autobuild/SPEC.md` on this branch, and the readings are recorded. Run, repair only what fails
because of this track (with a test, never loosening a check), and record:

1. `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`
   (long: run it in the background and wait). K1: 0 leaks, `tenant tables covered n of n` with the
   eight inbox tables, all eighteen `inbox.*` procedures, the five inbox jobs. K2: 100 % with
   `part-36.test.ts`. K4: passes with tenant `3600` to `3606` and platform `3600`.
2. `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`: not worse than `main` (a K3 reading
   without a ready record index is "not measured", never a reading).
3. The inbox KPIs: `pnpm test packages/server/test/inbox/kpi.test.ts` (KINB1),
   `pnpm test packages/server/test/inbox/email/poll.test.ts` (KINB2),
   `pnpm test packages/server/test/inbox/send/job.test.ts` (KINB3),
   `pnpm test packages/server/test/inbox/leads-kpi.test.ts` (KINB12).
4. `git diff --stat origin/main -- e2e` is empty (no browser test added; the 2,100 s cap untouched).
5. The latest GitHub `e2e` run: `gh api repos/Abdes77/System_infra/actions/runs?branch=main&per_page=5`
   and its jobs; write what it says (or that GitHub started no jobs) in the report.
6. `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/findings.mjs --schema` exit 0;
   no finding of the track open at high.
7. Each requirement of `autobuild/SPEC.md` (QINB.1 to QINB.19, QINB.90 to QINB.96): one line in
   the report naming the test or file that proves it.

Write each reading, with target and verdict, as rows of `docs/KPI_LOG.md` (added lines only).
A missed KPI target is reported, not hidden, and does not stop the documents step.

## Read

- `autobuild/CHAIN.md` "A track is finished when"; `autobuild/SPEC.md` "Requirements", "KPIs of this track"
- `tools/accept/run.mjs` lines 1–30 (options)

## Owns

- Repairs of this track's code with a test each; `docs/KPI_LOG.md` (lines); `autobuild/kpi.json` (written by the measurements)

## Do not change

- Every frozen file; `tools/accept/**`, `tools/kpi/**`, `tools/checks/**`, `playwright*.ts`,
  `e2e/**`; the attack and matrix tests of TINBS13 and TINBS14.

## Done when

- `pnpm verify` exits 0
- `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` exits 0
- the four KINB tests pass; `git diff --stat origin/main -- e2e` prints nothing
- `node tools/checks/frozen.mjs --reviewed` exits 0
- the report has the readings of K1–K7 and KINB1–KINB3, KINB12, the GitHub `e2e` run, and the requirement lines

## Out of scope

- The documents (TINBS16); merging `main` (the closing of the track session).
