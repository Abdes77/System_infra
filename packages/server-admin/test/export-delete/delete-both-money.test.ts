// A deletion of a tenant that has money of both kinds (the merge of track TADY into track TADM): money
// that may lie at an advertising platform (`ads_deposits`, `ads_balances`) and prepaid advertising money
// (`ads_funds`, settled at Stripe). The platform is asked first, and nothing is settled or cancelled
// while money may lie there, whoever asked for the deletion and whether the tenant has a place at a
// platform or not; then the prepaid money holds it; then it goes. Money of one kind that comes in at the
// line while the other is settled takes the mark back, and no wait forgets what the other one did. Each
// kind alone: `ads-lifecycle.test.ts` and `../lifecycle/advertising.test.ts`. `tenants.delete` answers
// with the money that holds the deletion now. The process runs as the role of the staff app, Stripe is
// the stand-in, and the money is real rows of both.
import { authDb, setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { createStripeClient, type StripeClient } from '@erp/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type StripeMock, startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { insertSql } from '../../../db/test/contract/support.ts';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import '../../src/index.ts';
import {
  DELETION_ADVERTISING_RULE,
  DELETION_DUE_RULE,
  DELETION_STUCK_RULE,
} from '../../src/lifecycle/alert-rules.ts';
import {
  ADS_MONEY_WAIT_MS,
  createDeleteRunner,
  DELETE_EXPORT_WAIT_MS,
  type DeleteRunnerOptions,
  removalBegun,
} from '../../src/lifecycle/delete.ts';
import { DELETE_FUNDS_WAIT_MS } from '../../src/lifecycle/open-funds.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { signInStaff, staffApp } from '../../src/testing.ts';
import { stoppedTenant } from '../advertising/support.ts';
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
} from '../lifecycle/delete-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MINUTES = 10 * 60_000;
/** Long ago, so that no file that counts what was sent or charged meets these rows. */
const T0 = '2020-02-01T10:00:00.000Z';
const TABLES = [
  'ads_refunds',
  'ads_funds',
  'ads_charges',
  'ads_funding',
  'ads_deposits',
  'ads_balances',
];
const GONE = Object.fromEntries(TABLES.map((t) => [t, 0]));
/** A deposit the platform refused for certain, and one nobody knows the end of. */
const NOTHING = { state: 'failed', failed_how: 'answer', ended_at: T0 };
const UNKNOWN = {
  state: 'unknown',
  failed_how: null,
  ended_at: null,
  request_id: '1',
  sent_at: T0,
  balance_minor: 0,
};
const staffId = newId();
const app = staffApp();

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

/**
 * A tenant that paid 10,000.00 for advertising and stopped 8 days ago, so that what is left can be paid
 * back, with a subscription and one account at a platform. It has no place at a platform (its closed
 * account lost it), so a deletion of staff asks its database about the platforms only where this file says.
 * `atPlatform`: whether money may lie at that account.
 */
async function bothTenant(atPlatform: boolean) {
  const tenant = await stoppedTenant(stripe, mock.url, { stoppedDays: 8 });
  const { tenantId, invoiceId } = tenant;
  const subscription = await subscribe(tenantId);
  const accountId = newId();
  const where = 'tenant_id = $1::uuid and account_id = $2::uuid';
  const setPlatform = async (money: boolean) => {
    await inTenant(tenantId, async (q) => {
      // As the migrator: no app role may delete a deposit.
      await q(`delete from tenant.ads_deposits where ${where}`, [tenantId, accountId]);
      await q(`delete from tenant.ads_balances where ${where}`, [tenantId, accountId]);
      for (const [table, row] of [
        ['ads_deposits', { delta_minor: 50_000, ...(money ? UNKNOWN : NOTHING) }],
        ['ads_balances', { balance_minor: 0, balance_read_at: T0 }],
      ] as const) {
        const base = tenantRows[table]?.(tenantId).row ?? {};
        const { text, params } = insertSql(table, { ...base, account_id: accountId, ...row });
        await q(text, params);
      }
    });
  };
  await setPlatform(atPlatform);
  const { customer } = await stripe.invoices.retrieve(invoiceId);
  return { ...tenant, subscription, customer: String(customer), setPlatform };
}
type Tenant = Awaited<ReturnType<typeof bothTenant>>;

