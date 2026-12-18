// Views in the browser (docs/design/part-09.md 2.35, 4.5): a block that names a view by its id
// reads the ordinary `records.list` or `records.totals` query the view holds, with the block's own
// filter joined by `and`. The server sees nothing but that query, so a view runs with the
// permissions of the person viewing it, through the same store. Pure: nothing here calls the API.
import {
  andExpr,
  bindScope,
  type RecordsQuery,
  type TotalsQuery,
  type ViewRecordsQuery,
  type ViewTotalsQuery,
} from '@erp/blocks';
import type { ResolvedView } from '@erp/config';
import { type Expr, ExprError, parseExpr, type Scope } from '@erp/records/expr';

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

/** Why the store would refuse `expr` (`parseExpr`, records.md §4.1, §4.8), or null when it takes it. */
function refusal(expr: Expr): ExprError['reason'] | 'invalid' | null {
  try {
    parseExpr(expr);
    return null;
  } catch (error) {
    return error instanceof ExprError ? error.reason : 'invalid';
  }
}

/**
 * The view's filter and the block's joined by `and`, or `too_complex`. `andExpr` joins `and`
 * lists flat; when the flat list is one the store refuses although it would take the two filters
 * (an `and` holds at most 100 arguments, records.md §4.1), the two are joined as the two arguments
 * of one `and` instead, so two filters the store takes never become one it refuses. Only the size
 * is judged here: a filter the store refuses for any other reason is sent, and the store's
 * refusal is the block's error, as for a block's own filter.
 */
function joined(own: Expr | undefined, block: Expr | undefined): Expr | undefined | 'too_complex' {
  const flat = andExpr(own, block);
  if (!flat) return flat;
  const flatRefusal = refusal(flat);
  if (flatRefusal === null) return flat;
  if (flatRefusal === 'too_complex') return 'too_complex';
  if (!own || !block) return flat;
  const nested: Expr = { v: 1, root: { op: 'and', args: [own.root, block.root] } };
  const nestedRefusal = refusal(nested);
  if (nestedRefusal === null) return nested;
  return nestedRefusal === 'too_complex' ? 'too_complex' : flat;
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
  const filter = joined(own, query.filter);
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
  // `records.totals` groups by one field: a view's `thenBy` is not sent.
  return {
    typeId: view.typeId,
    ...(filter ? { filter } : {}),
    ...(view.groupBy ? { groupBy: { ...view.groupBy } } : {}),
    measures: view.measures ? view.measures.map((m) => ({ ...m })) : [{ fn: 'count' }],
  };
}
