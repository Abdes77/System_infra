// The notification `inbox.message.received` (step TINBS12; docs/design/part-36.md D14; QINB.16):
// the ingest tells the conversation's assignee, else the lead's, about a new customer message,
// in the change that stores it, at most once per conversation and hour, and only when that
// member may read the conversation now.
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { addOrganizationMember, findOrCreateUser } from '../../src/auth/index.ts';
import { ingestStaged, receivedDedupeKey } from '../../src/inbox/ingest.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import { getKind } from '../../src/notifications/kinds.ts';
import { notificationText } from '../../src/notifications/text.ts';
import {
  addChannel,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  jobContext,
  messageRow,
  rows,
  testMessage,
  unique,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** The CRM template's role `sales`: it may read conversations. */
const SALES_ROLE = '0190f200-0000-7000-8000-000000002002';
const actor = { userId: null, staffId: null, requestId: 'inbox-notify-test' };

interface NotifyTenant extends InboxTenant {
  /** A member with the role `sales`: may read every conversation. */
  reader: string;
  /** A member with no role: may read none. */
  outsider: string;
  channel: StageChannel;
}

async function member(tenantId: string, roles: string[], t: InboxTenant): Promise<string> {
  const userId = await findOrCreateUser(`${unique('m')}@inbox-notify.test`);
  await addOrganizationMember(tenantId, userId);
  await setUserRoles(t.db, actor, userId, roles);
  return userId;
}

async function fresh(): Promise<NotifyTenant> {
  const t = await inboxTenant('innotify');
  await grantFeatures(t.tenantId, ['notifications.inbox']);
  return {
    ...t,
    reader: await member(t.tenantId, [SALES_ROLE], t),
    outsider: await member(t.tenantId, [], t),
    channel: await addChannel(t, 'test'),
  };
}

/** Stages a message of `from` and runs the ingest with the clock at `now`; its message id. */
async function receive(t: NotifyTenant, from: string, now: Date): Promise<string> {
  const { messageId } = await stageInbound(t.db, t.channel, testMessage({ from, text: 'Hi' }));
  await ingestStaged(jobContext(t, messageId), { now: () => now });
  expect((await messageRow(t, messageId))?.state).toBe('stored');
  return messageId;
}

/** Sets a user field `assignee` of a record through the inbox's store. */
async function assign(
  t: InboxTenant,
  key: 'inbox_conversation' | 'lead',
  recordId: string,
  userId: string | null,
): Promise<void> {
  const { store, bindings } = await inboxRecords(t.tenantId);
  const b = bindings[key];
  const row = await store.get(b.typeId, recordId);
  await store.update(b.typeId, recordId, {
    expectedVersion: row?.version as number,
    values: { [b.fields.assignee]: userId },
  });
}

const received = (t: InboxTenant) =>
  rows<{
    user_id: string;
    type_id: string;
    record_id: string;
    subject: Record<string, string>;
    dedupe_key: string;
  }>(
    t,
    `select user_id, type_id, record_id, subject, dedupe_key from tenant.notifications
      where tenant_id = $1::uuid and kind = 'inbox.message.received' order by created_at`,
  );

/** The conversation and lead of the message's thread. */
async function threadOf(t: InboxTenant, messageId: string) {
  const conversationId = (await messageRow(t, messageId))?.conversation_id as string;
  const [identity] = await rows<{ lead_id: string }>(
    t,
    `select i.lead_id from tenant.inbox_threads th
       join tenant.inbox_identities i on i.tenant_id = th.tenant_id and i.id = th.identity_id
      where th.tenant_id = $1::uuid and th.conversation_id = $2::uuid`,
    [conversationId],
  );
  return { conversationId, leadId: identity?.lead_id as string };
}

const HOUR = 3_600_000;
const T0 = new Date('2026-12-11T09:05:00.000Z');

describe('inbox.message.received: the kind', () => {
  it('needs inbox.core, is on in the inbox and as push, in the daily digest by email, with its texts', () => {
    const kind = getKind('inbox.message.received');
    expect(kind).toMatchObject({
      feature: 'inbox.core',
      defaults: { inbox: true, email: 'digest', push: true },
    });
    for (const key of ['title', 'title.noRecord', 'body', 'label']) {
      const text = notificationText(`inbox.message.received.${key}`, 'en');
      expect(text.length).toBeGreaterThan(0);
      expect(text).not.toBe(`inbox.message.received.${key}`);
    }
  });
});

describe('inbox.message.received: the ingest', () => {
  it('tells the assignee once per conversation and hour, with ids only', async () => {
    const t = await fresh();
    const from = unique('visitor-');
    const first = await receive(t, from, T0);
    const { conversationId } = await threadOf(t, first);
    // No assignee yet: nobody is told.
    expect(await received(t)).toEqual([]);
    await assign(t, 'inbox_conversation', conversationId, t.reader);

    const second = await receive(t, from, T0);
    await receive(t, from, new Date(T0.getTime() + 40 * 60_000));
    expect(await received(t)).toEqual([
      {
        user_id: t.reader,
        type_id: t.bindings.inbox_conversation.typeId,
        record_id: conversationId,
        subject: { conversationId, messageId: second },
        dedupe_key: receivedDedupeKey(conversationId, T0),
      },
    ]);

    // The next hour: one more.
    const later = await receive(t, from, new Date(T0.getTime() + HOUR));
    const notes = await received(t);
    expect(notes).toHaveLength(2);
    expect(notes[1]).toMatchObject({ user_id: t.reader, subject: { messageId: later } });
    expect(notes[1]?.dedupe_key).toBe(`inbox.message.received:${conversationId}:2026-12-11T10`);
    // A second conversation in the same hour is told apart.
    expect(receivedDedupeKey(newId(), T0)).not.toBe(receivedDedupeKey(conversationId, T0));
  });

  it("falls back to the lead's assignee when the conversation has none", async () => {
    const t = await fresh();
    const from = unique('visitor-');
    const first = await receive(t, from, T0);
    const { leadId } = await threadOf(t, first);
    await assign(t, 'lead', leadId, t.reader);

    const second = await receive(t, from, T0);
    expect(await received(t)).toMatchObject([
      { user_id: t.reader, subject: { messageId: second } },
    ]);
  });

  it('tells nobody when the assignee may not read the conversation, or is not a member', async () => {
    const t = await fresh();
    const from = unique('visitor-');
    const first = await receive(t, from, T0);
    const { conversationId, leadId } = await threadOf(t, first);

    await assign(t, 'inbox_conversation', conversationId, t.outsider);
    await receive(t, from, T0);
    expect(await received(t)).toEqual([]);

    // Not a member of the tenant (the lead's assignee is not asked: the conversation has one).
    await assign(t, 'inbox_conversation', conversationId, newId());
    await assign(t, 'lead', leadId, t.reader);
    await receive(t, from, new Date(T0.getTime() + HOUR));
    expect(await received(t)).toEqual([]);

    // The message itself is stored all the same.
    const stored = await rows<{ n: number }>(
      t,
      `select count(*)::int as n from tenant.inbox_messages
        where tenant_id = $1::uuid and direction = 'in' and state = 'stored'`,
    );
    expect(stored[0]?.n).toBe(3);
  });
});
