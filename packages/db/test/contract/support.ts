// Shared by the frozen tests of this folder. Frozen with them.
import type { DbRole, DbTarget, JsonObject, SqlRunner } from '../../src/contract.ts';
import { withConn } from '../../src/testing.ts';

/** SQLSTATE insufficient_privilege: a missing grant and a row-level security violation alike. */
export const DENIED = '42501';

const ident = (name: string): string => {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`not a plain identifier: ${name}`);
  return `"${name}"`;
};
export const tbl = (table: string): string => `"tenant".${ident(table)}`;

/** The row as one JSON parameter, cast per column by PostgreSQL. */
const asRecord = (table: string): string => `jsonb_populate_record(null::${tbl(table)}, $1::jsonb)`;

/** Inserts a row of packages/db/test/tenant-rows.ts. */
export function insertSql(table: string, row: JsonObject): { text: string; params: string[] } {
  const cols = Object.keys(row).map(ident).join(', ');
  return {
    text: `insert into ${tbl(table)} (${cols}) select ${cols} from ${asRecord(table)}`,
    params: [JSON.stringify(row)],
  };
}

/** A condition that picks, by primary key, the row given as $1. The table alias is `t`. */
export function sameRow(table: string, key: string[]): string {
  const on = key.map((c) => `r.${ident(c)} = t.${ident(c)}`).join(' and ');
  return `exists (select 1 from ${asRecord(table)} r where ${on})`;
}

/** One transaction as `role`, with the tenant set (null: not set); rolled back unless `commit`. */
export function inTenant<T>(
  role: DbRole,
  target: DbTarget,
  tenantId: string | null,
  fn: (conn: SqlRunner) => Promise<T>,
  commit = false,
): Promise<T> {
  return withConn(role, target, async (conn) => {
    await conn.query('begin');
    if (tenantId !== null) {
      await conn.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    }
    const out = await fn(conn);
    await conn.query(commit ? 'commit' : 'rollback');
    return out;
  });
}

/**
 * Runs a statement in a savepoint of the open transaction. Answers the `n` of its first row
 * (statements here are `select count(*)::int as n …`), or the SQLSTATE it failed with.
 */
export async function countOrCode(
  conn: SqlRunner,
  text: string,
  params: readonly unknown[] = [],
): Promise<number | string> {
  await conn.query('savepoint attempt');
  try {
    const rows = await conn.query(text, params);
    await conn.query('release savepoint attempt');
    return Number(rows[0]?.n);
  } catch (e) {
    await conn.query('rollback to savepoint attempt');
    return String((e as { code?: unknown }).code ?? e);
  }
}
