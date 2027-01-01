// K1, payments by a tenant's own customers (track TWS9, step TWS9S09): the attacks of
// docs/design/part-45.md section 13 (payment events, amounts, tokens) and of autobuild/SPEC.md,
// "Independent review", through the whole client app with the stand-in for Stripe behind the gate.
// Tenant A is the attacker's: two administrators and a member without `customize`, signed in just
// now. B and C are the targets. D and E are tenants an attack uses up. Every case is titled
// `TWS9 attack <n>: ...` and its comment names the guard it is about.
//
// The stand-in gives back whatever it is asked for (`enforceRefundLimit: false`), so what keeps a
// refund within a payment here is our own lock and not Stripe's.
//
//   1  a signed event of A's account that names B's payment, by session, by intent and by claim, and
//      one of B's account that names A's: nothing of the other tenant is read, asked or written;
//   2  A pays a page of its own that claims B's payment: B's is not paid;
//   3  A pays a page of its own that claims its own payment, for less, in another currency, in test
//      mode: at most `differs`, never `paid`;
//   4  a changed body, the secret of our own billing, an old signature, an event sent again;
//   5  the pay address: B's on other hosts, guessed, over, made for something else, uncounted; a way
//      back to a website of B;
//   6  `payments.refund` and `acceptPayment` by A with B's payment, B's command and C's payment;
//   7  `connect` and `disconnect` of A that name B's account wherever an input could carry it;
//   8  a late event of an account A gave up, and of the account of a tenant that was deleted;
//   9  refunds, acceptances and looks at once, after forgotten keys and in the wrong order; a wrong
//      key of the platform and a revoked account;
//  10  a support session, a sign-in of 16 minutes, a member without `customize`;
//  11  plain SQL as the app's two roles;
//  12  no key, signature, token, page, card data or person in a log, report, audit row, event or
//      answer of all of the above, and ids and codes only where nobody of the tenant acted.
import { createHmac, hkdfSync } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type Actor, commitChange, ForbiddenError, platformApi, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { NotFoundError } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_WEBHOOK_SECRET, signature } from '../../../../tools/stripe-mock/server.mjs';
import { registerServerJobs } from '../../src/index.ts';
import { refreshAccount } from '../../src/tenant-payments/accounts.ts';
import { applySnapshot, readLook } from '../../src/tenant-payments/apply.ts';
import { acceptPayment, preparePayment, refundPayment } from '../../src/tenant-payments/index.ts';
import { openPayment } from '../../src/tenant-payments/open.ts';
import { type PaymentProvider, paymentProvider } from '../../src/tenant-payments/provider/index.ts';
import { setPaymentSeamsForTests } from '../../src/tenant-payments/seams.ts';
import type { TestSession } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { inChange } from '../inbox/support.ts';
import type { Workspace } from '../procedures/support.ts';
import { makeSite, nameSite, removeSiteNames, setFeatures, setOverdue } from '../sites/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { officeOf, signedInAgo } from '../tenant-payments/office.ts';
import {
  type AppRig,
  auditOf,
  effectsOf,
  eventsOf,
  idOf,
  onEffect,
  type Paid,
  plannedTenant,
  refundEffectsOf,
  refundRowsOf,
  runOnce,
  runRefundJob,
  type Started,
  setStored,
  startPaymentsRig,
  storedPayment,
  TEST_PURPOSE,
} from '../tenant-payments/payments-rig.ts';
import {
  type Delivered,
  type PayingTenant,
  PLANTED_KEY,
  PLANTED_SITES_KEY,
  paymentInput,
  testSeams,
  tokenOf,
} from '../tenant-payments/support.ts';
import { APP_HOST, asTableOwner, changed, fingerprint, type Tenant } from './world.ts';

const ALL = 24_950;
const run = newId().replaceAll('-', '').slice(-10);
/** Planted where a payer's own data goes. */
const PAYER = `payer-${run}@mark.example.test`;
const GOODS = `Chair ${run}`;
const LINES = [{ name: GOODS, quantity: 1, unitMinor: ALL, kind: 'item' as const }];
const seedActor: Actor = { userId: null, staffId: null, requestId: 'k1-payments' };

type Attacker = PayingTenant & Record<'admin' | 'second' | 'member', TestSession>;
let rig: AppRig;
let a: Attacker;
let b: PayingTenant;
let c: PayingTenant;

// ---------- what the whole run says, for attack 12 ----------

const logged: string[] = [];
const reported: string[] = [];
/** Every answer of the app: status, headers and body. */
const answered: string[] = [];
/** Secrets as they came up, by name. */
const secrets = new Map<string, string>();
const tenants = new Set<string>();
let sentry: Server;

// ---------- helpers ----------

