// Leaving, as rules (Q41.1250 to Q41.1253; TADM contract section 6, point 23).
import { describe, expect, it } from 'vitest';
import {
  type IdleAccount,
  type IdleFacts,
  idleCode,
  type LeaveAnswer,
  type LeaveFacts,
  type LeaveStep,
  mayCancel,
  nextLeaveStep,
} from '../../../src/advertising/managed/leave-rules.ts';
import { MANAGED_PLATFORMS, type ManagedPlatform } from '../../../src/advertising/managed/rules.ts';

const DAY = 24 * 60;
const T0 = Date.parse('2027-03-01T00:00:00.000Z');
/** Minutes after 2027-03-01T00:00Z. */
const at = (minutes: number) => new Date(T0 + minutes * 60_000).toISOString();
const NOW = at(20 * DAY);

const A = 'account-round-2';
const OLD = 'account-round-1';

/** An account for which every step up to `end` is true. */
function ready(platform: ManagedPlatform, over: Partial<LeaveFacts> = {}): LeaveFacts {
  return {
    platform,
    accountId: A,
    row: { accountId: A, closed: false, closedAt: null },
    closeSentAt: at(19 * DAY),
    closeTriedSince: at(19 * DAY + 3),
    givenUp: false,
    paused: { accountId: A, confirmed: true, at: at(18 * DAY) },
    zone: 'UTC',
    figures: { accountId: A, through: '2027-03-19' },
    money: {
      accountId: A,
      balanceMinor: 0,
      readAt: at(18 * DAY + 1),
      depositOpen: false,
      depositEnded: { at: null },
    },
    stuck: [],
    campaigns: { accountId: A, readAt: at(19 * DAY + 2), notRemoved: 0, untried: 0 },
    lastChange: { at: at(19 * DAY + 1) },
    byHandTask: true,
    lastDelivery: { at: at(10 * DAY) },
    account: { accountId: A, usable: false },
    leadsRead: true,
    leadsAskedAt: null,
    ended: false,
    ...over,
  };
}

const step = (facts: LeaveFacts, now = NOW) => nextLeaveStep(facts, now);
const does = (s: LeaveStep, task: 'close_by_hand' | null = null): LeaveAnswer => ({ do: s, task });
const waits = (s: LeaveStep, until: string | null = null): LeaveAnswer => ({ waitFor: s, until });

/** Step (4) has not begun. */
const before = (platform: ManagedPlatform, over: Partial<LeaveFacts> = {}) =>
  ready(platform, {
    closeSentAt: null,
    closeTriedSince: null,
    byHandTask: false,
    account: { accountId: A, usable: true },
    ...over,
  });

const campaigns = (over: Partial<NonNullable<LeaveFacts['campaigns']>> = {}) => ({
  accountId: A,
  readAt: at(19 * DAY + 2),
  notRemoved: 0,
  untried: 0,
  ...over,
});
const money = (over: Partial<NonNullable<LeaveFacts['money']>> = {}) => ({
  ...(ready('tiktok').money as NonNullable<LeaveFacts['money']>),
  ...over,
});

