// Items 5 to 8 of the request path for `/api/rpc/*`, driven by each procedure's `meta`:
// scope, session and membership, tenant state (closed, the non-payment stage), feature key, the access of the
// member (configuration, policy, record store) and grant, then the
// oRPC router with the base context. Every procedure of the contract passes through here whether
// or not a handler exists yet, so a handler written later cannot skip a step.
import { contract, contractToJson, type ErrorCode, type ProcedureMeta } from '@erp/api-contract';
import { type BillingStageName, getTenantDb } from '@erp/db';
import type { RoleCache } from '@erp/permissions/server';
import type { Router } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import type { MiddlewareHandler } from 'hono';
import type { ClientAuth } from '../auth/index.ts';
import { holdsGrant, withAccess } from '../context.ts';
import { usageOf } from '../usage.ts';
import type { AppEnv, RequestContext, TenantState } from './context.ts';
import { fail } from './errors.ts';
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

export function rpcStage(deps: RpcDeps): MiddlewareHandler<AppEnv> {
  const handler = new RPCHandler(deps.router as Router<never, RequestContext>);
  return async (c) => {
    const meta = METAS.get(procedurePath(c.req.raw));
    const host = c.get('host');
    const requestId = c.get('requestId');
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
      usage: usageOf(c.req.raw),
    };

    if (meta.scope !== 'public') {
      const outcome = await authenticate(c.req.raw, host, requestId, deps.auth);
      if (!outcome.ok) return fail(c, outcome.status);
      ctx = { ...ctx, session: outcome.session, user: outcome.user, actor: outcome.actor };
    }

    if (host.tenant) {
      const runtime: TenantState | null = await deps.runtime.get(host.tenant.id);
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
    ctx = await withAccess(ctx, c.req.raw, { roles: deps.roles });

    if (meta.grant && !(await (deps.holdsGrant ?? holdsGrant)(ctx, meta.grant))) {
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
}
