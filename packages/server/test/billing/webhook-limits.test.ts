// The Stripe webhook has no limit per client address (finding TADY-F8): Stripe sends every tenant's
// events from few addresses, so a busy minute got 429 from the 101st event on. A signed event is
// never refused for its number; an unsigned one is refused by its signature, before any statement,
// and not counted either: anybody can make Stripe send us theirs from the addresses ours come from.
// The limits of every other sign-in route are as they were.
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAuth } from '../../src/auth/index.ts';
import { testApp } from '../../src/testing.ts';
import { countStatements } from '../support/statements.ts';
import {
  type BillingRig,
  billingRig,
  fixture,
  recorded,
  signature,
  WEBHOOK_URL,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** More than the default limit of 100 requests a minute, by half. */
const BURST = 150;

let rig: BillingRig;
beforeAll(async () => {
  rig = await billingRig();
});
afterAll(async () => {
  await rig?.close();
});

/** An address of the documentation range 2001:db8::/32 no other run has counted. */
const freshAddress = (): string => {
  // No leading zero: the library shortens the groups.
  const group = () => (0x1000 + Math.floor(Math.random() * 0xefff)).toString(16);
  return `2001:db8:${group()}:${group()}::1`;
};

/** An event the server handles, of an invoice without a subscription of ours: done, nothing changed. */
function paidEvent() {
  const event = fixture('invoice.paid');
  event.id = `evt_${crypto.randomUUID()}`;
  event.data.object.id = `in_${newId().replaceAll('-', '')}`;
  // Stripe is asked for both as they are now. The subscription names no workspace.
  const subscription = {
    ...structuredClone(fixture('customer.subscription.updated').data.object),
    id: `sub_${newId().replaceAll('-', '')}`,
    metadata: {},
  };
  rig.mock.state.subscriptions.set(subscription.id, subscription);
  event.data.object.parent.subscription_details.subscription = subscription.id;
  rig.mock.state.invoices.set(event.data.object.id, structuredClone(event.data.object));
  return event;
}

const send = (address: string, payload: string, sign: string | null) =>
  rig.deliver(payload, {
    'content-type': 'application/json',
    'x-forwarded-for': address,
    ...(sign === null ? {} : { 'stripe-signature': sign }),
  });

/** Runs `count` requests, ten at a time, and says how often each status was answered. */
async function statuses(
  count: number,
  request: (index: number) => Promise<Response>,
): Promise<Record<number, number>> {
  const seen: Record<number, number> = {};
  for (let from = 0; from < count; from += 10) {
    const size = Math.min(10, count - from);
    const answers = await Promise.all(Array.from({ length: size }, (_, i) => request(from + i)));
    for (const { status } of answers) seen[status] = (seen[status] ?? 0) + 1;
  }
  return seen;
}

/** The counters kept for an address: the path, the count and the seconds left of the window. */
async function counterRowsOf(address: string) {
  // The library keys an IPv6 address by its /64, so it is found by the two groups of its own.
  const own = address.split(':').slice(2, 4).join(':');
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query(
      `select split_part(identifier, '|', 2) as path, value::int as count,
              extract(epoch from expires_at - now())::float8 as left
         from auth.verification where identifier like 'rate-limit:%' || $1 || '%' order by 1`,
      [own],
    ),
  );
  return rows as { path: string; count: number; left: number }[];
}

describe('the Stripe webhook in a busy minute', () => {
  it('takes every signed event of one address', async () => {
    const address = freshAddress();
    const events = Array.from({ length: BURST }, paidEvent);
    const started = Date.now();
    const seen = await statuses(BURST, (i) => {
      const payload = JSON.stringify(events[i]);
      return send(address, payload, signature(payload, rig.mock.secret));
    });
    expect(seen).toEqual({ 200: BURST });
    expect(Date.now() - started).toBeLessThan(60_000);
    expect(await recorded(events.at(-1)?.id as string)).toBe(true);
  }, 90_000);

  it('refuses an unsigned flood, without a statement, a counter or a log line each', async () => {
    const address = freshAddress();
    const event = paidEvent();
    const payload = JSON.stringify(event);
    // The address of the platform is known from here on, and the library is ready.
    await send(address, payload, null);
    const forged = [
      null,
      signature(payload, 'whsec_another'),
      signature(payload, rig.mock.secret, Math.floor(Date.now() / 1000) - 3_600),
      't=1,v1=00',
      'nonsense',
    ];
    let seen: Record<number, number> = {};
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const statements = await countStatements(async () => {
      seen = await statuses(BURST, (i) => send(address, payload, forged[i % 5] as string | null));
    });
    // The first refusal of this process was the one above: a line a minute, not one a request.
    const lines = said.mock.calls.length;
    said.mockRestore();
    expect(lines).toBe(0);
    expect(seen).toEqual({ 400: BURST });
    expect(statements).toBe(0);
    expect(await recorded(event.id)).toBe(false);
    expect(await counterRowsOf(address)).toEqual([]);
    // The flood does not stand in the way of a signed event from the same address.
    const signed = await send(address, payload, signature(payload, rig.mock.secret));
    expect(signed.status).toBe(200);
  }, 90_000);

  it('without a secret answers 500 and says so once a minute, not once a request', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_without_a_webhook_secret');
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', '');
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    // The line of the minute before is over.
    const later = performance.now() + 61_000;
    const clock = vi.spyOn(performance, 'now').mockReturnValue(later);
    try {
      const app = testApp({ auth: createAuth() });
      const answers = [];
      for (let i = 0; i < 5; i += 1) {
        const res = await app.fetch(
          new Request(WEBHOOK_URL, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'stripe-signature': 't=1,v1=00' },
            body: '{}',
          }),
        );
        answers.push([res.status, await res.json()]);
      }
      expect(answers).toEqual(Array(5).fill([500, { message: 'no webhook secret is set' }]));
      expect(said.mock.calls).toEqual([
        [expect.stringContaining('webhook_refused: no webhook secret is set')],
      ]);
    } finally {
      clock.mockRestore();
      said.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it('answers a refused signature as before and reads no body over 2 MB', async () => {
    const address = freshAddress();
    const missing = await send(address, '{}', null);
    expect(missing.status).toBe(400);
    expect(missing.headers.get('content-type')).toBe('application/json');
    expect(await missing.json()).toEqual({ message: 'missing signature' });
    const wrong = await send(address, '{}', signature('{}', 'whsec_another'));
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toEqual({ message: 'invalid signature' });
    // Signed all the same: the size is judged first.
    const large = `"${'x'.repeat(2 * 1024 * 1024)}"`;
    expect((await send(address, large, signature(large, rig.mock.secret))).status).toBe(413);
  });
});

