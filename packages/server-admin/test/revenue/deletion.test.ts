// The last reading of a company's paid invoices as the lifecycle tick deletes the company (merge of
// tracks TAB2 and T11F, rule M15): the automatic deletion with the product's own parts and runner,
// staff's `tenants.delete`, a Stripe that fails or hangs, a process that dies in the reading, and a
// reading that goes over several slices; and that the baseline of a revenue goal is the same before
// and after companies that paid nothing are deleted. The reading alone and `deleteTenant` are tested in
// before-delete.test.ts. The tenants are closed more than a year ahead, so a part another file runs
// on the real time never finds them due.
import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { pollUntil, withConn } from '@erp/db/testing';
import { resetReportThrottle } from '@erp/jobs/testing';
import { createStripeClient } from '@erp/server';
import {
  defineTestKind,
  measureRevenue,
  revenueGoal,
  type TestKind,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { removeTestKindForTests } from '../../../server/src/experiments/kinds.ts';
import { standIns } from '../../../server/test/experiments/stand-in-kinds.ts';
import { baselineOf } from '../../src/experiments/index.ts';
import { autoDeletions } from '../../src/lifecycle/auto.ts';
import { deleteTenant } from '../../src/lifecycle/delete.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { runLifecycleTick, runOperationInline } from '../../src/lifecycle/tick.ts';
import {
  type RevenueReading,
  storeRevenueBeforeDelete,
  storeRevenueSlice,
} from '../../src/revenue/index.ts';
import { signInStaff, staffApp } from '../../src/testing.ts';
import { giveBillingUser, setAutoDelete, useFakeInbox } from '../lifecycle/delete-support.ts';
import { useOwnDatabase } from '../staff-tasks/beside.ts';
import { holdOldRows } from './old-rows.ts';
import { revenueRig } from './rig.ts';

useOwnDatabase();

const reported = vi.hoisted(() => vi.fn<(error: unknown, info: { requestId: string }) => void>());
vi.mock('@erp/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@erp/server')>()),
  reportError: reported,
}));

// Without a way to send the notice no automatic deletion is made.
useFakeInbox();

const DAY = 86_400_000;
/** At noon: a notice sent in the last minutes of a day names the next one, and `DUE` is then too early. */
const T0 = (Math.floor(Date.now() / DAY) + 400.5) * DAY;
/** When the automatic deletions of this file are due. */
const DUE = T0 + 7 * DAY;
const PAID = new Date('2026-12-01T10:00:00.000Z');
const LIST = /^\/v1\/invoices\?/;
const rig = revenueRig();
const { sid, company, subscribe, paid, rowsOf, amounts } = rig;
const app = staffApp({ lifecycleTick: false });
const tenants: string[] = [];

let mock: StripeMock;
/** What the client of the deletion asked Stripe, in order. */
let asked: string[];
/** How the Stripe in front of the stand-in answers a request; undefined: as the stand-in does. */
let instead: ((path: string) => 'fail' | Promise<void> | undefined) | undefined;
let front: Server;

beforeEach(async () => {
  ({ mock } = await rig.start());
  asked = [];
  instead = undefined;
  front = createServer((req, res) => {
    void (async () => {
      const path = req.url ?? '';
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      asked.push(path);
      const other = instead?.(path);
      if (other === 'fail') {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { type: 'api_error', message: 'stand-in failure' } }));
        return;
      }
      await other;
      const from = await fetch(`${mock.url}${path}`, {
        method: req.method ?? 'GET',
        headers: {
          authorization: req.headers.authorization ?? '',
          'content-type': req.headers['content-type'] ?? 'application/x-www-form-urlencoded',
        },
        ...(chunks.length > 0 ? { body: Buffer.concat(chunks).toString() } : {}),
      });
      res.writeHead(from.status, { 'content-type': 'application/json' });
      res.end(await from.text());
    })().catch(() => res.destroy());
  });
  await new Promise<void>((done) => front.listen(0, '127.0.0.1', done));
  const { port } = front.address() as AddressInfo;
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', `http://127.0.0.1:${port}`);
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('OPS_S3_BUCKET', '');
  vi.stubEnv('FILES_DIR', mkdtempSync(join(tmpdir(), 'erp-revenue-objects-')));
  vi.stubEnv('OPS_DIR', mkdtempSync(join(tmpdir(), 'erp-revenue-ops-')));
  resetReportThrottle();
  reported.mockClear();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  front.closeAllConnections();
  await new Promise((done) => front.close(done));
  await rig.stop();
});
afterAll(async () => {
  await rig.cleanUp();
  await sql('delete from platform.tenant_operations where tenant_id = any($1::uuid[])', [tenants]);
});

