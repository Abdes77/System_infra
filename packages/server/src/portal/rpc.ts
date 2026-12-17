// `/api/rpc/*` of a portal host (docs/design/part-20.md 4.2 and 4.3), driven by each portal
// procedure's `meta`: an unknown path is not found; the tenant's state, the feature key, the
// non-payment stage (`restricted` refuses `change`), then the access rule; then the oRPC router of
// the portal contract with a `PortalContext`. Only `portalContract` is served here: no member
// procedure has a path on a portal host. Sessions come with T20AS10: until then every procedure
// whose access is not `none` answers `401 UNAUTHENTICATED`.
import { contractToJson, type PortalProcedureMeta, portalContract } from '@erp/api-contract';
import { getTenantDb } from '@erp/db';
import { implement, ORPCError, type Router } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import type { MiddlewareHandler } from 'hono';
import { errorResponse } from '../middleware/errors.ts';
import type { ErrorReporter } from '../middleware/report.ts';
import type { RuntimeReader } from '../middleware/runtime.ts';
import { stageRefusal } from '../middleware/stage.ts';
import { usageOf } from '../usage.ts';
import type { PortalContext, PortalEnv } from './context.ts';

export const PORTAL_RPC_PREFIX = '/api/rpc';

/** The implementer every portal procedure handler starts from. */
export const portalImpl = implement(portalContract).$context<PortalContext>();

/** The handlers of the portal contract; the procedures come with T20AS10. */
export const portalRouter = portalImpl.router({ portal: {} });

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

/** An error thrown inside a procedure that is a failure, not an answer (as `middleware/rpc.ts`). */
const reportable = (error: unknown): boolean =>
  !(error instanceof ORPCError) || error.status >= 500;

export function portalRpcStage(deps: PortalRpcDeps): MiddlewareHandler<PortalEnv> {
  const handler = new RPCHandler(deps.router, {
    interceptors: [
      async (options) => {
        try {
          return await options.next();
        } catch (error) {
          const report = deps.report;
          if (report !== undefined && reportable(error)) {
            try {
              Promise.resolve(report(error, { requestId: options.context.requestId })).catch(
                () => {},
              );
            } catch {
              // A reporter that throws at once changes no answer.
            }
          }
          throw error;
        }
      },
    ],
  });
  return async (c) => {
    const meta = METAS.get(procedurePath(c.req.raw));
    const host = c.get('host');
    const tenant = host?.tenant;
    const requestId = c.get('requestId');
    if (!meta || !tenant) return errorResponse('NOT_FOUND', undefined, c.get('requestId'));
    const runtime = await deps.runtime.get(tenant.id);
    if (runtime?.status !== 'active')
      return errorResponse('NOT_FOUND', undefined, c.get('requestId'));
    if (!runtime.features.includes(meta.feature))
      return errorResponse('NOT_FOUND', undefined, c.get('requestId'));
    const refused = stageRefusal(meta, runtime.billing.stage);
    if (refused) return errorResponse(refused, undefined, c.get('requestId'));
    // Portal sessions and links come with T20AS10 and T20D: nobody holds one yet.
    if (meta.access !== 'none')
      return errorResponse('UNAUTHENTICATED', undefined, c.get('requestId'));
    const context: PortalContext = {
      requestId,
      host: host.hostname,
      tenant,
      runtime,
      features: runtime.features,
      limits: runtime.limits,
      db: getTenantDb(tenant.id),
      portalUser: null,
      link: null,
      subject: null,
      actor: { userId: null, staffId: null, requestId },
      config: null,
      schema: null,
      policy: null,
      store: null,
      configVersion: 0,
      usage: usageOf(c.req.raw),
    };
    const { matched, response } = await handler.handle(c.req.raw, {
      prefix: PORTAL_RPC_PREFIX,
      context,
    });
    if (!matched) return errorResponse('NOT_FOUND', undefined, c.get('requestId'));
    response.headers.set('x-request-id', requestId);
    return response;
  };
}