describe('every platform from the first step to left', () => {
  it.each(MANAGED_PLATFORMS)('%s', (platform) => {
    const facts = before(platform, {
      paused: { accountId: A, confirmed: false, at: null },
      figures: { accountId: A, through: '2027-03-17' },
      money: money({ balanceMinor: 30000 }),
      campaigns: campaigns({ notRemoved: 2, untried: 2 }),
      leadsRead: false,
    });
    const see = (expected: LeaveAnswer) => expect(step(facts)).toEqual(expected);
    see(does('pause'));
    facts.paused = { accountId: A, confirmed: true, at: at(18 * DAY) };
    see(waits('await_figures'));
    facts.figures = { accountId: A, through: '2027-03-19' };
    if (platform === 'tiktok') {
      see(does('money_back'));
      facts.money = money();
    }
    see(does('remove'));
    facts.closeSentAt = at(19 * DAY);
    see(does('remove'));
    facts.campaigns = campaigns();
    if (platform === 'google' || platform === 'meta') {
      see(does('close', 'close_by_hand'));
      facts.byHandTask = true;
    }
    if (platform === 'tiktok') {
      see(does('close'));
      facts.closeTriedSince = NOW;
      facts.account = { accountId: A, usable: false };
    }
    see(does('last_leads'));
    facts.leadsRead = true;
    see(does('end'));
    facts.row = { accountId: A, closed: true, closedAt: NOW };
    see(does('end'));
    facts.ended = true;
    if (platform === 'linkedin') {
      facts.account = { accountId: A, usable: true };
      see(waits('close', at(55 * DAY)));
      expect(step(facts, at(55 * DAY))).toEqual(does('close'));
      facts.closeTriedSince = at(55 * DAY);
      facts.account = { accountId: A, usable: false };
    }
    see(waits('end'));
  });
});

