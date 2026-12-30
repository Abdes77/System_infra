// What a purchase order comes to, through the caller's rights (step T17OS07a; design part 17, 4.2):
// `calculateOrder` and `purchasing.orders.calculate` on real records of a CRM workspace. A placed
// order is made by the system's own writes: the placing comes with T17OS08.
import { type ConfigObject, effectiveConfig } from '@erp/config';
import { commitVersion, loadConfigInput, toSchemaView } from '@erp/config/server';
import { ForbiddenError, getTenantDb, type JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import type { RoleDef } from '@erp/permissions';
import { setUserRoles } from '@erp/permissions/server';
import type { RecordRow, SchemaView } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { InvoicingNotFound } from '../../src/invoicing/errors.ts';
import { calculateOrder, draftFigures } from '../../src/purchasing/orders.ts';
import { unstoredIssues } from '../../src/purchasing/unstored.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { objectOf } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import {
  adminWithout,
  asOwner,
  type DocumentKind,
  type DocumentMaker,
  documentMaker,
  expectConsistentOrders,
  fieldId,
  memberOf,
  type PurchasingWorkspace,
  placeBySystem,
  plantLines,
  purchasingWorkspace,
  storedLines,
  storedOrder,
  templateRole,
  valuesOf,
} from './support.ts';

const SEK = (amount: number) => ({ amount, currency: 'SEK' });
const EUR = (amount: number) => ({ amount, currency: 'EUR' });
const PROCEDURE = 'purchasing.orders.calculate';

/** A role of the tenant that sees no total of an order, for the calls through the API. */
const NO_TOTAL = newId();
const noTotalRole = (() => {
  const { rules } = templateRole('admin');
  const order = objectOf('record_type', 'purchase_order').id;
  const total = objectOf('field', 'net_total', order).id;
  const hides = { ...rules, [order]: { ...rules[order], fields: { [total]: 'hidden' } } };
  const body = { name: { en: 'No total' }, grants: {}, rules: hides };
  return { id: NO_TOTAL, kind: 'role', key: 'x_no_total', rev: 1, body } as unknown as ConfigObject;
})();

let w: PurchasingWorkspace;
let to: DocumentMaker;
const tenants: string[] = [];
beforeAll(async () => {
  w = await purchasingWorkspace([noTotalRole]);
  tenants.push(w.ws.tenantId);
  to = documentMaker(w);
}, 120_000);
afterEach(async () => {
  for (const id of tenants) await expectConsistentOrders(id);
});
afterAll(async () => {
  for (const id of tenants) await purgeTenant(id);
}, 60_000);

const calculated = (id: string, ctx = w.admin) => calculateOrder(ctx, id);
/** What a calculation is refused with: the code, and the reason when there is one. */
const refused = async (id: string, ctx = w.admin): Promise<string> => {
  try {
    await calculateOrder(ctx, id);
  } catch (error) {
    if (error instanceof ForbiddenError) return 'FORBIDDEN';
    if (error instanceof InvoicingNotFound) return `NOT_FOUND ${error.reason ?? ''}`.trim();
    throw error;
  }
  return 'answered';
};
const as = (role: RoleDef) => memberOf(w.ws, role);

