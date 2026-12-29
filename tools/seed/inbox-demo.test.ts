// The inbox and the meetings of the demo workspace (TUI17S17a), made in a tenant of this file as
// `pnpm seed` makes them in acme: what is there, that no time lies far ahead, that a run cut off
// anywhere is finished by the next one, and that one more makes nothing.
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ConfigDoc } from '../../packages/config/src/index.ts';
import { commitVersion } from '../../packages/config/src/server/index.ts';
import { newId } from '../../packages/db/src/id.ts';
import { getTenantDb } from '../../packages/db/src/index.ts';
import { withConn } from '../../packages/db/src/testing.ts';
import { setUserRoles } from '../../packages/permissions/src/server/index.ts';
import type { RecordRow } from '../../packages/records/src/index.ts';
import { publishedSchema } from '../../packages/server/src/binding/by-keys.ts';
import { accessFor } from '../../packages/server/src/context.ts';
import { discardDraft } from '../../packages/server/src/inbox/ai/drafts.ts';
import { ingestHooks } from '../../packages/server/src/inbox/ingest.ts';
import {
  type LeadItem,
  leadTimeline,
  listLeads,
  type MessageItem,
} from '../../packages/server/src/inbox/leads.ts';
import { outboundHooks } from '../../packages/server/src/inbox/outbound.ts';
import { inboxRecords } from '../../packages/server/src/inbox/records.ts';
import { readScheduleSettings } from '../../packages/server/src/schedule/settings.ts';
import { seedTenant } from '../../packages/server/src/testing.ts';
import { atTime, INBOX_DEMO_TYPES, seedInboxDemo } from './inbox-demo.mjs';
import { DEMO_LEADS, DEMO_MEETINGS } from './inbox-demo-data.mjs';
import { fillRecords, seededTypes } from './index.mjs';
import { readTemplate, seedTemplate, templatesDir } from './templates.mjs';

// `markLeadRead` as it is, but for the first call: there the first run is cut off, after the
// messages of a lead and before the rest of it is done.
const cut = vi.hoisted(() => ({ atRead: true }));
vi.mock('../../packages/server/src/inbox/leads.ts', async (original) => {
  const real = await original<typeof import('../../packages/server/src/inbox/leads.ts')>();
  return {
    ...real,
    markLeadRead: async (...args: Parameters<typeof real.markLeadRead>) => {
      if (cut.atRead) {
        cut.atRead = false;
        throw new Error('cut off');
      }
      return real.markLeadRead(...args);
    },
  };
});

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const LINES = DEMO_LEADS.reduce((n, lead) => n + lead.lines.length, 0);
const actor = { userId: null, staffId: null, requestId: 'inbox-demo-test' };
const now = new Date();

let tenantId = '';
let members = { admin: '', sales: '' };
const cutOffs: unknown[] = [];
let finished = { messages: 0, bookings: 0 };
let store: Awaited<ReturnType<typeof accessFor>>['store'];
let schema: Awaited<ReturnType<typeof publishedSchema>>;
let policy: Awaited<ReturnType<typeof accessFor>>['policy'];
/** Each lead as the inbox lists it, with its messages, newest first. */
const inbox: { lead: LeadItem; messages: MessageItem[] }[] = [];

const typeOf = (key: string) => {
  const type = schema.types.find((t) => t.key === key);
  if (!type) throw new Error(`no record type ${key}`);
  return type;
};
const rowsOf = async (key: string): Promise<RecordRow[]> =>
  (await store.list({ typeId: typeOf(key).id, limit: 200 })).rows;
const fieldOf = (key: string, field: string, row: RecordRow | undefined) =>
  row?.values[typeOf(key).fields.find((f) => f.key === field)?.id ?? ''];
const found = (name: string) => {
  const entry = inbox.find((e) => fieldOf('lead', 'name', e.lead.row) === name);
  if (!entry) throw new Error(`no lead ${name}`);
  return entry;
};
const statesOf = (state: string) =>
  inbox.flatMap((e) => e.messages).filter((m) => m.deliveryState?.state === state);