const sql = <T extends Record<string, unknown>>(text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params));
const messages = () => reported.mock.calls.map(([error]) => (error as Error).message);

/** A company that closed 83 days before `T0`: its automatic deletion is due at `DUE`. */
async function closed(status = 'active') {
  const made = await company(sid('sub'), status);
  tenants.push(made.tenantId);
  await sql(
    `update platform.tenants set status = 'closed', closed_at = $2::timestamptz where id = $1::uuid`,
    [made.tenantId, new Date(T0 - 83 * DAY).toISOString()],
  );
  return made;
}

/** One tick with the product's runners at `now`, for this company only. */
const tick = (tenantId: string, now: number, more: { budgetMs?: number; still?: boolean } = {}) =>
  runLifecycleTick({
    now: new Date(now),
    budgetMs: more.budgetMs ?? 20_000,
    ...(more.still ? { clock: () => 0 } : {}),
    seams: {
      cursorPrefix: `rev-${newId()}`,
      // The database's time is the tick's: a part on another clock makes nothing.
      databaseNow: async () => new Date(now),
      tenantIds: [tenantId],
      hourly: { autoDeletions },
      perTick: [],
    },
  });

/** The automatic deletion made and told at `T0`, not yet due: its key is on, and it has a payer. */
async function automatic(tenantId: string): Promise<string> {
  await setAutoDelete(tenantId);
  await giveBillingUser(tenantId);
  const made = await tick(tenantId, T0);
  expect(made.hourly.autoDeletions?.detail).toMatchObject({
    created: 1,
    noticesSent: 1,
    noBillingUser: 0,
  });
  const [op] = await sql<{ id: string; requested_by: string | null; reason: string }>(
    'select id::text as id, requested_by, reason from platform.tenant_operations where tenant_id = $1::uuid',
    [tenantId],
  );
  expect(op).toMatchObject({ requested_by: null, reason: 'automatic' });
  return op?.id as string;
}

/** Ticks from `now` on until the operation ended; answers how many it took. */
async function untilDone(
  tenantId: string,
  now: number,
  more: { budgetMs?: number; still?: boolean } = {},
): Promise<number> {
  for (let n = 1; n <= 40; n++) {
    const { operation } = await tick(tenantId, now + n * 1_000, more);
    if (operation?.outcome === 'done') return n;
    expect(operation?.outcome).toBe('more');
  }
  throw new Error('the deletion did not end');
}

/** What is left under the company's id where it must be gone, and its certificates. */
async function leftOf(tenantId: string) {
  const [row] = await sql<{ left: number; certificates: number }>(
    `select (select count(*)::int from platform.tenants where id = $1::uuid)
          + (select count(*)::int from auth.subscription where reference_id = $1::uuid)
          + (select count(*)::int from platform.signups where tenant_id = $1::uuid)
          + (select count(*)::int from platform.revenue_entries where tenant_id = $1::uuid) as left,
            (select count(*)::int from platform.deletion_certificates
              where tenant_id = $1::uuid) as certificates`,
    [tenantId],
  );
  return row;
}
const GONE = { left: 0, certificates: 1 };

/** What the ended deletion says of its last reading: its result, and its row of the staff audit. */
async function toldOf(tenantId: string) {
  const [row] = await sql<{ result: unknown; audit: unknown }>(
    `select (select result->'revenue' from platform.tenant_operations
              where tenant_id = $1::uuid and kind = 'delete' and state = 'done') as result,
            (select detail->'revenue' from platform.staff_audit
              where action = 'lifecycle.delete' and target = 'tenant:' || $1::text) as audit`,
    [tenantId],
  );
  return row;
}
const told = (outcome: Record<string, unknown>) => ({ result: outcome, audit: outcome });

