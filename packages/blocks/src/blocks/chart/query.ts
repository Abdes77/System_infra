// Pure helpers of the chart block: the totals query. What is drawn from its answer is `rows.ts`: this
// file is part of the first load.
import type { ResolvedView } from '@erp/config';
import type { Scope } from '@erp/records/expr';
import type { DataNeed, TotalsQuery } from '../../contract.ts';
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
