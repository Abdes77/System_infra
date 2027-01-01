// `report.compare` (design part 10, 4.3): one measure over the range the page's two variables
// give and over the earlier range (the same number of days just before, or a year before), as
// `keyValues`: value, earlier value, change and change in per cent, the direction written as
// text (`reports:compare.up`, `.down`, `.same`), never by colour alone. In a spreadsheet it is a
// row of the shared sheet "Figures". The two totals needs differ only in the range.

import type { Expr } from '@erp/records/expr';
import { pickText } from '../blocks/common.ts';
import type { DocNode, XlsxCell } from '../model.ts';
import {
  definePrint,
  type PrintCtx,
  type PrintMeasureValue,
  type PrintNeedsEnv,
  type PrintTotalsNeed,
  type Scope,
} from '../walk.ts';
import {
  currenciesOf,
  isMoneyList,
  type MeasureColumn,
  measureColumn,
  measureHeading,
  moneyCell,
  type ReportDef,
  reportField,
} from './common.ts';
import { comparisonRange, rangeFilter } from './range.ts';
import type { CompareSettings } from './settings/compare.ts';
import { compareSettingsDef } from './settings/compare.ts';
import { asOfRows, ctxEnv, frame, oldestTime, totalsBase, varText } from './shared.ts';

type CompareDef = ReportDef<CompareSettings>;

/** The two totals needs: the range of the variables and the earlier one. */
export interface CompareNeeds {
  current: PrintTotalsNeed;
  earlier: PrintTotalsNeed;
}

/**
 * The two needs of the settings, both with `report: true`. `null` when the date field is unknown
 * to the person or no date field, or when the two variables are not both real dates with `from`
 * not after `to` (there is then nothing to compare).
 */
export function compareNeeds(
  settings: CompareSettings,
  scope: Scope,
  env: PrintNeedsEnv | undefined,
): CompareNeeds | null {
  const field = reportField(env?.recordTypes ?? [], settings.typeId, settings.dateFieldId);
  if (!field || (field.type !== 'date' && field.type !== 'dateTime')) return null;
  const from = varText(scope, settings.fromVar);
  const to = varText(scope, settings.toVar);
  const earlier = comparisonRange(settings.compareWith, from, to);
  if (!earlier) return null;
  const base = totalsBase(settings, scope, env);
  if (!base) return null;
  const timeZone = env?.timeZone ?? 'UTC';
  const dated = { id: settings.dateFieldId, type: field.type } as const;
  const own = settings.filter as Expr | undefined;
  const withRange = (a: string | null, b: string | null): PrintTotalsNeed => {
    const filter = rangeFilter(dated, a, b, timeZone, own);
    const { filter: _own, ...rest } = base;
    return { ...rest, ...(filter ? { filter } : {}) };
  };
  return { current: withRange(from, to), earlier: withRange(earlier.from, earlier.to) };
}

/** One line of the comparison: a number, or the amounts of one currency. */
export interface Slot {
  currency: string | undefined;
  now: number | null;
  before: number | null;
  change: number | null;
  /** The change in per cent of the earlier value; `null` when that is 0 or a value is missing. */
  percent: number | null;
}

const round = (n: number, digits: number) => Number(n.toFixed(digits));

function slotsOf(m: MeasureColumn, current: unknown, earlier: unknown): Slot[] {
  const make = (currency: string | undefined, now: number | null, before: number | null): Slot => {
    const digits = m.measure.fn === 'avg' ? 2 : 10;
    const raw = now !== null && before !== null ? now - before : null;
    const change = raw === null ? null : round(raw, digits);
    const percent =
      raw !== null && before !== null && before !== 0
        ? round((raw / Math.abs(before)) * 100, 1)
        : null;
    return { currency, now, before, change, percent };
  };
  const num = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;
  if (isMoneyList(current) || isMoneyList(earlier)) {
    // A currency without records sums to 0; it has no average (as a number's `avg` is null then).
    const none = m.measure.fn === 'avg' ? null : 0;
    const amount = (v: unknown, c: string): number | null =>
      isMoneyList(v) ? (v.find((x) => x.currency === c)?.amount ?? none) : null;
    const currencies = currenciesOf([current, earlier]);
    if (currencies.length > 0) {
      return currencies.map((c) => make(c, amount(current, c), amount(earlier, c)));
    }
  }
  return [make(undefined, num(current), num(earlier))];
}

const firstValue = (result: { groups: { values: PrintMeasureValue[] }[] } | null) =>
  result?.groups[0]?.values[0];

