// The helpers of support.ts (T17OS06b): the check of the order counters finds every kind of wrong
// value, and a receipt made in SQL leaves none. Orders are written by the owner of the tables.
// Every test has a tenant of its own, since the check reads all of a tenant.
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, describe, expect, it } from 'vitest';
import {
  asOwner,
  type Difference,
  expectConsistentOrders,
  insertPostedReceipt,
  orderDifferences,
} from './support.ts';

const tenants: string[] = [];
afterAll(async () => {
  for (const id of tenants) await purgeTenant(id);
}, 120_000);

async function tenant(): Promise<string> {
  const t = await createTestTenant();
  tenants.push(t.tenantId);
  return t.tenantId;
}

const facts = { receiptTypeId: newId(), receiptLineTypeId: newId(), userId: newId() };

interface Order {
  id: string;
  lines: string[];
}

/** An order with a line per quantity, as the product leaves a draft, a placed or a cancelled one. */
async function order(
  tenantId: string,
  quantities: number[],
  status: 'draft' | 'posted' | 'reversed' = 'posted',
): Promise<Order> {
  const id = newId();
  const lines = quantities.map(() => newId());
  const placed = status !== 'draft';
  await asOwner(
    tenantId,
    async (c) => {
      await c.query(
        `insert into tenant.rt_purchase_order
           (tenant_id, id, type_id, status, number, legal_entity_id, supplier_id, order_date,
            receipt_state, invoice_state, closed_at)
         values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6::uuid, $7::uuid, '2026-03-15',
            $8, $8, case when $4 = 'reversed' then now() end)`,
        [
          tenantId,
          id,
          newId(),
          status,
          placed ? `PO-${id}` : null,
          newId(),
          newId(),
          placed ? 'none' : null,
        ],
      );
      for (const [i, quantity] of quantities.entries()) {
        await c.query(
          `insert into tenant.rt_purchase_order_line
             (tenant_id, id, type_id, order_id, position, description, quantity, unit,
              cancelled_quantity, open_quantity)
           values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::numeric, 'Paper', $6::numeric,
              'C62', $7::numeric, $8::numeric)`,
          [
            tenantId,
            lines[i],
            newId(),
            id,
            String(i + 1),
            String(quantity),
            String(status === 'reversed' ? quantity : 0),
            placed ? String(status === 'reversed' ? 0 : quantity) : null,
          ],
        );
      }
    },
    true,
  );
  return { id, lines };
}

const receive = (tenantId: string, of: Order, ...quantities: [number, number][]) =>
  insertPostedReceipt(
    tenantId,
    of.id,
    quantities.map(([line, quantity]) => ({ orderLineId: of.lines[line] as string, quantity })),
    facts,
  );

const run = (tenantId: string, sql: string, params: unknown[]) =>
  asOwner(tenantId, (c) => c.query(sql, params), true);
const setLine = (tenantId: string, id: string | undefined, set: string) =>
  run(tenantId, `update tenant.rt_purchase_order_line set ${set} where id = $1::uuid`, [id]);
const setOrder = (tenantId: string, id: string, set: string) =>
  run(tenantId, `update tenant.rt_purchase_order set ${set} where id = $1::uuid`, [id]);

const states = async (tenantId: string, id: string) =>
  (
    await run(
      tenantId,
      `select receipt_state, invoice_state from tenant.rt_purchase_order where id = $1::uuid`,
      [id],
    )
  )[0];

const onLine = (
  id: string | undefined,
  column: string,
  found: string | null,
  expected: string | null,
): Difference => ({
  table: 'rt_purchase_order_line',
  id: id as string,
  column,
  found,
  expected,
});
const onOrder = (id: string, column: string, found: string, expected: string): Difference => ({
  table: 'rt_purchase_order',
  id,
  column,
  found,
  expected,
});

/** A placed order of 10, 4 and 2.5 with 3 of the first line and all of the second received. */
async function received(): Promise<{ t: string; o: Order; receipt: string }> {
  const t = await tenant();
  const o = await order(t, [10, 4, 2.5]);
  const { id } = await receive(t, o, [0, 3], [1, 4]);
  return { t, o, receipt: id };
}

