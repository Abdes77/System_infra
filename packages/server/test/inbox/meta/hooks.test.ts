// Meta's webhook `GET` and `POST /api/inbox/hooks/meta` (step TINB2S06; docs/design/part-36.md D4,
// D5, 5 and 6; QINB.28). Adapted from the owner's repository (`packages/pipeline/src/ingest/
// webhook.ts` and `signals.ts` with their tests, and the "policy enforcement events" of
// `packages/channels/messenger-instagram/src/server/server.db.test.ts`; see THIRD_PARTY.md):
//   - the handshake answers the challenge only for the right verify token;
//   - a body over 1 MiB is `413`; no signature, a wrong one, a valid one over other bytes and no
//     app secret are the same `401`, and nothing is staged;
//   - one body naming accounts of tenants A and B stages each part only in its own tenant; an
//     unknown account, a tenant without the feature, a paused channel and a suspended tenant are
//     dropped;
//   - the signals: an account's revocation, a delivery and read watermark, a person's reply from
//     Meta's inbox (the event `inbox.thread.human_replied`, no text), the four policy cases;
//   - a status that must come again answers `503` and the redelivered body stages once;
//   - a revoked token found while sending sets the channel `error` and notifies once.
import { join } from 'node:path';
import type { ConfigDoc, ConfigObject } from '@erp/config';
import { type Actor, commitChange, type Json, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { setUserRoles } from '@erp/permissions/server';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readTemplate, templatesDir } from '../../../../../tools/seed/templates.mjs';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import { modelHooks } from '../../../src/adapters/model.ts';
import { listTenantMembers } from '../../../src/auth/index.ts';
import { accessFor } from '../../../src/context.ts';
import { replyHooks } from '../../../src/inbox/ai/reply/claim.ts';
import { INBOX_REPLY_JOB, runReply } from '../../../src/inbox/ai/reply/job.ts';
import { releaseLead } from '../../../src/inbox/handoff/locks.ts';
import { ingestStaged } from '../../../src/inbox/ingest.ts';
import { PAGE_INBOX_APP_IDS } from '../../../src/inbox/messenger/credentials.ts';
import { metaSignature } from '../../../src/inbox/meta/signature.ts';
import { queueOutbound } from '../../../src/inbox/outbound.ts';
import { inboxRecords } from '../../../src/inbox/records.ts';
import { INBOX_SEND_JOB, runSend } from '../../../src/inbox/send/job.ts';
import {
  CONNECTION_REVOKED_CODE,
  INBOX_PROVIDER_TAKEOVER,
  INBOX_THREAD_HUMAN_REPLIED,
  META_POLICY_BLOCKED_CODE,
  revokesConnection,
  WATERMARK_BATCH,
} from '../../../src/inbox/signals.ts';
import {
  INBOX_HOOK_MAX_BYTES,
  INBOX_HOOK_RETRY_SECONDS,
  INBOX_META_HOOK_PATH,
  WHATSAPP_ACCOUNT_ROUTE,
} from '../../../src/routes/inbox-hooks.ts';
import { type TestApp, testApp } from '../../../src/testing.ts';
import { TEST_BUSINESS } from '../ai/fixtures.ts';
import { endTrial, removeOffers, startTrialWithout } from '../billing-support.ts';
import {
  deliveryFixture,
  echoMessage,
  FIXTURE_PAGE_ID,
  FIXTURE_TIME_MS,
  INBOUND_FIXTURES as MESSENGER_FIXTURES,
  mid,
  policyFixture,
  readFixture,
} from '../messenger/fixtures.ts';
import {
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  type MetaChannel,
  messageRow,
  metaChannel,
  releaseFixtureRoutes,
  rows,
  unique,
  uniqueGraphId,
} from '../support.ts';
import { type FakeGraphServer, startFakeGraph } from '../whatsapp/fake-graph.ts';
import {
  accountUpdateFixture,
  echoFixture,
  qualityFixture,
  statusFixture,
  templateStatusFixture,
  inboundMessage as whatsappMessage,
} from '../whatsapp/fixtures.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const APP_SECRET = `meta-app-secret-${newId()}`;
const VERIFY_TOKEN = `verify-${newId().slice(0, 8)}`;
const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };

interface MetaTenant extends InboxTenant {
  ownerId: string;
  whatsapp: MetaChannel;
  businessAccountId: string;
  messenger: MetaChannel;
  instagram: MetaChannel;
}

let app: TestApp;
let fake: FakeGraphServer;
let a: MetaTenant;
let b: MetaTenant;
const made: InboxTenant[] = [];
const accountRoutes: { tenantId: string; externalId: string }[] = [];
const savedEnv = {
  secret: process.env.META_APP_SECRET,
  token: process.env.META_WEBHOOK_VERIFY_TOKEN,
};

