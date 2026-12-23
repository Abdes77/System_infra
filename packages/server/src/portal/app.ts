// createPortalApp(deps): the portal API (docs/design/part-20.md 2.2 and 4.2), a second Hono app
// that serves portal hosts only. It is built from the request-path pieces it shares with the
// member API (`middleware/common.ts`, `stage.ts`, `runtime.ts`, `allowance.ts`) and loads nothing
// of the sign-in library, `auth/`, `billing/` or `procedures/`: no member procedure and no
// `/api/auth/*` route exists here. The order of the stages:
//   request id (`p-<id>`, a sent one ignored), security headers with `x-robots-tag`, the origin
//   check (F-08), the 2 MB body limit (F-09), the settings refusal (with `PORTAL_DOMAIN`), the
//   build check, open routes, the portal host, the state gate, usage, host routes, `/api/rpc/*`
//   to the portal procedures, everything else 404.
// The gate sets the tenant's cap on database work from its limits (design part 6, 2.9, track
// T06C), a refusal of that cap answers `429 TENANT_BUSY` (here and in `rpc.ts`), and what it
// counted in observe is added to the request's usage. As in the member API (`middleware/rpc.ts`),
// the limits are those after the billing state is applied (`portalRuntimeReader`, track T06B),
// and the cap is set before the gate's and `rpc.ts`'s billing refusals (inactive, stage). The
// request buckets of the portal (`rate.tenant`, `rate.portal`) come with track T20C (design part
// 20, 2.18).
// The gate runs before the host routes and before usage (DECISIONS, T20AS04): a portal that is off
// answers 404 on bootstrap and sign-in too, and a refused request records no usage.
import { isDbUnavailable, TenantBusyError } from '@erp/db';
import { newId } from '@erp/db/id';
import { RecordTypeMovingError } from '@erp/records';
import type { Router } from '@orpc/server';
import { Hono } from 'hono';
import { overOfTenantWork } from '../limits/tenant-work.ts';
import { allowanceIn } from '../middleware/allowance.ts';
import { buildCheck } from '../middleware/build-check.ts';
import {
  bodyLimitStage,
  originStage,
  requestIdStage,
  securityHeadersStage,
  settingsRefusalStage,
} from '../middleware/common.ts';
import type { AppEnv } from '../middleware/context.ts';
import {
  errorResponse,
  internalError,
  recordTypeMovingResponse,
  serviceUnavailable,
  tenantBusyResponse,
} from '../middleware/errors.ts';
import {
  hostingRefusal,
  hostingRefusalResponse,
  logDatabaseMismatch,
} from '../middleware/hosting.ts';
import { type ErrorReporter, reportError } from '../middleware/report.ts';
import { type RuntimeReader, runtimeReaderWith } from '../middleware/runtime.ts';
import { usageStage } from '../middleware/usage.ts';
import { defaultUsageWriter, type UsageWriter } from '../usage.ts';
import type { PortalContext, PortalEnv } from './context.ts';
import { PORTAL_DOMAIN_INVALID, portalDomainProblem } from './domain.ts';
import { portalHostStage } from './host.ts';
import { portalRouter } from './procedures.ts';
import { type PortalRouteDeps, portalRoutes } from './routes/index.ts';
import { PORTAL_RPC_PREFIX, portalRpcStage } from './rpc.ts';
import { PORTAL_START_MIN_MS } from './signin.ts';
import { portalSettingsReader, portalStateStage } from './state.ts';

/** The floor of the sign-in start's answer (design 2.5); defined with the sign-in in `signin.ts`. */
export { PORTAL_START_MIN_MS };

/** The default wait of the start floor: a timer, set again while it fired early. */
async function timerSleep(ms: number): Promise<void> {
  const end = performance.now() + ms;
  for (let left = ms; left > 0; left = end - performance.now()) {
    await new Promise((resolve) => setTimeout(resolve, Math.ceil(left)));
  }
}

/** No body of more than 2 MB is read on a portal host. */
const MAX_BODY_BYTES = 2 * 1024 * 1024;

export interface PortalAppDeps {
  /** The handlers of the portal contract; default: `portalRouter`. */
  router?: Router<never, PortalContext>;
  /** The clock of the tenant-state and settings caches. */
  now?: () => number;
  /** Writes the usage of a request (one call per request); default: `usage_add`. */
  usage?: UsageWriter;
  /** Called for an error no handler answered; default: Sentry when SENTRY_DSN is set. */
  reportError?: ErrorReporter;
  /**
   * The least time the sign-in start and verify take to answer; default `PORTAL_START_MIN_MS`
   * (800 ms). The verify keeps the start's floor so its time does not tell whether a challenge
   * has a code row (T20AS15).
   */
  startMinMs?: number;
  /** How the sign-in start and verify wait for their floor; default a timer. */
  sleep?: (ms: number) => Promise<void>;
}

