// A deletion waits for the tenant's prepaid advertising money (track TADY, autobuild/SPEC.md Q41.522),
// automatic or of staff: `check` settles it before anything is cancelled at Stripe, the line asks once
// more, and the transaction that ends the writes finds what came in meanwhile. Its books are kept. What
// settling itself does is proven by `packages/server/test/advertising/funds/deletion.test.ts`. The
// process runs as the role of the staff app, Stripe is the stand-in, and the money is real rows of it.
import { closeTenantToChanges, setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { createStripeClient, type StripeClient } from '@erp/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type StripeMock, startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import '../../src/index.ts';
import {
  DELETION_ADVERTISING_RULE,
  DELETION_DUE_RULE,
  DELETION_REFUNDS_RULE,
  DELETION_STUCK_RULE,
} from '../../src/lifecycle/alert-rules.ts';
import {
  createDeleteRunner,
  type DeletePhase,
  type DeleteRunnerOptions,
} from '../../src/lifecycle/delete.ts';
import { DELETE_FUNDS_WAIT_MS } from '../../src/lifecycle/open-funds.ts';
import {
  cancelOperation,
  createOperation,
  deletionRunning,
  keyLostSql,
  type LifecycleRunner,
  pastCheckSql,
} from '../../src/lifecycle/operations.ts';
import { RETAINED_ON_DELETION } from '../../src/lifecycle/retained.ts';
import { runLifecycleTick } from '../../src/lifecycle/tick.ts';
import { eurTenant, fund, stoppedTenant } from '../advertising/support.ts';
import {
  giveBillingUser,
  inTenant,
  operationRow,
  platformCount,
  quietly,
  registered,
  retainedLines,
  runToEnd,
  setAutoDelete,
  setStatus,
  stubStores,
} from './delete-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const DEAD = 'http://127.0.0.1:1';
const TABLES = ['ads_refunds', 'ads_funds', 'ads_charges', 'ads_funding'];
const staffId = newId();

let mock: StripeMock & { pay(sessionId: string): Promise<unknown> };
let stripe: StripeClient;
beforeAll(async () => {
  stubStores();
  mock = (await startStripeMock({ port: 0 })) as typeof mock;
  stripe = createStripeClient({ mockUrl: mock.url });
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', mock.url);
  setDbRole('admin');
}, 60_000);
afterAll(async () => {
  setDbRole('client');
  await mock.close();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const sql = <T extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params));
const control = async (path: string, body: unknown = {}) => {
  const res = await fetch(`${mock.url}${path}`, { method: 'POST', body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`stand-in: ${path} answered ${res.status}`);
  return res.json() as Promise<Record<string, unknown>>;
};

/** An active subscription at the stand-in, on the tenant's row; its id. */
async function subscribe(tenantId: string): Promise<string> {
  const [price] = (await stripe.prices.list({ lookup_keys: ['standard'] })).data;
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price: String(price?.id), quantity: 1 }],
    customer_email: `${newId()}@example.test`,
    success_url: 'https://app.erp.test/done',
    cancel_url: 'https://app.erp.test/no',
  });
  await mock.pay(session.id);
  const { subscription } = await stripe.checkout.sessions.retrieve(session.id);
  await sql(
    `insert into auth.subscription
       (id, plan, reference_id, stripe_customer_id, stripe_subscription_id, status, seats)
     values ($1, 'standard', $2, $3, $4, 'active', 1)`,
    [newId(), tenantId, `cus_${newId()}`, String(subscription)],
  );
  return String(subscription);
}

type Tenant = Awaited<ReturnType<typeof stoppedTenant>> & { subscription: string };
/** A tenant that paid 10,000.00 for advertising and stopped so many days ago. */
async function paidTenant(stoppedDays: number): Promise<Tenant> {
  const tenant = await stoppedTenant(stripe, mock.url, { stoppedDays });
  return { ...tenant, subscription: await subscribe(tenant.tenantId) };
}

interface World {
  t: { tenantId: string };
  opId: string;
  /** The time of both clocks of the deletion. */
  now: Date;
}
type Kind = 'staff' | 'automatic';

