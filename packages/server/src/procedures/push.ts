// `push`: the caller's devices for web push (docs/design/part-07.md 2.6 to 2.8, 4.1). The request
// path has already checked the feature `notifications.push` (else NOT_FOUND). Both procedures
// work on the caller's own rows of the request's tenant (`push-subscriptions.ts`).
//
// `subscribe` is refused to a support session: the row would be the looked-at user's, and pushes
// for that user would then reach a device of the staff member (the precedent is `billing.portal`).
// An endpoint is stored only when the server may call it (`pushAllowed`: `https:`, a host on
// `PUSH_HOSTS`, every address public), and only while push is configured (`vapidConfig`).
import { ValidationError } from '@erp/db';
import { pushAllowed } from '../adapters/push.ts';
import { tenantContext } from '../middleware/context.ts';
import { subscribePush, unsubscribePush } from '../notifications/push-subscriptions.ts';
import { vapidConfig } from '../notifications/vapid.ts';
import { impl } from './base.ts';
import { mapped } from './records.ts';

export const push = {
  subscribe: impl.push.subscribe.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      if (t.actor.staffId) throw errors.FORBIDDEN();
      if (!vapidConfig()) throw new ValidationError([{ path: '', code: 'push_off' }]);
      if (!(await pushAllowed(input.endpoint))) {
        throw new ValidationError([{ path: 'endpoint', code: 'push_host' }]);
      }
      await subscribePush(t.db, t.actor, t.user.id, input.endpoint, input.userAgent);
      return { ok: true as const };
    }),
  ),

  unsubscribe: impl.push.unsubscribe.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      await unsubscribePush(t.db, t.actor, t.user.id, input.endpoint);
      return { ok: true as const };
    }),
  ),
};
