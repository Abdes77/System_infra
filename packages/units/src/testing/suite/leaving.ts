// Leaving and coming back. Each case compares state, holding, received_on, in_stock_since, acquired_on,
// disposed_on and days_held after each step; the same life with costs on it is a second case, `money`, that
// compares cost_total too. Then the lives with `undoesSale` (D19), which need a sale and are `money` alone.
import type { UnitsHandles } from '../../api.ts';
import { type Add, at, type Desk, same } from './desk.ts';

export function leaving<H extends UnitsHandles>(add: Add<H>): void {
  const life = (name: string, work: (t: Desk<H>) => Promise<void>) => {
    add('unit', name, work);
    add('money', `${name}, with its costs`, work);
  };

  life('D19 delivered, then handed to the buyer', async (t) => {
    const u = t.newId();
    const { holdingId } = await t.take(u);
    await t.spend(u, holdingId, 1000);
    const acquired = t.day(-20);
    await t.place(u, 'received', 'own', {
      received: acquired,
      stock: acquired,
      acquired,
      cost: 1000,
    });
    await t.go(u, 'sold', 'delivered');
    // Ours on paper and no longer here.
    await t.place(u, 'delivered', 'own', { acquired, cost: 1000 });
    await t.pass(u, t.party(1), t.day(-2));
    await t.place(u, 'delivered', 'customer', {
      acquired,
      disposed: t.day(-2),
      days: 18,
      cost: 1000,
    });
    await t.came(u, 'intake');
  });

  life('10.2 delivered and back, before the holder was changed', async (t) => {
    const u = t.newId();
    const { holdingId } = await t.take(u);
    await t.spend(u, holdingId, 1000);
    await t.go(u, 'sold', 'delivered');
    const back = await t.take(u, { onDate: t.day(-1) });
    same([back.how, back.holdingId], ['return', holdingId], 'the answer');
    await t.place(u, 'received', 'own', {
      received: t.day(-1),
      stock: t.day(-1),
      acquired: t.day(-20),
      cost: 1000,
    });
    // The holding keeps its copy of the day the unit came (TIP9), and days_held counts from it (D19).
    same(at(await t.held(u, ['own', t.day(-20), null]), 0).receivedOn, t.day(-20), 'receivedOn');
    await t.came(u, 'intake', 'return');
    await t.pass(u, t.party(1), t.day(0));
    await t.place(u, 'received', 'customer', {
      received: t.day(-1),
      acquired: t.day(-20),
      disposed: t.day(0),
      days: 20,
      cost: 1000,
    });
  });

  life('10.2 delivered and bought back from the buyer', async (t) => {
    const u = t.newId();
    const { holdingId } = await t.take(u);
    await t.spend(u, holdingId, 1000);
    await t.go(u, 'sold', 'delivered');
    await t.pass(u, t.party(1), t.day(-4));
    const back = await t.take(u, { onDate: t.day(-1) });
    same(back.how, 'return', 'how');
    // A new holding, whose costs begin at zero.
    await t.place(u, 'received', 'own', {
      received: t.day(-1),
      stock: t.day(-1),
      acquired: t.day(-1),
    });
    await t.held(
      u,
      ['own', t.day(-20), t.day(-4)],
      ['customer', t.day(-4), t.day(-1)],
      ['own', t.day(-1), null],
    );
    await t.came(u, 'intake', 'return');
  });

  life('10.2 delivered, and here again in the buyer’s name', async (t) => {
    const u = t.newId();
    const { holdingId } = await t.take(u);
    await t.spend(u, holdingId, 1000);
    await t.go(u, 'sold', 'delivered');
    const his = await t.pass(u, t.party(1), t.day(-4));
    const back = await t.take(u, { holder: t.party(1), onDate: t.day(-1) });
    same([back.how, back.holdingId], ['return', his.holdingId], 'the answer');
    await t.place(u, 'received', 'customer', {
      received: t.day(-1),
      acquired: t.day(-20),
      disposed: t.day(-4),
      days: 16,
      cost: 1000,
    });
  });

  life('D19 archived, one of ours that is scrapped, and back', async (t) => {
    const u = t.newId();
    const { holdingId } = await t.take(u);
    await t.spend(u, holdingId, 1000);
    await t.go(u, 'in_preparation', 'archived');
    await t.place(u, 'archived', 'none', {
      acquired: t.day(-20),
      disposed: t.day(0),
      days: 20,
      cost: 1000,
    });
    same((await t.take(u, { onDate: t.day(0) })).how, 'return', 'how');
    const today = t.day(0);
    await t.place(u, 'received', 'own', { received: today, stock: today, acquired: today });
    await t.held(u, ['own', t.day(-20), today], ['own', today, null]);
    await t.came(u, 'intake', 'return');
  });

  add('unit', '10.2 archived, one of a customer, and back', async (t) => {
    const u = t.newId();
    const { holdingId } = await t.take(u, { holder: t.party(1) });
    await t.go(u, 'archived');
    await t.place(u, 'archived', 'customer');
    const back = await t.take(u, { holder: t.party(1), onDate: t.day(0) });
    same([back.how, back.holdingId], ['return', holdingId], 'the answer');
    await t.place(u, 'received', 'customer', { received: t.day(0) });
    await t.held(u, ['customer', t.day(-20), null]);
  });

  life('D19 taken in while it is here', async (t) => {
    const u = t.newId();
    await t.take(u, { holder: t.party(1) });
    await t.go(u, 'in_preparation');
    const ours = await t.take(u, { onDate: t.day(-5) });
    await t.spend(u, ours.holdingId, 300);
    // Old stock only from the day we bought it; it came into the house long before.
    await t.place(u, 'in_preparation', 'own', {
      received: t.day(-20),
      stock: t.day(-5),
      acquired: t.day(-5),
      cost: 300,
    });
  });

  life('TIP9 a move to received is a coming in from expected', async (t) => {
    const u = t.newId();
    const { holdingId } = await t.order(u);
    await t.spend(u, holdingId, 200);
    await t.go(u, 'received');
    await t.place(u, 'received', 'own', {
      received: t.day(0),
      stock: t.day(0),
      acquired: t.day(-10),
      cost: 200,
    });
    same(at(await t.holdings(u), 0).receivedOn, t.day(0), 'the copy of the holding');
    await t.came(u, 'arrival');
  });

  life('TIP9 a move to received is a coming in from delivered', async (t) => {
    const u = t.newId();
    const { holdingId } = await t.take(u);
    await t.spend(u, holdingId, 1000);
    await t.go(u, 'sold', 'delivered', 'received');
    await t.place(u, 'received', 'own', {
      received: t.day(0),
      stock: t.day(0),
      acquired: t.day(-20),
      cost: 1000,
    });
    await t.came(u, 'intake', 'return');
  });

  add('unit', 'TIP9 a move to received is a coming in from archived', async (t) => {
    const u = t.newId();
    await t.take(u, { holder: t.party(1) });
    await t.go(u, 'archived', 'received');
    await t.place(u, 'received', 'customer', { received: t.day(0) });
    await t.came(u, 'intake', 'return');
  });

  add('unit', 'TIP9 archived without a holding: a move does not bring it back', async (t) => {
    const u = t.newId();
    await t.take(u);
    await t.go(u, 'archived');
    for (const to of ['received', 'expected'] as const) {
      const answer = await t.quiet(u, () => t.ask(u, to));
      same([answer.moved, answer.from], [false, 'archived'], `the move to ${to}`);
    }
  });

  add('unit', 'TIP9 a move to received from in_preparation is no coming in', async (t) => {
    const u = t.newId();
    await t.take(u);
    await t.go(u, 'in_preparation', 'received');
    const here = t.day(-20);
    await t.place(u, 'received', 'own', { received: here, stock: here, acquired: here });
    await t.came(u, 'intake');
  });

  life('D19 given to nobody: it is archived, unless sold or delivered', async (t) => {
    const p = { acquired: t.day(-20), disposed: t.day(-3), days: 17, cost: 1000 };
    for (const state of ['archived', 'sold', 'delivered'] as const) {
      const u = t.newId();
      const { holdingId } = await t.take(u);
      await t.spend(u, holdingId, 1000);
      if (state !== 'archived') await t.go(u, 'sold');
      if (state === 'delivered') await t.go(u, 'delivered');
      const answer = await t.pass(u, null, t.day(-3));
      same(answer, { holdingId: null, repeated: false }, 'the answer');
      await t.place(u, state, 'none', p);
    }
  });

  life('D19 given to nobody while sold and never here: no order is called off', async (t) => {
    const u = t.newId();
    await t.take(u, { onDate: t.day(-30), holder: t.party(1) });
    await t.go(u, 'archived');
    const { holdingId } = await t.order(u);
    await t.spend(u, holdingId, 200);
    await t.go(u, 'sold');
    await t.pass(u, null, t.day(-2));
    await t.place(u, 'sold', 'none', {
      acquired: t.day(-10),
      disposed: t.day(-2),
      days: 0,
      cost: 200,
    });
    await t.held(u, ['customer', t.day(-30), t.day(-10)], ['own', t.day(-10), t.day(-2)]);
  });

  life('TIP9 sold and back to us by changeUnitHolder', async (t) => {
    const [here, away] = [t.newId(), t.newId()];
    const a = await t.take(here);
    const b = await t.order(away, { onDate: t.day(-20) });
    const [acquired, disposed] = [t.day(-20), t.day(-5)];
    for (const [u, { holdingId }] of [
      [here, a],
      [away, b],
    ] as const) {
      await t.spend(u, holdingId, 1000);
      await t.go(u, 'sold');
      await t.pass(u, t.party(1), disposed);
    }
    const received = t.day(-20);
    await t.place(here, 'sold', 'customer', { received, acquired, disposed, days: 15, cost: 1000 });
    await t.place(away, 'sold', 'customer', { acquired, disposed, days: 0, cost: 1000 });
    for (const u of [here, away]) await t.pass(u, 'own', t.day(-2));
    const again = t.day(-2);
    await t.place(here, 'received', 'own', { received, stock: again, acquired: again });
    await t.place(away, 'expected', 'own', { acquired: again });
  });

  life('TIP9 sold and on to a sister entity by changeUnitHolder', async (t) => {
    const [here, away] = [t.newId(), t.newId()];
    const a = await t.take(here);
    const b = await t.order(away);
    await t.spend(here, a.holdingId, 1000);
    await t.spend(away, b.holdingId, 1000);
    for (const u of [here, away]) {
      await t.go(u, 'sold');
      await t.pass(u, 'own', t.day(-2), t.legalEntities[1]);
    }
    const again = t.day(-2);
    await t.place(here, 'received', 'own', {
      received: t.day(-20),
      stock: again,
      acquired: again,
    });
    await t.place(away, 'expected', 'own', { acquired: again });
  });

  life('TIP9 a unit on sale that never came passes to a customer', async (t) => {
    for (const state of ['for_sale', 'reserved'] as const) {
      const u = t.newId();
      const { holdingId } = await t.order(u);
      await t.spend(u, holdingId, 200);
      await t.go(u, state);
      await t.pass(u, t.party(1), t.day(-3));
      await t.place(u, 'expected', 'customer', {
        acquired: t.day(-10),
        disposed: t.day(-3),
        days: 0,
        cost: 200,
      });
    }
  });

  life('D19 sold before it came', async (t) => {
    const u = t.newId();
    const { holdingId } = await t.order(u);
    await t.spend(u, holdingId, 200);
    await t.go(u, 'sold');
    await t.place(u, 'sold', 'own', { acquired: t.day(-10), cost: 200 });
    same((await t.take(u, { onDate: t.day(-4) })).how, 'arrival', 'how');
    await t.place(u, 'sold', 'own', {
      received: t.day(-4),
      stock: t.day(-4),
      acquired: t.day(-10),
      cost: 200,
    });
    await t.go(u, 'delivered');
    await t.pass(u, t.party(1), t.day(-1));
    // Held from the day it came, not from the order.
    await t.place(u, 'delivered', 'customer', {
      acquired: t.day(-10),
      disposed: t.day(-1),
      days: 3,
      cost: 200,
    });
  });

  // With `undoesSale`

  add('money', 'D19 undoesSale after the delivery, before the holder was changed', async (t) => {
    const { unitId: u, holdingId, periodId } = await t.soldUnit();
    await t.go(u, 'delivered');
    const back = await t.take(u, { undoesSale: periodId, onDate: t.day(-1) });
    same([back.how, back.holdingId], ['return', holdingId], 'the answer');
    await t.place(u, 'received', 'own', {
      received: t.day(-1),
      stock: t.day(-1),
      acquired: t.day(-20),
      cost: 1000,
    });
    await t.sale(u, null);
    same((await t.sales(u)).find((p) => p.id === periodId)?.undone, true, 'the sale is undone');
    await t.came(u, 'intake', 'return');
  });

  add('money', 'D19 undoesSale after the delivery, the buyer’s holding is undone', async (t) => {
    const { unitId: u, holdingId, periodId } = await t.soldUnit();
    await t.go(u, 'delivered');
    await t.pass(u, t.party(1), t.day(-4));
    const back = await t.take(u, { undoesSale: periodId, onDate: t.day(-1) });
    same([back.how, back.holdingId], ['return', holdingId], 'the answer');
    await t.place(u, 'received', 'own', {
      received: t.day(-1),
      stock: t.day(-1),
      acquired: t.day(-20),
      cost: 1000,
    });
    const list = await t.holdings(u);
    same(list.length, 2, 'the number of holdings');
    const ours = list.find((h) => h.id === holdingId);
    same([ours?.to, ours?.undone], [null, false], 'our holding goes on');
    same(list.find((h) => h.kind === 'customer')?.undone, true, 'the buyer’s is undone');
    // An undone holding counts for nothing.
    same(await t.api.unitHolder(t.all, u, t.noon(-2)), { kind: 'own' }, 'the holder meanwhile');
    await t.sale(u, null);
    await t.came(u, 'intake', 'return');
  });

  add('money', 'TIP9 undoesSale for a unit that never left: the old day, no event', async (t) => {
    const { unitId: u, holdingId, periodId } = await t.soldUnit();
    await t.pass(u, t.party(1), t.day(-4));
    const back = await t.take(u, { undoesSale: periodId, onDate: t.day(-1) });
    same([back.how, back.holdingId], ['return', holdingId], 'the answer');
    const here = t.day(-20);
    await t.place(u, 'received', 'own', {
      received: here,
      stock: here,
      acquired: here,
      cost: 1000,
    });
    await t.sale(u, null);
    await t.came(u, 'intake');
  });

  add('money', 'D19 undoesSale for a unit that came back before without it', async (t) => {
    const { unitId: u, holdingId, periodId } = await t.soldUnit();
    await t.go(u, 'delivered');
    await t.take(u, { onDate: t.day(-3) });
    await t.go(u, 'for_sale');
    // Without `undoesSale` a return never touches a sale.
    same(
      (await t.sold(u)).map((p) => p.id),
      [periodId],
      'the sale stands',
    );
    const open = at(await t.openPeriods(u), 0, 'open period');
    await t.setAskedPrice(u, t.money(13_000));
    // The margin is that of the period it is on sale in now: the asked price, not the old sale's.
    const asked = async (period: string, when: string) => {
      const margin = await t.margin(u);
      same(
        [margin?.periodId, margin?.net, margin?.margin],
        [period, t.money(13_000), t.money(12_000)],
        `the margin ${when}`,
      );
    };
    await asked(open.id, 'on sale again');
    const back = await t.take(u, { undoesSale: periodId, onDate: t.day(-1) });
    same([back.how, back.holdingId], ['return', holdingId], 'the answer');
    await t.place(u, 'received', 'own', {
      received: t.day(-3),
      stock: t.day(-3),
      acquired: t.day(-20),
      cost: 1000,
    });
    const periods = await t.sales(u);
    same(periods.find((p) => p.id === open.id)?.endReason, 'withdrawn', 'the open period');
    same(periods.find((p) => p.id === periodId)?.undone, true, 'the sale is undone');
    await t.sale(u, null);
    await t.came(u, 'intake', 'return');
    await t.go(u, 'for_sale');
    await asked(at(await t.openPeriods(u), 0, 'open period').id, 'on sale after the undoing');
  });

  add('money', 'TIP9 undoesSale: already_ours and other_holder', async (t) => {
    const { unitId: u, periodId } = await t.soldUnit();
    const undo = (more: { holder?: ReturnType<typeof t.party> } = {}) => {
      const input = t.incoming(u, { undoesSale: periodId, onDate: t.day(-1), ...more });
      return (c: H['change']) => t.api.receiveUnit(c, input);
    };
    // Sold, ours and here: `back` is the way, whoever is asked.
    await t.refused('already_ours', u, undo());
    await t.refused('already_ours', u, undo({ holder: t.party(1) }));
    await t.go(u, 'delivered');
    await t.refused('other_holder', u, undo({ holder: t.party(1) }));
  });
}
