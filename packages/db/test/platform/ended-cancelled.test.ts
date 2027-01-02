// Migration 5990, decisions D13 and D15 of autobuild/SPEC.md (track TUI26): `cancelled` of `workspace_end`
// says whether a workspace is over because an end was asked for, also while a debt decides and `ended_at` is
// null; and a subscription Stripe gave up, whose debt we never heard of, shuts nobody at once: 14 days from
// the moment we first hear of it, be it `unpaid`, `paused` or the end (TUI26S02d), or from the end when no mail
// had named a day by then; and who paid behind the end has what he paid for (TUI26S02e). The rows come
// as the servers save them (`auth_subscription_save`), unless a case says that they were there before. Times
// are seconds from now (ended-support.ts).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import {
  type Answer,
  clock,
  DAY,
  hold,
  invoicePaid,
  notices,
  onDatabase,
  ownDatabase,
  paidFor,
  paidUnclocked,
  pass,
  read,
  rolledBack,
  type Sub,
  save,
  seed,
  setPass,
  stored,
  sub,
  told,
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

  it('ended by Stripe after failed payments, never asked: false while the debt is open, and once it is paid', async () => {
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
        // Paid: the debt no longer decides and `ended_at` is a day, but nobody asked for that end (D15).
        await hold(c, [[w, null]]);
        await clock(c, [[w, null]]);
        const paid = { endedAt: 0, cancelled: false };
        expect(await about(c, w), status).toMatchObject({ stage: 'ok', ...paid });
        await pass(c, [[w, days(14)]]);
        expect(await about(c, w), status).toMatchObject({ stage: 'shut', cancelled: false });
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

  it('the late end of one that was left behind counts by its period, as while it was left behind', async () => {
    await rolledBack(async (c) => {
      for (const since of [null, days(-60)]) {
        for (const status of ['unpaid', 'paused']) {
          for (const [asked, leftSince] of [
            [true, days(-200)],
            [false, days(-2)],
          ] as const) {
            const over = sub('canceled', { ended: days(-20), periodEnd: days(-20), asked: true });
            const behind = sub(status, { periodEnd: leftSince, unpaid: true });
            const w = await put(c, [over, behind], { since });
            const before = await about(c, w);
            expect(before.cancelled, status).toBe(asked);
            await save(c, [[w, { ...behind, status: 'canceled', ended: 0 }]]);
            expect(await noted(c, behind)).toEqual({ asked: false, unpaid: true });
            expect((await about(c, w)).cancelled, `${status} that ended late`).toBe(asked);
          }
        }
      }
      // One whose period was paid counts by the day it ended, as ever.
      const over = sub('canceled', { ended: days(-20), periodEnd: days(-20), asked: true });
      const paid = sub('canceled', { ended: days(-1), periodEnd: days(-200), noted: true });
      const w = await put(c, [over, paid], { since: days(-60) });
      expect((await about(c, w)).cancelled).toBe(false);
    });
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
          // Given up for good within these days: none of them is taken back. No mail had named one: from now.
          await save(c, [[w, { ...s, status: 'canceled', ended: 0, periodEnd: days(-3) }]]);
          expect(await about(c, w), label).toMatchObject({ stage: 'ok', openUntil: days(14) });
          await pass(c, [[w, days(14)]]);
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

describe('told by the end itself, or before it; once per debt (D15, TUI26S02d)', () => {
  const old = () => sub('canceled', { ended: days(-300), periodEnd: days(-300) });
  const RUNS = ['active', 'trialing', 'past_due'];
  const LEFT = ['unpaid', 'paused'];
  /** Stripe ends it now, or `ended` seconds from now, in an event without either mark. */
  const over = (s: Sub, ended = 0): Sub => ({ ...s, ...NO_MARKS, status: 'canceled', ended });
  const turned = (s: Sub, status: string): Sub => ({ ...s, status });
  const heldOf = async (c: SqlRunner, w: World) => (await stored(c, [w]))[0]?.hold ?? null;
  const debtOf = async (c: SqlRunner, s: Sub) => {
    const [row] = await c.query(
      `select debt_heard_at is not null as heard, debt_known as known
         from platform.billing_end_checks where stripe_subscription_id = $1`,
      [s.id],
    );
    return row ?? null;
  };
  const OPEN14 = { state: 'active', stage: 'ok', openUntil: days(14), goneAt: null };

  it('given up, then ended: 14 days from the end, each heard twice; then shut, never longer', async () => {
    await rolledBack(async (c) => {
      for (const was of RUNS) {
        for (const status of LEFT) {
          const label = `${was} to ${status}`;
          const s = sub(was, { periodEnd: days(-1) });
          const w = await put(c, [s]);
          for (const _ of [1, 2]) await save(c, [[w, turned(s, status)]]);
          // Alone it is no end (D2): open, and nothing says until when.
          expect(await about(c, w), label).toMatchObject({ stage: 'ok', openUntil: null });
          expect(await heldOf(c, w), label).toBeNull();
          await pass(c, [[w, days(5)]]);
          const end = over({ ...s, periodEnd: days(-6) });
          for (const _ of [1, 2]) await save(c, [[w, end]]);
          const there = { stage: 'ok', openUntil: days(14), endedAt: 0, cancelled: false };
          expect(await about(c, w), label).toMatchObject(there);
          await pass(c, [[w, days(3)]]);
          await save(c, [[w, { ...end, ended: days(-3), periodEnd: days(-9) }]]);
          expect(await about(c, w), label).toMatchObject({ stage: 'ok', openUntil: days(11) });
          await pass(c, [[w, days(11) - 1]]);
          expect(await about(c, w), label).toMatchObject({ stage: 'ok', openUntil: 1 });
          await pass(c, [[w, 1]]);
          const shut = { stage: 'shut', shut: 0, goneAt: 0, deleteAt: days(90), cancelled: false };
          expect(await about(c, w), label).toMatchObject(shut);
        }
      }
    });
  });

  it('only the end is heard: 14 days from then, however late it comes, or the end of its period', async () => {
    await rolledBack(async (c) => {
      for (const was of RUNS) {
        for (const [ended, periodEnd, openUntil] of [
          [0, days(-1), days(14)],
          [0, days(9), days(14)],
          [days(-4), days(-9), days(14)],
          // Our row holds the period only, and what is not known to be unpaid counts as paid (D2).
          [0, days(20), days(20)],
        ] as const) {
          const label = `${was}, ${ended / DAY}, ${periodEnd / DAY}`;
          const s = sub(was, { periodEnd: days(-1) });
          const w = await put(c, [s]);
          for (const _ of [1, 2]) await save(c, [[w, { ...over(s, ended), periodEnd }]]);
          const there = { stage: 'ok', openUntil, goneAt: null, cancelled: false };
          expect(await about(c, w), label).toMatchObject(there);
          await pass(c, [[w, openUntil]]);
          expect(await about(c, w), label).toMatchObject({ stage: 'shut', shut: 0, goneAt: 0 });
          expect(await about(c, w), label).toMatchObject({ cancelled: false });
        }
      }
    });
  });

  it('beside one that ended long ago it is the same, and an older hold stays when it is longer', async () => {
    await rolledBack(async (c) => {
      const s = sub('active', { periodEnd: days(-1) });
      const w = await put(c, [old(), s]);
      await save(c, [[w, over(s)]]);
      expect(await about(c, w)).toMatchObject({ ...OPEN14, cancelled: false });
      const t = sub('active', { periodEnd: days(-1) });
      const stands = { for: days(1), at: days(-9), until: days(30) };
      const v = await put(c, [old(), t], { hold: stands });
      await save(c, [[v, over(t)]]);
      expect(await about(c, v)).toMatchObject({ stage: 'ok', openUntil: days(30) });
    });
  });

  it('ended later than those 14 days, no day ever named: 14 days from the end', async () => {
    await rolledBack(async (c) => {
      for (const status of LEFT) {
        const s = sub('active', { periodEnd: days(-1) });
        const w = await put(c, [s]);
        await save(c, [[w, turned(s, status)]]);
        await pass(c, [[w, days(20)]]);
        expect(await about(c, w)).toMatchObject({ stage: 'ok' });
        await save(c, [[w, over({ ...s, periodEnd: days(-21) })]]);
        expect(await about(c, w)).toMatchObject({ ...OPEN14, keepUntil: days(104) });
      }
    });
  });

  it('an end that was asked for: no day more, whoever holds the mark and whatever it was before', async () => {
    await rolledBack(async (c) => {
      for (const was of [...RUNS, ...LEFT]) {
        for (const mark of [{ atPeriodEnd: true }, { cancelAt: 0 }]) {
          for (const where of ['row', 'call', 'both']) {
            const label = `${was}, ${JSON.stringify(mark)}, ${where}`;
            const s = sub(was, { periodEnd: 0, ...(where !== 'call' && mark) });
            const w = await put(c, [s]);
            const end = { ...over(s), ...(where !== 'row' && mark) };
            for (const _ of [1, 2]) await save(c, [[w, end]]);
            const shut = { stage: 'shut', shut: 0, endedAt: 0, goneAt: 0, cancelled: true };
            expect(await about(c, w), label).toMatchObject(shut);
            expect(await heldOf(c, w), label).toBeNull();
          }
        }
      }
      // Heard of first, then asked for: the same.
      const s = sub('active', { periodEnd: days(-1) });
      const w = await put(c, [s]);
      await save(c, [[w, turned(s, 'unpaid')]]);
      await save(c, [[w, { ...turned(s, 'unpaid'), atPeriodEnd: true }]]);
      await save(c, [[w, over(s)]]);
      expect(await about(c, w)).toMatchObject({ stage: 'shut', shut: 0, cancelled: true });
    });
  });

  it('a debt we knew of: no day more, while it runs and after it was forgiven', async () => {
    await rolledBack(async (c) => {
      for (const was of [...RUNS, ...LEFT]) {
        const s = sub(was, { periodEnd: days(-1) });
        const w = await put(c, [s]);
        await clock(c, [[w, days(-9)]]);
        await save(c, [[w, over(s)]]);
        expect(await about(c, w), was).toMatchObject({
          ...OWES,
          state: 'past_due',
          restricted: days(5),
        });
        expect(await heldOf(c, w), was).toBeNull();
        // The clock ran and was stopped without a payment before the end came.
        const v = await put(c, [{ ...s, id: sub('').id }]);
        const t = v.subs[0] as Sub;
        await clock(c, [[v, days(-9)]]);
        await clock(c, [[v, null]]);
        expect(await debtOf(c, t), was).toEqual({ heard: false, known: true });
        await save(c, [[v, over(t)]]);
        expect(await about(c, v), was).toMatchObject({ stage: 'shut', shut: 0 });
        expect(await heldOf(c, v), was).toBeNull();
      }
    });
  });

  it('a debt we knew of that was paid is over: given up again it is a new one', async () => {
    await rolledBack(async (c) => {
      const s = sub('past_due', { periodEnd: days(-1) });
      const paid = {
        'the payment is heard of': async (w: World) => {
          expect(await hold(c, [[w, null]])).toEqual([null]);
          await clock(c, [[w, null]]);
        },
        'only that it runs again': async (w: World) => {
          await clock(c, [[w, null]]);
          await save(c, [[w, turned(w.subs[0] as Sub, 'active')]]);
        },
      };
      for (const [name, pay] of Object.entries(paid)) {
        const w = await put(c, [{ ...s, id: sub('').id }]);
        const t = w.subs[0] as Sub;
        await clock(c, [[w, days(-9)]]);
        expect(await debtOf(c, t), name).toEqual({ heard: false, known: true });
        await pay(w);
        expect(await debtOf(c, t), name).toEqual({ heard: false, known: false });
        await save(c, [[w, over(t)]]);
        expect(await about(c, w), name).toMatchObject(OPEN14);
      }
      // It runs again at Stripe while the clock still runs: that proves no payment of all that is owed.
      const w = await put(c, [{ ...s, id: sub('').id }]);
      await clock(c, [[w, days(-9)]]);
      await save(c, [[w, turned(w.subs[0] as Sub, 'active')]]);
      expect(await debtOf(c, w.subs[0] as Sub)).toEqual({ heard: false, known: true });
    });
  });

  it('beside another that can go on: nobody can say whose debt it was, so it counts as not known', async () => {
    await rolledBack(async (c) => {
      const [a, b] = [
        sub('unpaid', { periodEnd: days(-40) }),
        sub('active', { periodEnd: days(-1) }),
      ];
      const w = await put(c, [a, b]);
      await clock(c, [[w, days(-3)]]);
      await clock(c, [[w, null]]);
      expect([await debtOf(c, a), await debtOf(c, b)]).toEqual([null, null]);
      await save(c, [[w, over(b)]]);
      expect(await about(c, w)).toMatchObject(OPEN14);
    });
  });

  it('paid within the 14 days: open, and nothing is left that a later end could use', async () => {
    await rolledBack(async (c) => {
      for (const subs of [() => [], () => [old()], () => [{ ...old(), periodEnd: days(10) }]]) {
        for (const status of LEFT) {
          const s = sub('active', { periodEnd: days(-1) });
          const w = await put(c, [...subs(), s]);
          await save(c, [[w, turned(s, status)]]);
          await pass(c, [[w, days(2)]]);
          const paid = { ...turned(s, 'active'), periodEnd: days(5) };
          for (const _ of [1, 2]) await save(c, [[w, paid]]);
          expect(await about(c, w)).toMatchObject({ stage: 'ok', openUntil: null });
          expect(await heldOf(c, w)).toBeNull();
          expect(await debtOf(c, s)).toEqual({ heard: false, known: false });
          const last = Math.max(days(5), ...subs().map((o) => (o.periodEnd as number) - days(2)));
          await save(c, [[w, { ...paid, status: 'canceled', atPeriodEnd: true, ended: days(5) }]]);
          expect(await about(c, w)).toMatchObject({ openUntil: last, cancelled: true });
        }
      }
      // The debt was heard of in between, and its payment.
      const s = sub('active', { periodEnd: days(-1) });
      const w = await put(c, [{ ...old(), periodEnd: days(10) }, s]);
      await save(c, [[w, turned(s, 'unpaid')]]);
      await clock(c, [[w, days(-3)]]);
      await save(c, [[w, turned(s, 'active')]]);
      expect(await hold(c, [[w, null]])).toEqual([null]);
      await clock(c, [[w, null]]);
      expect(await heldOf(c, w)).toBeNull();
      expect(await debtOf(c, s)).toEqual({ heard: false, known: false });
    });
  });

  it('a hold that is not of this debt outlives the payment', async () => {
    await rolledBack(async (c) => {
      for (const until of [days(30), Infinity]) {
        const s = sub('active', { periodEnd: days(-1) });
        const w = await put(c, [old(), s], { hold: { for: days(-300), at: days(-9), until } });
        await save(c, [[w, turned(s, 'unpaid')]]);
        await save(c, [[w, turned(s, 'active')]]);
        expect(await heldOf(c, w)).toMatchObject({ until });
      }
    });
  });

  it('paid again and given up again, and given up twice without a payment between: 14 days from the end', async () => {
    await rolledBack(async (c) => {
      const s = sub('active', { periodEnd: days(-1) });
      const w = await put(c, [s]);
      await save(c, [[w, turned(s, 'unpaid')]]);
      await pass(c, [[w, days(6)]]);
      await save(c, [[w, turned(s, 'active')]]);
      await save(c, [[w, turned(s, 'unpaid')]]);
      await pass(c, [[w, days(1)]]);
      await save(c, [[w, over(s)]]);
      expect(await about(c, w)).toMatchObject(OPEN14);
      for (const between of [['paused'], ['past_due'], ['past_due', 'paused', 'past_due']]) {
        for (const beside of [[], [old()]]) {
          const t = sub('active', { periodEnd: days(-1) });
          const v = await put(c, [...beside, t]);
          await save(c, [[v, turned(t, 'unpaid')]]);
          for (const status of between) {
            await pass(c, [[v, days(1)]]);
            await save(c, [[v, turned(t, status)]]);
          }
          await save(c, [[v, turned(t, 'unpaid')]]);
          // Until it ends the first day counts, where there is one to count for.
          const openUntil = beside.length > 0 ? days(14 - between.length) : null;
          expect(await about(c, v), between.join()).toMatchObject({ stage: 'ok', openUntil });
          await save(c, [[v, over(t)]]);
          expect(await about(c, v), between.join()).toMatchObject(OPEN14);
        }
      }
    });
  });

  it('the debt is heard of late: its stages decide from its first day; paid then, 14 days from the payment', async () => {
    await rolledBack(async (c) => {
      const s = sub('active', { periodEnd: days(-1) });
      const w = await put(c, [s]);
      await save(c, [[w, over(s)]]);
      await pass(c, [[w, days(2)]]);
      await clock(c, [[w, days(-5)]]);
      const first = { ...OWES, state: 'past_due', restricted: days(9), shut: days(25) };
      expect(await about(c, w)).toMatchObject({ ...first, cancelled: false });
      await pass(c, [[w, days(10)]]);
      expect(await about(c, w)).toMatchObject({ stage: 'restricted' });
      expect(await hold(c, [[w, null]])).toEqual([days(14)]);
      await clock(c, [[w, null]]);
      expect(await about(c, w)).toMatchObject(OPEN14);
      // Forgiven instead: the days that were given stand, and no more.
      const t = sub('active', { periodEnd: days(-1) });
      const v = await put(c, [t]);
      await save(c, [[v, over(t)]]);
      await clock(c, [[v, days(-5)]]);
      await pass(c, [[v, days(3)]]);
      await clock(c, [[v, null]]);
      expect(await about(c, v)).toMatchObject({ stage: 'ok', openUntil: days(11) });
    });
  });

  it('paid after the end while no clock ran: 14 days from the payment, as after every debt; heard again, no more', async () => {
    await rolledBack(async (c) => {
      /** What `invoice.paid` does with the clock when none runs. */
      const paid = (w: World) =>
        c.query(
          `select platform_api.billing_clock_save($1::uuid, null, platform_api.billing_clock_at($1::uuid), now())`,
          [w.id],
        );
      for (const heardFirst of [true, false]) {
        const s = sub('active', { periodEnd: days(-1) });
        const w = await put(c, [s]);
        if (heardFirst) await save(c, [[w, turned(s, 'unpaid')]]);
        await save(c, [[w, over({ ...s, periodEnd: days(9) })]]);
        await pass(c, [[w, days(10)]]);
        expect(await about(c, w)).toMatchObject({ stage: 'ok', openUntil: days(4) });
        await paid(w);
        expect(await about(c, w)).toMatchObject(OPEN14);
        await pass(c, [[w, days(1)]]);
        await paid(w);
        expect(await about(c, w)).toMatchObject({ stage: 'ok', openUntil: days(13) });
      }
      // The period that was paid after all counts in full.
      const y = sub('active', { periodEnd: days(-1) });
      const year = await put(c, [y]);
      await save(c, [[year, turned(y, 'unpaid')]]);
      await save(c, [[year, over({ ...y, periodEnd: days(300) })]]);
      expect(await about(c, year)).toMatchObject(OPEN14);
      await paid(year);
      expect(await about(c, year)).toMatchObject({ stage: 'ok', openUntil: days(300) });
      // Nothing was heard of, an end that was asked for, closed by staff: a payment opens nothing.
      const plain = sub('canceled', { ended: days(-3), periodEnd: days(-3) });
      const asked = { ...plain, id: sub('').id, asked: true, heard: days(-5), unpaid: true };
      const given = { ...plain, id: sub('').id, heard: days(-5) };
      for (const [one, more] of [
        [plain, {}],
        [asked, {}],
        [given, { closedAt: days(-1) }],
      ] as const) {
        const w = await put(c, [one], more);
        await paid(w);
        expect(await heldOf(c, w)).toBeNull();
      }
      // It is `unpaid` still when the payment is heard of: a new debt the next time.
      const t = sub('active', { periodEnd: days(-1) });
      const v = await put(c, [t]);
      await save(c, [[v, turned(t, 'unpaid')]]);
      await pass(c, [[v, days(20)]]);
      await paid(v);
      expect(await debtOf(c, t)).toEqual({ heard: false, known: false });
      await save(c, [[v, over(t)]]);
      expect(await about(c, v)).toMatchObject(OPEN14);
      // Beside an old one: the days of the payment go when it runs again.
      const r = sub('active', { periodEnd: days(-1) });
      const u = await put(c, [old(), r]);
      await save(c, [[u, turned(r, 'unpaid')]]);
      await pass(c, [[u, days(5)]]);
      await paid(u);
      expect(await about(c, u)).toMatchObject(OPEN14);
      await save(c, [[u, turned(r, 'active')]]);
      expect(await heldOf(c, u)).toBeNull();
    });
  });

  it('given up beside another that was then cancelled as asked: the last invoice of that one opens nothing', async () => {
    await rolledBack(async (c) => {
      const paid = (w: World) =>
        c.query(
          `select platform_api.billing_clock_save($1::uuid, null, platform_api.billing_clock_at($1::uuid), now())`,
          [w.id],
        );
      for (const became of ['unpaid', 'paused', 'canceled']) {
        for (const mark of [{ atPeriodEnd: true }, { cancelAt: 0 }]) {
          const label = `${became}, ${JSON.stringify(mark)}`;
          const [a, b] = [sub('active', { periodEnd: days(-1) }), sub('active')];
          const w = await put(c, [a]);
          await save(c, [[w, turned(a, 'unpaid')]]);
          await pass(c, [[w, days(3)]]);
          // Another one is bought, runs, and is cancelled by its customer; the first is left behind.
          await save(c, [[w, { ...b, periodEnd: days(20) }]]);
          if (became !== 'unpaid') {
            await save(c, [[w, became === 'canceled' ? over(a) : turned(a, became)]]);
          }
          await pass(c, [[w, days(20)]]);
          await save(c, [[w, { ...over(b), ...mark, periodEnd: 0 }]]);
          const shut = { stage: 'shut', shut: 0, endedAt: 0, goneAt: 0, cancelled: true };
          expect(await about(c, w), label).toMatchObject(shut);
          await paid(w);
          expect(await heldOf(c, w), label).toBeNull();
          expect(await about(c, w), label).toMatchObject(shut);
        }
      }
      // Given up after such an end, the debt is of the one the workspace ran on: its payment opens it.
      for (const status of [...LEFT, 'canceled']) {
        const s = sub('active', { periodEnd: days(-1) });
        const w = await put(c, [{ ...old(), asked: true, atPeriodEnd: true }, s]);
        await save(c, [[w, status === 'canceled' ? over(s) : turned(s, status)]]);
        await pass(c, [[w, days(20)]]);
        expect(await about(c, w), status).toMatchObject({ stage: 'shut' });
        await paid(w);
        expect(await about(c, w), status).toMatchObject(OPEN14);
      }
    });
  });

  it('a payment that does not settle the debt: 14 days from it, and `unpaid` again adds none', async () => {
    await rolledBack(async (c) => {
      const paid = (w: World) =>
        c.query(
          `select platform_api.billing_clock_save($1::uuid, null, platform_api.billing_clock_at($1::uuid), now())`,
          [w.id],
        );
      const s = sub('active', { periodEnd: days(-1) });
      const w = await put(c, [old(), s]);
      await save(c, [[w, turned(s, 'unpaid')]]);
      await pass(c, [[w, days(10)]]);
      await paid(w);
      expect(await about(c, w)).toMatchObject(OPEN14);
      // The mail of that day lets it stand.
      expect(await notices(c, w)).toHaveLength(1);
      for (const [left, status] of [
        [13, 'unpaid'],
        [12, 'paused'],
        [11, 'past_due'],
        [10, 'unpaid'],
        [9, 'canceled'],
      ] as const) {
        await pass(c, [[w, days(1)]]);
        await save(c, [[w, status === 'canceled' ? over(s) : turned(s, status)]]);
        const openUntil = status === 'past_due' ? null : days(left);
        expect(await about(c, w), status).toMatchObject({ stage: 'ok', openUntil });
      }
      await pass(c, [[w, days(9)]]);
      expect(await about(c, w)).toMatchObject({ stage: 'shut', shut: 0 });
      // Alone it is open while it is `unpaid`; the days come once, with the end.
      const t = sub('active', { periodEnd: days(-1) });
      const v = await put(c, [t]);
      await save(c, [[v, turned(t, 'unpaid')]]);
      await pass(c, [[v, days(10)]]);
      await paid(v);
      for (const _ of [1, 2, 3]) {
        await save(c, [[v, turned(t, 'unpaid')]]);
        await pass(c, [[v, days(2)]]);
      }
      for (const _ of [1, 2]) await save(c, [[v, over(t)]]);
      expect(await about(c, v)).toMatchObject(OPEN14);
      await pass(c, [[v, days(14)]]);
      expect(await about(c, v)).toMatchObject({ stage: 'shut', shut: 0 });
    });
  });

  it('two subscriptions: from the first end, once for both; an end that was asked for is prolonged by none', async () => {
    await rolledBack(async (c) => {
      const pair = () => [
        sub('active', { periodEnd: days(-1) }),
        sub('active', { periodEnd: days(-1) }),
      ];
      for (const last of ['unpaid', 'canceled']) {
        const [a, b] = pair() as [Sub, Sub];
        const w = await put(c, [a, b]);
        await save(c, [[w, turned(a, 'unpaid')]]);
        await pass(c, [[w, days(3)]]);
        expect(await about(c, w)).toMatchObject({ stage: 'ok', openUntil: null });
        await save(c, [[w, last === 'canceled' ? over(b) : turned(b, last)]]);
        await pass(c, [[w, days(1)]]);
        await save(c, [[w, over(a)]]);
        const openUntil = days(last === 'canceled' ? 13 : 14);
        expect(await about(c, w), last).toMatchObject({ stage: 'ok', openUntil });
        await save(c, [[w, over(b, last === 'canceled' ? days(-1) : 0)]]);
        expect(await about(c, w), last).toMatchObject({ stage: 'ok', openUntil });
      }
      // The one it ran on was cancelled, and is shut: ending what was left behind opens nothing.
      const [a, b] = pair() as [Sub, Sub];
      const w = await put(c, [a, b]);
      await save(c, [[w, turned(a, 'unpaid')]]);
      await save(c, [[w, { ...over(b), atPeriodEnd: true }]]);
      expect(await about(c, w)).toMatchObject({ stage: 'shut', shut: 0 });
      await pass(c, [[w, days(1)]]);
      await save(c, [[w, over(a)]]);
      expect(await about(c, w)).toMatchObject({ stage: 'shut' });
      expect(await heldOf(c, w)).toBeNull();
      // Another one still runs: nothing to hold.
      const [x, y] = pair() as [Sub, Sub];
      const v = await put(c, [x, y]);
      await save(c, [[v, turned(x, 'unpaid')]]);
      await save(c, [[v, over(x)]]);
      expect(await heldOf(c, v)).toBeNull();
      expect(await about(c, v)).toMatchObject({ stage: 'ok' });
    });
  });

  it('not touched: a first payment that never came, a row that was not there, another workspace’s', async () => {
    await rolledBack(async (c) => {
      const s = sub('incomplete');
      const w = await put(c, [s]);
      await save(c, [[w, over(s)]]);
      expect(await heldOf(c, w)).toBeNull();
      const fresh = await put(c, []);
      await save(c, [[fresh, over(sub(''))]]);
      expect(await heldOf(c, fresh)).toBeNull();
      const theirs = sub('active');
      const owner = await put(c, [theirs]);
      const other = await put(c, []);
      for (const wrong of [turned(theirs, 'unpaid'), over(theirs), theirs]) {
        await expect(save(c, [[other, wrong]])).rejects.toThrow('0 of 1 rows saved');
      }
      expect(await debtOf(c, theirs)).toBeNull();
      expect([await heldOf(c, other), await heldOf(c, owner)]).toEqual([null, null]);
    });
  });

  it('the first row comes as `unpaid`: heard of then', async () => {
    await rolledBack(async (c) => {
      const s = sub('unpaid', { periodEnd: days(-1) });
      const w = await put(c, []);
      await save(c, [[w, s]]);
      await pass(c, [[w, days(4)]]);
      expect(await debtOf(c, s)).toEqual({ heard: true, known: false });
      await save(c, [[w, over(s)]]);
      expect(await about(c, w)).toMatchObject(OPEN14);
    });
  });

  it('two deliveries of the end at once: the second finds it over and changes nothing', async () => {
    const s = sub('active', { periodEnd: days(-1) });
    const w = world([s]);
    await onDatabase((c) => seed(c, [w]));
    const both = await onDatabase(async (c) => {
      await c.query('begin');
      await save(c, [[w, over(s)]]);
      const second = onDatabase((o) => save(o, [[w, over(s)]]));
      await expect
        .poll(
          () =>
            onDatabase((o) =>
              o.query(
                `select 1 from pg_stat_activity where datname = current_database()
                  and wait_event_type = 'Lock' and query like '%auth_subscription_save%'`,
              ),
            ).then((rows) => rows.length),
          { timeout: 10_000 },
        )
        .toBe(1);
      await c.query('commit');
      const text = `select end_hold_at::text as at, end_hold_until::text as until
                      from platform.tenant_billing where tenant_id = $1::uuid`;
      const first = await c.query(text, [w.id]);
      await second;
      return [first, await c.query(text, [w.id])];
    });
    expect(both[0]?.[0]?.until).not.toBeNull();
    expect(both[1]).toEqual(both[0]);
  });

  it('clocks that run when the migration comes: the debt of one subscription is known, of several nobody’s', async () => {
    const file = new URL('../../migrations/platform/5990_workspace_end.sql', import.meta.url);
    const text = /^insert into platform\.billing_end_checks [\s\S]*?;$/m.exec(
      readFileSync(file, 'utf8'),
    )?.[0];
    expect(text).toBeDefined();
    await rolledBack(async (c) => {
      const owes = { since: days(-3) };
      const [one, beside, two] = [sub('past_due'), sub('unpaid'), [sub('unpaid'), sub('active')]];
      const pays = sub('active');
      await put(c, [one], owes);
      await put(c, [old(), beside], owes);
      await put(c, two, owes);
      await put(c, [pays]);
      await c.query(text as string);
      expect(await Promise.all([one, beside, ...two, pays].map((s) => debtOf(c, s)))).toEqual([
        { heard: false, known: true },
        { heard: false, known: true },
        null,
        null,
        null,
      ]);
    });
  });
});

describe('never shut out by the first message (D15, TUI26S02e)', () => {
  const old = (more: Partial<Sub> = {}) =>
    sub('canceled', { ended: days(-300), periodEnd: days(-300), asked: true, ...more });
  const LEFT = ['unpaid', 'paused'];
  const fresh = () => sub('active', { periodEnd: days(-1) });
  const over = (s: Sub, more: Partial<Sub> = {}): Sub => ({
    ...s,
    ...NO_MARKS,
    status: 'canceled',
    ended: 0,
    ...more,
  });
  const turned = (s: Sub, status: string): Sub => ({ ...s, status });
  const OPEN14 = { state: 'active', stage: 'ok', openUntil: days(14), goneAt: null };
  const SHUT = { stage: 'shut', shut: 0, goneAt: 0 };
  const opens = (n: number) => expect.stringMatching(new RegExp(`^ending:.*:open:${dayIn(n)}$`));
  const dayIn = (n: number) => new Date(Date.now() + n * DAY * 1000).toISOString().slice(0, 10);

  it('given up, no mail, ended long after or soon: 14 days from the end, one mail, then shut and one more', async () => {
    await rolledBack(async (c) => {
      for (const status of LEFT) {
        for (const waited of [3, 13.9, 14, 40]) {
          const label = `${status}, ${waited}`;
          const s = fresh();
          const w = await put(c, [s]);
          await save(c, [[w, turned(s, status)]]);
          expect(await notices(c, w), label).toEqual([]);
          await pass(c, [[w, days(waited)]]);
          for (const _ of [1, 2]) await save(c, [[w, over(s)]]);
          expect(await about(c, w), label).toMatchObject({ ...OPEN14, cancelled: false });
          expect(await notices(c, w), label).toEqual([opens(14)]);
          expect(await notices(c, w), label).toEqual([]);
          await pass(c, [[w, days(14)]]);
          expect(await about(c, w), label).toMatchObject({ ...SHUT, cancelled: false });
          const last = await notices(c, w);
          expect(last, label).toEqual([expect.stringMatching(/^ended:/)]);
        }
      }
    });
  });

  it('the same end again, before and after the 14 days, mailed or not, and the row given up anew: no second start', async () => {
    await rolledBack(async (c) => {
      for (const mailed of [true, false]) {
        const s = fresh();
        const w = await put(c, [s]);
        await save(c, [[w, turned(s, 'unpaid')]]);
        await pass(c, [[w, days(20)]]);
        await save(c, [[w, over(s)]]);
        if (mailed) await notices(c, w);
        await pass(c, [[w, days(5)]]);
        const again = over(s, { ended: days(-5) });
        // The end once more; what was before it, written over it, as an old server did; the end after that.
        for (const said of [again, turned(s, 'unpaid'), turned(s, 'past_due'), again]) {
          await save(c, [[w, said]]);
        }
        expect(await about(c, w)).toMatchObject({ stage: 'ok', openUntil: days(9) });
        await pass(c, [[w, days(9)]]);
        expect(await about(c, w)).toMatchObject(SHUT);
        const late = over(s, { ended: days(-14) });
        for (const said of [late, turned(s, 'unpaid'), late]) await save(c, [[w, said]]);
        expect(await about(c, w)).toMatchObject({ stage: 'shut', shut: 0 });
      }
    });
  });

  it('beside an older one: a mail that named the day lets it stand; a notice that lapsed named nothing', async () => {
    await rolledBack(async (c) => {
      for (const status of LEFT) {
        for (const waited of [5, 20]) {
          for (const mailed of [true, false]) {
            const label = `${status}, ${waited}, ${mailed}`;
            const s = fresh();
            const w = await put(c, [old(), s]);
            await save(c, [[w, turned(s, status)]]);
            expect(await about(c, w), label).toMatchObject(OPEN14);
            expect(await notices(c, w, mailed), label).toEqual([opens(14)]);
            await pass(c, [[w, days(waited)]]);
            await save(c, [[w, over(s)]]);
            const there = await about(c, w);
            if (!mailed) expect(there, label).toMatchObject(OPEN14);
            else if (waited === 5)
              expect(there, label).toMatchObject({ stage: 'ok', openUntil: days(9) });
            else expect(there, label).toMatchObject({ stage: 'shut', cancelled: false });
            // Once: the end again gives nothing, mailed since or not.
            await pass(c, [[w, days(1)]]);
            await save(c, [[w, over(s, { ended: days(-1) })]]);
            if (!mailed)
              expect(await about(c, w), label).toMatchObject({ stage: 'ok', openUntil: days(13) });
          }
        }
      }
    });
  });

  it('a mail that failed, or that of an earlier debt handed over late, named no day for this one', async () => {
    await rolledBack(async (c) => {
      for (const day of [null, 12, 14]) {
        const s = fresh();
        const w = await put(c, [old(), s]);
        await save(c, [[w, turned(s, 'unpaid')]]);
        // Claimed, and never told: the mail is still on its way, or failed.
        await c.query('select * from platform_api.billing_notices_claim(100000)');
        await pass(c, [[w, days(2)]]);
        if (day !== null) {
          await save(c, [[w, s]]);
          await save(c, [[w, turned(s, 'unpaid')]]);
          // Now it is handed over: 12 is the day of the debt that was paid, 14 the day of this one.
          await told(c, [[w, days(day)]]);
        }
        await pass(c, [[w, days(5)]]);
        await save(c, [[w, over(s)]]);
        expect((await about(c, w)).openUntil, String(day)).toBe(days(day === 14 ? 9 : 14));
      }
    });
  });

  it('told when it had no day yet: the mail named one, and it stands', async () => {
    await rolledBack(async (c) => {
      const s = fresh();
      const stands = { for: days(-300), at: days(-1), until: Infinity };
      const w = await put(c, [old(), s], { hold: stands });
      await save(c, [[w, turned(s, 'unpaid')]]);
      expect(await about(c, w)).toMatchObject({ held: true });
      expect(await notices(c, w)).toEqual([expect.stringMatching(/:held$/)]);
      const { openUntil } = await about(c, w);
      expect(openUntil).toBeGreaterThanOrEqual(days(14));
      await pass(c, [[w, days(3)]]);
      await save(c, [[w, over(s)]]);
      expect((await about(c, w)).openUntil).toBe((openUntil as number) - days(3));
    });
  });

  it('a mail of an end that was planned and taken back named no day for the debt', async () => {
    await rolledBack(async (c) => {
      const s = sub('active', { periodEnd: days(6) });
      const w = await put(c, [s]);
      await save(c, [[w, turned(s, 'unpaid')]]);
      await save(c, [[w, { ...turned(s, 'past_due'), atPeriodEnd: true }]]);
      expect(await notices(c, w)).toEqual([`ending:${dayIn(6)}`]);
      await save(c, [[w, turned(s, 'unpaid')]]);
      await pass(c, [[w, days(15)]]);
      await save(c, [[w, over({ ...s, periodEnd: days(-9) })]]);
      expect(await about(c, w)).toMatchObject(OPEN14);
    });
  });

  it('given up again long after the first time, beside one that ended meanwhile: 14 days, once', async () => {
    await rolledBack(async (c) => {
      const [a, b] = [fresh(), sub('active', { periodEnd: days(10), atPeriodEnd: true })];
      const w = await put(c, [a, b]);
      await save(c, [[w, turned(a, 'unpaid')]]);
      await save(c, [[w, turned(a, 'past_due')]]);
      await pass(c, [[w, days(20)]]);
      await save(c, [[w, over({ ...b, periodEnd: days(-10) }, { ended: days(-10), asked: true })]]);
      expect(await notices(c, w)).toEqual([]);
      for (const _ of [1, 2]) await save(c, [[w, turned(a, 'unpaid')]]);
      expect(await about(c, w)).toMatchObject(OPEN14);
      await pass(c, [[w, days(2)]]);
      for (const status of ['past_due', 'unpaid', 'canceled']) {
        await save(c, [[w, status === 'canceled' ? over(a) : turned(a, status)]]);
      }
      expect(await about(c, w)).toMatchObject({ stage: 'ok', openUntil: days(12) });
    });
  });

  it('two that were given up: one start for both, whichever ends first', async () => {
    await rolledBack(async (c) => {
      const [a, b] = [fresh(), fresh()];
      const w = await put(c, [a, b]);
      await save(c, [[w, turned(a, 'unpaid')]]);
      await save(c, [[w, turned(b, 'unpaid')]]);
      await pass(c, [[w, days(20)]]);
      await save(c, [[w, over(a)]]);
      expect(await about(c, w)).toMatchObject(OPEN14);
      await pass(c, [[w, days(3)]]);
      await save(c, [[w, over(b)]]);
      expect(await about(c, w)).toMatchObject({ stage: 'ok', openUntil: days(11) });
      await pass(c, [[w, days(11)]]);
      await save(c, [[w, over(b, { ended: days(-11) })]]);
      expect(await about(c, w)).toMatchObject({ stage: 'shut' });
    });
  });

  it('over by the end of another one that came later: ending what was left behind opens nothing', async () => {
    await rolledBack(async (c) => {
      for (const how of ['asked', 'a debt we knew of']) {
        const a = fresh();
        const w = await put(c, [a]);
        await save(c, [[w, turned(a, 'unpaid')]]);
        await pass(c, [[w, days(3)]]);
        const b = sub('active', { periodEnd: days(30) });
        await save(c, [[w, b]]);
        await pass(c, [[w, days(30)]]);
        const last = { ...b, periodEnd: 0 };
        if (how === 'asked') await save(c, [[w, over(last, { atPeriodEnd: true })]]);
        else {
          await save(c, [[w, turned(last, 'past_due')]]);
          await c.query(
            'update platform.billing_end_checks set debt_known = true where stripe_subscription_id = $1',
            [b.id],
          );
          await c.query(
            `insert into platform.billing_end_checks (stripe_subscription_id, debt_known) values ($1, true)
             on conflict do nothing`,
            [b.id],
          );
          await save(c, [[w, over(last)]]);
        }
        expect(await about(c, w), how).toMatchObject(SHUT);
        await pass(c, [[w, days(1)]]);
        await save(c, [[w, over(a)]]);
        expect(await about(c, w), how).toMatchObject({ stage: 'shut' });
        expect((await stored(c, [w]))[0]?.hold, how).toBeNull();
      }
    });
  });

  it('paid between, then given up again: the new debt has an end and 14 days of its own, whatever a mail said before', async () => {
    await rolledBack(async (c) => {
      for (const beside of [[], [old()]]) {
        const s = fresh();
        const w = await put(c, [...beside, s]);
        await save(c, [[w, turned(s, 'unpaid')]]);
        await notices(c, w);
        await pass(c, [[w, days(6)]]);
        await save(c, [[w, turned(s, 'active')]]);
        await pass(c, [[w, days(30)]]);
        await save(c, [[w, turned(s, 'unpaid')]]);
        await pass(c, [[w, days(4)]]);
        await save(c, [[w, over(s)]]);
        expect(await about(c, w), String(beside.length)).toMatchObject(OPEN14);
      }
    });
  });

  it('given up, then its end is asked for, however long after: no day', async () => {
    await rolledBack(async (c) => {
      for (const status of LEFT) {
        for (const mark of [{ atPeriodEnd: true }, { cancelAt: 0 }]) {
          for (const beside of [[], [old()]]) {
            const s = fresh();
            const w = await put(c, [...beside, s]);
            await save(c, [[w, turned(s, status)]]);
            await pass(c, [[w, days(20)]]);
            await save(c, [[w, over(s, mark)]]);
            expect(await about(c, w)).toMatchObject({ stage: 'shut', cancelled: true });
          }
        }
      }
    });
  });

  it('a debt that is known, or that is heard of between: its days, none by the end', async () => {
    await rolledBack(async (c) => {
      const s = fresh();
      const w = await put(c, [s]);
      await save(c, [[w, turned(s, 'unpaid')]]);
      await pass(c, [[w, days(20)]]);
      await clock(c, [[w, days(-10)]]);
      await save(c, [[w, over(s)]]);
      expect(await about(c, w)).toMatchObject({ ...OWES, restricted: days(4) });
      expect((await stored(c, [w]))[0]?.hold).toBeNull();
      await clock(c, [[w, null]]);
      expect(await about(c, w)).toMatchObject(SHUT);
    });
  });

  it('while the pass over Stripe’s list runs, the hold of the pass is the start: a second end gives none', async () => {
    await rolledBack(async (c) => {
      await setPass(c, 'after:sub_1');
      const [a, b] = [fresh(), fresh()];
      const w = await put(c, [a, b]);
      await save(c, [[w, turned(a, 'unpaid')]]);
      await pass(c, [[w, days(20)]]);
      await save(c, [[w, over(b)]]);
      expect(await about(c, w)).toMatchObject(OPEN14);
      await pass(c, [[w, days(2)]]);
      await save(c, [[w, over(a)]]);
      expect(await about(c, w)).toMatchObject({ stage: 'ok', openUntil: days(12) });
    });
  });
});

describe('paid behind Stripe’s own end: the whole period, in whatever order it is told (D15, TUI26S02e)', () => {
  const old = () => sub('canceled', { ended: days(-300), periodEnd: days(-300), asked: true });
  const ended = (s: Sub, more: Partial<Sub> = {}): Sub => ({
    ...s,
    ...NO_MARKS,
    status: 'canceled',
    ended: 0,
    ...more,
  });
  /**
   * With a debt clock, or without one, what the server calls when it hears that an invoice was paid: `s` and the
   * day its period ends. `named` false: a server of before migration 5993.
   */
  const heard = async (c: SqlRunner, w: World, s: Sub, clocked: boolean, named = true) => {
    if (named) await invoicePaid(c, [[w, s, s.periodEnd]]);
    if (clocked) {
      await hold(c, [[w, null]]);
      await clock(c, [[w, null]]);
    } else if (named) await paidFor(c, [[w, s]]);
    else await paidUnclocked(c, w);
  };
  /** A clock or none; the server of before never gave a period while a clock ran. */
  const HOW = [
    { clocked: false, named: true },
    { clocked: true, named: true },
    { clocked: false, named: false },
  ];
  const ORDERS = ['end, paid', 'paid, end', 'paid, paid, end, end, paid', 'end, paid, end, paid'];

  it('a month and a year, alone and beside an older one, a clock or none: open to its last day', async () => {
    await rolledBack(async (c) => {
      for (const status of ['unpaid', 'paused']) {
        for (const period of [25, 300]) {
          for (const beside of [false, true]) {
            for (const { clocked, named } of HOW) {
              for (const order of ORDERS) {
                const label = [status, period, beside, clocked, named, order].join(' | ');
                const s = sub('active', { periodEnd: days(period) });
                const w = await put(c, [...(beside ? [old()] : []), s]);
                if (clocked) await clock(c, [[w, days(-3)]]);
                await save(c, [[w, { ...s, status }]]);
                let paid = false;
                for (const what of order.split(', ')) {
                  if (what === 'end') await save(c, [[w, ended(s)]]);
                  else await heard(c, w, s, clocked && !paid, named);
                  paid ||= what === 'paid';
                }
                const there = { stage: 'ok', openUntil: days(period), cancelled: false };
                expect(await about(c, w), label).toMatchObject(there);
                await pass(c, [[w, days(period)]]);
                expect(await about(c, w), label).toMatchObject({
                  stage: 'shut',
                  shut: 0,
                  cancelled: false,
                });
              }
            }
          }
        }
      }
    });
  });

  it('a period that ends within the 14 days takes none of them, and none of a day that was mailed', async () => {
    await rolledBack(async (c) => {
      for (const order of ORDERS) {
        const s = sub('active', { periodEnd: days(5) });
        const w = await put(c, [s]);
        await save(c, [[w, { ...s, status: 'unpaid' }]]);
        for (const what of order.split(', ')) {
          if (what === 'end') await save(c, [[w, ended(s)]]);
          else await paidUnclocked(c, w);
        }
        expect(await about(c, w), order).toMatchObject({ stage: 'ok', openUntil: days(14) });
      }
      for (const asked of [false, true]) {
        for (const mailed of [false, true]) {
          const s = sub('active', { periodEnd: days(5) });
          const w = await put(c, [old(), s]);
          await save(c, [[w, { ...s, status: 'unpaid' }]]);
          await paidUnclocked(c, w);
          await notices(c, w, mailed);
          await pass(c, [[w, days(1)]]);
          await save(c, [[w, ended({ ...s, periodEnd: days(4) }, { atPeriodEnd: asked })]]);
          const openUntil = days(asked || mailed ? 13 : 14);
          expect(await about(c, w), `${asked}, ${mailed}`).toMatchObject({
            stage: 'ok',
            openUntil,
          });
        }
      }
    });
  });

  it('after the end he tried to pay once more, and then paid: the period too; a last invoice of who cancelled opens nothing', async () => {
    await rolledBack(async (c) => {
      for (const clocked of [false, true]) {
        const s = sub('active', { periodEnd: days(300) });
        const w = await put(c, [s]);
        if (clocked) await clock(c, [[w, 0]]);
        await save(c, [[w, { ...s, status: 'unpaid' }]]);
        await save(c, [[w, ended(s)]]);
        if (!clocked) {
          await pass(c, [[w, days(2)]]);
          await clock(c, [[w, days(-1)]]);
        }
        await heard(c, w, { ...s, periodEnd: days(clocked ? 300 : 298) }, true);
        const openUntil = days(clocked ? 300 : 298);
        expect(await about(c, w), String(clocked)).toMatchObject({ stage: 'ok', openUntil });
      }
      const t = sub('active', { periodEnd: 0, atPeriodEnd: true });
      const v = await put(c, [t]);
      await save(c, [[v, ended(t)]]);
      await clock(c, [[v, 0]]);
      await heard(c, v, t, true);
      expect(await about(c, v)).toMatchObject({ stage: 'shut', shut: 0, cancelled: true });
    });
  });

  it('who paid and then asked for the end has what he paid for, no day more', async () => {
    await rolledBack(async (c) => {
      const s = sub('active', { periodEnd: days(25) });
      const w = await put(c, [s]);
      await save(c, [[w, { ...s, status: 'unpaid' }]]);
      await paidUnclocked(c, w);
      await save(c, [[w, ended(s, { atPeriodEnd: true })]]);
      expect(await about(c, w)).toMatchObject({ openUntil: days(25), cancelled: true });
    });
  });

  it('a payment from before the period, of one it ran on beside, or of a time before it ran again: not paid', async () => {
    await rolledBack(async (c) => {
      // The period began after the payment: Stripe went on counting while it was `unpaid`.
      const s = sub('active', { periodEnd: days(3) });
      const w = await put(c, [s]);
      await save(c, [[w, { ...s, status: 'unpaid' }]]);
      await paidUnclocked(c, w);
      await pass(c, [[w, days(5)]]);
      const next = { ...s, status: 'unpaid', periodStart: days(-2), periodEnd: days(300) };
      await save(c, [[w, next]]);
      await save(c, [[w, ended(next)]]);
      expect(await about(c, w)).toMatchObject({ openUntil: days(14) });
      // Paid once more in that period: that one is paid too, though nothing told of it before the payment.
      const m = sub('active', { periodEnd: days(3) });
      const x = await put(c, [m]);
      await save(c, [[x, { ...m, status: 'unpaid' }]]);
      await paidUnclocked(c, x);
      await pass(c, [[x, days(5)]]);
      await paidUnclocked(c, x);
      await save(c, [[x, ended({ ...m, periodStart: days(-2), periodEnd: days(300) })]]);
      expect(await about(c, x)).toMatchObject({ openUntil: days(300) });
      // The invoices are of the one it runs on; the yearly one left behind is not paid by them.
      const [a, b] = [
        sub('active', { periodEnd: days(300) }),
        sub('active', { periodEnd: days(9) }),
      ];
      const v = await put(c, [a]);
      await save(c, [[v, { ...a, status: 'unpaid' }]]);
      await save(c, [[v, b]]);
      await paidUnclocked(c, v);
      await save(c, [[v, ended(b, { atPeriodEnd: true, periodEnd: 0 })]]);
      await paidUnclocked(c, v);
      await save(c, [[v, ended(a)]]);
      expect(await about(c, v)).toMatchObject({ stage: 'shut', shut: 0 });
      // But what was paid before another one was bought stays paid.
      const [p, q] = [
        sub('active', { periodEnd: days(300) }),
        sub('active', { periodEnd: days(9) }),
      ];
      const y = await put(c, [p]);
      await save(c, [[y, { ...p, status: 'unpaid' }]]);
      await paidUnclocked(c, y);
      await save(c, [[y, q]]);
      await paidUnclocked(c, y);
      await save(c, [[y, ended(q, { atPeriodEnd: true, periodEnd: 0 })]]);
      await save(c, [[y, ended(p)]]);
      expect(await about(c, y)).toMatchObject({ stage: 'ok', openUntil: days(300) });
      // Paid, it ran again, and was given up in the same period: nobody paid since.
      const t = sub('active', { periodEnd: days(300) });
      const u = await put(c, [t]);
      await save(c, [[u, { ...t, status: 'unpaid' }]]);
      await paidUnclocked(c, u);
      await save(c, [[u, t]]);
      await save(c, [[u, { ...t, status: 'unpaid' }]]);
      await save(c, [[u, ended(t)]]);
      expect(await about(c, u)).toMatchObject({ openUntil: days(14) });
    });
  });
});

describe('`cancelled` where Stripe gave up (D13 as ruled on 30 December)', () => {
  const asked = (ended: number) => sub('canceled', { ended, periodEnd: ended, asked: true });
  const said = async (subs: Sub[], more: Partial<World> = {}) => {
    const there = await answerOf(subs, more);
    const turnedRound = subs.map((s) => ({ ...s, id: sub('').id })).reverse();
    expect((await answerOf(turnedRound, more)).cancelled).toBe(there.cancelled);
    return [there.stage, there.cancelled];
  };

  it('an older one cancelled, the last one given up: false, within the 14 days and after them', async () => {
    await rolledBack(async (c) => {
      for (const status of ['unpaid', 'paused']) {
        for (const mark of [false, true]) {
          const s = sub('active', { periodEnd: days(-1), atPeriodEnd: mark });
          const w = await put(c, [asked(days(-300)), s]);
          await save(c, [[w, { ...s, status }]]);
          expect(await about(c, w)).toMatchObject({ stage: 'ok', cancelled: mark });
          await notices(c, w);
          await pass(c, [[w, days(15)]]);
          const shut = { stage: 'shut', endedAt: days(-315), cancelled: mark };
          expect(await about(c, w)).toMatchObject(shut);
          await save(c, [
            [w, { ...s, ...NO_MARKS, status: 'canceled', ended: 0, periodEnd: days(-16) }],
          ]);
          expect(await about(c, w)).toMatchObject({ stage: 'shut', cancelled: mark });
        }
      }
    });
  });

  it('both given up: false; the last one cancelled: true, whatever became of the older one', async () => {
    const given = (ended: number) => sub('canceled', { ended, periodEnd: ended, unpaid: true });
    expect(await said([given(days(-40)), given(days(-2))])).toEqual(['shut', false]);
    expect(await said([given(days(-40)), asked(days(-2))])).toEqual(['shut', true]);
    expect(await said([given(days(-40)), sub('unpaid', { periodEnd: days(-2) })])).toEqual([
      'shut',
      false,
    ]);
    // Of two that were over at one moment none may have been given up.
    expect(await said([given(days(-2)), asked(days(-2))])).toEqual(['shut', false]);
    // Left behind long before the one that was cancelled.
    expect(await said([sub('unpaid', { periodEnd: days(-40) }), asked(days(-2))])).toEqual([
      'shut',
      true,
    ]);
    // At once at Stripe, before our notes: `ended_at` says it, as before.
    expect(await said([sub('canceled', { ended: days(-2) })])).toEqual(['shut', true]);
    // Closed by staff: the same rule. No day known: false, as before.
    const closed = { closedAt: days(-1) };
    expect(await said([asked(days(-40)), given(days(-2))], closed)).toEqual(['shut', false]);
    expect(await said([asked(days(-40))], closed)).toEqual(['shut', true]);
    expect(await said([sub('canceled')])).toEqual(['ok', false]);
  });

  it('the answer changes nothing else: the same rows, given up or asked for', async () => {
    const at = { ended: days(-2), periodEnd: days(-2), unpaid: true };
    const plain = await answerOf([asked(days(-300)), sub('canceled', at)]);
    const wanted = await answerOf([asked(days(-300)), sub('canceled', { ...at, asked: true })]);
    expect([plain.cancelled, wanted.cancelled]).toEqual([false, true]);
    expect({ ...plain, cancelled: null }).toEqual({ ...wanted, cancelled: null });
  });
});
