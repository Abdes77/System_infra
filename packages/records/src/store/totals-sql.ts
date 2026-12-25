// The statement of a totals query and the reading of its rows (docs/contracts/records.md §6.7), shared
// by the answer over the records (`totals.ts`) and the one over stored totals (`rollup/answer.ts`):
// keys, order, rounding, money lists and limits have one source.
import {
  FIELD_TYPES,
  type FieldSql,
  type MeasureValue,
  type MoneyTotal,
  type Period,
  TOTALS_GROUPS_MAX,
  type TotalsGroup,
  type TotalsResult,
} from '../contract.ts';

/** The SQL of `fieldSql` for a date read from JSON (records.md §5); group 1 is the stored text. */
const JSON_DATE = /^(\(r\.(?:data|extra)->>'[0-9a-f-]{36}'\))::date$/;

/** A measure checked against the type: its function and, for sum and avg, the field SQL. */
export interface Checked {
  fn: 'count' | 'sum' | 'avg';
  f?: FieldSql;
}

/**
 * The group key: `sql` over the row alias `r`; `ord` and `order` over the column `k` of the
 * aggregated rows. The position of a choice option is a function of the key, so it is computed
 * once per group rather than once per row.
 */
export interface Key {
  sql: string;
  /**
   * When set, `sql` is a finer key and this is the group key as SQL over that finer key `k`:
   * the rows are grouped by `sql` first and those groups again by `outer`.
   */
  outer?: string;
  /** The position of a choice option over `k`; `null::int` otherwise. */
  ord: string;
  /** A choice: the option positions, as the JSON text bound to the parameter `ord` names. */
  positions?: string;
  /** The order of the groups over `k` and `ord`. */
  order: string;
}

/**
 * One level of grouping: the path of its refusals, its key column over the aggregated rows and
 * the name of the column of its choice position. The first is `groupBy`; the second, `thenBy`,
 * has its own columns, so a query without `thenBy` keeps its SQL text (K3, docs/KPI_LOG.md).
 */
export interface Level {
  path: 'groupBy' | 'thenBy';
  k: 'k' | 'k2';
  ord: 'ord' | 'ord2';
}
export const GROUP_BY: Level = { path: 'groupBy', k: 'k', ord: 'ord' };
export const THEN_BY: Level = { path: 'thenBy', k: 'k2', ord: 'ord2' };

/** The SQL of `Key.ord` for a choice whose option positions are parameter `$<param>`. */
export const positionSql = (param: number, k: Level['k']): string =>
  `($${param}::jsonb ->> ${k})::int`;

/**
 * The key of a field, or of a period of a date or date-time field, for one level of grouping. The
 * caller has checked that the field may be grouped so. The positions of a choice go to `params`.
 */
export function groupKey(
  f: FieldSql,
  period: Period | undefined,
  params: unknown[],
  level: Level,
): Key {
  const { k, ord } = level;
  const info = FIELD_TYPES[f.type];
  if (period !== undefined) {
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
      const positions = JSON.stringify(position);
      return {
        sql: f.sql,
        ord: positionSql(params.push(positions), k),
        positions,
        order: `${ord} nulls last, ${k} nulls last`,
      };
    }
    default:
      return { sql: f.sql, ord: 'null::int', order: `${k} nulls last` };
  }
}

export const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v));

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
 *
 * With `partialSums` (stored totals, `rollup/answer.ts`) a row of the base stands for many records:
 * its number is the column `n`, and `v<i>` and `n<i>` are the sum and the number of the values of a
 * measure. Only the first level reads them differently; without it the text is as it was.
 */
export function totalsSql(
  base: string,
  key: Key | null,
  measures: Checked[],
  key2: Key | null = null,
  moneyCounts = false,
  partialSums = false,
): string {
  const currencies: string[] = [];
  const partial = [partialSums ? 'sum(b.n) as n' : 'count(*) as n'];
  const sums = ['coalesce(sum(n), 0) as n'];
  const columns = ['n'];
  for (const [i, m] of measures.entries()) {
    if (!m.f) continue;
    partial.push(`sum(b.v${i}) as s${i}`);
    sums.push(`sum(s${i}) as s${i}`);
    columns.push(`s${i}`);
    if (m.fn === 'avg' || (moneyCounts && m.f.currencySql)) {
      partial.push(partialSums ? `sum(b.n${i}) as n${i}` : `count(b.v${i}) as n${i}`);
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

/** The value of a measure from its column `a<i>` of a result row. */
export function measureValue(m: Checked, v: unknown): MeasureValue {
  if (m.fn === 'count') return num(v);
  if (m.f?.currencySql) return moneyList(v);
  return v === null || v === undefined ? null : num(v);
}

/** The result rows of `totalsSql` as groups; `paired` with a second key. */
export function totalsResult(
  raw: readonly Record<string, unknown>[],
  measures: Checked[],
  paired: boolean,
): TotalsResult {
  const groups = raw.slice(0, TOTALS_GROUPS_MAX).map(
    (r): TotalsGroup => ({
      key: (r.key ?? null) as KeyValue,
      ...(paired ? { key2: (r.key2 ?? null) as KeyValue } : {}),
      values: measures.map((m, i) => measureValue(m, r[`a${i}`])),
    }),
  );
  return { groups, truncated: raw.length > TOTALS_GROUPS_MAX };
}
