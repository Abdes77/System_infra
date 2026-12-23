// Items 5 to 8 of the request path for `/api/rpc/*`, driven by each procedure's `meta`:
// on a tenant host the tenant state is read first, a session whose sign-in methods were switched
// off answers `UNAUTHENTICATED` before any limit acts on it (T05S14a F1), and the tenant's request
// bucket is charged (`rate.tenant`, design part 6, 2.8); then scope, session and membership, the
// user's bucket (`rate.user`), tenant state (closed, the non-payment stage), feature key, the
// access of the member (configuration, policy, record store) and grant, the quota of a procedure
// that grows one (`meta.quota`, `402 QUOTA_EXCEEDED`), then the oRPC router with the base
// context. A procedure with `meta.access: 'lazy'` (only `changes.since`) gets the way to build
// the access instead of the access (`ctx.buildAccess`); it is charged, capped and refused by the
// limits as any other.
// Every procedure of the contract passes through here whether or not a handler exists yet, so a
// handler written later cannot skip a step. Every answer on a tenant host carries the
// `RateLimit-*` headers of the bucket with the least left. Once the tenant state is known the
// tenant's cap on database work is set (design part 6, 2.9); a transaction refused by it
// (`TenantBusyError`, in the access loading, a lazy `buildAccess` or a handler) answers
// `429 TENANT_BUSY` and is never reported, and what the cap counted in observe is added to the
// request's usage as `over.db.concurrent`. A transaction the tenant's database refuses because the
// tenant is moving (`hosting.ts`, design part 30, 2.4) answers `503 TENANT_MOVING` in the same way.
// All of these checks are `authorizeProcedure`, which a signed-in route outside `/api/rpc` calls
// too (`routes/audit-export.ts`). A connection failure of the database answers
// `503 SERVICE_UNAVAILABLE` (design part 31, 2.10).
import { contract, contractToJson, type ErrorCode, type ProcedureMeta } from '@erp/api-contract';
import {
  getTenantDb,
  isDbUnavailable,
  setTenantWorkLimit,
  TenantBusyError,
  tenantWorkSettingsOf,
} from '@erp/db';
import type { AttributeCache, RoleCache } from '@erp/permissions/server';
import { ORPCError, type Router } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import type { Context, MiddlewareHandler } from 'hono';
import { type AuthSession, type ClientAuth, signinSwitchedOff } from '../auth/index.ts';
import { holdsGrant, withAccess } from '../context.ts';
import { over } from '../limits/mode.ts';
import { quotaRefusal } from '../limits/quota.ts';
import { chargeRate, rateLimitedResponse, rateStoreOf, setRateHeaders } from '../limits/rate.ts';
import { overOfTenantWork } from '../limits/tenant-work.ts';
import { usageOf } from '../usage.ts';
import { type AppEnv, noGrants, type RequestContext, type TenantState } from './context.ts';
import {
  fail,
  retryAfterOf,
  serviceUnavailableError,
  tenantBusyError,
  tenantBusyResponse,
} from './errors.ts';
import {
  hostingRefusal,
  hostingRefusalError,
  hostingRefusalResponse,
  logDatabaseMismatch,
  WRONG_REGION_ERROR,
  withRetryAfter,
  wrongRegionRefusal,
} from './hosting.ts';
import type { ErrorReporter } from './report.ts';
import { authenticate, type SessionOutcome } from './session.ts';
import { stageRefusal } from './stage.ts';
import type { RuntimeReader } from './tenant-state.ts';

/**
 * Whether a session's sign-in methods were switched off (T05S14a F1): on the platform address by
 * the deployment alone; on a workspace host by the tenant's features, and only while the tenant
 * is active (an inactive tenant answers "not found" instead).
 */
async function switchedOff(
  session: AuthSession,
  host: { tenant: unknown },
  runtime: TenantState | null,
  auth?: ClientAuth,
): Promise<boolean> {
  if (!host.tenant) return signinSwitchedOff(session, null, auth);
  if (runtime?.status !== 'active') return false;
  return signinSwitchedOff(session, runtime.features, auth);
}

