// @vitest-environment node
// At the end what the generated histories hold (Q41.128).
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { SimPlatform } from '../../src/simulate/index.ts';
import {
  type CrashPoint,
  type Fate,
  type History,
  type HistoryAccount,
  type HistoryEvent,
  history,
} from './history.ts';
import { playHistory } from './pipeline.ts';
import { monthAt, withMargin } from './state.ts';
import {
  aHistory,
  aLine,
  anAccount,
  FIRST_PLAN,
  fates,
  HOUR,
  MINUTE,
  ofKind,
  planAt,
  type Seen,
  see,
} from './stories.ts';

type Loose<E> = E extends { accountId: string | null }
  ? Omit<E, 'accountId'> & { accountId?: string }
  : E;
/** An event of account `a1` unless it says another one. */
const ev = (event: Loose<HistoryEvent>): HistoryEvent =>
  ({ accountId: 'a1', ...event }) as HistoryEvent;

/** One campaign from 5 January, 10:00 UTC on. */
const FIRST = planAt(FIRST_PLAN, aLine());
const story = (events: HistoryEvent[], more: Partial<History> = {}) =>
  see(aHistory({ events: [FIRST, ...events], ...more }));

/** What was sent after the creates, as `day time what value`. */
const told = ({ sent }: Seen, accountId = 'a1'): string[] =>
  sent.flatMap(({ at, accountId: id, action }) => {
    if (id !== accountId) return [];
    const value =
      action.kind === 'set_status'
        ? action.status
        : action.kind === 'set_budget'
          ? `budget ${action.toMinor}`
          : action.kind === 'set_end_day'
            ? `until ${action.toDay}`
            : null;
    return value === null ? [] : [`${at.slice(5, 16)} ${value}`];
  });
/** The runner moves the end day when fewer than 21 days are left; 35 days ahead. */
const MOVES = ['01-19T12:00 until 2027-02-23', '02-03T12:00 until 2027-03-10'];
const FINE = ['01-05T10:00 active', ...MOVES];

const reasonsAt = ({ asked }: Seen, now: string, kind: string) =>
  asked.find((one) => one.now.startsWith(now) && one.action.kind === kind)?.answer.reasons;

const itemAt = ({ db }: Seen, n = 0) => {
  const item = db.items[n];
  if (item === undefined) throw new Error('no such campaign');
  return item;
};

describe('a history without trouble', () => {
  it('makes a campaign, starts it when it is time, and moves its end day on', () => {
    const seen = story([]);
    expect(seen.sent.slice(0, 3).map(({ action }) => action.kind)).toEqual([
      'create_campaign',
      'create_ad_group',
      'create_ad',
    ]);
    expect(told(seen)).toEqual(FINE);
    expect(seen.db.journal).toEqual([]);
    expect(seen.spent('2027-01-05T09:59:00.000Z')).toBe(0);
    expect(seen.spent('2027-02-01T00:00:00.000Z', 'a1', '2027-01')).toBeGreaterThan(400_000);
  });
});

describe('our side dies', () => {
  const crash = (point: CrashPoint, minutes: number, more: Partial<History> = {}) =>
    story([{ at: '2027-01-05T09:00:00.000Z', kind: 'crash', point, minutes }], more);

  it('before the claim: nothing is known of it, and it is claimed when we live again', () => {
    const seen = crash('before_claim', 3);
    expect(seen.tally['crash:before_claim']).toBe(1);
    expect(told(seen)).toEqual(['01-05T10:03 active', ...MOVES]);
    expect(seen.tally['crash:row_found_again']).toBeUndefined();
  });

  it('after the claim: the row stays, it is looked for, and it is claimed once more', () => {
    const seen = crash('after_claim', 3);
    expect(seen.tally['crash:row_found_again']).toBe(1);
    expect(seen.asked.filter(({ code }) => code === 'plan_start').map(({ now }) => now)).toEqual([
      '2027-01-05T10:00:00.000Z',
      '2027-01-05T10:03:00.000Z',
    ]);
    expect(told(seen)).toEqual(['01-05T10:03 active', ...MOVES]);
  });

  it('after the claim, found again after 61 minutes: it is not sent any more, but claimed again', () => {
    const seen = crash('after_claim', 61);
    expect(seen.tally['crash:row_found_after_an_hour']).toBe(1);
    expect(told(seen)).toEqual(['01-05T11:01 active', ...MOVES]);
    expect(ofKind(seen.sent, 'set_status')[0]?.sentAt).toBe('2027-01-05T11:01:00.000Z');
  });

  it.each(['after_sending', 'before_recording'] as const)(
    '%s: the platform tells that it worked',
    (point) => {
      const seen = crash(point, 3);
      expect(seen.tally[`crash:${point}`]).toBe(1);
      expect(seen.tally['read_back:there']).toBe(1);
      expect(told(seen)).toEqual(FINE);
      expect(itemAt(seen).guard.status).toBe('active');
    },
  );

  it('after the recording: nothing is left to do', () => {
    const seen = crash('after_recording', 3);
    expect(seen.tally['crash:after_recording']).toBe(1);
    expect(seen.tally['crash:row_found_again']).toBeUndefined();
    expect(told(seen)).toEqual(FINE);
  });

  it('while a start is in the network: it works without us, and is found when we live again', () => {
    const seen = story([{ at: '2027-01-05T10:10:00.000Z', kind: 'dead', days: 1 }], {
      fates: fates({ 3: { way: 60, isGone: true } }),
    });
    expect(ofKind(seen.sent, 'set_status')[0]).toMatchObject({
      sentAt: '2027-01-05T10:00:00.000Z',
      at: '2027-01-05T11:00:00.000Z',
    });
    expect(seen.tally['read_back:there']).toBe(1);
    expect(told(seen)).toEqual(['01-05T11:00 active', ...MOVES]);
  });

  it('for 40 days: the end day ends the spending, and the day after it all goes on', () => {
    const seen = story([{ at: '2027-01-25T09:00:00.000Z', kind: 'dead', days: 40 }], {
      endAt: '2027-03-20T06:00:00.000Z',
    });
    // the last end day that was set is 23 February
    const after = seen.spent('2027-02-24T00:00:00.000Z');
    expect(after).toBeGreaterThan(seen.spent('2027-02-20T00:00:00.000Z'));
    expect(seen.spent('2027-03-06T09:00:00.000Z')).toBe(after);
    expect(told(seen)).toEqual([...FINE.slice(0, 2), '03-06T09:00 until 2027-04-10']);
    expect(seen.spent('2027-03-08T00:00:00.000Z')).toBeGreaterThan(after);
  });
});

