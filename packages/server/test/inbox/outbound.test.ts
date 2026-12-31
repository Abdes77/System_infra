// `queueOutbound` (step TINBS09; docs/design/part-36.md D11, 11, 13 L3; QINB.11, QINB.93).
// Adapted from the owner's repository (`packages/pipeline/src/outbound.db.test.ts`, see
// THIRD_PARTY.md): a reply is stored once and queued for the send; an empty text or an unknown
// conversation stores nothing. Here the message is a record of the bound CRM type, created
// through the writer's own store: a sales member (CRM role `sales`) queues a reply with their own
// store; a viewer without the create right gets `FORBIDDEN` and no row is left; a call cut off
// after step 1 or step 2 leaves the states the sweeper (TINBS12) finishes; a draft keeps its
// payload and queues no job; a member's send sets the lead's unread count to 0; the daily limit
// per channel.
import { join } from 'node:path';
import type { ConfigDoc, ConfigObject, Pin } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { type Actor, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import type { RecordStore } from '@erp/records';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { readTemplate, seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { accessFor } from '../../src/context.ts';
import { bindInbox, publishedSchema } from '../../src/inbox/binding.ts';
import { ingestStaged } from '../../src/inbox/ingest.ts';
import { MAX_OUTBOUND_PER_CHANNEL_PER_DAY } from '../../src/inbox/limits.ts';
import {
  INBOX_SEND_JOB,
  outboundHooks,
  type QueueOutboundInput,
  queueOutbound,
} from '../../src/inbox/outbound.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import { seedTenant } from '../../src/testing.ts';
import {
  addChannel,
  fieldValue,
  grantFeatures,
  type InboxTenant,
  inChange,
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

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const roleId = (key: string): string => {
  const role = (crm.doc.objects as ConfigObject[]).find((o) => o.kind === 'role' && o.key === key);
  if (!role) throw new Error(`crm has no role ${key}`);
  return role.id;
};
const seedActor: Actor = { userId: null, staffId: null, requestId: 'inbox-outbound-test' };
const tenants: string[] = [];

interface OutboundTenant extends InboxTenant {
  sales: string;
  viewer: string;
}

/** A tenant on the CRM template, bound, with `inbox.core`, a sales member and a viewer. */
async function fresh(): Promise<OutboundTenant> {
  const seeded = await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, seedActor, join(templatesDir, 'crm')),
  );
  const pin: Pin = { templateId: crm.id, version: seeded.version };
  const emails = ['owner', 'sales', 'viewer'].map((r) => `${unique(r)}@inbox-outbound.test`);
  const tenant = await seedTenant({ subdomain: unique('inout'), plan: 'standard', users: emails });
  tenants.push(tenant.tenantId);
  const db = getTenantDb(tenant.tenantId);
  await commitVersion(db, seedActor, {
    source: 'provision',
    expectedVersion: null,
    pins: [pin],
    doc: { schemaVersion: crm.doc.schemaVersion, objects: [] },
  });
  const schema = await publishedSchema(tenant.tenantId);
  const bindings = await bindInbox(db, seedActor, schema);
  await grantFeatures(tenant.tenantId, ['inbox.core']);
  const sales = tenant.users[emails[1] as string] as string;
  const viewer = tenant.users[emails[2] as string] as string;
  await setUserRoles(db, seedActor, sales, [roleId('sales')]);
  await setUserRoles(db, seedActor, viewer, [roleId('viewer')]);
  return { tenantId: tenant.tenantId, db, schema, bindings, sales, viewer };
}

const memberActor = (userId: string): Actor => ({ userId, staffId: null, requestId: newId() });
const systemActor = (): Actor => ({ userId: null, staffId: null, requestId: newId() });

/** The member's own record store, built as a request builds `ctx.store`. */
async function memberStore(t: OutboundTenant, userId: string): Promise<RecordStore> {
  const access = await accessFor({
    tenantId: t.tenantId,
    user: { id: userId },
    features: ['inbox.core'],
    db: t.db,
    actor: memberActor(userId),
  });
  return access.store;
}

const systemStore = async (t: OutboundTenant) => (await inboxRecords(t.tenantId)).store;

/** A conversation with one inbound message, written by the ingest; its lead has 1 unread. */
async function conversation(
  t: OutboundTenant,
  channel?: StageChannel,
): Promise<{ conversationId: string; leadId: string; channel: StageChannel }> {
  const ch = channel ?? (await addChannel(t, 'test'));
  const { messageId } = await stageInbound(t.db, ch, testMessage({ text: 'Do you fix roofs?' }));
  await ingestStaged(jobContext(t, messageId));
  const row = await messageRow(t, messageId);
  const [identity] = await rows<{ lead_id: string }>(
    t,
    `select i.lead_id from tenant.inbox_threads th
       join tenant.inbox_identities i on i.tenant_id = th.tenant_id and i.id = th.identity_id
      where th.tenant_id = $1::uuid and th.conversation_id = $2::uuid`,
    [row?.conversation_id],
  );
  return {
    conversationId: row?.conversation_id as string,
    leadId: identity?.lead_id as string,
    channel: ch,
  };
}

/** The outbound rows of a conversation. */
const outRows = (t: OutboundTenant, conversationId: string) =>
  rows<{
    message_id: string;
    state: string;
    command_id: string;
    payload: unknown;
    queued_at: string | null;
    type_id: string;
  }>(
    t,
    `select message_id, state, command_id, payload, queued_at, type_id
       from tenant.inbox_messages
      where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'
      order by created_at`,
    [conversationId],
  );

/** The send jobs queued in the tenant's outbox, by message id. */
const sendJobs = async (t: OutboundTenant) =>
  (
    await rows<{ payload: { messageId: string } }>(
      t,
      `select payload from tenant.outbox where tenant_id = $1::uuid and topic = $2`,
      [`job.${INBOX_SEND_JOB}`],
    )
  ).map((r) => r.payload.messageId);

const unread = async (t: OutboundTenant, leadId: string) =>
  (
    await rows<{ unread_count: number }>(
      t,
      'select unread_count from tenant.inbox_lead_state where tenant_id = $1::uuid and lead_id = $2::uuid',
      [leadId],
    )
  )[0]?.unread_count;

const messageRecord = async (t: OutboundTenant, messageId: string) =>
  (await systemStore(t)).get(t.bindings.inbox_message.typeId, messageId);

afterEach(() => {
  outboundHooks.afterStep = null;
});

afterAll(async () => {
  outboundHooks.afterStep = null;
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenants]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenants]);
  });
}, 30_000);

