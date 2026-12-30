// The trial with card at signup (step T06BS06, docs/design/part-06.md 2.15 and 4.3): `signup.start`
// resolves the offer (a campaign code, else the prospect offer of the user's address, else the
// plan's offer), the Checkout session then carries `trial_period_days`, and after the stand-in's
// webhooks the tenant is `trialing` until Stripe's `trial_end` without the offer's features. The
// trial's end paid makes it `active`, failed `past_due`. The plans and offers are this file's own,
// so no signup of another file gets a trial; provisioning is the billing rig's short one.
import { platformApi } from '@erp/db';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { type BillingRig, billingRig, DOMAIN, ensureStandardPlan } from '../billing/support.ts';
import { APP_HOST, unique } from '../request-path/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const RUN = Math.random().toString(36).slice(2, 8);
/** A plan with a plan offer (30 days), a campaign (14 days) and prospect offers. */
const PLAN_A = `trial_a_${RUN}`;
/** A plan with only a campaign (7 days) and a card-less prospect offer. */
const PLAN_B = `trial_b_${RUN}`;
const CODE_A = `t6-${RUN}-a`;
const CODE_B = `t6-${RUN}-b`;

let rig: BillingRig;
const app = () => testApp();

/** Plan `key` with the features of the helper plan `standard` and `domains.custom`, and its price. */
async function plan(key: string): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.plans (key, name, public) values ($1, 'Trial test', true)`,
      [key],
    );
    await c.query(
      `insert into platform.features (key) values ('domains.custom') on conflict do nothing`,
    );
    await c.query(
      `insert into platform.plan_features (plan_key, feature_key)
       select $1, f.feature_key from platform.plan_features f where f.plan_key = 'standard'
       union select $1, 'domains.custom'`,
      [key],
    );
  });
  const res = await fetch(`${rig.mock.url}/mock/prices`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ lookup_key: key, unit_amount: 1500 }),
  });
  expect(res.status).toBe(200);
}

/** One trial offer of this file's plans, made as staff would. */
async function offer(o: {
  scope: 'campaign' | 'plan' | 'prospect';
  plan: string;
  days: number;
  code?: string;
  email?: string;
  card?: boolean;
}): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.trial_offers (id, scope, code, plan_key, email, days, card_required, created_by)
       values (gen_random_uuid(), $1, $2, $3, $4, $5, $6, gen_random_uuid())`,
      [o.scope, o.code ?? null, o.plan, o.email ?? null, o.days, o.card ?? true],
    ),
  );
}

beforeAll(async () => {
  rig = await billingRig();
  // The shared Stripe client of the process (used by `signup.start`) talks to this stand-in.
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
  await plan(PLAN_A);
  await plan(PLAN_B);
  await offer({ scope: 'plan', plan: PLAN_A, days: 30 });
  await offer({ scope: 'campaign', plan: PLAN_A, days: 14, code: CODE_A });
  await offer({ scope: 'campaign', plan: PLAN_B, days: 7, code: CODE_B });
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await rig?.close();
});

interface Visitor {
  email: string;
  session: TestSession;
}

/** A user who has not signed in before, signed in on the app host by code. */
async function visitor(): Promise<Visitor> {
  const email = `${unique('trial')}@example.test`;
  await findOrCreateUser(email);
  return { email, session: await signInAs(email, APP_HOST) };
}

interface Started {
  signupId: string;
  checkoutUrl: string;
  trial?: { days: number; cardRequired: boolean };
  verify?: boolean;
}

/** `signup.start` for the plan; answers the output and the Checkout session it made. */
async function start(who: Visitor, planKey: string, offerCode?: string) {
  const subdomain = unique('t');
  const res = await app()
    .as(who.session, APP_HOST)
    .call('signup.start', {
      workspaceName: 'Trial Ltd',
      subdomain,
      seats: 2,
      planKey,
      ...(offerCode === undefined ? {} : { offer: offerCode }),
    });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  const out = res.data as Started;
  const session = [...rig.mock.state.sessions.values()].find(
    (s) => s.client_reference_id === out.signupId,
  );
  expect(session).toBeDefined();
  return { out, subdomain, trialDays: (session?._trial_days as number | undefined) ?? null };
}

/** The offer stored on a signup, by its days; null for none. */
async function storedOfferDays(signupId: string): Promise<number | null> {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query(
      `select o.days from platform.signups s
         left join platform.trial_offers o on o.id = s.trial_offer_id where s.id = $1::uuid`,
      [signupId],
    ),
  );
  return (row?.days as number | null | undefined) ?? null;
}

