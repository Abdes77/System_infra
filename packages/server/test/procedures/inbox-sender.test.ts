// What the screen of a lead learns of who sent an e-mail (TUI17, part 36 M1): `senderProven` of the
// message items is `inbox_messages.sender_proven`, for incoming messages alone. It opens nothing: who
// may not read the lead, the message or its text does not learn it.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type InboxBindings, publishedSchema, readBinding } from '../../src/inbox/binding.ts';
import { ingestStaged } from '../../src/inbox/ingest.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import { testApp } from '../../src/testing.ts';
import {
  addChannel,
  emailMessage,
  grantFeatures,
  type InboxTenant,
  inChange,
  jobContext,
  messageRow,
  testMessage,
} from '../inbox/support.ts';
import { answer, crmWorkspace, objectOf, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const LEAD = objectOf('record_type', 'lead').id;
const CONVERSATION = objectOf('record_type', 'inbox_conversation').id;
const MESSAGE = objectOf('record_type', 'inbox_message').id;
const DIRECTION = objectOf('field', 'direction', MESSAGE).id;
const BODY = objectOf('field', 'body', MESSAGE).id;
const read = { read: { allow: true } };
const role = (n: number, key: string, rules: Record<string, unknown>) =>
  ({
    id: `0190f300-0000-7000-8000-00000036190${n}`,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules },
  }) as unknown as ConfigObject;
/** Reads all of a lead but the text of its messages. */
const NO_TEXT = role(1, 'x_sender_no_text', {
  [LEAD]: read,
  [CONVERSATION]: read,
  [MESSAGE]: { ...read, fields: { [BODY]: 'hidden' } },
});
/** Reads the conversations and the messages, and no lead. */
const NO_LEAD = role(2, 'x_sender_no_lead', { [CONVERSATION]: read, [MESSAGE]: read });
/** Reads what the workspace wrote, and not what the customer did. */
const OUTBOUND = role(3, 'x_sender_outbound', {
  [LEAD]: read,
  [CONVERSATION]: read,
  [MESSAGE]: {
    read: {
      allow: true,
      when: { v: 1, root: { op: 'eq', left: { field: DIRECTION }, right: { value: 'out' } } },
    },
  },
});
/** Reads leads and conversations, and no message. */
const NO_MESSAGE = role(4, 'x_sender_no_message', { [LEAD]: read, [CONVERSATION]: read });

// The mover's roles are read again at every call.
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let ws: Workspace;
let t: InboxTenant;
let mail: StageChannel;

interface Item {
  row: { id: string; values: Record<string, unknown> };
  conversationId: string;
  senderProven?: boolean | null;
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', [NO_TEXT, NO_LEAD, OUTBOUND, NO_MESSAGE]);
  await grantFeatures(ws.tenantId, ['inbox.core']);
  const bind = await answer(app.as(ws.members.admin.session, ws.host).call('inbox.settings.bind'));
  expect(bind.status, JSON.stringify(bind.data)).toBe(200);
  const schema = await publishedSchema(ws.tenantId);
  const bindings = (await readBinding(ws.db, schema)).bindings as InboxBindings;
  t = { tenantId: ws.tenantId, db: ws.db, schema, bindings };
  mail = await addChannel(t, 'email');
});

/** A message comes in; its id and its lead. */
async function receive(channel: StageChannel, message: Parameters<typeof stageInbound>[2]) {
  const { messageId } = await stageInbound(t.db, channel, message);
  await ingestStaged(jobContext(t, messageId));
  const row = await messageRow(t, messageId);
  const { data } = await answer<{ row: { values: Record<string, string> } }>(
    app
      .as(ws.members.admin.session, ws.host)
      .call('inbox.conversations.get', { id: row?.conversation_id as string }),
  );
  return {
    messageId,
    conversationId: row?.conversation_id as string,
    leadId: data.row.values[t.bindings.inbox_conversation.fields.lead] as string,
  };
}

const itemOf = async (leadId: string, messageId: string, session = ws.members.sales.session) => {
  const { status, data } = await answer<{ items: Item[] }>(
    app.as(session, ws.host).call('inbox.leads.timeline', { leadId }),
  );
  expect(status, JSON.stringify(data)).toBe(200);
  return data.items.find((i) => i.row.id === messageId);
};

