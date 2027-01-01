// The `unreadOnly` page of `inbox.leads.list` over many state rows (TINBS14, F-19; reviewed in
// the TINBS14 review): with a lead state of 1,200 rows and a store that returns only some of the
// leads, pages walked to the end hold exactly the readable leads the filter meets, in order and
// once each; every cursor names a lead the store returned; one call reads at most
// `UNREAD_SCAN_MAX` state rows, and a scan of that many rows without a readable lead ends the
// list. The tenant database and the record store are in-memory stand-ins: the database answers
// the two queries `listLeads` makes on `tenant.inbox_lead_state`.
import type { TenantDb } from '@erp/db';
import { type ListQuery, QueryLimitError, type RecordRow, type RecordStore } from '@erp/records';
import { describe, expect, it } from 'vitest';
import type { InboxBindings } from '../../src/inbox/binding.ts';
import { listLeads, UNREAD_SCAN_MAX } from '../../src/inbox/leads.ts';

const TYPE = '00000000-0000-7000-8000-00000000a001';
const F = {
  channels: 'f-channels',
  assignee: 'f-assignee',
  last_message_preview: 'f-preview',
  last_channel: 'f-last-channel',
  last_message_at: 'f-last-at',
};
const bindings = { lead: { typeId: TYPE, fields: F } } as unknown as InboxBindings;

interface State {
  id: string;
  at: string;
  readable: boolean;
  channel: 'test' | 'email';
}

/** `count` state rows, newest first, whose lead id and time order agree. */
function states(count: number, pick: (i: number) => Omit<State, 'id' | 'at'>): State[] {
  return Array.from({ length: count }, (_, i) => {
    const n = count - i;
    const id = `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
    const at = `2026-01-01T00:00:00.${String(n).padStart(6, '0')}Z`;
    return { id, at, ...pick(i) };
  });
}

function world(all: State[]) {
  const read = { rows: 0 };
  const db = {
    tenantId: '00000000-0000-7000-8000-00000000b001',
    read: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        tenantId: '00000000-0000-7000-8000-00000000b001',
        query: async (sql: string, params: unknown[]) => {
          if (sql.includes('limit $5')) {
            const [, , at, id, count] = params as [
              string,
              string,
              string | null,
              string | null,
              number,
            ];
            const after = all.filter(
              (s) => at === null || s.at < at || (s.at === at && id !== null && s.id < id),
            );
            const page = after.slice(0, count).map((s) => ({ lead_id: s.id, at: s.at }));
            read.rows += page.length;
            return page;
          }
          return [];
        },
      }),
  } as unknown as TenantDb;
  const byId = new Map(all.map((s) => [s.id, s]));
  const store = {
    // Asked only whether the caller may sort by the time of the last message: nothing is hidden here.
    list: async () => ({ rows: [], nextCursor: null }),
    getMany: async (typeId: string, ids: string[]) =>
      ids
        .map((id) => byId.get(id))
        .filter((s): s is State => s?.readable === true && typeId === TYPE)
        .map(
          (s) =>
            ({ id: s.id, typeId, values: { [F.channels]: [s.channel] } }) as unknown as RecordRow,
        ),
  } as unknown as RecordStore;
  return { db, store, read };
}

const named = (cursor: string) =>
  (JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { id: string }).id;

async function walk(all: State[], filter: { unreadOnly: true; channel?: string }, limit: number) {
  const { db, store, read } = world(all);
  const pages: string[][] = [];
  const perCall: number[] = [];
  let cursor: string | undefined;
  for (let call = 0; call < 2000; call += 1) {
    const before = read.rows;
    const page = await listLeads(db, store, bindings, {
      filter,
      limit,
      ...(cursor ? { cursor } : {}),
    });
    perCall.push(read.rows - before);
    pages.push(page.items.map((i) => i.row.id));
    if (!page.nextCursor) break;
    const id = named(page.nextCursor);
    expect(all.find((s) => s.id === id)?.readable, 'a cursor names a readable lead').toBe(true);
    cursor = page.nextCursor;
  }
  return { pages, perCall };
}

describe('the unreadOnly page of inbox.leads.list over many state rows', () => {
  it('walks to exactly the readable leads the filter meets, each once, and never names another', async () => {
    const all = states(1200, (i) => ({
      readable: i % 7 === 0 || i % 11 === 3,
      channel: i % 3 === 0 ? 'email' : 'test',
    }));
    for (const [filter, limit] of [
      [{ unreadOnly: true as const }, 2],
      [{ unreadOnly: true as const }, 50],
      [{ unreadOnly: true as const, channel: 'test' }, 3],
    ] as const) {
      const { pages, perCall } = await walk(all, filter, limit);
      const expected = all
        .filter((s) => s.readable && (!('channel' in filter) || s.channel === filter.channel))
        .map((s) => s.id);
      expect(pages.flat()).toEqual(expected);
      for (const n of perCall) expect(n).toBeLessThanOrEqual(UNREAD_SCAN_MAX);
    }
  });

  it('reads at most UNREAD_SCAN_MAX rows in one call and ends the list after that many hidden leads', async () => {
    // One readable lead at 100, then 1,100 the caller may not read, then one more readable.
    const all = states(1202, (i) => ({ readable: i === 100 || i === 1201, channel: 'test' }));
    const { pages, perCall } = await walk(all, { unreadOnly: true }, 2);
    expect(perCall[0]).toBe(UNREAD_SCAN_MAX);
    // The first page names the lead at 100; the next reads 1,000 hidden rows and ends the list,
    // so the lead at 1201 is not reached (the bound docs/DECISIONS.md records for TINBS14).
    expect(pages).toEqual([[all[100]?.id], []]);
    expect(perCall[1]).toBe(UNREAD_SCAN_MAX);
    // With none readable at all: one call, one bounded scan, no cursor.
    const none = await walk(
      states(1500, () => ({ readable: false, channel: 'test' })),
      { unreadOnly: true },
      50,
    );
    expect(none.pages).toEqual([[]]);
    expect(none.perCall).toEqual([UNREAD_SCAN_MAX]);
  });

  it('is given while the store refuses the sort by time, as when its index fills', async () => {
    const all = states(3, () => ({ readable: true, channel: 'test' }));
    const { db, store } = world(all);
    const limited = {
      ...store,
      list: async (query: ListQuery) => {
        if (query.sort) throw new QueryLimitError('FILTER_INDEX_FILLING', TYPE);
        return { rows: [], nextCursor: null };
      },
    } as unknown as RecordStore;
    const page = await listLeads(db, limited, bindings, { filter: { unreadOnly: true } });
    expect(page.items.map((i) => i.row.id)).toEqual(all.map((s) => s.id));
    await expect(listLeads(db, limited, bindings, {})).rejects.toBeInstanceOf(QueryLimitError);
  });
});