describe('the figures of a draft order', () => {
  it('are the net of each line, rounded, and their sum, by position and then id', async () => {
    const { id, lines } = await to.order({}, [
      { position: 2, quantity: 2.5, discount_percent: 12.5 },
      { position: 1, quantity: 0.333333, unit_price: SEK(100) },
      { position: 1, quantity: 3 },
      { position: null },
    ]);
    const [last, first, second, unplaced] = lines as [string, string, string, string];
    expect(await calculated(id)).toEqual({
      lines: [
        { id: first, net: SEK(33), issue: null },
        { id: second, net: SEK(18_000), issue: null },
        { id: last, net: SEK(13_125), issue: null },
        { id: unplaced, net: SEK(60_000), issue: null },
      ],
      netTotal: SEK(91_158),
      issues: [],
    });
  });

  it('are a total of nothing without lines, and none without a currency', async () => {
    const empty = await to.order({}, []);
    expect(await calculated(empty.id)).toEqual({ lines: [], netTotal: SEK(0), issues: [] });
    const { id, lines } = await to.order({ currency: null });
    expect(await calculated(id)).toEqual({
      lines: [{ id: lines[0], net: null, issue: 'currency_mix' }],
      netTotal: null,
      issues: [{ path: `lines.${lines[0]}.unit_price`, code: 'currency_mix' }],
    });
  });

  it('say of each line why it has no net, and sum the others', async () => {
    const most = Number.MAX_SAFE_INTEGER;
    const { id, lines } = await to.order({}, [
      {},
      { unit_price: EUR(100) },
      { quantity: 2, unit_price: SEK(most) },
      {},
      {},
    ]);
    const [sound, euros, large, unpriced, uncounted] = lines as [
      string,
      string,
      string,
      string,
      string,
    ];
    // The store asks for both values; a row that lacks one, as an import by SQL leaves it, is said too.
    await asOwner(
      w.ws.tenantId,
      async (c) => {
        const none = async (set: string, line: string) =>
          c.query(`update tenant.rt_purchase_order_line set ${set} where id = $1::uuid`, [line]);
        await none('unit_price = null, unit_price_currency = null', unpriced);
        await none('quantity = null', uncounted);
      },
      true,
    );
    const got = await calculated(id);
    expect(got.lines.map((line) => [line.id, line.net, line.issue])).toEqual([
      [sound, SEK(60_000), null],
      [euros, null, 'currency_mix'],
      [large, null, 'out_of_range'],
      [unpriced, null, 'required'],
      [uncounted, null, 'quantity_positive'],
    ]);
    expect(got.netTotal).toEqual(SEK(60_000));
    expect(got.issues).toEqual([
      { path: `lines.${euros}.unit_price`, code: 'currency_mix' },
      { path: `lines.${large}.quantity`, code: 'out_of_range' },
      { path: `lines.${unpriced}.unit_price`, code: 'required' },
      { path: `lines.${uncounted}.quantity`, code: 'quantity_positive' },
    ]);
  });

  it('have no total past what a column holds', async () => {
    const line = { quantity: 1, unit_price: SEK(Number.MAX_SAFE_INTEGER) };
    const { id } = await to.order({}, [line, line]);
    const got = await calculated(id);
    expect(got.lines.map((l) => l.issue)).toEqual([null, null]);
    expect(got.netTotal).toBeNull();
    expect(got.issues).toEqual([{ path: 'net_total', code: 'out_of_range' }]);
  });

  it('are given for 1,000 lines, and for none of an order with one more', async () => {
    const { id } = await to.order();
    await plantLines(w, id, 999);
    const full = await calculated(id);
    expect(full.lines).toHaveLength(1000);
    expect(new Set(full.lines.map((line) => line.id)).size).toBe(1000);
    expect(full.lines.every((line) => line.net !== null)).toBe(true);
    expect(full.netTotal).toEqual(SEK(60_000 + 999 * 100));
    await plantLines(w, id, 1);
    expect(await calculated(id)).toEqual({
      lines: [],
      netTotal: null,
      issues: [{ path: 'lines', code: 'too_many_lines' }],
    });
  }, 30_000);
});

describe('a placed order', () => {
  it('answers the figures it was placed with, whatever its lines would come to', async () => {
    const { id, lines } = await to.order({}, [{}, { unit_price: EUR(5) }]);
    await placeBySystem(w, id, { net_total: SEK(4_242) });
    expect(await calculated(id)).toEqual({
      lines: lines.map((line) => ({ id: line, net: null, issue: null })),
      netTotal: SEK(4_242),
      issues: [],
    });
    expect(await refused(id, await as(adminWithout(w.types, { order: ['net_total'] })))).toBe(
      'FORBIDDEN',
    );
  });
});

