// Pure helpers of the list block: what it asks the record store for, computed from its settings,
// the page scope and what the user chose (sort, filter). No React here.
import type { ResolvedField, ResolvedRecordType, ResolvedView } from '@erp/config';
import {
  type Expr,
  ExprError,
  type ExprNode,
  type Operand,
  parseExpr,
  type Scope,
  type ScopeValue,
} from '@erp/records/expr';
import { FIELD_TYPES, SYSTEM_FIELDS } from '@erp/records/model';
import type { DataNeed, RecordMeasure, RecordSort, TotalsQuery } from '../../contract.ts';
import { type ComputedModes, queryable } from '../../fields/computed.ts';
import type { WidgetField } from '../../fields/index.ts';
import { listWithView } from '../view.ts';
import type { ListColumn, ListSettings } from './settings.ts';

type SystemName = keyof typeof SYSTEM_FIELDS;
const isSystem = (ref: string): ref is SystemName => Object.hasOwn(SYSTEM_FIELDS, ref);

/** A field the list can show: a custom field of the type, or a system field. */
export interface ListField {
  ref: string;
  field: WidgetField;
  /** Undefined for a system field: its label comes from the catalog. */
  name?: Readonly<Record<string, string>>;
  system: boolean;
  /** A field only the draft has (a preview): shown empty, never sorted or filtered by. */
  unpublished?: true;
}

/** The field a column names, or `undefined` when the type has no such field (or hides it). */
export function fieldOf(type: ResolvedRecordType, ref: string): ListField | undefined {
  if (isSystem(ref)) {
    return { ref, system: true, field: { id: ref, key: ref, type: SYSTEM_FIELDS[ref].type } };
  }
  const f: ResolvedField | undefined = type.fields.find((x) => x.id === ref);
  if (!f) return undefined;
  return {
    ref,
    system: false,
    name: f.name,
    field: f,
    ...(f.unpublished ? { unpublished: true } : {}),
  };
}

/**
 * The fields the user may filter on: every field of the type the user sees, without those only
 * the draft has (a preview) and, given the computed modes, without those the record store cannot
 * filter by (`queryable`).
 */
export function filterableFields(type: ResolvedRecordType, modes?: ComputedModes): ListField[] {
  return type.fields
    .filter((f) => !f.unpublished && (modes === undefined || queryable(f, modes)))
    .map((f) => ({ ref: f.id, system: false, name: f.name, field: f }));
}

/**
 * The sort a list asks the record store for: the entries whose field the type has, in their
 * order. A stored sort may name a field that is gone, one hidden from the user, one only the
 * draft has (a preview), or no field at all; the record store refuses a sort on a field it does
 * not know. The list block reads with
 * this sort and the prefetch of a page (`@erp/runtime`) warms the same query, so both use it.
 * Given the computed modes, a field known to be computed on read is left out too.
 */
export function knownSort(
  type: ResolvedRecordType,
  sort: readonly RecordSort[],
  modes?: ComputedModes,
): RecordSort[] {
  return sort.filter((s) => {
    const field = fieldOf(type, s.field);
    return field !== undefined && !field.unpublished && modes?.[s.field] !== 'read';
  });
}

export function isSortable(field: ListField, modes?: ComputedModes): boolean {
  if (field.unpublished) return false;
  if (modes !== undefined && !queryable(field.field, modes)) return false;
  // A field type this code does not know is not sorted by.
  return field.ref === 'id' || (FIELD_TYPES[field.field.type]?.sortable ?? false);
}

/**
 * The expression with every `page.<name>` and `vars.<name>` variable that has a value in the
 * scope replaced by that value: the record store only knows the user and the time, so the page
 * state is bound in the browser. A variable without a value stays a variable and reads as null
 * on the server too.
 */
export function bindScope(expr: Expr | undefined, scope: Scope): Expr | undefined {
  if (!expr) return undefined;
  const scopeValue = (name: string): ScopeValue | undefined => {
    if (name.startsWith('page.')) return scope.page?.[name.slice(5)];
    if (name.startsWith('vars.')) return scope.vars?.[name.slice(5)];
    return undefined;
  };
  const operand = (o: Operand): Operand => {
    if ('var' in o) {
      const v = scopeValue(o.var);
      if (v !== undefined && v !== null) return { value: v };
    }
    return o;
  };
  const node = (n: ExprNode): ExprNode => {
    switch (n.op) {
      case 'and':
      case 'or':
        return { op: n.op, args: n.args.map(node) };
      case 'not':
        return { op: 'not', arg: node(n.arg) };
      case 'empty':
        return { op: 'empty', arg: operand(n.arg) };
      case 'in':
      case 'hasAny':
      case 'hasAll':
        return { op: n.op, left: operand(n.left), right: n.right.map(operand) };
      default:
        return { op: n.op, left: operand(n.left), right: operand(n.right) };
    }
  };
  return { v: expr.v, root: node(expr.root) };
}

