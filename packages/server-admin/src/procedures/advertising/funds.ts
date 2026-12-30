// `advertisingFunds.*` (track TADY, autobuild/SPEC.md Q41.506 and Q41.524): staff read and set our
// fee on advertising money, per plan (`platform.ads_fees`) and per tenant
// (`tenant.ads_funding.fee_bp_override`). A plan's fee is written by the admin role in one
// transaction with its `platform.staff_audit` row. A tenant's is a change of that tenant: it goes
// through `staffTenantDb` (Q12.119), which logs the access in the tenant's `audit_log` first; the
// change leaves its own row there with the staff id, and the app writes the `platform.staff_audit`
// row after it. No charge that exists is touched.
//
// `funds.*`: one tenant's money. The rules are the engine's (`advertising/funds/staff.ts` of
// @erp/server); here are only the ids, the access to the tenant and the names of the refusals.
import { authDb, type TenantDb } from '@erp/db';
import {
  adjustFunds,
  checkInvoiced,
  compareSpend,
  FundsError,
  fundsOverview,
  fundsRows,
  ledgerSpendOf,
  setFeeOverride,
  staffRefund,
} from '@erp/server';
import { type StaffTenantAccess, staffProcessRole, staffTenantDb } from '../../tenant-access.ts';
import { type AdminContext, impl } from '../base.ts';
import { PLAN_KEY } from '../plans.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const feesList = impl.advertisingFunds.fees.list.handler(async () => {
  const rows = await authDb('admin').query<{
    key: string;
    fee_bp: number | null;
    updated_at: Date | null;
  }>(
    `select p.key, f.fee_bp, f.updated_at
       from platform.plans p
       left join platform.ads_fees f on f.plan_key = p.key
      order by p.sort, p.key`,
  );
  return {
    plans: rows.map((row) => ({
      planKey: row.key,
      feeBp: row.fee_bp,
      setAt: row.updated_at === null ? null : new Date(row.updated_at).toISOString(),
    })),
  };
});

export const feesSetPlan = impl.advertisingFunds.fees.setPlan.handler(
  async ({ input: { planKey, feeBp }, context, errors }) => {
    const unknownPlan = () =>
      errors.VALIDATION({ data: { issues: [{ path: 'planKey', code: 'unknown_plan' }] } });
    // Text the table cannot hold (a NUL character) is a refusal, never a database error.
    if (!PLAN_KEY.test(planKey)) throw unknownPlan();
    await authDb('admin').transaction(async (tx) => {
      const [plan] = await tx.query('select 1 from platform.plans where key = $1', [planKey]);
      if (!plan) throw unknownPlan();
      await tx.query(
        `insert into platform.ads_fees (plan_key, fee_bp, set_by) values ($1, $2, $3::uuid)
         on conflict (plan_key) do update
            set fee_bp = excluded.fee_bp, set_by = excluded.set_by, updated_at = now()`,
        [planKey, feeBp, context.staff.staffId],
      );
      await context.audit.record(tx, { target: `plan:${planKey}` });
    });
    return { planKey, feeBp };
  },
);

export const feesSetTenant = impl.advertisingFunds.fees.setTenant.handler(
  async ({ input: { tenantId, feeBp }, context, errors }) => {
    if (!UUID.test(tenantId)) {
      throw errors.VALIDATION({ data: { issues: [{ path: 'tenantId', code: 'invalid_id' }] } });
    }
    const [tenant] = await authDb('admin').query(
      'select 1 from platform.tenants where id = $1::uuid',
      [tenantId],
    );
    if (!tenant) throw errors.NOT_FOUND();
    const actor = {
      userId: null,
      staffId: context.staff.staffId,
      requestId: context.requestId,
    };
    const db = await staffTenantDb(context, tenantId, 'config_write', staffProcessRole());
    await setFeeOverride(db, actor, feeBp);
    return { tenantId, feeBp };
  },
);

// ---- One tenant's money ----

/** The errors every procedure of the staff contract can answer. */
type Errors = Parameters<
  Parameters<typeof impl.advertisingFunds.funds.get.handler>[0]