interface World {
  t: Tenant;
  opId: string;
  /** The time of both clocks of the deletion. */
  now: Date;
}
type Kind = 'staff' | 'automatic';

/** A deletion of the closed tenant that may run now; an automatic one was told 8 days ago. */
async function deletionOf(t: Tenant, kind: Kind): Promise<World> {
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
/** The next look of a deletion that waits for money at a platform: a day and an hour later. */
const nextDay = (w: World, options: DeleteRunnerOptions = {}) => go(w, options, 25);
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
const notesOf = async ({ invoiceId }: Tenant) =>
  (await stripe.creditNotes.list({ invoice: invoiceId })).data;
const keptKeys = async (tenantId: string) =>
  (await registered(tenantId)).map((f) => f.object_key).sort();

/** Nothing of the tenant is removed, and it takes writes: it may be opened again. */
async function expectHere(w: World) {
  const { progress, cursor } = await row(w);
  expect(progress).not.toHaveProperty('removalStartedAt');
  expect(cursor).toMatchObject({ removalStartedAt: null, filesRemoved: null });
  expect(await removalBegun(w.t.tenantId, authDb('admin'))).toBe(false);
  expect(await platformCount('platform.tenants where id = $1::uuid', w.t.tenantId)).toBe(1);
  expect(await hosted(w.t.tenantId)).not.toBe('read_only');
}
/**
 * It stopped at money at a platform, in `phase`: an automatic one waits a day with the reason, one of
 * staff has failed with it.
 */
async function expectAtPlatform(w: World, kind: Kind, phase: string) {
  const { state, error_code, not_before, progress } = await row(w);
  if (kind === 'staff') {
    expect({ state, error_code }).toEqual({ state: 'failed', error_code: 'ads_money' });
    expect(progress).toMatchObject({ phase });
    expect(progress).not.toHaveProperty('waitingFor');
  } else {
    expect({ state, error_code }).toEqual({ state: 'queued', error_code: null });
    expect(progress).toMatchObject({ phase, waitingFor: 'ads_money' });
    expect(typeof progress.waitingSince).toBe('string');
    const wait = not_before.getTime() - w.now.getTime();
    expect(wait).toBeGreaterThanOrEqual(ADS_MONEY_WAIT_MS);
    expect(wait).toBeLessThan(ADS_MONEY_WAIT_MS + MINUTES);
  }
  expect(progress).not.toHaveProperty('advertising');
  await expectHere(w);
}
/** It waits for the prepaid money, in `phase`: queued for an hour later with the reason. */
async function expectAtFunds(w: World, reason: string, phase: string) {
  const { state, error_code, not_before, progress } = await row(w);
  expect({ state, error_code }).toEqual({ state: 'queued', error_code: null });
  expect(progress).toMatchObject({ phase, waitingFor: 'advertising', advertising: reason });
  const wait = not_before.getTime() - w.now.getTime();
  expect(wait).toBeGreaterThanOrEqual(DELETE_FUNDS_WAIT_MS);
  expect(wait).toBeLessThan(DELETE_FUNDS_WAIT_MS + MINUTES);
  await expectHere(w);
}
async function expectGone(w: World) {
  const { state, error_code, progress, result } = await row(w);
  expect({ state, error_code }).toEqual({ state: 'done', error_code: null });
  expect(progress).not.toHaveProperty('waitingFor');
  expect(result).not.toHaveProperty('fundsUnsettled');
  expect(await platformCount('platform.tenants where id = $1::uuid', w.t.tenantId)).toBe(0);
  expect(await countsOf(w.t.tenantId)).toEqual(GONE);
}
/** Which of the alerts about a deletion that does not go on name the tenant at `now`. */
async function toldBy(tenantId: string, now: Date) {
  const ctx = { now, tenantIds: [tenantId] };
  const names = async (rule: typeof DELETION_DUE_RULE) =>
    (await rule.evaluate(ctx)).some((found) => found.subjectId === tenantId);
  return {
    due: await names(DELETION_DUE_RULE),
    stuck: await names(DELETION_STUCK_RULE),
    advertising: await names(DELETION_ADVERTISING_RULE),
  };
}
/** The refund of the tenant's one credit note at the stand-in. */
async function refundOf(t: Tenant): Promise<string> {
  const [note] = await notesOf(t);
  const refund = note?.refunds[0]?.refund;
  return String(typeof refund === 'string' ? refund : refund?.id);
}

describe('a deletion of a tenant with money at a platform and prepaid money', () => {
  it.each(['automatic', 'staff'] as const)(
    'the platform first, with nothing settled or cancelled; then the prepaid money; then it goes: %s',
    async (kind) => {
      const t = await bothTenant(true);
      const { tenantId } = t;
      // What is paid back stays open at the bank until this file says otherwise.
      await control(`/mock/customers/${t.customer}/next-refund`, { pending: 'insufficient_funds' });
      let w = await deletionOf(t, kind);

      // Money at a platform: more looks than an operation may fail, and nothing was done at Stripe.
      const looks = kind === 'staff' ? 2 : 6;
      const since = new Set<unknown>();
      for (let look = 0; look < looks; look += 1) {
        if (kind === 'staff' && look > 0) w = await deletionOf(t, kind);
        expect(await (kind === 'staff' ? go(w) : nextDay(w))).toBe(
          kind === 'staff' ? 'failed' : 'queued',
        );
        await expectAtPlatform(w, kind, 'check');
        since.add((await row(w)).progress.waitingSince);
        expect(await statusOf(t)).toBe('active');
        expect(await notesOf(t)).toEqual([]);
        expect(await countsOf(tenantId)).toMatchObject({ ads_funds: 1, ads_refunds: 0 });
        expect((await row(w)).cursor).not.toHaveProperty('fundsSettledAt');
      }
      expect(await registered(tenantId)).toEqual([]);
      if (kind === 'automatic') {
        // One wait, counted from its first look; the alert that sends names it, a day past its time.
        expect(since.size).toBe(1);
        expect(await toldBy(tenantId, new Date(w.now.getTime() + 3 * DAY))).toEqual({
          due: true,
          stuck: true,
          advertising: false,
        });
      }

      // The platforms hold nothing any more: the prepaid money is settled, and its refund is open.
      await t.setPlatform(false);
      if (kind === 'staff') w = await deletionOf(t, kind);
      expect(await (kind === 'staff' ? go(w) : nextDay(w))).toBe('queued');
      await expectAtFunds(w, 'advertising_refund_open', 'check');
      const first = (await row(w)).progress.waitingSince;
      // This wait began now: the one for the platforms is not counted into it.
      expect(first).toBe(w.now.toISOString());
      expect(since.has(first)).toBe(false);
      expect(await statusOf(t)).toBe('active');
      expect(await notesOf(t)).toHaveLength(1);
      await go(w);
      await expectAtFunds(w, 'advertising_refund_open', 'check');
      expect((await row(w)).progress.waitingSince).toBe(first);
      const from = Date.parse(String(first));
      if (kind === 'automatic') {
        expect(await toldBy(tenantId, new Date(from + 14 * DAY - 1))).toEqual({
          due: false,
          stuck: false,
          advertising: false,
        });
      }
      expect((await toldBy(tenantId, new Date(from + 14 * DAY))).advertising).toBe(true);

      // Money at a platform again while it waits for the refund: that wait takes over, and is named.
      await t.setPlatform(true);
      if (kind === 'staff') {
        expect(await go(w)).toBe('failed');
        await expectAtPlatform(w, kind, 'check');
        w = await deletionOf(t, kind);
      } else {
        expect(await go(w)).toBe('queued');
        await expectAtPlatform(w, kind, 'check');
        expect(await toldBy(tenantId, new Date(w.now.getTime() + 3 * DAY))).toMatchObject({
          stuck: true,
          advertising: false,
        });
      }
      expect(await statusOf(t)).toBe('active');
      expect(await notesOf(t)).toHaveLength(1);

      // Neither: the refund arrived, and no platform holds anything.
      await t.setPlatform(false);
      await control(`/mock/refunds/${await refundOf(t)}/succeed`);
      expect(await (kind === 'staff' ? go(w) : nextDay(w))).toBe('done');
      await expectGone(w);
      expect(await statusOf(t)).toBe('canceled');
      expect(await notesOf(t)).toHaveLength(1);
    },
    180_000,
  );

  it.each(['automatic', 'staff'] as const)(
    'money at a platform that comes in at the line, the prepaid money settled: the mark is taken back, and nothing is paid back twice: %s',
    async (kind) => {
      const t = await bothTenant(false);
      const { tenantId } = t;
      let w = await deletionOf(t, kind);
      let lines = 0;
      const afterLine = async () => {
        lines += 1;
        if (lines > 1) return;
        expect((await row(w)).cursor.removalStartedAt).not.toBeNull();
        // A job that was under way sent a deposit.
        await t.setPlatform(true);
      };
      expect(await go(w, { afterLine })).toBe(kind === 'staff' ? 'failed' : 'queued');
      await expectAtPlatform(w, kind, 'objects');
      expect(lines).toBe(1);
      // The prepaid money was settled before, and stays so.
      expect(await notesOf(t)).toHaveLength(1);
      expect(await countsOf(tenantId)).toMatchObject({ ads_funds: 2, ads_refunds: 1 });
      const files = await keptKeys(tenantId);
      expect(files.length).toBeGreaterThan(0);

      // The money still lies there: it stops before the line, and writes no kept file again.
      if (kind === 'staff') {
        w = await deletionOf(t, kind);
        expect(await go(w, { afterLine })).toBe('failed');
        await expectAtPlatform(w, kind, 'check');
      } else {
        for (const _ of [1, 2]) {
          expect(await nextDay(w, { afterLine })).toBe('queued');
          await expectAtPlatform(w, kind, 'objects');
        }
        expect(await keptKeys(tenantId)).toEqual(files);
      }
      expect(lines).toBe(1);
      expect(await notesOf(t)).toHaveLength(1);

      await t.setPlatform(false);
      if (kind === 'staff') w = await deletionOf(t, kind);
      expect(await (kind === 'staff' ? go(w, { afterLine }) : nextDay(w, { afterLine }))).toBe(
        'done',
      );
      await expectGone(w);
      // After a day Stripe is asked once more before the line, which reads the invoices again: the kept
      // rows may then be written once more, and the line met a third time.
      expect(lines).toBeGreaterThanOrEqual(2);
      expect(lines).toBeLessThanOrEqual(kind === 'staff' ? 2 : 3);
      expect(await notesOf(t)).toHaveLength(1);
    },
    180_000,
  );

  it('prepaid money that comes in at the line, the platforms settled: it is paid back first, the kept rows are written anew, and an export begun meanwhile is waited for', async () => {
    const t = await bothTenant(true);
    const { tenantId, invoiceId } = t;
    const w = await deletionOf(t, 'automatic');
    let lines = 0;
    const afterLine = async () => {
      lines += 1;
      if (lines > 1) return;
      // What the webhook of a refund that failed at the bank books, at the last moment.
      await control(`/mock/refunds/${await refundOf(t)}/fail`, { reason: 'lost_or_stolen_card' });
      const { syncInvoice } = await import('../../../server/src/advertising/funds/sync.ts');
      await syncInvoice(invoiceId, { stripe });
    };
    expect(await go(w, { afterLine })).toBe('queued');
    await expectAtPlatform(w, 'automatic', 'check');
    const atPlatform = (await row(w)).progress.waitingSince;

    await t.setPlatform(false);
    expect(await nextDay(w, { afterLine })).toBe('queued');
    expect(lines).toBe(1);
    // Back before the kept rows: what is settled next changes them.
    await expectAtFunds(w, 'advertising_refund_open', 'retain');
    const { progress } = await row(w);
    expect(progress.waitingSince).toBe(w.now.toISOString());
    expect(progress.waitingSince).not.toBe(atPlatform);
    expect(await countsOf(tenantId)).toMatchObject({ ads_refunds: 1, ads_funds: 3 });

    // Staff pay it back, and start an export while the deletion waits.
    const { staffRefund } = await import('@erp/server');
    await staffRefund(t.db, { userId: null, staffId, requestId: newId() }, { stripe });
    const exp = await createOperation(tenantId, 'export');
    const exporting = (state: string) =>
      sql(
        `update platform.tenant_operations set state = $2, lease_until = null where id = $1::uuid`,
        [exp.id, state],
      );
    await exporting('running');
    expect(await go(w, { afterLine })).toBe('queued');
    const waits = await row(w);
    // The money is settled, so it says no reason any more; and nothing goes under the export.
    expect(waits.progress).not.toHaveProperty('waitingFor');
    expect(waits.error_code).toBeNull();
    const wait = waits.not_before.getTime() - w.now.getTime();
    expect(wait).toBeGreaterThanOrEqual(DELETE_EXPORT_WAIT_MS);
    expect(wait).toBeLessThan(DELETE_EXPORT_WAIT_MS + MINUTES);
    expect(lines).toBe(1);
    await expectHere(w);

    // Within the hour in which the money counts as settled: the line is met once more, and no more.
    await exporting('cancelled');
    expect(await go(w, { afterLine }, 0.25)).toBe('done');
    await expectGone(w);
    expect(lines).toBe(2);
    // Written anew: the last pass holds every row of the prepaid money there was.
    const kept = (await registered(tenantId)).filter((f) => f.kind === 'adsfunds');
    const passOf = (key: string) => Number(/-rows-(\d+)\./.exec(key)?.[1]);
    const last = Math.max(...kept.map((f) => passOf(f.object_key)));
    expect(last).toBeGreaterThan(1);
    const rows = [];
    for (const f of kept.filter((one) => passOf(one.object_key) === last)) {
      rows.push(...(await retainedLines(f.object_key)));
    }
    expect(rows).toHaveLength(4);
  }, 180_000);

  it('`tenants.delete` answers with the money that holds the deletion now, never with the other one', async () => {
    const t = await bothTenant(true);
    const { tenantId } = t;
    await control(`/mock/customers/${t.customer}/next-refund`, { pending: 'insufficient_funds' });
    await setStatus(tenantId, 'closed');
    const [found] = await sql<{ subdomain: string }>(
      'select subdomain from platform.tenants where id = $1::uuid',
      [tenantId],
    );
    const owner = await signInStaff('owner');
    const refused = async (reason: string) => {
      const res = await app.call(
        'tenants.delete',
        { tenantId, confirmSubdomain: String(found?.subdomain) },
        owner.cookie,
      );
      expect(res.status, JSON.stringify(res.data)).toBe(409);
      expect(res.data).toMatchObject({ code: 'CONFLICT', data: { reason } });
    };
    const operations = () =>
      sql(
        `select state, error_code, progress->>'waitingFor' as waits
           from platform.tenant_operations where tenant_id = $1::uuid and kind = 'delete'
          order by created_at, id`,
        [tenantId],
      );
    const stopped = { state: 'failed', error_code: 'ads_money', waits: null };

    // Money at a platform: the deletion ended, and nothing was asked of Stripe.
    await refused('ads_money');
    expect(await operations()).toEqual([stopped]);
    expect(await statusOf(t)).toBe('active');
    expect(await notesOf(t)).toEqual([]);

    // None there any more: the prepaid money is paid back, and the deletion waits for the refund.
    await t.setPlatform(false);
    await refused('advertising_refund_open');
    expect(await operations()).toEqual([
      stopped,
      { state: 'queued', error_code: null, waits: 'advertising' },
    ]);
    expect(await statusOf(t)).toBe('active');
    expect(await notesOf(t)).toHaveLength(1);

    // Money at a platform again: the deletion that waited ends with that reason, not with the refund.
    await t.setPlatform(true);
    await refused('ads_money');
    expect(await operations()).toEqual([stopped, stopped]);
    expect(await statusOf(t)).toBe('active');

    // Neither.
    await t.setPlatform(false);
    await control(`/mock/refunds/${await refundOf(t)}/succeed`);
    const res = await app.call(
      'tenants.delete',
      { tenantId, confirmSubdomain: String(found?.subdomain) },
      owner.cookie,
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(await countsOf(tenantId)).toEqual(GONE);
    expect(await statusOf(t)).toBe('canceled');
    expect(await notesOf(t)).toHaveLength(1);
  }, 120_000);
});