describe('what a caller may see', () => {
  it('a hidden figure, or a hidden value behind one, forbids the answer, with lines and without', async () => {
    const plain = await to.order({}, [{ discount_percent: 5 }]);
    const empty = await to.order({}, []);
    const needed: Partial<Record<DocumentKind, string>> = {
      order: 'status currency net_total',
      orderLine: 'order position quantity unit_price discount_percent net_amount',
    };
    for (const [kind, keys] of Object.entries(needed)) {
      for (const key of keys.split(' ')) {
        const ctx = await as(adminWithout(w.types, { [kind]: [key] }));
        expect(await refused(plain.id, ctx), `${kind}.${key}`).toBe('FORBIDDEN');
        expect(await refused(empty.id, ctx), `${kind}.${key} empty`).toBe('FORBIDDEN');
      }
    }
    const noLines = await as(adminWithout(w.types, {}, { orderLine: null }));
    expect(await refused(plain.id, noLines)).toBe('FORBIDDEN');
    expect(await refused(plain.id, await as(templateRole('viewer')))).toBe('FORBIDDEN');
    // What the answer is not made of may stay hidden.
    const beside = await as(
      adminWithout(w.types, {
        order: ['supplier', 'note', 'number'],
        orderLine: ['description', 'product', 'received_quantity'],
      }),
    );
    expect(await calculated(plain.id, beside)).toEqual(await calculated(plain.id));
    for (const key of ['purchasing', 'finance'] as const) {
      expect((await calculated(plain.id, await as(templateRole(key)))).netTotal, key).toEqual(
        SEK(57_000),
      );
    }
  });

  it("another member's order, an unknown one and one of an unreadable type are not found", async () => {
    const own = {
      read: {
        allow: true,
        when: {
          v: 1,
          root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
        },
      },
    } as RoleDef['rules'][string];
    const mine = await to.order();
    const theirs = await to.order();
    await asOwner(
      w.ws.tenantId,
      (c) =>
        c.query('update tenant.rt_purchase_order set owner_id = $2::uuid where id = $1::uuid', [
          theirs.id,
          w.ws.members.sales.userId,
        ]),
      true,
    );
    const ctx = await as(adminWithout(w.types, {}, { order: own }));
    expect(await refused(mine.id, ctx)).toBe('answered');
    expect(await refused(theirs.id, ctx)).toBe('NOT_FOUND');
    for (const id of [newId(), 'no id', '']) expect(await refused(id), id).toBe('NOT_FOUND');
    // Not there comes before not allowed: a refusal says nothing of an order one may not read.
    expect(await refused(newId(), await as(templateRole('viewer')))).toBe('NOT_FOUND');
    const none = await as(adminWithout(w.types, {}, { order: null }));
    expect(await refused(mine.id, none)).toBe('NOT_FOUND');
  });

  it('a line a rule hides is not in the answer, nor in its total', async () => {
    const { id, lines } = await to.order({}, [{}, { description: 'Secret' }]);
    const shown = {
      read: {
        allow: true,
        when: {
          v: 1,
          root: {
            op: 'eq',
            left: { field: fieldId(w.types.orderLine, 'description') },
            right: { value: 'Paper' },
          },
        },
      },
    } as RoleDef['rules'][string];
    const got = await calculated(id, await as(adminWithout(w.types, {}, { orderLine: shown })));
    expect(got.lines.map((line) => line.id)).toEqual([lines[0]]);
    expect(got.netTotal).toEqual(SEK(60_000));
  });
});

describe('a formula on a value of the money', () => {
  /** The schema with this formula on one field. */
  const withFormula = (kind: 'order' | 'orderLine', key: string, formula: string): SchemaView => {
    const schema = structuredClone(w.admin.schema);
    const type = schema.types.find((t) => t.id === w.types[kind].id);
    const field = type?.fields.find((f) => f.key === key);
    if (!field) throw new Error(`no field ${key}`);
    field.computed = { formula };
    return schema;
  };
  const NOW = 'YEAR(TODAY()) > 2000';
  const typesOf = (schema: SchemaView) => ({
    ...w.types,
    order: schema.types.find((t) => t.id === w.types.order.id) as typeof w.types.order,
    orderLine: schema.types.find((t) => t.id === w.types.orderLine.id) as typeof w.types.orderLine,
  });

  it.each([
    ['order', 'currency', `IF(${NOW}, "SEK", "EUR")`, 'currency'],
    ['orderLine', 'quantity', `IF(${NOW}, 2, 1)`, 'lines'],
    ['orderLine', 'unit_price', 'product.purchase_price', 'lines'],
    ['orderLine', 'discount_percent', `IF(${NOW}, 50, 0)`, 'lines'],
  ] as const)(
    '%s.%s worked out only when shown: the issue and no figure',
    async (kind, key, formula, path) => {
      const schema = withFormula(kind, key, formula);
      const types = typesOf(schema);
      const issues = [{ path, code: 'value_not_stored' }];
      expect(unstoredIssues(schema, types)).toEqual(issues);
      const { id, lines } = await to.order();
      const [header, line] = await Promise.all([
        w.admin.store.get(types.order.id, id),
        w.admin.store.get(types.orderLine.id, lines[0] as string),
      ]);
      expect(draftFigures(schema, types, header as RecordRow, [line as RecordRow])).toEqual({
        lines: [{ id: lines[0], net: null, issue: 'value_not_stored' }],
        netTotal: null,
        issues,
      });
    },
  );

  it('that the row holds counts as the value it holds, and one on another field is nobody`s matter', () => {
    for (const [kind, key, formula] of [
      ['orderLine', 'discount_percent', 'IF(quantity > 5, 50, 0)'],
      ['orderLine', 'description', 'product.name'],
      ['order', 'note', 'supplier.name'],
    ] as const) {
      const schema = withFormula(kind, key, formula);
      expect(unstoredIssues(schema, typesOf(schema)), key).toEqual([]);
    }
  });

  it('of the published configuration: the answer names it', async () => {
    const type = objectOf('record_type', 'purchase_order_line').id;
    const field = objectOf('field', 'discount_percent', type);
    const computed = {
      ...field,
      base: { layer: w.ws.pin.templateId, rev: field.rev },
      body: { ...(field.body as JsonObject), computed: { formula: `IF(${NOW}, 50, 0)` } },
    } as unknown as ConfigObject;
    const own = await purchasingWorkspace([computed]);
    tenants.push(own.ws.tenantId);
    const { id, lines } = await documentMaker(own).order();
    expect(await calculateOrder(own.admin, id)).toEqual({
      lines: [{ id: lines[0], net: null, issue: 'value_not_stored' }],
      netTotal: null,
      issues: [{ path: 'lines', code: 'value_not_stored' }],
    });
  }, 60_000);
});

