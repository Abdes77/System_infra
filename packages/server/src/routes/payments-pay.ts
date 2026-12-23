// `GET /api/pay/:token` (autobuild/SPEC.md Q45.904): the payer's browser opens the address of
// `preparePayment` on the tenant's own host and is sent on to the payment page at the provider, or
// back to where it came from. The rules are ../tenant-payments/open.ts.
//
// The hostname alone names the tenant: never the app host and never a preview tenant. Every
// refusal of the token is the same `404`. No session is read and no cookie is set; every answer
// is `no-store` and `no-referrer`, because the token is in the address. The token, the address
// and the page are never logged.
import { TenantBusyError } from '@erp/db';
import { scrubError } from '../adapters/scrub.ts';
import { platformAppHost, resolveWorkspace } from '../domain.ts';
import { fail, internalError, tenantBusyResponse } from '../middleware/errors.ts';
import { openPayment } from '../tenant-payments/open.ts';
import { PAY_PATH } from '../tenant-payments/prepare.ts';
import type { RouteModule } from './types.ts';

const RETRY_SECONDS = 5;

function privately(response: Response): Response {
  response.headers.set('cache-control', 'no-store');
  response.headers.set('referrer-policy', 'no-referrer');
  return response;
}

export const paymentsPayRoute: RouteModule = {
  name: 'payments-pay',
  stage: 'host',
  mount(app) {
    app.get(`${PAY_PATH}/:token`, async (c) => {
      const host = c.get('host');
      const requestId = c.get('requestId');
      try {
        if (host.tenant === null || host.hostname === platformAppHost()) {
          return privately(fail(c, 'NOT_FOUND'));
        }
        // Read again, by the hostname only: a preview tenant may have taken its place in `host`.
        const own = await resolveWorkspace(host.hostname);
        if (own?.status !== 'active' || own.tenantId !== host.tenant.id) {
          return privately(fail(c, 'NOT_FOUND'));
        }
        const opened = await openPayment(own.tenantId, c.req.param('token'), { requestId });
        if (opened.kind === 'not_found') return privately(fail(c, 'NOT_FOUND'));
        if (opened.kind === 'unavailable') {
          const headers = { 'retry-after': String(RETRY_SECONDS) };
          return privately(
            Response.json({ code: 'payment_page_unavailable' }, { status: 503, headers }),
          );
        }
        return privately(
          new Response(null, { status: 303, headers: { location: opened.location } }),
        );
      } catch (error) {
        if (error instanceof TenantBusyError) {
          return privately(tenantBusyResponse(error.retryAfterSeconds, requestId));
        }
        console.error(`payments pay: ${scrubError(error)}`);
        return privately(internalError(requestId));
      }
    });
  },
};
