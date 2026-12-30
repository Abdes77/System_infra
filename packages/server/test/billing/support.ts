// Helpers of the billing tests: the Stripe stand-in of tools/stripe-mock, wired to a client
// instance whose webhooks it delivers through the whole app (host stage, allow-list, library).
import { createHash, randomBytes } from 'node:crypto';
import { CONFIG_SCHEMA_VERSION, FEATURE_KEYS } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, platformApi, type Signup } from '@erp/db';
import { newId } from '@erp/db/id';
import { newTenantId, withConn } from '@erp/db/testing';
import type Stripe from 'stripe';
import {
  buildEvent,
  fixture,
  signature,
  startStripeMock,
} from '../../../../tools/stripe-mock/server.mjs';
import {
  type ClientAuth,
  createAuth,
  createSupportSession,
  findOrCreateUser,
  provisionOrganization,
} from '../../src/auth/index.ts';
import { createCheckout, createStripeClient } from '../../src/billing/index.ts';
import { testApp } from '../../src/testing.ts';
import { APP_HOST, unique } from '../request-path/support.ts';

export { buildEvent, fixture, signature };
export const DOMAIN = process.env.APP_DOMAIN ?? 'erp.test';
export const WEBHOOK_URL = `https://${APP_HOST}/api/auth/stripe/webhook`;

export type StripeMock = Awaited<ReturnType<typeof startStripeMock>>;

/** Plan `standard` with the tenant feature keys it has (never `admin.core` or `staff`), as provisioning expects it. */
export async function ensureStandardPlan(): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      // Public and active as `pnpm seed:platform` makes it: only such a plan is sold (`judgeSale`).
      `insert into platform.plans as p (key, name, public) values ('standard', 'Standard', true)
       on conflict (key) do update set public = true, status = 'active'
        where not p.public or p.status <> 'active'`,
    );
    // A helper plan is small on purpose: the product's plan `standard` has the six extras (`editor.visual`, `records.csv`, `records.pdf`, `ai.chat`, `domains.custom`, `records.search`), this one does not; nor does it have `org.units`, which no plan has.
    // A feature added later starts off: no plan has it (`calendar.view`, `records.history`, `files.attachments`, `builder.role_preview`, `builder.role_apps`, `builder.theme`, `design.packs`, `connectors.*`, `device.copy`, `offline.use`, the three `notifications.*` keys, the two `print.*` keys `inbox.*`, `schedule.*`, `access.rules`, `access.explain`, `views.core`, `settings.module`, the two `reports.*` keys, `api.keys`, `portal`, `portal.links`, `portal.domains` and `billing.self_service` are granted by override; `changes.feed` of part 6, `datasources.core` and `imports.scheduled` of part 9 too; `ai.route_eu` and `ai.history` are switched on per tenant; `money.entities`, `money.currencies`, `money.packs`, `money.numbering`, `finance.tax` and `webhooks.core` of part 9 are granted by override; `audit.log` too; `intake.*` of part 40, granted by override; the `advertising.*` keys of part 41 are granted by override; `automations.*` of part 44 too).
    // `ai.builder` (builder help) and `ai.actions` (proposed actions), both part 13, are granted by override.
    // `experiments.core` of part 43 and `payments.tenant` of part 45 too.
    // `assistant.*` (the assistant of part 46, its files, its voice, the screens it makes and shares) is granted by override too.
    // `totals.rollups` (stored totals, part 32) is granted by override.
    // `advertising.text` (ad texts, part 41) is granted by override.
    // `finance.periods` (period locks, part 15) likewise.
    // `intake.documents` (tables out of documents, TIMPU2) is granted by override.
    // `invoicing.core` (invoices, part 15) is granted by override.
    // `inventory.*` (stock, part 16) is granted by override.
    for (const key of FEATURE_KEYS.filter(
      (k) =>
        k !== 'admin.core' &&
        k !== 'editor.visual' &&
        k !== 'records.csv' &&
        k !== 'records.pdf' &&
        k !== 'ai.chat' &&
        k !== 'domains.custom' &&
        k !== 'records.search' &&
        k !== 'email.domains' &&
        k !== 'builder.role_preview' &&
        k !== 'builder.role_apps' &&
        k !== 'builder.theme' &&
        k !== 'design.packs' &&
        k !== 'calendar.view' &&
        k !== 'records.history' &&
        k !== 'files.attachments' &&
        k !== 'device.copy' &&
        k !== 'offline.use' &&
        k !== 'staff' &&
        // Staff give it to one tenant at a time: it deletes a closed one by itself.
        k !== 'lifecycle.auto_delete' &&
        !k.startsWith('connectors.') &&
        !k.startsWith('workflows.') &&
        k !== 'org.units' &&
        k !== 'access.rules' &&
        k !== 'access.explain' &&
        k !== 'notifications.inbox' &&
        k !== 'notifications.email' &&
        k !== 'notifications.push' &&
        k !== 'records.comments' &&
        k !== 'records.formulas' &&
        !k.startsWith('print.') &&
        !k.startsWith('inbox.') &&
        k !== 'api.keys' &&
        k !== 'tenant_restore' &&
        k !== 'views.core' &&
        k !== 'settings.module' &&
        !k.startsWith('schedule.') &&
        !k.startsWith('reports.') &&
        !k.startsWith('knowledge.') &&
        k !== 'billing.self_service' &&
        !k.startsWith('signin.') &&
        k !== 'changes.feed' &&
        k !== 'portal' &&
        k !== 'portal.links' &&
        k !== 'portal.domains' &&
        k !== 'ai.route_eu' &&
        k !== 'money.entities' &&
        k !== 'money.currencies' &&
        k !== 'advertising.text' &&
        k !== 'money.numbering' &&
        k !== 'ai.builder' &&
        k !== 'audit.log' &&
        k !== 'ai.history' &&
        k !== 'ai.actions' &&
        k !== 'datasources.core' &&
        k !== 'imports.scheduled' &&
        k !== 'money.packs' &&
        k !== 'experiments.core' &&
        !k.startsWith('assistant.') &&
        k !== 'payments.tenant' &&
        k !== 'webhooks.core' &&
        k !== 'totals.rollups' &&
        !k.startsWith('intake.') &&
        !k.startsWith('advertising.') &&
        k !== 'finance.tax' &&
        k !== 'finance.periods' &&
        !k.startsWith('automations.') &&
        k !== 'invoicing.core' &&
        !k.startsWith('inventory.'),
    )) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
      await c.query(
        `insert into platform.plan_features (plan_key, feature_key) values ('standard', $1)
         on conflict do nothing`,
        [key],
      );
    }
  });
}

