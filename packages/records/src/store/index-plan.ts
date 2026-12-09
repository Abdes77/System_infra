// The plans of `list` over the shared record index (docs/design/part-01.md §2.3 fork 5, §4.7,
// §10). Index entries only ever supply candidate ids: the rows always come from record storage
// with the full filter, the read conditions and the full sort order, so a plan never changes a
// result, only how the page is found.
//
// - `lookup`: the first top-level `and` part of the filter is `eq` or `in` on a ready field and
//   the index holds at most `lookupMax` entries for those values; they are the candidates.
// - `walk`: the first sort key is a ready number, date or date-time field; the candidates are the
//   whole groups of equal values from the cursor up to the value of the N-th entry, N being
//   `walkSizes[0]`, then `walkSizes[1]`, then the scan.
// - `scan`: the plan of `list` without the index. `RECORD_INDEX=off` forces it.
//
// Each attempt (the lookup, the walk at each size) is one SQL statement: `db.read` runs at READ
// COMMITTED, so the boundary, the candidates and the rows must share one snapshot. No candidate id
// leaves the database, and the rows come from the record table only.
//
// The limits and the counters below are test hooks (`packages/records/test/index-plan.test.ts`);
// they are module state, not part of `RecordStoreDeps`.
import type { TenantReadTx } from '@erp/db';
import type {
  Expr,
  ExprNode,
  FieldDef,
  FieldTypeKey,
  Operand,
  RecordTypeDef,
  SchemaView,
  Sort,
} from '../contract.ts';
import { indexTableOf } from './get.ts';
import {
  COLUMN_CAST,
  INDEX_FIELD_TYPES,
  type IndexColumn,
  indexColumnOf,
} from './index-entries.ts';

export type ListPlan = 'lookup' | 'walk' | 'scan';

export interface IndexPlanLimits {
  /** The most index entries a lookup takes as candidates. */
  lookupMax: number;
  /** N of the walk: first the first size, then the second. */
  walkSizes: [number, number];
  /** A walk with more than `spreadFactor` × N candidates falls back to the scan. */
  spreadFactor: number;
}

const DEFAULT_WALK_SIZES: [number, number] = [2_000, 20_000];
export const DEFAULT_INDEX_PLAN_LIMITS: Readonly<IndexPlanLimits> = Object.freeze({
  lookupMax: 20_000,
  walkSizes: DEFAULT_WALK_SIZES,
  spreadFactor: 4,
});

/**
 * How many `list` calls each path answered. Every call counts exactly one of `lookup`, `walk1`
 * (the walk at the first size), `walk2` (the walk at the second size) and `scan`; a call that fell
 * back from a walk to the scan also counts exactly one reason: `walkTooFew` (the walk at the
 * second size matched fewer than `limit + 1` rows), `walkTooSpread` (more than `spreadFactor` × N
 * candidates) or `walkNotFilled` (fewer than N entries were left and they did not fill the page).
 */
export interface IndexPlanCounts {
  lookup: number;
  walk1: number;
  walk2: number;
  scan: number;
  walkTooFew: number;
  walkTooSpread: number;
  walkNotFilled: number;
}
export type IndexPlanPath = 'lookup' | 'walk1' | 'walk2' | 'scan';
export type WalkFallback = 'walkTooFew' | 'walkTooSpread' | 'walkNotFilled';

const copyLimits = (l: Readonly<IndexPlanLimits>): IndexPlanLimits => ({
  lookupMax: l.lookupMax,
  walkSizes: [l.walkSizes[0], l.walkSizes[1]],
  spreadFactor: l.spreadFactor,
});
const zeroCounts = (): IndexPlanCounts => ({
  lookup: 0,
  walk1: 0,
  walk2: 0,
  scan: 0,
  walkTooFew: 0,
  walkTooSpread: 0,
  walkNotFilled: 0,
});

let limits: IndexPlanLimits = copyLimits(DEFAULT_INDEX_PLAN_LIMITS);
let counts: IndexPlanCounts = zeroCounts();

const positiveInt = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0;

/** Test hook: replaces the limits given; the others keep their current value. */
export function setIndexPlanLimits(next: Partial<IndexPlanLimits>): void {
  const merged = copyLimits({ ...limits, ...next });
  const [n1, n2] = merged.walkSizes;
  if (
    !positiveInt(merged.lookupMax) ||
    !positiveInt(n1) ||
    !positiveInt(n2) ||
    n2 < n1 ||
    !positiveInt(merged.spreadFactor)
  ) {
    throw new Error('setIndexPlanLimits: limits are positive integers, walk sizes ascending');
  }
  limits = merged;
}