/** The headers every portal answer carries unless its route set them. */
const PORTAL_HEADERS: readonly (readonly [string, string])[] = [
  ['x-robots-tag', 'noindex, nofollow'],
  ['cache-control', 'private, no-store'],
];

/** The portal's own settings problem: a production `PORTAL_DOMAIN` that is unfit. */
const portalSettingsProblem = () => {
  const problem = portalDomainProblem();
  return problem === null ? null : { reason: PORTAL_DOMAIN_INVALID, problem };
};

/** The portal's tenant state: the plan's limits as they are (a portal has no seats). */
const planLimits = async (
  _tenantId: string,
  runtime: { limits: Record<string, number> },
): Promise<Record<string, number>> => runtime.limits;

/**
 * The portal's tenant-state reader: the plan's limits (no seats) with the billing state applied
 * as the member API applies it (`allowanceIn`): a trial's offer features are off and its limits
 * hold, a read-only policy keeps only its `readonly_features` (T06B third merge review: a feature
 * off for a tenant is off everywhere).
 */
export function portalRuntimeReader(now?: () => number): RuntimeReader {
  return runtimeReaderWith(planLimits, now, allowanceIn);
}

export function createPortalApp(deps: PortalAppDeps = {}): Hono<PortalEnv> {
  const app = new Hono<PortalEnv>();
  const report = deps.reportError ?? reportError;
  const runtime = portalRuntimeReader(deps.now);
  const settings = portalSettingsReader(deps.now);
  const routeDeps: PortalRouteDeps = {
    startMinMs: deps.startMinMs ?? PORTAL_START_MIN_MS,
    sleep: deps.sleep ?? timerSleep,
  };
  // The shared stages are written for the member app's variables, which the portal's extend.
  const shared = app as unknown as Hono<AppEnv>;

  // 1. request id (never the sent one), headers, origin, body limit, settings refusal.
  shared.use(
    '*',
    requestIdStage(() => `p-${newId()}`),
  );
  shared.use('*', securityHeadersStage(PORTAL_HEADERS));
  shared.use('*', originStage());
  shared.use(
    '*',
    bodyLimitStage(() => MAX_BODY_BYTES),
  );
  shared.use('*', settingsRefusalStage(portalSettingsProblem));
  app.onError((error, c) => {
    const requestId = c.get('requestId') ?? newId();
    // The cap on database work (design part 6, 2.9) refused a transaction outside a handler (the
    // settings read of the gate, a sign-in route, the session read): an answer, not a failure,
    // as in the member API.
    if (error instanceof TenantBusyError) {
      return tenantBusyResponse(error.retryAfterSeconds, requestId);
    }
    // The tenant's database refuses the request (a move or restore, design part 30, 2.4), also
    // outside a handler: an answer to retry, not a failure, as in the member API. A wrong route
    // stays the internal error and writes its one log line of database ids.
    if (hostingRefusal(error)) return hostingRefusalResponse(requestId);
    logDatabaseMismatch(error);
    // A route outside `/api/rpc` wrote a record of a type that is being moved: the same.
    if (error instanceof RecordTypeMovingError) return recordTypeMovingResponse(error, requestId);
    Promise.resolve(report(error, { requestId })).catch(() => {});
    // A connection failure of the database outside a handler (the host, the gate, a sign-in route,
    // the session read) is `SERVICE_UNAVAILABLE` (design part 31, 2.10), as in the member API.
    return isDbUnavailable(error) ? serviceUnavailable(requestId) : internalError(requestId);
  });
  app.notFound((c) => errorResponse('NOT_FOUND', undefined, c.get('requestId')));

  // 2. build check.
  shared.use('*', buildCheck());

  for (const m of portalRoutes) if (m.stage === 'open') m.mount(app, routeDeps);

  // 3. the portal host, then the gate: runtime, feature `portal`, settings, the stage `shut`.
  shared.use('*', portalHostStage());
  app.use('*', portalStateStage({ runtime, settings }));

  // Usage: one `usage_add` call when a request the gate let through ends.
  shared.use('*', usageStage(deps.usage ?? defaultUsageWriter));
  // What the tenant's cap on database work counted in observe goes into the request's usage as
  // `over.db.concurrent`, as in the member API (`overOfTenantWork`).
  app.use('*', async (c, next) => {
    try {
      await next();
    } finally {
      overOfTenantWork(c.req.raw, c.get('host')?.tenant?.id);
    }
  });

  for (const m of portalRoutes) if (m.stage === 'host') m.mount(app, routeDeps);

  app.all(
    `${PORTAL_RPC_PREFIX}/*`,
    portalRpcStage({
      router: deps.router ?? (portalRouter as unknown as Router<never, PortalContext>),
      runtime,
      report,
    }),
  );
  app.all('*', (c) => errorResponse('NOT_FOUND', undefined, c.get('requestId')));
  return app;
}
