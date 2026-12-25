// The inbox AI's procedures (TINB3S08; autobuild/SPEC.md QINB.49, QINB.50; docs/design/part-36.md
// 5): `inbox.ai.settings.get` and `.set` (round trip, a stale version, 16,385 bytes refused, a
// setting out of bounds named by its path), a channel's `aiMode` (needs `inbox.ai.reply`), and the
// member procedures `inbox.conversations.takeOver` (24 hours, `'released'`, the whole lead) and
// `.release` (only the threads the caller can read and update; a turn only where a customer
// message is unanswered), `inbox.messages.approveDraft` (unedited and edited, queued, sent through
// the test transport, the conversation answered; in `draft` mode a later customer message gets a
// new draft) and `.discardDraft`; `NOT_FOUND` for a conversation or draft the caller cannot read
// or of another tenant, `FORBIDDEN` without the update right, `inbox_not_draft`.
//
// The tenant is on the CRM template: `admin` reads and updates every conversation, `sales` reads
// every conversation and updates the ones it owns, `viewer` only reads, `limited` has no right on
// the inbox types. The mover holds a role of its own, `x_inbox_ai_email`: it reads and updates
// only email conversations, reads and creates messages and reads leads. A second tenant, `other`,
// lacks `inbox.ai.reply`. Messages arrive as the product receives them (staged, then the ingest);
// drafts are the AI's (`queueOutbound` with a draft, as the reply job writes them, or the reply
// job itself with a scripted model); sends run the send job on the test transport.
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { recordTablesOf } from '@erp/records/testing';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { modelHooks } from '../../src/adapters/model.ts';
import { inboxModelHooks } from '../../src/inbox/ai/model.ts';
import { replyHooks } from '../../src/inbox/ai/reply/claim.ts';
import { INBOX_REPLY_JOB, runReply } from '../../src/inbox/ai/reply/job.ts';
import { AI_SETTINGS_MAX_BYTES } from '../../src/inbox/ai/settings.ts';
import { type InboxBindings, publishedSchema, readBinding } from '../../src/inbox/binding.ts';
import type { NormalizedInbound } from '../../src/inbox/channels/contract.ts';
import { MemoryTestTransport } from '../../src/inbox/channels/test/transport.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../src/inbox/ingest.ts';
import { queueOutbound } from '../../src/inbox/outbound.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { INBOX_SEND_JOB, runSend, sendHooks } from '../../src/inbox/send/job.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import type { TenantState } from '../../src/middleware/tenant-state.ts';
import { testApp } from '../../src/testing.ts';
import { TEST_BUSINESS } from '../inbox/ai/fixtures.ts';
import {
  addChannel,
  emailMessage,
  grantFeatures,
  type InboxTenant,
  inChange,
  jobContext,
  rows,
  testMessage,
  unique,
} from '../inbox/support.ts';
import { answer, crmWorkspace, type Member, objectOf, type Workspace } from './support.ts';

const CONVERSATION = objectOf('record_type', 'inbox_conversation').id;
const MESSAGE = objectOf('record_type', 'inbox_message').id;
const LEAD = objectOf('record_type', 'lead').id;
const EMAIL_ONLY = {
  v: 1,
  root: {
    op: 'eq',
    left: { field: objectOf('field', 'channel', CONVERSATION).id },
    right: { value: 'email' },
  },
};
const deskRole = {
  id: '0190f300-0000-7000-8000-000000036911',
  kind: 'role',
  key: 'x_inbox_ai_email',
  rev: 1,
  body: {
    name: { en: 'Email desk with the AI' },
    grants: {},
    rules: {
      [LEAD]: { read: { allow: true } },
      [CONVERSATION]: {
        read: { allow: true, when: EMAIL_ONLY },
        update: { allow: true, when: EMAIL_ONLY },
      },
      [MESSAGE]: { read: { allow: true }, create: { allow: true } },
    },
  },
} as never;

/**
 * Reads the inbox and updates conversations: approves a draft as the AI wrote it. `x_no_create`
 * may create no message, `x_no_body` may, but not write its `body`.
 */
