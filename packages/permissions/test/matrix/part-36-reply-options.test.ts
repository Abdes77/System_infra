// K2, part 36: who gets what from `inbox.conversations.replyOptions` (TUI17S01; autobuild/SPEC.md
// QU17.1), through the API as signed-in members of one CRM workspace with a WhatsApp conversation
// whose window is open, a paused AI and one approved template. The read right on the conversation
// decides whether there is an answer at all, the create right on messages `maySend` and the
// templates, the read right on messages the window's end (it gives away when the customer last
// wrote). The server's test helpers are imported by relative path.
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
const read = { read: { allow: true } };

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

// The mover's roles are read again at every call.
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let ws: Workspace;
let conversationId = '';
let closesAt = '';

const call = (m: Member) =>
  answer<ReplyOptions & { code?: string }>(
    app.as(m.session, ws.host).call('inbox.conversations.replyOptions', { id: conversationId }),
  );
async function optionsOf(m: Member): Promise<ReplyOptions> {
  const res = await call(m);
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
const PAUSED = { state: 'paused', pausedUntil: null };
/** The answer of a member with the given rights. */
const expected = (rights: { send: boolean; readMessages: boolean }) => ({
  maySend: rights.send,
  window: { state: 'open', closesAt: rights.readMessages ? closesAt : null },
  ai: PAUSED,
  templates: rights.send ? TEMPLATES : [],
  templatesCut: false,
  templatesUnbound: false,
});

beforeAll(async () => {
  ws = await crmWorkspace('standard', [READER, WRITER, CONDITIONAL, NO_CONVERSATION]);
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
  const wrote = new Date(Date.now() - 3_600_000);
  closesAt = new Date(wrote.getTime() + 24 * 3_600_000).toISOString();
  await inChange(t.db, async (tx) => {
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

  it('a create right with a condition counts as maySend', async () => {
    expect(await optionsOf(await moverAs(CONDITIONAL))).toEqual(
      expected({ send: true, readMessages: true }),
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
