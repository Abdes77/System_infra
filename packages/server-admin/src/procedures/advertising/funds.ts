// `advertisingFunds.*` (track TADY, autobuild/SPEC.md Q41.506 and Q41.524): staff read and set our
// fee on advertising money, per plan (`platform.ads_fees`) and per tenant
// (`tenant.ads_funding.fee_bp_override`). A plan's fee is written by the admin role in one
// transaction with its `platform.staff_audit` row. A tenant's is a change of that tenant: it goes
// through `staffTenantDb` (Q12.119), which logs the access in the tenant's `audit_log` first; the
// change leaves its own row there with the staff id, and the app writes the `platform.staff_audit`
// row after it. No charge that exists is touched.
import { authDb } from '@erp/db';
import { setFeeOverride } from '@erp/server';
import { staffProcessRole, staffTenantDb } from '../../tenant-access.ts';
import { impl } from '../base.ts';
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
