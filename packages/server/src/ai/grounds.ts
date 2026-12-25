// The grounds of a chat answer (docs/design/part-13.md §2.24, §4.3; track T13D): the ids of the
// records the tools returned while the answer was made, by record type. A stored answer is shown
// again only after the reader's store returned all of them again (T13DS04), so the loop notes
// every row `list_records` gave the model, and the records behind every `totals` call
// (`recordsBehind`, T13DS09): a group key can be a record's name, and a total filtered down to one
// record is that record's value. `collectGrounds` is pure; `checkGrounds` and `recordsBehind` read
// through the caller's own record store.
import {
  type AccessPolicy,
  ExprError,
  ForbiddenError,
  GET_MANY_IDS_MAX,
  LIST_LIMIT_MAX,
  NotFoundError,
  QueryLimitError,
  type RecordStore,
  type TotalsQuery,
  ValidationError,
} from '@erp/records';
import { readable } from '../feed/filter.ts';
import { MAX_GROUNDS } from './history.ts';

/** Record ids by record type id, each list distinct and in the order the rows were first read. */
export type Grounds = Record<string, string[]>;

export interface GroundsCollector {
  /** Notes rows the model was given; an id already noted counts once. */
  add(rows: readonly { typeId: string; id: string }[]): void;
  /** The model was given data of records that cannot all be noted: the answer has overflowed. */
  markOverflow(): void;
  /** Whether `rows` can all be noted without an overflow (false once it has overflowed). */
  fits(rows: readonly { typeId: string; id: string }[]): boolean;
  /** The ids noted so far, and whether more distinct ids than `max` were read. */
  result(): { grounds: Grounds; overflow: boolean };
}

/**
 * Collects the grounds of one answer: at most `max` distinct ids in all (200, `MAX_GROUNDS`); the
 * first id past that is not kept and sets `overflow`, so the stored answer is withheld later.
 */
export function collectGrounds(max: number = MAX_GROUNDS): GroundsCollector {
  const byType = new Map<string, Set<string>>();
  let count = 0;
  let overflow = false;
  return {
    add(rows) {
      for (const row of rows) {
        const ids = byType.get(row.typeId);
        if (ids?.has(row.id)) continue;
        if (count >= max) {
          overflow = true;
          continue;
        }
        if (ids) ids.add(row.id);
        else byType.set(row.typeId, new Set([row.id]));
        count += 1;
      }
    },
    markOverflow() {
      overflow = true;
    },
    fits(rows) {
      const added = new Set<string>();
      for (const row of rows) {
        if (!byType.get(row.typeId)?.has(row.id)) added.add(JSON.stringify([row.typeId, row.id]));
      }
      return !overflow && count + added.size <= max;
    },
    result() {
      return {
        grounds: Object.fromEntries([...byType].map(([typeId, ids]) => [typeId, [...ids]])),
        overflow,
      };
    },
  };
}

/**
 * The records a `totals` query is computed from, read through the caller's own store with the
 * query's own filter (T13DS09); null when they cannot all be noted: more than one page of
 * `LIST_LIMIT_MAX` (200, as many ids as the grounds keep), or the store refused the list (a guarded
 * filter on a large type, records.md §6.13). The caller then marks the overflow. Called before
 * the total is computed: a record that leaves the caller's reach in between is noted, not missed.
 */
export async function recordsBehind(
  store: Pick<RecordStore, 'list'>,
  query: Pick<TotalsQuery, 'typeId' | 'filter' | 'scope'>,
): Promise<{ typeId: string; id: string }[] | null> {
  try {
    const page = await store.list({
      typeId: query.typeId,
      ...(query.filter === undefined ? {} : { filter: query.filter }),
      ...(query.scope === undefined ? {} : { scope: query.scope }),
      limit: LIST_LIMIT_MAX,
    });
    return page.nextCursor === null ? page.rows : null;
  } catch (error) {
    const refused =
      error instanceof ForbiddenError ||
      error instanceof NotFoundError ||
      error instanceof ValidationError ||
      error instanceof ExprError ||
      error instanceof QueryLimitError;
    if (refused) return null;
    throw error;
  }
}

/** Whose reading the grounds are checked against: the caller's policy and own record store. */
export interface GroundsReader {
  policy: AccessPolicy;
  store: RecordStore;
}

/**
 * What one request learnt of the grounds it checked, by type: whether the type is readable, and
 * per id asked whether the store returned it. Kept for the one request only (the messages of one
 * conversation share most of their ids), never between requests.
 */
export type GroundsMemo = Map<string, { readable: boolean; ids: Map<string, boolean> }>;

/**
 * Whether every id of `grounds` comes back from the reader's own store (§2.24, T13D case 3). A
 * type is judged as the change feed judges it (`readable` of `../feed/filter.ts`: the policy, then
 * the store itself); its ids go through `getMany` in slices of at most `GET_MANY_IDS_MAX`, as
 * `accessOf` of `../notifications/render.ts` passes ids. A type the store refuses or no longer knows
 * (`ForbiddenError`, `NotFoundError`), or one id not returned, makes the answer false. Empty grounds
 * are true: the answer drew on no record (`recordsBehind` notes those of its totals).
 */
export async function checkGrounds(
  reader: GroundsReader,
  grounds: Grounds,
  memo: GroundsMemo = new Map(),
): Promise<boolean> {
  for (const [typeId, ids] of Object.entries(grounds)) {
    if (ids.length === 0) continue;
    let known = memo.get(typeId);
    if (!known) {
      known = { readable: await readable(reader, typeId), ids: new Map() };
      memo.set(typeId, known);
    }
    if (!known.readable) return false;
    const seen = known.ids;
    if (ids.some((id) => seen.get(id) === false)) return false;
    const asked = [...new Set(ids.filter((id) => !seen.has(id)))];
    for (let at = 0; at < asked.length; at += GET_MANY_IDS_MAX) {
      const slice = asked.slice(at, at + GET_MANY_IDS_MAX);
      let returned: Set<string>;
      try {
        returned = new Set((await reader.store.getMany(typeId, slice)).map((row) => row.id));
      } catch (error) {
        if (error instanceof ForbiddenError || error instanceof NotFoundError) {
          known.readable = false;
          return false;
        }
        throw error;
      }
      for (const id of slice) seen.set(id, returned.has(id));
      if (returned.size < slice.length || slice.some((id) => !returned.has(id))) return false;
    }
  }
  return true;
}
