STATUS: DONE

Acceptance of track TOBX, checks 1 to 7 run by hand in the order of `autobuild/plan.json`, cheapest first. Check 8 (`pnpm accept:run --only verify,test:e2e,check:selftest,kpi:k1 --strict`) was NOT run here; it is the gate's. No file was changed except this report. No server was started by this step.

Before check 1: `origin/main` exists and `git merge-base HEAD origin/main` returns `3f8d8bec353d4b35e1b6a3f5a8b194b32d8974c3`, so no deepening fetch was needed.

## Results

| Command | Result |
| --- | --- |
| 1. `git diff --stat origin/main...HEAD -- e2e` and `git status --porcelain -uall -- e2e` (browser suite unchanged) | exit 0, 0s, both outputs empty |
| 2. `git diff --name-only origin/main...HEAD -- packages/db/migrations` and `git status --porcelain -uall -- packages/db/migrations` (no migration) | exit 0, 0s, both outputs empty |
| 3. `node tools/checks/frozen.mjs && node tools/checks/e2e-gate.mjs --reviewed` plus the empty contract-path diff and status (frozen contracts, e2e gate) | exit 0, 1s: `frozen ok: 52 frozen files match the manifest`; `e2e-gate ok: 0 recorded exceptions are reviewed`; contract-path diff and status empty |
| 4. `node -e` over `autobuild/state.json` (reviews of TOBXS01 to TOBXS04 are `applied`) | exit 0, 0s, no output (no "review not applied" message) |
| 5. Route check: `/api/health/ready` on `readinessRouteWith` with a stub gather, `CRON_SECRET=tobx-check-secret` | exit 0, 2s, no output (all good 200 with and without the token; each of the six codes gives 503 with exactly its code only with the token and only the status anonymously; `cache-control: no-store`; no secret in any body; wrong token sees no codes; 20 concurrent calls gather once) |
| 6. `pnpm test packages/server/test/health packages/server/test/adapters/scrub.test.ts packages/server/test/request-path packages/server/test/security/F-12-scrub.test.ts packages/server/test/security/F-03-rate-limit.test.ts packages/server-admin/test/security/F-12-reporter.test.ts packages/server/test/workflows/hooks.test.ts packages/server/test/inbox/hooks-test.test.ts` | exit 0, 16s: `Test Files 18 passed (18)`, `Tests 189 passed (189)`; no flake, no re-run needed |
| 7. `pnpm test:contract packages/server/test/isolation/health-ready.test.ts` | exit 0, 7s: `Test Files 1 passed (1)`, `Tests 1 passed (1)` |
| 8. `pnpm accept:run --only verify,test:e2e,check:selftest,kpi:k1 --strict` | not run here; left to the gate |

## KX1 (readiness tests)

`pnpm test packages/server/test/health/readiness.test.ts packages/server/test/health/ready-route.test.ts --reporter=verbose`: exit 0, `Test Files 2 passed (2)`, `Tests 37 passed (37)`. The passed tests:

readiness.test.ts (15):
- is ready with no code when all is good
- a failing fact alone gives database-unavailable / database-role-unsafe / migrations-pending / queue-lag / jobs-dead / configuration-missing (six tests)
- keeps the limits edges within the limits
- gives no code for null facts
- gives every code in order when every fact fails
- honours limits passed explicitly
- makes the verdict not ready when any fact fails (summarize cases)
- readiness cache: evaluates once for all calls of a few seconds, and again after that; does not start a second evaluation while one is pending, even after ttlMs; evaluates again when the clock goes backwards

