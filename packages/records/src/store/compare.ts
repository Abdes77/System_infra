// Comparing the records of one tenant in two databases, the restored copy and the live one
// (docs/design/part-30.md 2.25 step 4; Q30.83): which records changed, were deleted and were
// created since the moment of the copy. Staff see the report; "copy back everything changed" walks
// the pages again. Ids and counts only: no statement here selects a value of a record.
//
// The walk is one merge by record id over the table of all `json` types, then over the own table of
// each `table` type. A page reads at most `pageSize` rows of each side after the cursor, in the
// order of the primary key, in a short read transaction per side, so memory holds one page and the
// walk can stop after any page and go on later from the cursor.
import type { TenantDb } from '@erp/db';
import type { RecordTypeDef } from '../contract.ts';
import { jsonRecordTable, type RecordLayout, tableOf, UUID } from './get.ts';

/** A reader of one tenant in one database. */
export type TenantReader = Pick<TenantDb, 'tenantId' | 'read'>;

/**
 * Where the walk goes on, plain JSON kept by the caller: the table, by a name that is the same on
 * both sides whatever their layouts (`records` for the table of the `json` types, else the table
 * of the `table` type), and the last record id compared there, null for its start.
 */
export interface CompareCursor {
  table: string;
  after: string | null;
}

/**
 * How one record differs. `changed`: deleted on neither side, and its version or its time of
 * change differ; `deleted`: not deleted in the copy, deleted or gone live; `created`: not deleted
 * live, deleted in the copy or not in it.
 */
export interface RecordDifference {
  typeId: string;
  id: string;
  kind: 'changed' | 'deleted' | 'created';
}

export interface ComparePage {
  /** In the order of the ids. */
  differences: RecordDifference[];
  /** The records of this page that are not deleted, by type id; a type without one is absent. */
  counts: Record<string, { copy: number; live: number }>;
  /** Null after the last page. */
  next: CompareCursor | null;
}

/** The report over all pages; types in the order of their ids, a type without a record absent. */
export interface CopyReport {
  types: {
    typeId: string;
    copyCount: number;
    liveCount: number;
    changed: string[];
    deleted: string[];
    created: string[];
    /** True when a list lost an id to a limit; the counts are always whole. */
    truncated: boolean;
  }[];
}

/** The most ids a report keeps in one list of one type. */
export const REPORT_IDS_PER_LIST = 10_000;
/** The most ids a report keeps over all its lists. */
export const REPORT_IDS_TOTAL = 100_000;

const PAGE_SIZE = 5_000;
/** The name of the table of the `json` types in a cursor; no `table` type can have that table. */
const JSON_TABLE = 'records';

/** One table of the walk: its name in the cursor, its SQL name in the layout of one side. */
interface WalkTable {
  name: string;
  sql(layout: RecordLayout): string;
}

/**
 * The tables in the order of the walk, which depends only on their names: a schema published
 * between two pages does not move the cursor. With `typeId` of a type in `types`, its own table.
 */
