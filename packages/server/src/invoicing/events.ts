// What a change of the system on an invoice says about the rows it wrote (design part 15, 4.6). The
// system writes of `@erp/records/system` emit nothing and audit nothing: their caller does, in the
// form of the store's own writes, or the stored rollups and the workflows never hear of the rows,
// and `audit.list` cannot cut the values its reader may not see. For the job, the posting, credits
// and payments. Pure, but for the line that tells the assistant.
import { isDeepStrictEqual } from 'node:util';
import type { JsonObject, OutboxEvent } from '@erp/db';
import type { RecordRow } from '@erp/records';
import { registerRecordReaction } from '../assistant/reactions.ts';
import { invoicingReacts } from './reaction.ts';

// The events made here follow from a saved invoice or line.
registerRecordReaction('invoicing.recalc', invoicingReacts);

/** One `record.*` event for each row that differs between two readings of rows of one type. */
export function rowEvents(
  before: readonly RecordRow[],
  after: readonly RecordRow[],
): OutboxEvent[] {
  const event = (action: string, { typeId, id }: RecordRow, version: number): OutboxEvent => ({
    topic: `record.${action}`,
    payload: { typeId, id, version },
  });
  const was = new Map(before.map((row) => [row.id, row]));
  const is = new Set(after.map((row) => row.id));
  return [
    // A delete is a version of its own.
    ...before.flatMap((row) => (is.has(row.id) ? [] : [event('deleted', row, row.version + 1)])),
    ...after.flatMap((row) => {
      const old = was.get(row.id);
      if (old === undefined) return [event('created', row, row.version)];
      return old.version === row.version ? [] : [event('updated', row, row.version)];
    }),
  ];
}

/** The detail of an audit row of the kind `record`: every changed field with both values. */
export function recordDetail(before: RecordRow, after: RecordRow): JsonObject {
  const changes: Record<string, unknown> = {};
  for (const id of new Set([...Object.keys(before.values), ...Object.keys(after.values)])) {
    const pair = [before.values[id] ?? null, after.values[id] ?? null];
    if (!isDeepStrictEqual(pair[0], pair[1])) changes[id] = pair;
  }
  return { typeId: after.typeId, version: after.version, changes } as unknown as JsonObject;
}