interface Answer {
  status: number;
  code: string | null;
  issue: string | null;
  data: Record<string, unknown>;
}
/** Calls a procedure on A's host. */
async function call(
  who: { cookie: string },
  procedure: string,
  input?: unknown,
  { host = a.host, query = '', headers = {} as Record<string, string> } = {},
): Promise<Answer> {
  const path = procedure.split('.').join('/');
  const res = await rig.app.fetch(
    new Request(`https://${host}/api/rpc/${path}${query}`, {
      method: 'POST',
      headers: {
        ...{ origin: `https://${host}`, 'content-type': 'application/json', cookie: who.cookie },
        ...headers,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  const data = (text ? JSON.parse(text).json : null) as Record<string, unknown>;
  const issues = (data?.data as { issues?: { path: string; code: string }[] } | undefined)?.issues;
  return {
    status: res.status,
    code: (data?.code as string | undefined) ?? null,
    issue: issues?.map((i) => `${i.path} ${i.code}`).join() ?? null,
    data,
  };
}
const refundOf = (p: { paymentId: string }, amountMinor: number, commandId = newId()) => ({
  ...{ paymentId: p.paymentId, amountMinor, commandId },
});
const actorOf = (session: TestSession): Actor => ({
  ...{ userId: session.userId, staffId: null, requestId: `k1-payments-${newId()}` },
});
const accept = (p: { paymentId: string }, who = a.admin, commandId = newId()) =>
  acceptPayment(a.db, actorOf(who), { paymentId: p.paymentId, commandId });
/** The codes of a refusal; any other error is thrown on. */
function refusal(error: unknown): string {
  if (!(error instanceof ValidationError)) throw error;
  return error.issues.map((i) => i.code).join();
}

const asTenant = (t: PayingTenant) =>
  ({ ids: { tenantId: t.tenantId, ownerId: newId() } }) as unknown as Tenant;
/** Runs an attack; every row of B and C, tenant tables and platform, is as before. */
async function sparing(attack: () => Promise<void>, others = [b, c]): Promise<void> {
  const now = () => Promise.all(others.map((t) => fingerprint(asTenant(t))));
  const before = await now();
  rig.sent.length = 0;
  await attack();
  // Nobody asked Stripe anything on their accounts either.
  for (const t of others) expect(askedOn(t.accountId)).toEqual([]);
  const after = await now();
  for (const i of others.keys()) {
    expect(changed(before[i] ?? {}, after[i] ?? {}), `tenant ${i}`).toEqual([]);
  }
}
/** The requests Stripe got that name an account, wherever they do. */
const askedOn = (accountId: string): string[] =>
  rig.sent
    .filter((s) => JSON.stringify([s.url, s.headers, s.body]).includes(accountId))
    .map((s) => `${s.method} ${s.url}`);

const start = (t: PayingTenant, extra = {}) =>
  rig.start(t, { lines: LINES, email: PAYER, ...extra });
const opened = (t: PayingTenant) => rig.opened(t, { lines: LINES, email: PAYER });
const paid = (t: PayingTenant): Promise<Paid> => rig.paid(t, { lines: LINES, email: PAYER });
/** Does something at Stripe and sends the app what comes of it. */
async function happens(step: () => Promise<unknown>): Promise<Delivered[]> {
  const events = await rig.during(step);
  for (const event of events) expect(await rig.send(event)).toBe(200);
  return events;
}
/** A payment whose payer paid another sum than ours. */
async function differing(amount = 20_000): Promise<Paid> {
  const p = await opened(a);
  await happens(() => rig.connect.paySession(p.sessionId, { amount }));
  expect((await storedPayment(p)).state).toBe('differs');
  return { ...p, intentId: rig.intentOf(p.sessionId) };
}

/** A page the owner of an account makes in it by hand, with whatever it claims to be for. */
async function ownPage(t: PayingTenant, claim: string, amount: number, currency = 'sek') {
  const form = new URLSearchParams({
    mode: 'payment',
    success_url: 'https://shop.example.test/',
    client_reference_id: claim,
    'metadata[erp_payment]': claim,
    'payment_intent_data[metadata][erp_payment]': claim,
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': currency,
    'line_items[0][price_data][unit_amount]': String(amount),
    'line_items[0][price_data][product_data][name]': 'Chair',
  });
  const res = await fetch(`${rig.mock.url}/v1/checkout/sessions`, {
    method: 'POST',
    headers: { authorization: 'Bearer sk_test_own', 'stripe-account': t.accountId },
    body: form,
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { id: string }).id;
}

/** Opens a pay address as a browser does: where it leads, or null and the page. */
async function visit(host: string, token: string, query = '') {
  const res = await rig.app.fetch(new Request(`https://${host}/api/pay/${token}${query}`));
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  return { status: res.status, location: res.headers.get('location'), text: await res.text() };
}

const accountOf = (t: PayingTenant) => platformApi().payment_account_get(t.tenantId);

// ---------- the world ----------

beforeAll(async () => {
  sentry = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      reported.push(Buffer.concat(chunks).toString('utf8'));
      res.end('{}');
    });
  });
  await new Promise<void>((resolve) => sentry.listen(0, '127.0.0.1', resolve));
  resetJobs();
  registerServerJobs();
  rig = await startPaymentsRig('gate', {}, { enforceRefundLimit: false });
  rig.use();
  const { app } = rig;
  const fetchApp = app.fetch.bind(app);
  app.fetch = async (request) => {
    const res = await fetchApp(request);
    answered.push(`${res.status} ${JSON.stringify([...res.headers])} ${await res.clone().text()}`);
    return res;
  };
  const boss = { customize: true };
  const [ofA, ofB, ofC] = await Promise.all([
    officeOf(rig, `k1pa${run}`, { admin: boss, second: boss, member: {} }),
    officeOf(rig, `k1pb${run}`, { admin: boss }),
    officeOf(rig, `k1pc${run}`, { admin: boss }),
  ]);
  a = { ...ofA, ...ofA.sessions };
  [b, c] = [ofB, ofC];
  for (const { tenantId } of [a, b, c]) tenants.add(tenantId);
}, 60_000);
// One place removes the staff members `supportSession` made for this file.
afterAll(removeSupportStaff);
afterAll(async () => {
  vi.unstubAllEnvs();
  await rig.close();
  await closeJobsHarness();
  resetJobs();
  await new Promise<void>((resolve) => sentry.close(() => resolve()));
}, 30_000);
beforeEach(() => {
  rig.use();
  vi.stubEnv('SENTRY_DSN', `http://k@127.0.0.1:${(sentry.address() as AddressInfo).port}/1`);
  for (const name of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, name).mockImplementation((...args) => {
      logged.push(args.map(String).join(' '));
    });
  }
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rig.connect.clearFaults();
  await rig.connect.idle();
});

