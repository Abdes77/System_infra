// @vitest-environment node
// The stand-in of `@erp/units/testing`: one case for each way it behaves.
import { describe, expect, it } from 'vitest';
import type { Money, UnitsHandles } from '../../src/index.ts';
import { createPretendedUnits } from '../../src/testing/index.ts';
import { ANNA, BEN, codeOf, D, E1, eur, PROFILE, setUp, source } from './stand-in-kit.ts';

const nothingOfOurs = {
  acquired_on: null,
  disposed_on: null,
  days_held: null,
  cost_total: null,
};

describe('options', () => {
  it('unitType is the option, a type with the key unit, or null', () => {
    expect(createPretendedUnits().unitType({})).toEqual({ key: 'unit' });
    expect(createPretendedUnits<UnitsHandles>({ type: { key: 'x' } }).unitType({})).toEqual({
      key: 'x',
    });
    expect(createPretendedUnits({ type: null }).unitType({})).toBeNull();
  });

  it('has three neutral classes by default, or the ones given', async () => {
    const units = createPretendedUnits();
    expect((await units.unitClass({}, 'general'))?.measure).toBe('hours');
    expect((await units.unitClass({}, 'unmeasured'))?.measure).toBeNull();
    expect((await units.unitClass({}, 'checked'))?.required).toEqual(['model']);
    expect(await units.unitClass({}, 'none')).toBeNull();
    const general = await units.unitClass({}, 'general');
    const own = createPretendedUnits({
      classes: [{ ...(general as NonNullable<typeof general>), key: 'mine', retired: true }],
    });
    expect((await own.unitClass({}, 'mine'))?.retired).toBe(true);
    expect(await own.unitClass({}, 'general')).toBeNull();
  });

  it('counts ids in the form of a UUID, or asks newId; now and dayOf say what day it is', async () => {
    const t = setUp();
    const first = await t.take('u1');
    expect(first.holdingId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4000-8000-[0-9a-f]{12}$/);
    const plain = createPretendedUnits();
    await plain.receiveUnit({}, t.incoming('u1'));
    expect(plain.fields('u1')?.state_since).toBe('2026-01-15T12:00:00.000Z');

    let count = 0;
    const own = setUp({
      newId: () => `id-${++count}`,
      now: () => new Date('2026-05-31T23:00:00.000Z'),
      dayOf: (at, entity) => (entity === E1 ? '2026-06-01' : at.toISOString().slice(0, 10)),
    });
    const got = await own.units.receiveUnit(own.c, { ...own.incoming('u1'), onDate: undefined });
    expect(got.holdingId).toBe('id-1');
    expect(own.units.fields('u1')?.received_on).toBe('2026-06-01');
  });

  it('currencyOf says the currency of the totals, convert the rate of a day', async () => {
    const asked: unknown[] = [];
    const t = setUp({
      currencyOf: () => 'SEK',
      convert: (amount, to, day) => {
        asked.push([amount.currency, to, day]);
        return { amount: amount.amount * 10, currency: to };
      },
    });
    await t.take('u1');
    await t.cost('u1', eur(5), { date: D(3) });
    expect(t.units.fields('u1')?.cost_total).toEqual({ amount: 50, currency: 'SEK' });
    expect(asked).toEqual([['EUR', 'SEK', D(3)]]);
  });

  it('without a rate an entry stands and the unit says cost_incomplete', async () => {
    const t = setUp();
    await t.take('u1');
    await t.cost('u1', { amount: 5, currency: 'SEK' });
    expect(t.units.fields('u1')).toMatchObject({ cost_total: eur(0), cost_incomplete: true });
    expect((await t.units.unitCostEntries(t.ctx, ['u1']))[0]?.base).toBeNull();
  });
});

describe('refusals and keys', () => {
  it('a refused call changes nothing and raises no event', async () => {
    const t = setUp();
    await t.take('u1', { identifiers: [{ kind: 'serial', value: 'A1' }] });
    const before = t.units.snapshot();
    // Refused after the unit was made: its usage is no reading.
    const refused = t.take('u2', {
      profile: { ...PROFILE, usage: { value: 'x', at: '2026-01-01T00:00:00.000Z' } },
      identifiers: [{ kind: 'serial', value: 'B1' }],
    });
    expect(await codeOf(refused)).toBe('reading_invalid');
    expect(t.units.snapshot()).toEqual(before);
    expect(t.units.fields('u2')).toBeNull();
  });

  it('the key comes first, before anything is judged, and counts per function', async () => {
    const t = setUp();
    const i = t.incoming('u1', { key: 'k' });
    const first = await t.units.receiveUnit(t.c, i);
    const again = await t.units.receiveUnit(t.c, { ...i, onDate: 'no day' });
    expect(again).toEqual({ ...first, repeated: true });
    const ordered = await t.units.orderUnit(t.c, { ...t.incoming('u2'), key: 'k' });
    expect(ordered.repeated).toBe(false);
  });

  it('repeats an arrival, a `to: null` and a close, which open no row of their own', async () => {
    const t = setUp();
    await t.order('u1');
    const arrival = t.incoming('u1', { key: 'arrive', onDate: D(2) });
    const first = await t.units.receiveUnit(t.c, arrival);
    expect(await t.units.receiveUnit(t.c, arrival)).toEqual({ ...first, repeated: true });

    const close = {
      unitId: 'u1',
      onDate: D(3),
      reason: 'sold' as const,
      price: eur(100),
      source,
      key: 'close',
    };
    expect(await t.units.closeSalePeriod(t.c, close)).toEqual({ closed: true });
    expect(await t.units.closeSalePeriod(t.c, close)).toEqual({ closed: true });
    expect(await t.units.unitSales(t.ctx, ['u1'])).toHaveLength(1);

    const gone = { unitId: 'u1', to: null, onDate: D(4), source, key: 'gone' };
    expect(await t.units.changeUnitHolder(t.c, gone)).toEqual({ holdingId: null, repeated: false });
    expect(await t.units.changeUnitHolder(t.c, gone)).toEqual({ holdingId: null, repeated: true });
  });

  it('setSalePrice says changed: false again, whatever `was` says; a reading answers as first', async () => {
    const t = setUp();
    await t.take('u1');
    const periodId = await t.sell('u1', eur(100));
    const lower = { periodId, was: eur(100), price: eur(90), source, key: 'p' };
    expect(await t.units.setSalePrice(t.c, lower)).toEqual({ changed: true });
    expect(await t.units.setSalePrice(t.c, lower)).toEqual({ changed: false });

    const at = new Date('2026-01-10T00:00:00.000Z');
    const reading = { unitId: 'u1', value: '10', at, source, key: 'r' };
    const first = await t.units.addUnitReading(t.c, reading);
    expect(await t.units.addUnitReading(t.c, { ...reading, value: '1' })).toEqual(first);
    expect(await t.units.unitReadings(t.ctx, 'u1', {})).toHaveLength(1);
  });

  it('judges a day a caller gives before the rules see it', async () => {
    const t = setUp();
    await t.take('u1');
    const bad = '2026-02-30';
    for (const call of [
      t.take('u2', { onDate: bad }),
      t.order('u2', { onDate: bad }),
      t.order('u2', { expectedOn: bad }),
      t.to('u1', null, bad),
      t.cost('u1', eur(1), { date: bad }),
      t.purchase('u1', eur(1), { date: bad }),
      t.units.openSalePeriod(t.c, { unitId: 'u1', onDate: bad, source, key: t.key() }),
      t.close('u1', bad, eur(1)),
      t.units.unitReadings(t.ctx, 'u1', { from: new Date('x') }),
    ]) {
      expect(await codeOf(call)).toBe('day_invalid');
    }
  });

  it('lists take at most 200 ids, and the locks do nothing', async () => {
    const t = setUp();
    const many = Array.from({ length: 201 }, (_, i) => `u${i}`);
    for (const call of [
      t.units.unitHoldings(t.ctx, many),
      t.units.unitCostEntries(t.ctx, many),
      t.units.unitSales(t.ctx, many),
      t.units.unitHolders(t.ctx, many, new Date()),
      t.units.bringInUnits(t.ctx, {
        commandId: 'c',
        units: many.map((_, row) => t.bring(row)),
      }),
    ]) {
      expect(await codeOf(call)).toBe('too_many');
    }
    expect(await t.units.unitHoldings(t.ctx, many.slice(1))).toEqual([]);
    await t.units.lockIdentifiers(t.c, ['a']);
    await t.units.lockUnits(t.c, ['nobody']);
    expect(t.units.events()).toEqual([]);
  });

  it('refuses a unit nobody knows', async () => {
    const t = setUp();
    for (const call of [
      t.to('nobody', null, D(1)),
      t.move('nobody', 'ready'),
      t.cost('nobody', eur(1)),
      t.units.placeUnitHold(t.c, { unitId: 'nobody', reasonKey: 'other' }),
    ]) {
      expect(await codeOf(call)).toBe('not_found');
    }
  });

  it('a second owner, a second reader and a scheme out of the list throw at once', () => {
    const { units } = setUp();
    const owner = { module: 'm', isOn: () => true };
    units.registerPurchaseOwner(owner);
    units.registerSaleOwner(owner);
    expect(() => units.registerPurchaseOwner(owner)).toThrow();
    expect(() => units.registerSaleOwner(owner)).toThrow();
    units.registerSaleNet('ordinary', async () => null);
    expect(() => units.registerSaleNet('ordinary', async () => null)).toThrow();
    expect(() => units.registerSaleNet('vat' as 'ordinary', async () => null)).toThrow(RangeError);
  });

  it('refuses by no rule of a person: a sale owner stops no module, a hold needs no holding', async () => {
    const t = setUp();
    t.units.registerSaleOwner({ module: 'sales', isOn: () => true });
    await t.take('u1');
    expect(await t.move('u1', 'reserved')).toMatchObject({ moved: true });
    await t.to('u1', ANNA, D(2));
    // A cost on a holding that is over needs no name and meets no closed period.
    expect(await t.cost('u1', eur(1), { date: D(5) })).toMatchObject({ repeated: false });
  });
});

