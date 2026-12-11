// `totals` (docs/contracts/records.md §6.7): counts, sums and averages, optionally grouped by a
// field or by a period of a date field. Field SQL comes from `fieldSql` through `readAccess`.
// A filtered or grouped total on a large type is stopped after a time limit (§6.13, `guard.ts`);
// no index helps a total, so it is never refused and names no field.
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
  type RecordTypeDef,
  TOTALS_GROUPS_MAX,
  type TotalsGroup,
  type TotalsQuery,
  type TotalsResult,
} from '../contract.ts';
import { parseExpr } from '../expr/schema.ts';
import { compileExpr } from '../sql/compile.ts';
import { FieldNotReadyError, readinessOf, withReadiness } from './computed.ts';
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

/**
 * The parallel workers a `totals` statement may use at least (K3, T02BS18). A filtered or grouped
 * total reads every live row of its type; at 2,000,000 rows that scan is bound by the CPU, and
 * PostgreSQL's default of two workers per gather put the K3 grouped total at about 950 ms, against
 * a target of 1,000 ms, in both layouts. Three workers bring it to about 700 ms. Set for the read
 * transaction only, never lowered below the server's own setting, and the server's
 * `max_parallel_workers` still caps the whole; small types are never planned in parallel.
 */
export const TOTALS_PARALLEL_WORKERS = 3;

const PERIODS: readonly string[] = ['day', 'week', 'month', 'quarter', 'year'] satisfies Period[];

const fail = (path: string, code: string) => new ValidationError([{ path, code }]);

/**
 * Resolves a field; an unknown or hidden one is `unknown_field` at `path`, a stored computed
 * field being recalculated `field_not_ready` there.
 */
function resolve(access: ReadAccess, ref: unknown, path: 'groupBy' | 'measures'): FieldSql {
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
  /** The position of a choice option over `k`; `null::int` otherwise. */
  ord: string;
  /** The order of the groups over `k` and `ord`. */
  order: string;
}

function checkGroupBy(access: ReadAccess, groupBy: unknown, params: unknown[]): Key {
  if (typeof groupBy !== 'object' || groupBy === null) throw fail('groupBy', 'unknown_field');
  const { field: ref, period } = groupBy as { field?: unknown; period?: unknown };
  const f = resolve(access, ref, 'groupBy');
  const info = FIELD_TYPES[f.type];
  if (period !== undefined) {
    if (typeof period !== 'string' || !PERIODS.includes(period) || !info.periods) {
      throw fail('groupBy', 'not_groupable');
    }
    // Truncated in UTC for a date-time and as a plain date otherwise: never in the session zone.
    const local =
      info.kind === 'timestamptz' ? `(${f.sql} at time zone 'UTC')` : `(${f.sql})::timestamp`;
    return {
      sql: `date_trunc('${period}', ${local})::date`,
      ord: 'null::int',
      order: 'k nulls last',
    };
  }
  if (!info.groupable || ref === 'id') throw fail('groupBy', 'not_groupable');
  switch (info.class) {
    case 'text':
      return {
        sql: f.sql,
        ord: 'null::int',
        order: 'k collate "und-x-icu" nulls last, k nulls last',
      };
    case 'choice': {
      const position: Record<string, number> = {};
      for (const [i, option] of (f.field?.options ?? []).entries()) {
        if (!Object.hasOwn(position, option.id)) position[option.id] = i + 1;
      }
      params.push(JSON.stringify(position));
      return {
        sql: f.sql,
        ord: `($${params.length}::jsonb ->> k)::int`,
        order: 'ord nulls last, k nulls last',
      };
    }
    default:
      return { sql: f.sql, ord: 'null::int', order: 'k nulls last' };
  }
}

const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v));

const moneyList = (v: unknown): MoneyTotal[] =>
  ((v ?? []) as { currency: string; amount: unknown }[]).map(
    (e): MoneyTotal => ({ currency: e.currency, amount: num(e.amount) }),
  );

type KeyValue = string | number | boolean | null;