ready-route.test.ts (22):
- stub gather: all good with the token answers 200 `{status: ready, codes: []}`; all good without the token answers 200 `{status: ready}`
- each of the six codes alone answers 503 with exactly that code for the token holder (six tests)
- a wrong token, an empty one, or an unset CRON_SECRET sees no codes; every answer is no-store
- 20 calls at once gather once; after 15 s it gathers again
- two apps never share an answer
- gatherReadinessFacts with seams: role check that never answers gives unavailable within the deadline; failed ping gives unavailable and null queue facts; queue that opens after its deadline gives null queue facts and is closed once it opens; queue whose reads never answer is closed at its deadline; lag and dead-job counts; rejected queue read gives null for both, logged once and scrubbed; no configured queue opens nothing; production blank AUTH_SECRET is missing by name only; production unset settings
- gatherReadinessFacts on the local database: the real facts (database ok, migrations unknown, numbers for the queue); under unsafeDbEnv('superuser'): role-unsafe and null queue facts

Every readiness code (`database-unavailable`, `database-role-unsafe`, `migrations-pending`, `queue-lag`, `jobs-dead`, `configuration-missing`) has its own case with the token and its own case without it (anonymous gets only `not_ready`).

## Browser suite

Check 1 output: empty (`git diff --stat origin/main...HEAD -- e2e` and `git status --porcelain -uall -- e2e` both empty).

## No migration

Check 2 output: empty (no change under `packages/db/migrations` against `origin/main` or in the working tree).

## Reviews

Check 4 passed: TOBXS01, TOBXS02, TOBXS03 and TOBXS04 have `"review": "applied"` in `autobuild/state.json`. The independent reviews of the open routes are `autobuild/reports/TOBXS02.review.md` (route limiter, reviewed with a fix to `TRUSTED_PROXY_HOPS` parsing) and `autobuild/reports/TOBXS04.review.md` (readiness route, no changes needed). TOBXS01.review.md fixed two minor items; TOBXS03.review.md had no changes.

## For the chain session

From TOBXS01 (report and review):
- The F-12 "failed cron job" case in `packages/server/test/security/F-12-scrub.test.ts` fails when that file runs alone on a database with no active tenant (the cron route walks tenants). It passes in the combined run (`packages/server/test/security` with the other files) and in `pnpm verify`. Recorded in DECISIONS. Not re-run alone here; check 6 ran it in the combined list and passed.
- `looksLikeSecret` leaves a part readable when it is letters followed by a 32-character hex id (job names such as `jobreport.t01a2...`). Recorded in DECISIONS.
- Known behaviour kept from the source: `basic`/`token` followed by any word of 8 or more characters becomes `[secret]`; bare 10- and 11-digit numbers (epoch seconds included) become `[phone]`.

From TOBXS02 (report and review):
- Low, not changed: `keyByHost` on `/api/hooks/*` can be dodged by changing the hostname under a wildcard tenant domain (a new subdomain per request is never refused by the in-memory limit, and each new key can push an older one out of the 10,000-key map). The endpoint's database counter (120 a minute) still bounds the real endpoints. Design as the brief and the TOBX plan DECISIONS ask.
- Its first run of check 4 failed two tests only because it shared the test database with a concurrent `pnpm verify`; run alone it passed.

From TOBXS03 (report and review):
- The builder did not run plan check 2 (the `tsx --eval` check); the reviewer ran it and it passes. No change needed.

From TOBXS04 (report and review):
- Low, not changed: if 100 or more open failures from the last hour sit in the `staff` queue, they can fill the one `failures.list` page (limit 100) and hide client failures from the dead-job count. The brief accepts one page explicitly.
- Deviations recorded in DECISIONS: `refusalApplies` got an optional `env` parameter; the queue read closes at the deadline; the default `ping` and `checkRole` read `process.env`.
- `pnpm kpi:k1 --gate` was run by TOBXS04 (`K1: 0 leaks (1498 cases, 0 failed; tenant tables covered 65 of 65; tenant procedures covered 131 of 131; tenant jobs covered 32 of 32)`); the gate runs it again after this step.

Flakes observed in this step: none. No test failed, so no re-run was needed.

Deviations: none. The step's checks were copied from `autobuild/plan.json` (`checks` 1 to 7) and run one at a time as written; check 6 was run as a single shell command exactly as in the plan.

Skipped: none. Check 8 is left to the gate by design (no live check).
