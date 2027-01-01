// K2, part 36: who gets what from `inbox.conversations.replyOptions` (TUI17S01; autobuild/SPEC.md
// QU17.1), through the API as signed-in members of one CRM workspace with a WhatsApp conversation
// whose window is open, a paused AI and one approved template. The read right on the conversation
// decides whether there is an answer at all, the create right on messages `maySend` and the
// templates, the read right on messages the window's end (it gives away when the customer last
// wrote): a read right with a condition gets it only when the caller's own store returns the
// customer's last message with its time. The server's test helpers are imported by relative path.
import type { ConfigObject } from '@erp/config';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  type InboxBindings,
  publishedSchema,
  readBinding,
} from '../../../server/src/inbox/binding.ts';
import { ingestStaged } from '../../../server/src/inbox/ingest.ts';
import type { ReplyOptions } from '../../../server/src/inbox/reply-options.ts';
import { stageInbound } from '../../../server/src/inbox/stage.ts';
import { testApp } from '../../../server/src/testing.ts';
import { TEST_BUSINESS } from '../../../server/test/inbox/ai/fixtures.ts';
import {
  addChannel,
  grantFeatures,
  inChange,
  jobContext,
  messageRow,
  testMessage,
} from '../../../server/test/inbox/support.ts';
import {
  answer,
  crmWorkspace,
  type Member,
  objectOf,
  type Workspace,
} from '../../../server/test/procedures/support.ts';

const CONVERSATION = objectOf('record_type', 'inbox_conversation').id;
const MESSAGE = objectOf('record_type', 'inbox_message').id;
const DIRECTION = objectOf('field', 'direction', MESSAGE).id;
const AUTHOR = objectOf('field', 'author', MESSAGE).id;
const BODY = objectOf('field', 'body', MESSAGE).id;
const SENT_AT = objectOf('field', 'sent_at', MESSAGE).id;
const read = { read: { allow: true } };
const direction = (value: 'in' | 'out') => ({
  v: 1,
  root: { op: 'eq', left: { field: DIRECTION }, right: { value } },
});

const role = (n: number, key: string, rules: Record<string, unknown>) =>
  ({
    id: `0190f300-0000-7000-8000-00000036170${n}`,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules },
  }) as unknown as ConfigObject;
/** Reads conversations; nothing on messages. */
const READER = role(1, 'x_reply_reader', { [CONVERSATION]: read });
/** Reads conversations and writes messages it may not read. */
const WRITER = role(2, 'x_reply_writer', {
  [CONVERSATION]: read,
  [MESSAGE]: { read: { allow: false }, create: { allow: true } },
});
/** Creates messages under a condition only: `inbox.messages.send` decides it. */
const CONDITIONAL = role(3, 'x_reply_conditional', {
  [CONVERSATION]: read,
  [MESSAGE]: {
    ...read,
    create: {
      allow: true,
      when: { v: 1, root: { op: 'eq', left: { field: DIRECTION }, right: { value: 'in' } } },
    },
  },
});
/** Writes messages, and may not read any conversation. */
const NO_CONVERSATION = role(4, 'x_reply_no_conversation', {
  [MESSAGE]: { ...read, create: { allow: true } },
});

/** Reads the customer's messages only. */
const INBOUND = role(5, 'x_reply_inbound', {
  [CONVERSATION]: read,
  [MESSAGE]: { read: { allow: true, when: direction('in') } },
});
/** Reads the workspace's own messages only, and writes them: never what the customer wrote. */
const OUTBOUND = role(6, 'x_reply_outbound', {
  [CONVERSATION]: read,
  [MESSAGE]: { read: { allow: true, when: direction('out') }, create: { allow: true } },
});
/** Reads every message, without the time it was sent. */
const NO_TIME = role(7, 'x_reply_no_time', {
  [CONVERSATION]: read,
  [MESSAGE]: { ...read, fields: { [SENT_AT]: 'hidden' } },
});
/** Reads the customer's messages by a condition, and may not see the field the condition reads. */
const NO_DIRECTION = role(8, 'x_reply_no_direction', {
  [CONVERSATION]: read,
  [MESSAGE]: { read: { allow: true, when: direction('in') }, fields: { [DIRECTION]: 'hidden' } },
});

/** Reads every message, without who wrote it. */
const NO_AUTHOR = role(9, 'x_reply_no_author', {
  [CONVERSATION]: read,
  [MESSAGE]: { ...read, fields: { [AUTHOR]: 'hidden' } },
});

/** Creates messages, and may not write their text: `inbox.messages.send` refuses them (TINB4S08e). */
const NO_TEXT = role(0, 'x_reply_no_text', {
  [CONVERSATION]: read,
  [MESSAGE]: { ...read, create: { allow: true }, fields: { [BODY]: 'readonly' } },
});