// ---------- the procedure ----------

/** `purchasing.orders.calculate` as a member of the workspace. */
const call = async (who: 'admin' | 'sales' | 'viewer' | 'mover', id: unknown) => {
  const member = who === 'mover' ? w.ws.mover : w.ws.members[who];
  return (await testApp().as(member.session, w.ws.host).call(PROCEDURE, { id })) as {
    status: number;
    data: { code?: string; data?: unknown };
  };
};

describe(PROCEDURE, () => {
  it('answers an order made through the API, and writes nothing', async () => {
    const api = testApp().as(w.ws.members.admin.session, w.ws.host);
    const create = async (kind: DocumentKind, values: Parameters<typeof valuesOf>[1]) => {
      const res = await api.call('records.create', {
        typeId: w.types[kind].id,
        values: valuesOf(w.types[kind], values),
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return (res.data as { id: string }).id;
    };
    const id = await create('order', {
      legal_entity: w.entity.id,
      supplier: w.supplier,
      currency: 'SEK',
    });
    const line = await create('orderLine', {
      order: id,
      description: 'Ink',
      quantity: 4,
      unit_price: SEK(2_500),
      product: w.products[1],
    });
    const left = async () => [
      await asOwner(w.ws.tenantId, (c) =>
        c.query(
          `select (select count(*) from tenant.audit_log)::int as audit,
                  (select count(*) from tenant.audit_log_v2)::int as audit2,
                  (select count(*) from tenant.outbox)::int as outbox,
                  (select count(*) from tenant.outbox_v2)::int as outbox2,
                  (select count(*) from tenant.record_versions)::int as versions`,
        ),
      ),
      await storedOrder(w.ws.tenantId, id),
      await storedLines(w.ws.tenantId, id),
    ];
    const before = await left();
    expect(await call('admin', id)).toEqual({
      status: 200,
      data: {
        lines: [{ id: line, net: SEK(10_000), issue: null }],
        netTotal: SEK(10_000),
        issues: [],
      },
    });
    expect(await left()).toEqual(before);
  });

  it('answers the refusals with the contract`s codes', async () => {
    const { id } = await to.order();
    for (const unknown of [newId(), 'no id', '\u0000', 'x'.repeat(100)]) {
      expect((await call('admin', unknown)).status).toBe(404);
    }
    expect((await call('admin', 7)).status).toBe(400);
    expect(await call('viewer', id)).toMatchObject({ status: 403, data: { code: 'FORBIDDEN' } });
    // The role `sales` has no rule on orders.
    expect((await call('sales', id)).status).toBe(404);
    await setUserRoles(w.ws.db, w.admin.actor, w.ws.mover.userId, [NO_TOTAL]);
    expect((await call('mover', id)).status).toBe(403);
  });

  it('is not there without the feature, and says when the types are not', async () => {
    const email = `${unique('plain')}@example.test`;
    const tenant = await seedTenant({
      subdomain: unique('plain'),
      plan: 'standard',
      users: [email],
    });
    tenants.push(tenant.tenantId);
    const role = newId();
    const actor = { userId: null, staffId: null, requestId: 'test.purchasing' };
    const db = getTenantDb(tenant.tenantId);
    await commitVersion(db, actor, {
      source: 'provision',
      expectedVersion: null,
      pins: [],
      doc: {
        schemaVersion: 1,
        objects: [
          {
            id: role,
            kind: 'role',
            key: 'x_all',
            rev: 1,
            body: { name: { en: 'All' }, grants: { customize: true }, rules: {} },
          } as ConfigObject,
        ],
      },
    });
    expect(toSchemaView(effectiveConfig(await loadConfigInput(tenant.tenantId))).types).toEqual([]);
    await setUserRoles(db, actor, tenant.users[email] as string, [role]);
    const session = await signInAs(email, tenant.host);
    const ask = () => testApp().as(session, tenant.host).call(PROCEDURE, { id: newId() });
    // New feature keys start off: nobody turned it on here.
    const off = await ask();
    expect([off.status, (off.data as { data?: unknown }).data]).toEqual([404, undefined]);
    await overrideFeatures(tenant.tenantId, { 'purchasing.orders': true });
    expect(await ask()).toMatchObject({
      status: 404,
      data: { code: 'NOT_FOUND', data: { reason: 'purchasing_not_installed' } },
    });
    // The control: the reason is told of no order that is only not there.
    const unknown = await call('admin', newId());
    expect([unknown.status, unknown.data.data]).toEqual([404, undefined]);
  }, 30_000);
});
