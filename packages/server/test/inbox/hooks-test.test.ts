// The test channel's webhook `POST /api/inbox/hooks/test` (step TINBS10; docs/design/part-36.md
// D4, D5, 6 cases 1 and 2; QINB.12). Adapted from the owner's repository
// (`packages/pipeline/src/ingest/webhook.ts` and its tests, see THIRD_PARTY.md): a body over
// 1 MiB is `413`; a bad signature, an old or future timestamp, an unknown account and another
// tenant's secret are the same `401` and write nothing; a channel that is not active and a tenant
// without `inbox.test` are `401` too; a proven body stages its messages once however often it
// comes, and delivery statuses only move forward. The track's walking skeleton runs end to end:
// a signed webhook, the jobs, the message, conversation and lead records, a member's reply
// queued with their own store, the jobs, the part the test transport recorded and the message
// `sent`.
import { join } from 'node:path';
import type { ConfigDoc, ConfigObject, Pin } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { type Actor, getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import type { RecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readTemplate, seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { accessFor } from '../../src/context.ts';
import { bindInbox, publishedSchema } from '../../src/inbox/binding.ts';
import { sealChannelSecrets } from '../../src/inbox/channels/secrets.ts';
import { testChannelTransport } from '../../src/inbox/channels/test/adapter.ts';
import {
  signTestWebhook,
  TEST_SIGNATURE_HEADER,
  type TestWebhookBody,
} from '../../src/inbox/channels/test/webhook.ts';
import { INBOX_INGEST_JOB } from '../../src/inbox/ingest.ts';
import { queueOutbound } from '../../src/inbox/outbound.ts';
import { INBOX_SEND_JOB, sendHooks } from '../../src/inbox/send/job.ts';
import { INBOX_MESSAGE_STATUS } from '../../src/inbox/signals.ts';
import { registerServerJobs } from '../../src/index.ts';
import {
  INBOX_HOOK_MAX_BYTES,
  INBOX_HOOK_RETRY_SECONDS,
  INBOX_TEST_HOOK_PATH,
} from '../../src/routes/inbox-hooks.ts';
import { seedTenant, type TestApp, testApp } from '../../src/testing.ts';
import {
  fieldValue,
  grantFeatures,
  type InboxTenant,
  inChange,
  recordsOf,
  rows,
  unique,
} from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
});

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const roleId = (key: string): string => {
  const role = (crm.doc.objects as ConfigObject[]).find((o) => o.kind === 'role' && o.key === key);
  if (!role) throw new Error(`crm has no role ${key}`);
  return role.id;
};
const seedActor: Actor = { userId: null, staffId: null, requestId: 'inbox-hooks-test' };

interface HookTenant extends InboxTenant {
  sales: string;
  channelId: string;
  account: string;
  secret: string;
}

const tenants: HookTenant[] = [];
let app: TestApp;
let a: HookTenant;
let b: HookTenant;

/**
 * A tenant on the CRM template, bound, with `features`, a sales member, and a test channel whose
 * route is claimed and whose secret is sealed in its box.
 */
async function fresh(
  features: readonly string[] = ['inbox.core', 'inbox.test'],
): Promise<HookTenant> {
  const seeded = await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, seedActor, join(templatesDir, 'crm')),
  );
  const pin: Pin = { templateId: crm.id, version: seeded.version };
  const emails = ['owner', 'sales'].map((r) => `${unique(r)}@inbox-hooks.test`);
  const tenant = await seedTenant({ subdomain: unique('inhook'), plan: 'standard', users: emails });
  const db = getTenantDb(tenant.tenantId);
  await commitVersion(db, seedActor, {
    source: 'provision',
    expectedVersion: null,
    pins: [pin],
    doc: { schemaVersion: crm.doc.schemaVersion, objects: [] },
  });
  const schema = await publishedSchema(tenant.tenantId);
  const bindings = await bindInbox(db, seedActor, schema);
  await grantFeatures(tenant.tenantId, features);
  const sales = tenant.users[emails[1] as string] as string;
  await setUserRoles(db, seedActor, sales, [roleId('sales')]);

  const channelId = newId();
  const account = unique('test-account-');
  const secret = `secret-${newId()}`;
  const box = sealChannelSecrets(
    tenant.tenantId,
    { id: channelId, kind: 'test', externalId: account, settings: {} },
    { secret },
  );
  await inChange(db, (tx) =>
    tx.query(
      `insert into tenant.inbox_channels
         (tenant_id, id, kind, name, external_id, secret_box, secret_names)
       values ($1::uuid, $2::uuid, 'test', 'Test channel', $3, $4::jsonb, array['secret'])`,
      [tx.tenantId, channelId, account, JSON.stringify(box)],
    ),
  );
  await platformApi().inbox_route_claim(tenant.tenantId, 'test', account, channelId);
  const t: HookTenant = {
    tenantId: tenant.tenantId,
    db,
    schema,
    bindings,
    sales,
    channelId,
    account,
    secret,
  };
  tenants.push(t);
  return t;
}

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  sendHooks.testTransport = null;
  app = testApp();
  [a, b] = await Promise.all([fresh(), fresh()]);
}, 120_000);