describe('coming in', () => {
  it('a new unit is taken in: fields, a holding, one event', async () => {
    const t = setUp();
    const got = await t.take('u1', {
      profile: {
        classKey: 'general',
        maker: 'Maker',
        model: 'M1',
        modelYear: 2020,
        firstUseOn: '2020-05-01',
        usage: { value: '12', at: '2026-01-01T00:00:00.000Z' },
        fields: { f1: 'text' },
      },
      branchId: 'b1',
      identifiers: [{ kind: 'serial', value: 'A 1', main: true }],
    });
    expect(got).toMatchObject({ unitId: 'u1', how: 'intake', repeated: false });
    expect(t.units.fields('u1')).toMatchObject({
      title: 'Maker M1 2020',
      class: 'general',
      identifier: 'A 1',
      branch: 'b1',
      legal_entity: E1,
      f1: 'text',
      usage_amount: '12',
      usage_measure: 'hours',
      expected_on: null,
      pictures: null,
      ...t.view('u1'),
    });
    expect(t.view('u1')).toEqual({
      state: 'received',
      holding: 'own',
      received_on: D(1),
      in_stock_since: D(1),
      acquired_on: D(1),
      disposed_on: null,
      days_held: null,
      cost_total: eur(0),
    });
    expect(t.names('unit.received')).toEqual([
      { unitId: 'u1', classKey: 'general', orgUnitId: 'b1', how: 'intake' },
    ]);
    expect(t.units.fields('nobody')).toBeNull();
  });

  it('a known unit keeps its class and fields; new identifiers and a reading are added', async () => {
    const t = setUp();
    await t.take('u1', { holder: { kind: 'customer', party: ANNA } });
    await t.units.receiveUnit(t.c, {
      ...t.incoming('u1', { onDate: D(2) }),
      profile: {
        classKey: 'unmeasured',
        title: 'Other',
        usage: { value: '7', at: '2026-01-02T00:00:00.000Z' },
      },
      identifiers: [{ kind: 'serial', value: 'Z9' }],
    });
    expect(t.units.fields('u1')).toMatchObject({
      class: 'general',
      title: 'Unit u1',
      identifier: 'Z9',
      usage_amount: '7',
    });
    expect(await t.units.findUnits(t.ctx, { identifier: 'z9' })).toHaveLength(1);
  });

  it('a customer’s unit we buy while it is here keeps its day; its age starts when we bought', async () => {
    const t = setUp();
    await t.take('u1', { holder: { kind: 'customer', party: ANNA } });
    expect(t.view('u1')).toEqual({
      state: 'received',
      holding: 'customer',
      received_on: D(1),
      in_stock_since: null,
      ...nothingOfOurs,
    });
    const got = await t.take('u1', { onDate: D(5) });
    expect(got.how).toBe('intake');
    expect(t.view('u1')).toEqual({
      state: 'received',
      holding: 'own',
      received_on: D(1),
      in_stock_since: D(5),
      acquired_on: D(5),
      disposed_on: null,
      days_held: null,
      cost_total: eur(0),
    });
    expect(t.names('unit.received')).toHaveLength(2);
  });

  it('refuses what is ours and here, the same holder again, and another holder of an order', async () => {
    const t = setUp();
    await t.take('u1');
    await t.take('u2', { holder: { kind: 'stored', party: ANNA } });
    await t.order('u3');
    expect(await codeOf(t.take('u1', { onDate: D(2) }))).toBe('already_ours');
    expect(await codeOf(t.take('u2', { holder: { kind: 'stored', party: ANNA } }))).toBe('is_here');
    expect(await codeOf(t.take('u3', { holder: { kind: 'customer', party: ANNA } }))).toBe(
      'other_holder',
    );
    expect(await codeOf(t.take('u3', { onDate: '2025-01-01' }))).toBe('day_before_last');
  });

  it('an identifier is taken while it is in use, with the unit that has it', async () => {
    const t = setUp();
    await t.take('u1', { identifiers: [{ kind: 'serial', value: 'AB-1' }] });
    const call = t.take('u2', { identifiers: [{ kind: 'serial', value: 'ab1' }] });
    await expect(call).rejects.toMatchObject({ code: 'identifier_taken', unitId: 'u1' });
    const other = await t.take('u2', { identifiers: [{ kind: 'other', value: 'ab1' }] });
    expect(other.how).toBe('intake');
    const long = t.take('u3', { identifiers: [{ kind: 'serial', value: 'a'.repeat(65) }] });
    expect(await codeOf(long)).toBe('identifier_too_long');
  });

  it('keeps every identifier of one call; a new one takes the place of the main one it releases', async () => {
    const t = setUp();
    const two = [
      { kind: 'serial', value: 'A1' },
      { kind: 'serial', value: 'A2' },
    ];
    await t.order('u1', { identifiers: two });
    const released = async (identifier: string) =>
      (await t.units.findUnits(t.ctx, { identifier })).map((u) => u.released);
    expect([await released('A1'), await released('A2')]).toEqual([[false], [false]]);
    expect(t.units.fields('u1')?.identifier).toBe('A1');
    await t.take('u1', {
      identifiers: [
        { kind: 'serial', value: 'A2' },
        { kind: 'serial', value: 'A3' },
      ],
    });
    expect([await released('A1'), await released('A2'), await released('A3')]).toEqual([
      [true],
      [false],
      [false],
    ]);
    expect(t.units.fields('u1')?.identifier).toBe('A3');
  });

  it('an ordered unit arrives: state, holding, costs and sale stay', async () => {
    const t = setUp();
    const ordered = await t.order('u1', { expectedOn: D(9) });
    await t.cost('u1', eur(5));
    await t.move('u1', 'for_sale');
    const got = await t.take('u1', { onDate: D(3) });
    expect(got).toMatchObject({ how: 'arrival', holdingId: ordered.holdingId });
    expect(t.view('u1')).toEqual({
      state: 'for_sale',
      holding: 'own',
      received_on: D(3),
      in_stock_since: D(3),
      acquired_on: D(1),
      disposed_on: null,
      days_held: null,
      cost_total: eur(5),
    });
    expect((await t.units.unitHoldings(t.ctx, ['u1']))[0]?.receivedOn).toBe(D(3));
    expect((await t.units.unitSales(t.ctx, ['u1']))[0]?.to).toBeNull();
  });

  it('a unit that was delivered comes back with a new day', async () => {
    const t = setUp();
    await t.take('u1');
    await t.sell('u1', eur(100));
    await t.move('u1', 'delivered');
    await t.to('u1', ANNA, D(4));
    const got = await t.take('u1', { onDate: D(9) });
    expect(got.how).toBe('return');
    expect(t.view('u1')).toEqual({
      state: 'received',
      holding: 'own',
      received_on: D(9),
      in_stock_since: D(9),
      acquired_on: D(9),
      disposed_on: null,
      days_held: null,
      cost_total: eur(0),
    });
    expect(await t.units.unitHoldings(t.ctx, ['u1'])).toHaveLength(3);
  });

  it('a unit delivered before its holder changed keeps its open holding on return', async () => {
    const t = setUp();
    const first = await t.take('u1');
    await t.sell('u1', eur(100));
    await t.move('u1', 'delivered');
    expect(t.view('u1')).toEqual({
      state: 'delivered',
      holding: 'own',
      received_on: null,
      in_stock_since: null,
      acquired_on: D(1),
      disposed_on: null,
      days_held: null,
      cost_total: eur(0),
    });
    const got = await t.take('u1', { onDate: D(9) });
    expect(got).toMatchObject({ how: 'return', holdingId: first.holdingId });
    expect(t.view('u1')).toEqual({
      state: 'received',
      holding: 'own',
      received_on: D(9),
      in_stock_since: D(9),
      acquired_on: D(1),
      disposed_on: null,
      days_held: null,
      cost_total: eur(0),
    });
  });

  it('an open sale period goes on with a change of hands, or is withdrawn', async () => {
    const t = setUp();
    await t.take('u1', { holder: { kind: 'consigned', party: ANNA } });
    t.units.setAskedPrice('u1', eur(100));
    await t.move('u1', 'for_sale');
    await t.take('u1', { onDate: D(3) });
    expect((await t.units.unitSales(t.ctx, ['u1'])).map((p) => p.endReason)).toEqual([
      'other',
      null,
    ]);
    await t.to('u1', BEN, D(4));
    expect((await t.units.unitSales(t.ctx, ['u1'])).map((p) => p.endReason)).toEqual([
      'other',
      'withdrawn',
    ]);
  });
});

