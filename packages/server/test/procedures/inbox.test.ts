// The inbox's member procedures (step TINBS17; docs/design/part-36.md 5, 6 cases 5 and 8, 13 L3-L4;
// autobuild/SPEC.md QINB.15, QINB.94): records only through the caller's own store, operational
// state only for the ids it returned. A member who may not read conversations gets NOT_FOUND, one
// who may not create messages FORBIDDEN, one who may not update conversations cannot set status
// or assignee; `inbox.leads.list` by latest message with its filters, paging and unread counts,
// and its `unreadOnly` keyset page with unreadable leads dropped; one lead's timeline across two
// channels, a conversation the member cannot read left out, paging stable on equal `sent_at`;
// `markRead`; `send` by lead to the latest inbound conversation, by channel, `inbox_no_channel`,
// another lead's conversation, the same command id twice; `retry` of a failed message.
//
// The tenant is on the CRM template (roles admin, sales, viewer and the tenant's `limited`, which
// has no right on the inbox types) with a role of its own, `x_inbox_email`, held by the mover: it
// reads only leads whose latest message came by email, never sees their `last_message_preview`,
// reads only email conversations, and reads and creates messages. Messages arrive the way the
// product receives them: staged on a channel and stored by the ingest.
import { newId } from '@erp/db/id';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { type InboxBindings, publishedSchema, readBinding } from '../../src/inbox/binding.ts';
import type { NormalizedInbound } from '../../src/inbox/channels/contract.ts';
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
  rows,
  testMessage,
} from '../inbox/support.ts';
import { answer, crmWorkspace, type Member, objectOf, type Workspace } from './support.ts';

const CONVERSATION = objectOf('record_type', 'inbox_conversation').id;
const MESSAGE = objectOf('record_type', 'inbox_message').id;
const LEAD = objectOf('record_type', 'lead').id;
const EMAIL_ROLE = '0190f300-0000-7000-8000-000000036901';
const when = (field: string, value: string) => ({
  v: 1,
  root: { op: 'eq', left: { field }, right: { value } },
});
const emailRole = {
  id: EMAIL_ROLE,
  kind: 'role',
  key: 'x_inbox_email',
  rev: 1,
  body: {
    name: { en: 'Email desk' },
    grants: {},
    rules: {
      [LEAD]: {
        read: { allow: true, when: when(objectOf('field', 'last_channel', LEAD).id, 'email') },
        fields: { [objectOf('field', 'last_message_preview', LEAD).id]: 'hidden' },
      },
      [CONVERSATION]: {
        read: { allow: true, when: when(objectOf('field', 'channel', CONVERSATION).id, 'email') },
      },
      [MESSAGE]: { read: { allow: true }, create: { allow: true } },
    },
  },
} as never;

/**
 * Reads everything of the inbox and creates only messages of its own (`ownerId`), or creates any
 * but may not write their `body`: what the two may not send, they may not send again either.
 */
const OWN_ROLE = '0190f300-0000-7000-8000-000000036902';
const NO_BODY_ROLE = '0190f300-0000-7000-8000-000000036903';
const senderRole = (id: string, key: string, message: Record<string, unknown>) =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: {
      name: { en: key },
      grants: {},
      rules: {
        [LEAD]: { read: { allow: true } },
        [CONVERSATION]: { read: { allow: true } },
        [MESSAGE]: { read: { allow: true }, ...message },
      },
    },
  }) as never;
const ownRole = senderRole(OWN_ROLE, 'x_inbox_own', {
  create: {
    allow: true,
    when: {
      v: 1,
      root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
    },
  },
});
const noBodyRole = senderRole(NO_BODY_ROLE, 'x_inbox_no_body', {
  create: { allow: true },
  fields: { [objectOf('field', 'body', MESSAGE).id]: 'readonly' },
});

interface Row {
  id: string;
  version: number;
  ownerId: string | null;
  values: Record<string, unknown>;
}
interface ConversationItem {
  row: Row;
  channelKind: string | null;
  state: string | null;
}
interface MessageItem {
  row: Row;
  conversationId: string;
  channel: string | null;
  deliveryState: { direction: string; state: string; errorCode: string | null } | null;
}
interface LeadItem {
  row: Row;
  channels: string[];
  lastMessagePreview: string | null;
  lastChannel: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
  lastInboundAt: string | null;
}
interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

// Roles are read at every request: a member's roles change within a test.
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let ws: Workspace;
let t: InboxTenant;
let b: InboxBindings;
let testChannel: StageChannel;
let emailChannel: StageChannel;
/** The member with `x_inbox_email`. */
let desk: Member;

const call = <T = unknown>(path: string, input: unknown, as: Member) =>
  answer<T>(app.as(as.session, ws.host).call(path, input));
