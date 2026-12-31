// The events of Stripe (steps TWS9S05 and TWS9S13; autobuild/SPEC.md Q45.905, Q45.909) through the
// whole client app: what is no signed event of ours changes nothing, what is becomes a state, one
// effect and one notice by the table of Q45.905, however often, late, swapped or at once it comes,
// and after a failure or a killed process the repeat works.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { platformApi, registerPreCommitCheck } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_WEBHOOK_SECRET, signature } from '../../../../tools/stripe-mock/server.mjs';
import { receivePaymentEvent } from '../../src/tenant-payments/events.ts';
import {
  type PaymentProvider,
  paymentProvider,
  setPaymentProviderForTests,
} from '../../src/tenant-payments/provider/index.ts';
import type { ProviderEvent } from '../../src/tenant-payments/types.ts';
import { dropDeletions, LINE, plantDeletion, setStatus } from './closing.ts';
import {
  type AppRig,
  auditOf,
  effectsOf,
  eventsOf,
  idOf,
  onEffect,
  outboxOf,
  type Started,
  setStored,
  startPaymentsRig,
  storedPayment,
  toldOf,
  topicsOf,
} from './payments-rig.ts';
import {
  type Delivered,
  giveAccount,
  type PayingTenant,
  payingTenant,
  setPayments,
  setStage,
  withoutIds,
} from './support.ts';

/** The accounts whose tenant was looked up, by whatever object of `platformApi()` it was. */
const lookups = vi.hoisted(() => ({ of: [] as string[] }));
vi.mock('@erp/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@erp/db')>();
  const platformApi: typeof actual.platformApi = (...args) => {
    const api = actual.platformApi(...args);
    return {
      ...api,
      payment_account_find: (accountId) => {
        lookups.of.push(accountId);
        return api.payment_account_find(accountId);
      },
    };
  };
  return { ...actual, platformApi };
});

const root = fileURLToPath(new URL('../../../..', import.meta.url));
const childFile = fileURLToPath(new URL('./hook-child.ts', import.meta.url));

