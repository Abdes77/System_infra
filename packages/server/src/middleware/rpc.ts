// Items 5 to 8 of the request path for `/api/rpc/*`, driven by each procedure's `meta`:
// scope, session and membership, tenant state (closed, the non-payment stage), feature key, the access of the
// member (configuration, policy, record store) and grant, then the
// oRPC router with the base context. A procedure with `meta.access: 'lazy'` (only `changes.since`)
// gets the way to build the access instead of the access (`ctx.buildAccess`). Every procedure of the contract passes through here whether
// or not a handler exists yet, so a handler written later cannot skip a step.
import { contract, contractToJson, type ErrorCode, type ProcedureMeta } from '@erp/api-contract';
import { getTenantDb } from '@erp/db';
import type { AttributeCache, RoleCache } from '@erp/permissions/server';
import { ORPCError, type Router } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import type { Context, MiddlewareHandler } from 'hono';
import type { ClientAuth } from '../auth/index.ts';
import { holdsGrant, withAccess } from '../context.ts';
import { usageOf } from '../usage.ts';
import { type AppEnv, noGrants, type RequestContext, type TenantState } from './context.ts';
import { fail } from './errors.ts';
import type { ErrorReporter } from './report.ts';
import { authenticate } from './session.ts';
import { stageRefusal } from './stage.ts';
import type { RuntimeReader } from './tenant-state.ts';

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

/**
 * Items 5 to 8 of the request path for one call with `meta`: the kind of host, session and its
 * tenant (tenancy.md §6.2: 401 before membership), membership, tenant state and non-payment
 * stage, feature, the member's access and the grant. Every rpc call passes it (`rpcStage`), and
 * so does a route outside `/api/rpc` that serves a signed-in member
 * (`routes/audit-export.ts`), with the meta of the procedure it stands for: these checks exist
 * once. It writes nothing and calls no procedure.
 */
export async function authorizeProcedure(
  c: Context<AppEnv>,
  meta: ProcedureMeta,
  deps: AuthorizeDeps,
): Promise<Authorized> {
  const refuse = (code: ErrorCode): Authorized => ({ ok: false, response: fail(c, code) });
  const host = c.get('host');
  const requestId = c.get('requestId');
  // A procedure on the wrong kind of host is "not found", like an unknown path.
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
  };

  if (meta.scope !== 'public') {
    const outcome = await authenticate(c.req.raw, host, requestId, deps.auth);
    if (!outcome.ok) return refuse(outcome.status);
    ctx = { ...ctx, session: outcome.session, user: outcome.user, actor: outcome.actor };
  }

  if (host.tenant) {
    const runtime: TenantState | null = await deps.runtime.get(host.tenant.id);
    if (runtime?.status !== 'active') return refuse('NOT_FOUND');
    // The non-payment stage, never `runtime.locked` (the frozen column of `tenant_runtime`).
    const refused = stageRefusal(meta, runtime.billing.stage);
    if (refused) return refuse(refused);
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
  return { ok: true, ctx };
}

export function rpcStage(deps: RpcDeps): MiddlewareHandler<AppEnv> {
  const metas = deps.metas ?? METAS;
  checkLazyAccess(metas);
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
    const meta = metas.get(procedurePath(c.req.raw));
    // An unknown path is "not found".
    if (!meta) return fail(c, 'NOT_FOUND');
    const checked = await authorizeProcedure(c, meta, deps);
    if (!checked.ok) return checked.response;

    const { matched, response } = await handler.handle(c.req.raw, {
      prefix: RPC_PREFIX,
      context: checked.ctx,
    });
    if (!matched) return fail(c, 'NOT_FOUND');
    response.headers.set('x-request-id', c.get('requestId'));
    return response;
  };
  return async (c, next) => {
    const response = await stage(c, next);
    return response instanceof Response ? noStore(response) : response;
  };
}
