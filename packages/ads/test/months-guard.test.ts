// @vitest-environment node
// No calendar month ends over the total by what the guard allowed (Q41.114): stories of a few days over a
// month end, in which changes are tried at any hour. LinkedIn with end days has the rule of a single day
// only, so a platform that spends as much as it may spends exactly 2 x the highest budget of every day.
import { describe, expect, it } from 'vitest';
import { addDays, dayStart, firstDay, localDayAt, monthOf } from '../src/calendar.ts';
import type { ChangeAction } from '../src/change.ts';
import type { GuardAccount, GuardInput, GuardItem, GuardVerdict } from '../src/guard.ts';
import { itemAfter } from '../src/item.ts';
import { changeOf } from './guard-inputs.ts';
import { chance, now as is, old, toldTwice } from './month-inputs.ts';
import { iso } from './spend-items.ts';

type Guard = typeof is.guardChanges;

const HOUR = 3_600_000;
const ZONES = [
  ['Europe/Amsterdam', 'America/New_York'],
  ['Asia/Tokyo', 'Europe/Amsterdam', 'America/New_York'],
  ['Pacific/Kiritimati', 'Pacific/Pago_Pago'],
  ['UTC', 'America/Los_Angeles'],
  ['Pacific/Kiritimati', 'Europe/Amsterdam', 'Pacific/Pago_Pago'],
];
const MONTHS = ['2027-02-01', '2027-03-01', '2027-05-01', '2027-01-01'];
const TRIES = 40;

interface Kept {
  id: string;
  timeZone: string;
  /** Spent on the first day of the older month by what is not listed any more. */
  before: number;
  /** With a row for every day it may have run, as `itemAfter` keeps them. */
  item: GuardItem;
  /** The highest budget really in force on each day; no more than its row. */
  ran: Map<string, number>;
  /** The last day that is in `ran`. */
  seen: string;
}

/** What is in force on a day while nothing changes; 0 when it is paused or over. */
const inForce = ({ status, dailyMinor, endDay }: GuardItem, day: string): number =>
  status === 'active' && (endDay === null || day <= endDay) ? (dailyMinor ?? 0) : 0;

/** It goes on as it is up to `last`, that day included. */
function runTo(one: Kept, last: string): void {
  if (one.seen >= last) return;
  const rows = new Map(one.item.days.map(({ day, maxMinor }) => [day, maxMinor]));
  while (one.seen < last) {
    one.seen = addDays(one.seen, 1);
    const minor = inForce(one.item, one.seen);
    one.ran.set(one.seen, Math.max(one.ran.get(one.seen) ?? 0, minor));
    if (minor > 0) rows.set(one.seen, Math.max(rows.get(one.seen) ?? 0, minor));
  }
  const days = [...rows].map(([day, maxMinor]) => ({ day, maxMinor }));
  one.item = { ...one.item, days: days.sort((a, b) => (a.day < b.day ? -1 : 1)) };
}

/** The change is sent: until it works, up to an hour later, the old budget or the new one is in force. */
function send(one: Kept, action: ChangeAction, time: number): void {
  const at = { sentAt: iso(time), confirmedAt: iso(time) };
  const { item, timeZone } = one;
  const after = itemAfter(item, action, { ...at, platform: 'linkedin', timeZone });
  for (const day of new Set([time, time + HOUR].map((ms) => localDayAt(ms, timeZone)))) {
    const highest = Math.max(inForce(item, day), inForce(after, day), one.ran.get(day) ?? 0);
    one.ran.set(day, highest);
  }
  one.item = after;
}

/** The account as its figures show it, all of today spent already. */
function shown(
  { id, timeZone, before, item, ran }: Kept,
  older: string,
  now: number,
): GuardAccount {
  const today = localDayAt(now, timeZone);
  const month = firstDay(monthOf(today));
  // three days ago is settled after 48 hours
  const from = [month, addDays(today, -3)].sort()[0] as string;
  const spend: GuardAccount['spend'] = [];
  let spentBeforeMinor = 0;
  const spent = (itemId: string, day: string, minor: number) => {
    if (day < from) spentBeforeMinor += minor;
    else if (day <= today) spend.push({ itemId, day, minor });
  };
  spent('gone', older, before);
  for (const [day, most] of ran) spent('c', day, 2 * most);
  return {
    id,
    platform: 'linkedin',
    origin: 'connected',
    currency: 'EUR',
    timeZone,
    mode: 'automatic',
    stopped: false,
    limitMinor: 100_000_000,
    figuresReadAt: iso(now),
    from,
    spend,
    spentBeforeMinor,
    items: [{ ...item, days: item.days.filter(({ day }) => day >= from) }],
  };
}