describe('an answer that does not come', () => {
  const raise = ev({
    at: '2027-01-10T10:00:00.000Z',
    kind: 'budget',
    by: 'staff',
    campaign: 0,
    perMille: 1200,
  });

  it('was lost: the platform is read back, and nothing is sent a second time', () => {
    const seen = story([], { fates: fates({ 3: { kind: 'lost', readAfter: 60 } }) });
    expect(seen.tally['doubt:no_answer']).toBe(1);
    expect(seen.tally['read_back:there']).toBe(1);
    expect(told(seen)).toEqual(FINE);
  });

  it('was lost and the list is late: the value is claimed and sent twice, and the worst case stays', () => {
    const seen = story([], { fates: fates({ 3: { kind: 'lost', readAfter: 0 } }) });
    expect(told(seen)).toEqual(['01-05T10:00 active', ...FINE]);
    expect(seen.tally['sent:again_in_doubt']).toBe(1);
    expect(seen.tally['record:sent_twice']).toBe(1);
  });

  it('was lost, and at a budget the second claim is refused: then the first is found', () => {
    const seen = story([raise], { fates: fates({ 4: { kind: 'lost', readAfter: 0 } }) });
    expect(
      seen.asked.filter(({ code }) => code === 'asked').map(({ answer }) => answer.verdict),
    ).toEqual(['allowed', 'refused']);
    expect(ofKind(seen.sent, 'set_budget')).toHaveLength(1);
    expect(itemAt(seen).guard.dailyMinor).toBe(Math.floor((16_260 * 1200) / 1000));
  });

  it('of a removal was lost, and the second is refused because it is gone: read back, not sent on and on', () => {
    const removal = ev({
      at: '2027-01-15T10:00:00.000Z',
      kind: 'status',
      campaign: 0,
      status: 'removed',
    });
    const removals = (seen: Seen) => ofKind(seen.sent, 'set_status', 'removed');
    const n = story([removal]).sent.findIndex((one) => {
      return one.action.kind === 'set_status' && one.action.status === 'removed';
    });
    const lost = { fates: fates({ [n]: { kind: 'lost' } }) };
    // how late the list is depends on the seed: at once, or up to 60 seconds later
    const times = [1, 2, 3, 4, 5].map((seed) => {
      const seen = story([removal], { ...lost, seed });
      expect(seen.db.journal).toEqual([]);
      return removals(seen).length;
    });
    expect(Math.max(...times)).toBe(2);
  });

  it('of a create that never arrived: missing in two reads, and made once more, once', () => {
    const seen = story([], { fates: fates({ 0: { kind: 'dropped' } }) });
    expect(seen.tally['read_back:create_missing_twice']).toBe(1);
    expect(ofKind(seen.sent, 'create_campaign').map(({ at }) => at)).toEqual([
      '2027-01-04T07:00:00.000Z',
      '2027-01-04T07:01:00.000Z',
    ]);
    expect(seen.campaigns).toHaveLength(1);
    expect(told(seen)).toEqual(FINE);
  });
});

describe('a change is 60 minutes on its way at the most (decision 30)', () => {
  it('a create too: it is not made again while the first can still arrive', () => {
    // our side dies with the request in the network; two reads at once would miss it
    const seen = story([{ at: '2027-01-04T07:10:00.000Z', kind: 'dead', days: 0 }], {
      fates: fates({ 0: { way: 50, isGone: true } }),
    });
    expect(ofKind(seen.sent, 'create_campaign').map(({ at }) => at)).toEqual([
      '2027-01-04T07:50:00.000Z',
    ]);
    expect(seen.campaigns).toHaveLength(1);
    expect(told(seen)).toEqual(FINE);
  });

  it('sends nothing older than 60 minutes, and claims it again', () => {
    const slow: Partial<Fate> = { way: 90, isGone: false };
    const seen = story([], { fates: fates({ 3: slow }) });
    expect(seen.tally['way:too_late_not_sent']).toBe(1);
    expect(told(seen)[0]).toBe('01-05T11:30 active');
    expect(ofKind(seen.sent, 'set_status')[0]?.sentAt).toBe('2027-01-05T11:30:00.000Z');
  });

  it('holds for a pause too, which is claimed again at once', () => {
    const seen = story([ev({ at: '2027-01-10T10:00:00.000Z', kind: 'stop' })], {
      fates: fates({ 4: { way: 75, isGone: false } }),
    });
    expect(told(seen)).toEqual(['01-05T10:00 active', '01-10T11:15 paused']);
    expect(seen.db.accounts[0]?.quietSince).toBe(Date.parse('2027-01-10T11:15:00.000Z'));
  });

  it('holds whatever the way, the queue and the crashes are', () => {
    let oldest = 0;
    for (const way of [0, 59, 60, 61, 89, 90]) {
      for (const isGone of [true, false]) {
        const one: Partial<Fate> = { way, lateWay: way, isGone };
        const seen = story(
          [
            { at: '2027-01-05T09:00:00.000Z', kind: 'crash', point: 'after_claim', minutes: way },
            ev({
              at: '2027-01-10T23:10:00.000Z',
              kind: 'budget',
              by: 'staff',
              campaign: 0,
              perMille: 1100,
            }),
            ev({ at: '2027-01-12T10:00:00.000Z', kind: 'stop' }),
          ],
          { endAt: '2027-01-20T06:00:00.000Z', fates: fates({ 3: one, 4: one, 5: one, 6: one }) },
        );
        for (const { at, sentAt } of seen.sent) {
          oldest = Math.max(oldest, Date.parse(at) - Date.parse(sentAt));
        }
        expect(itemAt(seen).guard.status).toBe('paused');
      }
    }
    expect(oldest).toBe(60 * MINUTE);
  });

  it('judged 90 minutes before a month ends and 60 minutes under way: it counts for both sides', () => {
    // at Microsoft a raise of 23:30 can still work on the first of the next month
    const seen = story(
      [
        ev({
          at: '2027-01-31T22:30:00.000Z',
          kind: 'budget',
          by: 'staff',
          campaign: 0,
          perMille: 1500,
        }),
      ],
      { accounts: [anAccount({ platform: 'microsoft' })], fates: fates({ 6: { lateWay: 60 } }) },
    );
    const [raise] = ofKind(seen.sent, 'set_budget');
    expect(raise).toMatchObject({
      sentAt: '2027-01-31T22:30:00.000Z',
      at: '2027-01-31T23:30:00.000Z',
    });
    expect(seen.raises.find(({ at }) => at === Date.parse('2027-01-31T22:30:00.000Z'))?.month).toBe(
      '2027-01',
    );
    // what it was before may hold until the day on which the change works for certain
    expect(itemAt(seen).guard.since?.day).toBe('2027-02-01');
  });
});