const ok = async <T>(path: string, input: unknown, as: Member = ws.members.admin): Promise<T> => {
  const res = await call<T>(path, input, as);
  expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
};
const codesOf = (data: unknown): string[] =>
  ((data as { data?: { issues?: { code: string }[] } }).data?.issues ?? []).map((i) => i.code);

/** Stages `message` on `channel` and runs the ingest on it; the stored message's ids. */
async function receive(channel: StageChannel, message: NormalizedInbound) {
  const { messageId } = await stageInbound(t.db, channel, message);
  await ingestStaged(jobContext(t, messageId));
  const [ids] = await rows<{ conversation_id: string; lead_id: string; state: string }>(
    t,
    `select m.conversation_id, i.lead_id, m.state
       from tenant.inbox_messages m
       join tenant.inbox_threads th
         on th.tenant_id = m.tenant_id and th.conversation_id = m.conversation_id
       join tenant.inbox_identities i on i.tenant_id = th.tenant_id and i.id = th.identity_id
      where m.tenant_id = $1::uuid and m.message_id = $2::uuid`,
    [messageId],
  );
  expect(ids?.state).toBe('stored');
  return {
    messageId,
    conversationId: ids?.conversation_id as string,
    leadId: ids?.lead_id as string,
  };
}

const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const unread = async (leadId: string) =>
  (
    await rows<{ unread_count: number; last_read_by: string | null }>(
      t,
      `select unread_count, last_read_by from tenant.inbox_lead_state
        where tenant_id = $1::uuid and lead_id = $2::uuid`,
      [leadId],
    )
  )[0];
const outboundCount = async () =>
  Number(
    (
      await rows<{ n: number }>(
        t,
        `select count(*)::int as n from tenant.inbox_messages
          where tenant_id = $1::uuid and direction = 'out'`,
      )
    )[0]?.n,
  );

/** The send job's events of a message in the outbox. */
const sendEvents = async (messageId: string) =>
  Number(
    (
      await rows<{ n: number }>(
        t,
        `select count(*)::int as n from tenant.outbox
          where tenant_id = $1::uuid and topic = 'job.inbox.send' and payload->>'messageId' = $2`,
        [messageId],
      )
    )[0]?.n,
  );

/** Every page of a paged procedure, following `nextCursor`. */
async function allPages<T>(path: string, input: Record<string, unknown>, as?: Member) {
  const pages: T[][] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 50; i++) {
    const page = await ok<Page<T>>(path, { ...input, ...(cursor ? { cursor } : {}) }, as);
    pages.push(page.items);
    if (!page.nextCursor) return pages;
    cursor = page.nextCursor;
  }
  throw new Error(`${path}: more than 50 pages`);
}

/**
 * The people of the tenant. Pat writes on both channels with one address: one lead with a test
 * and an email conversation; Pat's latest inbound message came by email. Sam writes by test
 * channel only, Kim by email only, Lee by test channel (three messages at one instant).
 */
const people = {} as Record<
  'pat' | 'sam' | 'kim' | 'lee',
  { leadId: string; conversations: Record<string, string>; messages: string[] }
>;

beforeAll(async () => {
  ws = await crmWorkspace('standard', [emailRole, ownRole, noBodyRole]);
  await grantFeatures(ws.tenantId, ['inbox.core', 'inbox.test']);
  await ok('inbox.settings.bind', undefined);
  const schema = await publishedSchema(ws.tenantId);
  b = (await readBinding(ws.db, schema)).bindings as InboxBindings;
  t = { tenantId: ws.tenantId, db: ws.db, schema, bindings: b };
  testChannel = await addChannel(t, 'test');
  emailChannel = await addChannel(t, 'email');
  await setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 'inbox-test' },
    ws.mover.userId,
    [EMAIL_ROLE],
  );
  desk = ws.mover;

  const pat = 'pat@example.test';
  const p1 = await receive(
    testChannel,
    testMessage({
      from: 'pat-visitor',
      email: pat,
      name: 'Pat',
      sentAt: at(40),
      text: 'Pat on test 1',
    }),
  );
  const p2 = await receive(
    emailChannel,
    emailMessage({ from: pat, name: 'Pat', thread: null, sentAt: at(30), text: 'Pat by email 1' }),
  );
  const p3 = await receive(
    testChannel,
    testMessage({
      from: 'pat-visitor',
      email: pat,
      name: 'Pat',
      sentAt: at(20),
      text: 'Pat on test 2',
    }),
  );
  const p4 = await receive(
    emailChannel,
    emailMessage({ from: pat, name: 'Pat', thread: null, sentAt: at(10), text: 'Pat by email 2' }),
  );
  expect(new Set([p1.leadId, p2.leadId, p3.leadId, p4.leadId]).size).toBe(1);
  expect(p1.conversationId).toBe(p3.conversationId);
  expect(p2.conversationId).toBe(p4.conversationId);
  people.pat = {
    leadId: p1.leadId,
    conversations: { test: p1.conversationId, email: p2.conversationId },
    messages: [p1.messageId, p2.messageId, p3.messageId, p4.messageId],
  };
  const s1 = await receive(
    testChannel,
    testMessage({ from: 'sam-visitor', name: 'Sam', sentAt: at(50), text: 'Sam here' }),
  );
  people.sam = {
    leadId: s1.leadId,
    conversations: { test: s1.conversationId },
    messages: [s1.messageId],
  };
  const k1 = await receive(
    emailChannel,
    emailMessage({
      from: 'kim@example.test',
      name: 'Kim',
      thread: null,
      sentAt: at(5),
      text: 'Kim here',
    }),
  );
  people.kim = {
    leadId: k1.leadId,
    conversations: { email: k1.conversationId },
    messages: [k1.messageId],
  };
  const same = at(60);
  const lee = [];
  for (const text of ['Lee one', 'Lee two', 'Lee three']) {
    lee.push(
      await receive(
        testChannel,
        testMessage({ from: 'lee-visitor', name: 'Lee', sentAt: same, text }),
      ),
    );
  }
  people.lee = {
    leadId: lee[0]?.leadId as string,
    conversations: { test: lee[0]?.conversationId as string },
    messages: lee.map((m) => m.messageId),
  };
}, 180_000);