describe('senderProven of a message', () => {
  it.each([
    ['confirmed', true, true],
    ['not confirmed', undefined, false],
  ])('an e-mail whose sender is %s', async (_, senderProven, expected) => {
    const message = emailMessage({ from: `who-${expected}@example.com`, thread: null });
    const { leadId, messageId } = await receive(mail, {
      ...message,
      metadata: { ...message.metadata, ...(senderProven ? { senderProven } : {}) },
    });
    expect((await itemOf(leadId, messageId))?.senderProven).toBe(expected);
    // The conversation's own list says the same.
    const conversationId = (await itemOf(leadId, messageId))?.conversationId as string;
    const { data } = await answer<{ items: Item[] }>(
      app.as(ws.members.sales.session, ws.host).call('inbox.messages.list', { conversationId }),
    );
    expect(data.items.map((i) => i.senderProven)).toEqual([expected]);
  });

  it('nothing is said of one stored before it was kept, nor of another channel', async () => {
    const old = await receive(mail, emailMessage({ from: 'before@example.com', thread: null }));
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_messages set sender_proven = null
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [tx.tenantId, old.messageId],
      ),
    );
    expect((await itemOf(old.leadId, old.messageId))?.senderProven).toBeNull();
    const chat = await receive(await addChannel(t, 'test'), testMessage({ phone: '+15125550188' }));
    expect((await itemOf(chat.leadId, chat.messageId))?.senderProven).toBeNull();
  });

  it('nor of an answer, whatever its row holds', async () => {
    const { leadId, conversationId } = await receive(await addChannel(t, 'test'), testMessage());
    const sent = await answer<Item>(
      app.as(ws.members.admin.session, ws.host).call('inbox.messages.send', {
        ...{ leadId, conversationId, text: 'Hello', commandId: newId() },
      }),
    );
    expect(sent.status, JSON.stringify(sent.data)).toBe(200);
    expect(sent.data.senderProven).toBeNull();
    const messageId = sent.data.row.id;
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_messages set sender_proven = true
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [tx.tenantId, messageId],
      ),
    );
    expect(await itemOf(leadId, messageId)).toMatchObject({ senderProven: null });
  });

  it('an e-mail without a text has it too', async () => {
    const message = emailMessage({ from: 'picture@example.com', thread: null });
    const { leadId, messageId } = await receive(mail, { ...message, text: null });
    const item = await itemOf(leadId, messageId);
    expect(item?.row.values[BODY]).toBeUndefined();
    expect(item?.senderProven).toBe(false);
  });
});

describe('senderProven opens nothing', () => {
  let made: Awaited<ReturnType<typeof receive>>;
  beforeAll(async () => {
    const message = emailMessage({ from: 'rights@example.com', thread: null });
    made = await receive(mail, {
      ...message,
      metadata: { ...message.metadata, senderProven: true },
    });
  });
  /** What the mover, holding `held` alone, is answered by both procedures that give messages. */
  async function asked(held: ConfigObject) {
    const actor = { userId: null, staffId: null, requestId: 'inbox-sender' };
    await setUserRoles(ws.db, actor, ws.mover.userId, [held.id]);
    const as = app.as(ws.mover.session, ws.host);
    const { leadId, conversationId } = made;
    return {
      timeline: await answer<{ items: Item[] }>(as.call('inbox.leads.timeline', { leadId })),
      list: await answer<{ items: Item[] }>(as.call('inbox.messages.list', { conversationId })),
    };
  }

  it('who does not see the text of a message does not learn it', async () => {
    const { timeline, list } = await asked(NO_TEXT);
    for (const { status, data } of [timeline, list]) {
      expect(status).toBe(200);
      expect(data.items.map((i) => i.row.id)).toEqual([made.messageId]);
      expect(data.items[0]?.row.values).not.toHaveProperty(BODY);
      expect(data.items[0]?.senderProven).toBeNull();
    }
  });

  it('who may not read the message, or any, gets no item of it', async () => {
    for (const held of [OUTBOUND, NO_MESSAGE]) {
      const { timeline, list } = await asked(held);
      for (const { data } of [timeline, list]) {
        expect(data.items ?? [], held.key).toEqual([]);
        expect(JSON.stringify(data), held.key).not.toContain('senderProven');
      }
    }
  });

  it('who may not read the lead gets nothing of its timeline', async () => {
    const { timeline } = await asked(NO_LEAD);
    expect(timeline.status).toBe(404);
    expect(JSON.stringify(timeline.data)).not.toContain('senderProven');
  });

  it('another tenant gets nothing of the lead nor of the conversation', async () => {
    const other = await crmWorkspace();
    await grantFeatures(other.tenantId, ['inbox.core']);
    const as = app.as(other.members.admin.session, other.host);
    expect((await answer(as.call('inbox.settings.bind'))).status).toBe(200);
    const { leadId, conversationId } = made;
    for (const res of [
      await answer(as.call('inbox.leads.timeline', { leadId })),
      await answer(as.call('inbox.messages.list', { conversationId })),
    ]) {
      expect(res.status).toBe(404);
      expect(JSON.stringify(res.data)).not.toContain('senderProven');
    }
  });
});
