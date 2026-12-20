# TOAUS11 · Acceptance run of the track

## Outcome

The track meets "A track is finished when" of `autobuild/CHAIN.md` and every KPI of
`autobuild/SPEC.md` on this branch, and the readings are recorded. Run, and record:

1. `K4_STEP=TOAUS11 pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,egress:attacks,connectors:leak,findings:schema,kpi:k1,kpi:k2,kpi:k4 --strict`
   (long: run it in the background and wait). The spec's list is kept whole; `egress:attacks`,
   `connectors:leak` and `findings:schema` (suites of `tools/accept/suites.json`) are added
   because the track changes the connectors' call path. K1: 0 leaks, `n of n` tenant tables,
   procedures and jobs with `integration_oauth`, `connections.oauth.start`,
   `connections.oauth.status` and `connections.oauth.refresh` among them; `k1.mjs` counts no
   routes and no platform tables, so name in the report the cases that prove the two routes
   (`TOAU attack 1:`, `3:`–`5:`, `13:`, `15:`–`20:`) and the platform table (`oauth_state_put`,
   `oauth_state_peek` and `oauth_state_take` in
   `packages/server/test/isolation-inputs/platform-api.ts`). K2: 100 %. K4:
   passes with tenant `3740` and platform `3741`.
2. `K3_STEP=TOAUS11 K5_STEP=TOAUS11 K6_STEP=TOAUS11 pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`:
   not worse than `main` (a K3 reading without a ready record index is "not measured", never a
   reading).
3. KO1: `pnpm test packages/server/test/connectors/oauth.test.ts` (code flow with PKCE, refresh,
   revoke, client credentials) and `packages/server/test/isolation/oauth.test.ts` (every forged,
   reused and expired state refused).
4. `git diff --stat origin/main -- e2e` is empty (no browser test added).
5. The latest GitHub `e2e` run: `gh api "repos/Abdes77/System_infra/actions/runs?branch=main&per_page=5"`
   and its jobs; write what it says (or that GitHub started no jobs) in the report.
6. `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/findings.mjs --schema` exit 0;
   no finding of the track open at high.
7. Each independent review happened: `autobuild/reports/TOAUS<nn>.review.md` exists and is not
   empty for 01, 02, 03, 04, 05, 06, 07, 08 and 10, and `autobuild/FABLE_OWED.md` has a `| TOAU |
   TOAUS<nn> |` row for each.
8. Each requirement Q37.60 to Q37.67 of `autobuild/SPEC.md`: one line in the report naming the
   test or file that proves it.

Write each reading, with target and verdict, as rows of `docs/KPI_LOG.md` (added lines only). A
missed KPI target is reported, not hidden, and does not stop the documents step. A failure caused
by this track's isolation, route, token or migration code is **not** repaired here (those paths
are protected for this step): record it as an open finding in `docs/security/findings.json` with
its `docs/HUMAN_TODO.md` item and report the step as not done. Other repairs (a flaky wait in a
test of this track) are made with a test.

## Read

- `autobuild/CHAIN.md` "A track is finished when"; `autobuild/SPEC.md` "Requirements", "KPIs of this track"
- `tools/accept/run.mjs` lines 1–30 (options)

## Owns

- `docs/KPI_LOG.md` (lines); `autobuild/kpi.json` (written by the measurements); `docs/acceptance/suites.json` (written by `accept:run`); small repairs of this track's tests outside the protected paths; `docs/security/findings.json`, `findings.lock.json`, `docs/HUMAN_TODO.md` (open findings only)

## Do not change

- The paths under `protect`: among them `tools/**`, `e2e/**`, `packages/server/src/connectors/**`,
  `packages/server/src/routes/oauth-callback.ts`, `packages/server/src/procedures/connections.ts`,
  `packages/server/src/jobs/connections-oauth-refresh.ts`, `packages/server/src/notifications/kinds.ts`,
  `packages/api-contract/src/contract/connections.ts`, `packages/egress/src/**`,
  `packages/db/migrations/**`, `packages/server/test/isolation/oauth.test.ts` and the
  `packages/server/test/connectors/oauth*.ts` files. A red test of these is reported, not edited.

## Done when

- `pnpm verify` exits 0 (run it in the background)
- the `accept:run --strict` command of item 1 exits 0
- item 2 ran and its readings are in `docs/KPI_LOG.md`
- both KO1 test files pass; `git diff --stat origin/main -- e2e` prints nothing
- `node tools/checks/frozen.mjs --reviewed` exits 0; every review report and FABLE_OWED row of item 7 exists
- the report has the readings of K1–K7 and KO1, the GitHub `e2e` run, and the requirement lines

## Out of scope

- The documents (TOAUS12); merging `main` (the closing of the track session).