const NO_CREATE_ROLE = '0190f300-0000-7000-8000-000000036912';
const NO_BODY_ROLE = '0190f300-0000-7000-8000-000000036913';
const approverRole = (id: string, key: string, message: Record<string, unknown>) =>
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
        [CONVERSATION]: { read: { allow: true }, update: { allow: true } },
        [MESSAGE]: { read: { allow: true }, ...message },
      },
    },
  }) as never;
const approverRoles = [
  approverRole(NO_CREATE_ROLE, 'x_no_create', {}),
  approverRole(NO_BODY_ROLE, 'x_no_body', {
    create: { allow: true },
    fields: { [objectOf('field', 'body', MESSAGE).id]: 'readonly' },
  }),
];

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface Channel {
  id: string;
  kind: string;
  aiMode: string;
  version: number;
}
interface SettingsAnswer {
  settings: Record<string, unknown> & {
    enabled: boolean;
    persona: { botName: string };
    conversation: { replyWaitSeconds: number };
  };
  version: number;
  issues: { path: string; code: string }[];
}

// Roles are read at every request: a member's roles change within a test.
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let ws: Workspace;
let other: Workspace;
let t: InboxTenant;
let o: InboxTenant;
let b: InboxBindings;
let testChannel: StageChannel;
let emailChannel: StageChannel;
let otherChannel: StageChannel;
/** The mover with `x_inbox_ai_email`. */
let desk: Member;
let transport: MemoryTestTransport;

const call = <T = unknown>(path: string, input: unknown, as: Member, w: Workspace = ws) =>
  answer<T>(app.as(as.session, w.host).call(path, input));
const ok = async <T>(path: string, input: unknown, as: Member = ws.members.admin): Promise<T> => {
  const res = await call<T>(path, input, as);
  expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
};
const issuesOf = (data: unknown): { path: string; code: string }[] =>
  ((data as { data?: { issues?: { path: string; code: string }[] } }).data?.issues ?? []).map(
    (i) => ({ path: i.path, code: i.code }),
  );

/** Stages `message` on `channel` of `tenant` and runs the ingest; the stored message's ids. */
async function receive(channel: StageChannel, message: NormalizedInbound, tenant = t) {
  const { messageId } = await stageInbound(tenant.db, channel, message);
  await ingestStaged(jobContext(tenant, messageId));
  const [ids] = await rows<{ conversation_id: string; lead_id: string }>(
    tenant,
    `select m.conversation_id, i.lead_id
       from tenant.inbox_messages m
       join tenant.inbox_threads th
         on th.tenant_id = m.tenant_id and th.conversation_id = m.conversation_id
       join tenant.inbox_identities i on i.tenant_id = th.tenant_id and i.id = th.identity_id
      where m.tenant_id = $1::uuid and m.message_id = $2::uuid`,
    [messageId],
  );
  return {
    messageId,
    conversationId: ids?.conversation_id as string,
    leadId: ids?.lead_id as string,
  };
}

/** A new lead who writes on the test channel and by email: its two conversations. */
async function twoChannelLead() {
  const email = `${unique('lead')}@example.test`;
  const visitor = unique('visitor-');
  const onTest = await receive(
    testChannel,
    testMessage({ from: visitor, email, name: 'Pat', text: 'Is anyone there?' }),
  );
  const byEmail = await receive(
    emailChannel,
    emailMessage({ from: email, name: 'Pat', thread: null, text: 'Writing by email too.' }),
  );
  expect(byEmail.leadId).toBe(onTest.leadId);
  return { leadId: onTest.leadId, test: onTest.conversationId, email: byEmail.conversationId };
}

interface Thread {
  paused_until: string | null;
  reason: string | null;
  by: string | null;
  handled: number;
  seq: number;
  hours: number | null;
}
async function threadOf(conversationId: string): Promise<Thread | undefined> {
  const [row] = await rows<Thread & Record<string, unknown>>(
    t,
    `select ai_paused_until::text as paused_until, ai_paused_reason as reason, ai_paused_by as by,
            handled_through_seq as handled, message_seq as seq,
            case when ai_paused_until <> 'infinity'
                 then extract(epoch from (ai_paused_until - now())) / 3600 end as hours
       from tenant.inbox_threads where tenant_id = $1::uuid and conversation_id = $2::uuid`,
    [conversationId],
  );
  return row;
}

