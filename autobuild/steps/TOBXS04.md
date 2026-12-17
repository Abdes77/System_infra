# TOBXS04 · Readiness route `GET /api/health/ready`

## Outcome

An operator or a monitor asks `GET /api/health/ready` on any hostname, without a session. It
answers:
- `200 {"status":"ready","codes":[]}` when everything is good;
- `503 {"status":"not_ready","codes":[...]}` with the codes of TOBXS03's `readinessVerdict`.

Every answer carries `cache-control: no-store`. The body never holds tenant data, a secret or a
variable name, and K1 proves it with a new isolation case. One evaluation serves the process for
15 s (`createReadinessCache`). The route is open, like `/api/health`, and a burst of anonymous
requests costs one gathering.

**Reuse before port.** The facts come from code that exists. Do not port the source's
`apps/web/src/server/health/index.ts` gathering, and do not write a second database check, queue
count or production predicate. A reviewer treats a duplicate implementation of existing code as a
MUST finding.

**`packages/server/src/health/facts.ts`** (new):
`gatherReadinessFacts(deps?): Promise<ReadinessFacts>`. Every fact is caught: the function never
rejects. Seams in `deps` let the tests swap the role check, the ping, the queue reading and the
environment.
- `database`:
  - `assertSafeDbRole('client')` from `@erp/db`: an `UnsafeDbRoleError` gives `role-unsafe`, any
    other error `unavailable`;
  - then `pingDb('client')`: an error gives `unavailable`.
  - These are the calls `routes/health.ts` makes.
  - When `database` is not `ok`, the queue facts are `null` (as the source returns early).
- `migrationsPending`: always `null`, with a comment. The client role cannot read
  `schema_migrations` (`erp_admin` only, `ensureMetaTables` in `packages/db/src/migrate.ts`), and
  this track adds no migration or grant (`docs/DECISIONS.md`, section "Final build, track TOBX").
- `queueLagSeconds` and `deadJobs`, through `@erp/db/queue`:
  - when `dispatchConfigured()` is false, both are `null`;
  - otherwise, for each id of `dispatchDatabaseIds()`: `openQueue({ databaseId })`, then
    `stats()`, then `close()` in `finally`. These are the numbers of the staff jobs overview.
  - Lag is the largest `oldestQueuedSeconds` of the `WORK_QUEUES` (not `dead`) and
    `due.oldestSeconds`.
  - Dead jobs is the sum of `openFailures`.
  - An error gives `null` for both, logged once with `scrubError` (`console.error('health:
    queue_unreadable', …)`).
  - Do not import `addOverviews` from `packages/server-admin` (staff-only code).
- `missingConfiguration`:
  - In production only. Reuse `domain.ts`'s existing predicate (`APP_ENV` or `VERCEL_ENV` is
    `production`, `refusalApplies`) by exporting it; do not write another.
  - The names among `AUTH_SECRET`, `TENANT_SECRETS_KEYS`, `CRON_SECRET` that are unset or blank,
    plus `job queue` when `dispatchConfigured()` is false.
  - No string ending in `_DATABASE_URL` may appear in `packages/server` (`check:db-access`).
  - The names are logged once per evaluation (`console.error('health: configuration_missing',
    names)`) and never reach the answer.

**The route**, in `packages/server/src/routes/health.ts`, beside `healthRouteWith`:
- `readinessRouteWith(gather = gatherReadinessFacts, now = Date.now): RouteModule`:
  - name `health-ready`, stage `open`;
  - a cache per app: `createReadinessCache({ evaluate: async () => readinessVerdict(await gather()), now })`;
  - `app.get('/api/health/ready', …)`.
- `export const readinessRoute = readinessRouteWith();`, added to the list in
  `packages/server/src/routes/index.ts` right after `healthRoute`.
