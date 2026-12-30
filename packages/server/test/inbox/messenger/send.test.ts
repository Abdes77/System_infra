// A member's reply on a Messenger conversation leaves through the `meta_messaging` connector
// exactly once per part (TINB2S05; QINB.27; design D7, D11): `queueOutbound` with the member's own
// store → `inbox.send` → the connector transport → `callConnector` → the outgoing-call gate → the
// fake Graph. The part's provider id is stored, the call is one `tenant.connector_calls` row with
// the source `inbox`, the part's key goes out as the idempotency key and as the message's
// `metadata` (so its echo is known as ours), the token only in the `authorization` header; a run
// cut off after the part was stored is run again and sends nothing twice. The channel is made as
// the channel procedures (TINB2S10) will make it (`metaChannel`).
import { join } from 'node:path';
import type { ConfigDoc, ConfigObject, Pin } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { type Actor, commitChange, getTenantDb, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { setUserRoles } from '@erp/permissions/server';
import type { RecordStore } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readTemplate, seedTemplate, templatesDir } from '../../../../../tools/seed/templates.mjs';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import { accessFor } from '../../../src/context.ts';
import { bindInbox, publishedSchema } from '../../../src/inbox/binding.ts';
import { ingestStaged } from '../../../src/inbox/ingest.ts';
import { parseMetaMessagingWebhook } from '../../../src/inbox/messenger/webhook.ts';
import { queueOutbound } from '../../../src/inbox/outbound.ts';
import { CLAIM_SECONDS, INBOX_SEND_JOB, runSend, sendHooks } from '../../../src/inbox/send/job.ts';
import { stageInbound } from '../../../src/inbox/stage.ts';
import { seedTenant } from '../../../src/testing.ts';
import {
  grantFeatures,
  type InboxTenant,
  inChange,
  jobContext,
  META_FIXTURE_TOKEN,
  type MetaChannel,
  messageRow,
  metaChannel,
  releaseFixtureRoutes,
  rows,
  unique,
  uniqueGraphId,
} from '../support.ts';
import { type FakeMetaGraphServer, startFakeMetaGraph } from './fake-graph.ts';
import { INBOUND_FIXTURES } from './fixtures.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const seedActor: Actor = { userId: null, staffId: null, requestId: 'inbox-messenger-send-test' };

interface SendTenant extends InboxTenant {
  sales: string;
  channel: MetaChannel;
}

let fake: FakeMetaGraphServer;
let t: SendTenant;

/** A tenant on the CRM template, bound, with `inbox.core`, a sales member and a Messenger channel. */
async function fresh(): Promise<SendTenant> {
  const seeded = await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, seedActor, join(templatesDir, 'crm')),
  );
  const pin: Pin = { templateId: crm.id, version: seeded.version };
  const emails = ['owner', 'sales'].map((r) => `${unique(r)}@inbox-messenger.test`);
  const tenant = await seedTenant({ subdomain: unique('inms'), plan: 'standard', users: emails });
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
  const role = (crm.doc.objects as ConfigObject[]).find(
    (o) => o.kind === 'role' && o.key === 'sales',
  );
  await setUserRoles(db, seedActor, sales, [role?.id as string]);
  const base = { tenantId: tenant.tenantId, db, schema, bindings };
  const channel = await metaChannel(base, 'messenger', { externalId: uniqueGraphId() });
  return { ...base, sales, channel };
}

beforeAll(async () => {
  fake = await startFakeMetaGraph();
  setEgressForTests(fake.gate);
  t = await fresh();
}, 60_000);

afterEach(() => {
  sendHooks.afterPart = null;
});

afterAll(async () => {
  sendHooks.afterPart = null;
  setEgressForTests(null);
  await fake.close();
  await releaseFixtureRoutes();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = $1::uuid', [t.tenantId]);
    await c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]);
  });
}, 30_000);

const memberActor = (userId: string): Actor => ({ userId, staffId: null, requestId: newId() });

/** The member's own record store, built as a request builds `ctx.store`. */
async function memberStore(userId: string): Promise<RecordStore> {
  const access = await accessFor({
    tenantId: t.tenantId,
    user: { id: userId },
    features: ['inbox.core'],
    db: t.db,
    actor: memberActor(userId),
  });
  return access.store;
}

/** A Messenger conversation: one customer message (a new PSID), parsed, staged and ingested. */
async function conversation(): Promise<{ conversationId: string; customer: string }> {
  const customer = uniqueGraphId();
  fake.graph.profiles.set(customer, { name: 'Sheena Nelson' });
  const body = INBOUND_FIXTURES.text('Do you fix roofs?', {
    from: customer,
    accountId: t.channel.externalId,
    // Written now: the conversation's 24-hour window is open (TINB2S07).
    timestamp: Date.now(),
  });
  const [message] = parseMetaMessagingWebhook(JSON.stringify(body), {
    channel: 'messenger',
    appId: null,
    now: new Date(),
  }).messages;
  if (message === undefined) throw new Error('the fixture gave no message');
  const { messageId } = await stageInbound(t.db, t.channel, message);
  await ingestStaged(jobContext(t, messageId));
  const row = await messageRow(t, messageId);
  return { conversationId: row?.conversation_id as string, customer };
}

