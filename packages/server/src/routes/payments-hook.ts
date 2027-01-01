// `POST /api/hooks/payments` (autobuild/SPEC.md Q45.905): the events of the tenants' connected
// accounts. The route is open on any host, and a tenant never comes from the request: the signed
// event names an account, and our own table names its tenant (../tenant-payments/events.ts).
//
// A process without the key or the secret answers as for an unknown path, before the body is read.
// 400: the signature is missing, wrong or older than five minutes; nothing was read or written.
// 200: worked off, or not ours (another region's tenant too, which is dropped unread). 500: nothing
// was stored, and the provider sends the event again.
// These answers are empty, and nothing of the body is logged but the type of the event.
import { scrubError } from '../adapters/scrub.ts';
import { fail } from '../middleware/errors.ts';
import { connectWebhookSecret } from '../tenant-payments/config.ts';
import { PaymentProviderError } from '../tenant-payments/errors.ts';
import { receivePaymentEvent } from '../tenant-payments/events.ts';
import { paymentProvider } from '../tenant-payments/provider/index.ts';
import type { ProviderEvent } from '../tenant-payments/types.ts';
import type { RouteModule } from './types.ts';

export const PAYMENTS_HOOK_PATH = '/api/hooks/payments';
/** The largest body worked off: 1 MiB. The app itself reads no more than 2 MB (../app.ts). */
const MAX_BYTES = 1024 * 1024;

export const paymentsHookRoute: RouteModule = {
  name: 'payments-hook',
  stage: 'open',
  mount(app) {
    app.post(PAYMENTS_HOOK_PATH, async (c) => {
      const provider = paymentProvider();
      if (provider === null || connectWebhookSecret() === null) return fail(c, 'NOT_FOUND');
      const requestId = c.get('requestId');
      // The exact bytes: the signature covers them.
      const body = await c.req.arrayBuffer();
      if (body.byteLength > MAX_BYTES) return c.body(null, 413);
      const { headers } = c.req.raw;
      let event: ProviderEvent;
      try {
        event = await provider.verifyEvent(
          new Request(c.req.url, { method: 'POST', headers, body }),
        );
      } catch (error) {
        if (error instanceof PaymentProviderError && error.kind === 'refused') {
          return c.body(null, 400);
        }
        console.error(`payments hook: request ${requestId}: ${scrubError(error)}`);
        return c.body(null, 500);
      }
      const result = await receivePaymentEvent(event, provider, { requestId });
      return c.body(null, result === 'failed' ? 500 : 200);
    });
  },
};
