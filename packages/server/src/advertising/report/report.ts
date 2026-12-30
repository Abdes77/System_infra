// What advertising cost and brought (Q41.1186), one function for the tenant, staff and the public report. It
// answers the whole report, so no caller works out or corrects a figure. What nobody knows is null or named
// as not known, never 0. Spending is what the platform charged, unchanged, and every view of the same days
// has the same total per platform and currency:
// - `platform` and `day` count the campaigns of an account's day, or its own figure where it is higher;
// - `ad` counts the ads, and what they do not explain in one row `other:<platform>`. Ads that come to
//   more than the campaigns of their day are left out for that day.
//
// Two currencies are never added: a platform with accounts in two has two rows with the same `key`, so
// a row is named by `key` and `currency` together. The total is that of the days, whatever the view:
// `convertedTotal` adds them with the frozen rates of their months, or not at all. Our fee is rounded for
// each row, so the fees of another view can differ from the total's by some of the smallest units.

import type { AdsPlatform } from '@erp/ads';
import type { schemas } from '@erp/api-contract';
import type { TenantDb } from '@erp/db';
import { convertAmount } from '@erp/money';
import type { AdsAccountRow } from '../accounts/rows.ts';
import { adsNow, localDayOf, monthOf } from '../core/clock.ts';
import { fundsPort } from '../funds-port.ts';
import { rateOrNull } from '../limits/money.ts';
import {
  type AccountDay,
  accountDayKey,
  adKey,
  adLabels,
  checkKept,
  checkSpan,
  readDays,
  type Span,
} from './figures.ts';
import {
  adsExceed,
  type Counts,
  costOf,
  feeOf,
  isNothing,
  lessPart,
  NOTHING,
  numberOf,
  plus,
  wholeDay,
  wholeLeads,
} from './math.ts';
import { type Outcomes, outcomesOf } from './outcomes.ts';

export type ReportRow = schemas.AdvertisingResultsRow;
export type ReportBy = 'platform' | 'day' | 'ad';
/** What the procedure `results` answers, member for member. */
export type AdsReport = schemas.AdvertisingResultsAnswer;
export type ReportTotal = NonNullable<AdsReport['total']>;

/** A row while it is added up. */
interface Line {
  key: string;
  platform: AdsPlatform;
  currency: string;
  /** What orders the rows of a platform and currency: the day, or null. */
  day: string | null;
  counts: Counts;
  /** Whether a figure was read for it. Without one its spending is not known, though it adds up as 0. */
  read: boolean;
  /** The part of the spending that carries our fee. */
  managed: bigint;
  leads: number;
  customers: number;
}

class Lines {
  readonly #lines = new Map<string, Line>();

  at(key: string, of: Pick<Line, 'platform' | 'currency'>, day: string | null): Line {
    const id = `${key} ${of.currency}`;
    const line = this.#lines.get(id) ?? {
      key,
      platform: of.platform,
      currency: of.currency,
      day,
      counts: NOTHING,
      read: false,
      managed: 0n,
      leads: 0,
      customers: 0,
    };
    this.#lines.set(id, line);
    return line;
  }

  add(key: string, account: AdsAccountRow, day: string | null, counts: Counts): void {
    const line = this.at(key, account, day);
    line.counts = plus(line.counts, counts);
    line.read = true;
    if (account.origin === 'managed') line.managed += counts.spend;
  }

  all(): Line[] {
    return [...this.#lines.values()];
  }
}

const otherKey = (platform: string): string => `other:${platform}`;

