// `advertisingFunds.*` (track TADY, autobuild/SPEC.md Q41.506 and Q41.524): staff read and set our
// fee on advertising money, per plan (`platform.ads_fees`) and per tenant
// (`tenant.ads_funding.fee_bp_override`). A plan's fee is written by the admin role in one
// transaction with its `platform.staff_audit` row. No charge that exists is touched.
//
// A tenant's fee and `funds.*` are the money of tenants. No request opens one: the staff tasks of the
// same names do (T12H, `../../staff-tasks/kinds/advertising-funds.ts`), after the row in the tenant's
// log; the app writes the `platform.staff_audit` row after them. Stripe may take longer than a request
// waits (`task_pending`). Here are only the ids, and how a comparison is refused. The comparison names
// many tenants: it has a task for each and answers all its lines or none.
import { authDb } from '@erp/db';
import { checkInvoiced, type fundsOverview, type fundsRows } from '@erp/server';
import {
  type ComparedLine,
  type InvoicedLine,
  refusing,
} from '../../staff-tasks/kinds/advertising-funds.ts';
import { knownTenant } from '../../staff-tasks/kinds/tenant.ts';
import { runStaffTask, runStaffTasksOf } from '../../staff-tasks/request.ts';
import { type AdminContext, impl } from '../base.ts';
import { PLAN_KEY } from '../plans.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The errors every procedure of the staff contract can answer. */
type Errors = Parameters<
  Parameters<typeof impl.advertisingFunds.funds.get.handler>[0]
>[0]['errors'];

const invalid = (errors: Errors, path: string, code: string) =>
  errors.VALIDATION({ data: { issues: [{ path, code }] } });

/**
 * The id of a tenant that exists, as its task holds it: in the small letters of the database, since a
 * refund keeps it at Stripe. A repeated call gets the answer of its task, also once the tenant is gone.
 */
async function tenantOf(
  { staffTask }: AdminContext,
  errors: Errors,
  tenantId: string,
): Promise<string> {
  if (!UUID.test(tenantId)) throw invalid(errors, 'tenantId', 'invalid_id');
  if (staffTask === undefined) await knownTenant({ tenantId });
  return tenantId.toLowerCase();
}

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
    const id = await tenantOf(context, errors, tenantId);
    const asked = { tenantId: id, feeBp };
    await runStaffTask(context, 'advertisingFunds.fees.setTenant', id, asked);
    return { tenantId, feeBp };
  },
);

// ---- One tenant's money ----

/** The most lines of one comparison. */
const MAX_LINES = 500;

/** Refuses ids that are none, each with its path, then those of no tenant; the last as `tenantOf`. */
async function checkTenants(
  { staffTask }: AdminContext,
  errors: Errors,
  tenants: readonly { id: string; path: string }[],
): Promise<void> {
  for (const { id, path } of tenants) if (!UUID.test(id)) throw invalid(errors, path, 'invalid_id');
  if (staffTask !== undefined) return;
  const ids = [...new Set(tenants.map(({ id }) => id.toLowerCase()))];
  const known = await authDb('admin').query(
    'select 1 from platform.tenants where id = any($1::uuid[])',
    [ids],
  );
  if (known.length < ids.length) throw errors.NOT_FOUND();
}

export const fundsGet = impl.advertisingFunds.funds.get.handler(
  async ({ input, context, errors }) => {
    const tenantId = await tenantOf(context, errors, input.tenantId);
    return runStaffTask<Awaited<ReturnType<typeof fundsOverview>>>(
      context,
      'advertisingFunds.funds.get',
      tenantId,
      {
        tenantId,
      },
    );
  },
);

export const fundsList = impl.advertisingFunds.funds.list.handler(
  async ({ input, context, errors }) => {
    const tenantId = await tenantOf(context, errors, input.tenantId);
    return runStaffTask<Awaited<ReturnType<typeof fundsRows>>>(
      context,
      'advertisingFunds.funds.list',
      tenantId,
      { ...input, tenantId },
    );
  },
);

export const fundsAdjust = impl.advertisingFunds.funds.adjust.handler(
  async ({ input, context, errors }) => {
    const tenantId = await tenantOf(context, errors, input.tenantId);
    return runStaffTask<{ leftMinor: number }>(context, 'advertisingFunds.funds.adjust', tenantId, {
      ...input,
      tenantId,
    });
  },
);

export const fundsRefund = impl.advertisingFunds.funds.refund.handler(
  async ({ input, context, errors }) => {
    const tenantId = await tenantOf(context, errors, input.tenantId);
    return runStaffTask<{ refundMinor: number }>(
      context,
      'advertisingFunds.funds.refund',
      tenantId,
      { tenantId },
    );
  },
);

export const fundsCompare = impl.advertisingFunds.funds.compare.handler(
  async ({ input: { lines }, context, errors }) => {
    if (lines.length > MAX_LINES) throw invalid(errors, 'lines', 'too_many');
    for (const [i, line] of lines.entries()) {
      await refusing(async () => checkInvoiced(line), `lines.${i}.`);
    }
    await checkTenants(
      context,
      errors,
      lines.map(({ tenantId }, i) => ({ id: tenantId, path: `lines.${i}.tenantId` })),
    );
    // The lines of each tenant, with their places; the tenants in the order of their first lines.
    const byTenant = new Map<string, { at: number; line: InvoicedLine }[]>();
    for (const [at, line] of lines.entries()) {
      const tenantId = line.tenantId.toLowerCase();
      const own = byTenant.get(tenantId) ?? [];
      byTenant.set(tenantId, own);
      own.push({ at, line: { ...line, tenantId } });
    }
    const ends = await runStaffTasksOf<{ lines: ComparedLine[] }>(
      context,
      'advertisingFunds.funds.compare',
      [...byTenant].map(([tenantId, own]) => ({
        tenantId,
        input: { lines: own.map(({ line }) => line) },
      })),
    );
    const compared: ComparedLine[] = [];
    const places = [...byTenant.values()];
    for (const [i, end] of ends.entries()) {
      // The first that failed is that of the first such line: never a part of the lines.
      if (!end.ok) throw end.error;
      for (const [k, { at }] of (places[i] ?? []).entries()) {
        const { tenantId } = lines[at] as InvoicedLine;
        compared[at] = { ...(end.output.lines[k] as ComparedLine), tenantId };
      }
    }
    return { lines: compared };
  },
);