/** The owner pays, so `tenantAdmins` finds them; notifications are on. */
async function withAdmin(t: InboxTenant): Promise<string> {
  await grantFeatures(t.tenantId, ['notifications.inbox']);
  const [owner] = await listTenantMembers(t.tenantId);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, billing_user_id) values ($1, $2)
       on conflict (tenant_id) do update set billing_user_id = excluded.billing_user_id`,
      [t.tenantId, owner?.userId],
    ),
  );
  return owner?.userId as string;
}

/** A bound inbox tenant with an administrator and its WhatsApp, Messenger and Instagram channels. */
async function metaTenant(prefix: string): Promise<MetaTenant> {
  const t = await inboxTenant(prefix);
  made.push(t);
  const ownerId = await withAdmin(t);
  const businessAccountId = uniqueGraphId();
  const whatsapp = await metaChannel(t, 'whatsapp', {
    externalId: uniqueGraphId(),
    businessAccountId,
  });
  await claimAccountRoute(t, businessAccountId, whatsapp.id);
  const messenger = await metaChannel(t, 'messenger', { externalId: uniqueGraphId() });
  const instagram = await metaChannel(t, 'instagram', { externalId: uniqueGraphId() });
  return { ...t, ownerId, whatsapp, businessAccountId, messenger, instagram };
}

/** The route of a WhatsApp Business Account, as TINB2S10 will claim it with the channel. */
async function claimAccountRoute(t: InboxTenant, account: string, channelId: string) {
  await platformApi().inbox_route_claim(t.tenantId, WHATSAPP_ACCOUNT_ROUTE, account, channelId);
  accountRoutes.push({ tenantId: t.tenantId, externalId: account });
}

beforeAll(async () => {
  process.env.META_APP_SECRET = APP_SECRET;
  process.env.META_WEBHOOK_VERIFY_TOKEN = VERIFY_TOKEN;
  fake = await startFakeGraph();
  setEgressForTests(fake.gate);
  app = testApp();
  [a, b] = await Promise.all([metaTenant('inmeta'), metaTenant('inmetb')]);
}, 120_000);

afterAll(async () => {
  process.env.META_APP_SECRET = savedEnv.secret;
  process.env.META_WEBHOOK_VERIFY_TOKEN = savedEnv.token;
  if (savedEnv.secret === undefined) delete process.env.META_APP_SECRET;
  if (savedEnv.token === undefined) delete process.env.META_WEBHOOK_VERIFY_TOKEN;
  setEgressForTests(null);
  await fake.close();
  await removeOffers();
  await releaseFixtureRoutes();
  for (const route of accountRoutes) {
    await platformApi().inbox_route_release(
      route.tenantId,
      WHATSAPP_ACCOUNT_ROUTE,
      route.externalId,
    );
  }
  const ids = made.map((t) => t.tenantId);
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
}, 60_000);

// ---- requests ----

interface PostOptions {
  /** The signature header; null sends none. Default: the app secret's over the bytes sent. */
  signature?: string | null;
}

function post(body: unknown, options: PostOptions = {}): Promise<Response> {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const signature =
    options.signature === undefined ? metaSignature(APP_SECRET, raw) : options.signature;
  return app.fetch(
    new Request(`https://app.erp.test${INBOX_META_HOOK_PATH}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(signature === null ? {} : { 'x-hub-signature-256': signature }),
      },
      body: raw,
    }),
  );
}

function handshake(query: Record<string, string>): Promise<Response> {
  const search = new URLSearchParams(query).toString();
  return app.fetch(new Request(`https://app.erp.test${INBOX_META_HOOK_PATH}?${search}`));
}

// ---- bodies ----

type Envelope = { object: string; entry: Record<string, unknown>[] };

/** One body of several envelopes of the same `object`: their entries together. */
function together(...bodies: Record<string, unknown>[]): Envelope {
  const envelopes = bodies as unknown as Envelope[];
  return {
    object: envelopes[0]?.object as string,
    entry: envelopes.flatMap((body) => body.entry),
  };
}

/** A WhatsApp text from `customer` (a wa id) to the tenant's number. */
function waText(
  t: MetaTenant,
  customer: string,
  id = unique('wamid.'),
  text = 'Do you fix roofs?',
) {
  return {
    id,
    body: whatsappMessage(
      'text',
      { text: { body: text } },
      { phoneNumberId: t.whatsapp.externalId, from: customer, fromUserId: null, id },
    ),
  };
}

/** The mid of the first message of a Messenger Platform body. */
function midOf(body: Record<string, unknown>): string {
  const entry = (body as unknown as Envelope).entry[0] as {
    messaging: { message: { mid: string } }[];
  };
  return entry.messaging[0]?.message.mid as string;
}

const customerWaId = () => `1650${Math.floor(1e6 + Math.random() * 8e6)}`;
const customerPsid = () => uniqueGraphId();

// ---- reads ----

/** The inbound rows of `externalId` in `t` (any channel). */
const staged = (t: InboxTenant, externalId: string) =>
  rows<{ message_id: string; channel_id: string }>(
    t,
    `select message_id, channel_id from tenant.inbox_messages
      where tenant_id = $1::uuid and direction = 'in' and external_id = $2`,
    [externalId],
  );

/** Rows read as the admin role (the client role cannot read the audit or the outbox). */
async function adminRows<R extends Record<string, unknown>>(
  t: InboxTenant,
  sql: string,
  params: unknown[] = [],
): Promise<R[]> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      return (await c.query(sql, [t.tenantId, ...params])) as unknown as R[];
    } finally {
      await c.query('rollback');
    }
  });
}

async function snapshot(t: InboxTenant) {
  const [counts] = await adminRows<{ messages: number; audit: number; outbox: number }>(
    t,
    `select (select count(*)::int from tenant.inbox_messages where tenant_id = $1::uuid) as messages,
            (select count(*)::int from tenant.audit_log where tenant_id = $1::uuid) as audit,
            (select count(*)::int from tenant.outbox where tenant_id = $1::uuid) as outbox`,
  );
  return counts;
}

const channelRow = async (t: InboxTenant, channelId: string) =>
  (
    await rows<{ status: string; last_error_code: string | null }>(
      t,
      `select status, last_error_code from tenant.inbox_channels
        where tenant_id = $1::uuid and id = $2::uuid`,
      [channelId],
    )
  )[0];