/** Staff delete the closed company. */
async function byStaff(tenantId: string): Promise<void> {
  const owner = await signInStaff('owner');
  const [tenant] = await sql<{ subdomain: string }>(
    'select subdomain from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  const res = await app.call(
    'tenants.delete',
    { tenantId, confirmSubdomain: tenant?.subdomain },
    owner.cookie,
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  const answer = res.data as { deleted: boolean; operationId: string };
  // A busy machine may leave the rest to the tick.
  for (let n = 0, done = answer.deleted; !done; n++) {
    expect(n).toBeLessThan(20);
    done = (await runOperationInline(answer.operationId, 20_000)) === 'done';
  }
}

describe('the automatic deletion', () => {
  it('stores what was paid since the last reading, once, and a second deletion adds nothing', async () => {
    const { tenantId, userId, subscription } = await closed();
    // Ended long before the deletion: not cancelled again, but read.
    const old = await subscribe(tenantId, 'canceled');
    const ids = [
      (await paid(old, new Date(PAID.getTime() - 200 * DAY))).id,
      (await paid(subscription, PAID)).id,
      (await paid(subscription, new Date(PAID.getTime() + DAY))).id,
    ];
    await automatic(tenantId);
    // Nothing is read before the deletion is due.
    expect(asked).toEqual([]);
    await untilDone(tenantId, DUE);
    expect(await leftOf(tenantId)).toEqual(GONE);
    const row = { source: 'invoice', amount: 3000, tenant: null, person: userId };
    expect(await rowsOf(...ids)).toEqual([row, row, row]);
    // Read once, after the cancelling: the list of each subscription and each invoice.
    expect(asked.filter((path) => LIST.test(path))).toHaveLength(2);
    for (const id of ids) expect(asked.filter((p) => p === `/v1/invoices/${id}`)).toHaveLength(1);
    const cancelled = asked.findIndex((p) => p.startsWith(`/v1/subscriptions/${subscription}`));
    expect(cancelled).toBeGreaterThanOrEqual(0);
    expect(cancelled).toBeLessThan(asked.findIndex((path) => LIST.test(path)));
    expect(reported).not.toHaveBeenCalled();
    expect(await toldOf(tenantId)).toEqual(told({ complete: true }));

    // A deletion of the deleted company finds its certificate, asks nothing and stores nothing.
    asked = [];
    const again = await createOperation(tenantId, 'delete');
    expect(await runOperationInline(again.id, 20_000, { now: new Date(DUE + DAY) })).toBe('done');
    expect(asked).toEqual([]);
    expect(await rowsOf(...ids)).toEqual([row, row, row]);
    expect(await leftOf(tenantId)).toEqual(GONE);
    // It read nothing itself, and does not say it did.
    const [second] = await sql<{ result: Record<string, unknown> }>(
      'select result from platform.tenant_operations where id = $1::uuid',
      [again.id],
    );
    expect(second?.result).toMatchObject({ retainedRows: expect.any(Number) });
    expect(second?.result).not.toHaveProperty('revenue');
  });

  it('a Stripe that fails does not stop it', async () => {
    const { tenantId, subscription } = await closed('canceled');
    const lost = await paid(subscription, PAID);
    await automatic(tenantId);
    instead = (path) => (path.startsWith('/v1/invoices') ? 'fail' : undefined);
    await untilDone(tenantId, DUE);
    expect(await leftOf(tenantId)).toEqual(GONE);
    expect(await amounts(lost.id)).toEqual([]);
    // Asked once: what failed is not tried again.
    expect(asked).toHaveLength(1);
    expect(messages()).toEqual([expect.stringMatching(/did not finish \(\w+\), .* left: 1$/)]);
    expect(messages()[0]).not.toContain(subscription);
    // The deletion names its code itself, the same as the report, and no id.
    const code = /\((\w+)\)/.exec(messages()[0] ?? '')?.[1];
    expect(await toldOf(tenantId)).toEqual(told({ complete: false, code, subscriptionsLeft: 1 }));
  });

  it('a Stripe that hangs holds it up for a few short slices and no longer', async () => {
    const { tenantId, subscription } = await closed('canceled');
    const lost = await paid(subscription, PAID);
    await automatic(tenantId);
    instead = (path) => (LIST.test(path) ? new Promise(() => {}) : undefined);
    const began = performance.now();
    // Each tick has 375 ms for the reading: a still clock, 2,500 ms, less the parts' quarter and
    // the reserve. A slice counts for a second at least, so ten of them are all there is.
    const ticks = await untilDone(tenantId, DUE, { budgetMs: 2_500, still: true });
    expect(performance.now() - began).toBeLessThan(15_000);
    expect(ticks).toBeGreaterThanOrEqual(10);
    expect(asked.filter((path) => LIST.test(path))).toHaveLength(10);
    expect(await leftOf(tenantId)).toEqual(GONE);
    expect(await amounts(lost.id)).toEqual([]);
    expect(messages()).toEqual([expect.stringContaining('(out_of_time), subscriptions left: 1')]);
    expect(await toldOf(tenantId)).toEqual(
      told({ complete: false, code: 'out_of_time', subscriptionsLeft: 1 }),
    );
  }, 30_000);

  it('a process that dies in the reading: the next one ends it, and no row is there twice', async () => {
    const { tenantId, userId, subscription } = await closed('canceled');
    const ids = [
      (await paid(subscription, PAID)).id,
      (await paid(subscription, new Date(PAID.getTime() + DAY))).id,
      (await paid(subscription, new Date(PAID.getTime() + 2 * DAY))).id,
    ];
    const id = await automatic(tenantId);
    // The second invoice never comes back to the first process.
    let release = () => {};
    let invoices = 0;
    instead = (path) =>
      path.startsWith('/v1/invoices/in_') && ++invoices === 2
        ? new Promise<void>((done) => {
            release = done;
          })
        : undefined;
    const first = tick(tenantId, DUE + 1_000);
    try {
      await pollUntil(async () => invoices === 2);
      // One row is there, still with the company's id, which is not deleted yet.
      expect((await rowsOf(...ids)).map((r) => r.tenant)).toEqual([tenantId]);
      const [begun] = await sql<{ reading: RevenueReading }>(
        `select cursor->'revenue' as reading from platform.tenant_operations where id = $1::uuid`,
        [id],
      );
      expect(begun?.reading).toEqual({ spentMs: 0, cut: 1, done: false });
      // Its lease ended: the next process takes the operation over.
      await untilDone(tenantId, DUE + 120_000);
    } finally {
      release();
    }
    expect((await first).operation).toEqual({ kind: 'delete', outcome: 'lease_lost' });
    const row = { source: 'invoice', amount: 3000, tenant: null, person: userId };
    expect(await rowsOf(...ids)).toEqual([row, row, row]);
    expect(await leftOf(tenantId)).toEqual(GONE);
    expect(messages().filter((m) => m.startsWith('revenue:'))).toEqual([]);
  });
});

describe('staff delete a company', () => {
  it('stores what was paid since the last reading', async () => {
    const { tenantId, userId, subscription } = await closed();
    const invoice = await paid(subscription, PAID);
    await byStaff(tenantId);
    expect(await leftOf(tenantId)).toEqual(GONE);
    expect(await rowsOf(invoice.id)).toEqual([
      { source: 'invoice', amount: 3000, tenant: null, person: userId },
    ]);
  });
});

describe('the reading in slices', () => {
  const fresh = (): RevenueReading => ({ spentMs: 0, cut: 0, done: false });
  /** Runs one slice; `kept` is what a cursor holds after it. */
  async function slice(tenantId: string, reading: RevenueReading, leftMs: number, dies = false) {
    const kept: RevenueReading[] = [];
    const run = storeRevenueSlice(tenantId, reading, {
      stripe: createStripeClient(),
      platform: platformApi('admin'),
      leftMs: () => leftMs,
      save: async () => {
        if (dies && kept.length === 1) throw new Error('the process died');
        kept.push({ ...reading });
      },
    });
    const done = await run.catch(() => null);
    return { done, kept: kept.at(-1) as RevenueReading };
  }

  it('goes on where the time ended, and tells nobody when it comes to its end', async () => {
    const { tenantId, subscription } = await company();
    const ids: string[] = [];
    for (let i = 0; i < 12; i++) ids.push((await paid(subscription, PAID)).id);
    instead = () => new Promise((done) => setTimeout(done, 60));
    let reading = fresh();
    let slices = 0;
    for (let done: boolean | null = false; !done; slices++) {
      ({ done, kept: reading } = await slice(tenantId, reading, 400));
      expect(reading.cut).toBe(0);
    }
    expect(slices).toBeGreaterThan(1);
    expect(reading).toEqual({
      done: true,
      cut: 0,
      spentMs: slices * 1_000,
      outcome: { complete: true },
    });
    expect(await amounts(...ids)).toEqual(ids.map(() => 3000));
    expect(reported).not.toHaveBeenCalled();
    // Once more: nothing to do, and Stripe is not asked.
    asked = [];
    expect((await slice(tenantId, { ...reading }, 400)).done).toBe(true);
    expect(asked).toEqual([]);
  });

  it('is left out, and reported, after two processes died in it', async () => {
    const { tenantId, subscription } = await company();
    await paid(subscription, PAID);
    const first = await slice(tenantId, fresh(), 5_000, true);
    expect(first).toEqual({ done: null, kept: { spentMs: 0, cut: 1, done: false } });
    const second = await slice(tenantId, first.kept, 5_000, true);
    expect(second).toEqual({ done: null, kept: { spentMs: 0, cut: 2, done: false } });
    asked = [];
    const third = await slice(tenantId, second.kept, 5_000);
    const outcome = { complete: false, code: 'cut_off', subscriptionsLeft: null };
    expect(third).toEqual({ done: true, kept: { spentMs: 0, cut: 2, done: true, outcome } });
    expect(asked).toEqual([]);
    expect(messages()).toEqual([expect.stringContaining('(cut_off), subscriptions left: unknown')]);
  });
});

describe('the baseline of a revenue goal', () => {
  // `baselineOf` reads the signups of everybody: these lie in a year no other test stores.
  const FIRST = Date.parse('1992-02-01T10:00:00.000Z');
  const NOW = new Date('1992-06-01T10:00:00.000Z');
  const GOAL = revenueGoal({
    days: 30,
    longestTrialDays: 0,
    currency: 'EUR',
    baseline: 1000,
    capMinor: 10_000,
    uncutCapMinor: 40_000,
    uncutBaseline: 1100,
  });
  const KIND: TestKind = {
    ...standIns().platform,
    key: `standin.deletion.r${rig.run}`,
    measure: (read, goal, units) => {
      if (read.scope !== 'platform') throw new Error('the wrong home');
      return measureRevenue(read.platform, goal, units);
    },
  };
  const ask = () => baselineOf(KIND.key, 'pro', { now: NOW, goal: GOAL });
  const emptyYear = async () => {
    // What another file left of that time may have its events, which hold on to their signup.
    await sql(
      `delete from platform.funnel_events where signup_id in
         (select id from platform.signups where created_at < '1993-01-01')`,
      [],
    );
    for (const [table, column] of [
      ['signups', 'created_at'],
      ['revenue_entries', 'paid_at'],
      ['deleted_signups', 'signed_up_at'],
    ]) {
      await sql(`delete from platform.${table} where ${column} < '1993-01-01'`, []);
    }
  };
  let release: (() => Promise<void>) | undefined;
  beforeAll(async () => {
    defineTestKind(KIND);
    release = await holdOldRows();
  }, 120_000);
  beforeEach(emptyYear);
  afterAll(async () => {
    try {
      removeTestKindForTests(KIND.key);
      await emptyYear();
    } finally {
      await release?.();
    }
  });

  /** A closed company whose person signed up `day` days after the first. */
  async function signedUp(day: number) {
    const made = await closed('canceled');
    const at = new Date(FIRST + day * DAY);
    await sql(
      'update platform.signups set created_at = $2::timestamptz where tenant_id = $1::uuid',
      [made.tenantId, at.toISOString()],
    );
    return { ...made, at };
  }

  it.each([
    ['staff', byStaff],
    [
      'the automatic deletion',
      async (tenantId: string) => {
        await automatic(tenantId);
        await untilDone(tenantId, DUE);
      },
    ],
  ])(
    'ten signed up and one paid: the same after %s deleted all ten',
    async (_, remove) => {
      const companies = [];
      for (let day = 0; day < 10; day++) companies.push(await signedUp(day));
      const payer = companies[4] as (typeof companies)[number];
      await paid(payer.subscription, payer.at);
      await storeRevenueBeforeDelete(payer.tenantId, {
        stripe: createStripeClient(),
        platform: platformApi('admin'),
      });
      const before = await ask();
      // 121 days since the first signup.
      expect(before).toMatchObject({ n: 10, mean: 300, hitShare: 0.1, unitsPerDay: 10 / 121 });
      for (const { tenantId } of companies) await remove(tenantId);
      for (const { tenantId } of companies) expect(await leftOf(tenantId)).toEqual(GONE);
      expect(await ask()).toEqual(before);
    },
    60_000,
  );

  it('a deletion that is stopped before its end and done again keeps the time once', async () => {
    const { tenantId, at } = await signedUp(0);
    const before = await ask();
    expect(before).toMatchObject({ n: 1, mean: 0 });
    const kept = () =>
      sql(
        `select signed_up_at as at, people from platform.deleted_signups
          where signed_up_at < '1993-01-01'`,
        [],
      );
    const stopped = deleteTenant(tenantId, async (tx) => {
      // Written, with everything else of the transaction, and lost with it.
      expect(
        await tx.query(
          'select 1 from platform.deleted_signups where signed_up_at = $1::timestamptz',
          [at.toISOString()],
        ),
      ).toHaveLength(1);
      throw new Error('the process died');
    });
    await expect(stopped).rejects.toThrow('the process died');
    expect(await kept()).toEqual([]);
    expect(await ask()).toEqual(before);
    await automatic(tenantId);
    await untilDone(tenantId, DUE);
    // Once more, as a second process would that comes late.
    await deleteTenant(tenantId);
    expect(await kept()).toEqual([{ at, people: 1 }]);
    expect(await ask()).toEqual(before);
  }, 30_000);

  // `deleteTenant` passes no clock, so the rule of the 180 days is that of the real day. The baseline
  // is asked as of 80 days ago: what other files sign up lies later, or before all of its days.
  it('two companies of one person of the last 180 days, deleted one after the other', async () => {
    const today = Date.now();
    const daysAgo = (days: number) => new Date(today - days * DAY);
    const asOf = () => baselineOf(KIND.key, 'pro', { now: daysAgo(80), goal: GOAL });
    const signedUpAt = async (at: Date, userId?: string) => {
      const made = await closed('canceled');
      await sql(
        `update platform.signups set created_at = $2::timestamptz,
                user_id = coalesce($3::uuid, user_id)
          where tenant_id = $1::uuid`,
        [made.tenantId, at.toISOString(), userId ?? null],
      );
      return made;
    };
    const [first, later] = [daysAgo(150), daysAgo(140)];
    // Somebody before all these days: the signups per day are then always divided by 180.
    const anchor = await signedUpAt(daysAgo(300));
    const one = await signedUpAt(first);
    const two = await signedUpAt(later, one.userId);
    const kept = () =>
      sql(
        `select signed_up_at as at, people from platform.deleted_signups
          where signed_up_at = any($1::timestamptz[]) order by signed_up_at`,
        [[first.toISOString(), later.toISOString()]],
      );
    try {
      const before = await asOf();
      expect(before).toMatchObject({ n: 1, mean: 0, unitsPerDay: 1 / 180 });
      await deleteTenant(one.tenantId);
      // Still counted by the signup of the other company.
      expect(await kept()).toEqual([{ at: first, people: 0 }]);
      expect(await asOf()).toEqual(before);
      await deleteTenant(two.tenantId);
      expect(await kept()).toEqual([
        { at: first, people: 0 },
        { at: later, people: 1 },
      ]);
      expect(await asOf()).toEqual(before);
    } finally {
      await sql(
        'delete from platform.deleted_signups where signed_up_at = any($1::timestamptz[])',
        [[first.toISOString(), later.toISOString()]],
      );
      await sql('delete from platform.signups where tenant_id = $1::uuid', [anchor.tenantId]);
    }
  }, 30_000);
});
