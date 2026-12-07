// `records.search` (feature `records.search`): one search over every record type the caller may
// read. The index (`tenant.search_index`) only names candidate `(type, record)` pairs for this
// tenant; the rows come from `store.getMany`, which applies the read condition and removes hidden
// fields, and a candidate counts only when its words are found again in the fields the caller
// sees (permissions.md §5.2). Nothing but those rows leaves this procedure: no rank, no snippet,
// no count of the candidates. The candidates come newest first, which says nothing about their
// text; the order of the answer is computed again from the visible values of the returned rows.
import {
  GET_MANY_IDS_MAX,
  matchesQuery,
  queryWords,
  type RecordRow,
  searchText,
  searchWords,
  tsQueryText,
} from '@erp/records';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

/** The most rows an answer holds. */
export const SEARCH_MAX = 50;
/** Candidates taken from the index per round, and the most rounds: a type the caller may not read cannot starve the others. */
const ROUND = 200;
const ROUNDS_MAX = 5;

interface Candidate {
  type_id: string;
  record_id: string;
}

/** How well the visible text fits: a word that is a whole word of the text counts 2, a prefix 1. */
function scoreOf(words: readonly string[], text: string): number {
  const have = searchWords(text);
  return words.reduce((sum, w) => sum + (have.includes(w) ? 2 : 1), 0);
}

export const searchProcedures = {
  search: impl.records.search.handler(async ({ input, context }) => {
    const { db, store, schema } = tenantContext(context);
    const limit = Math.min(input.limit ?? SEARCH_MAX, SEARCH_MAX);
    const words = queryWords(input.query);
    if (words.length === 0) return { rows: [] };
    const query = tsQueryText(words);
    const types = new Map(schema.types.map((t) => [t.id, t]));
    const wanted = (input.typeIds ?? []).filter((id) => types.has(id));
    // `typeIds` that name no type leave nothing to search; absent means every type.
    if (input.typeIds !== undefined && wanted.length === 0) return { rows: [] };

    const rows: { row: RecordRow; score: number }[] = [];
    for (let round = 0; round < ROUNDS_MAX && rows.length < limit; round++) {
      const candidates = await db.read((tx) =>
        tx.query<Candidate & Record<string, unknown>>(
          `select type_id::text, record_id::text
             from tenant.search_index
            where tenant_id = $1::uuid
              and tsv @@ to_tsquery('simple', $2)
              and ($3::jsonb is null
                   or type_id in (select jsonb_array_elements_text($3::jsonb)::uuid))
            order by record_id desc, type_id
            offset $4 limit $5`,
          [
            tx.tenantId,
            query,
            input.typeIds === undefined ? null : JSON.stringify(wanted),
            round * ROUND,
            ROUND,
          ],
        ),
      );
      if (candidates.length === 0) break;

      // The rows of each type through the store, as this caller may see them.
      const byType = new Map<string, string[]>();
      for (const c of candidates) {
        if (!types.has(c.type_id)) continue;
        byType.set(c.type_id, [...(byType.get(c.type_id) ?? []), c.record_id]);
      }
      const found = new Map<string, RecordRow>();
      for (const [typeId, ids] of byType) {
        for (let at = 0; at < ids.length; at += GET_MANY_IDS_MAX) {
          for (const row of await store.getMany(typeId, ids.slice(at, at + GET_MANY_IDS_MAX))) {
            found.set(`${typeId}:${row.id}`, row);
          }
        }
      }
      // In the order of the index, and only what the visible fields still match.
      for (const c of candidates) {
        const row = found.get(`${c.type_id}:${c.record_id}`);
        const type = types.get(c.type_id);
        if (!row || !type) continue;
        const text = searchText(type, row.values);
        if (!matchesQuery(words, text)) continue;
        rows.push({ row, score: scoreOf(words, text) });
        if (rows.length >= limit) break;
      }
      if (candidates.length < ROUND) break;
    }
    // Best match first; equal scores keep the order of the candidates (the sort is stable).
    rows.sort((a, b) => b.score - a.score);
    return { rows: rows.map((r) => r.row) };
  }),
};
