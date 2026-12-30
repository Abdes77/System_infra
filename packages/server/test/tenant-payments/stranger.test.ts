// Who opens a pay address is counted for real (step TWS9S16; autobuild/SPEC.md Q45.904,
// Q45.908): the counter as it is shipped, TWS18's `countDoor` with its table, through the whole
// client app. The limiter of the process is off here (`openRouteLimits: []`), since it would
// answer the 61st request of one sender before the count is asked. The client app has no
// `SITES_SIGNING_KEY` (D20), so none is set while an address is opened.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { strangerKey } from '../../src/routes/payments-pay.ts';
import { DoorUnavailable } from '../../src/sites/door/index.ts';
import { counterKey, mac } from '../../src/sites/door/keys.ts';
import { preparePayment } from '../../src/tenant-payments/prepare.ts';
import { definePaymentPurpose } from '../../src/tenant-payments/purposes.ts';
import { setPaymentSeamsForTests } from '../../src/tenant-payments/seams.ts';
import { testApp } from '../../src/testing.ts';
import { inChange } from '../inbox/support.ts';
import { asMigrator } from '../schedule/support.ts';
import {
  type PayingTenant,
  type PaymentsRig,
  payingTenant,
  paymentInput,
  prepared,
  startRig,
  tokenOf,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const PURPOSE = 'test.stranger';
definePaymentPurpose({
  key: PURPOSE,
  ...{ paid: async () => {}, waiting: async () => {}, expired: async () => {} },
  ...{ refunded: async () => {}, disputed: async () => {}, differs: async () => {} },
});
const root = fileURLToPath(new URL('../../../..', import.meta.url));
const childFile = fileURLToPath(new URL('./stranger-child.ts', import.meta.url));
/** A token nobody has: a request with it that is let through gets the plain 404. */
const GUESS = 'A'.repeat(43);

const app = testApp({ openRouteLimits: [] });
let rig: PaymentsRig;
let shop: PayingTenant;
const logged: string[] = [];
beforeAll(async () => {
  rig = await startRig('gate');
  rig.use();
  shop = await payingTenant(rig);
});
afterAll(() => rig.close());
beforeEach(() => {
  rig.use();
  logged.length = 0;
  for (const name of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, name).mockImplementation((...args) => {
      logged.push(args.map(String).join(' '));
    });
  }
});
afterEach(() => vi.restoreAllMocks());

/** A payment that can be opened; the seams and keys are as shipped when it returns. */
async function made(t: PayingTenant) {
  rig.use();
  const input = paymentInput(PURPOSE);
  const { paymentId, payUrl } = prepared(await inChange(t.db, (tx) => preparePayment(tx, input)));
  setPaymentSeamsForTests(null);
  delete process.env.SITES_SIGNING_KEY;
  rig.sent.length = 0;
  return { paymentId, token: tokenOf(payUrl) };
}
const request = (host: string, token: string, address: string) =>
  new Request(`https://${host}/api/pay/${token}`, { headers: { 'x-forwarded-for': address } });
const visit = (host: string, token: string, address: string) =>
  app.fetch(request(host, token, address));
const sessionOf = async (paymentId: string) => {
  const [row] = await asMigrator<{ session_id: string | null }>(
    shop.tenantId,
    'select session_id from tenant.payments where tenant_id = $1::uuid and id = $2::uuid',
    [shop.tenantId, paymentId],
  );
  return row?.session_id;
};
/** The name a sender's count has in the table. */
const markOf = (address: string): string =>
  mac(counterKey(), [strangerKey(shop.tenantId, request(shop.host, GUESS, address))]).toString(
    'hex',
  );
const marks = () =>
  withConn('migrator', 'platform', (c) =>
    c.query<{ key: string; count: number; text: string }>(
      'select key, count, to_jsonb(d)::text as text from platform.door_marks d',
    ),
  );