/** Both conditions: the block's own filter and the user's. `and` lists are joined flat. */
export function andExpr(a: Expr | undefined, b: Expr | undefined): Expr | undefined {
  if (!a) return b;
  if (!b) return a;
  const args = (e: Expr): ExprNode[] => (e.root.op === 'and' ? e.root.args : [e.root]);
  return { v: 1, root: { op: 'and', args: [...args(a), ...args(b)] } };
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
 * Two filters joined by `and` (a view's and the block's, the list's and the reader's), or
 * `too_complex`. `andExpr` joins `and` lists flat; when the flat list is one the store refuses
 * although it would take the two filters (an `and` holds at most 100 arguments, records.md §4.1),
 * the two are joined as the two arguments of one `and` instead, so two filters the store takes
 * never become one it refuses. Only the size is judged here: a filter the store refuses for any
 * other reason is sent, and the store's refusal is the block's error, as for a block's own filter.
 */
export function joinFilters(
  a: Expr | undefined,
  b: Expr | undefined,
): Expr | undefined | 'too_complex' {
  const flat = andExpr(a, b);
  if (!flat) return flat;
  const flatRefusal = refusal(flat);
  if (flatRefusal === null) return flat;
  if (flatRefusal === 'too_complex') return 'too_complex';
  if (!a || !b) return flat;
  const nested: Expr = { v: 1, root: { op: 'and', args: [a.root, b.root] } };
  const nestedRefusal = refusal(nested);
  if (nestedRefusal === null) return nested;
  return nestedRefusal === 'too_complex' ? 'too_complex' : flat;
}

/** The measure of a column's total, or `undefined` when the column has none it can compute. */
export function measureOf(
  column: ListColumn,
  field?: ListField,
  modes?: ComputedModes,
): RecordMeasure | undefined {
  if (!column.total) return undefined;
  if (field && modes !== undefined && !queryable(field.field, modes)) return undefined;
  if (column.total === 'count') return { fn: 'count' };
  if (field && !FIELD_TYPES[field.field.type]?.totalable) return undefined;
  return { fn: column.total, field: column.field };
}

/** The totals query of the columns with a total; `undefined` when no column has one. */
export function totalsQuery(
  typeId: string,
  filter: Expr | undefined,
  columns: readonly { column: ListColumn; field?: ListField }[],
  modes?: ComputedModes,
): { query: TotalsQuery; index: Map<string, number> } | undefined {
  const measures: RecordMeasure[] = [];
  const index = new Map<string, number>();
  for (const { column, field } of columns) {
    const m = measureOf(column, field, modes);
    if (!m) continue;
    index.set(column.field, measures.length);
    measures.push(m);
  }
  if (measures.length === 0) return undefined;
  return { query: { typeId, ...(filter ? { filter } : {}), measures }, index };
}

/**
 * What the list reads before the user changes anything (`BlockDefinition.data`). A list that names
 * a view reads nothing without it: when it is not among `views`, is of another record type, or its
 * filter is too large with the list's own.
 */
export function listNeeds(
  own: ListSettings,
  scope: Scope,
  recordTypes?: readonly ResolvedRecordType[],
  views?: readonly ResolvedView[],
): DataNeed[] {
  let settings = own;
  if (own.viewId !== undefined) {
    const view = views?.find((v) => v.id === own.viewId);
    const type = recordTypes?.find((t) => t.id === own.typeId);
    const out = view && listWithView(own, view, type);
    if (!out || 'problem' in out) return [];
    settings = out.settings;
  }
  const filter = bindScope(settings.filter, scope);
  const needs: DataNeed[] = [
    {
      source: 'records',
      kind: 'list',
      typeId: settings.typeId,
      ...(filter ? { filter } : {}),
      sort: settings.sort,
      limit: settings.pageSize,
    },
  ];
  const totals = totalsQuery(
    settings.typeId,
    filter,
    settings.columns.map((column) => ({ column })),
  );
  // A converted total is not read before the money context has answered.
  if (totals && !settings.convertMoney)
    needs.push({ source: 'records', kind: 'totals', ...totals.query });
  return needs;
}

/** The sort after a click on a column header: ascending first, then the other direction. */
export function nextSort(current: readonly RecordSort[], field: string): RecordSort {
  const first = current[0];
  if (first?.field === field) return { field, dir: first.dir === 'asc' ? 'desc' : 'asc' };
  return { field, dir: 'asc' };
}