export const RPC_PREFIX = '/api/rpc';

// `stageRefusal` lives in stage.ts (it loads no sign-in code); callers keep importing it here.
export { stageRefusal };

/** The meta of every procedure of the contract by its path (`records/list`). */
const METAS: ReadonlyMap<string, ProcedureMeta> = new Map(
  contractToJson(contract).procedures.map((p) => [
    p.path.replaceAll('.', '/'),
    p.meta as unknown as ProcedureMeta,
  ]),
);

/**
 * The only procedures that may set `meta.access: 'lazy'` (docs/design/part-06.md 2.3): a poll of
 * the change feed that finds nothing new is answered from memory, without the member's access.
 */
export const LAZY_ACCESS_PROCEDURES: ReadonlySet<string> = new Set(['changes/since']);

/**
 * The startup check of `meta.access`: throws when a procedure is lazy and has a `grant` (the
 * grant check reads the access, which a lazy procedure does not load first), is not of scope
 * `tenant`, or is not in `LAZY_ACCESS_PROCEDURES`. `rpcStage` runs it when the app is made.
 */
export function checkLazyAccess(metas: ReadonlyMap<string, ProcedureMeta>): void {
  for (const [path, meta] of metas) {
    if (meta.access === undefined) continue;
    if (meta.access !== 'lazy') {
      throw new Error(`procedure ${path}: unknown access "${String(meta.access)}"`);
    }
    if (meta.grant !== undefined) {
      throw new Error(`procedure ${path}: a lazy access procedure cannot have a grant`);
    }
    if (meta.scope !== 'tenant') {
      throw new Error(`procedure ${path}: only a procedure of scope tenant can be lazy`);
    }
    if (!LAZY_ACCESS_PROCEDURES.has(path)) {
      throw new Error(`procedure ${path}: only ${[...LAZY_ACCESS_PROCEDURES]} may be lazy`);
    }
  }
}

/** What the checks of a request need, the same for every procedure and signed-in route. */
export interface AuthorizeDeps {
  auth?: ClientAuth | undefined;
  runtime: RuntimeReader;
  /** Whether the user holds a grant; default: the grants of the user's roles. */
  holdsGrant?: ((ctx: RequestContext, grant: string) => Promise<boolean>) | undefined;
  /** The cache of role assignments; default the loader's shared one (30 s). */
  roles?: RoleCache | undefined;
  /** The cache of user attributes; default the loader's shared one (30 s). */
  attributes?: AttributeCache | undefined;
  /** Receives every error of a handler that is answered as a 500; none when absent. */
  report?: ErrorReporter | undefined;
}

export interface RpcDeps extends AuthorizeDeps {
  router: Router<never, RequestContext>;
  /** The meta of each procedure by its path (`records/list`); default the contract's. */
  metas?: ReadonlyMap<string, ProcedureMeta> | undefined;
}

/**
 * Whether an error thrown inside a procedure is one to report: anything that is not one of the
 * contract's errors (the oRPC handler answers it as a 500), and a contract error of status 500
 * or more. `NOT_FOUND`, `VALIDATION` and the like are answers, not failures.
 */
function reportable(error: unknown): boolean {
  return !(error instanceof ORPCError) || error.status >= 500;
}

/** The procedure path of a request: `/api/rpc/records/list` is `records/list`. */
export function procedurePath(request: Request): string {
  const { pathname } = new URL(request.url);
  return pathname.slice(RPC_PREFIX.length).replace(/^\/+|\/+$/g, '');
}

/**
 * Marks an answer of the API as never to be cached (design part 13, 4.1): a handler's answer and
 * every refusal alike, unless it already says how it may be cached.
 */
function noStore(response: Response): Response {
  if (!response.headers.has('cache-control')) response.headers.set('cache-control', 'no-store');
  return response;
}

/**
 * The grant check of `meta.grant`: the one key, or any key of a list (the first held key
 * passes); an empty list refuses everyone. `ask` is asked once per key.
 */