/** A deletion of the closed tenant that may run now; an automatic one was told 8 days ago. */
async function deletionOf(t: { tenantId: string }, kind: Kind): Promise<World> {
  const now = new Date();
  if (kind === 'staff') {
    await setStatus(t.tenantId, 'closed');
    const { id: opId } = await createOperation(t.tenantId, 'delete', { requestedBy: staffId });
    return { t, opId, now };
  }
  await sql(
    `update platform.tenants set status = 'closed', closed_at = now() - interval '40 days'
      where id = $1::uuid`,
    [t.tenantId],
  );
  await setAutoDelete(t.tenantId);
  await sql('delete from platform.tenant_billing where tenant_id = $1::uuid', [t.tenantId]);
  await giveBillingUser(t.tenantId);
  const { id: opId } = await createOperation(t.tenantId, 'delete', { reason: 'automatic' });
  await sql(
    `update platform.tenant_operations
        set created_at = now() - interval '10 days', notice_sent_at = now() - interval '8 days',
            not_before = now() - interval '1 day'
      where id = $1::uuid`,
    [opId],
  );
  return { t, opId, now };
}

/** Runs the deletion until it ends or waits; `hours` later than the last time. */
async function go(w: World, options: DeleteRunnerOptions = {}, hours = 2) {
  w.now = new Date(w.now.getTime() + hours * HOUR);
  const { state } = await quietly(() =>
    runToEnd(w.opId, {
      runner: createDeleteRunner({ onlyTables: TABLES, revenue: false, ...options }),
      base: w.now,
      databaseNow: async () => w.now,
    }),
  );
  return state;
}
const row = async (w: World) => {
  const found = await operationRow(w.opId);
  if (!found) throw new Error('no operation');
  return found;
};
const countsOf = (tenantId: string) =>
  inTenant(tenantId, async (q) => {
    const counts: Record<string, number> = {};
    for (const table of TABLES) {
      const [found] = await q(
        `select count(*)::int as n from tenant.${table} where tenant_id = $1`,
        [tenantId],
      );
      counts[table] = Number(found?.n);
    }
    return counts;
  });
const hosted = (tenantId: string) =>
  inTenant(tenantId, async (q) => {
    const [found] = await q('select state from hosting.tenants where tenant_id = $1', [tenantId]);
    return found ? String(found.state) : null;
  });
const statusOf = async ({ subscription }: Tenant) =>
  (await stripe.subscriptions.retrieve(subscription)).status;

/** It waits: queued for an hour later with the reason, not failed, and nothing is removed. */
async function expectWaits(w: World, reason: string) {
  const { state, error_code, not_before, progress, cursor } = await row(w);
  expect({ state, error_code }).toEqual({ state: 'queued', error_code: null });
  const wait = not_before.getTime() - w.now.getTime();
  expect(wait).toBeGreaterThanOrEqual(DELETE_FUNDS_WAIT_MS);
  expect(wait).toBeLessThan(DELETE_FUNDS_WAIT_MS + 10 * 60_000);
  expect(progress).toMatchObject({ waitingFor: 'advertising', advertising: reason });
  expect(progress).not.toHaveProperty('refunds');
  expect(typeof progress.waitingSince).toBe('string');
  expect(progress).not.toHaveProperty('removalStartedAt');
  expect(cursor).toMatchObject({ removalStartedAt: null, filesRemoved: null });
  expect(await platformCount('platform.tenants where id = $1::uuid', w.t.tenantId)).toBe(1);
  expect(await hosted(w.t.tenantId)).not.toBe('read_only');
}
async function expectGone(w: World) {
  expect(await row(w)).toMatchObject({ state: 'done', error_code: null });
  expect((await row(w)).progress).not.toHaveProperty('waitingFor');
  expect(await platformCount('platform.tenants where id = $1::uuid', w.t.tenantId)).toBe(0);
  expect(await countsOf(w.t.tenantId)).toEqual(Object.fromEntries(TABLES.map((t) => [t, 0])));
}
/** The kept rows of the last pass, by the kind of their files. */
async function keptOf(tenantId: string): Promise<Record<string, Record<string, unknown>[]>> {
  const files = (await registered(tenantId)).filter((f) => f.kind.startsWith('ads'));
  const passOf = (key: string) => Number(/-rows-(\d+)\./.exec(key)?.[1]);
  const last = Math.max(...files.map((f) => passOf(f.object_key)));
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const f of files.filter((one) => passOf(one.object_key) === last)) {
    out[f.kind] = [...(out[f.kind] ?? []), ...(await retainedLines(f.object_key))];
  }
  return out;
}

