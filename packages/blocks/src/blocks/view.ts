// A saved view in a block (docs/design/part-09.md 2.37): each function gives the ordinary settings
// the block then reads and draws with, so its queries, totals, export and prefetch all follow the
// view without knowing it. The view wins; what it leaves open comes from the block's own settings.
// Every other member of the settings is handed on as it is. Pure: no React, no argument changed.
import type { ResolvedRecordType, ResolvedView } from '@erp/config';
import type { RecordSort } from '../contract.ts';
import type { BoardSettings } from './board/settings.ts';
import type { ChartSettings } from './chart/settings.ts';
import type { FigureSettings } from './figure/settings.ts';
import { joinFilters } from './list/query.ts';
import type { ListColumn, ListSettings } from './list/settings.ts';

/**
 * The settings with the view in them, or why the block must ask for nothing: the view is of
 * another record type (`mismatch`), or its filter and the block's are too large together
 * (`too_complex`).
 */
export type WithView<S> = { settings: S } | { problem: 'mismatch' | 'too_complex' };

/** What a board reads with: a view's sort is no setting of the board itself. */
export type BoardQuery = BoardSettings & { sort?: RecordSort[] };

/** How many fields a list shows when neither the view nor the block names a column. */
const DEFAULT_COLUMNS = 6;

/** The two filters joined, with the block's own members; the part every block shares. */
function base<S extends { typeId: string; filter?: ListSettings['filter'] }>(
  s: S,
  v: ResolvedView,
): WithView<S> {
  if (v.typeId !== s.typeId) return { problem: 'mismatch' };
  const filter = joinFilters(v.filter, s.filter);
  if (filter === 'too_complex') return { problem: 'too_complex' };
  return { settings: filter ? { ...s, filter } : { ...s } };
}

/**
 * The column of a field the view names. It closes with the view's first sum or average of the
 * field; the measures of a view with a grouping are those of its groups, not of the whole list.
 */
function columnOf(v: ResolvedView, field: string): ListColumn {
  if (v.groupBy) return { field };
  for (const m of v.measures ?? []) {
    if (m.fn !== 'count' && m.field === field) return { field, total: m.fn };
  }
  return { field };
}

/** The view's filter, sort and columns; without columns anywhere, the first fields of `type`. */
export function listWithView(
  s: ListSettings,
  v: ResolvedView,
  type?: ResolvedRecordType,
): WithView<ListSettings> {
  const out = base(s, v);
  if ('problem' in out) return out;
  const { settings } = out;
  if (v.sort) settings.sort = v.sort.map((x) => ({ ...x }));
  if (v.columns) settings.columns = v.columns.map((field) => columnOf(v, field));
  else if (s.columns.length === 0) {
    settings.columns = (type?.fields ?? []).slice(0, DEFAULT_COLUMNS).map((f) => ({ field: f.id }));
  }
  return out;
}

/** The view's filter and sort; the column field, the card and the sum stay the board's. */
export function boardWithView(s: BoardSettings, v: ResolvedView): WithView<BoardQuery> {
  const out = base<BoardQuery>(s, v);
  if ('settings' in out && v.sort) out.settings.sort = v.sort.map((x) => ({ ...x }));
  return out;
}

/** The view's filter, first grouping and first measure; a second grouping is not drawn. */
export function chartWithView(s: ChartSettings, v: ResolvedView): WithView<ChartSettings> {
  const out = base(s, v);
  if ('settings' in out) {
    if (v.groupBy) out.settings.groupBy = { ...v.groupBy };
    if (v.measures?.[0]) out.settings.measure = { ...v.measures[0] };
  }
  return out;
}

/** The view's filter and first measure. */
export function figureWithView(s: FigureSettings, v: ResolvedView): WithView<FigureSettings> {
  const out = base(s, v);
  if ('settings' in out && v.measures?.[0]) out.settings.measure = { ...v.measures[0] };
  return out;
}