export async function holdsAnyGrant(
  ctx: RequestContext,
  grant: string | readonly string[],
  ask: (ctx: RequestContext, grant: string) => Promise<boolean>,
): Promise<boolean> {
  for (const key of typeof grant === 'string' ? [grant] : grant) {
    if (await ask(ctx, key)) return true;
  }
  return false;
}

/** The context of a call that passed every check, or the answer that refuses it. */
export type Authorized = { ok: true; ctx: RequestContext } | { ok: false; response: Response };

const refused = (response: Response): Authorized => ({ ok: false, response });

/**
 * Items 5 to 8 of the request path for one call with `meta`, in the order the head of this file
 * names: switched-off sign-in, the front door, the request buckets, the kind of host, session and
 * its tenant (tenancy.md §6.2: 401 before membership), membership, tenant state and non-payment
 * stage, feature, the member's access, the grant and the quota. Every rpc call passes it
 * (`rpcStage`), and so does a route outside `/api/rpc` that serves a signed-in member
 * (`routes/audit-export.ts`), with the meta of the procedure it stands for: these checks exist
 * once. One of them does not act there: the front door's stage takes a place only for a request of
 * `/api/rpc/` (`limits/front-door.ts`), so for such a route `c.get('frontDoor')` is unset. It is
 * not refused by the tenant's cap on requests at a time and does not count towards it; the
 * tenant's cap on database work and both request buckets hold for it as for any call.
 * Without `meta` (an unknown path) the answer is "not found", after the tenant's bucket. It writes
 * nothing and calls no procedure. A caller ends its request with `endOfTenantRequest`.
 */
export async function authorizeProcedure(
  c: Context<AppEnv>,
  meta: ProcedureMeta | undefined,
  deps: AuthorizeDeps,
): Promise<Authorized> {
  const host = c.get('host');
  // On a tenant host the tenant state is read first. The session of a procedure that needs one
  // is looked up next, only so that a session whose sign-in methods were switched off is
  // refused before any limit acts on it; then the front door's outcome is answered and the
  // tenant's bucket is charged for every other request of the host (public procedures, unknown
  // paths and requests without a session included). The refusals of the session and of the
  // state (inactive, stage, feature) still answer after the tenant's bucket.
  let runtime: TenantState | null = null;
  if (host.tenant) runtime = await deps.runtime.get(host.tenant.id);
  try {
    return await authorizeInState(c, meta, runtime, deps);
  } catch (error) {
    // The cap on database work refused a transaction of a check (the access loading).
    if (error instanceof TenantBusyError) {
      return refused(tenantBusyResponse(error.retryAfterSeconds, c.get('requestId')));
    }
    // The tenant's database refused it there (a move or restore): answered here too, so the
    // answer carries the `RateLimit-*` headers of the charges already made.
    if (hostingRefusal(error)) return refused(hostingRefusalResponse(c.get('requestId')));
    // The rest is `onError`'s, a database of another region included (`404`, as an unknown host).
    throw error;
  }
}

