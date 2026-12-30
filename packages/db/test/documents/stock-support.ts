// The rows of stock moves the tests of the stock tables start from (migration 1601,
// docs/design/part-16.md 3.1), written as raw SQL: what `support.ts` has for invoices.
import type { JsonObject, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { tenantRows } from '../tenant-rows.ts';
import { DAY, documentWrite, fullRow, must, outcome, put } from './support.ts';

/** Values the checks of the stock tables take, where `sampleValue` has one of an invoice. */
export const MOVE_VALUES: JsonObject = { kind: 'issue', reason: 'sale' };

/** A new row of a stock table from its factory, `over` on top. */
export const stockRow = (table: string, tenantId: string, over: JsonObject = {}): JsonObject => {
  const made = tenantRows[table]?.(tenantId);
  if (!made) throw new Error(`no row factory for ${table}`);
  return { ...(made.row as JsonObject), ...over };
};

/** A draft move that a user could have written; answers its id. */
export async function draftMove(
  c: SqlRunner,
  tenantId: string,
  over: JsonObject = {},
): Promise<string> {
  const row = stockRow('rt_stock_move', tenantId, { move_date: DAY, ...over });
  await put(c, 'rt_stock_move', row);
  return String(row.id);
}

/** A line of the move that a user could have written; answers its id. */
export async function draftMoveLine(
  c: SqlRunner,
  tenantId: string,
  moveId: string,
  over: JsonObject = {},
): Promise<string> {
  const row = stockRow('rt_stock_move_line', tenantId, { move_id: moveId, ...over });
  await put(c, 'rt_stock_move_line', row);
  return String(row.id);
}

/**
 * What posting the draft as the system does answers: the entity of its warehouse, its number and
 * its time are written with the status. It leaves the setting off.
 */
export async function postMoveOutcome(
  c: SqlRunner,
  id: string,
  entityId: string,
  number = `M-${newId()}`,
): Promise<string> {
  await documentWrite(c, true);
  const got = await outcome(
    c,
    `update tenant.rt_stock_move set status = 'posted', number = $2, posted_at = now(),
            legal_entity_id = $3::uuid where id = $1::uuid`,
    [id, number, entityId],
  );
  await documentWrite(c, false);
  return got;
}

export interface MoveIds {
  move: string;
  line: string;
}

/**
 * A move with a line, a value in every column, posted (and reversed) by the steps of the system.
 * It leaves the setting off; `over` are values of the move.
 */
export async function closedMove(
  c: SqlRunner,
  tenantId: string,
  entityId: string,
  state: 'posted' | 'reversed' = 'posted',
  over: JsonObject = {},
): Promise<MoveIds> {
  await documentWrite(c, true);
  const move = await fullRow(c, 'rt_stock_move', tenantId, {
    ...MOVE_VALUES,
    legal_entity_id: entityId,
    status: 'draft',
    number: `M-${newId()}`,
    source_id: newId(),
    ...over,
  });
  await put(c, 'rt_stock_move', move);
  const line = await fullRow(c, 'rt_stock_move_line', tenantId, { move_id: move.id as string });
  await put(c, 'rt_stock_move_line', line);
  for (const status of state === 'posted' ? ['posted'] : ['posted', 'reversed']) {
    await must(c, 'update tenant.rt_stock_move set status = $2 where id = $1::uuid', [
      move.id,
      status,
    ]);
  }
  await documentWrite(c, false);
  return { move: String(move.id), line: String(line.id) };
}