let rig: AppRig;
let shop: PayingTenant;
let other: PayingTenant;
const logged: string[] = [];
beforeAll(async () => {
  rig = await startPaymentsRig();
  rig.use();
  shop = await payingTenant(rig);
  other = await payingTenant(rig);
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
afterEach(async () => {
  onEffect(null);
  setPaymentProviderForTests(undefined);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rig.connect.clearFaults();
  await rig.connect.idle();
  // Whatever happened: no account, session, event, person or address in a log.
  expect(logged.join('\n')).not.toMatch(/acct_|cs_test|pi_mock|evt_|@example\.test|https?:\/\//);
});

type Opened = Awaited<ReturnType<AppRig['opened']>>;
/** Pays the page and gives the event, unsent. */
const paidEvent = async (p: Opened, how = {}): Promise<Delivered> =>
  (await rig.during(() => rig.connect.paySession(p.sessionId, how)))[0] as Delivered;
/** Sends an event and gives the answer and how many calls to Stripe it took. */
async function sent(event: Delivered) {
  rig.sent.length = 0;
  const status = await rig.send(event);
  return { status, calls: rig.sent.length };
}
const IGNORED = { status: 200, calls: 0 };
/** No event has left anything at the payment. */
async function untouched(p: Started) {
  expect(await storedPayment(p)).toMatchObject({
    state: 'started',
    looked_at: null,
    alarm_code: null,
  });
  expect(await eventsOf(p)).toEqual({});
  expect(await outboxOf(p)).toEqual([]);
}
const PAID_ONCE = [['paid', 'paid']];
const WAITS = [['waiting', 'waiting']];

describe('a payment that was paid', () => {
  it('is paid here, with one effect; the repeat asks nobody', async () => {
    const p = await rig.opened(shop);
    const event = await paidEvent(p);
    expect((await sent(event)).status).toBe(200);
    expect(await storedPayment(p)).toMatchObject({
      state: 'paid',
      session_id: p.sessionId,
      intent_id: rig.intentOf(p.sessionId),
      email: null,
    });
    expect(await topicsOf(p)).toEqual(['test.effect', 'payments.paid']);
    expect(await sent(event)).toEqual(IGNORED);
    expect(await eventsOf(p)).toEqual({ [idOf(event)]: 'changed' });
    expect(await effectsOf(p)).toEqual(PAID_ONCE);
    // Neither the event nor the answer of Stripe is in what was written.
    const written = JSON.stringify([await outboxOf(p), await auditOf(p)]);
    expect(written).not.toMatch(/acct_|cs_test|pi_|@example\.test|customer/);
  });

  it('is found by its reference while the session is not stored', async () => {
    const p = await rig.opened(shop);
    // The process was killed between Stripe's answer and our commit.
    await setStored(p, 'session_id = null, session_url = null');
    expect((await sent(await paidEvent(p))).status).toBe(200);
    expect(await storedPayment(p)).toMatchObject({ state: 'paid', session_id: p.sessionId });
    expect(await effectsOf(p)).toEqual(PAID_ONCE);
  });

  it('is worked off while the feature is off', async () => {
    const t = await payingTenant(rig);
    const p = await rig.opened(t);
    const event = await paidEvent(p);
    await setPayments(t.tenantId, false);
    expect((await sent(event)).status).toBe(200);
    expect(await effectsOf(p)).toEqual(PAID_ONCE);
  });

  it.each(['restricted', 'shut'] as const)(
    'is worked off while the workspace is %s for not paying us',
    async (stage) => {
      const t = await payingTenant(rig);
      const p = await rig.opened(t);
      const event = await paidEvent(p);
      await setStage(t.tenantId, stage);
      expect((await sent(event)).status).toBe(200);
      expect(await storedPayment(p)).toMatchObject({ state: 'paid' });
      expect(await effectsOf(p)).toEqual(PAID_ONCE);
    },
  );

  it('of a closed workspace is worked off, and ignored once its deletion removes rows', async () => {
    const t = await payingTenant(rig);
    const [p, late] = [await rig.opened(t), await rig.opened(t)];
    const [event, second] = [await paidEvent(p), await paidEvent(late)];
    await setStatus(t.tenantId, 'closed');
    try {
      expect((await sent(event)).status).toBe(200);
      expect(await storedPayment(p)).toMatchObject({ state: 'paid' });
      expect(await effectsOf(p)).toEqual(PAID_ONCE);
      // Its rows go now, and nobody writes beside that: nobody is asked, nothing stored.
      await plantDeletion(t.tenantId, 'running', LINE);
      expect(await sent(second)).toEqual(IGNORED);
      await untouched(late);
      expect(await effectsOf(late)).toEqual([]);
    } finally {
      await dropDeletions(t.tenantId);
      await setStatus(t.tenantId, 'active');
    }
    expect(await sent(event)).toEqual(IGNORED);
    expect(await effectsOf(p)).toEqual(PAID_ONCE);
    expect((await sent(second)).status).toBe(200);
    expect(await storedPayment(late)).toMatchObject({ state: 'paid' });
    expect(await effectsOf(late)).toEqual(PAID_ONCE);
  });

  it('is worked off on the account it was made on, also when that was replaced', async () => {
    const t = await payingTenant(rig);
    const p = await rig.opened(t);
    const event = await paidEvent(p);
    const row = await platformApi().payment_account_get(t.tenantId);
    await platformApi().payment_account_set(
      t.tenantId,
      t.accountId,
      'closed',
      row?.askedAt as Date,
    );
    const next = await giveAccount(rig, t.tenantId);
    // Of the same tenant, about its payment, but not on the account the payment is on.
    expect(await sent(rig.forged(event, { account: next }))).toEqual(IGNORED);
    await untouched(p);
    expect((await sent(event)).status).toBe(200);
    expect(await effectsOf(p)).toEqual(PAID_ONCE);
  });

  it('later than its page ended, by a bank that takes its time, or not at all', async () => {
    const [late, slow, never] = [
      await rig.opened(shop),
      await rig.opened(shop),
      await rig.opened(shop),
    ];
    const settle = async (p: Opened, outcome: string) => {
      const events = await rig.during(() => rig.connect.settleAsync(p.sessionId, outcome));
      for (const event of events) expect((await sent(event)).status).toBe(200);
    };
    for (const p of [slow, never]) {
      expect((await sent(await paidEvent(p, { async: true }))).status).toBe(200);
      expect(await storedPayment(p)).toMatchObject({ state: 'waiting' });
      expect(await effectsOf(p)).toEqual(WAITS);
    }
    await settle(slow, 'paid');
    expect(await effectsOf(slow)).toEqual([...WAITS, ...PAID_ONCE]);
    await settle(never, 'failed');
    expect(await storedPayment(never)).toMatchObject({ state: 'expired', paid_at: null });
    expect(await effectsOf(never)).toEqual([...WAITS, ['expired', 'expired']]);
    // Given up here, and paid all the same: money wins.
    await setStored(late, `state = 'expired', expired_at = now()`);
    expect((await sent(await paidEvent(late))).status).toBe(200);
    expect(await storedPayment(late)).toMatchObject({ state: 'paid' });
    expect(await effectsOf(late)).toEqual(PAID_ONCE);
  });
});

it('events in the wrong order and twice end in what is true at Stripe', async () => {
  const p = await rig.opened(shop);
  const { connect } = rig;
  const paid = await rig.during(() => connect.paySession(p.sessionId));
  const opened = await rig.during(() => connect.openDispute(rig.intentOf(p.sessionId)));
  // The dispute comes first: its intent is not known here yet.
  expect((await sent(opened[0] as Delivered)).status).toBe(200);
  expect(await storedPayment(p)).toMatchObject({ state: 'paid', dispute: 'open' });
  expect(await effectsOf(p)).toEqual([...PAID_ONCE, ['disputed', 'paid']]);
  const dispute = connect
    .books()
    .disputes.find((d) => d.object.payment_intent === rig.intentOf(p.sessionId));
  const closed = await rig.during(() => connect.closeDispute(dispute?.object.id as string, 'won'));
  for (const event of [...closed, ...paid, ...opened, ...closed, ...paid]) {
    expect((await sent(event)).status).toBe(200);
  }
  expect(await storedPayment(p)).toMatchObject({ state: 'paid', dispute: 'won' });
  expect(await effectsOf(p)).toEqual([...PAID_ONCE, ['disputed', 'paid'], ['disputed', 'paid']]);
  expect(Object.keys(await eventsOf(p))).toHaveLength(3);
});

it('a page that ended: expired, once', async () => {
  const p = await rig.opened(shop);
  const [event] = await rig.during(() => rig.connect.expireSession(p.sessionId));
  expect((await sent(event as Delivered)).status).toBe(200);
  expect((await sent(event as Delivered)).status).toBe(200);
  expect(await storedPayment(p)).toMatchObject({ state: 'expired', email: null });
  expect(await effectsOf(p)).toEqual([['expired', 'expired']]);
});

describe('what is no event of Stripe', () => {
  it('without the key or the secret the path is one nobody knows', async () => {
    const p = await rig.opened(shop);
    const event = await paidEvent(p);
    const answer = async (path = '/api/hooks/payments') => {
      const res = await rig.app.fetch(
        new Request(`https://app.erp.test${path}`, {
          method: 'POST',
          headers: event.headers,
          body: event.payload,
        }),
      );
      return [res.status, await res.json()];
    };
    const unknown = await answer('/api/hooks/nothing');
    expect(unknown[0]).toBe(404);
    vi.stubEnv('STRIPE_CONNECT_WEBHOOK_SECRET', undefined);
    expect(await answer()).toEqual(unknown);
    vi.unstubAllEnvs();
    setPaymentProviderForTests(null);
    expect(await answer()).toEqual(unknown);
    await untouched(p);
  });

  it('is refused before anything is read: signature, age and size', async () => {
    const p = await rig.opened(shop);
    const { payload, headers } = await paidEvent(p);
    const signed = (secret: string, seconds = 0, text = payload) => ({
      ...headers,
      'stripe-signature': signature(text, secret, Math.floor(Date.now() / 1000) - seconds),
    });
    const { secret } = rig.connect;
    const { 'stripe-signature': _none, ...unsigned } = headers;
    const other = payload.replace('"livemode":false', '"livemode":falsf');
    const big = `${payload}${' '.repeat(1024 * 1024)}`;
    rig.sent.length = 0;
    lookups.of.length = 0;
    for (const [status, body, sentHeaders] of [
      [400, payload, unsigned],
      [400, payload, { ...headers, 'stripe-signature': 'nonsense' }],
      [400, `${payload} `, headers],
      [400, payload.replace('evt_', 'evu_'), headers],
      [400, other, headers],
      // The secret of our own billing, and any other.
      [400, payload, signed(DEFAULT_WEBHOOK_SECRET)],
      [400, payload, signed('whsec_x')],
      [400, payload, signed(secret, 301)],
      [400, '', signed(secret, 0, '')],
      [413, big, signed(secret, 0, big)],
    ] as const) {
      const res = await rig.post(body, sentHeaders);
      expect([res.status, await res.text()]).toEqual([status, '']);
    }
    expect(lookups.of).toEqual([]);
    expect(rig.sent).toEqual([]);
    await untouched(p);
    expect(logged).toEqual([]);
    // Not quite five minutes is young enough.
    expect((await rig.post(payload, signed(secret, 290))).status).toBe(200);
    expect(lookups.of).toEqual([shop.accountId]);
    expect(await effectsOf(p)).toEqual(PAID_ONCE);
  });
});

describe('an event of another type', () => {
  const noted = async (p: Started) => [await eventsOf(p), await topicsOf(p)];

  it('about a payment our tables can name is noted once, and changes nothing', async () => {
    const p = await rig.opened(shop);
    const event = await paidEvent(p);
    const before = await storedPayment(p);
    const intent = rig.intentOf(p.sessionId);
    const stranger = { client_reference_id: null, metadata: {} };
    // By its session, and by our id while its intent is not known here.
    for (const [type, object] of [
      ['checkout.sessions.completed', stranger],
      ['payment_intent.succeeded', { object: 'payment_intent', id: intent }],
      ['charge.succeeded', { object: 'charge', id: 'ch_1', payment_intent: intent }],
      ['refund.other', { object: 'thing', id: 'thing_1' }],
    ] as const) {
      const other = rig.forged(event, { type }, object);
      expect(await sent(other), type).toEqual(IGNORED);
      expect(await sent(other), type).toEqual(IGNORED);
      expect((await eventsOf(p))[idOf(other)], type).toBe('no_change');
    }
    expect(await storedPayment(p)).toEqual(before);
    expect(await topicsOf(p)).toEqual(Array.from({ length: 4 }, () => 'payments.noted'));
    expect(await effectsOf(p)).toEqual([]);
    expect((await auditOf(p)).map(({ eventId: _, ...detail }) => detail)).toEqual(
      Array.from({ length: 4 }, () => ({
        ...{ referenceId: p.input.referenceId, from: 'started', to: 'started', outcome: 'noted' },
      })),
    );
    // Once it is paid its intent names it too.
    expect((await sent(event)).status).toBe(200);
    const byIntent = { object: 'charge', id: 'ch_1', payment_intent: intent, ...stranger };
    const updated = rig.forged(event, { type: 'charge.updated' }, byIntent);
    expect(await sent(updated)).toEqual(IGNORED);
    expect((await eventsOf(p))[idOf(updated)]).toBe('no_change');
    expect(await effectsOf(p)).toEqual(PAID_ONCE);
  });

  it('about another tenant’s payment, another session or intent, or nothing of ours leaves no row', async () => {
    const [mine, theirs] = [await rig.opened(shop), await rig.opened(other)];
    const [ofMine, ofTheirs] = [await paidEvent(mine), await paidEvent(theirs)];
    expect((await sent(ofMine)).status).toBe(200);
    const before = await noted(mine);
    const type = 'charge.updated';
    const ref = { metadata: { erp_payment: mine.paymentId }, client_reference_id: mine.paymentId };
    const foreignIntent = { object: 'charge', id: 'ch_9', payment_intent: 'pi_9' };
    for (const event of [
      // Another account, whichever way round.
      rig.forged(ofMine, { type, account: other.accountId }),
      rig.forged(ofTheirs, { type, account: shop.accountId }),
      // Our id in a session or an intent that is not the payment's.
      rig.forged(ofMine, { type }, { id: 'cs_9', ...ref }),
      rig.forged(ofMine, { type }, { ...foreignIntent, ...ref }),
      // Sold elsewhere with the same account.
      rig.forged(ofMine, { type }, { ...foreignIntent, metadata: {}, client_reference_id: null }),
      rig.forged(ofMine, { type: 'account.external_account.updated' }),
    ]) {
      expect(await sent(event)).toEqual(IGNORED);
    }
    expect(await noted(mine)).toEqual(before);
    await untouched(theirs);
  });
});

describe('an event that is not about a payment of ours: 200, and Stripe is not asked', () => {
  it('of the other mode, without an account, of an unknown account', async () => {
    const p = await rig.opened(shop);
    const event = await paidEvent(p);
    for (const change of [
      { livemode: true },
      { account: undefined },
      { account: 'acct_unknown1' },
      { account: 'acct_unknown1', type: 'payment_intent.succeeded' },
    ]) {
      expect(await sent(rig.forged(event, change)), JSON.stringify(change)).toEqual(IGNORED);
    }
    // A test card on a live deployment.
    vi.stubEnv('STRIPE_CONNECT_SECRET_KEY', 'sk_live_planted7Qm4XzR9connect');
    expect(await sent(event)).toEqual(IGNORED);
    vi.unstubAllEnvs();
    await untouched(p);
  });

  it('signed, with a type or an id that Stripe never writes: nothing is stored or logged', async () => {
    const p = await rig.opened(shop);
    const event = await paidEvent(p);
    // What a leaked secret alone could put into our log, the table of events and the audit row.
    for (const change of [
      { type: 'checkout.session.completed\npayments hook: a forged line' },
      { type: `checkout.session.${'x'.repeat(300)}` },
      { type: 'checkout.session.completed <script>' },
      { id: `evt_${'x'.repeat(300)}` },
      { id: 'evt_1\na forged line' },
      { id: '' },
    ]) {
      expect(await sent(rig.forged(event, change)), JSON.stringify(change)).toEqual(IGNORED);
    }
    await untouched(p);
    expect(logged).toEqual([]);
    expect((await sent(event)).status).toBe(200);
    expect(await effectsOf(p)).toEqual(PAID_ONCE);
  });

  it('of another tenant’s account, whichever way round, opened or not', async () => {
    const mine = await rig.opened(shop);
    const theirs = await rig.opened(other);
    const mineClosed = await rig.start(shop);
    const [ofMine, ofTheirs] = [await paidEvent(mine), await paidEvent(theirs)];
    for (const event of [
      rig.forged(ofMine, { account: other.accountId }),
      rig.forged(ofTheirs, { account: shop.accountId }),
      rig.forged(
        ofTheirs,
        {},
        { client_reference_id: mine.paymentId, metadata: { erp_payment: mine.paymentId } },
      ),
      rig.forged(
        ofMine,
        { account: other.accountId },
        { client_reference_id: mineClosed.paymentId },
      ),
    ]) {
      // The third is about a session of `other`, whose payment it is: that one is worked off.
      expect(await rig.send(event)).toBe(200);
    }
    for (const p of [mine, mineClosed]) await untouched(p);
    expect(await effectsOf(theirs)).toEqual(PAID_ONCE);
  });

  it('of the same account, sold elsewhere: a session and a dispute', async () => {
    const p = await rig.opened(shop);
    const event = await paidEvent(p);
    const foreign = await ownSession(shop, null, 24_950);
    const events = await rig.during(async () => {
      await rig.connect.paySession(foreign);
      await rig.connect.openDispute(rig.intentOf(foreign));
    });
    expect(events.map((e) => e.type)).toEqual([
      'checkout.session.completed',
      'charge.dispute.created',
    ]);
    expect(await sent(events[0] as Delivered)).toEqual(IGNORED);
    // Whose the dispute is, only Stripe can say.
    expect((await sent(events[1] as Delivered)).status).toBe(200);
    await untouched(p);
    expect((await sent(event)).status).toBe(200);
  });
});

/** A session the tenant's administrator makes in the tenant's own account, not through us. */
async function ownSession(t: PayingTenant, ref: string | null, amount: number): Promise<string> {
  const form = new URLSearchParams({
    mode: 'payment',
    success_url: 'https://shop.example.test/',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'sek',
    'line_items[0][price_data][unit_amount]': String(amount),
    'line_items[0][price_data][product_data][name]': 'Chair',
  });
  if (ref !== null) {
    form.set('client_reference_id', ref);
    form.set('metadata[erp_payment]', ref);
    form.set('payment_intent_data[metadata][erp_payment]', ref);
  }
  const res = await fetch(`${rig.mock.url}/v1/checkout/sessions`, {
    method: 'POST',
    headers: { authorization: 'Bearer sk_test_own', 'stripe-account': t.accountId },
    body: form,
  });
  const session = (await res.json()) as { id: string };
  expect(res.status, JSON.stringify(session)).toBe(200);
  return session.id;
}

describe('an administrator who makes a session with the id of a payment', () => {
  it('for less money: it differs, the admins are told, and nothing is delivered', async () => {
    const p = await rig.start(shop);
    const cheap = await ownSession(shop, p.paymentId, 300);
    const [event] = await rig.during(() => rig.connect.paySession(cheap));
    expect((await sent(event as Delivered)).status).toBe(200);
    expect(await storedPayment(p)).toMatchObject({
      ...{ state: 'differs', session_id: cheap, received_minor: 300, received_currency: 'SEK' },
      ...{ paid_at: null, alarm_code: null },
    });
    expect(await eventsOf(p)).toEqual({ [idOf(event as Delivered)]: 'changed' });
    expect(await effectsOf(p)).toEqual([['differs', 'differs']]);
    expect(await toldOf(p)).toEqual([['differs', null]]);
    expect(await sent(event as Delivered)).toEqual(IGNORED);
    // The payer who opens the address now is sent to no page.
    const res = await rig.app.fetch(new Request(p.payUrl));
    expect([res.status, res.headers.get('location')]).toEqual([200, null]);
  });

  it('that ends unpaid for less money: the payment does not end with it', async () => {
    const p = await rig.start(shop);
    const cheap = await ownSession(shop, p.paymentId, 300);
    const [event] = await rig.during(() => rig.connect.expireSession(cheap));
    expect((await sent(event as Delivered)).status).toBe(200);
    expect(await storedPayment(p)).toMatchObject({
      state: 'started',
      alarm_code: 'session_mismatch',
    });
    expect(await effectsOf(p)).toEqual([]);
  });

  it('that was opened already: it is not ours, not even its dispute', async () => {
    const p = await rig.opened(shop);
    const second = await ownSession(shop, p.paymentId, 24_950);
    const events = await rig.during(async () => {
      await rig.connect.paySession(second);
      await rig.connect.openDispute(rig.intentOf(second));
    });
    for (const event of events) expect((await sent(event)).status).toBe(200);
    await untouched(p);
  });

  it('or pays our own page with another amount or currency: it differs', async () => {
    for (const how of [{ amount: 24_949 }, { currency: 'nok' }]) {
      const p = await rig.opened(shop);
      expect((await sent(await paidEvent(p, how))).status).toBe(200);
      expect(await storedPayment(p)).toMatchObject({ state: 'differs', alarm_code: null });
      expect(await effectsOf(p)).toEqual([['differs', 'differs']]);
    }
  });
});

describe('the table of Q45.905, from the signed event to state, handler, event row and notice', () => {
  const day = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);
  const dueBy = 1_800_000_000;
  const all = async (steps: (() => Promise<unknown>)[]) => {
    const events: Delivered[] = [];
    for (const step of steps) events.push(...(await rig.during(step)));
    return events;
  };
  const { connect } = { connect: () => rig.connect };
  const dispute = (p: Opened) => async () => {
    await connect().openDispute(rig.intentOf(p.sessionId), { dueBy });
  };
  const close = (p: Opened, outcome: 'won' | 'lost') => async () => {
    const intent = rig.intentOf(p.sessionId);
    const found = connect()
      .books()
      .disputes.find((d) => d.object.payment_intent === intent);
    await connect().closeDispute(found?.object.id as string, outcome);
  };
  const pay =
    (p: Opened, how = {}) =>
    () =>
      connect().paySession(p.sessionId, how);
  const settle = (p: Opened, outcome: string) => () => connect().settleAsync(p.sessionId, outcome);

  /** `effects` and `told`: in order; swapped: all steps were done before the first event came. */
  interface Line {
    name: string;
    steps: (p: Opened) => (() => Promise<unknown>)[];
    types: string[];
    end: Record<string, unknown>;
    endSwapped?: Record<string, unknown>;
    effects: string[];
    swapped?: string[];
    told?: [string, string | null][];
    toldSwapped?: [string, string | null][];
  }
  const LINES: Line[] = [
    {
      name: 'paid, sum and currency ours',
      steps: (p) => [pay(p)],
      types: ['checkout.session.completed'],
      end: { state: 'paid', received_minor: 24_950, received_currency: 'SEK' },
      effects: ['paid'],
    },
    {
      name: 'a method that pays later',
      steps: (p) => [pay(p, { async: true })],
      types: ['checkout.session.completed'],
      end: { state: 'waiting', received_minor: 0 },
      effects: ['waiting'],
    },
    {
      name: 'and it paid',
      steps: (p) => [pay(p, { async: true }), settle(p, 'paid')],
      types: ['checkout.session.completed', 'checkout.session.async_payment_succeeded'],
      end: { state: 'paid', received_minor: 24_950 },
      effects: ['waiting', 'paid'],
      swapped: ['paid'],
    },
    {
      name: 'and it failed',
      steps: (p) => [pay(p, { async: true }), settle(p, 'failed')],
      types: ['checkout.session.completed', 'checkout.session.async_payment_failed'],
      end: { state: 'expired', received_minor: 0 },
      effects: ['waiting', 'expired'],
      swapped: ['expired'],
    },
    {
      name: 'the page ended',
      steps: (p) => [() => connect().expireSession(p.sessionId)],
      types: ['checkout.session.expired'],
      end: { state: 'expired', received_minor: 0 },
      effects: ['expired'],
    },
    {
      name: 'another sum, by a method that pays later',
      steps: (p) => [pay(p, { async: true, amount: 25_000 }), settle(p, 'paid')],
      types: ['checkout.session.completed', 'checkout.session.async_payment_succeeded'],
      end: { state: 'differs', received_minor: 25_000, paid_at: null },
      effects: ['waiting', 'differs'],
      swapped: ['differs'],
      told: [['differs', null]],
    },
    {
      name: 'given back in Stripe’s dashboard',
      steps: (p) => [
        pay(p),
        () => connect().refundByHand(rig.intentOf(p.sessionId), 950),
        () => connect().refundByHand(rig.intentOf(p.sessionId)),
      ],
      types: [
        'checkout.session.completed',
        ...['refund.created', 'charge.refunded', 'refund.created', 'charge.refunded'],
      ],
      end: { state: 'refunded', refunded_minor: 24_950 },
      effects: ['paid', 'refunded', 'refunded'],
      // The first look finds both, and the purpose hears their sum.
      swapped: ['paid', 'refunded'],
    },
    {
      name: 'given back, and the bank returns it',
      steps: (p) => [
        pay(p),
        () => connect().refundByHand(rig.intentOf(p.sessionId), 950),
        () =>
          connect().setRefund(rig.refundsAt(rig.intentOf(p.sessionId))[0]?.id as string, 'failed'),
      ],
      types: [
        'checkout.session.completed',
        ...['refund.created', 'charge.refunded', 'refund.updated', 'refund.failed'],
      ],
      end: { state: 'paid', refunded_minor: 0, refunded_at: expect.any(Date) },
      endSwapped: { state: 'paid', refunded_minor: 0, refunded_at: null },
      effects: ['paid', 'refunded', 'refunded'],
      swapped: ['paid'],
      told: [['refund_failed', null]],
      // Nobody ever heard that it was given back.
      toldSwapped: [],
    },
    {
      name: 'disputed and lost',
      steps: (p) => [pay(p), dispute(p), close(p, 'lost')],
      types: ['checkout.session.completed', 'charge.dispute.created', 'charge.dispute.closed'],
      end: { state: 'paid', dispute: 'lost' },
      effects: ['paid', 'disputed', 'disputed'],
      swapped: ['paid', 'disputed'],
      told: [
        ['dispute_open', day(dueBy)],
        ['dispute_lost', null],
      ],
      toldSwapped: [['dispute_lost', null]],
    },
    {
      name: 'disputed and won',
      steps: (p) => [pay(p), dispute(p), close(p, 'won')],
      types: ['checkout.session.completed', 'charge.dispute.created', 'charge.dispute.closed'],
      end: { state: 'paid', dispute: 'won' },
      effects: ['paid', 'disputed', 'disputed'],
      swapped: ['paid', 'disputed'],
      told: [
        ['dispute_open', day(dueBy)],
        ['dispute_won', null],
      ],
      toldSwapped: [['dispute_won', null]],
    },
  ];
  const kindsOf = async (p: Started) => (await effectsOf(p)).map(([kind]) => kind);

  it.each(LINES)('$name', async (line) => {
    // In order: each event before the next step, and each a second time.
    const p = await rig.opened(shop);
    const types: string[] = [];
    const ids: string[] = [];
    for (const step of line.steps(p)) {
      for (const event of await rig.during(step)) {
        types.push(event.type);
        ids.push(idOf(event));
        expect((await sent(event)).status).toBe(200);
        expect(await sent(event)).toEqual(IGNORED);
      }
    }
    expect(types).toEqual(line.types);
    expect(await storedPayment(p)).toMatchObject(line.end);
    expect(await kindsOf(p)).toEqual(line.effects);
    expect(await toldOf(p)).toEqual(line.told ?? []);
    expect(Object.keys(await eventsOf(p)).sort()).toEqual(ids.sort());

    // Swapped: everything has happened, and the last event comes first; all of it twice.
    const q = await rig.opened(shop);
    const events = (await all(line.steps(q))).reverse();
    for (const event of [...events, ...events]) expect((await sent(event)).status).toBe(200);
    expect(await storedPayment(q)).toMatchObject(line.endSwapped ?? line.end);
    expect(await kindsOf(q)).toEqual(line.swapped ?? line.effects);
    expect(await toldOf(q)).toEqual(line.toldSwapped ?? line.told ?? []);
    expect(Object.keys(await eventsOf(q)).sort()).toEqual(events.map(idOf).sort());

    // Ids and codes, whoever caused it.
    for (const one of [p, q]) {
      const events = (await outboxOf(one)).filter((e) => e.topic !== 'test.effect');
      const written = withoutIds(JSON.stringify([events, await auditOf(one)]));
      expect(written).not.toMatch(/acct_|cs_test|pi_|re_mock|24_?950|25000|SEK|@|Chair|[Mm]inor/);
    }
  });

  it('for one tenant leaves the payment of another as it was', async () => {
    const [p, q] = [await rig.opened(shop), await rig.opened(other)];
    for (const event of await all([pay(p, { amount: 100 }), dispute(p)])) {
      expect((await sent(event)).status).toBe(200);
    }
    expect(await toldOf(p)).toHaveLength(2);
    await untouched(q);
    expect(await toldOf(q)).toEqual([]);
  });
});

describe('an event about the account', () => {
  it('is stored as Stripe says it, for the current account only', async () => {
    const t = await payingTenant(rig);
    const state = async () => (await platformApi().payment_account_get(t.tenantId))?.state;
    const [limited] = await rig.during(() =>
      rig.connect.setAccount(t.accountId, { cardPayments: false }),
    );
    expect((await sent(limited as Delivered)).status).toBe(200);
    expect(await state()).toBe('limited');
    const [ready] = await rig.during(() =>
      rig.connect.setAccount(t.accountId, { cardPayments: true }),
    );
    expect((await sent(ready as Delivered)).status).toBe(200);
    expect(await state()).toBe('ready');
    // A leaked secret alone does not disconnect an account: Stripe still lets us act on it.
    const claim = { type: 'account.application.deauthorized' };
    expect((await sent(rig.forged(ready as Delivered, claim))).status).toBe(200);
    expect(await state()).toBe('ready');
    const [gone] = await rig.during(() => rig.connect.revokeAccess(t.accountId));
    expect((await sent(gone as Delivered)).status).toBe(200);
    expect(await state()).toBe('closed');
    // It is no longer the tenant's current account.
    const next = await giveAccount(rig, t.tenantId);
    for (const event of [limited, gone] as Delivered[]) expect(await sent(event)).toEqual(IGNORED);
    expect(await platformApi().payment_account_get(t.tenantId)).toMatchObject({
      accountId: next,
      state: 'ready',
    });
  });

  it('of a tenant that was deleted: ignored, and Stripe is not asked', async () => {
    const t = await payingTenant(rig);
    const [event] = await rig.during(() => rig.connect.setAccount(t.accountId, { payouts: false }));
    // As the deletion does it.
    await withConn('admin', 'platform', (c) =>
      c.query('delete from platform.payment_accounts where tenant_id = $1::uuid', [t.tenantId]),
    );
    rig.sent.length = 0;
    expect(await sent(event as Delivered)).toEqual(IGNORED);
    expect(rig.sent).toEqual([]);
    expect(await platformApi().payment_account_find(t.accountId)).toBeNull();
  });

  it('that Stripe does not explain: 500, and the state stays', async () => {
    const t = await payingTenant(rig);
    const [event] = await rig.during(() =>
      rig.connect.setAccount(t.accountId, { cardPayments: false }),
    );
    rig.connect.fail('accounts.read', 400);
    expect((await sent(event as Delivered)).status).toBe(500);
    expect((await platformApi().payment_account_get(t.tenantId))?.state).toBe('ready');
    expect((await sent(event as Delivered)).status).toBe(200);
    expect((await platformApi().payment_account_get(t.tenantId))?.state).toBe('limited');
  });
});

it('one event 20 times at once: one effect', { timeout: 30_000 }, async () => {
  const p = await rig.opened(shop);
  const event = await paidEvent(p);
  const answers = await Promise.all(Array.from({ length: 20 }, () => rig.send(event)));
  expect(answers).toEqual(Array.from({ length: 20 }, () => 200));
  expect(await effectsOf(p)).toEqual(PAID_ONCE);
  expect(await eventsOf(p)).toEqual({ [idOf(event)]: 'changed' });
  expect(await auditOf(p)).toHaveLength(1);
});

describe('a closed workspace', () => {
  it('takes a dispute and notes another event of a paid payment, until its deletion removes rows; its account is stored throughout', async () => {
    const t = await payingTenant(rig);
    const p = await rig.opened(t);
    const paid = await paidEvent(p);
    expect((await sent(paid)).status).toBe(200);
    const intent = rig.intentOf(p.sessionId);
    const [opened] = (await rig.during(() =>
      rig.connect.openDispute(intent, { dueBy: 1_800_000_000 }),
    )) as Delivered[];
    const charge = { object: 'charge', id: 'ch_1', payment_intent: intent };
    const other = rig.forged(paid, { type: 'charge.updated' }, charge);
    const [limited] = (await rig.during(() =>
      rig.connect.setAccount(t.accountId, { cardPayments: false }),
    )) as Delivered[];
    const before = [await storedPayment(p), await eventsOf(p), await auditOf(p), await toldOf(p)];
    await setStatus(t.tenantId, 'closed');
    await plantDeletion(t.tenantId, 'running', LINE);
    try {
      for (const event of [opened, other] as Delivered[]) {
        expect(await sent(event)).toEqual(IGNORED);
      }
      expect([
        await storedPayment(p),
        await eventsOf(p),
        await auditOf(p),
        await toldOf(p),
      ]).toEqual(before);
      expect(await effectsOf(p)).toEqual(PAID_ONCE);
      // What the account may do is a row of the platform, where the deletion locks the tenant.
      expect((await sent(limited as Delivered)).status).toBe(200);
      expect((await platformApi().payment_account_get(t.tenantId))?.state).toBe('limited');
      // Closed, and no row goes yet: both are worked off, once.
      await dropDeletions(t.tenantId);
      expect((await sent(opened as Delivered)).status).toBe(200);
      expect((await sent(other)).status).toBe(200);
    } finally {
      await dropDeletions(t.tenantId);
      await setStatus(t.tenantId, 'active');
    }
    for (const event of [opened, other] as Delivered[]) expect(await sent(event)).toEqual(IGNORED);
    expect(await storedPayment(p)).toMatchObject({ state: 'paid', dispute: 'open' });
    expect(await eventsOf(p)).toEqual({
      [idOf(paid)]: 'changed',
      [idOf(opened as Delivered)]: 'changed',
      [idOf(other)]: 'no_change',
    });
    expect(await effectsOf(p)).toEqual([...PAID_ONCE, ['disputed', 'paid']]);
  });
});

describe('a failure: 500, nothing is stored, and the repeat works', () => {
  const failsThenWorks = async (p: Opened, begin: () => () => unknown) => {
    const event = await paidEvent(p);
    const end = begin();
    expect((await sent(event)).status).toBe(500);
    await end();
    await untouched(p);
    const [line, ...more] = logged;
    expect(more).toEqual([]);
    expect(line).toMatch(/^payments hook: checkout\.session\.completed \{/);
    expect(line).toContain(p.paymentId);
    expect(line).toContain(p.t.tenantId);
    expect((await sent(event)).status).toBe(200);
    expect(await effectsOf(p)).toEqual(PAID_ONCE);
  };

  it('of the handler', async () => {
    await failsThenWorks(await rig.opened(shop), () => {
      onEffect(() => {
        throw new Error('no stock for payer@example.test');
      });
      return () => onEffect(null);
    });
  });

  it('of our database', async () => {
    await failsThenWorks(await rig.opened(shop), () =>
      registerPreCommitCheck(async (change) => {
        if (change.action === 'payments.event') throw new Error('stopped');
      }),
    );
  });

  it('of Stripe', { timeout: 15_000 }, async () => {
    for (const status of [400, 503]) {
      logged.length = 0;
      await failsThenWorks(await rig.opened(shop), () =>
        rig.connect.fail('sessions.read', status, { times: 3 }),
      );
    }
  });

  it('of a process that does not know the purpose', async () => {
    const p = await rig.opened(shop);
    await setStored(p, `purpose = 'test.gone'`);
    await failsThenWorks(p, () => () => setStored(p, `purpose = 'test.effect'`));
  });

  it('is told to the operators when it is ours, and not when it is Stripe’s', async () => {
    const p = await rig.opened(shop);
    const event: ProviderEvent = {
      id: `evt_${newId()}`,
      type: 'checkout.session.completed',
      accountId: shop.accountId,
      livemode: false,
      about: { kind: 'session', id: p.sessionId, paymentRef: p.paymentId },
    };
    await rig.during(() => rig.connect.paySession(p.sessionId));
    const report = vi.fn(async () => {
      throw new Error('no network');
    });
    const receive = () =>
      receivePaymentEvent(event, paymentProvider() as PaymentProvider, {
        requestId: 'hook-test',
        report,
      });
    rig.connect.fail('sessions.read', 400);
    expect(await receive()).toBe('failed');
    expect(report).not.toHaveBeenCalled();
    onEffect(() => {
      throw new Error('no stock');
    });
    expect(await receive()).toBe('failed');
    expect(report).toHaveBeenCalledExactlyOnceWith(new Error('no stock'), {
      requestId: 'hook-test',
    });
    onEffect(null);
    expect(await receive()).toBe('done');
  });

  it('while the database of the tenant is being moved: no alarm for the operators', async () => {
    const t = await payingTenant(rig);
    const p = await rig.opened(t);
    const event: ProviderEvent = {
      id: `evt_${newId()}`,
      type: 'checkout.session.completed',
      accountId: t.accountId,
      livemode: false,
      about: { kind: 'session', id: p.sessionId, paymentRef: p.paymentId },
    };
    await rig.during(() => rig.connect.paySession(p.sessionId));
    const report = vi.fn(async () => {});
    const receive = () =>
      receivePaymentEvent(event, paymentProvider() as PaymentProvider, {
        requestId: 'hook-test',
        report,
      });
    const setState = (state: string | null) =>
      withConn('migrator', 'tenant', (c) =>
        c.query('select hosting.set_state($1::uuid, $2::text, $3::text)', [
          t.tenantId,
          state,
          state === 'moved' ? 'gone' : null,
        ]),
      );
    try {
      for (const state of ['read_only', 'moved']) {
        await setState(state);
        expect(await receive(), state).toBe('failed');
      }
    } finally {
      await setState(null);
    }
    expect(report).not.toHaveBeenCalled();
    await untouched(p);
    expect(await receive()).toBe('done');
    expect(await effectsOf(p)).toEqual(PAID_ONCE);
  });
});

describe('a client app that is killed', () => {
  /** Hands the event to a process of its own, which ends at the given moment with SIGKILL. */
  async function killedWhile(event: Delivered, killed: 'reading' | 'handler' | 'committed') {
    const { STRIPE_CONNECT_SECRET_KEY: _key, ...env } = process.env;
    const { payload, headers } = event;
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', childFile, JSON.stringify({ payload, headers, killed })],
      {
        cwd: root,
        env: {
          ...env,
          STRIPE_MOCK_URL: rig.mock.url,
          TSX_TSCONFIG_PATH: join(root, 'tools/dev/tsconfig.json'),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let text = '';
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (chunk: Buffer) => {
        text += chunk.toString('utf8');
      });
    }
    const ended = new Promise<NodeJS.Signals | null>((resolve) =>
      child.once('close', (_code, signal) => resolve(signal)),
    );
    let asked = false;
    const stop = rig.connect.onRequest(({ op }) => {
      if (op !== 'sessions.read') return undefined;
      asked = true;
      if (killed !== 'reading') return undefined;
      child.kill('SIGKILL');
      return ended;
    });
    try {
      expect(await ended, text).toBe('SIGKILL');
    } finally {
      stop();
      child.kill('SIGKILL');
    }
    expect(asked).toBe(true);
    expect(text).toMatch(/^receiving \d+$/m);
    expect(text).not.toContain('answered');
  }

  it.each([
    ['while it reads from Stripe', 'reading', false],
    ['inside the handler, before the commit', 'handler', false],
    ['after the commit, before Stripe has its answer', 'committed', true],
  ] as const)('%s: one effect after the repeat', { timeout: 60_000 }, async (_n, moment, kept) => {
    const p = await rig.opened(shop);
    const event = await paidEvent(p);
    await killedWhile(event, moment);
    if (kept) expect(await effectsOf(p)).toEqual(PAID_ONCE);
    else await untouched(p);
    const again = await sent(event);
    expect(again.status).toBe(200);
    expect(again.calls > 0).toBe(!kept);
    expect(await storedPayment(p)).toMatchObject({ state: 'paid' });
    expect(await effectsOf(p)).toEqual(PAID_ONCE);
    expect(await eventsOf(p)).toEqual({ [idOf(event)]: 'changed' });
    expect(await auditOf(p)).toHaveLength(1);
  });
});
