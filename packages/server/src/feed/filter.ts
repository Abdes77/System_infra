// What the change feed tells one caller (docs/design/part-06.md 2.5; docs/contracts/permissions.md
// §5.2): the change log holds which records and subjects changed, never a value, and this file is
// the only reader of those rows that answers a caller. A record type is named only when it is in
// the caller's schema and readable under permissions.md §3.1 as the caller's own store judges it;
// its ids are only those that `getMany` of the caller's own store returned. A type that is not
// readable is not named at all, so the caller does not learn that it changed. Subjects are listed
// when their row is for every member or for the caller alone.
import type { FeedRow } from '@erp/db';
import {
  type AccessPolicy,
  ForbiddenError,
  GET_MANY_IDS_MAX,
  NotFoundError,
  type RecordStore,
  type SchemaView,
} from '@erp/records';

/** The most changed ids of one type passed to `getMany` (permissions.md §5.1). */
export const FEED_IDS_MAX = GET_MANY_IDS_MAX;
/**
 * The reserved subject that asks every browser to re-read everything (a tenant restore writes it,
 * T06AS04b). It is never listed: it makes the answer `all: true`.
 */
export const FEED_ALL_SUBJECT = 'feed.all';

/** Whom the answer is for: the caller's own schema, policy, record store and user id. */
export interface FeedCaller {
  schema: SchemaView;
  policy: AccessPolicy;
  store: RecordStore;
  userId: string;
}

export interface FeedTypeChanges {
  typeId: string;
  ids: string[];
  partial: boolean;
}

export interface VisibleChanges {
  /** Re-read everything (`feed.all` was written for the caller): no type, no subject named. */
  all: boolean;
  types: FeedTypeChanges[];
  subjects: string[];
}

/**
 * Whether the caller may read the type (permissions.md §3.1), as the caller's own store says it:
 * `get` refuses a type that is not readable with `ForbiddenError` before anything of the request
 * is checked, and answers null for an id that is no UUID without reading the database. The policy
 * is looked at first only to skip that call when `read.allow` is not even `true`. Exported for the
 * grounds of stored chat answers (`../ai/grounds.ts`, T13DS04), which judge a type the same way.
 */
export async function readable(
  caller: Pick<FeedCaller, 'policy' | 'store'>,
  typeId: string,
): Promise<boolean> {
  const rule = caller.policy.types[typeId] ?? caller.policy.all;
  if (rule?.read?.allow !== true) return false;
  try {
    await caller.store.get(typeId, '');
    return true;
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof NotFoundError) return false;
    throw error;
  }
}

/**
 * The changes of `rows` the caller may learn. Per record type of the rows that is in the caller's
 * schema and readable: up to `FEED_IDS_MAX` distinct changed ids, in the order they first changed,
 * passed to `getMany` of the caller's store; `ids` are the ids it returned, and `partial` is true
 * when more ids changed or a changed id was not returned (deleted, or not the caller's to see).
 * A row naming a type that is not in the schema (deleted, or only in a draft) names nothing.
 */
export async function visibleChanges(
  rows: readonly FeedRow[],
  caller: FeedCaller,
): Promise<VisibleChanges> {
  const changed = new Map<string, Set<string>>();
  const subjects = new Set<string>();
  let all = false;
  for (const row of rows) {
    if (row.subject !== null) {
      if (row.userId !== null && row.userId !== caller.userId) continue;
      if (row.subject === FEED_ALL_SUBJECT) all = true;
      else subjects.add(row.subject);
      continue;
    }
    if (row.typeId === null || row.recordId === null) continue;
    let ids = changed.get(row.typeId);
    if (!ids) {
      ids = new Set();
      changed.set(row.typeId, ids);
    }
    ids.add(row.recordId);
  }
  if (all) return { all: true, types: [], subjects: [] };

  const inSchema = new Set(caller.schema.types.map((t) => t.id));
  const types: FeedTypeChanges[] = [];
  for (const [typeId, idSet] of changed) {
    if (!inSchema.has(typeId) || !(await readable(caller, typeId))) continue;
    const ids = [...idSet];
    const asked = ids.slice(0, FEED_IDS_MAX);
    const returned = (await caller.store.getMany(typeId, asked)).map((row) => row.id);
    types.push({
      typeId,
      ids: returned,
      partial: ids.length > asked.length || returned.length < asked.length,
    });
  }
  return { all: false, types, subjects: [...subjects].sort() };
}