describe('who may call the member procedures', () => {
  it('answers NOT_FOUND to a member who may not read conversations, messages or leads', async () => {
    const limited = ws.members.limited;
    const { leadId, conversations, messages } = people.pat;
    const conversationId = conversations.email as string;
    for (const [path, input] of [
      ['inbox.conversations.get', { id: conversationId }],
      [
        'inbox.conversations.setStatus',
        { id: conversationId, expectedVersion: 1, status: 'closed' },
      ],
      ['inbox.conversations.assign', { id: conversationId, expectedVersion: 1, userId: null }],
      ['inbox.messages.list', { conversationId }],
      ['inbox.messages.send', { leadId, text: 'Hi', commandId: newId() }],
      ['inbox.messages.retry', { messageId: messages[0] }],
      ['inbox.leads.timeline', { leadId }],
      ['inbox.leads.markRead', { leadId }],
    ] as const) {
      const res = await call(path, input, limited);
      expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(404);
    }
    // A list holds nothing the member may not read.
    for (const path of ['inbox.conversations.list', 'inbox.leads.list']) {
      const res = await call<Page<unknown>>(path, {}, limited);
      if (res.status === 200) expect(res.data.items, path).toEqual([]);
      else expect(res.status, path).toBe(403);
    }
    expect((await unread(leadId))?.unread_count).toBeGreaterThan(0);
  });

  it('answers FORBIDDEN to a member without the create right on messages, and leaves no message', async () => {
    const before = await outboundCount();
    const res = await call(
      'inbox.messages.send',
      { leadId: people.kim.leadId, text: 'From a viewer', commandId: newId() },
      ws.members.viewer,
    );
    expect(res.status, JSON.stringify(res.data)).toBe(403);
    expect(await outboundCount()).toBe(before);
  });

  it('refuses status and assignee to a member without the update right on the conversation', async () => {
    const id = people.sam.conversations.test as string;
    const current = await ok<ConversationItem>('inbox.conversations.get', { id }, ws.members.sales);
    const status = await call(
      'inbox.conversations.setStatus',
      { id, expectedVersion: current.row.version, status: 'closed' },
      ws.members.sales,
    );
    expect(status.status, JSON.stringify(status.data)).toBe(403);
    const assign = await call(
      'inbox.conversations.assign',
      { id, expectedVersion: current.row.version, userId: ws.members.sales.userId },
      ws.members.sales,
    );
    expect(assign.status, JSON.stringify(assign.data)).toBe(403);
    const after = await ok<ConversationItem>('inbox.conversations.get', { id });
    expect(after.row.version).toBe(current.row.version);
    expect(after.row.values[b.inbox_conversation.fields.status]).toBe('open');
    expect(after.row.values[b.inbox_conversation.fields.assignee]).toBeUndefined();
  });

  it('answers inbox_not_bound to a tenant whose inbox is not bound', async () => {
    const other = await crmWorkspace();
    await grantFeatures(other.tenantId, ['inbox.core']);
    const res = await answer(
      app.as(other.members.admin.session, other.host).call('inbox.leads.list', {}),
    );
    expect(res.status).toBe(422);
    expect(codesOf(res.data)).toEqual(['inbox_not_bound']);
  });
});

