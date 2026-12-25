// Which holding a cost belongs to, the one purchase cost, taking back, conversion (D21), and the margin (D22).
import type { UnitsHandles } from '../../api.ts';
import type { SaleNetReader } from '../../margin.ts';
import type { Money } from '../../types.ts';
import { type Add, at, type Desk, holds, same } from './desk.ts';

/** Four fifths of the price less the day of the month, so that the answer shows what the reader was given. */
const netOf = (gross: Money, onDate: string): Money => ({
  amount: Math.floor((gross.amount * 4) / 5) - Number(onDate.slice(8)),
  currency: gross.currency,
});
const answers =
  (scheme: string, from: 'rules' | 'posted_invoice' = 'rules'): SaleNetReader =>
  async (_ctx, sale) => ({ net: netOf(sale.gross, sale.onDate), scheme, from });
const notMine: SaleNetReader = async () => null;
const fails: SaleNetReader = async () => {
  throw new Error('no answer');
};

export function costs<H extends UnitsHandles>(add: Add<H>): void {
  /** The holding of the cost booked last with this day. */
  const landed = async (t: Desk<H>, u: string, date: string) => {
    const { id } = await t.cost(u, 50, { date });
    return (await t.entries(u)).find((e) => e.id === id)?.holdingId;
  };

  add('money', 'D21 the day decides: a bill older than the order', async (t) => {
    const [u, v] = [t.newId(), t.newId()];
    const { holdingId } = await t.order(u, { onDate: t.day(-5) });
    same(await landed(t, u, t.day(-12)), holdingId, 'the holding');
    // Also when a customer held the unit on that day.
    await t.take(v, { onDate: t.day(-30), holder: t.party(1) });
    await t.go(v, 'archived');
    const ours = await t.order(v, { onDate: t.day(-5) });
    same(await landed(t, v, t.day(-12)), ours.holdingId, 'the holding, after a customer');
    same((await t.fields(v)).cost_total, t.money(50), 'cost_total');
  });

  add('money', 'D21 the day decides: a bill after the sale is never the buyer’s', async (t) => {
    const { unitId: u, holdingId } = await t.soldUnit();
    await t.go(u, 'delivered');
    await t.pass(u, t.party(1), t.day(-4));
    same(await landed(t, u, t.day(-1)), holdingId, 'the holding');
    same((await t.fields(u)).cost_total, t.money(1050), 'cost_total');
    same((await t.margin(u))?.margin, t.money(10_950), 'the margin of the sale');
  });

  add('money', 'D21 the day decides: between two holdings of ours, the one before', async (t) => {
    const { unitId: u, holdingId } = await t.soldUnit();
    await t.go(u, 'delivered');
    await t.pass(u, t.party(1), t.day(-4));
    const again = await t.take(u, { onDate: t.day(-2) });
    same(await landed(t, u, t.day(-3)), holdingId, 'the holding of a day between');
    same(await landed(t, u, t.day(-1)), again.holdingId, 'the holding of a day after');
    same((await t.fields(u)).cost_total, t.money(50), 'cost_total is that of the present one');
  });

  add('money', 'TIP9 the day decides: a day two holdings share is the later one’s', async (t) => {
    const u = t.newId();
    const first = await t.take(u);
    const next = await t.pass(u, 'own', t.day(-4), t.legalEntities[1]);
    same(await landed(t, u, t.day(-5)), first.holdingId, 'the holding of the day before');
    same(await landed(t, u, t.day(-4)), next.holdingId, 'the holding of the shared day');
  });

  add('money', 'D21 the day decides: a unit that was never ours', async (t) => {
    const u = t.newId();
    const { holdingId } = await t.take(u, { holder: t.party(1) });
    same(await landed(t, u, t.day(-3)), holdingId, 'the holding of the day');
  });

  add('money', 'D21 a holding may be named, and must be one of the unit', async (t) => {
    const { unitId: u, holdingId } = await t.soldUnit();
    await t.pass(u, t.party(1), t.day(-4));
    await t.pass(u, 'own', t.day(-2));
    await t.cost(u, 70, { date: t.day(-1), holdingId });
    same(at(await t.entries(u), -1).holdingId, holdingId, 'the holding named');
    const other = t.newId();
    const theirs = await t.take(other);
    await t.refused('holding_unknown', u, (c) =>
      t.api.addUnitCost(c, t.costing(u, 70, { holdingId: theirs.holdingId })),
    );
  });

  add('money', 'D21 an entry: its members, the legal entity that bore it, the event', async (t) => {
    const u = t.newId();
    const { holdingId } = await t.take(u);
    const { id } = await t.cost(u, 500, { legalEntityId: t.legalEntities[1], note: 'a note' });
    const { at: _at, source: _source, ...entry } = at(await t.entries(u), 0);
    same(
      entry,
      {
        id,
        unitId: u,
        holdingId,
        kind: 'work',
        expected: false,
        amount: t.money(500),
        base: t.money(500),
        date: t.day(-10),
        legalEntityId: t.legalEntities[1],
        reverses: null,
        reversed: false,
        note: 'a note',
      },
      'the entry',
    );
    same((await t.fields(u)).cost_total, t.money(500), 'cost_total');
    same(
      (await t.events('unit.cost.added', u)).map((e) => e.payload),
      [{ unitId: u, costId: id }],
      'unit.cost.added',
    );
  });

  add('money', 'D21 cost_expected and cost_over', async (t) => {
    const u = t.newId();
    await t.take(u);
    await t.cost(u, 700);
    const total = async () => {
      const f = await t.fields(u);
      return [f.cost_total, f.cost_over];
    };
    same(await total(), [t.money(700), null], 'while nothing is expected');
    await t.cost(u, 400, { expected: true });
    await t.cost(u, 100, { expected: true, kind: 'purchase' });
    same(await total(), [t.money(700), t.money(200)], 'total and over');
    same((await t.fields(u)).cost_expected, t.money(500), 'cost_expected');
  });

  add('money', 'D21 purchase_has_its_own_way: addUnitCost refuses a real purchase', async (t) => {
    const u = t.newId();
    await t.take(u);
    await t.refused('purchase_has_its_own_way', u, (c) =>
      t.api.addUnitCost(c, t.costing(u, 500, { kind: 'purchase' })),
    );
  });

  add('money', 'D21 one purchase cost, by module, person and import in turn', async (t) => {
    const u = t.newId();
    const { holdingId } = await t.take(u);
    const standing = async () =>
      (await t.entries(u))
        .filter((e) => e.kind === 'purchase' && !e.expected && !e.reverses && !e.reversed)
        .map((e) => e.amount.amount);
    const byImport = (c: H['change']) =>
      t.api.setUnitPurchaseCost(c, {
        unitId: u,
        holdingId,
        amount: t.money(300),
        legalEntityId: t.legalEntities[0],
        date: t.day(-10),
        by: 'import',
        source: t.source,
        key: t.newId(),
      });
    // Another cost, and one that is only expected, are no purchase cost yet.
    const work = await t.cost(u, 40);
    await t.cost(u, 500, { kind: 'purchase', expected: true });
    await t.change(byImport);
    same(await standing(), [300], 'by an import');
    await t.reverse(work.id);
    await t.purchase(u, holdingId, 100, { by: 'module' });
    same(await standing(), [100], 'by a module');
    await t.purchase(u, holdingId, 200, { by: 'person' });
    same(await standing(), [200], 'by a person');
    await t.refused('purchase_exists', u, byImport);
    // The same amount and source writes nothing.
    await t.quiet(u, () => t.purchase(u, holdingId, 200, { by: 'person' }));
    same((await t.fields(u)).cost_total, t.money(200), 'cost_total');
    same((await t.purchase(u, holdingId, null)).costId, null, 'the answer without an amount');
    same(await standing(), [], 'taken back');
    same((await t.fields(u)).cost_total ?? t.money(0), t.money(0), 'cost_total, taken back');
    await t.quiet(u, () => t.purchase(u, holdingId, null));
    // An entry that was taken back counts for an import too.
    await t.refused('purchase_exists', u, byImport);
  });

  add(
    'money',
    'D21 purchase_has_owner: a person, while the owner is on',
    async (t) => {
      const u = t.newId();
      const { holdingId } = await t.take(u);
      await t.refused('purchase_has_owner', u, (c) =>
        t.api.setUnitPurchaseCost(c, {
          unitId: u,
          holdingId,
          amount: t.money(100),
          legalEntityId: t.legalEntities[0],
          date: t.day(-10),
          by: 'person',
          source: t.source,
          key: t.newId(),
        }),
      );
      await t.purchase(u, holdingId, 100, { by: 'import' });
      await t.purchase(u, holdingId, 150, { by: 'module' });
      same((await t.fields(u)).cost_total, t.money(150), 'cost_total');
    },
    { purchaseOwner: true },
  );

  add(
    'money',
    'D21 the owner of the purchase is off: a person sets the amount',
    async (t) => {
      const u = t.newId();
      const { holdingId } = await t.take(u);
      await t.purchase(u, holdingId, 100, { by: 'person' });
      same((await t.fields(u)).cost_total, t.money(100), 'cost_total');
    },
    { purchaseOwner: false },
  );

  add('money', 'D21 taken back once, to zero, on the same holding', async (t) => {
    const { unitId: u, holdingId } = await t.soldUnit();
    const cost = await t.cost(u, 330, {
      amount: t.money(330, t.otherCurrency.withRate),
      date: t.day(-9),
    });
    await t.pass(u, t.party(1), t.day(-4));
    const back = await t.reverse(cost.id);
    // An entry like any other, so it is told like one.
    same(
      (await t.events('unit.cost.added', u)).at(-1)?.payload,
      { unitId: u, costId: back.id },
      'unit.cost.added',
    );
    const list = await t.entries(u);
    const [first, second] = [cost.id, back.id].map((id) => list.find((e) => e.id === id));
    const base = await t.convert(t.money(330, t.otherCurrency.withRate), t.day(-9));
    same([first?.base, first?.reversed], [base, true], 'the entry');
    same(
      [second?.reverses, second?.holdingId, second?.date, second?.amount, second?.base?.amount],
      [
        cost.id,
        holdingId,
        t.day(-9),
        t.money(-330, t.otherCurrency.withRate),
        -(base?.amount ?? 0),
      ],
      'the taking back',
    );
    same((await t.fields(u)).cost_total, t.money(1000), 'cost_total');
    const reverse = (costId: string) => (c: H['change']) =>
      t.api.reverseUnitCost(c, { costId, key: t.newId() });
    await t.refused('already_reversed', u, reverse(cost.id));
    await t.refused('is_reversal', u, reverse(back.id));
  });

  add('money', 'D21 converted with the rate of its day, or incomplete without one', async (t) => {
    const u = t.newId();
    await t.take(u);
    const amount = t.money(10_000, t.otherCurrency.withRate);
    await t.cost(u, 0, { amount, date: t.day(-7) });
    const base = await t.convert(amount, t.day(-7));
    holds(base !== null, 'there is a rate');
    same(at(await t.entries(u), 0).base, base, 'base');
    const f = await t.fields(u);
    same([f.cost_total, f.cost_incomplete ?? false], [base, false], 'the totals');
    await t.cost(u, 0, { amount: t.money(5000, t.otherCurrency.withoutRate) });
    same(at(await t.entries(u), 1).base, null, 'base without a rate');
    same((await t.fields(u)).cost_incomplete, true, 'cost_incomplete');
    await t.setAskedPrice(u, t.money(20_000));
    const margin = await t.margin(u);
    same([margin?.state, margin?.margin], ['incomplete', null], 'the margin');
  });

  add('money', 'D21 borne by another entity: the holding’s entity has the currency', async (t) => {
    const u = t.newId();
    const { holdingId } = await t.take(u);
    await t.cost(u, 500, { legalEntityId: t.foreignEntity });
    const entry = at(await t.entries(u), 0);
    same(
      [entry.holdingId, entry.legalEntityId, entry.base],
      [holdingId, t.foreignEntity, t.money(500)],
      'the holding, who bore it and base',
    );
    const f = await t.fields(u);
    same([f.cost_total, f.cost_incomplete ?? false], [t.money(500), false], 'the totals');
  });

  add('money', '10.2 unitCostEntries: in the order the rows were written', async (t) => {
    const [u, v] = [t.newId(), t.newId()];
    await t.take(u);
    await t.take(v);
    const first = await t.cost(u, 1, { date: t.day(-3) });
    const second = await t.cost(v, 2, { date: t.day(-9) });
    const third = await t.cost(u, 3, { date: t.day(-12) });
    const back = await t.reverse(first.id);
    same(
      (await t.api.unitCostEntries(t.all, [v, u])).map((e) => e.id),
      [first.id, second.id, third.id, back.id],
      'the entries',
    );
  });

  // The margin

  add('money', '10.2 the margin before a sale: no price, then the asked one', async (t) => {
    const u = t.newId();
    const { holdingId } = await t.take(u);
    await t.cost(u, 1000);
    same(await t.margin(u), null, 'without a price');
    await t.setAskedPrice(u, t.money(5000));
    same(
      (await t.events('unit.price.changed', u)).map((e) => e.payload),
      [{ unitId: u }],
      'unit.price.changed',
    );
    same((await t.fields(u)).asked_price_changed_on, t.day(0), 'asked_price_changed_on');
    const margin = await t.margin(u);
    same(
      [
        margin?.holdingId,
        margin?.state,
        margin?.scheme,
        margin?.net,
        margin?.costs,
        margin?.margin,
      ],
      [holdingId, 'tax_open', null, t.money(5000), t.money(1000), t.money(4000)],
      'with an asked price and nobody to ask about tax',
    );
  });

  add('money', 'D22 the expected margin: each kind with the larger of the two', async (t) => {
    const { unitId: u } = await t.soldUnit();
    same((await t.margin(u))?.costs, t.money(1000), 'the costs so far');
    await t.cost(u, 1500, { expected: true });
    await t.cost(u, 200, { kind: 'part' });
    await t.cost(u, 150, { kind: 'part', expected: true });
    await t.cost(u, -40, { kind: 'other' });
    const margin = await t.margin(u);
    same([margin?.costs, margin?.margin], [t.money(1160), t.money(10_840)], 'the margin so far');
    // work 1500, part 200, other -40.
    same(margin?.expected, { costs: t.money(1660), margin: t.money(10_340) }, 'the expected one');
  });

  const NET: [
    string,
    Partial<Record<'margin' | 'consignment' | 'ordinary', SaleNetReader>>,
    string | null,
  ][] = [
    ['the first that answers', { margin: answers('margin'), consignment: fails }, 'margin'],
    [
      'not mine, then the next',
      { margin: notMine, consignment: notMine, ordinary: answers('ordinary') },
      'ordinary',
    ],
    ['an earlier one is missing', { ordinary: answers('ordinary') }, null],
    [
      'an earlier one is missing, but the invoice said it',
      { ordinary: answers('ordinary', 'posted_invoice') },
      'ordinary',
    ],
    [
      'one that fails ends the asking',
      { margin: fails, consignment: notMine, ordinary: answers('ordinary') },
      null,
    ],
  ];
  for (const [name, saleNet, scheme] of NET) {
    add(
      'money',
      `D22 the price without tax: ${name}`,
      async (t) => {
        const { unitId: u, periodId } = await t.soldUnit();
        // Of the day of the sale. While tax is open the figure is of the whole price (TIP9).
        const net = scheme ? netOf(t.money(12_000), t.day(-5)) : t.money(12_000);
        const margin = await t.margin(u);
        same(
          [margin?.periodId, margin?.state, margin?.scheme, margin?.net, margin?.margin],
          [periodId, scheme ? 'complete' : 'tax_open', scheme, net, t.money(net.amount - 1000)],
          'the margin',
        );
      },
      { saleNet },
    );
  }

  add(
    'money',
    'D22 a price in another currency, by the rate of the day of the sale',
    async (t) => {
      const price = t.money(20_000, t.otherCurrency.withRate);
      const { unitId: u } = await t.soldUnit({}, { price });
      const gross = await t.convert(price, t.day(-5));
      const today = await t.convert(price, t.day(0));
      if (!gross || !today) throw new Error('the bench has no rate');
      holds(gross.amount !== today.amount, 'the rate is another one today');
      // TIP9: the reader is given the price already converted.
      const net = netOf(gross, t.day(-5));
      const margin = await t.margin(u);
      same(
        [margin?.state, margin?.net, margin?.margin],
        ['complete', net, t.money(net.amount - 1000)],
        'the margin',
      );
      await t.sale(u, { price, on: t.day(-5) });
      // Not sold: by the rate of today.
      const v = t.newId();
      await t.take(v);
      await t.setAskedPrice(v, price);
      same((await t.margin(v))?.net, netOf(today, t.day(0)), 'the net of an asked price');
    },
    { saleNet: { margin: answers('margin') } },
  );

  add('money', 'D22 a price in a currency without a rate: incomplete, no figure', async (t) => {
    const price = t.money(20_000, t.otherCurrency.withoutRate);
    const { unitId: u } = await t.soldUnit({}, { price });
    const margin = await t.margin(u);
    same(
      [margin?.state, margin?.net, margin?.margin, margin?.costs],
      ['incomplete', null, null, t.money(1000)],
      'the margin',
    );
  });

  add('money', 'D22 the margin of a unit sold before it came', async (t) => {
    const u = t.newId();
    const { holdingId } = await t.order(u);
    await t.cost(u, 400, { date: t.day(-9) });
    await t.go(u, 'sold');
    await t.closeSale(u, t.day(-6), { price: t.money(5000) });
    const should = async (costs: number, when: string) => {
      const margin = await t.margin(u);
      same(
        [margin?.holdingId, margin?.costs, margin?.margin],
        [holdingId, t.money(costs), t.money(5000 - costs)],
        `the margin ${when}`,
      );
    };
    await should(400, 'before it came');
    await t.take(u, { onDate: t.day(-2) });
    await t.cost(u, 100, { date: t.day(-1) });
    await should(500, 'once it came');
  });
}
