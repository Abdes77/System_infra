// The outgoing webhooks from the save to the receiver, across the steps that made them: the role as
// it is published when the call is made (never a draft), the key switched off and on again, a
// workspace that may only read or is shut, addresses that lead back to the platform, and a receiver
// that is slow or answers too much. What a test makes happen goes through the procedures, the
// published configuration and the jobs; the race cases by table row are in tables.test.ts.
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import type { Json } from '@erp/db';
import { closeConnections, withConn } from '@erp/db/testing';
import { egressFromEnv } from '@erp/egress';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { egress, setEgressForTests } from '../../src/adapters/egress.ts';
import { webhooksCleanupRun } from '../../src/jobs/webhooks-cleanup.ts';
import { deliverJobHooks } from '../../src/jobs/webhooks-deliver.ts';
import { fanoutJobHooks } from '../../src/jobs/webhooks-fanout.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { testApp } from '../../src/testing.ts';
import { WEBHOOKS_DELIVER_JOB } from '../../src/webhooks/deliver.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { AMOUNT, DEAL, PROBABILITY, STAGE } from '../procedures/support.ts';
import {
  newEndpoint,
  ownerRows,
  refusals,
  roleWith,
  type WebhookBench,
  webhookBench,
} from '../procedures/webhooks-support.ts';
import { unique } from '../request-path/support.ts';
import {
  type DeliverySeen,
  deliveriesOf,
  endpointOf,
  eventsOf,
  jobContext,
  makeDue,
  queueDelivery,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** The role of the endpoints here: reads every deal, not its amount and probability. */
const ROLE = roleWith('none');
const HOUR = 3_600_000;
let b: WebhookBench;
let recordId: string;

const freshReaders = () => {
  deliverJobHooks.runtime = runtimeReader();
  fanoutJobHooks.runtime = runtimeReader();
};

beforeAll(async () => {
  b = await webhookBench();
  recordId = await b.deal('lead');
  const row = await b.deals.get(DEAL, recordId);
  await b.deals.update(DEAL, recordId, {
    expectedVersion: row?.version as number,
    values: { [AMOUNT]: { amount: 5_550_123, currency: 'EUR' }, [PROBABILITY]: 40 },
  });
  await b.run();
}, 60_000);

afterEach(async () => {
  deliverJobHooks.runtime = null;
  fanoutJobHooks.runtime = null;
  await b.clear();
});

afterAll(async () => {
  await b?.close();
}, 30_000);

const actor = () => ({
  userId: b.ws.members.admin.userId,
  staffId: null,
  requestId: 'webhooks-path-test',
});
/** Changes a role in the draft: its rule for deals, or null to take the role out. */
async function draftRole(id: string, rule: Json): Promise<void> {
  const { rev } = (await getDraft(b.db)) ?? { rev: 0 };
  const body = { name: { en: 'none' }, grants: {}, rules: rule ? { [DEAL]: rule } : {} };
  const op = rule === null ? { op: 'remove', id } : { op: 'update', id, body };
  await applyDraftOps(b.db, actor(), { expectedRev: rev, ops: [op] as never });
}
async function publishDraft(): Promise<void> {
  const draft = await getDraft(b.db);
  if (!draft) throw new Error('no draft');
  await publish(b.db, actor(), { baseVersion: draft.baseVersion, expectedRev: draft.rev });
}
const read = { allow: true };
const HIDDEN = { [AMOUNT]: 'hidden', [PROBABILITY]: 'hidden' };
/** The deliveries of an endpoint. */
const of = async (endpointId: string): Promise<DeliverySeen[]> =>
  (await deliveriesOf(b.db)).filter((d) => d.endpointId === endpointId);
const only = async (endpointId: string): Promise<DeliverySeen> => {
  const rows = await of(endpointId);
  expect(rows).toHaveLength(1);
  return rows[0] as DeliverySeen;
};
/** The fields of the record the receiver was sent last. */
const fieldsSent = (): string[] => {
  const sent = b.receiver.received.at(-1)?.json as
    | { data: { record: { values: Record<string, unknown> } } }
    | undefined;
  return Object.keys(sent?.data.record.values ?? {});
};
/** A saved change whose first call the receiver refuses: it waits for its second one. */
async function waitingRetry(): Promise<{ endpointId: string; deliveryId: string }> {
  const { id: endpointId } = await b.create();
  // Every endpoint of the case gets this answer, whichever is called first.
  b.receiver.intercept = async (req, policy, send) => ({
    ...(await send(req, policy)),
    status: 503,
  });
  await b.updateDeal(recordId);
  await b.run();
  b.receiver.intercept = null;
  const { id: deliveryId, status } = await only(endpointId);
  expect(status).toBe('queued');
  return { endpointId, deliveryId };
}
async function secondCall(deliveryId: string): Promise<DeliverySeen> {
  await makeDue(b.db, deliveryId);
  await b.run();
  return b.delivery(deliveryId);
}

describe('the role as it is published when the call is made', () => {
  it('a draft that widens it changes nothing; published, the next call shows more', async () => {
    const { deliveryId } = await waitingRetry();
    expect(fieldsSent()).not.toContain(AMOUNT);
    await draftRole(ROLE, { read, fields: { [PROBABILITY]: 'hidden' } });
    b.receiver.answerWith(503);
    expect(await secondCall(deliveryId)).toMatchObject({ status: 'queued', attempts: 2 });
    expect(fieldsSent()).not.toContain(AMOUNT);
    await publishDraft();
    expect(await secondCall(deliveryId)).toMatchObject({ status: 'delivered', attempts: 3 });
    expect(fieldsSent()).toContain(AMOUNT);
    expect(fieldsSent()).not.toContain(PROBABILITY);
  });

  it('narrowed: the next call shows less, and none is made for a record out of its reach', async () => {
    const first = await waitingRetry();
    expect(fieldsSent()).toContain(AMOUNT);
    await draftRole(ROLE, { read, fields: HIDDEN });
    await publishDraft();
    expect(await secondCall(first.deliveryId)).toMatchObject({ status: 'delivered' });
    expect(fieldsSent()).not.toContain(AMOUNT);
    expect(b.receiver.received.at(-1)?.body).not.toContain('5550123');

    const second = await waitingRetry();
    const calls = b.receiver.received.length;
    const won = { op: 'eq', left: { field: STAGE }, right: { value: 'won' } };
    await draftRole(ROLE, { read: { allow: true, when: { v: 1, root: won } }, fields: HIDDEN });
    await publishDraft();
    expect(await secondCall(second.deliveryId)).toMatchObject({
      status: 'skipped',
      lastCode: 'not_visible',
      attempts: 1,
    });
    expect(b.receiver.received).toHaveLength(calls);
    await draftRole(ROLE, { read, fields: HIDDEN });
    await publishDraft();
  });

  it('removed: nothing is sent, the endpoint pauses once and starts only with a role', async () => {
    const role = roleWith('field');
    const { id } = await b.create({ roleId: role });
    await b.updateDeal(recordId);
    await b.updateDeal(recordId);
    await draftRole(role, null);
    await publishDraft();
    await b.run();
    expect((await of(id)).map((d) => [d.status, d.attempts])).toEqual([
      ['held', 0],
      ['held', 0],
    ]);
    expect(await endpointOf(b.db, id)).toMatchObject({
      status: 'paused',
      pausedReason: 'role_gone',
    });
    expect(await eventsOf(b.db, 'webhook.pause', id)).toHaveLength(1);
    expect(refusals(await b.call('resume', { id }))).toEqual(['roleId role_not_found']);
    expect(b.receiver.received).toEqual([]);
  });
});

describe('the key webhooks.core switched off and on again', () => {
  const setKey = async (on: boolean) => {
    await overrideFeatures(b.ws.tenantId, { 'webhooks.core': on });
    freshReaders();
  };

  it('a retry that comes due later goes on; one that came due meanwhile is stuck, then sent again', async () => {
    const late = await waitingRetry();
    const lost = await waitingRetry();
    const calls = b.receiver.received.length;
    try {
      await setKey(false);
      await b.updateDeal(recordId);
      await makeDue(b.db, lost.deliveryId);
      const ran = await b.run();
      expect(ran.filter((r) => r.job === WEBHOOKS_DELIVER_JOB).map((r) => r.outcome)).toEqual([
        'skipped',
      ]);
      // The save made no delivery and no call; the row waits without a job.
      expect(await of(late.endpointId)).toHaveLength(2);
      expect(b.receiver.received).toHaveLength(calls);
      expect(await b.delivery(lost.deliveryId)).toMatchObject({ status: 'queued', attempts: 1 });
    } finally {
      await setKey(true);
    }
    expect(await secondCall(late.deliveryId)).toMatchObject({ status: 'delivered', attempts: 2 });
    await b.run();
    expect(await b.delivery(lost.deliveryId)).toMatchObject({ status: 'queued', attempts: 1 });
    const tomorrow = new Date(Date.now() + 25 * HOUR);
    await webhooksCleanupRun(jobContext(b.db, 'webhooks.cleanup'), { now: tomorrow });
    expect(await b.delivery(lost.deliveryId)).toMatchObject({
      status: 'expired',
      lastCode: 'stuck',
    });
    await b.ok('redeliver', { deliveryId: lost.deliveryId });
    await b.run();
    expect(await b.delivery(lost.deliveryId)).toMatchObject({ status: 'delivered', attempts: 1 });
  });
});

describe('a workspace that has not paid', () => {
  const overdue = async (days: number | null) => {
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
         values ($1::uuid, now() - make_interval(days => $2::int), now())
         on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
        [b.ws.tenantId, days],
      ),
    );
    freshReaders();
  };

  it.each([
    ['may only read', 15, 'TENANT_READ_ONLY'],
    ['is shut', 31, 'TENANT_LOCKED'],
  ])('%s: no call, no new delivery, and no change by a procedure', async (_what, days, code) => {
    const { endpointId, deliveryId } = await waitingRetry();
    const calls = b.receiver.received.length;
    const names = ['create', 'update', 'rotateSecret', 'remove', 'test', 'redeliver', 'resume'];
    const reads = ['events', 'list', 'deliveries'];
    try {
      await overdue(days);
      // An app of its own: the bench's has the workspace's state of a moment ago.
      const as = testApp().as(b.sessions.admin, b.ws.host);
      const answered = await Promise.all(
        [...names, ...reads].map(async (name) => {
          const input = name === 'deliveries' ? { endpointId } : { id: endpointId };
          const res = await as.call(`webhooks.${name}`, input);
          return [name, res.status, (res.data as { code?: string } | null)?.code];
        }),
      );
      const reading = code === 'TENANT_READ_ONLY' ? [200, undefined] : [402, code];
      expect(answered).toEqual([
        ...names.map((name) => [name, 402, code]),
        ...reads.map((name) => [name, ...reading]),
      ]);
      // A write of the platform's own still gives events.
      await b.updateDeal(recordId);
      await makeDue(b.db, deliveryId);
      await b.run();
    } finally {
      await overdue(null);
    }
    expect(b.receiver.received).toHaveLength(calls);
    expect(await only(endpointId)).toMatchObject({
      id: deliveryId,
      status: 'expired',
      lastCode: 'workspace_off',
      attempts: 1,
    });
    // It works again: the delivery can be sent.
    await b.run();
    await b.ok('redeliver', { deliveryId });
    await b.run();
    expect(await b.delivery(deliveryId)).toMatchObject({ status: 'delivered', attempts: 1 });
  });
});

