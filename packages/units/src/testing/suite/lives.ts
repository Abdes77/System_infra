// Whole lives of a unit. At its end each compares all the fields the functions write, every period, every
// holding and the margin.
import type { UnitsHandles } from '../../api.ts';
import type { UnitHolding, UnitMargin, UnitSalePeriod, UnitState } from '../../types.ts';
import { type Add, at, type Desk, type Place, same } from './desk.ts';

type End = {
  state: UnitState;
  holding: string;
  holdingId: string;
  place: Place;
  entity?: string;
  sale?: { price: number; on: string; internal?: boolean };
  onSaleSince?: string;
  asked?: number;
  title?: string;
  holdings: Partial<UnitHolding>[];
  periods: Partial<UnitSalePeriod>[];
  margin: Partial<UnitMargin> | null;
};

/** The members of `is` that `should` names. */
const named = (is: object | undefined, should: object) =>
  Object.fromEntries(Object.keys(should).map((k) => [k, (is as Record<string, unknown>)?.[k]]));

async function endsAs<H extends UnitsHandles>(t: Desk<H>, u: string, end: End) {
  await t.place(u, end.state, end.holding, end.place);
  const f = await t.fields(u);
  const isHis = end.holding === 'customer';
  same(
    {
      holding_id: f.holding_id,
      legal_entity: f.legal_entity,
      class: f.class,
      title: f.title,
      branch: f.branch,
      identifier: f.identifier,
      usage_amount: f.usage_amount,
      asked_price: f.asked_price,
      holders: [f.holder_person, f.holder_company].filter((x) => x !== null).length,
      cost_expected: f.cost_expected ?? t.money(0),
      cost_over: f.cost_over,
      cost_incomplete: f.cost_incomplete ?? false,
      on_hold: f.on_hold ?? false,
    },
    {
      holding_id: end.holdingId,
      legal_entity: end.entity ?? t.legalEntities[0],
      class: t.classes.plain,
      title: end.title ?? 'A unit',
      branch: t.branches[0],
      identifier: null,
      usage_amount: null,
      asked_price: end.asked === undefined ? null : t.money(end.asked),
      holders: isHis ? 1 : 0,
      cost_expected: t.money(0),
      cost_over: null,
      cost_incomplete: false,
      on_hold: false,
    },
    'the other fields',
  );
  await t.sale(u, end.sale ? { ...end.sale, price: t.money(end.sale.price) } : null);
  if (end.onSaleSince) same(f.for_sale_since, end.onSaleSince, 'for_sale_since');
  const compare = (is: object[], should: object[], what: string) =>
    same([is.length, is.map((x, i) => named(x, should[i] ?? {}))], [should.length, should], what);
  compare(await t.holdings(u), end.holdings, 'the holdings');
  compare(await t.sales(u), end.periods, 'the periods');
  const margin = await t.margin(u);
  if (end.margin === null) same(margin, null, 'the margin');
  else same(named(margin ?? {}, end.margin), end.margin, 'the margin');
}