/**
 * The one statement of a totals query. The rows are read once: `p` aggregates them by key and
 * by the currency of every money measure (a row count `n`, and per measured field its sum
 * `s<i>` and the count of rows with a value `n<i>`). `g` is the groups in order, at most one
 * more than `TOTALS_GROUPS_MAX`; money is totalled per currency from `p` and joined to `g` on
 * the key as jsonb (`null` included), which a hash join can use.
 */
function totalsSql(base: string, key: Key | null, measures: Checked[]): string {
  const currencies: string[] = [];
  const partial = ['count(*) as n'];
  const sums = ['coalesce(sum(n), 0) as n'];
  for (const [i, m] of measures.entries()) {
    if (!m.f) continue;
    partial.push(`sum(b.v${i}) as s${i}`, `count(b.v${i}) as n${i}`);
    sums.push(`sum(s${i}) as s${i}`, `sum(n${i}) as n${i}`);
    if (m.f.currencySql) currencies.push(`c${i}`);
  }
  const p =
    `select ${['k', ...currencies, ...partial].join(', ')} from (${base}) b ` +
    `group by ${['k', ...currencies].join(', ')}`;
  const limit = TOTALS_GROUPS_MAX + 1;
  const g = key
    ? `select x.*, row_number() over (order by ${key.order}) as rn from ` +
      `(select k, ${key.ord} as ord, ${sums.join(', ')} from p group by k) x ` +
      `order by ${key.order} limit ${limit}`
    : `select null::text as k, ${sums.join(', ')}, 1 as rn from p`;

  const keyJson = (k: string) => `coalesce(to_jsonb(${k}), 'null'::jsonb)`;
  const out = ['to_jsonb(g.k) as key'];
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
      out.push(`coalesce(m${i}.list, '[]'::jsonb) as a${i}`);
      joins.push(
        `left join (select kj, jsonb_agg(jsonb_build_object('currency', c, 'amount', t) ` +
          `order by c collate "C") as list from (select ${keyJson('k')} as kj, c${i} as c, ` +
          `${total} as t from p where c${i} is not null group by k, c${i} ` +
          `having sum(n${i}) > 0) y group by kj) m${i} on m${i}.kj = ${keyJson('g.k')}`,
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
): { measures: Checked[]; key: Key | null; params: unknown[]; where: string[]; columns: string[] } {
  const measures = checkMeasures(access, q.measures);

  const params: unknown[] = [type.id];
  const key = q.groupBy === undefined ? null : checkGroupBy(access, q.groupBy, params);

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
  for (const [i, m] of measures.entries()) {
    if (!m.f) continue;
    columns.push(`${m.f.sql} as v${i}`);
    if (m.f.currencySql) columns.push(`${m.f.currencySql} as c${i}`);
  }
  return { measures, key, params, where, columns };
}

/** records.md §6.7. */
export async function totals(ctx: StoreContext, q: TotalsQuery): Promise<TotalsResult> {
  const type = typeOf(ctx, q?.typeId);
  // The states of the type's stored computed fields are read once, before the query is resolved:
  // a `read` field is unknown here, a stored one being recalculated is `field_not_ready` (§2.4).
  const access = withReadiness(readAccess(ctx, type), await readinessOf(ctx, type));
  // The refusals, before the database is touched; the SQL text of this call is not used.
  const { measures } = totalsParts(ctx, q, type, access);

  // §6.7: a `count` without grouping stops at `COUNT_CAP` unless server code asks for the exact one.
  const capCounts =
    q.groupBy === undefined && q.exactCount !== true && measures.some((m) => m.fn === 'count');
  const exactMeasures = measures.some((m) => m.fn !== 'count');

  const { raw, counted } = await ctx.db.read(async (tx) => {
    await readSettings(tx, { hashGroups: true });
    await tx.query(
      `select set_config('max_parallel_workers_per_gather',
         greatest(current_setting('max_parallel_workers_per_gather')::int, $1::int)::text, true)`,
      [TOTALS_PARALLEL_WORKERS],
    );
    // The statements are built here, in the transaction that runs them.
    const parts = totalsParts(ctx, q, type, access);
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
            totalsSql(base, parts.key, parts.measures),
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
  const groups: TotalsGroup[] = raw.slice(0, TOTALS_GROUPS_MAX).map((r) => ({
    key: (r.key ?? null) as KeyValue,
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
