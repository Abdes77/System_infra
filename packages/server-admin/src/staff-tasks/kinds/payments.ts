// The staff tasks `payments.refunds.*` (track T12H; what they are for is in
// `../../procedures/payments.ts`): the open refunds of a closed tenant, and the cancel of one, which asks
// the provider first (`../../payments/cancel-refund.ts`). The provider is asked by the process that runs
// the task: one without its key answers `provider_unasked` with `payments_not_configured`.
//
// The request saw a closed tenant; the task may have waited since, so the work looks again before it
// reads anything. The cancel asks a third time right before its change.
//
// Interrupted after the tenant's change, the refund is no longer `asked`: whoever asks again is answered
// `settled`. The reason goes with the input when the task ends, and with the result 10 minutes later.
import { getTenantDb } from '@erp/db';
import {
  type CancelOutcome,
  cancelRefund,
  ProviderUnaskedError,
} from '../../payments/cancel-refund.ts';
import { mustBeClosed, type OpenRefunds, type RefundToCancel } from '../../procedures/payments.ts';
import { contractErrors as errors } from '../errors.ts';
import { registerStaffTaskKind } from '../kinds.ts';
import { knownTenant, loggedTenant } from './tenant.ts';

const MOST = 100;
/** The look at the provider may take 12 seconds (`cancel-refund.ts`), and the change comes after it. */
const CANCEL_TAKES_MS = 15_000;

registerStaffTaskKind<{ tenantId: string }, OpenRefunds>({
  name: 'payments.refunds.open',
  permission: 'payments.refunds',
  access: 'payments_read',
  mode: 'read',
  tenantOf: knownTenant,
  async run(_input, context) {
    const tenantId = loggedTenant(context);
    await mustBeClosed(tenantId, errors);
    const rows = await getTenantDb(tenantId).read((tx) =>
      tx.query<{
        id: string;
        amount_minor: string;
        currency: string;
        asked_at: Date;
        error_code: string | null;
        total: number;
      }>(
        `select r.id::text as id, r.amount_minor::text as amount_minor,
                coalesce(p.received_currency, p.currency) as currency, r.created_at as asked_at,
                r.error_code, (count(*) over ())::int as total
           from tenant.payment_refunds r
           join tenant.payments p on p.tenant_id = r.tenant_id and p.id = r.payment_id
          where r.tenant_id = $1::uuid and r.state = 'asked'
          order by r.created_at, r.id
          limit $2::int`,
        [tx.tenantId, MOST],
      ),
    );
    const refunds = rows.map((r) => ({
      id: r.id,
      amountMinor: Number(r.amount_minor),
      currency: r.currency,
      askedAt: new Date(r.asked_at).toISOString(),
      code: r.error_code,
    }));
    return { output: { refunds, total: rows[0]?.total ?? 0 } };
  },
});

registerStaffTaskKind<RefundToCancel, CancelOutcome>({
  name: 'payments.refunds.cancel',
  permission: 'payments.refunds',
  access: 'payments_write',
  mode: 'write',
  takesMs: CANCEL_TAKES_MS,
  tenantOf: knownTenant,
  async run({ refundId, reason, withoutProvider }, context) {
    const tenantId = loggedTenant(context);
    const { staffId, requestId } = context;
    const stillClosed = () => mustBeClosed(tenantId, errors);
    await stillClosed();
    let done: CancelOutcome | null;
    try {
      done = await cancelRefund(
        getTenantDb(tenantId),
        { staffId, requestId },
        { refundId, reason, withoutProvider },
        stillClosed,
      );
    } catch (error) {
      if (!(error instanceof ProviderUnaskedError)) throw error;
      throw errors.CONFLICT({ data: { reason: 'provider_unasked', fields: [error.code] } });
    }
    if (done === null) throw errors.NOT_FOUND();
    // The summary of the input cuts a long text; the reason is kept whole here.
    const detail = { refundId, reason, withoutProvider, ...done };
    return { output: done, audit: { target: `tenant:${tenantId}`, detail } };
  },
});