/** Opens `host` `times` in a client app of its own process, with the seams as shipped. */
function elsewhere(host: string, address: string, times: number): Promise<number[]> {
  const given = JSON.stringify({ url: `https://${host}/api/pay/${GUESS}`, address, times });
  const child = spawn(process.execPath, ['--import', 'tsx', childFile, given], {
    cwd: root,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let text = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk: Buffer) => {
      text += chunk.toString('utf8');
    });
  }
  return new Promise((resolve, reject) => {
    child.on('close', () => {
      const line = /^statuses (.*)$/m.exec(text)?.[1];
      if (line === undefined) reject(new Error(text));
      else resolve(JSON.parse(line) as number[]);
    });
  });
}

describe('the counter as it is shipped', () => {
  it('lets 60 of one sender through in a window and refuses the 61st, that sender at that tenant only', {
    timeout: 30_000,
  }, async () => {
    const other = await payingTenant(rig);
    const p = await made(shop);
    const address = '198.51.100.61';
    for (let i = 1; i < 60; i += 1) {
      expect((await visit(shop.host, GUESS, address)).status, `request ${i}`).toBe(404);
    }
    expect((await visit(shop.host, p.token, address)).status).toBe(303);
    const calls = rig.sent.length;
    for (const token of [p.token, GUESS]) {
      const over = await visit(shop.host, token, address);
      expect(over.status).toBe(429);
      const wait = Number(over.headers.get('retry-after'));
      expect(wait).toBeGreaterThan(0);
      expect(wait).toBeLessThanOrEqual(60);
      expect(over.headers.get('location')).toBeNull();
    }
    expect(rig.sent).toHaveLength(calls);
    expect((await visit(shop.host, GUESS, '198.51.100.62')).status).toBe(404);
    expect((await visit(other.host, GUESS, address)).status).toBe(404);

    const rows = await marks();
    expect(rows.find((row) => row.key === markOf(address))?.count).toBe(62);
    expect(markOf(address)).toMatch(/^[0-9a-f]{64}$/);
    for (const { text } of rows) {
      for (const part of ['198.51.100', p.token, GUESS, shop.tenantId, 'pay:']) {
        expect(text).not.toContain(part);
      }
    }
  });

  it('is one count for two processes', { timeout: 60_000 }, async () => {
    await made(shop);
    const address = '198.51.100.70';
    for (let i = 0; i < 40; i += 1) {
      expect((await visit(shop.host, GUESS, address)).status).toBe(404);
    }
    const there = await elsewhere(shop.host, address, 21);
    expect(there).toEqual([...Array(20).fill(404), 429]);
    expect((await visit(shop.host, GUESS, address)).status).toBe(429);
    expect((await marks()).find((row) => row.key === markOf(address))?.count).toBe(62);
  });
});

describe('when nobody can count, nobody is let through', () => {
  async function refused(p: { paymentId: string; token: string }, address: string) {
    const res = await visit(shop.host, p.token, address);
    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('5');
    expect(res.headers.get('location')).toBeNull();
    expect(res.headers.get('x-door')).toBeNull();
    expect(rig.sent).toEqual([]);
    expect(await sessionOf(p.paymentId)).toBeNull();
    const log = logged.join('\n');
    expect(log).toMatch(/\/api\/pay\/:token: request \S+: the counter: .*cannot count/);
    expect(log).not.toContain(p.token);
    expect(log).not.toContain(address);
  }

  it('a table that answers too slowly: 503 within 2 seconds, and nothing is opened', {
    timeout: 20_000,
  }, async () => {
    const p = await made(shop);
    const address = '198.51.100.80';
    expect((await visit(shop.host, GUESS, address)).status).toBe(404);
    // Holds the row of this sender's count, and of no other.
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        const held = await c.query('select 1 from platform.door_marks where key = $1 for update', [
          markOf(address),
        ]);
        expect(held).toHaveLength(1);
        const from = performance.now();
        await refused(p, address);
        expect(performance.now() - from).toBeLessThan(2_000);
      } finally {
        await c.query('rollback');
      }
    });
    // And once the table answers again, the address works.
    expect((await visit(shop.host, p.token, address)).status).toBe(303);
  });

  it('a counter that throws `DoorUnavailable`: 503, and nothing is opened', async () => {
    const p = await made(shop);
    setPaymentSeamsForTests({
      countStranger: () => Promise.reject(new DoorUnavailable('XX000')),
    });
    await refused(p, '198.51.100.90');
  });
});
