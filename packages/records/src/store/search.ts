// The search index of records (extra `records.search`; docs/contracts/permissions.md §5.2): one
// `tenant.search_index` row per record that has text, with the words of its text, long text,
// email, phone and URL fields as a `simple` tsvector. The index holds every such field, hidden
// ones included, so it is a copy of record data keyed by tenant, type and record id. Whoever
// reads it takes only ids from it, gets the rows from `getMany` and tests the match again on the
// fields the caller sees (`matchesQuery`). The words are cut out here, not by the database, so
// the index, the query and that second test split text in the same way.
import type { TenantWriteTx } from '@erp/db';
import type { FieldTypeKey, RecordTypeDef, Values } from '../contract.ts';

/** The field types whose text is indexed. */
export const SEARCH_FIELD_TYPES: readonly FieldTypeKey[] = [
  'text',
  'longText',
  'email',
  'phone',
  'url',
];
/** The longest word kept; longer ones are cut, in the index and in the query alike. */
const WORD_MAX = 64;
/** The most text of one record that is indexed. */
const TEXT_MAX = 100_000;
/** The most words of a query. */
export const QUERY_WORDS_MAX = 8;

const WORDS = /[\p{L}\p{M}\p{N}]+/gu;

/** The lower-case words of a text: runs of letters, marks and digits. */
export function searchWords(text: string): string[] {
  return (text.toLowerCase().match(WORDS) ?? []).map((w) => w.slice(0, WORD_MAX));
}

/** The text of the indexed fields of a record, in field order, from its stored or visible values. */
export function searchText(type: RecordTypeDef, values: Values | null | undefined): string {
  const parts: string[] = [];
  for (const field of type.fields) {
    if (!SEARCH_FIELD_TYPES.includes(field.type)) continue;
    const value = values?.[field.id];
    if (typeof value === 'string' && value !== '') parts.push(value);
  }
  return parts.join(' ').slice(0, TEXT_MAX);
}

/** The words of a user's query: at most `QUERY_WORDS_MAX`, without repeats. */
export function queryWords(query: string): string[] {
  return [...new Set(searchWords(String(query)))].slice(0, QUERY_WORDS_MAX);
}

/**
 * The `to_tsquery('simple', ...)` text of query words: every word is a prefix, all must match.
 * A word holds only letters, marks and digits, so the quotes cannot be broken out of.
 */
export function tsQueryText(words: readonly string[]): string {
  return words.map((w) => `'${w}':*`).join(' & ');
}

/** True when every query word starts a word of the text: the second test of a match (§5.2). */
export function matchesQuery(words: readonly string[], text: string): boolean {
  if (words.length === 0) return false;
  const have = searchWords(text);
  return words.every((w) => have.some((h) => h.startsWith(w)));
}

/** The index text of a record as the words the database stores: a single string. */
const indexText = (text: string): string => searchWords(text).join(' ');

/**
 * Puts the index row of one record right after its write: removed when no indexed text is left.
 * With `ifMissing` (the online step that indexes existing records) a row that exists stays as it
 * is, because a write of the record store has already put a newer one there.
 */
export async function syncSearchIndex(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  recordId: string,
  values: Values | null | undefined,
  options: { ifMissing?: boolean } = {},
): Promise<void> {
  const text = indexText(searchText(type, values));
  if (text === '') {
    if (options.ifMissing !== true) await removeSearchIndex(tx, type.id, recordId);
    return;
  }
  const conflict = options.ifMissing === true ? 'do nothing' : 'do update set tsv = excluded.tsv';
  await tx.query(
    `insert into tenant.search_index (tenant_id, type_id, record_id, tsv)
     values ($1::uuid, $2::uuid, $3::uuid, to_tsvector('simple', $4))
     on conflict (tenant_id, type_id, record_id) ${conflict}`,
    [tx.tenantId, type.id, recordId, text],
  );
}

/**
 * `syncSearchIndex` for several records of one type at once (the recalculation of computed values,
 * step T07DS14a): each record of `rows` (distinct ids) gets the index row of its `values`, or loses
 * it when they give no text; at most two statements for all of them.
 */
export async function syncSearchIndexMany(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  rows: readonly { id: string; values: Values | null | undefined }[],
): Promise<void> {
  const put: [string, string][] = [];
  const gone: string[] = [];
  for (const row of rows) {
    const text = indexText(searchText(type, row.values));
    if (text === '') gone.push(row.id);
    else put.push([row.id, text]);
  }
  if (gone.length > 0) {
    await tx.query(
      `delete from tenant.search_index
        where tenant_id = $1::uuid and type_id = $2::uuid and record_id = any($3::uuid[])`,
      [tx.tenantId, type.id, gone],
    );
  }
  if (put.length > 0) {
    // The texts travel as one JSON array of `[id, text]` pairs, so no text is ever SQL.
    await tx.query(
      `insert into tenant.search_index (tenant_id, type_id, record_id, tsv)
       select $1::uuid, $2::uuid, (e.pair ->> 0)::uuid, to_tsvector('simple', e.pair ->> 1)
         from jsonb_array_elements($3::jsonb) as e(pair)
       on conflict (tenant_id, type_id, record_id) do update set tsv = excluded.tsv`,
      [tx.tenantId, type.id, JSON.stringify(put)],
    );
  }
}

/** Removes the index row of a record. */
export async function removeSearchIndex(
  tx: TenantWriteTx,
  typeId: string,
  recordId: string,
): Promise<void> {
  await tx.query(
    `delete from tenant.search_index
      where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid`,
    [tx.tenantId, typeId, recordId],
  );
}
