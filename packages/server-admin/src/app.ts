// createAdminApp(deps): the staff API, one Hono app mounted at /api of the admin host. Order:
//   1 request id and error mapping; with a refused test hosting mode or domain settings unfit
//     for production (`staffSettingsRefusal`, QDEP.2 and item 1.11) every route answers 503 and
//     nothing else runs
//   2 health (the domain settings, the database role is safe; how many databases the last look found
//     in which state)
//   2a the platform's default design pack at /api/design/default, no session (the sign-in page)
//   2b the scheduled call /api/internal/cron: opened by CRON_SECRET only, never by a session; it
//      drains queue `staff` while no staff worker is alive (design 2.7; the platform as `erp_admin`,
//      each tenant by the reach of its database, T12H, as the ticks after it do), then takes the
//      staff tasks that wait (staff-tasks/runner.ts, T12H), then, within the drain's time, looks at
//      the dated parts once per hour per database (part 11 4.1, lifecycle/parts-tick.ts) and measures
//      the tenant databases once per hour (databases/capacity.ts; the drain leaves TICKS_RESERVE_MS
//      for the two), then runs the fleet tick (part 11, 2.9) with what is left of the cron budget, at
//      most FLEET_CRON_BUDGET_MS, then the rollout tick (part 11, 2.23) with what is left then, at
//      most ROLLOUT_CRON_BUDGET_MS, then the lifecycle tick (part 11, 2.9,
//      lifecycle/tick.ts) with what is left of the cron budget. Beside all of it, from its start, it
//      looks at every tenant database (ops/look.ts, T12HS04b); the looks take none of the ticks' time
//      and are awaited last, within what is left. `?only=staff-tasks` runs the staff tasks and the
//      looks alone: the hosted staff API calls itself so for a request that waits (staff-tasks/start.ts)
//   2c the ops store's local download links at /api/ops/local/<token> (part 11 2.15,
//      lifecycle/ops-local-route.ts): only while the local stand-in is the ops store, never in
//      production; the signed token is the whole permission, no session is read
//   3 staff sign-in at /api/auth (auth/, allow-listed routes only)
//   4 the staff session (getStaffSession) and the permission gate (gate.ts)
//   5 the oRPC router (procedures/), with the staff audit of every procedure that changes
//     something (audit.ts)
import { assertSafeDbRole, isDbUnavailable, pingDb, UnsafeDbRoleError } from '@erp/db';
import { newId } from '@erp/db/id';
import { dispatchConfigured } from '@erp/db/queue';
import {
  answersWithin,
  type DrainOptions,
  drainOnce,
  reportableError,
  settleReports,
  throttledReport,
} from '@erp/jobs';
import {
  busySeconds,
  CRON_BUDGET_MS,
  type CronDrainSummary,
  DRAIN_BUDGET_MS,
  domainSettingsResponse,
  givenSecret,
  hostingRefusal,
  hostingRefusalError,
  hostingRefusalResponse,
  logDatabaseMismatch,
  reportError,
  retryAfterOf,
  secretMatches,
  serviceUnavailable,
  serviceUnavailableError,
  staffSettingsRefusal,
  startFundsPort,
  tenantBusyError,
  tenantBusyResponse,
  withRetryAfter,
} from '@erp/server';
import { scrubError, scrubSecrets } from '@erp/server/adapters';
import { cookieNamesStage } from '@erp/server/middleware/host-cookie';
import { ORPCError, type Router } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { changesSomething, type StaffAuditWriter, staffAudit, staffAuditScope } from './audit.ts';
import {
  getStaffSession,
  STAFF_AUTH_BASE_PATH,
  type StaffAuth,
  staffAuthRouter,
} from './auth/index.ts';
import { type CapacityOptions, databaseCapacityTick } from './databases/capacity.ts';
import {
  ROLLOUT_CRON_BUDGET_MS,
  type RolloutTickSummary,
  runRolloutTick,
} from './fleet/rollouts/tick.ts';
import { FLEET_CRON_BUDGET_MS, type FleetTickSummary, runFleetTick } from './fleet/tick.ts';
import {
  type AdminEnv,
  adminErrorResponse,
  adminInternalError,
  gateStage,
  procedurePath,
  type RolePermissionReader,
  RPC_PREFIX,
  type StaffSessionReader,
} from './gate.ts';
import { registerStaffJobs } from './jobs/index.ts';
import { mountOpsLocalRoute } from './lifecycle/ops-local-route.ts';
import { type CronPartsSeams, partsTick } from './lifecycle/parts-tick.ts';
import { type LifecycleTickSummary, runLifecycleTick } from './lifecycle/tick.ts';
import {
  type DatabaseLook,
  lookAtDatabases,
  looksSoFar,
  reachAnswer,
  reachCounts,
} from './ops/look.ts';
import type { AdminContext } from './procedures/base.ts';
import { storedPlatformPack } from './procedures/design.ts';
import { procedures } from './procedures/index.ts';
import { tableRolePermissions } from './staff-roles.ts';
import {
  ONLY_STAFF_TASKS,
  reportedByRunner,
  runStaffTasks,
  STAFF_TASK_HEADER,
  type StaffTasksSummary,
  staffTasksDidWork,
} from './staff-tasks/index.ts';

