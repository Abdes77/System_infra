// The webhooks one sender posts to for every tenant (finding TADY-F8): a signed event is never
// refused for the number of signed ones. At Stripe's two nothing is counted: a stranger can enter our
// address in a Stripe account of their own, and Stripe then sends their events, signed with their
// secret, from the addresses ours come from. At Meta's, which proves an address first, refused
// signatures are counted (`SIGNED_ROUTE_LIMITS`), and past their limit an address gets 429 before
// anything of its body is read. The rest of the prefixes, and Meta's handshake, keep the count of
// all calls.
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signature } from '../../../../tools/stripe-mock/server.mjs';
import { createAuth } from '../../src/auth/index.ts';
import { metaSignature } from '../../src/inbox/meta/signature.ts';
import { refusalHooks } from '../../src/inbox/refusal.ts';
import {
  SIGNATURE_FAILURES_PER_MINUTE,
  SIGNED_ROUTE_LIMITS,
} from '../../src/middleware/route-limiter.ts';
import { testApp } from '../../src/testing.ts';
import { countStatements } from '../support/statements.ts';
import { APP_HOST } from './support.ts';

const SECRET = 'whsec_signed_route_limits';
const ADDRESS = '198.51.100.10';
const OTHER = '198.51.100.11';

const stripeEvent = () =>
  JSON.stringify({
    id: `evt_${crypto.randomUUID()}`,
    object: 'event',
    type: 'customer.created',
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    // No workspace has it.
    account: `acct_${crypto.randomUUID()}`,
    data: { object: { id: 'cus_nobody', object: 'customer' } },
  });
const stripeHeaders = (body: string) => ({ 'stripe-signature': signature(body, SECRET) });

const STRIPE = [
  {
    path: '/api/auth/stripe/webhook',
    refused: 400,
    body: stripeEvent,
    sign: stripeHeaders,
    forged: { 'stripe-signature': 't=1,v1=00' },
  },
  {
    path: '/api/hooks/payments',
    refused: 400,
    body: stripeEvent,
    sign: stripeHeaders,
    forged: { 'stripe-signature': 't=1,v1=00' },
  },
] as const;
const META = {
  path: '/api/inbox/hooks/meta',
  refused: 401,
  body: () => JSON.stringify({ object: 'whatsapp_business_account', entry: [] }),
  sign: (body: string) => ({ 'x-hub-signature-256': metaSignature(SECRET, body) }),
  forged: { 'x-hub-signature-256': 'sha256=00' },
} as const;
const ROUTES = [...STRIPE, META];

const newApp = () => testApp({ auth: createAuth({ billing: { webhookSecret: SECRET } }) });
type App = ReturnType<typeof newApp>;

