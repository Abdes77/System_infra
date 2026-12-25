// Q41.1015: what each account, campaign, ad group and ad cost and brought, day by day in UTC. The
// spending guard counts with these figures: an answer that may be short or cannot be read in full
// is an error, never a smaller number.
import { MOST_DIGITS, minorDown, minorUp } from './amounts.ts';
import { digitsOf } from './currencies.ts';
import { addDays, dayStart } from './days.ts';
import { parsing, unreadable } from './errors.ts';
import { idOf, type UrnKind, urn } from './ids.ts';
import { elementsOf, isObject, readJson } from './json.ts';
import { MAX_RESPONSE, restRequest } from './request.ts';
import { fields, list, record, value, type Written } from './restli.ts';
import type { FiguresInput, Paged, WireContext, WireFigure, WireOperation } from './wire.ts';

/** LinkedIn gives no more rows than this, has no pages, and does not say that rows are missing. */
const MOST_ROWS = 15_000;

interface Level {
  pivot: string;
  kind: UrnKind;
  /** The days of one request, so that an answer stays below `MOST_ROWS`. */
  days: number;
}
const LEVELS: ReadonlyMap<WireFigure['level'], Level> = new Map([
  ['account', { pivot: 'ACCOUNT', kind: 'sponsoredAccount', days: 31 }],
  ['campaign', { pivot: 'CAMPAIGN_GROUP', kind: 'sponsoredCampaignGroup', days: 7 }],
  ['ad_group', { pivot: 'CAMPAIGN', kind: 'sponsoredCampaign', days: 7 }],
  ['ad', { pivot: 'CREATIVE', kind: 'sponsoredCreative', days: 1 }],
]);

function levelOf(name: WireFigure['level']): Level {
  const level = LEVELS.get(name);
  if (!level) throw new TypeError('LinkedIn has figures of accounts, campaigns, ad groups and ads');
  return level;
}

/** The days of one request, both inclusive, and the cursor after them, from the input alone. */
function windowOf({ level, from, to, cursor }: FiguresInput) {
  const first = cursor ?? from;
  const start = dayStart(first);
  if (start < dayStart(from) || start > dayStart(to)) {
    throw new TypeError('The days end before they start, or the cursor lies outside them');
  }
  const full = addDays(first, levelOf(level).days - 1);
  // Checked days compare as text.
  return full < to
    ? { first, last: full, nextCursor: addDays(full, 1) }
    : { first, last: to, nextCursor: null };
}

function dateRecord(day: string): Written {
  const [year, month, date] = day.split('-').map((part) => value(`${Number(part)}`));
  if (!year || !month || !date) throw new TypeError('Not a day as YYYY-MM-DD');
  return record([
    ['year', year],
    ['month', month],
    ['day', date],
  ]);
}

// ---------- the answer ----------

/** The one day of a `dateRange`; null when it covers several, or a part is missing. */
function singleDay(range: unknown): string | null {
  const { start, end } = isObject(range) ? range : {};
  if (!isObject(start) || !isObject(end)) return null;
  const parts = [start.year, start.month, start.day];
  if (!parts.every(Number.isSafeInteger)) return null;
  if (end.year !== start.year || end.month !== start.month || end.day !== start.day) return null;
  const [year, month, day] = parts.map(String);
  return `${year?.padStart(4, '0')}-${month?.padStart(2, '0')}-${day?.padStart(2, '0')}`;
}

/**
 * An amount in plain digits. A decimal with many places can come with an exponent (`0E-10`, `1.5E+3`),
 * as JSON writes numbers too; the digits are moved, never calculated. `amounts.ts` takes 30 digits: a
 * longer fraction is cut, and a 1 stands for what was cut unless that was nothing but zeros.
 */
