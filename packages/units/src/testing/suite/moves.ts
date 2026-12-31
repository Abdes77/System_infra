// What `moveUnitState` answers a module: the table of 3.2, each reason of 10.2 and section 18, and `back`.
import type { UnitsHandles } from '../../api.ts';
import { UNIT_STATES, type UnitState } from '../../types.ts';
import { type Add, type Desk, holds, same } from './desk.ts';

/** The moves a module may ask for (3.2): without those only a person or `orderUnit` makes. */
const MODULE_MOVES: Record<Exclude<UnitState, 'archived'>, readonly UnitState[]> = {
  expected: ['received', 'for_sale', 'reserved', 'sold', 'archived'],
  received: ['in_preparation', 'ready', 'for_sale', 'reserved', 'sold', 'archived'],
  in_preparation: ['ready', 'received', 'for_sale', 'reserved', 'sold', 'archived'],
  ready: ['for_sale', 'reserved', 'sold', 'in_preparation', 'archived'],
  for_sale: ['reserved', 'sold', 'archived'],
  reserved: ['sold', 'for_sale'],
  sold: ['delivered'],
  delivered: ['received', 'archived'],
};
const ON_SALE: readonly UnitState[] = ['for_sale', 'reserved', 'sold'];

/** A unit of ours in this state; only one that is `expected` is not here. */
async function unitIn<H extends UnitsHandles>(t: Desk<H>, state: UnitState): Promise<string> {
  const u = t.newId();
  if (state === 'expected') {
    await t.order(u);
    return u;
  }
  await t.take(u);
  if (state === 'delivered') await t.go(u, 'sold', 'delivered');
  else if (state !== 'received') await t.go(u, state);
  return u;
}

