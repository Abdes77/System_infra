// Placing a purchase order (step T17OS08; design part 17, 4.3): what a placed order holds, every
// refusal with nothing left behind, a command sent again, what the caller may learn, and placings
// at the same time as other work. What a hook of the stock is given: `place-stock.test.ts`.
import type { ConfigObject } from '@erp/config';
import { commitChange, type JsonObject, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import type { RoleDef } from '@erp/permissions';
import { ConflictError, type RecordRow, type ValuesPatch } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { lockPeriod } from '../../src/finance/periods.ts';
import { setEntityArchived } from '../../src/money/entities.ts';
import type { PurchasingContext } from '../../src/purchasing/context.ts';
import {
  cancelOrder,
  PLACE_ACTION,
  type PlaceInput,
  placeOrder,
  usePlacingFaultForTests,
} from '../../src/purchasing/orders.ts';
import { PURCHASING_RECALC_JOB, recalcOrders } from '../../src/purchasing/recalc.ts';
import { testApp } from '../../src/testing.ts';
import { errorOf, refusal, untilWaiting, whileHeld } from '../invoicing/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { objectOf } from '../procedures/support.ts';
import {
  adminWithout,
  asOwner,
  type DocumentKind,
  type DocumentMaker,
  documentMaker,
  expectConsistentOrders,
  expectEventPerVersion,
  fieldId,
  memberOf,
  ORDERED,
  orderEvents,
  type PurchasingWorkspace,
  place,
  plantLines,
  purchasingAudit,
  purchasingWorkspace,
  type Stored,
  storedLines,
  storedOrder,
  templateRole,
  traces,
  valuesOf,
} from './support.ts';

const SEK = (amount: number) => ({ amount, currency: 'SEK' });
const EUR = (amount: number) => ({ amount, currency: 'EUR' });
const PROCEDURE = 'purchasing.orders.place';
const STALE = { conflict: 'stale_version' };
const HIDDEN = [{ path: 'id', code: 'hidden_field' }];
const issue = (path: string, code: string) => [{ path, code }];

let w: PurchasingWorkspace;
/** Another tenant, for ids that are somebody else's. */
let other: PurchasingWorkspace;
let to: DocumentMaker;
let tenantId = '';
const tenants: string[] = [];
const workspace = async (extra?: ConfigObject[]) => {
  const made = await purchasingWorkspace(extra);
  tenants.push(made.ws.tenantId);
  return made;
};

beforeAll(async () => {
  w = await workspace();
  other = await workspace();
  tenantId = w.ws.tenantId;
  to = documentMaker(w);
}, 120_000);
afterEach(async () => {
  usePlacingFaultForTests(null);
  for (const id of tenants) await expectConsistentOrders(id);
});
afterAll(async () => {
  for (const id of tenants) await purgeTenant(id);
}, 60_000);

const as = (role: RoleDef) => memberOf(w.ws, role);
const orderOf = (id: string) => storedOrder(tenantId, id);
const linesOf = (id: string) => storedLines(tenantId, id);
const numberOf = async (id: string) => (await orderOf(id)).number;

/** Sets columns of the order or a line past the store, as an import by SQL leaves them. */
const plant = (table: 'order' | 'order_line', id: string, set: string, params: unknown[] = []) =>
  asOwner(
    tenantId,
    (c) =>
      c.query(`update tenant.rt_purchase_${table} set ${set} where id = $1::uuid`, [id, ...params]),
    true,
  );
/** A unit of a workspace; archived on demand. */
async function unitIn(tenant: string, archived = false): Promise<string> {
  const id = newId();
  await asOwner(
    tenant,
    (c) =>
      c.query(
        `insert into tenant.org_units (tenant_id, id, kind, name, archived_at)
         values ($1::uuid, $2::uuid, 'warehouse', '{"en":"Store"}',
                 case when $3::boolean then now() end)`,
        [tenant, id, archived],
      ),
    true,
  );
  return id;
}
const archive = (id: string) => setEntityArchived(w.admin, { id, archived: true });
const lock = (legalEntityId: string, area: string) =>
  lockPeriod(w.admin, { legalEntityId, area, through: '2026-06-30' });
const supplierLike = async (values: ValuesPatch) =>
  (
    await w.admin.store.create(w.types.supplier.id, {
      values: valuesOf(w.types.supplier, { name: 'Another AB', ...values }),
    })
  ).id;

/** Refuses a placing, and proves that nothing of it stayed. */
async function refused(
  id: string,
  over: Partial<PlaceInput> = {},
  ctx: PurchasingContext = w.admin,
): Promise<unknown> {
  const before = await traces(ctx.tenant.id, id);
  const error = await errorOf(() => place(ctx, id, over));
  expect(await traces(ctx.tenant.id, id)).toEqual(before);
  return refusal(error);
}

/** The caller, for whom `change` happens once, after everything outside the change was read. */
function during(change: () => Promise<unknown>, ctx: PurchasingContext = w.admin) {
  let done = false;
  const { store } = ctx;
  const getMany: typeof store.getMany = async (typeId, ids) => {
    const rows = await store.getMany(typeId, ids);
    if (typeId === w.types.product.id && !done) {
      done = true;
      await change();
    }
    return rows;
  };
  return { ...ctx, store: { ...store, getMany } };
}

// ---------- a placed order ----------

describe('a placed order', () => {
  it('has its number, its figures, its states, and its lines what is open and where to', async () => {
    const warehouse = await unitIn(tenantId);
    const entity = await w.addEntity();
    const { id, lines } = await to.order({ deliver_to: warehouse, legal_entity: entity.id }, [
      { quantity: 2.5, discount_percent: 12.5 },
      { product: null, quantity: 3, unit_price: SEK(100) },
    ]);
    const before = Date.now();
    const row = await place(w.admin, id);
    const header = await orderOf(id);
    expect(header).toMatchObject({
      status: 'posted',
      number: 'PO-2026-000001',
      net_total: 13_425,
      net_total_currency: 'SEK',
      receipt_state: 'none',
      invoice_state: 'none',
      closed_at: null,
      posted_by: w.ws.members.admin.userId,
      warehouse_id: warehouse,
      // What a person set stays.
      supplier_id: w.supplier,
      order_date: ORDERED,
    });
    expect(Date.parse(String(header.posted_at))).toBeGreaterThanOrEqual(before - 1_000);
    expect(
      (await linesOf(id)).map((line) => [
        line.id,
        line.net_amount,
        line.warehouse_id,
        Number(line.open_quantity),
        Number(line.received_quantity),
        Number(line.invoiced_quantity),
        Number(line.cancelled_quantity),
      ]),
    ).toEqual([
      [lines[0], 13_125, warehouse, 2.5, 0, 0, 0],
      [lines[1], 300, warehouse, 3, 0, 0, 0],
    ]);
    // The answer is the record as the caller reads it.
    expect(row).toMatchObject({ id, typeId: w.types.order.id, version: header.version });
    expect(row.values[fieldId(w.types.order, 'number')]).toBe('PO-2026-000001');
  });

  it('takes the next number of its company, also after a refused placing between them', async () => {
    const [own, second] = [await w.addEntity(), await w.addEntity()];
    const make = (legal_entity: string, header: ValuesPatch = {}, lines?: ValuesPatch[]) =>
      to.order({ legal_entity, ...header }, lines);
    const [a, bad, b, c] = [
      await make(own.id),
      await make(own.id, {}, []),
      await make(own.id),
      await make(second.id),
    ];
    await place(w.admin, a.id);
    expect(await refused(bad.id)).toEqual(issue('lines', 'no_lines'));
    await place(w.admin, b.id);
    await place(w.admin, c.id);
    expect([await numberOf(a.id), await numberOf(b.id), await numberOf(c.id)]).toEqual([
      'PO-2026-000001',
      'PO-2026-000002',
      'PO-2026-000001',
    ]);
  });

  it('leaves one audit row, one event of its own, and an event for every row it wrote', async () => {
    const { id } = await to.order({}, [{}, {}]);
    await place(w.admin, id);
    const [entry, ...more] = await purchasingAudit(tenantId, id);
    expect(more).toEqual([]);
    const { version, number } = await orderOf(id);
    expect(entry).toMatchObject({
      action: PLACE_ACTION,
      actor: w.ws.members.admin.userId,
      detail: {
        typeId: w.types.order.id,
        version,
        changes: {
          [fieldId(w.types.order, 'number')]: [null, number],
          [fieldId(w.types.order, 'net_total')]: [null, SEK(120_000)],
        },
      },
    });
    expect(await orderEvents(tenantId, id)).toEqual([
      {
        topic: 'purchasing.order.placed',
        payload: { typeId: w.types.order.id, id, legalEntityId: w.entity.id },
      },
    ]);
    await expectEventPerVersion(tenantId, id);
    expect((await linesOf(id)).map((line) => line.version)).toEqual([2, 2]);
  });

  it('is computed from its lines, whatever stood in the draft', async () => {
    const { id, lines } = await to.order();
    await plant('order', id, "net_total = 1, net_total_currency = 'SEK'");
    await plant('order_line', lines[0] as string, "net_amount = 1, net_amount_currency = 'SEK'");
    await place(w.admin, id);
    expect((await orderOf(id)).net_total).toBe(60_000);
    expect((await linesOf(id))[0]?.net_amount).toBe(60_000);
  });

  it('may have 1,000 lines, and not one more', async () => {
    const { id } = await to.order();
    await plantLines(w, id, 1_000);
    expect(await refused(id)).toEqual(issue('lines', 'too_many_lines'));
    const [first] = await linesOf(id);
    await to.remove('orderLine', (first as Stored).id);
    await place(w.admin, id);
    expect((await orderOf(id)).net_total).toBe(1_000 * 100);
    expect((await linesOf(id)).every((line) => Number(line.open_quantity) === 1)).toBe(true);
  }, 60_000);

  it('is placed by the roles that order, and by no other', async () => {
    const { id } = await to.order();
    for (const key of ['finance', 'viewer'] as const) {
      expect(await refused(id, {}, await as(templateRole(key))), key).toBe('FORBIDDEN');
    }
    await place(await as(templateRole('purchasing')), id);
    expect((await orderOf(id)).status).toBe('posted');
  });
});

// ---------- refusals ----------

describe('a refused placing leaves nothing', () => {
  it('for who asks: no such order, another version, another command id', async () => {
    const { id } = await to.order();
    const call = (over: Partial<PlaceInput>, ctx = w.admin) =>
      errorOf(() => placeOrder(ctx, { id, expectedVersion: 1, commandId: newId(), ...over })).then(
        refusal,
      );
    const before = await traces(tenantId, id);
    const foreign = (await documentMaker(other).order()).id;
    for (const unknown of [newId(), foreign, 'no id', '']) {
      expect(await call({ id: unknown }), unknown).toBe('NOT_FOUND');
    }
    const none = await as(adminWithout(w.types, {}, { order: null }));
    expect(await call({}, none)).toBe('NOT_FOUND');
    expect(await call({ expectedVersion: 2 })).toEqual(STALE);
    expect(await call({ commandId: newId().toUpperCase() })).toEqual(
      issue('commandId', 'invalid_format'),
    );
    expect(await traces(tenantId, id)).toEqual(before);
    expect((await storedOrder(other.ws.tenantId, foreign)).status).toBe('draft');
  });

  it('for its supplier: none, unknown, unreadable, or not marked as one', async () => {
    const plain = await supplierLike({});
    expect(await refused((await to.order({ supplier: plain })).id)).toEqual(
      issue('supplier', 'not_supplier'),
    );
    const { id } = await to.order();
    const blind = structuredClone(templateRole('admin'));
    delete blind.rules[w.types.supplier.id];
    expect(await refused(id, {}, await as(blind))).toEqual(issue('supplier', 'unknown_supplier'));
    for (const supplier of [other.supplier, newId(), null]) {
      await plant('order', id, 'supplier_id = $2::uuid', [supplier]);
      expect(await refused(id), String(supplier)).toEqual(issue('supplier', 'unknown_supplier'));
    }
  });

  it('for a company and a warehouse that are foreign, unknown or archived, all at once', async () => {
    const own = await w.addEntity();
    const { id } = await to.order({ legal_entity: own.id });
    const [gone, theirs] = [await unitIn(tenantId, true), await unitIn(other.ws.tenantId)];
    for (const [entity, unit] of [
      [other.entity.id, theirs],
      [newId(), newId()],
    ]) {
      await plant('order', id, 'legal_entity_id = $2::uuid, warehouse_id = $3::uuid', [
        entity,
        unit,
      ]);
      expect(await refused(id)).toEqual([
        { path: 'legal_entity', code: 'unknown_entity' },
        { path: 'deliver_to', code: 'unknown_org_unit' },
      ]);
    }
    await plant('order', id, 'legal_entity_id = null, warehouse_id = null');
    expect(await refused(id)).toEqual(issue('legal_entity', 'unknown_entity'));
    await archive(own.id);
    const plain = await supplierLike({});
    await plant(
      'order',
      id,
      'legal_entity_id = $2::uuid, warehouse_id = $3::uuid, supplier_id = $4::uuid',
      [own.id, gone, plain],
    );
    expect(await refused(id)).toEqual([
      { path: 'legal_entity', code: 'archived_entity' },
      { path: 'supplier', code: 'not_supplier' },
      { path: 'deliver_to', code: 'archived_org_unit' },
    ]);
  });

  it('for what the order lacks, every issue at its place', async () => {
    const empty = await to.order({ order_date: null, currency: null }, []);
    expect(await refused(empty.id)).toEqual([
      { path: 'lines', code: 'no_lines' },
      { path: 'order_date', code: 'order_date_required' },
      { path: 'currency', code: 'currency_required' },
    ]);
    const { id, lines } = await to.order({}, [{}, { unit_price: EUR(6_000) }, {}]);
    const [sound, euros, bare] = lines as [string, string, string];
    await plant('order_line', bare, "description = ' ', quantity = null, product_id = $2::uuid", [
      other.products[0],
    ]);
    expect(await refused(id)).toEqual([
      { path: `lines.${euros}.unit_price`, code: 'currency_mix' },
      { path: `lines.${bare}.description`, code: 'required' },
      { path: `lines.${bare}.quantity`, code: 'quantity_positive' },
      { path: `lines.${bare}.product`, code: 'unknown_product' },
    ]);
    // A product that is there, but not for this caller.
    const blind = structuredClone(templateRole('admin'));
    delete blind.rules[w.types.product.id];
    const one = await to.order();
    expect(await refused(one.id, {}, await as(blind))).toEqual(
      issue(`lines.${one.lines[0]}.product`, 'unknown_product'),
    );
    expect(sound).toEqual(expect.any(String));
  });

  it('for its day, only when every area is closed', async () => {
    const own = await w.addEntity();
    const [a, b] = [
      await to.order({ legal_entity: own.id }),
      await to.order({ legal_entity: own.id }),
    ];
    await lock(own.id, 'purchases');
    await place(w.admin, a.id);
    await lock(own.id, 'all');
    expect(await refused(b.id)).toEqual(issue('order_date', 'period_locked'));
    await to.change('order', b.id, { order_date: '2026-07-01' });
    await place(w.admin, b.id);
    expect(await numberOf(b.id)).toBe('PO-2026-000002');
  });

  it('when it was placed already', async () => {
    const { id } = await to.order();
    await place(w.admin, id);
    expect(await refused(id)).toEqual(issue('id', 'not_draft'));
    // The state is judged before the version.
    expect(await refused(id, { expectedVersion: 1 })).toEqual(issue('id', 'not_draft'));
  });

  it('when it fails after its number was taken: the next placing gets that number', async () => {
    const own = await w.addEntity();
    const [a, b] = [
      await to.order({ legal_entity: own.id }),
      await to.order({ legal_entity: own.id }),
    ];
    usePlacingFaultForTests(() => {
      throw new Error('stopped');
    });
    expect(await refused(a.id)).toEqual(new Error('stopped'));
    usePlacingFaultForTests(null);
    await place(w.admin, b.id);
    await place(w.admin, a.id);
    expect([await numberOf(b.id), await numberOf(a.id)]).toEqual([
      'PO-2026-000001',
      'PO-2026-000002',
    ]);
  });

  it('under a configuration that is not the published one', async () => {
    const { id } = await to.order();
    const schema = structuredClone(w.admin.schema);
    const type = schema.types.find((t) => t.id === w.types.order.id);
    if (!type) throw new Error('no order type');
    type.key = 'x_renamed';
    expect(await refused(id, {}, { ...w.admin, schema })).toEqual(STALE);
  });
});

// ---------- the configuration of a tenant ----------

describe('a field the tenant defined otherwise', () => {
  const changedField = (
    key: string,
    type: string,
    change: (body: JsonObject) => JsonObject,
  ): ConfigObject => {
    const field = objectOf('field', key, objectOf('record_type', type).id);
    return {
      ...field,
      base: { layer: w.ws.pin.templateId, rev: field.rev },
      body: change(field.body as JsonObject),
    } as unknown as ConfigObject;
  };
  const formula = (key: string, type: string, text: string) =>
    changedField(key, type, ({ defaultValue: _none, required: _any, ...body }) => ({
      ...body,
      computed: { formula: text },
    }));
  const placedIn = async (field: ConfigObject) => {
    const own = await workspace([field]);
    const maker = documentMaker(own);
    // Nobody gives a value to a field that is a formula.
    const header = {
      legal_entity: own.entity.id,
      supplier: own.supplier,
      order_date: ORDERED,
      ...(field.key === 'currency' ? {} : { currency: 'SEK' }),
    };
    const id = await maker.make('order', header);
    const line = { description: 'Paper', quantity: 10, unit_price: SEK(6_000) };
    await maker.make('orderLine', { order: id, ...line });
    return { own, id, said: await refused(id, {}, own.admin) };
  };

  it('that no row holds is no value to order by', async () => {
    const text = 'IF(YEAR(TODAY()) > 2000, 50, 0)';
    const { said } = await placedIn(formula('discount_percent', 'purchase_order_line', text));
    expect(said).toEqual(issue('lines', 'value_not_stored'));
  }, 60_000);

  it('and that the figures move makes the order contradict itself', async () => {
    const text = 'IF(AMOUNT(net_amount) > 5, 50, 0)';
    const { said } = await placedIn(formula('discount_percent', 'purchase_order_line', text));
    expect(said).toEqual(issue('lines', 'formula_conflict'));
  }, 60_000);

  it('as the currency that follows the state is refused too', async () => {
    const text = 'IF(LEN(number) > 0, "EUR", "SEK")';
    const { said } = await placedIn(formula('currency', 'purchase_order', text));
    expect(said).toEqual(issue('currency', 'formula_conflict'));
  }, 60_000);

  it('without its numbering is refused in words, also where the number is hidden', async () => {
    const plain = changedField(
      'number',
      'purchase_order',
      ({ autoNumber: _taken, ...body }) => body,
    );
    const { own, id, said } = await placedIn(plain);
    expect(said).toEqual(issue(fieldId(own.types.order, 'number'), 'no_number_at_posting'));
    const blind = await memberOf(own.ws, adminWithout(own.types, { order: ['number'] }));
    expect(await refused(id, {}, blind)).toEqual(issue('', 'no_number_at_posting'));
    // Only a draft gets as far, so it is not said where the state is hidden.
    const noStatus = await memberOf(own.ws, adminWithout(own.types, { order: ['status'] }));
    expect(await refused(id, {}, noStatus)).toEqual(HIDDEN);
  }, 60_000);
});

// ---------- a command sent again ----------

describe('a command sent again', () => {
  it('answers the first placing, and is no command for another order', async () => {
    const { id } = await to.order();
    const input = { id, expectedVersion: (await orderOf(id)).version, commandId: newId() };
    const first = await placeOrder(w.admin, input);
    const after = await traces(tenantId, id);
    expect(await placeOrder(w.admin, input)).toEqual(first);
    expect(await traces(tenantId, id)).toEqual(after);
    const next = await to.order();
    expect(await refused(next.id, { commandId: input.commandId })).toEqual(
      issue('commandId', 'key_reused'),
    );
  });

  it('twice at once places once', async () => {
    const own = await w.addEntity();
    const { id } = await to.order({ legal_entity: own.id });
    const input = { id, expectedVersion: (await orderOf(id)).version, commandId: newId() };
    const [a, b] = await Promise.all([placeOrder(w.admin, input), placeOrder(w.admin, input)]);
    expect(a).toEqual(b);
    expect(await numberOf(id)).toBe('PO-2026-000001');
    expect(await purchasingAudit(tenantId, id)).toHaveLength(1);
    expect(await orderEvents(tenantId, id)).toHaveLength(1);
  });

  it('is answered although the placing would be refused by now', async () => {
    const own = await w.addEntity();
    const supplier = await supplierLike({ is_supplier: true });
    const warehouse = await unitIn(tenantId);
    const { id, lines } = await to.order({
      legal_entity: own.id,
      supplier,
      deliver_to: warehouse,
    });
    const input = { id, expectedVersion: (await orderOf(id)).version, commandId: newId() };
    const first = await placeOrder(w.admin, input);
    await w.admin.store.update(w.types.supplier.id, supplier, {
      expectedVersion: 1,
      values: valuesOf(w.types.supplier, { is_supplier: false }),
    });
    await archive(own.id);
    await asOwner(
      tenantId,
      (c) =>
        c.query('update tenant.org_units set archived_at = now() where id = $1::uuid', [warehouse]),
      true,
    );
    await lockPeriod(w.admin, { legalEntityId: own.id, area: 'all', through: '2026-06-30' });
    expect(await placeOrder(w.admin, input)).toEqual(first);
    // The control: the same order anew is refused for all of it.
    const twin = await to.order({ supplier });
    await plant('order', twin.id, 'legal_entity_id = $2::uuid, warehouse_id = $3::uuid', [
      own.id,
      warehouse,
    ]);
    expect(await refused(twin.id)).toHaveLength(3);
    expect(lines).toHaveLength(1);
  });

  it('is asked for the right anew, and after a refusal it places once the reason is gone', async () => {
    const { id } = await to.order({ currency: null });
    const commandId = newId();
    expect(await refused(id, { commandId })).toEqual(issue('currency', 'currency_required'));
    await to.change('order', id, { currency: 'SEK' });
    const { version } = await orderOf(id);
    await place(w.admin, id, { commandId, expectedVersion: version });
    const viewer = await as(templateRole('viewer'));
    expect(await refused(id, { commandId, expectedVersion: version }, viewer)).toBe('FORBIDDEN');
  });
});

// ---------- what is hidden from the caller ----------

describe('what is hidden from the caller', () => {
  it('stops no sound order, and stays out of the answer', async () => {
    const { id } = await to.order({}, [{ discount_percent: 5 }]);
    const blind = await as(
      adminWithout(w.types, {
        order: ['net_total'],
        orderLine: ['unit_price', 'discount_percent', 'net_amount'],
      }),
    );
    const row: RecordRow = await place(blind, id);
    expect(row.values).not.toHaveProperty(fieldId(w.types.order, 'net_total'));
    expect((await orderOf(id)).net_total).toBe(57_000);
    expect(row.values[fieldId(w.types.order, 'number')]).toBe(await numberOf(id));
  });

  it('hides the cause of a refusal: one answer for every cause', async () => {
    const empty = await to.order({}, []);
    const mixed = await to.order({}, [{ unit_price: EUR(1) }]);
    const plain = await to.order({ supplier: await supplierLike({}) });
    const behind: Partial<Record<DocumentKind, string>> = {
      order: 'status legal_entity supplier order_date deliver_to currency',
      orderLine: 'order product description quantity unit_price discount_percent',
    };
    for (const [kind, keys] of Object.entries(behind)) {
      for (const key of keys.split(' ')) {
        const ctx = await as(adminWithout(w.types, { [kind]: [key] }));
        for (const { id } of [empty, mixed, plain]) {
          expect(await refused(id, {}, ctx), `${kind}.${key}`).toEqual(HIDDEN);
        }
      }
    }
    const noLines = await as(adminWithout(w.types, {}, { orderLine: null }));
    expect(await refused(mixed.id, {}, noLines)).toEqual(HIDDEN);
    // What no refusal rests on may stay hidden.
    const beside = await as(
      adminWithout(w.types, { order: ['note', 'net_total', 'number'], orderLine: ['net_amount'] }),
    );
    expect(await refused(empty.id, {}, beside)).toEqual(issue('lines', 'no_lines'));
    // A total past what a column holds is said to who may see the total.
    const large = { quantity: 1, unit_price: SEK(Number.MAX_SAFE_INTEGER) };
    const { id } = await to.order({}, [large, large]);
    expect(await refused(id, {}, beside)).toEqual(HIDDEN);
    expect(await refused(id)).toEqual(issue('net_total', 'out_of_range'));
  }, 60_000);

  it('says that it is no draft to all who see the state', async () => {
    const { id } = await to.order();
    await place(w.admin, id);
    const noSupplier = await as(adminWithout(w.types, { order: ['supplier'] }));
    expect(await refused(id, {}, noSupplier)).toEqual(issue('id', 'not_draft'));
    const noStatus = await as(adminWithout(w.types, { order: ['status'] }));
    expect(await refused(id, {}, noStatus)).toEqual(HIDDEN);
  });

  it('a line a rule keeps from the caller is placed with the rest, and its fault is not told', async () => {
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
    const ctx = await as(adminWithout(w.types, {}, { orderLine: shown }));
    const secret = { description: 'Secret', unit_price: EUR(5) };
    const faulty = await to.order({}, [{}, secret]);
    expect(await refused(faulty.id, {}, ctx)).toEqual(HIDDEN);
    const sound = await to.order({}, [{}, { description: 'Secret' }]);
    await place(ctx, sound.id);
    expect((await orderOf(sound.id)).net_total).toBe(120_000);
  });
});

// ---------- the total the caller was shown ----------

describe('the total the caller was shown', () => {
  it('stops a placing when somebody else changed a line, before any job has run', async () => {
    const buyer = documentMaker(w, await as(templateRole('purchasing')));
    const { id, lines } = await to.order();
    const { version: expectedVersion } = await orderOf(id);
    await buyer.change('orderLine', lines[0] as string, { quantity: 1_000 });
    // Nothing of it shows on the header.
    expect((await orderOf(id)).version).toBe(expectedVersion);
    expect(await refused(id, { expectedVersion, expectedTotal: SEK(60_000) })).toEqual(STALE);
    // Loaded again, with what it comes to now.
    await place(w.admin, id, { expectedVersion, expectedTotal: SEK(6_000_000) });
    expect((await orderOf(id)).net_total).toBe(6_000_000);
  });

  it('is held to the amount and to the currency', async () => {
    const { id } = await to.order();
    for (const expectedTotal of [EUR(60_000), SEK(59_999), SEK(-60_000), SEK(60_000.5), SEK(0)]) {
      expect(await refused(id, { expectedTotal })).toEqual(STALE);
    }
    // What stands against the order is still said.
    const bare = await to.order({ currency: null });
    expect(await refused(bare.id, { expectedTotal: SEK(1) })).toEqual(
      issue('currency', 'currency_required'),
    );
    await place(w.admin, id, { expectedTotal: SEK(60_000) });
  });

  it('is no way to ask for a hidden total', async () => {
    const { id } = await to.order();
    const blind = await as(adminWithout(w.types, { order: ['net_total'] }));
    // Said of what they sent, also when more is hidden from them.
    const blinder = await as(
      adminWithout(w.types, { order: ['net_total'], orderLine: ['unit_price'] }),
    );
    for (const ctx of [blind, blinder]) {
      for (const amount of [60_000, 59_999]) {
        expect(await refused(id, { expectedTotal: SEK(amount) }, ctx)).toEqual(
          issue('expectedTotal', 'hidden_field'),
        );
      }
    }
    await place(blind, id);
  });

  it('nor for a hidden state: a draft, a placed and a cancelled order answer alike', async () => {
    const draft = await to.order();
    const open = await to.order();
    const gone = await to.order();
    for (const { id } of [open, gone]) await place(w.admin, id);
    await cancelOrder(w.admin, { id: gone.id, commandId: newId() });
    const noTotal = await as(adminWithout(w.types, { order: ['net_total'] }));
    const neither = await as(adminWithout(w.types, { order: ['net_total', 'status'] }));
    for (const { id } of [draft, open, gone]) {
      for (const amount of [60_000, 59_999]) {
        const seen = { expectedTotal: SEK(amount) };
        expect(await refused(id, seen, neither)).toEqual(HIDDEN);
        expect(await refused(id, seen, noTotal)).toEqual(
          id === draft.id ? issue('expectedTotal', 'hidden_field') : issue('id', 'not_draft'),
        );
      }
    }
  }, 30_000);

  it('changes nothing for a command sent again', async () => {
    const { id } = await to.order();
    const { version: expectedVersion } = await orderOf(id);
    const input = { id, commandId: newId(), expectedVersion, expectedTotal: SEK(60_000) };
    const first = await placeOrder(w.admin, input);
    const before = await traces(tenantId, id);
    expect(await placeOrder(w.admin, { ...input, expectedTotal: SEK(1) })).toEqual(first);
    // Not even for who may not see the total.
    const blind = await as(adminWithout(w.types, { order: ['net_total'] }));
    expect((await placeOrder(blind, input)).version).toBe(first.version);
    expect(await traces(tenantId, id)).toEqual(before);
  });

  it('does not tell of a change that comes to the same total', async () => {
    const { id, lines } = await to.order();
    const { version: expectedVersion } = await orderOf(id);
    await to.change('orderLine', lines[0] as string, { product: w.products[1] });
    await place(w.admin, id, { expectedVersion, expectedTotal: SEK(60_000) });
    expect((await linesOf(id))[0]).toMatchObject({ product_id: w.products[1], net_amount: 60_000 });
  });
});

// ---------- at the same time ----------

describe('what changes between the reading and the lock', () => {
  it('the products or the supplier: the caller looks again', async () => {
    for (const change of [
      (of: { id: string; lines: string[] }) =>
        to.change('orderLine', of.lines[0] as string, { product: w.products[1] }),
      (of: { id: string }) =>
        to.make('orderLine', {
          order: of.id,
          description: 'Ink',
          quantity: 1,
          unit_price: SEK(1),
          product: w.products[1],
        }),
      (of: { id: string }) => plant('order', of.id, 'supplier_id = $2::uuid', [newId()]),
      (of: { id: string }) => to.change('order', of.id, { note: 'x' }),
    ]) {
      const of = await to.order();
      const error = await errorOf(() =>
        place(
          during(() => change(of)),
          of.id,
        ),
      );
      expect(refusal(error)).toEqual(STALE);
      expect(await orderOf(of.id)).toMatchObject({ status: 'draft', number: null });
      expect(await purchasingAudit(tenantId, of.id)).toEqual([]);
    }
  });

  it('a line of the same product: it is placed as it stands under the lock', async () => {
    const { id, lines } = await to.order();
    await place(
      during(() => to.change('orderLine', lines[0] as string, { quantity: 3 })),
      id,
    );
    expect((await orderOf(id)).net_total).toBe(18_000);
    expect(Number((await linesOf(id))[0]?.open_quantity)).toBe(3);
  });

  it('a line of the same product, when the caller names the total: they look again', async () => {
    const { id, lines } = await to.order();
    const error = await errorOf(() =>
      place(
        during(() => to.change('orderLine', lines[0] as string, { quantity: 3 })),
        id,
        { expectedTotal: SEK(60_000) },
      ),
    );
    expect(refusal(error)).toEqual(STALE);
    expect(await orderOf(id)).toMatchObject({ status: 'draft', number: null });
    expect(await purchasingAudit(tenantId, id)).toEqual([]);
  });

  it('the company: archived meanwhile, it is refused', async () => {
    const own = await w.addEntity();
    const { id } = await to.order({ legal_entity: own.id });
    const error = await errorOf(() =>
      place(
        during(() => archive(own.id)),
        id,
      ),
    );
    expect(refusal(error)).toEqual(issue('legal_entity', 'archived_entity'));
    expect((await orderOf(id)).status).toBe('draft');
  });

  it('the right: it is asked of the locked order again', async () => {
    const role = adminWithout(w.types, {});
    const rule = role.rules[w.types.order.id];
    if (!rule) throw new Error('no rule');
    const root = {
      op: 'eq',
      left: { field: fieldId(w.types.order, 'supplier_reference') },
      right: { value: 'mine' },
    };
    rule.actions = { post: { allow: true, when: { v: 1, root } } } as typeof rule.actions;
    const ctx = await as(role);
    const [theirs, mine] = [
      await to.order({ supplier_reference: 'theirs' }),
      await to.order({ supplier_reference: 'mine' }),
    ];
    expect(await refused(theirs.id, {}, ctx)).toBe('FORBIDDEN');
    const taken = () => plant('order', mine.id, "supplier_reference = 'theirs'");
    expect(refusal(await errorOf(() => place(during(taken, ctx), mine.id)))).toBe('FORBIDDEN');
    expect((await orderOf(mine.id)).status).toBe('draft');
    await plant('order', mine.id, "supplier_reference = 'mine'");
    await place(ctx, mine.id);
  });

  it('the order: taken from the caller, it is not there for them', async () => {
    const role = adminWithout(w.types, {});
    const rule = role.rules[w.types.order.id];
    if (!rule) throw new Error('no rule');
    const root = {
      op: 'eq',
      left: { field: fieldId(w.types.order, 'supplier_reference') },
      right: { value: 'mine' },
    };
    rule.read = { allow: true, when: { v: 1, root } } as typeof rule.read;
    const ctx = await as(role);
    const { id } = await to.order({ supplier_reference: 'mine' });
    const taken = () => plant('order', id, "supplier_reference = 'theirs'");
    // As the same order asked for again.
    expect(refusal(await errorOf(() => place(during(taken, ctx), id)))).toBe('NOT_FOUND');
    expect(await refused(id, {}, ctx)).toBe('NOT_FOUND');
    expect((await orderOf(id)).status).toBe('draft');
    await plant('order', id, "supplier_reference = 'mine'");
    await place(ctx, id);
  });
});

describe('beside a change of its company, in both orders', () => {
  /** Lets a placing reach the write of its header, starts `change` there until it waits. */
  async function placeFirst(own: string, change: () => Promise<unknown>) {
    const { id } = await to.order({ legal_entity: own });
    let second: Promise<unknown> = Promise.resolve();
    usePlacingFaultForTests(async (tx: TenantWriteTx) => {
      const [row] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      second = errorOf(change);
      await untilWaiting(Number(row?.pid));
    });
    await place(w.admin, id);
    expect((await orderOf(id)).status).toBe('posted');
    return second;
  }
  /** Holds `text` on the company while a placing waits for it, then commits it. */
  async function otherFirst(own: string, text: string) {
    const { id } = await to.order({ legal_entity: own });
    let placing: Promise<unknown> = Promise.resolve();
    await whileHeld(
      tenantId,
      text,
      [own],
      async ({ waiter }) => {
        placing = errorOf(() => place(w.admin, id));
        await waiter();
      },
      true,
    );
    const error = await placing;
    expect((await orderOf(id)).status).toBe('draft');
    return refusal(error);
  }

  it('archiving it', async () => {
    const [a, b] = [await w.addEntity(), await w.addEntity()];
    expect(await placeFirst(a.id, () => archive(a.id))).toBe('no error was thrown');
    const text = `update tenant.legal_entities set archived_at = now(), version = version + 1
                   where id = $1::uuid returning id`;
    expect(await otherFirst(b.id, text)).toEqual(issue('legal_entity', 'archived_entity'));
  });

  it('closing its period', async () => {
    const [a, b] = [await w.addEntity(), await w.addEntity()];
    expect(await placeFirst(a.id, () => lock(a.id, 'all'))).toBe('no error was thrown');
    // As `lockPeriod` does it: the row of the company first, then the lock.
    const text = `with e as (select tenant_id, id from tenant.legal_entities where id = $1::uuid for update)
      insert into tenant.period_locks (tenant_id, legal_entity_id, area, locked_through)
      select tenant_id, id, 'all', '2026-06-30' from e returning legal_entity_id`;
    expect(await otherFirst(b.id, text)).toEqual(issue('order_date', 'period_locked'));
  });
});

describe('placings at the same time', () => {
  it('of one order by two commands: one wins', async () => {
    const { id } = await to.order();
    const { version } = await orderOf(id);
    const buyer = await as(templateRole('purchasing'));
    const both = await Promise.all(
      [w.admin, buyer].map((ctx) => errorOf(() => place(ctx, id, { expectedVersion: version }))),
    );
    const lost = both.filter((error) => error !== 'no error was thrown');
    expect(lost.map(refusal)).toEqual([issue('id', 'not_draft')]);
    expect(await purchasingAudit(tenantId, id)).toHaveLength(1);
  });

  it('of ten orders of one company: ten numbers without a gap', async () => {
    const own = await w.addEntity();
    const ids: string[] = [];
    for (let i = 0; i < 10; i += 1) ids.push((await to.order({ legal_entity: own.id })).id);
    await Promise.all(ids.map((id) => place(w.admin, id)));
    const numbers = await Promise.all(ids.map(numberOf));
    expect(numbers.sort()).toEqual(
      Array.from({ length: 10 }, (_, i) => `PO-2026-${String(i + 1).padStart(6, '0')}`),
    );
  }, 30_000);

  it('beside a member saving a line, 20 rounds: it is in the order or refused, never a deadlock', async () => {
    for (let round = 0; round < 20; round += 1) {
      const { id, lines } = await to.order({}, [{}, {}]);
      const save = (line: string) => errorOf(() => to.change('orderLine', line, { quantity: 2 }));
      const [placing, ...saves] = await Promise.all([
        errorOf(() => place(w.admin, id)),
        ...[...lines].reverse().map(save),
      ]);
      expect(placing).toBe('no error was thrown');
      let saved = 0;
      for (const error of saves) {
        if (error === 'no error was thrown') saved += 1;
        // The placing gave the line another version after the member had read it.
        else if (!(error instanceof ConflictError)) {
          expect(refusal(error)).toEqual([expect.objectContaining({ code: 'document_posted' })]);
        }
      }
      const stored = await linesOf(id);
      expect(stored.filter((line) => Number(line.quantity) === 2)).toHaveLength(saved);
      const nets = stored.map((line) => Number(line.quantity) * 6_000);
      expect(stored.map((line) => line.net_amount)).toEqual(nets);
      expect(stored.map((line) => Number(line.open_quantity))).toEqual(
        stored.map((line) => Number(line.quantity)),
      );
      expect((await orderOf(id)).net_total).toBe(nets.reduce((sum, net) => sum + net, 0));
      await expectEventPerVersion(tenantId, id);
    }
  }, 60_000);

  it('beside the job that stores the figures, 20 rounds: placed or asked to look again', async () => {
    const run = (id: string): JobContext => {
      const topic = `job.${PURCHASING_RECALC_JOB}`;
      const event = {
        id: newId(),
        topic,
        payload: { typeId: w.types.order.id, id },
        createdAt: new Date(),
      };
      return {
        job: PURCHASING_RECALC_JOB,
        tenantId,
        attempt: 1,
        lastAttempt: false,
        signal: new AbortController().signal,
        db: w.ws.db,
        actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
        event,
        idempotencyKey: `${PURCHASING_RECALC_JOB}:${event.id}`,
        commit: (change) => commitChange(w.ws.db, change),
      };
    };
    for (let round = 0; round < 20; round += 1) {
      const { id } = await to.order({}, [{}, { quantity: 2 }]);
      const { version: expectedVersion } = await orderOf(id);
      const sent = { expectedVersion, expectedTotal: SEK(72_000) };
      const [placing] = await Promise.all([
        errorOf(() => place(w.admin, id, sent)),
        recalcOrders(run(id)),
      ]);
      // The total the job stored is a new version of the header.
      if (placing !== 'no error was thrown') {
        expect(refusal(placing)).toEqual(STALE);
        await place(w.admin, id, { expectedTotal: SEK(72_000) });
      }
      expect(await orderOf(id)).toMatchObject({ status: 'posted', net_total: 72_000 });
      expect((await linesOf(id)).map((line) => line.net_amount)).toEqual([60_000, 12_000]);
      expect(await purchasingAudit(tenantId, id)).toHaveLength(1);
      await expectEventPerVersion(tenantId, id);
    }
  }, 60_000);
});

// ---------- the procedure ----------

describe(PROCEDURE, () => {
  const call = async (who: 'admin' | 'sales' | 'viewer', sent: Record<string, unknown>) =>
    (await testApp().as(w.ws.members[who].session, w.ws.host).call(PROCEDURE, sent)) as {
      status: number;
      data: { code?: string; data?: unknown };
    };
  const input = async (id: string) => ({
    id,
    expectedVersion: (await orderOf(id)).version,
    commandId: newId(),
  });

  it('answers the record, and the refusals with the contract`s codes', async () => {
    const { id } = await to.order();
    const first = await input(id);
    expect(await call('viewer', first)).toMatchObject({ status: 403, data: { code: 'FORBIDDEN' } });
    // The role `sales` has no rule on orders.
    expect((await call('sales', first)).status).toBe(404);
    expect((await call('admin', { ...first, id: newId() })).status).toBe(404);
    expect((await call('admin', { ...first, status: 'posted' })).status).toBe(400);
    expect(await call('admin', { ...first, expectedVersion: 99 })).toMatchObject({
      status: 409,
      data: { code: 'CONFLICT', data: { reason: 'stale_version' } },
    });
    // The version is right, the total is another one.
    expect(await call('admin', { ...first, expectedTotal: SEK(1) })).toMatchObject({
      status: 409,
      data: { code: 'CONFLICT', data: { reason: 'stale_version' } },
    });
    expect((await call('admin', { ...first, expectedTotal: 60_000 })).status).toBe(400);
    expect((await orderOf(id)).status).toBe('draft');
    const placed = await call('admin', first);
    expect(placed).toMatchObject({ status: 200, data: { id, typeId: w.types.order.id } });
    expect((await call('admin', first)).data).toEqual(placed.data);
    expect(await call('admin', await input(id))).toMatchObject({
      status: 422,
      data: { code: 'VALIDATION', data: { issues: issue('id', 'not_draft') } },
    });
  });

  it('is not there without the feature', async () => {
    const { id } = await to.order();
    await overrideFeatures(tenantId, { 'purchasing.orders': false });
    try {
      expect((await call('admin', await input(id))).status).toBe(404);
      expect((await orderOf(id)).status).toBe('draft');
    } finally {
      await overrideFeatures(tenantId, { 'purchasing.orders': true });
    }
  });
});