describe('a sale undone', () => {
  async function sold() {
    const t = setUp();
    await t.take('u1');
    await t.cost('u1', eur(5));
    const periodId = await t.sell('u1', eur(100), D(3));
    return { t, periodId };
  }

  it('before it left: the holding goes on, the day stays, and there is no second event', async () => {
    const { t, periodId } = await sold();
    await t.to('u1', ANNA, D(4));
    const got = await t.take('u1', { undoesSale: periodId, onDate: D(5) });
    expect(got.how).toBe('return');
    expect(t.view('u1')).toEqual({
      state: 'received',
      holding: 'own',
      received_on: D(1),
      in_stock_since: D(1),
      acquired_on: D(1),
      disposed_on: null,
      days_held: null,
      cost_total: eur(5),
    });
    expect(t.units.fields('u1')).toMatchObject({ sale_price: null, sold_on: null });
    expect((await t.units.unitSales(t.ctx, ['u1']))[0]?.undone).toBe(true);
    expect(t.names('unit.received')).toHaveLength(1);
  });

  it('after it left: it comes in again', async () => {
    const { t, periodId } = await sold();
    await t.move('u1', 'delivered');
    await t.to('u1', ANNA, D(4));
    await t.take('u1', { undoesSale: periodId, onDate: D(8) });
    expect(t.view('u1')).toEqual({
      state: 'received',
      holding: 'own',
      received_on: D(8),
      in_stock_since: D(8),
      acquired_on: D(1),
      disposed_on: null,
      days_held: null,
      cost_total: eur(5),
    });
    expect(t.names('unit.received')).toHaveLength(2);
  });

  it('asks undoSale first, and its refusal wins; then arrivalOf with the holder of the sold holding', async () => {
    const { t, periodId } = await sold();
    expect(await codeOf(t.take('u1', { undoesSale: 'nothing' }))).toBe('sale_not_last');
    expect(await codeOf(t.take('u9', { undoesSale: periodId }))).toBe('sale_not_last');
    expect(await codeOf(t.take('u1', { undoesSale: periodId }))).toBe('already_ours');
    await t.to('u1', ANNA, D(4));
    const other = t.take('u1', {
      undoesSale: periodId,
      holder: { kind: 'stored', party: ANNA },
      onDate: D(5),
    });
    expect(await codeOf(other)).toBe('other_holder');
  });

  it('an open sale period of the unit is withdrawn', async () => {
    const { t, periodId } = await sold();
    await t.move('u1', 'delivered');
    await t.units.openSalePeriod(t.c, { unitId: 'u1', onDate: D(4), source, key: 'o' });
    await t.take('u1', { undoesSale: periodId, onDate: D(8) });
    const periods = await t.units.unitSales(t.ctx, ['u1']);
    expect(periods.map((p) => [p.endReason, p.undone])).toEqual([
      ['sold', true],
      ['withdrawn', false],
    ]);
  });
});

describe('ordering', () => {
  it('opens a holding of ours, state expected, no event of coming in', async () => {
    const t = setUp();
    await t.order('u1', { expectedOn: D(9) });
    expect(t.view('u1')).toEqual({
      state: 'expected',
      holding: 'own',
      received_on: null,
      in_stock_since: null,
      acquired_on: D(1),
      disposed_on: null,
      days_held: null,
      cost_total: eur(0),
    });
    expect(t.units.fields('u1')?.expected_on).toBe(D(9));
    expect(t.names('unit.received')).toEqual([]);
  });

  it('refuses ours already, and one that stands here for another', async () => {
    const t = setUp();
    await t.take('u1');
    await t.take('u2', { holder: { kind: 'customer', party: ANNA } });
    expect(await codeOf(t.order('u1'))).toBe('already_ours');
    expect(await codeOf(t.order('u2'))).toBe('is_here');
  });

  it('ends a customer’s holding that day', async () => {
    const t = setUp();
    await t.take('u1');
    await t.sell('u1', eur(100));
    await t.move('u1', 'delivered');
    await t.to('u1', ANNA, D(3));
    await t.order('u1', { onDate: D(6) });
    const rows = await t.units.unitHoldings(t.ctx, ['u1']);
    expect(rows.map((h) => [h.kind, h.from, h.to])).toEqual([
      ['own', D(1), D(3)],
      ['customer', D(3), D(6)],
      ['own', D(6), null],
    ]);
    expect(t.view('u1')).toEqual({
      state: 'expected',
      holding: 'own',
      received_on: null,
      in_stock_since: null,
      acquired_on: D(6),
      disposed_on: null,
      days_held: null,
      cost_total: eur(0),
    });
  });

  it('closes a holding of ours that is still open first, also for the same holder', async () => {
    const t = setUp();
    const first = await t.take('u1');
    await t.sell('u1', eur(100));
    await t.move('u1', 'delivered');
    const again = await t.order('u1', { onDate: D(6) });
    expect(again.holdingId).not.toBe(first.holdingId);
    expect((await t.units.unitHoldings(t.ctx, ['u1'])).map((h) => h.to)).toEqual([D(6), null]);
  });
});

