// The complete series the signals are asked with, and the objects a rule may judge (Q41.1314). Pure:
// no clock and no time zone, days are `YYYY-MM-DD` of the account's zone and are counted with
// `Date.UTC`. Sums are `totals` of `@erp/ads-signals`; nothing here adds figures up a second time.
import { type DayPoint, type Series, type Totals, totals } from '@erp/ads-signals';
import type { DayAd, DayCampaign, DayGroup, DayInput, DayKeyword } from './day.ts';
import { byText } from './decisions.ts';
import { paramsOf, type SignalParams } from './format.ts';
import type { PolicyRule } from './types.ts';

const DAY_MS = 86_400_000;
/** Design A10: nothing younger is judged, whatever a rule says. */
const YOUNGEST = 7;
/** The settled days of which the account's cost for a lead is taken, and the leads it needs. */
const COST_DAYS = 90;
const COST_LEADS = 10;

const utc = (day: string, plus = 0): number =>
  Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)) + plus);

export const addDays = (day: string, days: number): string =>
  new Date(utc(day, days)).toISOString().slice(0, 10);

/** Days from `since` to `day`: 0 on the day itself. */
export const ageDays = (since: string, day: string): number => (utc(day) - utc(since)) / DAY_MS;

export const isMonday = (day: string): boolean => new Date(utc(day)).getUTCDay() === 1;

/** Nothing is decided: never read, read in part, or more than 2 days behind yesterday (Q41.1314, 3). */
export function figuresMissing(input: DayInput): boolean {
  const { through, complete } = input.figures;
  return through === null || !complete || through < addDays(input.day, -3);
}

/** The latest first day of the account and of every object that has this id; `''` when none has it. */
function sinceOf(input: DayInput, id: string): string {
  let since = id === input.accountId ? input.account.since : '';
  const take = (object: { id: string; since: string }) => {
    if (object.id === id && object.since > since) since = object.since;
  };
  for (const campaign of input.campaigns) {
    take(campaign);
    for (const group of campaign.groups) {
      take(group);
      group.ads.forEach(take);
      group.keywords.forEach(take);
    }
  }
  return since;
}

/**
 * The series of the account or of one object: every read day up to `settledThrough`, from `from` and not
 * before its `since`. A read day without a row is a day of zeros, an unread day is left out. Customers
 * and value are 0: a platform's figures steer that platform only (design A21). Figures go on as they
 * are, two rows of one day too, so that the signal refuses what is broken.
 */
export function seriesOf(
  id: string,
  days: readonly DayPoint[],
  input: DayInput,
  from = '',
): Series {
  const since = sinceOf(input, id);
  const first = since > from ? since : from;
  const rows = new Map<string, DayPoint[]>();
  for (const row of days) {
    const list = rows.get(row.day);
    if (list) list.push(row);
    else rows.set(row.day, [row]);
  }
  const series: DayPoint[] = [];
  for (const day of [...new Set(input.readDays)].sort()) {
    if (day < first || day > input.settledThrough) continue;
    for (const row of rows.get(day) ?? [undefined]) {
      series.push({
        day,
        spendMinor: row ? row.spendMinor : 0,
        impressions: row ? row.impressions : 0,
        clicks: row ? row.clicks : 0,
        leads: row ? row.leads : 0,
        customers: 0,
        valueMinor: 0,
      });
    }
  }
  return { id, days: series };
}

/** The rows `totals` takes: without a broken one, and without a day that has two. */
function soundRows(days: readonly DayPoint[]): DayPoint[] {
  const times = new Map<string, number>();
  for (const { day } of days) times.set(day, (times.get(day) ?? 0) + 1);
  return days.filter((row) => {
    if (times.get(row.day) !== 1) return false;
    try {
      totals({ id: 'row', days: [row] }, row.day, row.day);
      return true;
    } catch (error) {
      if (error instanceof TypeError) return false;
      throw error;
    }
  });
}

/**
 * The sums of the last `window` settled days. A broken row, and a day with two, is left out: it stops the
 * subjects it belongs to, not every other one that needs a target, a count or a comparison.
 */
export function soundTotals(
  id: string,
  days: readonly DayPoint[],
  input: DayInput,
  window: number,
): Totals {
  const from = addDays(input.settledThrough, 1 - window);
  const series = seriesOf(id, days, input, from);
  return totals({ id, days: soundRows(series.days) }, from, input.settledThrough);
}
const accountTotals = (input: DayInput, window: number): Totals =>
  soundTotals(input.accountId, input.account.days, input, window);

interface Levels {
  campaign: DayCampaign;
  ad_group: DayGroup;
  ad: DayAd;
  keyword: DayKeyword;
}
interface Judged<L extends keyof Levels> {
  object: Levels[L];
  campaign: DayCampaign;
  /** The group it is or stands in; null for a campaign. */
  group: DayGroup | null;
}

/**
 * The objects of one level a rule may judge (Q41.1314, 4): ours, active and without an open change, and
 * so is everything it stands in; the object and its campaign at least `minAgeDays` (never under 7) old.
 * A campaign whose end day is past shows nothing any more, whatever its status says: the pace, whose word
 * it is which of ours run (Q41.1306), has it as not running, and nothing in it is judged.
 */
