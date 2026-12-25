// The watchdog while one account has left the month and another, more than 24 hours behind, has a whole day of
// it to come (Q41.123). A platform with the rule of a single day only spends each day at once, at some
// moment of it; the figures come as late as they may, and a pause works as late as it may.
import { addDays, dayStart, localDayAt } from '../src/calendar.ts';
import { CAPABILITIES } from '../src/capabilities.ts';
import type { GuardAccount, GuardInput, GuardItem } from '../src/guard.ts';
import { itemAfter } from '../src/item.ts';
import type { AdsPlatform } from '../src/model.ts';
import type { WatchVerdict } from '../src/watch.ts';
import { chance, type now as is } from './month-inputs.ts';
import { iso, PLATFORMS } from './spend-items.ts';

type Watch = typeof is.watchSpend;

const MINUTE = 60_000;
const FIRST = '2027-02-01';
const KIRITIMATI = 'Pacific/Kiritimati';
const PAGO_PAGO = 'Pacific/Pago_Pago';

interface Kept {
  id: string;
  timeZone: string;
  platform: AdsPlatform;
  item: GuardItem;
  /** All that is spent, each day at its own moment. */
  spent: { itemId: string; day: string; minor: number; at: number }[];
}

/** Whether January ends over the total, with a look whenever the watchdog asks for one. */
export function watchStory(seed: number, watch: Watch): { isOver: boolean; paused: boolean } {
  const next = chance(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
  const zones = [KIRITIMATI, PAGO_PAGO, ...(next() < 0.3 ? ['Europe/Amsterdam'] : [])];
  const start = dayStart(addDays(FIRST, -1), KIRITIMATI) + Math.floor(next() * 600) * MINUTE;
  const end = dayStart(FIRST, PAGO_PAGO) + 60 * MINUTE;
  const moments = pick([() => 0, () => 0, next]);
  const accounts: Kept[] = zones.map((timeZone, n) => {
    const platform = pick(PLATFORMS);
    const dailyMinor = pick([700, 1000, 2000]);
    const most = Math.ceil((CAPABILITIES[platform].spend.dayPerMille * dailyMinor) / 1000);
    const days = Array.from({ length: 12 }, (_, d) => addDays(FIRST, d - 8));
    const isActive = timeZone !== KIRITIMATI || next() < 0.5;
    return {
      id: `a${n}`,
      timeZone,
      platform,
      item: {
        id: 'c',
        ours: true,
        status: isActive ? 'active' : 'paused',
        dailyMinor,
        lifetimeLeftMinor: null,
        endDay: addDays(FIRST, 10),
        days: [],
        since: null,
        edits: [],
      },
      spent: [
        { itemId: 'gone', day: '2027-01-02', minor: 20_000, at: 0 },
        ...(isActive ? days : []).map((day) => ({
          itemId: 'c',
          day,
          minor: most,
          at: dayStart(day, timeZone) + Math.floor(moments() * 1380) * MINUTE,
        })),
      ],
    };
  });
  const inJanuary = () =>
    accounts.flatMap(({ spent }) => spent.filter(({ day }) => day.startsWith('2027-01')));
  // enough for every day that has begun before the first look and a pause after it can work, and for some,
  // none or all of those to come
  const soon = start + 75 * MINUTE;
  const begun = accounts.map(({ spent, timeZone }) =>
    spent.filter(({ day }) => day <= localDayAt(soon, timeZone) && day.startsWith('2027-01')),
  );
  const sum = (rows: readonly { minor: number }[]) =>
    rows.reduce((all, { minor }) => all + minor, 0);
  const least = sum(begun.flat());
  const limitMinor = least + Math.floor(next() * 1.6 * (sum(inJanuary()) - least));

  // when nothing of January is left to be spent, the story is told
  const isToCome = ({ day, at }: Kept['spent'][0], now: number) =>
    day.startsWith('2027-01') && at >= now;
  let paused = false;
  for (
    let now = start;
    now < end && accounts.some(({ spent }) => spent.some((row) => isToCome(row, now)));
  ) {
    const input: Omit<GuardInput, 'changes' | 'approved'> = {
      now: iso(now),
      stopped: false,
      total: { limitMinor, currency: 'EUR', rates: {} },
      funds: null,
      accounts: accounts.map((one): GuardAccount => {
        const { id, platform, timeZone, item, spent } = one;
        const today = localDayAt(now, timeZone);
        if (item.status === 'active') {
          const known = new Set(item.days.map(({ day }) => day));
          for (let day = addDays(FIRST, -8); day <= today; day = addDays(day, 1)) {
            if (!known.has(day)) item.days.push({ day, maxMinor: item.dailyMinor ?? 0 });
          }
        }
        const late = Math.floor(next() * CAPABILITIES[platform].figureDelayMinutes) * MINUTE;
        return {
          id,
          platform,
          origin: 'connected',
          currency: 'EUR',
          timeZone,
          mode: 'automatic',
          stopped: false,
          limitMinor: 100_000_000,
          figuresReadAt: iso(now),
          from: '2027-01-01',
          spend: spent
            .filter(({ at, day }) => at <= now - late && day <= today)
            .map(({ itemId, day, minor }) => ({ itemId, day, minor })),
          spentBeforeMinor: 0,
          items: [item],
        };
      }),
      inFlight: [],
    };
    const verdicts = watch(input);
    for (const { accountId, verdict } of verdicts) {
      const one = accounts.find(({ id }) => id === accountId) as Kept;
      if (verdict !== 'pause' || one.item.status !== 'active') continue;
      paused = true;
      const { platform, timeZone } = one;
      const at = { sentAt: iso(now), confirmedAt: iso(now), platform, timeZone };
      const action = {
        kind: 'set_status',
        objectId: 'c',
        planKey: null,
        status: 'paused',
      } as const;
      one.item = itemAfter(one.item, action, at);
      const until = now + CAPABILITIES[platform].spend.effectMinutes * MINUTE;
      one.spent = one.spent.filter((row) => row.at <= until);
    }
    now += Math.min(...verdicts.map(({ nextCheckMinutes }) => nextCheckMinutes)) * MINUTE;
  }
  return { isOver: sum(inJanuary()) > limitMinor, paused };
}

/** Only what is paused, and when the next look comes, change how a story goes on. */
export const isSameWatch = (a: WatchVerdict[], b: WatchVerdict[]) =>
  a.every(
    ({ verdict, nextCheckMinutes }, n) =>
      verdict === b[n]?.verdict && nextCheckMinutes === b[n]?.nextCheckMinutes,
  );
