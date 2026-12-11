# TINBS15 · Acceptance run of the track

## Outcome

The track meets "A track is finished when" of `autobuild/CHAIN.md` and every KPI of
`autobuild/SPEC.md` on this branch, and the readings are recorded. Run, and record:

1. `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,egress:attacks,kpi:k1,kpi:k2,kpi:k4 --strict`
   (long: run it in the background and wait). K1: 0 leaks, `tenant tables covered n of n` with the
   eight inbox tables, all eighteen `inbox.*` procedures, the five inbox jobs; `k1.mjs` counts no
   routes, so the route `POST /api/inbox/hooks/test` is proven by `TINB attack 1:` and `2:` of
   `packages/server/test/isolation/inbox.test.ts` (name them in the report). K2: 100 % with
   `part-36.test.ts`. K4: passes with tenant `3600` to `3606` and platform `3600`.
2. `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`: not worse than `main` (a K3 reading
   without a ready record index is "not measured", never a reading).
3. The inbox KPIs, full form: `INBOX_KPI=1 pnpm test <file>` for
   `packages/server/test/inbox/kpi.test.ts` (KINB1), `packages/server/test/inbox/email/poll.test.ts`
   (KINB2), `packages/server/test/inbox/send/job.test.ts` (KINB3),
   `packages/server/test/inbox/leads-kpi.test.ts` (KINB12), one at a time.
4. `git diff --stat origin/main -- e2e` is empty (no browser test added; the 2,100 s cap untouched).
5. The latest GitHub `e2e` run: `gh api "repos/Abdes77/System_infra/actions/runs?branch=main&per_page=5"`
   and its jobs; write what it says (or that GitHub started no jobs) in the report.
6. `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/findings.mjs --schema` exit 0;
   no finding of the track open at high.
7. Each independent review happened: `autobuild/reports/<id>.review.md` exists and is not empty
   for TINBS01, 02, 04, 07, 09, 10, 11, 12, 14, 17, 18, and `autobuild/FABLE_OWED.md` names each of
   them (and TINBS14).
8. Each requirement of `autobuild/SPEC.md` (QINB.1 to QINB.19, QINB.90 to QINB.96): one line in
   the report naming the test or file that proves it.

Write each reading, with target and verdict, as rows of `docs/KPI_LOG.md` (added lines only). A
missed KPI target is reported, not hidden, and does not stop the documents step. A failure caused
by this track's isolation, permission, route, socket or migration code is **not** repaired here
(those paths are protected for this step): record it as an open finding in
`docs/security/findings.json` with its `docs/HUMAN_TODO.md` item and report the step as not done.
Other repairs (a flaky wait in a test of this track, a missing log line) are made with a test.

## Read

- `autobuild/CHAIN.md` "A track is finished when"; `autobuild/SPEC.md` "Requirements", "KPIs of this track"
- `tools/accept/run.mjs` lines 1–30 (options)

## Owns

- `docs/KPI_LOG.md` (lines); `autobuild/kpi.json` (written by the measurements); small repairs of
  this track's tests; `docs/security/findings.json`, `findings.lock.json`, `docs/HUMAN_TODO.md` (open findings only)

## Do not change

- Every frozen file; `tools/accept/**`, `tools/kpi/**`, `tools/checks/**`, `playwright*.ts`,
  `e2e/**`; the attack and matrix tests of TINBS13 and TINBS14; `packages/server/src/inbox/**`,
  `packages/server/src/routes/inbox-hooks.ts`, `packages/server/src/procedures/inbox.ts`,
  `packages/server/src/adapters/mail-socket.ts`, `packages/egress/src/**`, `packages/db/migrations/**`.

## Done when

- `pnpm verify` exits 0 (run it in the background)
- `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,egress:attacks,kpi:k1,kpi:k2,kpi:k4 --strict` exits 0
- the four KINB tests pass with `INBOX_KPI=1`; `git diff --stat origin/main -- e2e` prints nothing
- `node tools/checks/frozen.mjs --reviewed` exits 0; every review report of item 7 exists
- the report has the readings of K1–K7, KINB1–KINB3, KINB12, the GitHub `e2e` run, and the requirement lines

## Out of scope

- The documents (TINBS16); merging `main` (the closing of the track session).