function plain(amount: unknown): unknown {
  if (typeof amount !== 'string') return amount;
  const parts = /^([0-9]+)(?:\.([0-9]+))?(?:[eE]([+-]?[0-9]{1,2}))?$/.exec(amount);
  if (!parts) return amount;
  const [, whole = '', fraction = '', exponent = '0'] = parts;
  const point = whole.length + Number(exponent);
  const digits = `${'0'.repeat(Math.max(0, 1 - point))}${whole}${fraction}`;
  const at = Math.max(1, point);
  const cut = at + MOST_DIGITS;
  const rest = `${digits.slice(at, cut)}${/[1-9]/.test(digits.slice(cut)) ? '1' : ''}`;
  return `${digits.slice(0, at).padEnd(at, '0')}${rest === '' ? '' : `.${rest}`}`;
}

/** A metric that is missing is 0; anything but a whole number from 0 is null. */
function count(metric: unknown): number | null {
  const n = metric ?? 0;
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? Math.abs(n) : null;
}

/** One row, or null when any part of it cannot be read. `digits`: those of the currency, checked. */
function readFigure(
  ctx: WireContext,
  digits: number,
  name: WireFigure['level'],
  x: unknown,
): WireFigure | null {
  if (!isObject(x)) return null;
  const { kind } = levelOf(name);
  const pivots: unknown[] = Array.isArray(x.pivotValues) ? x.pivotValues : [];
  const id = pivots.length === 1 ? idOf(pivots[0], kind) : null;
  // The request names one account, so the figures of another are not an answer to it.
  if (id === null || (kind === 'sponsoredAccount' && id !== ctx.accountId)) return null;
  const day = singleDay(x.dateRange);
  const spendMinor = minorUp(plain(x.costInLocalCurrency), digits);
  const valueMinor = minorDown(plain(x.conversionValueInLocalCurrency ?? 0), digits);
  const [impressions, clicks, leads] = [x.impressions, x.clicks, x.oneClickLeads].map(count);
  if (day === null || spendMinor === null || valueMinor === null) return null;
  if (impressions == null || clicks == null || leads == null) return null;
  return { day, level: name, id, spendMinor, impressions, clicks, leads, valueMinor };
}

export const readFigures: WireOperation<FiguresInput, Paged<WireFigure>> = {
  effect: 'read',
  build: (ctx, input) => {
    // What could not be read right is not asked for.
    digitsOf(ctx);
    const { first, last } = windowOf(input);
    return restRequest({
      method: 'GET',
      path: ['adAnalytics'],
      query: [
        ['q', value('analytics')],
        ['pivot', value(levelOf(input.level).pivot)],
        ['timeGranularity', value('DAILY')],
        [
          'dateRange',
          record([
            ['start', dateRecord(first)],
            ['end', dateRecord(last)],
          ]),
        ],
        ['accounts', list([value(urn('sponsoredAccount', ctx.accountId))])],
        [
          'fields',
          fields([
            'dateRange',
            'pivotValues',
            'costInLocalCurrency',
            'impressions',
            'clicks',
            'oneClickLeads',
            'conversionValueInLocalCurrency',
          ]),
        ],
      ],
      maxResponseBytes: MAX_RESPONSE,
    });
  },
  parse: parsing([200], (ctx, input, { body }) => {
    // Before any row: an answer without one would say that nothing was spent.
    const digits = digitsOf(ctx);
    const { first, last, nextCursor } = windowOf(input);
    const json = readJson(body);
    if (!json.ok) return unreadable('The answer with the figures is not JSON');
    const rows = elementsOf(json.value);
    if (rows.length >= MOST_ROWS) {
      return unreadable(
        'The answer has as many rows as LinkedIn gives: some are missing',
        'truncated',
      );
    }
    const items: WireFigure[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
      const figure = readFigure(ctx, digits, input.level, row);
      if (figure === null) {
        return unreadable(
          'A row of figures has no single day, no object, no cost or a wrong number',
        );
      }
      // `dayStart` throws for a day that does not exist, such as 30 February.
      const at = dayStart(figure.day);
      if (at < dayStart(first) || at > dayStart(last)) {
        return unreadable('A row of figures is of a day that was not asked for');
      }
      const key = `${figure.day} ${figure.id}`;
      // Kept by day and object, one of two rows would replace the other and its cost be lost.
      if (seen.has(key)) return unreadable('Two rows have figures of one object on one day');
      seen.add(key);
      items.push(figure);
    }
    return { ok: true, value: { items, nextCursor } };
  }),
};