describe('each step is held by each of its conditions, false and unknown', () => {
  const other = { accountId: OLD };
  it.each<[string, Partial<LeaveFacts>, LeaveAnswer]>([
    ['the row unknown', { row: null }, waits('pause')],
    [
      'the row of another account',
      { row: { ...other, closed: false, closedAt: null } },
      waits('pause'),
    ],
    ['closed unknown', { row: { accountId: A, closed: null, closedAt: null } }, waits('pause')],
    ['no account', { accountId: null }, waits('pause')],
    ['no platform', { platform: null }, waits('pause')],
    ['a campaign runs', { paused: { accountId: A, confirmed: false, at: null } }, does('pause')],
    ['paused unknown', { paused: null }, waits('pause')],
    ['confirmed unknown', { paused: { accountId: A, confirmed: null, at: at(0) } }, waits('pause')],
    [
      'paused, another account',
      { paused: { ...other, confirmed: true, at: at(0) } },
      waits('pause'),
    ],
    [
      'the time of the pause unknown',
      { paused: { accountId: A, confirmed: true, at: null } },
      waits('await_figures'),
    ],
    ['the zone unknown', { zone: null }, waits('await_figures')],
    ['a zone that is none', { zone: 'Mars/Base' }, waits('await_figures')],
    ['figures unknown', { figures: null }, waits('await_figures')],
    [
      'figures through unknown',
      { figures: { accountId: A, through: null } },
      waits('await_figures'),
    ],
    [
      'figures of another account',
      { figures: { ...other, through: '2027-03-19' } },
      waits('await_figures'),
    ],
  ])('%s', (_name, over, expected) => {
    for (const platform of MANAGED_PLATFORMS) {
      expect(step(before(platform, over))).toEqual(expected);
    }
  });

  it('the figures are complete but for the day of the pause', () => {
    const facts = before('google', { figures: { accountId: A, through: '2027-03-18' } });
    expect(step(facts)).toEqual(waits('await_figures'));
    facts.figures = { accountId: A, through: '2027-03-19' };
    expect(step(facts)).toEqual(does('remove'));
    // the day is the account's: 2027-03-19T00:00Z is still the 18th in New York
    facts.figures = { accountId: A, through: '2027-03-18' };
    facts.zone = 'America/New_York';
    expect(step(facts)).toEqual(does('remove'));
    facts.zone = 'Asia/Tokyo';
    expect(step(facts)).toEqual(waits('await_figures'));
  });

  it.each<[string, Partial<LeaveFacts>, LeaveAnswer]>([
    ['money is there', { money: money({ balanceMinor: 1 }) }, does('money_back')],
    [
      'the balance could not be read',
      { money: money({ balanceMinor: null }) },
      waits('money_back'),
    ],
    ['no reading at all', { money: null }, waits('money_back')],
    ['a 0 that was never read', { money: money({ readAt: null }) }, waits('money_back')],
    ['a 0 read before the pause', { money: money({ readAt: at(18 * DAY) }) }, waits('money_back')],
    [
      'a 0 read before a deposit ended',
      { money: money({ depositEnded: { at: at(18 * DAY + 1) } }) },
      waits('money_back'),
    ],
    [
      'the end of the deposits unknown',
      { money: money({ depositEnded: null }) },
      waits('money_back'),
    ],
    ['a transfer is open', { money: money({ depositOpen: true }) }, waits('money_back')],
    ['open deposits unknown', { money: money({ depositOpen: null }) }, waits('money_back')],
    ['the balance of another account', { money: money({ accountId: OLD }) }, waits('money_back')],
    [
      'deposit_stuck of another account',
      { money: money({ balanceMinor: 500 }), stuck: [OLD, null] },
      does('money_back'),
    ],
    [
      'deposit_stuck unknown',
      { money: money({ balanceMinor: 500 }), stuck: null },
      does('money_back'),
    ],
    [
      'deposit_stuck of this account',
      { money: money({ balanceMinor: 500 }), stuck: [OLD, A] },
      does('remove'),
    ],
    ['stuck, nothing readable', { money: null, stuck: [A] }, does('remove')],
    ['below 0', { money: money({ balanceMinor: -5 }) }, does('remove')],
  ])('money back: %s', (_name, over, expected) => {
    expect(step(before('tiktok', over))).toEqual(expected);
  });

  it('only TikTok has money in the account', () => {
    expect(step(before('meta', { money: money({ balanceMinor: 500 }) }))).toEqual(does('remove'));
  });

  it.each<[string, Partial<LeaveFacts>]>([
    ['a read before the last removal', { campaigns: campaigns({ readAt: at(19 * DAY + 1) }) }],
    [
      'a read before step 4 began',
      { campaigns: campaigns({ readAt: at(19 * DAY) }), lastChange: { at: null } },
    ],
    ['no read', { campaigns: null }],
    ['a read without a time', { campaigns: campaigns({ readAt: null }) }],
    ['a read of another account', { campaigns: campaigns({ accountId: OLD }) }],
    ['the number unknown', { campaigns: { ...campaigns(), notRemoved: null } }],
    ['the last change unknown', { lastChange: null }],
  ])('the removal is read back: %s', (_name, over) => {
    for (const platform of MANAGED_PLATFORMS) {
      expect(step(ready(platform, over))).toEqual(waits('remove'));
    }
  });

  it('a campaign that is left is removed again, at every platform', () => {
    for (const platform of MANAGED_PLATFORMS) {
      const facts = ready(platform, { campaigns: campaigns({ notRemoved: 1 }) });
      expect(step(facts)).toEqual(does('remove'));
    }
  });

  it.each<[string, Partial<LeaveFacts>, LeaveAnswer]>([
    ['TikTok: usable unknown', { account: null }, waits('close')],
    [
      'TikTok: usable of another account',
      { account: { accountId: OLD, usable: false } },
      waits('close'),
    ],
    ['TikTok: still usable', { account: { accountId: A, usable: true } }, does('close')],
    [
      'TikTok: the last delivery unknown',
      { account: { accountId: A, usable: true }, lastDelivery: null },
      waits('close'),
    ],
    [
      'TikTok: a delivery that cannot be read',
      { account: { accountId: A, usable: true }, lastDelivery: { at: 'x' } },
      waits('close'),
    ],
    [
      'TikTok: never delivered',
      { account: { accountId: A, usable: true }, lastDelivery: { at: null } },
      does('close'),
    ],
    ['the leads not read', { leadsRead: false }, does('last_leads')],
    ['the leads unknown, never asked', { leadsRead: null }, does('last_leads')],
    [
      'the leads unknown after an hour',
      { leadsRead: null, leadsAskedAt: at(0) },
      waits('last_leads'),
    ],
  ])('%s', (_name, over, expected) => {
    expect(step(ready('tiktok', over))).toEqual(expected);
  });

  it('an account that is not usable is closed all the same: it may only be suspended', () => {
    const suspended = { closeTriedSince: null, account: { accountId: A, usable: false } };
    expect(step(ready('tiktok', suspended))).toEqual(does('close'));
    const delivered = { ...suspended, lastDelivery: { at: at(18 * DAY) } };
    expect(step(ready('tiktok', delivered))).toEqual(waits('close', at(21 * DAY)));
    const row = { accountId: A, closed: true, closedAt: at(0) };
    const left = ready('linkedin', { ...suspended, row, ended: true });
    expect(step(left, at(35 * DAY - 1))).toEqual(waits('close', at(35 * DAY)));
    expect(step(left, at(35 * DAY + 1))).toEqual(does('close'));
    left.closeTriedSince = at(35 * DAY + 1);
    expect(step(left, at(35 * DAY + 2))).toEqual(waits('end'));
  });

  it('the task for staff is put before a staff platform goes on', () => {
    expect(step(ready('google', { byHandTask: null }))).toEqual(waits('close'));
    expect(step(ready('meta', { byHandTask: false }))).toEqual(does('close', 'close_by_hand'));
    expect(step(ready('microsoft', { byHandTask: false }))).toEqual(does('end'));
  });

  it('the end is repeated until it is written', () => {
    const row = { accountId: A, closed: true, closedAt: NOW };
    expect(step(ready('google', { row, ended: null }))).toEqual(waits('end'));
    expect(step(ready('google', { row, ended: false }))).toEqual(does('end'));
    expect(step(ready('linkedin', { row, ended: false }))).toEqual(does('end'));
  });
});