describe('what a late answer may not say', () => {
  const raiseAt = (at: string) =>
    ev({ at, kind: 'budget', by: 'staff', campaign: 0, perMille: 1200 });

  it('a change found two days later was there 60 minutes after its verdict at the latest', () => {
    const seen = story(
      [
        raiseAt('2027-01-12T10:00:00.000Z'),
        { at: '2027-01-12T10:10:00.000Z', kind: 'dead', days: 2 },
      ],
      { endAt: '2027-01-15T06:00:00.000Z', fates: fates({ 4: { way: 60, isGone: true } }) },
    );
    const { guard } = itemAt(seen);
    expect(guard.since?.day).toBe('2027-01-12');
    // and it was in force on the days nobody looked
    const days = guard.days.filter(({ day }) => day >= '2027-01-12' && day <= '2027-01-14');
    expect(days.map(({ maxMinor }) => maxMinor)).toEqual([19_512, 19_512, 19_512]);
  });

  it('a second request of the same value is still under way: what is shown proves nothing', () => {
    // the first of two raises to one value worked; the second one comes after the budget was lowered again
    const seen = story(
      [
        raiseAt('2027-01-12T10:00:00.000Z'),
        raiseAt('2027-01-12T10:01:00.000Z'),
        { at: '2027-01-12T10:35:00.000Z', kind: 'crash', point: 'before_claim', minutes: 0 },
        planAt('2027-01-12T10:50:00.000Z', aLine({ budget: { of: 'now', perMille: 900 } })),
      ],
      {
        endAt: '2027-01-15T06:00:00.000Z',
        fates: fates({ 4: { way: 30, isGone: true }, 5: { way: 60, isGone: true } }),
      },
    );
    expect(seen.tally.unexpected_difference).toBeUndefined();
    expect(told(seen).slice(1)).toEqual([
      '01-12T10:30 budget 19512',
      '01-12T11:30 budget 19512',
      '01-12T11:30 budget 14634',
    ]);
    expect(seen.campaigns[0]?.dailyMinor).toBe(14_634);
  });

  it('of the pause that came last: the campaign may have run until it worked', () => {
    // two pauses whose answers were lost, 50 and 5 minutes before midnight
    const lost: Partial<Fate> = { kind: 'lost', readAfter: 0 };
    const seen = story([ev({ at: '2027-01-12T23:10:00.000Z', kind: 'stop' })], {
      endAt: '2027-01-15T06:00:00.000Z',
      fates: fates({ 4: { ...lost, kind: 'dropped' }, 5: { lateWay: 45, isGone: true, ...lost } }),
    });
    const pauses = ofKind(seen.sent, 'set_status', 'paused');
    expect(pauses.length).toBeGreaterThan(1);
    const row = itemAt(seen).guard.days.find(({ day }) => day === '2027-01-13');
    expect(row?.maxMinor).toBe(16_260);
  });

  it('a change sent twice after a lost answer is one change, and a cut may not start the month anew over the limit', () => {
    // at Google a moved end day does that: the first request works on 1 February, the second one on the 2nd
    const google = anAccount({ platform: 'google', limitMinor: 400_000, dailyMinute: 1365 });
    const seen = see(
      aHistory({
        accounts: [google],
        hasWatchdog: false,
        endAt: '2027-03-01T06:00:00.000Z',
        events: [
          planAt(FIRST_PLAN, aLine({ budget: { of: 'largest', perMille: 875 } })),
          ev({
            at: '2027-02-14T10:00:00.000Z',
            kind: 'budget',
            by: 'staff',
            campaign: 0,
            perMille: 860,
          }),
        ],
        fates: fates({ 5: { kind: 'lost', readAfter: 0 }, 6: { lateWay: 45 } }),
      }),
    );
    expect(ofKind(seen.sent, 'set_end_day').map(({ at }) => at)).toEqual([
      '2027-02-01T22:45:00.000Z',
      '2027-02-01T23:30:00.000Z',
    ]);
    // the second one, with the first in flight: 2 x 11,513 + 30.4 x 11,513
    const judged = seen.asked.filter(({ action }) => action.kind === 'set_end_day').at(-1);
    expect(judged?.answer.worstCase?.accountMinor).toBe(373_022);
    // 11,513 and the one day on which nobody knows whether it worked: 11,513 x 1 / 2
    expect(itemAt(seen).guard.since).toEqual({
      day: '2027-02-02',
      previousMaxMinor: 17_270,
      endDayMoved: true,
    });
    // 13 days at 23,026 are gone; with a month begun anew it would end at 470,879
    expect(reasonsAt(seen, '2027-02-14T10:00', 'set_budget')).toEqual(['month_cap']);
    const spent = seen.spent('2027-03-01T00:00:00.000Z', 'a1', '2027-02');
    expect(spent).toBeGreaterThan(300_000);
    expect(spent).toBeLessThanOrEqual(373_022);
  });

  it('at LinkedIn an end day waits until the ad group that holds it is made', () => {
    const line = aLine({ budget: { of: 'largest', perMille: 500 } });
    const nearer = {
      ...line,
      budget: { of: 'now', perMille: 1000 } as const,
      endDay: '2027-01-14',
    };
    const seen = see(
      aHistory({
        accounts: [anAccount({ platform: 'linkedin' })],
        events: [planAt(FIRST_PLAN, line), planAt('2027-01-04T07:10:00.000Z', nearer)],
        // the first request for the ad group never arrives, and that is seen after 30 minutes
        fates: fates({ 1: { kind: 'dropped', answer: 30 } }),
      }),
    );
    expect(seen.tally.unexpected_difference).toBeUndefined();
    const groups = seen.live.filter(({ kind, ours }) => kind === 'ad_group' && ours);
    expect(groups.map(({ endDay }) => endDay)).toEqual([itemAt(seen).guard.endDay]);
    expect(itemAt(seen).guard.endDay).toBe('2027-01-14');
  });
});

