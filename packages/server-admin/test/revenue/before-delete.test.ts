// TAB2S05e: the last reading of a company's paid invoices before it is deleted, against the Stripe
// stand-in: alone, and as `deleteTenant` calls it. What the deletion itself does is tested in
// ../export-delete.
import { mkdtempSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type PlatformApi, platformApi } from '@erp/db';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { resetReportThrottle } from '@erp/jobs/testing';
import { createStripeClient, putChargeRefunds, type StripeClient } from '@erp/server';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { deleteRunner } from '../../src/lifecycle/delete.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { deleteTenant } from '../../src/procedures/delete.ts';
import { BEFORE_DELETE_MS, storeRevenueBeforeDelete } from '../../src/revenue/index.ts';
import { runToEnd, setStatus, stubStores } from '../lifecycle/delete-support.ts';
import { DAY, revenueRig, seconds } from './rig.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const reported = vi.hoisted(() => vi.fn<(error: unknown, info: { requestId: string }) => void>());
vi.mock('@erp/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@erp/server')>()),
  reportError: reported,
}));
/** The limit `deleteTenant` runs with; undefined: the product's own. */
const limit = vi.hoisted(() => ({ ms: undefined as number | undefined }));
vi.mock('../../src/revenue/before-delete.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/revenue/before-delete.ts')>();
  const storeRevenueBeforeDelete: typeof real.storeRevenueBeforeDelete = (tenantId, deps) =>
    real.storeRevenueBeforeDelete(tenantId, {
      ...(limit.ms === undefined ? {} : { limitMs: limit.ms }),
      ...deps,
    });
  return { ...real, storeRevenueBeforeDelete };
});

const rig = revenueRig();
const { sid, plant, company, subscribe, paid, rowsOf, amounts } = rig;
const PAID = new Date('2026-12-01T10:00:00.000Z');
const objectsDir = mkdtempSync(join(tmpdir(), 'erp-before-delete-'));

let mock: StripeMock;
let stripe: StripeClient;
let calls: string[];

beforeEach(async () => {
  ({ mock, stripe, calls } = await rig.start());
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', mock.url);
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_DIR', objectsDir);
  limit.ms = undefined;
  resetReportThrottle();
  reported.mockClear();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rig.stop();
});
afterAll(() => rig.cleanUp());

const read = (tenantId: string, more: { platform?: PlatformApi; limitMs?: number } = {}) =>
  storeRevenueBeforeDelete(tenantId, { stripe, platform: platformApi('admin'), ...more });

const isGone = async (tenantId: string): Promise<boolean> => {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query(
      `select 1 from platform.tenants where id = $1::uuid
       union all select 1 from auth.subscription where reference_id = $1::uuid
       union all select 1 from platform.revenue_entries where tenant_id = $1::uuid`,
      [tenantId],
    ),
  );
  return rows.length === 0;
};
const messages = () => reported.mock.calls.map(([error]) => (error as Error).message);

