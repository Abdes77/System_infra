// The purchasing types of a tenant's schema (T17OS04; design part 17, 4.3): found by their tables on
// the published CRM template, whatever they are called, and not found when one of the six is not
// there; the field of each column; the mark of a supplier; stored rows as the values of `rules.ts`;
// and that `purchasingWorkspace` and `insertPostedReceipt` serve the types of the template.
import { effectiveConfig } from '@erp/config';
import { commitVersion, loadConfigInput, toSchemaView } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { buildAccessPolicy, type RoleDef } from '@erp/permissions';
import type { RecordTypeDef, SchemaView } from '@erp/records';
import { typedTable } from '@erp/records/model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InvoicingNotFound } from '../../src/invoicing/errors.ts';
import {
  fields,
  isSupplier,
  orderHeaderOf,
  orderLineOf,
  type PurchasingTypes,
  purchasingTypes,
  receiptLineOf,
  requirePurchasingTypes,
} from '../../src/purchasing/context.ts';
import { rightTells } from '../../src/purchasing/orders.ts';
import { objectOf } from '../procedures/support.ts';
import {
  adminWithout,
  documentMaker,
  expectConsistentOrders,
  fieldId,
  insertPostedReceipt,
  memberOf,
  ORDERED,
  orderDifferences,
  type PurchasingWorkspace,
  placeBySystem,
  purchasingWorkspace,
  templateRole,
  valuesOf,
} from './support.ts';

const TABLES = {
  order: 'rt_purchase_order',
  orderLine: 'rt_purchase_order_line',
  receipt: 'rt_purchase_receipt',
  receiptLine: 'rt_purchase_receipt_line',
} as const;
type OnTable = keyof typeof TABLES;
const ON_TABLE = Object.keys(TABLES) as OnTable[];
const SIX = [...ON_TABLE, 'supplier', 'product'] as const;

let w: PurchasingWorkspace;
let schema: SchemaView;
let types: PurchasingTypes;
let bare = '';
beforeAll(async () => {
  w = await purchasingWorkspace();
  ({ schema } = w.admin);
  ({ types } = w);
}, 120_000);
afterAll(async () => {
  if (w) await purgeTenant(w.ws.tenantId);
  if (bare) await purgeTenant(bare);
});

/** A copy of the schema with one of its types changed. */
function changed(typeId: string, change: (type: RecordTypeDef) => void): SchemaView {
  const copy = structuredClone(schema);
  change(copy.types.find((t) => t.id === typeId) as RecordTypeDef);
  return copy;
}
const fieldOn = (type: RecordTypeDef, column: string) => {
  const found = type.fields.find((f) => f.column === column);
  if (!found) throw new Error(`${type.key} has no field on ${column}`);
  return found;
};

