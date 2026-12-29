// Every way a message leaves on a member's word asks what sending asks (TINB4S08e): sending a failed
// message again and approving a draft with another text, through the API, as members with roles of the
// tenant's own. Without the create right on messages or the update right on the conversation the
// answer is FORBIDDEN and nothing of the message, its record or the outbox changes; a message the
// caller may not read stays NOT_FOUND. The channel's daily limit counts a message sent again in the
// day it is sent again, each time, so repeating it has an end.
//
// The cases run at the same time, each as a member who has the case's role while it runs.
import { ForbiddenError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import type { AccessPolicy, AccessRule } from '@erp/records';
import { beforeAll, describe, expect, it } from 'vitest';
import { type InboxBindings, publishedSchema, readBinding } from '../../src/inbox/binding.ts';
import { ingestStaged } from '../../src/inbox/ingest.ts';
import { assertMaySendAs } from '../../src/inbox/leads.ts';
import { MAX_OUTBOUND_PER_CHANNEL_PER_DAY } from '../../src/inbox/limits.ts';
import { queueOutbound } from '../../src/inbox/outbound.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import { testApp } from '../../src/testing.ts';
import {
  addChannel,
  grantFeatures,
  type InboxTenant,
  inChange,
  jobContext,
  messageRow,
  rows,
  testMessage,
} from '../inbox/support.ts';
import { answer, crmWorkspace, type Member, objectOf, type Workspace } from './support.ts';

const LEAD = objectOf('record_type', 'lead').id;
const CONVERSATION = objectOf('record_type', 'inbox_conversation').id;
const MESSAGE = objectOf('record_type', 'inbox_message').id;
const messageField = (key: string) => objectOf('field', key, MESSAGE).id;

const yes = { allow: true };
const onlyWhen = (left: string, right: object) => ({
  allow: true,
  when: { v: 1, root: { op: 'eq', left: { field: left }, right } },
});
interface Rights {
  lead?: object;
  conversation?: object;
  message?: object;
}
const FULL = { conversation: { update: yes }, message: { create: yes } };
/** What each role adds to reading the leads, the conversations and the messages. */
const RIGHTS = {
  reader: {},
  noCreate: { conversation: { update: yes } },
  noUpdate: { message: { create: yes } },
  all: FULL,
  noBody: { ...FULL, message: { create: yes, fields: { [messageField('body')]: 'readonly' } } },
  noAuthor: { ...FULL, message: { create: yes, fields: { [messageField('author')]: 'readonly' } } },
  noPreview: { ...FULL, message: { create: yes, fields: { [messageField('preview')]: 'hidden' } } },
  // Lets nobody send: a member's message has the author `member`.
  asAi: { ...FULL, message: { create: onlyWhen(messageField('author'), { value: 'ai' }) } },
  own: { ...FULL, message: { create: onlyWhen('ownerId', { var: 'user.id' }) } },
  // A link rule: in the conversations they read. With a condition, it is asked of each such message.
  linked: {
    ...FULL,
    message: { create: { allow: true, via: [{ field: messageField('conversation') }] } },
  },
  // Lets nobody send either: the condition of the link rule holds on the AI's messages only.
  linkedAsAi: {
    ...FULL,
    message: {
      create: {
        ...onlyWhen(messageField('author'), { value: 'ai' }),
        via: [{ field: messageField('conversation') }],
      },
    },
  },
  // May send, but not see what a message says.
  blind: { ...FULL, message: { create: yes, fields: { [messageField('body')]: 'hidden' } } },
  noLead: { ...FULL, lead: { read: { allow: false } } },
  inboundOnly: {
    ...FULL,
    message: { create: yes, read: onlyWhen(messageField('direction'), { value: 'in' }) },
  },
} satisfies Record<string, Rights>;
type Role = keyof typeof RIGHTS;
const ROLES = Object.keys(RIGHTS) as Role[];
const roleId = (role: Role) =>
  `0190f300-0000-7000-8000-0000000374${String(ROLES.indexOf(role)).padStart(2, '0')}`;
const roleObjects = ROLES.map((role) => {
  const rights: Rights = RIGHTS[role];
  return {
    id: roleId(role),
    kind: 'role',
    key: `x_send_${role.toLowerCase()}`,
    rev: 1,
    body: {
      name: { en: role },
      grants: {},
      rules: {
        [LEAD]: { read: yes, ...rights.lead },
        [CONVERSATION]: { read: yes, ...rights.conversation },
        [MESSAGE]: { read: yes, ...rights.message },
      },
    },
  } as never;
});

// Roles are read at every request: a member's change from case to case.
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
const actor = { userId: null, staffId: null, requestId: 'inbox-send-rights' };
let ws: Workspace;
let t: InboxTenant;
let b: InboxBindings;
interface Customer {
  leadId: string;
  conversationId: string;
}
/** The customer most cases write to. */
let everyone: Customer;
/** The members no case has at the moment, and the cases that wait for one. */
const idle: Member[] = [];
const waiting: ((member: Member) => void)[] = [];

const call = (path: string, input: unknown, as: Member) =>
  answer<{ data?: { issues?: { path: string; code: string }[] } }>(
    app.as(as.session, ws.host).call(path, input),
  );
/** What a member does, and is answered: the status and, of a refused input, its codes. */
function acts(as: Member) {
  const said = async (path: string, input: unknown) => {
    const { status, data } = await call(path, input, as);
    return [status, ...(data?.data?.issues ?? []).map((issue) => issue.code)];
  };
  return {
    userId: as.userId,
    become: (role: Role) => setUserRoles(ws.db, actor, as.userId, [roleId(role)]),
    /** Sends a text of their own; answers the message's id too. */
    sends: async (to: Customer) => {
      const res = await call(
        'inbox.messages.send',
        { ...to, text: 'Mine', commandId: newId() },
        as,
      );
      return (res.data as unknown as { row: { id: string } }).row.id;
    },
    send: (to: Customer) =>
      said('inbox.messages.send', { ...to, text: 'From a member', commandId: newId() }),
    retry: (messageId: string) => said('inbox.messages.retry', { messageId }),
    approve: (messageId: string, text?: string) =>
      said('inbox.messages.approveDraft', { messageId, ...(text === undefined ? {} : { text }) }),
  };
}
/** Runs `then` as a member of its own who has `role`. */
async function as(role: Role, then: (member: ReturnType<typeof acts>) => Promise<void>) {
  const member = idle.pop() ?? (await new Promise<Member>((resolve) => void waiting.push(resolve)));
  try {
    const who = acts(member);
    await who.become(role);
    await then(who);
  } finally {
    const next = waiting.shift();
    if (next) next(member);
    else idle.push(member);
  }
}

/** A customer who writes on `on`: their lead and conversation. */
async function customer(on: StageChannel): Promise<Customer> {
  const { messageId } = await stageInbound(ws.db, on, testMessage({ text: 'Is anyone there?' }));
  await ingestStaged(jobContext(t, messageId));
  const conversationId = (await messageRow(t, messageId))?.conversation_id as string;
  const { store } = await inboxRecords(t.tenantId);
  const conversation = await store.get(b.inbox_conversation.typeId, conversationId);
  const leadId = conversation?.values[b.inbox_conversation.fields.lead] as string;
  return { conversationId, leadId };
}
const fail = (messageId: string) =>
  inChange(ws.db, (tx) =>
    tx.query(
      `update tenant.inbox_messages set state = 'failed', error_code = 'send_failed', failed_at = now()
        where tenant_id = $1::uuid and message_id = $2::uuid`,
      [tx.tenantId, messageId],
    ),
  );
async function queued(to: Customer, author: 'ai' | 'member', text: string, draft = false) {
  const { store } = await inboxRecords(t.tenantId);
  const by = author === 'member' ? { ...actor, userId: ws.members.admin.userId } : actor;
  const { conversationId } = to;
  const waits = draft ? { draft: { turnId: newId() } } : {};
  const input = { conversationId, author, text, ...waits };
  return (await queueOutbound(ws.db, by, input, store)).messageId;
}
/** A message that was sent and failed for good. */
async function failed(author: 'ai' | 'member' = 'member', to = everyone): Promise<string> {
  const id = await queued(to, author, `Sent once by ${author}`);
  await fail(id);
  return id;
}
const drafted = (to = everyone) => queued(to, 'ai', 'We can come by on Monday.', true);

/** All that is stored of a message: its row, its record and the events that name it. */
async function stored(messageId: string) {
  const { store } = await inboxRecords(t.tenantId);
  const f = b.inbox_message.fields;
  const [record, [row], events] = await Promise.all([
    store.get(b.inbox_message.typeId, messageId),
    rows(
      t,
      `select state, payload, queued_at, sent_again, error_code from tenant.inbox_messages
        where tenant_id = $1::uuid and message_id = $2::uuid`,
      [messageId],
    ),
    rows(
      t,
      `select topic from tenant.outbox
        where tenant_id = $1::uuid and payload->>'messageId' = $2 order by topic`,
      [messageId],
    ),
  ]);
  return {
    row,
    version: record?.version,
    body: record?.values[f.body],
    preview: record?.values[f.preview] ?? null,
    author: record?.values[f.author],
    by: record?.values[f.author_user] ?? null,
    events: events.map((e) => e.topic),
  };
}
/** Runs `act` on each message, and expects its answer and nothing of the message to change. */
const unchanged = (
  ids: readonly string[],
  act: (id: string) => Promise<unknown>,
  answered: unknown[],
) =>
  Promise.all(
    ids.map(async (id) => {
      const before = await stored(id);
      expect(await act(id)).toEqual(answered);
      expect(await stored(id)).toEqual(before);
    }),
  );

beforeAll(async () => {
  ws = await crmWorkspace('standard', roleObjects);
  await grantFeatures(ws.tenantId, ['inbox.core', 'inbox.test', 'inbox.ai.reply']);
  expect((await call('inbox.settings.bind', undefined, ws.members.admin)).status).toBe(200);
  const schema = await publishedSchema(ws.tenantId);
  b = (await readBinding(ws.db, schema)).bindings as InboxBindings;
  t = { tenantId: ws.tenantId, db: ws.db, schema, bindings: b };
  everyone = await customer(await addChannel(t, 'test'));
  const { sales, viewer, limited } = ws.members;
  idle.push(sales, viewer, limited, ws.mover);
}, 120_000);

/** Each role that may not send: whether it may send at all, and approve a draft as it is. */
it.concurrent.each([
  ['reader', 403, false],
  ['noCreate', 403, true],
  ['noUpdate', 200, false],
  ['noBody', 403, true],
  ['noAuthor', 403, true],
  ['asAi', 403, true],
] as const)(
  '%s: no retry and no other text for a draft, FORBIDDEN before anything is written (a send: %s, the draft as it is: %s)',
  (role, sends, approves) =>
    as(role, async (member) => {
      expect(await member.send(everyone)).toEqual([sends]);
      const [mine, ais, draft, same] = await Promise.all([
        failed(),
        failed('ai'),
        drafted(),
        drafted(),
      ]);
      const other = (id: string) => member.approve(id, 'A full roof is free this week.');
      await unchanged([mine, ais], member.retry, [403]);
      await unchanged([draft], other, [403]);
      if (!approves) {
        await unchanged([draft], (id) => member.approve(id), [403]);
        return;
      }
      // Unchanged, or the very same text: approved as the AI's.
      expect(await member.approve(draft)).toEqual([200]);
      expect(await member.approve(same, '  We can come by on Monday. ')).toEqual([200]);
      for (const id of [draft, same]) {
        expect(await stored(id)).toMatchObject({
          row: { state: 'queued' },
          body: 'We can come by on Monday.',
          author: 'ai',
          by: member.userId,
        });
      }
    }),
);

describe('with the right to send', () => {
  it.concurrent('a failed message is queued again, whoever wrote it', () =>
    as('all', async (member) => {
      expect(await member.send(everyone)).toEqual([200]);
      for (const id of await Promise.all([failed(), failed('ai')])) {
        expect(await member.retry(id)).toEqual([200]);
        expect((await stored(id)).row).toMatchObject({ state: 'queued', error_code: null });
      }
    }));

  it.concurrent('who may create only messages of their own sends only their own again', () =>
    as('own', async (member) => {
      await unchanged(await Promise.all([failed(), failed('ai')]), member.retry, [403]);
      const id = await member.sends(everyone);
      await fail(id);
      expect(await member.retry(id)).toEqual([200]);
    }));

  it.concurrent.each(['all', 'own'] as const)(
    '%s: another text for a draft is theirs, as a message they send',
    (role) =>
      as(role, async (member) => {
        const draft = await drafted();
        expect(await member.approve(draft, 'Tuesday works better.')).toEqual([200]);
        expect(await stored(draft)).toMatchObject({
          row: { state: 'queued' },
          body: 'Tuesday works better.',
          preview: 'Tuesday works better.',
          author: 'member',
          by: member.userId,
        });
      }),
  );

  it.concurrent('a link rule lets its holder send, send again and give a draft another text', () =>
    as('linked', async (member) => {
      expect(await member.send(everyone)).toEqual([200]);
      const [ais, draft] = await Promise.all([failed('ai'), drafted()]);
      expect(await member.retry(ais)).toEqual([200]);
      expect(await member.approve(draft, 'Tuesday works better.')).toEqual([200]);
      expect(await stored(draft)).toMatchObject({
        body: 'Tuesday works better.',
        author: 'member',
      });
    }));

  it.concurrent('the condition of a link rule is asked of the message as theirs, not as the AI wrote it', () =>
    as('linkedAsAi', async (member) => {
      expect(await member.send(everyone)).toEqual([403]);
      const [ais, draft] = await Promise.all([failed('ai'), drafted()]);
      await unchanged([ais], member.retry, [403]);
      await unchanged([draft], (id) => member.approve(id, 'Tuesday works better.'), [403]);
    }));

  // Every procedure asks for the update right on the conversation first, so this asks the check itself.
  it.concurrent('a link rule that asks for the right to update the conversation is not met by reading it', async () => {
    const no: AccessRule = { allow: false };
    const rule = (action?: 'read' | 'update'): AccessRule => ({
      allow: true,
      when: { v: 1, root: { op: 'or', args: [] } },
      via: [{ field: messageField('conversation'), ...(action ? { action } : {}) }],
    });
    const { store } = await inboxRecords(t.tenantId);
    const row = await store.get(MESSAGE, await failed());
    if (!row) throw new Error('the message has no record');
    const asks = (create: AccessRule, update: AccessRule) => {
      const type = { read: yes, create: no, update: no, delete: no, hidden: [], readonly: [] };
      const policy: AccessPolicy = {
        types: { [CONVERSATION]: { ...type, update }, [MESSAGE]: { ...type, create } },
      };
      const by = { ...actor, userId: ws.members.sales.userId };
      return assertMaySendAs({ db: ws.db, actor: by, store, schema: t.schema, policy }, b, row);
    };
    await expect(asks(rule('update'), no)).rejects.toThrow(ForbiddenError);
    await asks(rule('update'), yes);
    await asks(rule('read'), no);
    await asks(rule(), no);
  });

  it.concurrent('a preview the caller may not write is not written, and the old one does not stay', () =>
    as('noPreview', async (member) => {
      const draft = await drafted();
      expect(await member.approve(draft, 'Tuesday works better.')).toEqual([200]);
      expect(await stored(draft)).toMatchObject({ body: 'Tuesday works better.', preview: null });
    }));
});

describe('what a refusal tells', () => {
  it.concurrent('a message, or the lead of one, that the caller may not read is NOT_FOUND, failed or not', () =>
    as('inboundOnly', async (member) => {
      const ids = await Promise.all([failed(), queued(everyone, 'ai', 'On its way'), newId()]);
      await unchanged(ids, member.retry, [404]);
      await member.become('noLead');
      expect(await member.send(everyone)).toEqual([404]);
      await unchanged(ids.slice(0, 1), member.retry, [404]);
    }));

  it.concurrent('who may not see the text of a draft cannot learn it by sending it as their own', () =>
    as('blind', async (member) => {
      const draft = await drafted();
      await unchanged([draft], (id) => member.approve(id, 'We can come by on Monday.'), [403]);
      await unchanged([draft], (id) => member.approve(id, 'We can come by on Tuesday.'), [403]);
      expect(await member.approve(draft)).toEqual([200]);
      expect(await stored(draft)).toMatchObject({
        body: 'We can come by on Monday.',
        author: 'ai',
      });
    }));

  it.concurrent('a member without the right hears of the right, not of the state of the message', () =>
    as('reader', async (member) => {
      const sent = await queued(everyone, 'ai', 'On its way');
      await unchanged([sent], member.retry, [403]);
      await member.become('all');
      await unchanged([sent], member.retry, [422, 'inbox_not_failed']);
    }));
});

describe('the daily limit of a channel', () => {
  const LIMIT = [422, 'inbox_send_limit'];
  /** A channel that sent all it may today but `left` messages, and a customer on it. */
  async function channelWith(left: number) {
    const channel = await addChannel(t, 'test');
    const to = await customer(channel);
    await inChange(ws.db, (tx) =>
      tx.query(
        `insert into tenant.inbox_messages
           (tenant_id, message_id, type_id, conversation_id, channel_id, direction, state, command_id)
         select $1::uuid, gen_random_uuid(), $2::uuid, gen_random_uuid(), $3::uuid, 'out', 'sent',
                gen_random_uuid()
           from generate_series(1, $4::int)`,
        [tx.tenantId, b.inbox_message.typeId, channel.id, MAX_OUTBOUND_PER_CHANNEL_PER_DAY - left],
      ),
    );
    return to;
  }
  /** The messages are of two days ago, with all that happened to them. */
  const longAgo = (...ids: string[]) =>
    inChange(ws.db, (tx) =>
      tx.query(
        `update tenant.inbox_messages
            set created_at = created_at - interval '2 days', queued_at = queued_at - interval '2 days'
          where tenant_id = $1::uuid and message_id = any($2::uuid[])`,
        [tx.tenantId, ids],
      ),
    );

  it.concurrent('reached by sends: a retry is refused, and nothing is queued', () =>
    as('all', async (member) => {
      const to = await channelWith(1);
      const id = await failed('member', to);
      await unchanged([id], member.retry, LIMIT);
      expect(await member.send(to)).toEqual(LIMIT);
    }));

  it.concurrent('reached by retries: each one counts in the day it is made, so repeating it has an end', () =>
    as('all', async (member) => {
      const to = await channelWith(3);
      const [id, draft] = await Promise.all([failed('member', to), drafted(to)]);
      await longAgo(id, draft);
      for (let time = 1; time <= 3; time += 1) {
        expect(await member.retry(id), `retry ${time}`).toEqual([200]);
        await fail(id);
      }
      await unchanged([id], member.retry, LIMIT);
      await unchanged([draft], (d) => member.approve(d), LIMIT);
      expect(await member.send(to)).toEqual(LIMIT);

      // What was sent again two days ago is not today's.
      await longAgo(id);
      expect(await member.send(to)).toEqual([200]);
      expect(await member.approve(draft)).toEqual([200]);
      expect(await member.retry(id)).toEqual([200]);
      expect(await member.send(to)).toEqual(LIMIT);
    }));

  it.concurrent('a message of today that is sent again counts twice', () =>
    as('all', async (member) => {
      const to = await channelWith(2);
      const id = await failed('member', to);
      expect(await member.retry(id)).toEqual([200]);
      expect(await member.send(to)).toEqual(LIMIT);
    }));
});
