// A signup on an offer without an end (TOF1S09a; Q42.107, Q42.110 and the seats of an offer with a card):
// terms, start, code and workspace, without an end and without anything at the payment service; what is
// said to follow each offer; that a code was not applied, and never why; and an offer with a card that
// allows more users than the signup buys. Stripe is the stand-in. Plans and offers are this file's own.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { provision } from '../../src/provision.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { type TestPlanOptions, testPlan } from '../billing/support.ts';
import { clientAddresses } from '../support/client-address.ts';
import {
  APP_HOST,
  DOMAIN,
  ensureCrmTemplate,
  ensureStandardPlan,
  funnelOf,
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

let rig: SignupRig;
const savedInbox = process.env.FAKE_INBOX_DIR;
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

beforeAll(async () => {
  process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'erp-inbox-no-end-'));
  await ensureStandardPlan();
  await ensureCrmTemplate();
  rig = await signupRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
}, 60_000);
afterAll(async () => {
  if (savedInbox === undefined) delete process.env.FAKE_INBOX_DIR;
  else process.env.FAKE_INBOX_DIR = savedInbox;
  vi.unstubAllEnvs();
  await rig?.close();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const plan = (options: TestPlanOptions = {}) =>
  testPlan(rig, 'noend', { features: ['core', 'records.csv'], unitAmount: 1000, ...options });

interface OfferInput {
  plan: string;
  scope?: 'campaign' | 'plan';
  code?: string;
  /** Null (and absent): no end. */
  days?: number | null;
  card?: boolean;
  limits?: Record<string, number>;
  featuresOff?: string[];
  kinds?: string[];
  title?: Record<string, string>;
  description?: Record<string, string>;
  next?: string;
  family?: string;
  status?: 'draft' | 'active' | 'ended';
  maxUses?: number;
  uses?: number;
  validUntil?: string;
}
async function offer(o: OfferInput): Promise<{ id: string; code: string }> {
  const id = newId();
  const code = o.code ?? `noend-${id.slice(-12)}`;
  const scope = o.scope ?? 'campaign';
  const json = (value: unknown) => (value === undefined ? null : JSON.stringify(value));
  await sql(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, days, card_required, features_off, limits, record_types, title,
        description, next_family, family, status, max_uses, uses, valid_until, created_by)
     values ($1::uuid, $2, $3, $4, $5::int, $6, $7::text[], $8::text::jsonb, $9::text[], $10::text::jsonb,
             $11::text::jsonb, $12::uuid, coalesce($13::uuid, '00000000-0000-0000-0000-000000000000'),
             $14, $15::int, $16::int, $17::timestamptz, gen_random_uuid())`,
    [
      id,
      scope,
      scope === 'campaign' ? code : null,
      o.plan,
      o.days ?? null,
      o.card ?? false,
      o.featuresOff ?? [],
      JSON.stringify(o.limits ?? {}),
      o.kinds ?? null,
      json(o.title),
      json(o.description),
      o.next ?? null,
      o.family ?? null,
      o.status ?? 'active',
      o.maxUses ?? null,
      o.uses ?? 0,
      o.validUntil ?? null,
    ],
  );
  return { id, code };
}

const freshAddress = clientAddresses('others');
interface Visitor {
  email: string;
  session: TestSession;
  ip: string;
}
async function visitor(): Promise<Visitor> {
  const email = `${unique('noend')}@example.test`;
  await findOrCreateUser(email);
  return { email, session: await signInAs(email, APP_HOST), ip: freshAddress() };
}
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
type Answer = ReturnType<typeof call>;
async function ok<T>(answer: Answer): Promise<T> {
  const { status, data } = await answer;
  expect(status, JSON.stringify(data)).toBe(200);
  return data as T;
}
async function refused(answer: Answer): Promise<unknown> {
  const { status, data } = await answer;
  expect(status, JSON.stringify(data)).toBe(422);
  return (data as { data: { issues: unknown } }).data.issues;
}

interface Terms {
  offer: { id: string; days: number | null; cardRequired: boolean } | null;
  price: { amount: number; currency: string; interval: string; tax: string } | null;
  after: { kind: string; title?: unknown } | null;
  codeUnused?: true;
}
interface Started {
  signupId: string;
  checkoutUrl?: string;
  trial?: { days?: number; cardRequired: boolean };
  verify?: boolean;
}
const terms = (who: Visitor, input: object) => ok<Terms>(call(who, 'signup.terms', input));
const startInput = (input: object) => ({
  workspaceName: 'No End Ltd',
  subdomain: unique('n'),
  seats: 1,
  ...input,
});
const start = (who: Visitor, input: object) => call(who, 'signup.start', startInput(input));
const seenOf = (t: Terms) => ({
  offerId: t.offer?.id ?? null,
  days: t.offer?.days ?? null,
  amount: t.price?.amount ?? null,
  currency: t.price?.currency ?? null,
  interval: t.price?.interval ?? null,
  tax: t.price?.tax ?? null,
});
/** Starts and reads the code that was mailed. */
async function begun(who: Visitor, input: object): Promise<{ out: Started; code: string }> {
  const since = Date.now();
  const out = await ok<Started>(start(who, input));
  const mail = (await readFakeInboxSince(who.email, since)).at(-1);
  const code = mail?.subject.match(/\b(\d{6})\b/)?.[1];
  expect(code, 'the code mail').toBeDefined();
  return { out, code: code as string };
}
const verify = (who: Visitor, { out, code }: { out: Started; code: string }) =>
  ok<{ ok: boolean }>(call(who, 'signup.verify', { signupId: out.signupId, code }));
const atService = () => [
  rig.mock.state.events.length,
  rig.mock.state.sessions.size,
  rig.mock.state.customers.size,
  rig.mock.state.subscriptions.size,
];

describe('an offer without an end', () => {
  it('terms, start, code, workspace: no days, no end, nothing at the payment service', async () => {
    const planKey = await plan();
    const { id, code } = await offer({
      plan: planKey,
      featuresOff: ['records.csv'],
      limits: { seats: 3, 'records.count': 40 },
      kinds: ['contact'],
      title: { en: 'Small' },
      description: { en: 'For a start.' },
    });
    const who = await visitor();
    const before = atService();
    const said = await terms(who, { planKey, offer: code });
    expect(said.offer).toEqual({
      id,
      days: null,
      cardRequired: false,
      featuresOff: ['records.csv'],
      limits: { seats: 3, records: 40 },
      title: { en: 'Small' },
      description: { en: 'For a start.' },
      kinds: ['contact'],
    });
    expect(said.after).toBeNull();
    expect(said).not.toHaveProperty('codeUnused');

    const made = await begun(who, { planKey, offer: code, seen: seenOf(said) });
    expect(made.out).toEqual({
      signupId: made.out.signupId,
      trial: { cardRequired: false },
      verify: true,
    });
    expect(await verify(who, made)).toEqual({ ok: true });
    const signup = await signupOf(made.out.signupId);
    expect(signup?.status).toBe('provisioned');
    const tenantId = signup?.tenantId as string;
    const [row] = await sql(
      `select trial_offer_id::text as offer, trial_ends_at, past_due_since
         from platform.tenant_billing where tenant_id = $1::uuid`,
      [tenantId],
    );
    expect(row).toEqual({ offer: id, trial_ends_at: null, past_due_since: null });
    expect(await platformApi().billing_state(tenantId)).toMatchObject({
      state: 'active',
      stage: 'ok',
      trialEndsAt: null,
      restrictedAt: null,
      shutAt: null,
      closeAt: null,
      trialFeaturesOff: ['records.csv'],
      trialLimits: { seats: 3, 'records.count': 40 },
    });
    expect(Object.keys(await funnelOf(made.out.signupId)).sort()).toEqual([
      'signup_started',
      'trial_started',
    ]);
    // A run again, as after an interrupted one, makes no payment of it.
    await provision(made.out.signupId, { auth: rig.auth });
    expect(Object.keys(await funnelOf(made.out.signupId)).sort()).toEqual([
      'signup_started',
      'trial_started',
    ]);
    const status = await ok<{ status: string; host: string }>(
      call(who, 'signup.status', { signupId: made.out.signupId }),
    );
    expect(status).toMatchObject({ status: 'provisioned', host: `${signup?.subdomain}.${DOMAIN}` });
    expect(atService()).toEqual(before);
  }, 60_000);

  it('a second one of the same address: refused after the code, then the payment or a plain refusal', async () => {
    for (const unitAmount of [1000, undefined]) {
      const planKey = await testPlan(rig, 'noend', {
        features: ['core'],
        ...(unitAmount ? { unitAmount } : {}),
      });
      await offer({ plan: planKey, scope: 'plan' });
      const who = await visitor();
      expect(await verify(who, await begun(who, { planKey }))).toEqual({ ok: true });
      const again = await begun(who, { planKey });
      expect(await verify(who, again)).toEqual({ ok: true });
      const { signupId } = again.out;
      expect(await signupOf(signupId)).toMatchObject({ status: 'started', tenantId: null });
      expect(Object.keys(await funnelOf(signupId)).sort()).toEqual([
        'signup_started',
        'trial_refused',
      ]);
      const status = call(who, 'signup.status', { signupId });
      if (unitAmount) {
        expect(await ok(status)).toMatchObject({
          status: 'started',
          checkoutUrl: expect.any(String),
        });
      } else {
        expect(await refused(status)).toEqual([{ path: 'planKey', code: 'no_price' }]);
      }
    }
  }, 60_000);

  it('an offer that changes on the way: the signup ends on the version it was shown', async () => {
    const planKey = await plan();
    const old = await offer({ plan: planKey, limits: { seats: 3 } });
    const who = await visitor();
    const seen = seenOf(await terms(who, { planKey, offer: old.code }));
    const made = await begun(who, { planKey, offer: old.code, seen });
    // As staff's save does: the older version stays active and is no longer the offered one.
    await sql('update platform.trial_offers set offered = false where id = $1::uuid', [old.id]);
    await offer({ plan: planKey, code: old.code, family: old.id, limits: { seats: 2 } });
    expect(await verify(who, made)).toEqual({ ok: true });
    const tenantId = (await signupOf(made.out.signupId))?.tenantId as string;
    expect((await platformApi().billing_state(tenantId)).trialLimits).toEqual({ seats: 3 });
    // Whoever saw the older one and starts now is asked to read again.
    const late = start(await visitor(), { planKey, offer: old.code, seen });
    expect(await refused(late)).toEqual([{ path: 'seen', code: 'terms_changed' }]);
  }, 60_000);
});

describe('what follows an offer', () => {
  it('is what really follows: nothing, the next offer, read-only, or the charge', async () => {
    // Going on is a feature of the plan the company is on.
    const planKey = await plan({ features: ['core', 'records.csv', 'billing.offers'] });
    const who = await visitor();
    const title = { en: 'Small', de: 'Klein' };
    const nextOf = async (more: Partial<OfferInput>) =>
      (await offer({ plan: planKey, title, ...more })).id;
    const published = await nextOf({});
    const { title: _, ...plain } = { plan: planKey, title };
    const untitled = (await offer(plain)).id;
    const cases: [Partial<OfferInput>, unknown][] = [
      [{ days: null }, null],
      [{ days: 14 }, { kind: 'read_only' }],
      [
        { days: 14, next: published },
        { kind: 'next_offer', title },
      ],
      [{ days: 14, next: await nextOf({ status: 'draft' }) }, { kind: 'read_only' }],
      [{ days: 14, next: await nextOf({ status: 'ended' }) }, { kind: 'read_only' }],
      [{ days: 14, next: untitled }, { kind: 'read_only' }],
      // One that nobody could go on with is not promised.
      [{ days: 14, next: await nextOf({ days: 30, card: true }) }, { kind: 'read_only' }],
      [{ days: 14, next: await nextOf({ maxUses: 1, uses: 1 }) }, { kind: 'read_only' }],
      [
        { days: 14, next: await nextOf({ validUntil: '2026-01-01T00:00:00Z' }) },
        { kind: 'read_only' },
      ],
      [
        { days: 14, next: await nextOf({ plan: await plan({ status: 'retired' }) }) },
        { kind: 'read_only' },
      ],
      // Without the feature nobody can go on: it is left out by the offer, or missing in its plan.
      [{ days: 14, next: published, featuresOff: ['billing.offers'] }, { kind: 'read_only' }],
      [{ days: 14, next: published, plan: await plan() }, { kind: 'read_only' }],
      [{ days: 14, card: true }, { kind: 'charged' }],
      // With a card there is a subscription: the price is charged, whatever offer is named as the next.
      [{ days: 14, card: true, next: published }, { kind: 'charged' }],
    ];
    for (const [more, after] of cases) {
      const { code } = await offer({ plan: planKey, ...more });
      const said = await terms(who, { planKey: more.plan ?? planKey, offer: code });
      expect(said.after, JSON.stringify(more)).toEqual(after);
    }
  });
});

describe('a code that gives nothing', () => {
  it.each([true, false])(
    'is said, the same for every reason, beside an offer for everybody: %s',
    async (forAll) => {
      const planKey = await plan();
      const other = await plan();
      const everybody = forAll ? await offer({ plan: planKey, scope: 'plan', days: 9 }) : null;
      const gives = await offer({ plan: planKey });
      const dead = [
        'no-such-code',
        (await offer({ plan: planKey, status: 'ended' })).code,
        (await offer({ plan: planKey, status: 'draft' })).code,
        (await offer({ plan: planKey, validUntil: '2026-01-01T00:00:00Z' })).code,
        (await offer({ plan: planKey, maxUses: 1, uses: 1 })).code,
        (await offer({ plan: other })).code,
      ];
      const who = await visitor();
      const without = await terms(who, { planKey });
      expect(without.offer?.id ?? null).toBe(everybody?.id ?? null);
      expect(without).not.toHaveProperty('codeUnused');
      for (const code of dead) {
        expect(await terms(who, { planKey, offer: code })).toEqual({
          ...without,
          codeUnused: true,
        });
      }
      const given = await terms(who, { planKey, offer: gives.code });
      expect(given.offer?.id).toBe(gives.id);
      expect(given).not.toHaveProperty('codeUnused');
    },
  );
});

describe('an offer with a card sells the seats it allows', () => {
  const SEATS = [{ path: 'seats', code: 'offer_seats', message: '5' }];

  it('more users than the seats of this signup: refused by terms and by start, and nothing is left', async () => {
    const planKey = await plan();
    const byCode = await offer({ plan: planKey, days: 14, card: true, limits: { seats: 5 } });
    const who = await visitor();
    const since = Date.now();
    const before = atService();
    const input = { planKey, offer: byCode.code, seats: 4 };
    expect(await refused(call(who, 'signup.terms', input))).toEqual(SEATS);
    expect(await refused(start(who, input))).toEqual(SEATS);
    expect(await sql('select 1 from platform.signups where email = $1', [who.email])).toEqual([]);
    expect(await readFakeInboxSince(who.email, since)).toEqual([]);
    expect(atService()).toEqual(before);
    // The offer for everybody, without a code and with one that gives nothing, the same.
    await offer({ plan: planKey, scope: 'plan', days: 14, card: true, limits: { seats: 5 } });
    const ended = await offer({ plan: planKey, status: 'ended' });
    for (const code of [undefined, 'no-such-code', ended.code]) {
      const asked = { planKey, seats: 4, ...(code ? { offer: code } : {}) };
      expect(await refused(call(who, 'signup.terms', asked))).toEqual(SEATS);
      expect(await refused(start(who, asked))).toEqual(SEATS);
    }
  });

  it.each<[string, Partial<OfferInput>, number]>([
    ['the same number', { limits: { seats: 5 } }, 5],
    ['fewer users than seats', { limits: { seats: 5 } }, 6],
    ['no number of users', { limits: { 'records.count': 40 } }, 1],
  ])('%s: it starts', async (_, more, seats) => {
    const planKey = await plan();
    const { code } = await offer({ plan: planKey, days: 14, card: true, ...more });
    const who = await visitor();
    const said = await terms(who, { planKey, offer: code, seats });
    const out = await ok<Started>(start(who, { planKey, offer: code, seats, seen: seenOf(said) }));
    expect(out).toMatchObject({ trial: { days: 14, cardRequired: true }, verify: false });
  });

  it('without a card it is not asked, with an end and without one', async () => {
    const planKey = await plan();
    for (const days of [14, null]) {
      const { code } = await offer({ plan: planKey, days, limits: { seats: 5 } });
      const who = await visitor();
      expect((await terms(who, { planKey, offer: code })).offer).toMatchObject({ days });
      expect(await ok<Started>(start(who, { planKey, offer: code }))).toMatchObject({
        verify: true,
      });
    }
  });
});
