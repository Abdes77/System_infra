// createApp(deps): the client API, one Hono app mounted at /api on every hostname. The order of
// middleware is docs/ARCHITECTURE.md section 4, items 1 to 7:
//   1 request id, error mapping, Sentry    2 build check            3 host (tenant by hostname)
//   4 /api/auth/* (allow-list)             5 session + membership   6 tenant state (closed, locked)
//   7 the oRPC router, feature keys and grants per procedure `meta`
//   `/api/v1/*` (the public API) takes its own path from the usage stage on, in place of 4 to 7: a
//   bearer credential instead of the session (api-keys/stage.ts)
//   9 usage: one usage_add call when a request of a tenant ends (after the host stage)
// With the option `workspace` (the staff workspace's address, design part 19, 2.36) the app serves
// that one hostname as an alias of one tenant's host: see middleware/workspace.ts.
import { isDbUnavailable } from '@erp/db';
import { newId } from '@erp/db/id';
import type { AttributeCache, RoleCache } from '@erp/permissions/server';
import type { Router } from '@orpc/server';
import { type Context, Hono } from 'hono';
import {
  LOCAL_UPLOAD_PATH,
  localObjectStore,
  MAX_ATTACHMENT_BYTES,
} from './adapters/object-store.ts';
import { startFundsPort } from './advertising/funds/index.ts';
import { plainAnswerStage, publicApiStage } from './api-keys/stage.ts';
import { bindAnswer } from './auth/after-answer.ts';
import {
  AUTH_BASE_PATH,
  authRouter,
  authWorkspaceOf,
  type ClientAuth,
  createAuth,
} from './auth/index.ts';
import { routeOf } from './auth/router.ts';
import { billingChanges } from './billing/index.ts';
import { workspaceResolver } from './domain.ts';
import { type FrontDoor, frontDoor, frontDoorStage } from './limits/front-door.ts';
import { bindRateStore, type RateStore } from './limits/rate.ts';
import { buildCheck } from './middleware/build-check.ts';
import { busySeconds } from './middleware/busy.ts';
import {
  bodyLimitStage,
  ORIGIN_EXEMPT_ROUTES,
  originStage,
  procedureMethodStage,
  requestIdStage,
  securityHeadersStage,
  settingsRefusalStage,
} from './middleware/common.ts';
import type { AppEnv, RequestContext } from './middleware/context.ts';
import {
  errorResponse,
  fail,
  internalError,
  serviceUnavailable,
  tenantBusyResponse,
  tooLarge,
} from './middleware/errors.ts';
import { hostStage } from './middleware/host.ts';
import { cookieNamesStage } from './middleware/host-cookie.ts';
import {
  hostingRefusal,
  hostingRefusalResponse,
  logDatabaseMismatch,
  wrongRegionRefusal,
} from './middleware/hosting.ts';
import { networkGate } from './middleware/network.ts';
import { PRIVATE_PATHS, privatePathStage } from './middleware/private-paths.ts';
import { type ErrorReporter, reportError } from './middleware/report.ts';
import {
  OPEN_ROUTE_LIMITS,
  type OpenRouteLimit,
  routeLimiter,
  signedRouteLimiter,
} from './middleware/route-limiter.ts';
import { type AuthorizeDeps, RPC_PREFIX, rpcStage } from './middleware/rpc.ts';
import { type FreshRuntimeReader, runtimeReader } from './middleware/tenant-state.ts';
import { usageStage } from './middleware/usage.ts';
import {
  otherHostRefusal,
  servesOpenRoute,
  staffGate,
  type WorkspaceAlias,
  type WorkspaceOption,
  workspaceAlias,
} from './middleware/workspace.ts';
import { procedures } from './procedures/index.ts';
import { mountAuditExport } from './routes/audit-export.ts';
import { INBOX_WIDGET_MESSAGES_PATH, INBOX_WIDGET_SESSION_PATH } from './routes/inbox-widget.ts';
import { type RouteModule, routes } from './routes/index.ts';
import { errorAnswer, SCIM_BODY_BYTES, SCIM_PATH, scimTooLarge } from './scim/errors.ts';
import { registerSites } from './sites/register.ts';
import { SAML_ACS_BODY_BYTES, SAML_ACS_PATH } from './sso/saml.ts';
import { defaultUsageWriter, type UsageWriter } from './usage.ts';

