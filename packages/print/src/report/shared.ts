// What the report definitions after `report.table` share (design part 10, 4.3): the env of a
// context, the base of a totals need, the frame of a printed block (title, content, "as of" line),
// the time of a stored figure (the oldest of a block's results, on paper and in its sheet),
// and the two ways of adding measure values that exist (the pivot's and the chart's "Other"; no
// other code sums record values, design 10.2).
import { pickText } from '../blocks/common.ts';
import type { DocNode, XlsxCell } from '../model.ts';
import type {
  PrintCtx,
  PrintMeasureValue,
  PrintMoneyTotal,
  PrintNeedsEnv,
  PrintTotalsNeed,
  PrintTotalsResult,
  Scope,
} from '../walk.ts';
import { isMoneyList, storeMeasure } from './common.ts';
import { blockFilter } from './range.ts';
import type { ReportFilter, ReportGroup, ReportRange } from './settings/common.ts';
import type { SingleMeasure } from './settings/measure.ts';

export const ctxEnv = (ctx: PrintCtx): PrintNeedsEnv => ({
  recordTypes: ctx.recordTypes,
  timeZone: ctx.timeZone,
});

export const groupOf = (g: ReportGroup) => ({
  field: g.field,
  ...(g.period ? { period: g.period } : {}),
});

/**
 * The part every totals need of a block with one measure shares: the type, the filter with the
 * range, `report: true` and the measure. `null` when the range's field is unknown to the person.
 */
export function totalsBase(
  settings: {
    typeId: string;
    filter?: ReportFilter | undefined;
    range?: ReportRange | undefined;
    measure: SingleMeasure;
  },
  scope: Scope,
  env: PrintNeedsEnv | undefined,
): PrintTotalsNeed | null {
  const own = blockFilter(settings, scope, env);
  if (!own) return null;
  return {
    source: 'records',
    kind: 'totals',
    report: true,
    typeId: settings.typeId,
    ...(own.filter ? { filter: own.filter } : {}),
    measures: [storeMeasure(settings.measure)],
  };
}

/** A page variable that is a string; `null` otherwise (as the range of `./range.ts` reads it). */
export function varText(scope: Scope, name: string): string | null {
  const vars = scope.vars;
  const value = vars && Object.hasOwn(vars, name) ? vars[name] : null;
  return typeof value === 'string' ? value : null;
}

export const titleOf = (title: Record<string, string> | undefined, ctx: PrintCtx): string =>
  title ? pickText(title, ctx.lang) : '';

/**
 * The earliest `computedAt` of the results a block read, compared as instants; `undefined` when
 * none has one. A result without it was computed just now and does not count.
 */
export function oldestTime(
  ...results: (PrintTotalsResult | null | undefined)[]
): string | undefined {
  let oldest: string | undefined;
  for (const result of results) {
    const at = result?.computedAt;
    if (at === undefined) continue;
    if (oldest === undefined || Date.parse(at) < Date.parse(oldest)) oldest = at;
  }
  return oldest;
}

/** "Figures as of {time}", the time formatted as every `dateTime`. */
const asOfText = (ctx: PrintCtx, time: string): string =>
  ctx.t('reports:asOf', { time: ctx.format({ type: 'dateTime' }, time) });

/** The "as of" row of a sheet `width` columns wide; no row without a time. */
export function asOfRows(ctx: PrintCtx, time: string | undefined, width: number): XlsxCell[][] {
  if (time === undefined) return [];
  return [[asOfText(ctx, time), ...Array.from({ length: width - 1 }, () => null)]];
}

/** The printed frame of a block: its heading, the content and the "as of" line. */
export function frame(
  ctx: PrintCtx,
  title: string,
  content: DocNode[],
  computedAt: string | undefined,
): DocNode {
  const children: DocNode[] = [];
  if (title !== '') children.push({ kind: 'text', text: title, style: 'heading' });
  children.push(...content);
  if (computedAt !== undefined) {
    children.push({ kind: 'text', text: asOfText(ctx, computedAt), style: 'muted' });
  }
  return { kind: 'stack', children };
}

const FLOAT_DIGITS = 10;
const clean = (n: number) => Number(n.toFixed(FLOAT_DIGITS));

/**
 * The sum of the values of one measure, for the pivot's column "Other": numbers add, money adds
 * per currency; an average has no sum (`null`), and so has a list with no value.
 */
export function addValues(
  fn: 'count' | 'sum' | 'avg',
  values: readonly (PrintMeasureValue | undefined)[],
): PrintMeasureValue {
  if (fn === 'avg') return null;
  const money = new Map<string, number>();
  let numbers = 0;
  let any = false;
  for (const v of values) {
    if (isMoneyList(v)) {
      for (const m of v) money.set(m.currency, (money.get(m.currency) ?? 0) + m.amount);
      any = true;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      numbers += v;
      any = true;
    }
  }
  if (!any) return null;
  if (money.size > 0) {
    return [...money]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([currency, amount]): PrintMoneyTotal => ({ currency, amount: clean(amount) }));
  }
  return clean(numbers);
}

/** The sum of numbers for the chart's series "Other"; `null` when none is a number or for `avg`. */
export function addScalars(
  fn: 'count' | 'sum' | 'avg',
  values: readonly (number | null | undefined)[],
): number | null {
  if (fn === 'avg') return null;
  let sum = 0;
  let any = false;
  for (const v of values) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      sum += v;
      any = true;
    }
  }
  return any ? clean(sum) : null;
}

/** An identity for a group key, so that `null` and absent are the same key. */
export const keyId = (key: string | number | boolean | null | undefined): string =>
  JSON.stringify(key ?? null);
