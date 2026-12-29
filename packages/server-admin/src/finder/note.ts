// The writer of the platform's record of changes, in a module of its own: a kind's file notes its
// changes with it, and `changes.ts` reads the kinds, so the two would import each other.
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { storableJson, storableText } from '../audit.ts';
import type { FinderChange } from './types.ts';

/** `value` as the text of a `jsonb` column; SQL null for no value (never the JSON value null). */
const jsonText = (value: unknown): string | null =>
  value === null || value === undefined ? null : storableJson(JSON.stringify(value));

/**
 * Writes the row of a change; answers its id. `tx` is the transaction of the change itself, so that
 * neither is ever there without the other. A malformed change is refused by the table (23514).
 */
export async function noteFinderChange(tx: SqlRunner, change: FinderChange): Promise<string> {
  const id = newId();
  await tx.query(
    `insert into platform.finder_changes (id, kind, subject, before, after, reason, by)
     values ($1::uuid, $2::text, $3::text, $4::text::jsonb, $5::text::jsonb, $6::text, $7::uuid)`,
    [
      id,
      change.kind,
      change.subject,
      jsonText(change.before),
      jsonText(change.after),
      storableText(change.reason),
      change.by,
    ],
  );
  return id;
}
