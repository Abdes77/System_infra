// KC4 (design part 9, section 5): one delivery is one row, whatever crashes, and a crash between
// the call and its result costs at most one extra call, with the same `webhook-id`. A crash is an
// error the gate throws after the answer came, as if the process ended there: part 2 tries the job
// again (the harness at once), and the claim made before the call keeps the next one apart. The
// answers a busy workspace cannot save are in busy.test.ts. Prints
// `KC4 rows=<n> extraCalls=<n> crashes=<n>`.
import { registerPreCommitCheck } from '@erp/db';
import type { RecordedRequest } from '@erp/egress/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { egress, setEgressForTests } from '../../src/adapters/egress.ts';
import { deliverJobHooks } from '../../src/jobs/webhooks-deliver.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { newWebhookSecret } from '../../src/webhooks/sign.ts';
import { DEAL, NAME, STAGE } from '../procedures/support.ts';
import { signedWith } from './receiver.ts';
import {
  claimDue,
  clearEndpoints,
  type DeliverBench,
  deliverBench,
  deliveriesOf,
  meeting,
  newDelivery,
  outcomesOf,
  runDirectly,
} from './support.ts';

const ENDPOINTS = 4;
const RECORDS = 5;
const DELIVERIES = ENDPOINTS * RECORDS;
let b: DeliverBench;

beforeAll(async () => {
  b = await deliverBench();
}, 60_000);

afterEach(async () => {
  b.receiver.reset();
  await clearEndpoints(b.db);
});

afterAll(async () => {
  await b?.close();
}, 30_000);