/** A started signup of a new user for plan `standard`. */
export async function startSignup(seats = 3): Promise<Signup> {
  const email = `${unique('owner')}@example.test`;
  return platformApi().signup_create({
    id: newId(),
    email,
    userId: await findOrCreateUser(email),
    companyName: `Company ${unique('c')}`,
    subdomain: unique('s'),
    planKey: 'standard',
    seats,
  });
}

/**
 * What provisioning (S065) does in its essentials: the tenant, its organization and, last, a first
 * (empty) configuration version, the mark of a finished workspace (`provisionState`).
 */
export async function provisionForTest(signupId: string, auth?: ClientAuth): Promise<string> {
  const signup = await platformApi().signup_get(signupId);
  if (!signup?.userId) throw new Error('provisionForTest: unknown signup');
  if (signup.tenantId) return signup.tenantId;
  const host = `${signup.subdomain}.${DOMAIN}`;
  const tenantId = await platformApi().provision_tenant(
    signupId,
    newTenantId(),
    signup.userId,
    host,
  );
  await provisionOrganization(tenantId, signup.companyName, signup.userId, auth, host);
  await commitVersion(
    getTenantDb(tenantId),
    { userId: signup.userId, staffId: null, requestId: 'provision-for-test' },
    {
      source: 'provision',
      expectedVersion: null,
      pins: [],
      doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] },
    },
  );
  return tenantId;
}

export interface BillingRig {
  mock: StripeMock;
  stripe: Stripe;
  auth: ClientAuth;
  app: ReturnType<typeof testApp>;
  paid: string[];
  /** POSTs a webhook payload through the app; `sign` false sends no signature. */
  deliver(payload: string, headers: Record<string, string>): Promise<Response>;
  /** Signs an event with the stand-in's secret and delivers it. */
  post(event: unknown, secret?: string): Promise<Response>;
  /**
   * Runs `work` while the stand-in's webhooks are held back: answered 200 and kept in `held`
   * (the payloads, in order), never delivered to the app.
   */
  hold<T>(work: () => Promise<T>): Promise<T>;
  held: string[];
  close(): Promise<void>;
}