// The mover's roles are read again at every call.
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let ws: Workspace;
let conversationId = '';
/** A second conversation, of another customer, left as the ingest wrote it. */
let untouchedId = '';
/** One of a channel on which the AI answers by itself, held by nobody. */
let answeredId = '';
let closesAt = '';

const call = (m: Member, id: string = conversationId) =>
  answer<ReplyOptions & { code?: string }>(
    app.as(m.session, ws.host).call('inbox.conversations.replyOptions', { id }),
  );
async function optionsOf(m: Member, id: string = conversationId): Promise<ReplyOptions> {
  const res = await call(m, id);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}
/** The mover, holding `held` alone. */
async function moverAs(held: ConfigObject): Promise<Member> {
  await setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 'k2-reply-options' },
    ws.mover.userId,
    [held.id],
  );
  return ws.mover;
}

const TEMPLATES = [
  {
    name: 'hello',
    language: 'en_US',
    body: 'Hi {{1}}',
    positional: true,
    params: [{ key: '1' }],
  },
];
/** The answer of a member with the given rights. */
const expected = (rights: { send: boolean; readMessages: boolean }) => ({
  maySend: rights.send,
  window: { state: 'open', closesAt: rights.readMessages ? closesAt : null },
  ai: { state: 'paused', ...(rights.readMessages ? { pausedUntil: null } : {}) },
  templates: rights.send ? TEMPLATES : [],
  templatesCut: false,
  templatesUnbound: false,
});