describe('each time, one minute before and after', () => {
  it('3 days after the last delivery at TikTok', () => {
    const facts = ready('tiktok', {
      account: { accountId: A, usable: true },
      lastDelivery: { at: at(17 * DAY) },
    });
    expect(step(facts, at(20 * DAY - 1))).toEqual(waits('close', at(20 * DAY)));
    expect(step(facts, at(20 * DAY + 1))).toEqual(does('close'));
    expect(step(facts, at(20 * DAY))).toEqual(does('close'));
  });

  it('10 days of trying at TikTok, then by hand', () => {
    const facts = ready('tiktok', {
      account: { accountId: A, usable: true },
      closeTriedSince: at(10 * DAY),
      byHandTask: false,
    });
    expect(step(facts, at(20 * DAY - 1))).toEqual(does('close'));
    expect(step(facts, at(20 * DAY + 1))).toEqual(does('close', 'close_by_hand'));
    facts.byHandTask = true;
    expect(step(facts, at(20 * DAY + 1))).toEqual(does('end'));
    facts.account = { accountId: A, usable: null };
    expect(step(facts, at(20 * DAY + 1))).toEqual(waits('close'));
    facts.byHandTask = null;
    facts.account = { accountId: A, usable: true };
    expect(step(facts, at(20 * DAY + 1))).toEqual(waits('close'));
  });

  it('10 days for a campaign that cannot be removed', () => {
    for (const platform of MANAGED_PLATFORMS) {
      const facts = ready(platform, {
        closeSentAt: at(10 * DAY),
        byHandTask: false,
        campaigns: campaigns({ notRemoved: 1 }),
        account: { accountId: A, usable: false },
      });
      expect(step(facts, at(20 * DAY - 1))).toEqual(does('remove'));
      expect(step(facts, at(20 * DAY + 1))).toEqual(does('remove', 'close_by_hand'));
      facts.byHandTask = true;
      expect(step(facts, at(20 * DAY + 1))).toEqual(does('end'));
      // one that appeared late is tried before anything goes on
      facts.campaigns = campaigns({ notRemoved: 2, untried: 1 });
      expect(step(facts, at(20 * DAY + 1))).toEqual(does('remove'));
      facts.campaigns = { ...campaigns({ notRemoved: 1 }), untried: null };
      expect(step(facts, at(20 * DAY + 1))).toEqual(waits('remove'));
    }
  });

  it('after 10 days without a read staff hear of it, and it still waits', () => {
    const facts = ready('meta', { closeSentAt: at(10 * DAY), byHandTask: false, campaigns: null });
    expect(step(facts, at(20 * DAY - 1))).toEqual(waits('remove'));
    expect(step(facts, at(20 * DAY + 1))).toEqual(does('remove', 'close_by_hand'));
    facts.byHandTask = true;
    expect(step(facts, at(30 * DAY))).toEqual(waits('remove'));
  });

  it('35 days after our closing at LinkedIn', () => {
    const facts = ready('linkedin', {
      row: { accountId: A, closed: true, closedAt: at(0) },
      ended: true,
      account: { accountId: A, usable: true },
    });
    expect(step(facts, at(35 * DAY - 1))).toEqual(waits('close', at(35 * DAY)));
    expect(step(facts, at(35 * DAY + 1))).toEqual(does('close'));
    facts.account = null;
    expect(step(facts, at(35 * DAY + 1))).toEqual(waits('close'));
    facts.row = { accountId: A, closed: true, closedAt: null };
    expect(step(facts, at(35 * DAY + 1))).toEqual(waits('close'));
  });

  it('an hour for the last leads', () => {
    const facts = ready('google', { leadsRead: false, leadsAskedAt: at(20 * DAY - 60) });
    expect(step(facts, at(20 * DAY - 1))).toEqual(does('last_leads'));
    expect(step(facts, at(20 * DAY + 1))).toEqual(does('end'));
  });

  it('now must be an instant', () => {
    expect(() => step(ready('google'), 'today')).toThrow(RangeError);
  });
});

