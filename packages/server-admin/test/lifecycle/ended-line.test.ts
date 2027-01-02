// The line of the deletion of a workspace that is only shut (track TUI26, step TUI26S04b; autobuild/SPEC.md D8):
// until it, its people can come back and pay, and a payment page they were sent to is ended first; at it the
// workspace is closed; and whatever keeps the deletion from its first removal gives the workspace back as it was.
// Open refunds are in refunds.test.ts and advertising money in advertising.test.ts, each with its own rig. The
// times are real ones, so nothing here moves a clock but the one of the runner. Stripe is the stand-in, behind a
// proxy that can fail a call or look at it.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { platformApi } from '@erp/db';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { createStripeClient, type StripeClient } from '@erp/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { rowCounts } from '../../../db/test/lifecycle/support.ts';
import { createTenantCheckout, WorkspaceClosedError } from '../../../server/src/billing/index.ts';
import '../../src/index.ts';
import { DELETION_SUBSCRIPTION_RULE } from '../../src/lifecycle/alert-rules.ts';
import {
  createDeleteRunner,
  DELETE_PAGE_WAIT_MS,
  type DeletePhase,
  type DeleteRunnerOptions,
  removalBegun,
} from '../../src/lifecycle/delete.ts';
import { DOCUMENT_PASSES } from '../../src/lifecycle/documents.ts';
import { KEPT_ROWS_PASSES } from '../../src/lifecycle/kept-tables.ts';
import { getOperation } from '../../src/lifecycle/operations.ts';
import { runLifecycleTick } from '../../src/lifecycle/tick.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { useOwnDatabase } from '../staff-tasks/beside.ts';
import {
  inTenant,
  newTenant,
  operationRow,
  plantInvoice,
  platformCount,
  quietly,
  runToEnd,
  storeTenantFile,
  stubStores,
  unique,
  waiterFor,
} from './delete-support.ts';
import {
  deletionToldOf,
  endedSince,
  expectGivenBack,
  saveSubscription,
  sql,
  standing,
} from './ended-support.ts';

useOwnDatabase();

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});

// What the last question before the first removal says of a tenant whatever is there, and how often.
const says = vi.hoisted(() => ({
  documents: new Map<string, number>(),
  rows: 0,
  fails: new Set<string>(),
  /** Its database is closed and the answer of the commit is lost. */
  lost: new Set<string>(),
  /** Its database cannot be reached: nothing is closed, and nothing proves that. */
  away: new Set<string>(),
  /** How often the platform database fails from now on when the row of a tenant is to be locked. */
  blips: 0,
}));
vi.mock('../../src/tenant-lock.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/tenant-lock.ts')>();
  return {
    ...real,
    lockTenant: (async (...args) => {
      if (says.blips === 0) return real.lockTenant(...args);
      says.blips -= 1;
      throw new Error('the platform database gave no answer');
    }) as typeof real.lockTenant,
  };
});
vi.mock('../../src/lifecycle/documents.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/lifecycle/documents.ts')>();
  return {
    ...real,
    documentsUnchanged: (async (tx, cursor) => {
      const left = says.documents.get(tx.tenantId) ?? 0;
      if (left === 0) return real.documentsUnchanged(tx, cursor);
      says.documents.set(tx.tenantId, left - 1);
      return false;
    }) as typeof real.documentsUnchanged,
  };
});
vi.mock('../../src/lifecycle/kept-tables.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/lifecycle/kept-tables.ts')>();
  return {
    ...real,
    sameStanding: ((...args) => {
      if (says.rows === 0) return real.sameStanding(...args);
      says.rows -= 1;
      return false;
    }) as typeof real.sameStanding,
  };
});
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    closeTenantUnless: (async (tenantId, keep, env) => {
      if (says.away.has(tenantId)) throw new Error('the database is away');
      if (says.lost.delete(tenantId)) {
        await real.closeTenantUnless(tenantId, keep, env);
        throw new Error('the connection ended before the answer');
      }
      if (!says.fails.delete(tenantId)) return real.closeTenantUnless(tenantId, keep, env);
      const fails: typeof keep = async () => {
        throw new Error('the question gave no answer');
      };
      return real.closeTenantUnless(tenantId, fails, env);
    }) as typeof real.closeTenantUnless,
    tenantIsOpen: (async (tenantId, env) => {
      if (says.away.has(tenantId)) throw new Error('the database is away');
      return real.tenantIsOpen(tenantId, env);
    }) as typeof real.tenantIsOpen,
  };
});

const HOUR = 3_600_000;
const made: string[] = [];
let stores: ReturnType<typeof stubStores>;
let owner: StaffTestSession;
const app = staffApp({ lifecycleTick: false });
// biome-ignore lint/suspicious/noExplicitAny: the stand-in is plain JavaScript
let mock: any;
let stripe: StripeClient;
let proxy: Server;
/** What happens to a request to Stripe; `down`: it is not taken. */
let watch: (method: string, path: string) => 'down' | undefined | Promise<'down' | undefined>;
/** Every request to Stripe that changes something. */
let asked: string[] = [];

const bodyOf = async (req: IncomingMessage) => {
  let text = '';
  for await (const part of req) text += part;
  return text;
};