function walkTables(types: readonly RecordTypeDef[], typeId: string | undefined): WalkTable[] {
  const named = types.filter((t) => t.id === typeId);
  const walked = named.length > 0 ? named : types;
  const own = new Map<string, WalkTable>();
  for (const type of walked) {
    if (type.storage !== 'table') continue;
    const name = type.table ?? '';
    own.set(name, { name, sql: (layout) => tableOf(type, layout) });
  }
  const tables = [...own.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
  // Rows of a type that no schema names any more are in the table of the `json` types.
  if (named.length === 0 || named.some((t) => t.storage === 'json')) {
    tables.unshift({ name: JSON_TABLE, sql: jsonRecordTable });
  }
  return tables;
}

/** The place of the cursor in `tables`; a table that is no longer walked: the one after it. */
function placeOf(
  tables: readonly WalkTable[],
  cursor: CompareCursor | null | undefined,
): { index: number; after: string | null } {
  if (cursor === null || cursor === undefined) return { index: 0, after: null };
  const { table, after } = cursor;
  if (
    typeof table !== 'string' ||
    !(after === null || (typeof after === 'string' && UUID.test(after)))
  ) {
    throw new TypeError('compareRecords: the cursor is not one of an earlier page');
  }
  const same = tables.findIndex((t) => t.name === table);
  if (same >= 0) return { index: same, after };
  const later =
    table === JSON_TABLE ? 0 : tables.findIndex((t) => t.name !== JSON_TABLE && t.name > table);
  return { index: later < 0 ? tables.length : later, after: null };
}

interface SideRow {
  id: string;
  type_id: string;
  version: number;
  /** UTC with microseconds: the full precision of the column, which a `Date` would cut. */
  updated_at: string;
  deleted: boolean;
}

/** Up to `limit` rows of one side after `after`, deleted ones too, in the order of the ids. */
function readSide(
  side: TenantReader,
  table: WalkTable,
  after: string | null,
  limit: number,
): Promise<SideRow[]> {
  return side.read(async (tx) => {
    // A copy that was just loaded has no statistics yet: the planner then expects few rows and, for
    // every page, reads and sorts all that are left. Without sorting it follows the primary key.
    await tx.query(`select set_config('enable_sort', 'off', true)`);
    const params: unknown[] = [tx.tenantId, limit];
    if (after !== null) params.push(after);
    return tx.query<SideRow & Record<string, unknown>>(
      `select r.id::text as id, r.type_id::text as type_id, r.version,
              to_char(r.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') as updated_at,
              r.deleted_at is not null as deleted
         from ${table.sql(tx.storage.records)} r
        where r.tenant_id = $1::uuid${after === null ? '' : ' and r.id > $3::uuid'}
        order by r.id
        limit $2::int`,
      params,
    );
  });
}

/**
 * One page of the comparison of `copy` with `live`, two readers of the same tenant (`TypeError`
 * otherwise). Call it with `cursor: page.next` until that is null. `types` names the tables of the
 * `table` types; a type it lacks is compared all the same when its records are in the table of the
 * `json` types. `typeId` keeps only the rows of that type. Each side names its table by its own
 * transaction's layout, so the two may be in different layouts and either may change between
 * pages. The live side is read as it is at each page: a record is judged once, when its page is.
 */
export async function compareRecords(
  copy: TenantReader,
  live: TenantReader,
  options: {
    types: readonly RecordTypeDef[];
    cursor?: CompareCursor | null;
    pageSize?: number;
    typeId?: string;
  },
): Promise<ComparePage> {
  if (copy.tenantId.toLowerCase() !== live.tenantId.toLowerCase()) {
    throw new TypeError('compareRecords: the two readers are not of one tenant');
  }
  const { types, cursor, pageSize = PAGE_SIZE, typeId: only } = options;
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) {
    throw new TypeError('compareRecords: pageSize must be a whole number of at least 1');
  }
  const page: ComparePage = { differences: [], counts: {}, next: null };
  const tables = walkTables(types, only);
  const { index, after } = placeOf(tables, cursor);
  const table = tables[index];
  if (!table) return page;

  const copied = await readSide(copy, table, after, pageSize);
  const lived = await readSide(live, table, after, pageSize);

  // The page ends at the smaller last id of a full side: up to it both sides were read whole. The
  // text of a lower-case UUID sorts as the database orders the UUID.
  const ends = [copied, lived].flatMap((rows) =>
    rows.length >= pageSize ? [(rows.at(-1) as SideRow).id] : [],
  );
  const end = ends.sort()[0];
  if (end !== undefined) page.next = { table: table.name, after: end };
  else if (tables[index + 1]) {
    page.next = { table: (tables[index + 1] as WalkTable).name, after: null };
  }

  /** Judges one record of a type by its row on each side, where it has one. */
  const judge = (
    typeId: string,
    inCopy: SideRow | undefined,
    inLive: SideRow | undefined,
  ): void => {
    if (only !== undefined && typeId !== only) return;
    const was = inCopy !== undefined && !inCopy.deleted;
    const is = inLive !== undefined && !inLive.deleted;
    if (!was && !is) return;
    page.counts[typeId] ??= { copy: 0, live: 0 };
    const count = page.counts[typeId];
    if (was) count.copy += 1;
    if (is) count.live += 1;
    const { id } = (inCopy ?? inLive) as SideRow;
    if (!is) page.differences.push({ typeId, id, kind: 'deleted' });
    else if (!was) page.differences.push({ typeId, id, kind: 'created' });
    // Both are compared: a restore in place can bring an old version number back with other values.
    else if (inCopy.version !== inLive.version || inCopy.updated_at !== inLive.updated_at) {
      page.differences.push({ typeId, id, kind: 'changed' });
    }
  };

  let c = 0;
  let l = 0;
  for (;;) {
    const a = copied[c];
    const b = lived[l];
    const id = a && (!b || a.id <= b.id) ? a.id : b?.id;
    if (id === undefined || (end !== undefined && id > end)) break;
    const inCopy = a?.id === id ? a : undefined;
    const inLive = b?.id === id ? b : undefined;
    if (inCopy) c += 1;
    if (inLive) l += 1;
    if (inCopy && inLive && inCopy.type_id !== inLive.type_id) {
      // The id is another type's record now: gone from the one type, new in the other.
      judge(inCopy.type_id, inCopy, undefined);
      judge(inLive.type_id, undefined, inLive);
    } else {
      judge(((inCopy ?? inLive) as SideRow).type_id, inCopy, inLive);
    }
  }
  return page;
}

/**
 * `report` (null for none yet) with the counts and ids of one more page; changes neither argument.
 * A list takes ids until it has `perList` of them or all lists together have `total`; an id left
 * out makes its type `truncated`.
 */
export function addToReport(
  report: CopyReport | null,
  page: ComparePage,
  limits: { perList?: number; total?: number } = {},
): CopyReport {
  const { perList = REPORT_IDS_PER_LIST, total = REPORT_IDS_TOTAL } = limits;
  const types = new Map((report?.types ?? []).map((t) => [t.typeId, { ...t }]));
  let kept = 0;
  for (const t of types.values()) kept += t.changed.length + t.deleted.length + t.created.length;
  const entry = (typeId: string): CopyReport['types'][number] => {
    let found = types.get(typeId);
    if (!found) {
      const empty = { changed: [], deleted: [], created: [], truncated: false };
      found = { typeId, copyCount: 0, liveCount: 0, ...empty };
      types.set(typeId, found);
    }
    return found;
  };
  for (const [typeId, count] of Object.entries(page.counts)) {
    const type = entry(typeId);
    type.copyCount += count.copy;
    type.liveCount += count.live;
  }
  // The lists this call may push to: each is copied once, before its first new id.
  const own = new Set<string[]>();
  for (const { typeId, id, kind } of page.differences) {
    const type = entry(typeId);
    if (type[kind].length >= perList || kept >= total) {
      type.truncated = true;
      continue;
    }
    if (!own.has(type[kind])) {
      type[kind] = [...type[kind]];
      own.add(type[kind]);
    }
    type[kind].push(id);
    kept += 1;
  }
  return { types: [...types.values()].sort((a, b) => (a.typeId < b.typeId ? -1 : 1)) };
}