describe('the last reading', () => {
  it('reads two ended subscriptions, and the invoices of nobody else', async () => {
    const { tenantId, userId, subscription } = await company(sid('sub'), 'canceled');
    const second = await subscribe(tenantId, 'canceled');
    const other = await company();
    const mine = [await paid(subscription, PAID), await paid(second, PAID)].map((i) => i.id);
    const theirs = await paid(other.subscription, PAID);
    expect(await read(tenantId)).toEqual({ added: 2, complete: true });
    const row = { source: 'invoice', amount: 3000, tenant: tenantId, person: userId };
    expect(await rowsOf(...mine)).toEqual([row, row]);
    expect(await amounts(theirs.id)).toEqual([]);
    expect(reported).not.toHaveBeenCalled();
  });

  it('asks Stripe nothing for a company without a subscription', async () => {
    const { tenantId } = await company(null);
    expect(await read(tenantId)).toEqual({ added: 0, complete: true });
    expect(calls).toEqual([]);
  });

  it('a subscription Stripe does not have holds nothing', async () => {
    const { tenantId } = await company();
    expect(await read(tenantId)).toEqual({ added: 0, complete: true });
    expect(reported).not.toHaveBeenCalled();
  });

  it('an invoice that has rows already is not read again', async () => {
    const { tenantId, subscription } = await company();
    const old = await paid(subscription, PAID);
    await read(tenantId);
    const fresh = await paid(subscription, new Date(PAID.getTime() + DAY));
    calls.length = 0;
    expect(await read(tenantId)).toEqual({ added: 1, complete: true });
    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain('/v1/invoices?');
    expect(calls[1]).toBe(`GET /v1/invoices/${fresh.id}`);
    expect(await amounts(old.id, fresh.id)).toEqual([3000, 3000]);
  });

  it('reads every page of the list', async () => {
    const { tenantId, subscription } = await company();
    const oldest = await paid(subscription, PAID);
    const free = { total: 0, net: 0, paid: 0 };
    const later = new Date(PAID.getTime() + DAY);
    await Promise.all(Array.from({ length: 100 }, () => paid(subscription, later, free)));
    expect(await read(tenantId)).toEqual({ added: 1, complete: true });
    expect(calls.filter((c) => c.includes('/v1/invoices?'))).toHaveLength(2);
    expect(await amounts(oldest.id)).toEqual([3000]);
  });

  it('what fails is passed over and reported, without an id', async () => {
    const { tenantId, subscription } = await company();
    const second = await subscribe(tenantId);
    const ids = [
      (await paid(subscription, PAID)).id,
      (await paid(subscription, PAID)).id,
      (await paid(second, PAID)).id,
    ];
    const real = platformApi('admin');
    const revenue_put = vi
      .fn(real.revenue_put)
      .mockRejectedValueOnce(Object.assign(new Error(`no ${ids[0]}`), { code: 'GONE' }));
    expect(await read(tenantId, { platform: { ...real, revenue_put } })).toEqual({
      added: 2,
      complete: false,
      code: 'GONE',
      subscriptionsLeft: 1,
    });
    expect(await amounts(...ids)).toEqual([3000, 3000]);
    expect(messages()).toEqual([
      'revenue: the last reading before a tenant was deleted did not finish (GONE), subscriptions left: 1',
    ]);
  });

  it.each([
    ['ahead', 3_600_000],
    ['back', -3_600_000],
  ])('a wall clock that steps an hour %s does not end it early', async (_, step) => {
    const { tenantId, subscription } = await company();
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push((await paid(subscription, PAID)).id);
    const [now, real] = [Date.now.bind(Date), platformApi('admin')];
    let ahead = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now() + ahead);
    // The clock is set once the first invoice is stored.
    const revenue_put: PlatformApi['revenue_put'] = async (rows) => {
      const put = await real.revenue_put(rows);
      ahead = step;
      return put;
    };
    try {
      expect(await read(tenantId, { platform: { ...real, revenue_put } })).toEqual({
        added: 3,
        complete: true,
      });
      expect(ahead).toBe(step);
    } finally {
      clock.mockRestore();
    }
    expect(await amounts(...ids)).toEqual([3000, 3000, 3000]);
    expect(reported).not.toHaveBeenCalled();
  });

  it('a database out of reach is no error either', async () => {
    const { tenantId } = await company();
    const db = { query: () => Promise.reject(new Error('postgres://u:secret@host')) };
    expect(
      await storeRevenueBeforeDelete(tenantId, { stripe, platform: platformApi('admin'), db }),
    ).toEqual({ added: 0, complete: false, code: 'Error', subscriptionsLeft: null });
    expect(messages()).toEqual([expect.stringContaining('(Error), subscriptions left: unknown')]);
  });
});

