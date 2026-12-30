// Pure helpers of the chart block: the totals query and the rows of the chart and its table.
import type { ResolvedView } from '@erp/config';
import type { Scope } from '@erp/records/expr';
import type { DataNeed, TotalsQuery } from '../../contract.ts';
import { minorDigits } from '../../fields/format.ts';
import type { TotalsGroupState } from '../../hooks.ts';
import { toMeasure, viewedSettings } from '../figure/query.ts';
import { bindScope } from '../list/query.ts';
import { chartWithView } from '../view.ts';
import type { ChartSettings } from './settings.ts';

/** Settings a chart can be drawn from: its own or its view's grouping is there. */
export type GroupedSettings = ChartSettings & { groupBy: NonNullable<ChartSettings['groupBy']> };

export const isGrouped = (settings: ChartSettings): settings is GroupedSettings =>
  settings.groupBy !== undefined;

export function chartQuery(settings: GroupedSettings, scope: Scope): TotalsQuery {
  const filter = bindScope(settings.filter, scope);
  return {
    typeId: settings.typeId,
    ...(filter ? { filter } : {}),
    groupBy: {
      field: settings.groupBy.field,
      ...(settings.groupBy.period ? { period: settings.groupBy.period } : {}),
    },
    measures: [toMeasure(settings.measure)],
  };
}

/** A chart that names a view reads nothing without it, and one without a grouping nothing. */
export function chartNeeds(
  own: ChartSettings,
  scope: Scope,
  _recordTypes?: unknown,
  views?: readonly ResolvedView[],
): DataNeed[] {
  const settings = viewedSettings(own, views, chartWithView);
  if (!settings || !isGrouped(settings)) return [];
  // As the figure's: a converted total is not read before the money context has answered.
  if (settings.convertMoney) return [];
  return [{ source: 'records', kind: 'totals', ...chartQuery(settings, scope) }];
}

/** One drawn series: a number measure has one; a money measure has one per currency. */
export interface Series {
  /** The key of the series in each row. */
  key: string;
  /** The currency of a money series. */
  currency?: string;
}
export interface ChartRow {
  name: string;
  [series: string]: number | string;
}
export interface ChartData {
  series: Series[];
  rows: ChartRow[];
}

/** Turns the totals groups into rows with one number per series (money: per currency). */
export function chartData(
  groups: readonly TotalsGroupState[],
  name: (key: TotalsGroupState['key']) => string,
  /** The series of money groups that hold no amount at all (a converted total without any). */
  fallback?: string,
): ChartData {
  const currencies = new Set<string>();
  for (const g of groups) {
    const v = g.values[0];
    if (Array.isArray(v)) for (const m of v) currencies.add(m.currency);
  }
  const money = groups.some((g) => Array.isArray(g.values[0]));
  if (money && currencies.size === 0 && fallback) currencies.add(fallback);
  const series: Series[] = money
    ? [...currencies].sort().map((currency) => ({ key: `c:${currency}`, currency }))
    : [{ key: 'value' }];
  const rows = groups.map((g) => {
    const row: ChartRow = { name: name(g.key) };
    const v = g.values[0];
    if (Array.isArray(v)) {
      for (const m of v) row[`c:${m.currency}`] = m.amount;
    } else if (typeof v === 'number') row.value = v;
    return row;
  });
  return { series, rows };
}

/**
 * The rows as they are drawn: the axis and the tooltip have no currency format, so money is in
 * whole units there. For the drawing only: a table formats the minor units itself.
 */
export function drawnRows({ series, rows }: ChartData): ChartRow[] {
  return rows.map((row) => {
    const out = { ...row };
    for (const { key, currency } of series) {
      const amount = row[key];
      if (currency && typeof amount === 'number') out[key] = amount / 10 ** minorDigits(currency);
    }
    return out;
  });
}
