// What was spent and reached, one row per object and day (Q41.715). The watchdog and the invoice
// rest on this: a row whose spending, day or id cannot be read makes the whole answer an error.
import { pageQuery, part, readId, readPage, roundedDown, wholeNumber } from './answers.ts';
import { member, readAnswer } from './errors.ts';
import { checkDigits, fromDecimalText, unlessWrongCurrency } from './money.ts';
import { statesOf } from './objects.ts';
import { actPath, getRequest } from './request.ts';
import { checkDay } from './time.ts';
import type { WireContext, WireFigure, WireOperations } from './wire.ts';

const ROWS = 250;
/** The contract's largest: the lists of actions make a row long. */
const MAX_RESPONSE_BYTES = 8_388_608;

/** Meta's name of each level; the id of a row is its member `<name>_id`. */
const LEVELS: ReadonlyMap<WireFigure['level'], string> = new Map([
  ['account', 'account'],
  ['campaign', 'campaign'],
  ['ad_group', 'adset'],
  ['ad', 'ad'],
]);

/** Throws on `keyword`, which Meta does not have. */
function levelOf(level: WireFigure['level']): string {
  const name = LEVELS.get(level);
  if (name === undefined) throw new TypeError(`Meta has no figures of the level ${level}`);
  return name;
}

/**
 * The account's row holds all its children. Below it Meta leaves archived ones out unless a filter
 * names them, and deleted ones always, so these sums can be smaller than the account's.
 */
function filterOf(level: WireFigure['level']): object | null {
  if (level === 'account') return null;
  const field = `${levelOf(level)}.effective_status`;
  return [{ field, operator: 'IN', value: statesOf(level) }];
}

/** Meta sends its decimals as text, in one example as bare numbers. */
const decimalText = (value: unknown): unknown =>
  typeof value === 'number' ? String(value) : value;

/** A number that may be absent, which is 0; one that is there must be readable. */
function orZero(value: unknown, name: string, read: (value: unknown) => number | null): number {
  if (value === undefined) return 0;
  const number = read(value);
  if (number === null) throw new Error(`${name} is no number`);
  return number;
}

/** `value` of one action. Meta's other types are parts of it or overlap, so nothing is added up. */
function actionValue(row: unknown, list: string, type: string): unknown {
  const actions = part(row, list);
  if (actions === undefined) return undefined;
  if (!Array.isArray(actions)) throw new Error(`${list} is no list`);
  const found = actions.filter((action) => part(action, 'action_type') === type);
  if (found.length > 1) throw new Error(`${list} holds ${type} twice`);
  return part(found[0], 'value');
}

/** The day of a row, which holds that one day only. */
export function readDay(row: unknown): string {
  const day = member(row, 'date_start');
  if (typeof day !== 'string') throw new Error('date_start is no day');
  checkDay(day);
  if ((part(row, 'date_stop') ?? day) !== day) throw new Error('a row holds more than one day');
  return day;
}

/** An amount of a row in our minor units, rounded up where it is spending; null when it is none. */
const money = (ctx: WireContext, value: unknown, rounding: 'up' | 'exact') =>
  fromDecimalText(decimalText(value), ctx.currencyDigits, rounding);

/** What a row says was spent. One that cannot be read is an error: it must not count as nothing. */
export function readSpend(ctx: WireContext, row: unknown): number {
  const spendMinor = money(ctx, member(row, 'spend'), 'up');
  if (spendMinor === null) throw new Error('spend is no amount');
  return spendMinor;
}

/** Throws unless both are days and the first is not after the last. */
export function checkPeriod(from: string, to: string): void {
  checkDay(from);
  checkDay(to);
  if (from > to) throw new TypeError('the first day must not be after the last');
}

function readRow(ctx: WireContext, level: WireFigure['level'], row: unknown): WireFigure {
  const spendMinor = readSpend(ctx, row);
  return {
    day: readDay(row),
    level,
    id: readId(row, `${levelOf(level)}_id`),
    spendMinor,
    impressions: orZero(part(row, 'impressions'), 'impressions', wholeNumber),
    clicks: orZero(part(row, 'inline_link_clicks'), 'inline_link_clicks', wholeNumber),
    leads: orZero(actionValue(row, 'actions', 'lead'), 'lead', wholeNumber),
    valueMinor: orZero(
      actionValue(row, 'action_values', 'omni_purchase'),
      'omni_purchase',
      (value) => roundedDown((rounding) => money(ctx, value, rounding)),
    ),
  };
}

export const readFigures: NonNullable<WireOperations['readFigures']> = {
  effect: 'read',
  build: (ctx, input) => {
    const { level, from, to } = input;
    const name = levelOf(level);
    checkDigits(ctx);
    checkPeriod(from, to);
    return getRequest(
      `${actPath(ctx.accountId)}/insights`,
      {
        level: name,
        time_range: { since: from, until: to },
        time_increment: 1,
        action_attribution_windows: ['7d_click', '1d_view'],
        fields: `${name}_id,spend,impressions,inline_link_clicks,actions,action_values`,
        filtering: filterOf(level),
        ...pageQuery(input, ROWS),
      },
      { maxResponseBytes: MAX_RESPONSE_BYTES },
    );
  },
  parse: (ctx, { level, cursor }, response) =>
    unlessWrongCurrency(
      ctx,
      readAnswer(response, (json) => {
        checkDigits(ctx);
        const { items, nextCursor } = readPage(json, cursor);
        return { items: items.map((row) => readRow(ctx, level, row)), nextCursor };
      }),
    ),
};
