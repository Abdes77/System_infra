// The loader of the formula adapter (docs/design/part-07.md 2.18, 4.4; docs/FORMULAS.md
// "Rollups", "Evaluation"). Server-only. What a plan needs from other records is read in batches
// through the caller's record store, under its permissions: a `via` path with one `getMany` per
// hop and target type for all rows; a `COUNT`, `SUM` or `AVG` rollup with one `totals`; a `MIN` or
// `MAX` rollup with a bounded `list`. Whatever the reader may not see is left out and marks the
// row `partial`; a restricted reader never gets an error from a relation or a rollup.
import { ForbiddenError, ValidationError } from '@erp/db';
import type { Decimal, EvalContext, FormulaErrorCode, FValue, Need, Plan } from '@erp/formula';
import { checkRange, dec, evaluatePlan, fromJsNumber, fromMinor } from '@erp/formula/eval';
import {
  type AccessPolicy,
  EXPR_MAX_DEPTH,
  EXPR_MAX_NODES,
  type Expr,
  type ExprNode,
  FIELD_TYPES,
  type FieldDef,
  type FieldValue,
  GET_MANY_IDS_MAX,
  LIST_LIMIT_MAX,
  type ListQuery,
  type Measure,
  type MeasureValue,
  NotFoundError,
  type Operand,
  type QueryScope,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
  SYSTEM_FIELDS,
  type TypePolicy,
} from '../contract.ts';
import { type FormulaBase, rowContext } from './row.ts';
import { currencyDigits, toFValue } from './values.ts';

/** Ids per `getMany` call, and per `in` list of a rollup filter (records.md §4.1: 1 to 200). */
const IDS_CHUNK = GET_MANY_IDS_MAX;
/** Pages of `LIST_LIMIT_MAX` records a `MIN` or `MAX` rollup reads: 2,000 records at most. */
export const ROLLUP_LIST_PAGES_MAX = 10;

/** A loaded value: a formula value, empty, or the evaluation error it raises when read. */
export type LoadedValue = FValue | null | { error: FormulaErrorCode };

/** A record reached through a `via` path, as the store returned it (hidden fields removed). */
export interface LoadedRecord {
  type: RecordTypeDef;
  row: RecordRow;
}

/** What one row's evaluation reads from other records. */
export interface LoadedRow {
  /** Keyed by `JSON.stringify(path)`: the record at the end of the path, `null` for none. */
  via: Map<string, LoadedRecord | null>;
  /** Keyed by `Need.key` (`rollupKey`). */
  rollups: Map<string, LoadedValue>;
  /** True when something the reader may not see was left out of this row's values. */
  partial: boolean;
}

/** One `LoadedRow` per row given to `loadNeeds`, in the same order. */
export interface Loaded {
  rows: LoadedRow[];
}

export interface LoadOptions {
  /** The schema of the store: reference targets and field types come from it. */
  schema: SchemaView;
  /** The store's policy: a read rule with `when`, or a needed field it hides, marks `partial`. */
  policy?: AccessPolicy;
  /** The query scope of rollup filters (`WHERE date < TODAY()` reads `today`). */
  scope?: { today?: string };
}

export interface EvalOnRecordsOptions {
  schema: SchemaView;
  policy?: AccessPolicy;
}

export interface RecordResult {
  value: FValue | null;
  error?: FormulaErrorCode;
  partial: boolean;
}

// ---------- schema and policy ----------

function typeIn(schema: SchemaView, typeId: string): RecordTypeDef {
  const type = schema.types.find((t) => t.id === typeId);
  if (type === undefined) throw new NotFoundError(`record type ${typeId} is not in the schema`);
  return type;
}

/** The definition of a custom field, or a stand-in carrying a system field's type. */
function fieldDef(type: RecordTypeDef, ref: string): FieldDef | undefined {
  if (Object.hasOwn(SYSTEM_FIELDS, ref)) {
    const system = SYSTEM_FIELDS[ref as keyof typeof SYSTEM_FIELDS];
    return { id: ref, key: ref, type: system.type };
  }
  return type.fields.find((f) => f.id === ref);
}