describe('the purchasing types of a schema', () => {
  it('are those of the published template, with what the order and its line point at', () => {
    const found = purchasingTypes(schema);
    expect(Object.fromEntries(SIX.map((name) => [name, found?.[name].id]))).toEqual({
      order: objectOf('record_type', 'purchase_order').id,
      orderLine: objectOf('record_type', 'purchase_order_line').id,
      receipt: objectOf('record_type', 'purchase_receipt').id,
      receiptLine: objectOf('record_type', 'purchase_receipt_line').id,
      supplier: objectOf('record_type', 'company').id,
      product: objectOf('record_type', 'product').id,
    });
    // Track T17I brings the supplier's invoice.
    expect(found).toMatchObject({ invoice: null, invoiceLine: null, invoiceTax: null });
    expect(requirePurchasingTypes(schema)).toEqual(found);
  });

  it('are null for a tenant without the template, and refused as not installed', async () => {
    const tenant = await createTestTenant();
    bare = tenant.tenantId;
    const actor = { userId: null, staffId: null, requestId: 'test.purchasing.bare' };
    await commitVersion(getTenantDb(bare), actor, {
      source: 'provision',
      expectedVersion: null,
      pins: [],
      doc: { schemaVersion: 1, objects: [] },
    });
    const empty = toSchemaView(effectiveConfig(await loadConfigInput(bare)));
    expect(purchasingTypes(empty)).toBeNull();
    const refused = () => requirePurchasingTypes(empty);
    expect(refused).toThrow(InvoicingNotFound);
    expect(refused).toThrow(
      expect.objectContaining({ code: 'NOT_FOUND', reason: 'purchasing_not_installed' }),
    );
  });

  it('are null when the order type stands alone, and when any one of the six is missing', () => {
    const only = [types.order.id, types.supplier.id, types.product.id];
    expect(
      purchasingTypes({ ...schema, types: schema.types.filter((t) => only.includes(t.id)) }),
    ).toBeNull();
    for (const name of SIX) {
      const left = schema.types.filter((t) => t.id !== types[name].id);
      expect(left).toHaveLength(schema.types.length - 1);
      expect(purchasingTypes({ ...schema, types: left }), name).toBeNull();
    }
  });

  it('are null when the supplier or the product of a line is no reference', () => {
    // Another field type with the same kind of column: the value would be no record.
    for (const [name, column] of [
      ['order', 'supplier_id'],
      ['orderLine', 'product_id'],
    ] as const) {
      const other = changed(types[name].id, (type) => {
        Object.assign(fieldOn(type, column), { type: 'user', targetTypeId: undefined });
      });
      expect(purchasingTypes(other), column).toBeNull();
    }
  });

  it('are found by table and column under other keys and other ids', () => {
    const ids = new Map<string, string>();
    for (const t of schema.types) {
      ids.set(t.id, newId());
      for (const f of t.fields) ids.set(f.id, newId());
    }
    let text = JSON.stringify(schema);
    for (const [from, to] of ids) text = text.replaceAll(from, to);
    const renamed = JSON.parse(text) as SchemaView;
    for (const t of renamed.types) {
      t.key = `x_${t.key}`;
      for (const f of t.fields) f.key = `x_${f.key}`;
    }
    const found = requirePurchasingTypes(renamed);
    for (const name of SIX) {
      expect(found[name].id, name).toBe(ids.get(types[name].id));
      expect(found[name].key, name).toBe(`x_${types[name].key}`);
    }
    const [now, before] = [fields(found), fields(types)];
    for (const name of ON_TABLE) {
      expect(Object.keys(now[name]), name).toEqual(Object.keys(before[name]));
      for (const [column, id] of Object.entries(before[name])) {
        expect(now[name][column], `${name}.${column}`).toBe(ids.get(id));
      }
    }
  });
});

describe('the field of each column', () => {
  it.each(ON_TABLE)('%s: every column of the registry has the field that is on it', (name) => {
    const declared = Object.keys(typedTable(TABLES[name])?.columns ?? {});
    const ids = fields(types)[name];
    expect(declared.length).toBeGreaterThan(0);
    expect(Object.keys(ids).sort()).toEqual(declared.sort());
    for (const [column, id] of Object.entries(ids)) {
      expect(id, column).toBe(fieldOn(types[name], column).id);
    }
    expect(new Set(Object.values(ids)).size).toBe(declared.length);
  });

  it('throws with the table and the column when one has no field', () => {
    for (const [name, column] of [
      ['orderLine', 'open_quantity'],
      ['receipt', 'stock_move_id'],
    ] as const) {
      const without = changed(types[name].id, (type) => {
        type.fields = type.fields.filter((f) => f.column !== column);
      });
      expect(() => fields(requirePurchasingTypes(without)), column).toThrow(
        `${TABLES[name]}.${column}`,
      );
    }
  });
});

describe('a supplier', () => {
  const company = (values: Parameters<typeof valuesOf>[1]) =>
    w.admin.store.create(types.supplier.id, {
      values: valuesOf(types.supplier, { name: 'Company AB', ...values }),
    });

  it('is a company marked as one, and no other', async () => {
    expect(isSupplier(await w.admin.store.get(types.supplier.id, w.supplier), types)).toBe(true);
    expect(isSupplier(await company({ is_supplier: true }), types)).toBe(true);
    expect(isSupplier(await company({ is_supplier: false }), types)).toBe(false);
    expect(isSupplier(await company({}), types)).toBe(false);
  });

  it('is nobody on a type without that mark, or with another field under its key', async () => {
    const row = await w.admin.store.get(types.supplier.id, w.supplier);
    const isKey = (f: { key: string }) => f.key === 'is_supplier';
    const without = changed(types.supplier.id, (type) => {
      type.fields = type.fields.filter((f) => !isKey(f));
    });
    expect(isSupplier(row, requirePurchasingTypes(without))).toBe(false);
    const text = changed(types.supplier.id, (type) => {
      Object.assign(type.fields.find(isKey) as object, { type: 'text' });
    });
    expect(isSupplier(row, requirePurchasingTypes(text))).toBe(false);
  });
});