describe('end days', () => {
  const google = (more: Partial<HistoryAccount> = {}) => [
    anAccount({ platform: 'google', ...more }),
  ];
  const largest = aLine({ budget: { of: 'largest', perMille: 1000 } });
  const movable = aLine({ budget: { of: 'movable', perMille: 1000 } });
  const now = { of: 'now', perMille: 1000 } as const;

  it('are moved nearer by staff, and later again by the runner', () => {
    const seen = story([
      ev({ at: '2027-01-12T10:00:00.000Z', kind: 'end_day', campaign: 0, days: -10 }),
    ]);
    expect(told(seen).slice(1, 3)).toEqual([
      '01-12T10:00 until 2027-01-29',
      '01-12T12:00 until 2027-02-16',
    ]);
  });

  it('move at Google in the first days of a month, when the budget leaves room for it', () => {
    const seen = see(
      aHistory({
        accounts: google(),
        events: [planAt(FIRST_PLAN, movable)],
        endAt: '2027-03-10T06:00:00.000Z',
      }),
    );
    expect(told(seen).filter((one) => one.includes('until'))).toEqual([
      '02-01T12:00 until 2027-03-08',
      '03-01T12:00 until 2027-04-05',
    ]);
    expect(seen.tally['google_end_day:later_refused']).toBeUndefined();
  });

  it('are refused at Google with a full budget: it is lowered first, and the day follows', () => {
    const seen = see(
      aHistory({
        accounts: google({ whenRefused: 'lower' }),
        events: [planAt(FIRST_PLAN, largest)],
      }),
    );
    expect(reasonsAt(seen, '2027-02-02T12:00', 'set_end_day')).toEqual(['month_cap']);
    const moves = seen.sent.filter(
      ({ code }) => code === 'end_day_refused' || code === 'after_budget',
    );
    expect(moves.map(({ at, action }) => [at, action.kind])).toEqual([
      ['2027-02-02T12:00:00.000Z', 'set_budget'],
      ['2027-02-02T12:00:00.000Z', 'set_end_day'],
    ]);
  });

  it('are refused at Google with a full budget: or the campaign ends', () => {
    const seen = see(aHistory({ accounts: google(), events: [planAt(FIRST_PLAN, largest)] }));
    expect(ofKind(seen.sent, 'set_budget')).toEqual([]);
    expect(seen.campaigns[0]?.endDay).toBe('2027-02-08');
  });

  it('come nearer at Google by a plan when the month has room', () => {
    const seen = see(
      aHistory({
        accounts: google(),
        events: [
          planAt(FIRST_PLAN, movable),
          planAt('2027-02-02T09:00:00.000Z', aLine({ budget: now, endDay: '2027-02-12' })),
        ],
      }),
    );
    expect(seen.tally['google_end_day:nearer_allowed']).toBe(1);
    expect(seen.campaigns[0]).toMatchObject({ endDay: '2027-02-12', status: 'paused' });
  });

  it('that are refused at Google when they come nearer: the campaign is paused on the last day', () => {
    const seen = see(
      aHistory({
        accounts: google(),
        hasWatchdog: false,
        events: [
          planAt(FIRST_PLAN, largest),
          planAt('2027-01-20T09:00:00.000Z', aLine({ budget: now, endDay: '2027-01-28' })),
        ],
      }),
    );
    expect(reasonsAt(seen, '2027-01-20T09:00', 'set_end_day')).toEqual(['month_cap']);
    expect(told(seen).at(-1)).toBe('01-28T12:00 paused');
    expect(seen.campaigns[0]?.endDay).toBe('2027-02-08');
  });
});

describe('money that comes and goes', () => {
  const managed = { accounts: [anAccount({ origin: 'managed' })] };

  it('comes late: nothing starts before it, and the start waits for it', () => {
    const seen = story(
      [
        { at: '2027-01-07T08:00:00.000Z', kind: 'payment_failed', minor: 900_000 },
        { at: '2027-01-12T08:00:00.000Z', kind: 'payment', minor: 900_000 },
      ],
      { ...managed, funds: { currency: 'USD', receivedMinor: 0 } },
    );
    expect(seen.asked.filter(({ answer }) => answer.reasons.includes('funds'))).toHaveLength(3);
    expect(told(seen)[0]).toBe('01-12T08:00 active');
    expect(seen.spent('2027-02-15T00:00:00.000Z')).toBeLessThanOrEqual(900_000);
  });

  it('is given back: only what the campaigns cannot spend any more', () => {
    const seen = story([{ at: '2027-01-12T08:00:00.000Z', kind: 'refund', minor: 800_000 }], {
      ...managed,
      funds: { currency: 'USD', receivedMinor: 900_000 },
    });
    expect(seen.tally['money:refunded']).toBe(1);
    const kept = seen.db.receivedMinor as number;
    expect(kept).toBeGreaterThan(100_000);
    expect(kept).toBeLessThan(900_000);
    expect(seen.spent('2027-02-15T00:00:00.000Z')).toBeLessThanOrEqual(kept);
  });

  it('is taken back by a dispute: the end day comes nearer at once', () => {
    const seen = story([{ at: '2027-01-12T08:00:00.000Z', kind: 'dispute', minor: 500_000 }], {
      ...managed,
      funds: { currency: 'USD', receivedMinor: 900_000 },
    });
    expect(seen.db.receivedMinor).toBe(400_000);
    expect(told(seen)[1]).toBe('01-12T08:00 until 2027-01-24');
    expect(seen.spent('2027-02-15T00:00:00.000Z')).toBeLessThanOrEqual(400_000);
  });
});