describe('a change of holder', () => {
  it('writes nothing for the holder it has', async () => {
    const t = setUp();
    const got = await t.take('u1');
    const events = t.units.events();
    const same = await t.to('u1', 'own', D(5));
    expect(same).toEqual({ holdingId: got.holdingId, repeated: true });
    expect(t.units.events()).toEqual(events);
    expect(await codeOf(t.to('u1', 'own', '2025-01-01'))).toBe('day_before_last');
  });

  it('to a customer: our days are counted, the unit’s own are emptied', async () => {
    const t = setUp();
    await t.take('u1');
    await t.cost('u1', eur(5));
    await t.to('u1', ANNA, D(11));
    expect(t.view('u1')).toEqual({
      state: 'received',
      holding: 'customer',
      received_on: D(1),
      in_stock_since: null,
      acquired_on: D(1),
      disposed_on: D(11),
      days_held: 10,
      cost_total: eur(5),
    });
    expect(t.units.fields('u1')).toMatchObject({ holder_person: ANNA.id, holder_company: null });
    await t.to('u1', { kind: 'customer', party: { typeId: 'company_type', id: 'c1' } }, D(12));
    expect(t.units.fields('u1')).toMatchObject({ holder_person: null, holder_company: 'c1' });
  });

  it('to nobody: archived, received_on empty; sold stays sold', async () => {
    const t = setUp();
    await t.take('u1');
    await t.to('u1', null, D(3));
    expect(t.view('u1')).toEqual({
      state: 'archived',
      holding: 'none',
      received_on: null,
      in_stock_since: null,
      acquired_on: D(1),
      disposed_on: D(3),
      days_held: 2,
      cost_total: eur(0),
    });
    await t.take('u2');
    await t.sell('u2', eur(1));
    await t.to('u2', null, D(3));
    expect(t.view('u2')).toEqual({
      state: 'sold',
      holding: 'none',
      received_on: null,
      in_stock_since: null,
      acquired_on: D(1),
      disposed_on: D(3),
      days_held: 2,
      cost_total: eur(0),
    });
  });

  it('the period follows from one holding of ours to another, with the present price', async () => {
    const t = setUp();
    await t.take('u1');
    t.units.setAskedPrice('u1', eur(100));
    await t.move('u1', 'for_sale');
    t.units.setAskedPrice('u1', eur(90));
    await t.to('u1', 'own', D(4), 'e2');
    const periods = await t.units.unitSales(t.ctx, ['u1']);
    expect(periods.map((p) => [p.from, p.to, p.endReason, p.firstPrice, p.lastPrice])).toEqual([
      [D(15), D(15), 'other', eur(100), eur(90)],
      [D(4), null, null, eur(90), eur(90)],
    ]);
    await t.to('u1', ANNA, D(20));
    expect((await t.units.unitSales(t.ctx, ['u1'])).at(-1)?.endReason).toBe('withdrawn');
    expect(t.units.fields('u1')?.for_sale_since).toBeNull();
  });

  it('after an undone sale it gives a new holding and leaves the sale undone', async () => {
    const t = setUp();
    await t.take('u1');
    const periodId = await t.sell('u1', eur(100), D(3));
    await t.to('u1', ANNA, D(4));
    await t.take('u1', { undoesSale: periodId, onDate: D(5) });
    await t.to('u1', ANNA, D(6));
    const rows = await t.units.unitHoldings(t.ctx, ['u1']);
    expect(rows.map((h) => [h.kind, h.undone])).toEqual([
      ['own', false],
      ['customer', true],
      ['customer', false],
    ]);
    expect((await t.units.unitSales(t.ctx, ['u1']))[0]?.undone).toBe(true);
  });

  it('calls off an order that never came: a customer who held it holds it again', async () => {
    const t = setUp();
    await t.take('u1');
    await t.sell('u1', eur(100));
    await t.move('u1', 'delivered');
    await t.to('u1', ANNA, D(3));
    await t.order('u1', { onDate: D(6) });
    await t.to('u1', null, D(8));
    expect(t.view('u1')).toEqual({
      state: 'archived',
      holding: 'customer',
      received_on: null,
      in_stock_since: null,
      acquired_on: D(1),
      disposed_on: D(3),
      days_held: 2,
      cost_total: eur(0),
    });
  });

  it('an order called off is undone while no cost stands on it; one taken back does not stand', async () => {
    for (const stands of [true, false]) {
      const t = setUp();
      await t.take('u1', { holder: { kind: 'customer', party: ANNA } });
      await t.move('u1', 'archived');
      await t.order('u1', { onDate: D(6) });
      const { id } = await t.cost('u1', eur(5), { date: D(6), expected: true });
      if (!stands) await t.units.reverseUnitCost(t.c, { costId: id, key: 'back' });
      await t.to('u1', null, D(8));
      const rows = await t.units.unitHoldings(t.ctx, ['u1']);
      expect(rows.map((h) => [h.kind, h.from, h.to, h.undone])).toEqual(
        stands
          ? [
              ['customer', D(1), D(6), false],
              ['own', D(6), D(8), false],
              ['customer', D(8), null, false],
            ]
          : [
              ['customer', D(1), null, false],
              ['own', D(6), null, true],
            ],
      );
    }
  });

  it('a unit sold before it came and passed to nobody keeps the sold state and ends our holding', async () => {
    const t = setUp();
    await t.order('u1');
    await t.sell('u1', eur(100));
    await t.to('u1', null, D(3));
    expect(t.view('u1')).toEqual({
      state: 'sold',
      holding: 'none',
      received_on: null,
      in_stock_since: null,
      acquired_on: D(1),
      disposed_on: D(3),
      days_held: 0,
      cost_total: eur(0),
    });
    expect((await t.units.unitHoldings(t.ctx, ['u1']))[0]?.undone).toBe(false);
  });
});