describe('a posted receipt made in SQL', () => {
  it('leaves no difference, partial and then full', async () => {
    const { t, o, receipt } = await received();
    await expectConsistentOrders(t);
    expect(await states(t, o.id)).toEqual({ receipt_state: 'partial', invoice_state: 'none' });

    const second = await receive(t, o, [0, 7], [2, 2.5]);
    await expectConsistentOrders(t);
    expect(await states(t, o.id)).toEqual({ receipt_state: 'full', invoice_state: 'none' });
    expect(second.id).not.toBe(receipt);
    expect(second.lineIds).toHaveLength(2);
  });

  it('writes the receipt with what the order and the caller give', async () => {
    const { t, o, receipt } = await received();
    const [row] = await run(
      t,
      `select r.status, r.number, r.receipt_date::text as date, r.owner_id, r.posted_by,
              r.supplier_id = o.supplier_id and r.legal_entity_id = o.legal_entity_id as as_ordered
         from tenant.rt_purchase_receipt r
         join tenant.rt_purchase_order o on o.id = r.order_id
        where r.id = $1::uuid and o.id = $2::uuid`,
      [receipt, o.id],
    );
    expect(row).toEqual({
      status: 'posted',
      number: expect.stringMatching(/^SQL-/),
      date: '2026-03-15',
      owner_id: facts.userId,
      posted_by: facts.userId,
      as_ordered: true,
    });
    const lines = await run(
      t,
      `select order_line_id, trim_scale(quantity)::text as quantity, description, unit
         from tenant.rt_purchase_receipt_line where receipt_id = $1::uuid order by position`,
      [receipt],
    );
    expect(lines).toEqual([
      { order_line_id: o.lines[0], quantity: '3', description: 'Paper', unit: 'C62' },
      { order_line_id: o.lines[1], quantity: '4', description: 'Paper', unit: 'C62' },
    ]);
  });

  it('refuses too much and an order that is no placed, open one, and writes nothing', async () => {
    const { t, o } = await received();
    await expect(receive(t, o, [0, 7.000001])).rejects.toThrow('over_receipt');
    await expect(receive(t, o, [1, 1])).rejects.toThrow('over_receipt');
    await expect(receive(t, o, [0, 4], [0, 4])).rejects.toThrow('duplicate_line');
    await expect(receive(t, o, [0, 0])).rejects.toThrow('quantity_positive');
    await expect(receive(t, o)).rejects.toThrow('no_lines');
    const other = await order(t, [1]);
    await expect(receive(t, { id: o.id, lines: other.lines }, [0, 1])).rejects.toThrow(
      'order_line_mismatch',
    );
    for (const status of ['draft', 'reversed'] as const) {
      const not = await order(t, [1], status);
      await expect(receive(t, not, [0, 1])).rejects.toThrow('no placed, open order');
    }
    await setOrder(t, other.id, 'closed_at = now()');
    await expect(receive(t, other, [0, 1])).rejects.toThrow('no placed, open order');
    expect(await run(t, 'select count(*)::int as n from tenant.rt_purchase_receipt', [])).toEqual([
      { n: 1 },
    ]);
    await expectConsistentOrders(t);
  });
});

