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
  type MoneyTotal,
  type Period,
  QueryLimitError,
  type RecordStoreTotals,
  type RecordTypeDef,
  TOTALS_GROUPS_MAX,
  type TotalsGroup,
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

/** The SQL of `fieldSql` for a date read from JSON (records.md §5); group 1 is the stored text. */
const JSON_DATE = /^(\(r\.(?:data|extra)->>'[0-9a-f-]{36}'\))::date$/;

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

/** A measure checked against the type: its function and, for sum and avg, the field SQL. */
interface Checked {
  fn: 'count' | 'sum' | 'avg';
  f?: FieldSql;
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

/**
 * The group key: `sql` over the row alias `r`; `ord` and `order` over the column `k` of the
 * aggregated rows. The position of a choice option is a function of the key, so it is computed
 * once per group rather than once per row.
 */
interface Key {
  sql: string;
  /**
   * When set, `sql` is a finer key and this is the group key as SQL over that finer key `k`:
   * the rows are grouped by `sql` first and those groups again by `outer`.
   */
  outer?: string;
  /** The position of a choice option over `k`; `null::int` otherwise. */
  ord: string;
  /** The order of the groups over `k` and `ord`. */
  order: string;
}

/**
 * One level of grouping: the path of its refusals, its key column over the aggregated rows and
 * the name of the column of its choice position. The first is `groupBy`; the second, `thenBy`,
 * has its own columns, so a query without `thenBy` keeps its SQL text (K3, docs/KPI_LOG.md).
 */
interface Level {
  path: 'groupBy' | 'thenBy';
  k: 'k' | 'k2';
  ord: 'ord' | 'ord2';
}
const GROUP_BY: Level = { path: 'groupBy', k: 'k', ord: 'ord' };
const THEN_BY: Level = { path: 'thenBy', k: 'k2', ord: 'ord2' };

function checkGroupBy(
  access: ReadAccess,
  groupBy: unknown,
  params: unknown[],
  level: Level = GROUP_BY,
): Key {
  const { path, k, ord } = level;
  if (typeof groupBy !== 'object' || groupBy === null) throw fail(path, 'unknown_field');
  const { field: ref, period } = groupBy as { field?: unknown; period?: unknown };
  const f = resolve(access, ref, path);
  const info = FIELD_TYPES[f.type];
  if (period !== undefined) {
    if (typeof period !== 'string' || !PERIODS.includes(period) || !info.periods) {
      throw fail(path, 'not_groupable');
    }
    // A date has few distinct values (one a day), and reading one from `data` as a date costs
    // about as much per row as the rest of the grouping. So the rows are grouped by the stored
    // value first, the text in `data` as it is when the date comes from JSON (records.md §5),
    // and only those groups are read as dates and truncated to the period: the same groups,
    // and the same error for a value that is no date (K3 repair, docs/ARCHITECTURE.md).
    if (info.kind === 'date') {
      return {
        sql: JSON_DATE.exec(f.sql)?.[1] ?? f.sql,
        outer: `date_trunc('${period}', ((${k})::date)::timestamp)::date`,
        ord: 'null::int',
        order: `${k} nulls last`,
      };
    }
    // Truncated in UTC for a date-time and as a plain date otherwise: never in the session zone.
    const local =
      info.kind === 'timestamptz' ? `(${f.sql} at time zone 'UTC')` : `(${f.sql})::timestamp`;
    return {
      sql: `date_trunc('${period}', ${local})::date`,
      ord: 'null::int',
      order: `${k} nulls last`,
    };
  }
  if (!info.groupable || ref === 'id') throw fail(path, 'not_groupable');
  switch (info.class) {
    case 'text':
      return {
        sql: f.sql,
        ord: 'null::int',
        order: `${k} collate "und-x-icu" nulls last, ${k} nulls last`,
      };
    case 'choice': {
      const position: Record<string, number> = {};
      for (const [i, option] of (f.field?.options ?? []).entries()) {
        if (!Object.hasOwn(position, option.id)) position[option.id] = i + 1;
      }
      params.push(JSON.stringify(position));
      return {
        sql: f.sql,
        ord: `($${params.length}::jsonb ->> ${k})::int`,
        order: `${ord} nulls last, ${k} nulls last`,
      };
    }
    default:
      return { sql: f.sql, ord: 'null::int', order: `${k} nulls last` };
  }
}

const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v));

