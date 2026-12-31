// The job `webhooks.deliver` (design part 9, 2.18 to 2.20): a queued delivery becomes one signed
// call that shows what the endpoint's role may see now, or ends without a call. A call goes only
// to the address and with the secrets its claim read. The cases of the owner's
// `webhook/webhook.test.ts` that are about a delivery are here and in retry.test.ts, with this
// design's outcomes (THIRD_PARTY.md).
import { commitChange, platformApi, registerPreCommitCheck, tenantWorkInUse } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, scratchQueue } from '@erp/db/testing';
import { defineJob, dispatchOnce, enqueueJob, jobByName } from '@erp/jobs';
import type { RecordRow } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { deliverJobHooks } from '../../src/jobs/webhooks-deliver.ts';
import { quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import type { TenantState } from '../../src/middleware/context.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { testApp } from '../../src/testing.ts';
import { WEBHOOKS_DELIVER_JOB } from '../../src/webhooks/deliver.ts';
import { defineWebhookEvent, removeWebhookEventForTests } from '../../src/webhooks/events.ts';
import { webhookLimit } from '../../src/webhooks/limits.ts';
import { newWebhookSecret } from '../../src/webhooks/sign.ts';
import { inChange } from '../inbox/support.ts';
import { AMOUNT, DEAL, NAME, STAGE } from '../procedures/support.ts';
import { HOOK_HOST, OTHER_HOST, PRIVATE_HOST, signedWith } from './receiver.ts';
import {
  BLIND_ROLE,
  clearEndpoints,
  type DeliverBench,
  deliverBench,
  deliveriesOf,
  endpointOf,
  eventsOf,
  LEADS_ROLE,
  makeDue,
  patchRow,
  queueDelivery,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const BIG = 'webhooktest.big';
const states = runtimeReader();
let b: DeliverBench;

beforeAll(async () => {
  b = await deliverBench();
}, 60_000);

afterEach(async () => {
  deliverJobHooks.runtime = null;
  b.receiver.reset();
  await clearEndpoints(b.db);
});

afterAll(async () => {
  await b?.close();
}, 30_000);

const deal = (name = 'Hooked', stage = 'lead', amount?: unknown): Promise<RecordRow> =>
  b.deals.create(DEAL, {
    values: { [NAME]: name, [STAGE]: stage, ...(amount ? { [AMOUNT]: amount } : {}) },
  } as Parameters<typeof b.deals.create>[1]);
/** The one delivery about a record of `topic`. */
const about = async (recordId: string, topic = 'record.created') => {
  const rows = (await deliveriesOf(b.db, recordId)).filter((d) => d.topic === topic);
  expect(rows).toHaveLength(1);
  return rows[0] as (typeof rows)[number];
};
/** The state of the workspace with `change` laid over it. */
const withState = (change: (state: TenantState) => Partial<TenantState>) => {
  deliverJobHooks.runtime = {
    async get(tenantId) {
      const state = await states.get(tenantId);
      return state && { ...state, ...change(state) };
    },
  };
};
const usageNow = async () =>
  Number(
    (await platformApi().usage_now(b.ws.tenantId)).find((u) => u.metric === 'webhook_deliveries')
      ?.monthSum ?? 0,
  );

describe('the signed call', () => {
  it('shows the record as the role reads it, as JSON data, with a signature the receiver verifies', async () => {
    const endpointId = await b.endpoint();
    const name = 'Pat "Bobby" Lee <script> \\ {{secret:current}} ünï';
    const row = await deal(name, 'lead', { amount: 1234567, currency: 'EUR' });
    await b.run();

    expect(b.receiver.received).toHaveLength(1);
    const [got] = b.receiver.received;
    const delivery = await about(row.id);
    expect(got).toMatchObject({ method: 'POST', path: '/in', verified: true });
    expect(got?.headers).toMatchObject({
      host: HOOK_HOST,
      'content-type': 'application/json',
      'webhook-id': delivery.eventId,
    });
    expect(Object.keys(got?.headers ?? {}).filter((h) => h.startsWith('webhook-'))).toEqual([
      'webhook-id',
      'webhook-timestamp',
      'webhook-signature',
    ]);
    // What a member with the role reads through the API is what is sent, and nothing more.
    const limited = b.ws.members.limited;
    const read = await testApp()
      .as(limited.session, b.ws.host)
      .call('records.get', { typeId: DEAL, id: row.id });
    expect(read.status).toBe(200);
    expect(got?.json).toEqual({
      id: delivery.eventId,
      type: 'record.created',
      createdAt: delivery.createdAt.toISOString(),
      data: { typeId: DEAL, typeKey: 'deal', id: row.id, version: row.version, record: read.data },
    });
    expect((read.data as RecordRow).values[NAME]).toBe(name);
    expect(row.values[AMOUNT]).toBeDefined();
    expect(got?.body).not.toContain(AMOUNT);
    expect(got?.body).not.toContain('1234567');
    expect(got?.body).not.toContain(b.receiver.secret);

    expect(delivery).toMatchObject({
      status: 'delivered',
      attempts: 1,
      nextAt: null,
      outboxId: null,
      lastStatus: 200,
      lastCode: null,
      payloadBytes: Buffer.byteLength(got?.body ?? ''),
    });
    expect(delivery.lastMs).toBeGreaterThanOrEqual(0);
    expect(delivery.finishedAt?.getTime()).toBeGreaterThanOrEqual(
      delivery.deliveredAt?.getTime() ?? Number.POSITIVE_INFINITY,
    );
    // The events name ids, the status and the code only.
    expect(await eventsOf(b.db, 'webhook.claim', endpointId)).toEqual([
      { deliveryId: delivery.id, endpointId, attempt: 1 },
    ]);
    expect(await eventsOf(b.db, 'webhook.deliver', endpointId)).toEqual([
      { deliveryId: delivery.id, endpointId, status: 'delivered', code: null },
    ]);
  });

  it('is signed with both secrets while one is rotated out, and with one after it', async () => {
    const previous = newWebhookSecret();
    const secrets = { current: b.receiver.secret, previous };
    await b.endpoint({ secrets, previousUntil: new Date(Date.now() + 3_600_000) });
    await b.endpoint({
      secrets,
      previousUntil: new Date(Date.now() - 1000),
      host: OTHER_HOST,
    });
    await deal();
    await b.run();
    const during = b.receiver.received.find((r) => r.headers.host === HOOK_HOST);
    const after = b.receiver.received.find((r) => r.headers.host === OTHER_HOST);
    expect(during?.headers['webhook-signature']?.split(' ')).toHaveLength(2);
    expect([signedWith(during, secrets.current), signedWith(during, previous)]).toEqual([
      true,
      true,
    ]);
    expect(after?.headers['webhook-signature']?.split(' ')).toHaveLength(1);
    expect([signedWith(after, secrets.current), signedWith(after, previous)]).toEqual([
      true,
      false,
    ]);
  });

  it('does not follow a redirect', async () => {
    await b.endpoint();
    b.receiver.answerWith(302);
    const row = await deal();
    await b.run();
    expect(b.receiver.received).toHaveLength(1);
    expect(await about(row.id)).toMatchObject({
      status: 'queued',
      lastStatus: 302,
      lastCode: 'http_302',
    });
  });

  it('opens no connection to a private address, nor to a host of the platform', async () => {
    const before = b.receiver.connections;
    const inside = await b.endpoint({ host: PRIVATE_HOST });
    const own = await b.endpoint({ host: b.ws.host });
    // A host no policy can name, as only a row written some other way holds.
    const literal = await b.endpoint({ host: '127.0.0.1' });
    const row = await deal();
    await b.run();
    expect(b.receiver.connections).toBe(before);
    const rows = await deliveriesOf(b.db, row.id);
    expect(Object.fromEntries(rows.map((d) => [d.endpointId, [d.status, d.lastCode]]))).toEqual({
      [inside]: ['queued', 'address_not_public'],
      [own]: ['queued', 'self_host'],
      [literal]: ['queued', 'ip_literal'],
    });
  });

  it('holds no database transaction while it waits for the answer, and counts one usage item', async () => {
    await b.endpoint();
    const open: number[] = [];
    b.receiver.intercept = (req, policy, send) => {
      open.push(tenantWorkInUse(b.ws.tenantId));
      return send(req, policy);
    };
    const before = await usageNow();
    b.receiver.answerWith(500);
    const row = await deal();
    await b.run();
    await makeDue(b.db, (await about(row.id)).id);
    await b.run();
    expect(await about(row.id)).toMatchObject({ status: 'delivered', attempts: 2 });
    expect(open).toEqual([0, 0]);
    expect(await usageNow()).toBe(before + 2);
  });
});

describe('what the role may not see', () => {
  it('sends nothing for a record or a type the role does not read', async () => {
    const leads = await b.endpoint({ roleId: LEADS_ROLE });
    const blind = await b.endpoint({ roleId: BLIND_ROLE, host: OTHER_HOST });
    const seen = await deal('Seen');
    const won = await deal('Won', 'won');
    await b.run();
    expect(b.receiver.received.map((r) => (r.json as { data: { id: string } }).data.id)).toEqual([
      seen.id,
    ]);
    const statuses = async (recordId: string) =>
      Object.fromEntries(
        (await deliveriesOf(b.db, recordId)).map((d) => [
          d.endpointId,
          [d.status, d.lastCode, d.attempts],
        ]),
      );
    expect(await statuses(seen.id)).toEqual({
      [leads]: ['delivered', null, 1],
      [blind]: ['skipped', 'not_visible', 0],
    });
    expect(await statuses(won.id)).toEqual({
      [leads]: ['skipped', 'not_visible', 0],
      [blind]: ['skipped', 'not_visible', 0],
    });
  });

  it('tells a deletion by its ids: to a role that reads every record, else only to who received it', async () => {
    const reader = await b.endpoint({ events: ['record.deleted'], host: OTHER_HOST });
    const leads = await b.endpoint({
      roleId: LEADS_ROLE,
      events: ['record.created', 'record.deleted'],
    });
    const known = await deal('Known');
    const unknown = await deal('Unknown', 'won');
    await b.run();
    await b.deals.remove(DEAL, known.id, { expectedVersion: known.version });
    await b.deals.remove(DEAL, unknown.id, { expectedVersion: unknown.version });
    b.receiver.reset();
    await b.run();
    const of = async (recordId: string) =>
      Object.fromEntries(
        (await deliveriesOf(b.db, recordId))
          .filter((d) => d.topic === 'record.deleted')
          .map((d) => [d.endpointId, [d.status, d.lastCode]]),
      );
    expect(await of(known.id)).toEqual({
      [reader]: ['delivered', null],
      [leads]: ['delivered', null],
    });
    expect(await of(unknown.id)).toEqual({
      [reader]: ['delivered', null],
      [leads]: ['skipped', 'not_visible'],
    });
    const sent = b.receiver.received.map((r) => (r.json as { data: unknown }).data);
    expect(sent).toHaveLength(3);
    for (const id of [known.id, unknown.id]) {
      expect(sent).toContainEqual({ typeId: DEAL, typeKey: 'deal', id });
    }
  });

  it('does not tell a new address of the deletion of a record the old one received', async () => {
    const endpointId = await b.endpoint({
      roleId: LEADS_ROLE,
      events: ['record.created', 'record.deleted'],
    });
    // The address changes while the call to the old one hangs; the answer still counts for it.
    b.receiver.intercept = async (req, policy, send) => {
      await patchRow(
        b.db,
        'webhook_endpoints',
        endpointId,
        `url = 'https://${OTHER_HOST}/in', host = '${OTHER_HOST}', url_since = clock_timestamp()`,
      );
      return send(req, policy);
    };
    const row = await deal();
    await b.run();
    expect(await about(row.id)).toMatchObject({ status: 'delivered', lastStatus: 200 });
    expect(b.receiver.received.map((r) => r.headers.host)).toEqual([HOOK_HOST]);
    b.receiver.reset();
    await b.deals.remove(DEAL, row.id, { expectedVersion: row.version });
    await b.run();
    expect(await about(row.id, 'record.deleted')).toMatchObject({
      status: 'skipped',
      lastCode: 'not_visible',
      attempts: 0,
    });
    expect(b.receiver.received).toEqual([]);
  });

  it('makes no call when the address changes between the payload and the claim', async () => {
    const endpointId = await b.endpoint({
      roleId: LEADS_ROLE,
      events: ['record.created', 'record.deleted'],
    });
    const row = await deal();
    await b.run();
    b.receiver.reset();
    await b.deals.remove(DEAL, row.id, { expectedVersion: row.version });
    let changes = 0;
    // Runs inside the claim's transaction, before it locks the endpoint.
    const stop = registerPreCommitCheck(async (change) => {
      if (change.action !== 'webhook.claim' || changes > 0) return;
      changes += 1;
      await patchRow(
        b.db,
        'webhook_endpoints',
        endpointId,
        `url = 'https://${OTHER_HOST}/in', host = '${OTHER_HOST}', url_since = clock_timestamp()`,
      );
    });
    try {
      const ran = await b.run();
      expect(ran.filter((r) => r.job === WEBHOOKS_DELIVER_JOB).map((r) => r.outcome)).toEqual([
        'again',
      ]);
    } finally {
      stop();
    }
    const waiting = await about(row.id, 'record.deleted');
    expect(waiting).toMatchObject({ status: 'queued', attempts: 0 });
    await makeDue(b.db, waiting.id);
    await b.run();
    expect(await about(row.id, 'record.deleted')).toMatchObject({
      status: 'skipped',
      lastCode: 'not_visible',
    });
    expect(changes).toBe(1);
    expect(b.receiver.received).toEqual([]);
  });
});

describe('an end without a call', () => {
  it('refuses above the month quota in enforce, and only counts in observe', async () => {
    const endpointId = await b.endpoint();
    const was = setQuotaUsage(
      quotaUsageCache({
        read: async () => [
          { metric: 'webhook_deliveries', latest: 5, latestDay: '2026-12-01', monthSum: 5 },
        ],
      }),
    );
    const before = await usageNow();
    const limits = (enforce: 0 | 1) =>
      withState((state) => ({
        limits: { ...state.limits, 'webhooks.deliveries_month': 5, 'limits.enforce': enforce },
      }));
    try {
      limits(1);
      const refused = await deal();
      await b.run();
      expect(await about(refused.id)).toMatchObject({
        status: 'failed',
        lastCode: 'quota',
        attempts: 0,
      });
      expect(b.receiver.received).toEqual([]);
      limits(0);
      const observed = await deal();
      await b.run();
      expect(await about(observed.id)).toMatchObject({ status: 'delivered' });
    } finally {
      setQuotaUsage(was);
    }
    expect(await usageNow()).toBe(before + 1);
    const over = (await platformApi().usage_now(b.ws.tenantId)).find(
      (u) => u.metric === 'over.webhooks.deliveries_month',
    );
    expect(Number(over?.monthSum)).toBe(1);
    expect(await endpointOf(b.db, endpointId)).toMatchObject({ status: 'active', failures: 0 });
  });

  it('fails a body that is too large at once and retries while the secret keys are missing; neither counts', async () => {
    const endpointId = await b.endpoint();
    defineWebhookEvent({
      topic: BIG,
      feature: 'core',
      labelKey: 'event.record.created',
      subject: () => null,
      payload: async () => ({ text: 'x'.repeat(262_144) }),
    });
    try {
      const event = await inChange(b.db, (tx) => enqueueJob(tx, 'webhooktest.nobody', {}));
      const big = await queueDelivery(b.db, { endpointId, topic: BIG });
      await patchRow(b.db, 'webhook_deliveries', big.id, `event_id = '${event}'`);
      await b.run();
      expect(await b.delivery(big.id)).toMatchObject({
        status: 'failed',
        lastCode: 'body_too_large',
        attempts: 1,
        nextAt: null,
      });
    } finally {
      removeWebhookEventForTests(BIG);
    }
    const row = await deal();
    vi.stubEnv('TENANT_SECRETS_KEYS', '');
    try {
      await b.run();
    } finally {
      vi.unstubAllEnvs();
    }
    const waiting = await about(row.id);
    expect(waiting).toMatchObject({
      status: 'queued',
      lastCode: 'secrets_unavailable',
      lastMs: null,
      attempts: 1,
    });
    expect(b.receiver.received).toEqual([]);
    expect(await endpointOf(b.db, endpointId)).toMatchObject({ status: 'active', failures: 0 });
    await makeDue(b.db, waiting.id);
    await b.run();
    expect(await about(row.id)).toMatchObject({ status: 'delivered', attempts: 2 });
  });

  it.each([
    [
      'its trial or policy took the key',
      (s: TenantState) => ({ features: s.features.filter((f) => f !== 'webhooks.core') }),
    ],
    [
      'it is restricted',
      (s: TenantState) => ({ billing: { ...s.billing, stage: 'restricted' as const } }),
    ],
    ['it is shut', (s: TenantState) => ({ billing: { ...s.billing, stage: 'shut' as const } })],
  ])('expires a waiting delivery of a workspace that may not send: %s', async (_why, change) => {
    const endpointId = await b.endpoint();
    const row = await deal();
    const { id } = await queueDelivery(b.db, { endpointId, typeId: DEAL, recordId: row.id });
    withState(change);
    await b.run();
    expect(await b.delivery(id)).toMatchObject({
      status: 'expired',
      lastCode: 'workspace_off',
      attempts: 0,
    });
    expect((await b.delivery(id)).finishedAt).not.toBeNull();
    expect(b.receiver.received).toEqual([]);
  });

  it('expires an event of another module that is gone, and rebuilds a record event from its ids', async () => {
    const endpointId = await b.endpoint();
    const row = await deal();
    await b.run();
    b.receiver.reset();
    // Neither event id is in the outbox, as after 14 days.
    const gone = await queueDelivery(b.db, { endpointId, topic: 'webhook.test' });
    const record = await queueDelivery(b.db, { endpointId, typeId: DEAL, recordId: row.id });
    await b.run();
    expect(await b.delivery(gone.id)).toMatchObject({ status: 'expired', lastCode: 'event_gone' });
    expect(await b.delivery(record.id)).toMatchObject({ status: 'delivered' });
    expect(b.receiver.received).toMatchObject([
      { json: { id: record.eventId, type: 'record.updated', data: { id: row.id } } },
    ]);
  });
});

describe('the plan limit of endpoints', () => {
  it('is the workspace’s number of 0 or more, else 10', () => {
    const of = (limits?: Record<string, number>) => webhookLimit(limits, 'webhooks.endpoints');
    expect([of(), of({}), of({ 'webhooks.endpoints': -1 })]).toEqual([10, 10, 10]);
    expect([of({ 'webhooks.endpoints': 0 }), of({ 'webhooks.endpoints': 25 })]).toEqual([0, 25]);
  });
});

describe('the queue', () => {
  it('is `webhooks`: while a call is active, a waiting `automation` job of the workspace is handed out', async () => {
    expect(jobByName(WEBHOOKS_DELIVER_JOB)?.queue).toBe('webhooks');
    defineJob({
      name: 'webhooktest.other',
      queue: 'automation',
      feature: 'core',
      handler: async () => {},
    });
    const endpointId = await b.endpoint();
    const row = await deal();
    await b.run();
    const scratch = await scratchQueue({ retryDelay: 0 });
    try {
      const subject = { endpointId, typeId: DEAL, recordId: row.id };
      const first = await queueDelivery(b.db, subject);
      const second = await queueDelivery(b.db, subject);
      const other = await commitChange(b.db, {
        actor: { userId: null, staffId: null, requestId: newId() },
        action: 'webhooktest.write',
        object: { kind: 'test', id: newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) => enqueueJob(tx, 'webhooktest.other', {}),
        audit: () => ({}),
        events: () => [{ topic: 'webhooktest.noise', payload: {} }],
      });
      await dispatchOnce(scratch.queue, { tenantIds: [b.ws.tenantId], workerIds: [] });
      const refs = async (queue: 'webhooks' | 'automation') =>
        (await scratch.queue.fetch(queue, { batchSize: 10 })).map(
          (j) => (j.data as { ref: string }).ref,
        );
      const active = await refs('webhooks');
      expect(active).toHaveLength(1);
      expect([first.jobId, second.jobId]).toContain(active[0]);
      // One place per workspace: its other call waits, its other work does not.
      expect(await refs('webhooks')).toEqual([]);
      expect(await refs('automation')).toEqual([other]);
    } finally {
      await scratch.drop();
    }
  });
});