describe('the check of the order counters (KP3)', () => {
  it('accepts a closed line, a cancelled order and a draft order', async () => {
    const { t, o } = await received();
    await setLine(t, o.lines[0], 'cancelled_quantity = 7, open_quantity = 0');
    await order(t, [5], 'reversed');
    await order(t, [5], 'draft');
    expect(await orderDifferences(t)).toEqual([]);
  });

  it('finds a changed received quantity', async () => {
    const { t, o } = await received();
    await setLine(t, o.lines[0], 'received_quantity = 4');
    expect(await orderDifferences(t)).toEqual([onLine(o.lines[0], 'received_quantity', '4', '3')]);
    await expect(expectConsistentOrders(t)).rejects.toThrow();
  });

  it('finds a difference of 0.000001', async () => {
    const { t, o } = await received();
    await setLine(t, o.lines[0], 'received_quantity = 3.000001');
    expect(await orderDifferences(t)).toEqual([
      onLine(o.lines[0], 'received_quantity', '3.000001', '3'),
    ]);
  });

  it('finds a changed open quantity, and a missing one', async () => {
    const { t, o } = await received();
    await setLine(t, o.lines[0], 'open_quantity = 6.999999');
    await setLine(t, o.lines[2], 'open_quantity = null');
    expect(await orderDifferences(t)).toEqual([
      onLine(o.lines[0], 'open_quantity', '6.999999', '7'),
      onLine(o.lines[2], 'open_quantity', null, '2.5'),
    ]);
  });

  it('finds a changed receipt state and invoice state', async () => {
    const { t, o } = await received();
    await setOrder(t, o.id, "receipt_state = 'full'");
    expect(await orderDifferences(t)).toEqual([onOrder(o.id, 'receipt_state', 'full', 'partial')]);
    await setOrder(t, o.id, "receipt_state = 'partial', invoice_state = 'partial'");
    expect(await orderDifferences(t)).toEqual([onOrder(o.id, 'invoice_state', 'partial', 'none')]);
  });

  it('finds each counter of a line of a draft', async () => {
    const t = await tenant();
    const o = await order(t, [5], 'draft');
    for (const column of [
      'received_quantity',
      'invoiced_quantity',
      'cancelled_quantity',
      'open_quantity',
    ]) {
      const before = column === 'open_quantity' ? null : '0';
      await setLine(t, o.lines[0], `${column} = 1`);
      expect(await orderDifferences(t)).toEqual([onLine(o.lines[0], column, '1', before)]);
      await setLine(t, o.lines[0], `${column} = ${before ?? 'null'}`);
    }
    await expectConsistentOrders(t);
  });

  it('names a line whose counter is no number, and goes on with the other orders', async () => {
    for (const column of ['invoiced_quantity', 'cancelled_quantity']) {
      const { t, o } = await received();
      const other = await order(t, [5]);
      await setLine(t, o.lines[0], `${column} = 'NaN'`);
      await setOrder(t, other.id, "receipt_state = 'full'");
      expect(await orderDifferences(t), column).toEqual([
        onLine(o.lines[0], column, 'NaN', 'a quantity'),
        onOrder(other.id, 'receipt_state', 'full', 'none'),
      ]);
    }
  });

  it('finds a posted receipt on a draft order', async () => {
    const t = await tenant();
    const o = await order(t, [5], 'draft');
    const line = o.lines[0];
    const receipt = newId();
    await run(
      t,
      `insert into tenant.rt_purchase_receipt
         (tenant_id, id, type_id, owner_id, created_by, updated_by, status, number,
          legal_entity_id, order_id, supplier_id, receipt_date, posted_at, posted_by)
       select tenant_id, $2::uuid, $3::uuid, $4::uuid, $4::uuid, $4::uuid, 'posted', $5,
          legal_entity_id, id, supplier_id, order_date, now(), $4::uuid
         from tenant.rt_purchase_order where id = $1::uuid`,
      [o.id, receipt, facts.receiptTypeId, facts.userId, `SQL-${newId()}`],
    );
    await run(
      t,
      `insert into tenant.rt_purchase_receipt_line
         (tenant_id, id, type_id, owner_id, created_by, updated_by, receipt_id, position,
          order_line_id, quantity, description, unit)
       select tenant_id, $2::uuid, $3::uuid, $4::uuid, $4::uuid, $4::uuid, $5::uuid, 1,
          id, 2, description, unit
         from tenant.rt_purchase_order_line where id = $1::uuid`,
      [line, newId(), facts.receiptLineTypeId, facts.userId, receipt],
    );
    expect(await orderDifferences(t)).toEqual([onLine(line, 'received_quantity', '0', '2')]);
  });

  it('does not count a reversed receipt', async () => {
    const { t, o, receipt } = await received();
    await run(t, `update tenant.rt_purchase_receipt set status = 'reversed' where id = $1::uuid`, [
      receipt,
    ]);
    const byId = (a: Difference, b: Difference) =>
      `${a.id} ${a.column}`.localeCompare(`${b.id} ${b.column}`);
    expect((await orderDifferences(t)).sort(byId)).toEqual(
      [
        onLine(o.lines[0], 'received_quantity', '3', '0'),
        onLine(o.lines[0], 'open_quantity', '7', '10'),
        onLine(o.lines[1], 'received_quantity', '4', '0'),
        onLine(o.lines[1], 'open_quantity', '0', '4'),
        onOrder(o.id, 'receipt_state', 'partial', 'none'),
      ].sort(byId),
    );
  });

  it('reads the asked tenant only', async () => {
    const one = await received();
    const two = await received();
    await setLine(two.t, two.o.lines[0], 'received_quantity = 9');
    expect(await orderDifferences(one.t)).toEqual([]);
    expect(await orderDifferences(two.t)).toEqual([
      onLine(two.o.lines[0], 'received_quantity', '9', '3'),
    ]);
  });
});
