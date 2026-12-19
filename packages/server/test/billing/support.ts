// Helpers of the billing tests: the Stripe stand-in of tools/stripe-mock, wired to a client
// instance whose webhooks it delivers through the whole app (host stage, allow-list, library).
import { FEATURE_KEYS } from '@erp/config';
import { platformApi, type Signup } from '@erp/db';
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
  findOrCreateUser,
  provisionOrganization,
} from '../../src/auth/index.ts';
import { createStripeClient } from '../../src/billing/index.ts';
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
      `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
    );
    // A helper plan is small on purpose: the product's plan `standard` has the six extras (`editor.visual`, `records.csv`, `records.pdf`, `ai.chat`, `domains.custom`, `records.search`), this one does not; nor does it have `org.units`, which no plan has.
    // A feature added later starts off: no plan has it (`calendar.view`, `records.history`, `files.attachments`, `builder.role_preview`, `builder.role_apps`, `builder.theme`, `design.packs`, `connectors.*`, `device.copy`, `offline.use`, the three `notifications.*` keys, the two `print.*` keys `inbox.*`, `schedule.*`, `access.rules`, `views.core`, `settings.module`, the two `reports.*` keys, `api.keys` and `portal` are granted by override; `changes.feed` of part 6 too; `ai.route_eu` is switched on per tenant).
    // `ai.builder` (builder help, part 13) is granted by override.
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
        !k.startsWith('connectors.') &&
        !k.startsWith('workflows.') &&
        k !== 'org.units' &&
        k !== 'access.rules' &&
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
        k !== 'changes.feed' &&
        k !== 'portal' &&
        k !== 'ai.route_eu' &&
        k !== 'ai.builder',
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

/** What provisioning (S065) does in its essentials: the tenant and its organization. */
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
  close(): Promise<void>;
}

/** The stand-in on a free port, and a client instance and app that its webhooks reach. */
export async function billingRig(): Promise<BillingRig> {
  const paid: string[] = [];
  let app: ReturnType<typeof testApp> | undefined;
  const deliver = async (payload: string, headers: Record<string, string>) => {
    if (!app) throw new Error('billingRig: the app is not ready');
    return app.fetch(new Request(WEBHOOK_URL, { method: 'POST', headers, body: payload }));
  };
  const mock = await startStripeMock({
    port: 0,
    deliver: async (payload: string, headers: Record<string, string>) => ({
      status: (await deliver(payload, headers)).status,
    }),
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
  return { mock, stripe, auth, app, paid, deliver, post, close: () => mock.close() };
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
