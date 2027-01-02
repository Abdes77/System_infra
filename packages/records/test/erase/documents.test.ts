// Emptying documents and their lines (step T12IS03): a posted or reversed one is refused and nothing
// of it changes; a draft is emptied, with the system columns that are named and with a column that
// may not be empty, which gets its default back.
import type { TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RecordTypeDef } from '../../src/contract.ts';
import {
  anyValue,
  type EraseInput,
  type EraseResult,
  eraseRecordValues,
} from '../../src/store/erase.ts';
import {
  type DocumentWorld,
  documentWorld,
  fieldOf,
  hold,
  untilBlockedBy,
  withServicePlace,
} from '../documents/support.ts';
import { actor, cause, idsOf, inChange, keysOf } from './support.ts';

describe('documents', () => {
  const tenants: TestTenant[] = [];
  let w: DocumentWorld;
  beforeAll(async () => {
    w = await documentWorld(tenants, (schema) => {
      withServicePlace(schema);
    });
  });
  afterAll(async () => {
    for (const t of tenants) await purgeTenant(t.tenantId);
  });

  const erase = (
    type: RecordTypeDef,
    id: string,
    keys: string[],
    more: Partial<EraseInput> = {},
  ): Promise<EraseResult> =>
    inChange(
      w.db,
      (tx) =>
        eraseRecordValues(tx, w.schema, {
          ...{ typeId: type.id, id, fieldIds: idsOf(type, ...keys), actor, cause },
          ...more,
        }),
      (r) => r.events,
    );
  const held = (type: RecordTypeDef, id: string) =>
    w.db.read((tx) =>
      anyValue(tx, w.schema, { typeId: type.id, id, fieldIds: type.fields.map((f) => f.id) }),
    );
  const BUYER = ['buyer_name', 'buyer_address', 'buyer_email', 'buyer_reference', 'note'];
  const buyer = async () => ({
    buyer_reference: 'Order of Rosaqx',
    note: 'For Rosaqx alone',
    customer: await w.newCompany(),
  });

  it.each(['posted', 'reversed'])('a %s invoice and its line are refused whole', async (state) => {
    const id = await w.draft(await buyer());
    const line = await w.addLine(id, { description: 'Work for Rosaqx' });
    await w.post(id);
    if (state === 'reversed') {
      await w.owner(async (c) => {
        await c.query(`select set_config('erp.document_write', 'on', true)`);
        await c.query(`update tenant.rt_invoice set status = 'reversed' where id = $1`, [id]);
      });
    }
    for (const [type, record, keys] of [
      [w.invoice, id, BUYER],
      [w.line, line, ['description']],
    ] as const) {
      const before = await w.everything(type, record);
      const result = await erase(type, record, [...keys], { goneFields: 'all' });
      expect(result).toEqual({
        ...{ found: true, erased: [], files: [], events: [] },
        refused: 'posted_document',
      });
      expect(await w.everything(type, record)).toEqual(before);
    }
  });

  it('a draft is emptied, its system columns too, and stays a draft of its company', async () => {
    const id = await w.draft(await buyer());
    const plant = () =>
      w.owner(async (c) => {
        await c.query(`select set_config('erp.document_write', 'on', true)`);
        await c.query(
          `update tenant.rt_invoice set seller_name = 'Rosaqx', buyer_address = 'Rosaqx road 1'
            where id = $1`,
          [id],
        );
      });
    await plant();
    const all = w.invoice.fields.map((f) => f.key);
    const result = await erase(w.invoice, id, all);
    const { row, history } = await w.everything(w.invoice, id);
    expect(JSON.stringify(row)).not.toMatch(/rosaqx/i);
    expect(JSON.stringify(history.at(-1))).not.toMatch(/rosaqx/i);
    expect(row).toMatchObject({ status: 'draft', kind: 'invoice', customer_id: null, version: 2 });
    for (const key of ['status', 'kind']) {
      expect(keysOf(w.invoice, result.erased)).not.toContain(key);
    }
    expect(await held(w.invoice, id)).toEqual([]);
    // The setting of the system's writes does not outlive the statement.
    await plant();
    await expect(
      inChange(w.db, async (tx) => {
        await eraseRecordValues(tx, w.schema, {
          ...{ typeId: w.invoice.id, id, actor, cause },
          fieldIds: idsOf(w.invoice, 'seller_name'),
        });
        await tx.query(
          `update tenant.rt_invoice set seller_name = 'x' where tenant_id = $1::uuid and id = $2`,
          [tx.tenantId, id],
        );
      }),
    ).rejects.toMatchObject({ message: expect.stringContaining('DOCUMENT_SYSTEM_COLUMN') });
  });

  it('a line of a draft is emptied; a column that is never empty gets its default', async () => {
    const id = await w.draft();
    const line = await w.addLine(id, {
      description: 'Work for Rosaqx',
      service_place: 'customer',
      product: newId(),
    });
    const all = w.line.fields.map((f) => f.key);
    expect(await held(w.line, line)).toContain(fieldOf(w.line, 'service_place').id);
    const result = await erase(w.line, line, all);
    const { row } = await w.everything(w.line, line);
    expect(row).toMatchObject({
      ...{ service_place: 'supplier', description: null, quantity: null },
      ...{ unit_price: null, unit_price_currency: null, invoice_id: id },
    });
    expect(keysOf(w.line, result.erased)).toContain('service_place');
    expect(keysOf(w.line, result.erased)).not.toContain('invoice');
    expect(await held(w.line, line)).toEqual([]);
    const again = await erase(w.line, line, all);
    expect(again.events).toEqual([]);
  });

  it('a deleted line of a draft is emptied', async () => {
    const id = await w.draft();
    const line = await w.addLine(id, { description: 'Work for Rosaqx' });
    await w.store.remove(w.line.id, line, { expectedVersion: 1 });
    expect(await erase(w.line, line, ['description'])).toMatchObject({ found: true });
    expect((await w.everything(w.line, line)).row).toMatchObject({ description: null, version: 3 });
  });

  it('waits for a posting that holds the document, and is refused afterwards', async () => {
    const id = await w.draft();
    const line = await w.addLine(id, { description: 'Work for Rosaqx' });
    // The posting locks the document, then writes its line: in the other order both would stop.
    const posting = await hold(
      w,
      (tx) =>
        tx.query(
          'select 1 from tenant.rt_invoice where tenant_id = $1::uuid and id = $2::uuid for update',
          [tx.tenantId, id],
        ),
      async (tx) => {
        await tx.query(`select set_config('erp.document_write', 'on', true)`);
        await tx.query(
          `update tenant.rt_invoice_line set position = 1 where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, line],
        );
      },
    );
    const erasing = erase(w.line, line, ['description']);
    await untilBlockedBy(w, posting.pid);
    await posting.commit();
    expect(await erasing).toMatchObject({ found: true });
    expect((await w.everything(w.line, line)).row).toMatchObject({
      description: null,
      position: 1,
    });
  });
});