export interface AdminDeps {
  /** The staff session of a request; default: `getStaffSession` of the staff instance. */
  getStaffSession?: StaffSessionReader;
  /** The staff sign-in instance behind /api/auth and the default session; default: the shared one. */
  staffAuth?: StaffAuth;
  /** Writes an audit row; default: `staffAudit` (platform.staff_audit). */
  audit?: StaffAuditWriter;
  /**
   * The permissions of a role; default: `tableRolePermissions()`, the rows of `staff.roles` (one
   * reader per app, the cache behind it is per process).
   */
  rolePermissions?: RolePermissionReader;
  /** The handlers of the oRPC router; default: `procedures`. */
  router?: Router<never, AdminContext>;
  /** Asks the database on every health call (`select 1`); default: `pingDb('admin')`. */
  ping?: () => Promise<void>;
  /**
   * Called for an error no handler answered (and for an error of a staff procedure that is not a
   * 4xx answer); default: a console line, then `reportError` of `@erp/server` (Sentry with
   * SENTRY_DSN, nothing without). Typed like `ErrorReporter` but any return value is allowed:
   * only a promise is looked at, and a rejection or a throw is swallowed.
   */
  reportError?: (error: unknown, info: { requestId: string }) => unknown;
  /** Test seams of the cron route's drain: a scratch queue, the test's tenants and heartbeats. */
  cronDrainSeams?: Pick<
    DrainOptions,
    'now' | 'workerIds' | 'schema' | 'databaseIds' | 'tenantIds' | 'superviseIntervalSeconds'
  >;
  /**
   * Test seams of the cron route's hourly look at the dated parts: the database list, the status
   * call, the clock. Without a database list the ids of `cronDrainSeams.databaseIds` are looked
   * at when given, else the databases in use (`platformDatabaseIds`).
   */
  cronPartsSeams?: CronPartsSeams;
  /**
   * The hourly capacity look the cron route runs after the look at the parts, within the same
   * deadline; default `databaseCapacityTick`. `false` runs none, and so does the default of an
   * app that was given a list of databases (`cronDrainSeams.databaseIds` or
   * `cronPartsSeams.databaseIds`).
   */
  capacityTick?:
    | false
    | ((
        options: Pick<CapacityOptions, 'deadline' | 'now' | 'report' | 'requestId'>,
      ) => Promise<unknown>);
  /**
   * The fleet tick the cron route runs after its drain, with its budget in milliseconds; default
   * `runFleetTick`. `false` runs none (the answer's `fleet` is null).
   */
  fleetTick?: false | ((budgetMs: number) => Promise<FleetTickSummary>);
  /**
   * The rollout tick the cron route runs after the fleet tick, with its budget in milliseconds;
   * default `runRolloutTick`. `false` runs none (the answer's `rollouts` is null).
   */
  rolloutTick?: false | ((budgetMs: number) => Promise<RolloutTickSummary>);
  /**
   * The lifecycle tick (part 11, 2.9) the cron route runs after the rollout tick, with what is left
   * of the cron budget; default `runLifecycleTick`. `false` runs none (the answer's `lifecycle` is
   * null).
   */
  lifecycleTick?: false | ((budgetMs: number) => Promise<LifecycleTickSummary>);
  /**
   * The pass of the staff tasks (T12H) the cron route runs after its drain, with what is left of the
   * cron budget; default `runStaffTasks`. `askedMs`: how much of it the exports and deletions of the
   * pass may take; undefined: all. `false` runs none.
   */
  staffTasks?: false | ((budgetMs: number, askedMs?: number) => Promise<StaffTasksSummary>);
  /**
   * The look at every tenant database that the cron route runs beside its ticks; default
   * `lookAtDatabases` as the host `cron`. `false` runs none (no `reach` in the answer).
   */
  reachLook?: false | (() => Promise<DatabaseLook[]>);
}