/** Test hook: back to 20,000, [2,000, 20,000] and 4. */
export function resetIndexPlanLimits(): void {
  limits = copyLimits(DEFAULT_INDEX_PLAN_LIMITS);
}

/** The limits in force. */
export function indexPlanLimits(): IndexPlanLimits {
  return copyLimits(limits);
}

/** Test hook: a copy of the counters since the last reset. */
export function indexPlanCounts(): IndexPlanCounts {
  return { ...counts };
}

/** Test hook: sets every counter to 0. */
export function resetIndexPlanCounts(): void {
  counts = zeroCounts();
}

/** Counts one `list` call: the path that answered it and, for a walk that fell back, the reason. */
export function countIndexPlan(path: IndexPlanPath, fallback?: WalkFallback): void {
  if (fallback !== undefined && path !== 'scan') {
    throw new Error('countIndexPlan: only a scan has a fallback reason');
  }
  counts[path]++;
  if (fallback !== undefined) counts[fallback]++;
}

/** True when `RECORD_INDEX=off` forces the scan; read at each call. */
export function recordIndexOff(): boolean {
  return process.env.RECORD_INDEX === 'off';
}

// ---------- the plan ----------

/** The field types a walk may sort by: the index orders their values as `list` does. */
export const WALK_FIELD_TYPES: readonly FieldTypeKey[] = ['number', 'date', 'dateTime'];

/**
 * What `planList` plans from: the parts of a `list` query after `access.resolve` accepted its
 * filter and its sort. Only the fields they name are considered.
 */
export interface IndexPlanQuery {
  typeId: string;
  /** The parsed filter, or null without one. */
  filter: Expr | null;
  /** The checked sort keys, in order. */
  sort: readonly Pick<Sort, 'field' | 'dir'>[];
  /** True when the query has a cursor whose first sort value is empty: no walk then. */
  cursorEmpty?: boolean;
}

/** The lookup: the entries of `field` that hold one of `values` are the candidates. */
export interface LookupStep {
  field: FieldDef;
  column: IndexColumn;
  values: (string | number)[];
}

/** The walk: whole groups of equal values of `field`, the first sort key, in direction `dir`. */
export interface WalkStep {
  field: FieldDef;
  column: IndexColumn;
  dir: 'asc' | 'desc';
}

/**
 * The plan of one `list` call: `plan` is the first plan tried (`lookup`, else `walk`, else
 * `scan`); `list` tries the walk when the lookup finds too many entries, and the scan last.
 */
export interface IndexPlanChoice {
  plan: ListPlan;
  lookup: LookupStep | null;
  walk: WalkStep | null;
}

const SCAN: IndexPlanChoice = Object.freeze({ plan: 'scan', lookup: null, walk: null });

/** A field of the type flagged `indexed` whose type the index keeps, or null. */
function flaggedField(type: RecordTypeDef, ref: unknown): FieldDef | null {
  if (typeof ref !== 'string') return null;
  const field = type.fields.find((f) => f.id === ref);
  if (field?.indexed !== true || !INDEX_FIELD_TYPES.includes(field.type)) return null;
  return indexColumnOf(field) === null ? null : field;
}

const literalOf = (o: Operand): string | number | null => {
  if (!('value' in o)) return null;
  return typeof o.value === 'string' || typeof o.value === 'number' ? o.value : null;
};

/** An `eq` or `in` part with literal values on a flagged field, or null. */
function lookupOf(type: RecordTypeDef, node: ExprNode): LookupStep | null {
  let ref: unknown;
  let operands: Operand[];
  if (node.op === 'eq') {
    const { left, right } = node;
    if ('field' in left && !('field' in right)) [ref, operands] = [left.field, [right]];
    else if ('field' in right && !('field' in left)) [ref, operands] = [right.field, [left]];
    else return null;
  } else if (node.op === 'in') {
    if (!('field' in node.left) || !Array.isArray(node.right)) return null;
    [ref, operands] = [node.left.field, node.right];
  } else {
    return null;
  }
  const field = flaggedField(type, ref);
  if (!field) return null;
  const values = operands.map(literalOf);
  if (values.some((v) => v === null)) return null;
  return {
    field,
    column: indexColumnOf(field) as IndexColumn,
    values: values as (string | number)[],
  };
}

