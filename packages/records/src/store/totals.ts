// `totals` (docs/contracts/records.md §6.7): counts, sums and averages, optionally grouped by a
// field or by a period of a date field, and then by a second one (`thenBy`, design part 10,
// 2.22). Field SQL of both groupings comes from `fieldSql` through `readAccess`.
// A filtered or grouped total on a large type is stopped after a time limit (§6.13, `guard.ts`);
// no index helps a total, so it is never refused and names no field.
import { createHash } from 'node:crypto';
import { ValidationError } from '@erp/db';
import {
  ExprError,
  FIELD_TYPES,
  type FieldSql,
  MEASURES_MAX,
  type MeasureValue,
  type Period,
  QueryLimitError,
  type RecordStoreTotals,
  type RecordTypeDef,
  type TotalsOptions,
  type TotalsQuery,
  type TotalsResult,
} from '../contract.ts';
import { parseExpr } from '../expr/schema.ts';
import { compileExpr } from '../sql/compile.ts';
import { accessIn, FieldNotReadyError, readinessOf, readsCopy, withReadiness } from './computed.ts';
import {
  type ReadAccess,
  readAccess,
  readSettings,
  type StoreContext,
  tableOf,
  typeOf,
} from './get.ts';
import { COUNT_CAP, guardLevel, liveCountOf, runGuarded, totalsNeedsGuard } from './guard.ts';
import { scopeOf } from './list.ts';
import {
  type Checked,
  GROUP_BY,
  groupKey,
  type Key,
  type Level,
  measureValue,
  num,
  THEN_BY,
  totalsResult,
  totalsSql,
} from './totals-sql.ts';

/**
 * The parallel workers a `totals` statement may use at least (K3, T02BS18; set with the parallel
 * tuple cost of the K3 repair by `readSettings`, `get.ts`, for the read transaction only).
 */
export { TOTALS_PARALLEL_WORKERS } from './get.ts';

const PERIODS: readonly string[] = ['day', 'week', 'month', 'quarter', 'year'] satisfies Period[];

const fail = (path: string, code: string) => new ValidationError([{ path, code }]);

/**
 * Resolves a field; an unknown or hidden one is `unknown_field` at `path`, a stored computed
 * field being recalculated `field_not_ready` there.
 */
function resolve(
  access: ReadAccess,
  ref: unknown,
  path: 'groupBy' | 'thenBy' | 'measures',
): FieldSql {
  if (typeof ref !== 'string') throw fail(path, 'unknown_field');
  try {
    return access.resolve(ref);
  } catch (e) {
    if (e instanceof ExprError) throw fail(path, e.reason);
    if (e instanceof FieldNotReadyError) throw e.at(path);
    throw e;
  }
}

/** §6.7: 1 to `MEASURES_MAX` measures; sum and avg only on a number or money field. */
function checkMeasures(access: ReadAccess, measures: unknown): Checked[] {
  if (!Array.isArray(measures) || measures.length < 1 || measures.length > MEASURES_MAX) {
    throw fail('measures', 'invalid_measures');
  }
  return measures.map((m: unknown): Checked => {
    if (typeof m !== 'object' || m === null) throw fail('measures', 'invalid_measures');
    const { fn, field } = m as { fn?: unknown; field?: unknown };
    if (fn === 'count') return { fn };
    if (fn !== 'sum' && fn !== 'avg') throw fail('measures', 'invalid_measures');
    const f = resolve(access, field, 'measures');
    if (!FIELD_TYPES[f.type].totalable) throw fail('measures', 'not_totalable');
    return { fn, f };
  });
}

function checkGroupBy(
  access: ReadAccess,
  groupBy: unknown,
  params: unknown[],
  level: Level = GROUP_BY,
): Key {
  const { path } = level;
  if (typeof groupBy !== 'object' || groupBy === null) throw fail(path, 'unknown_field');
  const { field: ref, period } = groupBy as { field?: unknown; period?: unknown };
  const f = resolve(access, ref, path);
  const info = FIELD_TYPES[f.type];
  if (period !== undefined) {
    if (typeof period !== 'string' || !PERIODS.includes(period) || !info.periods) {
      throw fail(path, 'not_groupable');
    }
    return groupKey(f, period as Period, params, level);
  }
  if (!info.groupable || ref === 'id') throw fail(path, 'not_groupable');
  return groupKey(f, undefined, params, level);
}

/**
 * The checked measures and key and the conditions and columns of the base query, with their
 * parameters. Every refusal of §6.7 is thrown here, before any SQL runs. `totals` calls it once
 * before the database is touched and once more inside its read transaction, where the SQL it runs
 * is built (design part-02 2.15); the text of the first call never reaches the database.
 */
