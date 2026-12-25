// How a unit comes in, is ordered and changes hands: each `how`, each refusal, and an order called off.
import type { UnitsHandles } from '../../api.ts';
import { type Add, at, holds, same } from './desk.ts';

export function coming<H extends UnitsHandles>(add: Add<H>): void {
  add('unit', '10.2 intake: a unit we did not have', async (t) => {
    const u = t.newId();
    const { holdingId, how } = await t.take(u);
    same(how, 'intake', 'how');
    const here = t.day(-20);
    await t.place(u, 'received', 'own', { received: here, stock: here, acquired: here });
    const f = await t.fields(u);
    same(
      [f.holding_id, f.holder_person, f.holder_company, f.branch, f.class],
      [holdingId, null, null, t.branches[0], t.classes.plain],
      'holding_id, the holder, branch and class',
    );
    holds(typeof f.state_since === 'string' || f.state_since instanceof Date, 'state_since is set');
    same(at(await t.held(u, ['own', here, null]), 0).receivedOn, here, 'the copy of the holding');
    same(
      (await t.events('unit.received', u)).map((e) => e.payload),
      [{ unitId: u, classKey: t.classes.plain, orgUnitId: t.branches[0], how: 'intake' }],
      'unit.received',
    );
  });

  add('unit', '3.2 an empty title is made from maker, model, variant and year', async (t) => {
    const u = t.newId();
    const profile = { classKey: t.classes.plain, maker: 'Maker', model: 'M7', variant: 'Long' };
    await t.take(u, { profile: { ...profile, modelYear: 2019 } });
    const title = String((await t.fields(u)).title);
    for (const part of ['Maker', 'M7', 'Long', '2019']) {
      holds(title.includes(part), `the title "${title}" has "${part}"`);
    }
  });

  add('unit', 'D19 intake: a unit of a customer, one to store and a consigned one', async (t) => {
    for (const kind of ['customer', 'stored', 'consigned'] as const) {
      const u = t.newId();
      await t.take(u, { holder: t.party(1, kind) });
      // Only what is ours is in stock; a consigned one has the days of a holding (3.2).
      const acquired = kind === 'consigned' ? { acquired: t.day(-20) } : {};
      await t.place(u, 'received', kind, { received: t.day(-20), ...acquired });
      const f = await t.fields(u);
      same(
        [f.holder_person, f.holder_company].filter((x) => x !== null).length,
        1,
        `the holder of a unit that is ${kind}`,
      );
      same(at(await t.holdings(u), 0).party, t.party(1).party, 'the party of the holding');
    }
  });

  add('unit', '10.2 intake: one that is here in a customer’s name changes hands', async (t) => {
    const u = t.newId();
    await t.take(u, { holder: t.party(1) });
    await t.go(u, 'in_preparation');
    const { how } = await t.take(u, { onDate: t.day(-5) });
    same(how, 'intake', 'how');
    await t.held(u, ['customer', t.day(-20), t.day(-5)], ['own', t.day(-5), null]);
    await t.came(u, 'intake', 'intake');
  });

  add('unit', 'TIP9 intake: one that is here and sold, and is bought, is received', async (t) => {
    const u = t.newId();
    await t.take(u, { holder: t.party(1, 'consigned') });
    await t.go(u, 'sold');
    same((await t.take(u, { onDate: t.day(-5) })).how, 'intake', 'how');
    await t.place(u, 'received', 'own', {
      received: t.day(-20),
      stock: t.day(-5),
      acquired: t.day(-5),
    });
  });

  add('unit', '10.2 arrival: an ordered unit keeps its holding', async (t) => {
    const u = t.newId();
    const ordered = await t.order(u);
    const came = await t.take(u, { onDate: t.day(-2) });
    same([came.how, came.holdingId], ['arrival', ordered.holdingId], 'the answer');
    await t.place(u, 'received', 'own', {
      received: t.day(-2),
      stock: t.day(-2),
      acquired: t.day(-10),
    });
    const holding = at(await t.held(u, ['own', t.day(-10), null]), 0);
    same(holding.receivedOn, t.day(-2), 'the copy of the holding');
    await t.came(u, 'arrival');
  });

  for (const state of ['for_sale', 'reserved', 'sold'] as const) {
    add('unit', `10.2 arrival: a unit that is ${state} keeps its state`, async (t) => {
      const u = t.newId();
      await t.order(u);
      await t.go(u, state);
      same((await t.take(u, { onDate: t.day(-2) })).how, 'arrival', 'how');
      await t.place(u, state, 'own', {
        received: t.day(-2),
        stock: t.day(-2),
        acquired: t.day(-10),
      });
      await t.came(u, 'arrival');
    });
  }

  add('unit', '10.2 return: a known unit keeps its class and fields', async (t) => {
    const u = t.newId();
    const profile = { classKey: t.classes.plain, title: 'As it was', maker: 'Maker' };
    await t.take(u, { profile });
    await t.go(u, 'sold', 'delivered');
    await t.pass(u, t.party(1), t.day(-8));
    const back = await t.take(u, {
      onDate: t.day(-4),
      profile: { classKey: t.classes.withoutMeasure, title: 'Another', maker: 'Another' },
    });
    same(back.how, 'return', 'how');
    const f = await t.fields(u);
    same([f.class, f.title, f.maker], [t.classes.plain, 'As it was', 'Maker'], 'the profile');
    await t.came(u, 'intake', 'return');
  });

  add('unit', '10.2 already_ours: receiveUnit of a unit that is ours and here', async (t) => {
    const u = t.newId();
    await t.take(u);
    await t.refused('already_ours', u, (c) => t.api.receiveUnit(c, t.incoming(u)));
  });

  add('unit', '10.2 other_holder: an ordered unit that comes for somebody else', async (t) => {
    const u = t.newId();
    await t.order(u);
    const onDate = t.day(-2);
    await t.refused('other_holder', u, (c) =>
      t.api.receiveUnit(c, t.incoming(u, { onDate, holder: t.party(1) })),
    );
    await t.refused('other_holder', u, (c) =>
      t.api.receiveUnit(c, t.incoming(u, { onDate, legalEntityId: t.legalEntities[1] })),
    );
    // The holder first, then it arrives.
    await t.pass(u, 'own', t.day(-3), t.legalEntities[1]);
    const came = await t.take(u, { onDate, legalEntityId: t.legalEntities[1] });
    same(came.how, 'arrival', 'how, after the holder was changed');
  });

  add('unit', 'TIP9 is_here: a unit that is here under the very holder asked', async (t) => {
    const u = t.newId();
    await t.take(u, { holder: t.party(1) });
    await t.refused('is_here', u, (c) =>
      t.api.receiveUnit(c, t.incoming(u, { holder: t.party(1), onDate: t.day(-2) })),
    );
  });

  add('unit', 'D18 identifier_taken: a value in use, however it is written', async (t) => {
    const [first, second, third] = [t.newId(), t.newId(), t.newId()];
    const kind = await t.identifierKind();
    const serial = (value: string) => ({ identifiers: [{ kind, value, main: true }] });
    const code = t.code();
    await t.take(first, serial(`ab-${code.toLowerCase()} c`));
    same((await t.fields(first)).identifier !== null, true, 'the main identifier is on the unit');
    const found = await t.api.findUnits(t.all, { identifier: `AB${code}C` });
    same(
      found.map((f) => [f.id, f.kind, f.released]),
      [[first, kind, false]],
      'findUnits',
    );
    await t.refused('identifier_taken', first, (c) =>
      t.api.receiveUnit(c, t.incoming(second, serial(`AB ${code}-C`))),
    );
    await t.refused('identifier_taken', first, (c) =>
      t.api.orderUnit(c, t.ordering(third, serial(`ab${code.toLowerCase()}c`))),
    );
    same([await t.exists(second), await t.exists(third)], [false, false], 'a unit was made');
  });

  add(
    'unit',
    'TIP9 identifier_too_long: refused when written, nothing when searched',
    async (t) => {
      const u = t.newId();
      const [kind, value] = [await t.identifierKind(), 'A'.repeat(65)];
      await t.refused('identifier_too_long', u, (c) =>
        t.api.receiveUnit(c, t.incoming(u, { identifiers: [{ kind, value }] })),
      );
      same(await t.api.findUnits(t.all, { identifier: value }), [], 'findUnits');
    },
  );

  add('unit', '10.2 day_before_last: a holding never begins before the last one', async (t) => {
    const u = t.newId();
    await t.take(u, { holder: t.party(1) });
    const onDate = t.day(-25);
    await t.refused('day_before_last', u, (c) => t.api.receiveUnit(c, t.incoming(u, { onDate })));
    // TIP9: also when the holder stays the same.
    for (const to of ['own', t.party(1)] as const) {
      await t.refused('day_before_last', u, (c) =>
        t.api.changeUnitHolder(c, { unitId: u, to, onDate, source: t.source, key: t.newId() }),
      );
    }
  });

  add(
    'unit',
    '3.2 holding_overlap: a holding never begins inside one that has ended',
    async (t) => {
      const u = t.newId();
      await t.take(u);
      await t.pass(u, null, t.day(-3));
      const onDate = t.day(-10);
      await t.refused('holding_overlap', u, (c) => t.api.receiveUnit(c, t.incoming(u, { onDate })));
      await t.refused('holding_overlap', u, (c) => t.api.orderUnit(c, t.ordering(u, { onDate })));
    },
  );

  add('unit', 'D26 existing stock: state, holder, days, identifier and event', async (t) => {
    const [kind, value] = [await t.identifierKind(), t.code()];
    const row = (n: number) => ({
      row: n,
      profile: { classKey: t.classes.plain, title: `Row ${n}` },
      identifiers: [{ kind, value: `${value}${n}`, main: true }],
      branchId: t.branches[0],
      legalEntityId: t.legalEntities[0],
      holder: 'own' as const,
      acquiredOn: t.day(-30),
    });
    const answers = await t.api.bringInUnits(t.all, {
      commandId: t.newId(),
      units: [
        { ...row(1), state: 'expected' },
        { ...row(2), state: 'ready', receivedOn: t.day(-28) },
        // Received on the day it was acquired, and today: neither is too early nor to come.
        {
          ...row(3),
          state: 'received',
          holder: t.party(1),
          acquiredOn: t.day(0),
          receivedOn: t.day(0),
        },
        // Its identifier is in use by then.
        { ...row(4), identifiers: row(2).identifiers, state: 'expected' },
      ],
    });
    same(
      answers.map((a) => [a.row, a.unitId !== undefined, (a.issues?.length ?? 0) > 0]),
      [
        [1, true, false],
        [2, true, false],
        [3, true, false],
        [4, false, true],
      ],
      'the answers',
    );
    const [away = '', ours = '', his = ''] = answers.map((a) => a.unitId);
    await t.place(away, 'expected', 'own', { acquired: t.day(-30) });
    await t.place(ours, 'ready', 'own', {
      received: t.day(-28),
      stock: t.day(-28),
      acquired: t.day(-30),
    });
    await t.place(his, 'received', 'customer', { received: t.day(0) });
    await t.came(away);
    await t.came(ours, 'import');
    await t.came(his, 'import');
    const found = await t.api.findUnits(t.all, { identifier: `${value}2` });
    same(
      found.map((f) => [f.id, f.kind]),
      [[ours, kind]],
      'findUnits',
    );
  });

  add('unit', '10.2 orderUnit: a new unit is on its way', async (t) => {
    const u = t.newId();
    await t.order(u, { expectedOn: t.day(9) });
    await t.place(u, 'expected', 'own', { acquired: t.day(-10) });
    const f = await t.fields(u);
    same(
      [f.expected_on, f.class, f.title, f.branch, f.legal_entity],
      [t.day(9), t.classes.plain, 'A unit', t.branches[0], t.legalEntities[0]],
      'expected_on, class, title, branch and legal_entity',
    );
    same(at(await t.held(u, ['own', t.day(-10), null]), 0).receivedOn, null, 'receivedOn');
    await t.came(u);
  });

  add('unit', '10.2 orderUnit: one that is consigned', async (t) => {
    const u = t.newId();
    const holder = { kind: 'consigned' as const, party: t.party(1).party };
    await t.order(u, { holder });
    await t.place(u, 'expected', 'consigned', { acquired: t.day(-10) });
    same((await t.take(u, { holder, onDate: t.day(-1) })).how, 'arrival', 'how');
    await t.place(u, 'received', 'consigned', { received: t.day(-1), acquired: t.day(-10) });
  });

  add('unit', '10.2 orderUnit: a unit we sold is ordered again, and comes', async (t) => {
    const u = t.newId();
    await t.take(u, { onDate: t.day(-30), profile: { classKey: t.classes.plain, title: 'Old' } });
    await t.go(u, 'sold', 'delivered');
    await t.pass(u, t.party(1), t.day(-20));
    await t.order(u, { expectedOn: t.day(3) });
    await t.held(
      u,
      ['own', t.day(-30), t.day(-20)],
      ['customer', t.day(-20), t.day(-10)],
      ['own', t.day(-10), null],
    );
    await t.place(u, 'expected', 'own', { acquired: t.day(-10) });
    const f = await t.fields(u);
    same([f.title, f.expected_on], ['Old', t.day(3)], 'title and expected_on');
    await t.came(u, 'intake');
    same((await t.take(u, { onDate: t.day(-1) })).how, 'arrival', 'how');
    await t.came(u, 'intake', 'arrival');
  });

  add('unit', '10.2 orderUnit: an archived unit is ordered again', async (t) => {
    const u = t.newId();
    await t.take(u);
    await t.go(u, 'archived');
    await t.order(u, { onDate: t.day(0) });
    await t.held(u, ['own', t.day(-20), t.day(0)], ['own', t.day(0), null]);
    await t.place(u, 'expected', 'own', { acquired: t.day(0) });
  });

  add('unit', '10.2 orderUnit refused: already_ours, here and on its way', async (t) => {
    const [here, coming] = [t.newId(), t.newId()];
    await t.take(here);
    await t.order(coming);
    for (const u of [here, coming]) {
      await t.refused('already_ours', u, (c) =>
        t.api.orderUnit(c, t.ordering(u, { onDate: t.day(-1) })),
      );
    }
  });

  add('unit', '10.2 orderUnit refused: is_here, in a customer’s name', async (t) => {
    const u = t.newId();
    await t.take(u, { holder: t.party(1) });
    await t.refused('is_here', u, (c) => t.api.orderUnit(c, t.ordering(u)));
  });

  add('unit', 'D19 an order called off: a unit that was never here', async (t) => {
    const u = t.newId();
    await t.order(u);
    await t.go(u, 'archived');
    await t.place(u, 'archived', 'none', { acquired: t.day(-10), disposed: t.day(0), days: 0 });
    await t.held(u, ['own', t.day(-10), t.day(0)]);
    await t.came(u);
  });

  for (const kind of ['customer', 'stored'] as const) {
    add('unit', `10.2 an order called off without costs: ${kind} holds it again`, async (t) => {
      const u = t.newId();
      const his = await t.take(u, { onDate: t.day(-30), holder: t.party(1, kind) });
      await t.go(u, 'archived');
      const ours = await t.order(u);
      await t.held(u, [kind, t.day(-30), t.day(-10)], ['own', t.day(-10), null]);
      await t.go(u, 'archived');
      const list = await t.holdings(u);
      const his2 = list.find((h) => h.id === his.holdingId);
      same([his2?.to, his2?.undone], [null, false], 'his holding goes on');
      same(list.find((h) => h.id === ours.holdingId)?.undone, true, 'ours is undone');
      same(list.length, 2, 'the number of holdings');
      // An undone holding counts for nothing.
      await t.place(u, 'archived', kind);
      same((await t.fields(u)).holding_id, his.holdingId, 'holding_id');
    });

    add('money', `10.2 an order called off with costs: ${kind} gets a new holding`, async (t) => {
      const u = t.newId();
      const his = await t.take(u, { onDate: t.day(-30), holder: t.party(1, kind) });
      await t.go(u, 'archived');
      const ours = await t.order(u);
      await t.cost(u, 200, { holdingId: ours.holdingId });
      await t.go(u, 'archived');
      const list = await t.held(
        u,
        [kind, t.day(-30), t.day(-10)],
        ['own', t.day(-10), t.day(0)],
        [kind, t.day(0), null],
      );
      same([at(list, 0).id, at(list, 1).id], [his.holdingId, ours.holdingId], 'the first two');
      same(at(list, 2).party, t.party(1).party, 'the party of the new one');
      await t.place(u, 'archived', kind, {
        acquired: t.day(-10),
        disposed: t.day(0),
        days: 0,
        cost: 200,
      });
    });
  }

  add('unit', 'TIP9 an order called off after it went on to a sister entity', async (t) => {
    const u = t.newId();
    await t.take(u, { onDate: t.day(-30), holder: t.party(1) });
    await t.go(u, 'archived');
    await t.order(u);
    await t.pass(u, 'own', t.day(-5), t.legalEntities[1]);
    await t.go(u, 'archived');
    const list = await t.held(
      u,
      ['customer', t.day(-30), t.day(-10)],
      ['own', t.day(-10), t.day(-5)],
      ['own', t.day(-5), t.day(0)],
      ['customer', t.day(0), null],
    );
    same(at(list, 3).party, t.party(1).party, 'he who held it before the order');
  });

  add('unit', '10.2 an order after a delivery, before the holder was changed', async (t) => {
    const u = t.newId();
    const first = await t.take(u);
    await t.go(u, 'sold', 'delivered');
    const second = await t.order(u, { onDate: t.day(-5) });
    holds(first.holdingId !== second.holdingId, 'the order has a holding of its own');
    await t.held(u, ['own', t.day(-20), t.day(-5)], ['own', t.day(-5), null]);
    await t.place(u, 'expected', 'own', { acquired: t.day(-5) });
    // Nobody but us held it, so nobody gets it back.
    await t.go(u, 'archived');
    await t.held(u, ['own', t.day(-20), t.day(-5)], ['own', t.day(-5), t.day(0)]);
    await t.place(u, 'archived', 'none', { acquired: t.day(-5), disposed: t.day(0), days: 0 });
  });

  add('unit', 'D19 changeUnitHolder: a unit that is here passes to somebody else', async (t) => {
    const u = t.newId();
    await t.take(u);
    const { holdingId } = await t.pass(u, t.party(1), t.day(-4));
    const list = await t.held(u, ['own', t.day(-20), t.day(-4)], ['customer', t.day(-4), null]);
    same(at(list, 1).id, holdingId, 'the holding of the answer');
    await t.place(u, 'received', 'customer', {
      received: t.day(-20),
      acquired: t.day(-20),
      disposed: t.day(-4),
      days: 16,
    });
    same(
      (await t.events('unit.holder.changed', u)).at(-1)?.payload,
      { unitId: u, holdingId },
      'unit.holder.changed',
    );
    await t.came(u, 'intake');
  });

  add('unit', 'TIP9 changeUnitHolder: the holder it has writes nothing', async (t) => {
    const u = t.newId();
    const { holdingId } = await t.take(u, { holder: t.party(1) });
    const answer = await t.quiet(u, () => t.pass(u, t.party(1), t.day(-4)));
    same(answer.holdingId, holdingId, 'the holding of the answer');
  });

  add('unit', 'D21 changeUnitHolder: to another legal entity of ours', async (t) => {
    const u = t.newId();
    const first = await t.take(u);
    const { holdingId } = await t.pass(u, 'own', t.day(-4), t.legalEntities[1]);
    holds(holdingId !== first.holdingId, 'the other entity has a holding of its own');
    await t.place(u, 'received', 'own', {
      received: t.day(-20),
      stock: t.day(-4),
      acquired: t.day(-4),
    });
    const list = await t.held(u, ['own', t.day(-20), t.day(-4)], ['own', t.day(-4), null]);
    same(
      list.map((h) => h.legalEntityId),
      [...t.legalEntities],
      'the legal entities of the holdings',
    );
    same((await t.fields(u)).legal_entity, t.legalEntities[1], 'legal_entity');
  });
}