describe('stops and pauses', () => {
  const off = (at: string) => ev({ at, kind: 'status', campaign: 0, status: 'paused' });
  const on = (at: string) => ev({ at, kind: 'status', campaign: 0, status: 'active' });

  it('a stop while the start is under way: a pause at once, and one more after it arrived', () => {
    const seen = story([ev({ at: '2027-01-05T10:20:00.000Z', kind: 'stop' })], {
      fates: fates({ 3: { way: 60, isGone: true } }),
    });
    const [first, start, second] = ofKind(seen.sent, 'set_status');
    expect([first, start, second].map((one) => one?.action)).toMatchObject([
      { status: 'paused' },
      { status: 'active' },
      { status: 'paused' },
    ]);
    expect(first?.at).toBe('2027-01-05T10:20:00.000Z');
    const quiet = Date.parse(second?.at as string);
    expect(quiet - Date.parse(start?.at as string)).toBeLessThanOrEqual(2 * MINUTE);
    expect(seen.db.accounts[0]?.quietSince).toBe(quiet);
    // after the longest time a pause needs to work nothing more is spent
    const later = new Date(quiet + HOUR).toISOString();
    expect(seen.spent('2027-02-15T00:00:00.000Z')).toBe(seen.spent(later));
  });

  it('the watchdog pauses before the limit, and the runner resumes when the guard lets it', () => {
    const seen = see(
      aHistory({
        accounts: [anAccount({ limitMinor: 300_000 })],
        events: [
          planAt(FIRST_PLAN, aLine({ budget: { of: 'largest', perMille: 1000 } })),
          ev({ at: '2027-01-12T10:00:00.000Z', kind: 'limit', limitMinor: 150_000 }),
          ev({ at: '2027-01-14T10:00:00.000Z', kind: 'limit', limitMinor: 300_000 }),
        ],
      }),
    );
    expect(told(seen).slice(1, 3)).toEqual(['01-13T22:15 paused', '01-14T12:00 active']);
    expect(seen.tally['paused:limit']).toBeGreaterThan(0);
    expect(seen.spent('2027-01-14T10:00:00.000Z')).toBeLessThanOrEqual(150_000);
    expect(seen.spent('2027-02-01T00:00:00.000Z', 'a1', '2027-01')).toBeLessThanOrEqual(300_000);
  });

  it('without figures it pauses blind, asks in vain, and resumes when they are back', () => {
    const seen = story([ev({ at: '2027-01-10T10:00:00.000Z', kind: 'no_figures', hours: 60 })]);
    expect(seen.tally['paused:blind']).toBe(1);
    expect(reasonsAt(seen, '2027-01-11T12:00', 'set_status')).toEqual(['no_figures']);
    expect(told(seen).slice(1, 3)).toEqual(['01-11T09:00 paused', '01-13T00:00 active']);
  });

  it('a budget cut while it was paused: started after the day of the cut', () => {
    const cut = ev({
      at: '2027-01-12T10:00:00.000Z',
      kind: 'budget',
      by: 'staff',
      campaign: 0,
      perMille: 500,
    });
    const seen = story([off('2027-01-10T10:00:00.000Z'), cut, on('2027-01-12T11:00:00.000Z')]);
    expect(seen.tally['start:waits_after_cut']).toBe(1);
    expect(told(seen).slice(1, 4)).toEqual([
      '01-10T10:00 paused',
      '01-12T10:00 budget 8130',
      '01-13T00:00 active',
    ]);
  });
});

describe('new versions of a plan', () => {
  const again = { of: 'now', perMille: 1000 } as const;
  const LATER = '2027-01-12T09:00:00.000Z';

  it('a version without the last campaign of an account: it is paused', () => {
    const seen = see(
      aHistory({
        accounts: [anAccount(), anAccount({ id: 'a2', platform: 'tiktok' })],
        events: [
          planAt(FIRST_PLAN, aLine(), aLine({ key: 'c2', accountId: 'a2' })),
          planAt(LATER, aLine({ budget: again })),
        ],
      }),
    );
    expect(seen.tally['plan:last_campaign_of_an_account_dropped']).toBe(1);
    expect(told(seen, 'a2')).toEqual(['01-05T10:00 active', '01-12T09:00 paused']);
    expect(told(seen)).toEqual(FINE);
  });

  it('a version that changes what cannot be changed is not saved', () => {
    const seen = story([planAt(LATER, aLine({ budget: again, maxClickMinor: 250 }))]);
    expect(seen.tally['plan:not_saved_changed_in_place']).toBe(1);
    expect(seen.db.plans[0]?.versions).toHaveLength(1);
    expect(told(seen)).toEqual(FINE);
  });

  it('a first day that is over is passed over at a campaign that runs', () => {
    const seen = story([planAt(LATER, aLine({ budget: { of: 'now', perMille: 900 } }))]);
    expect(seen.tally['plan:start_day_passed_over']).toBe(1);
    expect(seen.db.plans[0]?.versions).toHaveLength(2);
    expect(told(seen)[1]).toBe('01-12T09:00 budget 14634');
  });

  it('a last day that is over is not sent: the campaign is paused', () => {
    const seen = story([
      planAt('2027-01-20T09:00:00.000Z', aLine({ budget: again, endDay: '2027-01-18' })),
    ]);
    expect(seen.tally['plan:last_day_over_paused']).toBe(1);
    expect(told(seen).slice(1)).toEqual([MOVES[0], '01-20T09:00 paused']);
  });
});

