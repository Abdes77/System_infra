// Migration 5996, decision D19 of autobuild/SPEC.md: a workspace that is closed is kept from its last paid day
// when that is later than the closing. The cases by name; the model of ended-workspace.test.ts holds the rule
// against the database over its table and its generated lives. Through the procedures of staff and the
// deletion itself: packages/server-admin/test/lifecycle/ended-days.test.ts. Times are seconds from now
// (ended-support.ts).
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import {
  type Answer,
  clock,
  DAY,
  dates,
  invoicePaid,
  ownDatabase,
  pass,
  read,
  rolledBack,
  type Sub,
  save,
  seed,
  sub,
  type World,
  world,
} from './ended-support.ts';

ownDatabase();

const days = (n: number) => n * DAY;
const about = (c: SqlRunner, w: World): Promise<Answer> =>
  read(c, [w]).then((list) => list[0] as Answer);
async function put(c: SqlRunner, subs: Sub[], more: Partial<World> = {}): Promise<World> {
  const w = world(subs, more);
  await seed(c, [w]);
  return w;
}
const answerOf = (subs: Sub[], more: Partial<World> = {}): Promise<Answer> =>
  rolledBack(async (c) => about(c, await put(c, subs, more)));
const close = (c: SqlRunner, w: World) =>
  c.query(`update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`, [
    w.id,
  ]);
/** As `tenants.reopen` does it: the closing becomes the floor. */
async function reopen(c: SqlRunner, w: World): Promise<void> {
  await c.query(
    `update platform.tenant_overrides o set gone_floor = greatest(o.gone_floor, t.closed_at)
       from platform.tenants t where t.id = o.tenant_id and t.id = $1::uuid`,
    [w.id],
  );
  await c.query(
    `update platform.tenants set status = 'active', closed_at = null where id = $1::uuid`,
    [w.id],
  );
}
/** Kept until that day, closed or not. */
const until = (n: number) => ({ keepUntil: days(n), deleteAt: days(n) });

describe('closed before the last paid day (D19)', () => {
  it.each<[string, () => Sub]>([
    ['cancelled to that day', () => sub('active', { periodEnd: days(200), atPeriodEnd: true })],
    ['cancelled at once at Stripe', () => sub('canceled', { ended: 0, periodEnd: days(200) })],
    ['running on', () => sub('active', { periodEnd: days(200) })],
    ['a debt since, never given up', () => sub('past_due', { periodEnd: days(200) })],
  ])(
    '%s: the day the data is kept until is the one it was, and it is gone since its closing',
    async (_, one) => {
      await rolledBack(async (c) => {
        const w = await put(c, [one()]);
        const before = await about(c, w);
        expect(before).toMatchObject({ goneAt: null, deleteAt: null, keepUntil: days(290) });
        await close(c, w);
        expect(await about(c, w)).toMatchObject({
          state: 'closed',
          stage: 'shut',
          goneAt: 0,
          keepDays: 90,
          ...until(290),
        });
      });
    },
  );

  it('closed after it: from the closing', async () => {
    const over = sub('canceled', { ended: days(-20), periodEnd: days(-20) });
    expect(await answerOf([over], { closedAt: days(-5) })).toMatchObject({
      goneAt: days(-5),
      ...until(85),
    });
    // And between the two, once it has come.
    const between = sub('canceled', { ended: days(-20), periodEnd: days(-2) });
    expect(await answerOf([between], { closedAt: days(-5) })).toMatchObject({
      goneAt: days(-5),
      ...until(88),
    });
  });

  it('a later date of staff, or a hold with a day, counts; an earlier one does not', async () => {
    const over = () => sub('canceled', { ended: days(-20), periodEnd: days(-20) });
    const closedAt = days(-5);
    expect(await answerOf([over()], { closedAt, shut: days(30) })).toMatchObject(until(120));
    expect(await answerOf([over()], { closedAt, grace: days(-1) })).toMatchObject(until(89));
    expect(await answerOf([over()], { closedAt, shut: days(-10) })).toMatchObject(until(85));
    const hold = { for: days(-20), at: days(-6), until: days(8) };
    expect(await answerOf([over()], { closedAt, hold })).toMatchObject({
      goneAt: days(-5),
      ...until(98),
    });
  });

  it('a hold without a day gives none: from the last paid day, or the closing', async () => {
    const hold = { for: days(30), at: days(-6), until: Infinity };
    const paid = (periodEnd: number) => [sub('canceled', { ended: days(-20), periodEnd })];
    expect(await answerOf(paid(days(30)), { closedAt: days(-5), hold })).toMatchObject(until(120));
    expect(await answerOf(paid(days(-20)), { closedAt: days(-5), hold })).toMatchObject(until(85));
  });

  it('opened again and closed again: the same day', async () => {
    await rolledBack(async (c) => {
      const w = await put(c, [sub('canceled', { ended: 0, periodEnd: days(200) })]);
      await close(c, w);
      await reopen(c, w);
      expect(await about(c, w)).toMatchObject({
        stage: 'ok',
        goneAt: null,
        deleteAt: null,
        keepUntil: days(290),
      });
      await pass(c, [[w, days(50)]]);
      await close(c, w);
      expect(await about(c, w)).toMatchObject({ goneAt: 0, ...until(240) });
      // Once that day is past it is gone by it alone, open or closed.
      await pass(c, [[w, days(160)]]);
      expect(await about(c, w)).toMatchObject({ goneAt: days(-160), ...until(80) });
      await reopen(c, w);
      expect(await about(c, w)).toMatchObject({ stage: 'shut', goneAt: days(-10), ...until(80) });
    });
  });

  it('more days that somebody chose count from there too', async () => {
    const paid = sub('active', { periodEnd: days(200) });
    expect(await answerOf([paid], { closedAt: 0, keep: 400 })).toMatchObject(until(600));
    expect(await answerOf([paid], { closedAt: 0, keep: 30 })).toMatchObject(until(290));
  });

  it('closed without a day yet: none, whatever was paid', async () => {
    await rolledBack(async (c) => {
      const w = await put(c, [sub('canceled', { ended: 0, periodEnd: days(200) })]);
      await c.query(`update platform.tenants set status = 'closed' where id = $1::uuid`, [w.id]);
      expect(await about(c, w)).toMatchObject({ goneAt: null, deleteAt: null });
    });
  });
});