describe('inbox.conversations', () => {
  it('lists the conversations with their channel kind and thread state; get answers one', async () => {
    const list = await ok<Page<ConversationItem>>('inbox.conversations.list', { limit: 200 });
    const byId = new Map(list.items.map((i) => [i.row.id, i]));
    expect(byId.size).toBe(5);
    expect(byId.get(people.pat.conversations.email as string)).toMatchObject({
      channelKind: 'email',
      state: 'open',
    });
    expect(byId.get(people.pat.conversations.test as string)?.channelKind).toBe('test');
    const one = await ok<ConversationItem>('inbox.conversations.get', {
      id: people.kim.conversations.email,
    });
    expect(one).toMatchObject({ channelKind: 'email', state: 'open' });
    // The desk reads only email conversations: the others are NOT_FOUND and not listed.
    const deskList = await ok<Page<ConversationItem>>('inbox.conversations.list', {}, desk);
    expect(deskList.items.map((i) => i.channelKind).sort()).toEqual(['email', 'email']);
    const hidden = await call(
      'inbox.conversations.get',
      { id: people.pat.conversations.test },
      desk,
    );
    expect(hidden.status).toBe(404);
  });

  it('sets the status and the assignee at the expected version; a stale version is CONFLICT', async () => {
    const id = people.kim.conversations.email as string;
    const current = await ok<ConversationItem>('inbox.conversations.get', { id });
    const pending = await ok<ConversationItem>('inbox.conversations.setStatus', {
      id,
      expectedVersion: current.row.version,
      status: 'pending',
    });
    expect(pending.row.values[b.inbox_conversation.fields.status]).toBe('pending');
    expect(pending.row.version).toBe(current.row.version + 1);
    expect(pending.channelKind).toBe('email');
    const stale = await call(
      'inbox.conversations.setStatus',
      { id, expectedVersion: current.row.version, status: 'closed' },
      ws.members.admin,
    );
    expect(stale.status).toBe(409);
    const assigned = await ok<ConversationItem>('inbox.conversations.assign', {
      id,
      expectedVersion: pending.row.version,
      userId: ws.members.sales.userId,
    });
    expect(assigned.row.values[b.inbox_conversation.fields.assignee]).toBe(ws.members.sales.userId);
    const cleared = await ok<ConversationItem>('inbox.conversations.assign', {
      id,
      expectedVersion: assigned.row.version,
      userId: null,
    });
    expect(cleared.row.values[b.inbox_conversation.fields.assignee]).toBeUndefined();
  });
});

describe('inbox.messages.list', () => {
  it('answers a conversation newest first with each message delivery state; NOT_FOUND for one the member cannot read', async () => {
    const page = await ok<Page<MessageItem>>('inbox.messages.list', {
      conversationId: people.pat.conversations.test,
    });
    expect(page.items.map((i) => i.row.id)).toEqual([
      people.pat.messages[2],
      people.pat.messages[0],
    ]);
    for (const item of page.items) {
      expect(item).toMatchObject({
        conversationId: people.pat.conversations.test,
        channel: 'test',
        deliveryState: { direction: 'in', state: 'stored', errorCode: null },
      });
    }
    const refused = await call(
      'inbox.messages.list',
      { conversationId: people.pat.conversations.test },
      desk,
    );
    expect(refused.status).toBe(404);
    const unknown = await call(
      'inbox.messages.list',
      { conversationId: newId() },
      ws.members.admin,
    );
    expect(unknown.status).toBe(404);
  });
});

