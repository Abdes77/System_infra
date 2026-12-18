STATUS: DONE

Acceptance run of track TOAU (branch claude/final-build-toau, 23 commits ahead of and 123 behind origin/main; merging main is the closing of the track session, out of scope).

## Item 1: `K4_STEP=TOAUS11 pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,egress:attacks,connectors:leak,findings:schema,kpi:k1,kpi:k2,kpi:k4 --strict`
First run (log in the scratchpad): pass verify 784 s (so `pnpm verify` exits 0), pass test:e2e 1977.8 s (184 passed, 0 failed, 0 flaky, 0 skipped), check:selftest, e2e-gate:reviewed, egress:attacks, connectors:leak, findings:schema, kpi:k1, kpi:k2, kpi:k4; one suite failed, `frozen:reviewed`, so the command exited 1. Cause: the clone was shallow (`git rev-parse --is-shallow-repository` true), so `frozen.mjs` could not find the merge commits that DECISIONS lines 1281, 1442 and 1649 name (old merges of other tracks, contracts tenancy.md and permissions.md). It is not caused by this track. After `git fetch --unshallow origin` (the only git change; no branch, commit or tree change) `node tools/checks/frozen.mjs --reviewed` printed "frozen ok: 52 frozen files match the manifest and are reviewed", exit 0, and `pnpm accept:run --only frozen:reviewed --strict` passed (0.3 s). `docs/acceptance/suites.json` now has every suite of the item as pass. I did not repeat the whole 45-minute command a second time.
- K1: `pnpm kpi:k1 --gate` pass: 0 leaks, 1545 cases, 0 failed; tenant tables 66 of 66, procedures 133 of 133, jobs 33 of 33. `integration_oauth` is a tenant table (packages/db/migrations/tenant/3740_integration_oauth.sql; the table count is from the database); `connections.oauth.start`, `.status` are in packages/server/test/isolation-inputs/connections-oauth.ts, the job `connections.oauth.refresh` in packages/server/test/isolation-jobs/connections.ts. k1.mjs counts no routes and no platform tables, so they are proven by: the two routes by `TOAU attack 1:`, `3:`, `4:`, `5:`, `13:`, `15:` to `20:` of packages/server/test/isolation/oauth.test.ts (all pass, see KO1); the platform table by the entries `oauth_state_put`, `oauth_state_peek`, `oauth_state_take` of packages/server/test/isolation-inputs/platform-api.ts (in the K1 run).
- K2: 100 %, 12134 of 12134 matrix cases.
- K4: pass, `0 failed of 5107`, old session worked, jobs 1532 events, 0 lost, 0 twice, queue empty after 2 s, latency p50 19 ms, p95 457 ms; migrations 3740 (tenant) and 3741 (platform) applied (the rehearsal migrates the whole tree). KS2 split: 5.4 min, longest lock 6 ms.

## Item 2: `K3_STEP=TOAUS11 K5_STEP=TOAUS11 K6_STEP=TOAUS11 pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` (all four pass)
- K3: list p95 35.7 ms (main 38.6), grouped total 592.5 ms (main's file 482.6). Index ready 3 of 3 fields, so it is a reading. Both under target (300 / 1,000 ms). The total is 110 ms above main's recorded reading; this machine read 443.8 ms on the same layout on 12 December, so it is run spread, but strictly it is not lower than main: reported, not hidden. This track touches no record-store code.
- K5: signup 4.59 s, provisioning 0.85 s (main 4.52 / 0.76), at target.
- K6: navigation p95 41.1 ms, shell 298.86 kB (main 43.8 ms / 299.44 kB): not worse.
- K7: 100 %, 68 of 68 fixture cases (main reads 69 of 69: main has one fixture more; the branch is 123 commits behind main).
All rows are in docs/KPI_LOG.md (added lines only: K1, K2, K3, K3 vs base, K4, KS2, K5, K6, K7, KO1, browser suite). autobuild/kpi.json was written by the measurements.

## Item 3: KO1
`pnpm test packages/server/test/connectors/oauth.test.ts packages/server/test/isolation/oauth.test.ts`: 2 files passed, 57 tests passed (code flow with PKCE, refresh, revoke, client credentials, forged/reused/expired states refused).

## Item 4
`git diff --stat origin/main -- e2e` prints nothing (also none against HEAD).

## Item 5: GitHub
`gh api repos/Abdes77/System_infra/actions/runs?branch=main&per_page=5`: the latest runs are workflow `ci`: 50208929736 (head d7e5fb28, 2026-12-18 02:23Z) jobs verify, e2e, migrate, deploy all completed success; the one before, 50200275625 (c6e12610, 01:20Z) verify success 13.9 min, e2e success 34.4 min (01:20 to 01:54), migrate and deploy success. The four before it also concluded success.

## Item 6
`node tools/checks/frozen.mjs --reviewed` exit 0 (after the unshallow, see item 1); `node tools/checks/findings.mjs --schema` exit 0 ("findings ok"). The only finding of the track is F-29 (low, TOAUS10, closed in the review: the finish route on the app host, TOAU attack 21 and 22); none open at high. No failure came from this track's isolation, route, token or migration code, so no finding or HUMAN_TODO item was added.

## Item 7: reviews
autobuild/reports/TOAUS01 to 08 and TOAUS10 `.review.md` exist, 3.6 to 5.8 kB each (not empty); autobuild/FABLE_OWED.md has a `| TOAU | TOAUS<nn> |` row for 01, 02, 03, 04, 05, 06, 07, 08 and 10 (lines 114-122). (TOAUS09 has no review by plan: its review is TOAUS10.)

## Item 8: requirements
- Q37.60: packages/server/test/connectors/oauth-flow.test.ts ("defineConnector refuses what an OAuth connector may not be") and registry.test.ts.
- Q37.61: packages/db/test/oauth-tables.test.ts (3740 tenant, 3741 platform, `oauth_state_put/peek/take`, 10 minutes, hash only), packages/server/test/connectors/oauth-store.test.ts (tokens in the box).
- Q37.62: packages/server/test/procedures/connections-oauth.test.ts and TOAU attack 8, 9 (grant, ownership) of isolation/oauth.test.ts.
- Q37.63: KO1 code-flow tests of packages/server/test/connectors/oauth.test.ts (callback, finish, 400 on bad state, vendor error as code) and TOAU attack 1, 3 to 5, 12 to 20.
- Q37.64: packages/server/test/connectors/oauth-refresh.test.ts, oauth-job.test.ts, notifications/kinds.test.ts, and the KO1 refresh and client-credentials blocks of oauth.test.ts.
- Q37.65: connections-oauth.test.ts (status) and the "revoke" block of connectors/oauth.test.ts.
- Q37.66: packages/server/test/isolation/oauth.test.ts, TOAU attack 1 to 22.
- Q37.67: feature key `connectors.oauth` (off) in packages/config/src/features.ts, the "refuses when connectors.oauth is off" case of oauth.test.ts and packages/api-contract/test/contract.test.ts; no browser test (item 4).

Deviations: `git fetch --unshallow origin` was run to make `frozen.mjs --reviewed` meaningful (the shallow clone lacked merge history of other tracks). No file of a protected path was changed.
Skipped: none.
