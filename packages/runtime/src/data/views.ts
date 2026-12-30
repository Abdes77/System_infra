// Views in the browser (docs/design/part-09.md 2.35, 4.5): a block that names a view by its id
// reads the ordinary `records.list` or `records.totals` query the view holds, with the block's own
// filter joined by `and`. The server sees nothing but that query, so a view runs with the
// permissions of the person viewing it, through the same store. Pure: nothing here calls the API.
import {
  bindScope,
  joinFilters,
  type RecordsQuery,
  type TotalsQuery,
  type ViewRecordsQuery,
  type ViewTotalsQuery,
} from '@erp/blocks';
import type { ResolvedView } from '@erp/config';
import type { Scope } from '@erp/records/expr';

/** Where the views come from: the resolved configuration, or the runtime that holds its views. */
export interface ViewsSource {
  views?: readonly ResolvedView[] | undefined;
}

/**
 * Why a view query was not expanded: the view is not in the user's configuration
 * (`view_unavailable`), or the joined filter is one the store would refuse as too large or too
 * deep (`too_complex`).
 */
export interface ViewExpandError {
  error: 'view_unavailable' | 'too_complex';
}

/**
 * The `records.list` (`use` `'list'`) or `records.totals` (`use` `'totals'`) query of the view
 * `query.viewId` names, with `query.filter` joined to the view's filter by `and`. The view's
 * filter is bound to `scope` (`page.` and `vars.` variables that have a value); the block's own
 * filter is already bound by the block. Without a scope those variables stay variables and read as
 * null on the server. Never changes its arguments; members it has no value for are absent.
 */
export function expandView(
  config: ViewsSource,
  query: ViewRecordsQuery,
  use: 'list',
  scope?: Scope,
): RecordsQuery | ViewExpandError;
export function expandView(
  config: ViewsSource,
  query: ViewTotalsQuery,
  use: 'totals',
  scope?: Scope,
): TotalsQuery | ViewExpandError;
export function expandView(
  config: ViewsSource,
  query: ViewRecordsQuery | ViewTotalsQuery,
  use: 'list' | 'totals',
  scope?: Scope,
): RecordsQuery | TotalsQuery | ViewExpandError {
  const view = config.views?.find((v) => v.id === query.viewId);
  if (!view) return { error: 'view_unavailable' };
  const own = scope ? bindScope(view.filter, scope) : view.filter;
  const filter = joinFilters(own, query.filter);
  if (filter === 'too_complex') return { error: 'too_complex' };
  if (use === 'list') {
    const limit = (query as ViewRecordsQuery).limit;
    return {
      typeId: view.typeId,
      ...(filter ? { filter } : {}),
      ...(view.sort ? { sort: view.sort.map((s) => ({ ...s })) } : {}),
      ...(limit !== undefined ? { limit } : {}),
    };
  }
  // A second grouping stands only beside a first one (`records.totals` refuses it alone).
  return {
    typeId: view.typeId,
    ...(filter ? { filter } : {}),
    ...(view.groupBy ? { groupBy: { ...view.groupBy } } : {}),
    ...(view.groupBy && view.thenBy ? { thenBy: { ...view.thenBy } } : {}),
    measures: view.measures ? view.measures.map((m) => ({ ...m })) : [{ fn: 'count' }],
  };
}
