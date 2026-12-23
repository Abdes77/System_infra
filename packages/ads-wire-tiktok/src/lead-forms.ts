// The forms people fill in inside TikTok (Q41.917, doc 1820826387779586). TikTok has no request
// that makes one, only an editor for browsers.
import { idAt, textAt } from './answer.ts';
import { cursorOf, readCursor } from './cursor.ts';
import { missing } from './errors.ts';
import { operation } from './operation.ts';
import { checkPage, readRows } from './paging.ts';
import { checkId } from './refuse.ts';
import { get } from './request.ts';
import type { Page, Paged, WireLeadForm } from './wire.ts';

const PAGE_SIZE = 100;
const STAGES = { forms: ['whole'] } as const;

const pageOf = (cursor: string | null): number =>
  cursor === null ? 1 : checkPage(readCursor(cursor, STAGES).values[0]);

export const listLeadForms = operation<Page, Paged<WireLeadForm>>({
  effect: 'read',
  build(ctx, { cursor }) {
    return get('/page/get/', {
      advertiser_id: checkId(ctx.accountId, 'accountId'),
      business_type: 'LEAD_GEN',
      page: pageOf(cursor),
      page_size: PAGE_SIZE,
    });
  },
  parse(_ctx, { cursor }, response) {
    const read = readRows(response, 'list', pageOf(cursor), PAGE_SIZE);
    if (!read.ok) return read;
    const items: WireLeadForm[] = [];
    for (const row of read.rows) {
      const id = idAt(row, 'page_id');
      if (id === undefined) return { ok: false, error: missing('page_id') };
      const name = textAt(row, 'title');
      if (name === undefined) return { ok: false, error: missing('title') };
      const status = textAt(row, 'status');
      if (status === undefined) return { ok: false, error: missing('status') };
      items.push({ id, name, active: status === 'PUBLISHED' });
    }
    const nextCursor = read.nextPage === null ? null : cursorOf('forms', read.nextPage);
    return { ok: true, value: { items, nextCursor } };
  },
});
