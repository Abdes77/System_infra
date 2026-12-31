// Calls to outside systems beside a move (TS6DS14a, point 4; design part 30, 2.4): the window comes while
// the outside system answers, so what was done there cannot be noted here. A call that cannot be taken
// back is not begun in the window; one that was made keeps its answer; what nothing names is undone; a
// call with a key of its own is made again with that key. Stripe's are in ../advertising/funds/window.test.ts,
// the tokens of a sign-in in oauth-moving.test.ts.
import { commitChange } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { afterAnswerDone } from '../../src/auth/after-answer.ts';
import { hostingRefusal } from '../../src/middleware/hosting.ts';
import { connectCalendly, disconnectCalendly, readCalendly } from '../../src/schedule/calendly.ts';
import { SCHEDULE_CALENDLY_SYNC_JOB, syncCalendly } from '../../src/schedule/calendly-sync.ts';
import {
  addCalendlyConnection,
  CALENDLY_FEATURES,
  type CalendlyFake,
  type CalendlyFakeOp,
  calendlyTenant,
  connectTenant,
  routesOf,
  startCalendlyFake,
} from '../schedule/calendly-support.ts';
import { actor, asMigrator, type ScheduleTenant } from '../schedule/support.ts';
import {
  type DeliverBench,
  deliverBench,
  makeDue,
  newDelivery,
  runDirectly,
} from '../webhooks/support.ts';
import { setHosting } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const closed = new Set<string>();
const close = async (tenantId: string) => {
  closed.add(tenantId);
  await setHosting(tenantId, 'read_only');
};
/** The window is over, and what waited for its end is written. */
const open = async (tenantId: string) => {
  await setHosting(tenantId, null);
  closed.delete(tenantId);
  await afterAnswerDone();
};
afterEach(async () => {
  for (const tenantId of closed) await setHosting(tenantId, null);
  closed.clear();
  await afterAnswerDone();
});

const isRefused = async (work: Promise<unknown>) => {
  const error = await work.then(
    () => null,
    (e: unknown) => e,
  );
  expect(hostingRefusal(error), String(error)).not.toBeNull();
};

describe('the subscription at Calendly', () => {
  let fake: CalendlyFake;
  beforeAll(async () => {
    fake = await startCalendlyFake();
  }, 60_000);
  afterAll(async () => fake?.close());
  beforeEach(() => fake.reset());

  const ops = () => fake.requests.map(({ op }) => op);
  /** The window comes while the fake answers the first request of `op`. */
  const closeAt = (t: ScheduleTenant, op: CalendlyFakeOp) => {
    fake.onRequest = async (asked) => {
      if (asked !== op) return;
      fake.onRequest = null;
      await close(t.tenantId);
    };
  };
  const ctxOf = (t: ScheduleTenant): JobContext => ({
    job: SCHEDULE_CALENDLY_SYNC_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: true,
    signal: new AbortController().signal,
    db: t.db,
    actor,
    idempotencyKey: `${SCHEDULE_CALENDLY_SYNC_JOB}:moving`,
    commit: (change) => commitChange(t.db, change),
  });
  const recorded = async (t: ScheduleTenant, method: string) =>
    (
      await asMigrator<{ n: number }>(
        t.tenantId,
        'select count(*)::int as n from tenant.connector_calls where method = $1',
        [method],
      )
    )[0]?.n;
  /** A connected tenant whose subscription is gone at Calendly. */
  const lost = async () => {
    const t = await calendlyTenant('schmove');
    await connectTenant(t, actor);
    fake.reset();
    return t;
  };

  it('made again right before the window: it is deleted, and the next run makes the only one', async () => {
    const t = await lost();
    closeAt(t, 'webhook_subscribe');
    await isRefused(syncCalendly(ctxOf(t)));
    expect(fake.made).toHaveLength(1);
    expect(fake.subscriptions.size).toBe(0);
    await open(t.tenantId);
    // The first connect, and the one that was undone: both calls are in the list of calls.
    expect([await recorded(t, 'POST'), await recorded(t, 'DELETE')]).toEqual([2, 2]);
    await syncCalendly(ctxOf(t));
    expect([...fake.subscriptions.keys()]).toEqual([(await readCalendly(t.db))?.subscriptionUri]);
  });

  it('nothing is deleted or made once the window is there', async () => {
    const t = await lost();
    closeAt(t, 'current_user');
    await isRefused(syncCalendly(ctxOf(t)));
    expect(ops()).toEqual(['webhook_get', 'current_user']);
    await open(t.tenantId);
    await syncCalendly(ctxOf(t));
    expect([...fake.subscriptions.keys()]).toEqual([(await readCalendly(t.db))?.subscriptionUri]);
  });

  it('a first connect leaves neither a subscription nor a route', async () => {
    const t = await calendlyTenant('schmove');
    const connectionId = await addCalendlyConnection(t.db, actor);
    const connect = () =>
      connectCalendly(t.db, actor, { connectionId, features: CALENDLY_FEATURES });
    closeAt(t, 'webhook_subscribe');
    await isRefused(connect());
    expect(fake.subscriptions.size).toBe(0);
    expect(await routesOf(t.tenantId)).toEqual([]);
    await open(t.tenantId);
    await connect();
    expect(fake.subscriptions.size).toBe(1);
  });

  it('a disconnect that lost its last write is finished by the same call', async () => {
    const t = await calendlyTenant('schmove');
    await connectTenant(t, actor);
    closeAt(t, 'webhook_delete');
    await isRefused(disconnectCalendly(t.db, actor));
    expect(fake.subscriptions.size).toBe(0);
    await open(t.tenantId);
    expect(await disconnectCalendly(t.db, actor)).toEqual({
      disconnected: true,
      subscriptionDeleted: true,
    });
    expect(await readCalendly(t.db)).toBeNull();
  });
});

describe('an outgoing webhook', () => {
  let b: DeliverBench;
  beforeAll(async () => {
    b = await deliverBench();
  }, 60_000);
  afterAll(async () => b?.close(), 30_000);

  it('whose outcome is refused is sent again with the same id, by which its receiver knows it', async () => {
    const d = await newDelivery(b);
    b.receiver.intercept = async (req, policy, send) => {
      const answer = await send(req, policy);
      b.receiver.intercept = null;
      await close(b.db.tenantId);
      return answer;
    };
    await isRefused(runDirectly(b.db, d.jobId, { deliveryId: d.id }));
    expect(await b.delivery(d.id)).toMatchObject({ status: 'queued', attempts: 1 });
    await open(b.db.tenantId);
    await makeDue(b.db, d.id);
    await b.run();
    const ids = b.receiver.received.map(({ headers }) => headers['webhook-id']);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(1);
    expect(await b.delivery(d.id)).toMatchObject({ status: 'delivered', attempts: 2 });
  });
});