export interface CompareModel {
  label: string;
  measure: MeasureColumn;
  slots: Slot[];
  computedAt: string | undefined;
}

export function compareModel(settings: CompareSettings, ctx: PrintCtx): CompareModel {
  const needs = compareNeeds(settings, ctx.scope, ctxEnv(ctx));
  const current = needs ? ctx.totals(needs.current) : null;
  const earlier = needs ? ctx.totals(needs.earlier) : null;
  const measure = measureColumn(ctx.recordTypes, settings.typeId, settings.measure);
  return {
    label: settings.label ? pickText(settings.label, ctx.lang) : measureHeading(ctx, measure),
    measure,
    slots: measure.hidden ? [] : slotsOf(measure, firstValue(current), firstValue(earlier)),
    computedAt: oldestTime(current, earlier),
  };
}

/** A number as printed: compact (`1.2K`) when the settings ask, else as every number. */
function numberText(ctx: PrintCtx, settings: CompareSettings, m: MeasureColumn, n: number) {
  const value = m.measure.fn === 'avg' ? round(n, 2) : n;
  if (settings.format === 'compact') {
    for (const lang of [ctx.lang, 'en']) {
      try {
        return new Intl.NumberFormat(lang, { notation: 'compact' }).format(value);
      } catch {
        // an unknown language tag: English
      }
    }
  }
  return ctx.format({ type: 'number' }, value);
}

export function printCompare(settings: CompareSettings, ctx: PrintCtx): DocNode {
  const model = compareModel(settings, ctx);
  const m = model.measure;
  const empty = ctx.format({ type: 'number' }, null);
  const amount = (slot: Slot, n: number | null): string => {
    if (n === null) return empty;
    return slot.currency === undefined
      ? numberText(ctx, settings, m, n)
      : ctx.format({ type: 'money' }, { currency: slot.currency, amount: Math.round(n) });
  };
  const sign = (n: number): string =>
    ctx.t(n > 0 ? 'reports:compare.up' : n < 0 ? 'reports:compare.down' : 'reports:compare.same');
  const change = (slot: Slot): string => {
    if (slot.change === null) return empty;
    return slot.change === 0
      ? sign(0)
      : `${sign(slot.change)} ${amount(slot, Math.abs(slot.change))}`;
  };
  const percent = (slot: Slot): string => {
    if (slot.change === null || slot.percent === null) return empty;
    if (slot.change === 0) return sign(0);
    const value = ctx.t('reports:compare.percent', {
      value: ctx.format({ type: 'number' }, Math.abs(slot.percent)),
    });
    return `${sign(slot.change)} ${value}`;
  };
  const lines = (f: (slot: Slot) => string): string =>
    model.slots.length === 0 ? '' : model.slots.map(f).join('\n');
  const rows = [
    { label: model.label, value: lines((s) => amount(s, s.now)), strong: true },
    { label: ctx.t('reports:compare.earlier'), value: lines((s) => amount(s, s.before)) },
    { label: ctx.t('reports:compare.change'), value: lines(change) },
    { label: ctx.t('reports:compare.changePercent'), value: lines(percent) },
  ];
  return frame(ctx, '', [{ kind: 'keyValues', rows }], model.computedAt);
}

/**
 * The rows of "Figures": label, value, earlier value, change and change in per cent, and after
 * them the "as of" row when a total has a time.
 */
function compareRows(settings: CompareSettings, ctx: PrintCtx): XlsxCell[][] {
  const model = compareModel(settings, ctx);
  const cell = (slot: Slot, n: number | null): XlsxCell =>
    n === null
      ? null
      : slot.currency === undefined
        ? n
        : moneyCell({ currency: slot.currency, amount: n });
  const rows: XlsxCell[][] =
    model.slots.length === 0
      ? [[model.label, null, null, null, null]]
      : model.slots.map((s) => [
          s.currency !== undefined && model.slots.length > 1
            ? `${model.label} (${s.currency})`
            : model.label,
          cell(s, s.now),
          cell(s, s.before),
          cell(s, s.change),
          s.percent,
        ]);
  return [...rows, ...asOfRows(ctx, model.computedAt, 5)];
}

export const reportCompare = definePrint<CompareSettings, CompareDef>({
  ...compareSettingsDef,
  feature: 'reports.pages',
  needs: (settings, scope, env) => {
    const needs = compareNeeds(settings, scope, env);
    return needs ? [needs.current, needs.earlier] : [];
  },
  print: (settings, ctx) => printCompare(settings, ctx),
  sheet: (settings, ctx) => ({ kind: 'figures', rows: compareRows(settings, ctx) }),
});