/** The lookup candidates in filter order: the top-level `and` parts, or the root. */
function lookupsOf(type: RecordTypeDef, filter: Expr | null): LookupStep[] {
  const root = filter?.root;
  if (!root) return [];
  const parts = root.op === 'and' ? root.args : [root];
  return parts.map((p) => lookupOf(type, p)).filter((p): p is LookupStep => p !== null);
}

/** The walk candidate: the first sort key, a flagged number, date or date-time field. */
function walkOf(type: RecordTypeDef, query: IndexPlanQuery): WalkStep | null {
  const first = query.sort[0];
  if (!first || query.cursorEmpty) return null;
  const field = flaggedField(type, first.field);
  if (!field || !WALK_FIELD_TYPES.includes(field.type)) return null;
  return { field, column: indexColumnOf(field) as IndexColumn, dir: first.dir };
}

/**
 * The fields whose state rows `list` reads before it plans: those of the filter's lookup parts
 * and of the first sort key that are flagged and of a type the index keeps. None when
 * `RECORD_INDEX=off` or when nothing qualifies, and then `list` reads no state row.
 */
export function indexFieldsOf(view: SchemaView, query: IndexPlanQuery): string[] {
  if (recordIndexOff()) return [];
  const type = view.types.find((t) => t.id === query.typeId);
  if (!type) return [];
  const ids = lookupsOf(type, query.filter).map((l) => l.field.id);
  const walk = walkOf(type, query);
  if (walk) ids.push(walk.field.id);
  return [...new Set(ids)];
}

/**
 * The plan of a `list` query on a view (design §2.3 fork 5). A field is usable only when it is
 * flagged `indexed` in `view`, its type is in `INDEX_FIELD_TYPES` and its id is in `ready` (its
 * state row is ready). `RECORD_INDEX=off` forces the scan.
 */
export function planList(
  view: SchemaView,
  query: IndexPlanQuery & { ready: ReadonlySet<string> },
): IndexPlanChoice {
  if (recordIndexOff()) return SCAN;
  const type = view.types.find((t) => t.id === query.typeId);
  if (!type) return SCAN;
  const lookup = lookupsOf(type, query.filter).find((l) => query.ready.has(l.field.id)) ?? null;
  const candidate = walkOf(type, query);
  const walk = candidate && query.ready.has(candidate.field.id) ? candidate : null;
  return { plan: lookup ? 'lookup' : walk ? 'walk' : 'scan', lookup, walk };
}

/** The ids among `fieldIds` whose state row is ready: one statement, read once per call. */
export async function readyIndexFields(
  tx: TenantReadTx,
  typeId: string,
  fieldIds: readonly string[],
): Promise<Set<string>> {
  const rows = await tx.query<{ field_id: string }>(
    `select s.field_id::text as field_id from tenant.record_index_fields s
      where s.tenant_id = $1::uuid and s.type_id = $2::uuid and s.field_id = any($3::uuid[])
        and s.ready`,
    [tx.tenantId, typeId, fieldIds],
  );
  return new Set(rows.map((r) => r.field_id));
}

// ---------- the statements of the attempts ----------

/**
 * The row part of an attempt, built by `list`: its page statement (type, `deleted_at`, filter,
 * keyset, read conditions, full order and `limit + 1`) with `extra` conditions over `r`, selecting
 * the row columns and `plan_pos`, the row's place in the order. The parameters `extra` refers to
 * follow those of the page.
 */
export type PageRows = (extra: string[]) => string;

/** One attempt: a single statement that finds the candidates and reads the page's rows. */
export interface AttemptStatement {
  text: string;
  params: unknown[];
}

/** What every attempt shares: the tenant, the type (`$1` of the page) and the page itself. */
export interface AttemptBase {
  tenantId: string;
  /** The parameters of the page statement; `$1` is the type id. */
  params: readonly unknown[];
  rows: PageRows;
}

function adder(params: unknown[]) {
  return (value: unknown, cast: string): string => {
    params.push(value);
    return `$${params.length}::${cast}`;
  };
}

/** The entries of one field: tenant, type, field and `<col> is not null`, as in the partial indexes of 0111. */
function entriesOf(
  base: AttemptBase,
  field: FieldDef,
  column: IndexColumn,
  add: ReturnType<typeof adder>,
): string {
  return (
    `i.tenant_id = ${add(base.tenantId, 'uuid')} and i.type_id = $1::uuid` +
    ` and i.field_id = ${add(field.id, 'uuid')} and i.${column} is not null`
  );
}