describe('an address that leads back to the platform', () => {
  it('is refused, also when it became a workspace’s own after it was saved', async () => {
    // A host of this case alone: the domains of all workspaces are one table, and other files run
    // beside this one. The gate of the test resolves no such name, which tells it was asked.
    const host = `${unique('later')}.example.test`;
    const url = `https://${host}/in`;
    const { id: endpointId } = await b.create({ url });
    await b.updateDeal(recordId);
    await b.run();
    const { id: deliveryId, lastCode } = await only(endpointId);
    expect(lastCode).toBe('dns_failed');
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
         values ($1, $2::uuid, 'custom', 'active', now())`,
        [host, b.ws.tenantId],
      ),
    );
    try {
      expect(await secondCall(deliveryId)).toMatchObject({
        status: 'queued',
        attempts: 2,
        lastMs: null,
        lastCode: 'self_host',
      });
      expect(await b.ok('test', { id: endpointId })).toEqual({
        ok: false,
        code: 'self_host',
        ms: 0,
      });
      const res = await b.call('create', newEndpoint({ url }));
      expect(refusals(res)).toEqual(['url invalid_url']);
      expect(JSON.stringify(res.data)).toContain('self_host');
    } finally {
      await withConn('migrator', 'platform', (c) =>
        c.query('delete from platform.tenant_domains where hostname = $1', [host]),
      );
    }
    expect(await secondCall(deliveryId)).toMatchObject({ attempts: 3, lastCode: 'dns_failed' });
  });

  it('is refused by the gate for the platform’s own hosts and any name of the two domains', async () => {
    const [app, tenants] = [unique('erp-app'), unique('erp-ws')].map((d) => `${d}.example.test`);
    const gate = egress();
    const { id } = await b.create();
    // The gate as a process builds it from its settings.
    setEgressForTests(egressFromEnv({ APP_DOMAIN: app, TENANT_DOMAIN: tenants }));
    try {
      for (const host of [app, `app.${app}`, `admin.${app}`, `free.${tenants}`]) {
        const url = `https://${host}/api/rpc/records/create`;
        const res = await b.call('create', newEndpoint({ url }));
        expect(refusals(res), host).toEqual(['url invalid_url']);
        expect(JSON.stringify(res.data), host).toContain('self_host');
        await ownerRows(
          b.db,
          `update tenant.webhook_endpoints set url = $3, host = $4
            where tenant_id = $1::uuid and id = $2::uuid`,
          [id, url, host],
        );
        expect(await b.ok('test', { id }), host).toEqual({ ok: false, code: 'self_host', ms: 0 });
      }
    } finally {
      setEgressForTests(gate);
    }
  });
});