beforeAll(async () => {
  stores = stubStores();
  mock = await startStripeMock({ port: 0 });
  proxy = createServer(async (req, res) => {
    const body = await bodyOf(req);
    const [method, path] = [req.method ?? '', req.url ?? ''];
    const json = { 'content-type': 'application/json' };
    if ((await watch(method, path)) === 'down') {
      res.writeHead(500, json);
      return res.end(JSON.stringify({ error: { type: 'api_error', message: 'down' } }));
    }
    if (method !== 'GET') asked.push(`${method} ${path}`);
    const { host: _host, connection: _connection, ...headers } = req.headers;
    const real = await fetch(`${mock.url}${path}`, {
      method,
      headers: headers as Record<string, string>,
      ...(method === 'GET' ? {} : { body }),
    });
    res.writeHead(real.status, json);
    res.end(await real.text());
  });
  await new Promise<void>((done) => proxy.listen(0, '127.0.0.1', done));
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`);
  stripe = createStripeClient({ mockUrl: mock.url });
  owner = await signInStaff('owner');
}, 60_000);
beforeEach(() => {
  watch = () => undefined;
  asked = [];
  says.documents.clear();
  says.rows = 0;
  says.fails.clear();
  says.lost.clear();
  says.away.clear();
  says.blips = 0;
});
afterAll(async () => {
  await sql('delete from platform.tenant_operations where tenant_id = any($1::uuid[])', [made]);
  await new Promise((done) => proxy?.close(done));
  await mock?.close();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

interface World {
  id: string;
  opId: string;
  /** The time of the tick. */
  now: number;
  /** Since when it is gone, as the database says it to the microsecond. */
  goneAt: string;
}
/** A workspace that is shut since 100 days, with a stored file, and its deletion that may run now. */
async function shut(): Promise<World> {
  const { tenantId: id } = await newTenant('enl', 'active');
  made.push(id);
  await storeTenantFile(stores.objects, id, 'bytes');
  await endedSince(id, 100);
  const opId = await deletionToldOf(id);
  const now = await standing(id);
  expect(now).toMatchObject({ status: 'active', closed_at: null, state: 'shut' });
  return { id, opId, now: Date.now(), goneAt: String(now?.gone_at) };
}

/**
 * Runs the deletion until it ends or waits, two hours later than the last time; `behindMs`: how far the
 * database's clock is behind the tick's.
 */
async function go(w: World, options: DeleteRunnerOptions = {}, maxRuns = 200, behindMs = 0) {
  w.now += 2 * HOUR;
  const { state } = await quietly(() =>
    runToEnd(w.opId, {
      runner: createDeleteRunner({ onlyTables: ['file_objects'], revenue: false, ...options }),
      base: new Date(w.now),
      databaseNow: async () => new Date(w.now - behindMs),
      maxRuns,
    }),
  );
  return state;
}
/** One tick of the lifecycle for this workspace alone, `ms` after the last time. */
const tick = (w: World, ms: number) => {
  w.now += ms;
  return quietly(() =>
    runLifecycleTick({
      budgetMs: 60_000,
      now: new Date(w.now),
      seams: {
        cursorPrefix: unique('enl'),
        tenantIds: [w.id],
        runners: { delete: createDeleteRunner({ revenue: false }) },
        perTick: [],
        hourly: {},
      },
    }),
  );
};

const attemptsOf = async (w: World) =>
  (
    await sql<{ attempts: number }>(
      'select attempts from platform.tenant_operations where id = $1::uuid',
      [w.opId],
    )
  )[0]?.attempts;
const row = async (w: World) => {
  const found = await operationRow(w.opId);
  if (!found) throw new Error('no operation');
  return found;
};
/** Every row and file of the workspace is there, and its database takes writes. */
async function expectWhole(w: World) {
  expect(existsSync(join(stores.objectsDir, 't', w.id))).toBe(true);
  expect((await rowCounts('tenant', w.id, ['file_objects'])).file_objects).toBe(1);
  expect(await platformCount('platform.tenants where id = $1::uuid', w.id)).toBe(1);
  const hosted = await inTenant(w.id, (q) =>
    q('select state from hosting.tenants where tenant_id = $1', [w.id]),
  );
  expect(hosted[0]?.state ?? 'active').toBe('active');
}
/** It ended because somebody paid: open again, and everything is there. */
async function expectKept(w: World) {
  expect(await row(w)).toMatchObject({ state: 'cancelled', error_code: 'not_closed' });
  expect(await standing(w.id)).toMatchObject({
    status: 'active',
    closed_at: null,
    gone_at: null,
    state: 'active',
  });
  await expectWhole(w);
}
async function expectGone(w: World) {
  expect(await row(w)).toMatchObject({ state: 'done', error_code: null });
  expect(await platformCount('platform.tenants where id = $1::uuid', w.id)).toBe(0);
  expect(existsSync(join(stores.objectsDir, 't', w.id))).toBe(false);
}
/** It waits an hour for what becomes of the payment page, and is as it was. */
async function expectWaits(w: World) {
  const { state, error_code, not_before, cursor } = await row(w);
  expect({ state, error_code }).toEqual({ state: 'queued', error_code: null });
  const wait = not_before.getTime() - w.now;
  expect(wait).toBeGreaterThanOrEqual(DELETE_PAGE_WAIT_MS);
  expect(wait).toBeLessThan(DELETE_PAGE_WAIT_MS + 10 * 60_000);
  expect(typeof cursor.pageSince).toBe('string');
  await expectGivenBack(w.id, w.opId);
  await expectWhole(w);
}
const buy = (w: World) => saveSubscription(w.id, unique('sub_'), 'active');

/** A payment page of the workspace at Stripe, stored as the one it was sent to. */
async function page(w: World): Promise<string> {
  const [price] = (await stripe.prices.list({ lookup_keys: ['standard'] })).data;
  const metadata = { tenantId: w.id };
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price: String(price?.id), quantity: 1 }],
    customer_email: `${unique('pay')}@example.test`,
    success_url: 'https://app.erp.test/done',
    cancel_url: 'https://app.erp.test/no',
    metadata,
    subscription_data: { metadata },
  });
  const api = platformApi('admin');
  const { version } = await api.billing_checkout_session(w.id);
  expect(await api.billing_checkout_store(w.id, version, session.id, 'a'.repeat(64))).toBe(true);
  return session.id;
}
const sessionOf = (id: string) => mock.state.sessions.get(id);
/** Pays the page; the id of the subscription at Stripe. Its events go nowhere. */
async function pay(id: string): Promise<string> {
  await mock.pay(id);
  return String(sessionOf(id).subscription);
}
const payable = (w: World): string[] =>
  [...mock.state.sessions.values()]
    .filter((s) => s.metadata?.tenantId === w.id && s.status === 'open')
    .map((s) => s.id);

/** Stops (a throw) the first time `phase` comes next, after `then`. */
const stopAt = (phase: DeletePhase, then: () => Promise<unknown>): DeleteRunnerOptions => {
  let stopped = false;
  return {
    async afterPhase(next) {
      if (next !== phase || stopped) return;
      stopped = true;
      await then();
      throw new Error(`test stop before ${next}`);
    },
  };
};
/** Once: what happens right after the line, and the death right after the closing is taken back. */
const found = (then: () => unknown) => {
  const seen = { lines: 0, deaths: 0 };
  const options: DeleteRunnerOptions = {
    async afterLine() {
      seen.lines += 1;
      if (seen.lines === 1) await then();
    },
    afterGivenBack() {
      seen.deaths += 1;
      if (seen.deaths === 1) throw new Error('test death');
    },
  };
  return { seen, options };
};

describe('nobody came back', () => {
  it('it is closed at the line, since when it is gone, and deleted; nothing is asked of Stripe', async () => {
    const w = await shut();
    await go(w, {
      async afterPhase(next) {
        // Until the line it is as open as before.
        if (next === 'purge' || next === 'platform') return;
        expect(await standing(w.id)).toMatchObject({ status: 'active', gone_at: w.goneAt });
      },
      async afterLine() {
        expect(await standing(w.id)).toMatchObject({ status: 'closed', closed_at: w.goneAt });
        expect((await row(w)).cursor).toMatchObject({ closedHere: { closings: 0 } });
      },
    });
    await expectGone(w);
    expect(asked).toEqual([]);
    const [certificate] = await sql<{ same: boolean }>(
      `select closed_at = date_trunc('milliseconds', $2::text::timestamptz) as same
         from platform.deletion_certificates where tenant_id = $1::uuid`,
      [w.id, w.goneAt],
    );
    expect(certificate?.same).toBe(true);
  });

  it('a runner that dies between the closing and the first removal: the next one goes on, once', async () => {
    const w = await shut();
    let lines = 0;
    await go(
      w,
      {
        afterLine() {
          lines += 1;
          throw new Error('test death');
        },
      },
      1,
    );
    expect(await standing(w.id)).toMatchObject({ status: 'closed', closed_at: w.goneAt });
    await expectWhole(w);
    await go(w, {
      afterLine: () => {
        lines += 1;
      },
    });
    await expectGone(w);
    expect(lines).toBe(1);
  });

  it('a subscription left unpaid is not touched before the line, and cancelled with the end of its rows', async () => {
    const w = await shut();
    const left = await pay(await page(w));
    await sql(
      `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status, period_end)
       values (gen_random_uuid(), 'standard', $1::uuid, $2, 'unpaid', now() - interval '99 days')`,
      [w.id, left],
    );
    mock.state.subscriptions.get(left).status = 'unpaid';
    await go(w, { afterLine: () => expect(asked).toEqual([]) });
    await expectGone(w);
    expect(mock.state.subscriptions.get(left).status).toBe('canceled');
  });

  it('nobody is told that it was closed while it goes', async () => {
    const w = await shut();
    const told: unknown[] = [];
    await go(w, {
      async afterLine() {
        // What the sweep of the minute would claim now; nothing of it stays.
        await withConn('migrator', 'platform', async (c) => {
          await c.query('begin');
          try {
            await c.query('select platform_api.billing_advance(100000)');
            const closed = async () =>
              (
                await c.query<{ tenant_id: string; kind: string }>(
                  'select tenant_id::text as tenant_id, kind from platform_api.billing_notices_claim(100000)',
                )
              ).filter((r) => r.tenant_id === w.id && r.kind === 'closed').length;
            told.push(await closed());
            // It is the mark that keeps it back: without it he would be told.
            await c.query(
              `update platform.tenant_operations set cursor = cursor - 'removalStartedAt' where id = $1::uuid`,
              [w.opId],
            );
            told.push(await closed());
          } finally {
            await c.query('rollback');
          }
        });
      },
    });
    expect(told).toEqual([0, 1]);
    await expectGone(w);
  });
});

describe('somebody paid', () => {
  it('before the deletion ran', async () => {
    const w = await shut();
    await buy(w);
    await go(w);
    await expectKept(w);
  });

  it.each(['retain', 'documents', 'objects'] as const)('before %s', async (phase) => {
    const w = await shut();
    await go(
      w,
      stopAt(phase, () => buy(w)),
    );
    await expectKept(w);
  });

  it('a purchase that is saved between the closing and the first removal', async () => {
    const w = await shut();
    const { options, seen } = found(() => buy(w));
    // It dies right after it gave the workspace back: that is done already, mark and closing in one act.
    expect(await go(w, options, 1)).toBe('running');
    expect(await standing(w.id)).toMatchObject({ status: 'active', closed_at: null });
    expect((await row(w)).cursor.removalStartedAt).toBeNull();
    expect((await row(w)).cursor).not.toHaveProperty('closedHere');
    await go(w, options);
    await expectKept(w);
    expect(seen).toEqual({ lines: 1, deaths: 1 });
  });

  it('a purchase that is being saved at that moment is waited for', async () => {
    const w = await shut();
    let done: Promise<unknown> = Promise.resolve();
    await go(w, {
      async afterLine() {
        await new Promise<void>((saving, failed) => {
          done = withConn('migrator', 'platform', async (c) => {
            const [me] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
            await c.query('begin');
            await saveSubscription(w.id, unique('sub_'), 'active', (t, p) => c.query(t, p));
            saving();
            await waiterFor(me?.pid as number);
            await c.query('commit');
          });
          done.catch(failed);
        });
      },
    });
    await done;
    await expectKept(w);
  });
});

describe('a closed workspace with a subscription left unpaid that nobody had heard of', () => {
  it('its deletion ends that subscription, and does not put itself off by the 14 days this gives', async () => {
    const { tenantId: id } = await newTenant('enu', 'active');
    made.push(id);
    await storeTenantFile(stores.objects, id, 'bytes');
    const left = unique('sub_');
    await sql(
      `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status, period_end)
       values (gen_random_uuid(), 'standard', $1::uuid, $2, 'unpaid', now() - interval '80 days')`,
      [id, left],
    );
    // Its last invoice that was paid: what the rule counts from.
    await sql(
      `insert into platform.billing_end_checks (stripe_subscription_id, paid_until)
       values ($1, now() - interval '110 days')
       on conflict (stripe_subscription_id) do update set paid_until = excluded.paid_until`,
      [left],
    );
    await sql(
      `update platform.tenants set status = 'closed', closed_at = now() - interval '100 days' where id = $1::uuid`,
      [id],
    );
    const opId = await deletionToldOf(id);
    // (`go` adds two hours: the deletion begins now, for the hold is written by the database's clock.)
    const now = Date.now() - 2 * HOUR;
    const w: World = { id, opId, now, goneAt: String((await standing(id))?.gone_at) };
    const dayOf = async () =>
      (
        await sql<{ day: string; hold: string | null }>(
          `select e.delete_at::text as day, b.end_hold_until::text as hold
             from platform_api.workspace_end($1::uuid) e
             left join platform.tenant_billing b on b.tenant_id = $1::uuid`,
          [id],
        )
      )[0];
    const before = await dayOf();
    expect(before?.hold).toBeNull();
    let after: typeof before;
    await go(w, {
      // Stripe's event of the end comes while the deletion goes on.
      async afterPhase(next) {
        if (next !== 'retain') return;
        const now = new Date().toISOString();
        const period = (days: number) => new Date(Date.now() - days * 24 * HOUR).toISOString();
        await saveSubscription(id, left, 'canceled', sql, {
          period_start: period(110),
          period_end: period(80),
          canceled_at: now,
          ended_at: now,
        });
        after = await dayOf();
      },
    });
    expect(after?.hold).toEqual(expect.any(String));
    expect(after?.day).toBe(before?.day);
    await expectGone(w);
  });
});

/** Stripe's own state of it is `status`; our row says `unpaid`. */
const withLeft = async (status: string) => {
  const w = await shut();
  const left = await pay(await page(w));
  await sql(
    `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status, period_end)
     values (gen_random_uuid(), 'standard', $1::uuid, $2, 'unpaid', now() - interval '99 days')`,
    [w.id, left],
  );
  mock.state.subscriptions.get(left).status = status;
  // Gone since the period of that one.
  w.goneAt = String((await standing(w.id))?.gone_at);
  return { w, left };
};

describe('a subscription left unpaid whose debt was paid, and the event is not here', () => {
  it('Stripe is asked at the line: it runs, so nothing is deleted', async () => {
    const { w, left } = await withLeft('active');
    await go(w);
    await expectKept(w);
    expect(asked).toEqual([]);
    expect(mock.state.subscriptions.get(left).status).toBe('active');
  });

  it('Stripe does not say: it waits, and goes on once it says that it is still unpaid', async () => {
    const { w, left } = await withLeft('unpaid');
    watch = (method, path) =>
      method === 'GET' && path.startsWith(`/v1/subscriptions/${left}`) ? 'down' : undefined;
    await go(w);
    await expectWaits(w);
    watch = () => undefined;
    await go(w);
    await expectGone(w);
  });
});

describe('what is left at Stripe, once the data is gone', () => {
  /** A name of its own, which the deletion holds for; taken off again by `gone`. */
  const named = async (w: World) => {
    const hostname = `${unique('left')}.example.test`;
    await sql(
      `insert into platform.tenant_domains (hostname, tenant_id, kind, status, requested_at)
       values ($1, $2::uuid, 'custom', 'active', now())`,
      [hostname, w.id],
    );
    return () => sql('delete from platform.tenant_domains where hostname = $1', [hostname]);
  };
  const stateOf = (left: string) => mock.state.subscriptions.get(left).status;
  const cancels = (left: string) =>
    asked.filter((line) => line.startsWith(`DELETE /v1/subscriptions/${left}`)).length;
  const refuseToEnd = (left: string) => {
    watch = (method, path) =>
      method === 'DELETE' && path.startsWith(`/v1/subscriptions/${left}`) ? 'down' : undefined;
  };
  /** Its rows are gone, the deletion runs on, and nothing was given back. */
  const expectHolds = async (w: World, progress: Record<string, unknown>) => {
    const op = await row(w);
    expect(op).toMatchObject({ state: 'running', error_code: null });
    expect(op.progress).toMatchObject({ removalStartedAt: expect.any(String), ...progress });
    expect((await rowCounts('tenant', w.id, ['file_objects'])).file_objects).toBe(0);
    expect((await standing(w.id))?.status).toBe('closed');
  };
  const expectCertified = async (w: World, left: string) => {
    await expectGone(w);
    const [certificate] = await sql<{ ids: string[] }>(
      `select stripe->'subscriptionIds' as ids from platform.deletion_certificates
        where tenant_id = $1::uuid`,
      [w.id],
    );
    expect(certificate?.ids).toContain(left);
    expect(certificate?.ids).toHaveLength(2);
  };

  it('is cancelled after the rows and before it holds for the names, once', async () => {
    const { w, left } = await withLeft('unpaid');
    const gone = await named(w);
    await go(
      w,
      {
        releaseNames: true,
        async afterPhase(next) {
          if (next === 'platform') expect(stateOf(left)).toBe('unpaid');
        },
      },
      1,
    );
    await expectHolds(w, { phase: 'names', waitingFor: 'names' });
    expect(stateOf(left)).toBe('canceled');
    // The event is not here: our row still says `unpaid`, and Stripe is not asked again for it.
    await go(w, { releaseNames: true }, 3);
    await gone();
    await go(w, { releaseNames: true });
    expect(cancels(left)).toBe(1);
    await expectCertified(w, left);
  });

  it('a stop between the two: the next try cancels it, also in a deletion that holds already', async () => {
    const { w, left } = await withLeft('unpaid');
    const gone = await named(w);
    await go(
      w,
      { releaseNames: true, ...stopAt('names', async () => expect(stateOf(left)).toBe('unpaid')) },
      1,
    );
    expect(stateOf(left)).toBe('unpaid');
    // As one of an earlier release left it: it holds for the names and never asked Stripe.
    await sql(
      `update platform.tenant_operations
          set cursor = cursor || jsonb_build_object('waiting', jsonb_build_object(
                'for', 'names', 'names', '[]'::jsonb, 'since', to_jsonb(now()))),
              error_code = null, attempts = 0, lease_until = null
        where id = $1::uuid`,
      [w.opId],
    );
    await go(w, { releaseNames: true }, 1);
    await expectHolds(w, { phase: 'names', waitingFor: 'names' });
    expect(stateOf(left)).toBe('canceled');
    await gone();
    await go(w, { releaseNames: true });
    await expectCertified(w, left);
  });

  it('Stripe ended it and the answer is lost before it is saved: the next try finds it ended and goes on', async () => {
    const { w, left } = await withLeft('unpaid');
    // As a process that dies between Stripe's answer and the save leaves it: ended there, and not noted here.
    watch = (method, path) => {
      if (method !== 'DELETE' || !path.startsWith(`/v1/subscriptions/${left}`)) return undefined;
      Object.assign(mock.state.subscriptions.get(left), {
        status: 'canceled',
        ended_at: Math.floor(Date.now() / 1000),
      });
      return 'down';
    };
    await go(w, {}, 2);
    await expectHolds(w, { phase: 'platform', stripeSubscriptionId: left });
    expect((await row(w)).cursor).not.toHaveProperty('stripeEnded');
    expect(stateOf(left)).toBe('canceled');
    // Asked once more, Stripe refuses what is ended already: that is no refusal to the deletion.
    watch = () => undefined;
    await go(w);
    expect(cancels(left)).toBe(1);
    await expectCertified(w, left);
    expect((await row(w)).progress).not.toHaveProperty('stripeSince');
  });

  it('Stripe is silent: it holds however often, the names go on leaving, staff hear of it, and it ends', async () => {
    const { w, left } = await withLeft('unpaid');
    const gone = await named(w);
    refuseToEnd(left);
    await go(w, { releaseNames: true }, 12);
    await expectHolds(w, { phase: 'names', waitingFor: 'names', stripeSubscriptionId: left });
    const since = Date.parse(String((await row(w)).progress.stripeSince));
    // The names are gone, Stripe is still silent: it holds all the same, and never fails.
    await gone();
    await go(w, { releaseNames: true }, 12);
    await expectHolds(w, { phase: 'platform', stripeSubscriptionId: left });
    expect(Date.parse(String((await row(w)).progress.stripeSince))).toBe(since);
    expect(stateOf(left)).toBe('unpaid');
    const alarm = (ms: number) =>
      DELETION_SUBSCRIPTION_RULE.evaluate({ now: new Date(since + ms), tenantIds: [w.id] });
    expect(await alarm(6 * HOUR - 60_000)).toEqual([]);
    expect(await alarm(6 * HOUR + 60_000)).toEqual([
      {
        key: `deletion_subscription:${w.id}`,
        subjectId: w.id,
        params: { tenantId: w.id },
      },
    ]);
    watch = () => undefined;
    await go(w, { releaseNames: true });
    expect(stateOf(left)).toBe('canceled');
    await expectCertified(w, left);
    expect((await row(w)).progress).not.toHaveProperty('stripeSince');
    expect(await alarm(6 * HOUR + 60_000)).toEqual([]);
  });

  it('one that Stripe refuses keeps no other from its end', async () => {
    const { w, left } = await withLeft('unpaid');
    const other = await pay(await page(w));
    await sql(
      `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status, period_end)
       values (gen_random_uuid(), 'standard', $1::uuid, $2, 'unpaid', now() - interval '99 days')`,
      [w.id, other],
    );
    mock.state.subscriptions.get(other).status = 'unpaid';
    refuseToEnd(left);
    await go(w, {}, 2);
    await expectHolds(w, { phase: 'platform', stripeSubscriptionId: left });
    expect([stateOf(left), stateOf(other)]).toEqual(['unpaid', 'canceled']);
    watch = () => undefined;
    await go(w);
    await expectGone(w);
    expect([cancels(left), cancels(other)]).toEqual([1, 1]);
  });

  it('without cancelling nothing is asked of Stripe, and it ends', async () => {
    const { w, left } = await withLeft('unpaid');
    asked = [];
    await go(w, { cancelSubscriptions: false });
    await expectCertified(w, left);
    expect(asked).toEqual([]);
    expect(stateOf(left)).toBe('unpaid');
  });
});

describe('a debt paid while the tries go on past the line, and the event is not here', () => {
  const silent = (left: string) => {
    watch = (method, path) =>
      method === 'GET' && path.startsWith(`/v1/subscriptions/${left}`) ? 'down' : undefined;
  };
  /** One left `unpaid`, whose deletion came to its line and no further: `then` is what stopped it there. */
  const stopped = async (then: (w: World) => void) => {
    const { w, left } = await withLeft('unpaid');
    await go(w, { afterLine: () => then(w) }, 1);
    expect(await row(w)).toMatchObject({ state: 'running' });
    expect(await standing(w.id)).toMatchObject({ status: 'closed', closed_at: w.goneAt });
    expect((await row(w)).cursor.removalStartedAt).toEqual(expect.any(String));
    return { w, left };
  };
  const paid = (left: string) => {
    mock.state.subscriptions.get(left).status = 'active';
  };
  const died = () => {
    throw new Error('test death');
  };

  it.each<[string, (w: World) => void]>([
    ['its database is away, and still is', (w) => void says.away.add(w.id)],
    ['the process died', died],
  ])('%s: the next try asks Stripe again, and gives it back', async (_what, then) => {
    const { w, left } = await stopped(then);
    paid(left);
    await go(w);
    await expectKept(w);
    expect((await row(w)).cursor.removalStartedAt).toBeNull();
    expect((await row(w)).cursor).not.toHaveProperty('closedHere');
    expect(asked).toEqual([]);
    expect(mock.state.subscriptions.get(left).status).toBe('active');
  });

  it('nobody paid: the next try asks, and goes on', async () => {
    const { w, left } = await stopped(died);
    let questions = 0;
    watch = (method, path) => {
      if (method === 'GET' && path.startsWith(`/v1/subscriptions/${left}`)) questions += 1;
      return undefined;
    };
    await go(w, {
      afterPhase(next) {
        if (next === 'purge') expect(questions).toBe(1);
      },
    });
    await expectGone(w);
  });

  it('Stripe is silent: it waits, open, however often, and goes on when it answers', async () => {
    const { w, left } = await stopped((one) => void says.away.add(one.id));
    silent(left);
    for (let n = 0; n < 7; n += 1) {
      await go(w);
      await expectWaits(w);
      expect(await attemptsOf(w)).toBe(0);
    }
    expect((await standing(w.id))?.gone_at).toBe(w.goneAt);
    says.away.clear();
    watch = () => undefined;
    await go(w);
    await expectGone(w);
  });

  it('its switch goes off while it waits: the workspace is not left closed', async () => {
    const { w, left } = await stopped(died);
    silent(left);
    await go(w);
    await sql(
      `update platform.tenant_overrides set features = features - 'lifecycle.auto_delete' where tenant_id = $1::uuid`,
      [w.id],
    );
    watch = () => undefined;
    expect(await go(w)).toBe('queued');
    await expectGivenBack(w.id, w.opId);
    await expectWhole(w);
  });

  it('silent, and its database is closed for good: no try is used up, and it stays closed until Stripe answers', async () => {
    for (const status of ['unpaid', 'active']) {
      const { w, left } = await stopped((one) => void says.lost.add(one.id));
      silent(left);
      w.now += 2 * HOUR;
      for (let n = 0; n < 14; n += 1) {
        // From the seventh on nobody can say either whether it is.
        if (n === 7) says.away.add(w.id);
        const { operation } = await tick(w, 60_000);
        expect(operation).toEqual({ kind: 'delete', outcome: 'more' });
        expect(await attemptsOf(w)).toBe(0);
      }
      expect(await standing(w.id)).toMatchObject({ status: 'closed', closed_at: w.goneAt });
      says.away.clear();
      watch = () => undefined;
      mock.state.subscriptions.get(left).status = status;
      await go(w);
      if (status === 'unpaid') {
        await expectGone(w);
        continue;
      }
      expect(await row(w)).toMatchObject({
        state: 'failed',
        error_code: 'not_closed_for_deletion',
      });
      expect(await standing(w.id)).toMatchObject({ status: 'active', state: 'active' });
      expect((await row(w)).cursor.removalStartedAt).toBeNull();
    }
  });

  it('silent, and the closing of its database did not last: it waits open', async () => {
    const { w, left } = await stopped((one) => void says.lost.add(one.id));
    await inTenant(w.id, (q) => q(`select hosting.set_state($1::uuid, 'active', null)`, [w.id]));
    silent(left);
    await go(w);
    await expectWaits(w);
    expect((await row(w)).cursor).not.toHaveProperty('sealedAt');
  });
});

describe('what staff do and read beside the line', () => {
  /** The audit rows of the line itself, in order: a closing by staff is another action. */
  const noted = async (w: World) =>
    (
      await sql<{ action: string }>(
        `select action from platform.staff_audit
          where target = 'tenant:' || $1::text and staff_id is null and action like 'lifecycle.%'
          order by at, id`,
        [w.id],
      )
    ).map((r) => r.action);
  const ahead = () => new Date(Date.now() + 20 * 24 * HOUR).toISOString();
  const dated = (w: World) =>
    [
      ['overrides.setStage', { tenantId: w.id, shutUntil: ahead(), reason: 'asked for' }],
      ['overrides.setGrace', { tenantId: w.id, shutUntil: ahead() }],
      ['overrides.setGrace', { tenantId: w.id, graceUntil: ahead() }],
    ] as const;

  it('a later end given after the line is refused, and nothing is saved', async () => {
    const w = await shut();
    const seen: unknown[] = [];
    await go(w, {
      async afterLine() {
        for (const [procedure, input] of dated(w)) {
          const res = await app.call(procedure, input, owner.cookie);
          seen.push([res.status, res.data]);
        }
        // What is no date is saved as ever.
        const days = await app.call(
          'overrides.setGrace',
          { tenantId: w.id, shutDays: 40 },
          owner.cookie,
        );
        expect(days.status).toBe(200);
      },
    });
    const refused = (path: string) => [
      422,
      expect.objectContaining({ data: { issues: [{ path, code: 'deletion_started' }] } }),
    ];
    expect(seen).toEqual([refused('shutUntil'), refused('shutUntil'), refused('graceUntil')]);
    await expectGone(w);
    expect(await noted(w)).toEqual(['lifecycle.line_closed', 'lifecycle.delete']);
  });

  it('before the line, and once the workspace is given back, it is taken; both turns are noted', async () => {
    const w = await shut();
    await go(w, { afterLine: () => void says.away.add(w.id) });
    says.away.clear();
    expect(await standing(w.id)).toMatchObject({ status: 'active', state: 'shut' });
    expect(await noted(w)).toEqual(['lifecycle.line_closed', 'lifecycle.given_back']);
    const [[procedure, input]] = dated(w);
    expect((await app.call(procedure, input, owner.cookie)).status).toBe(200);
    expect(await standing(w.id)).toMatchObject({ status: 'active', state: 'active' });
  });
});

describe('its tries are used up at the line', () => {
  it('the platform database fails when it is given back: that is tried until it went through', async () => {
    const w = await shut();
    await go(w, {
      afterLine() {
        says.away.add(w.id);
        says.blips = 2;
      },
    });
    expect(await row(w)).toMatchObject({ state: 'failed' });
    expect(says.blips).toBe(1);
    expect(await standing(w.id)).toMatchObject({ status: 'closed' });
    // Its files are let go of all the same, though one of them cannot be.
    const key = `retained/${w.id}/audit/2026-01-deletion-${w.opId}.jsonl.gz`;
    const pending = join(stores.opsDir, `${key}.pending`);
    mkdirSync(dirname(pending), { recursive: true });
    writeFileSync(pending, 'a piece');
    await sql(
      `update platform.tenant_operations
          set cursor = cursor || jsonb_build_object('retain', jsonb_build_object('file', jsonb_build_object('key', 'no key')),
                                                    'purge', jsonb_build_object('tail', jsonb_build_object('file', jsonb_build_object('key', $2::text))))
        where id = $1::uuid`,
      [w.opId, key],
    );
    expect((await tick(w, HOUR)).cleanup).toEqual({ kind: 'delete' });
    expect(says.blips).toBe(0);
    expect(existsSync(pending)).toBe(false);
    expect(await standing(w.id)).toMatchObject({ status: 'closed' });
    expect((await tick(w, HOUR)).cleanup).toEqual({ kind: 'delete' });
    expect(await standing(w.id)).toMatchObject({
      status: 'active',
      closed_at: null,
      gone_at: w.goneAt,
      state: 'shut',
    });
    // Done, so never again; and once more by hand changes nothing, not even for one that staff closed since.
    expect((await tick(w, HOUR)).cleanup).toBeNull();
    await sql(
      `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
      [w.id],
    );
    const op = await getOperation(w.opId);
    await createDeleteRunner()
      .cleanup(op as NonNullable<typeof op>)
      .catch(() => undefined);
    expect(await standing(w.id)).toMatchObject({ status: 'closed' });
  });

  it('its database was away all the time: failed, and the workspace is given back to its people', async () => {
    const w = await shut();
    await go(w, { afterLine: () => void says.away.add(w.id) });
    expect(await row(w)).toMatchObject({ state: 'failed' });
    says.away.clear();
    expect(await standing(w.id)).toMatchObject({
      status: 'active',
      closed_at: null,
      gone_at: w.goneAt,
      state: 'shut',
    });
    const { cursor, progress } = await row(w);
    expect(cursor).not.toHaveProperty('closedHere');
    expect(cursor).not.toHaveProperty('removalStartedAt');
    expect(progress).not.toHaveProperty('removalStartedAt');
    await expectWhole(w);
    expect((await checkout(w)).url).toMatch(/^http/);
  });

  it('its database may have been closed for good: it stays closed', async () => {
    const w = await shut();
    await go(
      w,
      {
        afterLine: () => void says.lost.add(w.id),
      },
      1,
    );
    says.away.add(w.id);
    await go(w);
    expect(await row(w)).toMatchObject({ state: 'failed' });
    expect((await row(w)).cursor).toMatchObject({ sealedAt: expect.any(String) });
    expect((await row(w)).cursor.removalStartedAt).toEqual(expect.any(String));
    expect(await standing(w.id)).toMatchObject({ status: 'closed', closed_at: w.goneAt });
  });

  it('staff closed it meanwhile: it stays closed, without the mark', async () => {
    const w = await shut();
    await go(w, {
      async afterLine() {
        const res = await app.call('tenants.close', { tenantId: w.id }, owner.cookie);
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        says.away.add(w.id);
      },
    });
    expect(await row(w)).toMatchObject({ state: 'failed' });
    expect((await row(w)).cursor).not.toHaveProperty('removalStartedAt');
    expect(await standing(w.id)).toMatchObject({ status: 'closed', closed_at: w.goneAt });
  });
});