/** The checks of `authorizeProcedure`, once the tenant state is known. */
async function authorizeInState(
  c: Context<AppEnv>,
  meta: ProcedureMeta | undefined,
  runtime: TenantState | null,
  deps: AuthorizeDeps,
): Promise<Authorized> {
  const refuse = (code: ErrorCode, data?: unknown): Authorized => refused(fail(c, code, data));
  const host = c.get('host');
  const requestId = c.get('requestId');
  if (host.tenant) {
    setTenantWorkLimit(host.tenant.id, tenantWorkSettingsOf(runtime?.limits ?? {}));
  }

  // Sign-in before the limits (T05S14a F1; docs/DECISIONS.md, T06C merge of main (T05)): a
  // session whose methods were switched off is absent, so it answers `UNAUTHENTICATED` before
  // the front door's answer, any `over.*` count and any bucket charge. On a workspace host only
  // while the tenant is active: an inactive one answers "not found" after the session below.
  let outcome: SessionOutcome | null = null;
  const features = runtime?.features ?? [];
  if (meta && (meta.scope === 'app') === (host.scope === 'app') && meta.scope !== 'public') {
    outcome = await authenticate(c.req.raw, host, requestId, deps.auth, features);
    // Also for a session refused for its network: switched off, it is absent from everywhere.
    const session = outcome.ok || outcome.status === 'NETWORK_NOT_ALLOWED' ? outcome.session : null;
    if (session && (await switchedOff(session, host, runtime, deps.auth))) {
      return refuse('UNAUTHENTICATED');
    }
  }

  // The front door (`limits/front-door.ts`, before the usage stage) let this request wait its
  // whole wait: it is answered here, so it is counted like any other request. In observe it
  // found the tenant's full `db.concurrent` taken: counted as `over.db.concurrent`.
  const door = c.get('frontDoor');
  if (door?.busy) return refused(tenantBusyResponse(door.busy.retryAfterSeconds, requestId));
  if (door?.over && host.tenant) {
    const usage = usageOf(c.req.raw);
    if (usage) over({ usage, tenantId: host.tenant.id }, 'db.concurrent');
    else void over({ tenantId: host.tenant.id }, 'db.concurrent');
  }

  if (host.tenant) {
    const limited = await chargeRate(c, {
      tenantId: host.tenant.id,
      limits: runtime?.limits ?? {},
    });
    if (limited) return refused(rateLimitedResponse(c, limited, requestId));
  }

  // An unknown path, and a procedure on the wrong kind of host, are both "not found".
  if (!meta) return refuse('NOT_FOUND');
  if ((meta.scope === 'app') !== (host.scope === 'app')) return refuse('NOT_FOUND');

  const headers = new Headers(c.req.raw.headers);
  headers.set('host', new URL(c.req.raw.url).host);
  let ctx: RequestContext = {
    requestId,
    scope: meta.scope,
    host: host.hostname,
    tenant: host.tenant,
    user: null,
    actor: { userId: null, staffId: null, requestId },
    headers,
    auth: deps.auth,
    features: [],
    limits: {},
    db: null,
    session: null,
    runtime: null,
    config: null,
    schema: null,
    policy: null,
    store: null,
    configVersion: 0,
    attributesHash: '',
    grants: noGrants(),
    usage: usageOf(c.req.raw),
    rateStore: rateStoreOf(c.req.raw),
  };

  if (meta.scope !== 'public') {
    // Looked up above, before the limits.
    const found = outcome ?? (await authenticate(c.req.raw, host, requestId, deps.auth, features));
    if (!found.ok) {
      return refuse(found.status, 'data' in found ? found.data : undefined);
    }
    ctx = { ...ctx, session: found.session, user: found.user, actor: found.actor };
    if (host.tenant) {
      const limited = await chargeRate(c, {
        tenantId: host.tenant.id,
        limits: runtime?.limits ?? {},
        subject: { kind: 'user', id: found.user.id },
      });
      if (limited) return refused(rateLimitedResponse(c, limited, requestId));
    }
  }

  if (host.tenant) {
    // A switched-off session of an active tenant was refused above, before the limits.
    if (runtime?.status !== 'active') return refuse('NOT_FOUND');
    // The non-payment stage, never `runtime.locked` (the frozen column of `tenant_runtime`).
    const code = stageRefusal(meta, runtime.billing.stage);
    if (code) return refuse(code);
    if (!runtime.features.includes(meta.feature)) return refuse('NOT_FOUND');
    ctx = {
      ...ctx,
      runtime,
      features: runtime.features,
      limits: runtime.limits,
      db: getTenantDb(host.tenant.id),
    };
  }

  // Item 8: configuration, schema, policy and record store of the member. A lazy procedure
  // (`changes.since`, checked at startup to have no grant) gets the way to build them instead,
  // the same `withAccess` with the same request and caches, run only when its handler asks.
  const access = (base: RequestContext): Promise<RequestContext> =>
    withAccess(base, c.req.raw, { roles: deps.roles, attributes: deps.attributes });
  if (meta.access === 'lazy') {
    const base = ctx;
    let built: Promise<RequestContext> | undefined;
    ctx = { ...ctx, buildAccess: () => (built ??= access(base)) };
  } else {
    ctx = await access(ctx);
  }

  if (
    meta.grant !== undefined &&
    !(await holdsAnyGrant(ctx, meta.grant, deps.holdsGrant ?? holdsGrant))
  ) {
    return refuse('FORBIDDEN');
  }

  // A procedure that grows a quota (design part 6, 2.12) is refused while the tenant's measured
  // amount is at or above its limit; in observe mode only `over.<key>` is counted.
  if (meta.quota !== undefined && host.tenant) {
    const full = await quotaRefusal(
      { tenantId: host.tenant.id, limits: ctx.limits, usage: ctx.usage },
      meta.quota,
    );
    if (full) return refuse('QUOTA_EXCEEDED', full);
  }
  return { ok: true, ctx };
}