beforeAll(async () => {
  const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
  const template = await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, actor, join(templatesDir, 'crm')),
  );
  const mark = Math.random().toString(36).slice(2, 8);
  const emails = [`admin-${mark}@inbox-demo.test`, `sales-${mark}@inbox-demo.test`] as const;
  const tenant = await seedTenant({
    subdomain: `demo${mark}`,
    plan: 'standard',
    users: [...emails],
  });
  tenantId = tenant.tenantId;
  members = {
    admin: tenant.users[emails[0]] as string,
    sales: tenant.users[emails[1]] as string,
  };
  const db = getTenantDb(tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId: crm.id, version: template.version }],
    doc: { schemaVersion: crm.doc.schemaVersion, objects: [] },
  });
  for (const key of ['admin', 'sales'] as const) {
    const role = crm.doc.objects.find((o) => o.kind === 'role' && o.key === key);
    await setUserRoles(db, actor, members[key], [role?.id as string]);
  }

  const cutRun = async () =>
    cutOffs.push(await seedInboxDemo({ tenantId, members, now }).catch((error: unknown) => error));
  // The first run is cut off before a lead is marked as read (`cut`), the second one when the
  // answer that fails waits for its send, the third one in the middle of the long conversation;
  // the fourth one ends.
  await cutRun();
  let answers = 0;
  outboundHooks.afterStep = (step) => {
    if (step === 2) answers++;
    if (answers === 5) throw new Error('cut off');
  };
  try {
    await cutRun();
  } finally {
    outboundHooks.afterStep = null;
  }
  let stored = 0;
  ingestHooks.afterStep = (step) => {
    if (step === 2) stored++;
    if (stored === 30) throw new Error('cut off');
  };
  try {
    await cutRun();
  } finally {
    ingestHooks.afterStep = null;
  }
  finished = await seedInboxDemo({ tenantId, members, now });

  schema = await publishedSchema(tenantId);
  const member = { userId: members.admin, staffId: null, requestId: 'inbox-demo-test' };
  ({ store, policy } = await accessFor({
    tenantId,
    user: { id: members.admin },
    features: [],
    db,
    actor: member,
  }));
  const { bindings } = await inboxRecords(tenantId);
  for (const lead of (await listLeads(db, store, bindings, {})).items) {
    const page = await leadTimeline(db, store, bindings, { leadId: lead.row.id });
    inbox.push({ lead, messages: page.items });
  }
}, 120_000);

afterAll(() => {
  ingestHooks.afterStep = null;
  outboundHooks.afterStep = null;
});