const channelErrorNotices = (t: InboxTenant, channelId: string) =>
  rows<{ user_id: string; subject: Record<string, unknown> }>(
    t,
    `select user_id, subject from tenant.notifications
      where tenant_id = $1::uuid and kind = 'inbox.channel.error'
        and subject ->> 'channelId' = $2`,
    [channelId],
  );

const setChannel = (t: InboxTenant, channelId: string, status: string, code: string | null) =>
  inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_channels set status = $3, last_error_code = $4
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, channelId, status, code],
    ),
  );

/** Stages one inbound message through the route and ingests it: the identity and its thread. */
async function conversationVia(
  t: MetaTenant,
  body: Record<string, unknown>,
  externalId: string,
): Promise<string> {
  expect((await post(body)).status).toBe(200);
  const [row] = await staged(t, externalId);
  if (!row) throw new Error('the message was not staged');
  await ingestStaged(jobContext(t, row.message_id));
  return (await messageRow(t, row.message_id))?.conversation_id as string;
}

/** An outbound message of the conversation, as a finished send leaves it. */
async function outbound(
  t: InboxTenant,
  channelId: string,
  conversationId: string,
  input: { externalId: string; state: string; sentAt: Date },
): Promise<string> {
  const id = newId();
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.inbox_messages
         (tenant_id, message_id, type_id, conversation_id, channel_id, direction, state,
          external_id, command_id, sent_at)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'out', $6, $7, $8::uuid,
               $9::timestamptz)`,
      [
        tx.tenantId,
        id,
        t.bindings.inbox_message.typeId,
        conversationId,
        channelId,
        input.state,
        input.externalId,
        newId(),
        input.sentAt.toISOString(),
      ],
    ),
  );
  return id;
}

const outState = async (t: InboxTenant, messageId: string) =>
  (
    await rows<{ state: string }>(
      t,
      'select state from tenant.inbox_messages where tenant_id = $1::uuid and message_id = $2::uuid',
      [messageId],
    )
  )[0]?.state;

describe('the subscription handshake', () => {
  it('answers the challenge as plain text only for the right verify token, else 403', async () => {
    const right = await handshake({
      'hub.mode': 'subscribe',
      'hub.verify_token': VERIFY_TOKEN,
      'hub.challenge': '1158201444',
    });
    expect(right.status).toBe(200);
    expect(right.headers.get('content-type')).toMatch(/^text\/plain/);
    expect(await right.text()).toBe('1158201444');

    for (const query of [
      { 'hub.mode': 'subscribe', 'hub.verify_token': `${VERIFY_TOKEN}x`, 'hub.challenge': '1' },
      { 'hub.mode': 'subscribe', 'hub.challenge': '1' },
      { 'hub.mode': 'unsubscribe', 'hub.verify_token': VERIFY_TOKEN, 'hub.challenge': '1' },
      {},
    ]) {
      const res = await handshake(query);
      expect(res.status).toBe(403);
      expect(await res.text()).toBe('');
    }
  });
});

describe('a body that is not proven', () => {
  it('a body over 1 MiB: 413, nothing written', async () => {
    const before = await snapshot(a);
    const { body } = waText(a, customerWaId());
    const big = JSON.stringify({ ...body, pad: 'x'.repeat(INBOX_HOOK_MAX_BYTES) });
    expect((await post(big)).status).toBe(413);
    expect(await snapshot(a)).toEqual(before);
  });

  it('no signature, a wrong one, a valid one over other bytes and no app secret: the same 401, nothing staged', async () => {
    const before = [await snapshot(a), await snapshot(b)];
    const { id, body } = waText(a, customerWaId());
    const raw = JSON.stringify(body);
    const other = JSON.stringify(waText(a, customerWaId()).body);
    const answers = [
      await post(raw, { signature: null }),
      await post(raw, { signature: metaSignature(`${APP_SECRET}x`, raw) }),
      await post(raw, { signature: metaSignature(APP_SECRET, other) }),
      await post(raw, { signature: 'sha256=00' }),
    ];
    delete process.env.META_APP_SECRET;
    try {
      answers.push(await post(raw));
    } finally {
      process.env.META_APP_SECRET = APP_SECRET;
    }
    const bodies: string[] = [];
    for (const res of answers) {
      expect(res.status).toBe(401);
      const json = (await res.json()) as { json: { code: string } };
      expect(json.json.code).toBe('UNAUTHENTICATED');
      bodies.push(JSON.stringify(json));
    }
    expect(new Set(bodies).size).toBe(1);
    expect(await staged(a, id)).toEqual([]);
    expect([await snapshot(a), await snapshot(b)]).toEqual(before);
  });

  it('a proven body that is not a webhook: 400, nothing written', async () => {
    const before = await snapshot(a);
    expect((await post('{nope')).status).toBe(400);
    expect((await post({ entry: 'x' })).status).toBe(400);
    expect(await snapshot(a)).toEqual(before);
  });
});

describe('each entry lands in the tenant of its own account', () => {
  it('one WhatsApp body naming numbers of A and B stages each message only in its own tenant', async () => {
    const one = waText(a, customerWaId());
    const two = waText(b, customerWaId());
    const res = await post(together(one.body, two.body));
    expect(res.status).toBe(200);
    expect(await staged(a, one.id)).toEqual([
      { message_id: expect.any(String), channel_id: a.whatsapp.id },
    ]);
    expect(await staged(b, two.id)).toEqual([
      { message_id: expect.any(String), channel_id: b.whatsapp.id },
    ]);
    expect(await staged(a, two.id)).toEqual([]);
    expect(await staged(b, one.id)).toEqual([]);
  });

  it('one Messenger body naming Pages of A and B, and an Instagram entry, each in its own tenant', async () => {
    const toA = MESSENGER_FIXTURES.text('Hello A', { accountId: a.messenger.externalId });
    const toB = MESSENGER_FIXTURES.text('Hello B', { accountId: b.messenger.externalId });
    expect((await post(together(toA, toB))).status).toBe(200);
    expect(await staged(a, midOf(toA))).toEqual([
      { message_id: expect.any(String), channel_id: a.messenger.id },
    ]);
    expect(await staged(b, midOf(toB))).toEqual([
      { message_id: expect.any(String), channel_id: b.messenger.id },
    ]);
    expect(await staged(b, midOf(toA))).toEqual([]);
    expect(await staged(a, midOf(toB))).toEqual([]);

    const ig = MESSENGER_FIXTURES.text('Hello IG', {
      channel: 'instagram',
      accountId: a.instagram.externalId,
    });
    expect((await post(ig)).status).toBe(200);
    expect(await staged(a, midOf(ig))).toEqual([
      { message_id: expect.any(String), channel_id: a.instagram.id },
    ]);
    // The Page id of A under `instagram` is no Instagram account: dropped.
    const wrongKind = MESSENGER_FIXTURES.text('Wrong kind', {
      channel: 'instagram',
      accountId: a.messenger.externalId,
    });
    expect((await post(wrongKind)).status).toBe(200);
    expect(await staged(a, midOf(wrongKind))).toEqual([]);
  });

  it('an unknown account, a tenant without the feature and a paused channel are dropped; the rest of the body lands', async () => {
    const c = await inboxTenant('inmetc');
    made.push(c);
    const page = await metaChannel(c, 'messenger', { externalId: uniqueGraphId() });
    // `metaChannel` granted `inbox.meta`; the tenant turns it off.
    await withConn('migrator', 'platform', (conn) =>
      conn.query(
        `update platform.tenant_overrides set features = features || '{"inbox.meta": false}'::jsonb
          where tenant_id = $1::uuid`,
        [c.tenantId],
      ),
    );
    const paused = await metaChannel(a, 'messenger', { externalId: uniqueGraphId() });
    await setChannel(a, paused.id, 'paused', null);

    const unknown = MESSENGER_FIXTURES.text('Nobody', { accountId: uniqueGraphId() });
    const offTenant = MESSENGER_FIXTURES.text('Off', { accountId: page.externalId });
    const toPaused = MESSENGER_FIXTURES.text('Paused', { accountId: paused.externalId });
    const kept = MESSENGER_FIXTURES.text('Kept', { accountId: a.messenger.externalId });
    const before = await snapshot(c);
    expect((await post(together(unknown, offTenant, toPaused, kept))).status).toBe(200);
    expect(await staged(c, midOf(offTenant))).toEqual([]);
    expect(await snapshot(c)).toEqual(before);
    expect(await staged(a, midOf(toPaused))).toEqual([]);
    expect(await staged(a, midOf(unknown))).toEqual([]);
    expect(await staged(a, midOf(kept))).toHaveLength(1);
  });

  it("a suspended tenant's entry is dropped (its route is unknown) and lands again once it pays", async () => {
    const d = await inboxTenant('inmetd');
    made.push(d);
    await grantFeatures(d.tenantId, ['inbox.whatsapp']);
    const number = await metaChannel(d, 'whatsapp', { externalId: uniqueGraphId() });
    const migrator = platformApi('migrator');
    await migrator.billing_set_past_due(d.tenantId, new Date(Date.now() - 60 * 86_400_000));
    const id = unique('wamid.');
    const body = whatsappMessage(
      'text',
      { text: { body: 'Anyone there?' } },
      { phoneNumberId: number.externalId, id },
    );
    const before = await snapshot(d);
    expect((await post(body)).status).toBe(200);
    expect(await snapshot(d)).toEqual(before);
    await migrator.billing_set_past_due(d.tenantId, null);
    expect((await post(body)).status).toBe(200);
    expect(await staged(d, id)).toHaveLength(1);
  });
});

describe('while the billing state takes the channel away', () => {
  it('a WhatsApp message and its status are recorded all the same, at once', async () => {
    const { id, body } = waText(a, customerWaId());
    await startTrialWithout(a.tenantId, ['inbox.whatsapp', 'inbox.core']);
    try {
      expect((await post(body)).status).toBe(200);
      const conversationId = await conversationVia(a, body, id);
      expect(await staged(a, id)).toHaveLength(1);
      const externalId = unique('wamid.');
      const sent = await outbound(a, a.whatsapp.id, conversationId, {
        externalId,
        state: 'sent',
        sentAt: new Date(FIXTURE_TIME_MS),
      });
      const status = statusFixture('delivered', externalId, {
        phoneNumberId: a.whatsapp.externalId,
      });
      expect((await post(status)).status).toBe(200);
      expect((await messageRow(a, sent))?.state).toBe('delivered');
    } finally {
      await endTrial(a.tenantId);
    }
  });
});

describe('statuses and redelivery', () => {
  it('a status of a message still being sent answers 503 with retry-after; the redelivered body stages its message once', async () => {
    const conversationId = await (async () => {
      const first = waText(a, customerWaId());
      return conversationVia(a, first.body, first.id);
    })();
    const sending = await outbound(a, a.whatsapp.id, conversationId, {
      externalId: unique('wamid.out-'),
      state: 'sending',
      sentAt: new Date(),
    });
    const [sendingRow] = await rows<{ external_id: string }>(
      a,
      'select external_id from tenant.inbox_messages where tenant_id = $1::uuid and message_id = $2::uuid',
      [sending],
    );
    const message = waText(a, customerWaId());
    const status = statusFixture('delivered', sendingRow?.external_id as string, {
      phoneNumberId: a.whatsapp.externalId,
      timestamp: String(Math.floor(Date.now() / 1000)),
    });
    const body = together(message.body, status);

    const first = await post(body);
    expect(first.status).toBe(503);
    expect(first.headers.get('retry-after')).toBe(String(INBOX_HOOK_RETRY_SECONDS));
    expect(await staged(a, message.id)).toHaveLength(1);
    expect((await post(body)).status).toBe(503);
    expect(await staged(a, message.id)).toHaveLength(1);

    await inChange(a.db, (tx) =>
      tx.query(
        `update tenant.inbox_messages set state = 'sent'
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [tx.tenantId, sending],
      ),
    );
    expect((await post(body)).status).toBe(200);
    expect(await staged(a, message.id)).toHaveLength(1);
    expect(await outState(a, sending)).toBe('delivered');
  });
});