/**
 * The money entries of a measure; `count` and `sum` are there only when the statement built them
 * (`moneyCounts`, records.md §6.7).
 */
const moneyList = (v: unknown): MoneyTotal[] =>
  ((v ?? []) as { currency: string; amount: unknown; count?: unknown; sum?: unknown }[]).map(
    (e): MoneyTotal => ({
      currency: e.currency,
      amount: num(e.amount),
      ...(e.count !== undefined ? { count: num(e.count) } : {}),
      ...(e.sum !== undefined ? { sum: num(e.sum) } : {}),
    }),
  );

type KeyValue = string | number | boolean | null;

/**
 * The one statement of a totals query. The rows are read once: `p` aggregates them by key and
 * by the currency of every money measure (a row count `n`, per measured field its sum `s<i>`,
 * and for an average the count of rows with a value `n<i>`); with `key.outer` it groups the
 * rows by the finer key and then those groups by the key. `g` is the groups in order, at most
 * one more than `TOTALS_GROUPS_MAX`; money is totalled per currency from `p` and joined to `g`
 * on the key as jsonb (`null` included), which a hash join can use.
 *
 * Every aggregate computed per row costs: a sum needs no count, since it has a value exactly
 * when some row has one (`sum(s<i>) is not null` is `sum(n<i>) > 0`), so `n<i>` is computed
 * only for an average (K3 repair, docs/ARCHITECTURE.md).
 *
 * With `key2` (`thenBy`, never without `key`) the groups are pairs: the second key is the column
 * `k2` beside `k` at every step, the order is that of `k` then that of `k2`, and money is joined
 * on both keys. Without it the text is exactly that of a query of one grouping.
 *
 * With `moneyCounts` (records.md §6.7, design part-14 D9) every money measure counts its rows with
 * a value (`n<i>`, for a sum too), and each per-currency entry carries `count` (`sum(n<i>)`) and,
 * for an average, `sum` (`sum(s<i>)`), so server code can convert an average exactly. Without it
 * the text is exactly that of a query without the option.
 */