describe('deleting a company', () => {
  it('a company deleted before the daily reading keeps its first payment', async () => {
    const { tenantId, userId, subscription } = await company();
    const first = await paid(subscription, PAID);
    await deleteTenant(tenantId);
    expect(await isGone(tenantId)).toBe(true);
    const owner = { tenant: null, person: userId };
    expect(await rowsOf(first.id)).toEqual([{ source: 'invoice', amount: 3000, ...owner }]);

    // A refund after the deletion still finds the person (M14).
    const back = sid('re');
    const refund = { id: back, charge: first.charge.id, amount: 1000, status: 'succeeded' };
    await plant({ refunds: [{ ...refund, created: seconds(PAID) }] });
    await putChargeRefunds({ stripe, platform: platformApi('admin') }, first.charge.id);
    expect(await rowsOf(back)).toEqual([{ source: 'refund', amount: -1000, ...owner }]);
  });

  it('the deletion operation stores them too, before the rows that name the company go', async () => {
    const { tenantId, userId, subscription } = await company();
    const last = await paid(subscription, PAID);
    stubStores();
    await setStatus(tenantId, 'closed');
    const { id } = await createOperation(tenantId, 'delete');
    expect((await runToEnd(id, { runner: deleteRunner })).state).toBe('done');
    expect(await isGone(tenantId)).toBe(true);
    expect(await rowsOf(last.id)).toEqual([
      { source: 'invoice', amount: 3000, tenant: null, person: userId },
    ]);
    expect(reported).not.toHaveBeenCalled();
  });

  it('Stripe out of reach does not stop a deletion', async () => {
    const { tenantId, subscription } = await company(sid('sub'), 'canceled');
    await subscribe(tenantId, 'canceled');
    const lost = await paid(subscription, PAID);
    vi.stubEnv('STRIPE_MOCK_URL', 'http://127.0.0.1:1');
    const deleted = await deleteTenant(tenantId);
    expect(deleted.stripeSubscriptionIds).toHaveLength(2);
    expect(await isGone(tenantId)).toBe(true);
    expect(await amounts(lost.id)).toEqual([]);
    expect(messages()).toEqual([expect.stringMatching(/did not finish \(\w+\), .* left: 2$/)]);
    expect(messages()[0]).not.toContain(subscription);
  });

  it.each([
    ['the list', /^\/v1\/invoices\?/],
    ['an invoice', /^\/v1\/invoices\/in_/],
  ])('a slow Stripe does not hold a deletion up: %s', async (_, slow) => {
    const { tenantId, subscription } = await company();
    const late = await paid(subscription, PAID);
    // Passes everything on to the stand-in, but holds back what is slow.
    const held: (() => Promise<void>)[] = [];
    const answer = async (path: string, authorization: string, res: ServerResponse) => {
      const from = await fetch(`${mock.url}${path}`, { headers: { authorization } });
      res.writeHead(from.status, { 'content-type': 'application/json' });
      res.end(await from.text());
    };
    const server: Server = createServer((req, res) => {
      const pass = () => answer(req.url ?? '', req.headers.authorization ?? '', res);
      if (slow.test(req.url ?? '')) held.push(pass);
      else void pass();
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    try {
      const { port } = server.address() as AddressInfo;
      const revenue = createStripeClient({ mockUrl: `http://127.0.0.1:${port}` });
      expect(BEFORE_DELETE_MS).toBe(10_000);
      limit.ms = 300;
      const began = performance.now();
      await deleteTenant(tenantId, undefined, { revenue });
      expect(performance.now() - began).toBeLessThan(5_000);
      expect(await isGone(tenantId)).toBe(true);
      expect(held).toHaveLength(1);
      expect(messages()).toEqual([expect.stringContaining('(out_of_time), subscriptions left: 1')]);

      // What Stripe answers after all leaves nothing behind.
      await Promise.all(held.map((go) => go()));
      await new Promise((done) => setTimeout(done, 200));
      expect(await amounts(late.id)).toEqual([]);
    } finally {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    }
  });

  it('a test company with stand-in ids is not read, nor one with `revenue: false`', async () => {
    for (const options of [{ cancelSubscriptions: false }, { revenue: false as const }]) {
      const { tenantId, subscription } = await company();
      const invoice = await paid(subscription, PAID);
      await deleteTenant(tenantId, undefined, options);
      expect(await isGone(tenantId)).toBe(true);
      expect(await amounts(invoice.id)).toEqual([]);
    }
    expect(reported).not.toHaveBeenCalled();
  });
});