describe('accounts', () => {
  it("a person's campaign counts, and nobody of us touches it", () => {
    const people = [{ dailyMinor: 20_000, startDay: '2026-12-20', endDay: null }];
    const change = ev({
      at: '2027-01-12T10:00:00.000Z',
      kind: 'budget',
      by: 'staff',
      campaign: -1,
      perMille: 1300,
    });
    const alone = story([]);
    const seen = story([change], { accounts: [anAccount({ people })] });
    expect(reasonsAt(seen, '2027-01-12T10:00', 'set_budget')).toEqual(['not_ours']);
    expect(seen.live.find(({ ours }) => !ours)?.dailyMinor).toBe(20_000);
    // what they may spend is taken from the largest budget of ours
    expect(seen.campaigns[0]?.dailyMinor).toBeLessThan(alone.campaigns[0]?.dailyMinor as number);
    // before it was first seen it may have run on every day of the month
    const first = seen.asked[0]?.input.accounts[0]?.items.find(({ ours }) => !ours);
    expect(first?.days.map(({ day }) => day)).toContain('2027-01-01');
  });

  it('one that is connected later raises nothing before its first figures', () => {
    const joinsAt = '2027-01-14T09:00:00.000Z';
    const line = aLine({ key: 'c2', accountId: 'a2', startAt: '2027-01-14T10:00:00.000Z' });
    const seen = story(
      [planAt('2027-01-14T09:30:00.000Z', aLine({ budget: { of: 'now', perMille: 1000 } }), line)],
      {
        accounts: [
          anAccount(),
          anAccount({ id: 'a2', platform: 'microsoft', joinsAt, firstReadMinutes: 1500 }),
        ],
      },
    );
    const starts = seen.asked.filter(
      ({ accountId, code }) => accountId === 'a2' && code === 'plan_start',
    );
    expect(starts[0]?.answer.reasons).toEqual(['no_figures']);
    // 25 hours after it was connected
    expect(told(seen, 'a2')[0]).toBe('01-15T10:00 active');
  });
});

describe('a month end in two zones (Q41.128)', () => {
  /** One account's January is full; the other's raise fits its own limit, and not the total of January. */
  function monthEnd(
    first: string,
    second: string,
    before: string,
    pausedAt: string,
    raisedAt: string,
  ): Seen {
    const total: HistoryEvent = {
      at: before,
      kind: 'limit',
      accountId: null,
      limitMinor: 1_000_000,
    };
    return see(
      aHistory({
        accounts: [
          anAccount({ timeZone: first, limitMinor: 930_000 }),
          anAccount({ id: 'a2', timeZone: second, limitMinor: 120_000 }),
        ],
        events: [
          planAt(
            FIRST_PLAN,
            aLine({ budget: { of: 'largest', perMille: 1000 } }),
            aLine({ key: 'c2', accountId: 'a2', budget: { of: 'largest', perMille: 580 } }),
          ),
          total,
          // its January is over
          ev({ at: pausedAt, kind: 'status', campaign: 0, status: 'paused' }),
          ev({
            at: raisedAt,
            kind: 'budget',
            by: 'staff',
            accountId: 'a2',
            campaign: 0,
            perMille: 1200,
          }),
        ],
      }),
    );
  }

  it.each([
    // the review of TADKS13, ten times its amounts: 93,000 of 100,000 are gone in Amsterdam
    [
      'Europe/Amsterdam',
      'America/New_York',
      '2027-01-31T12:30:00.000Z',
      '2027-01-31T23:10:00.000Z',
      '2027-01-31T23:30:00.000Z',
      '2027-02-01T05:00:00.000Z',
    ],
    [
      'Pacific/Kiritimati',
      'Pacific/Pago_Pago',
      '2027-01-31T05:00:00.000Z',
      '2027-01-31T10:10:00.000Z',
      '2027-01-31T20:00:00.000Z',
      '2027-02-01T11:00:00.000Z',
    ],
  ])(
    '%s and %s: a raise in the older month is held, and asked again when it is over',
    (first, second, before, pausedAt, at, turn) => {
      const seen = monthEnd(first, second, before, pausedAt, at);
      const raise = seen.asked.filter(
        ({ accountId, code }) => accountId === 'a2' && code === 'asked',
      );
      expect(raise.map(({ now, answer }) => [now, answer.verdict, answer.reasons])).toEqual([
        [at, 'refused', ['total_cap']],
        [turn, 'allowed', []],
      ]);
      expect(raise[0]?.answer.worstCase).toBeNull();
      // nothing was lowered or paused because of it
      expect(
        ofKind(seen.sent, 'set_budget').filter(({ accountId }) => accountId === 'a2'),
      ).toHaveLength(1);
      expect(
        seen.sent.filter(({ accountId, code }) => accountId === 'a2' && code === 'start_refused'),
      ).toEqual([]);
      const spent = (id: string) => seen.spent('2027-02-03T00:00:00.000Z', id, '2027-01');
      expect(spent('a1')).toBeGreaterThan(850_000);
      expect(spent('a1') + spent('a2')).toBeLessThanOrEqual(1_000_000);
    },
  );
});