/** The stand-in on a free port, and a client instance and app that its webhooks reach. */
export async function billingRig(): Promise<BillingRig> {
  const paid: string[] = [];
  const held: string[] = [];
  let holding = false;
  let app: ReturnType<typeof testApp> | undefined;
  const deliver = async (payload: string, headers: Record<string, string>) => {
    if (!app) throw new Error('billingRig: the app is not ready');
    return app.fetch(new Request(WEBHOOK_URL, { method: 'POST', headers, body: payload }));
  };
  const mock = await startStripeMock({
    port: 0,
    deliver: async (payload: string, headers: Record<string, string>) => {
      if (holding) {
        held.push(payload);
        return { status: 200 };
      }
      return { status: (await deliver(payload, headers)).status };
    },
  });
  const stripe = createStripeClient({ mockUrl: mock.url });
  const auth: ClientAuth = createAuth({
    billing: {
      stripe,
      webhookSecret: mock.secret,
      onPaid: async (signupId) => {
        paid.push(signupId);
        await provisionForTest(signupId, auth);
      },
    },
  });
  app = testApp({ auth });
  const post = (event: unknown, secret = mock.secret) => {
    const payload = JSON.stringify(event);
    return deliver(payload, {
      'content-type': 'application/json',
      'stripe-signature': signature(payload, secret),
    });
  };
  const hold = async <T>(work: () => Promise<T>): Promise<T> => {
    holding = true;
    try {
      return await work();
    } finally {
      holding = false;
    }
  };
  return { mock, stripe, auth, app, paid, deliver, post, hold, held, close: () => mock.close() };
}

/** The subscription rows of a tenant, read as the migrator. */
export async function subscriptionsOf(tenantId: string) {
  return withConn('migrator', 'platform', (c) =>
    c.query(
      `select stripe_subscription_id, stripe_customer_id, status, seats, plan
         from auth.subscription where reference_id = $1::uuid order by period_start`,
      [tenantId],
    ),
  );
}

/** Whether an event id was recorded by `billing_event_once`. */
export async function recorded(eventId: string): Promise<boolean> {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query('select 1 from platform.billing_events where event_id = $1', [eventId]),
  );
  return rows.length > 0;
}

/** A tenant that paid for `seats` seats of plan `standard` at the stand-in, its owner the billing user. */
export interface PaidTenant {
  tenantId: string;
  host: string;
  subscriptionId: string;
  ownerEmail: string;
  ownerId: string;
}

/** A signup for `standard` paid through the stand-in's Checkout page; provisioning makes the tenant. */
export async function paidTenant(rig: BillingRig, seats = 2): Promise<PaidTenant> {
  const signup = await startSignup(seats);
  const checkout = await createCheckout(
    {
      signupId: signup.id,
      seats,
      successUrl: 'https://app.erp.test/done',
      cancelUrl: 'https://app.erp.test/cancel',
    },
    { stripe: rig.stripe },
  );
  await fetch(`${rig.mock.url}/checkout/${checkout.id}/pay`, {
    method: 'POST',
    redirect: 'manual',
  });
  const tenantId = (await platformApi().signup_get(signup.id))?.tenantId;
  const subscriptionId = rig.mock.state.sessions.get(checkout.id)?.subscription;
  if (!tenantId || !subscriptionId) throw new Error('paidTenant: the payment made no tenant');
  return {
    tenantId,
    host: `${signup.subdomain}.${DOMAIN}`,
    subscriptionId,
    ownerEmail: signup.email,
    ownerId: signup.userId as string,
  };
}

/** Grants the tenant `billing.self_service` by override (the key is on no plan). */
export async function grantSelfService(tenantId: string, on = true): Promise<void> {
  const patch = JSON.stringify({ 'billing.self_service': on });
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.features (key) values ('billing.self_service') on conflict do nothing`,
    );
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || $2::jsonb`,
      [tenantId, patch],
    );
  });
}