describe('moves', () => {
  it('asks canMove as a module, and answers its refusals with the state before', async () => {
    const t = setUp();
    await t.take('u1', { profile: { classKey: 'checked' } });
    expect(await t.move('u1', 'ready')).toEqual({
      moved: false,
      reason: 'fields_missing',
      from: 'received',
      missing: ['model'],
    });
    expect(await t.move('u1', 'received')).toEqual({
      moved: false,
      reason: 'same',
      from: 'received',
    });
    expect(await t.move('u1', 'delivered')).toMatchObject({ reason: 'not_allowed' });
    const only = await t.units.moveUnitState(t.c, {
      unitId: 'u1',
      to: 'sold',
      onlyFrom: ['ready'],
      source,
    });
    expect(only).toEqual({ moved: false, reason: 'other_state', from: 'received' });
    await t.take('u2');
    await t.move('u2', 'reserved');
    expect(await t.move('u2', 'ready')).toMatchObject({ reason: 'stays' });
  });

  it('keeps unitForSale, the period and the events in step', async () => {
    const t = setUp();
    await t.take('u1');
    expect(await t.units.unitForSale(t.ctx, 'u1')).toMatchObject({ reason: 'state' });
    await t.move('u1', 'for_sale');
    expect(await t.units.unitForSale(t.ctx, 'u1')).toEqual({
      forSale: true,
      arrived: true,
      reason: null,
    });
    expect(t.units.fields('u1')?.for_sale_since).toBe(D(15));
    await t.move('u1', 'ready');
    expect(t.names('unit.state.changed')[0]).toEqual({
      unitId: 'u1',
      from: 'received',
      to: 'for_sale',
    });
    expect(await t.units.unitForSale(t.ctx, 'nobody')).toMatchObject({ reason: 'not_found' });
  });

  it('to sold ends the period as sold with no price; back marks it undone', async () => {
    const t = setUp();
    await t.take('u1');
    await t.move('u1', 'for_sale');
    await t.move('u1', 'sold');
    const [period] = await t.units.unitSales(t.ctx, ['u1']);
    expect(period).toMatchObject({ endReason: 'sold', soldOn: D(15), salePrice: null });
    expect(await t.move('u1', 'back')).toMatchObject({ moved: true, from: 'sold' });
    expect(t.view('u1').state).toBe('for_sale');
    expect((await t.units.unitSales(t.ctx, ['u1'])).map((p) => p.undone)).toEqual([true, false]);
    expect(t.units.fields('u1')?.sold_on).toBeNull();
  });

  it('back under an open hold never lands in for_sale', async () => {
    const t = setUp();
    await t.take('u1');
    await t.move('u1', 'for_sale');
    await t.move('u1', 'sold');
    await t.units.placeUnitHold(t.c, { unitId: 'u1', reasonKey: 'other' });
    await t.move('u1', 'back');
    expect(t.view('u1').state).toBe('received');
    expect(await t.move('u1', 'for_sale')).toMatchObject({ reason: 'on_hold' });
  });

  it('back from sold is not_ours once the holder has changed', async () => {
    const t = setUp();
    await t.take('u1');
    await t.move('u1', 'sold');
    await t.to('u1', ANNA, D(20));
    expect(await t.move('u1', 'back')).toEqual({ moved: false, reason: 'not_ours', from: 'sold' });
  });

  it('a move to received is a coming in only from expected, delivered or archived', async () => {
    const t = setUp();
    await t.order('u1');
    await t.move('u1', 'received');
    expect(t.view('u1')).toMatchObject({ received_on: D(15), in_stock_since: D(15) });
    expect(t.names('unit.received')).toMatchObject([{ how: 'arrival' }]);
    await t.move('u1', 'in_preparation');
    await t.move('u1', 'received');
    expect(t.names('unit.received')).toHaveLength(1);
    await t.move('u1', 'sold');
    await t.move('u1', 'delivered');
    expect(t.view('u1')).toMatchObject({ received_on: null, in_stock_since: null });
    await t.move('u1', 'received');
    expect(t.names('unit.received').at(-1)).toMatchObject({ how: 'return' });
    expect((await t.units.unitHoldings(t.ctx, ['u1']))[0]?.receivedOn).toBe(D(15));
  });

  it('a move to received brings a delivered or an archived unit back with the day of today', async () => {
    const t = setUp();
    await t.take('u1');
    await t.sell('u1', eur(100));
    await t.move('u1', 'delivered');
    await t.move('u1', 'received');
    expect(t.view('u1')).toEqual({
      state: 'received',
      holding: 'own',
      received_on: D(15),
      in_stock_since: D(15),
      acquired_on: D(1),
      disposed_on: null,
      days_held: null,
      cost_total: eur(0),
    });
    await t.take('u2', { holder: { kind: 'customer', party: ANNA } });
    await t.move('u2', 'archived');
    await t.move('u2', 'received');
    expect(t.view('u2')).toEqual({
      state: 'received',
      holding: 'customer',
      received_on: D(15),
      in_stock_since: null,
      ...nothingOfOurs,
    });
    expect(t.names('unit.received').map((e) => e.how)).toEqual([
      'intake',
      'return',
      'intake',
      'return',
    ]);
  });

  it.each(['own', 'consigned'] as const)(
    'archiving a unit that is %s ends the holding',
    async (kind) => {
      const t = setUp();
      await t.take('u1', { holder: kind === 'own' ? 'own' : { kind, party: ANNA } });
      await t.move('u1', 'archived');
      expect(t.view('u1')).toEqual({
        state: 'archived',
        holding: 'none',
        received_on: null,
        in_stock_since: null,
        acquired_on: D(1),
        disposed_on: D(15),
        days_held: 14,
        cost_total: eur(0),
      });
      expect(await t.move('u1', 'received')).toMatchObject({ reason: 'not_ours' });
    },
  );

  it('archiving a customer’s unit keeps the holding and empties received_on', async () => {
    const t = setUp();
    await t.take('u1', { holder: { kind: 'customer', party: ANNA } });
    await t.move('u1', 'archived');
    expect(t.view('u1')).toEqual({
      state: 'archived',
      holding: 'customer',
      received_on: null,
      in_stock_since: null,
      acquired_on: null,
      disposed_on: null,
      days_held: null,
      cost_total: null,
    });
  });

  it('archiving an order that never came calls it off', async () => {
    const t = setUp();
    await t.order('u1');
    await t.move('u1', 'archived');
    expect(t.view('u1')).toEqual({
      state: 'archived',
      holding: 'none',
      received_on: null,
      in_stock_since: null,
      acquired_on: D(1),
      disposed_on: D(15),
      days_held: 0,
      cost_total: eur(0),
    });
    expect((await t.units.unitHoldings(t.ctx, ['u1']))[0]?.to).toBe(D(15));
    await t.take('u2');
    await t.sell('u2', eur(1));
    await t.move('u2', 'delivered');
    await t.move('u2', 'archived');
    expect(t.view('u2')).toEqual({
      state: 'archived',
      holding: 'none',
      received_on: null,
      in_stock_since: null,
      acquired_on: D(1),
      disposed_on: D(15),
      days_held: 14,
      cost_total: eur(0),
    });
  });

  it('a branch moves once', async () => {
    const t = setUp();
    await t.take('u1');
    const i = { unitId: 'u1', orgUnitId: 'b2', at: new Date(), source };
    expect(await t.units.moveUnitToBranch(t.c, i)).toEqual({ moved: true });
    expect(await t.units.moveUnitToBranch(t.c, i)).toEqual({ moved: false });
    expect(t.names('unit.branch.changed')).toEqual([{ unitId: 'u1', from: null, to: 'b2' }]);
  });
});