- `/api/health` and its tests stay as they are.
- While the deployment settings are unfit, the API's `settingsRefusal` middleware answers `503
  {ok:false, reason}` on every route, this one included. That is existing behaviour; keep it.

**No feature key**: the rule covers oRPC procedures, `tools/checks/feature-keys.mjs` reads only
the contracts and the blocks, and `/api/health` has none. **No limiter**: the cache bounds the
cost. Not a change to isolation, sign-in or permissions (no tenant row, codes only); the review
checks exactly that.

**Tests:**
- `packages/server/test/health/ready-route.test.ts` (new):
  - with a stub `gather`:
    - all good answers 200 with exactly `{status, codes}` and `no-store`;
    - each failing fact alone answers 503 with exactly its code (KX1 at the route, one test per
      code);
    - a body with `missingConfiguration: ['AUTH_SECRET']` does not contain `AUTH_SECRET`;
    - 20 calls at once gather once;
    - after 15 s (injected `now`) it gathers again;
  - the real `gatherReadinessFacts()` on the local database: `database` `ok`,
    `migrationsPending` `null`, queue facts numbers or `null`;
  - under `unsafeDbEnv('superuser')` (as `request-path/health.test.ts` does), `role-unsafe` and
    queue facts `null`;
  - with `vi.stubEnv('APP_ENV', 'production')` and `AUTH_SECRET` blank, `missingConfiguration`
    holds `AUTH_SECRET` (call the function, not the route: production settings make the app
    refuse every route).
- `packages/server/test/isolation/health-ready.test.ts` (new, a K1 case; the isolation suite runs
  every file of the folder):
  - `TOBX K1: GET /api/health/ready answers the same codes on A's host, B's host and an unknown host, signed in or not, and holds nothing of A or B`;
  - use `createWorld`, `leaksOf` (against A and against B) and `testApp({ routes })` with the
    real route list, in the manner of `theme-public.test.ts`;
  - the codes are a subset of `READINESS_CODES`, and the body has no key but `status` and `codes`.

## Read

- `packages/server/src/health/readiness.ts` (TOBXS03's contract)
- `packages/server/src/routes/health.ts`, `packages/server/src/routes/index.ts`
- `packages/server/src/domain.ts`, lines 55 to 75 and 270 to 296
- `packages/db/src/queue.ts`, lines 1 to 110 and 505 to 551 (the contract, `QueueOverview`)
- `packages/server/test/request-path/health.test.ts`
- `packages/server/test/isolation/theme-public.test.ts`, lines 1 to 60;
  `packages/server/test/isolation/world.ts`, lines 61 to 110 and 1295 to 1320
- Source, for what is not ported: `/home/user/abdes77/customer-support/apps/web/src/server/health/index.ts`

## Owns

- `packages/server/src/health/facts.ts` (new), `packages/server/src/routes/health.ts`,
  `packages/server/src/routes/index.ts`, `packages/server/src/domain.ts` (the export only)
- `packages/server/src/health/readiness.ts` (additions only, if a type is missing)
- `packages/server/test/health/ready-route.test.ts`, `packages/server/test/isolation/health-ready.test.ts` (new)
- `docs/DECISIONS.md` (lines at the end)

## Do not change

- `packages/server/test/health/readiness.test.ts`: TOBXS03's tests are the specification of the
  rules.
- `packages/server/test/request-path/**` (`/api/health` keeps its tests), `test/security/**`, the
  isolation helpers (`world.ts`, `api.ts`, `faults.ts`, `registry.ts`).
- `middleware/**`, `adapters/**`, `app.ts`, `packages/db`, `packages/jobs`,
  `packages/server-admin`, `apps`, `tools`, `e2e`.

## Interfaces

- Consumes `readinessVerdict`, `createReadinessCache`, `READINESS_CODES`, `ReadinessFacts` (TOBXS03).
- Provides `GET /api/health/ready`, `readinessRoute`, `readinessRouteWith`,
  `gatherReadinessFacts`. T11D may read the route as a fact source. TOBXS06 documents the codes.

## Done when

- `pnpm verify` exits 0.
- `pnpm test packages/server/test/health packages/server/test/request-path/health.test.ts` passes
  (`pg_ctlcluster 16 main start` first). This is KX1, corrected from the spec's single file: the
  rules and the route answers are two files of that folder.
- `pnpm test:contract packages/server/test/isolation/health-ready.test.ts` passes (the K1 runner
  uses `test:contract`).
- `pnpm kpi:k1 --gate` exits 0 (run it in the background: about four minutes).
- Only the owned code files changed (check 5).

## Out of scope

- Rules, limits and codes (TOBXS03); the limiter (TOBXS02); the documents (TOBXS06).
- Dashboards and alerts that read this route (T11D).
