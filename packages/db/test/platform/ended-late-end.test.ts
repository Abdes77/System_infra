// Migration 6002: the late end of a subscription left behind is no new end (track TUI26, step TUI26S07). A
// workspace is over, shut and told so; then the older subscription that Stripe had left `unpaid` ends too, as the
// deletion or staff end it. No day moves and nobody is told a second time that access has ended. Whoever paid
// that one, or has no other end, keeps what its end gives him. Times are seconds from now (ended-support.ts).
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import {
  type Answer,
  clock,
  DAY,
  dates,
  invoicePaid,
  notices,
  ownDatabase,
  paidFor,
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
/** Cancelled by its customer, and over since that day. */
const ended = (day: number, more: Partial<Sub> = {}) =>
  sub('canceled', { ended: day, periodEnd: day, atPeriodEnd: true, ...more });
/** Left behind by Stripe; the debt was heard of before. */
const left = (periodEnd: number, more: Partial<Sub> = {}) =>
  sub('unpaid', { periodEnd, heard: -days(105), noted: true, ...more });

const answer = async (c: SqlRunner, w: World): Promise<Answer> => (await read(c, [w]))[0] as Answer;
/** One sweep with its mails, and then some minutes: a notice that was claimed lies before what comes next. */
async function sweep(c: SqlRunner, w: World): Promise<string[]> {
  const keys = (await notices(c, w)).map((key) => key.split(':')[0] as string);
  await c.query(
    `update platform.billing_notices set claimed_at = claimed_at - interval '20 minutes'
      where tenant_id = $1::uuid and claimed_at = now()`,
    [w.id],
  );
  return keys;
}
/** The one left behind ends now. */
async function endsNow(c: SqlRunner, w: World, one: Sub, more: Partial<Sub> = {}): Promise<void> {
  Object.assign(one, { status: 'canceled', ended: 0, unpaid: true, ...more });
  await save(c, [[w, one]]);
}
/** A workspace that ended 100 days ago beside `one`, shut and told. */
async function shut(c: SqlRunner, one: Sub, more: Partial<World> = {}): Promise<World> {
  const w = world([ended(-days(100)), one], more);
  await seed(c, [w]);
  expect(await sweep(c, w)).toEqual(['ended']);
  expect(await sweep(c, w)).toEqual([]);
  return w;
}

describe('the late end of a subscription left behind, in a workspace that is shut', () => {
  it.each<[string, Partial<Sub>]>([
    ['by hand or by Stripe', {}],
    ['asked for, at once', { canceledAt: 0 }],
    ['on a day it was set to', { cancelAt: 0 }],
    ['with its period', { atPeriodEnd: true }],
  ])('leaves its days and sends no second mail: %s', async (_how, more) => {
    await rolledBack(async (c) => {
      const older = left(-days(80));
      const w = await shut(c, older);
      const before = await answer(c, w);
      expect(before).toMatchObject({ state: 'shut', endedAt: -days(100), goneAt: -days(80) });
      expect(before.deleteAt).toBe(days(10));
      await endsNow(c, w, older, more);
      const { cancelled: _said, ...after } = await answer(c, w);
      expect(before).toMatchObject(after);
      expect(await sweep(c, w)).toEqual([]);
    });
  });

  it('several left behind, one of them paid for a while: each counts as it did before', async () => {
    await rolledBack(async (c) => {
      const [paid, other] = [left(-days(80), { paidUntil: -days(90) }), left(-days(70))];
      const w = world([ended(-days(100)), paid, other]);
      await seed(c, [w]);
      expect(await sweep(c, w)).toEqual(['ended']);
      const before = await answer(c, w);
      expect(before).toMatchObject({ endedAt: -days(90), goneAt: -days(70) });
      for (const one of [paid, other]) {
        await endsNow(c, w, one);
        const { cancelled: _said, ...after } = await answer(c, w);
        expect(before).toMatchObject(after);
      }
      expect(await sweep(c, w)).toEqual([]);
    });
  });

  it('its old invoice is paid, before that end or after it: kept 90 days from the payment', async () => {
    await rolledBack(async (c) => {
      const [first, last] = [left(-days(80)), left(-days(80))];
      const a = world([ended(-days(100)), first]);
      const b = world([ended(-days(100)), last]);
      await seed(c, [a, b]);
      expect(await sweep(c, a)).toEqual(['ended']);
      await c.query(
        `update platform.billing_notices set claimed_at = now() - interval '20 minutes' where claimed_at = now()`,
      );
      const paid = async (w: World, one: Sub) => {
        await invoicePaid(c, [[w, one, -days(80)]]);
        await paidFor(c, [[w, one]]);
      };
      await endsNow(c, b, last);
      await paid(b, last);
      await paid(a, first);
      // It is over by the end its customer asked for, so that payment opens nothing; its days count from now.
      const days90 = { state: 'shut', endedAt: -days(80), goneAt: 0, deleteAt: days(90) };
      expect(await answer(c, a)).toMatchObject(days90);
      expect(await answer(c, b)).toMatchObject(days90);
      await endsNow(c, a, first);
      expect((await answer(c, a)).deleteAt).toBe(days(90));
    });
  });
});

describe('an end that counts as before', () => {
  it('the period of the older one is paid: its end is a last paid day', async () => {
    await rolledBack(async (c) => {
      const older = sub('active', { periodEnd: days(5) });
      const w = world([ended(-days(100)), older]);
      await seed(c, [w]);
      expect(await sweep(c, w)).toEqual([]);
      await endsNow(c, w, older, { unpaid: false });
      expect(await answer(c, w)).toMatchObject({ state: 'active', endedAt: days(5) });
    });
  });

  it('there is no other end: that of the one that was given up', async () => {
    await rolledBack(async (c) => {
      const only = sub('canceled', {
        ended: -days(3),
        periodEnd: -days(1),
        unpaid: true,
        noted: true,
      });
      const w = world([only]);
      await seed(c, [w]);
      expect(await sweep(c, w)).toEqual(['ended']);
      expect(await answer(c, w)).toMatchObject({ endedAt: -days(3), deleteAt: days(87) });
    });
  });

  it('nobody was told yet, or a debt runs: as it was', async () => {
    await rolledBack(async (c) => {
      const [untold, owing] = [left(-days(80)), left(-days(80))];
      const a = world([ended(-days(100)), untold]);
      const b = world([ended(-days(100)), owing], { since: -days(80) });
      await seed(c, [a, b]);
      await endsNow(c, a, untold);
      await endsNow(c, b, owing);
      expect(await answer(c, a)).toMatchObject({ state: 'shut', endedAt: 0 });
      const owes = await answer(c, b);
      expect(owes).toMatchObject({ state: 'shut', endedAt: null, goneAt: null });
      expect(await sweep(c, a)).toEqual(['ended']);
    });
  });

  it('bought again after the mail, and that one was given up: its end is the last day', async () => {
    await rolledBack(async (c) => {
      const w = world([ended(-days(200))]);
      await seed(c, [w]);
      expect(await sweep(c, w)).toEqual(['ended']);
      await c.query(
        `update platform.billing_notices set claimed_at = now() - interval '200 days' where tenant_id = $1::uuid`,
        [w.id],
      );
      // Came back, stopped paying, and is shut by that debt.
      const again = sub('active', { periodEnd: days(9) });
      w.subs.push(again);
      await save(c, [[w, again]]);
      await sweep(c, w);
      Object.assign(again, { status: 'unpaid', periodEnd: -days(20) });
      await save(c, [[w, again]]);
      await clock(c, [[w, -days(40)]]);
      expect(await answer(c, w)).toMatchObject({ state: 'shut', endedAt: null });
      await sweep(c, w);
      // The debt is settled, and the subscription ends.
      await endsNow(c, w, again);
      await clock(c, [[w, null]]);
      const after = await answer(c, w);
      expect(after).toMatchObject({ endedAt: 0 });
      expect(after.keepUntil).toBeGreaterThanOrEqual(days(90));
    });
  });

  it('opened by staff for a while, and shut again: told again', async () => {
    await rolledBack(async (c) => {
      const w = await shut(c, left(-days(80)));
      await dates(c, [[w, null, days(2)]]);
      await sweep(c, w);
      await dates(c, [[w, null, -60]]);
      expect(await sweep(c, w)).toEqual(['ended']);
    });
  });
});