describe('sold, and the order of the two calls', () => {
  const price = eur(500);
  async function outcome(t: ReturnType<typeof setUp>) {
    return (await t.units.unitSales(t.ctx, ['u1'])).map((p) => [
      p.from,
      p.to,
      p.endReason,
      p.undone,
      p.salePrice,
    ]);
  }

  it('both orders end alike, with a period or without one', async () => {
    for (const forSale of [true, false]) {
      const seen: unknown[] = [];
      for (const closeFirst of [true, false]) {
        const t = setUp();
        await t.take('u1');
        if (forSale) await t.move('u1', 'for_sale');
        if (closeFirst) await t.close('u1', D(15), price);
        await t.move('u1', 'sold');
        if (!closeFirst) await t.close('u1', D(15), price);
        seen.push(await outcome(t));
        expect(t.units.fields('u1')).toMatchObject({
          sale_price: price,
          sold_on: D(15),
          sold_internally: false,
        });
      }
      expect(seen[0]).toEqual(seen[1]);
      expect(seen[0]).toHaveLength(1);
    }
  });

  it('a second price is closed: false; another reason with none open too', async () => {
    const t = setUp();
    await t.take('u1');
    expect(await t.close('u1', D(5), price)).toEqual({ closed: true });
    expect(await t.close('u1', D(5), eur(1))).toEqual({ closed: false });
    await t.move('u1', 'sold');
    expect(await t.close('u1', D(5), eur(1))).toEqual({ closed: false });
    const withdrawn = {
      unitId: 'u1',
      onDate: D(5),
      reason: 'withdrawn' as const,
      source,
      key: 'w',
    };
    expect(await t.units.closeSalePeriod(t.c, withdrawn)).toEqual({ closed: false });
    expect(await codeOf(t.close('u1', D(5), eur(0)))).toBe('amount_invalid');
  });

  it('writes over the day of the move; from goes back to it when it is later', async () => {
    const t = setUp();
    await t.take('u1');
    await t.move('u1', 'sold');
    await t.close('u1', D(5), price);
    expect(await outcome(t)).toEqual([[D(5), D(5), 'sold', false, price]]);
    await t.move('u1', 'delivered');
    expect(await t.close('u1', D(5), eur(1))).toEqual({ closed: false });
  });

  it('an internal sale is written also after the unit went to the sister entity', async () => {
    const t = setUp();
    await t.take('u1');
    await t.move('u1', 'sold');
    await t.to('u1', 'own', D(20), 'e2');
    const i = { unitId: 'u1', onDate: D(20), reason: 'sold' as const, price, internal: true };
    await t.units.closeSalePeriod(t.c, { ...i, source, key: 'i' });
    const periods = await t.units.unitSales(t.ctx, ['u1']);
    expect(periods).toHaveLength(1);
    expect(periods[0]).toMatchObject({ internal: true, salePrice: price, soldOn: D(20) });
    expect(t.units.fields('u1')?.sold_internally).toBe(true);
  });

  it('an internal sale is written also when the unit was delivered before it went to the sister', async () => {
    const t = setUp();
    const { holdingId } = await t.take('u1');
    await t.move('u1', 'sold');
    await t.move('u1', 'delivered');
    await t.to('u1', 'own', D(20), 'e2');
    const i = { unitId: 'u1', onDate: D(20), reason: 'sold' as const, price, internal: true };
    expect(await t.units.closeSalePeriod(t.c, { ...i, source, key: 'i' })).toEqual({
      closed: true,
    });
    const periods = await t.units.unitSales(t.ctx, ['u1']);
    expect(periods).toHaveLength(1);
    expect(periods[0]).toMatchObject({ holdingId, internal: true, salePrice: price });
  });

  it('an internal sale is never written into an earlier sale to a customer', async () => {
    const t = setUp();
    await t.take('u1');
    await t.move('u1', 'sold');
    await t.move('u1', 'delivered');
    await t.to('u1', ANNA, D(20));
    const { holdingId } = await t.take('u1', { onDate: D(22) });
    const i = { unitId: 'u1', onDate: D(23), reason: 'sold' as const, price, internal: true };
    await t.units.closeSalePeriod(t.c, { ...i, source, key: 'i' });
    const periods = await t.units.unitSales(t.ctx, ['u1']);
    expect(periods.map((p) => [p.internal, p.salePrice])).toEqual([
      [false, null],
      [true, price],
    ]);
    expect(periods[1]?.holdingId).toBe(holdingId);
  });

  it('a sale is waiting only while its period is the last one of the holding', async () => {
    const t = setUp();
    await t.take('u1');
    await t.close('u1', D(5), price);
    await t.units.openSalePeriod(t.c, { unitId: 'u1', onDate: D(6), source, key: 'o' });
    const withdrawn = { unitId: 'u1', onDate: D(7), reason: 'withdrawn' as const, source };
    await t.units.closeSalePeriod(t.c, { ...withdrawn, key: 'w' });
    await t.move('u1', 'ready');
    expect((await t.units.unitSales(t.ctx, ['u1'])).map((p) => p.undone)).toEqual([false, false]);
    await t.move('u1', 'sold');
    expect(await t.units.unitSales(t.ctx, ['u1'])).toHaveLength(3);
  });

  it('a sale that did not happen is undone by any other allowed move, not by a refused one', async () => {
    const t = setUp();
    await t.take('u1');
    await t.close('u1', D(5), price);
    expect(await t.move('u1', 'delivered')).toMatchObject({ moved: false });
    expect((await t.units.unitSales(t.ctx, ['u1']))[0]?.undone).toBe(false);
    await t.move('u1', 'in_preparation');
    expect((await t.units.unitSales(t.ctx, ['u1']))[0]?.undone).toBe(true);
    expect(t.units.fields('u1')).toMatchObject({ sale_price: null, sold_on: null });
  });

  it('a finished sale of a unit that was delivered and came back is none: it is left alone', async () => {
    const t = setUp();
    await t.take('u1');
    await t.sell('u1', price);
    await t.move('u1', 'delivered');
    await t.move('u1', 'received');
    await t.move('u1', 'ready');
    expect((await t.units.unitSales(t.ctx, ['u1']))[0]?.undone).toBe(false);
    await t.move('u1', 'sold');
    expect(await t.units.unitSales(t.ctx, ['u1'])).toHaveLength(2);
  });

  it('openSalePeriod answers the open one; it needs a holding of ours', async () => {
    const t = setUp();
    await t.take('u1');
    await t.take('u2', { holder: { kind: 'customer', party: ANNA } });
    const open = (unitId: string, onDate = D(5)) =>
      t.units.openSalePeriod(t.c, { unitId, onDate, source, key: t.key() });
    const first = await open('u1');
    expect(await open('u1')).toEqual({ id: first.id, repeated: true });
    expect(await codeOf(open('u2'))).toBe('holding_unknown');
    await t.take('u3', { onDate: D(8) });
    expect(await codeOf(open('u3', D(2)))).toBe('day_before_last');
    expect(await t.close('u2', D(5), price)).toEqual({ closed: false });
  });

  it('setSalePrice refuses in its own words', async () => {
    const t = setUp();
    await t.take('u1');
    await t.move('u1', 'for_sale');
    const set = (periodId: string, was: Money, to: Money) =>
      codeOf(t.units.setSalePrice(t.c, { periodId, was, price: to, source, key: t.key() }));
    const [open] = await t.units.unitSales(t.ctx, ['u1']);
    expect(await set(open?.id as string, price, eur(1))).toBe('not_sold');
    expect(await set('nothing', price, eur(1))).toBe('not_found');
    await t.close('u1', D(15), price);
    const id = open?.id as string;
    expect(await set(id, price, eur(0))).toBe('amount_invalid');
    expect(await set(id, price, { amount: 1, currency: 'SEK' })).toBe('other_currency');
    expect(await set(id, eur(1), eur(2))).toBe('price_changed');
    expect(await set(id, price, eur(2))).toBe('ok');
    expect(t.units.fields('u1')?.sale_price).toEqual(eur(2));
  });
});

