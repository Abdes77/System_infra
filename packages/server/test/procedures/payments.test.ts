// The procedures of the tenant's payment account (step TWS9S03; autobuild/SPEC.md Q45.902): who
// may see, connect and disconnect it, and what they answer. What a connect does at Stripe is
// proven in ../tenant-payments/accounts.test.ts. And `payments.refund` (step TWS9S07; Q45.907): who
// may give money back; how it is done is proven in ../tenant-payments/refunds.test.ts.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setPaymentProviderForTests } from '../../src/tenant-payments/provider/index.ts';
import type { AccountState } from '../../src/tenant-payments/types.ts';
import { testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { grantFeatures } from '../inbox/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import {
  type AppRig,
  type Paid,
  refundRowsOf,
  startPaymentsRig,
} from '../tenant-payments/payments-rig.ts';
import { giveAccount, setStage } from '../tenant-payments/support.ts';
import { answer, crmWorkspace, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const GET = 'payments.account.get';
const CONNECT = 'payments.account.connect';
const DISCONNECT = 'payments.account.disconnect';
const INPUTS: [string, unknown][] = [
  [GET, undefined],
  [CONNECT, { country: 'SE' }],
  [DISCONNECT, undefined],
];

interface Status {
  configured: boolean;
  testMode: boolean;
  state: string;
  updatedAt: string | null;
}
interface ErrorBody {
  code: string;
  data?: { reason?: string; issues?: { path: string; code: string; message?: string }[] };
}

const app = testApp();
let rig: AppRig;
/** Tenant payments on. */
let ws: Workspace;
/** Tenant payments on too: another tenant. */
let other: Workspace;
/** Tenant payments off. */
let plain: Workspace;

const call = <T = ErrorBody>(
  path: string,
  input?: unknown,
  w: Workspace = ws,
  session: { cookie: string } = w.members.admin.session,
) => answer<T>(app.as(session, w.host).call(path, input));
const status = async (w: Workspace = ws) => {
  const res = await call<Status>(GET, undefined, w);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
const rowOf = (w: Workspace) => platformApi().payment_account_get(w.tenantId);

/** Gives the tenant a new account in this state, as if it had been connected. */
async function plant(w: Workspace, state: AccountState): Promise<string> {
  const api = platformApi();
  const old = await rowOf(w);
  if (old) await api.payment_account_set(w.tenantId, old.accountId, 'closed', old.askedAt);
  const accountId = `acct_${newId().replaceAll('-', '')}`;
  await api.payment_account_put(w.tenantId, 'stripe', accountId);
  const row = await rowOf(w);
  if (row && state !== 'open') {
    expect(await api.payment_account_set(w.tenantId, accountId, state, row.askedAt)).toBe(true);
  }
  return accountId;
}

/** How long ago the person of this session proved who they are. */
async function signedInAgo(session: { cookie: string }, minutes: number): Promise<void> {
  const token = decodeURIComponent(session.cookie.split('=')[1] ?? '').split('.')[0];
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query(
      `update auth.session set authenticated_at = now() - make_interval(mins => $2::int)
        where token = $1 returning id`,
      [token, minutes],
    ),
  );
  expect(rows).toHaveLength(1);
}

beforeAll(async () => {
  rig = await startPaymentsRig();
  ws = await crmWorkspace();
  other = await crmWorkspace();
  plain = await crmWorkspace();
  // Before any request: the request path caches a tenant's features.
  await grantFeatures(ws.tenantId, ['payments.tenant']);
  await grantFeatures(other.tenantId, ['payments.tenant']);
}, 120_000);
// One place removes the staff members `supportSession` made for this file.
afterAll(removeSupportStaff);
afterAll(() => rig.close());
beforeEach(() => {
  rig.use();
  setPaymentProviderForTests(undefined);
});

describe('who may', () => {
  it('NOT_FOUND for every procedure when the feature is off', async () => {
    for (const [path, input] of INPUTS) {
      const res = await call(path, input, plain);
      expect([res.status, res.data.code], path).toEqual([404, 'NOT_FOUND']);
    }
  });

  it('FORBIDDEN for every procedure without the grant customize', async () => {
    for (const role of ['sales', 'viewer', 'limited'] as const) {
      for (const [path, input] of INPUTS) {
        const res = await call(path, input, ws, ws.members[role].session);
        expect([res.status, res.data.code], `${role} ${path}`).toEqual([403, 'FORBIDDEN']);
      }
    }
    expect(await rowOf(ws)).toBeNull();
  });

  it('SIGNIN_REQUIRED for connect with a sign-in older than 15 minutes; get and disconnect answer', async () => {
    const { session } = other.members.admin;
    await signedInAgo(session, 16);
    try {
      rig.sent.length = 0;
      const res = await call(CONNECT, { country: 'SE' }, other);
      expect(res.status).toBe(403);
      expect(res.data).toMatchObject({ code: 'SIGNIN_REQUIRED', data: { reason: 'fresh' } });
      expect(rig.sent).toEqual([]);
      expect(await rowOf(other)).toBeNull();
      expect((await status(other)).state).toBe('none');
      await plant(other, 'ready');
      const gone = await call<Status>(DISCONNECT, undefined, other);
      expect([gone.status, gone.data.state]).toEqual([200, 'closed']);
    } finally {
      await signedInAgo(session, 0);
    }
  });

  it('a support session sees the state and may not connect or disconnect', async () => {
    const accountId = await plant(ws, 'ready');
    const support = await supportSession(app, ws.members.admin.userId, ws);
    const seen = await call<Status>(GET, undefined, ws, support);
    expect([seen.status, seen.data.state]).toEqual([200, 'ready']);
    expect(JSON.stringify(seen.data)).not.toContain(accountId);
    rig.sent.length = 0;
    for (const [path, input] of INPUTS.slice(1)) {
      const res = await call(path, input, ws, support);
      expect([res.status, res.data.code], path).toEqual([403, 'FORBIDDEN']);
    }
    expect(rig.sent).toEqual([]);
    expect(await rowOf(ws)).toMatchObject({ accountId, state: 'ready' });
  });

  it('an administrator of another tenant reaches nothing of this one, whatever id they send', async () => {
    const accountId = await plant(ws, 'ready');
    const theirs = other.members.admin.session;
    for (const [path, input] of INPUTS) {
      const res = await call(path, input, ws, theirs);
      expect(res.status, path).toBeGreaterThanOrEqual(401);
      expect(res.status, path).toBeLessThan(500);
    }
    // On their own host an id in the input is no input: they get an account of their own.
    const row = await rowOf(other);
    if (row && row.state !== 'closed') await call(DISCONNECT, undefined, other);
    const named = { country: 'SE', accountId, tenantId: ws.tenantId };
    const res = await call<{ url: string }>(CONNECT, named, other);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect((await rowOf(other))?.accountId).not.toBe(accountId);
    await call(DISCONNECT, { accountId, tenantId: ws.tenantId }, other);
    expect(await rowOf(ws)).toMatchObject({ accountId, state: 'ready' });
  });
});

describe('the state', () => {
  it('says so when this deployment has no key: get and disconnect answer, connect is refused', async () => {
    await plant(ws, 'open');
    setPaymentProviderForTests(null);
    expect(await status()).toMatchObject({ configured: false, testMode: false, state: 'open' });
    const res = await call(CONNECT, { country: 'SE' });
    expect([res.status, res.data.code]).toEqual([422, 'VALIDATION']);
    expect(res.data.data?.issues).toEqual([{ path: 'account', code: 'payments_not_configured' }]);
    const gone = await call<Status>(DISCONNECT);
    expect(gone.data).toMatchObject({ configured: false, state: 'closed' });
  });

  it('answers each state with its time and never an account id, and calls nobody', async () => {
    rig.sent.length = 0;
    expect(await status(await freshWorkspace())).toEqual({
      configured: true,
      testMode: true,
      state: 'none',
      updatedAt: null,
    });
    for (const state of ['open', 'ready', 'limited', 'closed'] as const) {
      const accountId = await plant(ws, state);
      const seen = await status();
      const updatedAt = (await rowOf(ws))?.updatedAt.toISOString();
      expect(seen).toEqual({ configured: true, testMode: true, state, updatedAt });
      expect(JSON.stringify(seen)).not.toContain(accountId);
    }
    expect(rig.sent).toEqual([]);
  });

  it('testMode is false with a live key', async () => {
    vi.stubEnv('STRIPE_CONNECT_SECRET_KEY', 'sk_live_planted7Qm4XzR9connect');
    try {
      expect(await status()).toMatchObject({ configured: true, testMode: false });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

/** Another tenant with tenant payments on, that never had an account. */
async function freshWorkspace(): Promise<Workspace> {
  const made = await crmWorkspace();
  await grantFeatures(made.tenantId, ['payments.tenant']);
  return made;
}

describe('connect and disconnect', () => {
  it('refuses a malformed country before anything is asked', async () => {
    rig.sent.length = 0;
    for (const country of ['se', 'SWE', 'S', '', ' SE', 'S1', 'SE\n', null, undefined]) {
      const res = await call(CONNECT, { country }, other);
      expect([res.status, res.data.code], JSON.stringify(country)).toEqual([400, 'BAD_REQUEST']);
    }
    expect(rig.sent).toEqual([]);
  });

  it('connects, gives the page again, says when it is ready, and disconnects', async () => {
    const w = await freshWorkspace();
    const first = await call<{ state: string; url: string }>(CONNECT, { country: 'SE' }, w);
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    expect(first.data).toEqual({ state: 'open', url: expect.stringMatching(/^https:\/\//) });
    const accountId = (await rowOf(w))?.accountId as string;
    expect(JSON.stringify(first.data)).not.toContain(accountId);
    const book = rig.mock.connect.books().accounts.find((a) => a.account === accountId);
    expect(book?.object).toMatchObject({
      contact_email: w.members.admin.email,
      identity: { country: 'SE' },
      metadata: { erp_tenant: w.tenantId },
    });

    const again = await call<{ state: string; url: string }>(CONNECT, { country: 'SE' }, w);
    expect(again.data.state).toBe('open');
    expect(again.data.url).not.toBe(first.data.url);

    await rig.mock.connect.setAccount(accountId, { cardPayments: true, payouts: true });
    const ready = await call(CONNECT, { country: 'SE' }, w);
    expect([ready.status, ready.data.code]).toEqual([409, 'CONFLICT']);
    expect(ready.data.data?.reason).toBe('payments_connected');
    expect((await status(w)).state).toBe('ready');

    await rig.mock.connect.setAccount(accountId, { cardPayments: false });
    const limited = await call<{ state: string }>(CONNECT, { country: 'SE' }, w);
    expect([limited.status, limited.data.state]).toEqual([200, 'limited']);

    const gone = await call<Status>(DISCONNECT, undefined, w);
    expect(gone.data).toMatchObject({ configured: true, testMode: true, state: 'closed' });
    const next = await call<{ state: string }>(CONNECT, { country: 'NO' }, w);
    expect([next.status, next.data.state]).toEqual([200, 'open']);
    expect((await rowOf(w))?.accountId).not.toBe(accountId);
  });

  it("a refusal of Stripe is VALIDATION with Stripe's code and nothing else", async () => {
    await plant(ws, 'open');
    const res = await call(CONNECT, { country: 'SE' });
    expect([res.status, res.data.code]).toEqual([422, 'VALIDATION']);
    expect(res.data.data?.issues).toEqual([
      { path: 'account', code: 'payments_provider_refused', message: 'not_found' },
    ]);
    expect(JSON.stringify(res.data)).not.toMatch(/acct_/);
  });
});

describe('payments.refund', () => {
  const REFUND = 'payments.refund';
  const ALL = 24_950;
  /** A payment of the workspace that was paid, on an account of its own. */
  async function paidOf(w: Workspace): Promise<Paid> {
    const row = await rowOf(w);
    if (row && row.state !== 'closed') {
      await platformApi().payment_account_set(w.tenantId, row.accountId, 'closed', row.askedAt);
    }
    const accountId = await giveAccount(rig, w.tenantId);
    return rig.paid({ tenantId: w.tenantId, host: w.host, db: w.db, accountId });
  }
  const input = (p: Paid, amountMinor = 1_000) => ({
    paymentId: p.paymentId,
    amountMinor,
    commandId: newId(),
  });
  /** Nothing was given back, here or there. */
  async function untouched(p: Paid) {
    expect(await refundRowsOf(p)).toEqual([]);
    expect(rig.refundsAt(p.intentId)).toEqual([]);
  }

  it('gives money back and answers the payment, nothing more; the repeat is the same refund', async () => {
    const p = await paidOf(ws);
    const part = input(p);
    for (let n = 0; n < 2; n += 1) {
      const res = await call(REFUND, part);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data).toEqual({
        paymentId: p.paymentId,
        state: 'partly_refunded',
        dispute: null,
        amountMinor: ALL,
        currency: 'SEK',
        receivedMinor: ALL,
        receivedCurrency: 'SEK',
        refundedMinor: 1_000,
      });
    }
    expect(await refundRowsOf(p)).toMatchObject([{ created_by: ws.members.admin.userId }]);
    expect(rig.refundsAt(p.intentId)).toHaveLength(1);
    const more = await call(REFUND, input(p, ALL));
    expect([more.status, more.data.code]).toEqual([422, 'VALIDATION']);
    expect(more.data.data?.issues).toEqual([{ path: 'amountMinor', code: 'refund_too_large' }]);
    const taken = await call(REFUND, { ...part, amountMinor: 1 });
    expect(taken.data.data?.issues).toEqual([{ path: 'commandId', code: 'key_reused' }]);
  });

  it('while payments are switched off for the tenant', async () => {
    const w = await freshWorkspace();
    const p = await paidOf(w);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_overrides set features = features || '{"payments.tenant": false}'
          where tenant_id = $1::uuid`,
        [w.tenantId],
      ),
    );
    const off = testApp();
    const as = off.as(w.members.admin.session, w.host);
    expect((await answer<ErrorBody>(as.call(GET))).status).toBe(404);
    const res = await answer<{ state: string }>(as.call(REFUND, input(p, ALL)));
    expect([res.status, res.data.state]).toEqual([200, 'refunded']);
  });

  it('NOT_FOUND for any id where there never was a payment, and for a payment of another tenant', async () => {
    const p = await paidOf(ws);
    for (const w of [plain, other]) {
      for (const paymentId of [p.paymentId, newId()]) {
        const res = await call(REFUND, { ...input(p), paymentId }, w);
        expect([res.status, res.data.code]).toEqual([404, 'NOT_FOUND']);
        expect(JSON.stringify(res.data)).not.toContain(p.input.referenceId);
      }
    }
    // Nor with their session on the host of this one.
    const theirs = await call(REFUND, input(p), ws, other.members.admin.session);
    expect([401, 403]).toContain(theirs.status);
    await untouched(p);
  });

  it('FORBIDDEN without the grant and in a support session, SIGNIN_REQUIRED for an old sign-in', async () => {
    const p = await paidOf(ws);
    for (const role of ['sales', 'viewer', 'limited'] as const) {
      const res = await call(REFUND, input(p), ws, ws.members[role].session);
      expect([res.status, res.data.code], role).toEqual([403, 'FORBIDDEN']);
    }
    const support = await supportSession(app, ws.members.admin.userId, ws);
    const staff = await call(REFUND, input(p), ws, support);
    expect([staff.status, staff.data.code]).toEqual([403, 'FORBIDDEN']);
    const { session } = ws.members.admin;
    await signedInAgo(session, 16);
    try {
      const old = await call(REFUND, input(p));
      expect(old.data).toMatchObject({ code: 'SIGNIN_REQUIRED', data: { reason: 'fresh' } });
    } finally {
      await signedInAgo(session, 0);
    }
    await untouched(p);
  });

  it('refuses a malformed input before anything is asked', async () => {
    const p = await paidOf(ws);
    rig.sent.length = 0;
    for (const change of [
      { paymentId: 'x' },
      { commandId: '1' },
      { amountMinor: '1000' },
      { amountMinor: null },
    ]) {
      const res = await call(REFUND, { ...input(p), ...change });
      expect([res.status, res.data.code], JSON.stringify(change)).toEqual([400, 'BAD_REQUEST']);
    }
    expect(rig.sent).toEqual([]);
    const half = await call(REFUND, input(p, 0.5));
    expect(half.data.data?.issues).toEqual([{ path: 'amountMinor', code: 'invalid_amount' }]);
    await untouched(p);
  });

  it("a refusal of Stripe is VALIDATION with Stripe's code and nothing else", async () => {
    const p = await paidOf(ws);
    rig.connect.fail('refunds.create', 400);
    const res = await call(REFUND, input(p));
    expect([res.status, res.data.code]).toEqual([422, 'VALIDATION']);
    expect(res.data.data?.issues).toMatchObject([{ path: 'payment', code: 'refund_refused' }]);
    expect(JSON.stringify(res.data)).not.toMatch(/acct_|pi_mock|cs_test/);
  });

  it('goes on while the workspace is read-only or shut for not paying us; connecting does not', async () => {
    for (const stage of ['restricted', 'shut'] as const) {
      const w = await freshWorkspace();
      const p = await paidOf(w);
      await setStage(w.tenantId, stage);
      const res = await call<{ refundedMinor: number }>(REFUND, input(p), w);
      expect([res.status, res.data.refundedMinor], stage).toEqual([200, 1_000]);
      expect(rig.refundsAt(p.intentId), stage).toHaveLength(1);
      const connect = await call('payments.account.connect', { country: 'SE' }, w);
      expect([connect.status, connect.data.code], stage).toEqual([
        402,
        stage === 'shut' ? 'TENANT_LOCKED' : 'TENANT_READ_ONLY',
      ]);
    }
  });
});