describe('a receiver that is slow or answers too much', () => {
  const MARK = 'answer-mark-8d21';

  it('is a failure with its code, by the job and by a test event; nothing of the answer is kept', async () => {
    const { id } = await b.create();
    const big = { status: 200, headers: { 'x-mark': MARK }, body: MARK.repeat(80_000) };
    const cases = [
      ['response_too_large', big, null],
      // Above the size of the answer, inside it, and one that never comes.
      ['http_500', { status: 500, headers: { 'x-mark': MARK }, body: MARK }, 500],
      ['timeout', { hang: true as const }, null],
    ] as const;
    for (const [code, answer, status] of cases) {
      // The ten seconds of a call are cut to 150 ms here only.
      b.receiver.intercept = (req, policy, send) =>
        send(req, code === 'timeout' ? { ...policy, timeoutMs: 150 } : policy);
      b.receiver.answerWith(answer, answer);
      const d = await queueDelivery(b.db, { endpointId: id, typeId: DEAL, recordId });
      await b.run();
      expect(await b.delivery(d.id), code).toMatchObject({
        status: 'queued',
        attempts: 1,
        lastStatus: status,
        lastCode: code,
      });
      expect((await b.delivery(d.id)).lastMs, code).toBeGreaterThanOrEqual(0);
      const tested = await b.ok('test', { id });
      expect(tested, code).toMatchObject({ ok: false, code });
      expect(JSON.stringify(tested), code).not.toContain(MARK);
    }
    const kept = await ownerRows(
      b.db,
      `select to_jsonb(d)::text as row from tenant.webhook_deliveries d where tenant_id = $1::uuid
       union all select to_jsonb(e)::text from tenant.webhook_endpoints e where tenant_id = $1::uuid
       union all select to_jsonb(a)::text from tenant.audit_log a where tenant_id = $1::uuid
       union all select to_jsonb(a)::text from tenant.audit_log_v2 a where tenant_id = $1::uuid
       union all select to_jsonb(o)::text from tenant.outbox o where tenant_id = $1::uuid
       union all select to_jsonb(o)::text from tenant.outbox_v2 o where tenant_id = $1::uuid`,
    );
    expect(kept.length).toBeGreaterThan(10);
    expect(kept.filter((r) => (r.row as string).includes(MARK))).toEqual([]);
    expect(await endpointOf(b.db, id)).toMatchObject({ status: 'active', failures: 0 });
  });

  it('a test event whose body is above the gate’s limit is answered and recorded', async () => {
    const { id } = await b.create();
    const gate = egress();
    // A name has at most 100 characters, so the gate itself is told to find the body too large.
    b.receiver.intercept = (req, policy, send) =>
      send({ ...req, body: 'x'.repeat(262_145) }, policy);
    expect(await b.ok('test', { id })).toMatchObject({ ok: false, code: 'body_too_large' });
    expect(await only(id)).toMatchObject({ status: 'failed', lastCode: 'body_too_large' });
    expect(egress()).toBe(gate);
    expect(b.receiver.received).toEqual([]);
  });
});