describe('what TADKS17 is given', () => {
  const busy = () =>
    aHistory({
      accounts: [
        anAccount({ timeZone: 'Pacific/Kiritimati' }),
        anAccount({ id: 'a2', timeZone: 'Pacific/Pago_Pago', platform: 'google' }),
      ],
      events: [
        planAt(FIRST_PLAN, aLine(), aLine({ key: 'c2', accountId: 'a2' })),
        ev({
          at: '2027-01-12T10:00:00.000Z',
          kind: 'budget',
          by: 'staff',
          campaign: 0,
          perMille: 1200,
        }),
        { at: '2027-01-14T10:00:00.000Z', kind: 'crash', point: 'after_sending', minutes: 90 },
        { at: '2027-01-16T10:00:00.000Z', kind: 'stop', accountId: null },
        { at: '2027-01-20T10:00:00.000Z', kind: 'go', accountId: null },
      ],
    });

  it('a call after every event and at every local midnight, with each local month and the raises so far', () => {
    const midnights: string[] = [];
    const events: string[] = [];
    let split = 0;
    let raises = 0;
    const seen = see(busy(), (moment) => {
      const at = new Date(moment.at).toISOString();
      if (moment.what === 'midnight') midnights.push(at);
      if (['plan', 'budget', 'stop', 'go'].includes(moment.what)) events.push(moment.what);
      if (moment.accounts[0]?.month === '2027-02' && moment.accounts[1]?.month === '2027-01')
        split += 1;
      expect(moment.raises.length).toBeGreaterThanOrEqual(raises);
      raises = moment.raises.length;
    });
    // 42 days of Kiritimati (UTC+14) and 42 of Pago Pago (UTC-11)
    expect(midnights).toHaveLength(84);
    expect(midnights.slice(0, 2)).toEqual(['2027-01-04T10:00:00.000Z', '2027-01-04T11:00:00.000Z']);
    expect(events).toEqual(['plan', 'budget', 'stop', 'go']);
    expect(split).toBeGreaterThan(1);
    expect(seen.raises[0]).toMatchObject({
      accountIds: ['a1', 'a2'],
      limitMinor: 1_000_000,
      totalMinor: 10_000_000,
    });
  });

  it('the first month whose total a raise was judged by: the next one where it can cost nothing in its own', () => {
    // Amsterdam is in February; in New York a paused campaign gets a higher budget, and a running one waits
    const at = '2027-02-01T01:00:00.000Z';
    const raised = (status: 'paused' | 'active') =>
      see(
        aHistory({
          accounts: [
            anAccount({ timeZone: 'America/New_York' }),
            anAccount({ id: 'a2', timeZone: 'Europe/Amsterdam' }),
          ],
          events: [
            planAt(FIRST_PLAN, aLine(), aLine({ key: 'c2', accountId: 'a2' })),
            ...(status === 'paused'
              ? [ev({ at: '2027-01-12T10:00:00.000Z', kind: 'status', campaign: 0, status })]
              : []),
            ev({ at, kind: 'budget', by: 'staff', campaign: 0, perMille: 1200 }),
          ],
        }),
      ).raises.filter((one) => one.at === Date.parse(at));
    expect(raised('paused')).toMatchObject([
      { accountId: 'a1', month: '2027-01', totalMonth: '2027-02' },
    ]);
    expect(raised('active')).toEqual([]);
  });

  it('never asks the platform what was really spent', () => {
    const blind = (simulated: SimPlatform): SimPlatform => ({
      act: (at, change, result) => simulated.act(at, change, result),
      live: (at) => simulated.live(at),
      figures: (at) => simulated.figures(at),
      spent: () => {
        throw new Error('the server asked for the truth');
      },
    });
    const { tally } = playHistory(busy(), { platform: blind });
    expect(tally['applied:set_status']).toBeGreaterThan(3);
  });

  it('keeps budgets by day as itemAfter and the days that go by make them', () => {
    const seen = story(
      [
        // 30 minutes to work: from the 13th on for certain, perhaps on the 12th
        ev({
          at: '2027-01-12T23:45:00.000Z',
          kind: 'budget',
          by: 'staff',
          campaign: 0,
          perMille: 1200,
        }),
        ev({ at: '2027-01-15T10:00:00.000Z', kind: 'status', campaign: 0, status: 'paused' }),
      ],
      { endAt: '2027-01-18T06:00:00.000Z' },
    );
    const { days, since, edits } = itemAt(seen).guard;
    const rows = days.filter(({ maxMinor }) => maxMinor > 0);
    expect(rows.map(({ day, maxMinor }) => `${day.slice(8)} ${maxMinor}`)).toEqual([
      ...['05', '06', '07', '08', '09', '10', '11'].map((day) => `${day} 16260`),
      ...['12', '13', '14', '15'].map((day) => `${day} 19512`),
    ]);
    // 16,260 and the one uncertain day of the new budget: 19,512 x 1,000 / 1,750, rounded up
    expect(since).toEqual({ day: '2027-01-13', previousMaxMinor: 16_260 + 11_150 });
    expect(edits).toEqual(['2027-01-12T23:45:00.000Z']);
  });

  it('a planted fault spoils what the guard is given or answers, and an unknown one is an error', () => {
    const plants = {
      deaf: {
        answer: (verdicts) => verdicts.map((one) => ({ ...one, verdict: 'refused' as const })),
      },
      stopped: { input: (input) => ({ ...input, stopped: true }) },
    } satisfies NonNullable<Parameters<typeof playHistory>[1]>['plants'];
    expect(playHistory(busy(), { plants }).tally['raise:allowed']).toBeGreaterThan(0);
    for (const plant of ['deaf', 'stopped']) {
      expect(playHistory(busy(), { plants, plant }).tally['raise:allowed']).toBeUndefined();
    }
    expect(() => playHistory(busy(), { plants, plant: 'none' })).toThrow(RangeError);
  });

  it('the same history gives the same bytes, and the watchdog can be dead from beginning to end', () => {
    const text = (history: History) => JSON.stringify(playHistory(history));
    expect(text(busy())).toBe(text(JSON.parse(JSON.stringify(busy())) as History));
    expect(playHistory({ ...busy(), hasWatchdog: false }).tally['watchdog:looks']).toBeUndefined();
  });
});

