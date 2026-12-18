STATUS: DONE

Step TOBXS02: an in-memory, per-address route limiter in front of the open webhook and widget routes.

## Done when

- `pnpm verify` exits 0. Run in the background, it ended with `verify: pnpm test ok in 841.3 s` / `verify: ok in 841.4 s` / exit 0. The first run had failed only on biome formatting of `app.ts` and the new test. I ran `biome format --write` on my own files and verify then passed.
- `pnpm test packages/server/test/request-path/route-limiter.test.ts packages/server/test/request-path/client-ip.test.ts` (after `pg_ctlcluster 16 main start`) gave `Test Files 2 passed (2)`, `Tests 18 passed (18)`.
- Checks 2 and 3 of `autobuild/plan.json`, run exactly as written, both exited 0 with no output. They cover `OPEN_ROUTE_LIMITS`, the limiter and `clientIp` behaviour, and `createApp` with `openRouteLimits` on `/api/hooks/*` with max 1 and keyByHost: one stub call, then 429 with retry-after, a GET to the prefix limited, another hostname passing, and no address header never refused.
- `pnpm test packages/server/test/request-path packages/server/test/workflows/hooks.test.ts packages/server/test/inbox/hooks-test.test.ts packages/server/test/security/F-03-rate-limit.test.ts` gave `Test Files 13 passed (13)`, `Tests 123 passed (123)`. I did not change those files.
- Check 5 (only the owned code files changed) exited 0. The only changes under packages/apps/tools/templates are `app.ts`, `middleware/errors.ts`, `routes/hooks.ts`, the new `middleware/route-limiter.ts` and `middleware/client-ip.ts`, and the two new test files.
- Check 6 (four THIRD_PARTY rows with commit 5e75fe36…) exited 0.
- Check 7 (`TRUSTED_PROXY_HOPS=` and `CLIENT_IP_HEADER=` in `.env.example`, then `pnpm check:licences`) exited 0 with `licences ok: 770 packages`.

## What was built

- `packages/server/src/middleware/client-ip.ts` holds `clientIp` and `ClientIpOptions`, ported unchanged in behaviour. Its options come from `process.env` and are read on every call.
- `packages/server/src/middleware/route-limiter.ts` holds `createMemoryRateLimiter` (the source's logic, with the spec's option names and defaults), `OpenRouteLimit`, `OPEN_ROUTE_LIMITS` (exactly the five rows) and `routeLimiter`.
  - The key is `<address>|<route>`, or `<address>|<hostname>|<route>` when keyByHost is set. It never uses the request path.
  - A request with no address is not counted.
  - Past the limit, the answer is `tooManyRequests`.
- `middleware/errors.ts` now has `tooManyRequests(requestId, retryAfterSeconds)`. `routes/hooks.ts` drops its own `tooMany` and calls `tooManyRequests(requestId, 60)`, which gives the same bytes.
- `app.ts` adds `AppDeps.openRouteLimits` (default `OPEN_ROUTE_LIMITS`). The limiters are mounted inside `createApp` right after `buildCheck()` and before the open modules, for every method.
- Tests:
  - `client-ip.test.ts`: the source's two cases, plus `x-real-ip`, the 64-character cut, `null`, and the environment being read per call.
  - `route-limiter.test.ts`: the source's two limiter cases, the default of 120, the exact table, and the middleware cases through `testApp`. Those are: third call refused, the stub ran twice, another address, shared prefix, no address, keyByHost, the pinned cross-tenant case (named in the test), two apps not sharing counts, 600×401 then 429 on the default app (`{ timeout: 30_000 }`), widget session refused at call 21, and `/api/health` and `/api/inbox/widget/messages` never limited.
- `.env.example` has two lines, each with a comment. THIRD_PARTY.md has four rows. DECISIONS.md has two TOBXS02 lines at the end.

## Deviations
- An invalid `TRUSTED_PROXY_HOPS` (not a whole number, or below 1) is treated as the default of 1. The source's env schema would have refused it at start, and the client API has no such schema. This is recorded in DECISIONS.
- No other deviation.

## Skipped
- None. There is no live check: the limiter needs no account.

## Rule 14/15 search
This is a port of the owner's code under rule 15, so no registry search was needed. Reuse before port: main had no in-process limiter and no address parser (the existing limits are the database counters in `auth/rate-limit.ts` and `workflows/hooks.ts`). The existing 429 answer `tooMany` was moved and reused, not duplicated. The plan's DECISIONS lines (TOBX plan) already record this.

## UI deferred
- None. This step has no screen.