export function moves<H extends UnitsHandles>(add: Add<H>): void {
  for (const [name, allowed] of Object.entries(MODULE_MOVES)) {
    const from = name as keyof typeof MODULE_MOVES;
    add('unit', `3.2 the moves a module may make from ${from}`, async (t) => {
      let u = await unitIn(t, from);
      for (const to of UNIT_STATES) {
        if (allowed.includes(to)) {
          const before = (await t.events('unit.state.changed', u)).length;
          same(await t.ask(u, to), { moved: true, reason: null, from }, `${from} to ${to}`);
          same((await t.fields(u)).state, to, 'the state');
          const events = (await t.events('unit.state.changed', u)).slice(before);
          same(
            events.map((e) => e.payload),
            [{ unitId: u, from, to }],
            'unit.state.changed',
          );
          u = await unitIn(t, from);
          continue;
        }
        const answer = await t.quiet(u, () => t.ask(u, to));
        same([answer.moved, answer.from], [false, from], `${from} to ${to}`);
        const stays = ON_SALE.includes(from) && (to === 'in_preparation' || to === 'ready');
        // An `expected` unit cannot be delivered for two reasons; the design does not say which is told.
        if (from === 'expected' && to === 'delivered') continue;
        same(
          answer.reason,
          to === from ? 'same' : stays ? 'stays' : 'not_allowed',
          `the reason, ${from} to ${to}`,
        );
      }
      // There is a way back from a reservation and a sale only.
      if (from !== 'reserved' && from !== 'sold') {
        const answer = await t.quiet(u, () => t.ask(u, 'back'));
        same(answer, { moved: false, reason: 'not_allowed', from }, `back from ${from}`);
      }
    });
  }

  add('unit', '3.2 not_ours: a unit of a customer is not sold', async (t) => {
    const u = t.newId();
    await t.take(u, { holder: t.party(1) });
    for (const to of ON_SALE) {
      const answer = await t.quiet(u, () => t.ask(u, to));
      same(answer, { moved: false, reason: 'not_ours', from: 'received' }, `the move to ${to}`);
    }
  });

  add('unit', '3.2 a consigned unit is sold like one of ours', async (t) => {
    const u = t.newId();
    await t.take(u, { holder: t.party(1, 'consigned') });
    await t.go(u, 'for_sale', 'reserved', 'sold', 'delivered');
  });

  add('unit', '3.2 not_arrived: a unit that is not here is not delivered', async (t) => {
    const u = t.newId();
    await t.order(u);
    await t.go(u, 'sold');
    const answer = await t.quiet(u, () => t.ask(u, 'delivered'));
    same(answer, { moved: false, reason: 'not_arrived', from: 'sold' }, 'before it came');
    await t.take(u, { onDate: t.day(-1) });
    await t.go(u, 'delivered');
  });

  add('unit', 'section 18 other_state: onlyFrom', async (t) => {
    const u = t.newId();
    await t.take(u);
    const answer = await t.quiet(u, () => t.ask(u, 'ready', ['in_preparation', 'expected']));
    same(answer, { moved: false, reason: 'other_state', from: 'received' }, 'from another state');
    same(
      await t.ask(u, 'ready', ['in_preparation', 'received']),
      { moved: true, reason: null, from: 'received' },
      'from one of them',
    );
  });

  add('unit', 'section 18 fields_missing: a class that requires a field', async (t) => {
    const { key: classKey, field, fieldKey } = t.classes.requiring;
    const [empty, filled] = [t.newId(), t.newId()];
    await t.take(empty, { profile: { classKey } });
    for (const to of ['ready', 'for_sale'] as const) {
      const answer = await t.quiet(empty, () => t.ask(empty, to));
      same(
        answer,
        { moved: false, reason: 'fields_missing', from: 'received', missing: [fieldKey] },
        `the move to ${to}`,
      );
    }
    // It is asked for `ready` and `for_sale` only.
    await t.go(empty, 'in_preparation', 'sold');
    await t.take(filled, { profile: { classKey, fields: { [field]: 'given' } } });
    await t.go(filled, 'ready', 'for_sale');
  });

  add('unit', '3.2 back: the state before the reservation or the sale', async (t) => {
    const [a, b, c] = [t.newId(), t.newId(), t.newId()];
    await t.take(a);
    await t.go(a, 'ready', 'reserved');
    same(await t.ask(a, 'back'), { moved: true, reason: null, from: 'reserved' }, 'the answer');
    same((await t.fields(a)).state, 'ready', 'back from reserved');
    await t.take(b);
    await t.go(b, 'for_sale', 'sold', 'back');
    same((await t.fields(b)).state, 'for_sale', 'back from sold');
    // TIP9: a sale that fell through leaves no buyer.
    await t.take(c);
    await t.go(c, 'in_preparation', 'reserved', 'sold', 'back');
    same((await t.fields(c)).state, 'in_preparation', 'back from sold, past the reservation');
  });

  add('unit', '3.2 back: a unit that has come meanwhile goes to received', async (t) => {
    const [away, here] = [t.newId(), t.newId()];
    for (const u of [away, here]) {
      await t.order(u);
      await t.go(u, 'reserved');
    }
    await t.take(here, { onDate: t.day(-1) });
    await t.go(here, 'back');
    await t.go(away, 'back');
    same((await t.fields(here)).state, 'received', 'the one that came');
    same((await t.fields(away)).state, 'expected', 'the one that did not');
    // It came in once, with its arrival.
    await t.came(here, 'arrival');
    same((await t.fields(here)).received_on, t.day(-1), 'received_on');
  });

  add('unit', '3.2 back from sold is refused once the holder has changed', async (t) => {
    const u = t.newId();
    await t.take(u);
    await t.go(u, 'sold');
    await t.pass(u, t.party(1), t.day(-2));
    const answer = await t.quiet(u, () => t.ask(u, 'back'));
    same([answer.moved, answer.from], [false, 'sold'], 'the answer');
  });

  for (const [saleOwner, how] of [
    [true, 'on'],
    [false, 'off'],
  ] as const) {
    add(
      'unit',
      `D20a sale_has_owner is never told to a module, the owner ${how}`,
      async (t) => {
        const [u, v] = [t.newId(), t.newId()];
        await t.take(u);
        await t.go(u, 'for_sale', 'reserved', 'back', 'reserved', 'sold', 'back', 'sold');
        await t.pass(u, t.party(1), t.day(-3));
        await t.go(u, 'delivered');
        await t.take(v);
        await t.go(v, 'sold');
        await t.pass(v, null, t.day(-3));
        same((await t.fields(v)).holding, 'none', 'holding');
      },
      { saleOwner },
    );
  }

  add('unit', '10.2 unitForSale: the state, whether it came, and why not', async (t) => {
    const [u, away] = [t.newId(), t.newId()];
    const ask = (id: string) => t.api.unitForSale(t.all, id);
    await t.take(u);
    same(await ask(u), { forSale: false, arrived: true, reason: 'state' }, 'received');
    await t.go(u, 'for_sale');
    same(await ask(u), { forSale: true, arrived: true, reason: null }, 'on sale and here');
    await t.order(away);
    await t.go(away, 'for_sale');
    same(await ask(away), { forSale: true, arrived: false, reason: null }, 'before it came');
    const none = await ask(t.newId());
    same([none.forSale, none.reason], [false, 'not_found'], 'a unit there is not');
  });

  add('unit', '10.2 unit.branch.changed: moveUnitToBranch', async (t) => {
    const u = t.newId();
    await t.take(u);
    const move = () =>
      t.change((c) =>
        t.api.moveUnitToBranch(c, {
          unitId: u,
          orgUnitId: t.branches[1],
          at: t.noon(-1),
          source: t.source,
        }),
      );
    same(await move(), { moved: true }, 'the answer');
    same(await t.quiet(u, move), { moved: false }, 'the answer when it is there already');
    same((await t.fields(u)).branch, t.branches[1], 'branch');
    same(
      (await t.events('unit.branch.changed', u)).map((e) => e.payload),
      [{ unitId: u, from: t.branches[0], to: t.branches[1] }],
      'unit.branch.changed',
    );
    holds((await t.fields(u)).state === 'received', 'the state stays');
  });
}
