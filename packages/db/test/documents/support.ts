// Shared by the tests of the document guards (track T15D, docs/design/part-15.md 3.2): what a
// statement answers, the setting of the system's own writes, and the rows most cases start from.
import type { JsonObject, SqlRunner } from '../../src/contract.ts';
import { insertSql } from '../contract/support.ts';
import { tenantRows } from '../tenant-rows.ts';

export const OK = 'ok';

/** What a refused statement answers: the code of a guard (P0001), else the SQLSTATE. */
export function codeOf(e: unknown): string {
  const { code, message } = e as { code?: unknown; message?: unknown };
  return String(code === 'P0001' ? message : (code ?? e));
}

/** Runs a statement in a savepoint of the open transaction: `ok`, or what refused it. */
export async function outcome(
  c: SqlRunner,
  text: string,
  params: readonly unknown[] = [],
): Promise<string> {
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return OK;
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    return codeOf(e);
  }
}

/** Runs a statement that must pass; one that touched no row is an error of the test. */
export async function must(
  c: SqlRunner,
  text: string,
  params: readonly unknown[] = [],
): Promise<void> {
  const rows = await c.query(`${text} returning 1 as done`, params);
  if (rows.length === 0) throw new Error(`no row was touched: ${text}`);
}

/** The setting of the system's own writes, for the rest of the transaction. */
export async function documentWrite(c: SqlRunner, on: boolean): Promise<void> {
  await c.query(`select set_config('erp.document_write', $1, true)`, [on ? 'on' : 'off']);
}

export async function setTenant(c: SqlRunner, tenantId: string): Promise<void> {
  await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
}

/** Inserts a row of schema `tenant` that must pass. */
export async function put(c: SqlRunner, table: string, row: JsonObject): Promise<void> {
  const { text, params } = insertSql(table, row);
  await c.query(text, params);
}

/** What inserting the row answers. */
export function putOutcome(c: SqlRunner, table: string, row: JsonObject): Promise<string> {
  const { text, params } = insertSql(table, row);
  return outcome(c, text, params);
}

/** A new legal entity of the tenant; answers its id. */
export async function newEntity(c: SqlRunner, tenantId: string): Promise<string> {
  const row = tenantRows.legal_entities?.(tenantId).row as JsonObject;
  await put(c, 'legal_entities', row);
  return String(row.id);
}

/** Closes a period of an entity up to and including `through`. */
export function lockPeriod(
  c: SqlRunner,
  tenantId: string,
  entityId: string,
  through: string,
  area = 'sales',
): Promise<void> {
  return put(c, 'period_locks', {
    tenant_id: tenantId,
    legal_entity_id: entityId,
    area,
    locked_through: through,
  });
}