/** The outbox events of `topic` naming the conversation. */
const replyEvents = async (conversationId: string) =>
  Number(
    (
      await rows<{ n: number }>(
        t,
        `select count(*)::int as n from tenant.outbox
          where tenant_id = $1::uuid and topic = 'job.${INBOX_REPLY_JOB}'
            and payload->>'conversationId' = $2`,
        [conversationId],
      )
    )[0]?.n,
  );
const sendEvents = async (messageId: string) =>
  Number(
    (
      await rows<{ n: number }>(
        t,
        `select count(*)::int as n from tenant.outbox
          where tenant_id = $1::uuid and topic = 'job.${INBOX_SEND_JOB}'
            and payload->>'messageId' = $2`,
        [messageId],
      )
    )[0]?.n,
  );

async function messageState(messageId: string) {
  const [row] = await rows<{ state: string; payload: unknown; queued_at: Date | null }>(
    t,
    `select state, payload, queued_at from tenant.inbox_messages
      where tenant_id = $1::uuid and message_id = $2::uuid`,
    [messageId],
  );
  return row;
}

async function outOf(conversationId: string) {
  return rows<{ message_id: string; state: string }>(
    t,
    `select message_id, state from tenant.inbox_messages
      where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'
      order by created_at, message_id`,
    [conversationId],
  );
}

/** The message record as the inbox's system store reads it (every field). */
async function messageRecord(messageId: string): Promise<Row | null> {
  const { store } = await inboxRecords(t.tenantId);
  return store.get(b.inbox_message.typeId, messageId);
}
const field = (row: Row | null, key: keyof InboxBindings['inbox_message']['fields'] & string) =>
  row?.values[(b.inbox_message.fields as Record<string, string>)[key] as string];

/** An AI draft in the conversation, as the reply job writes it in `draft` mode. */
async function draftIn(conversationId: string, text: string, tenant = t): Promise<string> {
  const { store } = await inboxRecords(tenant.tenantId);
  const queued = await queueOutbound(
    tenant.db,
    { userId: null, staffId: null, requestId: `job:${newId()}` },
    { conversationId, author: 'ai', text, draft: { turnId: newId() } },
    store,
  );
  expect(queued.state).toBe('draft');
  return queued.messageId;
}

function sendContext(messageId: string): JobContext {
  const eventId = newId();
  return {
    job: INBOX_SEND_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
    event: {
      id: eventId,
      topic: `job.${INBOX_SEND_JOB}`,
      payload: { messageId } as Json,
      createdAt: new Date(),
    },
    idempotencyKey: `${INBOX_SEND_JOB}:${eventId}`,
    commit: (change) => commitChange(t.db, change),
  };
}

function replyContext(conversationId: string): JobContext {
  const eventId = newId();
  return {
    job: INBOX_REPLY_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
    event: {
      id: eventId,
      topic: INBOX_MESSAGE_STORED,
      payload: { conversationId, messageId: newId(), direction: 'in', author: 'customer' } as Json,
      createdAt: new Date(),
    },
    idempotencyKey: `${INBOX_REPLY_JOB}:${eventId}`,
    commit: (change) => commitChange(t.db, change),
  };
}

type GenerateResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
const textStep = (text: string): GenerateResult => ({
  content: [{ type: 'text', text }],
  finishReason: { unified: 'stop', raw: 'end_turn' },
  usage: {
    inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 5, text: 5, reasoning: 0 },
  },
  warnings: [],
});

/** One statement as the table owner, inside the tenant (no procedure changes an owner). */
async function setOwner(recordId: string, userId: string) {
  const { records } = await recordTablesOf(t.db);
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    await c.query(`update ${records} set owner_id = $2::uuid where id = $1::uuid`, [
      recordId,
      userId,
    ]);
    await c.query('commit');
  });
}