/** A member's reply, queued with their own store. */
async function reply(conversationId: string, text: string): Promise<string> {
  const queued = await queueOutbound(
    t.db,
    memberActor(t.sales),
    { conversationId, author: 'member', text },
    await memberStore(t.sales),
  );
  return queued.messageId;
}

/** The job context of a run of `inbox.send` for `messageId`, as the runner builds it. */
function sendContext(messageId: string): JobContext {
  const eventId = newId();
  return {
    job: INBOX_SEND_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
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

const outRow = async (messageId: string) =>
  (
    await rows<{ state: string; external_id: string | null }>(
      t,
      `select state, external_id from tenant.inbox_messages
        where tenant_id = $1::uuid and message_id = $2::uuid`,
      [messageId],
    )
  )[0];

const partsOf = (messageId: string) =>
  rows<{ part: number; external_id: string }>(
    t,
    `select part, external_id from tenant.inbox_message_parts
      where tenant_id = $1::uuid and message_id = $2::uuid order by part`,
    [messageId],
  );

/** The connector calls of the channel's connection to the Send API, oldest first. */
const sendRecords = () =>
  rows<{ source: string; method: string; host: string; status: number | null }>(
    t,
    `select source, method, host, status from tenant.connector_calls
      where tenant_id = $1::uuid and connection_id = $2::uuid and path like '%/messages'
      order by at, id`,
    [t.channel.connectionId],
  );

/** The fake Graph's sends to `recipient`. */
const sendsTo = (recipient: string) =>
  fake.graph.calls.filter(
    (c) =>
      c.path === `/${t.channel.externalId}/messages` &&
      (c.json as { recipient?: { id?: string } } | null)?.recipient?.id === recipient,
  );

const expireClaim = (messageId: string) =>
  inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_messages set updated_at = now() - make_interval(secs => $3)
        where tenant_id = $1::uuid and message_id = $2::uuid and state = 'sending'`,
      [tx.tenantId, messageId, CLAIM_SECONDS + 1],
    ),
  );

class Crash extends Error {}

describe('inbox.send on a Messenger channel', () => {
  it("sends a member's reply through the connector: the provider id stored, one call record with source inbox, the token only in the header", async () => {
    const { conversationId, customer } = await conversation();
    const before = (await sendRecords()).length;
    const id = await reply(conversationId, 'Yes, we do. When can we come by?');

    expect(await runSend(sendContext(id))).toBeUndefined();

    const calls = sendsTo(customer);
    expect(calls).toHaveLength(1);
    const key = `${INBOX_SEND_JOB}:${id}:0`;
    expect(calls[0]?.json).toEqual({
      recipient: { id: customer },
      messaging_type: 'RESPONSE',
      message: { text: 'Yes, we do. When can we come by?', metadata: key },
    });
    expect(calls[0]?.token).toBe(META_FIXTURE_TOKEN);
    expect(calls[0]?.idempotencyKey).toBe(key);

    const parts = await partsOf(id);
    expect(parts).toHaveLength(1);
    expect(parts[0]?.external_id).toMatch(/^m_SENT-\d+$/);
    expect(await outRow(id)).toMatchObject({ state: 'sent', external_id: parts[0]?.external_id });

    const records = (await sendRecords()).slice(before);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      source: 'inbox',
      method: 'POST',
      host: 'graph.facebook.com',
      status: 200,
    });
    // The token is in no call record, event or audit row of the tenant.
    const trail = await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const [row] = await c.query<{ text: string }>(
        `select coalesce((select string_agg(o::text, ' ') from tenant.outbox o
                           where o.tenant_id = $1::uuid), '')
             || coalesce((select string_agg(c::text, ' ') from tenant.connector_calls c
                           where c.tenant_id = $1::uuid), '')
             || coalesce((select string_agg(a::text, ' ') from tenant.audit_log a
                           where a.tenant_id = $1::uuid), '') as text`,
        [t.tenantId],
      );
      await c.query('commit');
      return row?.text ?? '';
    });
    expect(trail).toContain(t.channel.connectionId);
    expect(trail).toContain('inbox.message.sent');
    expect(trail).not.toContain(META_FIXTURE_TOKEN);
  });

  it('a run cut off after the part was stored is run again and sends no part twice', async () => {
    const { conversationId, customer } = await conversation();
    const before = (await sendRecords()).length;
    const id = await reply(conversationId, 'We can come on Tuesday.');
    sendHooks.afterPart = () => {
      throw new Crash();
    };
    await expect(runSend(sendContext(id))).rejects.toBeInstanceOf(Crash);
    sendHooks.afterPart = null;
    expect((await outRow(id))?.state).toBe('sending');

    await expireClaim(id);
    expect(await runSend(sendContext(id))).toBeUndefined();
    // And once more, with yet another event: the message is sent, nothing leaves.
    expect(await runSend(sendContext(id))).toBeUndefined();

    expect(sendsTo(customer)).toHaveLength(1);
    expect(await partsOf(id)).toHaveLength(1);
    expect((await outRow(id))?.state).toBe('sent');
    expect((await sendRecords()).slice(before)).toHaveLength(1);
  });
});
