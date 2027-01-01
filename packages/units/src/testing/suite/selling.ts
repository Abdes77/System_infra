// A sale from its opening to its end: closed and moved in either order, fallen through, undone, credited in
// part, and a holding of ours that changes while the unit is on sale. `sold_waiting` of TIP9: whichever of the
// move to `sold` and `closeSalePeriod` comes first, both end alike.
import type { UnitsHandles } from '../../api.ts';
import type { Money } from '../../types.ts';
import { type Add, at, type Desk, holds, same } from './desk.ts';

/** The one sale that stands, without what differs from unit to unit. */
async function endOf<H extends UnitsHandles>(t: Desk<H>, u: string) {
  const sold = await t.sold(u);
  same(sold.length, 1, 'the number of sales that stand');
  const { from, to, soldOn, internal, salePrice, endReason } = at(sold, 0);
  return { from, to, soldOn, internal, salePrice, endReason };
}

export function selling<H extends UnitsHandles>(add: Add<H>): void {
  for (const first of ['the move', 'closeSalePeriod'] as const) {
    for (const open of [true, false]) {
      const name = `${first} first, ${open ? 'with' : 'without'} an open period`;
      add('money', `TIP9 sold before today: ${name}`, async (t) => {
        for (const internal of [false, true]) {
          const u = t.newId();
          await t.take(u);
          if (open) {
            await t.openSale(u, t.day(-15));
            await t.go(u, 'for_sale');
          }
          const [on, price] = [t.day(-3), t.money(12_000)];
          if (first === 'the move') await t.go(u, 'sold');
          const answer = await t.closeSale(u, on, { price, ...(internal && { internal }) });
          same(answer, { closed: true }, 'the answer');
          if (first === 'closeSalePeriod') await t.go(u, 'sold');
          // Without a period there is one of one day.
          same(
            await endOf(t, u),
            {
              from: open ? t.day(-15) : on,
              to: on,
              soldOn: on,
              internal,
              salePrice: price,
              endReason: 'sold',
            },
            'the period',
          );
          same((await t.sales(u)).length, 1, 'the number of periods');
          await t.sale(u, { price, on, internal });
          same((await t.fields(u)).state, 'sold', 'the state');
        }
      });
    }
  }

  add('money', 'TIP9 a sale closed without the move to sold, then another move', async (t) => {
    const u = t.newId();
    await t.take(u);
    await t.openSale(u, t.day(-15));
    await t.go(u, 'for_sale');
    await t.closeSale(u, t.day(-5), { price: t.money(12_000) });
    const closed = at(await t.sold(u), 0, 'sale');
    await t.go(u, 'reserved');
    // It did not happen.
    same((await t.sales(u)).find((p) => p.id === closed.id)?.undone, true, 'the period is undone');
    await t.sale(u, null);
    // And sold after that.
    await t.go(u, 'sold');
    await t.closeSale(u, t.day(0), { price: t.money(9000) });
    const end = await endOf(t, u);
    same([end.soldOn, end.salePrice], [t.day(0), t.money(9000)], 'the sale that stands');
    await t.sale(u, { price: t.money(9000), on: t.day(0) });
  });

  add('money', 'D19 a second sale on the same holding, after a return', async (t) => {
    const { unitId: u, holdingId, periodId } = await t.soldUnit({}, { onDate: t.day(-10) });
    await t.go(u, 'delivered');
    same((await t.take(u, { onDate: t.day(-8) })).holdingId, holdingId, 'the holding goes on');
    await t.go(u, 'sold');
    await t.closeSale(u, t.day(-3), { price: t.money(9000) });
    const sold = await t.sold(u);
    same(
      sold.map((p) => [p.holdingId, p.soldOn, p.salePrice]),
      [
        [holdingId, t.day(-10), t.money(12_000)],
        [holdingId, t.day(-3), t.money(9000)],
      ],
      'both sales',
    );
    await t.sale(u, { price: t.money(9000), on: t.day(-3) });
    // A credit of the first sale leaves the last one on the unit (3.2).
    await t.credit(periodId, t.money(12_000), t.money(11_500));
    await t.sale(u, { price: t.money(9000), on: t.day(-3) });
    const margin = await t.margin(u);
    holds(margin?.periodId !== periodId, 'the margin is that of the last sale');
    same(
      [margin?.periodId, margin?.net, margin?.costs, margin?.margin],
      [at(sold, 1).id, t.money(9000), t.money(1000), t.money(8000)],
      'the margin',
    );
  });

  add('money', 'D19 undoesSale of two sales on one holding: the last one only', async (t) => {
    const { unitId: u, periodId: first } = await t.soldUnit({}, { onDate: t.day(-10) });
    await t.go(u, 'delivered');
    await t.take(u, { onDate: t.day(-8) });
    await t.go(u, 'sold');
    await t.closeSale(u, t.day(-3), { price: t.money(9000) });
    const last = at(await t.sold(u), -1, 'sale').id;
    await t.go(u, 'delivered');
    await t.refused('sale_not_last', u, (c) =>
      t.api.receiveUnit(c, t.incoming(u, { undoesSale: first, onDate: t.day(-1) })),
    );
    same((await t.take(u, { undoesSale: last, onDate: t.day(-1) })).how, 'return', 'how');
    same(
      (await t.sales(u)).map((p) => [p.id, p.undone]),
      [
        [first, false],
        [last, true],
      ],
      'the sales',
    );
  });

  for (const reason of ['withdrawn', 'other'] as const) {
    add('money', `10.2 closeSalePeriod: ${reason}, which is no sale`, async (t) => {
      const u = t.newId();
      await t.take(u);
      const { id } = await t.openSale(u, t.day(-15));
      await t.go(u, 'for_sale');
      same(await t.closeSale(u, t.day(-4), { reason }), { closed: true }, 'the answer');
      same(
        (await t.sales(u)).map((p) => [p.id, p.to, p.endReason, p.soldOn, p.salePrice, p.undone]),
        [[id, t.day(-4), reason, null, null, false]],
        'the period',
      );
      await t.sale(u, null);
    });
  }

  add('money', '10.2 unit.sale.changed: opened, sold and undone', async (t) => {
    const u = t.newId();
    await t.take(u);
    const told = async (id: string, work: () => Promise<unknown>, what: string) => {
      const before = (await t.events('unit.sale.changed', u)).length;
      await work();
      const after = (await t.events('unit.sale.changed', u)).slice(before);
      holds(
        after.some((e) => e.payload.periodId === id),
        `unit.sale.changed names the period that was ${what}`,
      );
    };
    const { id } = await t.openSale(u, t.day(-9));
    holds(
      (await t.events('unit.sale.changed', u)).some((e) => e.payload.periodId === id),
      'unit.sale.changed names the period that was opened',
    );
    await t.go(u, 'for_sale', 'sold');
    await told(id, () => t.closeSale(u, t.day(-4), { price: t.money(900) }), 'sold');
    await t.go(u, 'delivered');
    await told(id, () => t.take(u, { undoesSale: id, onDate: t.day(-1) }), 'undone');
  });

  add('money', '10.2 unitSales: in the order the rows were written', async (t) => {
    const [u, v] = [t.newId(), t.newId()];
    await t.take(u);
    await t.take(v);
    // The one written later begins earlier.
    const first = await t.openSale(u, t.day(-9));
    const second = await t.openSale(v, t.day(-15));
    await t.closeSale(u, t.day(-8), { reason: 'withdrawn' });
    const third = await t.openSale(u, t.day(-7));
    same(
      (await t.api.unitSales(t.all, [v, u])).map((p) => p.id),
      [first.id, second.id, third.id],
      'the periods',
    );
  });

  add('money', '3.2 back from sold: the sale fell through, a new period opens', async (t) => {
    const { unitId: u, periodId } = await t.soldUnit();
    await t.go(u, 'back');
    same((await t.fields(u)).state, 'for_sale', 'the state');
    same((await t.sales(u)).find((p) => p.id === periodId)?.undone, true, 'the period is undone');
    const open = await t.openPeriods(u);
    same(open.length, 1, 'the number of open periods');
    holds(at(open, 0).id !== periodId, 'the open period is a new one');
    await t.sale(u, null);
    // No margin is shown for a sale that did not happen.
    same(await t.margin(u), null, 'the margin without an asked price');
    await t.go(u, 'sold');
    await t.closeSale(u, t.day(0), { price: t.money(8000) });
    same((await endOf(t, u)).salePrice, t.money(8000), 'the sale after it');
  });

  add('money', '3.2 back from sold: a unit that never was on sale', async (t) => {
    const u = t.newId();
    await t.take(u);
    await t.go(u, 'sold');
    await t.closeSale(u, t.day(-3), { price: t.money(700), internal: true });
    await t.go(u, 'back');
    same((await t.fields(u)).state, 'received', 'the state');
    same([(await t.sold(u)).length, (await t.openPeriods(u)).length], [0, 0], 'sold and open');
    await t.sale(u, null);
  });

  add('money', '3.2 a move between for_sale and reserved does not end the period', async (t) => {
    const u = t.newId();
    await t.take(u);
    const { id } = await t.openSale(u, t.day(-9));
    await t.go(u, 'for_sale', 'reserved', 'for_sale', 'reserved', 'back');
    same(
      (await t.sales(u)).map((p) => [p.id, p.from, p.to]),
      [[id, t.day(-9), null]],
      'the period',
    );
    same((await t.fields(u)).for_sale_since, t.day(-9), 'for_sale_since');
    // Leaving sale does.
    await t.go(u, 'archived');
    const left = await t.sales(u);
    same([left.length, at(left, 0).to], [1, t.day(0)], 'the period, once the unit is archived');
    same((await t.sold(u)).length, 0, 'the sales');
  });

  add('money', 'D19 internal_sale: undoesSale between our own entities', async (t) => {
    const { unitId: u, periodId } = await t.soldUnit({}, { internal: true });
    const undo = (legalEntityId: string) => (c: H['change']) =>
      t.api.receiveUnit(
        c,
        t.incoming(u, { undoesSale: periodId, onDate: t.day(-1), legalEntityId }),
      );
    await t.refused('internal_sale', u, undo(t.legalEntities[0]));
    // Also when the sister entity already has it.
    await t.pass(u, 'own', t.day(-4), t.legalEntities[1]);
    await t.refused('internal_sale', u, undo(t.legalEntities[0]));
    await t.refused('internal_sale', u, undo(t.legalEntities[1]));
  });

  add('money', 'TIP9 an internal sale is closed after the unit went on', async (t) => {
    for (const delivered of [false, true]) {
      const u = t.newId();
      const { holdingId } = await t.take(u);
      await t.go(u, 'sold');
      if (delivered) await t.go(u, 'delivered');
      await t.pass(u, 'own', t.day(-4), t.legalEntities[1]);
      const price = t.money(12_000);
      const answer = await t.closeSale(u, t.day(-4), { price, internal: true });
      same(answer, { closed: true }, 'the answer');
      same(
        (await t.sales(u)).map((p) => [p.holdingId, p.soldOn, p.internal, p.salePrice]),
        [[holdingId, t.day(-4), true, price]],
        'the period, on the holding that sold',
      );
    }
  });

  add('money', 'TIP9 an internal sale is never that before a customer', async (t) => {
    const u = t.newId();
    const { holdingId } = await t.take(u);
    await t.go(u, 'sold');
    await t.pass(u, t.party(1), t.day(-8));
    await t.pass(u, 'own', t.day(-4), t.legalEntities[1]);
    await t.closeSale(u, t.day(-3), { price: t.money(12_000), internal: true });
    same(
      (await t.sales(u))
        .filter((p) => p.holdingId === holdingId)
        .map((p) => [p.internal, p.salePrice]),
      [[false, null]],
      'the sale to the customer',
    );
  });

  add('money', 'D19 sale_not_last: somebody after the buyer has held it', async (t) => {
    const { unitId: u, periodId } = await t.soldUnit();
    await t.go(u, 'delivered');
    await t.pass(u, t.party(1), t.day(-4));
    await t.pass(u, t.party(2), t.day(-3));
    await t.refused('sale_not_last', u, (c) =>
      t.api.receiveUnit(c, t.incoming(u, { undoesSale: periodId, onDate: t.day(-1) })),
    );
  });

  add('money', 'D19 sale_not_last: a sale that is undone already', async (t) => {
    const { unitId: u, periodId } = await t.soldUnit();
    await t.go(u, 'delivered');
    await t.take(u, { undoesSale: periodId, onDate: t.day(-2) });
    await t.refused('sale_not_last', u, (c) =>
      t.api.receiveUnit(c, t.incoming(u, { undoesSale: periodId, onDate: t.day(-1) })),
    );
  });

  add('money', '10.2 two part credits: was is compared, no credit is lost', async (t) => {
    const { unitId: u, periodId } = await t.soldUnit();
    const [full, less, least] = [t.money(12_000), t.money(11_000), t.money(10_500)];
    const before = (await t.events('unit.sale.changed', u)).length;
    same(await t.credit(periodId, full, less), { changed: true }, 'the first');
    const second = (was: Money, price: Money) => (c: H['change']) =>
      t.api.setSalePrice(c, { periodId, was, price, source: t.source, key: t.newId() });
    await t.refused('price_changed', u, second(full, t.money(11_500)));
    same(await t.credit(periodId, less, least), { changed: true }, 'the second');
    same((await endOf(t, u)).salePrice, least, 'the price that is left');
    await t.sale(u, { price: least, on: t.day(-5) });
    same((await t.margin(u))?.margin, t.money(9500), 'the margin');
    same(
      (await t.events('unit.sale.changed', u)).slice(before).map((e) => e.payload.periodId),
      [periodId, periodId],
      'unit.sale.changed',
    );
    await t.refused('amount_invalid', u, second(least, t.money(0)));
    await t.refused('other_currency', u, second(least, t.money(10_000, t.otherCurrency.withRate)));
  });

  add('money', '10.2 not_sold: a price is set for a sale that stands only', async (t) => {
    const u = t.newId();
    await t.take(u);
    const { id: periodId } = await t.openSale(u, t.day(-9));
    await t.go(u, 'for_sale');
    const credit = (id: string) => (c: H['change']) =>
      t.api.setSalePrice(c, {
        periodId: id,
        was: t.money(12_000),
        price: t.money(11_000),
        source: t.source,
        key: t.newId(),
      });
    await t.refused('not_sold', u, credit(periodId));
    const undone = await t.soldUnit();
    await t.go(undone.unitId, 'back');
    await t.refused('not_sold', undone.unitId, credit(undone.periodId));
  });

  for (const by of ['changeUnitHolder', 'receiveUnit'] as const) {
    add('money', `TIP9 our holding changes while on sale, by ${by}`, async (t) => {
      const u = t.newId();
      const first = await t.take(u, { holder: t.party(1, 'consigned') });
      const { id } = await t.openSale(u, t.day(-15));
      await t.go(u, 'for_sale');
      let next: string | null;
      if (by === 'changeUnitHolder') next = (await t.pass(u, 'own', t.day(-4))).holdingId;
      else {
        const bought = await t.take(u, { onDate: t.day(-4) });
        same(bought.how, 'intake', 'how');
        next = bought.holdingId;
      }
      const [old, open] = [
        (await t.sales(u)).find((p) => p.id === id),
        at(await t.openPeriods(u), 0, 'open period'),
      ];
      same(
        [old?.holdingId, old?.from, old?.to, old?.endReason, old?.undone],
        [first.holdingId, t.day(-15), t.day(-4), 'other', false],
        'the period on the old holding',
      );
      same([open.holdingId, open.from], [next, t.day(-4)], 'the period on the new holding');
      same((await t.sales(u)).length, 2, 'the number of periods');
      same((await t.fields(u)).state, 'for_sale', 'it stays on sale');
    });
  }

  add('money', 'TIP9 on sale and on to a sister entity', async (t) => {
    const u = t.newId();
    await t.take(u);
    const { id } = await t.openSale(u, t.day(-15));
    await t.go(u, 'for_sale');
    const { holdingId } = await t.pass(u, 'own', t.day(-4), t.legalEntities[1]);
    same((await t.sales(u)).find((p) => p.id === id)?.endReason, 'other', 'the old period');
    same(at(await t.openPeriods(u), 0, 'open period').holdingId, holdingId, 'the new period');
    same((await t.fields(u)).state, 'for_sale', 'it stays on sale');
  });

  add('money', 'D19 on sale, then with a customer or with nobody: withdrawn', async (t) => {
    for (const to of [t.party(1), null]) {
      const u = t.newId();
      await t.take(u);
      await t.openSale(u, t.day(-15));
      await t.go(u, 'for_sale');
      await t.pass(u, to, t.day(-4));
      same(
        (await t.sales(u)).map((p) => [p.to, p.endReason, p.soldOn]),
        [[t.day(-4), 'withdrawn', null]],
        'the period',
      );
      same((await t.api.unitForSale(t.all, u)).forSale, false, 'forSale');
      await t.sale(u, null);
    }
  });
}