export interface AppDeps {
  /**
   * The sign-in instance; default: the shared one, or with `workspace` one made for that address
   * (`createAuth({ workspace })`). An instance made for another address, or for none while
   * `workspace` is set, makes `createApp` throw.
   */
  auth?: ClientAuth;
  /** The route modules; default: `routes` of `routes/index.ts`. */
  routes?: readonly RouteModule[];
  /** The handlers of the oRPC router; default: `procedures`. */
  router?: Router<never, RequestContext>;
  /** The cache of role assignments; default the shared one of the loader (30 s). */
  roles?: RoleCache;
  /**
   * The cache of user attributes (design part 12, 2.8); default the shared one of the loader
   * (30 s). A test injects its own, with its clock.
   */
  attributes?: AttributeCache;
  /** Whether the user holds a grant of a procedure's `meta`; default: the grants of their roles. */
  holdsGrant?: (ctx: RequestContext, grant: string) => Promise<boolean>;
  /** Called for an error no handler answered; default: Sentry when SENTRY_DSN is set. */
  reportError?: ErrorReporter;
  /** Writes the usage of a request (one call per request); default: `usage_add`. */
  usage?: UsageWriter;
  /** The clock of the tenant-state cache and of the hostname cache of the host stage. */
  now?: () => number;
  /**
   * The request buckets of this app (design part 6, 2.8); default the process's (`rateStore()`,
   * replaceable with `setRateStore`).
   */
  rateStore?: RateStore;
  /**
   * The cap on each tenant's requests in flight in this app (`limits/front-door.ts`); default a
   * fresh one per app.
   */
  frontDoor?: FrontDoor;
  /**
   * The staff workspace's address (design part 19, 2.36): `host` is served as an alias of the
   * tenant host `tenantHost`, and no other hostname is. Only the workspace deployment sets it,
   * from its WORKSPACE_HOST and WORKSPACE_TENANT_HOST; unset, nothing changes. `createApp` throws
   * when either is blank or not a hostname, when both are one host, or when `host` is a platform
   * address.
   */
  workspace?: WorkspaceOption;
  /**
   * The per-address limits in memory in front of the open routes; default `OPEN_ROUTE_LIMITS`.
   * Each app makes its own limiters, so two apps of one process never share counts.
   */
  openRouteLimits?: readonly OpenRouteLimit[];
}

/** The Stripe webhook below the sign-in base path, as the auth router names it. */
const STRIPE_WEBHOOK_ROUTE = 'POST /stripe/webhook';

const MAX_BODY_BYTES = 2 * 1024 * 1024;
/** A CSV import is the one request of up to 5 MB of text (and the JSON around it), either form. */
const IMPORT_PATHS: ReadonlySet<string> = new Set([
  '/api/rpc/records/importCsv',
  '/api/rpc/records/importStart',
]);
const IMPORT_BODY_BYTES = 12 * 1024 * 1024;
/**
 * The upload of the local object store takes one attachment (routes/files-local.ts), but only
 * while that stand-in is active: in production or with a bucket the route does not exist, so its
 * path keeps the 2 MB limit like every other path.
 */
const isLocalUpload = (method: string, path: string): boolean =>
  method === 'PUT' &&
  path.startsWith(LOCAL_UPLOAD_PATH) &&
  /^[^/]+$/.test(path.slice(LOCAL_UPLOAD_PATH.length)) &&
  localObjectStore() !== null;

/**
 * Exempt from the own-host origin guard (F-08), beside the one route of `ORIGIN_EXEMPT_ROUTES`
 * (./middleware/common.ts), as exact method and path: the website chat's two POST routes
 * (TINB2S18), which a tenant's own website calls from its origin and which check that origin
 * against the channel's allowed origins instead. They read no cookie and act only for the bearer
 * token or public key the request carries. No prefix matches.
 */
const ORIGIN_CHECKED_ROUTES: ReadonlySet<string> = new Set([
  `POST ${INBOX_WIDGET_SESSION_PATH}`,
  `POST ${INBOX_WIDGET_MESSAGES_PATH}`,
]);

/**
 * No body of more than 2 MB is read (F-09); a CSV import 12 MB, the stand-in upload 25 MB, a SAML
 * answer 256 KB, a SCIM request 1 MB.
 */
function bodyLimitOf(method: string, path: string): number {
  if (IMPORT_PATHS.has(path)) return IMPORT_BODY_BYTES;
  if (isLocalUpload(method, path)) return MAX_ATTACHMENT_BYTES;
  if (path === SAML_ACS_PATH) return SAML_ACS_BODY_BYTES;
  if (path.startsWith(`${SCIM_PATH}/`)) return SCIM_BODY_BYTES;
  return MAX_BODY_BYTES;
}

/** The answer past `bodyLimitOf`: a directory gets SCIM's error shape. */
const bodyTooLarge = (c: Context<AppEnv>): Response =>
  c.req.path.startsWith(`${SCIM_PATH}/`)
    ? errorAnswer(scimTooLarge())
    : tooLarge(c.get('requestId'));

