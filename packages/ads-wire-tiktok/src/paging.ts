// One page of a TikTok list: `page` and `page_size` go out, `page_info` comes back.
import { at, listAt, readAnswer, wholeAt } from './answer.ts';
import { missing } from './errors.ts';
import { refuse } from './refuse.ts';
import type { WireError, WireResponse } from './wire.ts';

interface Rows {
  rows: unknown[];
  nextPage: number | null;
  pageInfo: unknown;
}
export type RowsPage = ({ ok: true } & Rows) | { ok: false; error: WireError };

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

/**
 * Whether TikTok ends the list here and yet counts more rows than it gave. What is missing would go
 * on spending unseen, and what we made would be made a second time. The page size is the one TikTok
 * states, should it give smaller pages than asked for.
 */
export function endsEarly({ rows, nextPage, pageInfo }: Rows, page: number, size: number): boolean {
  if (nextPage !== null) return false;
  const stated = wholeAt(pageInfo, 'page_size') ?? size;
  const each = stated >= 1 && stated <= size ? stated : size;
  return (page - 1) * each + rows.length < (wholeAt(pageInfo, 'total_number') ?? 0);
}