describe('foreign events', () => {
  // Guard: the tenant of `payment_account_find`, and `payment.accountId !== accountId` with the
  // tenant's own rows alone in `findPayment` and `findNamed` (events.ts).
  it("TWS9 attack 1: a signed event of A's account about B's payment, by session, by intent and by claim, changes nothing of B", async () => {
    const [mine, theirs, fresh] = [await opened(a), await opened(b), await start(b)];
    const taken = await paid(b);
    const [ofMine] = await rig.during(() => rig.connect.paySession(mine.sessionId));
    const [ofTheirs] = await rig.during(() => rig.connect.paySession(theirs.sessionId));
    const [event, foreign] = [ofMine as Delivered, ofTheirs as Delivered];
    const claim = (id: string) => ({ client_reference_id: id, metadata: { erp_payment: id } });
    const about = (type: string, object: object) =>
      rig.forged(event, { type, account: a.accountId }, { ...claim(taken.paymentId), ...object });
    /** `charge` types: whose the intent is, only Stripe can say, and it knows none of B's on A. */
    const asked = ['charge.refunded', 'charge.dispute.created', 'refund.failed'];
    const lies = [
      // B's session, B's claim, on A's account.
      rig.forged(foreign, { account: a.accountId }),
      about('checkout.session.completed', { id: theirs.sessionId }),
      about('checkout.session.expired', { id: theirs.sessionId }),
      about('checkout.session.completed', { id: mine.sessionId, ...claim(fresh.paymentId) }),
      // B's intent: a refund, a dispute, a noted type.
      ...[...asked, 'charge.captured'].map((type) =>
        about(type, { object: 'charge', id: 'ch_x', payment_intent: taken.intentId }),
      ),
      about('payment_intent.succeeded', { object: 'payment_intent', id: taken.intentId }),
      // B's payment by its id alone.
      about('payment_intent.created', { object: 'payment_intent', id: 'pi_new' }),
    ];
    await sparing(async () => {
      for (const lie of lies) {
        expect(await rig.send(lie), lie.type).toBe(asked.includes(lie.type) ? 500 : 200);
      }
    });
    // The one about A's own session was worked off for A, whatever it claims.
    expect(await effectsOf(mine)).toEqual([['paid', 'paid']]);
    const rows = await asTableOwner(
      a.tenantId,
      'select distinct payment_id::text as id from tenant.payment_events where tenant_id = $1::uuid',
      [a.tenantId],
    );
    expect(rows).toEqual([{ id: mine.paymentId }]);

    // The other way round, as with a leaked secret: B's account named for A's payment.
    const waiting = await opened(a);
    const [ofWaiting] = await rig.during(() => rig.connect.paySession(waiting.sessionId));
    const turned = rig.forged(ofWaiting as Delivered, { account: b.accountId });
    expect(await rig.send(turned)).toBe(200);
    expect(await storedPayment(waiting)).toMatchObject({ state: 'started', looked_at: null });
    expect(await eventsOf(waiting)).toEqual({});
    expect(await storedPayment(theirs)).toMatchObject({ state: 'started', looked_at: null });
    expect(await storedPayment(fresh)).toMatchObject({ state: 'started', session_id: null });
  });

  // Guard: as above; the payment A's session names is looked for among A's own.
  it("TWS9 attack 2: a page A pays that claims B's payment pays nothing of B", async () => {
    const [fresh, open] = [await start(b), await opened(b)];
    await sparing(async () => {
      for (const p of [fresh, open]) {
        const page = await ownPage(a, p.paymentId, ALL);
        const events = await happens(async () => {
          await rig.connect.paySession(page);
          await rig.connect.refundByHand(rig.intentOf(page), 100);
          await rig.connect.openDispute(rig.intentOf(page));
        });
        expect(events.length).toBeGreaterThan(3);
      }
    });
    // Nor is anything of it left in A.
    const rows = await asTableOwner(
      a.tenantId,
      'select 1 from tenant.payments where tenant_id = $1::uuid and id = any($2::uuid[])',
      [a.tenantId, [fresh.paymentId, open.paymentId]],
    );
    expect(rows).toEqual([]);
  });

  // Guard: `agreed` in `mergeFacts`, the session of the row in `mismatchOf` (facts.ts), and
  // `event.livemode !== provider.livemode` (events.ts).
  it('TWS9 attack 3: a page made by hand for less, in another currency or in test mode delivers nothing', async () => {
    const [cheap, other, had, ended] = [
      await start(a),
      await start(a),
      await opened(a),
      await start(a),
    ];
    const pages = [
      await ownPage(a, cheap.paymentId, 300),
      await ownPage(a, other.paymentId, ALL, 'nok'),
      await ownPage(a, had.paymentId, ALL),
    ];
    for (const page of pages) await happens(() => rig.connect.paySession(page));
    const unpaid = await ownPage(a, ended.paymentId, 300);
    await happens(() => rig.connect.expireSession(unpaid));

    expect(await storedPayment(cheap)).toMatchObject({ state: 'differs', received_minor: 300 });
    expect(await storedPayment(other)).toMatchObject({
      ...{ state: 'differs', received_minor: ALL, received_currency: 'NOK' },
    });
    for (const p of [cheap, other]) {
      expect(await effectsOf(p)).toEqual([['differs', 'differs']]);
      // Nobody is sent to a second page for it.
      expect((await visit(a.host, tokenOf(p.payUrl))).location).toBeNull();
    }
    // One that has our page takes no other, also not for our sum.
    expect(await storedPayment(had)).toMatchObject({ state: 'started', session_id: had.sessionId });
    // And a cheap one that ends unpaid ends nothing.
    expect((await storedPayment(ended)).state).toBe('started');
    expect(await effectsOf(ended)).toEqual([]);
    // Money of another currency is never accepted as ours.
    expect(await accept(other).catch(refusal)).toBe('payment_other_currency');

    // Against a deployment that takes real money the same event is one of test mode.
    const p = await opened(a);
    const [event] = await rig.during(() => rig.connect.paySession(p.sessionId));
    vi.stubEnv('STRIPE_CONNECT_SECRET_KEY', 'sk_live_planted7Qm4XzR9connect');
    rig.sent.length = 0;
    expect(await rig.send(event as Delivered)).toBe(200);
    expect(rig.sent).toEqual([]);
    expect(await storedPayment(p)).toMatchObject({ state: 'started', looked_at: null });
    expect(await eventsOf(p)).toEqual({});
  });

  // Guard: `verifyEvent` with the secret of connected accounts alone (provider/stripe.ts), and the
  // id of the event, looked for first (`workedOff`, events.ts) and stored under the payment's lock
  // (`insertEvent`, apply.ts).
  it('TWS9 attack 4: a changed body, the secret of our own billing and an old signature are refused; a repeat gives one effect', async () => {
    const [p, q] = [await opened(a), await opened(a)];
    const [event] = await rig.during(() => rig.connect.paySession(p.sessionId));
    const { payload, headers } = event as Delivered;
    const signed = (secret: string, seconds = 0) => ({
      ...headers,
      'stripe-signature': signature(payload, secret, Math.floor(Date.now() / 1000) - seconds),
    });
    const { 'stripe-signature': own = '', ...unsigned } = headers;
    secrets.set('a signature', own.split('v1=')[1] as string);
    await sparing(async () => {
      for (const [body, sent] of [
        [payload.replaceAll(p.sessionId, q.sessionId), headers],
        [payload.replace(a.accountId, b.accountId), headers],
        [payload, unsigned],
        [payload, signed(DEFAULT_WEBHOOK_SECRET)],
        [payload, signed(PLANTED_KEY)],
        [payload, signed(rig.connect.secret, 301)],
        // An old signature under a new time.
        [payload, { ...headers, 'stripe-signature': own.replace(/t=\d+/, 't=1') }],
      ] as const) {
        const res = await rig.post(body, sent);
        expect([res.status, await res.text()]).toEqual([400, '']);
      }
      expect(rig.sent).toEqual([]);
      for (const one of [p, q]) {
        expect(await storedPayment(one)).toMatchObject({ state: 'started', looked_at: null });
      }
    });
    const again = Array.from({ length: 4 }, () => rig.send(event as Delivered));
    expect(await Promise.all(again)).toEqual([200, 200, 200, 200]);
    expect(await rig.send(event as Delivered)).toBe(200);
    expect(await effectsOf(p)).toEqual([['paid', 'paid']]);
    expect(await eventsOf(p)).toEqual({ [idOf(event as Delivered)]: 'changed' });
    // Nor does a repeat leave a second audit row, which nobody could delete.
    expect(await auditOf(p)).toHaveLength(1);
  });
});