/** The stored value of a system field name or a custom field id; `undefined` for none. */
function storedOf(row: RecordRow, ref: string): FieldValue | undefined {
  switch (ref) {
    case 'id':
      return row.id;
    case 'ownerId':
      return row.ownerId ?? undefined;
    case 'createdAt':
      return row.createdAt;
    case 'createdBy':
      return row.createdBy ?? undefined;
    case 'updatedAt':
      return row.updatedAt;
    case 'updatedBy':
      return row.updatedBy ?? undefined;
    case 'version':
      return row.version;
    default:
      return Object.hasOwn(row.values, ref) ? row.values[ref] : undefined;
  }
}

function fieldValue(type: RecordTypeDef, row: RecordRow, ref: string): FValue | null {
  const def = fieldDef(type, ref);
  return def === undefined ? null : toFValue(def, storedOf(row, ref));
}

function ruleOf(policy: AccessPolicy, typeId: string): TypePolicy | undefined {
  return Object.hasOwn(policy.types, typeId) ? policy.types[typeId] : policy.all;
}

/** True when the policy may leave records of the type out: not readable, or read with `when`. */
function conditional(policy: AccessPolicy | undefined, typeId: string): boolean {
  if (policy === undefined) return false;
  const rule = ruleOf(policy, typeId);
  return rule?.read?.allow !== true || rule.read.when !== undefined;
}

/** True when the policy hides one of `fields` of the type. */
function hides(
  policy: AccessPolicy | undefined,
  typeId: string,
  fields: Iterable<string>,
): boolean {
  if (policy === undefined) return false;
  const hidden = new Set(ruleOf(policy, typeId)?.hidden ?? []);
  for (const f of fields) if (hidden.has(f)) return true;
  return false;
}

