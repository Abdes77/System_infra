// `billing`: the subscription of the workspace. Both procedures are lock-exempt (contract), so a
// locked workspace can still see why and pay. `portal` is only for the tenant's billing user.

import { countSeats } from '../auth/index.ts';
import { BillingError, createPortalLink } from '../billing/index.ts';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

/** Days a payment may be overdue before the workspace locks, when the tenant has no override. */
const DEFAULT_GRACE_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

const iso = (d: Date): string => d.toISOString();

/** Where the billing portal sends the user back: the workspace they came from. */
function returnUrlOf(headers: Headers, hostname: string): string {
  const host = headers.get('host') ?? hostname;
  const local = hostname === 'localhost' || hostname.endsWith('.localhost');
  return `${local ? 'http' : 'https'}://${host}/`;
}

export const billing = {
  status: impl.billing.status.handler(async ({ context }) => {
    const t = tenantContext(context);
    const { runtime } = t;
    const lockAt = runtime.pastDueSince
      ? (runtime.graceUntil ??
        new Date(runtime.pastDueSince.getTime() + DEFAULT_GRACE_DAYS * DAY_MS))
      : null;
    return {
      // Plan names are kept by staff in `platform.plans`, which the client role cannot read;
      // the key names the plan.
      plan: { key: runtime.planKey, name: runtime.planKey },
      seats: { used: await countSeats(t.tenant.id, t.auth), limit: t.limits.seats ?? null },
      pastDueSince: runtime.pastDueSince ? iso(runtime.pastDueSince) : null,
      lockAt: lockAt ? iso(lockAt) : null,
      locked: runtime.locked,
      billingUser: runtime.billingUserId === t.user.id,
    };
  }),

  portal: impl.billing.portal.handler(async ({ context, errors }) => {
    const t = tenantContext(context);
    if (t.runtime.billingUserId !== t.user.id) throw errors.FORBIDDEN();
    try {
      return await createPortalLink(t.tenant.id, returnUrlOf(t.headers, t.tenant.host));
    } catch (error) {
      if (error instanceof BillingError) throw errors.NOT_FOUND();
      throw error;
    }
  }),
};