describe('a deletion and prepaid advertising money', () => {
  it.each(['staff', 'automatic'] as const)(
    'waits while it is not settled, goes on by itself, and keeps the books: %s',
    async (kind) => {
      const tenant = await paidTenant(2);
      const { tenantId, db, invoiceId, mediaMinor } = tenant;
      const { customer } = await stripe.invoices.retrieve(invoiceId);
      const w = await deletionOf(tenant, kind);
      const phases: DeletePhase[] = [];
      const afterPhase = (next: DeletePhase) => void phases.push(next);
      // More looks than an operation may fail, each an hour or more after the last.
      for (let look = 0; look < 7; look += 1) {
        expect(await go(w, { afterPhase })).toBe('queued');
        await expectWaits(w, 'advertising_not_settled');
      }
      expect(phases).toEqual([]);
      expect(await statusOf(tenant)).toBe('active');
      expect(await countsOf(tenantId)).toMatchObject({ ads_funds: 1, ads_refunds: 0 });

      // Spending is over; the bank holds the refund.
      await fund(db, { stoppedAt: new Date(Date.now() - 8 * DAY) });
      await control(`/mock/customers/${String(customer)}/next-refund`, {
        pending: 'insufficient_funds',
      });
      await go(w, { afterPhase });
      await expectWaits(w, 'advertising_refund_open');
      const [note] = (await stripe.creditNotes.list({ invoice: invoiceId })).data;
      const refund = note?.refunds[0]?.refund;
      const refundId = typeof refund === 'string' ? refund : refund?.id;
      await go(w, { afterPhase });
      await expectWaits(w, 'advertising_refund_open');
      expect(await statusOf(tenant)).toBe('active');
      expect(phases).toEqual([]);

      await control(`/mock/refunds/${refundId}/succeed`);
      await go(w, { afterPhase });
      await expectGone(w);
      expect(await statusOf(tenant)).toBe('canceled');
      expect((await stripe.creditNotes.list({ invoice: invoiceId })).data).toHaveLength(1);
      const kept = await keptOf(tenantId);
      expect(kept.adsfunds?.map((r) => [r.kind, Number(r.media_minor)]).sort()).toEqual([
        ['received', mediaMinor],
        ['refunded', -mediaMinor],
      ]);
      expect(kept.adscharges).toMatchObject([{ stripe_invoice_id: invoiceId, state: 'paid' }]);
      expect(kept.adsrefunds).toMatchObject([{ state: 'done', stripe_credit_note_id: note?.id }]);
      // Books: at least seven years from the end of the year after, as a posted document.
      const books = (await registered(tenantId)).filter((f) => f.kind.startsWith('ads'));
      const until = `${new Date().getUTCFullYear() + 9}-01-01T00:00:00Z`;
      expect(new Set(books.map((f) => f.expires_at))).toEqual(new Set([until]));
      expect((await row(w)).result).not.toHaveProperty('fundsUnsettled');
    },
    120_000,
  );

  it('money that comes in after the last look at Stripe holds the closing, and is paid back', async () => {
    const tenant = await paidTenant(8);
    const { tenantId, invoiceId } = tenant;
    const w = await deletionOf(tenant, 'staff');
    let lines = 0;
    const afterLine = async () => {
      lines += 1;
      if (lines > 1) return;
      // What the webhook of a refund that failed at the bank books, at the last moment.
      const [note] = (await stripe.creditNotes.list({ invoice: invoiceId })).data;
      const refund = note?.refunds[0]?.refund;
      const refundId = typeof refund === 'string' ? refund : refund?.id;
      await control(`/mock/refunds/${refundId}/fail`, { reason: 'lost_or_stolen_card' });
      const { syncInvoice } = await import('../../../server/src/advertising/funds/sync.ts');
      await syncInvoice(invoiceId, { stripe });
    };
    expect(await go(w, { afterLine })).toBe('queued');
    await expectWaits(w, 'advertising_refund_open');
    expect(await countsOf(tenantId)).toMatchObject({ ads_refunds: 1, ads_funds: 3 });
    // The money is ours again: it holds the deletion until staff paid it back.
    await go(w, { afterLine });
    await expectWaits(w, 'advertising_refund_open');
    expect(lines).toBe(1);
    const { staffRefund } = await import('@erp/server');
    await staffRefund(tenant.db, { userId: null, staffId, requestId: newId() }, { stripe });
    await go(w, { afterLine });
    await expectGone(w);
    expect(lines).toBe(2);
    // Written anew: the last pass holds every row there was.
    const kept = await keptOf(tenantId);
    expect(kept.adsfunds).toHaveLength(4);
    expect(kept.adsrefunds?.map((r) => r.state).sort()).toEqual(['done', 'failed']);
  }, 120_000);

  it('one that the line found, whose key is switched off, is held until it is past its line', async () => {
    const tenant = await paidTenant(8);
    const { tenantId, invoiceId } = tenant;
    const w = await deletionOf(tenant, 'automatic');
    // The refund fails at the bank at the last moment, so it waits past its `check`.
    const afterLine = async () => {
      const [note] = (await stripe.creditNotes.list({ invoice: invoiceId })).data;
      const refund = note?.refunds[0]?.refund;
      const refundId = typeof refund === 'string' ? refund : refund?.id;
      await control(`/mock/refunds/${refundId}/fail`, { reason: 'lost_or_stolen_card' });
      const { syncInvoice } = await import('../../../server/src/advertising/funds/sync.ts');
      await syncInvoice(invoiceId, { stripe });
    };
    expect(await go(w, { afterLine })).toBe('queued');
    await expectWaits(w, 'advertising_refund_open');
    expect((await row(w)).cursor.phase).toBe('retain');

    /** Whether the switch holds it, and whether the tick takes it an hour after its wait. */
    const look = async () => {
      const [found] = await sql<{ lost: boolean }>(
        `select ${keyLostSql('o')} as lost from platform.tenant_operations o where o.id = $1::uuid`,
        [w.opId],
      );
      const { not_before: until } = await row(w);
      let taken = 0;
      const runner: LifecycleRunner = {
        cleanup: async () => {},
        async run() {
          taken += 1;
          return { wait: until };
        },
      };
      await runLifecycleTick({
        budgetMs: 60_000,
        now: new Date(until.getTime() + HOUR),
        clock: () => 0,
        seams: {
          tenantIds: [tenantId],
          runners: { delete: runner },
          cursorPrefix: `ads-${w.opId}`,
          perTick: [],
          hourly: {},
        },
      });
      return { lost: found?.lost, taken };
    };
    const HELD = { lost: true, taken: 0 };
    const GOES_ON = { lost: false, taken: 1 };
    expect(await look()).toEqual(GOES_ON);
    await setAutoDelete(tenantId, false);
    expect(await look()).toEqual(HELD);

    // A move beside it changes nothing of that: it waits for both.
    await setAutoDelete(tenantId);
    const database = `ad${newId().replaceAll('-', '').slice(-16)}`;
    await sql(
      `insert into platform.databases (id, region, state, accepts_new)
       values ($1, 'eu', 'retired', false)`,
      [database],
    );
    try {
      await sql(
        `insert into platform.tenant_moves
           (id, tenant_id, from_database_id, to_database_id, state, window_at, reason)
         values ($1::uuid, $2::uuid, 'main', $3, 'copying', now(), 'advertising test')`,
        [newId(), tenantId, database],
      );
      expect(await go(w)).toBe('queued');
      expect((await row(w)).progress).toMatchObject({
        waiting: 'move_open',
        waitingFor: 'advertising',
      });
      expect(await look()).toEqual(GOES_ON);
      await setAutoDelete(tenantId, false);
      expect(await look()).toEqual(HELD);

      // Past its line it has begun: no switch holds it any more.
      await sql(
        `update platform.tenant_operations
            set cursor = jsonb_set(cursor, '{removalStartedAt}', to_jsonb(now()::text))
          where id = $1::uuid`,
        [w.opId],
      );
      expect(await look()).toEqual(GOES_ON);
    } finally {
      await sql('delete from platform.tenant_moves where to_database_id = $1', [database]);
      await sql('delete from platform.databases where id = $1', [database]);
    }
  }, 120_000);

  it('Stripe does not answer: it waits as often as it takes, and nothing is cancelled', async () => {
    const tenant = await paidTenant(8);
    const w = await deletionOf(tenant, 'staff');
    vi.stubEnv('STRIPE_MOCK_URL', DEAD);
    try {
      for (let look = 0; look < 6; look += 1) {
        await go(w);
        await expectWaits(w, 'advertising_not_settled');
      }
    } finally {
      vi.stubEnv('STRIPE_MOCK_URL', mock.url);
    }
    expect(await statusOf(tenant)).toBe('active');
    await go(w);
    await expectGone(w);
  }, 120_000);

  it('opened again while it waits: the deletion ends, and its subscription still runs', async () => {
    const tenant = await paidTenant(2);
    const w = await deletionOf(tenant, 'staff');
    await go(w);
    await expectWaits(w, 'advertising_not_settled');
    await setStatus(tenant.tenantId, 'active');
    expect(await go(w)).toBe('cancelled');
    expect(await row(w)).toMatchObject({ error_code: 'not_closed' });
    expect(await statusOf(tenant)).toBe('active');
  }, 60_000);

  it('without cancelling (test tenants) the money is not asked for, at the line neither', async () => {
    const tenant = await paidTenant(2);
    const w = await deletionOf(tenant, 'staff');
    vi.stubEnv('STRIPE_MOCK_URL', DEAD);
    try {
      expect(await go(w, { cancelSubscriptions: false })).toBe('done');
    } finally {
      vi.stubEnv('STRIPE_MOCK_URL', mock.url);
    }
    await expectGone(w);
    expect(await statusOf(tenant)).toBe('active');
    expect((await stripe.creditNotes.list({ invoice: tenant.invoiceId })).data).toEqual([]);
  }, 60_000);

  it('a tenant without such money is deleted without a word about it', async () => {
    const { tenantId } = await eurTenant();
    const w = await deletionOf({ tenantId }, 'staff');
    vi.stubEnv('STRIPE_MOCK_URL', DEAD);
    try {
      expect(await go(w)).toBe('done');
    } finally {
      vi.stubEnv('STRIPE_MOCK_URL', mock.url);
    }
    await expectGone(w);
    const files = await registered(tenantId);
    expect(files.filter((f) => f.kind.startsWith('ads'))).toEqual([]);
  }, 60_000);

  it('an earlier deletion closed the database for good: it goes on, and says what was left', async () => {
    const tenant = await paidTenant(2);
    const { tenantId } = tenant;
    await setStatus(tenantId, 'closed');
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: staffId });
    await sql(
      `update platform.tenant_operations
          set state = 'failed', error_code = 'purge_refused', cursor = $2::text::jsonb
        where id = $1::uuid`,
      [id, JSON.stringify({ phase: 'purge', removalStartedAt: new Date().toISOString() })],
    );
    // Its database still takes writes: asked in full.
    const w = await deletionOf(tenant, 'staff');
    await go(w);
    await expectWaits(w, 'advertising_not_settled');
    await closeTenantToChanges(tenantId);
    await go(w);
    await expectGone(w);
    expect((await row(w)).result).toMatchObject({ fundsUnsettled: 'advertising_not_settled' });
    const [audit] = await sql<{ detail: Record<string, unknown> }>(
      `select detail from platform.staff_audit where action = 'lifecycle.delete' and target = $1`,
      [`tenant:${tenantId}`],
    );
    expect(audit?.detail).toMatchObject({ fundsUnsettled: 'advertising_not_settled' });
  }, 60_000);

  it('tells staff after 14 days of a refund and 40 days of anything else, and no other alert does', async () => {
    const tenant = await paidTenant(2);
    const w = await deletionOf(tenant, 'automatic');
    await go(w);
    await expectWaits(w, 'advertising_not_settled');
    const since = Date.parse(String((await row(w)).progress.waitingSince));
    const at = (days: number, ms = 0) => ({
      now: new Date(since + days * DAY + ms),
      tenantIds: [tenant.tenantId],
    });
    const told = [
      {
        key: `deletion_advertising:${tenant.tenantId}`,
        subjectId: tenant.tenantId,
        params: { tenantId: tenant.tenantId },
      },
    ];
    expect(await DELETION_ADVERTISING_RULE.evaluate(at(40, -1))).toEqual([]);
    expect(await DELETION_ADVERTISING_RULE.evaluate(at(40))).toEqual(told);
    await sql(
      `update platform.tenant_operations
          set progress = progress || '{"advertising":"advertising_refund_open"}' where id = $1::uuid`,
      [w.opId],
    );
    expect(await DELETION_ADVERTISING_RULE.evaluate(at(14, -1))).toEqual([]);
    expect(await DELETION_ADVERTISING_RULE.evaluate(at(14))).toEqual(told);
    expect(await DELETION_STUCK_RULE.evaluate(at(20))).toEqual([]);
    expect(await DELETION_DUE_RULE.evaluate(at(20))).toEqual([]);
  }, 60_000);

  it('keeps the three tables of our books, each by a column every change of a row moves', () => {
    expect(RETAINED_ON_DELETION.map(({ table, changed }) => [table, changed])).toEqual([
      ['ads_funds', 'updated_at'],
      ['ads_charges', 'updated_at'],
      ['ads_refunds', 'updated_at'],
    ]);
  });
});