describe('a campaign that appears meanwhile', () => {
  it.each(MANAGED_PLATFORMS)('%s: before step 4 it is paused', (platform) => {
    for (const over of [{}, { figures: null }, { money: money({ balanceMinor: 9 }) }]) {
      const facts = before(platform, {
        ...over,
        paused: { accountId: A, confirmed: false, at: at(18 * DAY) },
        campaigns: campaigns({ notRemoved: 1, untried: 1 }),
      });
      expect(step(facts)).toEqual(does('pause'));
    }
  });

  it.each(MANAGED_PLATFORMS)(
    '%s: from step 4 on it puts the leaving back to the removal',
    (platform) => {
      const appeared = {
        campaigns: campaigns({ notRemoved: 1, untried: 1 }),
        // not back to the start: none of this is looked at again
        paused: { accountId: A, confirmed: false, at: null },
        figures: null,
        money: null,
      };
      for (const over of [
        { account: { accountId: A, usable: true }, byHandTask: false },
        { leadsRead: false },
        {},
      ]) {
        expect(step(ready(platform, { ...over, ...appeared }))).toEqual(does('remove'));
      }
    },
  );
});

describe('calling it off', () => {
  it('before step 4, not after it, also when a removal failed', () => {
    for (const platform of MANAGED_PLATFORMS) {
      expect(mayCancel(before(platform))).toBe(true);
      expect(mayCancel(ready(platform))).toBe(false);
      const failed = ready(platform, { campaigns: campaigns({ notRemoved: 1 }) });
      expect(mayCancel(failed)).toBe(false);
    }
  });

  it('never when the row is closed, or not known not to be: `force` closes it without step 4', () => {
    for (const row of [
      { accountId: A, closed: true, closedAt: NOW },
      { accountId: A, closed: null, closedAt: null },
      { accountId: OLD, closed: false, closedAt: null },
      null,
    ]) {
      expect(mayCancel(before('google', { row }))).toBe(false);
    }
  });

  it('never for a given-up request whose account is not known to be usable', () => {
    const facts = (givenUp: boolean | null, usable: boolean | null, accountId = A) =>
      before('google', { givenUp, account: { accountId, usable } });
    expect(mayCancel(facts(true, false))).toBe(false);
    expect(mayCancel(facts(true, null))).toBe(false);
    expect(mayCancel(facts(null, null))).toBe(false);
    expect(mayCancel(facts(true, true, OLD))).toBe(false);
    expect(mayCancel(facts(true, true))).toBe(true);
    expect(mayCancel(facts(false, false))).toBe(true);
  });
});