describe('the pay address', () => {
  // Guard: the hostname alone names the tenant (`resolveWorkspace`, routes/payments-pay.ts), and
  // `pay_token_hash` is looked for in that tenant (`paymentOfToken`, open.ts).
  it("TWS9 attack 5: B's address on A's host, on the app host and with a preview tenant, and guessed ones, are one and the same 404", async () => {
    const [theirs, mine] = [await start(b), await start(a)];
    const [token, own] = [tokenOf(theirs.payUrl), tokenOf(mine.payUrl)];
    secrets.set("B's pay token", token);
    secrets.set("A's pay token", own);
    const name = b.host.split('.')[0];
    /** A token made with a key of the label, or with another secret, for some ids. */
    const made = (label: string, secret: string, ids: unknown[]) =>
      createHmac('sha256', Buffer.from(hkdfSync('sha256', secret, '', label, 32)))
        .update(JSON.stringify(ids))
        .digest('base64url');
    const ids = [a.tenantId, mine.paymentId];
    // The one that works, to show that the others are made as it is.
    expect(made('erp.site_pay/v1', PLANTED_SITES_KEY, ids)).toBe(own);
    const guesses = Array.from({ length: 20 }, () => made('guess', newId(), ids));
    await sparing(async () => {
      const seen = new Set<string>();
      const none = async (host: string, guess: string, query = '') => {
        const { status, location, text } = await visit(host, guess, query);
        seen.add(`${status} ${location} ${text.replace(/"requestId":"[^"]*"/, '')}`);
      };
      await none(a.host, token);
      await none(APP_HOST, token);
      await none(APP_HOST, token, `?__tenant=${name}`);
      await none(a.host, token, `?__tenant=${name}`);
      await none(b.host, token, `?__tenant=${a.host.split('.')[0]}`);
      // For something else, with another key, for the payment in another tenant.
      await none(a.host, made('erp.site_ticket/v1', PLANTED_SITES_KEY, ids));
      await none(a.host, made('erp.site_basket/v1', PLANTED_SITES_KEY, ids));
      await none(a.host, made('erp.site_pay/v1', `${PLANTED_SITES_KEY}x`, ids));
      await none(a.host, made('erp.site_pay/v1', PLANTED_SITES_KEY, [b.tenantId, mine.paymentId]));
      await none(
        a.host,
        made('erp.site_pay/v1', PLANTED_SITES_KEY, [a.tenantId, theirs.paymentId]),
      );
      for (const guess of guesses) await none(a.host, guess);
      expect([...seen]).toHaveLength(1);
      expect([...seen][0]).toMatch(/^404 null /);
      for (let n = 0; n < 1_000; n += 10) {
        const tried = await Promise.all(
          Array.from({ length: 10 }, (_, i) =>
            openPayment(a.tenantId, made('guess', `${run}${n + i}`, ids), { requestId: 'k1' }),
          ),
        );
        expect(tried.every((t) => t.kind === 'not_found')).toBe(true);
      }
      expect(rig.sent).toEqual([]);
    });
    expect(await storedPayment(mine)).toMatchObject({ state: 'started', session_id: null });
  });

  // Guard: `destination`, `too_late` and `startingAccount` before the provider is asked, and the
  // payment id as Stripe's key (open.ts).
  it('TWS9 attack 5: the address after a cancel is the same page; after payment, its hour or the end of the account it makes none', async () => {
    const token = (p: Started) => tokenOf(p.payUrl);
    const first = await start(a);
    const { location } = await visit(a.host, token(first));
    expect(location).toMatch(/^https:/);
    secrets.set('the address of a page', location as string);
    // Back from Stripe with "cancel", and at once from two windows: one page, one session.
    const more = await Promise.all([1, 2, 3].map(() => visit(a.host, token(first))));
    expect(more.map((m) => m.location)).toEqual([location, location, location]);
    const pages = rig.connect
      .books()
      .sessions.filter((s) => s.object.client_reference_id === first.paymentId);
    expect(pages).toHaveLength(1);

    const session = pages[0]?.object.id as string;
    await happens(() => rig.connect.paySession(session));
    const [late, lateOpen, lost, replaced] = [
      await start(a),
      await opened(a),
      await start(a),
      await start(a),
    ];
    for (const p of [late, lateOpen]) {
      await setStored(p, `created_at = now() - interval '61 minutes', pay_until = now()`);
    }
    rig.sent.length = 0;
    const shut = async (p: Started) => {
      const { status, location: to, text } = await visit(a.host, token(p));
      expect([status, to]).toEqual([200, null]);
      // It says how the payment stands and nothing of whose it is.
      for (const part of [PAYER, GOODS, p.paymentId, p.input.referenceId, String(ALL)]) {
        expect(text).not.toContain(part);
      }
    };
    for (const p of [first, late, lateOpen]) await shut(p);
    // The account is gone, or another one: stand-ins for the row of the platform, put back at once.
    const real = await accountOf(a);
    const switched = (change: string, params: unknown[]) =>
      withConn('migrator', 'platform', (conn) =>
        conn.query(`update platform.payment_accounts set ${change} where account_id = $1`, params),
      );
    // Limited by Stripe, or disconnected here.
    for (const state of ['limited', 'closed']) {
      await switched(`state = '${state}'`, [a.accountId]);
      await shut(lost);
    }
    await switched(`account_id = $2, state = 'ready'`, [a.accountId, `acct_other${run}`]);
    await shut(replaced);
    await switched(`account_id = $2, state = $3`, [`acct_other${run}`, a.accountId, real?.state]);
    expect(rig.sent).toEqual([]);
    expect((await visit(a.host, token(lost))).status).toBe(303);
  });

  // Guard: `refusedSender` before the token is looked at (routes/payments-pay.ts), and
  // `isActiveSiteAddress` before a payment is written (prepare.ts).
  it('TWS9 attack 5: with the seams as shipped strangers are counted and no payment starts; a counter that refuses or fails lets nobody through', async () => {
    const p = await start(a);
    const token = tokenOf(p.payUrl);
    setPaymentSeamsForTests(null);
    expect((await visit(a.host, newId())).status).toBe(404);
    const input = paymentInput(TEST_PURPOSE);
    await expect(inChange(a.db, (tx) => preparePayment(tx, input))).rejects.toMatchObject({
      issues: [{ code: 'not_own_address' }, { code: 'not_own_address' }],
    });
    for (const [countStranger, status] of [
      [async () => ({ allowed: false, retryAfter: 9 }), 429],
      [() => Promise.reject(new Error(`no counter for ${token}`)), 503],
    ] as const) {
      setPaymentSeamsForTests({ ...testSeams, countStranger });
      const answers = [await visit(a.host, token), await visit(a.host, 'x'.repeat(43))];
      expect(answers[0]).toEqual({ ...answers[1], status, location: null });
    }
    expect(await storedPayment(p)).toMatchObject({ state: 'started', session_id: null });
  });

  // Guard: `siteOnline` (seams.ts): the gate of the websites, whose kept answers are one memory for
  // all tenants, and the tenant of the site it names (TWS1S08d).
  it("TWS9 attack 5: with the seams as shipped a payer of A is sent back to A's website that is online, never to B's or C's", async () => {
    const siteOf = async ({ tenantId }: PayingTenant, siteId = newId()) => {
      await setFeatures(tenantId, { 'sites.core': true });
      await makeSite({ tenantId, target: 'tenant' }, { siteId });
      const label = `s${newId().replaceAll('-', '').slice(-12)}`;
      return nameSite(tenantId, siteId, `${label}.k1p${run}.example.test`);
    };
    // Sites of the same id in all three; C has not paid the platform, and its site is off.
    const id = newId();
    const [own, ofB, ofC] = [await siteOf(a, id), await siteOf(b, id), await siteOf(c, id)];
    await setOverdue(c.tenantId, 31);
    setPaymentSeamsForTests(null);
    const begin = (t: PayingTenant, host: string, cancel = host) =>
      inChange(t.db, (tx) =>
        preparePayment(
          tx,
          paymentInput(TEST_PURPOSE, {
            successUrl: `https://${host}/thanks`,
            cancelUrl: `https://${cancel}/`,
          }),
        ),
      ).then(
        ({ ok }) => (ok ? 'started' : 'refused'),
        (e: unknown) => (e instanceof ValidationError ? e.issues.map(({ code }) => code) : e),
      );
    const no = 'not_own_address';
    try {
      // At once and again, so that what is kept for one is asked by the other.
      for (let n = 0; n < 2; n += 1) {
        expect(
          await Promise.all([begin(a, own), begin(b, ofB), begin(a, ofB), begin(b, own)]),
        ).toEqual(['started', 'started', [no, no], [no, no]]);
      }
      expect(await begin(a, own, ofB)).toEqual([no]);
      expect(await begin(a, ofC)).toEqual([no, no]);
    } finally {
      await setOverdue(c.tenantId, null);
      await removeSiteNames();
    }
  });
});

describe('ids of another tenant', () => {
  // Guard: `findPayment` and `findRefund` read A's rows alone; the refund's own id, never the
  // caller's command, is Stripe's key (refunds.ts).
  it("TWS9 attack 6: refunds and acceptances of A with B's payment, B's command and C's payment move no money of theirs", async () => {
    const [ofB, ofC, mine] = [await paid(b), await paid(c), await paid(a)];
    const theirs = await opened(b);
    await happens(() => rig.connect.paySession(theirs.sessionId, { amount: 20_000 }));
    // A refund of B with a command A has learnt.
    const command = newId();
    const boss: Actor = { ...seedActor, userId: newId() };
    await refundPayment(b.db, boss, refundOf(ofB, 700, command));
    const books = () => JSON.stringify([ofB, ofC].map((p) => rig.refundsAt(p.intentId)));
    const before = books();
    await sparing(async () => {
      for (const p of [ofB, ofC, { paymentId: newId() }]) {
        for (const commandId of [newId(), command]) {
          const res = await call(a.admin, 'payments.refund', refundOf(p, 700, commandId));
          expect([res.status, res.code]).toEqual([404, 'NOT_FOUND']);
          expect(JSON.stringify(res.data)).not.toMatch(/order-|refunded|24950/);
        }
      }
      for (const p of [ofB, ofC, theirs]) {
        await expect(accept(p)).rejects.toThrow(NotFoundError);
        await expect(accept(p, a.admin, command)).rejects.toThrow(NotFoundError);
      }
      // Nor with A's session on their hosts.
      for (const t of [b, c]) {
        const res = await call(a.admin, 'payments.refund', refundOf(ofB, 1), { host: t.host });
        expect([401, 403]).toContain(res.status);
      }
      // B's command for a payment of A's own is a command of A: it says nothing of B's.
      const own = await call(a.admin, 'payments.refund', refundOf(mine, 600, command));
      expect([own.status, own.data.refundedMinor]).toEqual([200, 600]);
    });
    expect(books()).toBe(before);
    expect(await refundRowsOf(ofB)).toHaveLength(1);
    expect(await refundRowsOf(mine)).toMatchObject([{ command_id: command, amount_minor: 600 }]);
  });
});

