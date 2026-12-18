// Items 5 to 8 of the request path for `/api/rpc/*`, driven by each procedure's `meta`:
// on a tenant host the tenant state is read and the tenant's request bucket charged first
// (`rate.tenant`, design part 6, 2.8), then scope, session and membership, the user's bucket
// (`rate.user`), tenant state (closed, the non-payment stage), feature key, the access of the
// member (configuration, policy, record store) and grant, the quota of a procedure that grows one
// (`meta.quota`, `402 QUOTA_EXCEEDED`), then the oRPC router with the base context. A procedure
// with `meta.access: 'lazy'` (only `changes.since`) gets the way to build the access instead of
// the access (`ctx.buildAccess`); it is charged, capped and refused by the limits as any other.
// Every procedure of the contract passes through here whether or not a handler exists yet, so a
// handler written later cannot skip a step. Every answer on a tenant host carries the
// `RateLimit-*` headers of the bucket with the least left. Once the tenant state is known the
// tenant's cap on database work is set (design part 6, 2.9); a transaction refused by it
// (`TenantBusyError`, in the access loading, a lazy `buildAccess` or a handler) answers
// `429 TENANT_BUSY` and is never reported, and what the cap counted in observe is added to the
// request's usage as `over.db.concurrent`.
import { contract, contractToJson, type ErrorCode, type ProcedureMeta } from '@erp/api-contract';
import {
  type BillingStageName,
  getTenantDb,
  setTenantWorkLimit,
  TenantBusyError,
  takeTenantWorkOver,
  tenantWorkSettingsOf,
} from '@erp/db';
import type { AttributeCache, RoleCache } from '@erp/permissions/server';
import { ORPCError, type Router } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import type { MiddlewareHandler } from 'hono';
import type { ClientAuth } from '../auth/index.ts';
import { holdsGrant, withAccess } from '../context.ts';
import { over } from '../limits/mode.ts';
import { quotaRefusal } from '../limits/quota.ts';
import { chargeRate, rateLimitedResponse, rateStoreOf, setRateHeaders } from '../limits/rate.ts';
import { usageOf } from '../usage.ts';
import { type AppEnv, noGrants, type RequestContext, type TenantState } from './context.ts';
import { fail, tenantBusyError, tenantBusyResponse } from './errors.ts';
import type { ErrorReporter } from './report.ts';
import { authenticate } from './session.ts';
import type { RuntimeReader } from './tenant-state.ts';

export const RPC_PREFIX = '/api/rpc';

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