const crash = () => Object.assign(new Error('KC4: injected crash'), { code: 'E_KC4_CRASH' });
const deal = (name: string) => b.deals.create(DEAL, { values: { [NAME]: name, [STAGE]: 'lead' } });
const countBy = (keys: string[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
};
/** The endpoint and event of a received call: the endpoint whose secret signed it, and its id. */
function keyOf(call: RecordedRequest | undefined, secrets: Map<string, string>): string {
  const owner = [...secrets].find(([, secret]) => signedWith(call, secret));
  return `${owner?.[0]} ${call?.headers['webhook-id']}`;
}

describe('KC4: a crash between the call and its result', () => {
  it('leaves one row per endpoint and event and costs one extra call at most', async () => {
    // An endpoint of its own has a secret of its own, so a call tells whose it is.
    const secrets = new Map<string, string>();
    for (let i = 0; i < ENDPOINTS; i += 1) {
      const current = newWebhookSecret();
      secrets.set(await b.endpoint({ secrets: { current } }), current);
    }
    const crashed = new Set<string>();
    b.receiver.intercept = async (req, policy, send) => {
      const answer = await send(req, policy);
      const call = keyOf(b.receiver.received.at(-1), secrets);
      if (crashed.has(call)) return answer;
      crashed.add(call);
      const row = (await deliveriesOf(b.db)).find((d) => `${d.endpointId} ${d.eventId}` === call);
      await claimDue(b.db, row?.id as string);
      throw crash();
    };
    for (let i = 0; i < RECORDS; i += 1) await deal(`Crashed ${i}`);
    await b.run();

    const rows = await deliveriesOf(b.db);
    const perEvent = countBy(rows.map((d) => `${d.endpointId} ${d.eventId}`));
    const calls = countBy(b.receiver.received.map((r) => keyOf(r, secrets)));
    const extra = [...calls.values()].map((n) => n - 1);
    process.stdout.write(
      `KC4 rows=${Math.max(...perEvent.values())} extraCalls=${extra.reduce((a, n) => a + n, 0)} crashes=${crashed.size}\n`,
    );
    expect(rows).toHaveLength(DELIVERIES);
    expect(perEvent.size).toBe(DELIVERIES);
    expect(crashed.size).toBe(DELIVERIES);
    // No call but for these rows, by endpoint and `webhook-id`, and at most one extra each.
    expect([...calls.keys()].sort()).toEqual([...perEvent.keys()].sort());
    expect(Math.max(...extra)).toBeLessThanOrEqual(1);
    expect(rows.every((d) => d.status === 'delivered' && d.attempts === 2)).toBe(true);
  }, 20_000);

  it('costs no extra call when it comes before the call', async () => {
    const d = await newDelivery(b);
    let crashes = 0;
    b.receiver.intercept = async (req, policy, send) => {
      if (crashes > 0) return send(req, policy);
      crashes += 1;
      await claimDue(b.db, d.id);
      throw crash();
    };
    expect(outcomesOf(await b.run(), d.jobId)).toEqual(['failed', 'done']);
    expect(b.receiver.received).toHaveLength(1);
    expect(await b.delivery(d.id)).toMatchObject({ status: 'delivered', attempts: 2 });
  });

  it('makes no call for a run that was cut off after its claim', async () => {
    const d = await newDelivery(b);
    const cut = new AbortController();
    const gate = egress();
    // The gate's check is the last step before the call: the run's limit passes there.
    setEgressForTests({
      check(url, policy) {
        cut.abort(new Error('the run was cut off'));
        return gate.check(url, policy);
      },
      request: gate.request,
    });
    try {
      await expect(runDirectly(b.db, d.jobId, { deliveryId: d.id }, cut.signal)).rejects.toThrow(
        'the run was cut off',
      );
    } finally {
      setEgressForTests(gate);
    }
    expect(b.receiver.received).toEqual([]);
    expect(await b.delivery(d.id)).toMatchObject({ status: 'queued', attempts: 1 });
    await claimDue(b.db, d.id);
    await b.run();
    expect(b.receiver.received).toHaveLength(1);
    expect(await b.delivery(d.id)).toMatchObject({ status: 'delivered', attempts: 2 });
  });

  it('makes no second call before the time its claim set', async () => {
    const d = await newDelivery(b);
    let claimed: Date | null = null;
    b.receiver.intercept = async (req, policy, send) => {
      await send(req, policy);
      claimed = (await b.delivery(d.id)).nextAt;
      throw crash();
    };
    const before = Date.now();
    const ran = await b.run();
    // The run after the crash waits; nothing else runs.
    expect(outcomesOf(ran, d.jobId)).toEqual(['failed', 'again']);
    expect(b.receiver.received).toHaveLength(1);
    const row = await b.delivery(d.id);
    expect(row).toMatchObject({ status: 'queued', attempts: 1, outboxId: d.jobId });
    expect(row.nextAt).toEqual(claimed);
    expect(row.nextAt?.getTime()).toBeGreaterThanOrEqual(before + 60_000 - 1000);
    expect(row.nextAt?.getTime()).toBeLessThanOrEqual(Date.now() + 60_000 + 1000);
  });

  it('makes one call when two runs of one job claim it at the same moment', async () => {
    const d = await newDelivery(b);
    const both = meeting(2);
    const stop = registerPreCommitCheck(async (change) => {
      if (change.action === 'webhook.claim') await both();
    });
    let ran: unknown[];
    try {
      const run = () => runDirectly(b.db, d.jobId, { deliveryId: d.id });
      ran = await Promise.all([run(), run()]);
    } finally {
      stop();
    }
    expect(b.receiver.received).toHaveLength(1);
    expect(await b.delivery(d.id)).toMatchObject({ status: 'delivered', attempts: 1 });
    // The one that came second waits for the time the first one's claim set.
    const waits = ran.filter((r) => r !== undefined) as { again: { afterSeconds: number } }[];
    expect(waits).toHaveLength(1);
    expect(waits[0]?.again.afterSeconds).toBeGreaterThan(50);
  });

  it('lets no second run end a delivery whose call is under way', async () => {
    const d = await newDelivery(b);
    const states = runtimeReader();
    const started = meeting(2);
    const calling = meeting(2);
    const ended = meeting(2);
    let reads = 0;
    // Both runs find the row; the second then sees the workspace without the key, and acts on it
    // only once the first one's call has begun.
    deliverJobHooks.runtime = {
      async get(tenantId) {
        reads += 1;
        const second = reads === 2;
        const state = await states.get(tenantId);
        await started();
        if (!second) return state;
        await calling();
        return state && { ...state, features: [] };
      },
    };
    b.receiver.intercept = async (req, policy, send) => {
      void calling();
      await ended();
      return send(req, policy);
    };
    try {
      const run = () => runDirectly(b.db, d.jobId, { deliveryId: d.id });
      const runs = [run(), run()];
      const waited = await Promise.race(runs);
      expect(waited).toMatchObject({ again: { afterSeconds: expect.any(Number) } });
      void ended();
      await Promise.all(runs);
    } finally {
      deliverJobHooks.runtime = null;
    }
    expect(b.receiver.received).toHaveLength(1);
    expect(await b.delivery(d.id)).toMatchObject({ status: 'delivered', attempts: 1 });
  });
});