export function totalsParts(
  ctx: StoreContext,
  q: TotalsQuery,
  type: RecordTypeDef,
  access: ReadAccess,
): {
  measures: Checked[];
  key: Key | null;
  key2: Key | null;
  params: unknown[];
  where: string[];
  columns: string[];
} {
  const measures = checkMeasures(access, q.measures);

  const params: unknown[] = [type.id];
  const key = q.groupBy === undefined ? null : checkGroupBy(access, q.groupBy, params);
  // `thenBy` has the rules of `groupBy` and needs it (design part 10, 2.22); its field goes
  // through the same `access.resolve`, so a hidden field is `unknown_field` as an unknown one.
  let key2: Key | null = null;
  if (q.thenBy !== undefined) {
    if (key === null) throw fail('thenBy', 'needs_groupBy');
    key2 = checkGroupBy(access, q.thenBy, params, THEN_BY);
  }

  const where = ['r.type_id = $1::uuid', 'r.deleted_at is null'];
  // The read condition is in every query (permissions.md §3.2) but is written last: PostgreSQL
  // tests the conditions of a scan in the order written when they cost the same, and the read
  // condition usually admits most rows while the query's own filter admits few, so testing the
  // filter first skips the condition on most rows (K3, docs/KPI_LOG.md). The rows are the same.
  const readCondition = access.conditions(params);
  if (q.filter !== undefined) {
    try {
      const compiled = compileExpr(parseExpr(q.filter), access.resolve, scopeOf(ctx, q), {
        firstParam: params.length + 1,
      });
      params.push(...compiled.params);
      where.push(compiled.sql);
    } catch (e) {
      if (e instanceof ExprError) {
        throw new ValidationError([{ path: 'filter', code: e.reason, message: e.message }]);
      }
      throw e;
    }
  }
  where.push(...readCondition);

  // The base query: one row per record with the key and the measured values as columns.
  const columns = [`${key ? key.sql : 'null::text'} as k`];
  if (key2) columns.push(`${key2.sql} as k2`);
  for (const [i, m] of measures.entries()) {
    if (!m.f) continue;
    columns.push(`${m.f.sql} as v${i}`);
    if (m.f.currencySql) columns.push(`${m.f.currencySql} as c${i}`);
  }
  return { measures, key, key2, params, where, columns };
}

/** What `totalsParts` builds: the checked measures, the group key, the parameters, the SQL. */
type TotalsParts = ReturnType<typeof totalsParts>;

/** A value of the key parts that has no canonical JSON (a `Map`, a `Set`, a class, a cycle). */
class NotCanonical extends Error {}

/**
 * Canonical JSON (small glue, no dependency): object keys sorted at every depth, arrays in
 * order, a value with `toJSON` (a `Date`) as that gives, a `bigint` as `{"$bigint":"<digits>"}`
 * (never equal to a string or a number), `undefined` and functions as `JSON.stringify` treats
 * them. Throws `NotCanonical` for any other object and for a cycle.
 */
function canonicalJson(value: unknown, seen: Set<object> = new Set()): string | undefined {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'string':
    case 'number':
    case 'boolean':
      return JSON.stringify(value);
    case 'bigint':
      return `{"$bigint":${JSON.stringify(value.toString())}}`;
    case 'undefined':
    case 'function':
    case 'symbol':
      return undefined;
  }
  const obj = value as object;
  if (seen.has(obj)) throw new NotCanonical('cycle');
  const toJson = (obj as { toJSON?: unknown }).toJSON;
  if (typeof toJson === 'function') return canonicalJson(toJson.call(obj), seen);
  seen.add(obj);
  try {
    if (Array.isArray(obj)) {
      return `[${obj.map((item) => canonicalJson(item, seen) ?? 'null').join(',')}]`;
    }
    const proto: unknown = Object.getPrototypeOf(obj);
    if (proto !== Object.prototype && proto !== null) throw new NotCanonical('not a plain object');
    const members: string[] = [];
    for (const key of Object.keys(obj).sort()) {
      const text = canonicalJson((obj as Record<string, unknown>)[key], seen);
      if (text !== undefined) members.push(`${JSON.stringify(key)}:${text}`);
    }
    return `{${members.join(',')}}`;
  } finally {
    seen.delete(obj);
  }
}

/**
 * The key of a total in the totals memory (design part-06 2.6, 5.1; permissions.md §5.2), built
 * here where the read rule is applied so that it cannot drift from it: the tenant, the type, the
 * configuration version, and the SHA-256 of the canonical JSON of everything `totalsParts` built
 * for this caller and query (the whole `where`, the query's filter and the compiled read
 * condition; the `columns`; both group keys; the measures; every bound parameter, which hold the
 * caller's `user.id` and `now` whenever the filter or the rule uses them), whether a count is
 * capped, whether money entries carry their counts (`moneyCounts`, so a total kept without them is
 * never given to a query with them, nor the reverse), and the sorted hidden fields. Two callers
 * share a total only when all of it is equal.
 * Null when a part has no canonical JSON: such a total is computed and kept for no one.
 */
