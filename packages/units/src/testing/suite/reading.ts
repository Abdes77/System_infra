// What a reader gets: whose a unit is at a time, readings, what a hidden field takes away (D16, 10.2), and
// what a hold stops (D23).
import type { UnitsHandles } from '../../api.ts';
import { type Add, at, same } from './desk.ts';

export function reading<H extends UnitsHandles>(add: Add<H>): void {
  add('unit', '10.2 unitHolder: ours, somebody else’s, or unknown', async (t) => {
    const u = t.newId();
    await t.take(u, { holder: t.party(1, 'consigned') });
    await t.pass(u, 'own', t.day(-12));
    await t.pass(u, t.party(2), t.day(-6));
    await t.pass(u, null, t.day(-2));
    const other = (n: 1 | 2) => ({
      kind: 'other',
      ownerTypeId: t.party(n).party.typeId,
      ownerId: t.party(n).party.id,
    });
    for (const [n, holder] of [
      [-25, { kind: 'unknown' }],
      // Section 18: a consigned unit is its owner's.
      [-15, other(1)],
      [-9, { kind: 'own' }],
      [-4, other(2)],
      [0, { kind: 'unknown' }],
    ] as const) {
      same(await t.api.unitHolder(t.all, u, t.noon(n)), holder, `the holder on day ${n}`);
      same((await t.api.unitHolders(t.all, [u], t.noon(n))).get(u), holder, 'unitHolders');
    }
  });

  add('unit', 'TIP9 unitHolder: a shared day is the later one’s, a last day its own', async (t) => {
    const u = t.newId();
    await t.take(u);
    await t.pass(u, t.party(1), t.day(-6));
    await t.pass(u, null, t.day(-2));
    const holder = async (n: number) => (await t.api.unitHolder(t.all, u, t.noon(n))).kind;
    same(
      [await holder(-20), await holder(-7), await holder(-6), await holder(-2), await holder(-1)],
      ['own', 'own', 'other', 'other', 'unknown'],
      'the holder on the first day, the shared one, the last one and around them',
    );
    // Taken in and handed over on one day: that day is a holding of ours all the same.
    const v = t.newId();
    await t.take(v, { onDate: t.day(-6) });
    await t.pass(v, t.party(1), t.day(-6));
    await t.held(v, ['own', t.day(-6), t.day(-6)], ['customer', t.day(-6), null]);
  });

  add('unit', '10.2 unitClass: known or unknown', async (t) => {
    const { requiring } = t.classes;
    const found = await t.api.unitClass(t.all, requiring.key);
    // By key, as a pack names the fields of its classes (design 4.1), and never by id.
    same([found?.key, found?.required], [requiring.key, [requiring.fieldKey]], 'the class');
    same(await t.api.unitClass(t.all, t.newId()), null, 'an unknown class');
  });

  add('unit', '10.2 the locks are taken before the rest, in the same change', async (t) => {
    const u = t.newId();
    const value = t.code();
    const identifiers = [{ kind: await t.identifierKind(), value, main: true }];
    await t.change(async (c, tx) => {
      await t.api.lockIdentifiers(tx, [value]);
      await t.api.lockUnits(tx, []);
      await t.api.receiveUnit(c, t.incoming(u, { identifiers }));
      await t.api.lockUnits(tx, [u]);
      const answer = await t.api.moveUnitState(c, { unitId: u, to: 'ready', source: t.source });
      same(answer.moved, true, 'the move in the same change');
    });
    same((await t.fields(u)).state, 'ready', 'the state');
  });

  add('unit', '10.2 unitsJobCtx: a job reads what no person is asked about', async (t) => {
    const u = t.newId();
    await t.take(u, { holder: t.party(1) });
    const found = await t.change((_c, tx) => {
      const job = t.api.unitsJobCtx(tx, 'the shared suite');
      return t.api.unitHoldings(job, [u]);
    });
    same(at(found, 0).party, t.party(1).party, 'the party');
  });

  add(
    'unit',
    'section 18, TIP9 readings: newest first, a late or lower one is never the last',
    async (t) => {
      const u = t.newId();
      await t.take(u);
      const read = (value: string, n: number) =>
        t.change((c) =>
          t.api.addUnitReading(c, { unitId: u, value, at: t.noon(n), source: t.source }),
        );
      same(await read('100', -9), { accepted: true, lowerThanLast: false }, 'the first');
      same(await read('150', -5), { accepted: true, lowerThanLast: false }, 'a higher one');
      // Kept and compared, but it does not become the last one: neither one that comes in late nor a lower one.
      same(await read('110', -7), { accepted: true, lowerThanLast: true }, 'a late one');
      same(Number((await t.fields(u)).usage_amount), 150, 'usage_amount after a late one');
      same(await read('120', -3), { accepted: true, lowerThanLast: true }, 'a lower one');
      same(Number((await t.fields(u)).usage_amount), 150, 'usage_amount after a lower one');
      const { measure } = (await t.api.unitClass(t.all, t.classes.plain)) ?? {};
      same((await t.fields(u)).usage_measure, measure, 'usage_measure');
      const list = await t.api.unitReadings(t.all, u, {});
      same([...new Set(list.map((r) => r.measure))], [measure], 'the measure of the readings');
      same(
        list.map((r) => [Number(r.amount), r.at.toISOString()]),
        [
          [120, t.noon(-3).toISOString()],
          [150, t.noon(-5).toISOString()],
          [110, t.noon(-7).toISOString()],
          [100, t.noon(-9).toISOString()],
        ],
        'unitReadings',
      );
      same((await t.api.unitReadings(t.all, u, { from: t.noon(-6) })).length, 2, 'from a time on');
      const hidden = t.ctx({ hidden: ['usage_amount'] });
      same(await t.api.unitReadings(hidden, u, {}), [], 'to whom it is hidden');
    },
  );

  add('unit', '10.2 the use in the profile of a unit that comes is a reading', async (t) => {
    const u = t.newId();
    const usage = { value: '250', at: t.noon(-21).toISOString() };
    await t.take(u, { profile: { classKey: t.classes.plain, usage } });
    same(Number((await t.fields(u)).usage_amount), 250, 'usage_amount');
    const list = await t.api.unitReadings(t.all, u, {});
    same(
      list.map((r) => [Number(r.amount), r.at.toISOString()]),
      [[250, usage.at]],
      'unitReadings',
    );
  });

  add('unit', 'TIP9 no_measure and reading_invalid', async (t) => {
    const [u, v] = [t.newId(), t.newId()];
    await t.take(u, { profile: { classKey: t.classes.withoutMeasure } });
    await t.take(v);
    const read = (unitId: string, value: string) => (c: H['change']) =>
      t.api.addUnitReading(c, { unitId, value, at: t.noon(-3), source: t.source });
    await t.refused('no_measure', u, read(u, '100'));
    // At most 12 digits before the point.
    await t.refused('reading_invalid', v, read(v, '1234567890123'));
  });

  add('unit', 'D16 hidden: the party of a holding, the holdings, the identifiers', async (t) => {
    const [his, ours] = [t.newId(), t.newId()];
    const identifier = t.code();
    const identifiers = [{ kind: await t.identifierKind(), value: identifier, main: true }];
    await t.take(his, { holder: t.party(1), identifiers });
    await t.take(ours);
    const party = async (u: string, hidden: string[]) => {
      const holding = at(await t.api.unitHoldings(t.ctx({ hidden }), [u]), 0);
      return 'party' in holding ? holding.party : 'absent';
    };
    same(await party(his, []), t.party(1).party, 'the party');
    same(await party(ours, []), null, 'the party of a holding of ours');
    // TIP9: both fields are needed, and it is absent alike for every unit.
    for (const hidden of [['holder_person'], ['holder_company']]) {
      for (const u of [his, ours]) same(await party(u, hidden), 'absent', `without ${hidden}`);
      const ctx = t.ctx({ hidden });
      const unknown = { kind: 'unknown' };
      same(await t.api.unitHolder(ctx, his, t.noon(-1)), unknown, `unitHolder without ${hidden}`);
      const many = await t.api.unitHolders(ctx, [his], t.noon(-1));
      same(many.get(his), unknown, `unitHolders without ${hidden}`);
    }
    const noHolding = t.ctx({ hidden: ['holding'] });
    same(await t.api.unitHoldings(noHolding, [his]), [], 'without holding');
    same(await t.api.unitHolder(noHolding, his, t.noon(-1)), { kind: 'unknown' }, 'unitHolder');
    const noIdentifier = t.ctx({ hidden: ['identifier'] });
    same((await t.api.findUnits(t.all, { identifier })).length, 1, 'findUnits');
    same(await t.api.findUnits(noIdentifier, { identifier }), [], 'without identifier');
  });

  add('money', '10.2 hidden: a price is absent, and null where there is none', async (t) => {
    const u = t.newId();
    await t.take(u);
    await t.openSale(u, t.day(-15));
    await t.go(u, 'for_sale');
    const prices = async (hidden: string[]) => {
      const period = at(await t.api.unitSales(t.ctx({ hidden }), [u]), 0, 'period');
      return (['salePrice', 'firstPrice', 'lastPrice'] as const).map((k) =>
        k in period ? period[k] : 'absent',
      );
    };
    same(await prices([]), [null, null, null], 'on sale without a price');
    same(await prices(['sale_price']), ['absent', null, null], 'no price, without sale_price');
    same(await prices(['asked_price']), [null, 'absent', 'absent'], 'without asked_price');
    // The first price asked and the last one, not what it was sold for.
    await t.setAskedPrice(u, t.money(1000));
    await t.setAskedPrice(u, t.money(950));
    same(await prices([]), [null, t.money(1000), t.money(950)], 'the first and the last price');
    await t.go(u, 'sold');
    await t.closeSale(u, t.day(-5), { price: t.money(900) });
    same((await prices([]))[0], t.money(900), 'sold');
    same(
      await prices(['sale_price']),
      ['absent', t.money(1000), t.money(950)],
      'sold, without sale_price',
    );
    const noPeriods = t.ctx({ hidden: ['for_sale_since'] });
    same(await t.api.unitSales(noPeriods, [u]), [], 'without for_sale_since');
  });

  add('money', '10.2 hidden: the costs, and the margin that could be worked out', async (t) => {
    const { unitId: sold } = await t.soldUnit();
    const asked = t.newId();
    await t.take(asked);
    await t.setAskedPrice(asked, t.money(5000));
    const margin = async (u: string, field: string) =>
      (await t.api.unitMargin(t.ctx({ hidden: [field] }), u)) === null;
    same(await margin(sold, 'cost_total'), true, 'the margin without cost_total');
    same(await margin(sold, 'sale_price'), true, 'the margin of a sale without sale_price');
    same(await margin(asked, 'asked_price'), true, 'the margin without asked_price');
    same(await margin(asked, 'cost_total'), true, 'the asked margin without cost_total');
    const noCosts = t.ctx({ hidden: ['cost_total'] });
    same(await t.api.unitCostEntries(noCosts, [sold]), [], 'the entries');
    same(
      [t.api.canSeeUnitCosts(t.all), t.api.canSeeUnitCosts(noCosts)],
      [true, false],
      'canSeeUnitCosts',
    );
  });

  // Holds

  add('checks', 'D23 a hold stops the four states, and not the others', async (t) => {
    const u = t.newId();
    await t.take(u);
    const { id: holdId } = await t.change((c) =>
      t.api.placeUnitHold(c, { unitId: u, reasonKey: 'other', text: 'to be looked at' }),
    );
    same((await t.fields(u)).on_hold, true, 'on_hold');
    same((await t.events('unit.hold.opened', u)).length, 1, 'unit.hold.opened');
    for (const to of ['for_sale', 'reserved', 'sold'] as const) {
      const answer = await t.quiet(u, () => t.ask(u, to));
      same(answer, { moved: false, reason: 'on_hold', from: 'received' }, `the move to ${to}`);
    }
    await t.go(u, 'in_preparation', 'ready');
    await t.decideHold(holdId);
    same((await t.fields(u)).on_hold ?? false, false, 'on_hold after the decision');
    same(
      (await t.events('unit.hold.decided', u)).map((e) => e.payload),
      [{ unitId: u, holdId }],
      'unit.hold.decided',
    );
    await t.go(u, 'for_sale', 'reserved', 'sold');
  });

  add('checks', 'D23 a hold stops the delivery and the sale of one on sale', async (t) => {
    const [sold, onSale] = [t.newId(), t.newId()];
    await t.take(sold);
    await t.go(sold, 'sold');
    await t.take(onSale);
    await t.go(onSale, 'for_sale');
    const hold = (unitId: string) =>
      t.change((c) => t.api.placeUnitHold(c, { unitId, reasonKey: 'other' }));
    const first = await hold(sold);
    await hold(onSale);
    const answer = await t.quiet(sold, () => t.ask(sold, 'delivered'));
    same(answer, { moved: false, reason: 'on_hold', from: 'sold' }, 'the delivery');
    same(
      await t.api.unitForSale(t.all, onSale),
      { forSale: false, arrived: true, reason: 'on_hold' },
      'unitForSale',
    );
    await t.decideHold(first.id);
    await t.go(sold, 'delivered');
  });

  add('checks', 'D23 a hold stops while one of two is open', async (t) => {
    // Whichever of the two is decided first.
    for (const firstDecided of [0, 1]) {
      const u = t.newId();
      await t.take(u);
      const place = () =>
        t.change((c) => t.api.placeUnitHold(c, { unitId: u, reasonKey: 'other' }));
      const ids = [(await place()).id, (await place()).id];
      await t.decideHold(at(ids, firstDecided));
      same((await t.fields(u)).on_hold, true, 'on_hold while one is open');
      const answer = await t.quiet(u, () => t.ask(u, 'for_sale'));
      same(answer, { moved: false, reason: 'on_hold', from: 'received' }, 'the move to for_sale');
      await t.decideHold(at(ids, 1 - firstDecided));
      same((await t.fields(u)).on_hold ?? false, false, 'on_hold after both');
      await t.go(u, 'for_sale');
    }
  });

  add('checks', 'TIP9 back under a hold does not land in for_sale', async (t) => {
    const u = t.newId();
    await t.take(u);
    await t.go(u, 'ready', 'for_sale', 'reserved');
    const { id } = await t.change((c) => t.api.placeUnitHold(c, { unitId: u, reasonKey: 'other' }));
    await t.go(u, 'back');
    same((await t.fields(u)).state, 'ready', 'the last state before it was on sale');
    await t.decideHold(id);
    await t.go(u, 'for_sale');
  });
}
