// Items 5 to 8 of the request path for `/api/rpc/*`, driven by each procedure's `meta`:
// on a tenant host the tenant state is read and the tenant's request bucket charged first
// (`rate.tenant`, design part 6, 2.8), then scope, session and membership, the user's bucket
// (`rate.user`), tenant state (closed, the non-payment stage), feature key, the access of the
// member (configuration, policy, record store) and grant, then the
// oRPC router with the base context. Every procedure of the contract passes through here whether
// or not a handler exists yet, so a handler written later cannot skip a step. Every answer on a
// tenant host carries the `RateLimit-*` headers of the bucket with the least left.
import { contract, contractToJson, type ErrorCode, type ProcedureMeta } from '@erp/api-contract';
import { type BillingStageName, getTenantDb } from '@erp/db';
import type { AttributeCache, RoleCache } from '@erp/permissions/server';
import { ORPCError, type Router } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import type { MiddlewareHandler } from 'hono';
import type { ClientAuth } from '../auth/index.ts';
import { holdsGrant, withAccess } from '../context.ts';
import { chargeRate, rateLimitedResponse, setRateHeaders } from '../limits/rate.ts';
import { usageOf } from '../usage.ts';
import { type AppEnv, noGrants, type RequestContext, type TenantState } from './context.ts';
import { fail } from './errors.ts';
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

export interface RpcDeps {
  router: Router<never, RequestContext>;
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

export function rpcStage(deps: RpcDeps): MiddlewareHandler<AppEnv> {
  // The oRPC handler turns an error of a handler into its 500 answer itself, so the app's
  // `onError` never sees it: the interceptor hands it to the reporter first (never awaited, a
  // failing reporter changes no answer).
  const handler = new RPCHandler(deps.router as Router<never, RequestContext>, {
    interceptors: [
      async (options) => {
        try {
          return await options.next();
        } catch (error) {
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
    const meta = METAS.get(procedurePath(c.req.raw));
    const host = c.get('host');
    const requestId = c.get('requestId');

    // On a tenant host the tenant state is read first, and the tenant's bucket is charged for
    // every request of the host (public procedures and unknown paths included) before the session
    // lookup. The refusals of the state (inactive, stage, feature) still answer after the session.
    let runtime: TenantState | null = null;
    if (host.tenant) {
      runtime = await deps.runtime.get(host.tenant.id);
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

    // Item 8: configuration, schema, policy and record store of the member.
    ctx = await withAccess(ctx, c.req.raw, { roles: deps.roles, attributes: deps.attributes });

    if (
      meta.grant !== undefined &&
      !(await holdsAnyGrant(ctx, meta.grant, deps.holdsGrant ?? holdsGrant))
    ) {
      return fail(c, 'FORBIDDEN');
    }

    const { matched, response } = await handler.handle(c.req.raw, {
      prefix: RPC_PREFIX,
      context: ctx,
    });
    if (!matched) return fail(c, 'NOT_FOUND');
    response.headers.set('x-request-id', requestId);
    return response;
  };
  return async (c, next) => {
    const response = await stage(c, next);
    if (!(response instanceof Response)) return response;
    setRateHeaders(c.req.raw, response.headers);
    return noStore(response);
  };
}
