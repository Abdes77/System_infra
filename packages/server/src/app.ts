// createApp(deps): the client API, one Hono app mounted at /api on every hostname. The order of
// middleware is docs/ARCHITECTURE.md section 4, items 1 to 7:
//   1 request id, error mapping, Sentry    2 build check            3 host (tenant by hostname)
//   4 /api/auth/* (allow-list)             5 session + membership   6 tenant state (closed, locked)
//   7 the oRPC router, feature keys and grants per procedure `meta`
//   9 usage: one usage_add call when a request of a tenant ends (after the host stage)
import { newId } from '@erp/db/id';
import type { RoleCache } from '@erp/permissions/server';
import type { Router } from '@orpc/server';
import { Hono } from 'hono';
import { authRouter, type ClientAuth } from './auth/index.ts';
import { billingChanges } from './billing/index.ts';
import { buildCheck } from './middleware/build-check.ts';
import type { AppEnv, RequestContext } from './middleware/context.ts';
import { errorResponse, fail, internalError } from './middleware/errors.ts';
import { hostStage } from './middleware/host.ts';
import { type ErrorReporter, reportError } from './middleware/report.ts';
import { rpcStage } from './middleware/rpc.ts';
import { type RuntimeReader, runtimeReader } from './middleware/tenant-state.ts';
import { usageStage } from './middleware/usage.ts';
import { procedures } from './procedures/index.ts';
import { type RouteModule, routes } from './routes/index.ts';
import { defaultUsageWriter, type UsageWriter } from './usage.ts';

export interface AppDeps {
  /** The sign-in instance; default: the shared one. */
  auth?: ClientAuth;
  /** The route modules; default: `routes` of `routes/index.ts`. */
  routes?: readonly RouteModule[];
  /** The handlers of the oRPC router; default: `procedures`. */
  router?: Router<never, RequestContext>;
  /** The cache of role assignments; default the shared one of the loader (30 s). */
  roles?: RoleCache;
  /** Whether the user holds a grant of a procedure's `meta`; default: the grants of their roles. */
  holdsGrant?: (ctx: RequestContext, grant: string) => Promise<boolean>;
  /** Called for an error no handler answered; default: Sentry when SENTRY_DSN is set. */
  reportError?: ErrorReporter;
  /** Writes the usage of a request (one call per request); default: `usage_add`. */
  usage?: UsageWriter;
  /** The clock of the tenant-state cache. */
  now?: () => number;
}

const REQUEST_ID = /^[\w.-]{8,64}$/;

export function createApp(deps: AppDeps = {}): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const report = deps.reportError ?? reportError;
  const modules = deps.routes ?? routes;

  // 1. request id and error mapping.
  app.use('/api/*', async (c, next) => {
    const given = c.req.header('x-request-id');
    const requestId = given && REQUEST_ID.test(given) ? given : newId();
    c.set('requestId', requestId);
    await next();
    c.res.headers.set('x-request-id', requestId);
  });
  app.onError((error, c) => {
    const requestId = c.get('requestId') ?? newId();
    Promise.resolve(report(error, { requestId })).catch(() => {});
    return internalError(requestId);
  });
  app.notFound((c) => errorResponse('NOT_FOUND', undefined, c.get('requestId')));

  // 2. build check.
  app.use('/api/*', buildCheck());

  for (const m of modules) if (m.stage === 'open') m.mount(app);

  // 3. host.
  app.use('/api/*', hostStage());

  // Usage (item 9): one `usage_add` call when the request ends, for requests of a tenant.
  app.use('/api/*', usageStage(deps.usage ?? defaultUsageWriter));

  for (const m of modules) if (m.stage === 'host') m.mount(app);

  // 4. sign-in: only the allow-listed paths reach the library.
  const auth = deps.auth;
  app.all('/api/auth/*', (c) => authRouter(auth).fetch(c.req.raw));

  // 5 to 7. session, membership, tenant state, feature, the oRPC router.
  app.all(
    '/api/rpc/*',
    rpcStage({
      router: deps.router ?? (procedures as unknown as Router<never, RequestContext>),
      auth,
      runtime: paymentAwareReader(deps.now),
      holdsGrant: deps.holdsGrant,
      roles: deps.roles,
    }),
  );
  app.all('/api/*', (c) => fail(c, 'NOT_FOUND'));
  return app;
}

/**
 * The tenant-state reader of one app. Its 30 s cache starts afresh whenever a payment event
 * changed a non-payment clock in this process, so a paid invoice unlocks the workspace at once.
 */
function paymentAwareReader(now?: () => number): RuntimeReader {
  let reader = runtimeReader(now);
  let seen = billingChanges();
  return {
    get(tenantId) {
      if (billingChanges() !== seen) {
        seen = billingChanges();
        reader = runtimeReader(now);
      }
      return reader.get(tenantId);
    },
  };
}
