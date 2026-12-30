// The isolation entry of the job `purchasing.recalc` (packages/server/src/purchasing/recalc.ts, step
// T17OS07a; docs/design/part-17.md section 5, K1 case 6). The purchasing types have the same ids in
// every tenant with the CRM template, so an event of tenant A that names B's order or B's line
// reaches the job's own look-up: it reads and writes nothing of B. An order needs no country pack,
// so the run on A's own draft writes its net and its total: `prepare` gives A's line a quantity that
// neither the world nor B has, so only a run of this case on A's own line gives the figures that
// `produced` asks for.
import { getTenantDb } from '@erp/db';
import { buildAccessPolicy } from '@erp/permissions';
import { createRecordStore } from '@erp/records';
import { defaultSchemaOf } from '../../src/usage-sweep.ts';
import type { TenantIds } from '../isolation-inputs/types.ts';
import { objectOf } from '../procedures/support.ts';
import { asOwner, templateRole } from '../purchasing/support.ts';
import type { JobCaseEvent, JobInputs } from './types.ts';

const ORDER = objectOf('record_type', 'purchase_order').id;
const LINE = objectOf('record_type', 'purchase_order_line').id;

/** The line's price in the world (`world.ts`), the same in A and B, and the quantity A gets here. */
const PRICE = 4711;
const QUANTITY = 7;

/** A's owner saves A's line with `QUANTITY`, through the record store. */
async function saveQuantity(a: TenantIds): Promise<void> {
  const db = getTenantDb(a.tenantId);
  const store = createRecordStore({
    db,
    schema: await defaultSchemaOf(a.tenantId),
    policy: buildAccessPolicy([templateRole('admin')], { id: a.ownerId }),
    actor: { userId: a.ownerId, staffId: null, requestId: 'k1-purchasing' },
  });
  const field = objectOf('field', 'quantity', LINE).id;
  const { version, values } = await store.get(LINE, a.purchaseOrderLineId);
  if (values[field] === QUANTITY) throw new Error(`purchasing: A's line has ${QUANTITY} already`);
  await store.update(LINE, a.purchaseOrderLineId, {
    expectedVersion: version,
    values: { [field]: QUANTITY },
  });
}

export const jobs: JobInputs = {
  'purchasing.recalc': {
    prepare: ({ a }) => saveQuantity(a),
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
      const amount = (stored: unknown) => (stored === null ? null : Number(stored));
      const found = rows.map((r) => [amount(r.net_amount), amount(r.net_total)]);
      const want = [[QUANTITY * PRICE, QUANTITY * PRICE]];
      if (JSON.stringify(found) !== JSON.stringify(want)) {
        throw new Error(
          `purchasing.recalc: A's net and total are ${JSON.stringify(found)}, not ${JSON.stringify(want)}`,
        );
      }
      return rows;
    },
  },
};
