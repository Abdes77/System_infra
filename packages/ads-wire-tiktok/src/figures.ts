// Figures per day (Q41.915). The guard and the invoices count with the spending read here, so
// whatever could make it too low is an error: a figure that cannot be read, a row that is missing.
import { fromAmount } from './amount.ts';
import { at, textAt, wholeAt } from './answer.ts';
import { cursorOf, readCursor } from './cursor.ts';
import { errorOf, missing } from './errors.ts';
import { operation } from './operation.ts';
import { checkPage, readRows } from './paging.ts';
import { checkDay, checkId, refuse } from './refuse.ts';
import { get } from './request.ts';
import type { FiguresInput, Paged, WireContext, WireError, WireFigure } from './wire.ts';

const PAGE_SIZE = 1000;
/** A thousand rows can pass the default. */
const MAX_RESPONSE_BYTES = 4_194_304;
const DAY_MS = 86_400_000;
/** The most TikTok gives day by day, first and last day included. */
const MAX_DAYS = 30;
/** Above 20,000 ads TikTok leaves the older ones out, and says so in this header only. */
const CUT_HEADER = 'x-tt-ads-throttle';

const METRICS = [
  'spend', // `billed_cost` would leave out what was paid with credit
  'impressions',
  'clicks',
  'onsite_form', // sent on TikTok
  'form', // sent on the website
  'total_complete_payment_rate', // against its name, "Purchase value (website)"
] as const;

interface Names {
  dataLevel: string;
  /** The dimension that holds the id. */
  id: string;
  /** The status filter; TikTok takes only the one of the level that is asked for. */
  status: string | null;
}
const LEVELS: Readonly<Partial<Record<WireFigure['level'], Names>>> = {
  account: { dataLevel: 'AUCTION_ADVERTISER', id: 'advertiser_id', status: null },
  campaign: { dataLevel: 'AUCTION_CAMPAIGN', id: 'campaign_id', status: 'campaign_status' },
  ad_group: { dataLevel: 'AUCTION_ADGROUP', id: 'adgroup_id', status: 'adgroup_status' },
  // `ad_id` would be a creative, which matches nothing we made.
  ad: { dataLevel: 'AUCTION_AD', id: 'ad_id_v2', status: 'ad_status' },
};

function namesOf(level: WireFigure['level']): Names {
  const names = Object.hasOwn(LEVELS, level) ? LEVELS[level] : undefined;
  return names ?? refuse('not_supported', 'level');
}

/** The page of a cursor, and how many rows TikTok counted on the page before it. */
function placeOf(cursor: string | null): { page: number; counted: number } {
  if (cursor === null) return { page: 1, counted: 0 };
  const [page, counted] = readCursor(cursor, { page: ['whole', 'whole'] }).values;
  return { page: checkPage(page), counted };
}

/** Every day from `from` to `to`, both included. */
function daysOf({ from, to }: Pick<FiguresInput, 'from' | 'to'>): Set<string> {
  const first = Date.parse(`${checkDay(from, 'from')}T00:00:00Z`);
  const last = Date.parse(`${checkDay(to, 'to')}T00:00:00Z`);
  if (last < first) refuse('day_invalid', 'to');
  const count = (last - first) / DAY_MS + 1;
  if (count > MAX_DAYS) refuse('range_too_long', 'to');
  const dayAt = (_: unknown, i: number) => new Date(first + i * DAY_MS).toISOString().slice(0, 10);
  return new Set(Array.from({ length: count }, dayAt));
}

/** `-` is how TikTok writes a metric it has no number for. */
const isNone = (value: unknown): boolean => value === undefined || value === null || value === '-';

function countOf(metrics: unknown, name: string): number | null {
  if (isNone(at(metrics, name))) return 0;
  const count = wholeAt(metrics, name);
  return count === undefined || count < 0 ? null : count;
}

type ReadFigure = { ok: true; figure: WireFigure } | { ok: false; error: WireError };