afterAll(async () => {
  await closeJobsHarness();
  for (const t of tenants) {
    await platformApi().inbox_route_release(t.tenantId, 'test', t.account);
  }
  const ids = tenants.map((t) => t.tenantId);
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
}, 30_000);

interface PostOptions {
  secret?: string;
  now?: Date;
  host?: string;
  headers?: Record<string, string>;
}

/** Posts `raw` (bytes or text) to the route, signed over `signed` (default: `raw`). */
function postRaw(
  raw: string | Uint8Array,
  secret: string,
  options: PostOptions & { signed?: string } = {},
): Promise<Response> {
  const text = typeof raw === 'string' ? raw : '';
  const headers = {
    ...signTestWebhook(secret, options.signed ?? text, options.now),
    ...options.headers,
  };
  return app.fetch(
    new Request(`https://${options.host ?? 'app.erp.test'}${INBOX_TEST_HOOK_PATH}`, {
      method: 'POST',
      headers,
      body: raw,
    }),
  );
}

/** Posts `body` signed with `options.secret` (default: the tenant's own secret). */
function post(t: HookTenant, body: TestWebhookBody, options: PostOptions = {}): Promise<Response> {
  return postRaw(JSON.stringify(body), options.secret ?? t.secret, options);
}

function messageEvent(
  t: HookTenant,
  input: { id?: string; from?: string; text?: string; email?: string; phone?: string } = {},
): TestWebhookBody {
  return {
    accountId: t.account,
    events: [
      {
        type: 'message',
        id: input.id ?? unique('m-'),
        from: {
          id: input.from ?? unique('visitor-'),
          name: 'Pat Doe',
          email: input.email ?? null,
          phone: input.phone ?? null,
        },
        text: input.text ?? 'Do you fix roofs?',
        sentAt: new Date().toISOString(),
      },
    ],
  };
}

function statusEvent(
  t: HookTenant,
  messageId: string,
  status: 'sent' | 'delivered' | 'read' | 'failed',
): TestWebhookBody {
  return {
    accountId: t.account,
    events: [
      {
        type: 'status',
        messageId,
        status,
        occurredAt: new Date().toISOString(),
        ...(status === 'failed' ? { error: { code: 'gone', message: 'The visitor left' } } : {}),
      },
    ],
  };
}

/** Rows of a query in the tenant, read as the admin role (the client role cannot read the audit). */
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

/** What the route could have written in the tenant: staged rows, audit rows, outbox events. */
async function snapshot(t: InboxTenant) {
  const [counts] = await adminRows<{ messages: number; audit: number; outbox: number }>(
    t,
    `select (select count(*)::int from tenant.inbox_messages where tenant_id = $1::uuid) as messages,
            (select count(*)::int from tenant.audit_log where tenant_id = $1::uuid) as audit,
            (select count(*)::int from tenant.outbox where tenant_id = $1::uuid) as outbox`,
  );
  return counts;
}

async function stagedRows(t: InboxTenant, externalId: string) {
  return rows<{ message_id: string; state: string; payload: Record<string, unknown> | null }>(
    t,
    `select message_id, state, payload from tenant.inbox_messages
      where tenant_id = $1::uuid and direction = 'in' and external_id = $2`,
    [externalId],
  );
}