describe('costs', () => {
  it('books on the holding of the day and keeps the totals of the last of ours', async () => {
    const t = setUp();
    await t.take('u1');
    await t.cost('u1', eur(10));
    await t.cost('u1', eur(4), { expected: true });
    expect(t.units.fields('u1')).toMatchObject({
      cost_total: eur(10),
      cost_expected: eur(4),
      cost_over: eur(6),
      cost_incomplete: false,
    });
    expect(await codeOf(t.cost('u1', eur(1), { holdingId: 'no' }))).toBe('holding_unknown');
    expect(await codeOf(t.cost('u1', eur(1.5)))).toBe('amount_invalid');
    expect(t.names('unit.cost.added')).toHaveLength(2);
  });

  it('the purchase has its own way, but an expected one is free', async () => {
    const t = setUp();
    await t.take('u1');
    expect(await codeOf(t.cost('u1', eur(1), { kind: 'purchase' }))).toBe(
      'purchase_has_its_own_way',
    );
    const expected = await t.cost('u1', eur(1), { kind: 'purchase', expected: true });
    const reverse = (costId: string) =>
      t.units.reverseUnitCost(t.c, { costId, key: t.key(), note: 'why' });
    expect((await reverse(expected.id)).repeated).toBe(false);
    expect(await codeOf(reverse(expected.id))).toBe('already_reversed');
    const { costId } = await t.purchase('u1', eur(5));
    expect(await codeOf(reverse(costId as string))).toBe('purchase_has_its_own_way');
    expect(await codeOf(reverse('no'))).toBe('not_found');
  });

  it('replaces the purchase cost, takes it back, and writes nothing for the same', async () => {
    const t = setUp();
    await t.take('u1');
    const first = await t.purchase('u1', eur(100));
    expect(await t.purchase('u1', eur(100))).toEqual({ costId: first.costId, repeated: true });
    await t.purchase('u1', eur(80));
    expect(t.units.fields('u1')?.cost_total).toEqual(eur(80));
    expect(await t.purchase('u1', null)).toEqual({ costId: null, repeated: false });
    expect(await t.purchase('u1', null)).toEqual({ costId: null, repeated: true });
    expect(t.units.fields('u1')?.cost_total).toEqual(eur(0));
    expect(await codeOf(t.purchase('u1', eur(1), { by: 'import' }))).toBe('purchase_exists');
  });

  it('refuses a person while the owner is on', async () => {
    const t = setUp();
    let on = true;
    t.units.registerPurchaseOwner({ module: 'buying', isOn: async () => on });
    await t.take('u1');
    expect(await codeOf(t.purchase('u1', eur(1), { by: 'person' }))).toBe('purchase_has_owner');
    expect(await codeOf(t.purchase('u1', eur(1), { by: 'module' }))).toBe('ok');
    on = false;
    expect(await codeOf(t.purchase('u1', eur(2), { by: 'person' }))).toBe('ok');
  });
});

describe('the margin', () => {
  it('takes the asked price, then the sale price; the readers say the tax', async () => {
    const t = setUp();
    await t.take('u1');
    await t.cost('u1', eur(30));
    expect(await t.units.unitMargin(t.ctx, 'u1')).toBeNull();
    t.units.setAskedPrice('u1', eur(100));
    expect(await t.units.unitMargin(t.ctx, 'u1')).toMatchObject({
      periodId: null,
      state: 'tax_open',
      net: eur(100),
      margin: eur(70),
    });
    t.units.registerSaleNet('margin', async (_ctx, { gross }) => ({
      net: eur(gross.amount - 10),
      scheme: 'margin',
      from: 'rules',
    }));
    const periodId = await t.sell('u1', eur(200));
    expect(await t.units.unitMargin(t.ctx, 'u1')).toMatchObject({
      periodId,
      state: 'complete',
      scheme: 'margin',
      net: eur(190),
      costs: eur(30),
      margin: eur(160),
    });
  });

  it('converts another currency at the day of the sale before the readers, or asks none', async () => {
    const asked: string[] = [];
    let rate = true;
    const t = setUp({
      convert: (amount, to, day) => {
        asked.push(day);
        return rate ? { amount: amount.amount * 2, currency: to } : null;
      },
    });
    await t.take('u1');
    const readers: number[] = [];
    t.units.registerSaleNet('margin', async (_ctx, { gross }) => {
      readers.push(gross.amount);
      return null;
    });
    t.units.setAskedPrice('u1', { amount: 100, currency: 'SEK' });
    expect(await t.units.unitMargin(t.ctx, 'u1')).toMatchObject({ net: eur(200) });
    await t.close('u1', D(5), { amount: 50, currency: 'SEK' });
    await t.units.unitMargin(t.ctx, 'u1');
    expect(asked).toEqual([D(15), D(5)]);
    expect(readers).toEqual([200, 100]);
    rate = false;
    expect(await t.units.unitMargin(t.ctx, 'u1')).toMatchObject({
      state: 'incomplete',
      net: null,
      margin: null,
    });
    expect(readers).toHaveLength(2);
  });

  it('is null when never ours, or when the costs or the price it uses are hidden', async () => {
    const t = setUp();
    await t.take('u1');
    await t.take('u2', { holder: { kind: 'customer', party: ANNA } });
    t.units.setAskedPrice('u1', eur(100));
    t.units.setAskedPrice('u2', eur(100));
    expect(await t.units.unitMargin(t.ctx, 'u2')).toBeNull();
    expect(await t.units.unitMargin(t.ctx, 'nobody')).toBeNull();
    const hidden = (field: string) => t.units.ctx({ hidden: [field] });
    expect(await t.units.unitMargin(hidden('cost_total'), 'u1')).toBeNull();
    expect(await t.units.unitMargin(hidden('asked_price'), 'u1')).toBeNull();
    expect(await t.units.unitMargin(hidden('sale_price'), 'u1')).not.toBeNull();
    await t.sell('u1', eur(100));
    expect(await t.units.unitMargin(hidden('sale_price'), 'u1')).toBeNull();
  });
});

