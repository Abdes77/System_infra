# TOBXS02 · Route limiter in front of the open webhook and widget routes

## Outcome

A flood from one address to an open webhook route, or to the widget's session and config calls,
is refused with `429` in memory: before the host stage, any database read and the route's handler.
The database counters stay the deployment-wide limits (the sign-in's `auth/rate-limit.ts`, F-03;
`workflows/hooks.ts`' 120 calls a minute per endpoint); this limiter is a first line, per process.

**Reuse before port.** main has no in-process limiter and no trusted-proxy address parser, so
the source's `limiter.ts` and `clientIp` are ported. The `429` answer exists as `tooMany` in
`routes/hooks.ts`: move it to `middleware/errors.ts` as
`tooManyRequests(requestId: string, retryAfterSeconds: number): Response` beside `tooLarge`, call
`tooManyRequests(requestId, 60)` from `hooks.ts` (same bytes), and reuse it in the limiter. No
second 429 answer, limiter or address parser: a reviewer treats a duplicate implementation of
existing code as a MUST finding. Decisions: `docs/DECISIONS.md`, section "Final build, track TOBX".

**`packages/server/src/middleware/client-ip.ts`** (new): the source's `clientIp(request,
options?)` and `ClientIpOptions` (`apps/web/src/server/widget/http.ts`, lines 23 to 66), unchanged
in behaviour:
- the `x-forwarded-for` entry `trustedHops` from the right (default 1);
- `CLIENT_IP_HEADER`'s header when set, which wins;
- `x-real-ip` as the last resort; cut at 64 characters; `null` without any.

Options default from `process.env.TRUSTED_PROXY_HOPS` and `process.env.CLIENT_IP_HEADER`, read per
call; add both, empty, with a comment line each, to `.env.example` (`pnpm check` requires it).
T12F's planned `clientAddress` reuses this file.

**`packages/server/src/middleware/route-limiter.ts`** (new) exports:
- `createMemoryRateLimiter({ max = 120, windowSeconds = 60, maxKeys = 10_000, now = Date.now })
  → { hit(key): { allowed, count, retryAfterSeconds }, size() }`: the source's logic (fixed
  window, expired windows forgotten, oldest key dropped at `maxKeys`), the spec's option names.
- `interface OpenRouteLimit { route: string; windowSeconds: number; max: number; maxKeys?: number; keyByHost?: boolean }`.
- `OPEN_ROUTE_LIMITS: readonly OpenRouteLimit[]`, exactly these, each with a 60 s window:

  | `route` | `max` | `keyByHost` |
  | --- | --- | --- |
  | `/api/inbox/hooks/*` | 600 | no |
  | `/api/schedule/hooks/*` | 600 | no |
  | `/api/hooks/*` | 600 | yes |
  | `/api/inbox/widget/session` | 20 | no |
  | `/api/inbox/widget/config` | 60 | no |

  The widget rows are the source's `EDGE_LIMITS`. Message polling stays unlimited here: many
  visitors share one NAT address, and the session token and database counters bound it. Only
  `/api/inbox/hooks/test` and `/api/hooks/:hookId` exist today; the other rows cover the widget
  and Calendly routes when their tracks build them.
- `routeLimiter(limit: OpenRouteLimit): MiddlewareHandler<AppEnv>`, one limiter per call:
  - The key is `<address>|<limit.route>`, or `<address>|<hostnameOf(request)>|<limit.route>` with
    `keyByHost`. `hostnameOf` is from `middleware/host.ts` and reads no database. The key is never
    `c.req.path`: varying the path would escape the count and fill the map.
  - The address is `clientIp(c.req.raw)`. When it is `null`, the request is not counted, as F-03
    does. Only local runs and tests send none; the host always sets one. This keeps
    `hooks.test.ts` (122 calls from one app) and the inbox KPI test unchanged.
  - Past `max`: `tooManyRequests(c.get('requestId'), retryAfterSeconds)`. The key never holds
    the body or tenant data; nothing is logged per request.

**Mounting** in `packages/server/src/app.ts`:
- `AppDeps.openRouteLimits?: readonly OpenRouteLimit[]` (default `OPEN_ROUTE_LIMITS`);
- right after `app.use('/api/*', buildCheck())`, before the open modules mount:
  `for (const limit of …) app.use(limit.route, routeLimiter(limit))`, for every method;
- created inside `createApp`, so two apps in one process never share counts.

**Tests** (give the 601-request test an explicit `{ timeout: 30_000 }`):
- `packages/server/test/request-path/client-ip.test.ts` (new): the source's two `clientIp` cases
  of `edge.test.ts`, plus `x-real-ip`, the 64 cut and `null`.
- `packages/server/test/request-path/route-limiter.test.ts` (new):
  - the source's two `createMemoryRateLimiter` cases;
  - through `testApp({ routes: [stub], openRouteLimits: [...] })`, with a stub open route that
    counts its calls:
    - the third call from one address is `429` with `retry-after`, and the stub ran twice;
    - another address passes; another path under the same prefix shares the count;
    - no address header is never refused;
  - `keyByHost` on `/api/hooks/*`: two hostnames from one address count apart.
  - The pinned cross-tenant behaviour on `/api/inbox/hooks/*`: one address counts once for every
    tenant, so tenant B's call is refused after tenant A's burst. This is accepted and recorded
    in DECISIONS; the test names it.
  - The default app mounts the real limits: 600 `POST /api/inbox/hooks/test` with an empty body
    from one address answer `401` (that route refuses an empty body before any database read);
    call 601 is `429`.
  - `/api/inbox/widget/session` is `429` at call 21; a path outside the listed routes (`/api/health`,
    `/api/inbox/widget/messages`) is never limited.

**THIRD_PARTY.md:** rows `| packages/server/src/middleware/route-limiter.ts |`,
`| packages/server/test/request-path/route-limiter.test.ts |` (source `limiter.ts`,
`observability.test.ts`), `| packages/server/src/middleware/client-ip.ts |`,
`| packages/server/test/request-path/client-ip.test.ts |` (source
`apps/web/src/server/widget/http.ts`, `edge.test.ts`). Each row: `https://github.com/Abdes77/customer-support branch claude/autobuild, <path>`,
commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`, `owner's own code`, the changes.

## Read

- `/home/user/abdes77/customer-support/packages/observability/src/limiter.ts`;
  `observability.test.ts`, block `describe("createMemoryRateLimiter")`
- `/home/user/abdes77/customer-support/apps/web/src/server/widget/http.ts`, lines 20 to 105;
  `/home/user/abdes77/customer-support/apps/web/src/server/widget/edge.test.ts`, lines 1 to 31
- `packages/server/src/app.ts`, lines 1 to 160; `packages/server/src/routes/hooks.ts`;
  `packages/server/src/middleware/errors.ts`; `packages/server/src/middleware/host.ts`, lines 1 to 10
- `packages/server/src/auth/rate-limit.ts`, lines 35 to 45 and 84 to 96 (the uncounted rule)
- `packages/server/src/testing.ts`, lines 195 to 240; `packages/server/test/request-path/health.test.ts`

## Owns

- `packages/server/src/middleware/route-limiter.ts`, `client-ip.ts` (new), `middleware/errors.ts`,
  `app.ts`, `routes/hooks.ts`; the two new test files; `.env.example` (two lines)
- `THIRD_PARTY.md` (four rows), `docs/DECISIONS.md` (lines at the end)

## Do not change

- `packages/server/test/workflows/**`, `test/inbox/**`, `test/security/**`, `test/isolation/**`:
  the webhook, F-03 and isolation tests pass as they are.
- `routes/inbox-hooks.ts`, `routes/index.ts`, `src/inbox`, `src/workflows`, `src/auth`; `apps`,
  `tools`, `e2e`, `docs/HOWTO.md` (TOBXS06).

## Interfaces

- Provides `routeLimiter`, `OPEN_ROUTE_LIMITS`, `OpenRouteLimit`, `createMemoryRateLimiter`,
  `clientIp`, `tooManyRequests`, `AppDeps.openRouteLimits`. TOBXS06 documents them; a later open
  route adds its row to `OPEN_ROUTE_LIMITS`.

## Done when

- `pnpm verify` exits 0.
- `pnpm test packages/server/test/request-path/route-limiter.test.ts packages/server/test/request-path/client-ip.test.ts`
  passes (`pg_ctlcluster 16 main start` first).
- Checks 2 and 3 of this step in `autobuild/plan.json` exit 0: `OPEN_ROUTE_LIMITS` exactly as
  above, the limiter's and `clientIp`'s behaviour, and `createApp` with
  `openRouteLimits: [{ route: '/api/hooks/*', windowSeconds: 60, max: 1, keyByHost: true }]`:
  one stub call, then `429` with `retry-after`, a GET to the prefix limited, another hostname
  passing, no header never refused.
- `pnpm test packages/server/test/request-path packages/server/test/workflows/hooks.test.ts packages/server/test/inbox/hooks-test.test.ts packages/server/test/security/F-03-rate-limit.test.ts`
  passes, those files unchanged.
- Only the owned code files changed (check 5); the four THIRD_PARTY rows and the two
  `.env.example` lines exist; `pnpm check:licences` passes.

## Out of scope

- Readiness (TOBXS03, TOBXS04); `/api/email/events` (it reads nothing before its signature);
  the documents (TOBXS06).