/**
 * The sign-in instance of an app: on the workspace's address one made for that alias (design part
 * 19, 2.36), so sessions, codes and invitations there belong to the alias's tenant and host; else
 * the given one or (undefined) the shared one. Throws on an instance of another address, or of an
 * address where the app serves none or none where it serves one.
 */
function appAuth(
  given: ClientAuth | undefined,
  alias: WorkspaceAlias | null,
): ClientAuth | undefined {
  const made = given ? authWorkspaceOf(given) : null;
  if (!alias) {
    if (made) throw new Error('createApp: the sign-in instance was made for a workspace address');
    return given;
  }
  if (!given) return createAuth({ workspace: alias });
  if (!made || made.host !== alias.host || made.tenantHost !== alias.tenantHost) {
    throw new Error('createApp: the sign-in instance was not made for this workspace address');
  }
  return given;
}

/** The sign-out: refused neither for an old build nor for what the workspace may no longer use. */
const LEAVING: readonly string[] = [`POST ${AUTH_BASE_PATH}/sign-out`];

export function createApp(deps: AppDeps = {}): Hono<AppEnv> {
  registerSites();
  const app = new Hono<AppEnv>();
  const router = deps.router ?? (procedures as unknown as Router<never, RequestContext>);
  const report = deps.reportError ?? reportError;
  const modules = deps.routes ?? routes;
  const alias = deps.workspace ? workspaceAlias(deps.workspace) : null;
  // 4 and 5: one sign-in instance for /api/auth/*, the session stage and `ctx.auth`.
  const auth = appAuth(deps.auth, alias);
  // One tenant-state reader for the staff gate and the oRPC stage, so one clock moves both.
  const runtime = paymentAwareReader(deps.now);

  // 0. cookies whose name only looks like one of ours (middleware/host-cookie.ts).
  app.use('/api/*', cookieNamesStage(['__Secure-erp.session_token']));
  // 1. request id and error mapping.
  app.use('/api/*', requestIdStage());
  // The public API answers plain JSON, also what the stages below refuse.
  app.use('/api/v1/*', plainAnswerStage());
  app.use('/api/*', securityHeadersStage());
  for (const path of PRIVATE_PATHS) app.use(path, privatePathStage());
  // No answer of a procedure is ever cached (design part 13, 4.1; the device key travels in
  // one): also a refusal written before the procedure stage (foreign origin, body too large,
  // build check, unknown host) and a 500 of `onError` for an error thrown outside a handler.
  app.use('/api/*', async (c, next) => {
    await next();
    if (c.req.path.startsWith(`${RPC_PREFIX}/`) && !c.res.headers.has('cache-control')) {
      c.res.headers.set('cache-control', 'no-store');
    }
  });
  // Settings unfit for production (the test hosting mode `DEPLOY_MODE`, QDEP.2, the tenant
  // domain, item 1.11, the hosting's CNAME target and `AI_TASK_OVERRIDES`): see
  // `settingsRefusalStage`.
  app.use('*', settingsRefusalStage());
  // The workspace's address: every other hostname answers 404 on every path.
  if (alias) app.use('*', otherHostRefusal(alias));
  // State-changing calls started from another hostname are refused before anything runs (F-08).
  // Only the exact calls of these two sets are exempt; where each is named, it is said what they check
  // themselves instead.
  app.use('/api/*', originStage(new Set([...ORIGIN_CHECKED_ROUTES, ...ORIGIN_EXEMPT_ROUTES])));
  // Meta's webhook counts only refused signatures: before any body is read (route-limiter.ts).
  app.use('/api/*', signedRouteLimiter());
  app.use('/api/*', bodyLimitStage(bodyLimitOf, bodyTooLarge));
  app.use(`${RPC_PREFIX}/*`, procedureMethodStage());
  // A connection failure of the database before a procedure ran (host stage, session, tenant
  // state, access) is `SERVICE_UNAVAILABLE` (design part 31, 2.10); every other error a 500.
  app.onError((error, c) => {
    const requestId = c.get('requestId') ?? newId();
    // The cap on database work refused a transaction of a route outside `/api/rpc` (design part
    // 6, 2.9), or the swap of a restore held up its save: an answer, not a failure.
    const busy = busySeconds(error);
    if (busy !== null) return tenantBusyResponse(busy, requestId);
    // The tenant's database refuses the request (a move or restore): an answer to retry, not a failure.
    if (hostingRefusal(error)) return hostingRefusalResponse(requestId);
    // A tenant whose database another region serves (an open webhook route, whose tenant comes from
    // a provider's id): an unknown host.
    if (wrongRegionRefusal(error)) return errorResponse('NOT_FOUND', undefined, requestId);
    logDatabaseMismatch(error);
    Promise.resolve(report(error, { requestId })).catch(() => {});
    return isDbUnavailable(error) ? serviceUnavailable(requestId) : internalError(requestId);
  });
  app.notFound((c) => errorResponse('NOT_FOUND', undefined, c.get('requestId')));

  // 2. build check.
  app.use('/api/*', buildCheck(LEAVING));

  // 2a. the open routes' limits per address, in memory, for every method: before the host stage,
  // any database read and the route's handler (route-limiter.ts). On the workspace's address
  // they run after the other-host refusal above, so another hostname is never counted.
  for (const limit of deps.openRouteLimits ?? OPEN_ROUTE_LIMITS) {
    app.use(limit.route, routeLimiter(limit));
  }

  // On the workspace's address only `/api/health` of the open routes.
  for (const m of modules) if (servesOpenRoute(m, alias)) m.mount(app);

  // 3. host.
  // The tenant of a hostname is kept a few seconds (`workspaceResolver`, `HOST_CACHE_MS`); the
  // workspace's address reads its tenant on every request.
  app.use('/api/*', hostStage(alias, workspaceResolver(deps.now)));

  // The workspace's address serves a tenant only while it is active and holds `staff`; a refused
  // request writes no usage.
  if (alias) app.use('/api/*', staffGate(runtime, LEAVING));

  // The app's own request buckets, when it was given some, for `chargeRate`.
  const rate = deps.rateStore;
  if (rate) {
    app.use('/api/*', (c, next) => {
      bindRateStore(c.req.raw, rate);
      return next();
    });
  }

  // The front door (design part 6, 2.9; docs/DECISIONS.md T06CS11a): each tenant's requests of
  // `/api/rpc` and `/api/v1` in flight in this app are capped. Before the usage stage, so a place is held until
  // the request's usage is written, and a request refused there is still counted.
  app.use('/api/*', frontDoorStage(deps.frontDoor ?? frontDoor(), runtime));

  // Usage (item 9): one `usage_add` call when the request ends, for requests of a tenant.
  app.use('/api/*', usageStage(deps.usage ?? defaultUsageWriter));

  for (const m of modules) if (m.stage === 'host') m.mount(app, { auth: deps.auth });

  // 4. sign-in: only the allow-listed paths reach the library, and from outside a tenant's
  // network allow-list no session of it is made or used (`networkGate`).
  if (alias) {
    // No Stripe event is taken on the workspace's address (the allow-list itself is frozen).
    app.all('/api/auth/*', (c, next) =>
      routeOf(c.req.raw) === STRIPE_WEBHOOK_ROUTE ? fail(c, 'NOT_FOUND') : next(),
    );
  }
  app.all('/api/auth/*', (c) => {
    // Work kept back until the answer has left (`afterAnswer`) waits for this response.
    bindAnswer(c.req.raw, c.env);
    return authRouter(auth, networkGate({ auth }, c.get('host'))).fetch(c.req.raw);
  });

  // 5 to 7. session, membership, tenant state, feature: one set of checks
  // (`authorizeProcedure`) for the oRPC router and the signed-in routes outside it.
  const checks: AuthorizeDeps = {
    auth,
    runtime,
    holdsGrant: deps.holdsGrant,
    roles: deps.roles,
    attributes: deps.attributes,
    report,
  };
  mountAuditExport(app, '/api/audit/export', checks);
  app.all(
    '/api/rpc/*',
    rpcStage({
      ...checks,
      router,
    }),
  );
  // The public API. `GET /api/v1/openapi.json` is an open route, answered above.
  app.all('/api/v1/*', publicApiStage({ router, runtime, report }));
  app.all('/api/*', (c) => fail(c, 'NOT_FOUND'));
  startFundsPort();
  return app;
}

/**
 * The tenant-state reader of one app. Its 30 s cache starts afresh whenever a payment event
 * changed a non-payment clock in this process, so a paid invoice unlocks the workspace at once.
 */
function paymentAwareReader(now?: () => number): FreshRuntimeReader {
  let reader = runtimeReader(now);
  let seen = billingChanges();
  const current = (): FreshRuntimeReader => {
    if (billingChanges() !== seen) {
      seen = billingChanges();
      reader = runtimeReader(now);
    }
    return reader;
  };
  return {
    get: (tenantId) => current().get(tenantId),
    fresh: (tenantId) => current().fresh(tenantId),
  };
}