function totalsSql(
  base: string,
  key: Key | null,
  measures: Checked[],
  key2: Key | null = null,
  moneyCounts = false,
): string {
  const currencies: string[] = [];
  const partial = ['count(*) as n'];
  const sums = ['coalesce(sum(n), 0) as n'];
  const columns = ['n'];
  for (const [i, m] of measures.entries()) {
    if (!m.f) continue;
    partial.push(`sum(b.v${i}) as s${i}`);
    sums.push(`sum(s${i}) as s${i}`);
    columns.push(`s${i}`);
    if (m.fn === 'avg' || (moneyCounts && m.f.currencySql)) {
      partial.push(`count(b.v${i}) as n${i}`);
      sums.push(`sum(n${i}) as n${i}`);
      columns.push(`n${i}`);
    }
    if (m.f.currencySql) currencies.push(`c${i}`);
  }
  const pair = key !== null && key2 !== null;
  const keys = pair ? ['k', 'k2'] : ['k'];
  const by = [...keys, ...currencies].join(', ');
  const rows = `select ${[by, ...partial].join(', ')} from (${base}) b group by ${by}`;
  const outerKeys = [`${key?.outer ?? 'k'} as k`];
  if (pair) outerKeys.push(`${key2.outer ?? 'k2'} as k2`);
  const p =
    key?.outer || (pair && key2.outer)
      ? `select ${[by, ...columns.map((c) => `sum(${c}) as ${c}`)].join(', ')} from ` +
        `(select ${[...outerKeys, ...currencies, ...columns].join(', ')} from (${rows}) f) q ` +
        `group by ${by}`
      : rows;
  const limit = TOTALS_GROUPS_MAX + 1;
  const order = pair ? `${key.order}, ${key2.order}` : key?.order;
  const ords = key ? [`${key.ord} as ord`] : [];
  if (pair) ords.push(`${key2.ord} as ord2`);
  const g = key
    ? `select x.*, row_number() over (order by ${order}) as rn from ` +
      `(select ${[...keys, ...ords, ...sums].join(', ')} from p group by ${keys.join(', ')}) x ` +
      `order by ${order} limit ${limit}`
    : `select null::text as k, ${sums.join(', ')}, 1 as rn from p`;

  const keyJson = (k: string) => `coalesce(to_jsonb(${k}), 'null'::jsonb)`;
  const out = ['to_jsonb(g.k) as key'];
  if (pair) out.push('to_jsonb(g.k2) as key2');
  const joins: string[] = [];
  for (const [i, m] of measures.entries()) {
    if (!m.f) {
      out.push(`to_jsonb(g.n) as a${i}`);
    } else if (!m.f.currencySql) {
      // Rows without a value are skipped: a sum is 0 then and an average null (§6.7).
      out.push(
        m.fn === 'sum'
          ? `to_jsonb(coalesce(g.s${i}, 0)) as a${i}`
          : `to_jsonb(g.s${i} / nullif(g.n${i}, 0)) as a${i}`,
      );
    } else {
      // Per currency in code order; an average is rounded half away from zero.
      const total = m.fn === 'sum' ? `sum(s${i})` : `round(sum(s${i}) / sum(n${i}))`;
      const some = m.fn === 'sum' ? `sum(s${i}) is not null` : `sum(n${i}) > 0`;
      // The entry's members and the columns behind them; `count` and `sum` only with the option.
      const members = ["'currency', c", "'amount', t"];
      const values = [`${total} as t`];
      if (moneyCounts) {
        members.push("'count', cn");
        values.push(`sum(n${i}) as cn`);
        if (m.fn === 'avg') {
          members.push("'sum', cs");
          values.push(`sum(s${i}) as cs`);
        }
      }
      const entry = `jsonb_build_object(${members.join(', ')})`;
      const columnsOut = values.join(', ');
      out.push(`coalesce(m${i}.list, '[]'::jsonb) as a${i}`);
      if (!pair) {
        joins.push(
          `left join (select kj, jsonb_agg(${entry} ` +
            `order by c collate "C") as list from (select ${keyJson('k')} as kj, c${i} as c, ` +
            `${columnsOut} from p where c${i} is not null group by k, c${i} ` +
            `having ${some}) y group by kj) m${i} on m${i}.kj = ${keyJson('g.k')}`,
        );
        continue;
      }
      // Per pair: the money of each pair of keys, joined on both.
      joins.push(
        `left join (select kj, k2j, jsonb_agg(${entry} ` +
          `order by c collate "C") as list from (select ${keyJson('k')} as kj, ` +
          `${keyJson('k2')} as k2j, c${i} as c, ${columnsOut} from p where c${i} is not null ` +
          `group by k, k2, c${i} having ${some}) y group by kj, k2j) m${i} ` +
          `on m${i}.kj = ${keyJson('g.k')} and m${i}.k2j = ${keyJson('g.k2')}`,
      );
    }
  }
  return (
    `with p as (${p}), g as (${g}) select ${out.join(', ')} from g ${joins.join(' ')} ` +
    'order by g.rn'
  );
}

/**
 * The checked measures and key and the conditions and columns of the base query, with their
 * parameters. Every refusal of §6.7 is thrown here, before any SQL runs. `totals` calls it once
 * before the database is touched and once more inside its read transaction, where the SQL it runs
 * is built (design part-02 2.15); the text of the first call never reaches the database.
 */
function totalsParts(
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
    const values = measures.map((m, i): MeasureValue => {
      if (m.fn === 'count') return cappedValue;
      const v = first?.[`a${i}`];
      if (m.f?.currencySql) return moneyList(v);
      return v === null || v === undefined ? null : num(v);
    });
    const result: TotalsResult = { groups: [{ key: null, values }], truncated: false };
    if (capped) result.capped = true;
    return result;
  }
  const paired = q.thenBy !== undefined;
  const groups: TotalsGroup[] = raw.slice(0, TOTALS_GROUPS_MAX).map((r) => ({
    key: (r.key ?? null) as KeyValue,
    ...(paired ? { key2: (r.key2 ?? null) as KeyValue } : {}),
    values: measures.map((m, i): MeasureValue => {
      const v = r[`a${i}`];
      if (m.fn === 'count') return num(v);
      if (m.f?.currencySql) {
        return moneyList(v);
      }
      return v === null || v === undefined ? null : num(v);
    }),
  }));
  return { groups, truncated: raw.length > TOTALS_GROUPS_MAX };
}
