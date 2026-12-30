// Helpers of the purchasing tests (docs/design/part-17.md 3.1 and section 9, KP3): the check of the
// order counters and a posted receipt made in SQL, both as the owner of the tables (the guards let
// the owner pass) and on the columns of the four tables, not on field ids, so any schema serves.
// No hook is registered here: a file that writes orders or receipts calls `expectConsistentOrders`
// in its own `afterEach`.
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { expect } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  afterReceipt,
  type OrderLine,
  orderStates,
  type ReceiptLine,
  receiptIssues,
} from '../../src/purchasing/rules.ts';

/** Runs `fn` as the owner of the tenant's tables, in one transaction of the tenant. */
export async function asOwner<T>(
  tenantId: string,
  fn: (c: SqlRunner) => Promise<T>,
  commit = false,
): Promise<T> {
  const [found] = await withConn('migrator', 'platform', (c) =>
    c.query<{ database_id: string }>(
      'select database_id from platform.tenants where id = $1::uuid',
      [tenantId],
    ),
  );
  if (found === undefined) throw new Error(`no tenant ${tenantId}`);
  const id = found.database_id;
  const target = id === 'main' ? 'tenant' : (`tenant:${id}` as const);
  return inTenant('migrator', target, tenantId, fn, commit);
}

export interface Difference {
  table: 'rt_purchase_order' | 'rt_purchase_order_line';
  id: string;
  column: string;
  /** What stands there and what should; quantities as exact decimals, without trailing zeros. */
  found: string | null;
  expected: string | null;
}

const COUNTERS = [
  'received_quantity',
  'invoiced_quantity',
  'cancelled_quantity',
  'open_quantity',
] as const;
type Counter = (typeof COUNTERS)[number];

/**
 * Every line that is not deleted, with its counters as they stand and, as `want_…`, as they should.
 * What is received is summed here from the lines of the posted receipts. A reversed receipt is not
 * `posted`. PostgreSQL does the arithmetic on `numeric`, and the answers are text.
 */
const LINES = `
  with received as (
    select rl.order_line_id, sum(rl.quantity) as quantity
      from tenant.rt_purchase_receipt_line rl
      join tenant.rt_purchase_receipt r on r.tenant_id = rl.tenant_id and r.id = rl.receipt_id
     where rl.tenant_id = $1::uuid and rl.deleted_at is null
       and r.deleted_at is null and r.status = 'posted'
     group by rl.order_line_id
  )
  select l.id, l.order_id, o.status,
         trim_scale(l.quantity)::text as quantity,
         trim_scale(l.received_quantity)::text as received_quantity,
         trim_scale(l.invoiced_quantity)::text as invoiced_quantity,
         trim_scale(l.cancelled_quantity)::text as cancelled_quantity,
         trim_scale(l.open_quantity)::text as open_quantity,
         trim_scale(coalesce(s.quantity, 0))::text as want_received_quantity,
         case when o.status <> 'draft' then
           trim_scale(greatest(0, coalesce(l.quantity, 0) - l.cancelled_quantity
                                  - coalesce(s.quantity, 0)))::text
         end as want_open_quantity
    from tenant.rt_purchase_order_line l
    join tenant.rt_purchase_order o on o.tenant_id = l.tenant_id and o.id = l.order_id
    left join received s on s.order_line_id = l.id
   where l.tenant_id = $1::uuid and l.deleted_at is null
   order by l.order_id, l.position, l.id`;

type StoredLine = Record<Counter, string | null> & {
  id: string;
  order_id: string;
  status: string;
  quantity: string | null;
  want_received_quantity: string;
  want_open_quantity: string | null;
};

/** A stored line as the rules take it, but for what is received: that is the sum of the receipts. */
const ruleLine = (row: StoredLine): OrderLine => ({
  id: row.id,
  description: null,
  quantity: Number(row.quantity ?? 0),
  unitPrice: null,
  discountPercent: null,
  received: Number(row.want_received_quantity),
  invoiced: Number(row.invoiced_quantity),
  cancelled: Number(row.cancelled_quantity),
});

/** What the counters of the tenant's orders and order lines have other than they should (KP3). */
export function orderDifferences(tenantId: string): Promise<Difference[]> {
  return asOwner(tenantId, async (c) => {
    const differences: Difference[] = [];
    const lines = await c.query<StoredLine>(LINES, [tenantId]);
    for (const row of lines) {
      // A draft has moved nothing, so its counters are 0; a posted receipt on it shows as a received
      // quantity that is 0 and not the sum. Of a placed order's four, receipts and the line give two.
      const want: Partial<Record<Counter, string | null>> =
        row.status === 'draft'
          ? {
              received_quantity: row.received_quantity === '0' ? row.want_received_quantity : '0',
              invoiced_quantity: '0',
              cancelled_quantity: '0',
              open_quantity: null,
            }
          : {
              received_quantity: row.want_received_quantity,
              open_quantity: row.want_open_quantity,
            };
      for (const column of COUNTERS) {
        const expected = want[column];
        if (expected === undefined || expected === row[column]) continue;
        differences.push({
          table: 'rt_purchase_order_line',
          id: row.id,
          column,
          found: row[column],
          expected,
        });
      }
    }
    const orders = await c.query<{
      id: string;
      receipt_state: string | null;
      invoice_state: string | null;
    }>(
      `select id, receipt_state, invoice_state from tenant.rt_purchase_order
        where tenant_id = $1::uuid and status = 'posted' and deleted_at is null order by id`,
      [tenantId],
    );
    for (const order of orders) {
      const states = orderStates(lines.filter((l) => l.order_id === order.id).map(ruleLine));
      for (const [column, expected] of [
        ['receipt_state', states.receiptState],
        ['invoice_state', states.invoiceState],
      ] as const) {
        if (order[column] === expected) continue;
        differences.push({
          table: 'rt_purchase_order',
          id: order.id,
          column,
          found: order[column],
          expected,
        });
      }
    }
    return differences;
  });
}