describe('the other sign-in routes', () => {
  // Every rule there is: the path asked, the requests a window allows and its seconds.
  it.each([
    ['/email-otp/send-verification-otp', 5, 600],
    ['/sign-in/email-otp', 10, 600],
    ['/sign-in/email', 10, 60],
    ['/email-otp/request-password-reset', 5, 600],
    ['/email-otp/reset-password', 10, 60],
    ['/two-factor/enable', 10, 60],
    ['/two-factor/verify-totp', 10, 60],
    ['/passkey/verify-authentication', 20, 60],
    ['/sign-in/social', 20, 60],
    // Beside the webhook: the exemption is its exact path, not `/stripe/*`.
    ['/stripe/other', 100, 60],
  ])('%s takes %i requests of one address in %i s', async (path, max, window) => {
    const address = freshAddress();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // Past the router, which answers 404 for the route of a method that is switched off.
    const seen = await statuses(max + 3, () =>
      rig.auth.handler(
        new Request(WEBHOOK_URL.replace('/stripe/webhook', path), {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': address },
          body: '{}',
        }),
      ),
    );
    vi.restoreAllMocks();
    expect(seen[429]).toBe(3);
    const [counter, ...more] = await counterRowsOf(address);
    expect(more).toEqual([]);
    expect(counter).toMatchObject({ path, count: max + 3 });
    expect(counter?.left).toBeGreaterThan(window - 50);
    expect(counter?.left).toBeLessThanOrEqual(window);
  });

  it('/sign-out has no limit and no count: nobody at an address can stop the others signing out', async () => {
    const address = freshAddress();
    const seen = await statuses(103, () =>
      rig.auth.handler(
        new Request(WEBHOOK_URL.replace('/stripe/webhook', '/sign-out'), {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': address },
          body: '{}',
        }),
      ),
    );
    expect(seen).toEqual({ 200: 103 });
    expect(await counterRowsOf(address)).toEqual([]);
  });

  it('refuse at their limit, whatever the webhook got from the same address', async () => {
    const address = freshAddress();
    const other = freshAddress();
    const ask = (from: string, method: 'GET' | 'POST', path: string) =>
      rig.app.fetch(
        new Request(WEBHOOK_URL.replace('/stripe/webhook', path), {
          method,
          headers: { 'content-type': 'application/json', 'x-forwarded-for': from },
          ...(method === 'POST' ? { body: '{}' } : {}),
        }),
      );
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const busy = JSON.stringify(paidEvent());
    await statuses(BURST, () => send(address, busy, signature(busy, rig.mock.secret)));
    // A route with a rule of its own, and one under the default.
    const signIn = await statuses(11, () => ask(address, 'POST', '/sign-in/email-otp'));
    expect(signIn[429]).toBe(1);
    expect(await statuses(101, () => ask(address, 'GET', '/get-session'))).toEqual({
      200: 100,
      429: 1,
    });
    // Refused there, taken here; and another address is counted apart.
    const payload = JSON.stringify(paidEvent());
    expect((await send(address, payload, signature(payload, rig.mock.secret))).status).toBe(200);
    expect((await ask(other, 'GET', '/get-session')).status).toBe(200);
    expect(await counterRowsOf(address)).toMatchObject([
      { path: '/get-session', count: 101 },
      { path: '/sign-in/email-otp', count: 11 },
    ]);
    vi.restoreAllMocks();
  }, 60_000);
});