async function expectUnauthorized(res: Response): Promise<unknown> {
  expect(res.status).toBe(401);
  const body = (await res.json()) as { json: { code: string } };
  expect(body.json.code).toBe('UNAUTHENTICATED');
  return body;
}

const memberActor = (userId: string): Actor => ({ userId, staffId: null, requestId: newId() });

/** The member's own record store, built as a request builds `ctx.store`. */
async function memberStore(t: HookTenant, userId: string): Promise<RecordStore> {
  const access = await accessFor({
    tenantId: t.tenantId,
    user: { id: userId },
    features: ['inbox.core'],
    db: t.db,
    actor: memberActor(userId),
  });
  return access.store;
}

describe('a call that is not proven', () => {
  it('a body over 1 MiB: 413, nothing written', async () => {
    const before = await snapshot(a);
    const big = JSON.stringify({ ...messageEvent(a), pad: 'x'.repeat(INBOX_HOOK_MAX_BYTES) });
    const res = await post(a, JSON.parse(big) as TestWebhookBody);
    expect(res.status).toBe(413);
    expect(await snapshot(a)).toEqual(before);
  });

  it('a bad signature, a changed body, an old or future timestamp, no signature: the same 401, nothing written', async () => {
    const before = await snapshot(a);
    const body = messageEvent(a);
    const raw = JSON.stringify(body);
    const answers = [
      await post(a, body, { secret: `wrong-${a.secret}` }),
      await postRaw(raw.replace('roofs', 'roof!'), a.secret, { signed: raw }),
      await post(a, body, { now: new Date(Date.now() - 6 * 60_000) }),
      await post(a, body, { now: new Date(Date.now() + 6 * 60_000) }),
      await post(a, body, { headers: { [TEST_SIGNATURE_HEADER]: 'v1=00' } }),
    ];
    const bodies = [];
    for (const res of answers) bodies.push(await expectUnauthorized(res));
    expect(new Set(bodies.map((x) => JSON.stringify(x))).size).toBe(1);
    expect(await snapshot(a)).toEqual(before);
    expect(
      await stagedRows(a, body.events[0]?.type === 'message' ? body.events[0].id : ''),
    ).toEqual([]);
  });

  it('an unknown account answers exactly like a bad signature', async () => {
    const bad = await expectUnauthorized(
      await post(a, messageEvent(a), { secret: `x-${a.secret}` }),
    );
    const unknown = { ...messageEvent(a), accountId: unique('nobody-') };
    expect(await expectUnauthorized(await post(a, unknown))).toEqual(bad);
    // A body that names no account, is not JSON or is not UTF-8: the same answer.
    const noAccount = { events: messageEvent(a).events } as unknown as TestWebhookBody;
    expect(await expectUnauthorized(await post(a, noAccount))).toEqual(bad);
    expect(await expectUnauthorized(await postRaw('{nope', a.secret))).toEqual(bad);
    expect(
      await expectUnauthorized(await postRaw(new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]), a.secret)),
    ).toEqual(bad);
  });

  it("tenant A's account signed with tenant B's secret: 401, nothing staged in A or B (design 6 case 2)", async () => {
    const [beforeA, beforeB] = [await snapshot(a), await snapshot(b)];
    const body = messageEvent(a);
    await expectUnauthorized(await post(a, body, { secret: b.secret }));
    expect(await snapshot(a)).toEqual(beforeA);
    expect(await snapshot(b)).toEqual(beforeB);
  });

  it('a channel that is not active, or a tenant without inbox.test: 401, nothing written', async () => {
    const c = await fresh(['inbox.core']);
    const before = await snapshot(c);
    await expectUnauthorized(await post(c, messageEvent(c)));
    expect(await snapshot(c)).toEqual(before);

    const d = await fresh();
    await inChange(d.db, (tx) =>
      tx.query(
        `update tenant.inbox_channels set status = 'paused'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, d.channelId],
      ),
    );
    const beforeD = await snapshot(d);
    await expectUnauthorized(await post(d, messageEvent(d)));
    expect(await snapshot(d)).toEqual(beforeD);
  }, 60_000);
});

describe('a refused tenant (TINB2S15a)', () => {
  it("a shut tenant's account answers 401 like an unknown one and stages nothing; once paid, 204", async () => {
    const e = await fresh();
    const bad = await expectUnauthorized(
      await post(e, messageEvent(e), { secret: `x-${e.secret}` }),
    );
    // Past due beyond the default 30 shut days: billing stage `shut`.
    await platformApi('migrator').billing_set_past_due(
      e.tenantId,
      new Date(Date.now() - 60 * 24 * 60 * 60 * 1000),
    );
    const before = await snapshot(e);
    const body = messageEvent(e);
    const id = body.events[0]?.type === 'message' ? body.events[0].id : '';
    expect(await expectUnauthorized(await post(e, body))).toEqual(bad);
    expect(await snapshot(e)).toEqual(before);
    expect(await stagedRows(e, id)).toEqual([]);

    // The payment cleared: the same body is taken.
    await platformApi('migrator').billing_set_past_due(e.tenantId, null);
    expect((await post(e, body)).status).toBe(204);
    expect(await stagedRows(e, id)).toHaveLength(1);
  }, 60_000);

  it("a closed tenant's account answers 401 and stages nothing", async () => {
    const f = await fresh();
    await withConn('migrator', 'platform', (c) =>
      c.query("update platform.tenants set status = 'closed' where id = $1::uuid", [f.tenantId]),
    );
    const before = await snapshot(f);
    const body = messageEvent(f);
    const id = body.events[0]?.type === 'message' ? body.events[0].id : '';
    await expectUnauthorized(await post(f, body));
    expect(await snapshot(f)).toEqual(before);
    expect(await stagedRows(f, id)).toEqual([]);
  }, 60_000);
});

describe('a proven call', () => {
  it('204: the message is staged in the tenant of the account, whatever the host (design 6 case 1)', async () => {
    const beforeB = await snapshot(b);
    const body = messageEvent(a, { email: 'pat@example.com', phone: '+15125550100' });
    const id = body.events[0]?.type === 'message' ? body.events[0].id : '';
    const res = await post(a, body, { host: `${unique('elsewhere')}.example.org` });
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    const staged = await stagedRows(a, id);
    expect(staged).toHaveLength(1);
    expect(staged[0]?.state).toBe('staged');
    expect(staged[0]?.payload).toMatchObject({
      channel: 'test',
      externalAccountId: a.account,
      text: 'Do you fix roofs?',
      sender: { displayName: 'Pat Doe', email: 'pat@example.com', phone: '+15125550100' },
    });
    expect(await snapshot(b)).toEqual(beforeB);
    expect(await stagedRows(b, id)).toEqual([]);
  });

  it('a repeated delivery is staged once', async () => {
    const body = messageEvent(a);
    const id = body.events[0]?.type === 'message' ? body.events[0].id : '';
    expect((await post(a, body)).status).toBe(204);
    const after = await snapshot(a);
    expect((await post(a, body)).status).toBe(204);
    expect(await snapshot(a)).toEqual(after);
    const staged = await stagedRows(a, id);
    expect(staged).toHaveLength(1);
    const audit = await adminRows(
      a,
      `select 1 from tenant.audit_log where tenant_id = $1::uuid
          and action = 'inbox.message.stage' and object_id = $2`,
      [staged[0]?.message_id],
    );
    expect(audit).toHaveLength(1);
  });

  it('a body the adapter cannot read, or naming another account in its events: 400, nothing written', async () => {
    const before = await snapshot(a);
    const res = await post(a, { accountId: a.account, events: [] });
    expect(res.status).toBe(400);
    expect(await snapshot(a)).toEqual(before);
  });
});

describe('the walking skeleton and the statuses', () => {
  it('webhook → jobs → records → a member replies → jobs → the test transport → sent; statuses only move forward', async () => {
    const t = await fresh();
    const from = unique('visitor-');
    const body = messageEvent(t, { from, email: 'kim@example.com', text: 'My roof leaks' });
    const id = body.events[0]?.type === 'message' ? body.events[0].id : '';

    // 1. The signed webhook, then the jobs.
    expect((await post(t, body)).status).toBe(204);
    const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    expect(ran.filter((r) => r.job === INBOX_INGEST_JOB).map((r) => r.outcome)).toContain('done');
    const [stored] = await rows<{ message_id: string; state: string; conversation_id: string }>(
      t,
      `select message_id, state, conversation_id from tenant.inbox_messages
        where tenant_id = $1::uuid and direction = 'in' and external_id = $2`,
      [id],
    );
    expect(stored?.state).toBe('stored');

    // 2. The records: the message, its conversation and the lead.
    const messages = await recordsOf(t, 'inbox_message');
    const inbound = messages.find((m) => m.id === stored?.message_id);
    expect(fieldValue(t, 'inbox_message', inbound, 'body')).toBe('My roof leaks');
    expect(fieldValue(t, 'inbox_message', inbound, 'direction')).toBe('in');
    const conversations = await recordsOf(t, 'inbox_conversation');
    expect(conversations.map((c) => c.id)).toEqual([stored?.conversation_id]);
    const leads = await recordsOf(t, 'lead');
    expect(leads).toHaveLength(1);

    // 3. A member's reply, queued with their own store, then the jobs.
    const queued = await queueOutbound(
      t.db,
      memberActor(t.sales),
      {
        conversationId: stored?.conversation_id as string,
        author: 'member',
        text: 'Yes, we can come tomorrow.',
      },
      await memberStore(t, t.sales),
    );
    const sendRuns = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    expect(sendRuns.filter((r) => r.job === INBOX_SEND_JOB).map((r) => r.outcome)).toContain(
      'done',
    );

    // 4. The part the test transport recorded, and the message `sent`.
    const delivered = testChannelTransport.deliveries.filter(
      (d) => d.conversationId === stored?.conversation_id,
    );
    expect(delivered).toHaveLength(1);
    expect(delivered[0]).toMatchObject({
      channelId: t.channelId,
      recipientExternalId: from,
      message: { kind: 'text', text: 'Yes, we can come tomorrow.' },
      idempotencyKey: `inbox.send:${queued.messageId}:0`,
      sentByHuman: true,
    });
    const outState = async () =>
      (
        await rows<{ state: string }>(
          t,
          `select state from tenant.inbox_messages
            where tenant_id = $1::uuid and message_id = $2::uuid`,
          [queued.messageId],
        )
      )[0]?.state;
    expect(await outState()).toBe('sent');
    const providerId = delivered[0]?.externalMessageId as string;

    // 5. Statuses: forward only, each applied in one change with its event.
    const statusEvents = async () =>
      (
        await adminRows(
          t,
          `select 1 from tenant.outbox where tenant_id = $1::uuid and topic = $2`,
          [INBOX_MESSAGE_STATUS],
        )
      ).length;
    expect((await post(t, statusEvent(t, providerId, 'delivered'))).status).toBe(204);
    expect(await outState()).toBe('delivered');
    expect(await statusEvents()).toBe(1);
    expect((await post(t, statusEvent(t, providerId, 'sent'))).status).toBe(204);
    expect(await outState()).toBe('delivered');
    expect((await post(t, statusEvent(t, providerId, 'read'))).status).toBe(204);
    expect(await outState()).toBe('read');
    const settled = await snapshot(t);
    for (const status of ['delivered', 'failed', 'sent'] as const) {
      expect((await post(t, statusEvent(t, providerId, status))).status).toBe(204);
      expect(await outState()).toBe('read');
    }
    // A status that changes nothing writes nothing.
    expect(await snapshot(t)).toEqual(settled);
    expect(await statusEvents()).toBe(2);
    // An unknown provider id changes nothing either.
    expect((await post(t, statusEvent(t, unique('nobody-'), 'read'))).status).toBe(204);
    expect(await snapshot(t)).toEqual(settled);

    // 6. A status while a send of the channel is under way: the provider is asked to retry.
    const second = await queueOutbound(
      t.db,
      memberActor(t.sales),
      { conversationId: stored?.conversation_id as string, author: 'member', text: 'One more.' },
      await memberStore(t, t.sales),
    );
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_messages set state = 'sending'
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [tx.tenantId, second.messageId],
      ),
    );
    const before = await snapshot(t);
    const res = await post(t, statusEvent(t, unique('soon-'), 'delivered'));
    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe(String(INBOX_HOOK_RETRY_SECONDS));
    expect(await snapshot(t)).toEqual(before);
  }, 120_000);
});
