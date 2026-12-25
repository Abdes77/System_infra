// `payments`: the tenant's own Stripe account and refunds (autobuild/SPEC.md Q45.902, Q45.907).
// Thin handlers over `../tenant-payments`. The request path has checked the feature of the procedure
// and the grant `customize` before a handler runs. The account is always the one stored for the
// tenant of the host. A support session may see the state and change nothing. `refund` also answers a
// workspace that is read-only or shut (`lockExempt`).
import { tenantContext } from '../middleware/context.ts';
import {
  accountStatus,
  assertMoneyActor,
  assertNoSupportSession,
  connectAccount,
  disconnectAccount,
  PaymentAccountConflictError,
  refundPayment,
} from '../tenant-payments/index.ts';
import { impl } from './base.ts';
import { mapped } from './records.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** Runs a payment call; its conflicts become the contract's, the rest as in `records.*`. */
function guarded<T>(errors: unknown, fn: () => Promise<T>): Promise<T> {
  return mapped(errors as Record<string, unknown>, async () => {
    try {
      return await fn();
    } catch (error) {
      if (!(error instanceof PaymentAccountConflictError)) throw error;
      throw (errors as Raise).CONFLICT?.({ data: { reason: error.reason } }) ?? error;
    }
  });
}

export const payments = {
  account: {
    get: impl.payments.account.get.handler(({ context }) =>
      accountStatus(tenantContext(context).tenant.id),
    ),

    connect: impl.payments.account.connect.handler(({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        assertMoneyActor(t);
        return connectAccount(t.db, t.actor, {
          email: t.user.email,
          name: t.tenant.name,
          country: input.country,
        });
      });
    }),

    disconnect: impl.payments.account.disconnect.handler(({ context, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        assertNoSupportSession(t);
        await disconnectAccount(t.db, t.actor);
        return accountStatus(t.tenant.id);
      });
    }),
  },

  refund: impl.payments.refund.handler(({ context, input, errors }) => {
    const t = tenantContext(context);
    return guarded(errors, async () => {
      assertMoneyActor(t);
      const p = await refundPayment(t.db, t.actor, input);
      const { id: paymentId, state, dispute, amountMinor, currency } = p;
      const { receivedMinor, receivedCurrency, refundedMinor } = p;
      return {
        ...{ paymentId, state, dispute, amountMinor, currency },
        ...{ receivedMinor, receivedCurrency, refundedMinor },
      };
    });
  }),
};
