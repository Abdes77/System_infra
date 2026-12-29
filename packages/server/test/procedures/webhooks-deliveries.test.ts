// The deliveries of `webhooks.*` (docs/design/part-09.md 4.3, step T09ES04): the test event, which
// is sent at once; the list, which names a record only to a caller who may read it; what
// `redeliver` and `resume` start again; and that no delivery stays held on an endpoint that is not
// paused, a disabled one and a fan-out at the same moment included.
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { HOOK_HOST, OTHER_HOST, signedWith } from '../webhooks/receiver.ts';
import {
  addEndpoint,
  clearQueueOf,
  deliveriesOf,
  endpointOf,
  eventsOf,
  patchRow,
  runDirectly,
} from '../webhooks/support.ts';
import { DEAL } from './support.ts';
import {
  addRows,
  auditOf,
  ownerRows,
  refusals,
  roleWith,
  type WebhookBench,
  webhookBench,
  whileShared,
} from './webhooks-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let b: WebhookBench;
let recordId: string;

beforeAll(async () => {
  b = await webhookBench();
  recordId = await b.deal('lead');
}, 60_000);

afterEach(async () => {
  await b.clear();
});

afterAll(async () => {
  await b?.close();
}, 30_000);

const statusOf = async (id: string) => {
  const { status, lastCode } = await b.delivery(id);
  return [status, lastCode];
};
const heldRows = async () => (await deliveriesOf(b.db)).filter((d) => d.status === 'held');

describe('the test event', () => {
  it('reaches the receiver at once, signed; its answer is recorded, and nothing else changes', async () => {
    const { id, secret } = await b.create({ name: 'Ping' });
    await patchRow(b.db, 'webhook_endpoints', id, 'consecutive_failures = 9');
    expect(await b.ok('test', { id })).toEqual({ ok: true, status: 200, ms: expect.any(Number) });
    const [got] = b.receiver.received;
    expect(signedWith(got, secret)).toBe(true);
    const [row] = await deliveriesOf(b.db).then((all) => all.filter((d) => d.endpointId === id));
    expect(got?.json).toEqual({
      id: row?.eventId,
      type: 'webhook.test',
      createdAt: row?.createdAt.toISOString(),
      data: { endpointId: id, name: 'Ping' },
    });
    expect(got?.headers['webhook-id']).toBe(row?.eventId);
    expect(row).toMatchObject({
      status: 'delivered',
      attempts: 1,
      lastStatus: 200,
      outboxId: null,
    });

    // Also of an endpoint that is stopped; a failure is not tried again and not counted.
    for (const status of ['paused', 'disabled'] as const) {
      await patchRow(b.db, 'webhook_endpoints', id, `status = '${status}'`);
      b.receiver.answerWith(500);
      expect(await b.ok('test', { id })).toMatchObject({
        ok: false,
        status: 500,
        code: 'http_500',
      });
      expect(await endpointOf(b.db, id)).toMatchObject({ status, failures: 9 });
    }
    await b.run();
    expect(b.receiver.received).toHaveLength(3);
    const tests = (await deliveriesOf(b.db)).filter((d) => d.endpointId === id);
    expect(tests.map((d) => [d.status, d.lastCode, d.nextAt])).toEqual([
      ['delivered', null, null],
      ['failed', 'http_500', null],
      ['failed', 'http_500', null],
    ]);
    const [entry] = (await auditOf(b.db, id)).filter((a) => a.action === 'webhook.test');
    expect(entry?.detail).toEqual({
      endpointId: id,
      deliveryId: row?.id,
      status: 'delivered',
      httpStatus: 200,
      code: null,
    });
    expect(await eventsOf(b.db, 'webhook.test', id)).toEqual(Array(3).fill({ endpointId: id }));
  });

  it('answers why no call was made', async () => {
    const id = await addEndpoint(b.db, {
      host: b.ws.host,
      secrets: { current: b.receiver.secret },
    });
    expect(await b.ok('test', { id })).toEqual({ ok: false, code: 'self_host', ms: 0 });
    const boxless = await addEndpoint(b.db);
    expect(await b.ok('test', { id: boxless })).toEqual({
      ok: false,
      code: 'secrets_unavailable',
      ms: 0,
    });
    expect(b.receiver.received).toEqual([]);
  });

  it('at most ten in an hour per endpoint', async () => {
    const id = await b.endpoint();
    const other = await b.endpoint();
    const sent = await Promise.all(Array.from({ length: 11 }, () => b.call('test', { id })));
    expect(sent.filter((r) => r.status === 200)).toHaveLength(10);
    const refused = sent.filter((r) => r.status !== 200);
    expect(refused.map(refusals)).toEqual([['id rate_limited']]);
    expect(b.receiver.received).toHaveLength(10);
    // Those another process recorded count too.
    await addRows(b.db, other, { status: 'failed', topic: 'webhook.test', count: 10 });
    expect(refusals(await b.call('test', { id: other }))).toEqual(['id rate_limited']);
    await patchRow(
      b.db,
      'webhook_deliveries',
      (await deliveriesOf(b.db)).find((d) => d.endpointId === other)?.id as string,
      `created_at = now() - interval '61 minutes'`,
    );
    await b.ok('test', { id: other });
  });
});

