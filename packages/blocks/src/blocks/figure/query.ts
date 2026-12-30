// Pure helpers of the figure and chart blocks: the measure and the totals query. No React here.
import type { ResolvedView } from '@erp/config';
import type { Scope } from '@erp/records/expr';
import type { DataNeed, RecordMeasure, TotalsQuery } from '../../contract.ts';
import { bindScope } from '../list/query.ts';
import { figureWithView, type WithView } from '../view.ts';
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

/** One of the functions of `view.ts`. */
export type ApplyView<S, R extends S> = (settings: S, view: ResolvedView) => WithView<R>;

/**
 * The settings a block reads with before it is drawn: its own, or those of the view it names;
 * `undefined` when it then reads nothing (no view, or one that does not fit).
 */
export function viewedSettings<S extends { viewId?: string | undefined }, R extends S>(
  own: S,
  views: readonly ResolvedView[] | undefined,
  apply: ApplyView<S, R>,
): S | R | undefined {
  if (own.viewId === undefined) return own;
  const view = views?.find((v) => v.id === own.viewId);
  const out = view && apply(own, view);
  return out && !('problem' in out) ? out.settings : undefined;
}

/**
 * What the figure reads before the user acts (`BlockDefinition.data`). A figure that names a view
 * reads nothing without it, and one with `convertMoney` nothing: a converted total depends on the
 * default company, which is not known here.
 */
export function figureNeeds(
  own: FigureSettings,
  scope: Scope,
  _recordTypes?: unknown,
  views?: readonly ResolvedView[],
): DataNeed[] {
  const settings = viewedSettings(own, views, figureWithView);
  if (!settings || settings.convertMoney) return [];
  return [{ source: 'records', kind: 'totals', ...figureQuery(settings, scope) }];
}