describe('inbox.leads.list', () => {
  it('lists the leads by latest message with their platforms, preview and unread count', async () => {
    const page = await ok<Page<LeadItem>>('inbox.leads.list', {});
    expect(page.items.map((i) => i.row.id)).toEqual([
      people.kim.leadId,
      people.pat.leadId,
      people.sam.leadId,
      people.lee.leadId,
    ]);
    expect(page.nextCursor).toBeNull();
    const pat = page.items[1] as LeadItem;
    expect(pat.channels.sort()).toEqual(['email', 'test']);
    expect(pat).toMatchObject({
      lastMessagePreview: 'Pat by email 2',
      lastChannel: 'email',
      unreadCount: 4,
    });
    // Pat's latest message was inbound: the state's time and the record's are the same instant.
    expect(Date.parse(pat.lastInboundAt as string)).toBe(Date.parse(pat.lastMessageAt as string));
    expect((page.items[3] as LeadItem).unreadCount).toBe(3);
  });

  it('filters by channel and by assignee, and pages by the cursor', async () => {
    const email = await ok<Page<LeadItem>>('inbox.leads.list', { filter: { channel: 'email' } });
    expect(email.items.map((i) => i.row.id)).toEqual([people.kim.leadId, people.pat.leadId]);
    const test = await ok<Page<LeadItem>>('inbox.leads.list', { filter: { channel: 'test' } });
    expect(test.items.map((i) => i.row.id)).toEqual([
      people.pat.leadId,
      people.sam.leadId,
      people.lee.leadId,
    ]);

    // Sam's lead is given to the sales member.
    const sam = await ok<Row>('records.get', { typeId: b.lead.typeId, id: people.sam.leadId });
    await ok('records.update', {
      typeId: b.lead.typeId,
      id: sam.id,
      expectedVersion: sam.version,
      values: { [b.lead.fields.assignee]: ws.members.sales.userId },
    });
    const mine = await ok<Page<LeadItem>>('inbox.leads.list', {
      filter: { assignee: ws.members.sales.userId },
    });
    expect(mine.items.map((i) => i.row.id)).toEqual([people.sam.leadId]);
    const nobody = await ok<Page<LeadItem>>('inbox.leads.list', { filter: { assignee: null } });
    expect(nobody.items.map((i) => i.row.id)).toEqual([
      people.kim.leadId,
      people.pat.leadId,
      people.lee.leadId,
    ]);

    const pages = await allPages<LeadItem>('inbox.leads.list', { limit: 3 });
    expect(pages.map((p) => p.length)).toEqual([3, 1]);
    expect(pages.flat().map((i) => i.row.id)).toEqual([
      people.kim.leadId,
      people.pat.leadId,
      people.sam.leadId,
      people.lee.leadId,
    ]);
    const tooMany = await call('inbox.leads.list', { limit: 51 }, ws.members.admin);
    // Out of the contract's bounds: the input is refused before the handler.
    expect(tooMany.status).toBe(400);
  });

  it('keeps hidden fields out and lists only the leads the member may read', async () => {
    const page = await ok<Page<LeadItem>>('inbox.leads.list', {}, desk);
    // The desk reads leads whose latest message came by email.
    expect(page.items.map((i) => i.row.id)).toEqual([people.kim.leadId, people.pat.leadId]);
    for (const item of page.items) {
      expect(item.lastMessagePreview).toBeNull();
      expect(item.row.values[b.lead.fields.last_message_preview]).toBeUndefined();
      expect(JSON.stringify(item)).not.toContain('by email 2');
      expect(item.lastChannel).toBe('email');
    }
  });

  it('pages unreadOnly by the lead state, drops leads the member cannot read, and marks a lead read', async () => {
    // Everyone is unread: Kim, Pat, Sam, Lee by latest message.
    const pages = await allPages<LeadItem>('inbox.leads.list', {
      filter: { unreadOnly: true },
      limit: 2,
    });
    expect(pages.map((p) => p.map((i) => i.row.id))).toEqual([
      [people.kim.leadId, people.pat.leadId],
      [people.sam.leadId, people.lee.leadId],
    ]);
    // The desk's first page holds both email leads; its second page is empty (Sam and Lee are
    // unreadable) though the state rows exist.
    const deskPages = await allPages<LeadItem>(
      'inbox.leads.list',
      { filter: { unreadOnly: true }, limit: 2 },
      desk,
    );
    expect(deskPages.map((p) => p.map((i) => i.row.id))).toEqual([
      [people.kim.leadId, people.pat.leadId],
      [],
    ]);
    const filtered = await ok<Page<LeadItem>>('inbox.leads.list', {
      filter: { unreadOnly: true, channel: 'test' },
    });
    expect(filtered.items.map((i) => i.row.id)).toEqual([
      people.pat.leadId,
      people.sam.leadId,
      people.lee.leadId,
    ]);
    const bad = await call(
      'inbox.leads.list',
      { filter: { unreadOnly: true }, cursor: 'not-a-cursor' },
      ws.members.admin,
    );
    expect(bad.status).toBe(422);

    // Sam is read by the viewer (read on the lead is enough).
    await ok('inbox.leads.markRead', { leadId: people.sam.leadId }, ws.members.viewer);
    expect(await unread(people.sam.leadId)).toEqual({
      unread_count: 0,
      last_read_by: ws.members.viewer.userId,
    });
    const after = await ok<Page<LeadItem>>('inbox.leads.list', { filter: { unreadOnly: true } });
    expect(after.items.map((i) => i.row.id)).toEqual([
      people.kim.leadId,
      people.pat.leadId,
      people.lee.leadId,
    ]);
    const listed = await ok<Page<LeadItem>>('inbox.leads.list', {});
    expect(listed.items.find((i) => i.row.id === people.sam.leadId)?.unreadCount).toBe(0);
    // The desk cannot read Sam's lead: NOT_FOUND, and nothing changes.
    const refused = await call('inbox.leads.markRead', { leadId: people.lee.leadId }, desk);
    expect(refused.status).toBe(404);
    expect((await unread(people.lee.leadId))?.unread_count).toBe(3);
  });
});

