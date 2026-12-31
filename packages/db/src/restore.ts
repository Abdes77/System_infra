// The stage of a tenant restore (docs/design/part-38.md §3.2, §4.3; track TRST1): one call of an
// owner function of the tenant's database each, as the role its reach answers, as
// `purgeTenantData`. The functions check the table, the columns and the tenant of every row
// themselves (design 2.5); the rows travel as JSON text cast to `jsonb` in SQL and are never parsed
// here, so big integers, numerics, microseconds and bytes keep their exact value.
import { tenantReachPool } from './tenant-db.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(fn: string, name: string, value: unknown): asserts value is string {
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw new TypeError(`${fn}: the ${name} must be a UUID`);
  }
}

/**
 * Stages one page of rows of `table` (a table of schema `tenant`, unqualified) for the run:
 * `rowsJson` is the JSON text of an array of rows (`to_jsonb` of each), `columns` the snapshot's
 * columns of the table in order. A page put again (same run, table and `seq`) replaces itself.
 * Answers the number of rows of the page. Refusals are errors with SQLSTATE `P0001` and the
 * code as the whole message: `invalid_table` (also a table the rule `tenant_fn.rule_of_restore`
 * refuses: one erp_admin may not write itself and no restore needs), `invalid_column`,
 * `wrong_tenant`, `invalid_argument`.
 */
export async function restoreStagePut(
  tenantId: string,
  runId: string,
  table: string,
  seq: number,
  columns: readonly string[],
  rowsJson: string,
): Promise<number> {
  const fn = 'restoreStagePut';
  assertUuid(fn, 'tenant id', tenantId);
  assertUuid(fn, 'run id', runId);
  if (typeof table !== 'string') throw new TypeError(`${fn}: the table must be a string`);
  if (!Number.isSafeInteger(seq) || seq < 0 || seq > 2_147_483_647) {
    throw new TypeError(`${fn}: the page number must be a whole number from 0`);
  }
  if (!Array.isArray(columns) || !columns.every((c) => typeof c === 'string')) {
    throw new TypeError(`${fn}: the columns must be a list of names`);
  }
  if (typeof rowsJson !== 'string') throw new TypeError(`${fn}: the rows must be JSON text`);
  const pool = await tenantReachPool(tenantId);
  const [row] = await pool.unsafe(
    `select tenant_fn.restore_stage_put($1::uuid, $2::uuid, $3::text, $4::int4, $5::text[],
       $6::text::jsonb) as n`,
    [tenantId, runId, table, seq, [...columns], rowsJson],
  );
  return Number(row?.n);
}

/** Deletes every staged page of the run; answers the number of pages deleted. */
export async function restoreStageClear(tenantId: string, runId: string): Promise<number> {
  const fn = 'restoreStageClear';
  assertUuid(fn, 'tenant id', tenantId);
  assertUuid(fn, 'run id', runId);
  const pool = await tenantReachPool(tenantId);
  const [row] = await pool.unsafe('select tenant_fn.restore_stage_clear($1::uuid, $2::uuid) as n', [
    tenantId,
    runId,
  ]);
  return Number(row?.n);
}

/**
 * The swap, run inside the swap's `commitChange` (TRST1S06) on the tenant's transaction:
 * `$1` the tenant id, `$2` the run id, `$3` the tables to replace (`text[]`), `$4` the merged
 * tables as JSON text (`{ "<table>": ["<column>", ...] }`). Its one row's `result` is
 * `{ "<table>": { "deleted": n, "inserted": n } }`. A table the rule only compares
 * (`storage_state`) or leaves alone is never written and answers zero for both. Refusals as
 * `restoreStagePut`, and `stage_missing` (a table without a staged page of the run) and
 * `changed_since:<table>` (the staged rows of a compared table are not the live ones), both before
 * anything is deleted, and `foreign_key_blocked`.
 */
export const RESTORE_SWAP_SQL =
  'select tenant_fn.restore_swap($1::uuid, $2::uuid, $3::text[], $4::text::jsonb) as result';