const post = (
  app: App,
  path: string,
  body: BodyInit,
  headers: Record<string, string>,
  { address = ADDRESS, host = APP_HOST }: { address?: string; host?: string } = {},
) =>
  app.fetch(
    new Request(`https://${host}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': address, ...headers },
      body,
      ...(body instanceof ReadableStream ? { duplex: 'half' } : {}),
    } as RequestInit),
  );

/** Sends `count` requests one after another and says how often each status was answered. */
async function statuses(count: number, request: () => Promise<Response>) {
  const seen: Record<number, number> = {};
  for (let i = 0; i < count; i += 1) {
    const { status } = await request();
    seen[status] = (seen[status] ?? 0) + 1;
  }
  return seen;
}

const START = new Date('2026-12-19T12:00:00Z');
beforeEach(() => {
  // The limiters count in windows that start on the clock minute; only `Date` is faked.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
  vi.stubEnv('STRIPE_CONNECT_SECRET_KEY', 'sk_test_signed_route_limits');
  vi.stubEnv('STRIPE_CONNECT_WEBHOOK_SECRET', SECRET);
  vi.stubEnv('META_APP_SECRET', SECRET);
  // A refusal of the inbox waits for its floor, which says nothing about the limiter.
  refusalHooks.floorMs = 0;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  refusalHooks.floorMs = null;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});
afterAll(closeConnections);

describe('SIGNED_ROUTE_LIMITS', () => {
  it("names Meta's webhook alone, never one of Stripe's", () => {
    expect(SIGNED_ROUTE_LIMITS).toEqual([
      {
        call: 'POST /api/inbox/hooks/meta',
        refusedStatus: 401,
        max: 60,
        windowSeconds: 60,
        keyByHost: false,
      },
    ]);
  });
});

describe.each(ROUTES)('POST $path', ({ path, refused, body, sign, forged }) => {
  const signed = (app: App) => {
    const text = body();
    return post(app, path, text, sign(text));
  };

  it('takes 700 signed events of one address in a minute, forged ones between them', async () => {
    const app = newApp();
    // One less than the limit: signed events are not counted beside them.
    const bad = await statuses(SIGNATURE_FAILURES_PER_MINUTE - 1, () =>
      post(app, path, body(), forged),
    );
    expect(bad).toEqual({ [refused]: SIGNATURE_FAILURES_PER_MINUTE - 1 });
    expect(await statuses(700, () => signed(app))).toEqual({ 200: 700 });
  }, 60_000);
});

describe.each(STRIPE)('POST $path', ({ path, refused, body, sign }) => {
  it("a flood signed with a stranger's secret holds up no signed event of the same address", async () => {
    const app = newApp();
    const signed = () => {
      const text = body();
      return post(app, path, text, sign(text));
    };
    expect((await signed()).status).toBe(200);
    let seen = {};
    // As Stripe sends the events of a stranger's own account: whole, but for the secret.
    const statements = await countStatements(async () => {
      seen = await statuses(700, () => {
        const text = body();
        return post(app, path, text, { 'stripe-signature': signature(text, 'whsec_stranger') });
      });
    });
    expect(seen).toEqual({ [refused]: 700 });
    expect(statements).toBe(0);
    expect(await statuses(3, signed)).toEqual({ 200: 3 });
  }, 60_000);
});

describe("Meta's webhook", () => {
  const { path, refused, body, sign, forged } = META;
  const signed = (app: App, from: { address?: string; host?: string } = {}) => {
    const text = body();
    return post(app, path, text, sign(text), from);
  };

  it('refuses an unsigned flood with 429 past the limit, with no body read and no statement', async () => {
    const app = newApp();
    expect((await signed(app)).status).toBe(200);
    let seen = {};
    const statements = await countStatements(async () => {
      seen = await statuses(SIGNATURE_FAILURES_PER_MINUTE, () => post(app, path, body(), forged));
    });
    expect(seen).toEqual({ [refused]: SIGNATURE_FAILURES_PER_MINUTE });
    expect(statements).toBe(0);

    // A body without a length: the first stage that measures it would read it.
    let read = 0;
    const unread = () =>
      new ReadableStream(
        {
          pull(controller) {
            read += 1;
            controller.enqueue(new TextEncoder().encode('{}'));
            controller.close();
          },
        },
        { highWaterMark: 0 },
      );
    const over = await post(app, path, unread(), forged);
    expect(over.status).toBe(429);
    expect(Number(over.headers.get('retry-after'))).toBe(60);
    expect(over.headers.get('x-request-id')).toBeTruthy();
    expect(read).toBe(0);
    // The same body from another address is read, so the probe tells the two apart.
    expect((await post(app, path, unread(), forged, { address: OTHER })).status).toBe(refused);
    expect(read).toBe(1);
    expect((await signed(app, { address: OTHER })).status).toBe(200);

    // The address waits for the end of the window, a signed event of it too; then it passes.
    expect((await signed(app)).status).toBe(429);
    vi.setSystemTime(START.getTime() + 60_000);
    expect(await statuses(3, () => signed(app))).toEqual({ 200: 3 });
  });

  it('counts the same on every hostname', async () => {
    const app = newApp();
    await statuses(SIGNATURE_FAILURES_PER_MINUTE, () => post(app, path, body(), forged));
    const elsewhere = await post(app, path, body(), forged, { host: 'elsewhere.erp.test' });
    expect(elsewhere.status).toBe(429);
  });
});

describe('what keeps the count of all calls', () => {
  it.each([
    ['GET', '/api/inbox/hooks/meta'],
    ['POST', '/api/inbox/hooks/meta/'],
    ['POST', '/api/inbox/hooks/other'],
    ['GET', '/api/hooks/payments'],
    ['POST', '/api/hooks/payments/'],
    ['POST', '/api/schedule/hooks/other'],
  ])('%s %s: call 601 of a minute is 429', async (method, path) => {
    const app = newApp();
    const call = () =>
      app.fetch(
        new Request(`https://${APP_HOST}${path}`, {
          method,
          headers: { 'x-forwarded-for': ADDRESS },
        }),
      );
    const seen = await statuses(600, call);
    expect(seen[429]).toBeUndefined();
    expect((await call()).status).toBe(429);
    // The signed webhooks of the same address are not held up by it.
    for (const route of ROUTES) {
      const text = route.body();
      expect((await post(app, route.path, text, route.sign(text))).status).toBe(200);
    }
  });
});