/** Adds the figures of one account's day; answers whether its ads are shown. */
function addDay(lines: Lines, by: ReportBy, day: AccountDay, adIds: Map<string, string>): boolean {
  const { account, campaigns, own, ads } = day;
  const whole = wholeDay(campaigns, own);
  if (by === 'platform') lines.add(account.platform, account, null, whole);
  if (by === 'day') lines.add(`${day.day}:${account.platform}`, account, day.day, whole);
  if (by !== 'ad') return true;
  if (adsExceed([...ads.values()].reduce(plus, NOTHING), campaigns, day.rows)) {
    lines.add(otherKey(account.platform), account, null, whole);
    return false;
  }
  let shown = NOTHING;
  for (const [externalId, counts] of ads) {
    // An ad that is in no list has no id of ours: it stays in what is not explained.
    const id = adIds.get(adKey(account.id, externalId));
    if (id === undefined) continue;
    lines.add(id, account, null, counts);
    shown = plus(shown, counts);
  }
  lines.add(otherKey(account.platform), account, null, lessPart(whole, shown));
  return true;
}

/**
 * Per platform the currency that leads and customers without a known origin are shown in: the one with
 * the most spending of these days, the first by its code when there are several.
 */
function homeCurrencies(accounts: readonly AdsAccountRow[], days: readonly AccountDay[]) {
  const spent = new Map<string, { platform: AdsPlatform; currency: string; minor: bigint }>();
  const add = ({ platform, currency }: AdsAccountRow, minor: bigint) => {
    const key = `${platform} ${currency}`;
    spent.set(key, { platform, currency, minor: (spent.get(key)?.minor ?? 0n) + minor });
  };
  for (const account of accounts) add(account, 0n);
  for (const day of days) add(day.account, wholeDay(day.campaigns, day.own).spend);
  const home = new Map<string, { currency: string; minor: bigint }>();
  for (const { platform, currency, minor } of spent.values()) {
    const best = home.get(platform);
    if (best && (best.minor > minor || (best.minor === minor && best.currency < currency)))
      continue;
    home.set(platform, { currency, minor });
  }
  return home;
}

function addOutcomes(
  lines: Lines,
  by: ReportBy,
  outcomes: Outcomes,
  {
    accounts,
    days,
    withoutAds,
  }: {
    accounts: readonly AdsAccountRow[];
    days: readonly AccountDay[];
    /** The days of accounts whose ads are left out. */
    withoutAds: ReadonlySet<string>;
  },
): void {
  const home = homeCurrencies(accounts, days);
  const byId = new Map(accounts.map((account) => [account.id, account]));
  for (const figure of outcomes.figures) {
    const { platform, day, accountId } = figure;
    const currency = (accountId ? byId.get(accountId) : home.get(platform))?.currency;
    // The tenant never had an account there: no advertising of ours brought it.
    if (currency === undefined) continue;
    const adShown = accountId !== null && !withoutAds.has(accountDayKey(accountId, day));
    const key = {
      platform,
      day: `${day}:${platform}`,
      ad: figure.adId !== null && adShown ? figure.adId : otherKey(platform),
    }[by];
    const line = lines.at(key, { platform, currency }, by === 'day' ? day : null);
    line.leads += figure.leads;
    line.customers += figure.customers;
  }
}

/** The day in its own zone on which an account was closed; null: it is open. */
const closedOn = ({ closedAt, timeZone }: AdsAccountRow): string | null =>
  closedAt && localDayOf(closedAt, timeZone);

/** Whether nothing of the account is still to be read: it is closed and its last day was over. */
function isReadToItsEnd(account: AdsAccountRow): boolean {
  const last = closedOn(account);
  return last !== null && account.figuresThrough !== null && account.figuresThrough >= last;
}

/**
 * Whether a closed account may have spent on days of the span that nobody read: it ran, and between
 * its last reading and its end lies such a day. One that was connected and never read counts as none.
 */
function hasUnreadDays(account: AdsAccountRow, { from, to }: Span): boolean {
  const last = closedOn(account);
  const { figuresThrough: through, firstActiveAt } = account;
  if (last === null || last < from || isReadToItsEnd(account)) return false;
  return through === null ? firstActiveAt !== null : through < to;
}

/**
 * The accounts whose readings say how far the report goes: those that are open, and closed ones with a
 * figure or an unread day in the span. One that is closed and read to its end holds nobody back.
 */
