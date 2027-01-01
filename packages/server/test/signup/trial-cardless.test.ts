// The card-less trial at signup (step T06BS07b, docs/design/part-06.md 2.15, 4.3 and 5.3): with an
// offer that needs no card, `signup.start` mails a six-digit code instead of opening Checkout,
// `signup.verify` checks it and the proven signup becomes a `trial` tenant without any Stripe
// object; five wrong codes end the signup; a refused trial (the address had one) goes on as a paid
// signup through the Checkout `signup.status` gives. The plan and its offer are this file's own,
// so no signup of another file gets the card-less trial; every call carries its own client address
// so the 3-a-day rule per network address of `signup_mark_trial` never mixes test runs.
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { platformApi } from '@erp/db';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { findOrCreateUser, SIGNUP_CODE_ATTEMPTS, sendSignupCode } from '../../src/auth/index.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { fencingRelay } from '../request-path/fencing-relay.ts';
import { clientAddresses } from '../support/client-address.ts';
import {
  APP_HOST,
  DOMAIN,
  ensureCrmTemplate,
  ensureStandardPlan,
  funnelOf,
  payCheckout,
  type SignupRig,
  signupOf,
  signupRig,
  unique,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const RUN = Math.random().toString(36).slice(2, 8);
/** A plan whose plan offer is a card-less trial of 14 days. */
const PLAN = `trial_c_${RUN}`;
const DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

let rig: SignupRig;
let offerId: string;
const savedInbox = process.env.FAKE_INBOX_DIR;

beforeAll(async () => {
  // A private inbox: another run's pruning of the shared `.tmp/inbox` must not remove a code
  // between its write and its read.
  process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'erp-inbox-trial-'));
  await ensureStandardPlan();
  await ensureCrmTemplate();
  rig = await signupRig();
  // The shared Stripe client of the process (used by `signup.start` and `status`) talks to it.
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.plans (key, name, public) values ($1, 'Card-less trial test', true)`,
      [PLAN],
    );
    await c.query(
      `insert into platform.plan_features (plan_key, feature_key)
       select $1, f.feature_key from platform.plan_features f where f.plan_key = 'standard'`,
      [PLAN],
    );
    const [row] = await c.query(
      `insert into platform.trial_offers (id, scope, plan_key, days, card_required, created_by)
       values (gen_random_uuid(), 'plan', $1, $2, false, gen_random_uuid()) returning id::text`,
      [PLAN, DAYS],
    );
    offerId = row?.id as string;
  });
  const price = await fetch(`${rig.mock.url}/mock/prices`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ lookup_key: PLAN, unit_amount: 1500 }),
  });
  expect(price.status).toBe(200);
});
afterAll(async () => {
  if (savedInbox === undefined) delete process.env.FAKE_INBOX_DIR;
  else process.env.FAKE_INBOX_DIR = savedInbox;
  vi.unstubAllEnvs();
  await rig?.close();
});

const freshAddress = clientAddresses('others');

interface Visitor {
  email: string;
  userId: string;
  session: TestSession;
  /** The client address the host forwards for this visitor. */
  ip: string;
}

/** A user who has not signed in before, signed in on the app host by code, at its own address. */
async function visitor(): Promise<Visitor> {
  const email = `${unique('cardless')}@example.test`;
  const userId = await findOrCreateUser(email);
  const ip = freshAddress();
  return { email, userId, session: await signInAs(email, APP_HOST), ip };
}

/** A procedure on the app host as the visitor, through the host (`x-forwarded-for` set). */
async function call(who: Visitor, procedure: string, input: unknown) {
  const res = await testApp().fetch(
    new Request(`https://${APP_HOST}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${APP_HOST}`,
        cookie: who.session.cookie,
        'content-type': 'application/json',
        'x-forwarded-for': who.ip,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  return { status: res.status, data: (text ? JSON.parse(text).json : undefined) as unknown };
}

interface Started {
  signupId: string;
  checkoutUrl?: string;
  trial?: { days: number; cardRequired: boolean };
  verify?: boolean;
}