export interface TestPlanOptions {
  features?: readonly string[];
  public?: boolean;
  status?: 'active' | 'retired';
  seatMin?: number;
  seatMax?: number | null;
  /** A per-seat price at the stand-in (minor units, EUR), lookup key = the plan key. */
  unitAmount?: number;
  /** What that price is billed for; default a month. */
  interval?: 'month' | 'year';
}

/** A plan of a test (key `prefix` + a random part) with its features and, optionally, a price at the stand-in. */
export async function testPlan(
  rig: Pick<BillingRig, 'mock'>,
  prefix: string,
  options: TestPlanOptions = {},
): Promise<string> {
  const key = unique(prefix);
  const features = options.features ?? ['core', 'builder'];
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.plans (key, name, public, status, seat_min, seat_max, description)
       values ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [
        key,
        `Plan ${key}`,
        options.public ?? true,
        options.status ?? 'active',
        options.seatMin ?? 1,
        options.seatMax ?? null,
        JSON.stringify({ en: `The plan ${key}` }),
      ],
    );
    for (const feature of features) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        feature,
      ]);
      await c.query('insert into platform.plan_features (plan_key, feature_key) values ($1, $2)', [
        key,
        feature,
      ]);
    }
  });
  if (options.unitAmount !== undefined) {
    const res = await fetch(`${rig.mock.url}/mock/prices`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        lookup_key: key,
        unit_amount: options.unitAmount,
        interval: options.interval,
      }),
    });
    if (!res.ok) throw new Error(`testPlan: the stand-in refused the price (${res.status})`);
  }
  return key;
}

/** The tenant's plan as `platform.tenants.plan_key` holds it. */
export async function planKeyOf(tenantId: string): Promise<string> {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query('select plan_key from platform.tenants where id = $1::uuid', [tenantId]),
  );
  return row?.plan_key as string;
}

/** A trial offer without card for plan `standard` (as T06BS07a's signups get one). */
export async function cardlessOffer(): Promise<string> {
  const id = newId();
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, created_by)
       values ($1::uuid, 'campaign', $2, 'standard', 14, false, $3::uuid)`,
      [id, `trial-${id.slice(-12)}`, newId()],
    ),
  );
  return id;
}

/** A workspace on a card-less trial, its owner the billing user; no Stripe customer, no subscription. */
export interface TrialTenant {
  tenantId: string;
  host: string;
  companyName: string;
  ownerEmail: string;
  ownerId: string;
}

/**
 * A tenant of T06BS07a's shape: provisioned without Stripe, then set up as the migrator with
 * `trial_ends_at` `endsInDays` from now (negative: ended) and the offer `offerId`.
 */
export async function trialTenant(
  rig: BillingRig,
  offerId: string,
  endsInDays: number,
): Promise<TrialTenant> {
  const signup = await startSignup(1);
  await platformApi().signup_mark_paid(signup.id);
  const tenantId = await provisionForTest(signup.id, rig.auth);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_billing
          set trial_ends_at = $2, trial_offer_id = $3::uuid, updated_at = now()
        where tenant_id = $1::uuid`,
      [tenantId, new Date(Date.now() + endsInDays * 86_400_000), offerId],
    ),
  );
  return {
    tenantId,
    host: `${signup.subdomain}.${DOMAIN}`,
    companyName: signup.companyName,
    ownerEmail: signup.email,
    ownerId: signup.userId as string,
  };
}

/**
 * The cookie of a support session of a staff member for `userId` in `tenantId`: a support
 * hand-off redeemed just now (as F-05's test makes it), then the session the redeem makes.
 */
export async function supportCookie(userId: string, tenantId: string): Promise<{ cookie: string }> {
  const handoff = { id: newId(), staffId: newId() };
  const hash = createHash('sha256').update(randomBytes(32).toString('hex')).digest('hex');
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.handoffs
         (id, token_hash, kind, user_id, tenant_id, staff_id, expires_at, used_at)
       values ($1::uuid, $2, 'support', $3::uuid, $4::uuid, $5::uuid,
               now() + interval '1 minute', now())`,
      [handoff.id, hash, userId, tenantId, handoff.staffId],
    ),
  );
  const support = await createSupportSession(userId, tenantId, handoff.id, handoff.staffId);
  return { cookie: support.setCookie.split(';')[0] as string };
}