describe('the deletion after one that closed it and failed, its database maybe closed for good', () => {
  /** One left `unpaid`; the first deletion is over, the second was told. */
  const again = async () => {
    const { w, left } = await withLeft('unpaid');
    await go(w, { afterLine: () => void says.lost.add(w.id) }, 1);
    says.away.add(w.id);
    await go(w);
    expect(await row(w)).toMatchObject({ state: 'failed' });
    expect((await row(w)).cursor).toMatchObject({ closedHere: {}, sealedAt: expect.any(String) });
    says.away.clear();
    says.lost.clear();
    expect(asked).toEqual([]);
    w.opId = await deletionToldOf(w.id);
    return { w, left };
  };
  const nothingGone = async (w: World, left: string) => {
    expect(await standing(w.id)).toMatchObject({ status: 'closed', closed_at: w.goneAt });
    expect((await rowCounts('tenant', w.id, ['file_objects'])).file_objects).toBe(1);
    expect(asked).toEqual([]);
    expect(mock.state.subscriptions.get(left).status).not.toBe('canceled');
  };

  it('its debt was paid, and the event is not here: nothing is cancelled and nothing deleted', async () => {
    const { w, left } = await again();
    mock.state.subscriptions.get(left).status = 'active';
    await go(w);
    expect(await row(w)).toMatchObject({ state: 'cancelled', error_code: 'extended' });
    await nothingGone(w, left);
    const [saved] = await sql<{ status: string }>(
      'select status from auth.subscription where stripe_subscription_id = $1',
      [left],
    );
    expect(saved?.status).toBe('active');
  });

  it('Stripe is silent: it waits; nobody paid: it goes on', async () => {
    const { w, left } = await again();
    watch = (method, path) =>
      method === 'GET' && path.startsWith(`/v1/subscriptions/${left}`) ? 'down' : undefined;
    for (let n = 0; n < 2; n += 1) {
      expect(await go(w)).toBe('queued');
      await nothingGone(w, left);
    }
    watch = () => undefined;
    await go(w);
    await expectGone(w);
  });
});