describe('signals', () => {
  it("the app removed from a business account: every WhatsApp channel of that account in its tenant is revoked, the admins told once; B's untouched", async () => {
    const t = await metaTenant('inmetr');
    made.push(t);
    const second = await metaChannel(t, 'whatsapp', {
      externalId: uniqueGraphId(),
      businessAccountId: t.businessAccountId,
    });
    const otherAccount = await metaChannel(t, 'whatsapp', { externalId: uniqueGraphId() });
    const revoke = accountUpdateFixture('PARTNER_REMOVED', t.businessAccountId);
    expect((await post(revoke)).status).toBe(200);
    for (const id of [t.whatsapp.id, second.id]) {
      expect(await channelRow(t, id)).toEqual({
        status: 'error',
        last_error_code: CONNECTION_REVOKED_CODE,
      });
      expect(await channelErrorNotices(t, id)).toEqual([
        { user_id: t.ownerId, subject: { channelId: id, code: CONNECTION_REVOKED_CODE } },
      ]);
    }
    expect((await channelRow(t, otherAccount.id))?.status).toBe('active');
    // Delivered again: nothing more.
    expect((await post(revoke)).status).toBe(200);
    expect(await channelErrorNotices(t, t.whatsapp.id)).toHaveLength(1);
    // Another tenant's channels never move.
    expect((await channelRow(b, b.whatsapp.id))?.status).toBe('active');
    expect((await channelRow(a, a.whatsapp.id))?.status).toBe('active');
  });

  it('an account event without a route is dropped; template status and quality updates are counted, nothing changes', async () => {
    const before = await snapshot(a);
    const unknown = accountUpdateFixture('PARTNER_REMOVED', uniqueGraphId());
    expect((await post(unknown)).status).toBe(200);
    expect(
      (await post(templateStatusFixture('APPROVED', { wabaId: a.businessAccountId }))).status,
    ).toBe(200);
    expect((await post(qualityFixture('FLAGGED', a.businessAccountId))).status).toBe(200);
    expect((await post(accountUpdateFixture('VERIFIED_ACCOUNT', a.businessAccountId))).status).toBe(
      200,
    );
    expect(await snapshot(a)).toEqual(before);
    expect((await channelRow(a, a.whatsapp.id))?.status).toBe('active');
  });

  it('a delivery and a read watermark move the messages sent before them forward, never backward', async () => {
    const psid = customerPsid();
    const first = MESSENGER_FIXTURES.text('Hi', { accountId: a.messenger.externalId, from: psid });
    const conversationId = await conversationVia(a, first, midOf(first));
    const now = Date.now();
    const before = await outbound(a, a.messenger.id, conversationId, {
      externalId: unique('mid.out-'),
      state: 'sent',
      sentAt: new Date(now - 600_000),
    });
    const after = await outbound(a, a.messenger.id, conversationId, {
      externalId: unique('mid.out-'),
      state: 'sent',
      sentAt: new Date(now + 600_000),
    });
    const options = { accountId: a.messenger.externalId, from: psid };
    expect((await post(deliveryFixture(null, now, options))).status).toBe(200);
    expect([await outState(a, before), await outState(a, after)]).toEqual(['delivered', 'sent']);
    expect((await post(readFixture({ watermark: now }, options))).status).toBe(200);
    expect([await outState(a, before), await outState(a, after)]).toEqual(['read', 'sent']);
    expect((await post(deliveryFixture(null, now, options))).status).toBe(200);
    expect(await outState(a, before)).toBe('read');
    // Another person's watermark touches nothing of this conversation.
    const other = { accountId: a.messenger.externalId, from: customerPsid() };
    expect((await post(deliveryFixture(null, now + 3_600_000, other))).status).toBe(200);
    expect(await outState(a, after)).toBe('sent');
  });

  it('a watermark moves a message split into parts by its last part, however many parts come before', async () => {
    const psid = customerPsid();
    const first = MESSENGER_FIXTURES.text('Hi', { accountId: a.messenger.externalId, from: psid });
    const conversationId = await conversationVia(a, first, midOf(first));
    const now = Date.now();
    const sentAt = new Date(now - 600_000);
    // More earlier parts than one watermark takes, sorted before the last part and before a
    // message stored without parts: only the last parts count, so both messages move.
    const prefix = unique('mid.a-');
    const split = await outbound(a, a.messenger.id, conversationId, {
      externalId: `${prefix}-whole`,
      state: 'sent',
      sentAt,
    });
    await inChange(a.db, (tx) =>
      tx.query(
        `insert into tenant.inbox_message_parts
           (tenant_id, message_id, part, external_id, state, sent_at)
         select $1::uuid, $2::uuid, n, $3 || '-' || lpad(n::text, 4, '0'), 'sent', $4::timestamptz
           from generate_series(0, $5::int) n`,
        [tx.tenantId, split, prefix, sentAt.toISOString(), WATERMARK_BATCH],
      ),
    );
    const single = await outbound(a, a.messenger.id, conversationId, {
      externalId: unique('mid.z-'),
      state: 'sent',
      sentAt,
    });
    const options = { accountId: a.messenger.externalId, from: psid };
    expect((await post(deliveryFixture(null, now, options))).status).toBe(200);
    expect([await outState(a, split), await outState(a, single)]).toEqual([
      'delivered',
      'delivered',
    ]);
  });

  it("a person's reply from WhatsApp's own app sets the thread's last outbound time and writes inbox.thread.human_replied without text, once", async () => {
    const customer = customerWaId();
    const first = waText(a, customer);
    const conversationId = await conversationVia(a, first.body, first.id);
    const echoId = unique('wamid.echo-');
    const echo = echoFixture('I will call you tomorrow', {
      id: echoId,
      to: customer,
      phoneNumberId: a.whatsapp.externalId,
    });
    expect((await post(echo)).status).toBe(200);
    const [thread] = await rows<{ last_outbound_at: Date | null }>(
      a,
      'select last_outbound_at from tenant.inbox_threads where tenant_id = $1::uuid and conversation_id = $2::uuid',
      [conversationId],
    );
    expect(thread?.last_outbound_at?.toISOString()).toBe('2026-11-12T15:06:40.000Z');
    const events = () =>
      adminRows<{ payload: Record<string, unknown> }>(
        a,
        `select payload from tenant.outbox where tenant_id = $1::uuid and topic = $2
           and payload ->> 'conversationId' = $3`,
        [INBOX_THREAD_HUMAN_REPLIED, conversationId],
      );
    expect(await events()).toEqual([
      { payload: { conversationId, at: '2026-11-12T15:06:40.000Z' } },
    ]);
    expect(JSON.stringify(await events())).not.toContain('tomorrow');
    // Delivered again: no second event.
    expect((await post(echo)).status).toBe(200);
    expect(await events()).toHaveLength(1);
    // An echo of one of our own sends changes nothing.
    const ours = unique('wamid.ours-');
    await outbound(a, a.whatsapp.id, conversationId, {
      externalId: ours,
      state: 'sent',
      sentAt: new Date(),
    });
    const ourEcho = echoFixture('Our answer', {
      id: ours,
      to: customer,
      phoneNumberId: a.whatsapp.externalId,
    });
    const auditBefore = await snapshot(a);
    expect((await post(ourEcho)).status).toBe(200);
    expect(await snapshot(a)).toEqual(auditBefore);
  });
});