>[0]['errors'];

/** The most lines of one comparison. */
const MAX_LINES = 500;

const invalid = (errors: Errors, path: string, code: string) =>
  errors.VALIDATION({ data: { issues: [{ path, code }] } });

/** Refuses ids that are none, each with its path, then those of no tenant. */
async function checkTenants(
  errors: Errors,
  tenants: readonly { id: string; path: string }[],
): Promise<void> {
  for (const { id, path } of tenants) if (!UUID.test(id)) throw invalid(errors, path, 'invalid_id');
  const ids = [...new Set(tenants.map(({ id }) => id.toLowerCase()))];
  const known = await authDb('admin').query(
    'select 1 from platform.tenants where id = any($1::uuid[])',
    [ids],
  );
  if (known.length < ids.length) throw errors.NOT_FOUND();
}

/**
 * Opens the tenant for this request, which its own log then shows. The id as the database writes it,
 * since a refund keeps it at Stripe.
 */
async function openTenant(
  context: AdminContext,
  errors: Errors,
  tenantId: string,
  access: StaffTenantAccess,
): Promise<TenantDb> {
  await checkTenants(errors, [{ id: tenantId, path: 'tenantId' }]);
  return staffTenantDb(context, tenantId.toLowerCase(), access, staffProcessRole());
}

/** Answers what the engine refuses; `at`: where in the input the member it names stands. */
async function refusing<T>(errors: Errors, work: () => Promise<T>, at = ''): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof FundsError)) throw error;
    const { code, path } = error;
    if (code === 'bad_input' && path) throw invalid(errors, `${at}${path}`, 'invalid_value');
    if (code === 'below_zero' || code === 'spend_open') {
      throw errors.CONFLICT({ data: { reason: code } });
    }
    throw error;
  }
}

const actorOf = ({ staff, requestId }: AdminContext) => ({
  userId: null,
  staffId: staff.staffId,
  requestId,
});

export const fundsGet = impl.advertisingFunds.funds.get.handler(
  async ({ input: { tenantId }, context, errors }) =>
    fundsOverview(await openTenant(context, errors, tenantId, 'config_read')),
);

export const fundsList = impl.advertisingFunds.funds.list.handler(
  async ({ input: { tenantId, ...page }, context, errors }) => {
    const db = await openTenant(context, errors, tenantId, 'config_read');
    return refusing(errors, () => fundsRows(db, page));
  },
);

export const fundsAdjust = impl.advertisingFunds.funds.adjust.handler(
  async ({ input: { tenantId, ...correction }, context, errors }) => {
    const db = await openTenant(context, errors, tenantId, 'config_write');
    return refusing(errors, () => adjustFunds(db, actorOf(context), correction));
  },
);

export const fundsRefund = impl.advertisingFunds.funds.refund.handler(
  async ({ input: { tenantId }, context, errors }) => {
    const db = await openTenant(context, errors, tenantId, 'config_write');
    return refusing(errors, () => staffRefund(db, actorOf(context)));
  },
);

export const fundsCompare = impl.advertisingFunds.funds.compare.handler(
  async ({ input: { lines }, context, errors }) => {
    if (lines.length > MAX_LINES) throw invalid(errors, 'lines', 'too_many');
    for (const [i, line] of lines.entries()) {
      await refusing(errors, async () => checkInvoiced(line), `lines.${i}.`);
    }
    await checkTenants(
      errors,
      lines.map(({ tenantId }, i) => ({ id: tenantId, path: `lines.${i}.tenantId` })),
    );
    // One after the other; a second line of a tenant leaves no second row in its log.
    const compared = [];
    for (const line of lines) {
      const { tenantId, accountId, month } = line;
      const db = await staffTenantDb(context, tenantId, 'config_read', staffProcessRole());
      const spend = await ledgerSpendOf(db, { accountId, month });
      compared.push({ tenantId, accountId, month, ...compareSpend(spend, line) });
    }
    return { lines: compared };
  },
);
