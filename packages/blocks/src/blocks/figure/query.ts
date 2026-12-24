// Pure helpers of the figure and chart blocks: the measure and the totals query. No React here.
import type { Scope } from '@erp/records/expr';
import type { DataNeed, RecordMeasure, TotalsQuery } from '../../contract.ts';
import { bindScope } from '../list/query.ts';
import type { FigureSettings, MeasureSettings } from './settings.ts';

export function toMeasure(m: MeasureSettings): RecordMeasure {
  return m.fn === 'count' || m.field === undefined ? { fn: 'count' } : { fn: m.fn, field: m.field };
}

/** The totals query of a figure: no grouping, one measure. */
export function figureQuery(settings: FigureSettings, scope: Scope): TotalsQuery {
  const filter = bindScope(settings.filter, scope);
  return {
    typeId: settings.typeId,
    ...(filter ? { filter } : {}),
    measures: [toMeasure(settings.measure)],
  };
}

/** What the figure reads before the user acts (`BlockDefinition.data`). */
export function figureNeeds(settings: FigureSettings, scope: Scope): DataNeed[] {
  // A converted total depends on the default company, which is not known here: nothing to warm.
  if (settings.convertMoney) return [];
  return [{ source: 'records', kind: 'totals', ...figureQuery(settings, scope) }];
}
