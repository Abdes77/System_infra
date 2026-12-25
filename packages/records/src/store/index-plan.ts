// The plans of `list` over the shared record index (docs/design/part-01.md §2.3 fork 5, §4.7,
// §10). Index entries only ever supply candidate ids: the rows always come from record storage
// with the full filter, the read conditions and the full sort order, so a plan never changes a
// result, only how the page is found.
//
// - `lookup`: the first top-level `and` part of the filter that is `eq` or `in` on a ready field,
//   else the first range (`lt`, `lte`, `gt`, `gte` against literals; every such part on one field
//   is one range) on a ready number, date or date-time field, when the index holds at most
//   `lookupMax` entries for those values or that range; they are the candidates. A text field's
//   entries hold its first 200 characters, so its lookup takes the entries equal to the first 200
//   characters of each value (design part-02 2.18).
// - `walk`: the first sort key is a ready number, date or date-time field; the candidates are the
//   whole groups of equal values from the cursor up to the value of the N-th entry, N being
//   `walkSizes[0]`, then `walkSizes[1]`, then the scan.
// - `scan`: the plan of `list` without the index. `RECORD_INDEX=off` forces it.
//
// A scoped read (step TPERFS02b; design part 12, 2.6) also takes candidates from its read
// condition: `scopeStepOf` gives the ids of an `in` or `eq` on a flagged `orgUnit` field that the
// whole read rule implies, `list` reads that field's state row in its transaction, and when it is
// ready, `scopedAttempt` (list.ts) probes the entries of the filter's lookup and of the scope with
// `probeStatement`, takes the lookup over the fewer when they are at most `lookupMax`, else walks
// with `streamWalkStatement`, else scans. A read without such a scope sends the statements of
// before. The rows still come from record storage with the whole filter and read condition.
//
// Each attempt (the lookup, the walk at each size) is one SQL statement: `db.read` runs at READ
// COMMITTED, so the boundary, the candidates and the rows must share one snapshot. No candidate id
// leaves the database, and the rows come from the record table only.
//
// The limits and the counters below are test hooks (`packages/records/test/index-plan.test.ts`);
// they are module state, not part of `RecordStoreDeps`.
import type { TenantReadTx } from '@erp/db';
import type {
  AccessRule,
  Expr,
  ExprNode,
  FieldDef,
  FieldTypeKey,
  Operand,
  RecordTypeDef,
  SchemaView,
  Sort,
} from '../contract.ts';
import { ExprError, FIELD_TYPES } from '../contract.ts';
import { fits } from '../expr/check.ts';
import { parseExpr } from '../expr/schema.ts';
import { indexTableOf } from './get.ts';
import {
  COLUMN_CAST,
  INDEX_FIELD_TYPES,
  type IndexColumn,
  indexColumnOf,
  isTextIndexField,
  TEXT_ENTRY_LENGTH,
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
 * The walk of a scoped read (`streamWalkStatement`) runs at the second size only and counts `walk2`.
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

/** A bound of a range: the entries `<column> <op> <value>`. */
export interface RangeBound {
  op: 'lt' | 'lte' | 'gt' | 'gte';
  value: string | number;
}

/**
 * The lookup: the entries of `field` that hold one of `values` (an `eq` or `in` part), or the
 * entries within every bound of `range` (the range parts on the field), are the candidates.
 * Exactly one of `values` and `range` is set.
 */
export interface LookupStep {
  field: FieldDef;
  column: IndexColumn;
  values: (string | number)[] | null;
  range: RangeBound[] | null;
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

/** Which fields a plan may name: those flagged `indexed`, or (for `suggestIndex`) any. */
type FieldPick = 'flagged' | 'any';

/**
 * A custom field of the type whose type the index keeps, flagged `indexed` unless `pick` is
 * `any`, or null. A system field (`createdAt`, `id`, ...) is never one: it is no field of the type.
 */
function indexField(type: RecordTypeDef, ref: unknown, pick: FieldPick): FieldDef | null {
  if (typeof ref !== 'string') return null;
  const field = type.fields.find((f) => f.id === ref);
  if (!field || !INDEX_FIELD_TYPES.includes(field.type)) return null;
  if (pick === 'flagged' && field.indexed !== true) return null;
  return indexColumnOf(field) === null ? null : field;
}

const literalOf = (o: Operand): string | number | null => {
  if (!('value' in o)) return null;
  return typeof o.value === 'string' || typeof o.value === 'number' ? o.value : null;
};

/** The field types a range may use: the index orders their values as filters compare them. */
export const RANGE_FIELD_TYPES: readonly FieldTypeKey[] = ['number', 'date', 'dateTime'];

const RANGE_OPS = ['lt', 'lte', 'gt', 'gte'] as const;
type RangeOp = (typeof RANGE_OPS)[number];
/** `value op field` read as `field flip(op) value`. */
const FLIP: Record<RangeOp, RangeOp> = { lt: 'gt', lte: 'gte', gt: 'lt', gte: 'lte' };
const isRangeOp = (op: string): op is RangeOp => (RANGE_OPS as readonly string[]).includes(op);

/**
 * A comparison `lt`, `lte`, `gt` or `gte` of a number, date or date-time field with a literal
 * that fits it, read with the field on the left; or null. A literal that does not fit the field
 * cannot reach the plan (the filter is refused before), and a null literal makes the part false:
 * neither is a range.
 */
function rangePartOf(
  type: RecordTypeDef,
  node: ExprNode,
  pick: FieldPick,
): { field: FieldDef; bound: RangeBound } | null {
  if (!isRangeOp(node.op)) return null;
  const { left, right } = node as { op: RangeOp; left: Operand; right: Operand };
  let ref: unknown;
  let operand: Operand;
  let op: RangeOp = node.op;
  if ('field' in left && !('field' in right)) [ref, operand] = [left.field, right];
  else if ('field' in right && !('field' in left)) {
    [ref, operand, op] = [right.field, left, FLIP[node.op]];
  } else return null;
  const field = indexField(type, ref, pick);
  if (!field || !RANGE_FIELD_TYPES.includes(field.type)) return null;
  const value = literalOf(operand);
  if (value === null || !fits(FIELD_TYPES[field.type].class, value)) return null;
  return { field, bound: { op, value } };
}

/** An `eq` or `in` part with literal values on an index field, or null. */
function lookupOf(type: RecordTypeDef, node: ExprNode, pick: FieldPick): LookupStep | null {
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
  const field = indexField(type, ref, pick);
  if (!field) return null;
  const values = operands.map(literalOf);
  if (values.some((v) => v === null)) return null;
  return {
    field,
    column: indexColumnOf(field) as IndexColumn,
    values: values as (string | number)[],
    range: null,
  };
}

/**
 * The lookup candidates in filter order, from the top-level `and` parts (or the root): each `eq`
 * or `in` part is one; the range parts on one field are one, at the place of the first of them.
 */
function lookupsOf(type: RecordTypeDef, filter: Expr | null, pick: FieldPick): LookupStep[] {
  const root = filter?.root;
  if (!root) return [];
  const parts = root.op === 'and' ? root.args : [root];
  const out: LookupStep[] = [];
  const ranges = new Map<string, LookupStep>();
  for (const part of parts) {
    const lookup = lookupOf(type, part, pick);
    if (lookup) {
      out.push(lookup);
      continue;
    }
    const range = rangePartOf(type, part, pick);
    if (!range) continue;
    const known = ranges.get(range.field.id);
    if (known) {
      known.range?.push(range.bound);
      continue;
    }
    const step: LookupStep = {
      field: range.field,
      column: indexColumnOf(range.field) as IndexColumn,
      values: null,
      range: [range.bound],
    };
    ranges.set(range.field.id, step);
    out.push(step);
  }
  return out;
}

/** The walk candidate: the first sort key, an index field of type number, date or date-time. */
function walkOf(type: RecordTypeDef, query: IndexPlanQuery, pick: FieldPick): WalkStep | null {
  const first = query.sort[0];
  if (!first || query.cursorEmpty) return null;
  const field = indexField(type, first.field, pick);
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
  const ids = lookupsOf(type, query.filter, 'flagged').map((l) => l.field.id);
  const walk = walkOf(type, query, 'flagged');
  if (walk) ids.push(walk.field.id);
  return [...new Set(ids)];
}

/**
 * The fields of a `list` query whose ready index would let the plan of `planList` find its page
 * through the index (`lookup` or `walk`) instead of the scan (design part-02 2.18): the custom
 * fields of a type the index keeps that a top-level `eq`, `in` or range part of the filter
 * compares with literals, and the first sort key when it is a number, date or date-time field, in
 * that order and each once. Whether a field is flagged or ready does not matter here. Never a
 * system field, a long-text field or a field that is not in `view`; the query is the one
 * `access.resolve` accepted, so every field it names is one the caller can see. Pure: it reads no
 * database and ignores `RECORD_INDEX`.
 */
export function suggestIndex(view: SchemaView, query: IndexPlanQuery): string[] {
  const type = view.types.find((t) => t.id === query.typeId);
  if (!type) return [];
  const ids = lookupsOf(type, query.filter, 'any').map((l) => l.field.id);
  const walk = walkOf(type, query, 'any');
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
  // An `eq` or `in` part comes before a range: a query that was a lookup before ranges existed
  // (T02BS12) stays one, and a wide range on an earlier part cannot push it to the scan.
  const usable = lookupsOf(type, query.filter, 'flagged').filter((l) =>
    query.ready.has(l.field.id),
  );
  const lookup = usable.find((l) => l.values !== null) ?? usable[0] ?? null;
  const candidate = walkOf(type, query, 'flagged');
  const walk = candidate && query.ready.has(candidate.field.id) ? candidate : null;
  return { plan: lookup ? 'lookup' : walk ? 'walk' : 'scan', lookup, walk };
}

// ---------- candidates from the read condition (step TPERFS02b) ----------

/**
 * The candidates a read condition gives (design part 12, 2.6, 2.7): the entries of an `orgUnit`
 * field holding one of `ids` (at least one). They reach SQL as one `uuid[]` parameter only.
 */
export interface ScopeStep {
  field: FieldDef;
  column: 'v_id';
  ids: string[];
}

const UUID_TEXT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A field of `type` that is `orgUnit`, flagged `indexed`, kept in `v_id`; or null. */
function scopeField(type: RecordTypeDef, operand: Operand): FieldDef | null {
  if (!('field' in operand) || typeof operand.field !== 'string') return null;
  const field = type.fields.find((f) => f.id === operand.field);
  if (field?.type !== 'orgUnit' || field.indexed !== true) return null;
  return indexColumnOf(field) === 'v_id' ? field : null;
}

/**
 * The id a constant operand holds: a UUID text; `undefined` for anything else (a field, a
 * variable, another value), which makes the part give no candidates.
 */
function constantIds(operand: Operand): string[] | undefined {
  if (!('value' in operand)) return undefined;
  return typeof operand.value === 'string' && UUID_TEXT.test(operand.value)
    ? [operand.value]
    : undefined;
}

/** `in` of an `orgUnit` field against constants only: the field and the ids, or null. */
function scopeIn(type: RecordTypeDef, node: ExprNode): { field: FieldDef; ids: string[] } | null {
  if (node.op !== 'in' || !Array.isArray(node.right)) return null;
  const field = scopeField(type, node.left);
  if (!field) return null;
  const ids: string[] = [];
  for (const entry of node.right) {
    const got = constantIds(entry);
    if (got === undefined) return null;
    ids.push(...got);
  }
  return { field, ids };
}

/**
 * One part of a read condition as candidates (rule 2 of TPERFS02b): `in` or `eq` of one `orgUnit`
 * field against constants only, or an `or` of at least one argument whose every argument is such
 * an `in` on the same field (the chunks of more than 200 ids, design part 12, 2.7). Null for
 * anything else: `not`, a field or a variable on the other side, another field type, an `or`
 * with any other argument.
 */
function scopePartOf(
  type: RecordTypeDef,
  node: ExprNode,
): { field: FieldDef; ids: string[] } | null {
  if (node.op === 'in') return scopeIn(type, node);
  if (node.op === 'eq') {
    const { left, right } = node;
    const [fieldSide, other] = 'field' in left ? [left, right] : [right, left];
    if ('field' in other) return null;
    const field = scopeField(type, fieldSide);
    const ids = constantIds(other);
    return field && ids !== undefined ? { field, ids } : null;
  }
  if (node.op === 'or' && node.args.length > 0) {
    let field: FieldDef | null = null;
    const ids: string[] = [];
    for (const arg of node.args) {
      const part = scopeIn(type, arg);
      if (!part || (field !== null && part.field.id !== field.id)) return null;
      field = part.field;
      ids.push(...part.ids);
    }
    return field ? { field, ids } : null;
  }
  return null;
}

/**
 * The candidates the read rule of a type gives, or null (rule 2 of TPERFS02b). Only a rule the
 * whole of which implies the part: `allow` true, no `via` branch (a branch admits records the
 * part does not), a `when`, and the part is its root or a top-level `and` part of it (the first
 * such part that qualifies). The field is an `orgUnit` field of the type, hidden ones included,
 * flagged `indexed`; whether its state row is ready is read by `list` in the transaction that
 * runs the statement. Null with `RECORD_INDEX=off`. Pure otherwise: it reads no database, and
 * nothing it returns reaches a notice, a refusal or `suggestIndex`.
 */
export function scopeStepOf(type: RecordTypeDef, rule: AccessRule | undefined): ScopeStep | null {
  if (recordIndexOff()) return null;
  if (rule?.allow !== true || rule.when === undefined) return null;
  if ((rule as { via?: unknown }).via !== undefined) return null;
  let when: Expr;
  try {
    when = parseExpr(rule.when);
  } catch (e) {
    if (e instanceof ExprError) return null;
    throw e;
  }
  const parts = when.root.op === 'and' ? when.root.args : [when.root];
  for (const part of parts) {
    const found = scopePartOf(type, part);
    if (found) return { field: found.field, column: 'v_id', ids: found.ids };
  }
  return null;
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
 * keyset, read conditions, full order and `limit + 1`) over the records whose ids `candidates` (a
 * select of one id column, each id once) gives, with `extra` conditions over `r`, selecting the
 * row columns and `plan_pos`, the row's place in the order. The parameters `candidates` and
 * `extra` refer to follow those of the page.
 */
export type PageRows = (candidates: string, extra: string[]) => string;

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
  /**
   * The test of one candidate, for the walk of a scoped read (`streamWalkStatement`): a boolean
   * SQL expression, true when the record of the page statement's table whose conditions (type,
   * `deleted_at`, filter, keyset and read conditions) and `extra` hold exists; `extra` may refer
   * to the index entry `i`. Its parameters are those of the page.
   */
  matches?: (extra: string[]) => string;
}

function adder(params: unknown[]) {
  return (value: unknown, cast: string): string => {
    params.push(value);
    return `$${params.length}::${cast}`;
  };
}

/** The entries of one field: tenant, type, field and `<col> is not null`, as in the partial indexes of 0111. */
function entriesOf(
  base: Pick<AttemptBase, 'tenantId'>,
  field: FieldDef,
  column: IndexColumn,
  add: ReturnType<typeof adder>,
): string {
  return (
    `i.tenant_id = ${add(base.tenantId, 'uuid')} and i.type_id = $1::uuid` +
    ` and i.field_id = ${add(field.id, 'uuid')} and i.${column} is not null`
  );
}

/** The SQL op of a range bound. */
const RANGE_SQL: Record<RangeOp, string> = { lt: '<', lte: '<=', gt: '>', gte: '>=' };

/**
 * The lookup as one statement: a probe of at most `lookupMax + 1` entries holding the values (for
 * a text field the entries equal to the first `TEXT_ENTRY_LENGTH` characters of a value, as its
 * entries hold them; `=` on `v_text collate "C"` is byte equality, like `=` of the filter), or
 * within the range; `plan_entries` is its size, and the rows are read only when it is at most
 * `lookupMax`. The rows are read with the full filter, so a shortened entry cannot add a row.
 */
export function lookupStatement(
  base: AttemptBase,
  step: LookupStep | ScopeStep,
  /** The most entries taken: `lookupMax`, or for a scoped read the count of its probe. */
  lookupMax: number,
): AttemptStatement {
  const params = [...base.params];
  const add = adder(params);
  const entries = entriesOf(base, step.field, step.column, add);
  const match = lookupMatch(step, add);
  const probeSize = add(lookupMax + 1, 'int');
  const index = indexTableOf();
  const text =
    `with plan_probe as materialized (` +
    `select i.record_id from ${index} i where ${entries}` +
    ` and ${match}` +
    ` limit ${probeSize}), ` +
    `plan_state as (select count(*)::int as plan_entries from plan_probe) ` +
    `select plan_state.plan_entries, x.* from plan_state left join (` +
    base.rows('select plan_probe.record_id from plan_probe', [
      `(select plan_state.plan_entries from plan_state) < ${probeSize}`,
    ]) +
    `) x on true order by x.plan_pos`;
  return { text, params };
}

/**
 * The entries a lookup takes, over the alias `i`: those of a `LookupStep` (its values or its
 * range) or of a `ScopeStep`. A scope's ids are one `uuid[]` parameter, never SQL text and never
 * a second copy of the read condition's parameters (rule 4 of TPERFS02b).
 */
function lookupMatch(step: LookupStep | ScopeStep, add: ReturnType<typeof adder>): string {
  const column = `i.${step.column}`;
  if ('ids' in step) return `${column} = any(${add(step.ids, 'uuid[]')})`;
  const cast = COLUMN_CAST[step.column];
  if (step.range) {
    return step.range
      .map((b) => `${column} ${RANGE_SQL[b.op]} ${add(b.value, cast)}`)
      .join(' and ');
  }
  const values = add(JSON.stringify(step.values ?? []), 'jsonb');
  const element = isTextIndexField(step.field)
    ? `left(v::text, ${TEXT_ENTRY_LENGTH})`
    : `v::${cast}`;
  return `${column} = any(array(select ${element} from jsonb_array_elements_text(${values}) as e(v)))`;
}

/**
 * The probe of a scoped read: one statement that counts, for each step, its entries up to
 * `lookupMax + 1` (`plan_0`, `plan_1`, ...), and reads no record. Only the type id, the tenant,
 * the fields, the values and the bound are its parameters; the read condition is not in it.
 */
export function probeStatement(
  tenantId: string,
  typeId: string,
  steps: readonly (LookupStep | ScopeStep)[],
  lookupMax: number,
): AttemptStatement {
  const params: unknown[] = [typeId];
  const add = adder(params);
  const base = { tenantId };
  const index = indexTableOf();
  const counts = steps.map((step, n) => {
    const entries = entriesOf(base, step.field, step.column, add);
    const match = lookupMatch(step, add);
    const probeSize = add(lookupMax + 1, 'int');
    return (
      `(select count(*)::int from (select 1 from ${index} i where ${entries}` +
      ` and ${match} limit ${probeSize}) p) as plan_${n}`
    );
  });
  return { text: `select ${counts.join(', ')}`, params };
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
    base.rows('select plan_cand.record_id from plan_cand', [
      ...recheck,
      `${opts.sortSql} ${upTo} ${bound}`,
      `(select plan_state.plan_cands from plan_state) < ${candSize}`,
    ]) +
    `) x on true order by x.plan_pos`;
  return { text, params };
}

/**
 * The walk of a scoped read at size `size`, as one statement (step TPERFS02b). The bound and the
 * candidates are those of `walkStatement`: `plan_head` holds the first `size` entries from the
 * cursor, `plan_b` the value of the last, and the candidates are the entries from the cursor up
 * to and including `plan_b`, at most `spreadFactor × size + 1` of them (`plan_cands`). The
 * candidates are then tested in the order of the index, each against the record with the page's
 * whole conditions (`base.matches`, the read condition included) and its own sort value equal to
 * the entry's, until `limit + 1` records matched and every candidate whose value equals the last
 * match's (`with ties`): every record of the page sorts at or before that value, and every
 * candidate at or before it was tested, so the page is exact; the walk stops there instead of
 * reading every candidate. The rows are then read as in `walkStatement`, through `base.rows` with
 * the whole filter, read condition and order, from the tested ids only.
 */
export function streamWalkStatement(
  base: AttemptBase,
  step: WalkStep,
  opts: {
    size: number;
    spreadFactor: number;
    limit: number;
    cursor: WalkCursor | null;
    oneKey: boolean;
    sortSql: string;
  },
): AttemptStatement {
  if (!base.matches) throw new Error('streamWalkStatement: the base has no candidate test');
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
  const pageSize = add(opts.limit + 1, 'int');
  const bound = '(select plan_bound.plan_b from plan_bound)';
  const cands = '(select plan_count.plan_cands from plan_count)';
  const index = indexTableOf();
  // `offset 0` keeps the test a subplan run per candidate in index order, so the walk stops at
  // the page; without it the planner may join every candidate with the record table.
  const test = base.matches(['r.id = i.record_id', `${opts.sortSql} = ${column}`]);
  const text =
    `with plan_head as materialized (` +
    `select ${column} as v from ${index} i where ${entries}` +
    ` order by ${column} ${step.dir} limit ${size}), ` +
    `plan_bound as (select count(*)::int as plan_left, ${asc ? 'max' : 'min'}(plan_head.v) as plan_b` +
    ` from plan_head), ` +
    `plan_count as (select count(*)::int as plan_cands from (` +
    `select 1 from ${index} i where ${entries} and ${column} ${upTo} ${bound}` +
    ` limit ${candSize}) c), ` +
    `plan_stream as materialized (` +
    `select i.record_id from ${index} i where ${entries} and ${column} ${upTo} ${bound}` +
    ` and ${cands} < ${candSize} and ${test}` +
    ` order by ${column} ${step.dir} fetch first (${pageSize}) rows with ties), ` +
    `plan_state as (select plan_bound.plan_left, ${cands} as plan_cands from plan_bound) ` +
    `select plan_state.plan_left, plan_state.plan_cands, x.* from plan_state left join (` +
    base.rows('select plan_stream.record_id from plan_stream', [
      ...recheck,
      `${opts.sortSql} ${upTo} ${bound}`,
      `(select plan_state.plan_cands from plan_state) < ${candSize}`,
    ]) +
    `) x on true order by x.plan_pos`;
  return { text, params };
}
