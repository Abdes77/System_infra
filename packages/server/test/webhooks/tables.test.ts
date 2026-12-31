// The two tables "Every state and event" of the outgoing webhooks (autobuild/steps/T09E-contract.md
// section 7), for the rows and columns no other file of this folder covers: what each event does to
// an endpoint that is active, paused, disabled or gone, and that a job changes a delivery only while
// it is queued with that job. What must stay is compared as the whole row.
import { registerPreCommitCheck } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { enqueueJob, jobByName } from '@erp/jobs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { webhooksCleanupRun } from '../../src/jobs/webhooks-cleanup.ts';
import { deliverJobHooks } from '../../src/jobs/webhooks-deliver.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { WEBHOOKS_DELIVER_JOB } from '../../src/webhooks/deliver.ts';
import {
  defineWebhookEvent,
  removeWebhookEventForTests,
  WEBHOOKS_FANOUT_JOB,
} from '../../src/webhooks/events.ts';
import { inChange } from '../inbox/support.ts';
import { DEAL } from '../procedures/support.ts';
import {
  addRows,
  newEndpoint,
  ownerRows,
  refusals,
  roleWith,
  type WebhookBench,
  webhookBench,
} from '../procedures/webhooks-support.ts';
import { HOOK_HOST, OTHER_HOST, signedWith } from './receiver.ts';
import {
  asTableOwner,
  BLIND_ROLE,
  clearQueueOf,
  type EndpointInput,
  endpointOf,
  eventsOf,
  jobContext,
  makeDue,
  patchRow,
  queueDelivery,
  runDirectly,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** An event whose body is above the 262,144 bytes the gate sends. */
const BIG = 'webhooktest.table.big';
const STATUSES = ['active', 'paused', 'disabled'] as const;
type Status = (typeof STATUSES)[number];
/** What a delivery can be besides `queued` with the job that runs. */
const OTHERS = {
  gone: null,
  'queued without a job': `status = 'queued', outbox_id = null`,
  'queued with another job': `outbox_id = gen_random_uuid()`,
  held: `status = 'held', next_at = null, outbox_id = null`,
  delivered: `status = 'delivered', next_at = null, outbox_id = null, delivered_at = now()`,
  failed: `status = 'failed', next_at = null, outbox_id = null, finished_at = now()`,
  skipped: `status = 'skipped', next_at = null, outbox_id = null, finished_at = now()`,
  expired: `status = 'expired', next_at = null, outbox_id = null, finished_at = now()`,
} as const;
const others = Object.entries(OTHERS);

const states = runtimeReader();
let b: WebhookBench;
let recordId: string;

beforeAll(async () => {
  b = await webhookBench();
  recordId = await b.deal('lead');
  defineWebhookEvent({
    topic: BIG,
    feature: 'core',
    labelKey: 'event.record.created',
    subject: () => null,
    payload: async () => ({ text: 'x'.repeat(262_144) }),
  });
}, 60_000);

afterEach(async () => {
  deliverJobHooks.runtime = null;
  await b.clear();
  // Jobs that only `runDirectly` ran would be found by the next case.
  await clearQueueOf([b.ws.tenantId]);
});

afterAll(async () => {
  removeWebhookEventForTests(BIG);
  await b?.close();
}, 30_000);

/** An endpoint in a status, with three failures counted, as the platform leaves one. */
const endpointAs = async (status: Status, input: EndpointInput = {}): Promise<string> => {
  const id = await b.endpoint({ status, failures: 3, roleId: roleWith('none'), ...input });
  if (status === 'paused') {
    await patchRow(b.db, 'webhook_endpoints', id, `paused_reason = 'failing'`);
  }
  return id;
};
const rowOf = async (table: 'webhook_endpoints' | 'webhook_deliveries', id: string) => {
  const [row] = await ownerRows(
    b.db,
    `select to_jsonb(t) as row from tenant.${table} t where tenant_id = $1::uuid and id = $2::uuid`,
    [id],
  );
  return (row?.row ?? null) as Record<string, unknown> | null;
};
const endpointRow = (id: string) => rowOf('webhook_endpoints', id);
const deliveryRow = (id: string) => rowOf('webhook_deliveries', id);
const removeRow = (table: 'webhook_endpoints' | 'webhook_deliveries', id: string) =>
  ownerRows(b.db, `delete from tenant.${table} where tenant_id = $1::uuid and id = $2::uuid`, [id]);
/** Makes a delivery what `set` says; null: gone. */
const become = (id: string, set: string | null): Promise<unknown> =>
  set === null
    ? removeRow('webhook_deliveries', id)
    : patchRow(b.db, 'webhook_deliveries', id, set);
/** Runs `fn` as the table owner, in one transaction of the tenant. */
const asOwner = <T>(fn: (query: Query) => Promise<T>): Promise<T> =>
  asTableOwner(b.db, (c) => fn((sql, params = []) => c.query(sql, [b.db.tenantId, ...params])));
type Query = (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;
type Rows = Record<string, Record<string, unknown>>;
const rowsIn = async (query: Query, ids: readonly string[]): Promise<Rows> => {
  const rows = await query(
    `select id::text as id, to_jsonb(d) as row from tenant.webhook_deliveries d
      where tenant_id = $1::uuid and id = any($2::uuid[])`,
    [ids],
  );
  return Object.fromEntries(rows.map((r) => [r.id, r.row])) as Rows;
};
/** The rows as they are now; one that is gone is missing. */
const deliveryRows = (ids: readonly string[]) => asOwner((query) => rowsIn(query, ids));
const queue = (endpointId: string, attempts = 0) =>
  queueDelivery(b.db, { endpointId, typeId: DEAL, recordId, attempts });
/** The run of a delivery's own job, beside the harness. */
const runJob = (d: { id: string; jobId: string }) =>
  runDirectly(b.db, d.jobId, { deliveryId: d.id });
type Queued = Awaited<ReturnType<typeof queue>>;
/** A delivery of the endpoint for each of `OTHERS`, still queued with its job. */
const queueOthers = (
  endpointId: string,
  attempts = 0,
): Promise<[string, string | null, Queued][]> =>
  Promise.all(others.map(async ([o, change]) => [o, change, await queue(endpointId, attempts)]));
/** Gives each of them `first`, then the state it is named for; answers the rows. */
const becomeOthers = (all: [string, string | null, Queued][], first?: string): Promise<Rows> =>
  asOwner(async (query) => {
    for (const [, change, { id }] of all) {
      const row = 'where tenant_id = $1::uuid and id = $2::uuid';
      for (const set of [first, change]) {
        if (set) await query(`update tenant.webhook_deliveries set ${set} ${row}`, [id]);
      }
      if (change === null) await query(`delete from tenant.webhook_deliveries ${row}`, [id]);
    }
    return rowsIn(
      query,
      all.map(([, , d]) => d.id),
    );
  });
/** Runs `check` for an endpoint of each status, side by side. */
const inEach = (check: (status: Status) => Promise<void>) => Promise.all(STATUSES.map(check));
/** Runs `run` with `act` inside its first transaction of `action`, before any row is locked. */
async function within<T>(action: string, act: () => Promise<unknown>, run: () => Promise<T>) {
  let times = 0;
  const stop = registerPreCommitCheck(async (change) => {
    if (change.action !== action || times > 0) return;
    times += 1;
    await act();
  });
  try {
    return await run();
  } finally {
    stop();
    expect(times).toBe(1);
  }
}

describe('an endpoint, by what a person does', () => {
  it('create: the id is taken whatever the status of who has it', async () => {
    await inEach(async (status) => {
      const id = await endpointAs(status);
      const before = await endpointRow(id);
      expect(refusals(await b.call('create', newEndpoint({ id }))), status).toEqual([
        'id id_taken',
      ]);
      expect(await endpointRow(id), status).toEqual(before);
    });
  });

  it('update of the name, the events, the types and the address: in every status, which stays', async () => {
    await inEach(async (status) => {
      const id = await endpointAs(status);
      const first = await endpointRow(id);
      const words = { name: 'Other', events: ['record.deleted'], typeIds: [DEAL] };
      await b.ok('update', { id, expectedVersion: 1, ...words });
      const { typeIds, ...plain } = words;
      const second = await endpointRow(id);
      const stamped = { updated_at: second?.updated_at, updated_by: b.ws.members.admin.userId };
      expect(second, status).toEqual({
        ...first,
        ...plain,
        type_ids: typeIds,
        version: 2,
        ...stamped,
      });
      const url = `https://${OTHER_HOST}/moved`;
      await b.ok('update', { id, expectedVersion: 2, url });
      const third = await endpointRow(id);
      expect(third, status).toMatchObject({
        url,
        host: OTHER_HOST,
        status,
        paused_reason: first?.paused_reason,
        consecutive_failures: 3,
      });
      expect(Date.parse(third?.url_since as string)).toBeGreaterThan(
        Date.parse(first?.url_since as string),
      );
    });
  });

  it('update of the status to what it is: active keeps its failures, disabled stays', async () => {
    for (const status of ['active', 'disabled'] as const) {
      const id = await endpointAs(status);
      await b.ok('update', { id, expectedVersion: 1, status });
      expect(await endpointOf(b.db, id)).toEqual({ status, pausedReason: null, failures: 3 });
    }
  });

  it('rotateSecret, a test event and remove: in every status', async () => {
    const ids = {} as Record<Status, string>;
    const before = {} as Record<Status, Awaited<ReturnType<typeof endpointRow>>>;
    await inEach(async (status) => {
      ids[status] = await endpointAs(status);
      before[status] = await endpointRow(ids[status]);
    });
    // Whatever the receiver answers, a test event says nothing about the endpoint.
    for (const answer of [200, 500]) {
      b.receiver.answerWith(answer, answer, answer);
      await inEach(async (status) => {
        const got = await b.ok('test', { id: ids[status] });
        expect(got, status).toMatchObject({ ok: answer === 200 });
        expect(await endpointRow(ids[status]), status).toEqual(before[status]);
      });
    }
    b.receiver.reset();
    await inEach(async (status) => {
      const id = ids[status];
      const { secret } = await b.ok<{ secret: string }>('rotateSecret', { id });
      const after = await endpointRow(id);
      expect(after, status).toMatchObject({ status, version: 1, consecutive_failures: 3 });
      expect(after?.previous_until, status).not.toBeNull();
      await b.ok('test', { id });
      const call = b.receiver.received.find(
        (r) => (r.json as { data: { endpointId: string } }).data.endpointId === id,
      );
      expect([secret, b.receiver.secret].map((s) => signedWith(call, s))).toEqual([true, true]);
      await b.ok('remove', { id });
      expect(await endpointRow(id), status).toBeNull();
    });
  });
});

describe('an endpoint that is no longer active when the answer is saved', () => {
  const ends = [
    ['a 2xx', 0, 200, 'delivered'],
    ['a last failure', 6, 500, 'failed'],
    ['a failure that is tried again', 2, 500, 'queued'],
  ] as const;
  it.each(ends)('%s changes nothing of it', async (_what, attempts, answer, status) => {
    const waiting: [string, string][] = [];
    for (const change of ['paused', 'disabled', 'gone'] as const) {
      const id = await endpointAs('active', { failures: 9 });
      const d = await queue(id, attempts);
      let during: Awaited<ReturnType<typeof endpointRow>> = null;
      b.receiver.answerWith(answer);
      b.receiver.intercept = async (req, policy, send) => {
        if (change === 'gone') await removeRow('webhook_endpoints', id);
        else await patchRow(b.db, 'webhook_endpoints', id, `status = '${change}'`);
        during = await endpointRow(id);
        return send(req, policy);
      };
      await runJob(d);
      expect(await endpointRow(id), change).toEqual(during);
      expect(await eventsOf(b.db, 'webhook.pause', id), change).toEqual([]);
      expect(await b.delivery(d.id), change).toMatchObject({ status, attempts: attempts + 1 });
      if (status === 'queued') waiting.push([d.id, change === 'paused' ? 'held' : 'expired']);
    }
    b.receiver.reset();
    // The next run of one that is tried again follows the endpoint, without a call.
    for (const [id] of waiting) await makeDue(b.db, id);
    if (waiting.length > 0) await b.run();
    for (const [id, end] of waiting) {
      expect(await b.delivery(id)).toMatchObject({ status: end, attempts: 3 });
    }
    expect(b.receiver.received).toEqual([]);
  });

  it('a role found gone pauses neither a paused one again nor one that was removed', async () => {
    const cases = [
      [(id: string) => patchRow(b.db, 'webhook_endpoints', id, `status = 'paused'`), 'held'],
      [(id: string) => removeRow('webhook_endpoints', id), 'expired'],
    ] as const;
    for (const [change, status] of cases) {
      const id = await endpointAs('active', { roleId: newId() });
      const d = await queue(id);
      await within(
        'webhook.deliver',
        () => change(id),
        () => runJob(d),
      );
      expect(await b.delivery(d.id)).toMatchObject({ status, attempts: 0 });
      expect(await eventsOf(b.db, 'webhook.pause', id)).toEqual([]);
    }
  });
});

describe('a delivery that is not queued with the job that runs', () => {
  const now = `next_at = clock_timestamp()`;
  /** What the job would do with a delivery of its own, by row of the table. */
  const situations: [string, EndpointInput | null, string, string?][] = [
    ['its time has not come', {}, `next_at = now() + interval '1 hour'`],
    ['the endpoint is gone', null, now],
    ['the endpoint is disabled', { status: 'disabled' }, now],
    ['the endpoint is paused', { status: 'paused' }, now],
    ['the workspace is off', {}, now, 'off'],
    ['no attempt is left', {}, `attempts = 7`],
    ['the role is gone', { roleId: newId() }, now],
    ['the role may not see it', { roleId: BLIND_ROLE }, now],
    ['the month is used up', {}, now, 'quota'],
    ['the event is gone', {}, `topic = 'webhook.test'`],
    ['it could be sent', {}, now],
  ];
  it.each(situations)('stays as it is: %s', async (what, input, set, workspace) => {
    if (workspace) {
      deliverJobHooks.runtime = {
        async get(tenantId) {
          const state = await states.get(tenantId);
          const limits = { ...state?.limits, 'webhooks.deliveries_month': 0, 'limits.enforce': 1 };
          return state && (workspace === 'off' ? { ...state, features: [] } : { ...state, limits });
        },
      };
    }
    const endpointId = input ? await b.endpoint(input) : newId();
    const endpoint = await endpointRow(endpointId);
    const all = await queueOthers(endpointId);
    const before = await becomeOthers(all, set);
    expect(Object.keys(before)).toHaveLength(all.length - 1);
    expect(await Promise.all(all.map(([, , d]) => runJob(d))), what).toEqual(
      all.map(() => undefined),
    );
    expect(await deliveryRows(all.map(([, , d]) => d.id))).toEqual(before);
    expect(await endpointRow(endpointId)).toEqual(endpoint);
    expect(b.receiver.received).toEqual([]);
  });

  it('is not claimed when it became so after it was read', async () => {
    const all = await queueOthers(await b.endpoint());
    const before: Rows = {};
    for (const one of all) {
      const [other, , d] = one;
      const change = async () => Object.assign(before, await becomeOthers([one]));
      expect(await within('webhook.claim', change, () => runJob(d)), other).toBeUndefined();
    }
    expect(Object.keys(before)).toHaveLength(all.length - 1);
    expect(await deliveryRows(all.map(([, , d]) => d.id))).toEqual(before);
    expect(b.receiver.received).toEqual([]);
  });

  it('is not claimed for an endpoint that stopped after it was read: the job looks again', async () => {
    for (const change of ['paused', 'disabled', 'gone'] as const) {
      const endpointId = await b.endpoint();
      const d = await queue(endpointId);
      const before = await deliveryRow(d.id);
      const ran = await within(
        'webhook.claim',
        () =>
          change === 'gone'
            ? removeRow('webhook_endpoints', endpointId)
            : patchRow(b.db, 'webhook_endpoints', endpointId, `status = '${change}'`),
        () => runJob(d),
      );
      expect(ran, change).toEqual({ again: { afterSeconds: 1 } });
      expect(await deliveryRow(d.id), change).toEqual(before);
    }
    expect(b.receiver.received).toEqual([]);
  });

  const answers: [string, number, number, string?][] = [
    ['a 2xx', 200, 0],
    ['a failure', 500, 0],
    ['a last failure', 500, 6],
    ['a body that is too large', 0, 0, BIG],
  ];
  it.each(answers)('is not changed by an answer: %s', async (_what, answer, attempts, topic) => {
    const endpointId = await b.endpoint({ failures: 9 });
    const endpoint = await endpointRow(endpointId);
    const all = await queueOthers(endpointId, attempts);
    if (topic) {
      const event = () => inChange(b.db, (tx) => enqueueJob(tx, 'webhooktest.nobody', {}));
      for (const one of all) {
        one[2].eventId = await event();
        const set = `topic = '${topic}', event_id = '${one[2].eventId}'`;
        await patchRow(b.db, 'webhook_deliveries', one[2].id, set);
      }
    }
    b.receiver.answerWith(...all.map(() => answer));
    const before: Rows = {};
    let calls = 0;
    b.receiver.intercept = async (req, policy, send) => {
      calls += 1;
      const mine = all.find(([, , d]) => d.eventId === req.headers?.['webhook-id']);
      if (mine) Object.assign(before, await becomeOthers([mine]));
      return send(req, policy);
    };
    // Two at a time: a workspace may use four database places at once.
    for (let i = 0; i < all.length; i += 2) {
      await Promise.all(all.slice(i, i + 2).map(([, , d]) => runJob(d)));
    }
    expect(calls).toBe(all.length);
    expect(Object.keys(before)).toHaveLength(all.length - 1);
    expect(await deliveryRows(all.map(([, , d]) => d.id))).toEqual(before);
    expect(await endpointRow(endpointId)).toEqual(endpoint);
  });

  it('is left by a second fan-out of its event, of an active and of a paused endpoint', async () => {
    for (const status of ['active', 'paused'] as const) {
      const endpointId = await b.endpoint({ status });
      const all = await queueOthers(endpointId);
      const before = await becomeOthers(all);
      const rowsNow = async () => {
        const rows = await ownerRows(
          b.db,
          `select id::text as id, to_jsonb(d) as row from tenant.webhook_deliveries d
            where tenant_id = $1::uuid and endpoint_id = $2::uuid`,
          [endpointId],
        );
        return Object.fromEntries(rows.map((r) => [r.id, r.row]));
      };
      // The event of a row once more, as after a crash of the fan-out behind its commit.
      const again = async (eventId: string) => {
        const payload = { typeId: DEAL, id: recordId, version: 1 };
        const event = { id: eventId, topic: 'record.created', payload, createdAt: new Date() };
        const ctx = jobContext(b.db, WEBHOOKS_FANOUT_JOB, event);
        await jobByName(WEBHOOKS_FANOUT_JOB)?.handler(ctx);
      };
      for (const [, change, d] of all) if (change !== null) await again(d.eventId);
      expect(await rowsNow(), status).toEqual(before);
      // Control: the event whose row is gone makes one.
      for (const [, change, d] of all) if (change === null) await again(d.eventId);
      expect(Object.keys(await rowsNow()), status).toHaveLength(all.length);
      await b.clear();
    }
  });
});

describe('the deliveries of an endpoint, by what a person does', () => {
  /** One delivery of each kind: with its job, waiting for a `{ resume }` slice, held, and over. */
  async function oneOfEach(endpointId: string) {
    const own = await queue(endpointId, 2);
    const [waiting = ''] = await addRows(b.db, endpointId, { status: 'queued', recordId });
    await patchRow(b.db, 'webhook_deliveries', waiting, 'next_at = now()');
    const [held = ''] = await addRows(b.db, endpointId, { status: 'held', recordId });
    const over: string[] = [];
    for (const status of ['delivered', 'failed', 'skipped', 'expired']) {
      over.push(...(await addRows(b.db, endpointId, { status, recordId })));
    }
    const all = [own.id, waiting, held, ...over];
    const rows = await deliveryRows(all);
    const unchanged = async (ids: readonly string[]) =>
      expect(await deliveryRows(ids)).toEqual(Object.fromEntries(ids.map((id) => [id, rows[id]])));
    return { own, waiting, held, over, all, unchanged };
  }

  it('resume moves the held one only', async () => {
    const id = await endpointAs('paused');
    const d = await oneOfEach(id);
    expect(await b.ok('resume', { id })).toEqual({ queued: 1, expired: 0 });
    await d.unchanged([d.own.id, d.waiting, ...d.over]);
    expect(await b.delivery(d.held)).toMatchObject({ status: 'queued', outboxId: null });
  });

  it('disabling ends what has no job; the job of the other one ends it', async () => {
    const id = await endpointAs('active');
    const d = await oneOfEach(id);
    await b.ok('update', { id, expectedVersion: 1, status: 'disabled' });
    await d.unchanged([d.own.id, ...d.over]);
    for (const ended of [d.waiting, d.held]) {
      expect(await b.delivery(ended)).toMatchObject({
        status: 'expired',
        lastCode: 'endpoint_off',
      });
    }
    const refused = await b.call('redeliver', { deliveryId: d.over[0] });
    expect(refusals(refused)).toEqual(['deliveryId not_redeliverable']);
    await b.run();
    expect(await b.delivery(d.own.id)).toMatchObject({
      status: 'expired',
      lastCode: 'endpoint_off',
      attempts: 2,
    });
    expect(b.receiver.received).toEqual([]);
  });

  it('disabled and enabled again before its job ran: it is delivered', async () => {
    const id = await endpointAs('active');
    const d = await queue(id);
    await b.ok('update', { id, expectedVersion: 1, status: 'disabled' });
    await b.ok('update', { id, expectedVersion: 2, status: 'active' });
    expect(await b.delivery(d.id)).toMatchObject({ status: 'queued', outboxId: d.jobId });
    await b.run();
    expect(await b.delivery(d.id)).toMatchObject({ status: 'delivered', attempts: 1 });
  });

  it('remove leaves them; the job of the one ends it, the cleanup deletes all', async () => {
    const id = await endpointAs('active');
    const d = await oneOfEach(id);
    await b.ok('remove', { id });
    await d.unchanged(d.all);
    await b.run();
    await d.unchanged([d.waiting, d.held, ...d.over]);
    expect(await b.delivery(d.own.id)).toMatchObject({
      status: 'expired',
      lastCode: 'endpoint_off',
    });
    expect(b.receiver.received).toEqual([]);
    await webhooksCleanupRun(jobContext(b.db, 'webhooks.cleanup'));
    expect(await deliveryRows(d.all)).toEqual({});
  });

  it('a new secret and a new address between two attempts: the next claim reads both', async () => {
    const id = await endpointAs('active');
    const d = await queue(id);
    b.receiver.answerWith(500);
    await b.run();
    const waiting = await deliveryRow(d.id);
    const { secret } = await b.ok<{ secret: string }>('rotateSecret', { id });
    await b.ok('update', { id, expectedVersion: 1, url: `https://${OTHER_HOST}/in` });
    expect(await deliveryRow(d.id)).toEqual(waiting);
    await makeDue(b.db, d.id);
    await b.run();
    const [first, second] = b.receiver.received;
    expect([first?.headers.host, second?.headers.host]).toEqual([HOOK_HOST, OTHER_HOST]);
    expect(second?.headers['webhook-id']).toBe(first?.headers['webhook-id']);
    const signers = [b.receiver.secret, secret];
    expect(signers.map((s) => signedWith(first, s))).toEqual([true, false]);
    expect(signers.map((s) => signedWith(second, s))).toEqual([true, true]);
    // What was delivered keeps its time, which another new address leaves behind.
    const { delivered_at: deliveredAt } = (await deliveryRow(d.id)) ?? {};
    await b.ok('update', { id, expectedVersion: 2, url: `https://${HOOK_HOST}/in` });
    expect((await deliveryRow(d.id))?.delivered_at).toBe(deliveredAt);
    expect(Date.parse((await endpointRow(id))?.url_since as string)).toBeGreaterThan(
      Date.parse(deliveredAt as string),
    );
  });

  it('redeliver: refused beside a waiting retry; of two at once one wins, and one job calls', async () => {
    const id = await endpointAs('active');
    const d = await queue(id);
    b.receiver.answerWith(500);
    await b.run();
    const waiting = await deliveryRow(d.id);
    expect(refusals(await b.call('redeliver', { deliveryId: d.id }))).toEqual([
      'deliveryId not_redeliverable',
    ]);
    expect(await deliveryRow(d.id)).toEqual(waiting);
    // The cleanup ended it although its retry still comes, as after a wrong clock.
    await become(d.id, OTHERS.expired);
    const both = await Promise.all([1, 2].map(() => b.call('redeliver', { deliveryId: d.id })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 422]);
    const { outboxId } = await b.delivery(d.id);
    expect(outboxId).not.toBe(waiting?.outbox_id);
    b.receiver.reset();
    // The old retry comes first: the row names another job, so it makes no call.
    await runJob({ id: d.id, jobId: waiting?.outbox_id as string });
    expect(b.receiver.received).toEqual([]);
    const ran = await b.run();
    expect(ran.filter((r) => r.job === WEBHOOKS_DELIVER_JOB && r.ref === outboxId)).toHaveLength(1);
    expect(b.receiver.received).toHaveLength(1);
    expect(await b.delivery(d.id)).toMatchObject({ status: 'delivered', attempts: 1 });
  });
});