/** What can hold a deletion at the same time. */
type Hold = 'move' | 'refunds' | 'advertising';
const ORDERS: Hold[][] = [
  ['move', 'refunds', 'advertising'],
  ['move', 'advertising', 'refunds'],
  ['refunds', 'move', 'advertising'],
  ['refunds', 'advertising', 'move'],
  ['advertising', 'move', 'refunds'],
  ['advertising', 'refunds', 'move'],
];
const PAYMENTS = ['payment_refunds', 'payments'];

/** A payment with a refund nobody knows the end of; what ends that. */
async function openRefund(tenantId: string): Promise<() => Promise<void>> {
  const [paymentId, refundId] = [newId(), newId()];
  const account = `acct_${tenantId.replaceAll('-', '')}`;
  await sql(
    `insert into platform.payment_accounts (account_id, tenant_id, provider, state, checked_at)
     values ($1, $2::uuid, 'stripe', 'ready', now())`,
    [account, tenantId],
  );
  await inTenant(tenantId, async (q) => {
    await q(
      `insert into tenant.payments
         (tenant_id, id, purpose, reference_id, command_id, amount_minor, currency, lines,
          automatic_tax, success_url, cancel_url, account_id, pay_token_hash, pay_until, state,
          paid_at, received_minor, received_currency, intent_id)
       values ($1::uuid, $2::uuid, 'test', 'order', $3::uuid, 1000, 'SEK',
               '[{"name": "Chair", "quantity": 1, "unitMinor": 1000}]', false,
               'https://shop.example.test/', 'https://shop.example.test/', $4,
               encode(sha256($2::text::bytea), 'hex'), now(), 'paid', now(), 1000, 'SEK', $5)`,
      [tenantId, paymentId, newId(), account, `pi_${paymentId.replaceAll('-', '')}`],
    );
    await q(
      `insert into tenant.payment_refunds
         (tenant_id, id, payment_id, command_id, amount_minor, state)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 400, 'asked')`,
      [tenantId, refundId, paymentId, newId()],
    );
  });
  return async () => {
    await inTenant(tenantId, (q) =>
      q(
        `update tenant.payment_refunds set state = 'done', provider_refund_id = $3, updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tenantId, refundId, `re_${refundId.replaceAll('-', '')}`],
      ),
    );
  };
}

/** An open move of the tenant; what ends it. */
async function openMove(tenantId: string): Promise<() => Promise<void>> {
  const database = `tw${newId().replaceAll('-', '').slice(-16)}`;
  await sql(
    `insert into platform.databases (id, region, state, accepts_new)
     values ($1, 'eu', 'retired', false)`,
    [database],
  );
  await sql(
    `insert into platform.tenant_moves
       (id, tenant_id, from_database_id, to_database_id, state, window_at, reason)
     values ($1::uuid, $2::uuid, 'main', $3, 'copying', now(), 'three waits test')`,
    [newId(), tenantId, database],
  );
  return async () => {
    await sql('delete from platform.tenant_moves where to_database_id = $1', [database]);
    await sql('delete from platform.databases where id = $1', [database]);
  };
}

/**
 * An automatic deletion that all three hold, in its `check` or, asked for after it, at its line; and
 * what ends each.
 */
async function heldByAll(at: 'check' | 'line') {
  const tenant = await paidTenant(at === 'check' ? 2 : 8);
  const { tenantId, db, invoiceId } = tenant;
  const w = await deletionOf(tenant, 'automatic');
  const end = {} as Record<Hold, () => Promise<void>>;
  if (at === 'check') {
    end.refunds = await openRefund(tenantId);
    end.advertising = () => fund(db, { stoppedAt: new Date(Date.now() - 8 * DAY) });
  } else {
    const afterLine = async () => {
      end.refunds = await openRefund(tenantId);
      const [note] = (await stripe.creditNotes.list({ invoice: invoiceId })).data;
      const refund = note?.refunds[0]?.refund;
      const refundId = typeof refund === 'string' ? refund : refund?.id;
      await control(`/mock/refunds/${refundId}/fail`, { reason: 'lost_or_stolen_card' });
      const { syncInvoice } = await import('../../../server/src/advertising/funds/sync.ts');
      await syncInvoice(invoiceId, { stripe });
    };
    expect(await go(w, { afterLine, onlyTables: [...TABLES, ...PAYMENTS] })).toBe('queued');
    end.advertising = async () => {
      const { staffRefund } = await import('@erp/server');
      await staffRefund(db, { userId: null, staffId, requestId: newId() }, { stripe });
    };
  }
  end.move = await openMove(tenantId);
  return { tenant, w, end };
}

/** What the platform's own conditions and alerts say of the waiting deletion. */
async function saidOf(w: World) {
  const [found] = await sql<{ past: boolean; lost: boolean }>(
    `select ${pastCheckSql('o')} as past, ${keyLostSql('o')} as lost
       from platform.tenant_operations o where o.id = $1::uuid`,
    [w.opId],
  );
  const alerts = async (days: number) => {
    const ctx = { now: new Date(w.now.getTime() + days * DAY), tenantIds: [w.t.tenantId] };
    const rules = {
      refunds: DELETION_REFUNDS_RULE,
      advertising: DELETION_ADVERTISING_RULE,
      stuck: DELETION_STUCK_RULE,
    };
    const out: string[] = [];
    for (const [name, rule] of Object.entries(rules)) {
      if ((await rule.evaluate(ctx)).length > 0) out.push(name);
    }
    return out;
  };
  return { ...found, soon: await alerts(2), late: await alerts(41) };
}

describe('a deletion that refunds, advertising money and a move hold at once', () => {
  const cases = (['check', 'line'] as const).flatMap((at) =>
    ORDERS.map((order) => [at, order.join(', then '), order] as const),
  );
  it.each(cases)(
    'held at its %s: %s ends, and it says at each look what still holds it',
    async (at, _name, order) => {
      const { tenant, w, end } = await heldByAll(at);
      const { tenantId } = tenant;
      const open = new Set<Hold>(order);
      // What it found last: at the line it found the refund.
      let last: Exclude<Hold, 'move'> | null = at === 'line' ? 'refunds' : null;
      try {
        for (const ends of [null, ...order]) {
          if (ends) {
            await end[ends]();
            open.delete(ends);
          }
          // Beside a move Stripe is not asked: with no answer from there it would wait for the money.
          vi.stubEnv('STRIPE_MOCK_URL', open.has('move') ? DEAD : mock.url);
          const state = await go(w, { onlyTables: [...TABLES, ...PAYMENTS] });
          if (open.size === 0) {
            expect(state).toBe('done');
            continue;
          }
          expect(state).toBe('queued');
          if (!open.has('move')) last = open.has('refunds') ? 'refunds' : 'advertising';
          const { progress, cursor, error_code } = await row(w);
          expect(error_code).toBeNull();
          expect(progress.waiting ?? null).toBe(open.has('move') ? 'move_open' : null);
          expect(progress.waitingFor ?? null).toBe(last);
          expect(progress.refunds ?? null).toBe(last === 'refunds' ? 1 : null);
          expect(typeof progress.advertising).toBe(last === 'advertising' ? 'string' : 'undefined');
          expect(cursor).toMatchObject({ removalStartedAt: null, filesRemoved: null });
          expect(await deletionRunning(tenantId)).toBe(false);
          expect(await hosted(tenantId)).not.toBe('read_only');
          expect(await statusOf(tenant)).toBe(at === 'check' ? 'active' : 'canceled');

          const waitsLong = last === null ? [] : [last];
          const stuck = open.has('move') ? ['stuck'] : [];
          expect(await saidOf(w)).toEqual({
            past: at === 'line',
            lost: false,
            soon: stuck,
            late: [...waitsLong, ...stuck],
          });
          // Its switch holds it, whatever it waits for beside the move, and no alert counts it then.
          await setAutoDelete(tenantId, false);
          expect(await saidOf(w)).toMatchObject({ lost: true, soon: [] });
          await setAutoDelete(tenantId);
        }
      } finally {
        vi.stubEnv('STRIPE_MOCK_URL', mock.url);
        await end.move();
      }
      await expectGone(w);
      expect(await statusOf(tenant)).toBe('canceled');
      // Paid back once: what the bank gave back is the only one that is there twice.
      const paidBack = (await keptOf(tenantId)).adsrefunds?.map((r) => r.state).sort();
      expect(paidBack).toEqual(at === 'check' ? ['done'] : ['done', 'failed']);
    },
    60_000,
  );

  it.each(['check', 'line'] as const)(
    'held at its %s: staff cancel it, and the tenant opened again works',
    async (at) => {
      const { tenant, w, end } = await heldByAll(at);
      try {
        expect(await go(w, { onlyTables: [...TABLES, ...PAYMENTS] })).toBe('queued');
        expect(await cancelOperation(w.opId, 'staff_cancelled')).toMatchObject({
          state: 'cancelled',
        });
        // Past its `check` it owes a cleanup: a lease that has ended says so to the tick.
        const [owed] = await sql<{ ended: boolean | null }>(
          'select lease_until <= now() as ended from platform.tenant_operations where id = $1::uuid',
          [w.opId],
        );
        expect(owed?.ended).toBe(at === 'line' ? true : null);
        await setStatus(tenant.tenantId, 'active');
        expect(await hosted(tenant.tenantId)).not.toBe('read_only');
        // It takes changes, and what held the deletion can end there.
        await end.refunds();
        await fund(tenant.db, { stoppedAt: new Date(Date.now() - 8 * DAY) });
        expect(await statusOf(tenant)).toBe(at === 'check' ? 'active' : 'canceled');
      } finally {
        await end.move();
      }
    },
    60_000,
  );

  it('opened again while all hold it: it ends by itself, and nothing is asked at Stripe', async () => {
    const { tenant, w, end } = await heldByAll('check');
    try {
      await go(w);
      await setStatus(tenant.tenantId, 'active');
      vi.stubEnv('STRIPE_MOCK_URL', DEAD);
      expect(await go(w)).toBe('cancelled');
      expect(await row(w)).toMatchObject({ error_code: 'not_closed' });
    } finally {
      vi.stubEnv('STRIPE_MOCK_URL', mock.url);
      await end.move();
    }
    expect(await statusOf(tenant)).toBe('active');
  }, 60_000);
});
