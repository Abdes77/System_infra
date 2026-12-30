// Migration 5990, decisions D13 and D15 of autobuild/SPEC.md (track TUI26): `cancelled` of `workspace_end`
// says whether a workspace is over because an end was asked for, also while a debt decides and `ended_at` is
// null; and a subscription Stripe gave up, whose debt we never heard of, shuts nobody at once. The rows come
// as the servers save them (`auth_subscription_save`), unless a case says that they were there before. Times
// are seconds from now (ended-support.ts).
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import {
  type Answer,
  clock,
  DAY,
  hold,
  onDatabase,
  ownDatabase,
  pass,
  read,
  rolledBack,
  type Sub,
  save,
  seed,
  stored,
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
/** The two marks of an end that was asked for, as an event without them leaves the row. */
const NO_MARKS = { atPeriodEnd: false, cancelAt: null };
/** The debt decides: nothing says that the workspace ended. */
const OWES = { endedAt: null, goneAt: null, deleteAt: null, payOpensDays: 14 };
const noted = async (c: SqlRunner, s: Sub) => {
  const [row] = await c.query(
    `select end_asked as asked, period_unpaid as unpaid from platform.billing_end_checks
      where stripe_subscription_id = $1`,
    [s.id],
  );
  return row ?? null;
};

describe('cancelled, a debt or not (D13)', () => {
  it('cancelled and over, no debt: true, whoever cancelled it and however', async () => {
    const over = { ended: days(-3), periodEnd: days(-3) };
    expect(await answerOf([sub('canceled', { ...over, atPeriodEnd: true })])).toMatchObject({
      stage: 'shut',
      endedAt: days(-3),
      cancelled: true,
    });
    // At once at Stripe: neither mark, and without a debt `ended_at` says it.
    expect(await answerOf([sub('canceled', over)])).toMatchObject({ cancelled: true });
  });

  it.each<[string, Partial<Sub>]>([
    ['to the end of the period', { atPeriodEnd: true }],
    ['to the end of the period, as Stripe says it both ways', { atPeriodEnd: true, cancelAt: 0 }],
    ['to a date', { cancelAt: 0 }],
  ])(
    'cancelled %s, with a debt from before: false while it runs, true once it is over',
    async (_, asked) => {
      await rolledBack(async (c) => {
        const day = days(6);
        const marks = { ...asked, ...(asked.cancelAt === 0 && { cancelAt: day }) };
        const s = sub('past_due', { periodEnd: day });
        const w = await put(c, [s], { since: days(-3) });
        await save(c, [[w, { ...s, ...marks }]]);
        expect(await about(c, w)).toMatchObject({ endsAt: day, cancelled: false });
        await pass(c, [[w, day]]);
        const end = { ...s, status: 'canceled', ended: 0, periodEnd: 0 };
        // The event of the end without either mark.
        await save(c, [[w, end]]);
        expect(await about(c, w)).toMatchObject({ ...OWES, state: 'past_due', cancelled: true });
        // The same end once more, and later, when the debt has shut it.
        await save(c, [[w, end]]);
        expect(await about(c, w)).toMatchObject({ cancelled: true });
        await pass(c, [[w, days(60)]]);
        expect(await about(c, w)).toMatchObject({ ...OWES, stage: 'shut', cancelled: true });
      });
    },
  );

  it('only the event of the end brings the mark, and a later one without it: still true', async () => {
    await rolledBack(async (c) => {
      for (const mark of [{ atPeriodEnd: true }, { cancelAt: 0 }]) {
        const s = sub('past_due', { periodEnd: days(2) });
        const w = await put(c, [s], { since: days(-3) });
        const end = { ...s, status: 'canceled', ended: 0 };
        await save(c, [[w, { ...end, ...mark }]]);
        expect(await about(c, w)).toMatchObject({ ...OWES, cancelled: true });
        await save(c, [[w, end]]);
        expect(await about(c, w)).toMatchObject({ ...OWES, cancelled: true });
        expect(await noted(c, s)).toEqual({ asked: true, unpaid: false });
      }
    });
  });

  it('ended by Stripe after failed payments, never asked: false while the debt is open, then as `ended_at` says', async () => {
    await rolledBack(async (c) => {
      for (const status of ['past_due', 'unpaid']) {
        const s = sub(status, { periodEnd: days(-1) });
        const w = await put(c, [s], { since: days(-40) });
        await save(c, [[w, { ...s, status: 'canceled', ended: 0, canceledAt: 0 }]]);
        expect(await about(c, w), status).toMatchObject({
          ...OWES,
          stage: 'shut',
          cancelled: false,
        });
        expect(await noted(c, s)).toEqual({ asked: false, unpaid: status === 'unpaid' });
        // Paid: the debt no longer decides, so it ended because its subscription was cancelled (D2).
        await hold(c, [[w, null]]);
        await clock(c, [[w, null]]);
        expect(await about(c, w), status).toMatchObject({
          stage: 'ok',
          endedAt: 0,
          cancelled: true,
        });
      }
    });
  });

  it('an old server, which names no `cancel_at`, writes the end: the day in our row counts', async () => {
    await rolledBack(async (c) => {
      const s = sub('past_due', { periodEnd: days(9), cancelAt: days(2) });
      const w = await put(c, [s], { since: days(-20) });
      await save(c, [[w, { ...s, ...NO_MARKS, status: 'canceled', ended: 0 }]], true);
      expect(await noted(c, s)).toEqual({ asked: true, unpaid: false });
      expect(await about(c, w)).toMatchObject({ ...OWES, cancelled: true });
      const t = sub('past_due', { periodEnd: days(9) });
      const v = await put(c, [t], { since: days(-20) });
      await save(c, [[v, { ...t, status: 'canceled', ended: 0 }]], true);
      expect(await about(c, v)).toMatchObject({ ...OWES, cancelled: false });
    });
  });

  it('asked for, taken back, then ended for the debt: false', async () => {
    await rolledBack(async (c) => {
      for (const mark of [{ atPeriodEnd: true }, { cancelAt: days(9) }]) {
        const s = sub('past_due', { periodEnd: days(9) });
        const w = await put(c, [s], { since: days(-20) });
        await save(c, [[w, { ...s, ...mark }]]);
        await save(c, [[w, { ...s, ...NO_MARKS }]]);
        await save(c, [[w, { ...s, status: 'canceled', ended: 0 }]]);
        expect(await about(c, w)).toMatchObject({ ...OWES, cancelled: false });
      }
    });
  });

  it('asked about by the sweep before it ended: the note of the questions does not say asked for', async () => {
    await rolledBack(async (c) => {
      const s = sub('past_due', { periodEnd: days(-9) });
      const w = await put(c, [s], { since: days(-9) });
      await c.query('select * from platform_api.billing_ends_to_check($1, $2::int)', ['eu', 100]);
      expect(await noted(c, s)).toEqual({ asked: false, unpaid: false });
      await save(c, [[w, { ...s, status: 'canceled', ended: 0 }]]);
      expect((await about(c, w)).cancelled).toBe(false);
      const t = sub('past_due', { periodEnd: days(-9), atPeriodEnd: true });
      const v = await put(c, [t], { since: days(-9) });
      await c.query('select * from platform_api.billing_ends_to_check($1, $2::int)', ['eu', 100]);
      await save(c, [[v, { ...t, ...NO_MARKS, status: 'canceled', ended: 0 }]]);
      expect((await about(c, v)).cancelled).toBe(true);
    });
  });

  it('two subscriptions: only the one that ended last decides; at the same moment both', async () => {
    const owes = { since: days(-60) };
    const asked = (ended: number) => sub('canceled', { ended, periodEnd: ended, asked: true });
    const never = (ended: number) => sub('canceled', { ended, periodEnd: ended });
    const said = async (...subs: Sub[]) => {
      const there = await answerOf(subs, owes);
      expect(there).toMatchObject(OWES);
      const turned = subs.map((s) => ({ ...s, id: sub('').id })).reverse();
      expect((await answerOf(turned, owes)).cancelled).toBe(there.cancelled);
      return there.cancelled;
    };
    expect(await said(asked(days(-9)), never(days(-2)))).toBe(false);
    expect(await said(never(days(-9)), asked(days(-2)))).toBe(true);
    expect(await said(asked(days(-2)), never(days(-2)))).toBe(false);
    expect(await said(asked(days(-2)), asked(days(-2)))).toBe(true);
    // By the day it ended, not by a period that ran on.
    const long = { ...never(days(-9)), periodEnd: days(200) };
    expect(await said(long, asked(days(-2)))).toBe(true);
  });

  it('came back on one that Stripe gave up: he does not pay, he did not cancel; one left behind before does not count', async () => {
    const owes = { since: days(-20) };
    const left = sub('canceled', { ended: days(-90), periodEnd: days(-90), asked: true });
    for (const status of ['unpaid', 'paused']) {
      const again = (periodEnd: number, more: Partial<Sub> = {}) => [
        { ...left, id: sub('').id },
        sub(status, { periodEnd, ...more }),
      ];
      expect((await answerOf(again(days(-5)), owes)).cancelled, status).toBe(false);
      expect((await answerOf(again(days(-200)), owes)).cancelled, status).toBe(true);
      expect((await answerOf(again(days(-5), { atPeriodEnd: true }), owes)).cancelled, status).toBe(
        true,
      );
      // Alone it is no cancellation, whatever it carries (D2).
      const alone = [sub(status, { periodEnd: days(-5), atPeriodEnd: true })];
      expect((await answerOf(alone, owes)).cancelled, status).toBe(false);
    }
  });

  it('one still runs, or it is cancelled to a day to come: false', async () => {
    const left = () => sub('canceled', { ended: days(-9), periodEnd: days(-9), atPeriodEnd: true });
    for (const since of [null, days(-20)]) {
      for (const runs of [
        sub('active', { periodEnd: days(9) }),
        sub('past_due', { periodEnd: days(-2) }),
        sub('active', { periodEnd: days(9), atPeriodEnd: true }),
        sub('trialing', { periodEnd: days(9), cancelAt: days(4) }),
      ]) {
        const answer = await answerOf([left(), { ...runs, id: sub('').id }], { since });
        expect(answer, runs.status).toMatchObject({ endedAt: null, cancelled: false });
      }
    }
    expect((await answerOf([])).cancelled).toBe(false);
    expect((await answerOf([sub('incomplete_expired', { cancelAt: 0 })])).cancelled).toBe(false);
  });

  it('a row that ended before the note existed: by its two columns, and a later save takes it not back', async () => {
    await rolledBack(async (c) => {
      const owes = { since: days(-40) };
      const over = { ended: days(-20), periodEnd: days(-20) };
      for (const mark of [{ atPeriodEnd: true }, { cancelAt: days(-20) }]) {
        const s = sub('canceled', { ...over, ...mark });
        const w = await put(c, [s], owes);
        expect(await noted(c, s)).toBeNull();
        expect(await about(c, w)).toMatchObject({ ...OWES, cancelled: true });
        await save(c, [[w, { ...s, ...NO_MARKS }]]);
        expect(await about(c, w)).toMatchObject({ ...OWES, cancelled: true });
      }
      const s = sub('canceled', over);
      const w = await put(c, [s], owes);
      expect(await about(c, w)).toMatchObject({ ...OWES, cancelled: false });
      await save(c, [[w, s]]);
      expect(await about(c, w)).toMatchObject({ ...OWES, cancelled: false });
    });
  });

  it('closed by staff: by the same rule, not by the status', async () => {
    const closedAt = days(-1);
    const over = { ended: days(-20), periodEnd: days(-20) };
    const cancelled = async (subs: Sub[], more: Partial<World> = {}) => {
      const answer = await answerOf(subs, { closedAt, ...more });
      expect(answer).toMatchObject({ state: 'closed', goneAt: closedAt });
      return answer.cancelled;
    };
    expect(await cancelled([])).toBe(false);
    expect(await cancelled([sub('active', { periodEnd: days(9) })])).toBe(false);
    expect(await cancelled([sub('unpaid', over)], { since: days(-40) })).toBe(false);
    expect(await cancelled([sub('canceled', over)], { since: days(-40) })).toBe(false);
    const asked = sub('canceled', { ...over, asked: true });
    expect(await cancelled([asked], { since: days(-40) })).toBe(true);
    expect(await cancelled([sub('canceled', over)])).toBe(true);
  });

  it('it changes no other answer: the same rows with and without the mark', async () => {
    const over = { ended: days(-20), periodEnd: days(-20) };
    for (const since of [null, days(-40), days(-20), days(-3)]) {
      const plain = await answerOf([sub('canceled', over)], { since });
      const asked = await answerOf([sub('canceled', { ...over, asked: true })], { since });
      expect({ ...asked, cancelled: null }).toEqual({ ...plain, cancelled: null });
    }
  });

  it('the save of a subscription that is another workspace’s notes nothing', async () => {
    await rolledBack(async (c) => {
      const s = sub('past_due', { periodEnd: days(9) });
      await put(c, [s], { since: days(-3) });
      const other = await put(c, []);
      const theirs = { ...s, status: 'canceled', ended: 0, atPeriodEnd: true };
      await expect(save(c, [[other, theirs]])).rejects.toThrow('0 of 1 rows saved');
      expect(await noted(c, s)).toBeNull();
    });
  });
});

describe('Stripe gave up, and we never heard of the debt (D15)', () => {
  const old = () => sub('canceled', { ended: days(-300), periodEnd: days(-300) });
  const FROM = ['active', 'trialing', 'past_due'];
  const TO = ['unpaid', 'paused'];
  /** How many saves wait for a lock. */
  const waiting = () =>
    onDatabase((c) =>
      c.query(
        `select 1 from pg_stat_activity where datname = current_database()
          and wait_event_type = 'Lock' and query like '%auth_subscription_save%'`,
      ),
    ).then((rows) => rows.length);

  it('beside one that ended long ago: 14 days from each of the current states, then shut by their day', async () => {
    await rolledBack(async (c) => {
      for (const was of FROM) {
        for (const status of TO) {
          const label = `${was} to ${status}`;
          const s = sub(was, { periodEnd: days(-1) });
          const w = await put(c, [old(), s]);
          await save(c, [[w, { ...s, status }]]);
          expect(await about(c, w), label).toMatchObject({ stage: 'ok', openUntil: days(14) });
          await pass(c, [[w, days(2)]]);
          await save(c, [[w, { ...s, status, periodEnd: days(-3) }]]);
          expect(await about(c, w), label).toMatchObject({ stage: 'ok', openUntil: days(12) });
          // Given up for good within these days: none of them is taken back.
          await save(c, [[w, { ...s, status: 'canceled', ended: 0, periodEnd: days(-3) }]]);
          expect(await about(c, w), label).toMatchObject({ stage: 'ok', openUntil: days(12) });
          await pass(c, [[w, days(12)]]);
          expect(await about(c, w), label).toMatchObject({ stage: 'shut', shut: 0, goneAt: 0 });
        }
      }
    });
  });

  it('a workspace without a billing row gets the hold too', async () => {
    await rolledBack(async (c) => {
      const s = sub('active', { periodEnd: days(-1) });
      const w = await put(c, [old(), s]);
      await c.query('delete from platform.tenant_billing where tenant_id = $1::uuid', [w.id]);
      await save(c, [[w, { ...s, status: 'unpaid' }]]);
      expect(await about(c, w)).toMatchObject({ stage: 'ok', openUntil: days(14) });
    });
  });

  it('a hold that stands is never shortened: one without a day stays so, a longer one too', async () => {
    await rolledBack(async (c) => {
      for (const [until, openUntil, held] of [
        [Infinity, null, true],
        [days(30), days(30), false],
        [days(3), days(14), false],
      ] as const) {
        const s = sub('active', { periodEnd: days(-1) });
        const stands = { for: days(-300), at: days(-9), until };
        const w = await put(c, [old(), s], { hold: stands });
        await save(c, [[w, { ...s, status: 'unpaid' }]]);
        expect(await about(c, w), String(until)).toMatchObject({ stage: 'ok', openUntil, held });
      }
    });
  });

  it('not touched: a clock that runs, another that is current, none that ended, a row that did not run', async () => {
    await rolledBack(async (c) => {
      const cases: [string, Sub[], Partial<World>][] = [
        ['the clock runs', [old(), sub('active')], { since: days(-3) }],
        ['another runs', [old(), sub('active'), sub('active', { periodEnd: days(9) })], {}],
        ['none ended', [sub('active')], {}],
        ['only one that never began', [sub('incomplete_expired'), sub('active')], {}],
        ['it was `paused` already', [old(), sub('paused')], {}],
        ['it was `incomplete`', [old(), sub('incomplete')], {}],
      ];
      for (const [name, subs, more] of cases) {
        const w = await put(c, subs, more);
        const s = (subs.length === 1 ? subs[0] : subs[1]) as Sub;
        await save(c, [[w, { ...s, status: 'unpaid' }]]);
        expect((await stored(c, [w]))[0]?.hold, name).toBeNull();
      }
      const fresh = await put(c, [old()]);
      await save(c, [[fresh, sub('unpaid')]]);
      expect((await stored(c, [fresh]))[0]?.hold, 'no row of it before').toBeNull();
    });
  });

  it('two subscriptions given up at once, each in a save of its own: the later one finds none that runs', async () => {
    const [a, b] = [sub('active', { periodEnd: days(-1) }), sub('active', { periodEnd: days(-1) })];
    const w = world([old(), a, b]);
    await onDatabase((c) => seed(c, [w]));
    const giveUp = (c: SqlRunner, s: Sub) => save(c, [[w, { ...s, status: 'unpaid' }]]);
    await onDatabase(async (c) => {
      await c.query('begin');
      await giveUp(c, a);
      // It waits for the first one, or is through: either way both are given up in the end.
      let through = false;
      const second = onDatabase((o) => giveUp(o, b)).finally(() => {
        through = true;
      });
      await expect
        .poll(async () => through || (await waiting()) === 1, { timeout: 10_000 })
        .toBe(true);
      await c.query('commit');
      await second;
    });
    const answer = await onDatabase((c) => about(c, w));
    expect(answer).toMatchObject({ stage: 'ok', goneAt: null });
    expect(answer.openUntil).toBeGreaterThan(days(13.9));
  });

  it('charged again and given up again: 14 days from the last time, never more', async () => {
    await rolledBack(async (c) => {
      const s = sub('active', { periodEnd: days(-1) });
      const w = await put(c, [old(), s]);
      const turn = (status: string) => save(c, [[w, { ...s, status, periodEnd: days(-1) }]]);
      for (let n = 0; n < 4; n += 1) {
        await turn('unpaid');
        await turn('paused');
        await turn('unpaid');
        expect(await about(c, w), String(n)).toMatchObject({ stage: 'ok', openUntil: days(14) });
        await pass(c, [[w, days(3)]]);
        await turn('unpaid');
        expect(await about(c, w), String(n)).toMatchObject({ stage: 'ok', openUntil: days(11) });
        await turn('active');
      }
      await turn('unpaid');
      await pass(c, [[w, days(14)]]);
      expect(await about(c, w)).toMatchObject({ stage: 'shut', shut: 0 });
    });
  });

  it('two deliveries of it at once: the second finds it turned and lengthens nothing', async () => {
    const s = sub('active', { periodEnd: days(-1) });
    const w = world([old(), s]);
    await onDatabase((c) => seed(c, [w]));
    const turn = () => onDatabase((c) => save(c, [[w, { ...s, status: 'unpaid' }]]));
    const held = () =>
      onDatabase((c) =>
        c.query(
          `select end_hold_at::text as at, end_hold_until::text as until from platform.tenant_billing
            where tenant_id = $1::uuid`,
          [w.id],
        ),
      );
    await onDatabase(async (c) => {
      await c.query('begin');
      await save(c, [[w, { ...s, status: 'unpaid' }]]);
      const second = turn();
      await expect.poll(waiting, { timeout: 10_000 }).toBe(1);
      await c.query('commit');
      const first = await held();
      expect(first[0]?.until).not.toBeNull();
      await second;
      expect(await held()).toEqual(first);
    });
    await turn();
    expect((await onDatabase((c) => stored(c, [w])))[0]?.hold?.until).toBeLessThanOrEqual(days(14));
  });
});
