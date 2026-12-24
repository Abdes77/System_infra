// The businesses staff took out of the place catalogue (`platform.finder_removals`, migration 3902) as
// changes that can be undone (kind `removal`, their subject the id of the row). A place id counts for
// every reader from the commit on; a dataset and its record only from the next import on, which leaves
// that business out. A row that has one of the two is completed by a later call that gives both: a
// change of its own, and its undo leaves the row as it was. Only ids and the reason are stored, never
// what the business is called.
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { catalogueReader } from '@erp/server/finder/catalogue';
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

/** Everything that was given is on the list already. The transaction is of no use. */
export class RemovalExistsError extends Error {
  constructor() {
    super('finder: the business is taken out already');
    this.name = 'RemovalExistsError';
  }
}

/**
 * A part of what was given is on the list, but not so that one row could hold all of it: the record
 * with another place id, the place id with another record, or each in a row of its own.
 */
export class RemovalCannotJoinError extends Error {
  constructor() {
    super('finder: the list has the place id or the record otherwise');
    this.name = 'RemovalCannotJoinError';
  }
}

/** Puts it on the list; the row it completed, as that was, or null for a new row. */
async function insert(tx: SqlRunner, removal: Removal, by: string): Promise<Removal | null> {
  const { id, placeId, source, recordId, reason } = removal;
  try {
    const [row] = await tx.query<{ before: Removal | null }>(
      `select platform_api.finder_removal_add($1::uuid, $2::text, $3::text, $4::text, $5::text,
         $6::uuid) as before`,
      [id, placeId, source, recordId, reason, by],
    );
    return row?.before ?? null;
  } catch (error) {
    const { code, message } = error as { code?: unknown; message?: unknown };
    if (code === 'P0001' && message === 'REMOVAL_EXISTS') throw new RemovalExistsError();
    if (code === 'P0001' && message === 'REMOVAL_CANNOT_JOIN') throw new RemovalCannotJoinError();
    throw error;
  }
}

/**
 * Takes a business out of the catalogue and notes the change, both in `tx`. A row that names it only
 * by its place id or only by its record is completed, and keeps its id and its reason; the reason given
 * now stands in the change. `RemovalExistsError`, `RemovalCannotJoinError`: nothing was written. A
 * malformed one is refused by the table (23514).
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
  const before = await insert(tx, removal, by);
  const after: Removal = before
    ? {
        ...before,
        placeId: before.placeId ?? removal.placeId,
        source: before.source ?? removal.source,
        recordId: before.recordId ?? removal.recordId,
      }
    : removal;
  const change = await noteFinderChange(tx, {
    kind: KIND,
    subject: after.id,
    before,
    after,
    reason,
    by,
  });
  return { id: after.id, change };
}

/** Where a place lies, as the catalogue has it. */
export interface PlacePosition {
  country: string;
  latitude: number;
  longitude: number;
}

/**
 * Whether the release in use has this place there: false when it does not. Null when that is not known:
 * no release is in use, it does not have the country, or its files cannot be read.
 */
export async function isPlaceInUse(
  id: string,
  { country, latitude, longitude }: PlacePosition,
): Promise<boolean | null> {
  try {
    return await catalogueReader().holdsPlace({ id, country, lat: latitude, lng: longitude });
  } catch {
    return null;
  }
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

const isSamePlace = (a: Removal, b: Removal | null): boolean =>
  a.placeId === b?.placeId && a.source === b.source && a.recordId === b.recordId;

/**
 * The line of `FINDER_CHANGE_KINDS`: off the list, on it again with the id and reason it had, or, for a
 * row that was completed, what it named before (and again after).
 */
export const removalChange: FinderChangeKind = {
  permission: 'advertising.manage',
  async undo(tx, { subject, before, after }, by) {
    const back = removalOf(before, subject);
    const present = removalOf(after, subject);
    if (present && back !== undefined && !isSamePlace(present, back)) {
      const [row] = await tx.query<{ done: boolean }>(
        `select platform_api.finder_removal_take_back($1::uuid, $2::text::jsonb, $3::text::jsonb)
           as done`,
        [present.id, JSON.stringify(present), back && JSON.stringify(back)],
      );
      return row?.done ? 'undone' : 'changed_since';
    }
    if (back && present === null) {
      try {
        // Completing a row that came in the meantime is not what was undone.
        return (await insert(tx, back, by)) === null ? 'undone' : 'changed_since';
      } catch (error) {
        if (error instanceof RemovalExistsError || error instanceof RemovalCannotJoinError)
          return 'changed_since';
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
  /**
   * The change that made the row what it is, for `undoFinderChange`: that takes it off the list, or,
   * when it was completed, back to what it named before.
   */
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
              where c.kind = '${KIND}' and c.subject = r.id::text
                and c.after ->> 'placeId' is not distinct from r.place_id
                and c.after ->> 'source' is not distinct from r.source
                and c.after ->> 'recordId' is not distinct from r.record_id
                and c.after is not null
                and not exists (select 1 from platform.finder_changes u where u.undo_of = c.id)
              -- First one that takes it off the list: not the undo of a completion, which would
              -- complete it again.
              order by c.before is not null, c.created_at desc, c.id desc limit 1) as change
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
