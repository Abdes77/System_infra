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

/** The rows under `key`. Without `page_info`, or with more rows than asked for, it is an error. */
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
  return { ok: true, rows, nextPage: page < pages ? page + 1 : null, pageInfo };
}
