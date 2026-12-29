// Lists of the inbox and of meetings page by a time that is a FIELD of the record type
// (`last_message_at`, `sent_at`, `starts_at`), not by `created_at`. The record store keeps such a
// value as it is shown, to the millisecond, and refuses a finer one, so the pages give every record once, also when a batch
// wrote many records with one time (track "keeper's repairs 5", the parent's question of order 448).
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { ListQuery, RecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { conversationMessages, listLeads } from '../../src/inbox/leads.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { bindSchedule } from '../../src/schedule/binding.ts';
import { scheduleRecords } from '../../src/schedule/records.ts';
import { type InboxTenant, inboxTenant } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const actor = { userId: null, staffId: null, requestId: 'time-paging-test' };
/** Six records of one time, then the next millisecond, then a later one. */
const TIMES = [
  ...Array.from({ length: 6 }, () => '2031-01-02T03:04:05.678Z'),
  '2031-01-02T03:04:05.679Z',
  '2031-01-02T03:04:06Z',
];

let t: InboxTenant;
let inbox: Awaited<ReturnType<typeof inboxRecords>>;
let meetings: Awaited<ReturnType<typeof scheduleRecords>>;

beforeAll(async () => {
  t = await inboxTenant('timepg');
  await bindSchedule(t.db, actor, t.schema);
  inbox = await inboxRecords(t.tenantId);
  meetings = await scheduleRecords(t.tenantId);
}, 60_000);

type Page = { ids: string[]; next: string | null };
/** Every id of the pages, in the order given; stops when more come than there are. */
async function pages(read: (cursor: string | null) => Promise<Page>, most: number) {
  const got: string[] = [];
  let cursor: string | null = null;
  do {
    const page: Page = await read(cursor);
    got.push(...page.ids);
    cursor = page.next;
  } while (cursor !== null && got.length <= most);
  return got;
}
const listed =
  (store: RecordStore, query: ListQuery) =>
  async (cursor: string | null): Promise<Page> => {
    const page = await store.list({ ...query, ...(cursor === null ? {} : { cursor }) });
    return { ids: page.rows.map((r) => r.id), next: page.nextCursor };
  };

/** Writes one record per time and gives what the store then shows for the time. */
async function written(
  store: RecordStore,
  typeId: string,
  field: string,
  values: Record<string, unknown>,
) {
  const rows: { id: string; at: string }[] = [];
  // A finer time is refused, so none can stand between two pages.
  const finer = { ...values, [field]: '2031-01-02T03:04:05.678111Z' } as never;
  await expect(store.create(typeId, { id: newId(), values: finer })).rejects.toMatchObject({
    issues: [{ path: field, code: 'invalid_format' }],
  });
  for (const time of TIMES) {
    const row = await store.create(typeId, {
      id: newId(),
      values: { ...values, [field]: time } as never,
    });
    rows.push({ id: row.id, at: String(row.values[field]) });
  }
  return rows;
}
const order = (rows: { id: string; at: string }[], dir: 'asc' | 'desc') =>
  [...rows]
    .sort((a, b) => {
      const byTime = a.at < b.at ? -1 : a.at > b.at ? 1 : 0;
      return (dir === 'asc' ? byTime : -byTime) || (a.id < b.id ? -1 : 1);
    })
    .map((r) => r.id);

describe('pages of a list sorted by a time field', () => {
  it('leads by last_message_at, conversations and messages by theirs, meetings by starts_at', async () => {
    const b = inbox.bindings;
    const m = meetings.bindings.schedule_booking;
    const leads = await written(inbox.store, b.lead.typeId, b.lead.fields.last_message_at, {
      [b.lead.fields.name]: 'Ada',
    });
    const talk = {
      [b.inbox_conversation.fields.subject]: 'Hello',
      [b.inbox_conversation.fields.channel]: 'test',
      [b.inbox_conversation.fields.status]: 'open',
      [b.inbox_conversation.fields.lead]: leads[0]?.id,
    };
    const { typeId: talkType, fields: c } = b.inbox_conversation;
    const talks = await written(inbox.store, talkType, c.last_message_at, talk);
    const { typeId: messageType, fields: f } = b.inbox_message;
    const messages = await written(inbox.store, messageType, f.sent_at, {
      [f.conversation]: talks[0]?.id,
      [f.direction]: 'in',
      [f.author]: 'customer',
      [f.body]: 'Hello there',
      [f.preview]: 'Hello there',
    });
    const booked = await written(meetings.store, m.typeId, m.fields.starts_at, {
      [m.fields.title]: 'Intro call',
      [m.fields.ends_at]: '2031-01-02T09:30:00.000Z',
      [m.fields.status]: 'confirmed',
      [m.fields.customer_email]: 'ada@example.test',
      [m.fields.source]: 'calendly',
    });

    const lists: [string, RecordStore, string, string, { id: string; at: string }[]][] = [
      ['leads', inbox.store, b.lead.typeId, b.lead.fields.last_message_at, leads],
      ['conversations', inbox.store, talkType, c.last_message_at, talks],
      ['messages', inbox.store, messageType, f.sent_at, messages],
      ['meetings', meetings.store, m.typeId, m.fields.starts_at, booked],
    ];
    for (const [name, store, typeId, field, rows] of lists) {
      for (const dir of ['asc', 'desc'] as const) {
        for (const limit of [1, 2, 4]) {
          const query: ListQuery = { typeId, sort: [{ field, dir }], limit };
          const got = await pages(listed(store, query), rows.length);
          expect(got, `${name} ${dir} ${limit}`).toEqual(order(rows, dir));
        }
      }
    }

    // The inbox's own lists, which put their cursors on the store's.
    const byLead = await pages(async (cursor) => {
      const page = await listLeads(t.db, inbox.store, b, {
        limit: 4,
        ...(cursor === null ? {} : { cursor }),
      });
      return { ids: page.items.map((i) => i.row.id), next: page.nextCursor };
    }, leads.length);
    expect(byLead).toEqual(order(leads, 'desc'));
    const byMessage = await pages(async (cursor) => {
      const page = await conversationMessages(t.db, inbox.store, b, {
        conversationId: String(talks[0]?.id),
        limit: 4,
        ...(cursor === null ? {} : { cursor }),
      });
      return { ids: page.items.map((i) => i.row.id), next: page.nextCursor };
    }, messages.length);
    expect(byMessage).toEqual(order(messages, 'desc'));
  });
});