/**
 * The end of a request that `authorizeProcedure` checked, whatever its answer: what the tenant's
 * cap on database work counted in observe is added to its usage, and the answer (when there is
 * one) gets the `RateLimit-*` headers of the bucket with the least left.
 */
export function endOfTenantRequest(c: Context<AppEnv>, answer: Headers | null): void {
  overOfTenantWork(c.req.raw, c.get('host')?.tenant?.id);
  if (answer) setRateHeaders(c.req.raw, answer);
}

export function rpcStage(deps: RpcDeps): MiddlewareHandler<AppEnv> {
  const metas = deps.metas ?? METAS;
  checkLazyAccess(metas);
  // The oRPC handler turns an error of a handler into its 500 answer itself, so the app's
  // `onError` never sees it: the interceptor hands it to the reporter first (never awaited, a
  // failing reporter changes no answer). A refusal of the database cap is turned into the
  // contract's `TENANT_BUSY` before that, so it is answered as a 429 and not reported. A
  // connection failure of the database is reported and becomes `SERVICE_UNAVAILABLE` (design part
  // 31, 2.10); one inside a started transaction stays a 500.
  const handler = new RPCHandler(deps.router as Router<never, RequestContext>, {
    interceptors: [
      async (options) => {
        try {
          return await options.next();
        } catch (thrown) {
          // The tenant's database refuses the request: an answer to retry, not a failure.
          const refusal = hostingRefusal(thrown);
          if (refusal) throw new ORPCError(...hostingRefusalError(options.context, refusal));
          // A database another region serves: an unknown host, not a failure.
          if (wrongRegionRefusal(thrown)) throw new ORPCError(...WRONG_REGION_ERROR);
          logDatabaseMismatch(thrown);
          let error = thrown;
          if (thrown instanceof TenantBusyError) error = tenantBusyError(thrown.retryAfterSeconds);
          const report = deps.report;
          if (report !== undefined && reportable(error)) {
            const { requestId } = options.context;
            try {
              Promise.resolve(report(error, { requestId })).catch(() => {});
            } catch {
              // A reporter that throws at once changes no answer either.
            }
          }
          if (isDbUnavailable(error)) {
            throw serviceUnavailableError();
          }
          throw error;
        }
      },
    ],
  });
  const stage = async (c: Context<AppEnv>): Promise<Response> => {
    const checked = await authorizeProcedure(c, metas.get(procedurePath(c.req.raw)), deps);
    if (!checked.ok) return checked.response;

    const { matched, response } = await handler.handle(c.req.raw, {
      prefix: RPC_PREFIX,
      context: checked.ctx,
    });
    if (!matched) return fail(c, 'NOT_FOUND');
    response.headers.set('x-request-id', c.get('requestId'));
    await retryAfterOf(response);
    return withRetryAfter(checked.ctx, response);
  };
  return async (c) => {
    let answer: Response | undefined;
    try {
      answer = await stage(c);
    } finally {
      endOfTenantRequest(c, answer?.headers ?? null);
    }
    return noStore(answer);
  };
}
