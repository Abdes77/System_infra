// `push`: the caller's devices for web push (docs/design/part-07.md 2.6 to 2.8, 4.1). A push has no
// body; the device shows a neutral text it stored itself. An endpoint is stored only when it is
// `https:` on a known push service whose addresses are public (`VALIDATION` code `push_host`), and
// only while push is configured (`push_off`). One device belongs to one user: subscribing an
// endpoint another user of the workspace registered moves it to the caller. A support session
// cannot register a device for the user it is looking at (`FORBIDDEN`).
import { z } from 'zod';
import { procedure } from '../meta.ts';

const pushFeature = { feature: 'notifications.push', scope: 'tenant' } as const;

/** Characters of an endpoint (the push services' URLs are a few hundred). */
export const PUSH_ENDPOINT_MAX = 2000;
/** Characters of a user agent kept with a subscription. */
export const PUSH_USER_AGENT_MAX = 300;

const ok = z.object({ ok: z.literal(true) });

export const push = {
  /** Registers the caller's device (`endpoint` of its `PushSubscription`) for push. */
  subscribe: procedure({ ...pushFeature, effect: 'change' })
    .input(
      z.object({
        endpoint: z.string().min(1).max(PUSH_ENDPOINT_MAX),
        userAgent: z.string().max(PUSH_USER_AGENT_MAX).optional(),
      }),
    )
    .output(ok),
  /** Removes the caller's device; an endpoint of anyone else changes nothing. */
  unsubscribe: procedure({ ...pushFeature, effect: 'change' })
    .input(z.object({ endpoint: z.string().min(1).max(PUSH_ENDPOINT_MAX) }))
    .output(ok),
};