export interface RpcDeps {
  router: Router<never, RequestContext>;
  /** The meta of each procedure by its path (`records/list`); default the contract's. */
  metas?: ReadonlyMap<string, ProcedureMeta> | undefined;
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

/**
 * Whether an error thrown inside a procedure is one to report: anything that is not one of the
 * contract's errors (the oRPC handler answers it as a 500), and a contract error of status 500
 * or more. `NOT_FOUND`, `VALIDATION` and the like are answers, not failures.
 */
function reportable(error: unknown): boolean {
  return !(error instanceof ORPCError) || error.status >= 500;
}

/**
 * The one decision of the non-payment stage (docs/design/part-01.md 2.5): `shut` refuses every
 * procedure that is not `lockExempt` with `TENANT_LOCKED`; `restricted` (read-only) refuses every
 * procedure that is neither `lockExempt` nor `effect: 'read'` with `TENANT_READ_ONLY`. A procedure
 * without `effect` counts as `change`. `null`: the stage allows the call.
 */
export function stageRefusal(
  meta: Pick<ProcedureMeta, 'lockExempt' | 'effect'>,
  stage: BillingStageName,
): Extract<ErrorCode, 'TENANT_LOCKED' | 'TENANT_READ_ONLY'> | null {
  if (meta.lockExempt) return null;
  if (stage === 'shut') return 'TENANT_LOCKED';
  if (stage === 'restricted' && (meta.effect ?? 'change') !== 'read') return 'TENANT_READ_ONLY';
  return null;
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

/**
 * After a request of a tenant: what the tenant's cap on database work counted in observe since the
 * last time is added as `over.db.concurrent`, to the request's usage when it has one.
 */
function overOfRequest(request: Request, tenantId: string | undefined): void {
  if (!tenantId) return;
  const count = takeTenantWorkOver(tenantId);
  if (count === 0) return;
  const usage = usageOf(request);
  if (usage) over({ usage, tenantId }, 'db.concurrent', count);
  else void over({ tenantId }, 'db.concurrent', count);
}

/**
 * A handler's `TENANT_BUSY` answer gets `Retry-After` with its `retryAfterSeconds`, as the
 * refusal written by this stage has. Only a 429 without the header is read (a copy of its body).
 */
async function retryAfterOfBusy(response: Response): Promise<void> {
  if (response.status !== 429 || response.headers.has('Retry-After')) return;
  const body = (await response
    .clone()
    .json()
    .catch(() => null)) as { json?: { code?: unknown; data?: { retryAfterSeconds?: unknown } } };
  const seconds = body?.json?.data?.retryAfterSeconds;
  if (body?.json?.code === 'TENANT_BUSY' && typeof seconds === 'number') {
    response.headers.set('Retry-After', String(seconds));
  }
}

export function rpcStage(deps: RpcDeps): MiddlewareHandler<AppEnv> {
  const metas = deps.metas ?? METAS;
  checkLazyAccess(metas);
  // The oRPC handler turns an error of a handler into its 500 answer itself, so the app's
  // `onError` never sees it: the interceptor hands it to the reporter first (never awaited, a
  // failing reporter changes no answer). A refusal of the database cap is turned into the
  // contract's `TENANT_BUSY` before that, so it is answered as a 429 and not reported.
  const handler = new RPCHandler(deps.router as Router<never, RequestContext>, {
    interceptors: [
      async (options) => {
        try {
          return await options.next();
        } catch (thrown) {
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
          throw error;
        }
      },
    ],
  });
  const stage: MiddlewareHandler<AppEnv> = async (c) => {
    const meta = metas.get(procedurePath(c.req.raw));
    const host = c.get('host');
    const requestId = c.get('requestId');

    // The front door (`limits/front-door.ts`, before the usage stage) let this request wait its
    // whole wait: it is answered here, so it is counted like any other request. In observe it
    // found the tenant's full `db.concurrent` taken: counted as `over.db.concurrent`.
    const door = c.get('frontDoor');
    if (door?.busy) return tenantBusyResponse(door.busy.retryAfterSeconds, requestId);
    if (door?.over && host.tenant) {
      const usage = usageOf(c.req.raw);
      if (usage) over({ usage, tenantId: host.tenant.id }, 'db.concurrent');
      else void over({ tenantId: host.tenant.id }, 'db.concurrent');
    }

    // On a tenant host the tenant state is read first, and the tenant's bucket is charged for
    // every request of the host (public procedures and unknown paths included) before the session
    // lookup. The refusals of the state (inactive, stage, feature) still answer after the session.
    let runtime: TenantState | null = null;
    if (host.tenant) runtime = await deps.runtime.get(host.tenant.id);
    try {
      return await afterState(c, meta, runtime);
    } catch (error) {
      // The cap on database work refused a transaction outside a handler (the access loading).
      if (error instanceof TenantBusyError) {
        return tenantBusyResponse(error.retryAfterSeconds, requestId);
      }
      throw error;
    }
  };
  /** The rest of the stage, once the tenant state is known. */
  const afterState = async (
    c: Parameters<MiddlewareHandler<AppEnv>>[0],
    meta: ProcedureMeta | undefined,
    runtime: TenantState | null,
  ): Promise<Response> => {
    const host = c.get('host');
    const requestId = c.get('requestId');
    if (host.tenant) {
      setTenantWorkLimit(host.tenant.id, tenantWorkSettingsOf(runtime?.limits ?? {}));
      const refused = await chargeRate(c, {
        tenantId: host.tenant.id,
        limits: runtime?.limits ?? {},
      });
      if (refused) return rateLimitedResponse(c, refused, requestId);
    }

    // An unknown path, and a procedure on the wrong kind of host, are both "not found".
    if (!meta) return fail(c, 'NOT_FOUND');
    if ((meta.scope === 'app') !== (host.scope === 'app')) return fail(c, 'NOT_FOUND');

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
      const outcome = await authenticate(c.req.raw, host, requestId, deps.auth);
      if (!outcome.ok) return fail(c, outcome.status);
      ctx = { ...ctx, session: outcome.session, user: outcome.user, actor: outcome.actor };
      if (host.tenant) {
        const refused = await chargeRate(c, {
          tenantId: host.tenant.id,
          limits: runtime?.limits ?? {},
          subject: { kind: 'user', id: outcome.user.id },
        });
        if (refused) return rateLimitedResponse(c, refused, requestId);
      }
    }

    if (host.tenant) {
      if (runtime?.status !== 'active') return fail(c, 'NOT_FOUND');
      // The non-payment stage, never `runtime.locked` (the frozen column of `tenant_runtime`).
      const refused = stageRefusal(meta, runtime.billing.stage);
      if (refused) return fail(c, refused);
      if (!runtime.features.includes(meta.feature)) return fail(c, 'NOT_FOUND');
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
      return fail(c, 'FORBIDDEN');
    }

    // A procedure that grows a quota (design part 6, 2.12) is refused while the tenant's measured
    // amount is at or above its limit; in observe mode only `over.<key>` is counted.
    if (meta.quota !== undefined && host.tenant) {
      const refused = await quotaRefusal(
        { tenantId: host.tenant.id, limits: ctx.limits, usage: ctx.usage },
        meta.quota,
      );
      if (refused) return fail(c, 'QUOTA_EXCEEDED', refused);
    }

    const { matched, response } = await handler.handle(c.req.raw, {
      prefix: RPC_PREFIX,
      context: ctx,
    });
    if (!matched) return fail(c, 'NOT_FOUND');
    response.headers.set('x-request-id', requestId);
    await retryAfterOfBusy(response);
    return response;
  };
  return async (c, next) => {
    let response: Awaited<ReturnType<typeof stage>>;
    try {
      response = await stage(c, next);
    } finally {
      overOfRequest(c.req.raw, c.get('host')?.tenant?.id);
    }
    if (!(response instanceof Response)) return response;
    setRateHeaders(c.req.raw, response.headers);
    return noStore(response);
  };
}