/**
 * How long the exports and deletions of the pass may take in the whole cron route: its ticks come after it,
 * and the last of them, the lifecycle tick, goes on with the same operations. The tasks and the steps of
 * restore runs, which are short, have the time of the pass. The call of a request (`?only=staff-tasks`) has
 * all its time for the operations too.
 */
export const CRON_ASKED_MS = 5_000;

/** What the drain leaves of its time for the looks at the parts and at the capacity. */
export const TICKS_RESERVE_MS = 3_000;

/**
 * The fleet tick's budget in the cron route: what is left of the cron budget since the request
 * started, at most FLEET_CRON_BUDGET_MS (the rest is for the ticks of later tracks), never below 0.
 */
export function fleetCronBudgetMs(startedAt: number, now: number = Date.now()): number {
  const left = CRON_BUDGET_MS - Math.max(0, now - startedAt);
  return Math.max(0, Math.min(left, FLEET_CRON_BUDGET_MS));
}

/**
 * The rollout tick's budget in the cron route: what is left of the cron budget since the request
 * started (after the drain and the fleet tick), at most ROLLOUT_CRON_BUDGET_MS, never below 0.
 */
export function rolloutCronBudgetMs(startedAt: number, now: number = Date.now()): number {
  const left = CRON_BUDGET_MS - Math.max(0, now - startedAt);
  return Math.max(0, Math.min(left, ROLLOUT_CRON_BUDGET_MS));
}

/**
 * Whether a lifecycle tick ran a cleanup, claimed an operation, ran or skipped a part, counted an
 * error or left a database out.
 */
export function lifecycleDidWork(summary: LifecycleTickSummary): boolean {
  return (
    summary.cleanup !== null ||
    summary.operation !== null ||
    summary.stoppedEarly ||
    Object.keys(summary.perTick).length > 0 ||
    Object.keys(summary.hourly).length > 0 ||
    Object.keys(summary.errors).length > 0 ||
    summary.unreached !== undefined
  );
}

/** The lifecycle tick's budget in the cron route: what is left of the cron budget, never below 0. */
export function lifecycleCronBudgetMs(startedAt: number, now: number = Date.now()): number {
  return Math.max(0, CRON_BUDGET_MS - Math.max(0, now - startedAt));
}

export const HEALTH_TTL_MS = 60_000;
/** And how long an unsafe one is: what was repaired is seen sooner than that. */
export const UNSAFE_TTL_MS = 30_000;

/**
 * The input of an oRPC request (`{ json: input }`), read from a copy of its body. oRPC also reads
 * a `multipart/form-data` body, whose `data` field holds the same text: the audit reads it too, so
 * the row of a change names its input and target however the call was sent.
 */
async function inputOf(request: Request): Promise<unknown> {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined;
  try {
    const copy = request.clone();
    let body: { json?: unknown } | null;
    if (/^multipart\/form-data/i.test(request.headers.get('content-type') ?? '')) {
      const data = (await copy.formData()).get('data');
      body = typeof data === 'string' ? (JSON.parse(data) as { json?: unknown } | null) : null;
    } else {
      body = (await copy.json()) as { json?: unknown } | null;
    }
    return body?.json;
  } catch {
    return undefined;
  }
}
const REQUEST_ID = /^[\w.-]{8,64}$/;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Headers every answer of the API carries unless a handler set them (F-07). */
const SECURITY_HEADERS: readonly (readonly [string, string])[] = [
  ['x-content-type-options', 'nosniff'],
  ['x-frame-options', 'DENY'],
  ['referrer-policy', 'no-referrer'],
];

/** Whether the `origin` of a request names another hostname than the request itself (F-08). */
function foreignOrigin(origin: string, requestUrl: string): boolean {
  try {
    return new URL(origin).hostname.toLowerCase() !== new URL(requestUrl).hostname.toLowerCase();
  } catch {
    return true;
  }
}

