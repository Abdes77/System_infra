// A totals query answered from stored totals (docs/design/part-32.md 2.5, 2.10, track TS9B): the
// plan of `matchRollup` as a base of partial sums for the statement of a live answer (`totalsSql`).
//
// Everything that decides what the caller may see is in the plan: the matcher reduced the read rule
// and the filter to its sets and buckets, or gave no plan. So nothing of the plan may be left out
// here. The caller has set the read settings of its transaction (`readSettings`, `../get.ts`).
import type { TenantReadTx } from '@erp/db';
import {
  FIELD_TYPES,
  type FieldSql,
  type RecordTypeDef,
  type TotalsQuery,
  type TotalsResult,
} from '../../contract.ts';
import type { RollupPlan, SetValue } from '../../rollup/types.ts';
import { fieldSql } from '../../sql/field-sql.ts';
import {
  type Checked,
  GROUP_BY,
  type Key,
  type Level,
  positionSql,
  THEN_BY,
  totalsResult,
  totalsSql,
} from '../totals-sql.ts';
import { storedRollups } from './maintain.ts';

/** The bucket as a UTC date and time; null for the records without a date. */
const BUCKET = `(nullif(t.bucket, '-infinity') at time zone 'UTC')`;

/**
 * The SQL type of a dimension. Never a type with a fixed scale: the stored keys keep that of the
 * record (`1` and `1.0` are two rows and one group, as live).
 */
function dimensionSql(type: RecordTypeDef, plan: RollupPlan, dim: 1 | 2 | 3 | 4): string {
  const ref = plan.rollup.dims[dim - 1];
  if (ref === undefined)
    throw new Error('stored totals: the plan names no dimension of its rollup');
  return `(t.k${dim} #>> '{}')::${FIELD_TYPES[fieldSql(type, ref).type].kind}`;
}

/**
 * A value of a set as the JSON text of a stored key. Half a surrogate pair is no JSON in PostgreSQL;
 * the live query sends it as U+FFFD, and so does this.
 */
const keyJson = (v: SetValue): string =>
  JSON.stringify(typeof v === 'string' ? Buffer.from(v).toString() : v);

/** The base of `totalsSql` over the stored rows of the plan; its parameters go to `params`. */
function storedBase(
  plan: RollupPlan,
  measures: readonly Checked[],
  keys: readonly string[],
  params: unknown[],
): string {
  const bind = (value: unknown) => `$${params.push(value)}`;
  const where = [
    `t.tenant_id = $1::uuid`,
    `t.rollup_id = ${bind(plan.rollup.id)}::uuid`,
    ...plan.dimSets.map(
      ({ dim, values }) => `t.k${dim} = any(${bind(values.map(keyJson))}::text[]::jsonb[])`,
    ),
  ];
  if (plan.buckets) {
    const { from, to, days } = plan.buckets;
    // A record without a date is in no range, also not in one that is open on both sides.
    where.push(`t.bucket > '-infinity'`);
    if (from !== undefined) where.push(`t.bucket >= ${bind(from)}::text::timestamptz`);
    if (to !== undefined) where.push(`t.bucket < ${bind(to)}::text::timestamptz`);
    if (days) where.push(`t.bucket = any(${bind(days)}::text[]::timestamptz[])`);
  }
  if (plan.empty) where.push('false');

  // Per measure with a field: the stored amounts by currency, and whether it is money.
  const fields = measures.flatMap((m, i) => {
    const ref = plan.measures[i]?.field;
    if (!m.f) return [];
    if (ref === undefined) throw new Error('stored totals: the plan has other measures');
    return [{ i, f: m.f, amounts: `(t.v -> ${bind(ref)}::text)` }];
  });
  type Field = (typeof fields)[number];
  const isMoney = (f: FieldSql) => f.currencySql !== undefined;
  // One line of the base: the values of the measures `own` and nothing for the others.
  const line = (n: string, own: (field: Field) => { v: string; n: string; c?: string } | null) =>
    [
      `${n} as n`,
      ...fields.flatMap((field) => {
        const x = own(field) ?? { v: 'null::numeric', n: 'null::numeric' };
        const c = x.c ?? 'null::text';
        return [
          `${x.v} as v${field.i}`,
          `${x.n} as n${field.i}`,
          ...(isMoney(field.f) ? [`${c} as c${field.i}`] : []),
        ];
      }),
    ].join(', ');
  const numbers = line('t.n', ({ f, amounts }) =>
    isMoney(f)
      ? null
      : {
          v: `(${amounts} -> '' ->> 0)::numeric`,
          n: `(${amounts} -> '' ->> 1)::numeric`,
        },
  );
  const stored = 'tenant.totals_rollup_rows t';
  const rows = where.join(' and ');
  const money = fields.filter((field) => isMoney(field.f));
  if (money.length === 0)
    return `select ${[...keys, numbers].join(', ')} from ${stored} where ${rows}`;
  // An amount without a currency (`''`) is in no money list, as live.
  const perCurrency = money.map(({ i, amounts }) => {
    const values = line('0::bigint', (field) =>
      field.i === i
        ? { v: '(e.value ->> 0)::numeric', n: '(e.value ->> 1)::numeric', c: 'e.key' }
        : null,
    );
    return `select ${values} from jsonb_each(${amounts}) e where e.key <> ''`;
  });
  return (
    `select ${[...keys, 'x.*'].join(', ')} from ${stored} cross join lateral ` +
    `(select ${numbers} union all ${perCurrency.join(' union all ')}) x where ${rows}`
  );
}

/**
 * The answer to `query` from the stored rows of `plan`, by the statement of the live answer:
 * `measures`, `key` and `key2` are those of the live query. A count is exact, never `capped`, and
 * no `computedAt` is set. Null when the rollup is not `live` once the statement has run: its rows
 * may be half deleted. A rollup never becomes live again, so one that is live then was live while
 * its rows were read.
 */
export async function answerFromRollup(
  tx: TenantReadTx,
  input: {
    plan: RollupPlan;
    type: RecordTypeDef;
    query: TotalsQuery;
    measures: Checked[];
    key: Key | null;
    key2: Key | null;
  },
): Promise<TotalsResult | null> {
  const { plan, type, query, measures } = input;
  const params: unknown[] = [tx.tenantId];
  /** The live key over the stored rows; the positions of a choice are bound again. */
  const over = (key: Key | null, at: 0 | 1, level: Level): Key | null => {
    if (key === null) return null;
    const group = plan.groups[at];
    if (!group) throw new Error('stored totals: the plan has fewer group keys than the query');
    let sql: string;
    if ('dim' in group) sql = dimensionSql(type, plan, group.dim);
    else if (group.bucket === 'day-key') sql = `${BUCKET}::date`;
    else sql = `date_trunc('${group.bucket}', ${BUCKET})::date`;
    const ord =
      key.positions === undefined ? key.ord : positionSql(params.push(key.positions), level.k);
    return { sql, ord, order: key.order };
  };
  const key = over(input.key, 0, GROUP_BY);
  const key2 = over(input.key2, 1, THEN_BY);
  const keys = [`${key?.sql ?? 'null::text'} as k`, ...(key2 ? [`${key2.sql} as k2`] : [])];
  const base = storedBase(plan, measures, keys, params);
  const raw = await tx.query<Record<string, unknown>>(
    totalsSql(base, key, measures, key2, query.moneyCounts === true, true),
    params,
  );
  const live = await storedRollups(tx, { ids: [plan.rollup.id], states: ['live'] });
  return live.length === 0 ? null : totalsResult(raw, measures, key2 !== null);
}