describe('deliveries', () => {
  interface Page {
    items: { id: string; status: string; recordId: string | null }[];
    nextCursor: string | null;
  }

  it('newest first in pages, by status, rows of one moment included', async () => {
    const endpointId = await b.endpoint();
    const older = await addRows(b.db, endpointId, { status: 'failed', hours: 2 });
    const same = await addRows(b.db, endpointId, { status: 'held', hours: 1, count: 4 });
    await patchRow(b.db, 'webhook_deliveries', older[0] as string, `last_status = 500`);
    await ownerRows(
      b.db,
      `update tenant.webhook_deliveries set created_at = '2026-01-02T03:04:05.678901Z'
        where tenant_id = $1::uuid and id = any($2::uuid[])`,
      [same],
    );
    await patchRow(b.db, 'webhook_deliveries', older[0] as string, `created_at = '2026-01-01Z'`);
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await b.ok<Page>('deliveries', { endpointId, limit: 2, cursor });
      seen.push(...page.items.map((d) => d.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toEqual([...same.sort(), ...older]);
    const failed = await b.ok<Page>('deliveries', { endpointId, status: 'failed' });
    expect(failed).toEqual({
      items: [
        {
          id: older[0],
          topic: 'record.updated',
          recordId: null,
          status: 'failed',
          attempts: 0,
          lastStatus: 500,
          lastCode: null,
          lastMs: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          finishedAt: null,
          nextAt: null,
        },
      ],
      nextCursor: null,
    });
    const text = (s: string) => Buffer.from(s).toString('base64url');
    for (const bad of [
      'x',
      text(`2026-02-30T00:00:00.000000Z|${endpointId}`),
      text(`0000-01-01T00:00:00.000000Z|${endpointId}`),
      text('2026-01-01T00:00:00.000000Z|x'),
      text(`2026-01-01T00:00:00.000000Z|${endpointId}|`),
    ]) {
      const res = await b.call('deliveries', { endpointId, cursor: bad });
      expect(refusals(res), bad).toEqual(['cursor invalid_cursor']);
    }
  });

  it('names a record only to a caller who may read it now', async () => {
    const won = await b.deal('won');
    const endpointId = await b.endpoint();
    const [lead] = await addRows(b.db, endpointId, { status: 'delivered', recordId });
    const [other] = await addRows(b.db, endpointId, { status: 'delivered', recordId: won });
    const shown = async (as: 'admin' | 'blind' | 'leads') => {
      const res = await b.call<Page>('deliveries', { endpointId }, as);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const of = (id?: string) => res.data.items.find((d) => d.id === id)?.recordId;
      return [of(lead), of(other)];
    };
    expect(await shown('admin')).toEqual([recordId, won]);
    expect(await shown('blind')).toEqual([null, null]);
    expect(await shown('leads')).toEqual([recordId, null]);
  });

  it('redeliver: what is over or held of an active endpoint, from its first attempt', async () => {
    const id = await b.endpoint();
    const may: Record<string, boolean> = {
      failed: true,
      expired: true,
      delivered: true,
      held: true,
      queued: false,
      skipped: false,
    };
    const again: string[] = [];
    for (const [status, allowed] of Object.entries(may)) {
      const [deliveryId = ''] = await addRows(b.db, id, { status, attempts: 7, recordId });
      await patchRow(
        b.db,
        'webhook_deliveries',
        deliveryId,
        `finished_at = now(), delivered_at = '2026-01-01Z'`,
      );
      await patchRow(b.db, 'webhook_endpoints', id, `status = 'paused'`);
      const stopped = await b.call('redeliver', { deliveryId });
      expect(refusals(stopped), status).toEqual(['deliveryId not_redeliverable']);
      await patchRow(b.db, 'webhook_endpoints', id, `status = 'active'`);
      const res = await b.call('redeliver', { deliveryId });
      const row = await b.delivery(deliveryId);
      if (!allowed) {
        expect(refusals(res), status).toEqual(['deliveryId not_redeliverable']);
        expect(row).toMatchObject({ status, attempts: 7 });
        continue;
      }
      expect(res.data, status).toEqual({ ok: true });
      expect(row).toMatchObject({ status: 'queued', attempts: 0, finishedAt: null });
      expect(row.deliveredAt).toEqual(new Date('2026-01-01Z'));
      expect([row.nextAt, row.outboxId]).not.toContain(null);
      again.push(deliveryId);
      // Once: it waits now.
      const twice = await b.call('redeliver', { deliveryId });
      expect(refusals(twice)).toEqual(['deliveryId not_redeliverable']);
    }
    await b.run();
    for (const deliveryId of again) expect(await statusOf(deliveryId)).toEqual(['delivered', null]);
    expect(b.receiver.received).toHaveLength(again.length);
    expect(await auditOf(b.db, id)).toEqual(
      again.map((deliveryId) => ({
        action: 'webhook.redeliver',
        detail: { endpointId: id, deliveryId },
      })),
    );
    const [test = ''] = await addRows(b.db, id, { status: 'failed', topic: 'webhook.test' });
    const [orphan = ''] = await addRows(b.db, newId(), { status: 'failed', recordId });
    for (const deliveryId of [test, orphan]) {
      const res = await b.call('redeliver', { deliveryId });
      expect(refusals(res)).toEqual(['deliveryId not_redeliverable']);
    }
  });
});

describe('resume', () => {
  const pausedEndpoint = () =>
    b.endpoint({ status: 'paused', failures: 10, roleId: roleWith('none') });
  const setStatus = (id: string, status: string, expectedVersion: number) =>
    b.ok('update', { id, expectedVersion, status });

  it('sends what was held for a day at most, from the first attempt; what is older expires', async () => {
    const id = await pausedEndpoint();
    await patchRow(b.db, 'webhook_endpoints', id, `paused_reason = 'failing'`);
    const [six = ''] = await addRows(b.db, id, { status: 'held', attempts: 6, recordId });
    const [seven = ''] = await addRows(b.db, id, {
      status: 'held',
      attempts: 7,
      hours: 23.9,
      recordId,
    });
    const [old = ''] = await addRows(b.db, id, { status: 'held', hours: 24.1, recordId });
    expect(await b.ok('resume', { id })).toEqual({ queued: 2, expired: 1 });
    expect(await endpointOf(b.db, id)).toEqual({
      status: 'active',
      pausedReason: null,
      failures: 0,
    });
    expect(await b.delivery(old)).toMatchObject({
      status: 'expired',
      lastCode: 'held_too_long',
      finishedAt: expect.any(Date),
    });
    for (const waiting of [six, seven]) {
      expect(await b.delivery(waiting)).toMatchObject({
        status: 'queued',
        attempts: 0,
        nextAt: expect.any(Date),
        outboxId: null,
      });
    }
    b.receiver.answerWith(500, 500);
    await b.run();
    expect(b.receiver.received).toHaveLength(2);
    for (const waiting of [six, seven]) {
      const row = await b.delivery(waiting);
      expect(row).toMatchObject({ status: 'queued', attempts: 1, lastCode: 'http_500' });
      const wait = ((row.nextAt?.getTime() ?? 0) - Date.now()) / 1000;
      expect(wait).toBeGreaterThan(40);
      expect(wait).toBeLessThanOrEqual(60);
    }
    expect(await auditOf(b.db, id)).toEqual([
      { action: 'webhook.resume', detail: { endpointId: id, queued: 2, expired: 1 } },
    ]);
    expect(await eventsOf(b.db, 'webhook.resume', id)).toEqual([{ endpointId: id }]);
    // Active now, and never for a disabled one.
    expect(refusals(await b.call('resume', { id }))).toEqual(['id not_paused']);
    await setStatus(id, 'disabled', 1);
    expect(refusals(await b.call('resume', { id }))).toEqual(['id not_paused']);
  });

  it('takes more than one slice of 200', async () => {
    const id = await pausedEndpoint();
    await addRows(b.db, id, { status: 'held', count: 230 });
    expect(await b.ok('resume', { id })).toEqual({ queued: 230, expired: 0 });
    expect(await heldRows()).toEqual([]);
    const jobId = newId();
    expect(await runDirectly(b.db, jobId, { resume: id })).toEqual({ again: { afterSeconds: 0 } });
    expect(await runDirectly(b.db, jobId, { resume: id })).toBeUndefined();
    const rows = (await deliveriesOf(b.db)).filter((d) => d.endpointId === id);
    expect(rows.filter((d) => d.status === 'queued' && d.outboxId !== null)).toHaveLength(230);
    // Their jobs are not run here.
    await clearQueueOf([b.ws.tenantId]);
  });

  it('refuses while the role is gone, and update never starts a paused endpoint', async () => {
    const id = await pausedEndpoint();
    const start = { id, expectedVersion: 1, status: 'active' };
    expect(refusals(await b.call('update', start))).toEqual(['status paused']);
    await patchRow(b.db, 'webhook_endpoints', id, `role_id = '${newId()}'`);
    await addRows(b.db, id, { status: 'held' });
    expect(refusals(await b.call('resume', { id }))).toEqual(['roleId role_not_found']);
    const moved = { id, expectedVersion: 1, url: `https://${OTHER_HOST}/in` };
    expect(refusals(await b.call('update', moved))).toEqual(['roleId role_not_found']);
    expect(await endpointOf(b.db, id)).toMatchObject({ status: 'paused', failures: 10 });
    expect(await heldRows()).toHaveLength(1);
    await setStatus(id, 'disabled', 1);
  });

  it('acts only as the role that was checked: another one under the lock is not found', async () => {
    const url = `https://${OTHER_HOST}/mine`;
    for (const [name, input] of [
      ['resume', {}],
      ['update', { expectedVersion: 1, url }],
    ] as const) {
      const id = await pausedEndpoint();
      await addRows(b.db, id, { status: 'held', recordId });
      const res = await whileShared(
        b.db,
        id,
        () => b.call(name, { id, ...input }, 'clerk'),
        async (query) => {
          // The clerk holds the role that was checked; the id now belongs to one with a wider role.
          await query(
            `update tenant.webhook_endpoints set role_id = $3::uuid
              where tenant_id = $1::uuid and id = $2::uuid`,
            [b.ws.tenantId, id, roleWith('field')],
          );
        },
      );
      expect([name, res.status]).toEqual([name, 404]);
      const [row] = await ownerRows(
        b.db,
        'select status, url from tenant.webhook_endpoints where tenant_id = $1::uuid and id = $2::uuid',
        [id],
      );
      expect(row?.status).toBe('paused');
      expect(row?.url).not.toBe(url);
      expect(await auditOf(b.db, id)).toEqual([]);
    }
    expect(await heldRows()).toHaveLength(2);
  });

  it('leaves nothing held that a fan-out writes at the same moment', async () => {
    const id = await pausedEndpoint();
    const deliveryId = newId();
    const resumed = await whileShared(
      b.db,
      id,
      () => b.ok('resume', { id }),
      async (query) => {
        // As the fan-out leaves it for an endpoint it found paused.
        await query(
          `insert into tenant.webhook_deliveries
             (tenant_id, id, endpoint_id, event_id, topic, type_id, record_id, status)
           values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'record.updated', $5::uuid, $6::uuid,
             'held')`,
          [b.ws.tenantId, deliveryId, id, newId(), DEAL, recordId],
        );
      },
    );
    expect(resumed).toEqual({ queued: 1, expired: 0 });
    // The real one, whichever comes first.
    const [other = ''] = [await pausedEndpoint()];
    await patchRow(b.db, 'webhook_endpoints', other, `events = '{record.updated}'`);
    await b.updateDeal(recordId);
    await Promise.all([b.run(), b.ok('resume', { id: other })]);
    await b.run();
    expect(await heldRows()).toEqual([]);
    expect(await statusOf(deliveryId)).toEqual(['delivered', null]);
    const rows = (await deliveriesOf(b.db)).filter((d) => d.endpointId === other);
    expect(rows.map((d) => d.status)).toEqual(['delivered']);
  });
});

describe('disabling and moving an endpoint', () => {
  it('disabling ends what is held, and what a resume queued without its job', async () => {
    const id = await b.endpoint({ status: 'paused', failures: 10 });
    const [held = ''] = await addRows(b.db, id, { status: 'held', recordId });
    await b.ok('update', { id, expectedVersion: 1, status: 'disabled' });
    expect(await b.delivery(held)).toMatchObject({ lastCode: 'endpoint_off', nextAt: null });
    expect((await b.delivery(held)).finishedAt).not.toBeNull();
    expect(await endpointOf(b.db, id)).toMatchObject({ status: 'disabled', pausedReason: null });
    await b.ok('update', { id, expectedVersion: 2, status: 'active' });
    expect(await endpointOf(b.db, id)).toEqual({
      status: 'active',
      pausedReason: null,
      failures: 0,
    });

    await patchRow(b.db, 'webhook_endpoints', id, `status = 'paused'`);
    const [queued = ''] = await addRows(b.db, id, { status: 'held', recordId });
    await b.ok('resume', { id });
    await b.ok('update', { id, expectedVersion: 3, status: 'disabled' });
    await b.ok('update', { id, expectedVersion: 4, status: 'active' });
    await b.run();
    for (const row of [held, queued])
      expect(await statusOf(row)).toEqual(['expired', 'endpoint_off']);
    expect(await heldRows()).toEqual([]);
    expect(b.receiver.received).toEqual([]);
    const details = (await auditOf(b.db, id)).map((a) => a.detail as Record<string, unknown>);
    expect(details[0]).toEqual({
      endpointId: id,
      changed: ['status'],
      status: 'disabled',
      expired: 1,
    });
  });

  it('a new address counts from after the claim it waited for; the same address keeps its time', async () => {
    const id = await b.endpoint({ roleId: roleWith('none') });
    const since = async () => {
      const [row] = await ownerRows(
        b.db,
        `select url_since::text as at from tenant.webhook_endpoints
          where tenant_id = $1::uuid and id = $2::uuid`,
        [id],
      );
      return row?.at as string;
    };
    const first = await since();
    await b.ok('update', { id, expectedVersion: 1, url: `https://${HOOK_HOST}/in`, name: 'Same' });
    expect(await since()).toBe(first);
    let claimed = '';
    const url = `https://${OTHER_HOST}/in`;
    await whileShared(
      b.db,
      id,
      () => b.ok('update', { id, expectedVersion: 2, url }),
      async (query) => {
        // The update has begun and waits; a claim takes its time now.
        const [row] = await query('select clock_timestamp()::text as at');
        claimed = row?.at as string;
      },
    );
    const [later] = await ownerRows(
      b.db,
      'select $1::uuid is not null and $2::timestamptz > $3::timestamptz as yes',
      [await since(), claimed],
    );
    expect(later?.yes).toBe(true);
  });
});
