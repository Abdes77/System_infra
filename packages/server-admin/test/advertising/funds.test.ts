// `advertisingFunds.funds.*` (TADYS13d; autobuild/SPEC.md Q41.524): staff see and correct one
// tenant's advertising money. The amounts are proven by the engine's own tests
// (`packages/server/test/advertising/funds/staff.test.ts`); here: who may ask, which tenant is
// reached, what each log keeps, and how a refusal is answered. The process runs as the role of the
// hosted staff app (`apps/admin/server/hosted.ts`), and Stripe is the stand-in.
import { STAFF_PERMISSIONS } from '@erp/api-contract-admin';
import { commitChange, setDbRole, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { createStripeClient, type StripeClient } from '@erp/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type StripeMock, startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { noteAlarm } from '../../../server/src/advertising/funds/alarmed.ts';
import { runCloseout } from '../../../server/src/advertising/funds/job.ts';
import {
  ADMIN_TEST_HOST,
  adminTestApp,
  type StaffTestSession,
  signInStaff,
  staffApp,
} from '../../src/testing.ts';
import { issuesOf } from '../plans/support.ts';
import { useOwnDatabase } from '../staff-tasks/beside.ts';
import {
  book,
  change,
  closeTenant,
  eurTenant,
  fund,
  OWNER,
  spend,
  staffLog,
  stoppedTenant,
  tenantLog,
  unpaidTenant,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

useOwnDatabase();

/** The context the runner gives a run of the closeout job for this tenant. */
const closeoutContext = (db: TenantDb): JobContext => ({
  job: 'advertising.funds-closeout',
  tenantId: db.tenantId,
  attempt: 1,
  lastAttempt: false,
  signal: new AbortController().signal,
  db,
  actor: { userId: null, staffId: null, requestId: newId() },
  idempotencyKey: `advertising.funds-closeout:${newId()}`,
  commit: (one) => commitChange(db, one),
});

const staff = staffApp();
let mock: StripeMock;
let stripe: StripeClient;
/** Signed in anew for each case, so that the logs of a case are its own. */
let owner: StaffTestSession;
let support: StaffTestSession;

beforeAll(async () => {
  mock = await startStripeMock({ port: 0 });
  stripe = createStripeClient({ mockUrl: mock.url });
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', mock.url);
  vi.stubEnv('APP_ENV', 'test');
  setDbRole('admin');
});
beforeEach(async () => {
  owner = await signInStaff('owner');
  support = await signInStaff('support');
});
afterAll(async () => {
  setDbRole('client');
  vi.unstubAllEnvs();
  await mock.close();
});

const call = (name: string, input: unknown, as = owner) =>
  staff.call(`advertisingFunds.funds.${name}`, input, as.cookie);
/** Calls a procedure that must succeed; answers its output. */
async function ok<T = Record<string, unknown>>(name: string, input: unknown, as = owner) {
  const res = await call(name, input, as);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as T;
}
/** The same with a request id of the caller, as a browser that sends a request again. */
async function sent(name: string, input: unknown, requestId: string) {
  const res = await staff.fetch(
    new Request(`https://${ADMIN_TEST_HOST}/api/rpc/advertisingFunds/funds/${name}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: `https://${ADMIN_TEST_HOST}`,
        cookie: owner.cookie,
        'x-request-id': requestId,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  expect(res.status).toBe(200);
  return ((await res.json()) as { json: unknown }).json;
}
type Page = { rows: { id: string; mediaMinor: number }[]; nextCursor: string | null };
const leftOf = async (tenantId: string) =>
  (await ok<{ ledger: { leftMinor: number } }>('get', { tenantId }, support)).ledger.leftMinor;
const rowsOf = async (tenantId: string) =>
  (await ok<Page>('list', { tenantId }, support)).rows.map(({ mediaMinor }) => mediaMinor);
const PRIVATE = new RegExp(`${OWNER}|https?:|@|Gatan|payment_?url`, 'i');

describe('advertisingFunds.funds', () => {
  it('get and list: amounts, ids, states and codes, for support too; no name, address or link', async () => {
    const tenant = await unpaidTenant(stripe, mock.url);
    const { tenantId, db } = tenant;
    await book(db, 'adjust:a', 700, { note: 'Goodwill' });
    await book(db, 'key_off:2026-12-01T00:00:00.000Z', 0, { note: 'key_off' });
    await book(db, 'finder:1', -200, { kind: 'shared' });
    await change(db, (tx) => noteAlarm(tx, 'in_1', 'invoice_mismatch'));
    const overview = await ok('get', { tenantId }, support);
    expect(overview).toMatchObject({
      budgetMinor: tenant.budgetMinor,
      wantedMinor: tenant.budgetMinor,
      currency: 'EUR',
      feeBp: 1_500,
      feeSource: 'tenant',
      renew: true,
      stoppedAt: null,
      refundableMinor: 0,
      ledger: { receivedMinor: 500, leftMinor: 500, currency: 'EUR' },
      charges: [{ purpose: 'renewal', state: 'draft', mediaMinor: tenant.budgetMinor }],
      refunds: [],
      alarms: [{ code: 'invoice_mismatch', invoiceId: 'in_1' }],
    });
    const list = await ok('list', { tenantId }, support);
    expect(list).toMatchObject({
      rows: [
        { kind: 'shared', isMarker: false, mediaMinor: -200 },
        { kind: 'adjusted', isMarker: true, mediaMinor: 0 },
        { kind: 'adjusted', isMarker: false, mediaMinor: 700, note: 'Goodwill' },
      ],
      nextCursor: null,
    });
    for (const answer of [overview, list]) expect(JSON.stringify(answer)).not.toMatch(PRIVATE);

    // The tenant sees who looked; the log of the platform keeps no reads.
    const access = { action: 'staff_access.config_read' };
    expect(await tenantLog(tenantId, support.staffId)).toMatchObject([
      { ...access, procedure: 'advertisingFunds.funds.get' },
      { ...access, procedure: 'advertisingFunds.funds.list' },
    ]);
    expect(await staffLog(support.staffId)).toEqual([]);
  });

  it('list: page by page, and a cursor of tenant A gives only rows of B', async () => {
    const [a, b] = [await eurTenant(), await eurTenant()];
    for (const n of [1, 2, 3]) {
      await book(b.db, `adjust:${n}`, 10 * n);
      await book(a.db, `adjust:${n}`, n);
    }
    const first = await ok<Page>('list', { tenantId: a.tenantId, limit: 2 });
    expect(first.rows.map(({ mediaMinor }) => mediaMinor)).toEqual([3, 2]);
    const cursor = first.nextCursor;
    const rest = await ok<Page>('list', { tenantId: a.tenantId, cursor });
    expect(rest).toMatchObject({ rows: [{ mediaMinor: 1 }], nextCursor: null });
    const others = await ok<Page>('list', { tenantId: b.tenantId, cursor });
    // B's second row was written just before the row of A the cursor names.
    expect(others.rows.map(({ mediaMinor }) => mediaMinor)).toEqual([20, 10]);
  });

  it('adjust: booked with the staff actor, one row in each log, the reason in the ledger alone', async () => {
    const { tenantId } = await eurTenant();
    const other = await eurTenant();
    const input = { tenantId, mediaMinor: 5_000, reason: 'Goodwill for the outage' };
    expect(await ok('adjust', input)).toEqual({ leftMinor: 5_000 });
    expect(await ok('list', { tenantId }, support)).toMatchObject({
      rows: [{ kind: 'adjusted', mediaMinor: 5_000, note: 'Goodwill for the outage' }],
    });
    const log = await tenantLog(tenantId, owner.staffId);
    expect(log).toMatchObject([
      { action: 'staff_access.config_write', procedure: 'advertisingFunds.funds.adjust' },
      {
        action: 'advertising.funds.adjusted',
        detail: { changes: { leftMinor: [0, 5_000] }, chargeId: null, voided: [] },
      },
    ]);
    const written = await staffLog(owner.staffId);
    expect(written).toEqual([
      {
        action: 'advertisingFunds.funds.adjust',
        target: `tenant:${tenantId}`,
        input: { tenantId, mediaMinor: 5_000, reason: '[redacted]' },
      },
    ]);
    expect(JSON.stringify([log, written])).not.toContain('outage');
    expect(await rowsOf(other.tenantId)).toEqual([]);
  });

  it('adjust: a tenant without a currency is given one; another one afterwards is refused', async () => {
    const { tenantId, db } = await eurTenant();
    await fund(db, { currency: null });
    const input = { tenantId, mediaMinor: 700, reason: 'Our own company' };
    const refused = async (more: object) =>
      expect(issuesOf(await call('adjust', { ...input, ...more }))).toEqual([
        { path: 'currency', code: 'invalid_value' },
      ]);
    for (const more of [{}, { currency: 'sek' }, { currency: 'XXX' }]) await refused(more);
    expect(await ok('get', { tenantId })).toMatchObject({ currency: null });
    expect(await ok('adjust', { ...input, currency: 'SEK' })).toEqual({ leftMinor: 700 });
    await refused({ currency: 'EUR' });
    expect(await ok('get', { tenantId })).toMatchObject({
      currency: 'SEK',
      ledger: { leftMinor: 700, currency: 'SEK' },
    });
    expect((await staffLog(owner.staffId)).at(-1)).toMatchObject({ input: { currency: 'SEK' } });
  });

  it('adjust: a request sent twice books once; the same amount again is another request', async () => {
    const { tenantId } = await eurTenant();
    const input = { tenantId, mediaMinor: 300, reason: 'Goodwill' };
    const requestId = newId();
    expect(await sent('adjust', input, requestId)).toEqual({ leftMinor: 300 });
    expect(await sent('adjust', input, requestId)).toEqual({ leftMinor: 300 });
    expect(await ok('adjust', input)).toEqual({ leftMinor: 600 });
    expect(await rowsOf(tenantId)).toEqual([300, 300]);
    // Taking all out: the second one is the first again, and not refused for want of money.
    const out = { tenantId, mediaMinor: -600, reason: 'Typed twice' };
    const again = newId();
    expect(await sent('adjust', out, again)).toEqual({ leftMinor: 0 });
    expect(await sent('adjust', out, again)).toEqual({ leftMinor: 0 });
    expect(await leftOf(tenantId)).toBe(0);
  });

  it('adjust: money put in makes the unpaid renewal anew, and the member is told', async () => {
    const { tenantId, db, userId, budgetMinor, month } = await unpaidTenant(stripe, mock.url);
    // Enough for the month and for all that the last one could still cost.
    await ok('adjust', { tenantId, mediaMinor: 3 * budgetMinor, reason: 'Our own company' });
    const charges = await db.read((tx) =>
      tx.query(
        `select state, media_minor::int as media, through_month as month from tenant.ads_charges
          where tenant_id = $1::uuid and purpose = 'renewal' order by id`,
        [tx.tenantId],
      ),
    );
    expect(charges).toEqual([
      { state: 'void', media: budgetMinor, month },
      { state: 'paid', media: 0, month },
    ]);
    expect(await ok('get', { tenantId })).toMatchObject({ budgetMinor, renew: true, charges: [] });
    const told = await db.read((tx) =>
      tx.query('select user_id, kind from tenant.notifications where tenant_id = $1::uuid', [
        tx.tenantId,
      ]),
    );
    expect(told).toEqual([{ user_id: userId, kind: 'advertising.funds.renewed' }]);
  });

  it('refund: pays back at Stripe once, with one row in the log; of a closed tenant too', async () => {
    const tenant = await stoppedTenant(stripe, mock.url, { stoppedDays: 8 });
    const { tenantId, mediaMinor, invoiceId } = tenant;
    await closeTenant(tenantId);
    expect(await ok('get', { tenantId }, support)).toMatchObject({
      refundableMinor: mediaMinor,
      renew: false,
    });
    // An id in capitals is the same tenant; what is kept at Stripe has it as everywhere else.
    const asked = { tenantId: tenantId.toUpperCase() };
    expect(await ok('refund', asked)).toEqual({ refundMinor: mediaMinor });
    const { data: notes } = await stripe.creditNotes.list({ invoice: invoiceId });
    expect(notes).toMatchObject([{ metadata: { tenantId } }]);
    expect(await ok('get', { tenantId }, support)).toMatchObject({
      refundableMinor: 0,
      ledger: { leftMinor: 0 },
    });
    expect(await staffLog(owner.staffId)).toEqual([
      {
        action: 'advertisingFunds.funds.refund',
        target: `tenant:${asked.tenantId}`,
        input: asked,
      },
    ]);
    // The change itself names the staff member in the tenant's log.
    const actions = (await tenantLog(tenantId, owner.staffId)).map(({ action }) => action);
    expect(actions).toEqual(['staff_access.config_write', 'advertising.funds.refund_booked']);
    expect(await ok('refund', { tenantId })).toEqual({ refundMinor: 0 });
    expect((await stripe.creditNotes.list({ invoice: invoiceId })).data).toHaveLength(1);
  });

  it('refund: of a workspace closed while its collection ran, once the closing job ended it', async () => {
    const { tenantId, db, mediaMinor } = await stoppedTenant(stripe, mock.url, { stoppedDays: 0 });
    // Collection runs: nobody stopped it before the closing.
    await fund(db, { renew: true, stoppedAt: null });
    await closeTenant(tenantId);
    expect((await call('refund', { tenantId })).data).toMatchObject({
      data: { reason: 'spend_open' },
    });
    const from = new Date();
    await runCloseout(closeoutContext(db), { stripe });
    const { stoppedAt } = (await ok('get', { tenantId })) as { stoppedAt: string };
    expect(new Date(stoppedAt).getTime()).toBeGreaterThanOrEqual(from.getTime());
    // The week in which spending may still be booked is over.
    await fund(db, { stoppedAt: new Date(Date.now() - 7 * 86_400_000) });
    expect(await ok('refund', { tenantId })).toEqual({ refundMinor: mediaMinor });
    expect(await ok('get', { tenantId })).toMatchObject({ refundableMinor: 0, renew: false });
  });

  it('compare: line by line in the order given, each tenant opened once in its log', async () => {
    const [a, b] = [await eurTenant(), await eurTenant()];
    for (const { db } of [a, b]) await book(db, 'adjust:1', 100_000);
    await spend(a.db, 'act_1', '2026-11-30', 10_000);
    await spend(a.db, 'act_1', '2026-12-01', 500);
    await spend(b.db, 'act_1', '2026-11-05', 7_000);
    const line = (tenantId: string, month: string, invoicedMinor: number, currency = 'EUR') => ({
      tenantId,
      accountId: 'act_1',
      month,
      invoicedMinor,
      currency,
    });
    const lines = [
      line(a.tenantId, '2026-11', 10_100),
      line(b.tenantId, '2026-11', 10_000),
      line(a.tenantId, '2026-12', 0),
      line(b.tenantId, '2026-11', 7_000, 'USD'),
    ];
    const echo = (i: number) => {
      const { invoicedMinor: _, currency: __, ...rest } = lines[i] as (typeof lines)[number];
      return rest;
    };
    expect(await ok('compare', { lines }, support)).toEqual({
      lines: [
        { ...echo(0), ledgerMinor: 10_000, diffMinor: -100, diffBp: -100, ok: true },
        { ...echo(1), ledgerMinor: 7_000, diffMinor: -3_000, diffBp: -3_000, ok: false },
        { ...echo(2), ledgerMinor: 500, diffMinor: 500, diffBp: null, ok: false },
        { ...echo(3), ledgerMinor: 0, diffMinor: -7_000, diffBp: -10_000, ok: false },
      ],
    });
    for (const { tenantId } of [a, b]) {
      expect(await tenantLog(tenantId, support.staffId)).toMatchObject([
        { action: 'staff_access.config_read', procedure: 'advertisingFunds.funds.compare' },
      ]);
    }
    expect(await staffLog(support.staffId)).toEqual([]);
    expect(await ok('compare', { lines: [] })).toEqual({ lines: [] });
  });
});

describe('advertisingFunds.funds: refused', () => {
  let tenantId: string;
  let db: TenantDb;
  beforeAll(async () => {
    ({ tenantId, db } = await eurTenant());
    await book(db, 'adjust:1', 1_000);
  });
  const line = () => ({
    tenantId,
    accountId: 'act_1',
    month: '2026-12',
    invoicedMinor: 0,
    currency: 'EUR',
  });
  const reason = 'Goodwill';
  /** Every procedure with an input that would do. */
  const inputs = (id = tenantId): [string, string, Record<string, unknown>][] => [
    ['get', 'advertising.read', { tenantId: id }],
    ['list', 'advertising.read', { tenantId: id }],
    ['adjust', 'advertising.money', { tenantId: id, mediaMinor: 1, reason }],
    ['refund', 'advertising.money', { tenantId: id }],
    ['compare', 'advertising.read', { lines: [{ ...line(), tenantId: id }] }],
  ];
  /** The money is as it was, and neither log says that somebody did something. */
  const nothingDone = async () => {
    expect(await staffLog(owner.staffId)).toEqual([]);
    expect(await staffLog(support.staffId)).toEqual([]);
    expect(await leftOf(tenantId)).toBe(1_000);
    expect(await rowsOf(tenantId)).toEqual([1_000]);
  };

  it('each procedure without its permission, whatever else the role holds', async () => {
    const staffId = newId();
    for (const [name, permission, input] of inputs()) {
      const app = adminTestApp({
        session: { staffId, roleKey: 'almost', secondFactor: true },
        rolePermissions: () => STAFF_PERMISSIONS.filter((p) => p !== permission),
      });
      const res = await app.call(`advertisingFunds.funds.${name}`, input);
      expect(res.status, name).toBe(403);
      expect(res.data, name).toMatchObject({ code: 'FORBIDDEN' });
    }
    expect(await tenantLog(tenantId, staffId)).toEqual([]);
    await nothingDone();
  });

  it('support reads and cannot write', async () => {
    for (const [name, permission, input] of inputs()) {
      const { status } = await call(name, input, support);
      expect(status, name).toBe(permission === 'advertising.read' ? 200 : 403);
    }
    await nothingDone();
  });

  it('a malformed tenant id, and a tenant that does not exist', async () => {
    for (const bad of ['', 'x', `${tenantId} `, `${tenantId}'--`, 'a\u0000b']) {
      for (const [name, , input] of inputs(bad)) {
        const path = name === 'compare' ? 'lines.0.tenantId' : 'tenantId';
        expect(issuesOf(await call(name, input)), name).toEqual([{ path, code: 'invalid_id' }]);
      }
    }
    const missing = newId();
    for (const [name, , input] of inputs(missing)) {
      const res = await call(name, input);
      expect(res.status, name).toBe(404);
      expect(res.data, name).toMatchObject({ code: 'NOT_FOUND' });
    }
    // One unknown tenant among the lines: none of them is opened.
    const lines = [line(), { ...line(), tenantId: missing }];
    expect((await call('compare', { lines })).status).toBe(404);
    expect(await tenantLog(tenantId, owner.staffId)).toEqual([]);
    await nothingDone();
  });

  it('a number, a text or a cursor that is none, each by its member', async () => {
    const refused = async (name: string, input: Record<string, unknown>, path: string) =>
      expect(issuesOf(await call(name, input)), JSON.stringify(input)).toEqual([
        { path, code: 'invalid_value' },
      ]);
    for (const limit of [0, 101, 1.5]) await refused('list', { tenantId, limit }, 'limit');
    await refused('list', { tenantId, cursor: 'x' }, 'cursor');
    for (const mediaMinor of [0, 0.5, 2 ** 53]) {
      await refused('adjust', { tenantId, mediaMinor, reason }, 'mediaMinor');
    }
    for (const bad of ['ab', 'x'.repeat(501), 'a\u0000bc']) {
      await refused('adjust', { tenantId, mediaMinor: 1, reason: bad }, 'reason');
    }
    for (const [member, value] of [
      ['accountId', ''],
      ['month', '2026-13'],
      ['invoicedMinor', -1],
      ['currency', 'eur'],
    ] as const) {
      const lines = [line(), { ...line(), [member]: value }];
      await refused('compare', { lines }, `lines.1.${member}`);
    }
    const many = await call('compare', { lines: Array.from({ length: 501 }, line) });
    expect(issuesOf(many)).toEqual([{ path: 'lines', code: 'too_many' }]);
    // No amount without a currency: the first row would bind the ledger to one.
    const none = await eurTenant();
    await fund(none.db, { currency: null });
    await refused('adjust', { tenantId: none.tenantId, mediaMinor: 1, reason }, 'currency');
    await nothingDone();
  });

  it('500 lines are answered', async () => {
    const lines = Array.from({ length: 500 }, line);
    expect((await ok<{ lines: unknown[] }>('compare', { lines })).lines).toHaveLength(500);
  });

  it('below 0, and a refund while spending is open: a conflict with its reason', async () => {
    const below = await call('adjust', { tenantId, mediaMinor: -1_001, reason });
    expect(below.status).toBe(409);
    expect(below.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'below_zero' } });
    await nothingDone();

    const open = await stoppedTenant(stripe, mock.url, { stoppedDays: 6 });
    const refused = await call('refund', { tenantId: open.tenantId });
    expect(refused.status).toBe(409);
    expect(refused.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'spend_open' } });
    expect(await leftOf(open.tenantId)).toBe(open.mediaMinor);
    await nothingDone();
  });
});
