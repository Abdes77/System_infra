// The same key again changes nothing and is answered as the first time (10.2; TIP9: it comes before every
// judgement and counts for each function on its own). And the limits of a list of ids.
import type { UnitsHandles } from '../../api.ts';
import { type Add, at, holds, same } from './desk.ts';

export function keys<H extends UnitsHandles>(add: Add<H>): void {
  add('unit', '10.2 the same key: receiveUnit, a unit we did not have', async (t) => {
    const u = t.newId();
    const key = t.newId();
    const first = await t.take(u, { key });
    same([first.unitId, first.how, first.repeated], [u, 'intake', false], 'the first answer');
    const again = await t.quiet(u, () => t.take(u, { key }));
    same(again, { ...first, repeated: true }, 'the second answer');
    await t.came(u, 'intake');
  });

  add('unit', '10.2 the same key: receiveUnit, an arrival', async (t) => {
    const u = t.newId();
    const key = t.newId();
    await t.order(u);
    const first = await t.take(u, { key, onDate: t.day(-2) });
    same([first.how, first.repeated], ['arrival', false], 'the first answer');
    const again = await t.quiet(u, () => t.take(u, { key, onDate: t.day(-2) }));
    same(again, { ...first, repeated: true }, 'the second answer');
    await t.came(u, 'arrival');
  });

  add('unit', '10.2 the same key: orderUnit', async (t) => {
    const u = t.newId();
    const key = t.newId();
    const first = await t.order(u, { key });
    same([first.unitId, first.repeated], [u, false], 'the first answer');
    const again = await t.quiet(u, () => t.order(u, { key }));
    same(again, { ...first, repeated: true }, 'the second answer');
  });

  add('unit', 'TIP9 the same key counts for each function on its own', async (t) => {
    const u = t.newId();
    const key = t.newId();
    await t.order(u, { key });
    const came = await t.take(u, { key, onDate: t.day(-2) });
    same([came.how, came.repeated], ['arrival', false], 'the arrival with the key of the order');
  });

  add('unit', '10.2 the same key: changeUnitHolder, also with nobody named', async (t) => {
    const u = t.newId();
    const [k1, k2] = [t.newId(), t.newId()];
    await t.take(u);
    const change = (key: string, to: 'nobody' | 'buyer') =>
      t.change((c) =>
        t.api.changeUnitHolder(c, {
          unitId: u,
          to: to === 'nobody' ? null : t.party(1),
          onDate: t.day(to === 'nobody' ? -3 : -6),
          source: t.source,
          key,
        }),
      );
    const first = await change(k1, 'buyer');
    same(first.repeated, false, 'the first answer');
    same(await t.quiet(u, () => change(k1, 'buyer')), { ...first, repeated: true }, 'the second');
    const left = await change(k2, 'nobody');
    same(left, { holdingId: null, repeated: false }, 'the answer without a holder');
    const again = await t.quiet(u, () => change(k2, 'nobody'));
    same(again, { holdingId: null, repeated: true }, 'the second without a holder');
    // The first key again, now that it no longer fits.
    same(await t.quiet(u, () => change(k1, 'buyer')), { ...first, repeated: true }, 'the third');
  });

  add('unit', '10.2 the same key: addUnitReading', async (t) => {
    const u = t.newId();
    await t.take(u);
    const key = t.newId();
    const add = () =>
      t.change((c) =>
        t.api.addUnitReading(c, { unitId: u, value: '120', at: t.noon(-3), source: t.source, key }),
      );
    const first = await add();
    same(first, { accepted: true, lowerThanLast: false }, 'the first answer');
    same(await t.quiet(u, add), first, 'the second answer');
    same((await t.api.unitReadings(t.all, u, {})).length, 1, 'the number of readings');
    same((await t.events('unit.reading.added', u)).length, 1, 'the number of events');
  });

  add('unit', '10.2 the same command: intakeUnit', async (t) => {
    const { unitId: _u, key: _k, ...rest } = t.incoming(t.newId());
    const input = { commandId: t.newId(), ...rest };
    const first = await t.api.intakeUnit(t.all, input);
    same(first.repeated, false, 'the first answer');
    await t.place(first.unitId, 'received', 'own', {
      received: t.day(-20),
      stock: t.day(-20),
      acquired: t.day(-20),
    });
    const again = await t.quiet(first.unitId, () => t.api.intakeUnit(t.all, input));
    same(again, { unitId: first.unitId, repeated: true }, 'the second answer');
    same((await t.events('unit.received')).length, 1, 'the number of events');
    await t.came(first.unitId, 'intake');
  });

  add('money', '10.2 the same key: addUnitCost', async (t) => {
    const u = t.newId();
    await t.take(u);
    const key = t.newId();
    const first = await t.cost(u, 500, { key });
    same(first.repeated, false, 'the first answer');
    const again = await t.quiet(u, () => t.cost(u, 500, { key }));
    same(again, { id: first.id, repeated: true }, 'the second answer');
    same((await t.fields(u)).cost_total, t.money(500), 'cost_total');
    const events = await t.events('unit.cost.added', u);
    same(
      events.map((e) => e.payload.costId),
      [first.id],
      'unit.cost.added',
    );
  });

  add('money', '10.2 the same key: setUnitPurchaseCost, also after a later one', async (t) => {
    const u = t.newId();
    const { holdingId } = await t.take(u);
    const key = t.newId();
    const first = await t.purchase(u, holdingId, 100, { key });
    same(first.repeated, false, 'the first answer');
    const repeated = { costId: first.costId, repeated: true };
    same(await t.quiet(u, () => t.purchase(u, holdingId, 100, { key })), repeated, 'the second');
    await t.purchase(u, holdingId, 250);
    same(await t.quiet(u, () => t.purchase(u, holdingId, 100, { key })), repeated, 'the third');
    same((await t.fields(u)).cost_total, t.money(250), 'cost_total');
  });

  add('money', '10.2 the same key: reverseUnitCost', async (t) => {
    const u = t.newId();
    await t.take(u);
    const { id } = await t.cost(u, 500);
    const key = t.newId();
    const first = await t.reverse(id, key);
    same(first.repeated, false, 'the first answer');
    const again = await t.quiet(u, () => t.reverse(id, key));
    same(again, { id: first.id, repeated: true }, 'the second answer');
  });

  add('money', '10.2 the same key: openSalePeriod', async (t) => {
    const u = t.newId();
    await t.take(u);
    const key = t.newId();
    const first = await t.openSale(u, t.day(-9), key);
    same(first.repeated, false, 'the first answer');
    const again = await t.quiet(u, () => t.openSale(u, t.day(-9), key));
    same(again, { id: first.id, repeated: true }, 'the second answer');
    same((await t.sales(u)).length, 1, 'the number of periods');
  });

  add('money', '10.2 the same key: setSalePrice, with a price that no longer fits', async (t) => {
    const { unitId, periodId } = await t.soldUnit();
    const key = t.newId();
    const credit = () => t.credit(periodId, t.money(12_000), t.money(11_000), key);
    same(await credit(), { changed: true }, 'the first answer');
    // `was` is no longer the price; the key is judged before it.
    same(await t.quiet(unitId, credit), { changed: false }, 'the second answer');
    same(at(await t.sold(unitId), 0).salePrice, t.money(11_000), 'the price that is left');
  });

  add('money', '10.2 the same key: closeSalePeriod', async (t) => {
    const u = t.newId();
    await t.take(u);
    await t.openSale(u, t.day(-9));
    await t.go(u, 'for_sale');
    const key = t.newId();
    const close = () => t.closeSale(u, t.day(-4), { price: t.money(900), key });
    const first = await close();
    same(first, { closed: true }, 'the first answer');
    same(await t.quiet(u, close), first, 'the second answer');
    await t.go(u, 'sold');
    same(await t.quiet(u, close), first, 'the answer after the move');
    await t.go(u, 'back');
    same(await t.quiet(u, close), first, 'the answer after the sale fell through');
    same((await t.sold(u)).length, 0, 'the sales that stand');
  });

  // TIP2 brings units in without their purchase cost, which comes with TIP3.
  for (const [needs, name] of [
    ['unit', '10.2 the same command: bringInUnits'],
    ['money', '10.2 the same command: bringInUnits, with a purchase cost'],
  ] as const) {
    add(needs, name, async (t) => {
      const input = {
        commandId: t.newId(),
        units: [1, 2].map((row) => ({
          row,
          profile: { classKey: t.classes.plain },
          identifiers: [],
          branchId: t.branches[0],
          legalEntityId: t.legalEntities[0],
          holder: 'own' as const,
          state: 'received' as const,
          acquiredOn: t.day(-30),
          receivedOn: t.day(-28),
          ...(t.withMoney && { purchaseCost: t.money(700) }),
        })),
      };
      const first = await t.api.bringInUnits(t.all, input);
      const u = at(first, 0).unitId ?? '';
      holds(u !== '' && at(first, 1).unitId !== undefined, 'both rows have a unit');
      same(await t.quiet(u, () => t.api.bringInUnits(t.all, input)), first, 'the second answer');
      same((await t.events('unit.received')).length, 2, 'the number of events');
    });
  }

  add('unit', '10.2 at most 200 ids: unitHoldings, unitHolders', async (t) => {
    const u = t.newId();
    await t.take(u);
    const ids = [u, ...Array.from({ length: 199 }, () => t.newId())];
    same((await t.api.unitHoldings(t.all, ids)).length, 1, 'the holdings of 200 ids');
    same((await t.api.unitHolders(t.all, ids, t.noon(-1))).get(u), { kind: 'own' }, 'the holder');
    const tooMany = [...ids, t.newId()];
    await t.refused('too_many', u, () => t.api.unitHoldings(t.all, tooMany));
    await t.refused('too_many', u, () => t.api.unitHolders(t.all, tooMany, t.noon(-1)));
  });

  add('unit', 'D26 at most 200 units: bringInUnits', async (t) => {
    const units = Array.from({ length: 201 }, (_, row) => ({
      row,
      profile: { classKey: t.classes.plain },
      identifiers: [],
      branchId: t.branches[0],
      legalEntityId: t.legalEntities[0],
      holder: 'own' as const,
      state: 'expected' as const,
      acquiredOn: t.day(-30),
    }));
    const u = t.newId();
    await t.take(u);
    // A real change writes an event of its own, so only those of units are counted.
    const count = async () =>
      (await t.allEvents()).filter((e) => e.name.startsWith('unit.')).length;
    const before = await count();
    await t.refused('too_many', u, () =>
      t.api.bringInUnits(t.all, { commandId: t.newId(), units }),
    );
    same(await count(), before, 'the number of events');
  });
}