describe('closed, and nothing was paid beyond it', () => {
  it('a trial that never paid: 30 days from its closing, with a date of staff too', async () => {
    const more = { trialEnds: days(-40), closedAt: days(-4) };
    for (const shut of [null, days(20)]) {
      for (const subs of [[], [sub('incomplete', { periodEnd: days(300) })]]) {
        expect(await answerOf(subs, { ...more, shut })).toMatchObject({
          keepDays: 30,
          goneAt: days(-4),
          ...until(26),
        });
      }
    }
  });

  it.each(['unpaid', 'paused'])(
    'for a debt, its subscription %s: from its closing, also when it is ended later',
    async (status) => {
      await rolledBack(async (c) => {
        const s = sub(status, { periodEnd: days(300) });
        const w = await put(c, [s], { since: days(-60), closedAt: days(-90) });
        expect(await about(c, w)).toMatchObject({ goneAt: days(-90), ...until(0) });
        // What the deletion does first. Were its end a paid day, the deletion would end itself.
        await save(c, [[w, { ...s, status: 'canceled', ended: 0 }]]);
        expect(await about(c, w)).toMatchObject({ goneAt: days(-90), ...until(0) });
        // Somebody pays after all: that period counts, and no other.
        await invoicePaid(c, [[w, s, days(11)]]);
        expect(await about(c, w)).toMatchObject({ goneAt: days(-90), ...until(101) });
      });
    },
  );

  it('no debt was heard of, and it is ended after the closing: from the closing too', async () => {
    await rolledBack(async (c) => {
      const s = sub('unpaid', { periodEnd: days(300) });
      // By its own deletion; by anybody else 14 days later at most (ended-workspace.test.ts).
      const deletion = { started: 0, finished: null };
      const w = await put(c, [s], { closedAt: days(-90), deletion });
      await save(c, [[w, { ...s, status: 'canceled', ended: 0 }]]);
      expect(await about(c, w)).toMatchObject(until(0));
    });
  });

  it('beside another that was paid for: that one’s day, before and after the unpaid one ends', async () => {
    await rolledBack(async (c) => {
      const s = sub('unpaid', { periodEnd: days(300) });
      const paid = sub('canceled', { ended: days(-70), periodEnd: days(-20) });
      const w = await put(c, [s, paid], { since: days(-60), closedAt: days(-80) });
      expect(await about(c, w)).toMatchObject(until(70));
      await save(c, [[w, { ...s, status: 'canceled', ended: 0 }]]);
      expect(await about(c, w)).toMatchObject({ goneAt: days(-80), ...until(70) });
      // And when the clock of the debt stops after it.
      await clock(c, [[w, null]]);
      expect(await about(c, w)).toMatchObject({ goneAt: days(-80), ...until(70) });
    });
  });

  it('the year is paid and a small invoice is not: the year counts, before and after it is ended', async () => {
    await rolledBack(async (c) => {
      const s = sub('unpaid', { periodEnd: days(200), paidUntil: days(200) });
      const w = await put(c, [s], { since: days(-60), closedAt: days(-90) });
      expect(await about(c, w)).toMatchObject({ goneAt: days(-90), ...until(290) });
      await save(c, [[w, { ...s, status: 'canceled', ended: 0 }]]);
      expect(await about(c, w)).toMatchObject({ goneAt: days(-90), ...until(290) });
    });
  });

  it('paid after the closing, and it runs again: its period counts, also when staff end it at once', async () => {
    await rolledBack(async (c) => {
      const s = sub('unpaid', { periodEnd: days(200) });
      const w = await put(c, [s], { since: days(-60), closedAt: days(-90) });
      expect(await about(c, w)).toMatchObject(until(0));
      await save(c, [[w, { ...s, status: 'active' }]]);
      expect(await about(c, w)).toMatchObject(until(290));
      await save(c, [[w, { ...s, status: 'canceled', ended: 0 }]]);
      expect(await about(c, w)).toMatchObject({ goneAt: days(-90), ...until(290) });
    });
  });

  it('beside one that ended and was held: a date staff gave keeps its 14 days when the unpaid one ends', async () => {
    await rolledBack(async (c) => {
      const s = sub('unpaid', { periodEnd: days(-15) });
      const over = sub('canceled', { ended: days(-20), periodEnd: days(-20) });
      const hold = { for: days(-20), at: days(-5), until: Infinity };
      const w = await put(c, [s, over], { hold, shut: days(-2) });
      // Open until 14 days after the hold was set, for staff's date was too near.
      expect(await about(c, w)).toMatchObject({ openUntil: days(9), keepUntil: days(99) });
      await close(c, w);
      expect(await about(c, w)).toMatchObject({ goneAt: 0, ...until(99) });
      await pass(c, [[w, days(1)]]);
      await save(c, [[w, { ...s, periodEnd: days(-16), status: 'canceled', ended: 0 }]]);
      expect(await about(c, w)).toMatchObject({ goneAt: days(-1), ...until(98) });
    });
  });

  it('it was given up before the closing: its end is before it, so the closing counts', async () => {
    const s = sub('canceled', { ended: days(-9), periodEnd: days(300), unpaid: true });
    expect(await answerOf([s], { closedAt: days(-4) })).toMatchObject(until(86));
  });
});

describe('what stays as it was', () => {
  it('one that is not closed answers `delete_at` from `gone_at` alone', async () => {
    const over = sub('canceled', { ended: days(-20), periodEnd: days(-20) });
    expect(await answerOf([over])).toMatchObject({ goneAt: days(-20), ...until(70) });
    expect(await answerOf([over], { floor: days(-3) })).toMatchObject({
      goneAt: days(-3),
      ...until(87),
    });
  });

  it('a date of staff that is taken back while it is closed leaves no floor above the closing', async () => {
    await rolledBack(async (c) => {
      const over = sub('canceled', { ended: days(-20), periodEnd: days(-20) });
      const w = await put(c, [over], { closedAt: days(-5), shut: days(3650) });
      expect(await about(c, w)).toMatchObject(until(3740));
      await dates(c, [[w, null, null]]);
      expect(await about(c, w)).toMatchObject({ goneAt: days(-5), ...until(85) });
    });
  });
});
