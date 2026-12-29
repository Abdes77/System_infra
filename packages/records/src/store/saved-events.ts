// The events of record writes that the record store did not make itself: a change that writes rows as
// the system (`@erp/records/system`) must emit them for every row (the head of ./documents.ts).
import type { OutboxEvent } from '@erp/db';

/** One `record.created`, `record.updated` or `record.deleted` per row of the type `typeId`. */
export function savedEvents(
  kind: 'created' | 'updated' | 'deleted',
  typeId: string,
  rows: readonly { id: string; version: number }[],
): OutboxEvent[] {
  return rows.map(({ id, version }) => ({
    topic: `record.${kind}`,
    payload: { typeId, id, version },
  }));
}