describe('a phase that this release does not know, of a newer one', () => {
  it.each([
    ['with its mark', true],
    ['without one', false],
  ])(
    '%s: the removal has begun, so nothing is done over and the workspace is never opened again',
    async (_what, mark) => {
      const w = await shut();
      await go(w, { afterLine: () => void says.away.add(w.id) }, 1);
      says.away.clear();
      await sql(
        `update platform.tenant_operations
          set cursor = (cursor ${mark ? '' : "- 'removalStartedAt'"}) || '{"phase": "later", "more": 1}'
        where id = $1::uuid`,
        [w.opId],
      );
      await buy(w);
      await go(w);
      expect(await row(w)).toMatchObject({ state: 'failed', error_code: 'unknown_phase' });
      expect((await row(w)).cursor).toMatchObject({ phase: 'later', more: 1, closedHere: {} });
      expect(await standing(w.id)).toMatchObject({ status: 'closed', closed_at: w.goneAt });
      await expectWhole(w);
      expect(await withConn('admin', 'platform', (c) => removalBegun(w.id, c))).toBe(true);
      const [closed] = await sql<{ at: Date }>(
        'select closed_at as at from platform.tenants where id = $1::uuid',
        [w.id],
      );
      const input = { tenantId: w.id, reason: 'asked', expectedClosedAt: closed?.at.toISOString() };
      const res = await app.call('tenants.reopen', input, owner.cookie);
      expect(res.status, JSON.stringify(res.data)).toBe(409);
      expect(res.data).toMatchObject({ data: { reason: 'deletion_started' } });
      expect(await standing(w.id)).toMatchObject({ status: 'closed' });
    },
  );
});

