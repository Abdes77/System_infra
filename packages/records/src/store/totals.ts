// `totals` (docs/contracts/records.md §6.7): counts, sums and averages, optionally grouped by a
// field or by a period of a date field. Field SQL comes from `fieldSql` through `readAccess`.
import { ValidationError } from '@erp/db';
import {
  ExprError,
  FIELD_TYPES,
  type FieldSql,
  MEASURES_MAX,
  type MeasureValue,
  type MoneyTotal,
  type Period,
  TOTALS_GROUPS_MAX,
  type TotalsGroup,
  type TotalsQuery,
  type TotalsResult,
} from '../contract.ts';
import { parseExpr } from '../expr/schema.ts';
import { compileExpr } from '../sql/compile.ts';
import { type ReadAccess, readAccess, type StoreContext, tableOf, typeOf } from './get.ts';
import { scopeOf } from './list.ts';

const PERIODS: readonly string[] = ['day', 'week', 'month', 'quarter', 'year'] satisfies Period[];

const fail = (path: string, code: string) => new ValidationError([{ path, code }]);

/** Resolves a field; an unknown or hidden one is `unknown_field` at `path`. */
function resolve(access: ReadAccess, ref: unknown, path: string): FieldSql {
  if (typeof ref !== 'string') throw fail(path, 'unknown_field');
  try {
    return access.resolve(ref);
  } catch (e) {
    if (e instanceof ExprError) throw fail(path, e.reason);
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

/** The group key over the row alias `r`, and the order of the groups over `k` and `ord`. */
interface Key {
  sql: string;
  /** Extra column: the position of a choice option; null otherwise. */
  ord: string;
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
        ord: `($${params.length}::jsonb ->> ${f.sql})::int`,
        order: 'ord nulls last, k nulls last',
      };
    }
    default:
      return { sql: f.sql, ord: 'null::int', order: 'k nulls last' };
  }
}

const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v));

type KeyValue = string | number | boolean | null;
type MoneyRow = {
  key: KeyValue;
  currency: string;
  total: unknown;
};

/** records.md §6.7. */
export async function totals(ctx: StoreContext, q: TotalsQuery): Promise<TotalsResult> {
  const type = typeOf(ctx, q?.typeId);
  const access = readAccess(ctx, type);
  const measures = checkMeasures(access, q.measures);

  const params: unknown[] = [type.id];
  const key = q.groupBy === undefined ? null : checkGroupBy(access, q.groupBy, params);

  const where = ['r.type_id = $1::uuid', 'r.deleted_at is null', ...access.conditions(params)];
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

  // The base query: one row per record with the key and the measured values as columns.
  const columns = [`${key ? key.sql : 'null::text'} as k`, `${key ? key.ord : 'null::int'} as ord`];
  for (const [i, m] of measures.entries()) {
    if (!m.f) continue;
    columns.push(`${m.f.sql} as v${i}`);
    if (m.f.currencySql) columns.push(`${m.f.currencySql} as c${i}`);
  }
  const base = `select ${columns.join(', ')} from ${tableOf(type)} r where ${where.join(' and ')}`;
  const order = key?.order ?? 'k';

  // Money is aggregated per currency by a query of its own below; here it is only a placeholder.
  const aggs = measures.map((m, i) => {
    if (m.fn === 'count') return 'to_jsonb(count(*))';
    if (m.f?.currencySql) return 'to_jsonb(count(*))';
    return m.fn === 'sum' ? `to_jsonb(coalesce(sum(v${i}), 0))` : `to_jsonb(avg(v${i}))`;
  });
  const select = aggs.map((a, i) => `${a} as a${i}`).join(', ');
  const limit = TOTALS_GROUPS_MAX + 1;
  const groupsText = key
    ? `select to_jsonb(k) as key, ${select} from (${base}) b group by k, ord order by ${order} limit ${limit}`
    : `select null::jsonb as key, ${select} from (${base}) b`;

  return ctx.db.read(async (tx) => {
    const raw = await tx.query<Record<string, unknown>>(groupsText, params);
    const truncated = raw.length > TOTALS_GROUPS_MAX;
    const groups: TotalsGroup[] = raw.slice(0, TOTALS_GROUPS_MAX).map((r) => ({
      key: (r.key ?? null) as KeyValue,
      values: measures.map((m, i): MeasureValue => {
        const v = r[`a${i}`];
        if (m.fn === 'count') return num(v);
        if (m.f?.currencySql) return [];
        return v === null || v === undefined ? null : num(v);
      }),
    }));

    for (const [i, m] of measures.entries()) {
      if (!m.f?.currencySql) continue;
      const total = m.fn === 'sum' ? `sum(b.v${i})` : `round(avg(b.v${i}))`;
      const present = `b.v${i} is not null and b.c${i} is not null`;
      const text = key
        ? `with b as (${base}), g as (select k, ord from b group by k, ord order by ${order} limit ${limit}) ` +
          `select to_jsonb(b.k) as key, b.c${i} as currency, to_jsonb(${total}) as total ` +
          `from b join g on b.k is not distinct from g.k where ${present} ` +
          `group by b.k, b.c${i} order by b.c${i} collate "C"`
        : `with b as (${base}) select null::jsonb as key, b.c${i} as currency, to_jsonb(${total}) as total ` +
          `from b where ${present} group by b.c${i} order by b.c${i} collate "C"`;
      const byKey = new Map<string, MoneyTotal[]>();
      for (const row of await tx.query<MoneyRow>(text, params)) {
        const id = JSON.stringify(row.key ?? null);
        const list = byKey.get(id) ?? [];
        list.push({ currency: row.currency, amount: num(row.total) });
        byKey.set(id, list);
      }
      for (const g of groups) g.values[i] = byKey.get(JSON.stringify(g.key)) ?? [];
    }
    return { groups, truncated };
  });
}