beforeAll(async () => {
  ws = await crmWorkspace('standard', [
    READER,
    WRITER,
    CONDITIONAL,
    NO_CONVERSATION,
    INBOUND,
    OUTBOUND,
    NO_TIME,
    NO_DIRECTION,
    NO_AUTHOR,
    NO_TEXT,
  ]);
  await grantFeatures(ws.tenantId, ['inbox.core', 'inbox.whatsapp', 'inbox.ai.reply']);
  const bind = await answer(
    app.as(ws.members.admin.session, ws.host).call('inbox.settings.bind', undefined),
  );
  expect(bind.status, JSON.stringify(bind.data)).toBe(200);
  const schema = await publishedSchema(ws.tenantId);
  const bindings = (await readBinding(ws.db, schema)).bindings as InboxBindings;
  const t = { tenantId: ws.tenantId, db: ws.db, schema, bindings };
  const channel = await addChannel(t, 'whatsapp');
  const { messageId } = await stageInbound(t.db, channel, {
    ...testMessage(),
    channel: 'whatsapp',
  });
  await ingestStaged(jobContext(t, messageId));
  conversationId = (await messageRow(t, messageId))?.conversation_id as string;
  const second = await stageInbound(t.db, channel, { ...testMessage(), channel: 'whatsapp' });
  await ingestStaged(jobContext(t, second.messageId));
  untouchedId = (await messageRow(t, second.messageId))?.conversation_id as string;
  expect(untouchedId).not.toBe(conversationId);
  const wrote = new Date(Date.now() - 3_600_000);
  closesAt = new Date(wrote.getTime() + 24 * 3_600_000).toISOString();
  const other = await addChannel(t, 'whatsapp');
  const third = await stageInbound(t.db, other, { ...testMessage(), channel: 'whatsapp' });
  await ingestStaged(jobContext(t, third.messageId));
  answeredId = (await messageRow(t, third.messageId))?.conversation_id as string;
  await inChange(t.db, async (tx) => {
    await tx.query(
      `update tenant.inbox_channels set ai_mode = 'auto'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, other.id],
    );
    await tx.query(
      `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::text::jsonb)
       on conflict (tenant_id) do update set ai = excluded.ai`,
      [tx.tenantId, JSON.stringify({ enabled: true, business: TEST_BUSINESS })],
    );
    await tx.query(
      `update tenant.inbox_threads set last_inbound_at = $3::timestamptz,
              ai_paused_until = 'infinity', ai_paused_reason = 'member'
        where tenant_id = $1::uuid and conversation_id = $2::uuid`,
      [tx.tenantId, conversationId, wrote.toISOString()],
    );
    await tx.query(
      `insert into tenant.inbox_wa_templates
         (tenant_id, channel_id, name, language, status, components)
       values ($1::uuid, $2::uuid, 'hello', 'en_US', 'approved',
               '[{"type":"BODY","text":"Hi {{1}}"}]')`,
      [tx.tenantId, channel.id],
    );
  });
}, 180_000);

describe('part 36 K2: inbox.conversations.replyOptions', () => {
  it.each(['admin', 'sales'] as const)('%s may send and gets everything', async (name) => {
    expect(await optionsOf(ws.members[name])).toEqual(expected({ send: true, readMessages: true }));
  });

  it('viewer may not send and gets no templates, but the window and the AI', async () => {
    expect(await optionsOf(ws.members.viewer)).toEqual(
      expected({ send: false, readMessages: true }),
    );
  });

  it('a role that reads conversations and not messages does not learn when the window ends', async () => {
    expect(await optionsOf(await moverAs(READER))).toEqual(
      expected({ send: false, readMessages: false }),
    );
    // Also not when it may write them.
    expect(await optionsOf(await moverAs(WRITER))).toEqual(
      expected({ send: true, readMessages: false }),
    );
  });

  it("a read right on messages with a condition learns the window's end only with the customer's last message", async () => {
    // The window's end as a reader of every message gets it, on a thread the ingest wrote.
    const whole = (await optionsOf(ws.members.admin, untouchedId)).window;
    expect(whole).toEqual({ state: 'open', closesAt: expect.any(String) });
    for (const id of [conversationId, untouchedId]) {
      const end = id === conversationId ? closesAt : whole.closesAt;
      // The customer's messages are theirs to read: the store returns the one the end is counted from.
      expect((await optionsOf(await moverAs(INBOUND), id)).window, id).toEqual({
        state: 'open',
        closesAt: end,
      });
      // The condition leaves the customer's messages out: the state, not the end.
      const outbound = await optionsOf(await moverAs(OUTBOUND), id);
      expect(outbound.window, id).toEqual({ state: 'open', closesAt: null });
      expect(outbound.maySend).toBe(true);
      // The time of a message is hidden from the role: the end would give it away.
      expect((await optionsOf(await moverAs(NO_TIME), id)).window, id).toEqual({
        state: 'open',
        closesAt: null,
      });
      // The store refuses the question over a field hidden from the role: no end, and no error.
      expect((await optionsOf(await moverAs(NO_DIRECTION), id)).window, id).toEqual({
        state: 'open',
        closesAt: null,
      });
    }
  });

  it("a customer's message the caller reads that is older than the last one does not give the end", async () => {
    // The customer wrote again, as far as the thread knows, after the message the store returns.
    await inChange(ws.db, (tx) =>
      tx.query(
        `update tenant.inbox_threads set last_inbound_at = now() + interval '1 minute'
          where tenant_id = $1::uuid and conversation_id = $2::uuid`,
        [tx.tenantId, untouchedId],
      ),
    );
    expect((await optionsOf(ws.members.admin, untouchedId)).window.closesAt).toEqual(
      expect.any(String),
    );
    expect((await optionsOf(await moverAs(INBOUND), untouchedId)).window).toEqual({
      state: 'open',
      closesAt: null,
    });
  });

  it('whether the AI answers by itself is for those who read every message with its author', async () => {
    const on = { state: 'on', pausedUntil: null };
    const aiFor = async (m: Member) => (await optionsOf(m, answeredId)).ai;
    for (const name of ['admin', 'sales', 'viewer'] as const) {
      expect(await aiFor(ws.members[name]), name).toEqual({ ...on, mode: 'auto' });
    }
    // The time of a message says nothing of it.
    expect(await aiFor(await moverAs(NO_TIME))).toEqual({ ...on, mode: 'auto' });
    for (const held of [READER, WRITER, INBOUND, OUTBOUND, NO_DIRECTION, NO_AUTHOR]) {
      expect(await aiFor(await moverAs(held)), held.key).toEqual(on);
    }
  });

  it('when a hold ends is for those who read every message with its author and its time', async () => {
    // A colleague's answer holds the AI for a set time: its end tells when they answered.
    const end = new Date(Date.now() + 5 * 3_600_000).toISOString();
    await inChange(ws.db, (tx) =>
      tx.query(
        `update tenant.inbox_threads set ai_paused_until = $3::timestamptz,
                ai_paused_reason = 'member'
          where tenant_id = $1::uuid and conversation_id = $2::uuid`,
        [tx.tenantId, untouchedId, end],
      ),
    );
    const aiFor = async (m: Member) => (await optionsOf(m, untouchedId)).ai;
    for (const name of ['admin', 'sales', 'viewer'] as const) {
      expect(await aiFor(ws.members[name]), name).toEqual({ state: 'paused', pausedUntil: end });
    }
    for (const held of [READER, WRITER, INBOUND, OUTBOUND, NO_TIME, NO_DIRECTION, NO_AUTHOR]) {
      expect(await aiFor(await moverAs(held)), held.key).toEqual({ state: 'paused' });
    }
  });

  it('a create right with a condition counts as maySend', async () => {
    expect(await optionsOf(await moverAs(CONDITIONAL))).toEqual(
      expected({ send: true, readMessages: true }),
    );
  });

  it('a create right without the right to write the text is no right to send', async () => {
    expect(await optionsOf(await moverAs(NO_TEXT))).toEqual(
      expected({ send: false, readMessages: true }),
    );
  });

  it('a role without the conversation type is NOT_FOUND, whatever it may do with messages', async () => {
    for (const m of [ws.members.limited, await moverAs(NO_CONVERSATION)]) {
      const res = await call(m);
      expect(res.status, JSON.stringify(res.data)).toBe(404);
      expect(res.data.code).toBe('NOT_FOUND');
    }
  });
});