describe('two faults at once', () => {
  it('somebody paid after a try that closed the database for good and died: open again, and staff hear of it', async () => {
    const w = await shut();
    await go(w, { afterLine: () => void says.lost.add(w.id) }, 1);
    expect(await standing(w.id)).toMatchObject({ status: 'closed' });
    await buy(w);
    await go(w);
    expect(await row(w)).toMatchObject({ state: 'failed', error_code: 'not_closed_for_deletion' });
    expect(await standing(w.id)).toMatchObject({ status: 'active', state: 'active' });
    expect((await row(w)).cursor.removalStartedAt).toBeNull();
    expect((await rowCounts('tenant', w.id, ['file_objects'])).file_objects).toBe(1);
  });

  it('a move holds its database closed: given back, and the deletion ends', async () => {
    const w = await shut();
    await inTenant(w.id, (q) => q(`select hosting.set_state($1::uuid, 'read_only', null)`, [w.id]));
    await go(w);
    expect(await row(w)).toMatchObject({ state: 'failed', error_code: 'not_closed_for_deletion' });
    await expectGivenBack(w.id, w.opId);
  });
});

describe('the payment page', () => {
  it('open at the line: expired first, then it is deleted', async () => {
    const w = await shut();
    const id = await page(w);
    await go(w, {
      afterLine: () => expect(sessionOf(id).status).toBe('expired'),
    });
    await expectGone(w);
    expect(asked).toEqual([`POST /v1/checkout/sessions/${id}/expire`]);
  });

  it('another page is made while the first is expired: that one is expired too', async () => {
    const w = await shut();
    const first = await page(w);
    let second = '';
    watch = async (_method, path) => {
      if (!second && path.endsWith('/expire')) second = await page(w);
      return undefined;
    };
    await go(w);
    await expectGone(w);
    expect([first, second].map((id) => sessionOf(id).status)).toEqual(['expired', 'expired']);
    expect(payable(w)).toEqual([]);
  });

  it('paid, and its event is not here: it waits, and ends when the event comes', async () => {
    const w = await shut();
    const bought = await pay(await page(w));
    await go(w);
    await expectWaits(w);
    await saveSubscription(w.id, bought, 'active');
    await go(w);
    await expectKept(w);
    expect(asked).toEqual([]);
  });

  it('paid, and its event never comes: the payment is attached from here, and nothing is deleted', async () => {
    const w = await shut();
    const bought = await pay(await page(w));
    mock.state.subscriptions.get(bought).created -= 3_600;
    await go(w);
    await expectKept(w);
  });

  it('a first payment on its way: it waits, and is deleted when it never came', async () => {
    const w = await shut();
    const bought = await pay(await page(w));
    await saveSubscription(w.id, bought, 'incomplete');
    mock.state.subscriptions.get(bought).status = 'incomplete';
    await go(w);
    await expectWaits(w);
    mock.state.subscriptions.get(bought).status = 'incomplete_expired';
    await go(w);
    await expectGone(w);
  });

  it('the old, paid one of its first purchase: it goes on', async () => {
    const w = await shut();
    const bought = await pay(await page(w));
    await sql(
      `update auth.subscription set stripe_subscription_id = $2 where reference_id = $1::uuid`,
      [w.id, bought],
    );
    await go(w);
    await expectGone(w);
  });

  it('Stripe is silent: it waits, with the page as it was, and goes on when it answers', async () => {
    const w = await shut();
    const id = await page(w);
    watch = () => 'down';
    await go(w);
    await expectWaits(w);
    const { pageSince } = (await row(w)).cursor;
    await go(w);
    await expectWaits(w);
    expect((await row(w)).cursor.pageSince).toBe(pageSince);
    expect(sessionOf(id).status).toBe('open');
    watch = () => undefined;
    await go(w);
    await expectGone(w);
    expect(sessionOf(id).status).toBe('expired');
  });

  it('the clock of the tick is ahead of the database: after its hour it waits on, and does not end', async () => {
    const w = await shut();
    await page(w);
    watch = () => 'down';
    await go(w);
    watch = () => undefined;
    w.now = (await row(w)).not_before.getTime() - 2 * HOUR;
    await go(w, {}, 200, 60_000);
    expect(await row(w)).toMatchObject({ state: 'queued', error_code: null });
    await expectGivenBack(w.id, w.opId);
    await go(w, {}, 200, 60_000);
    await expectGone(w);
  });

  it('asked for after the closing: no address, and nothing that can be paid is left at Stripe', async () => {
    const w = await shut();
    await page(w);
    const answers: unknown[] = [];
    await go(w, {
      async afterLine() {
        answers.push(await checkout(w).catch((error: unknown) => error));
      },
    });
    expect(answers).toEqual([expect.any(WorkspaceClosedError)]);
    expect(payable(w)).toEqual([]);
    await expectGone(w);
  });
});