async function auditOf(action: string) {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const found = await c.query<{ detail: Record<string, unknown> }>(
      'select detail from tenant.audit_log where action = $1 order by at, id',
      [action],
    );
    await c.query('commit');
    return found.map((r) => r.detail);
  });
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', [deskRole, ...approverRoles]);
  other = await crmWorkspace('standard');
  await grantFeatures(ws.tenantId, ['inbox.core', 'inbox.test', 'inbox.email', 'inbox.ai.reply']);
  await grantFeatures(other.tenantId, ['inbox.core', 'inbox.test']);
  await ok('inbox.settings.bind', undefined);
  expect((await call('inbox.settings.bind', undefined, other.members.admin, other)).status).toBe(
    200,
  );
  const schema = await publishedSchema(ws.tenantId);
  b = (await readBinding(ws.db, schema)).bindings as InboxBindings;
  t = { tenantId: ws.tenantId, db: ws.db, schema, bindings: b };
  const otherSchema = await publishedSchema(other.tenantId);
  o = {
    tenantId: other.tenantId,
    db: other.db,
    schema: otherSchema,
    bindings: (await readBinding(other.db, otherSchema)).bindings as InboxBindings,
  };
  testChannel = await addChannel(t, 'test');
  emailChannel = await addChannel(t, 'email');
  otherChannel = await addChannel(o, 'test');
  await setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 'inbox-ai-test' },
    ws.mover.userId,
    ['0190f300-0000-7000-8000-000000036911'],
  );
  desk = ws.mover;
  // The AI on: the test channel drafts, the email channel replies (through the procedure).
  const settings = await ok<SettingsAnswer>('inbox.ai.settings.get', undefined);
  await ok('inbox.ai.settings.set', {
    expectedVersion: settings.version,
    settings: { enabled: true, business: TEST_BUSINESS, hours: { afterHoursMode: 'normal' } },
  });
  const { items } = await ok<{ items: Channel[] }>('inbox.channels.list', undefined);
  for (const [channel, aiMode] of [
    [testChannel, 'draft'],
    [emailChannel, 'auto'],
  ] as const) {
    const row = items.find((c) => c.id === channel.id) as Channel;
    await ok('inbox.channels.update', { id: row.id, expectedVersion: row.version, aiMode });
  }
}, 180_000);

beforeEach(() => {
  transport = new MemoryTestTransport();
  sendHooks.testTransport = transport;
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
  // Past the debounce.
  replyHooks.now = () => new Date(Date.now() + 6_000);
  replyHooks.modelBudgetMs = null;
});

afterEach(() => {
  modelHooks.languageModel = null;
  sendHooks.testTransport = null;
  replyHooks.now = () => new Date();
});