/**
 * The lookup as one statement: a probe of at most `lookupMax + 1` entries holding the values;
 * `plan_entries` is its size, and the rows are read only when it is at most `lookupMax`.
 */
export function lookupStatement(
  base: AttemptBase,
  step: LookupStep,
  lookupMax: number,
): AttemptStatement {
  const params = [...base.params];
  const add = adder(params);
  const column = `i.${step.column}`;
  const entries = entriesOf(base, step.field, step.column, add);
  const values = add(JSON.stringify(step.values), 'jsonb');
  const probeSize = add(lookupMax + 1, 'int');
  const index = indexTableOf();
  const text =
    `with plan_probe as materialized (` +
    `select i.record_id from ${index} i where ${entries}` +
    ` and ${column} = any(array(select jsonb_array_elements_text(${values})::${COLUMN_CAST[step.column]}))` +
    ` limit ${probeSize}), ` +
    `plan_state as (select count(*)::int as plan_entries from plan_probe) ` +
    `select plan_state.plan_entries, x.* from plan_state left join (` +
    base.rows([
      'r.id in (select plan_probe.record_id from plan_probe)',
      `(select plan_state.plan_entries from plan_state) < ${probeSize}`,
    ]) +
    `) x on true order by x.plan_pos`;
  return { text, params };
}

/** Where the previous page ended, for a walk: the first sort value (not empty) and the row id. */
export interface WalkCursor {
  value: unknown;
  id: string;
}

/**
 * The walk at size `size` as one statement. `plan_head` holds the first `size` entries from the
 * cursor in sort order (with one sort key after the exact cursor position, with more keys from
 * the start of the cursor's group), `plan_left` their count and `plan_b` the value of the last;
 * the candidates are the entries from the cursor up to and including `plan_b`, at most
 * `spreadFactor × size + 1` of them (`plan_cands`). The rows are read only when the candidates
 * are at most `spreadFactor × size`; each row's own sort value (`sortSql`) must lie between the
 * cursor's value and `plan_b`.
 */
export function walkStatement(
  base: AttemptBase,
  step: WalkStep,
  opts: {
    size: number;
    spreadFactor: number;
    cursor: WalkCursor | null;
    oneKey: boolean;
    sortSql: string;
  },
): AttemptStatement {
  const params = [...base.params];
  const add = adder(params);
  const column = `i.${step.column}`;
  const cast = COLUMN_CAST[step.column];
  const asc = step.dir === 'asc';
  const beyond = asc ? '>' : '<';
  const atOrBeyond = asc ? '>=' : '<=';
  const upTo = asc ? '<=' : '>=';
  let entries = entriesOf(base, step.field, step.column, add);
  const recheck: string[] = [];
  if (opts.cursor) {
    const value = add(opts.cursor.value, cast);
    entries += ` and ${column} ${atOrBeyond} ${value}`;
    if (opts.oneKey) {
      entries += ` and (${column} ${beyond} ${value} or i.record_id > ${add(opts.cursor.id, 'uuid')})`;
    }
    recheck.push(`${opts.sortSql} ${atOrBeyond} ${value}`);
  }
  const size = add(opts.size, 'int');
  const candSize = add(opts.size * opts.spreadFactor + 1, 'int');
  const bound = '(select plan_bound.plan_b from plan_bound)';
  const index = indexTableOf();
  const text =
    `with plan_head as materialized (` +
    `select ${column} as v from ${index} i where ${entries}` +
    ` order by ${column} ${step.dir} limit ${size}), ` +
    `plan_bound as (select count(*)::int as plan_left, ${asc ? 'max' : 'min'}(plan_head.v) as plan_b` +
    ` from plan_head), ` +
    `plan_cand as materialized (` +
    `select i.record_id from ${index} i where ${entries} and ${column} ${upTo} ${bound}` +
    ` limit ${candSize}), ` +
    `plan_state as (select plan_bound.plan_left,` +
    ` (select count(*)::int from plan_cand) as plan_cands from plan_bound) ` +
    `select plan_state.plan_left, plan_state.plan_cands, x.* from plan_state left join (` +
    base.rows([
      'r.id in (select plan_cand.record_id from plan_cand)',
      ...recheck,
      `${opts.sortSql} ${upTo} ${bound}`,
      `(select plan_state.plan_cands from plan_state) < ${candSize}`,
    ]) +
    `) x on true order by x.plan_pos`;
  return { text, params };
}