describe('idleCode', () => {
  const account: IdleAccount = {
    platform: 'tiktok',
    closed: false,
    stuck: false,
    depositOpen: false,
    balanceMinor: 0,
    balanceReadAt: at(20 * DAY - 60),
    putInMinor: 100,
    settledMinor: 100,
    keysOn: true,
    removed: true,
  };
  const closed: IdleAccount = { ...account, closed: true };
  const code = (accounts: IdleAccount[] | null, requests: (string | null)[] | null = ['open']) =>
    idleCode({ now: NOW, requests, accounts } satisfies IdleFacts);
  const one = (over: Partial<IdleAccount>) => code([{ ...account, ...over }]);

  it('every code alone', () => {
    expect(code([], ['waiting', 'left'])).toBeNull();
    expect(code([closed])).toBeNull();
    expect(code([closed], ['sending'])).toBe('opening');
    expect(code([closed], ['unknown'])).toBe('opening');
    expect(code([closed], [null])).toBe('opening');
    expect(code([closed], null)).toBe('opening');
    expect(code(null)).toBe('money_out');
    expect(one({ balanceMinor: 1 })).toBe('money_out');
    expect(one({ keysOn: false })).toBe('keys_missing');
    expect(one({ keysOn: null })).toBe('keys_missing');
    expect(one({ removed: false })).toBe('campaigns_left');
    expect(one({ removed: null })).toBe('campaigns_left');
    expect(one({})).toBe('account_open');
    expect(one({ closed: null })).toBe('account_open');
  });

  it('what is money out', () => {
    expect(one({ depositOpen: true })).toBe('money_out');
    expect(one({ depositOpen: null })).toBe('money_out');
    expect(one({ putInMinor: null })).toBe('money_out');
    expect(one({ settledMinor: null })).toBe('money_out');
    expect(one({ platform: null, depositOpen: true })).toBe('money_out');
    // above settled spending, the reading must be at most 24 hours old
    const owed = { putInMinor: 101 };
    expect(one({ ...owed, balanceReadAt: at(19 * DAY) })).toBe('account_open');
    expect(one({ ...owed, balanceReadAt: at(19 * DAY - 1) })).toBe('money_out');
    expect(one({ ...owed, balanceReadAt: null })).toBe('money_out');
    expect(one({ ...owed, balanceMinor: null })).toBe('money_out');
    expect(one({ balanceMinor: null, balanceReadAt: null })).toBe('account_open');
  });

  it('closed accounts, a stuck deposit and platforms without deposits are not money out', () => {
    const full = { balanceMinor: 500, depositOpen: true };
    expect(code([{ ...closed, ...full, keysOn: false, removed: false }])).toBeNull();
    expect(one({ ...full, stuck: true })).toBe('account_open');
    expect(one({ ...full, stuck: null })).toBe('money_out');
    expect(one({ ...full, platform: 'google' })).toBe('account_open');
  });

  it('two at once: the first of the order', () => {
    const all = { balanceMinor: 1, keysOn: false, removed: false };
    expect(code([{ ...account, ...all }], ['open', 'unknown'])).toBe('opening');
    expect(code([{ ...account, ...all }])).toBe('money_out');
    expect(one({ keysOn: false, removed: false })).toBe('keys_missing');
    // across accounts too, whichever stands first
    const left = { ...account, removed: false };
    expect(code([left, { ...account, keysOn: false }])).toBe('keys_missing');
    expect(code([left, { ...account, balanceMinor: 1 }])).toBe('money_out');
    expect(code([account, left])).toBe('campaigns_left');
  });
});
