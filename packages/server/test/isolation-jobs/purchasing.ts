// The isolation entry of the job `purchasing.recalc` (packages/server/src/purchasing/recalc.ts, step
// T17OS07a; docs/design/part-17.md section 5, K1 case 6). The purchasing types have the same ids in
// every tenant with the CRM template, so an event of tenant A that names B's order or B's line
// reaches the job's own look-up: it reads and writes nothing of B. An order needs no country pack,
// so the run on A's own draft writes its net and its total.
import { objectOf } from '../procedures/support.ts';
import { asOwner } from '../purchasing/support.ts';
import type { JobCaseEvent, JobInputs } from './types.ts';

const ORDER = objectOf('record_type', 'purchase_order').id;
const LINE = objectOf('record_type', 'purchase_order_line').id;

export const jobs: JobInputs = {
  'purchasing.recalc': {
    // C is another kind of tenant and has no order: its own id stands for one.
    events: ({ a, b, c }) => [
      ...[a.purchaseOrderId, b.purchaseOrderId, c.tenantId].flatMap((id): JobCaseEvent[] => [
        { topic: 'record.updated', payload: { typeId: ORDER, id, version: 1 } },
        { topic: 'job.purchasing.recalc', payload: { typeId: ORDER, id } },
      ]),
      ...[a.purchaseOrderLineId, b.purchaseOrderLineId, c.tenantId].map((id) => ({
        topic: 'record.updated',
        payload: { typeId: LINE, id, version: 1 },
      })),
    ],
    produced: async ({ a }) => {
      const rows = await asOwner(a.tenantId, (conn) =>
        conn.query<{ net_total: unknown; net_amount: unknown }>(
          `select o.net_total, l.net_amount
             from tenant.rt_purchase_order o
             join tenant.rt_purchase_order_line l
               on l.tenant_id = o.tenant_id and l.order_id = o.id and l.deleted_at is null
            where o.tenant_id = $1::uuid and o.id = $2::uuid`,
          [a.tenantId, a.purchaseOrderId],
        ),
      );
      if (rows.length === 0 || rows.some((r) => r.net_total === null || r.net_amount === null)) {
        throw new Error('purchasing.recalc computed nothing for A');
      }
      return rows;
    },
  },
};
