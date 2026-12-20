# TOBXS04 · Readiness route `GET /api/health/ready`

## Outcome

Anyone may ask `GET /api/health/ready` on any hostname without a session: `200 {"status":"ready"}`
or `503 {"status":"not_ready"}`. The holder of the operator's `CRON_SECRET`
(`Authorization: Bearer <CRON_SECRET>`) also gets the codes of TOBXS03's `readinessVerdict`:
`{"status":…,"codes":[…]}`, keys in that order. The codes say which protection is down, so they
are for operators (the source showed details only with its token). Every answer has
`cache-control: no-store` and never holds tenant data, a secret or a variable name; a new K1 case
proves it. One evaluation serves the process for 15 s (`createReadinessCache`).

**Reuse before port.** The facts come from existing code. Do not port the source's
`apps/web/src/server/health/index.ts`, and do not write a second database check, queue count,
token comparison or production predicate. A reviewer treats a duplicate implementation of
existing code as a MUST finding. Do not import or move `addOverviews` (`packages/server-admin`,
staff-only): it sums cumulative failures and includes `staff`, which this verdict excludes
(`docs/DECISIONS.md`, section "Final build, track TOBX").

**`packages/server/src/health/facts.ts`** (new): `gatherReadinessFacts(deps?)`, returning
`Promise<ReadinessFacts>`. It never rejects. Seams in `deps` swap the role check, the ping, the
queue opener, the environment, the clock and `deadlineMs` (default 5,000).
- `database`:
  - `assertSafeDbRole('client')` from `@erp/db`, under the deadline: an `UnsafeDbRoleError` gives
    `role-unsafe`; any other error or the deadline gives `unavailable`.
  - Then `pingDb('client')`, which has its own 5 s limit: an error gives `unavailable`.
  - When `database` is not `ok`, the queue facts are `null`.
- `migrationsPending`: always `null`, with a comment. The client role cannot read
  `schema_migrations`, and the track adds no migration or grant.
- `queueLagSeconds` and `deadJobs`, through `@erp/db/queue`:
  - `null` for both when `dispatchConfigured()` is false;
  - otherwise, for every id of `dispatchDatabaseIds()` in parallel (`Promise.allSettled`), each
    under the deadline: `openQueue({ databaseId })`, `stats()`,
    `failures.list({ state: 'open', limit: 100 })`, and `close()` in `finally`. A queue that opens
    after its deadline is still closed.
  - Lag: the largest `oldestQueuedSeconds` of `interactive`, `automation`, `bulk` and `pdf` (not
    `staff`, not `dead`), and `due.oldestSeconds`.
  - Dead jobs: the rows with `failedAt` within the last hour and `queue` not `staff`, summed over
    the databases. One page of 100 is enough: the limit is 50.
  - Any rejection or deadline gives `null` for both, logged once with `scrubError`
    (`console.error('health: queue_unreadable', …)`).
- `missingConfiguration`:
  - Production only, through `domain.ts`'s existing `refusalApplies` (export it; no second
    predicate).
  - The names among `AUTH_SECRET`, `TENANT_SECRETS_KEYS`, `CRON_SECRET` that are unset or blank,
    plus `job queue` when `dispatchConfigured()` is false.
  - No string ending in `_DATABASE_URL` in `packages/server` (`check:db-access`).
  - The names are logged (`console.error('health: configuration_missing', names)`), never
    answered.

**The route**, in `packages/server/src/routes/health.ts` beside `healthRouteWith`:
- `readinessRouteWith(gather = gatherReadinessFacts, now = Date.now): RouteModule`:
  - name `health-ready`, stage `open`;
  - a cache per app: `createReadinessCache({ evaluate: async () => readinessVerdict(await gather()), now })`;
  - `app.get('/api/health/ready', …)`;
  - codes only when `secretMatches(givenSecret((n) => c.req.header(n)))` (both from
    `routes/cron.ts`, unchanged).
- `export const readinessRoute = readinessRouteWith();` goes in `routes/index.ts` after
  `healthRoute`.
- The module must load without database settings: nothing connects at import.
- `/api/health` and its tests stay as they are. Unfit deployment settings still answer
  `503 {ok:false, reason}` on every route first (`settingsRefusal`).

**No feature key** (the rule covers oRPC procedures; `feature-keys.mjs` reads contracts and
blocks; `/api/health` has none). **No limiter** (the cache bounds the cost). This is an open route
reading no tenant row: the opus-high review is its independent review (section 12).

