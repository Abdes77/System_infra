// `/api/rpc/*` of a portal host (docs/design/part-20.md 4.2 and 4.3), driven by each portal
// procedure's `meta`, in the order of design 4.2: an unknown path is not found; the access rule
// (`session`: the `erp_portal` cookie of this host read with `readPortalSession` in the host's
// tenant, else `401 UNAUTHENTICATED`; `session-or-link` behaves as `session` until T20D adds
// links); the subject's request bucket (`rate.portal`, `rate.ts`; the tenant's was charged by
// `portalRateStage` before this stage and is not charged again); the tenant's state and the
// feature key; the non-payment stage (`restricted` refuses `change` with `TENANT_READ_ONLY`); then
// the oRPC router of the portal contract with a `PortalContext`. Only `portalContract` is served
// here: no member procedure has a path on a portal host. The member API never reads `erp_portal`,
// and this stage never reads the sign-in library's cookie (tenancy §6.7).
import { contractToJson, type PortalProcedureMeta, portalContract } from '@erp/api-contract';
import { getTenantDb } from '@erp/db';
import { implement, type Router } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import type { MiddlewareHandler } from 'hono';
import { errorResponse, retryAfterOf } from '../middleware/errors.ts';
import { withRetryAfter } from '../middleware/hosting.ts';
import { procedureErrors } from '../middleware/procedure-errors.ts';
import type { ErrorReporter } from '../middleware/report.ts';
import type { RuntimeReader } from '../middleware/runtime.ts';
import { stageRefusal } from '../middleware/stage.ts';
import { usageOf } from '../usage.ts';
import { withPortalAccess } from './access.ts';
import type { PortalContext, PortalEnv, PortalSubject, PortalUserInfo } from './context.ts';
import { portalRateRefusal } from './rate.ts';
import { portalCookieOf, readPortalSession, sessionHostOf } from './session.ts';

export const PORTAL_RPC_PREFIX = '/api/rpc';

/** The implementer every portal procedure handler starts from. */
export const portalImpl = implement(portalContract).$context<PortalContext>();

/** The meta of every portal procedure by its path (`portal/me`). */
const METAS: ReadonlyMap<string, PortalProcedureMeta> = new Map(
  contractToJson(portalContract).procedures.map((p) => [
    p.path.replaceAll('.', '/'),
    p.meta as unknown as PortalProcedureMeta,
  ]),
);

/** The procedure path of a request: `/api/rpc/portal/me` is `portal/me`. */
function procedurePath(request: Request): string {
  const { pathname } = new URL(request.url);
  return pathname.slice(PORTAL_RPC_PREFIX.length).replace(/^\/+|\/+$/g, '');
}

export interface PortalRpcDeps {
  router: Router<never, PortalContext>;
  /** The app's tenant-state reader (the one the state gate read through). */
  runtime: RuntimeReader;
  /** Receives every error of a handler that is answered as a 500; none when absent. */
  report?: ErrorReporter | undefined;
}

export function portalRpcStage(deps: PortalRpcDeps): MiddlewareHandler<PortalEnv> {
  // The errors of a handler are mapped and reported as in the member API.
  const handler = new RPCHandler<PortalContext>(deps.router, {
    interceptors: [procedureErrors(deps)],
  });
  return async (c) => {
    const meta = METAS.get(procedurePath(c.req.raw));
    const host = c.get('host');
    const tenant = host?.tenant;
    const requestId = c.get('requestId');
    if (!meta || !tenant) return errorResponse('NOT_FOUND', undefined, requestId);
    const db = getTenantDb(tenant.id);

    // Access. `session-or-link` is `session` until T20D: no link is read yet.
    let portalUser: PortalUserInfo | null = null;
    if (meta.access !== 'none') {
      portalUser = await readPortalSession(db, portalCookieOf(c), sessionHostOf(c.req.url));
      if (portalUser === null) return errorResponse('UNAUTHENTICATED', undefined, requestId);
    }
    const subject: PortalSubject | null = portalUser ? { kind: 'user', id: portalUser.id } : null;

    // The subject's request bucket, right after the session, with the limits the gate read.
    if (subject) {
      const limited = await portalRateRefusal(c, {
        tenantId: tenant.id,
        limits: c.get('runtime').limits,
        subject,
      });
      if (limited) return limited;
    }

    // The tenant's state and the procedure's feature key.
    const runtime = await deps.runtime.get(tenant.id);
    if (runtime?.status !== 'active') return errorResponse('NOT_FOUND', undefined, requestId);
    if (!runtime.features.includes(meta.feature))
      return errorResponse('NOT_FOUND', undefined, requestId);

    // The effect: `restricted` refuses `change`, `shut` everything (`portalShutStage` already did).
    const refused = stageRefusal(meta, runtime.billing.stage);
    if (refused) return errorResponse(refused, undefined, requestId);

    const context: PortalContext = {
      requestId,
      host: host.hostname,
      tenant,
      runtime,
      features: runtime.features,
      limits: runtime.limits,
      db,
      portalUser,
      link: null,
      subject,
      actor: { userId: portalUser?.id ?? null, staffId: null, requestId },
      config: null,
      schema: null,
      policy: null,
      store: null,
      configVersion: 0,
      usage: usageOf(c.req.raw),
    };
    const { matched, response } = await handler.handle(c.req.raw, {
      prefix: PORTAL_RPC_PREFIX,
      // Every procedure whose `access` is not `none` has a portal user here, and so an access.
      context: await withPortalAccess(context),
    });
    if (!matched) return errorResponse('NOT_FOUND', undefined, requestId);
    response.headers.set('x-request-id', requestId);
    await retryAfterOf(response);
    return withRetryAfter(context, response);
  };
}