describe('inbox.leads.timeline', () => {
  it('answers the lead messages across both channels newest first', async () => {
    const page = await ok<Page<MessageItem>>('inbox.leads.timeline', { leadId: people.pat.leadId });
    expect(page.items.map((i) => i.row.id)).toEqual([...people.pat.messages].reverse());
    expect(page.items.map((i) => i.channel)).toEqual(['email', 'test', 'email', 'test']);
    expect(page.items.map((i) => i.conversationId)).toEqual([
      people.pat.conversations.email,
      people.pat.conversations.test,
      people.pat.conversations.email,
      people.pat.conversations.test,
    ]);
    for (const item of page.items) expect(item.deliveryState?.state).toBe('stored');
    // No message of another lead.
    const all = new Set(page.items.map((i) => i.row.id));
    for (const id of [...people.kim.messages, ...people.sam.messages])
      expect(all.has(id)).toBe(false);
  });

  it('leaves out a conversation the member cannot read, without a sign', async () => {
    const page = await ok<Page<MessageItem>>(
      'inbox.leads.timeline',
      { leadId: people.pat.leadId },
      desk,
    );
    expect(page.items.map((i) => i.row.id)).toEqual([
      people.pat.messages[3],
      people.pat.messages[1],
    ]);
    expect(page.items.every((i) => i.channel === 'email')).toBe(true);
    expect(JSON.stringify(page)).not.toContain(people.pat.conversations.test as string);
    expect(page.nextCursor).toBeNull();
    // A lead the desk cannot read is NOT_FOUND; so is a lead that does not exist.
    expect((await call('inbox.leads.timeline', { leadId: people.sam.leadId }, desk)).status).toBe(
      404,
    );
    expect((await call('inbox.leads.timeline', { leadId: newId() }, desk)).status).toBe(404);
  });

  it('pages stably over messages with the same sent_at', async () => {
    const one = await ok<Page<MessageItem>>('inbox.leads.timeline', { leadId: people.lee.leadId });
    const pages = await allPages<MessageItem>('inbox.leads.timeline', {
      leadId: people.lee.leadId,
      limit: 1,
    });
    expect(pages.map((p) => p.length)).toEqual([1, 1, 1]);
    const ids = pages.flat().map((i) => i.row.id);
    expect(ids).toEqual(one.items.map((i) => i.row.id));
    expect([...ids].sort()).toEqual([...people.lee.messages].sort());
    const again = await allPages<MessageItem>('inbox.leads.timeline', {
      leadId: people.lee.leadId,
      limit: 2,
    });
    expect(again.flat().map((i) => i.row.id)).toEqual(ids);
    const tooMany = await call(
      'inbox.leads.timeline',
      { leadId: people.lee.leadId, limit: 101 },
      ws.members.admin,
    );
    // Out of the contract's bounds: the input is refused before the handler.
    expect(tooMany.status).toBe(400);
  });
});

