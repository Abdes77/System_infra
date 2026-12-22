// One page of a TikTok list: `page` and `page_size` go out, `page_info` comes back.
import { at, listAt, readAnswer, wholeAt } from './answer.ts';
import { missing } from './errors.ts';
import { refuse } from './refuse.ts';
import type { WireError, WireResponse } from './wire.ts';

export type RowsPage =
  | { ok: true; rows: unknown[]; nextPage: number | null; pageInfo: unknown }
  | { ok: false; error: WireError };

/** The page number of a cursor; TikTok counts from 1. */
export function checkPage(page: number): number {
  if (!Number.isSafeInteger(page) || page < 1) refuse('cursor', 'cursor');
  return page;
}

/**
 * The rows under `key`. An error without `page_info`, with more rows than asked for, and when the
 * two contradict each other: another page than asked for, or no row where TikTok counts some.
 */
export function readRows(
  response: WireResponse,
  key: string,
  page: number,
  pageSize: number,
): RowsPage {
  const answer = readAnswer(response);
  if (!answer.ok) return answer;
  const rows = listAt(answer.data, key);
  if (rows === undefined || rows.length > pageSize) return { ok: false, error: missing(key) };
  const pageInfo = at(answer.data, 'page_info');
  const pages = wholeAt(pageInfo, 'total_page');
  if (pages === undefined || pages < 0) return { ok: false, error: missing('page_info') };
  if ((wholeAt(pageInfo, 'page') ?? page) !== page) {
    return { ok: false, error: missing('page_info') };
  }
  const total = wholeAt(pageInfo, 'total_number') ?? 0;
  if (rows.length === 0 && page === 1 && total > 0) return { ok: false, error: missing(key) };
  return { ok: true, rows, nextPage: page < pages ? page + 1 : null, pageInfo };
}
