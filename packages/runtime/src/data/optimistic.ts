// Optimistic changes of the cache: what a create, update or remove looks like before the server
// has answered, and how it is taken back. Lists hold the pages of `records.list`; a record query
// holds one row or `null`.
import type { RecordRow, Values, ValuesPatch } from '@erp/records/model';
import type { InfiniteData, QueryKey } from '@tanstack/react-query';
import type { RecordCache } from './cache.ts';
import { listPrefix, recordKey, recordPrefix, typeKey } from './keys.ts';

export interface ListPage {
  rows: RecordRow[];
  nextCursor: string | null;
}
export type ListData = InfiniteData<ListPage, string | undefined>;

/** Every cached query of one type, as it is now: what a rollback puts back. */
export type Snapshot = [QueryKey, unknown][];

export function snapshotType(client: RecordCache, tenantId: string, typeId: string): Snapshot {
  return client.getQueriesData({ queryKey: typeKey(tenantId, typeId) });
}

/** Puts a snapshot back, but nothing that left the cache meanwhile (a refusal, a new role). */
export function restore(client: RecordCache, snapshot: Snapshot): void {
  for (const [key, data] of snapshot) {
    if (client.getQueryData(key) !== undefined) client.setQueryData(key, data);
  }
}

/** The values of a patch applied to a row's values: `null` clears a field. */
export function applyPatch(values: Values, patch: ValuesPatch): Values {
  const next: Values = { ...values };
  for (const [field, value] of Object.entries(patch)) {
    if (value === null) delete next[field];
    else next[field] = value;
  }
  return next;
}

function mapLists(
  client: RecordCache,
  tenantId: string,
  typeId: string,
  fn: (data: ListData) => ListData,
): void {
  client.setQueriesData<ListData>({ queryKey: listPrefix(tenantId, typeId) }, (data) =>
    data ? fn(data) : data,
  );
}

function mapRows(data: ListData, fn: (row: RecordRow) => RecordRow | null): ListData {
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      rows: page.rows.flatMap((row) => {
        const next = fn(row);
        return next ? [next] : [];
      }),
    })),
  };
}

/** Puts `row` in place of the row with its id, in every list and record query of its type. */
export function replaceRow(client: RecordCache, tenantId: string, row: RecordRow): void {
  mapLists(client, tenantId, row.typeId, (data) =>
    mapRows(data, (r) => (r.id === row.id ? row : r)),
  );
  client.setQueryData(recordKey(tenantId, row.typeId, row.id), row);
}

/** Takes the row out of every list and sets its record query to `null`. */
export function dropRow(client: RecordCache, tenantId: string, typeId: string, id: string): void {
  mapLists(client, tenantId, typeId, (data) => mapRows(data, (r) => (r.id === id ? null : r)));
  client.setQueryData(recordKey(tenantId, typeId, id), null);
}

/** Changes the row with this id in every list and record query. */
export function changeRow(
  client: RecordCache,
  tenantId: string,
  typeId: string,
  id: string,
  fn: (row: RecordRow) => RecordRow,
): void {
  mapLists(client, tenantId, typeId, (data) => mapRows(data, (r) => (r.id === id ? fn(r) : r)));
  client.setQueriesData<RecordRow | null>({ queryKey: recordPrefix(tenantId, typeId) }, (row) =>
    row && row.id === id ? fn(row) : row,
  );
}

/**
 * Where a new row shows in one cached list. In a list sorted descending first it goes to the top
 * of the first page; in any other list it goes to the end when the last page is loaded. A list
 * with no pages, or with more pages to load and an ascending order, does not show it (its place
 * is on a page not loaded yet): the answer is then `null`. Pure: `data` is not changed.
 */
export function placeRow(
  data: ListData,
  row: RecordRow,
  sort: readonly { dir: string }[] | null | undefined,
): ListData | null {
  if (data.pages.length === 0) return null;
  const descending = sort?.[0]?.dir === 'desc';
  const pages = data.pages.slice();
  if (descending) {
    const first = pages[0];
    if (!first) return null;
    pages[0] = { ...first, rows: [row, ...first.rows] };
  } else {
    const last = pages[pages.length - 1];
    if (!last || last.nextCursor !== null) return null;
    pages[pages.length - 1] = { ...last, rows: [...last.rows, row] };
  }
  return { ...data, pages };
}

/**
 * Shows a new row at once, in every cached list of its type where `placeRow` gives it a place.
 * The refetch after the call settles puts every list right, filters included.
 */
export function insertRow(client: RecordCache, tenantId: string, row: RecordRow): void {
  const lists = client.getQueriesData<ListData>({ queryKey: listPrefix(tenantId, row.typeId) });
  for (const [key, data] of lists) {
    if (!data) continue;
    const params = key[4] as { sort?: { dir: string }[] | null } | undefined;
    const next = placeRow(data, row, params?.sort);
    if (next) client.setQueryData<ListData>(key, next);
  }
  client.setQueryData(recordKey(tenantId, row.typeId, row.id), row);
}