describe('stored rows as the values of the rules', () => {
  it('maps a header, its lines and the lines of a receipt', async () => {
    const make = documentMaker(w);
    const { store } = w.admin;
    const order = await make.order({}, [{ quantity: 2.5, discount_percent: 12.5 }, { unit: null }]);
    const header = await store.get(types.order.id, order.id);
    expect(orderHeaderOf(header, types)).toEqual({ currency: 'SEK', orderDate: ORDERED });
    const [first, second] = await Promise.all(
      order.lines.map((id) => store.get(types.orderLine.id, id)),
    );
    const line = {
      description: 'Paper',
      quantity: 10,
      unitPrice: { amount: 6000, currency: 'SEK' },
      discountPercent: null,
      received: 0,
      invoiced: 0,
      cancelled: 0,
    };
    expect(orderLineOf(first as never, types)).toEqual({
      ...line,
      id: order.lines[0],
      quantity: 2.5,
      discountPercent: 12.5,
    });
    expect(orderLineOf(second as never, types)).toEqual({ ...line, id: order.lines[1] });

    const receipt = await make.receipt(order.id, [[order.lines[1] as string, 3]]);
    const received = await store.get(types.receiptLine.id, receipt.lines[0] as string);
    expect(receiptLineOf(received, types)).toEqual({
      id: receipt.lines[0],
      orderLineId: order.lines[1],
      quantity: 3,
    });
  });

  it('answers null for an empty value and for one the reader may not see', async () => {
    const make = documentMaker(w);
    const order = await make.order({ currency: null, order_date: null });
    const header = await w.admin.store.get(types.order.id, order.id);
    expect(orderHeaderOf(header, types)).toEqual({ currency: null, orderDate: null });
    const viewer = await memberOf(w.ws, templateRole('viewer'));
    const line = await viewer.store.get(types.orderLine.id, order.lines[0] as string);
    expect(orderLineOf(line, types)).toMatchObject({ quantity: 10, unitPrice: null });
  });

  it('a receipt made in SQL stands on the types of the workspace, with no difference', async () => {
    const make = documentMaker(w);
    const { store } = w.admin;
    const order = await make.order({}, [{ quantity: 10 }, { quantity: 4 }]);
    const [one, two] = order.lines as [string, string];
    await placeBySystem(w, order.id);
    expect(await orderDifferences(w.ws.tenantId)).toEqual([]);

    const made = await insertPostedReceipt(
      w.ws.tenantId,
      order.id,
      [
        { orderLineId: one, quantity: 3 },
        { orderLineId: two, quantity: 4 },
      ],
      { workspace: w },
    );
    await expectConsistentOrders(w.ws.tenantId);
    expect(await orderDifferences(w.ws.tenantId)).toEqual([]);
    const f = (type: RecordTypeDef, key: string) => fieldId(type, key);
    // Read through the store, which finds a row of its own type only.
    expect((await store.get(types.receipt.id, made.id)).values).toMatchObject({
      [f(types.receipt, 'status')]: 'posted',
      [f(types.receipt, 'order')]: order.id,
      [f(types.receipt, 'supplier')]: w.supplier,
      [f(types.receipt, 'legal_entity')]: w.entity.id,
    });
    const lines = await Promise.all(made.lineIds.map((id) => store.get(types.receiptLine.id, id)));
    expect(lines.map((row) => receiptLineOf(row, types))).toEqual([
      { id: made.lineIds[0], orderLineId: one, quantity: 3 },
      { id: made.lineIds[1], orderLineId: two, quantity: 4 },
    ]);
    const line = await store.get(types.orderLine.id, one);
    expect(orderLineOf(line, types)).toMatchObject({ received: 3, invoiced: 0, cancelled: 0 });
    expect(line.values[f(types.orderLine, 'open_quantity')]).toBe(7);
  });
});

describe('the call context', () => {
  it('holds what the functions of purchasing need, the features as a set, and nothing else', () => {
    expect(Object.keys(w.admin).sort()).toEqual(
      ['actor', 'db', 'features', 'limits', 'policy', 'schema', 'store', 'tenant'].sort(),
    );
    expect(w.admin.tenant.id).toBe(w.ws.tenantId);
    expect(w.admin.features.has('purchasing.orders')).toBe(true);
    expect(w.admin.features.has('invoicing.core')).toBe(false);
  });
});

