// `payments.refunds.*` of the staff API (track TWS9-F1): the refunds of a closed tenant's own payments
// that its deletion waits for (`../lifecycle/open-refunds.ts`), and how staff end one
// (`../payments/cancel-refund.ts`). Both need `payments.refunds`, which no seeded role but `owner` has,
// and a tenant that is closed or gone (shut because its subscription ended): a deletion of both waits for
// them. The cancel needs a sign-in no older than 15 minutes too, as the passkey routes do.
// The tenant's own log gets a `staff_access.payments_*` row, and a cancel its reason; `platform.staff_audit`
// gets one row of a cancel, with the reason and what became of the refund.
import type { OpenRefund } from '@erp/api-contract-admin';
import { authDb } from '@erp/db';
import { STAFF_PASSKEY_FRESH_SECONDS } from '../auth/allow-list.ts';
import { CLOSED_OR_GONE_SQL } from '../lifecycle/operations.ts';
import { cancelRefund, ProviderUnaskedError } from '../payments/cancel-refund.ts';
import { staffTenantDb } from '../tenant-access.ts';
import { type AdminContext, impl } from './base.ts';
import { cleanReason, reasonIssues } from './overrides.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MOST = 100;

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

const invalid = (errors: unknown, issues: { path: string; code: string }[]) =>
  (errors as Raise).VALIDATION?.({ data: { issues } });

/** The id of the tenant that is closed or gone, or the refusal. */
async function closedTenant(tenantId: string, errors: unknown): Promise<string> {
  if (!UUID.test(tenantId)) throw invalid(errors, [{ path: 'tenantId', code: 'invalid_id' }]);
  const id = tenantId.toLowerCase();
  const [tenant] = await authDb('admin').query<{ gone: boolean }>(
    `select ${CLOSED_OR_GONE_SQL} as gone from platform.tenants t where t.id = $1::uuid`,
    [id],
  );
  if (!tenant) throw (errors as Raise).NOT_FOUND?.();
  if (!tenant.gone) {
    throw (errors as Raise).CONFLICT?.({ data: { reason: 'not_closed' } });
  }
  return id;
}

/** Refuses a session signed in more than 15 minutes ago, and one that does not say when it was. */
function assertFresh({ staff }: AdminContext, errors: unknown): void {
  const age = Date.now() - (staff.signedInAt?.getTime() ?? Number.NaN);
  if (age <= STAFF_PASSKEY_FRESH_SECONDS * 1000) return;
  throw (errors as Raise).SIGNIN_REQUIRED?.({ data: { reason: 'fresh' } });
}

export const paymentsRefundsOpen = impl.payments.refunds.open.handler(
  async ({ input, context, errors }) => {
    const tenantId = await closedTenant(input.tenantId, errors);
    const db = await staffTenantDb(context, tenantId, 'payments_read', 'admin');
    const rows = await db.read((tx) =>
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
    const refunds = rows.map(
      (r): OpenRefund => ({
        id: r.id,
        amountMinor: Number(r.amount_minor),
        currency: r.currency,
        askedAt: new Date(r.asked_at).toISOString(),
        code: r.error_code,
      }),
    );
    return { refunds, total: rows[0]?.total ?? 0 };
  },
);

export const paymentsRefundsCancel = impl.payments.refunds.cancel.handler(
  async ({ input, context, errors }) => {
    const reason = cleanReason(input.reason);
    const issues = reasonIssues(reason);
    if (!UUID.test(input.refundId)) issues.push({ path: 'refundId', code: 'invalid_id' });
    if (issues.length > 0) throw invalid(errors, issues);
    assertFresh(context, errors);
    const tenantId = await closedTenant(input.tenantId, errors);
    const db = await staffTenantDb(context, tenantId, 'payments_write', 'admin');
    const refundId = input.refundId.toLowerCase();
    const withoutProvider = input.withoutProvider === true;
    const { staffId } = context.staff;
    let done: Awaited<ReturnType<typeof cancelRefund>>;
    try {
      done = await cancelRefund(
        db,
        { staffId, requestId: context.requestId },
        { refundId, reason, withoutProvider },
        async () => void (await closedTenant(tenantId, errors)),
      );
    } catch (error) {
      if (!(error instanceof ProviderUnaskedError)) throw error;
      throw errors.CONFLICT({ data: { reason: 'provider_unasked', fields: [error.code] } });
    }
    if (done === null) throw errors.NOT_FOUND();
    // The summary of the input cuts a long text; the reason is kept whole here.
    await context.audit.record(undefined, {
      target: `tenant:${tenantId}`,
      detail: { refundId, reason, withoutProvider, ...done },
    });
    return done;
  },
);