describe('the seeded inbox', () => {
  it('has each lead once, the one who wrote last first, also after runs that were cut off', () => {
    expect(cutOffs).toHaveLength(3);
    for (const cutOff of cutOffs) expect(cutOff).toMatchObject({ message: 'cut off' });
    expect(finished.messages).toBeGreaterThan(0);
    expect(inbox.map((e) => fieldOf('lead', 'name', e.lead.row))).toEqual(
      DEMO_LEADS.map((lead) => lead.name),
    );
    for (const lead of DEMO_LEADS) {
      expect(
        found(lead.name).messages.map((m) => fieldOf('inbox_message', 'body', m.row)),
        lead.name,
      ).toEqual(lead.lines.map((l) => l.text).reverse());
    }
  });

  it('has one conversation of more than 50 messages', () => {
    const { messages } = found('Nora Whitfield');
    expect(messages.length).toBeGreaterThan(50);
    expect(new Set(messages.map((m) => m.conversationId)).size).toBe(1);
  });

  it('has every message in the past days, each lead with the time of its last message', () => {
    const at = (m: MessageItem) => Date.parse(String(fieldOf('inbox_message', 'sent_at', m.row)));
    for (const { lead, messages } of inbox) {
      const times = messages.map(at);
      expect(Math.max(...times)).toBeLessThan(now.getTime());
      expect(Math.min(...times)).toBeGreaterThan(now.getTime() - 14 * DAY);
      const shown = messages.filter(
        (m) => !['draft', 'failed'].includes(`${m.deliveryState?.state}`),
      );
      expect(Date.parse(String(lead.lastMessageAt))).toBe(Math.max(...shown.map(at)));
      expect(Date.parse(String(fieldOf('lead', 'last_message_at', lead.row)))).toBe(
        Math.max(...shown.map(at)),
      );
      for (const m of messages.filter((one) => one.deliveryState?.state === 'sent')) {
        expect(Date.parse(String(m.deliveryState?.sentAt))).toBe(at(m));
      }
    }
  });

  it('holds the AI only where a member answered in the last day', async () => {
    const held = await getTenantDb(tenantId).read((tx) =>
      tx.query<{ name: string }>(
        `select i.display_name as name
           from tenant.inbox_threads t
           join tenant.inbox_identities i on i.tenant_id = t.tenant_id and i.id = t.identity_id
          where t.tenant_id = $1::uuid and t.ai_paused_until > now()`,
        [tx.tenantId],
      ),
    );
    expect(held.map((h) => h.name).sort()).toEqual([
      'Maja Lindqvist',
      'Nora Whitfield',
      'Oliver Grant',
    ]);
  });

  it('has read and unread leads, with and without somebody who works on them', () => {
    const unread = inbox.map((e) => e.lead.unreadCount);
    expect(unread).toEqual([2, 2, 1, 0, 0, 0, 0, 0]);
    const assignees = inbox.map((e) => fieldOf('lead', 'assignee', e.lead.row));
    expect(new Set(assignees)).toEqual(new Set([undefined, members.admin, members.sales]));
  });

  it('has one draft of the AI, one message that failed, and nothing on its way', () => {
    const authors = (state: string) =>
      statesOf(state).map((m) => fieldOf('inbox_message', 'author', m.row));
    expect(authors('draft')).toEqual(['ai']);
    expect(authors('failed')).toEqual(['member']);
    expect(statesOf('failed')[0]?.deliveryState?.errorCode).toBe('recipient_unreachable');
    expect(new Set(inbox.flatMap((e) => e.messages).map((m) => m.deliveryState?.state))).toEqual(
      new Set(['stored', 'sent', 'draft', 'failed']),
    );
  });

  it('has made-up addresses and numbers only, all of them kept, and a name written right to left', () => {
    for (const lead of DEMO_LEADS) {
      const { row } = found(lead.name).lead;
      expect(fieldOf('lead', 'email', row)).toBe(lead.email);
      expect(lead.email).toMatch(/@example\.com$/);
      expect(fieldOf('lead', 'phone', row)).toBe(lead.phone);
    }
    expect(DEMO_LEADS.some((lead) => /^\p{Script=Arabic}/u.test(lead.name))).toBe(true);
  });
});

describe('the seeded meetings', () => {
  it('are two confirmed ones in the coming weeks, in hours of a zone other than UTC', async () => {
    const bookings = await rowsOf('schedule_booking');
    expect(bookings.map((b) => fieldOf('schedule_booking', 'title', b)).sort()).toEqual(
      DEMO_MEETINGS.map((m) => m.title).sort(),
    );
    const { rules } = await readScheduleSettings(getTenantDb(tenantId));
    expect(rules.timeZone).not.toBe('UTC');
    for (const intervals of Object.values(rules.weekly)) expect(intervals).not.toEqual([]);
    for (const booking of bookings) {
      expect(fieldOf('schedule_booking', 'status', booking)).toBe('confirmed');
      const start = Date.parse(String(fieldOf('schedule_booking', 'starts_at', booking)));
      expect(start).toBeGreaterThan(now.getTime() + DAY);
      expect(start).toBeLessThan(now.getTime() + rules.maxDaysAhead * DAY);
    }
  });
});