function accountsInReport(
  accounts: readonly AdsAccountRow[],
  days: readonly AccountDay[],
  span: Span,
): AdsAccountRow[] {
  const withFigures = new Set(days.map(({ account }) => account.id));
  const inReport = accounts.filter((account) =>
    account.status === 'closed'
      ? withFigures.has(account.id) || hasUnreadDays(account, span)
      : account.externalId !== null,
  );
  const open = inReport.filter((account) => !isReadToItsEnd(account));
  return open.length > 0 ? open : inReport;
}

/** The earliest of these days or instants; null when one is missing or there is none. */
const earliest = (times: readonly (string | null)[]): string | null =>
  // No text is before the empty one: it stands for an account that was never read.
  times.map((time) => time ?? '').sort()[0] || null;

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** By day, platform and currency; in the view by ad the highest spending first and `other` last. */
function inOrder(a: Line, b: Line): number {
  const other = (line: Line) => Number(line.key === otherKey(line.platform));
  return (
    compare(a.day ?? '', b.day ?? '') ||
    compare(a.platform, b.platform) ||
    compare(a.currency, b.currency) ||
    other(a) - other(b) ||
    (a.counts.spend === b.counts.spend ? 0 : a.counts.spend > b.counts.spend ? -1 : 1) ||
    compare(a.key, b.key)
  );
}

/**
 * What our fee is on managed accounts, in basis points; 0 without such an account. Null: nobody can say,
 * because the money's port or its summary is not there.
 */
async function feeBpOf(db: TenantDb, accounts: readonly AdsAccountRow[]): Promise<number | null> {
  if (!accounts.some(({ origin }) => origin === 'managed')) return 0;
  return (await fundsPort()?.summary(db))?.feeBp ?? null;
}

/** A finished row. `fromCrm`: its leads were counted by a provider and not by the platform. */
function rowOf(line: Line, feeBp: number | null, fromCrm: boolean): ReportRow {
  const { spend, impressions, clicks } = line.counts;
  const leads = fromCrm ? line.leads : wholeLeads(line.counts.leads);
  // Where nothing was spent on a managed account there is no fee, whatever its rate is.
  const feeOnManaged = feeBp === null ? null : feeOf(line.managed, feeBp);
  return {
    key: line.key,
    label: line.day ?? line.platform,
    platform: line.platform,
    spendMinor: numberOf(spend, 'the spending'),
    feeMinor: line.managed === 0n ? 0 : feeOnManaged,
    currency: line.currency,
    impressions: numberOf(impressions, 'the impressions'),
    clicks: numberOf(clicks, 'the clicks'),
    leads,
    customers: line.customers,
    costPerLeadMinor: line.read ? costOf(spend, leads) : null,
    costPerCustomerMinor: line.read ? costOf(spend, line.customers) : null,
    known: line.read,
  };
}

/**
 * The report over these days, at most 400, in one view. A day has a row only when a figure, a lead or a
 * customer is there for it. A day without a row: up to `figuresThrough` nothing was spent on it, after it
 * nobody can say yet; it gets no row of 0 and none with `known` false.
 *
 * It throws `OutcomesUnreadableError` when a registered provider of leads or customers cannot be read, a
 * `RangeError` for days that are none, and `DaysNotKeptError` for days whose figures may be cleared: their
 * spending would be missing unseen.
 */
