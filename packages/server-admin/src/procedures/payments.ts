// `payments.refunds.*` of the staff API (track TWS9-F1): the refunds of a closed tenant's own payments
// that its deletion waits for (`../lifecycle/open-refunds.ts`), and how staff end one
// (`../payments/cancel-refund.ts`). Both need `payments.refunds`, which no seeded role but `owner` has,
// and a tenant that is closed or gone (shut because its subscription ended): a deletion of both waits for
// them. The cancel needs a sign-in no older than 15 minutes too, as the passkey routes do.
// The tenant's own log gets a `staff_access.payments_*` row, and a cancel its reason; `platform.staff_audit`
// gets one row of a cancel, with the reason and what became of the refund.
//
// No request opens the tenant's database or asks the provider: the staff tasks of the same names do
// (T12H, `../staff-tasks/kinds/payments.ts`), after the row in the tenant's log. The provider may take
// longer than a request waits (`task_pending`). A repeated call (`context.staffTask`) gets the answer of
// its task without the checks of the first one: by then the sign-in may be older, the tenant opened again
// or deleted.
import type { OpenRefund } from '@erp/api-contract-admin';
import { authDb } from '@erp/db';
import { STAFF_PASSKEY_FRESH_SECONDS } from '../auth/allow-list.ts';
import { CLOSED_OR_GONE_SQL } from '../lifecycle/operations.ts';
import type { CancelOutcome } from '../payments/cancel-refund.ts';
import { runStaffTask } from '../staff-tasks/request.ts';
import { type AdminContext, impl } from './base.ts';
import { cleanReason, reasonIssues } from './overrides.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

const invalid = (errors: unknown, issues: { path: string; code: string }[]) =>
  (errors as Raise).VALIDATION?.({ data: { issues } });

/** The id of the tenant as its task holds it, or the refusal of what is none. */
function tenantIdOf(tenantId: string, errors: unknown): string {
  if (!UUID.test(tenantId)) throw invalid(errors, [{ path: 'tenantId', code: 'invalid_id' }]);
  return tenantId.toLowerCase();
}

/** Refuses a tenant that does not exist (`NOT_FOUND`), or is neither closed nor gone (`not_closed`). */
export async function mustBeClosed(tenantId: string, errors: unknown): Promise<void> {
  const [tenant] = await authDb('admin').query<{ gone: boolean }>(
    `select ${CLOSED_OR_GONE_SQL} as gone from platform.tenants t where t.id = $1::uuid`,
    [tenantId],
  );
  if (!tenant) throw (errors as Raise).NOT_FOUND?.();
  if (!tenant.gone) {
    throw (errors as Raise).CONFLICT?.({ data: { reason: 'not_closed' } });
  }
}

/** Refuses a session signed in more than 15 minutes ago, and one that does not say when it was. */
function assertFresh({ staff }: AdminContext, errors: unknown): void {
  const age = Date.now() - (staff.signedInAt?.getTime() ?? Number.NaN);
  if (age <= STAFF_PASSKEY_FRESH_SECONDS * 1000) return;
  throw (errors as Raise).SIGNIN_REQUIRED?.({ data: { reason: 'fresh' } });
}

/** What the task `payments.refunds.open` answers. */
export interface OpenRefunds {
  refunds: OpenRefund[];
  total: number;
}

/** What the task `payments.refunds.cancel` is asked. */
export interface RefundToCancel {
  tenantId: string;
  refundId: string;
  reason: string;
  withoutProvider: boolean;
}

export const paymentsRefundsOpen = impl.payments.refunds.open.handler(
  async ({ input, context, errors }) => {
    const tenantId = tenantIdOf(input.tenantId, errors);
    if (context.staffTask === undefined) await mustBeClosed(tenantId, errors);
    return runStaffTask<OpenRefunds>(context, 'payments.refunds.open', tenantId, { tenantId });
  },
);

export const paymentsRefundsCancel = impl.payments.refunds.cancel.handler(
  async ({ input, context, errors }) => {
    const reason = cleanReason(input.reason);
    const issues = reasonIssues(reason);
    if (!UUID.test(input.refundId)) issues.push({ path: 'refundId', code: 'invalid_id' });
    if (issues.length > 0) throw invalid(errors, issues);
    const isRepeat = context.staffTask !== undefined;
    if (!isRepeat) assertFresh(context, errors);
    const tenantId = tenantIdOf(input.tenantId, errors);
    if (!isRepeat) await mustBeClosed(tenantId, errors);
    const asked: RefundToCancel = {
      tenantId,
      refundId: input.refundId.toLowerCase(),
      reason,
      withoutProvider: input.withoutProvider === true,
    };
    return runStaffTask<CancelOutcome>(context, 'payments.refunds.cancel', tenantId, asked);
  },
);