describe('inbox.messages.send', () => {
  it('sends by lead to the conversation of the latest inbound message, and sets unread to 0', async () => {
    const commandId = newId();
    const sent = await ok<MessageItem>('inbox.messages.send', {
      leadId: people.pat.leadId,
      text: '  We can come on Monday.  ',
      commandId,
    });
    expect(sent).toMatchObject({
      conversationId: people.pat.conversations.email,
      channel: 'email',
      deliveryState: { direction: 'out', state: 'queued', errorCode: null },
    });
    const m = b.inbox_message.fields;
    expect(sent.row.values).toMatchObject({
      [m.conversation]: people.pat.conversations.email,
      [m.direction]: 'out',
      [m.author]: 'member',
      [m.author_user]: ws.members.admin.userId,
      [m.body]: 'We can come on Monday.',
    });
    expect((await unread(people.pat.leadId))?.unread_count).toBe(0);
    expect(await sendEvents(sent.row.id)).toBe(1);

    // The same command id again answers the first message and writes nothing.
    const before = await outboundCount();
    const again = await ok<MessageItem>('inbox.messages.send', {
      leadId: people.pat.leadId,
      text: 'We can come on Monday.',
      commandId,
    });
    expect(again.row.id).toBe(sent.row.id);
    expect(await outboundCount()).toBe(before);

    // Another member with that command id gets key_reused: neither the first message nor a send.
    const reused = await call(
      'inbox.messages.send',
      { leadId: people.pat.leadId, text: 'From the desk', commandId },
      desk,
    );
    expect(reused.status).toBe(422);
    expect(codesOf(reused.data)).toEqual(['key_reused']);
    expect(JSON.stringify(reused.data)).not.toContain(sent.row.id);
    expect(await outboundCount()).toBe(before);
  });

  it('sends by channel, and answers inbox_no_channel for a channel the lead has no conversation on', async () => {
    const byChannel = await ok<MessageItem>('inbox.messages.send', {
      leadId: people.pat.leadId,
      channel: 'test',
      text: 'Also here',
      commandId: newId(),
    });
    expect(byChannel).toMatchObject({
      conversationId: people.pat.conversations.test,
      channel: 'test',
    });
    const before = await outboundCount();
    const none = await call(
      'inbox.messages.send',
      { leadId: people.pat.leadId, channel: 'whatsapp', text: 'Hello', commandId: newId() },
      ws.members.admin,
    );
    expect(none.status).toBe(422);
    expect(codesOf(none.data)).toEqual(['inbox_no_channel']);
    // The desk cannot read Pat's test conversation: none on that channel for them.
    const deskNone = await call(
      'inbox.messages.send',
      { leadId: people.pat.leadId, channel: 'test', text: 'Hello', commandId: newId() },
      desk,
    );
    expect(deskNone.status).toBe(422);
    expect(codesOf(deskNone.data)).toEqual(['inbox_no_channel']);
    expect(await outboundCount()).toBe(before);
  });

  it('sends to a given conversation of the lead; never to a conversation of another lead or one the member cannot read', async () => {
    const given = await ok<MessageItem>('inbox.messages.send', {
      leadId: people.kim.leadId,
      conversationId: people.kim.conversations.email,
      text: 'Thanks Kim',
      commandId: newId(),
    });
    expect(given.conversationId).toBe(people.kim.conversations.email);
    const before = await outboundCount();
    const other = await call(
      'inbox.messages.send',
      {
        leadId: people.kim.leadId,
        conversationId: people.pat.conversations.email,
        text: 'Wrong person',
        commandId: newId(),
      },
      ws.members.admin,
    );
    expect(other.status).toBe(404);
    const unreadable = await call(
      'inbox.messages.send',
      {
        leadId: people.pat.leadId,
        conversationId: people.pat.conversations.test,
        text: 'Not mine to read',
        commandId: newId(),
      },
      desk,
    );
    expect(unreadable.status).toBe(404);
    // The desk may create messages: a reply to Pat goes to the email conversation.
    const deskSent = await ok<MessageItem>(
      'inbox.messages.send',
      { leadId: people.pat.leadId, text: 'From the desk', commandId: newId() },
      desk,
    );
    expect(deskSent.conversationId).toBe(people.pat.conversations.email);
    expect(await outboundCount()).toBe(before + 1);
  });
});

describe('inbox.messages.send and a website visitor who typed the address (review repair F-2)', () => {
  let widget: StageChannel;
  const send = (leadId: string, rest: Record<string, unknown> = {}) =>
    call<MessageItem>(
      'inbox.messages.send',
      { leadId, text: 'The gate code is 4417.', commandId: newId(), ...rest },
      ws.members.admin,
    );
  /** The visitor writes in the website chat with what they typed into its start form. */
  const visit = (input: Parameters<typeof testMessage>[0]) =>
    receive(widget, { ...testMessage(input), channel: 'widget' });
  const outOf = async (conversationId: string) =>
    (
      await rows<{ n: number }>(
        t,
        `select count(*)::int as n from tenant.inbox_messages
          where tenant_id = $1::uuid and direction = 'out' and conversation_id = $2::uuid`,
        [conversationId],
      )
    )[0]?.n;

  beforeAll(async () => {
    widget = await addChannel(t, 'widget');
  });

  it("a reply to the lead goes to the person's own conversation, though the visitor wrote last; the chat only when the member names it", async () => {
    const vera = 'vera@example.test';
    const v = await receive(emailChannel, emailMessage({ from: vera, thread: null, text: 'Hi' }));
    const chat = await visit({ email: vera, text: 'It is me, Vera, what was my gate code?' });
    expect(chat.leadId).toBe(v.leadId);

    const sent = await send(v.leadId);
    expect(sent.status, JSON.stringify(sent.data)).toBe(200);
    expect(sent.data.conversationId).toBe(v.conversationId);
    const asked = await send(v.leadId, { channel: 'widget' });
    expect(asked.status).toBe(422);
    expect(codesOf(asked.data)).toEqual(['inbox_no_channel']);
    expect(await outOf(chat.conversationId)).toBe(0);

    const named = await send(v.leadId, { conversationId: chat.conversationId });
    expect(named.status, JSON.stringify(named.data)).toBe(200);
    expect(named.data.conversationId).toBe(chat.conversationId);
  });

  it('a visitor alone on the lead is answered; once another visitor typed the same address the member must name the chat', async () => {
    const email = 'only-typed@example.test';
    const first = await visit({ email, text: 'Do you repair roofs?' });
    const alone = await send(first.leadId);
    expect(alone.status, JSON.stringify(alone.data)).toBe(200);
    expect(alone.data.conversationId).toBe(first.conversationId);

    const second = await visit({ email, text: 'What did you answer me?' });
    expect(second.leadId).toBe(first.leadId);
    const refused = await send(first.leadId);
    expect(refused.status).toBe(422);
    expect(codesOf(refused.data)).toEqual(['inbox_no_channel']);
    expect(await outOf(second.conversationId)).toBe(0);
  });
});