export async function adsReport(
  db: TenantDb,
  { from, to, by, now = adsNow() }: Span & { by: ReportBy; now?: string },
): Promise<AdsReport> {
  checkSpan({ from, to });
  await checkKept(db, from, now);
  const outcomes = await outcomesOf(db, { from, to });
  const { accounts, days, adIds } = await readDays(db, { from, to, ads: by === 'ad' });
  const feeBp = await feeBpOf(db, accounts);

  const lines = new Lines();
  const withoutAds = new Set<string>();
  for (const day of days) {
    if (!addDay(lines, by, day, adIds)) withoutAds.add(accountDayKey(day.account.id, day.day));
  }
  addOutcomes(lines, by, outcomes, { accounts, days, withoutAds });

  const fromCrm = outcomes.gives.includes('leads');
  const kept = lines
    .all()
    // A day or a platform without spending is an answer; an ad that did nothing, or no rest, is not.
    .filter((l) => by !== 'ad' || !isNothing(l.counts) || l.leads > 0 || l.customers > 0)
    .sort(inOrder);
  const labels = await adLabels(
    db,
    by === 'ad' ? kept.filter((l) => l.key !== otherKey(l.platform)).map((l) => l.key) : [],
  );
  const rows = kept.map((line): ReportRow => {
    const row = rowOf(line, feeBp, fromCrm);
    return { ...row, label: labels.get(line.key) ?? row.label };
  });
  const inReport = accountsInReport(accounts, days, { from, to });
  // An ad that brought a lead and has no figure, beside a rest of nothing that is not shown.
  const isNoneRead = rows.length > 0 && rows.every(({ known }) => !known);
  return {
    rows,
    figuresThrough: earliest(inReport.map((account) => account.figuresThrough)),
    figuresReadAt: earliest(inReport.map((account) => account.figuresReadAt)),
    leadsFrom: fromCrm ? 'crm' : 'platform',
    customersKnown: outcomes.gives.includes('customers'),
    total: isNoneRead ? null : await convertedTotal(db, by === 'day' ? rows : dayRows(days, feeBp)),
  };
}

/** The rows by day with their spending and fee, for the total of another view. */
function dayRows(days: readonly AccountDay[], feeBp: number | null): ReportRow[] {
  const lines = new Lines();
  for (const day of days) addDay(lines, 'day', day, new Map());
  return lines.all().map((line) => rowOf(line, feeBp, false));
}

/**
 * The total of the rows of a report **by day**, of those with a figure. In one currency it is their sum. In
 * several, each row is converted with the frozen rate of its month (`ads_months`), rounded to the nearest
 * unit. Null when no row has a figure, a rate is missing or the months do not share one currency, and never
 * a part of the sum. The fee alone is null when that of one row is.
 */
export async function convertedTotal(
  db: TenantDb,
  byDay: readonly ReportRow[],
): Promise<ReportTotal | null> {
  // `monthOf` refuses the key of another view.
  const rows = byDay
    .map((row) => ({ ...row, month: monthOf(row.key.slice(0, 10)) }))
    .filter(({ known }) => known);
  const [first] = rows;
  if (first === undefined) return null;
  const months = [...new Set(rows.map((row) => row.month))];
  let to = first.currency;
  let rates = new Map<string, Record<string, unknown>>();
  if (rows.some((row) => row.currency !== to)) {
    const stored = await db.read((tx) =>
      tx.query<{ month: string; currency: string; rates: Record<string, unknown> }>(
        `select month, currency, rates from tenant.ads_months
          where tenant_id = $1::uuid and month = any($2::text[])`,
        [tx.tenantId, months],
      ),
    );
    to = stored[0]?.currency ?? to;
    if (stored.length < months.length || stored.some((m) => m.currency !== to)) return null;
    rates = new Map(stored.map((m) => [m.month, m.rates]));
  }
  let spend = 0n;
  let fee: bigint | null = 0n;
  for (const row of rows) {
    const rate = row.currency === to ? '1' : rateOrNull(rates.get(row.month)?.[row.currency]);
    if (rate === null) {
      if (row.spendMinor === 0) continue;
      return null;
    }
    spend += BigInt(convertAmount(row.spendMinor, row.currency, to, rate));
    fee =
      fee === null || row.feeMinor === null
        ? null
        : fee + BigInt(convertAmount(row.feeMinor, row.currency, to, rate));
  }
  return {
    spendMinor: numberOf(spend, 'the total'),
    feeMinor: fee === null ? null : numberOf(fee, 'the total'),
    currency: to,
  };
}