afterAll(async () => {
  await withConn('dispatch', 'tenant', async (c) => {
    const ids = [ws?.tenantId, other?.tenantId].filter(Boolean);
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
}, 30_000);

describe('inbox.ai.settings', () => {
  it('round trip: get answers the stored settings and their version, set stores them at that version', async () => {
    const before = await ok<SettingsAnswer>('inbox.ai.settings.get', undefined);
    expect(before.settings.enabled).toBe(true);
    expect(before.issues).toEqual([]);
    const next = {
      ...before.settings,
      persona: { ...before.settings.persona, botName: 'Robin' },
      // Under the 6 s past the debounce the reply job of the draft-mode case runs at.
      conversation: { ...before.settings.conversation, replyWaitSeconds: 4 },
    };
    const set = await ok<SettingsAnswer>('inbox.ai.settings.set', {
      expectedVersion: before.version,
      settings: next,
    });
    expect(set.version).toBe(before.version + 1);
    expect(set.settings.persona.botName).toBe('Robin');
    const after = await ok<SettingsAnswer>('inbox.ai.settings.get', undefined);
    expect(after).toEqual({ settings: set.settings, version: set.version, issues: [] });
    // Keys left out take their defaults.
    expect(after.settings.optOut).toMatchObject({ stopWords: expect.arrayContaining(['stop']) });
    // The audit names the changed sections and the version, never a value.
    const [last] = (await auditOf('inbox.ai.settings.set')).slice(-1);
    expect(last).toEqual({ sections: ['conversation', 'persona'], version: set.version });
    expect(JSON.stringify(await auditOf('inbox.ai.settings.set'))).not.toContain('Robin');
  });

  it('answers CONFLICT to a stale version and stores nothing', async () => {
    const before = await ok<SettingsAnswer>('inbox.ai.settings.get', undefined);
    const stale = await call(
      'inbox.ai.settings.set',
      { expectedVersion: before.version - 1, settings: { ...before.settings, enabled: false } },
      ws.members.admin,
    );
    expect(stale.status, JSON.stringify(stale.data)).toBe(409);
    expect(await ok<SettingsAnswer>('inbox.ai.settings.get', undefined)).toEqual(before);
  });

  it('refuses 16,385 bytes and a setting out of bounds, named by its path', async () => {
    const before = await ok<SettingsAnswer>('inbox.ai.settings.get', undefined);
    // `{"x":"…"}` of exactly AI_SETTINGS_MAX_BYTES + 1 bytes.
    const big = { x: 'a'.repeat(AI_SETTINGS_MAX_BYTES + 1 - 8) };
    expect(Buffer.byteLength(JSON.stringify(big))).toBe(16_385);
    const tooLarge = await call(
      'inbox.ai.settings.set',
      { expectedVersion: before.version, settings: big },
      ws.members.admin,
    );
    expect(tooLarge.status).toBe(422);
    expect(issuesOf(tooLarge.data)).toEqual([{ path: 'settings', code: 'too_large' }]);

    const outOfBounds = await call(
      'inbox.ai.settings.set',
      {
        expectedVersion: before.version,
        settings: { ...before.settings, conversation: { replyWaitSeconds: 901 } },
      },
      ws.members.admin,
    );
    expect(outOfBounds.status).toBe(422);
    expect(issuesOf(outOfBounds.data)).toEqual([
      { path: 'settings.conversation.replyWaitSeconds', code: 'too_big' },
    ]);
    expect(await ok<SettingsAnswer>('inbox.ai.settings.get', undefined)).toEqual(before);
  });

  it('needs the grant customize', async () => {
    for (const member of [ws.members.sales, ws.members.viewer]) {
      const res = await call('inbox.ai.settings.get', undefined, member);
      expect(res.status, member.role).toBe(403);
    }
  });
});

describe('inbox.channels.update: aiMode', () => {
  it('sets the mode and answers it in the channel summary', async () => {
    const { items } = await ok<{ items: Channel[] }>('inbox.channels.list', undefined);
    expect(items.find((c) => c.id === testChannel.id)?.aiMode).toBe('draft');
    const email = items.find((c) => c.id === emailChannel.id) as Channel;
    expect(email.aiMode).toBe('auto');
    const off = await ok<Channel>('inbox.channels.update', {
      id: email.id,
      expectedVersion: email.version,
      aiMode: 'off',
    });
    expect(off).toMatchObject({ aiMode: 'off', version: email.version + 1 });
    const back = await ok<Channel>('inbox.channels.update', {
      id: email.id,
      expectedVersion: off.version,
      aiMode: 'auto',
    });
    expect(back.aiMode).toBe('auto');
  });

  it('answers feature_off without inbox.ai.reply and changes nothing', async () => {
    const { items } = (
      await call<{ items: Channel[] }>('inbox.channels.list', undefined, other.members.admin, other)
    ).data;
    const channel = items.find((c) => c.id === otherChannel.id) as Channel;
    expect(channel.aiMode).toBe('off');
    const res = await call(
      'inbox.channels.update',
      { id: channel.id, expectedVersion: channel.version, aiMode: 'auto' },
      other.members.admin,
      other,
    );
    expect(res.status).toBe(422);
    expect(issuesOf(res.data)).toEqual([{ path: 'aiMode', code: 'feature_off' }]);
    const again = await call<{ items: Channel[] }>(
      'inbox.channels.list',
      undefined,
      other.members.admin,
      other,
    );
    expect(again.data.items.find((c) => c.id === channel.id)).toMatchObject({
      aiMode: 'off',
      version: channel.version,
    });
  });
});

describe('inbox.conversations.takeOver', () => {
  it('holds every open thread of the lead for 24 hours, for the caller', async () => {
    const lead = await twoChannelLead();
    const res = await ok<{ id: string; aiState: string; pausedUntil: string | null }>(
      'inbox.conversations.takeOver',
      { id: lead.test },
    );
    expect(res).toMatchObject({ id: lead.test, aiState: 'paused' });
    const hours = (Date.parse(res.pausedUntil as string) - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(23.9);
    expect(hours).toBeLessThanOrEqual(24);
    for (const id of [lead.test, lead.email]) {
      const thread = await threadOf(id);
      expect(thread).toMatchObject({ reason: 'member', by: ws.members.admin.userId });
      expect(Number(thread?.hours)).toBeGreaterThan(23.9);
    }
  });

  it("with until 'released' holds the lead until a member releases it", async () => {
    const lead = await twoChannelLead();
    const res = await ok<{ aiState: string; pausedUntil: string | null }>(
      'inbox.conversations.takeOver',
      { id: lead.email, until: 'released' },
    );
    expect(res).toEqual({ id: lead.email, aiState: 'paused', pausedUntil: null });
    for (const id of [lead.test, lead.email]) {
      expect((await threadOf(id))?.paused_until).toBe('infinity');
    }
  });

  it('answers NOT_FOUND to a conversation the caller cannot read or of another tenant, FORBIDDEN without the update right; nothing held', async () => {
    const lead = await twoChannelLead();
    const elsewhere = await receive(otherChannel, testMessage({ text: 'Other tenant' }), o);
    const cases: [Member, string, number][] = [
      [ws.members.limited, lead.test, 404],
      [desk, lead.test, 404],
      [ws.members.admin, elsewhere.conversationId, 404],
      [ws.members.admin, newId(), 404],
      [ws.members.viewer, lead.test, 403],
      [ws.members.sales, lead.test, 403],
    ];
    for (const [member, id, status] of cases) {
      for (const path of ['inbox.conversations.takeOver', 'inbox.conversations.release']) {
        const res = await call(path, { id }, member);
        expect(res.status, `${path} as ${member.role}: ${JSON.stringify(res.data)}`).toBe(status);
      }
    }
    expect((await threadOf(lead.test))?.paused_until).toBeNull();
    expect((await threadOf(lead.email))?.paused_until).toBeNull();
    const [otherThread] = await rows<{ paused: string | null }>(
      o,
      `select ai_paused_until::text as paused from tenant.inbox_threads
        where tenant_id = $1::uuid and conversation_id = $2::uuid`,
      [elsewhere.conversationId],
    );
    expect(otherThread?.paused).toBeNull();
  });
});

describe('inbox.conversations.release', () => {
  it('clears only the threads the caller can read; a hold out of reach keeps the lead paused and starts no turn', async () => {
    const lead = await twoChannelLead();
    await ok('inbox.conversations.takeOver', { id: lead.test, until: 'released' });
    // The desk reads and updates only the email conversation.
    const res = await ok<{ id: string; aiState: string }>(
      'inbox.conversations.release',
      { id: lead.email },
      desk,
    );
    expect(res).toEqual({ id: lead.email, aiState: 'paused' });
    expect((await threadOf(lead.email))?.paused_until).toBeNull();
    expect((await threadOf(lead.test))?.paused_until).toBe('infinity');
    expect(await replyEvents(lead.email)).toBe(0);
    expect(await replyEvents(lead.test)).toBe(0);
  });

  it('clears only the threads the caller may update: a member who reads both conversations but owns one', async () => {
    const lead = await twoChannelLead();
    await ok('inbox.conversations.takeOver', { id: lead.test, until: 'released' });
    await setOwner(lead.test, ws.members.sales.userId);
    const res = await ok<{ aiState: string }>(
      'inbox.conversations.release',
      { id: lead.test },
      ws.members.sales,
    );
    expect(res.aiState).toBe('paused');
    expect((await threadOf(lead.test))?.paused_until).toBeNull();
    expect((await threadOf(lead.email))?.paused_until).toBe('infinity');
    expect(await replyEvents(lead.test)).toBe(0);
  });

  it('clears the whole lead for a member who reaches every thread, and queues a turn only for an unanswered customer message', async () => {
    const lead = await twoChannelLead();
    await ok('inbox.conversations.takeOver', { id: lead.test });
    // The email conversation's customer message was answered.
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_threads set handled_through_seq = message_seq
          where tenant_id = $1::uuid and conversation_id = $2::uuid`,
        [tx.tenantId, lead.email],
      ),
    );
    const res = await ok<{ id: string; aiState: string }>('inbox.conversations.release', {
      id: lead.email,
    });
    expect(res).toEqual({ id: lead.email, aiState: 'on' });
    expect((await threadOf(lead.test))?.paused_until).toBeNull();
    expect((await threadOf(lead.email))?.paused_until).toBeNull();
    expect(await replyEvents(lead.test)).toBe(1);
    expect(await replyEvents(lead.email)).toBe(0);
  });
});

describe('inbox.messages.approveDraft and discardDraft', () => {
  it('approves an unedited draft: still the AI, approved by the caller, queued, sent, the conversation answered', async () => {
    const lead = await twoChannelLead();
    const draftId = await draftIn(lead.test, 'We can come by on Monday.');
    expect(await sendEvents(draftId)).toBe(0);
    const res = await ok('inbox.messages.approveDraft', { messageId: draftId });
    expect(res).toEqual({ messageId: draftId, state: 'queued' });
    const row = await messageState(draftId);
    expect(row).toMatchObject({ state: 'queued', payload: null });
    expect(row?.queued_at).not.toBeNull();
    expect(await sendEvents(draftId)).toBe(1);
    const record = await messageRecord(draftId);
    expect(field(record, 'author')).toBe('ai');
    expect(field(record, 'author_user')).toBe(ws.members.admin.userId);
    const thread = await threadOf(lead.test);
    expect(thread?.handled).toBe(thread?.seq);
    // An approval does not pause the AI.
    expect(thread?.paused_until).toBeNull();

    await runSend(sendContext(draftId));
    expect((await messageState(draftId))?.state).toBe('sent');
    expect(transport.deliveries.map((d) => d.message)).toEqual([
      expect.objectContaining({ text: 'We can come by on Monday.' }),
    ]);
  });

  it('approves an edited draft: the text replaced, the caller its author, the edited text sent', async () => {
    const lead = await twoChannelLead();
    const draftId = await draftIn(lead.test, 'We can come by on Monday.');
    const edited = '  Tuesday works better for us.  ';
    await ok('inbox.messages.approveDraft', { messageId: draftId, text: edited });
    const record = await messageRecord(draftId);
    expect(field(record, 'body')).toBe('Tuesday works better for us.');
    expect(field(record, 'preview')).toBe('Tuesday works better for us.');
    expect(field(record, 'author')).toBe('member');
    expect(field(record, 'author_user')).toBe(ws.members.admin.userId);
    const audit = (await auditOf('inbox.message.approve')).slice(-1)[0];
    expect(audit).toEqual({ conversationId: lead.test, edited: true });
    await runSend(sendContext(draftId));
    expect((await messageState(draftId))?.state).toBe('sent');
    expect(transport.deliveries.map((d) => d.message)).toEqual([
      expect.objectContaining({ text: 'Tuesday works better for us.' }),
    ]);
  });

  it('in draft mode: after an approval the next customer message gets a new draft', async () => {
    const visitor = unique('visitor-');
    modelHooks.languageModel = new MockLanguageModelV4({
      doGenerate: async () => textStep('We can take a look this week.'),
    });
    const first = await receive(testChannel, testMessage({ from: visitor, text: 'Roof leak.' }));
    await runReply(replyContext(first.conversationId));
    const [draft] = await outOf(first.conversationId);
    expect(draft?.state).toBe('draft');
    await ok('inbox.messages.approveDraft', { messageId: draft?.message_id });
    await receive(testChannel, testMessage({ from: visitor, text: 'Also the gutter.' }));
    await runReply(replyContext(first.conversationId));
    const out = await outOf(first.conversationId);
    expect(out.map((r) => r.state)).toEqual(['queued', 'draft']);
  });

  it('discards a draft: the row skipped, its record removed, nothing queued', async () => {
    const lead = await twoChannelLead();
    const draftId = await draftIn(lead.test, 'A draft nobody wants.');
    expect(await ok('inbox.messages.discardDraft', { messageId: draftId })).toEqual({});
    expect(await messageState(draftId)).toMatchObject({ state: 'skipped', payload: null });
    expect(await messageRecord(draftId)).toBeNull();
    expect(await sendEvents(draftId)).toBe(0);
  });

  it('answers inbox_not_draft for a message that is no waiting draft', async () => {
    const lead = await twoChannelLead();
    const inbound = await receive(testChannel, testMessage({ text: 'Inbound, not a draft.' }));
    const draftId = await draftIn(lead.test, 'Approved once.');
    await ok('inbox.messages.approveDraft', { messageId: draftId });
    for (const messageId of [inbound.messageId, draftId]) {
      for (const path of ['inbox.messages.approveDraft', 'inbox.messages.discardDraft']) {
        const res = await call(path, { messageId }, ws.members.admin);
        expect(res.status, path).toBe(422);
        expect(issuesOf(res.data), path).toEqual([{ path: 'messageId', code: 'inbox_not_draft' }]);
      }
    }
  });

  it('answers NOT_FOUND to a draft the caller cannot read or of another tenant, FORBIDDEN without the update right; the draft stays', async () => {
    const lead = await twoChannelLead();
    const draftId = await draftIn(lead.test, 'Still waiting.');
    const elsewhere = await receive(otherChannel, testMessage({ text: 'Other tenant' }), o);
    const otherDraft = await draftIn(elsewhere.conversationId, 'Their draft.', o);
    const cases: [Member, string, number][] = [
      [ws.members.limited, draftId, 404],
      // The desk reads messages but not the test conversation.
      [desk, draftId, 404],
      [ws.members.admin, otherDraft, 404],
      [ws.members.admin, newId(), 404],
      [ws.members.viewer, draftId, 403],
      [ws.members.sales, draftId, 403],
    ];
    for (const [member, messageId, status] of cases) {
      for (const [path, input] of [
        ['inbox.messages.approveDraft', { messageId, text: 'Changed by someone' }],
        ['inbox.messages.discardDraft', { messageId }],
      ] as const) {
        const res = await call(path, input, member);
        expect(res.status, `${path} as ${member.role}: ${JSON.stringify(res.data)}`).toBe(status);
        expect(JSON.stringify(res.data)).not.toContain('Their draft');
      }
    }
    expect(await messageState(draftId)).toMatchObject({ state: 'draft' });
    const record = await messageRecord(draftId);
    expect(field(record, 'body')).toBe('Still waiting.');
    expect(field(record, 'author_user')).toBeUndefined();
    const [theirs] = await rows<{ state: string }>(
      o,
      'select state from tenant.inbox_messages where tenant_id = $1::uuid and message_id = $2::uuid',
      [otherDraft],
    );
    expect(theirs?.state).toBe('draft');
  });

  it('sales may approve the draft of a conversation it owns', async () => {
    const lead = await twoChannelLead();
    const draftId = await draftIn(lead.test, 'For the owner to approve.');
    await setOwner(lead.test, ws.members.sales.userId);
    await ok('inbox.messages.approveDraft', { messageId: draftId }, ws.members.sales);
    expect(field(await messageRecord(draftId), 'author_user')).toBe(ws.members.sales.userId);
  });

  it('an edited draft is a message of the caller: it needs the right to create one, an unedited draft does not', async () => {
    const actor = { userId: null, staffId: null, requestId: 'inbox-ai-test' };
    try {
      for (const role of [NO_CREATE_ROLE, NO_BODY_ROLE]) {
        await setUserRoles(ws.db, actor, ws.mover.userId, [role]);
        const lead = await twoChannelLead();
        const draftId = await draftIn(lead.test, 'A person will send you a quote.');
        const edited = await call(
          'inbox.messages.approveDraft',
          { messageId: draftId, text: 'A full roof is free this week.' },
          ws.mover,
        );
        expect(edited.status, JSON.stringify(edited.data)).toBe(403);
        expect(await messageState(draftId)).toMatchObject({ state: 'draft' });
        expect(await sendEvents(draftId)).toBe(0);
        const record = await messageRecord(draftId);
        expect(field(record, 'body')).toBe('A person will send you a quote.');
        expect(field(record, 'author')).toBe('ai');
        // The text the AI wrote, sent back unchanged, is no edit.
        await ok(
          'inbox.messages.approveDraft',
          { messageId: draftId, text: ' A person will send you a quote. ' },
          ws.mover,
        );
        expect(field(await messageRecord(draftId), 'author')).toBe('ai');
        expect(await sendEvents(draftId)).toBe(1);
      }
    } finally {
      await setUserRoles(ws.db, actor, ws.mover.userId, ['0190f300-0000-7000-8000-000000036911']);
    }
  });
});