export function totalsKey(
  tenantId: string,
  type: RecordTypeDef,
  access: ReadAccess,
  parts: TotalsParts,
  capCounts: boolean,
  version: number,
  moneyCounts = false,
): string | null {
  const shown = new Set(access.visible.fields.map((f) => f.id));
  const hidden = type.fields
    .map((f) => f.id)
    .filter((id) => !shown.has(id))
    .sort();
  let text: string | undefined;
  try {
    text = canonicalJson({
      // Every part, not a list of them: a part left out of a list gives two different totals one
      // key (`key2`, the second grouping, was missing).
      ...parts,
      capCounts,
      moneyCounts,
      hidden,
    });
  } catch (e) {
    // No key: the total is computed and kept for no one.
    if (e instanceof NotCanonical) return null;
    throw e;
  }
  // Never the case for an object; the check keeps the type a string.
  if (text === undefined) return null;
  const digest = createHash('sha256').update(text).digest('hex');
  return `${totalsKeyPrefix(tenantId)}${type.id}:${version}:${digest}`;
}

/** The start of every key of the tenant's totals: what a write through the store forgets. */
export const totalsKeyPrefix = (tenantId: string): string => `${tenantId}:`;

/**
 * records.md §6.7. With `memory` (the store's `RecordStoreDeps.totals`) and without `fresh`, an
 * equal key's total kept in memory is given, or one computation is shared by equal requests;
 * otherwise the total is computed. The refusals of §6.7 and §3.1 are thrown before either.
 */
export async function totals(
  ctx: StoreContext,
  q: TotalsQuery,
  options: TotalsOptions = {},
  memory?: RecordStoreTotals,
): Promise<TotalsResult> {
  const type = typeOf(ctx, q?.typeId);
  // The states of the type's stored computed fields are read once, before the query is resolved:
  // a `read` field is unknown here, a stored one being recalculated is `field_not_ready` (§2.4).
  const access = withReadiness(readAccess(ctx, type), await readinessOf(ctx, type));
  // The refusals, before the database is touched; the SQL text of this call is not used to run.
  const parts = totalsParts(ctx, q, type, access);
  const { measures } = parts;

  // §6.7: a `count` without grouping stops at `COUNT_CAP` unless server code asks for the exact one.
  const capCounts =
    q.groupBy === undefined && q.exactCount !== true && measures.some((m) => m.fn === 'count');
  const compute = () => computeTotals(ctx, q, type, access, measures, capCounts);
  // The memory holds totals of the database itself: a store on a reporting handle takes none from
  // it and puts none in it.
  if (!memory || options?.fresh === true || readsCopy(ctx)) return compute();
  const key = totalsKey(
    ctx.db.tenantId,
    type,
    access,
    parts,
    capCounts,
    memory.version,
    q.moneyCounts === true,
  );
  if (key === null) return compute();
  // A copy: the kept result is shared, and no caller may change what another receives.
  return structuredClone(await memory.memory.run(key, memory.head(), compute));
}

/** The total of `q`, computed in one read transaction (§6.7, §6.13). */
async function computeTotals(
  ctx: StoreContext,
  q: TotalsQuery,
  type: RecordTypeDef,
  access: ReadAccess,
  measures: Checked[],
  capCounts: boolean,
): Promise<TotalsResult> {
  // §6.7: the measures other than `count` are computed exactly also when the count is capped.
  const exactMeasures = measures.some((m) => m.fn !== 'count');

  const { raw, counted } = await ctx.db.read(async (tx) => {
    // Planner settings of the totals transaction, its parallel workers included.
    await readSettings(tx, { hashGroups: true });
    // The statements are built here, in the transaction that runs them.
    const parts = totalsParts(ctx, q, type, await accessIn(ctx, tx, type, access));
    const from = `${tableOf(type)} r where ${parts.where.join(' and ')}`;
    const base = `select ${parts.columns.join(', ')} from ${from}`;
    const run = async () => {
      let counted: number | undefined;
      if (capCounts) {
        // At most COUNT_CAP + 1 rows are read, with the filter and the read condition applied.
        const [row] = await tx.query<{ n: unknown }>(
          `select count(*) as n from (select 1 from ${from} limit ${COUNT_CAP + 1}) c`,
          parts.params,
        );
        counted = num(row?.n);
      }
      const needsExact = !capCounts || exactMeasures;
      const raw = needsExact
        ? await tx.query<Record<string, unknown>>(
            totalsSql(base, parts.key, parts.measures, parts.key2, q.moneyCounts === true),
            parts.params,
          )
        : [];
      return { raw, counted };
    };
    if (!totalsNeedsGuard(q) || guardLevel(await liveCountOf(tx, type.id)) === 'none') return run();
    return runGuarded(tx, run, () => new QueryLimitError('QUERY_TOO_SLOW', type.id));
  });
  if (counted !== undefined) {
    const capped = counted > COUNT_CAP;
    const cappedValue = Math.min(counted, COUNT_CAP);
    const first = raw[0];
    const values = measures.map(
      (m, i): MeasureValue => (m.fn === 'count' ? cappedValue : measureValue(m, first?.[`a${i}`])),
    );
    const result: TotalsResult = { groups: [{ key: null, values }], truncated: false };
    if (capped) result.capped = true;
    return result;
  }
  return totalsResult(raw, measures, q.thenBy !== undefined);
}