/** Fails with the differences of `orderDifferences`. */
export async function expectConsistentOrders(tenantId: string): Promise<void> {
  expect(await orderDifferences(tenantId)).toEqual([]);
}

export interface ReceiptFacts {
  receiptTypeId: string;
  receiptLineTypeId: string;
  /** Owner of the rows, and who posted. */
  userId: string;
  /** Default: the order's date. */
  date?: string;
  /** Default: one of its own that no series gives. */
  number?: string;
}

/**
 * A posted receipt of an order, with the counters and header states it causes, in one transaction;
 * what the product would refuse (`receiptIssues`, an order that is not placed or is closed) is
 * thrown and nothing is written. It writes no history, link or audit row and does not ask for a
 * closed period.
 */
export function insertPostedReceipt(
  tenantId: string,
  orderId: string,
  lines: { orderLineId: string; quantity: number }[],
  more: ReceiptFacts,
): Promise<{ id: string; lineIds: string[] }> {
  return asOwner(
    tenantId,
    async (c) => {
      const [order] = await c.query<{ order_date: string | null }>(
        `select order_date::text as order_date from tenant.rt_purchase_order
          where tenant_id = $1::uuid and id = $2::uuid and status = 'posted'
            and closed_at is null and deleted_at is null
            for update`,
        [tenantId, orderId],
      );
      if (order === undefined) {
        throw new Error(`insertPostedReceipt: ${orderId} is no placed, open order`);
      }
      const stored = await c.query<Record<Counter, string | null> & Record<string, string | null>>(
        `select id, description, quantity::text as quantity,
                received_quantity::text as received_quantity,
                invoiced_quantity::text as invoiced_quantity,
                cancelled_quantity::text as cancelled_quantity
           from tenant.rt_purchase_order_line
          where tenant_id = $1::uuid and order_id = $2::uuid and deleted_at is null
            for update`,
        [tenantId, orderId],
      );
      const orderLines = stored.map(
        (row): OrderLine => ({
          id: String(row.id),
          description: row.description ?? null,
          quantity: Number(row.quantity),
          unitPrice: null,
          discountPercent: null,
          received: Number(row.received_quantity),
          invoiced: Number(row.invoiced_quantity),
          cancelled: Number(row.cancelled_quantity),
        }),
      );
      const receiptLines = lines.map((line): ReceiptLine & { quantity: number } => ({
        id: newId(),
        ...line,
      }));
      const date = more.date ?? order.order_date;
      const issues = receiptIssues(date, receiptLines, orderLines);
      if (issues.length > 0) {
        const said = issues.map((i) => `${i.path}: ${i.code}`).join(', ');
        throw new Error(`insertPostedReceipt: ${said}`);
      }
      const changed = afterReceipt(orderLines, receiptLines);
      const states = orderStates(orderLines, changed);

      const id = newId();
      await c.query(
        `insert into tenant.rt_purchase_receipt
           (tenant_id, id, type_id, owner_id, created_by, updated_by, status, number,
            legal_entity_id, order_id, supplier_id, receipt_date, warehouse_id, posted_at, posted_by)
         select tenant_id, $3::uuid, $4::uuid, $5::uuid, $5::uuid, $5::uuid, 'posted', $6,
            legal_entity_id, id, supplier_id, $7::date, warehouse_id, now(), $5::uuid
           from tenant.rt_purchase_order where tenant_id = $1::uuid and id = $2::uuid`,
        [
          tenantId,
          orderId,
          id,
          more.receiptTypeId,
          more.userId,
          more.number ?? `SQL-${newId()}`,
          date,
        ],
      );
      for (const [index, line] of receiptLines.entries()) {
        await c.query(
          `insert into tenant.rt_purchase_receipt_line
             (tenant_id, id, type_id, owner_id, created_by, updated_by, receipt_id, position,
              order_line_id, quantity, product_id, description, unit)
           select tenant_id, $3::uuid, $4::uuid, $5::uuid, $5::uuid, $5::uuid, $6::uuid,
              $7::numeric, id, $8::numeric, product_id, description, unit
             from tenant.rt_purchase_order_line where tenant_id = $1::uuid and id = $2::uuid`,
          [
            tenantId,
            line.orderLineId,
            line.id,
            more.receiptLineTypeId,
            more.userId,
            id,
            String(index + 1),
            String(line.quantity),
          ],
        );
      }
      for (const [lineId, counters] of changed) {
        await c.query(
          `update tenant.rt_purchase_order_line
              set received_quantity = $3::numeric, open_quantity = $4::numeric,
                  version = version + 1, updated_at = now(), updated_by = $5::uuid
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tenantId, lineId, String(counters.received), String(counters.open), more.userId],
        );
      }
      await c.query(
        `update tenant.rt_purchase_order
            set receipt_state = $3, invoice_state = $4,
                version = version + 1, updated_at = now(), updated_by = $5::uuid
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tenantId, orderId, states.receiptState, states.invoiceState, more.userId],
      );
      return { id, lineIds: receiptLines.map((line) => line.id) };
    },
    true,
  );
}