describe("a person's reply from Meta's own inbox holds the lead (QINB.47)", () => {
  /** The moment `seconds` from now, as Meta times an event. */
  const at = (seconds: number) => Date.now() + seconds * 1000;
  const channelOf = (kind: 'messenger' | 'instagram') => ({
    channel: kind,
    accountId: a[kind].externalId,
  });

  /** A customer's message through the route, at `timestamp`; its conversation. */
  const wrote = (kind: 'messenger' | 'instagram', from: string, timestamp: number) => {
    const body = MESSENGER_FIXTURES.text('Do you fix roofs?', {
      ...channelOf(kind),
      from,
      timestamp,
    });
    return conversationVia(a, body, midOf(body));
  };
  const threadOf = async (conversationId: string) =>
    (
      await rows<{ held: boolean; reason: string | null; seq: number; handled: number }>(
        a,
        `select coalesce(ai_paused_until > now(), false) as held, ai_paused_reason as reason,
                message_seq as seq, handled_through_seq as handled
           from tenant.inbox_threads where tenant_id = $1::uuid and conversation_id = $2::uuid`,
        [conversationId],
      )
    )[0];
  const release = (conversationId: string) =>
    inChange(a.db, (tx) => releaseLead(tx, [conversationId]));
  const takeovers = async (conversationId: string) =>
    (
      await adminRows(
        a,
        `select 1 from tenant.outbox where tenant_id = $1::uuid and topic = any($2)
           and payload ->> 'conversationId' = $3`,
        [[INBOX_THREAD_HUMAN_REPLIED, INBOX_PROVIDER_TAKEOVER], conversationId],
      )
    ).length;

  /** Runs the AI's turn of the conversation; how often the model was asked. */
  async function aiTurn(conversationId: string): Promise<number> {
    const model = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text', text: 'We can come by on Monday.' }],
        finishReason: { unified: 'stop', raw: 'end_turn' },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 1, text: 1, reasoning: 0 },
        },
        warnings: [],
      }),
    });
    modelHooks.languageModel = model;
    try {
      const context = jobContext(a, newId());
      await runReply({
        ...context,
        job: INBOX_REPLY_JOB,
        event: {
          id: newId(),
          topic: `job.${INBOX_REPLY_JOB}`,
          payload: { conversationId },
          createdAt: new Date(),
        },
      });
    } finally {
      modelHooks.languageModel = null;
    }
    return model.doGenerateCalls.length;
  }

  beforeAll(async () => {
    await grantFeatures(a.tenantId, ['inbox.ai.reply']);
    replyHooks.now = () => new Date(Date.now() + 60_000);
    const ai = { enabled: true, hours: { afterHoursMode: 'normal' }, business: TEST_BUSINESS };
    await inChange(a.db, async (tx) => {
      await tx.query('update tenant.inbox_settings set ai = $2::jsonb where tenant_id = $1::uuid', [
        tx.tenantId,
        JSON.stringify(ai),
      ]);
      await tx.query(
        `update tenant.inbox_channels set ai_mode = 'draft' where tenant_id = $1::uuid`,
        [tx.tenantId],
      );
    });
  });
  afterAll(() => {
    replyHooks.now = () => new Date();
  });

  it('on Messenger: the AI makes no turn; delivered again, also after we sent and the lead was released, it has no second effect', async () => {
    const from = customerPsid();
    const conversationId = await wrote('messenger', from, at(-60));
    const reply = echoMessage(
      { mid: mid('person'), text: 'This is Sam.', app_id: [...PAGE_INBOX_APP_IDS][0] as string },
      { ...channelOf('messenger'), from, timestamp: at(-30) },
    );
    expect((await post(reply)).status).toBe(200);
    expect(await threadOf(conversationId)).toEqual({
      held: true,
      reason: 'provider',
      seq: 1,
      handled: 1,
    });
    await wrote('messenger', from, at(-20));
    expect(await aiTurn(conversationId)).toBe(0);
    expect(await takeovers(conversationId)).toBe(2);

    await release(conversationId);
    await inChange(a.db, (tx) =>
      tx.query(
        `update tenant.inbox_threads set last_outbound_at = now()
          where tenant_id = $1::uuid and conversation_id = $2::uuid`,
        [tx.tenantId, conversationId],
      ),
    );
    expect((await post(reply)).status).toBe(200);
    expect(await threadOf(conversationId)).toEqual({
      held: false,
      reason: null,
      seq: 2,
      handled: 1,
    });
    expect(await takeovers(conversationId)).toBe(2);
    expect(await aiTurn(conversationId)).toBe(1);
  });

  it('a reply delivered late holds the lead but answers no message the customer wrote after it', async () => {
    const from = customerPsid();
    const conversationId = await wrote('messenger', from, at(-60));
    await wrote('messenger', from, at(-10));
    const late = echoMessage(
      { mid: mid('late'), text: 'On my way.', app_id: [...PAGE_INBOX_APP_IDS][0] as string },
      { ...channelOf('messenger'), from, timestamp: at(-30) },
    );
    expect((await post(late)).status).toBe(200);
    expect(await threadOf(conversationId)).toEqual({
      held: true,
      reason: 'provider',
      seq: 2,
      handled: 0,
    });
  });

  it.each([
    ['its channel', 'inbox.meta'],
    ['the inbox', 'inbox.core'],
  ])(
    'a message that comes while a trial takes %s away is recorded and gets no AI turn; once it is back, it does',
    async (_what, key) => {
      await startTrialWithout(a.tenantId, [key]);
      let conversationId: string;
      try {
        conversationId = await wrote('messenger', customerPsid(), at(-60));
        expect(await threadOf(conversationId)).toMatchObject({ held: false, seq: 1, handled: 0 });
        expect(await aiTurn(conversationId)).toBe(0);
      } finally {
        await endTrial(a.tenantId);
      }
      expect(await aiTurn(conversationId)).toBe(1);
    },
  );

  it("a message on standby (another app has the conversation) gets no AI turn; the customer's next one to us does", async () => {
    const from = customerPsid();
    const standby = MESSENGER_FIXTURES.text('Talking to the other app', {
      ...channelOf('messenger'),
      from,
      timestamp: at(-60),
      standby: true,
    });
    const entry = (standby as unknown as { entry: { standby: { message: { mid: string } }[] }[] })
      .entry[0];
    const conversationId = await conversationVia(
      a,
      standby,
      entry?.standby[0]?.message.mid as string,
    );
    expect(await threadOf(conversationId)).toMatchObject({ held: false, seq: 1, handled: 1 });
    expect(await aiTurn(conversationId)).toBe(0);
    expect(await wrote('messenger', from, at(-20))).toBe(conversationId);
    expect(await aiTurn(conversationId)).toBe(1);
  });

  it("on Instagram, whose echoes name no app: the echo of our own part under way holds nothing, a person's does", async () => {
    const from = customerPsid();
    const conversationId = await wrote('instagram', from, at(-60));
    // Two parts of 1,000 characters: the first left, its id is not stored yet.
    const parts = [
      'We do slate roofs. '.repeat(50).trim(),
      'We can come by on Monday. '.repeat(35).trim(),
    ];
    const { messageId } = await queueOutbound(
      a.db,
      { userId: null, staffId: null, requestId: newId() },
      { conversationId, author: 'ai', text: parts.join('\n\n') },
      (await inboxRecords(a.tenantId)).store,
    );
    await inChange(a.db, (tx) =>
      tx.query(
        `update tenant.inbox_messages set state = 'sending'
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [tx.tenantId, messageId],
      ),
    );
    const echo = (text: string) =>
      post(
        echoMessage(
          { mid: mid('ig'), text },
          { ...channelOf('instagram'), from, timestamp: at(-5) },
        ),
      );
    expect((await echo(parts[0] as string)).status).toBe(200);
    expect(await threadOf(conversationId)).toMatchObject({ held: false, handled: 0 });
    expect(await takeovers(conversationId)).toBe(0);
    expect((await echo('This is Sam, I will call you.')).status).toBe(200);
    expect(await threadOf(conversationId)).toMatchObject({ held: true, reason: 'provider' });
  });
});

describe('policy enforcement events (the source: server.db.test.ts, "policy enforcement events")', () => {
  /** A fresh Messenger and Instagram channel of A, made now. */
  async function pair() {
    const messenger = await metaChannel(a, 'messenger', { externalId: uniqueGraphId() });
    const instagram = await metaChannel(a, 'instagram', { externalId: uniqueGraphId() });
    return { messenger, instagram };
  }

  it('marks only the named channel blocked, and an unblock clears it', async () => {
    const { messenger, instagram } = await pair();
    const later = Date.now() + 60_000;
    const block = policyFixture('block', { accountId: messenger.externalId, timestamp: later });
    expect((await post(block)).status).toBe(200);
    expect(await channelRow(a, messenger.id)).toEqual({
      status: 'error',
      last_error_code: META_POLICY_BLOCKED_CODE,
    });
    expect((await channelRow(a, instagram.id))?.status).toBe('active');
    // Messages are still kept while Meta blocks the account.
    const meanwhile = MESSENGER_FIXTURES.text('Still there?', { accountId: messenger.externalId });
    expect((await post(meanwhile)).status).toBe(200);
    expect(await staged(a, midOf(meanwhile))).toHaveLength(1);

    const unblock = policyFixture('unblock', {
      accountId: messenger.externalId,
      timestamp: later + 1000,
    });
    expect((await post(unblock)).status).toBe(200);
    expect(await channelRow(a, messenger.id)).toEqual({ status: 'active', last_error_code: null });
    expect((await channelRow(a, instagram.id))?.status).toBe('active');
  });

  it('ignores an event from before the channel was made, and unknown accounts', async () => {
    const { messenger, instagram } = await pair();
    const stale = policyFixture('block', {
      accountId: messenger.externalId,
      timestamp: FIXTURE_TIME_MS - 86_400_000 * 400,
    });
    expect((await post(stale)).status).toBe(200);
    expect([
      (await channelRow(a, messenger.id))?.status,
      (await channelRow(a, instagram.id))?.status,
    ]).toEqual(['active', 'active']);
    const before = await snapshot(a);
    const unknown = policyFixture('block', { accountId: FIXTURE_PAGE_ID });
    expect((await post(unknown)).status).toBe(200);
    expect(await snapshot(a)).toEqual(before);
  });

  it('never lets an unblock switch on a channel that was stopped for another reason', async () => {
    const { messenger } = await pair();
    await setChannel(a, messenger.id, 'error', CONNECTION_REVOKED_CODE);
    const unblock = policyFixture('unblock', {
      accountId: messenger.externalId,
      timestamp: Date.now() + 60_000,
    });
    expect((await post(unblock)).status).toBe(200);
    expect(await channelRow(a, messenger.id)).toEqual({
      status: 'error',
      last_error_code: CONNECTION_REVOKED_CODE,
    });
  });

  it('a warning on the Instagram channel it names is counted; no channel changes', async () => {
    const { messenger, instagram } = await pair();
    const warning = policyFixture('warning', {
      channel: 'instagram',
      accountId: instagram.externalId,
      timestamp: Date.now() + 60_000,
    });
    const before = await snapshot(a);
    expect((await post(warning)).status).toBe(200);
    expect(await snapshot(a)).toEqual(before);
    expect((await channelRow(a, instagram.id))?.status).toBe('active');
    expect((await channelRow(a, messenger.id))?.status).toBe('active');
  });
});

describe('a revoked token found while sending', () => {
  it('Graph code 190 on a send: the channel error with connection_revoked, one inbox.channel.error, the message failed', async () => {
    expect(revokesConnection('whatsapp', 'meta_190')).toBe(true);
    expect(revokesConnection('messenger', 'meta_190_460')).toBe(true);
    expect(revokesConnection('whatsapp', 'meta_131047')).toBe(false);
    expect(revokesConnection('test', 'meta_190')).toBe(false);

    const t = a;
    const number = await metaChannel(t, 'whatsapp', { externalId: uniqueGraphId() });
    const customer = customerWaId();
    const id = unique('wamid.');
    const body = whatsappMessage(
      'text',
      { text: { body: 'Can you come today?' } },
      {
        phoneNumberId: number.externalId,
        from: customer,
        fromUserId: null,
        id,
        // Written now: the conversation's 24-hour window is open (TINB2S07).
        timestamp: String(Math.floor(Date.now() / 1000)),
      },
    );
    expect((await post(body)).status).toBe(200);
    const [row] = await staged(t, id);
    await ingestStaged(jobContext(t, row?.message_id as string));
    const conversationId = (await messageRow(t, row?.message_id as string))
      ?.conversation_id as string;

    // The owner's reply, queued with their own store.
    const role = (crm.doc.objects as ConfigObject[]).find(
      (o) => o.kind === 'role' && o.key === 'sales',
    );
    const actor: Actor = { userId: t.ownerId, staffId: null, requestId: newId() };
    await setUserRoles(t.db, actor, t.ownerId, [role?.id as string]);
    const access = await accessFor({
      tenantId: t.tenantId,
      user: { id: t.ownerId },
      features: ['inbox.core'],
      db: t.db,
      actor,
    });
    const queued = await queueOutbound(
      t.db,
      actor,
      { conversationId, author: 'member', text: 'Yes, at four.' },
      access.store,
    );
    fake.graph.failNext(new RegExp(`^/${number.externalId}/messages$`), { code: 190 });
    const eventId = newId();
    const ctx: JobContext = {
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
        payload: { messageId: queued.messageId } as Json,
        createdAt: new Date(),
      },
      idempotencyKey: `${INBOX_SEND_JOB}:${eventId}`,
      commit: (change) => commitChange(t.db, change),
    };
    expect(await runSend(ctx)).toBeUndefined();
    expect(await outState(t, queued.messageId)).toBe('failed');
    expect(await channelRow(t, number.id)).toEqual({
      status: 'error',
      last_error_code: CONNECTION_REVOKED_CODE,
    });
    expect(await channelErrorNotices(t, number.id)).toEqual([
      { user_id: t.ownerId, subject: { channelId: number.id, code: CONNECTION_REVOKED_CODE } },
    ]);
  });
});