export function judgeable<L extends keyof Levels>(
  input: DayInput,
  level: L,
  minAgeDays: number,
): Judged<L>[] {
  const age = Math.max(YOUNGEST, minAgeDays);
  const free = (o: DayCampaign | DayGroup | DayAd | DayKeyword) =>
    o.ours && o.active && !o.openChange && ageDays(o.since, input.day) >= age;
  const ended = new Set(input.pace.items.filter((item) => !item.active).map((item) => item.id));
  const found: Judged<keyof Levels>[] = [];
  for (const campaign of input.campaigns) {
    if (!free(campaign) || ended.has(campaign.id)) continue;
    if (level === 'campaign') found.push({ object: campaign, campaign, group: null });
    else {
      for (const group of campaign.groups) {
        if (!free(group)) continue;
        if (level === 'ad_group') found.push({ object: group, campaign, group });
        else {
          for (const object of level === 'ad' ? group.ads : group.keywords) {
            if (free(object)) found.push({ object, campaign, group });
          }
        }
      }
    }
  }
  return (found as Judged<L>[]).sort((a, b) => byText(a.object.id, b.object.id));
}

const DECIMAL = /^(\d+)(?:\.(\d+))?$/;

/**
 * US cents as units of the account's smallest coin, exact over the decimal text and rounded up.
 * A text that is no positive decimal, and an amount that is no whole number from 0 on, throw.
 */
export function usdToMinor(cents: number, minorPerUsdCent: string): number {
  const match = DECIMAL.exec(minorPerUsdCent);
  const parts = match?.[2] ?? '';
  const rate = match ? BigInt(`${match[1]}${parts}`) : 0n;
  if (rate === 0n) throw new RangeError('usdToMinor: minorPerUsdCent');
  if (!Number.isSafeInteger(cents) || cents < 0) throw new RangeError('usdToMinor: cents');
  const scale = 10n ** BigInt(parts.length);
  const minor = Number((BigInt(cents) * rate + scale - 1n) / scale);
  if (!Number.isSafeInteger(minor)) throw new RangeError('usdToMinor: cents');
  return minor;
}

/** The set of `paramsOf` for the waste signal, its smallest spending in the account's coin. */
export const wasteParams = (
  input: DayInput,
  signal: Record<string, number>,
): SignalParams['waste'] => {
  const minSpendMinor = usdToMinor(signal.minSpendMinor as number, input.minorPerUsdCent);
  return { ...signal, minSpendMinor } as SignalParams['waste'];
};

/** `spend / leads` rounded up, exact: `totals` gives leads with at most 6 decimals. */
function costPerLead(spendMinor: number, leads: number): number {
  const millionths = BigInt(Math.round(leads * 1_000_000));
  return Number((BigInt(spendMinor) * 1_000_000n + millionths - 1n) / millionths);
}

/**
 * What a lead may cost in this campaign (Q41.1315): the plan's target; else the account's cost per lead
 * of the last 90 settled days with at least 10 leads; else the rule's amount in US cents.
 */
export function targetOf(input: DayInput, campaign: DayCampaign, rule: PolicyRule): number {
  if (campaign.targetMinor !== null) return campaign.targetMinor;
  const sum = accountTotals(input, COST_DAYS);
  // Leads without any spending give no cost: a target is at least 1.
  if (sum.leads >= COST_LEADS && sum.spendMinor > 0) return costPerLead(sum.spendMinor, sum.leads);
  return usdToMinor(paramsOf(rule).own.targetUsdCents as number, input.minorPerUsdCent);
}

/** Whether results are counted at all: a lead in the last `window` settled days, or a way to get one. */
export function resultsCount(input: DayInput, window: number): boolean {
  return input.account.resultsMeasured || accountTotals(input, window).leads > 0;
}

/** The account's rows of the month of `settledThrough`, from the 1st or from `account.since`. */
export function monthSeries(input: DayInput): { series: Series; from: string } {
  const month = `${input.settledThrough.slice(0, 7)}-01`;
  const from = input.account.since > month ? input.account.since : month;
  return { series: seriesOf(input.accountId, input.account.days, input, from), from };
}

/**
 * What the account spent in the month of `settledThrough`, up to that day, from the account's own rows
 * (Q41.1314, 5). Null when it is not known: a day was not read or has broken figures, or the account
 * is younger than the settled day. Too little known spending would read as `under`.
 */
export function monthSoFar(
  input: DayInput,
): { spentMinor: number; dayOfMonth: number; daysInMonth: number } | null {
  const { series, from } = monthSeries(input);
  const last = input.settledThrough;
  if (from > last || soundRows(series.days).length < series.days.length) return null;
  const read = new Set(input.readDays);
  for (let day = from; day <= last; day = addDays(day, 1)) if (!read.has(day)) return null;
  const year = Number(last.slice(0, 4));
  const month = Number(last.slice(5, 7));
  return {
    spentMinor: totals(series, from, last).spendMinor,
    dayOfMonth: Number(last.slice(8, 10)),
    daysInMonth: new Date(Date.UTC(year, month, 0)).getUTCDate(),
  };
}
