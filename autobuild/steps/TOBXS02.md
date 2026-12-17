# TOBXS02 · Route limiter in front of the open webhook and widget routes

## Outcome

A flood of requests from one address to an open webhook or widget route is refused with `429`
in memory, before the host stage, before any database read and before the route's handler runs.
The database counters stay the deployment-wide limits:
- the sign-in's `auth/rate-limit.ts`, F-03;
- the workflow webhook's 120 calls a minute per endpoint in `workflows/hooks.ts`.

This limiter is only a first line, per process.

**Reuse before port.** main has no in-process limiter, so the source's
`packages/observability/src/limiter.ts` is ported. The `429` answer already exists as `tooMany` in
`packages/server/src/routes/hooks.ts`:
- move it to `packages/server/src/middleware/errors.ts` as
  `tooManyRequests(requestId: string, retryAfterSeconds: number): Response`, beside `tooLarge`;
- have `hooks.ts` call `tooManyRequests(requestId, 60)`, so its bytes stay identical;
- reuse that function in the limiter.

Do not write a second 429 answer or a second limiter. A reviewer treats a duplicate
implementation of existing code as a MUST finding. The decisions are in `docs/DECISIONS.md`,
section "Final build, track TOBX".

**`packages/server/src/middleware/route-limiter.ts`** (new) exports:
- `createMemoryRateLimiter({ max = 120, windowSeconds = 60, maxKeys = 10_000, now = Date.now })`
  `→ { hit(key): { allowed, count, retryAfterSeconds }, size() }`.
  - The source's logic is kept: a fixed window, the forgetting of expired windows, the oldest key
    dropped at `maxKeys`.
  - The option names follow the spec: `max`, `windowSeconds`.
- `interface OpenRouteLimit { route: string; windowSeconds: number; max: number; maxKeys?: number }`.
- `OPEN_ROUTE_LIMITS: readonly OpenRouteLimit[]`, exactly these four entries, each with a 60 s
  window:

  | `route` | `max` |
  | --- | --- |
  | `/api/inbox/hooks/*` | 600 |
  | `/api/schedule/hooks/*` | 600 |
  | `/api/hooks/*` | 600 |
  | `/api/inbox/widget/*` | 120 |

  Only `/api/inbox/hooks/test` and `/api/hooks/:hookId` exist today. Listing the other two now
  covers the widget and Calendly routes the moment their tracks build them.
- `routeLimiter(limit: OpenRouteLimit): MiddlewareHandler<AppEnv>`, with one limiter per call:
  - The key is `<client address>|<limit.route>`: the mounted prefix, never `c.req.path`. Otherwise
    varying the path (`/api/hooks/<any id>`) would escape the count and fill the key map.
  - The client address is the first comma-separated entry of `x-forwarded-for`, trimmed. This is
    how the sign-in library reads it (`ipAddressHeaders: ['x-forwarded-for']` in
    `auth/instance.ts`), and the host always sets it.
  - A request without a usable address is not counted, as F-03 does
    (`rateLimitStorage`: only local runs and the test suites send none). This keeps the existing
    webhook tests unchanged: `hooks.test.ts` sends 122 calls from one app, the inbox KPI test
    hundreds.
  - Past `max`: `tooManyRequests(c.get('requestId'), retryAfterSeconds)`. The key never holds
    tenant data or the body, and nothing is logged per request.

**Mounting** in `packages/server/src/app.ts`:
- add `AppDeps.openRouteLimits?: readonly OpenRouteLimit[]` (default `OPEN_ROUTE_LIMITS`; tests
  pass small limits);
- right after `app.use('/api/*', buildCheck())` and before the open modules are mounted:
  `for (const limit of …) app.use(limit.route, routeLimiter(limit))`;
- the limiter is created inside `createApp`, so two apps in one process (tests) never share
  counts.