**Tests.** Give the slow ones (the real gather, the K1 case) an explicit `{ timeout: 30_000 }`.
- `packages/server/test/health/ready-route.test.ts` (new):
  - with a stub `gather`:
    - all good with the token answers 200 `{status:'ready',codes:[]}`;
    - all good without the token answers 200 `{status:'ready'}`;
    - each failing fact alone answers 503: exactly its code with the token, `{status:'not_ready'}`
      without (KX1, one test per code);
    - a wrong token sees no codes; `no-store` on every answer; `AUTH_SECRET` never in a body;
    - 20 calls at once gather once; after 15 s (injected `now`) it gathers again;
  - a never-resolving role check or queue opener with `deadlineMs: 50` gives `unavailable` or
    `null` queue facts within the test's time, and the opener's queue is closed once it resolves;
  - the real `gatherReadinessFacts()` on the local database: `database` `ok`,
    `migrationsPending` `null`, and numbers for both queue facts when `dispatchConfigured()`
    (it is, in `.env.test`);
  - under `unsafeDbEnv('superuser')`: `role-unsafe`, queue facts `null`;
  - with `APP_ENV=production` and `AUTH_SECRET` blank (stub the environment; call the function,
    not the route), `missingConfiguration` holds `AUTH_SECRET`.
- `packages/server/test/isolation/health-ready.test.ts` (new, a K1 case):
  - `TOBX K1: GET /api/health/ready answers the same on A's host, B's host and an unknown host, signed in or not, with and without the token, and holds nothing of A or B`;
  - `createWorld`, `leaksOf` (against A and B) and `testApp({ routes })` with the real routes, as in
    `theme-public.test.ts`;
  - codes are a subset of `READINESS_CODES`; keys only `status` (anonymous) or `status`, `codes`
    (token).

## Read

- `packages/server/src/health/readiness.ts`; `packages/server/src/routes/health.ts`, `routes/index.ts`,
  `routes/cron.ts` lines 75 to 95; `packages/server/src/domain.ts` lines 55 to 75 and 270 to 296
- `packages/db/src/queue.ts` lines 1 to 110 and 455 to 551 (`FailureRow`, `ListFailuresOptions`,
  `QueueOverview`)
- `packages/server/test/request-path/health.test.ts`; `packages/server/test/isolation/theme-public.test.ts`
  lines 1 to 60; `packages/server/test/isolation/world.ts` lines 61 to 110 and 1295 to 1320

## Owns

- `packages/server/src/health/facts.ts` (new), `routes/health.ts`, `routes/index.ts`, `domain.ts`
  (the export only), `health/readiness.ts` (additions only, if a type is missing)
- `packages/server/test/health/ready-route.test.ts`, `packages/server/test/isolation/health-ready.test.ts` (new)
- `docs/DECISIONS.md` (lines at the end)

## Do not change

- `packages/server/test/health/readiness.test.ts` (TOBXS03's specification), `routes/cron.ts`,
  `test/request-path/**`, `test/security/**`, the isolation helpers (`world.ts`, `api.ts`,
  `faults.ts`, `registry.ts`), `middleware/**`, `adapters/**`, `app.ts`, `packages/db`,
  `packages/jobs`, `packages/server-admin`, `apps`, `tools`, `e2e`.

## Interfaces

- Consumes `readinessVerdict`, `createReadinessCache`, `READINESS_CODES`, `ReadinessFacts`.
- Provides `GET /api/health/ready`, `readinessRoute`, `readinessRouteWith`,
  `gatherReadinessFacts`. T11D may read the route.

## Done when

- `pnpm verify` exits 0.
- Checks 1 to 3 of this step in `autobuild/plan.json` exit 0:
  - both test files exist;
  - the route mounted with a stub `gather` on a bare Hono app answers exactly as above;
  - the real gather has numeric queue facts with dispatch configured.
- `pnpm test packages/server/test/health packages/server/test/request-path/health.test.ts`
  passes (`pg_ctlcluster 16 main start` first). This is KX1: rules and answers, two files.
- `pnpm test:contract packages/server/test/isolation/health-ready.test.ts` passes.
- `pnpm kpi:k1 --gate` exits 0 (about 70 s; write its run time in your report).
- Only the owned code files changed (check 8).

## Out of scope

- Rules and codes (TOBXS03); the limiter (TOBXS02); documents (TOBXS06); T11D's alerts.