describe('queueOutbound', () => {
  it("a sales member queues a reply with their own store: row first with its ids, the record as them, the send job, the lead's unread at 0", async () => {
    const t = await fresh();
    const { conversationId, leadId } = await conversation(t);
    expect(await unread(t, leadId)).toBe(1);
    const leadBefore = await (await systemStore(t)).get(t.bindings.lead.typeId, leadId);

    const queued = await queueOutbound(
      t.db,
      memberActor(t.sales),
      { conversationId, author: 'member', text: '  Yes, we do. When can we come by?  ' },
      await memberStore(t, t.sales),
    );
    expect(queued.state).toBe('queued');
    expect(queued.commandId).not.toBe(queued.messageId);

    const [row] = await outRows(t, conversationId);
    expect(row).toMatchObject({
      message_id: queued.messageId,
      state: 'queued',
      command_id: queued.commandId,
      payload: null,
      type_id: t.bindings.inbox_message.typeId,
    });
    expect(row?.queued_at).not.toBeNull();

    const record = await messageRecord(t, queued.messageId);
    expect(record?.createdBy).toBe(t.sales);
    expect(fieldValue(t, 'inbox_message', record ?? undefined, 'body')).toBe(
      'Yes, we do. When can we come by?',
    );
    expect(fieldValue(t, 'inbox_message', record ?? undefined, 'direction')).toBe('out');
    expect(fieldValue(t, 'inbox_message', record ?? undefined, 'author')).toBe('member');
    expect(fieldValue(t, 'inbox_message', record ?? undefined, 'author_user')).toBe(t.sales);
    expect(fieldValue(t, 'inbox_message', record ?? undefined, 'conversation')).toBe(
      conversationId,
    );

    expect(await sendJobs(t)).toEqual([queued.messageId]);
    expect(await unread(t, leadId)).toBe(0);
    // The lead's system-owned fields are the send job's (TINBS18), not written here.
    const leadAfter = await (await systemStore(t)).get(t.bindings.lead.typeId, leadId);
    expect(leadAfter?.values).toEqual(leadBefore?.values);

    // No message text in the audit rows or the events of the queueing.
    const trail = await withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const found = await c.query(
        `select detail from tenant.audit_log
          where tenant_id = $1::uuid and action like 'inbox.message.%' and object_id = $2`,
        [t.tenantId, queued.messageId],
      );
      await c.query('rollback');
      return found;
    });
    expect(trail.length).toBe(2);
    expect(JSON.stringify(trail)).not.toContain('come by');
  });

  it('a viewer without the create right gets FORBIDDEN, and no row stays behind, nor a job', async () => {
    const t = await fresh();
    const { conversationId, leadId } = await conversation(t);
    await expect(
      queueOutbound(
        t.db,
        memberActor(t.viewer),
        { conversationId, author: 'member', text: 'I may not write this' },
        await memberStore(t, t.viewer),
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await outRows(t, conversationId)).toEqual([]);
    expect(await sendJobs(t)).toEqual([]);
    expect(await unread(t, leadId)).toBe(1);
  });

  it('a cut after step 1 leaves a queued row without a record; after step 2 a queued row with its record and no job', async () => {
    const t = await fresh();
    const { conversationId, leadId } = await conversation(t);
    const store = await memberStore(t, t.sales);
    const cutAt = (step: 1 | 2) => {
      outboundHooks.afterStep = (at) => {
        if (at === step) throw new Error('process died');
      };
    };

    cutAt(1);
    await expect(
      queueOutbound(
        t.db,
        memberActor(t.sales),
        { conversationId, author: 'member', text: 'First try' },
        store,
      ),
    ).rejects.toThrow('process died');
    const [afterOne] = await outRows(t, conversationId);
    expect(afterOne?.state).toBe('queued');
    expect(await messageRecord(t, afterOne?.message_id as string)).toBeNull();

    cutAt(2);
    await expect(
      queueOutbound(
        t.db,
        memberActor(t.sales),
        { conversationId, author: 'member', text: 'Second try' },
        store,
      ),
    ).rejects.toThrow('process died');
    const all = await outRows(t, conversationId);
    expect(all).toHaveLength(2);
    const afterTwo = all.find((r) => r.message_id !== afterOne?.message_id);
    expect(afterTwo?.state).toBe('queued');
    const record = await messageRecord(t, afterTwo?.message_id as string);
    expect(record?.id).toBe(afterTwo?.message_id);

    expect(await sendJobs(t)).toEqual([]);
    expect(await unread(t, leadId)).toBe(1);
  });

  it("a draft keeps its payload, gets its record and queues no job; the system's message is queued with the system store", async () => {
    const t = await fresh();
    const { conversationId, leadId } = await conversation(t);
    const draftPayload = { source: 'ai', turnId: newId(), guards: ['ok'] };
    const draft = await queueOutbound(
      t.db,
      systemActor(),
      { conversationId, author: 'ai', text: 'We can come on Monday.', draft: draftPayload },
      await systemStore(t),
    );
    expect(draft.state).toBe('draft');
    const [row] = await outRows(t, conversationId);
    expect(row).toMatchObject({ state: 'draft', payload: draftPayload, queued_at: null });
    const record = await messageRecord(t, draft.messageId);
    expect(fieldValue(t, 'inbox_message', record ?? undefined, 'author')).toBe('ai');
    expect(fieldValue(t, 'inbox_message', record ?? undefined, 'author_user')).toBeUndefined();
    expect(await sendJobs(t)).toEqual([]);

    const reminder = await queueOutbound(
      t.db,
      systemActor(),
      { conversationId, author: 'system', text: 'A reminder of your visit tomorrow.' },
      await systemStore(t),
    );
    expect(reminder.state).toBe('queued');
    expect(await sendJobs(t)).toEqual([reminder.messageId]);
    // Only a member's send marks the lead read.
    expect(await unread(t, leadId)).toBe(1);
  });

  it('stores nothing for an empty text, an unknown conversation, a member author without a member, or a bad draft', async () => {
    const t = await fresh();
    const { conversationId } = await conversation(t);
    const store = await memberStore(t, t.sales);
    const bad = async (input: QueueOutboundInput, actor = memberActor(t.sales)) =>
      queueOutbound(t.db, actor, input, store).then(
        () => null,
        (error: { code?: string; issues?: unknown }) => ({
          code: error.code,
          issues: error.issues,
        }),
      );
    expect(await bad({ conversationId, author: 'member', text: '   ' })).toEqual({
      code: 'VALIDATION',
      issues: [{ path: 'text', code: 'required' }],
    });
    expect(await bad({ conversationId, author: 'member', text: 'x'.repeat(20_001) })).toEqual({
      code: 'VALIDATION',
      issues: [{ path: 'text', code: 'too_long' }],
    });
    expect(await bad({ conversationId: 'nope', author: 'member', text: 'Hi' })).toMatchObject({
      code: 'VALIDATION',
    });
    expect(await bad({ conversationId, author: 'member', text: 'Hi' }, systemActor())).toEqual({
      code: 'VALIDATION',
      issues: [{ path: 'author', code: 'member_required' }],
    });
    expect(
      await bad({
        conversationId,
        author: 'customer' as QueueOutboundInput['author'],
        text: 'Hi',
      }),
    ).toEqual({ code: 'VALIDATION', issues: [{ path: 'author', code: 'invalid_value' }] });
    expect(
      await bad({
        conversationId,
        author: 'ai',
        text: 'Hi',
        draft: { big: 'x'.repeat(300_000) },
      }),
    ).toEqual({ code: 'VALIDATION', issues: [{ path: 'draft', code: 'too_large' }] });
    // Under the budget as JSON text (about 200 kB), past the table's check as the database
    // writes it (`[1, 1, …]`, about 300 kB): refused as input, not as a failed write.
    const spaced = { list: Array.from({ length: 100_000 }, () => 1) };
    expect(JSON.stringify(spaced).length).toBeLessThan(Math.floor(262_144 * 0.9));
    expect(
      await bad({ conversationId, author: 'ai', text: 'Hi', draft: spaced }, systemActor()),
    ).toEqual({ code: 'VALIDATION', issues: [{ path: 'draft', code: 'too_large' }] });
    expect(await bad({ conversationId: newId(), author: 'member', text: 'Hi' })).toEqual({
      code: 'NOT_FOUND',
      issues: undefined,
    });
    expect(await outRows(t, conversationId)).toEqual([]);
    expect(await sendJobs(t)).toEqual([]);
  });

  it('refuses a send past the daily limit of the channel; earlier days and drafts do not count, a draft is still kept', async () => {
    const t = await fresh();
    const { conversationId, channel } = await conversation(t);
    const typeId = t.bindings.inbox_message.typeId;
    const fill = (count: number, state: string, createdAt: string) => {
      const ids = Array.from({ length: count }, () => newId());
      const commands = Array.from({ length: count }, () => newId());
      return inChange(t.db, (tx) =>
        tx.query(
          `insert into tenant.inbox_messages
             (tenant_id, message_id, type_id, conversation_id, channel_id, direction, state,
              command_id, created_at)
           select $1::uuid, m, $2::uuid, $3::uuid, $4::uuid, 'out', $5, c, $6::timestamptz
             from unnest($7::uuid[], $8::uuid[]) as u(m, c)`,
          [tx.tenantId, typeId, conversationId, channel.id, state, createdAt, ids, commands],
        ),
      );
    };
    const today = new Date().toISOString();
    const yesterday = new Date(Date.now() - 26 * 3_600_000).toISOString();
    await fill(MAX_OUTBOUND_PER_CHANNEL_PER_DAY - 1, 'sent', today);
    await fill(5, 'sent', yesterday);
    await fill(5, 'draft', today);

    const store = await memberStore(t, t.sales);
    const send = (text: string) =>
      queueOutbound(t.db, memberActor(t.sales), { conversationId, author: 'member', text }, store);
    const last = await send('The last one of today');
    expect(last.state).toBe('queued');
    await expect(send('One too many')).rejects.toMatchObject({
      code: 'VALIDATION',
      issues: [{ path: 'channel', code: 'inbox_send_limit' }],
    });
    expect(await sendJobs(t)).toEqual([last.messageId]);

    // Another channel of the tenant has its own count.
    const other = await conversation(t);
    expect(other.channel.id).not.toBe(channel.id);
    const onOther = await queueOutbound(
      t.db,
      memberActor(t.sales),
      { conversationId: other.conversationId, author: 'member', text: 'Hello there' },
      store,
    );
    expect(onOther.state).toBe('queued');

    // A draft is not a send: it is kept past the limit.
    const draft = await queueOutbound(
      t.db,
      systemActor(),
      { conversationId, author: 'ai', text: 'A draft', draft: { source: 'ai' } },
      await systemStore(t),
    );
    expect(draft.state).toBe('draft');
  });
});