**Tests** in `packages/server/test/request-path/route-limiter.test.ts` (new):
- The source's two `createMemoryRateLimiter` cases.
- Through `testApp({ routes: [stub], openRouteLimits: [{ route: '/api/inbox/hooks/*', windowSeconds: 60, max: 2 }] })`
  with a stub open route that counts its calls:
  - from `x-forwarded-for: 203.0.113.7`, the third call is `429` with `retry-after`, and the stub
    ran twice;
  - another address still passes;
  - another path under the same prefix from the first address is `429` (the prefix is the key);
  - a request without the header is never refused;
  - `x-forwarded-for: 203.0.113.7, 10.0.0.1` counts as 203.0.113.7.
- The default app (no `openRouteLimits`) mounts the real limits: 600 `POST /api/inbox/hooks/test`
  with an empty body from one address answer `401`. That route refuses an empty body before any
  database read. Call 601 answers `429`.
- A path outside the four prefixes is never limited.

**THIRD_PARTY.md:** rows for `packages/server/src/middleware/route-limiter.ts` and the test file:
- source `https://github.com/Abdes77/customer-support branch claude/autobuild,
  packages/observability/src/limiter.ts` (`observability.test.ts` for the test);
- commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`;
- `owner's own code`;
- the changes.

## Read

- `/home/user/abdes77/customer-support/packages/observability/src/limiter.ts`, and
  `observability.test.ts` block `describe("createMemoryRateLimiter")`
- `packages/server/src/app.ts`, lines 1 to 160
- `packages/server/src/routes/hooks.ts`, `packages/server/src/middleware/errors.ts`,
  `packages/server/src/routes/types.ts`
- `packages/server/src/auth/rate-limit.ts`, lines 35 to 45 and 84 to 96 (the uncounted rule to
  mirror)
- `packages/server/src/testing.ts`, lines 195 to 240 (`testApp`)
- `packages/server/test/request-path/health.test.ts` (test style)

## Owns

- `packages/server/src/middleware/route-limiter.ts` (new), `packages/server/src/middleware/errors.ts`,
  `packages/server/src/app.ts`, `packages/server/src/routes/hooks.ts`
- `packages/server/test/request-path/route-limiter.test.ts` (new)
- `THIRD_PARTY.md` (two rows), `docs/DECISIONS.md` (lines at the end)

## Do not change

- `packages/server/test/workflows/**`, `packages/server/test/inbox/**`,
  `packages/server/test/security/**`, `packages/server/test/isolation/**`: the webhook, F-03 and
  isolation tests must pass as they are.
- `routes/inbox-hooks.ts`, `routes/index.ts`, `src/inbox`, `src/workflows`, `src/auth`.
- `apps`, `tools`, `e2e`, `docs/HOWTO.md` (TOBXS06 writes the HOWTO section).

## Interfaces

- Provides `routeLimiter`, `OPEN_ROUTE_LIMITS`, `OpenRouteLimit`, `createMemoryRateLimiter`,
  `tooManyRequests`, `AppDeps.openRouteLimits`. TOBXS06 documents them; later tracks add a prefix
  to `OPEN_ROUTE_LIMITS` for a new open route.

## Done when

- `pnpm verify` exits 0.
- `pnpm test packages/server/test/request-path/route-limiter.test.ts` passes (start the database
  first: `pg_ctlcluster 16 main start`).
- Check 2 of this step in `autobuild/plan.json` (`OPEN_ROUTE_LIMITS` exactly as above; the limiter
  refuses the third hit, separates keys, starts a new window and keeps at most `maxKeys` keys;
  default 120) exits 0.
- `pnpm test packages/server/test/request-path packages/server/test/workflows/hooks.test.ts packages/server/test/inbox/hooks-test.test.ts packages/server/test/security/F-03-rate-limit.test.ts`
  passes, those files unchanged.
- Only the five owned code files changed (check 4), and the THIRD_PARTY rows exist with
  `pnpm check:licences` passing.

## Out of scope

- Readiness (TOBXS03, TOBXS04); the limiter is not put in front of `/api/health*`.
- `/api/email/events` (decided: it reads nothing before its signature check).
- The documents (TOBXS06).