/** `signup.start` on this file's plan; the answer and the code it mailed. */
async function start(who: Visitor): Promise<{ out: Started; code: string; subdomain: string }> {
  const subdomain = unique('c');
  const since = Date.now();
  const res = await call(who, 'signup.start', {
    workspaceName: 'Cardless Ltd',
    subdomain,
    seats: 2,
    planKey: PLAN,
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  const mail = (await readFakeInboxSince(who.email, since)).at(-1);
  const code = mail?.subject.match(/\b(\d{6})\b/)?.[1];
  expect(code, 'the code mail').toBeDefined();
  return { out: res.data as Started, code: code as string, subdomain };
}

const verify = (who: Visitor, signupId: string, code: string) =>
  call(who, 'signup.verify', { signupId, code });
/** A six-digit code that is not `code`. */
const wrongOf = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');
const usesOf = async () => {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query('select uses from platform.trial_offers where id = $1::uuid', [offerId]),
  );
  return Number(row?.uses);
};

describe('a card-less trial', () => {
  it('a database connection lost after the code was used up is a 500, never "try again" (TS7A)', async () => {
    const who = await visitor();
    const { out, code } = await start(who);
    // The code's row is deleted, then the trial cannot be marked: the connection ends there.
    const relay = await fencingRelay('client', (text) => text.includes('signup_mark_trial'));
    const [[name, url]] = Object.entries(relay.env) as [[string, string]];
    const before = process.env[name];
    process.env[name] = url;
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = await testApp().fetch(
        new Request(`https://${APP_HOST}/api/rpc/signup/verify`, {
          method: 'POST',
          headers: {
            origin: `https://${APP_HOST}`,
            cookie: who.session.cookie,
            'content-type': 'application/json',
            'x-forwarded-for': who.ip,
          },
          body: JSON.stringify({ json: { signupId: out.signupId, code } }),
        }),
      );
      expect(relay.ended()).toBe(1);
      const text = await res.text();
      expect([res.status, res.headers.get('retry-after')], text).toEqual([500, null]);
      expect(text).not.toContain('SERVICE_UNAVAILABLE');
      expect(text).not.toMatch(/postgres|57P01|fenced/);
    } finally {
      quiet.mockRestore();
      if (before === undefined) delete process.env[name];
      else process.env[name] = before;
      await relay.stop();
    }
    // The same code is not accepted again: the call could not have succeeded a minute later.
    expect((await verify(who, out.signupId, code)).data).toEqual({ ok: false });
    expect((await signupOf(out.signupId))?.status).toBe('started');
  });

  it('start mails a code, verify provisions a trialing tenant, status hands off; no Stripe call', async () => {
    const who = await visitor();
    const events = rig.mock.state.events.length;
    const sessions = rig.mock.state.sessions.size;
    const customers = rig.mock.state.customers.size;
    const { out, code, subdomain } = await start(who);
    expect(out).toEqual({
      signupId: out.signupId,
      trial: { days: DAYS, cardRequired: false },
      verify: true,
    });

    expect((await verify(who, out.signupId, wrongOf(code))).data).toEqual({ ok: false });
    expect((await signupOf(out.signupId))?.status).toBe('started');
    const before = await usesOf();
    const verified = await verify(who, out.signupId, code);
    expect(verified.status, JSON.stringify(verified.data)).toBe(200);
    expect(verified.data).toEqual({ ok: true });
    expect(await usesOf()).toBe(before + 1);

    const signup = await signupOf(out.signupId);
    expect(signup?.status).toBe('provisioned');
    const tenantId = signup?.tenantId as string;
    const state = await platformApi().billing_state(tenantId);
    expect(state.state).toBe('trialing');
    const ends = state.trialEndsAt?.getTime() ?? 0;
    expect(Math.abs(ends - (Date.now() + DAYS * DAY_MS))).toBeLessThan(5 * 60_000);
    // The code is used once: the same code again is refused.
    expect((await verify(who, out.signupId, code)).data).toEqual({ ok: false });

    const status = await call(who, 'signup.status', { signupId: out.signupId });
    const host = `${subdomain}.${DOMAIN}`;
    expect(status.data).toMatchObject({ status: 'provisioned', host });
    const handoffUrl = (status.data as { handoffUrl: string }).handoffUrl;
    expect(handoffUrl).toContain('/api/handoff/redeem?token=');
    // The hand-off is main's `signin_handoff_create` with the founder's proof, as for a paid
    // signup: it carries the email code the founder signed in with, and redeeming it opens a
    // session on the workspace.
    const url = new URL(handoffUrl);
    const token = url.searchParams.get('token') ?? '';
    // It names the founder's sign-in, so a sign-out of the new workspace ends the one they signed up in.
    const [origin] = (await withConn('migrator', 'platform', (c) =>
      c.query('select browser_id from platform.handoffs where token_hash = $1', [
        createHash('sha256').update(token).digest('hex'),
      ]),
    )) as { browser_id: string | null }[];
    expect(origin?.browser_id).toEqual(expect.any(String));
    const [ticket] = (await withConn('migrator', 'platform', (c) =>
      c.query('select methods from platform.handoffs where token_hash = $1', [
        createHash('sha256').update(token).digest('hex'),
      ]),
    )) as { methods: string[] | null }[];
    expect(ticket?.methods).toEqual(['email-code']);
    const redeemed = await testApp().as(null, host).get(`${url.pathname}${url.search}`);
    expect(redeemed.status).toBe(302);
    const cookie = redeemed.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
    const handedOff = await testApp().as({ cookie, userId: who.userId, host }, host).call('me.get');
    expect(handedOff.status).toBe(200);
    const me = await testApp()
      .as(await signInAs(who.email, host), host)
      .call('me.get');
    expect(me.status).toBe(200);
    expect(me.data).toMatchObject({ state: 'trialing', trialEndsAt: new Date(ends).toISOString() });

    // No payment: the trial's funnel, and the first `me.get` on the workspace.
    expect(await funnelOf(out.signupId)).toEqual({
      signup_started: tenantId,
      trial_started: tenantId,
      workspace_first_opened: tenantId,
    });
    // No Stripe object: no Checkout session, no customer, no event.
    expect(rig.mock.state.events.length).toBe(events);
    expect(rig.mock.state.sessions.size).toBe(sessions);
    expect(rig.mock.state.customers.size).toBe(customers);
  });

  it('the fifth wrong code ends the signup: the right one is refused and no code is sent again', async () => {
    const who = await visitor();
    const { out, code } = await start(who);
    for (let i = 0; i < SIGNUP_CODE_ATTEMPTS; i++) {
      expect((await verify(who, out.signupId, wrongOf(code))).data).toEqual({ ok: false });
    }
    expect((await verify(who, out.signupId, code)).data).toEqual({ ok: false });
    expect(await signupOf(out.signupId)).toMatchObject({ status: 'started', tenantId: null });
    const sent: string[] = [];
    const again = await sendSignupCode(out.signupId, who.email, {
      sendCode: async (_email, c) => {
        sent.push(c);
      },
    });
    expect(again).toBe('ended');
    expect(sent).toEqual([]);
    expect(Object.keys(await funnelOf(out.signupId))).toEqual(['signup_started']);
  });

  it("another user's signup is not found, even with its right code", async () => {
    const owner = await visitor();
    const other = await visitor();
    const { out, code } = await start(owner);
    const res = await verify(other, out.signupId, code);
    expect(res.status).toBe(404);
    expect((res.data as { code: string }).code).toBe('NOT_FOUND');
    expect((await call(other, 'signup.status', { signupId: out.signupId })).status).toBe(404);
    expect((await signupOf(out.signupId))?.status).toBe('started');
  });

  it('the sixth code to one address within the hour is refused', async () => {
    const who = await visitor();
    for (let i = 0; i < 5; i++) await start(who);
    const res = await call(who, 'signup.start', {
      workspaceName: 'Cardless Ltd',
      subdomain: unique('c'),
      planKey: PLAN,
    });
    expect(res.status).toBe(422);
    expect(res.data).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: 'email', code: 'too_many_codes' }] },
    });
  });
});