function readFigure(
  ctx: WireContext,
  level: WireFigure['level'],
  days: ReadonlySet<string>,
  row: unknown,
): ReadFigure {
  const lacks = (field: string): ReadFigure => ({ ok: false, error: missing(field) });
  const names = namesOf(level);
  const id = textAt(at(row, 'dimensions'), names.id);
  if (id === undefined || !/^\d+$/.test(id)) return lacks(names.id);
  if (level === 'account' && id !== ctx.accountId) return lacks(names.id);
  const day = textAt(at(row, 'dimensions'), 'stat_time_day')?.slice(0, 10);
  if (day === undefined || !days.has(day)) return lacks('stat_time_day');

  const metrics = at(row, 'metrics');
  const spend = at(metrics, 'spend');
  const spendMinor = fromAmount(spend, ctx, 'up');
  // Rounded up, a debt below one minor unit would be 0.
  if (spendMinor === null || (fromAmount(spend, ctx, 'down') ?? -1) < 0) return lacks('spend');
  const impressions = countOf(metrics, 'impressions');
  if (impressions === null) return lacks('impressions');
  const clicks = countOf(metrics, 'clicks');
  if (clicks === null) return lacks('clicks');
  const onTikTok = countOf(metrics, 'onsite_form');
  if (onTikTok === null) return lacks('onsite_form');
  const onWebsite = countOf(metrics, 'form');
  if (onWebsite === null) return lacks('form');
  const value = at(metrics, 'total_complete_payment_rate');
  const valueMinor = isNone(value) ? 0 : fromAmount(value, ctx, 'down');
  if (valueMinor === null || valueMinor < 0) return lacks('total_complete_payment_rate');

  const leads = onTikTok + onWebsite;
  return {
    ok: true,
    figure: { day, level, id, spendMinor, impressions, clicks, leads, valueMinor },
  };
}

/**
 * Whether a page has every row that TikTok counts for it. A row that is missing would take its
 * spending along. The size is the one TikTok states, should it give smaller pages than asked for; a
 * larger one than asked for would count rows on the pages before that were never there.
 */
function isWhole(
  size: number | undefined,
  total: number,
  page: number,
  nextPage: number | null,
  rows: number,
): boolean {
  if (size === undefined || size < 1 || size > PAGE_SIZE) return false;
  return (page - 1) * size + rows >= (nextPage === null ? total : page * size);
}

export const readFigures = operation<FiguresInput, Paged<WireFigure>>({
  effect: 'read',
  build(ctx, input) {
    const { dataLevel, id, status } = namesOf(input.level);
    daysOf(input);
    // Without it TikTok leaves removed objects out, and with them what they spent.
    const filter = { field_name: status, filter_type: 'IN', filter_value: '["STATUS_ALL"]' };
    return get(
      '/report/integrated/get/',
      {
        advertiser_id: checkId(ctx.accountId, 'accountId'),
        service_type: 'AUCTION', // the reserved ones too, says the page
        report_type: 'BASIC',
        data_level: dataLevel,
        dimensions: [id, 'stat_time_day'],
        metrics: METRICS,
        filtering: status === null ? undefined : [filter],
        start_date: input.from,
        end_date: input.to,
        page: placeOf(input.cursor).page,
        page_size: PAGE_SIZE,
      },
      { maxResponseBytes: MAX_RESPONSE_BYTES },
    );
  },
  parse(ctx, input, response) {
    const cut = response.headers[CUT_HEADER];
    if (cut !== undefined) {
      return { ok: false, error: errorOf('x_tt_ads_throttle', `TikTok left figures out: ${cut}`) };
    }
    const { page, counted } = placeOf(input.cursor);
    const read = readRows(response, 'list', page, PAGE_SIZE);
    if (!read.ok) return read;
    if (wholeAt(read.pageInfo, 'page') !== page) return { ok: false, error: missing('page_info') };
    const total = wholeAt(read.pageInfo, 'total_number');
    // When rows went away since the page before, others moved up to a page that was read already.
    if (total === undefined || total < counted) return { ok: false, error: missing('list') };
    const size = wholeAt(read.pageInfo, 'page_size');
    if (!isWhole(size, total, page, read.nextPage, read.rows.length)) {
      return { ok: false, error: missing('list') };
    }

    const days = daysOf(input);
    const seen = new Set<string>();
    const items: WireFigure[] = [];
    for (const row of read.rows) {
      const one = readFigure(ctx, input.level, days, row);
      if (!one.ok) return one;
      const key = `${one.figure.id} ${one.figure.day}`;
      if (seen.has(key)) return { ok: false, error: missing('dimensions') };
      seen.add(key);
      items.push(one.figure);
    }
    const nextCursor = read.nextPage === null ? null : cursorOf('page', read.nextPage, total);
    return { ok: true, value: { items, nextCursor } };
  },
});