// What docs/contracts/permissions.md §6.2 says of a rule of `post` that goes by a hidden field. The
// procedures by roles of the template's types are in packages/permissions/test/matrix/part-17.test.ts;
// here are the links and formulas of a tenant's own, which need no document.
describe('a right `post` that goes by what is hidden from the caller', () => {
  type Rule = RoleDef['rules'][string];
  type Kind = 'order' | 'receipt';
  const SECOND = newId();
  const NOTE = newId();
  /** The records on which the field is empty. */
  const without = (field: string) => ({
    allow: true,
    when: { v: 1 as const, root: { op: 'empty' as const, arg: { field } } },
  });
  /** The admin's rule on a type with a part of it replaced. */
  const ruleOn = (kind: Kind, patch: Rule): Rule => ({
    ...templateRole('admin').rules[types[kind].id],
    ...patch,
  });
  const f = (kind: Kind, key: string) => fieldId(types[kind], key);
  const tells = (
    kind: Kind,
    hidden: Parameters<typeof adminWithout>[1],
    rules: Partial<Record<Kind, Rule>>,
    on: SchemaView = schema,
  ) => {
    const role = adminWithout(types, hidden, rules);
    const policy = buildAccessPolicy([role], { id: w.ws.members.admin.userId });
    return rightTells({ policy, schema: on }, requirePurchasingTypes(on), kind);
  };

  it('is found by any hidden field of its condition, once a state is hidden', () => {
    const byNumber = {
      order: ruleOn('order', { actions: { post: without(f('order', 'number')) } }),
    };
    expect(tells('order', { order: ['closed_at', 'number'] }, byNumber)).toBe(true);
    expect(tells('order', { order: ['status', 'number'] }, byNumber)).toBe(true);
    // They see the number, or the whole state, or have the right on every order.
    expect(tells('order', { order: ['closed_at'] }, byNumber)).toBe(false);
    expect(tells('order', { order: ['number'] }, byNumber)).toBe(false);
    expect(tells('order', { order: ['closed_at', 'number'] }, {})).toBe(false);
  });

  it("is found through a tenant's own link, by the rule of the type it leads to", () => {
    /** The schema with one more reference on documents of `kind`. */
    const linked = (kind: Kind, to: Kind) =>
      changed(types[kind].id, (type) => {
        const targetTypeId = types[to].id;
        type.fields.push({ id: SECOND, key: 'x_second', type: 'reference', targetTypeId });
      });
    const post = { allow: true, via: [{ field: SECOND, action: 'update' as const }] };
    const both = (kind: Kind, to: Kind, key: string): Partial<Record<Kind, Rule>> => {
      const update = without(f(to, key));
      return kind === to
        ? { [kind]: ruleOn(kind, { update, actions: { post } }) }
        : { [kind]: ruleOn(kind, { actions: { post } }), [to]: ruleOn(to, { update }) };
    };
    const hidden = { order: ['closed_at', 'number'] };
    for (const kind of ['order', 'receipt'] as const) {
      const on = linked(kind, 'order');
      expect(tells(kind, hidden, both(kind, 'order', 'number'), on), kind).toBe(true);
      expect(tells(kind, hidden, both(kind, 'order', 'supplier_reference'), on), kind).toBe(false);
      // The rule for changing is not asked where the link needs only that they may read the record.
      const reading = { allow: true, via: [{ field: SECOND }] };
      const rules = {
        ...both(kind, 'order', 'number'),
        [kind]: ruleOn(kind, {
          ...(kind === 'order' ? { update: without(f('order', 'number')) } : {}),
          actions: { post: reading },
        }),
      };
      expect(tells(kind, hidden, rules, on), kind).toBe(false);
    }
    const toReceipt = linked('order', 'receipt');
    const byStatus = both('order', 'receipt', 'status');
    expect(tells('order', { receipt: ['status'] }, byStatus, toReceipt)).toBe(true);
    expect(tells('order', { order: ['closed_at'] }, byStatus, toReceipt)).toBe(false);
  });

  it('is found by a formula over a hidden field, and not by one over what they see', () => {
    const noted = (formula: string) =>
      changed(types.order.id, (type) => {
        type.fields.push({ id: NOTE, key: 'x_note', type: 'text', computed: { formula } });
      });
    const byNote = { order: ruleOn('order', { actions: { post: without(NOTE) } }) };
    const hidden = { order: ['closed_at', 'number'] };
    expect(tells('order', hidden, byNote, noted('number & "!"'))).toBe(true);
    expect(tells('order', hidden, byNote, noted('supplier_reference & "!"'))).toBe(false);
  });
});