describe('a refused card-less trial', () => {
  it('the address had one: verify answers ok, status gives a Checkout without trial, paying it provisions', async () => {
    const who = await visitor();
    // The address had a card-less trial before (as `signup_mark_trial` records one).
    const emailHash = createHash('sha256').update(who.email.toLowerCase()).digest('hex');
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.trial_uses (id, offer_id, email_hash, ip_hash, card_required, tenant_id)
         values (gen_random_uuid(), $1::uuid, $2, 'earlier', false, null)`,
        [offerId, emailHash],
      ),
    );
    const { out, code } = await start(who);
    const uses = await usesOf();
    expect((await verify(who, out.signupId, code)).data).toEqual({ ok: true });
    expect(await signupOf(out.signupId)).toMatchObject({ status: 'started', tenantId: null });
    expect(await funnelOf(out.signupId)).toEqual({ signup_started: null, trial_refused: null });

    const status = await call(who, 'signup.status', { signupId: out.signupId });
    expect(status.status, JSON.stringify(status.data)).toBe(200);
    const { checkoutUrl } = status.data as { checkoutUrl: string };
    expect(status.data).toEqual({ status: 'started', host: null, handoffUrl: null, checkoutUrl });
    const id = checkoutUrl.split('/').at(-1) as string;
    const session = rig.mock.state.sessions.get(id);
    expect(session?.client_reference_id).toBe(out.signupId);
    expect(session?._trial_days).toBeUndefined();

    await payCheckout(rig.mock, checkoutUrl);
    const signup = await signupOf(out.signupId);
    expect(signup?.status).toBe('provisioned');
    const state = await platformApi().billing_state(signup?.tenantId as string);
    expect(state).toMatchObject({ trialEndsAt: null, closeAt: null });
    expect(await usesOf()).toBe(uses);
    expect(Object.keys(await funnelOf(out.signupId)).sort()).toEqual([
      'payment_completed',
      'signup_started',
      'trial_refused',
    ]);
  });
});