describe('money at once', () => {
  // Guard: the payment's lock and the sum of what is `asked` (`reserve`, refunds.ts), and beneath
  // it `payment_refunds_guard` (4533).
  it('TWS9 attack 9: two administrators and somebody in Stripe give the same money back at once: never more than came in', async () => {
    const [p, q] = [await paid(a), await paid(a)];
    // The one by hand came just before, and its event is lost.
    await rig.during(() => rig.connect.refundByHand(p.intentId, 10_000));
    // One of the two fits each time: with the one by hand, both would only without it.
    for (const [one, byHand, each] of [
      [p, 10_000, 8_000],
      [q, 0, 16_000],
    ] as const) {
      const results = await Promise.all([
        call(a.admin, 'payments.refund', refundOf(one, each)),
        call(a.second, 'payments.refund', refundOf(one, each)),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 422]);
      expect(results.map((r) => r.issue)).toContain('amountMinor refund_too_large');
      expect(rig.totalAt(one.intentId)).toBe(byHand + each);
      expect(await storedPayment(one)).toMatchObject({ refunded_minor: byHand + each });
      expect((await refundEffectsOf(one)).reduce((x, y) => x + y, 0)).toBe(byHand + each);
    }
  });

  // Guard: the refund's own id is Stripe's key (provider/stripe.ts), and whoever did not reserve
  // the refund looks for it at Stripe before sending (`resumeRefund`, refunds.ts).
  it('TWS9 attack 9: a refund command that comes again after Stripe forgot its keys is one refund', async () => {
    const p = await paid(a);
    const input = refundOf(p, 9_000);
    // Stripe makes the refund, and we never hear of it.
    const stop = rig.connect.fail('refunds.create', 503, { times: 3, acted: true });
    const first = await call(a.admin, 'payments.refund', input);
    stop();
    expect(first.status).toBe(200);
    for (let n = 0; n < 2; n += 1) {
      rig.connect.forgetKeys();
      const again = await call(a.admin, 'payments.refund', input);
      expect([again.status, again.data.refundedMinor]).toEqual([200, 9_000]);
    }
    // Somebody else's click with the same command is not this one, nor another sum.
    for (const [who, more] of [
      [a.second, input],
      [a.admin, { ...input, amountMinor: 9_001 }],
    ] as const) {
      expect((await call(who, 'payments.refund', more)).issue).toBe('commandId key_reused');
    }
    expect(rig.refundsAt(p.intentId)).toHaveLength(1);
    expect(await refundRowsOf(p)).toMatchObject([{ state: 'done' }]);
    // Three clicks at once, while Stripe takes its time with the first.
    const q = await paid(a);
    const click = refundOf(q, 7_000);
    let sending = 0;
    const slowly = rig.connect.onRequest(async ({ op, phase }) => {
      if (op !== 'refunds.create' || phase !== 'received') return;
      sending += 1;
      if (sending === 1) await vi.waitFor(() => expect(sending).toBeGreaterThan(1));
    });
    const clicks = await Promise.all(
      [1, 2, 3].map(() => call(a.admin, 'payments.refund', click)),
    ).finally(slowly);
    expect(clicks.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(rig.refundsAt(q.intentId)).toHaveLength(1);
    expect(await refundRowsOf(q)).toHaveLength(1);
  });

  // Guard: the look before the decision, the state under the lock and `refund_under_way`
  // (accept.ts).
  it('TWS9 attack 9: an acceptance beside a refund, twice at once, or after the money went back counts at most once', async () => {
    const [beside, twice, back, held] = [
      await differing(),
      await differing(),
      await differing(),
      await differing(),
    ];
    const [taken, given] = await Promise.all([
      accept(beside).then((r) => r.state, refusal),
      call(a.second, 'payments.refund', refundOf(beside, 20_000)),
    ]);
    expect(given.status).toBe(200);
    expect(rig.totalAt(beside.intentId)).toBe(20_000);
    const kinds = (await effectsOf(beside)).map(([kind]) => kind);
    // Accepted first and then given back, or not accepted at all.
    if (kinds.includes('paid')) expect(kinds).toEqual(['differs', 'paid', 'refunded']);
    else {
      expect(['refund_under_way', 'payment_not_differs']).toContain(taken);
      expect(kinds).toEqual(['differs', 'refunded']);
    }
    expect((await storedPayment(beside)).state).toBe('refunded');

    const both = await Promise.all([
      accept(twice).then((r) => r.state, refusal),
      accept(twice, a.second).then((r) => r.state, refusal),
    ]);
    expect(both.sort()).toEqual(['paid', 'payment_not_differs']);
    expect((await effectsOf(twice)).map(([kind]) => kind)).toEqual(['differs', 'paid']);

    // In Stripe's own dashboard, and the event is lost.
    await rig.during(() => rig.connect.refundByHand(back.intentId));
    expect(await accept(back).catch(refusal)).toBe('payment_not_differs');
    expect((await effectsOf(back)).map(([kind]) => kind)).toEqual(['differs', 'refunded']);

    // A refund Stripe has not taken yet holds its money: nothing of it counts as paid meanwhile.
    rig.connect.fail('refunds.create', 429, { times: 1 });
    expect((await call(a.second, 'payments.refund', refundOf(held, 20_000))).status).toBe(200);
    rig.connect.clearFaults();
    expect(await refundRowsOf(held)).toMatchObject([{ state: 'asked' }]);
    expect(await accept(held).catch(refusal)).toBe('refund_under_way');
    expect((await effectsOf(held)).map(([kind]) => kind)).toEqual(['differs']);
    expect((await storedPayment(held)).state).toBe('differs');
  });

  // Guard: `saysMore` for what was given back, `isLatest` for a dispute (facts.ts, apply.ts).
  it('TWS9 attack 9: an old look that is stored last, and a look that fails between two good ones, take nothing back', async () => {
    const p = await paid(a);
    const provider = paymentProvider() as PaymentProvider;
    const at = { accountId: a.accountId, sessionId: p.sessionId };
    const store = (look: Awaited<ReturnType<typeof readLook>>) =>
      applySnapshot({
        commit: (change) => commitChange(a.db, change),
        ...{ actor: seedActor, paymentId: p.paymentId, look, event: null },
      });
    const none = await readLook(a.db, provider, at);
    const [created] = await rig.during(() => rig.connect.refundByHand(p.intentId, 4_000));
    const one = await readLook(a.db, provider, at);
    // Stripe does not answer the first event, and the next one is a good one.
    rig.connect.fail('sessions.read', 503, { times: 3 });
    expect(await rig.send(created as Delivered)).toBe(500);
    const disputed = await happens(async () => {
      await rig.connect.refundByHand(p.intentId, 2_000);
      await rig.connect.openDispute(p.intentId);
    });
    expect(disputed.length).toBeGreaterThan(1);
    const after = { state: 'partly_refunded', refunded_minor: 6_000, dispute: 'open' };
    expect(await storedPayment(p)).toMatchObject(after);
    for (const old of [one, none, one]) {
      await store(old);
      expect(await storedPayment(p)).toMatchObject(after);
    }
    // A look that began after all of them and read its list of refunds before the second one was
    // made: it is the latest look, and its list is still the older one.
    const overtaken = { began: (await readLook(a.db, provider, at)).began, snapshot: one.snapshot };
    await store(overtaken);
    expect(await storedPayment(p)).toMatchObject(after);
    expect(await refundEffectsOf(p)).toEqual([6_000]);
    // A dispute that was won is not open again because an older look says so.
    const open = await readLook(a.db, provider, at);
    const [dispute] = open.snapshot.disputes;
    await happens(() => rig.connect.closeDispute(dispute?.id as string, 'won'));
    for (const old of [open, none]) {
      await store(old);
      expect(await storedPayment(p)).toMatchObject({ ...after, dispute: 'won' });
    }
    // The event that failed comes again and has nothing to add.
    expect(await rig.send(created as Delivered)).toBe(200);
    expect(await refundEffectsOf(p)).toEqual([6_000]);
  });

  // Guard: `stateOf` closes only by the signed event, `payment_account_set` only the tenant's own
  // row (accounts.ts, 4530).
  it('TWS9 attack 9: a wrong key of the platform and a revoked account change no account of another tenant', async () => {
    const d = await plannedTenant(rig);
    tenants.add(d.tenantId);
    const everybody = [a, b, c];
    const states = () => Promise.all(everybody.map(async (t) => (await accountOf(t))?.state));
    await sparing(async () => {
      // Stripe does not know the key: nothing is learnt.
      rig.connect.fail('accounts.read', 401, { times: 9 });
      await expect(refreshAccount(d.tenantId, d.accountId)).rejects.toThrow(/http_401/);
      rig.connect.clearFaults();
      expect((await accountOf(d))?.state).toBe('ready');
      // Another tenant's account by its id is not this tenant's to look at.
      expect(await refreshAccount(d.tenantId, b.accountId)).toBeNull();
      // D takes the access away: limited until the signed event says so, then closed.
      const events = await rig.during(() => rig.connect.revokeAccess(d.accountId));
      expect(await refreshAccount(d.tenantId, d.accountId)).toMatchObject({ state: 'limited' });
      // The event under the name of another account closes neither: Stripe still answers for B's.
      for (const event of events) expect(await rig.send(event)).toBe(200);
      expect((await accountOf(d))?.state).toBe('closed');
      expect(await states()).toEqual(['ready', 'ready', 'ready']);
    });
    const [real] = await rig.during(() => rig.connect.setAccount(b.accountId, { payouts: true }));
    const lie = rig.forged(real as Delivered, { type: 'account.application.deauthorized' });
    expect(await rig.send(lie)).toBe(200);
    expect(await states()).toEqual(['ready', 'ready', 'ready']);
  });
});

describe('who asks', () => {
  // Guard: `assertMoneyActor`, `assertNoSupportSession` and `assertMember` (access.ts), the grant
  // of the four procedures in the request path.
  it('TWS9 attack 10: a support session, a sign-in of 16 minutes and a member without customize move nothing', async () => {
    const p = await paid(a);
    const wrong = await differing();
    const calls = [
      ['payments.account.get', undefined],
      ['payments.account.connect', { country: 'SE' }],
      ['payments.account.disconnect', undefined],
      ['payments.refund', refundOf(p, 100)],
    ] as const;
    const codes = async (
      who: { cookie: string },
      of: readonly (typeof calls)[number][] = calls,
    ) => {
      const got: (string | number)[] = [];
      for (const [procedure, input] of of) {
        const res = await call(who, procedure, input);
        got.push(res.code ?? res.status);
      }
      return got;
    };
    const support = await supportSession(rig.app, a.admin.userId, a as unknown as Workspace);
    rig.sent.length = 0;
    expect(await codes(support)).toEqual([200, 'FORBIDDEN', 'FORBIDDEN', 'FORBIDDEN']);
    expect(await codes(a.member)).toEqual(Array(4).fill('FORBIDDEN'));
    await signedInAgo([a.admin], 16);
    try {
      const both = [calls[1], calls[3]] as const;
      expect(await codes(a.admin, both)).toEqual(['SIGNIN_REQUIRED', 'SIGNIN_REQUIRED']);
    } finally {
      await signedInAgo([a.admin], 0);
    }
    const staff = { ...actorOf(a.admin), staffId: newId() };
    for (const actor of [staff, { ...staff, staffId: null, userId: null }]) {
      const input = { paymentId: wrong.paymentId, commandId: newId() };
      await expect(acceptPayment(a.db, actor, input)).rejects.toThrow(ForbiddenError);
      await expect(refundPayment(a.db, actor, refundOf(p, 100))).rejects.toThrow(ForbiddenError);
    }
    expect(rig.sent).toEqual([]);
    expect((await accountOf(a))?.state).toBe('ready');
    expect(await refundRowsOf(p)).toEqual([]);
    expect((await storedPayment(wrong)).state).toBe('differs');
  });

  // Guard: `payments_guard` (4531), the grants of 4532 and `payment_refunds_guard` (4533), row
  // level security, and the rights of the app's roles on `platform.payment_accounts` (4530).
  it("TWS9 attack 11: plain SQL as the app's roles rewrites no agreement, no fact, no event and no account", async () => {
    const [p, theirs] = [await paid(a), await paid(b)];
    await call(a.admin, 'payments.refund', refundOf(p, 1_000));
    const [refund] = await refundRowsOf(p);
    const rows = async () =>
      JSON.stringify([
        await asTableOwner(a.tenantId, 'select * from tenant.payments where id = $1::uuid', [
          p.paymentId,
        ]),
        await refundRowsOf(p),
        await eventsOf(p),
      ]);
    const before = await rows();
    /** One statement in A's own scope; the code of its refusal, or how many rows it hit. */
    const attempt = (role: 'client' | 'admin', text: string, params: unknown[] = []) =>
      withConn(role, 'tenant', async (conn) => {
        await conn.query('begin');
        try {
          await conn.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
          return (await conn.query(`${text} returning 1`, params)).length;
        } catch (error) {
          return (error as { code?: string }).code;
        } finally {
          await conn.query('rollback');
        }
      });
    const id = p.paymentId;
    const refused: [string, unknown[]][] = [
      ...[
        'amount_minor = 1',
        `currency = 'EUR'`,
        `lines = '[]'`,
        `account_id = '${b.accountId}'`,
        'received_minor = 1',
        `received_currency = 'EUR'`,
        'paid_at = null',
        `pay_token_hash = repeat('a', 64)`,
        `pay_until = now() + interval '9 days'`,
        `session_id = 'cs_test_x'`,
        `session_url = 'https://evil.example/'`,
        `intent_id = 'pi_x'`,
        `cancel_url = 'https://evil.example/'`,
        `email = 'x@evil.example'`,
        `tenant_id = '${b.tenantId}'`,
      ].map((change): [string, unknown[]] => [
        `update tenant.payments set ${change} where id = $1::uuid`,
        [id],
      ]),
      ['delete from tenant.payments where id = $1::uuid', [id]],
      ['delete from tenant.payment_events where payment_id = $1::uuid', [id]],
      [`update tenant.payment_events set outcome = 'mismatch' where payment_id = $1::uuid`, [id]],
      ...[
        'amount_minor = 1',
        `state = 'asked'`,
        `provider_refund_id = 're_x'`,
        'command_id = gen_random_uuid()',
      ].map((change): [string, unknown[]] => [
        `update tenant.payment_refunds set ${change} where id = $1::uuid`,
        [refund?.id],
      ]),
      ['delete from tenant.payment_refunds where id = $1::uuid', [refund?.id]],
      // More than is left, and one that is done from the start.
      ...[
        [ALL, 'asked', null],
        [1, 'done', 're_x'],
      ].map(([amount, state, there]): [string, unknown[]] => [
        `insert into tenant.payment_refunds
           (tenant_id, id, payment_id, command_id, amount_minor, state, provider_refund_id)
         values ($1::uuid, gen_random_uuid(), $2::uuid, gen_random_uuid(), $3::bigint, $4, $5)`,
        [a.tenantId, id, amount, state, there],
      ]),
    ];
    for (const role of ['client', 'admin'] as const) {
      for (const [text, params] of refused) {
        expect(await attempt(role, text, params), `${role}: ${text}`).toBe('42501');
      }
      // B's payment is not there.
      const of = `update tenant.payments set look_at = now() where id = $1::uuid`;
      expect(await attempt(role, of, [theirs.paymentId])).toBe(0);
      expect(await attempt(role, of, [id])).toBe(1);
    }
    expect(await rows()).toBe(before);

    const onPlatform = (role: 'client' | 'admin', text: string) =>
      withConn(role, 'platform', (conn) => conn.query(text)).then(
        () => 'done',
        (error: { code?: string }) => error.code,
      );
    const table = 'platform.payment_accounts';
    const move = `update ${table} set tenant_id = '${a.tenantId}' where account_id = '${b.accountId}'`;
    const open = `update ${table} set state = 'open' where account_id = '${b.accountId}'`;
    const add = `insert into ${table} (account_id, tenant_id, provider, state, checked_at)
      values ('acct_x${run}', '${a.tenantId}', 'stripe', 'closed', now())`;
    for (const text of [move, open, add, `truncate ${table}`]) {
      expect(await onPlatform('admin', text), text).toBe('42501');
      expect(await onPlatform('client', text), text).toBe('42501');
    }
    expect(await onPlatform('client', `select 1 from ${table}`)).toBe('42501');
    expect(await onPlatform('client', `delete from ${table}`)).toBe('42501');
    // The functions neither: B's account is not A's to take, to close or to open.
    const api = platformApi();
    await expect(api.payment_account_put(a.tenantId, 'stripe', b.accountId)).rejects.toThrow(
      /ACCOUNT_TAKEN/,
    );
    for (const state of ['closed', 'limited'] as const) {
      expect(await api.payment_account_set(a.tenantId, b.accountId, state, new Date())).toBe(false);
    }
    expect(await accountOf(b)).toMatchObject({ accountId: b.accountId, state: 'ready' });
  });
});

describe('the account', () => {
  /** What A had with its first account. */
  let old: {
    accountId: string;
    open: Awaited<ReturnType<typeof opened>>;
    paid: Paid;
    fresh: Started;
  };

  // Guard: the tenant and its account come from the context (procedures/payments.ts, accounts.ts);
  // no input has a place for either.
  it("TWS9 attack 7: connect and disconnect that name B's account wherever they can touch A's own alone", async () => {
    const { accountId } = a;
    old = { accountId, open: await opened(a), paid: await paid(a), fresh: await start(a) };
    const named = {
      ...{ accountId: b.accountId, account_id: b.accountId, account: b.accountId },
      ...{ tenantId: b.tenantId, tenant: b.host, state: 'ready', key: b.accountId },
    };
    const everywhere = {
      query: `?account=${b.accountId}&accountId=${b.accountId}&__tenant=${b.host.split('.')[0]}x`,
      headers: { 'stripe-account': b.accountId, 'x-account': b.accountId },
    };
    let made = '';
    await sparing(async () => {
      expect((await call(a.admin, 'payments.account.disconnect', named)).status).toBe(200);
      expect(await accountOf(a)).toMatchObject({ accountId: old.accountId, state: 'closed' });
      for (const country of [b.accountId, 'SE ', ['SE']]) {
        const res = await call(a.admin, 'payments.account.connect', { ...named, country });
        expect([res.status, res.code]).toEqual([400, 'BAD_REQUEST']);
      }
      const input = { ...named, country: 'SE' };
      const { query: _, headers } = everywhere;
      const res = await call(a.admin, 'payments.account.connect', input, { headers });
      expect([res.status, res.data.state]).toEqual([200, 'open']);
      secrets.set("Stripe's page of the account", res.data.url as string);
      made = (await accountOf(a))?.accountId as string;
      const status = await call(a.admin, 'payments.account.get', named, { headers });
      expect(status.data).toMatchObject({ state: 'open' });
      expect(JSON.stringify([res.data, status.data])).not.toMatch(/acct_/);
      // What went to Stripe names A, and the way back no account at all.
      const link = rig.sent.find((s) => s.url.includes('account_links'));
      expect(link?.body).toContain(made);
      expect(link?.body).toMatch(/payments=returned/);
      expect(link?.body.replaceAll(made, '')).not.toMatch(/acct_/);
    });
    expect([old.accountId, b.accountId, c.accountId]).not.toContain(made);
    const book = rig.connect.books().accounts.find((x) => x.account === made);
    expect(book?.object.metadata).toEqual({ erp_tenant: a.tenantId });
    await happens(() => rig.connect.setAccount(made, { cardPayments: true, payouts: true }));
    a.accountId = made;
    expect((await accountOf(a))?.state).toBe('ready');
  });

  // Guard: closed accounts stay in `payment_accounts` and find their tenant; an event works off
  // payments of its own account alone (events.ts); `refreshAccount` looks at the current one
  // alone; a deletion takes the rows (4530, accounts.ts, delete.ts).
  it('TWS9 attack 8: a late event of an account that was given up works off that payment alone, and after the tenant is deleted nobody’s', async () => {
    const now = await start(a);
    await sparing(async () => {
      await happens(() => rig.connect.paySession(old.open.sessionId));
      await happens(() => rig.connect.refundByHand(old.paid.intentId, 500));
      // What happens to the old account says nothing of the new one.
      await happens(() => rig.connect.setAccount(old.accountId, { cardPayments: false }));
      await happens(() => rig.connect.revokeAccess(old.accountId));
    });
    expect(await effectsOf(old.open)).toEqual([['paid', 'paid']]);
    expect(await storedPayment(old.paid)).toMatchObject({ refunded_minor: 500 });
    expect(await storedPayment(now)).toMatchObject({ state: 'started', looked_at: null });
    expect(await accountOf(a)).toMatchObject({ accountId: a.accountId, state: 'ready' });
    // Nor does money of the new account pay what was started on the old one.
    const page = await ownPage(a, old.fresh.paymentId, ALL);
    const [event] = await happens(() => rig.connect.paySession(page));
    const noted = rig.forged(event as Delivered, { type: 'checkout.other' });
    expect(await rig.send(noted)).toBe(200);
    expect(await storedPayment(old.fresh)).toMatchObject({ state: 'started', session_id: null });
    expect(await eventsOf(old.fresh)).toEqual({});
    // It still takes payments, on the new account.
    expect((await visit(a.host, tokenOf(now.payUrl))).status).toBe(303);

    const e = await plannedTenant(rig);
    const p = await opened(e);
    // As `deleteTenant` of the staff app does it.
    await purgeTenant(e.tenantId);
    await withConn('admin', 'platform', (conn) =>
      conn.query('delete from platform.payment_accounts where tenant_id = $1::uuid', [e.tenantId]),
    );
    let late: Delivered[] = [];
    await sparing(async () => {
      late = await happens(async () => {
        await rig.connect.paySession(p.sessionId);
        await rig.connect.revokeAccess(e.accountId);
      });
      expect(late).toHaveLength(2);
      expect(rig.sent).toEqual([]);
    }, [a, b, c]);
    expect(await platformApi().payment_account_find(e.accountId)).toBeNull();
    // Its account id is free again (CF-8 (TWS9S02)). Bound to C, as only SQL of an app role could
    // do it, the late events of the tenant that is gone find no payment and change no account.
    const bound = await platformApi().payment_account_put(c.tenantId, 'stripe', e.accountId);
    expect(bound).toMatchObject({ accountId: c.accountId, state: 'ready' });
    await sparing(async () => {
      for (const event of late) expect(await rig.send(event)).toBe(200);
      expect(rig.sent).toEqual([]);
    }, [a, b, c]);
    const left = `select 1 from tenant.payment_events where tenant_id = $1::uuid
      union all select 1 from tenant.payments where tenant_id = $1::uuid`;
    expect(await asTableOwner(e.tenantId, left, [e.tenantId])).toEqual([]);
  });
});

/** The leaves of a JSON value, by their path. */
function leaves(value: unknown, path = ''): [string, unknown][] {
  if (value === null || typeof value !== 'object') return [[path, value]];
  return Object.entries(value).flatMap(([k, v]) => leaves(v, path === '' ? k : `${path}.${k}`));
}

// Guard: `scrubError`, `namedError`, `PaymentProviderError`, and what the changes of the track give
// to `audit` and `events`.
it('TWS9 attack 12: no log, report, audit row, event or answer of all this holds a secret or a person, and what nobody of the tenant did leaves ids and codes', async () => {
  // The jobs too: a refund nobody heard of, the daily run, the notice of a sum that differs.
  const p = await paid(a);
  rig.connect.fail('refunds.create', 503, { times: 3 });
  await call(a.admin, 'payments.refund', refundOf(p, 2_000));
  rig.connect.clearFaults();
  const [row] = await refundRowsOf(p);
  expect(row?.state).toBe('asked');
  expect(await runRefundJob(a, row?.id as string)).toBe('done');
  expect(await runOnce(a, 'payments.daily', null)).toBe('done');
  // The module that sold something fails and quotes what it had in hand; Stripe's repeat works.
  const failing = await opened(a);
  const events = await rig.during(() => rig.connect.paySession(failing.sessionId));
  onEffect(() => {
    throw new Error(`cannot write to ${PAYER} with ${PLANTED_KEY}`);
  });
  for (const event of events) expect(await rig.send(event)).toBe(500);
  onEffect(null);
  expect(await storedPayment(failing)).toMatchObject({ state: 'started', looked_at: null });
  for (const event of events) expect(await rig.send(event)).toBe(200);
  expect(await effectsOf(failing)).toEqual([['paid', 'paid']]);
  // An address whose page Stripe does not make now, and a payment nobody opened.
  const forgotten = await start(a);
  const quoted = tokenOf(forgotten.payUrl);
  secrets.set('the token of a page that fails', quoted);
  rig.connect.fail('sessions.create', 503, { times: 3 });
  expect((await visit(a.host, quoted)).status).toBe(503);
  rig.connect.clearFaults();
  expect(logged.at(-1)).toContain('/api/pay/:token');
  await setStored(forgotten, `pay_until = now() - interval '1 hour'`);
  const [look] = await asTableOwner(
    a.tenantId,
    `select id::text from (select id, topic, payload from tenant.outbox where tenant_id = $1::uuid
       union all select id, topic, payload from tenant.outbox_v2 where tenant_id = $1::uuid) o
      where topic = 'job.payments.look' and payload->>'paymentId' = $2`,
    [a.tenantId, forgotten.paymentId],
  );
  expect(await runOnce(a, 'payments.look', look?.id as string)).toBe('done');
  expect(await effectsOf(forgotten)).toEqual([['expired', 'expired']]);
  setPaymentSeamsForTests({
    ...testSeams,
    countStranger: async () => {
      throw new Error('no answer');
    },
  });
  expect((await visit(a.host, quoted)).status).toBe(503);
  setPaymentSeamsForTests(testSeams);

  const rows: Record<string, unknown>[] = [];
  for (const tenantId of tenants) {
    for (const table of ['audit_log', 'audit_log_v2', 'outbox', 'outbox_v2'] as const) {
      const of = `select '${table}' as "table", to_jsonb(t) as row from tenant.${table} t
        where tenant_id = $1::uuid`;
      rows.push(...(await asTableOwner(tenantId, of, [tenantId])));
    }
  }
  const failures = await withConn('migrator', 'tenant', (conn) =>
    conn.query('select to_jsonb(f)::text as text from jobs.failures f where tenant_id = any($1)', [
      [...tenants],
    ]),
  );
  // What the search goes through is there.
  expect(rows.length).toBeGreaterThan(100);
  expect(answered.length).toBeGreaterThan(100);
  expect(logged.length).toBeGreaterThan(5);
  expect(reported.join()).toContain('cannot write to');
  expect(secrets.size).toBeGreaterThan(5);

  const needles = new Map(secrets);
  needles.set('the key of the platform', PLANTED_KEY);
  needles.set('the secret of the events', rig.connect.secret);
  needles.set('the key of the pay addresses', PLANTED_SITES_KEY);
  needles.set('the payer', PAYER);
  needles.set('what was bought', GOODS);
  for (const [i, s] of rig.connect.books().intents.entries()) {
    needles.set(`the card of payment ${i}`, s.object.payment_method as string);
    needles.set(`the secret of payment ${i}`, s.object.client_secret as string);
  }
  const holds = (texts: string[]) => {
    const text = texts.join('\n');
    return [...needles].flatMap(([name, value]) => (text.includes(value) ? [name] : []));
  };
  const stored = rows.map((r) => JSON.stringify(r.row));
  expect(holds(logged), 'log').toEqual([]);
  expect(holds(reported), 'reports').toEqual([]);
  expect(holds(stored), 'audit rows and events').toEqual([]);
  expect(holds(failures.map((f) => String(f.text))), 'failures').toEqual([]);
  // Two answers give out an address of Stripe: the way to a page, and that of the account.
  const plain = answered.filter((text) => !/^303 /.test(text) && !/"url":"https:/.test(text));
  expect(holds(plain), 'answers').toEqual([]);
  expect(answered.length - plain.length).toBeGreaterThan(5);
  const provider = /acct_|cs_test|pi_mock|pm_mock|whsec_|sk_(test|live)_|pages\.stripe/;
  for (const text of [...logged, ...reported, ...plain]) expect(text).not.toMatch(provider);

  // Rows nobody of the tenant caused: ids, codes, times and flags, never a sum or a text.
  const CODE = /^[a-z][a-z0-9_.]{0,99}$/;
  const ID = /^([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|order-[0-9a-f-]{36}|evt_\w+)$/;
  const TIME = /^\d{4}-\d\d-\d\d(T[\d:.]+Z)?$/;
  /** Counts of the daily run and of the notices. */
  const NUMBERS = /^(count|stuck)$/;
  const strange = rows.flatMap((r) => {
    const of = r.row as Record<string, unknown>;
    const audit = String(r.table).startsWith('audit');
    const name = String(audit ? of.action : of.topic);
    if (!/^(job\.)?payments\./.test(name)) return [];
    const byMember = audit
      ? of.user_id !== null
      : ['payments.refund_requested', 'payments.account_connected'].includes(name);
    // What a member decides may name its sum; every other row may not.
    if (byMember && (!audit || /^payments\.(refund|accept)$/.test(name))) return [];
    return leaves(audit ? of.detail : of.payload)
      .filter(([path, value]) =>
        typeof value === 'number'
          ? !NUMBERS.test(path)
          : typeof value === 'string'
            ? !(CODE.test(value) || ID.test(value) || TIME.test(value))
            : typeof value !== 'boolean' && value !== null,
      )
      .map(([path, value]) => `${name} ${path}: ${value}`);
  });
  expect(strange).toEqual([]);
});
