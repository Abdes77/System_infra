// `billing`: the subscription of the workspace. Both procedures are lock-exempt (contract), so a
// read-only or shut workspace can still see why and pay. `portal` is only for the tenant's billing user, signed
// in by themselves: changes made in the Stripe portal never reach the audit, so a support session
// (R22: every change audited with both identities) cannot open it (finding F-05).

import { countSeats, findMember } from '../auth/index.ts';
import { BillingError, createPortalLink } from '../billing/index.ts';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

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
    const { stage, restrictedAt, shutAt, state, trialEndsAt } = runtime.billing;
    const billingUser = runtime.billingUserId === t.user.id;
    let payer: { name: string; email: string } | null = null;
    if (!billingUser && runtime.billingUserId) {
      try {
        const found = await findMember(t.headers, t.tenant.id, runtime.billingUserId, t.auth);
        if (found) payer = { name: found.name, email: found.email };
      } catch {
        // Who to ask is a convenience: the state of the payment is shown without it.
      }
    }
    return {
      // Plan names are kept by staff in `platform.plans`, which the client role cannot read;
      // the key names the plan.
      plan: { key: runtime.planKey, name: runtime.planKey },
      seats: { used: await countSeats(t.tenant.id, t.auth), limit: t.limits.seats ?? null },
      pastDueSince: runtime.pastDueSince ? iso(runtime.pastDueSince) : null,
      // `lockAt` is the shut date and `locked` the shut stage (docs/design/part-01.md 4.2).
      lockAt: shutAt ? iso(shutAt) : null,
      locked: stage === 'shut',
      stage,
      readOnlyAt: restrictedAt ? iso(restrictedAt) : null,
      shutAt: shutAt ? iso(shutAt) : null,
      state,
      trialEndsAt: trialEndsAt ? iso(trialEndsAt) : null,
      billingUser,
      ...(billingUser ? {} : { payer }),
    };
  }),

  portal: impl.billing.portal.handler(async ({ context, errors }) => {
    const t = tenantContext(context);
    if (t.runtime.billingUserId !== t.user.id) throw errors.FORBIDDEN();
    if (t.actor.staffId) throw errors.FORBIDDEN();
    try {
      return await createPortalLink(t.tenant.id, returnUrlOf(t.headers, t.tenant.host));
    } catch (error) {
      if (error instanceof BillingError) throw errors.NOT_FOUND();
      throw error;
    }
  }),
};