/** `413`: the body is larger than the API reads (F-09), in the shape of the other answers. */
function tooLarge(requestId: string): Response {
  const body = {
    json: { defined: false, code: 'PAYLOAD_TOO_LARGE', status: 413, message: 'Request too large' },
    meta: [],
  };
  return new Response(JSON.stringify(body), {
    status: 413,
    headers: { 'content-type': 'application/json', 'x-request-id': requestId },
  });
}

type Outcome = { ok: true } | { ok: false; reason: string };

/** The environment the admin role connects with: a change of it is a new check. */
const connectionKey = (): string =>
  Object.entries(process.env)
    .filter(([name]) => /^ADMIN_.*DATABASE_URL/.test(name))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, value]) => `${name}=${value}`)
    .join('\n');

export function createAdminApp(deps: AdminDeps = {}): Hono<AdminEnv> {
  const app = new Hono<AdminEnv>();
  const fleetTick =
    deps.fleetTick === undefined
      ? (budgetMs: number) => runFleetTick({ budgetMs })
      : deps.fleetTick;
  const rolloutTick =
    deps.rolloutTick === undefined
      ? (budgetMs: number) => runRolloutTick({ budgetMs })
      : deps.rolloutTick;
  const listGiven =
    deps.cronDrainSeams?.databaseIds !== undefined ||
    deps.cronPartsSeams?.databaseIds !== undefined;
  const capacityTick = deps.capacityTick ?? (listGiven ? false : databaseCapacityTick);
  const lifecycleTick =
    deps.lifecycleTick === undefined
      ? (budgetMs: number) => runLifecycleTick({ budgetMs })
      : deps.lifecycleTick;
  const reachLook = deps.reachLook ?? (() => lookAtDatabases({ host: 'cron' }));
  const staffTasks =
    deps.staffTasks ??
    ((budgetMs: number, askedMs?: number) => runStaffTasks({ budgetMs, askedMs }));
  const report: (error: unknown, info: { requestId: string }) => unknown =
    deps.reportError ??
    ((error, info) => {
      console.error(
        info.requestId,
        scrubSecrets(String((error as Error | undefined)?.stack ?? error)),
      );
      return reportError(error, info);
    });

  // 0. cookies whose name only looks like one of ours (`middleware/host-cookie.ts` of @erp/server).
  app.use('/api/*', cookieNamesStage(['__Secure-erp_admin.session_token']));
  // 1. request id and error mapping.
  app.use('/api/*', async (c, next) => {
    const given = c.req.header('x-request-id');
    const requestId = given && REQUEST_ID.test(given) ? given : newId();
    c.set('requestId', requestId);
    await next();
    c.res.headers.set('x-request-id', requestId);
    for (const [name, value] of SECURITY_HEADERS) {
      if (!c.res.headers.has(name)) c.res.headers.set(name, value);
    }
  });
  // Settings unfit for production (`staffSettingsRefusal`: the test hosting mode `DEPLOY_MODE`,
  // then the domains): the staff API serves nothing (503), read per request.
  const refusal = staffSettingsRefusal();
  if (refusal) console.error(`admin api: refusing to serve: ${refusal.problem}`);
  app.use('*', async (c, next) => {
    const refused = staffSettingsRefusal();
    if (refused !== null) return domainSettingsResponse(c.get('requestId'), refused.reason);
    return next();
  });
  // State-changing calls started from another hostname are refused before anything runs (F-08);
  // a request without `origin` passes. Ports are ignored.
  app.use('/api/*', async (c, next) => {
    const origin = c.req.header('origin');
    if (
      origin !== undefined &&
      !SAFE_METHODS.has(c.req.method) &&
      foreignOrigin(origin, c.req.url)
    ) {
      return adminErrorResponse('FORBIDDEN', c.get('requestId'));
    }
    return next();
  });
  // No body of more than 2 MB is read (F-09).
  app.use(
    '/api/*',
    bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => tooLarge(c.get('requestId')) }),
  );
  // A procedure is called with `POST` and nothing else (`procedureMethodStage` of the client API).
  app.use(`${RPC_PREFIX}/*`, async (c, next) =>
    c.req.method === 'POST' ? next() : adminErrorResponse('NOT_FOUND', c.get('requestId')),
  );
  // A connection failure of the database before a procedure ran (session, gate) is
  // `SERVICE_UNAVAILABLE` (design part 31, 2.10), the client API's answer; every other error a 500.
  app.onError((error, c) => {
    const requestId = c.get('requestId') ?? newId();
    if (hostingRefusal(error)) return hostingRefusalResponse(requestId);
    const busy = busySeconds(error);
    if (busy !== null) return tenantBusyResponse(busy, requestId);
    logDatabaseMismatch(error);
    try {
      void Promise.resolve(report(error, { requestId })).catch(() => {});
    } catch {}
    return isDbUnavailable(error) ? serviceUnavailable(requestId) : adminInternalError(requestId);
  });
  app.notFound((c) => adminErrorResponse('NOT_FOUND', c.get('requestId')));

  // 2. health: the admin role must not see across tenants, nor hold a right where `erp_ops` holds
  // them (assertSafeDbRole), cached for 60 s from the start of the check, an unsafe one for 30 s; the
  // database is asked (`select 1`) on every call, and calls that overlap share one ping.
  const ping = deps.ping ?? (() => pingDb('admin'));
  let cached: { key: string; at: number; outcome: Outcome } | undefined;
  let inFlight: Promise<void> | undefined;
  const sharedPing = (): Promise<void> => {
    if (!inFlight) {
      const p = Promise.resolve()
        .then(ping)
        .finally(() => {
          if (inFlight === p) inFlight = undefined;
        });
      inFlight = p;
    }
    return inFlight;
  };
  app.get('/api/health', async (c) => {
    const refused = staffSettingsRefusal();
    if (refused !== null) return c.json({ ok: false, reason: refused.reason }, 503);
    const key = connectionKey();
    const keep = cached?.outcome.ok === false ? UNSAFE_TTL_MS : HEALTH_TTL_MS;
    const at = Date.now();
    // A clock that was set back counts as expired.
    if (!cached || cached.key !== key || at < cached.at || at - cached.at >= keep) {
      try {
        await assertSafeDbRole('admin');
        cached = { key, at, outcome: { ok: true } };
      } catch (error) {
        if (!(error instanceof UnsafeDbRoleError)) {
          // The database cannot be reached: not cached, so the next call asks again.
          return c.json({ ok: false, reason: 'database-unavailable' }, 503);
        }
        cached = { key, at, outcome: { ok: false, reason: error.reason } };
      }
    }
    // An unsafe role answers its own reason; no ping is made.
    if (!cached.outcome.ok) return c.json(cached.outcome, 503);
    try {
      await sharedPing();
    } catch {
      return c.json({ ok: false, reason: 'database-unavailable' }, 503);
    }
    // Counts only: this answers without a sign-in, and an id may name a customer.
    return c.json({ ...cached.outcome, staffReach: reachCounts() }, 200);
  });

  const drainIds = deps.cronDrainSeams?.databaseIds;
  const partsSeams: CronPartsSeams = {
    ...(drainIds ? { databaseIds: async () => [...drainIds] } : {}),
    ...deps.cronPartsSeams,
  };

  // 2a. the platform's default design pack (QDSN.3), before any session, so the staff sign-in
  // page can show it: a pack key only, never cached by the browser. The same settings refusal as
  // /api/health; a stored key the registry does not know is answered as `default`.
  app.get('/api/design/default', async (c) => {
    const refused = staffSettingsRefusal();
    if (refused !== null) return c.json({ ok: false, reason: refused.reason }, 503);
    c.header('cache-control', 'no-cache');
    try {
      return c.json({ design: await storedPlatformPack() }, 200);
    } catch {
      return c.json({ ok: false, reason: 'database-unavailable' }, 503);
    }
  });

  // 2b. the scheduled call: the secret opens it, nothing else does. It reads no cookie and no
  // session and is mounted before the sign-in and the gate, which it does not pass through.
  app.on(['GET', 'POST'], '/api/internal/cron', async (c) => {
    const startedAt = Date.now();
    const requestId = c.get('requestId');
    if (!secretMatches(givenSecret((name) => c.req.header(name)))) {
      return adminErrorResponse('UNAUTHENTICATED', requestId);
    }
    // Begun first, so that the rules of the fleet tick have what this pass finds.
    const looking = reachLook ? reachLook().catch((): DatabaseLook[] => []) : null;
    /** What the looks found by the end of the route; null when none ran. */
    const found = async (): Promise<DatabaseLook[] | null> => {
      if (!looking) return null;
      try {
        return await answersWithin(lifecycleCronBudgetMs(startedAt), looking);
      } catch {
        // No time is left: what is known by now, the others `unknown`.
        return looksSoFar();
      }
    };
    /** One pass of the staff tasks; the default never throws, the catch is for an injected one. */
    const takeTasks = async (askedMs?: number): Promise<StaffTasksSummary | null> => {
      if (!staffTasks) return null;
      try {
        return await staffTasks(lifecycleCronBudgetMs(startedAt), askedMs);
      } catch (error) {
        console.error('admin cron: staff tasks failed', scrubError(error));
        throttledReport(
          (e, info) => Promise.resolve(report(e, info)).then(() => undefined),
          'admin-cron:staff-tasks',
          reportableError(error, 'admin cron: staff tasks failed'),
          { requestId },
        );
        return null;
      }
    };
    if (c.req.query('only') === ONLY_STAFF_TASKS) {
      const tasks = await takeTasks();
      const looks = await found();
      await settleReports();
      return c.json({ staffTasks: tasks, ...(looks ? { reach: reachAnswer(looks) } : {}) });
    }
    const clock = partsSeams.now ?? (() => new Date());
    const deadline = clock().getTime() + DRAIN_BUDGET_MS;
    let drain: CronDrainSummary & { unreached?: string[] } = { ran: false, jobs: 0, failed: 0 };
    if (dispatchConfigured()) {
      try {
        registerStaffJobs();
        const r = await drainOnce({
          ...deps.cronDrainSeams,
          budgetMs: DRAIN_BUDGET_MS - TICKS_RESERVE_MS,
          role: 'admin',
          tenantRole: 'reach',
          kind: 'staff',
          queues: ['staff'],
          dispatch: false,
        });
        drain = {
          ran: r.ran,
          jobs: r.jobs,
          failed: r.failed,
          ...(r.unreached ? { unreached: r.unreached } : {}),
        };
      } catch (error) {
        console.error('admin cron: drain failed', scrubError(error));
        throttledReport(
          (e, info) => Promise.resolve(report(e, info)).then(() => undefined),
          'admin-cron:drain',
          reportableError(error, 'admin cron: drain failed'),
          { requestId },
        );
      }
    }
    // Somebody may be waiting for these: before the ticks.
    const tasks = await takeTasks(CRON_ASKED_MS);
    // After the drain, within what is left of the drain's time; it never throws.
    await partsTick({ seams: partsSeams, deadline, report, requestId });
    if (capacityTick) await capacityTick({ deadline, now: clock, report, requestId });
    // The fleet tick runs after the drain, also without the dispatch URL.
    let fleet: FleetTickSummary | null = null;
    if (fleetTick) {
      try {
        fleet = await fleetTick(fleetCronBudgetMs(startedAt));
      } catch (error) {
        console.error('admin cron: fleet tick failed', scrubError(error));
        throttledReport(
          (e, info) => Promise.resolve(report(e, info)).then(() => undefined),
          'admin-cron:fleet',
          reportableError(error, 'admin cron: fleet tick failed'),
          { requestId },
        );
      }
    }
    // The rollout tick runs after the fleet tick, with what is left of the cron budget.
    let rollouts: RolloutTickSummary | null = null;
    if (rolloutTick) {
      try {
        rollouts = await rolloutTick(rolloutCronBudgetMs(startedAt));
      } catch (error) {
        console.error('admin cron: rollout tick failed', scrubError(error));
        throttledReport(
          (e, info) => Promise.resolve(report(e, info)).then(() => undefined),
          'admin-cron:rollouts',
          reportableError(error, 'admin cron: rollout tick failed'),
          { requestId },
        );
      }
    }
    // The lifecycle tick runs last, with what is left of the cron budget; it never throws, the
    // catch is for an injected one.
    let lifecycle: LifecycleTickSummary | null = null;
    if (lifecycleTick) {
      try {
        lifecycle = await lifecycleTick(lifecycleCronBudgetMs(startedAt));
      } catch (error) {
        console.error('admin cron: lifecycle tick failed', scrubError(error));
        throttledReport(
          (e, info) => Promise.resolve(report(e, info)).then(() => undefined),
          'admin-cron:lifecycle',
          reportableError(error, 'admin cron: lifecycle tick failed'),
          { requestId },
        );
      }
    }
    const looks = await found();
    await settleReports();
    // `staffTasks` and `lifecycle` are in the answer only when they did something: an idle tick, a
    // tick turned off and a failed one add no key (the answer of the earlier tracks stays as it was).
    return c.json({
      drain,
      fleet,
      rollouts,
      ...(tasks && staffTasksDidWork(tasks) ? { staffTasks: tasks } : {}),
      ...(lifecycle && lifecycleDidWork(lifecycle) ? { lifecycle } : {}),
      ...(looks ? { reach: reachAnswer(looks) } : {}),
    });
  });

  // 2c. the ops store's local download links (the token is the permission): mounted only while
  // the local stand-in is active, and it asks again per request, so production answers 404.
  mountOpsLocalRoute(app);

  // 3. staff sign-in: only the allow-listed routes reach the library, the rest answer 404.
  const signIn = staffAuthRouter(deps.staffAuth);
  app.all(`${STAFF_AUTH_BASE_PATH}/*`, (c) => signIn.fetch(c.req.raw));

  // 4 and 5. the gate, then the oRPC router with the staff audit.
  // The oRPC handler answers an error of a procedure itself, so `onError` never sees it: the
  // interceptor hands it to the reporter first (not awaited, a failing reporter changes no
  // answer). A contract error below status 500 is an answer, not a failure. A connection failure
  // of the database becomes `SERVICE_UNAVAILABLE` with `retry-after`, as in the client API; one
  // inside a started transaction stays a 500.
  const handler = new RPCHandler(deps.router ?? procedures, {
    interceptors: [
      async (options) => {
        try {
          return await options.next();
        } catch (error) {
          // The tenant's database refuses the request: an answer to retry, not a failure.
          const refusal = hostingRefusal(error);
          if (refusal)
            throw new ORPCError(...hostingRefusalError(options.context as object, refusal));
          // A save held up by the swap of a restore: try again (docs/DECISIONS.md KR3-23).
          const busy = busySeconds(error);
          if (busy !== null) throw tenantBusyError(busy);
          logDatabaseMismatch(error);
          // What failed in a staff task was reported by its runner, where the error itself is.
          if ((!(error instanceof ORPCError) || error.status >= 500) && !reportedByRunner(error)) {
            try {
              const { requestId } = options.context as AdminContext;
              void Promise.resolve(report(error, { requestId })).catch(() => {});
            } catch {}
          }
          if (isDbUnavailable(error)) {
            throw serviceUnavailableError();
          }
          throw error;
        }
      },
    ],
  });
  const readSession: StaffSessionReader =
    deps.getStaffSession ?? ((request) => getStaffSession(request, deps.staffAuth));
  const write = deps.audit ?? staffAudit;
  app.all(
    `${RPC_PREFIX}/*`,
    gateStage({
      getStaffSession: readSession,
      rolePermissions: deps.rolePermissions ?? tableRolePermissions(),
    }),
    async (c) => {
      const requestId = c.get('requestId');
      const staff = c.get('staff');
      const procedure = procedurePath(c.req.raw).replaceAll('/', '.');
      const input = changesSomething(procedure) ? await inputOf(c.req.raw) : undefined;
      const staffTask = c.req.header(STAFF_TASK_HEADER);
      const audit = staffAuditScope({ staffId: staff.staffId, procedure, input, requestId }, write);
      const context: AdminContext = {
        requestId,
        staff,
        permissions: c.get('permissions'),
        audit,
        ...(staffTask === undefined ? {} : { staffTask }),
      };
      const { matched, response } = await handler.handle(c.req.raw, {
        prefix: RPC_PREFIX,
        context,
      });
      if (!matched) return adminErrorResponse('NOT_FOUND', requestId);
      // A change is audited once it succeeded: the handler's row, when it recorded one in its own
      // transaction and that committed, is kept (same id); otherwise the row is written here.
      if (audit.audited && response.ok) await audit.record();
      await retryAfterOf(response);
      return withRetryAfter(context, response);
    },
  );
  app.all('/api/*', (c) => adminErrorResponse('NOT_FOUND', c.get('requestId')));
  startFundsPort();
  return app;
}