/** `billing.checkout` of the workspace, as the procedure calls it. */
const checkout = (w: World) =>
  createTenantCheckout(
    {
      tenantId: w.id,
      planKey: 'standard',
      seats: 1,
      email: `${unique('pay')}@example.test`,
      successUrl: 'https://app.erp.test/done',
      cancelUrl: 'https://app.erp.test/no',
      seatsInUse: async () => 1,
    },
    { stripe, platform: platformApi('admin') },
  );

describe('what is found after the closing gives the workspace back', () => {
  /** What is found, how it is taken away again (null: the deletion ends there), and how it ends. */
  const WAYS: [
    string,
    (w: World) => unknown,
    { state: string; error_code: string | null; lines: number; deaths: number },
  ][] = [
    [
      'the question failed, and its database is proven open',
      (w) => says.fails.add(w.id),
      { state: 'done', error_code: null, lines: 2, deaths: 1 },
    ],
    [
      'a document that was not written',
      (w) => says.documents.set(w.id, 1),
      { state: 'done', error_code: null, lines: 2, deaths: 1 },
    ],
    [
      'documents that change each time',
      (w) => says.documents.set(w.id, 99),
      {
        state: 'failed',
        error_code: 'documents_incomplete',
        lines: DOCUMENT_PASSES,
        deaths: DOCUMENT_PASSES,
      },
    ],
    [
      'a kept row that changed',
      () => {
        says.rows = 1;
      },
      { state: 'done', error_code: null, lines: 2, deaths: 1 },
    ],
    [
      'kept rows that change each time',
      () => {
        says.rows = 99;
      },
      {
        state: 'failed',
        error_code: 'kept_rows_changed',
        lines: KEPT_ROWS_PASSES,
        deaths: KEPT_ROWS_PASSES,
      },
    ],
    [
      'a posted document',
      (w) => plantInvoice(w.id, 'posted'),
      { state: 'cancelled', error_code: 'posted_documents', lines: 1, deaths: 1 },
    ],
  ];

  it.each(WAYS)('%s: in one act, though the runner dies right then', async (_what, then, ends) => {
    const w = await shut();
    const { options, seen } = found(() => then(w));
    expect(await go(w, options, 1)).toBe('running');
    await expectGivenBack(w.id, w.opId);
    expect((await standing(w.id))?.gone_at).toBe(w.goneAt);
    await expectWhole(w);
    // `/billing` sells again.
    expect((await checkout(w)).url).toMatch(/^http/);
    await go(w, options);
    const { state, error_code, lines, deaths } = { ...(await row(w)), ...seen };
    // One that ends at its last pass dies there first, and comes to the line once more.
    expect({ state, error_code }).toEqual({ state: ends.state, error_code: ends.error_code });
    expect(lines).toBeGreaterThanOrEqual(ends.lines);
    expect(deaths).toBeGreaterThanOrEqual(ends.deaths);
    if (state === 'done') return expectGone(w);
    await expectGivenBack(w.id, w.opId);
    await expectWhole(w);
  });

  it('one that staff had closed before stays closed', async () => {
    const w = await shut();
    await sql(
      `update platform.tenants set status = 'closed', closed_at = now() - interval '95 days' where id = $1::uuid`,
      [w.id],
    );
    await go(w, {
      afterLine: async () => void (await plantInvoice(w.id, 'posted')),
    });
    expect(await row(w)).toMatchObject({ state: 'cancelled', error_code: 'posted_documents' });
    expect((await row(w)).cursor.removalStartedAt).toBeNull();
    expect(await standing(w.id)).toMatchObject({ status: 'closed' });
  });

  it('one that staff close while it is closed by the line stays closed', async () => {
    const w = await shut();
    await go(w, {
      async afterLine() {
        const res = await app.call('tenants.close', { tenantId: w.id }, owner.cookie);
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        await plantInvoice(w.id, 'posted');
      },
    });
    expect(await row(w)).toMatchObject({ state: 'cancelled', error_code: 'posted_documents' });
    expect((await row(w)).cursor.removalStartedAt).toBeNull();
    expect(await standing(w.id)).toMatchObject({ status: 'closed', closed_at: w.goneAt });
    await expectWhole(w);
  });
});

describe('staff change its day while the deletion waits at the line', () => {
  const waiting = async () => {
    const w = await shut();
    await page(w);
    watch = () => 'down';
    await go(w);
    await expectWaits(w);
    watch = () => undefined;
    return w;
  };

  it('a date to which it is open again: not_closed', async () => {
    const w = await waiting();
    await sql(
      `update platform.tenant_overrides set shut_until = now() + interval '10 days' where tenant_id = $1::uuid`,
      [w.id],
    );
    await go(w);
    expect(await row(w)).toMatchObject({ state: 'cancelled', error_code: 'not_closed' });
    expect(await standing(w.id)).toMatchObject({ status: 'active', state: 'active' });
    await expectWhole(w);
  });

  it('only the day moved: extended', async () => {
    const w = await waiting();
    await sql(
      `insert into platform.tenant_retention (tenant_id, closed_keep_days, reason, updated_by)
       values ($1::uuid, 200, 'asked', $1::uuid)`,
      [w.id],
    );
    await go(w);
    expect(await row(w)).toMatchObject({ state: 'cancelled', error_code: 'extended' });
    await expectGivenBack(w.id, w.opId);
    await expectWhole(w);
  });
});