/** What all accounts spend in a month, the days to come as things stand. */
function spentIn(accounts: readonly Kept[], older: string, month: string): number {
  let sum = 0;
  for (const { before, item, ran, seen } of accounts) {
    if (older.startsWith(month)) sum += before;
    for (let day = firstDay(month); day.startsWith(month); day = addDays(day, 1)) {
      sum += 2 * Math.max(ran.get(day) ?? 0, day > seen ? inForce(item, day) : 0);
    }
  }
  return sum;
}

interface Told {
  isOver: boolean;
  held: number;
  raised: number;
}

function story(seed: number, guard: Guard): Told {
  const next = chance(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
  const later = pick(MONTHS);
  const older = firstDay(monthOf(addDays(later, -1)));
  const zones = pick(ZONES);
  const accounts: Kept[] = zones.map((timeZone, n) => ({
    id: `a${n}`,
    timeZone,
    before: 0,
    item: {
      id: 'c',
      ours: true,
      status: 'active',
      dailyMinor: pick([500, 1000, 1500]),
      lifetimeLeftMinor: null,
      endDay: addDays(later, 5 + Math.floor(next() * 10)),
      days: [],
      since: null,
      edits: [],
    },
    ran: new Map(),
    seen: addDays(later, -7),
  }));
  for (const one of accounts) runTo(one, addDays(later, -4));
  // the older month is nearly full: most of it went on its first day, wherever that was
  const total = 400_000;
  let room = total - spentIn(accounts, older, monthOf(older)) - Math.floor(next() * 8000);
  for (const [n, account] of accounts.entries()) {
    account.before = n === accounts.length - 1 ? room : Math.floor(next() * room);
    room -= account.before;
  }

  const starts = zones.map((zone) => dayStart(later, zone));
  const turn = Math.min(...starts);
  // mostly in the 36 hours around the turn, some in the days before and after
  const times = Array.from({ length: TRIES }, () =>
    next() < 0.8 ? turn + (36 * next() - 6) * HOUR : turn + (120 * next() - 66) * HOUR,
  );
  const told: Told = { isOver: false, held: 0, raised: 0 };
  for (const time of times.map(Math.floor).sort((a, b) => a - b)) {
    for (const one of accounts) runTo(one, localDayAt(time, one.timeZone));
    const target = pick(accounts);
    const { item, timeZone } = target;
    const now = iso(time);
    const kind = next();
    const action: ChangeAction =
      kind < 0.6
        ? {
            kind: 'set_budget',
            objectId: 'c',
            fromMinor: item.dailyMinor ?? 0,
            toMinor: 500 + Math.floor(next() * 4000),
          }
        : kind < 0.8
          ? {
              kind: 'set_end_day',
              objectId: 'c',
              fromDay: item.endDay,
              toDay: addDays(localDayAt(time, timeZone), Math.floor(next() * 14)),
            }
          : {
              kind: 'set_status',
              objectId: 'c',
              planKey: null,
              status: item.status === 'active' ? 'paused' : 'active',
            };
    const input: GuardInput = {
      now,
      stopped: false,
      total: { limitMinor: total, currency: 'EUR', rates: {} },
      funds: null,
      accounts: accounts.map((one) => shown(one, older, time)),
      inFlight: [],
      changes: [changeOf(target.id, action, { platform: 'linkedin', key: 'k' })],
      approved: [],
    };
    const [answer] = guard(input);
    if (answer?.verdict === 'allowed') {
      const isUp = action.kind === 'set_budget' && action.toMinor > (item.dailyMinor ?? 0);
      if (isUp) told.raised += 1;
      send(target, action, time);
    } else if (answer?.reasons.includes('total_cap') && answer.worstCase === null) told.held += 1;
  }
  told.isOver = [older, later].some((day) => spentIn(accounts, older, monthOf(day)) > total);
  return told;
}

/** Only what is allowed changes how a story goes on. */
const isSame = ([a]: GuardVerdict[], [b]: GuardVerdict[]) => a?.verdict === b?.verdict;

describe('stories over a month end', () => {
  it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])(
    'no month ends over the total; by the sum of two months some do: 30 stories, part %i',
    (part) => {
      const seeds = Array.from({ length: 30 }, (_, n) => 30 * part + n + 1);
      const told = seeds.map((seed) =>
        toldTwice(is.guardChanges, old.guardChanges, isSame, (guard) => ({
          seed,
          ...story(seed, guard),
        })),
      );
      const now = told.map((one) => one.now);
      const sum = (key: 'held' | 'raised') => now.reduce((all, one) => all + one[key], 0);
      expect(now.filter(({ isOver }) => isOver).map(({ seed }) => seed)).toEqual([]);
      expect(sum('held')).toBeGreaterThan(60);
      expect(sum('raised')).toBeGreaterThan(60);
      const before = told.map((one) => one.old);
      expect(before.filter(({ isOver }) => isOver).length).toBeGreaterThan(0);
      expect(before.every(({ held }) => held === 0)).toBe(true);
    },
  );
});