/** A store refusal that means "the reader may not see this": the rollup is empty and partial. */
function isRestricted(e: unknown): boolean {
  if (e instanceof ForbiddenError) return true;
  return e instanceof ValidationError && e.issues.some((i) => i.code === 'unknown_field');
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

const isError = (v: LoadedValue | undefined): v is { error: FormulaErrorCode } =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.hasOwn(v, 'error');

// ---------- via ----------

interface Prefix {
  key: string;
  path: string[];
  /** What is read on the record at the end of the prefix: the next hop's field, or the need's
   * fields at the end of a path. */
  fields: Set<string>;
}

async function loadVia(
  store: RecordStore,
  own: RecordTypeDef,
  rows: RecordRow[],
  needs: Extract<Need, { k: 'via' }>[],
  opts: LoadOptions,
  out: LoadedRow[],
): Promise<void> {
  // Every prefix of every path, by its length; needs sharing a hop share its prefix.
  const levels: Map<string, Prefix>[] = [];
  for (const need of needs) {
    for (let d = 1; d <= need.path.length; d++) {
      const path = need.path.slice(0, d);
      const key = JSON.stringify(path);
      const level = levels[d - 1] ?? new Map<string, Prefix>();
      levels[d - 1] = level;
      let prefix = level.get(key);
      if (prefix === undefined) {
        prefix = { key, path, fields: new Set() };
        level.set(key, prefix);
      }
      const next = d < need.path.length ? [need.path[d] as string] : need.fields;
      for (const f of next) prefix.fields.add(f);
    }
  }

  for (let d = 1; d <= levels.length; d++) {
    const level = levels[d - 1] ?? new Map<string, Prefix>();
    // Ids wanted per target type, for all prefixes of this length and all rows.
    const wanted = new Map<string, Set<string>>();
    const pending: { row: number; prefix: Prefix; typeId: string; id: string }[] = [];
    for (const prefix of level.values()) {
      const hop = prefix.path[d - 1] as string;
      const parentKey = JSON.stringify(prefix.path.slice(0, d - 1));
      rows.forEach((row, i) => {
        const loaded = out[i] as LoadedRow;
        const from: LoadedRecord | null =
          d === 1 ? { type: own, row } : (loaded.via.get(parentKey) ?? null);
        loaded.via.set(prefix.key, null);
        if (from === null) return;
        // A hidden reference field reads as no value: the record it names is left out.
        if (hides(opts.policy, from.type.id, [hop])) loaded.partial = true;
        const def = fieldDef(from.type, hop);
        if (def?.type !== 'reference' || def.targetTypeId === undefined) return;
        const id = storedOf(from.row, hop);
        if (typeof id !== 'string' || id === '') return;
        let ids = wanted.get(def.targetTypeId);
        if (ids === undefined) {
          ids = new Set();
          wanted.set(def.targetTypeId, ids);
        }
        ids.add(id);
        pending.push({ row: i, prefix, typeId: def.targetTypeId, id });
      });
    }

    const found = new Map<string, Map<string, RecordRow>>();
    await Promise.all(
      [...wanted].map(async ([typeId, ids]) => {
        const byId = new Map<string, RecordRow>();
        found.set(typeId, byId);
        for (const part of chunks([...ids], IDS_CHUNK)) {
          for (const r of await store.getMany(typeId, part)) byId.set(r.id, r);
        }
      }),
    );

    for (const p of pending) {
      const loaded = out[p.row] as LoadedRow;
      const row = found.get(p.typeId)?.get(p.id);
      if (row === undefined) {
        // Deleted, or a record the reader may not read: left out.
        loaded.partial = true;
        continue;
      }
      loaded.via.set(p.prefix.key, { type: typeIn(opts.schema, p.typeId), row });
      if (conditional(opts.policy, p.typeId) || hides(opts.policy, p.typeId, p.prefix.fields)) {
        loaded.partial = true;
      }
    }
  }
}

// ---------- rollups ----------

type RollupNeed = Extract<Need, { k: 'rollup' }>;

function isExpr(v: unknown): v is Expr {
  return typeof v === 'object' && v !== null && (v as Expr).v === 1 && 'root' in v;
}

/** The field ids a condition reads. */
function exprFields(node: ExprNode, out: Set<string>): void {
  const operand = (o: Operand) => {
    if ('field' in o) out.add(o.field);
  };
  switch (node.op) {
    case 'and':
    case 'or':
      for (const a of node.args) exprFields(a, out);
      return;
    case 'not':
      exprFields(node.arg, out);
      return;
    case 'empty':
      operand(node.arg);
      return;
    case 'in':
    case 'hasAny':
    case 'hasAll':
      operand(node.left);
      for (const o of node.right) operand(o);
      return;
    default:
      operand(node.left);
      operand(node.right);
  }
}

/** Depth and node count as records.md §4.1 counts them (the root has depth 1). */
function exprFits(root: ExprNode): boolean {
  let nodes = 0;
  let depth = 0;
  const walk = (node: ExprNode, d: number) => {
    nodes++;
    if (d > depth) depth = d;
    if (node.op === 'and' || node.op === 'or') for (const a of node.args) walk(a, d + 1);
    else if (node.op === 'not') walk(node.arg, d + 1);
  };
  walk(root, 1);
  return nodes <= EXPR_MAX_NODES && depth <= EXPR_MAX_DEPTH;
}

const hasValue = (field: string): ExprNode => ({
  op: 'not',
  arg: { op: 'empty', arg: { field } },
});

/** "reference in these ids", the rollup's `where` root as one argument (never spread: it may
 * itself be an `and` of 100 arguments), and any extra conjunct. */
function filterOf(
  need: RollupNeed,
  ids: string[],
  where: Expr | undefined,
  extra: ExprNode[],
): Expr {
  const args: ExprNode[] = [
    { op: 'in', left: { field: need.fieldId }, right: ids.map((id) => ({ value: id })) },
    ...extra,
  ];
  if (where !== undefined) args.push(where.root);
  return { v: 1, root: { op: 'and', args } };
}

type MoneyValue = { amount: Decimal; currency: string };

const isMoney = (v: FValue): v is MoneyValue =>
  typeof v === 'object' && !Array.isArray(v) && Object.hasOwn(v, 'currency');
const isDecimal = (v: FValue): v is Decimal =>
  typeof v === 'object' && !Array.isArray(v) && !isMoney(v) && !Object.hasOwn(v, 'ms');

/** A number total of the store as a decimal; `bad_number` or `overflow` as an error. */
function numberOf(n: MeasureValue | undefined): LoadedValue {
  if (typeof n !== 'number') return null;
  const d = fromJsNumber(n);
  return 'error' in d ? d : checkRange(d);
}

/** `sum / count` with 20 places (FORMULAS.md "Rollups"). */
function average(sum: LoadedValue, count: number): LoadedValue {
  if (sum === null || isError(sum)) return sum;
  if (isMoney(sum)) return { amount: sum.amount.div(count), currency: sum.currency };
  return isDecimal(sum) ? checkRange(sum.div(count)) : null;
}

/** Money of one currency from per-currency totals: none empty, two or more `currency_mix`. */
function moneyOf(totals: MeasureValue | undefined): LoadedValue {
  if (!Array.isArray(totals) || totals.length === 0) return null;
  if (totals.length > 1) return { error: 'currency_mix' };
  const t = totals[0] as { currency: string; amount: number };
  return fromMinor(t.amount, t.currency, currencyDigits(t.currency));
}

interface RollupPlan {
  need: RollupNeed;
  source: RecordTypeDef;
  measureType: string | undefined;
  where: Expr | undefined;
  scope: QueryScope | undefined;
}

/** Results of one chunk of parent ids: values by parent id, and the ids left open (partial). */
interface ChunkResult {
  values: Map<string, LoadedValue>;
  open: Set<string>;
}

async function rollupByTotals(
  store: RecordStore,
  rp: RollupPlan,
  ids: string[],
): Promise<ChunkResult | undefined> {
  const { need, measureType } = rp;
  const m = need.measure;
  const money = measureType === 'money';
  let measures: Measure[];
  let extra: ExprNode[] = [];
  let read: (values: MeasureValue[]) => LoadedValue;
  let none: LoadedValue;
  if (need.fn === 'COUNT') {
    measures = [{ fn: 'count' }];
    if (m !== undefined) extra = [hasValue(m)];
    read = (v) => numberOf(v[0]);
    none = dec('0');
  } else if (need.fn === 'SUM' && m !== undefined) {
    measures = [{ fn: 'sum', field: m }];
    read = (v) => (money ? moneyOf(v[0]) : numberOf(v[0]));
    none = money ? null : dec('0');
  } else if (need.fn === 'AVG' && m !== undefined) {
    // The count of values and their sum: the average divides with 20 places and money stays
    // unrounded (FORMULAS.md "Rollups"), which the store's own `avg` would round.
    measures = [{ fn: 'count' }, { fn: 'sum', field: m }];
    extra = [hasValue(m)];
    read = (v) => {
      const count = typeof v[0] === 'number' ? v[0] : 0;
      return count === 0 ? null : average(money ? moneyOf(v[1]) : numberOf(v[1]), count);
    };
    none = null;
  } else {
    throw new Error(`loadNeeds: rollup ${need.fn} without a measure`);
  }
  const filter = filterOf(need, ids, rp.where, extra);
  // The extra conjunct may push a `where` at its limits past records.md §4.1: read records.
  if (!exprFits(filter.root)) return undefined;
  const result = await store.totals({
    typeId: need.typeId,
    filter,
    groupBy: { field: need.fieldId },
    measures,
    exactCount: true,
    ...(rp.scope === undefined ? {} : { scope: rp.scope }),
  });
  const values = new Map<string, LoadedValue>();
  for (const id of ids) values.set(id, none);
  for (const g of result.groups) {
    if (typeof g.key === 'string' && values.has(g.key)) values.set(g.key, read(g.values));
  }
  return { values, open: new Set() };
}

/** Reads the records of the filter page by page, at most `ROLLUP_LIST_PAGES_MAX` pages, until
 * `take` answers true or no page follows. True when it stopped before the page limit. */
async function readPages(
  store: RecordStore,
  q: ListQuery,
  take: (rows: RecordRow[]) => boolean,
): Promise<boolean> {
  let cursor: string | undefined;
  for (let page = 0; page < ROLLUP_LIST_PAGES_MAX; page++) {
    const r = await store.list({
      ...q,
      limit: LIST_LIMIT_MAX,
      ...(cursor === undefined ? {} : { cursor }),
    });
    if (take(r.rows)) return true;
    if (r.nextCursor === null) return true;
    cursor = r.nextCursor;
  }
  return false;
}

const SORTED_TYPES: ReadonlySet<string> = new Set(['number', 'date', 'dateTime']);

/** `MIN`, `MAX` (and `COUNT`, `AVG` whose filter is too large for `totals`) from records. */
async function rollupByList(
  store: RecordStore,
  rp: RollupPlan,
  ids: string[],
): Promise<ChunkResult> {
  const { need, source, measureType } = rp;
  const m = need.measure;
  const parentOf = (row: RecordRow) => {
    const p = storedOf(row, need.fieldId);
    return typeof p === 'string' ? p : undefined;
  };
  const base: ListQuery = {
    typeId: need.typeId,
    filter: filterOf(need, ids, rp.where, []),
    ...(rp.scope === undefined ? {} : { scope: rp.scope }),
  };
  const values = new Map<string, LoadedValue>();
  const open = new Set(ids);

  if (
    (need.fn === 'MIN' || need.fn === 'MAX') &&
    m !== undefined &&
    SORTED_TYPES.has(measureType ?? '')
  ) {
    // Sorted by the measure, empty values last: a parent's first record holds its value.
    const complete = await readPages(
      store,
      { ...base, sort: [{ field: m, dir: need.fn === 'MIN' ? 'asc' : 'desc' }] },
      (rows) => {
        for (const row of rows) {
          const parent = parentOf(row);
          if (parent === undefined || !open.has(parent)) continue;
          open.delete(parent);
          values.set(parent, fieldValue(source, row, m));
        }
        return open.size === 0;
      },
    );
    for (const id of open) values.set(id, null);
    if (complete) open.clear();
    return { values, open };
  }

  // Every record is read: money (MIN, MAX in one currency), or COUNT and AVG of the values.
  // Sorting by the measure, when its type sorts, makes the store refuse a hidden measure
  // (`unknown_field`) instead of returning rows without it, which would read as no values.
  const sortable =
    m !== undefined &&
    !Object.hasOwn(SYSTEM_FIELDS, m) &&
    measureType !== undefined &&
    Object.hasOwn(FIELD_TYPES, measureType) &&
    FIELD_TYPES[measureType as keyof typeof FIELD_TYPES].sortable;
  const query: ListQuery = sortable ? { ...base, sort: [{ field: m, dir: 'asc' }] } : base;
  type Acc = { count: number; sum?: Decimal; best?: MoneyValue; currency?: string; mixed: boolean };
  const accs = new Map<string, Acc>();
  const complete = await readPages(store, query, (rows) => {
    for (const row of rows) {
      const parent = parentOf(row);
      if (parent === undefined || !open.has(parent)) continue;
      const v = m === undefined ? true : fieldValue(source, row, m);
      if (v === null) continue;
      const acc = accs.get(parent) ?? { count: 0, mixed: false };
      accs.set(parent, acc);
      acc.count++;
      if (isMoney(v)) {
        if (acc.currency !== undefined && acc.currency !== v.currency) acc.mixed = true;
        acc.currency ??= v.currency;
        acc.sum = acc.sum === undefined ? v.amount : acc.sum.plus(v.amount);
        const best = acc.best;
        if (
          best === undefined ||
          (need.fn === 'MIN' && v.amount.lt(best.amount)) ||
          (need.fn === 'MAX' && v.amount.gt(best.amount))
        ) {
          acc.best = v;
        }
      } else if (isDecimal(v)) {
        acc.sum = acc.sum === undefined ? v : acc.sum.plus(v);
      }
    }
    return false;
  });
  for (const id of ids) {
    const acc = accs.get(id);
    let v: LoadedValue = null;
    if (!complete) v = null;
    else if (need.fn === 'COUNT') v = dec(String(acc?.count ?? 0));
    else if (acc === undefined) v = null;
    else if (acc.mixed) v = { error: 'currency_mix' };
    else if (need.fn === 'AVG') {
      const sum: LoadedValue =
        acc.sum === undefined
          ? null
          : acc.currency === undefined
            ? acc.sum
            : { amount: acc.sum, currency: acc.currency };
      v = average(sum, acc.count);
    } else v = acc.best ?? null;
    values.set(id, v);
  }
  return { values, open: complete ? new Set() : open };
}

async function loadRollup(
  store: RecordStore,
  rows: RecordRow[],
  need: RollupNeed,
  opts: LoadOptions,
  out: LoadedRow[],
): Promise<void> {
  const source = typeIn(opts.schema, need.typeId);
  const where = isExpr(need.where) ? need.where : undefined;
  const rp: RollupPlan = {
    need,
    source,
    measureType: need.measure === undefined ? undefined : fieldDef(source, need.measure)?.type,
    where,
    scope: opts.scope?.today === undefined ? undefined : { today: opts.scope.today },
  };
  const read = new Set([need.fieldId]);
  if (need.measure !== undefined) read.add(need.measure);
  if (where !== undefined) exprFields(where.root, read);
  const restricted = conditional(opts.policy, need.typeId) || hides(opts.policy, need.typeId, read);

  const ids = [...new Set(rows.map((r) => r.id))];
  const values = new Map<string, LoadedValue>();
  const open = new Set<string>();
  let refused = false;
  try {
    for (const part of chunks(ids, IDS_CHUNK)) {
      const byTotals =
        need.fn === 'MIN' || need.fn === 'MAX' ? undefined : await rollupByTotals(store, rp, part);
      const r = byTotals ?? (await rollupByList(store, rp, part));
      for (const [id, v] of r.values) values.set(id, v);
      for (const id of r.open) open.add(id);
    }
  } catch (e) {
    if (!isRestricted(e)) throw e;
    // The source type is unreadable, or the measure, reference or WHERE field is hidden.
    refused = true;
  }
  rows.forEach((row, i) => {
    const loaded = out[i] as LoadedRow;
    loaded.rollups.set(need.key, refused ? null : (values.get(row.id) ?? null));
    if (refused || restricted || open.has(row.id)) loaded.partial = true;
  });
}

// ---------- entry points ----------

/**
 * Loads what `needs` read from other records, for all `rows` of type `typeId` together, through
 * `store` and so under the store's permissions.
 */
export async function loadNeeds(
  store: RecordStore,
  typeId: string,
  rows: RecordRow[],
  needs: Need[],
  opts: LoadOptions,
): Promise<Loaded> {
  const own = typeIn(opts.schema, typeId);
  const out: LoadedRow[] = rows.map(() => ({ via: new Map(), rollups: new Map(), partial: false }));
  const via = needs.filter((n): n is Extract<Need, { k: 'via' }> => n.k === 'via');
  const rollups = needs.filter((n): n is RollupNeed => n.k === 'rollup');
  if (
    via.length > 0 &&
    hides(
      opts.policy,
      typeId,
      via.map((n) => n.path[0] as string),
    )
  ) {
    for (const r of out) r.partial = true;
  }
  await Promise.all([
    via.length > 0 ? loadVia(store, own, rows, via, opts, out) : Promise.resolve(),
    ...rollups.map((need) => loadRollup(store, rows, need, opts, out)),
  ]);
  return { rows: out };
}

/** Raised by `ctx.rollup` for a loaded error (`currency_mix`): it ends the evaluation. */
class LoadedError extends Error {
  constructor(readonly formulaError: FormulaErrorCode) {
    super(formulaError);
    this.name = 'LoadedError';
  }
}

/** The context of `row` with the values `loaded` holds for it. Reading a rollup that loaded as
 * an error throws; `evalOnRecords` turns that into the result's `error`. */
export function loadedContext(
  type: RecordTypeDef,
  row: RecordRow,
  loaded: LoadedRow,
  base: FormulaBase,
): EvalContext {
  const ctx = rowContext(type, row, base);
  ctx.via = (path, fieldId) => {
    const rec = loaded.via.get(JSON.stringify(path));
    return rec == null ? null : fieldValue(rec.type, rec.row, fieldId);
  };
  ctx.rollup = (key) => {
    const v = loaded.rollups.get(key);
    if (isError(v)) throw new LoadedError(v.error);
    return v ?? null;
  };
  return ctx;
}

/**
 * Evaluates `plan` on each of `rows` (type `typeId`): one result per row, in order. What the
 * plan needs is loaded first through `store`, with `{ today: base.today }` as the query scope.
 */
export async function evalOnRecords(
  store: RecordStore,
  typeId: string,
  rows: RecordRow[],
  plan: Plan,
  base: FormulaBase,
  opts: EvalOnRecordsOptions,
): Promise<RecordResult[]> {
  const type = typeIn(opts.schema, typeId);
  const loaded = await loadNeeds(store, typeId, rows, plan.needs, {
    schema: opts.schema,
    ...(opts.policy === undefined ? {} : { policy: opts.policy }),
    scope: { today: base.today },
  });
  return rows.map((row, i) => {
    const l = loaded.rows[i] as LoadedRow;
    try {
      const r = evaluatePlan(plan, loadedContext(type, row, l, base));
      return r.error === undefined
        ? { value: r.value, partial: l.partial }
        : { value: null, error: r.error, partial: l.partial };
    } catch (e) {
      if (e instanceof LoadedError)
        return { value: null, error: e.formulaError, partial: l.partial };
      throw e;
    }
  });
}