export function lives<H extends UnitsHandles>(add: Add<H>): void {
  add('money', 'D19 a whole life: sold to a sister entity, and undone in vain', async (t) => {
    const { unitId: u, holdingId, periodId } = await t.soldUnit({}, { internal: true });
    const sister = await t.pass(u, 'own', t.day(-5), t.legalEntities[1]);
    // Nothing is sold by the sister entity, so there is no price yet.
    same(await t.margin(u), null, 'the margin without an asked price');
    await t.setAskedPrice(u, t.money(15_000));
    await t.refused('internal_sale', u, (c) =>
      t.api.receiveUnit(
        c,
        t.incoming(u, {
          undoesSale: periodId,
          onDate: t.day(-1),
          legalEntityId: t.legalEntities[1],
        }),
      ),
    );
    await endsAs(t, u, {
      state: 'received',
      holding: 'own',
      holdingId: sister.holdingId ?? '',
      place: { received: t.day(-20), stock: t.day(-5), acquired: t.day(-5) },
      entity: t.legalEntities[1],
      asked: 15_000,
      sale: { price: 12_000, on: t.day(-5), internal: true },
      holdings: [
        { id: holdingId, to: t.day(-5), undone: false, legalEntityId: t.legalEntities[0] },
        { from: t.day(-5), to: null, undone: false, legalEntityId: t.legalEntities[1] },
      ],
      periods: [
        {
          id: periodId,
          holdingId,
          from: t.day(-15),
          to: t.day(-5),
          endReason: 'sold',
          internal: true,
          undone: false,
          soldOn: t.day(-5),
          salePrice: t.money(12_000),
        },
      ],
      margin: {
        holdingId: sister.holdingId ?? '',
        net: t.money(15_000),
        costs: t.money(0),
        margin: t.money(15_000),
      },
    });
    await t.came(u, 'intake');
  });

  add('money', 'D19 a whole life: delivered, undone before the holder was changed', async (t) => {
    const { unitId: u, holdingId, periodId } = await t.soldUnit();
    await t.setAskedPrice(u, t.money(13_000));
    await t.go(u, 'delivered');
    await t.take(u, { undoesSale: periodId, onDate: t.day(-1) });
    await endsAs(t, u, {
      state: 'received',
      holding: 'own',
      holdingId,
      place: { received: t.day(-1), stock: t.day(-1), acquired: t.day(-20), cost: 1000 },
      asked: 13_000,
      holdings: [{ id: holdingId, from: t.day(-20), to: null, undone: false }],
      periods: [{ id: periodId, holdingId, from: t.day(-15), undone: true }],
      // Of the asked price, as if it had never been sold.
      margin: { holdingId, state: 'tax_open', net: t.money(13_000), margin: t.money(12_000) },
    });
    await t.came(u, 'intake', 'return');
  });

  add('money', 'D19 a whole life: bought back, then undone: sale_not_last', async (t) => {
    const sold = await t.soldUnit({}, {}, (unitId, holding) => t.purchase(unitId, holding, 5000));
    const { unitId: u, holdingId, periodId } = sold;
    await t.go(u, 'delivered');
    await t.pass(u, t.party(1), t.day(-4));
    const again = await t.take(u, { onDate: t.day(-2) });
    await t.purchase(u, again.holdingId, 6000, { date: t.day(-2) });
    // One purchase cost for each holding: the earlier one still stands.
    same(
      (await t.entries(u))
        .filter((e) => e.kind === 'purchase' && !e.reverses && !e.reversed)
        .map((e) => [e.holdingId, e.amount]),
      [
        [holdingId, t.money(5000)],
        [again.holdingId, t.money(6000)],
      ],
      'the purchase costs that stand',
    );
    await t.setAskedPrice(u, t.money(9000));
    await t.refused('sale_not_last', u, (c) =>
      t.api.receiveUnit(c, t.incoming(u, { undoesSale: periodId, onDate: t.day(-1) })),
    );
    await endsAs(t, u, {
      state: 'received',
      holding: 'own',
      holdingId: again.holdingId,
      place: { received: t.day(-2), stock: t.day(-2), acquired: t.day(-2), cost: 6000 },
      asked: 9000,
      sale: { price: 12_000, on: t.day(-5) },
      holdings: [
        { id: holdingId, to: t.day(-4), undone: false },
        { kind: 'customer', from: t.day(-4), to: t.day(-2), undone: false },
        { id: again.holdingId, from: t.day(-2), to: null, undone: false },
      ],
      periods: [
        { id: periodId, holdingId, undone: false, soldOn: t.day(-5), salePrice: t.money(12_000) },
      ],
      // It is not sold now: the asked price less the costs of the new holding, nothing of the old sale (D22).
      margin: {
        holdingId: again.holdingId,
        net: t.money(9000),
        costs: t.money(6000),
        margin: t.money(3000),
      },
    });
  });

  add('money', '10.2 a whole life: sold, ordered again and called off', async (t) => {
    const { unitId: u, holdingId, periodId } = await t.soldUnit();
    await t.go(u, 'delivered');
    const his = await t.pass(u, t.party(1), t.day(-4));
    const ordered = await t.order(u, { onDate: t.day(-2) });
    await t.go(u, 'archived');
    await endsAs(t, u, {
      state: 'archived',
      holding: 'customer',
      holdingId: his.holdingId ?? '',
      place: { acquired: t.day(-20), disposed: t.day(-4), days: 16, cost: 1000 },
      sale: { price: 12_000, on: t.day(-5) },
      holdings: [
        { id: holdingId, from: t.day(-20), to: t.day(-4), undone: false },
        { id: his.holdingId ?? '', from: t.day(-4), to: null, undone: false },
        { id: ordered.holdingId, from: t.day(-2), undone: true },
      ],
      periods: [{ id: periodId, holdingId, undone: false, soldOn: t.day(-5) }],
      margin: { holdingId, periodId, costs: t.money(1000), margin: t.money(11_000) },
    });
    await t.came(u, 'intake');
  });

  add('money', 'D19 a whole life: consigned, bought while on sale, sold, undone', async (t) => {
    const u = t.newId();
    const first = await t.take(u, { holder: t.party(1, 'consigned') });
    await t.cost(u, 100, { holdingId: first.holdingId });
    await t.openSale(u, t.day(-15));
    await t.go(u, 'for_sale');
    const bought = await t.take(u, { onDate: t.day(-10) });
    await t.purchase(u, bought.holdingId, 7000);
    await t.go(u, 'sold');
    await t.closeSale(u, t.day(-5), { price: t.money(9000) });
    const sold = at(await t.sold(u), 0, 'sale');
    same((await t.margin(u))?.margin, t.money(2000), 'the margin while it was sold');
    await t.go(u, 'delivered');
    await t.pass(u, t.party(2), t.day(-4));
    await t.take(u, { undoesSale: sold.id, onDate: t.day(-1) });
    await endsAs(t, u, {
      state: 'received',
      holding: 'own',
      holdingId: bought.holdingId,
      place: { received: t.day(-1), stock: t.day(-1), acquired: t.day(-10), cost: 7000 },
      holdings: [
        { id: first.holdingId, kind: 'consigned', from: t.day(-20), to: t.day(-10), undone: false },
        { id: bought.holdingId, kind: 'own', from: t.day(-10), to: null, undone: false },
        { kind: 'customer', from: t.day(-4), undone: true },
      ],
      periods: [
        {
          holdingId: first.holdingId,
          from: t.day(-15),
          to: t.day(-10),
          endReason: 'other',
          undone: false,
          soldOn: null,
        },
        { id: sold.id, holdingId: bought.holdingId, from: t.day(-10), undone: true },
      ],
      margin: null,
    });
    await t.came(u, 'intake', 'intake', 'return');
  });

  add('money', 'D26 a whole life begun elsewhere: bringInUnits', async (t) => {
    const cost = t.money(7000, t.otherCurrency.withRate);
    const row = (n: number, state: 'expected' | 'received' | 'for_sale', more: object = {}) => ({
      row: n,
      profile: { classKey: t.classes.plain, title: `Row ${n}` },
      identifiers: [],
      branchId: t.branches[0],
      legalEntityId: t.legalEntities[0],
      holder: 'own' as const,
      state,
      acquiredOn: t.day(-30),
      ...more,
    });
    const answers = await t.api.bringInUnits(t.all, {
      commandId: t.newId(),
      units: [
        row(1, 'expected'),
        row(2, 'for_sale', {
          receivedOn: t.day(-28),
          forSaleOn: t.day(-20),
          purchaseCost: cost,
        }),
        // Here without a day, received before it was acquired, and a day to come.
        row(3, 'received'),
        row(4, 'received', { receivedOn: t.day(-31) }),
        row(5, 'expected', { acquiredOn: t.day(1) }),
      ],
    });
    same(
      answers.map((a) => [a.row, a.unitId !== undefined, (a.issues?.length ?? 0) > 0]),
      [
        [1, true, false],
        [2, true, false],
        [3, false, true],
        [4, false, true],
        [5, false, true],
      ],
      'the answers',
    );
    const [away, here] = [at(answers, 0).unitId ?? '', at(answers, 1).unitId ?? ''];
    await t.place(away, 'expected', 'own', { acquired: t.day(-30) });
    await t.came(away);
    const base = await t.convert(cost, t.day(-30));
    const holding = at(await t.holdings(here), 0);
    await endsAs(t, here, {
      state: 'for_sale',
      holding: 'own',
      holdingId: holding.id,
      place: {
        received: t.day(-28),
        stock: t.day(-28),
        acquired: t.day(-30),
        cost: base?.amount ?? 0,
      },
      onSaleSince: t.day(-20),
      title: 'Row 2',
      holdings: [{ from: t.day(-30), to: null, receivedOn: t.day(-28), undone: false }],
      periods: [{ holdingId: holding.id, from: t.day(-20), to: null, endReason: null }],
      margin: null,
    });
    await t.came(here, 'import');
    same((await t.events('unit.received')).length, 1, 'the number of events');
  });
}