describe('the rates the guard is given (Q41.129, 2)', () => {
  /** The same history; `read` gets every month whose rate was asked for. */
  const watched = (one: History, read: Set<string>): History => ({
    ...one,
    rates: Object.fromEntries(
      Object.entries(one.rates).map(([currency, byMonth]) => [
        currency,
        new Proxy(byMonth, {
          get: (rates, month) => {
            read.add(String(month));
            return Reflect.get(rates, month);
          },
        }),
      ]),
    ),
  });

  it('have 10 % more, exact, and are rounded up at the 12th digit', () => {
    expect(withMargin(['1.08000000'])).toBe('1.188');
    expect(withMargin(['0.92592593'])).toBe('1.018518523');
    expect(withMargin(['149.25373134'])).toBe('164.179104474');
    expect(withMargin(['100'])).toBe('110');
    expect(withMargin(['0.000000000001'])).toBe('0.000000000002');
    expect(withMargin(['0.123456789012'])).toBe('0.135802467914');
    // the highest one as a number, not as a text
    expect(withMargin(['9.5', '10.1', '9.9'])).toBe('11.11');
    expect(() => withMargin(['1e3'])).toThrow(RangeError);
  });

  it.each([
    // it is February in Amsterdam and January still in New York: the higher one counts, whichever month has it
    { january: '1.1', february: '1.05', given: ['1.21', '1.21', '1.155'] },
    { january: '1.05', february: '1.1', given: ['1.155', '1.21', '1.21'] },
  ])(
    'are those of the months the accounts stand in, the higher one while that is two: $given',
    (one) => {
      const read = new Set<string>();
      const rates = { '2027-01': one.january, '2027-02': one.february, '2027-03': '1.2' };
      const instants = ['2027-01-31T22:30', '2027-02-01T01:00', '2027-02-01T06:00'];
      const { asked } = see(
        watched(
          aHistory({
            accounts: [
              anAccount({ timeZone: 'America/New_York', currency: 'EUR' }),
              anAccount({ id: 'a2', timeZone: 'Europe/Amsterdam' }),
            ],
            rates: { EUR: rates },
            events: [
              planAt(FIRST_PLAN, aLine()),
              ...instants.map((at) =>
                ev({
                  at: `${at}:00.000Z`,
                  kind: 'budget',
                  by: 'staff',
                  campaign: 0,
                  perMille: 1010,
                }),
              ),
            ],
          }),
          read,
        ),
      );
      const given = instants.map(
        (at) => asked.find(({ now }) => now.startsWith(at))?.input.total.rates.EUR,
      );
      expect(given).toEqual(one.given);
      expect([...read].sort()).toEqual(['2027-01', '2027-02']);
    },
  );

  it('never tell of a month in which no account stands yet', async () => {
    const some = (await drawMany()).filter(({ rates }) => Object.keys(rates).length > 0);
    let looks = 0;
    for (const one of some.slice(0, 12)) {
      const read = new Set<string>();
      playHistory(watched(one, read), {
        onMoment: ({ at }) => {
          const joined = one.accounts.filter(({ joinsAt }) => Date.parse(joinsAt) <= at);
          const last =
            joined
              .map((account) => monthAt(account, at))
              .sort()
              .at(-1) ?? '';
          for (const month of read) if (month > last) throw new Error(`${month} read in ${last}`);
          looks += read.size;
        },
      });
      expect(read.size).toBeGreaterThan(1);
    }
    expect(looks).toBeGreaterThan(1000);
  });
});

const MANY = 600;
const draw = (numRuns: number, seed = 41) => fc.sample(history, { seed, numRuns });
/** Drawn once: three tests count what these histories hold, and none changes them. */
let many: Promise<History[]> | undefined;
const drawMany = () => {
  many ??= draw(MANY);
  return many;
};
const zonesOf = ({ accounts }: History) => new Set(accounts.map(({ timeZone }) => timeZone));

describe('the histories', () => {
  it('are plain JSON, in order of time, and the same for the same seed', async () => {
    const [first, second] = [await draw(50), await draw(50)];
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(JSON.parse(JSON.stringify(first))).toEqual(first);
    for (const { startAt, endAt, events } of first) {
      const times = events.map(({ at }) => at);
      expect(times).toEqual([...times].sort());
      expect(times.every((at) => at >= startAt && at < endAt)).toBe(true);
    }
  });

  it('have the zones Q41.128 asks for', async () => {
    const all = await drawMany();
    const several = all.filter(({ accounts }) => accounts.length > 1);
    const inTurns = several.filter((one) => zonesOf(one).size > 1);
    expect(inTurns.length).toBeGreaterThanOrEqual(several.length / 2);
    const both = (a: string, b: string) =>
      all.filter((one) => zonesOf(one).has(a) && zonesOf(one).has(b)).length / MANY;
    expect(both('Europe/Amsterdam', 'America/New_York')).toBeGreaterThan(0.02);
    expect(both('Pacific/Kiritimati', 'Pacific/Pago_Pago')).toBeGreaterThan(0.02);
    expect(inTurns.some((one) => zonesOf(one).size === 3)).toBe(true);
  });

  it('have rates that rise by nearly the 10 % the guard is given more, and never by all of it', async () => {
    let highest = 0;
    for (const { rates } of await drawMany()) {
      for (const byMonth of Object.values(rates)) {
        let lowest = Number.POSITIVE_INFINITY;
        for (const month of Object.keys(byMonth).sort()) {
          const rate = Number(byMonth[month]);
          lowest = Math.min(lowest, rate);
          highest = Math.max(highest, rate / lowest);
        }
      }
    }
    expect(highest).toBeGreaterThan(1.085);
    expect(highest).toBeLessThan(1.1);
  });

  it('ask for the largest budget in most new campaigns, and for the movable one at half of Google', async () => {
    const all = await drawMany();
    const isGoogle = ({ accounts }: History, id: string) =>
      accounts.find((one) => one.id === id)?.platform === 'google';
    const lines = all.flatMap((one) => {
      const plans = one.events.flatMap((event) => (event.kind === 'plan' ? event.lines : []));
      return plans
        .filter(({ budget }) => budget.of !== 'now')
        .map(({ budget, accountId }) => ({ budget, isGoogle: isGoogle(one, accountId) }));
    });
    expect(lines.length).toBeGreaterThan(MANY);
    const google = lines.filter((line) => line.isGoogle);
    const movable = google.filter(({ budget }) => budget.of === 'movable').length / google.length;
    expect(movable).toBeGreaterThan(0.4);
    expect(movable).toBeLessThan(0.6);
    expect(lines.every((line) => line.isGoogle || line.budget.of === 'largest')).toBe(true);
  });

  it('have no watchdog in 40 to 60 % (Q41.130)', async () => {
    const without = (await drawMany()).filter((one) => !one.hasWatchdog).length;
    expect(without).toBeGreaterThan(0.4 * MANY);
    expect(without).toBeLessThan(0.6 * MANY);
  });

  it('give the same bytes when they are played again, also from their text', async () => {
    for (const one of await draw(2, 7)) {
      const again = JSON.parse(JSON.stringify(one)) as History;
      expect(JSON.stringify(playHistory(again))).toBe(JSON.stringify(playHistory(one)));
    }
  });
});