describe('inbox.messages.retry', () => {
  it('queues a failed outbound message again, once; refuses any other message', async () => {
    const sent = await ok<MessageItem>('inbox.messages.send', {
      leadId: people.kim.leadId,
      text: 'This one fails',
      commandId: newId(),
    });
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_messages
            set state = 'failed', error_code = 'send_failed', failed_at = now()
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [tx.tenantId, sent.row.id],
      ),
    );
    const listed = await ok<Page<MessageItem>>('inbox.messages.list', {
      conversationId: people.kim.conversations.email,
    });
    expect(listed.items.find((i) => i.row.id === sent.row.id)?.deliveryState).toMatchObject({
      state: 'failed',
      errorCode: 'send_failed',
    });
    expect(await sendEvents(sent.row.id)).toBe(1);
    expect(await ok('inbox.messages.retry', { messageId: sent.row.id })).toEqual({
      state: 'queued',
    });
    expect(await sendEvents(sent.row.id)).toBe(2);
    const [row] = await rows<{ state: string; error_code: string | null }>(
      t,
      `select state, error_code from tenant.inbox_messages
        where tenant_id = $1::uuid and message_id = $2::uuid`,
      [sent.row.id],
    );
    expect(row).toEqual({ state: 'queued', error_code: null });
    const again = await call('inbox.messages.retry', { messageId: sent.row.id }, ws.members.admin);
    expect(again.status).toBe(422);
    expect(codesOf(again.data)).toEqual(['inbox_not_failed']);
    const inbound = await call(
      'inbox.messages.retry',
      { messageId: people.kim.messages[0] },
      ws.members.admin,
    );
    expect(inbound.status).toBe(422);
    expect(
      (await call('inbox.messages.retry', { messageId: newId() }, ws.members.admin)).status,
    ).toBe(404);
  });

  /** A message sent by `as` to `leadId` that failed for good. */
  const failedOf = async (as: Member, to: { leadId: string; conversationId: string }) => {
    const sent = await ok<MessageItem>(
      'inbox.messages.send',
      { ...to, text: 'Sent once', commandId: newId() },
      as,
    );
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_messages set state = 'failed', failed_at = now()
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [tx.tenantId, sent.row.id],
      ),
    );
    return sent.row.id;
  };
  const stateOf = async (messageId: string) =>
    (
      await rows<{ state: string }>(
        t,
        `select state from tenant.inbox_messages
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [messageId],
      )
    )[0]?.state;
  const kim = () => ({
    leadId: people.kim.leadId,
    conversationId: people.kim.conversations.email as string,
  });
  const as = (role: string) =>
    setUserRoles(
      ws.db,
      { userId: null, staffId: null, requestId: 'inbox-test' },
      ws.mover.userId,
      [role],
    );

  it('asks the rights of a send: a member who may not send does not send again', async () => {
    const theirs = await failedOf(ws.members.admin, kim());
    const refused = async (member: Member, messageId: string, status: number) => {
      const res = await call('inbox.messages.retry', { messageId }, member);
      expect(res.status, JSON.stringify(res.data)).toBe(status);
      expect(await stateOf(messageId)).toBe('failed');
      expect(await sendEvents(messageId)).toBe(1);
    };
    // Reads the message, has no create right on messages.
    await refused(ws.members.viewer, theirs, 403);
    // The desk may create messages, and reads neither this conversation nor its lead.
    const hidden = await failedOf(ws.members.admin, {
      leadId: people.sam.leadId,
      conversationId: people.sam.conversations.test as string,
    });
    await refused(desk, hidden, 404);

    // A create rule with a condition holds for the message sent again, as for one sent.
    await as(OWN_ROLE);
    await refused(ws.mover, theirs, 403);
    const own = await failedOf(ws.mover, kim());
    expect(await ok('inbox.messages.retry', { messageId: own }, ws.mover)).toEqual({
      state: 'queued',
    });
    // A member who may not write a message's text does not send one.
    await as(NO_BODY_ROLE);
    await refused(ws.mover, theirs, 403);

    // Another member's failed message goes again for one who may send.
    expect(await ok('inbox.messages.retry', { messageId: theirs }, ws.members.sales)).toEqual({
      state: 'queued',
    });
  });
});
