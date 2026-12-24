// The businesses staff took out of the place catalogue (`platform.finder_removals`, migration 3902) as
// a change that can be undone (kind `removal`, its subject the id of the row). A place id counts for
// every reader from the commit on; a dataset and its record only from the next import on, which leaves
// that business out. Only ids and the reason are stored, never what the business is called.
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { storableText } from '../audit.ts';
import { FinderCursorError } from './cursor.ts';
import { noteFinderChange } from './note.ts';
import type { FinderChangeKind } from './types.ts';

const KIND = 'removal';

/** Which business: its id in the open data, or the dataset and its id there, or all three. */
export interface RemovedPlace {
  placeId: string | null;
  source: string | null;
  recordId: string | null;
}

/** The value as the record of the changes holds it. */
interface Removal extends RemovedPlace {
  id: string;
  reason: string;
}

/** The place, or the record of the dataset, is on the list already. The transaction is of no use. */
export class RemovalExistsError extends Error {
  constructor() {
    super('finder: the business is taken out already');
    this.name = 'RemovalExistsError';
  }
}

async function insert(tx: SqlRunner, removal: Removal, by: string): Promise<void> {
  const { id, placeId, source, recordId, reason } = removal;
  try {
    await tx.query(
      `select platform_api.finder_removal_add($1::uuid, $2::text, $3::text, $4::text, $5::text,
         $6::uuid)`,
      [id, placeId, source, recordId, reason, by],
    );
  } catch (error) {
    const { code, message } = error as { code?: unknown; message?: unknown };
    if (code === 'P0001' && message === 'REMOVAL_EXISTS') throw new RemovalExistsError();
    throw error;
  }
}

/**
 * Takes a business out of the catalogue and notes the change, both in `tx`. `RemovalExistsError` when
 * it is out already; a malformed one is refused by the table (23514).
 */
export async function addRemoval(
  tx: SqlRunner,
  { by, reason, ...place }: RemovedPlace & { reason: string; by: string },
): Promise<{ id: string; change: string }> {
  const removal: Removal = {
    id: newId(),
    placeId: place.placeId,
    source: place.source,
    recordId: place.recordId,
    reason: storableText(reason),
  };
  await insert(tx, removal, by);
  const change = await noteFinderChange(tx, {
    kind: KIND,
    subject: removal.id,
    before: null,
    after: removal,
    reason,
    by,
  });
  return { id: removal.id, change };
}

/** Such a value, null for no value; undefined for anything else. */
function removalOf(value: unknown, subject: string): Removal | null | undefined {
  if (value === null) return null;
  const { id, placeId, source, recordId, reason } = (value ?? {}) as Record<string, unknown>;
  const isText = (one: unknown): one is string | null => one === null || typeof one === 'string';
  if (id !== subject || typeof reason !== 'string') return undefined;
  if (!isText(placeId) || !isText(source) || !isText(recordId)) return undefined;
  return { id: subject, placeId, source, recordId, reason };
}

/** The line of `FINDER_CHANGE_KINDS`: off the list, or on it again with the id and reason it had. */
export const removalChange: FinderChangeKind = {
  permission: 'advertising.manage',
  async undo(tx, { subject, before, after }, by) {
    const back = removalOf(before, subject);
    const present = removalOf(after, subject);
    if (present && back === null) {
      const [row] = await tx.query<{ gone: boolean }>(
        'select platform_api.finder_removal_take_back($1::uuid) as gone',
        [present.id],
      );
      return row?.gone ? 'undone' : 'changed_since';
    }
    if (back && present === null) {
      try {
        await insert(tx, back, by);
        return 'undone';
      } catch (error) {
        if (error instanceof RemovalExistsError) return 'changed_since';
        throw error;
      }
    }
    return 'not_undoable';
  },
};

export interface FinderRemovalRow extends Removal {
  /** The staff id. */
  by: string;
  /** ISO 8601 in UTC. */
  at: string;
  /** The change that put it on the list: what `undoFinderChange` takes. */
  change: string | null;
}

/** Microseconds since 1970 and the id of the last row shown: rows leave the list, so an id is not enough. */
const CURSOR = /^(\d{1,16})_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;

/** The list, newest first, `limit` a page; `next` is the cursor of the page after it, or null. */
export async function listRemovals(q: {
  cursor: string | null;
  limit: number;
}): Promise<{ removals: FinderRemovalRow[]; next: string | null }> {
  const from = q.cursor === null ? null : CURSOR.exec(q.cursor);
  if (q.cursor !== null && !from) throw new FinderCursorError();
  const rows = await authDb('admin').query<{
    id: string;
    place_id: string | null;
    source: string | null;
    record_id: string | null;
    reason: string;
    by: string;
    at: Date;
    micros: string;
    change: string | null;
  }>(
    `select r.id, r.place_id, r.source, r.record_id, r.reason, r.by, r.at,
            (extract(epoch from r.at) * 1000000)::int8::text as micros,
            (select c.id from platform.finder_changes c
              where c.kind = '${KIND}' and c.subject = r.id::text and c.after is not null
              order by c.created_at desc, c.id desc limit 1) as change
       from platform.finder_removals r
      where $1::int8 is null
         or (r.at, r.id) < ('epoch'::timestamptz + $1::int8 * interval '1 microsecond', $2::uuid)
      order by r.at desc, r.id desc
      limit $3::int`,
    [from?.[1] ?? null, from?.[2] ?? null, q.limit + 1],
  );
  const page = rows.slice(0, q.limit);
  const last = page.at(-1);
  return {
    removals: page.map((r) => ({
      id: r.id,
      placeId: r.place_id,
      source: r.source,
      recordId: r.record_id,
      reason: r.reason,
      by: r.by,
      at: r.at.toISOString(),
      change: r.change,
    })),
    next: rows.length > q.limit && last ? `${last.micros}_${last.id}` : null,
  };
}