describe('signup.start with a trial offer', () => {
  it('a campaign code gives a Checkout session with trial_period_days and the trial in the answer', async () => {
    const who = await visitor();
    const { out, trialDays } = await start(who, PLAN_B, ` ${CODE_B.toUpperCase()} `);
    expect(trialDays).toBe(7);
    expect(out).toEqual({
      signupId: out.signupId,
      checkoutUrl: expect.stringContaining('/checkout/'),
      trial: { days: 7, cardRequired: true },
      verify: false,
    });
    expect(await storedOfferDays(out.signupId)).toBe(7);
  });

  it('a plan offer applies without offer', async () => {
    const { out, trialDays } = await start(await visitor(), PLAN_A);
    expect(trialDays).toBe(30);
    expect(out.trial).toEqual({ days: 30, cardRequired: true });
  });

  it('a prospect offer for the user’s address applies without offer', async () => {
    const who = await visitor();
    await offer({ scope: 'prospect', plan: PLAN_A, days: 21, email: who.email });
    const { out, trialDays } = await start(who, PLAN_A);
    expect(trialDays).toBe(21);
    expect(out.trial).toEqual({ days: 21, cardRequired: true });
    // Another address does not get it: the plan offer.
    expect((await start(await visitor(), PLAN_A)).trialDays).toBe(30);
  });

  it('a campaign code wins over the plan offer', async () => {
    const { out, trialDays } = await start(await visitor(), PLAN_A, CODE_A);
    expect(trialDays).toBe(14);
    expect(out.trial).toEqual({ days: 14, cardRequired: true });
  });

  it('no offer at all: the session has no trial and the answer is the one of before', async () => {
    const { out, trialDays } = await start(await visitor(), PLAN_B);
    expect(trialDays).toBeNull();
    expect(Object.keys(out).sort()).toEqual(['checkoutUrl', 'signupId']);
    expect(await storedOfferDays(out.signupId)).toBeNull();
  });

  it('a code of another plan gives no campaign trial', async () => {
    const onB = await start(await visitor(), PLAN_B, CODE_A);
    expect(onB.trialDays).toBeNull();
    expect(onB.out.trial).toBeUndefined();
    // On plan A the code of plan B is no code: the plan offer applies.
    expect((await start(await visitor(), PLAN_A, CODE_B)).trialDays).toBe(30);
  });

  it('an offer without card is the card-less trial: a code step and no Checkout (T06BS07b)', async () => {
    const who = await visitor();
    await offer({ scope: 'prospect', plan: PLAN_B, days: 10, email: who.email, card: false });
    const sessions = rig.mock.state.sessions.size;
    const res = await app()
      .as(who.session, APP_HOST)
      .call('signup.start', {
        workspaceName: 'Trial Ltd',
        subdomain: unique('t'),
        planKey: PLAN_B,
      });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const out = res.data as Started;
    expect(out).toEqual({
      signupId: out.signupId,
      trial: { days: 10, cardRequired: false },
      verify: true,
    });
    expect(rig.mock.state.sessions.size).toBe(sessions);
    expect(await storedOfferDays(out.signupId)).toBe(10);
  });
});

describe('a trial with card after the stand-in’s webhooks', () => {
  /** A signup with the campaign of plan A, paid on the stand-in: its tenant, host and subscription. */
  async function trialTenant() {
    const who = await visitor();
    const { out, subdomain } = await start(who, PLAN_A, CODE_A);
    const id = out.checkoutUrl.split('/').at(-1) as string;
    await fetch(`${rig.mock.url}/checkout/${id}/pay`, { method: 'POST', redirect: 'manual' });
    const tenantId = (await platformApi().signup_get(out.signupId))?.tenantId as string;
    expect(tenantId).toBeTruthy();
    const subId = rig.mock.state.sessions.get(id)?.subscription as string;
    const sub = rig.mock.state.subscriptions.get(subId) as { trial_end: number; status: string };
    const host = `${subdomain}.${DOMAIN}`;
    return { tenantId, subId, sub, host, owner: await signInAs(who.email, host) };
  }
  const meOf = async (owner: TestSession, host: string) => {
    const res = await app().as(owner, host).call('me.get');
    expect(res.status).toBe(200);
    return res.data as { state: string; trialEndsAt: string | null; features: string[] };
  };
  const endTrial = async (subId: string, outcome: 'paid' | 'failed') => {
    const res = await fetch(`${rig.mock.url}/mock/subscriptions/${subId}/trial-end`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outcome }),
    });
    expect(res.status).toBe(200);
  };

  it('is trialing until Stripe’s trial_end without domains.custom; a failed end is past_due', async () => {
    const t = await trialTenant();
    expect(t.sub.status).toBe('trialing');
    const end = new Date(t.sub.trial_end * 1000);
    const state = await platformApi().billing_state(t.tenantId);
    expect(state).toMatchObject({ state: 'trialing', stage: 'ok', trialEndsAt: end });
    expect(state.trialFeaturesOff).toEqual(['domains.custom']);
    const me = await meOf(t.owner, t.host);
    expect(me).toMatchObject({ state: 'trialing', trialEndsAt: end.toISOString() });
    expect(me.features).not.toContain('domains.custom');
    // The plan has the feature: only the trial takes it away.
    expect(me.features).toContain('core');

    await endTrial(t.subId, 'failed');
    expect(await platformApi().billing_state(t.tenantId)).toMatchObject({
      state: 'past_due',
      stage: 'past_due',
      trialEndsAt: null,
    });
    const after = await meOf(t.owner, t.host);
    expect(after).toMatchObject({ state: 'past_due', trialEndsAt: null });
    expect(after.features).toContain('domains.custom');
  });

  it('a trial whose end is paid is active', async () => {
    const t = await trialTenant();
    expect((await meOf(t.owner, t.host)).state).toBe('trialing');
    await endTrial(t.subId, 'paid');
    expect(await platformApi().billing_state(t.tenantId)).toMatchObject({
      state: 'active',
      stage: 'ok',
    });
    const me = await meOf(t.owner, t.host);
    expect(me).toMatchObject({ state: 'active', trialEndsAt: null });
    expect(me.features).toContain('domains.custom');
  });
});