describe('reading', () => {
  it('leaves out what a caller does not see', async () => {
    const t = setUp();
    await t.take('u1', {
      identifiers: [{ kind: 'serial', value: 'A1' }],
      holder: { kind: 'consigned', party: ANNA },
    });
    await t.cost('u1', eur(1));
    await t.move('u1', 'for_sale');
    const by = (...fields: string[]) => t.units.ctx({ hidden: fields });
    expect(await t.units.findUnits(by('identifier'), { identifier: 'A1' })).toEqual([]);
    expect(await t.units.unitHoldings(by('holding'), ['u1'])).toEqual([]);
    expect((await t.units.unitHoldings(by('holder_person'), ['u1']))[0]).not.toHaveProperty(
      'party',
    );
    expect(await t.units.unitCostEntries(by('cost_total'), ['u1'])).toEqual([]);
    expect(t.units.canSeeUnitCosts(by('cost_total'))).toBe(false);
    expect(t.units.canSeeUnitCosts(t.ctx)).toBe(true);
    expect(await t.units.unitSales(by('for_sale_since'), ['u1'])).toEqual([]);
    const [period] = await t.units.unitSales(by('sale_price'), ['u1']);
    expect(period).not.toHaveProperty('salePrice');
    expect(period).toHaveProperty('firstPrice', null);
    expect(await t.units.unitReadings(by('usage_amount'), 'u1', {})).toEqual([]);
    const at = new Date('2026-01-03T00:00:00.000Z');
    expect(await t.units.unitHolder(by('holder_person'), 'u1', at)).toEqual({ kind: 'unknown' });
    expect(await t.units.unitHolder(t.units.unitsJobCtx({}, 'job'), 'u1', at)).toEqual({
      kind: 'other',
      ownerTypeId: ANNA.typeId,
      ownerId: ANNA.id,
    });
  });

  it('says whose a unit was on a day, for many units too', async () => {
    const t = setUp();
    await t.take('u1');
    await t.to('u1', ANNA, D(5));
    const at = (day: number) => new Date(`${D(day)}T10:00:00.000Z`);
    expect(await t.units.unitHolder(t.ctx, 'u1', at(2))).toEqual({ kind: 'own' });
    const many = await t.units.unitHolders(t.ctx, ['u1', 'nobody'], at(9));
    expect([...many.values()].map((h) => h.kind)).toEqual(['other', 'unknown']);
  });

  it('finds at most 10, those that only once had the number last, none for text that is too long', async () => {
    const t = setUp();
    await t.take('once', {
      identifiers: [{ kind: 'serial', value: 'N1' }],
      holder: { kind: 'customer', party: ANNA },
    });
    await t.take('once', { identifiers: [{ kind: 'serial', value: 'N2' }], onDate: D(2) });
    for (let i = 0; i < 11; i += 1) {
      await t.take(`u${i}`, { identifiers: [{ kind: `k${i}`, value: 'N1' }] });
    }
    const found = await t.units.findUnits(t.ctx, { identifier: 'n-1' });
    expect(found).toHaveLength(10);
    expect(found.some((u) => u.released)).toBe(false);
    const few = setUp();
    await few.take('a', { identifiers: [{ kind: 'serial', value: 'N1' }] });
    await few.order('b', { identifiers: [{ kind: 'serial', value: 'N3' }] });
    await few.take('b', { identifiers: [{ kind: 'serial', value: 'N4' }] });
    await few.take('c', { identifiers: [{ kind: 'serial', value: 'N3' }] });
    const both = await few.units.findUnits(few.ctx, { identifier: 'n3' });
    expect(both.map((u) => [u.id, u.released])).toEqual([
      ['c', false],
      ['b', true],
    ]);
    expect(await few.units.findUnits(few.ctx, { identifier: 'a'.repeat(65) })).toEqual([]);
    expect(await few.units.findUnits(few.ctx, { identifier: ' - ' })).toEqual([]);
  });

  it('gives readings newest first, at most 200, from a time', async () => {
    const t = setUp();
    await t.take('u1');
    const add = (value: string, at: string) =>
      t.units.addUnitReading(t.c, { unitId: 'u1', value, at: new Date(at), source });
    await add('10', '2026-01-02T00:00:00.000Z');
    expect(await add('5', '2026-01-03T00:00:00.000Z')).toEqual({
      accepted: true,
      lowerThanLast: true,
    });
    expect((await t.units.unitReadings(t.ctx, 'u1', {})).map((r) => r.amount)).toEqual(['5', '10']);
    const from = new Date('2026-01-03T00:00:00.000Z');
    expect(await t.units.unitReadings(t.ctx, 'u1', { from })).toHaveLength(1);
    expect(t.units.fields('u1')?.usage_amount).toBe('10');
    for (let i = 0; i < 200; i += 1) await add('11', '2026-01-04T00:00:00.000Z');
    expect(await t.units.unitReadings(t.ctx, 'u1', {})).toHaveLength(200);
    await t.take('u2', { profile: { classKey: 'unmeasured' } });
    const none = { unitId: 'u2', value: '1', at: from, source };
    expect(await codeOf(t.units.addUnitReading(t.c, none))).toBe('no_measure');
  });
});

describe('holds, events, snapshots', () => {
  it('a hold stops a sale until decideHold', async () => {
    const t = setUp();
    await t.take('u1');
    const one = await t.units.placeUnitHold(t.c, { unitId: 'u1', reasonKey: 'other' });
    const two = await t.units.placeUnitHold(t.c, { unitId: 'u1', reasonKey: 'other' });
    t.units.decideHold(one.id);
    expect(t.units.fields('u1')?.on_hold).toBe(true);
    t.units.decideHold(two.id);
    t.units.decideHold(two.id);
    expect(t.units.fields('u1')?.on_hold).toBe(false);
    expect(t.names('unit.hold.decided')).toHaveLength(2);
    expect(() => t.units.decideHold('no')).toThrow('not_found');
  });

  it('onEvent hears each event once, in order, after the change, until it is taken off', async () => {
    const t = setUp();
    const heard: string[] = [];
    const stop = t.units.onEvent((e) => heard.push(`${e.name} ${t.units.fields('u1')?.state}`));
    await t.take('u1');
    expect(heard).toEqual(t.units.events().map((e) => `${e.name} received`));
    stop();
    const count = heard.length;
    await t.move('u1', 'ready');
    expect(heard).toHaveLength(count);
  });

  it('events hold no amount, name or identifier', async () => {
    const t = setUp();
    await t.take('u1', { identifiers: [{ kind: 'serial', value: 'SECRET1' }] });
    await t.cost('u1', eur(98765));
    await t.sell('u1', eur(43210));
    expect(JSON.stringify(t.units.events())).not.toMatch(/SECRET1|98765|43210|Unit u1/);
  });

  it('restore goes back to the snapshot, keys and events included', async () => {
    const t = setUp();
    await t.take('u1');
    const snapshot = t.units.snapshot();
    const events = t.units.events();
    const i = t.incoming('u2', { key: 'again' });
    await t.units.receiveUnit(t.c, i);
    await t.move('u1', 'ready');
    t.units.restore(snapshot);
    expect(t.units.fields('u2')).toBeNull();
    expect(t.view('u1').state).toBe('received');
    expect(t.units.events()).toEqual(events);
    expect((await t.units.receiveUnit(t.c, i)).repeated).toBe(false);
    // The snapshot is a copy: it can be used twice.
    t.units.restore(snapshot);
    expect(t.units.fields('u2')).toBeNull();
  });
});

describe('bringing in, intake, jobs', () => {
  it('brings in stock once, with holding, sale period and cost', async () => {
    const t = setUp();
    const rows = [
      t.bring(1, {
        state: 'for_sale',
        receivedOn: D(2),
        forSaleOn: D(3),
        purchaseCost: eur(100),
        identifiers: [{ kind: 'serial', value: 'A1' }],
      }),
      t.bring(2, { state: 'expected' }),
      t.bring(3, { acquiredOn: '2030-01-01' }),
      t.bring(4, { state: 'ready', receivedOn: undefined }),
      t.bring(5, { identifiers: [{ kind: 'serial', value: 'A1' }] }),
    ];
    const first = await t.units.bringInUnits(t.ctx, { commandId: 'c', units: rows });
    expect(first.map((a) => a.issues?.[0]?.code ?? 'made')).toEqual([
      'made',
      'made',
      'day_invalid',
      'day_invalid',
      'identifier_taken',
    ]);
    const id = first[0]?.unitId as string;
    expect(t.view(id)).toEqual({
      state: 'for_sale',
      holding: 'own',
      received_on: D(2),
      in_stock_since: D(2),
      acquired_on: D(1),
      disposed_on: null,
      days_held: null,
      cost_total: eur(100),
    });
    expect((await t.units.unitSales(t.ctx, [id]))[0]?.from).toBe(D(3));
    expect(t.names('unit.received')).toMatchObject([{ how: 'import' }]);
    const again = await t.units.bringInUnits(t.ctx, { commandId: 'c', units: rows.slice(0, 2) });
    expect(again).toEqual(first.slice(0, 2));
  });

  it('takes a unit in with a command of its own, once', async () => {
    const t = setUp();
    const { unitId: _, key: __, ...rest } = t.incoming('x');
    const first = await t.units.intakeUnit(t.ctx, { ...rest, commandId: 'c' });
    expect(first.repeated).toBe(false);
    expect(await t.units.intakeUnit(t.ctx, { ...rest, commandId: 'c' })).toEqual({
      unitId: first.unitId,
      repeated: true,
    });
    expect(t.view(first.unitId).state).toBe('received');
  });

  it('gives a job a caller who sees all, and a change the writing functions take', async () => {
    const t = setUp();
    const change = t.units.unitsJobChange({}, {}, { why: 'w', requestId: 'r' });
    await t.units.receiveUnit(change, t.incoming('u1'));
    const ctx = t.units.unitsJobCtx({}, 'w');
    expect(t.units.canSeeUnitCosts(ctx)).toBe(true);
  });
});