describe('the clock of an answer', () => {
  it('stands at the given time for the work, is put back also after an error, and makes no id of the past', async () => {
    const at = '2020-02-03T04:05:06.000Z';
    const before = new Date();
    const seen = await atTime(at, async () => {
      await Promise.resolve();
      const made = new Date();
      expect(before instanceof Date && made instanceof Date).toBe(true);
      expect(new Date(before.getTime()).getTime()).toBe(before.getTime());
      return { made, ms: Date.now(), id: newId() };
    });
    expect(seen.made.toISOString()).toBe(at);
    expect(seen.made).toBeInstanceOf(Date);
    expect(seen.ms).toBe(Date.parse(at));
    expect(Number.parseInt(seen.id.replace('-', '').slice(0, 12), 16)).toBeGreaterThanOrEqual(
      before.getTime(),
    );
    const failed = atTime(at, async () => {
      throw new Error('no');
    });
    await expect(failed).rejects.toThrow('no');
    expect(Date.now()).toBeGreaterThanOrEqual(before.getTime());
  });
});

describe('seeding again', () => {
  it('makes nothing more, and the four types hold the demo only beside ten of every other type the seed fills', async () => {
    const later = new Date(now.getTime() + HOUR);
    expect(await seedInboxDemo({ tenantId, members, now: later })).toEqual({
      messages: 0,
      bookings: 0,
    });
    const options = {
      ownerId: members.admin,
      perType: 10,
      only: undefined,
      leaveOut: INBOX_DEMO_TYPES,
    };
    // As `pnpm seed` does: the types on a typed table (the ledger's) get no generic record.
    const seeded = seededTypes(schema.types, policy);
    expect(schema.types.filter((t) => !seeded.includes(t)).map((t) => t.key)).toEqual(
      expect.arrayContaining(['ledger_account', 'ledger_entry', 'ledger_line']),
    );
    await fillRecords(store, seeded, options);
    expect(await seedInboxDemo({ tenantId, members, now: later })).toEqual({
      messages: 0,
      bookings: 0,
    });
    const counts: Record<string, number> = {};
    for (const type of schema.types) counts[type.key] = (await rowsOf(type.key)).length;
    expect(counts).toEqual({
      ...Object.fromEntries(schema.types.map((t) => [t.key, seeded.includes(t) ? 10 : 0])),
      lead: DEMO_LEADS.length,
      inbox_conversation: DEMO_LEADS.length,
      inbox_message: LINES,
      schedule_booking: DEMO_MEETINGS.length,
    });
  }, 60_000);

  it('does not make a draft again that a member discarded', async () => {
    const draft = statesOf('draft')[0]?.row.id as string;
    const member = { userId: members.admin, staffId: null, requestId: 'inbox-demo-test' };
    const db = getTenantDb(tenantId);
    const access = await accessFor({
      tenantId,
      user: { id: members.admin },
      features: [],
      db,
      actor: member,
    });
    const { bindings } = await inboxRecords(tenantId);
    await discardDraft({ db, actor: member, ...access }, bindings, draft);
    expect((await seedInboxDemo({ tenantId, members, now })).messages).toBe(0);
    expect(await rowsOf('inbox_message')).toHaveLength(LINES - 1);
  });

  it('refuses a database that is not on this machine, or has no address, by the addresses in use', async () => {
    const hosted = 'postgres://erp_client:hidden@db.example.com:5432/erp';
    const only = /this machine only/;
    try {
      for (const [name, value, why] of [
        ['CLIENT_PLATFORM_DATABASE_URL', hosted, only],
        ['CLIENT_TENANT_DATABASE_URL', hosted, only],
        ['CLIENT_TENANT_DATABASE_URL_X', hosted, only],
        ['CLIENT_TENANT_DATABASE_URL', 'hidden, not a URL', only],
        ['CLIENT_TENANT_DATABASE_URL', '', /TENANT_DATABASE_URL is not set/],
      ] as const) {
        vi.stubEnv(name, value);
        vi.stubEnv('TENANT_DATABASE_URL', '');
        const error = await seedInboxDemo({ tenantId, members }).catch((e: unknown) => e);
        vi.unstubAllEnvs();
        expect(String(error), `${name}=${value}`).toMatch(why);
        expect(String(error)).not.toMatch(/hidden|example/);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
