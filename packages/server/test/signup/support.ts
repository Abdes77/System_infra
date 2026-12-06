// Helpers of the signup tests: the CRM template published, the Stripe stand-in wired to a client
// instance whose paid webhook runs the real `provision`, and readers of what provisioning left.
import { join } from 'node:path';
import { platformApi } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { type ClientAuth, createAuth } from '../../src/auth/index.ts';
import { createStripeClient } from '../../src/billing/index.ts';
import { provision } from '../../src/provision.ts';
import { testApp } from '../../src/testing.ts';
import { APP_HOST, unique } from '../request-path/support.ts';

export { ensureStandardPlan, startSignup } from '../billing/support.ts';
export { APP_HOST, unique };
export const DOMAIN = process.env.APP_DOMAIN ?? 'erp.test';

const actor = { userId: null, staffId: null, requestId: 'signup-tests' };

/** The newest CRM template published (another test file may be doing the same; the second try finds it). */
export async function ensureCrmTemplate(): Promise<void> {
  const seed = () =>
    withConn('admin', 'platform', (conn) => seedTemplate(conn, actor, join(templatesDir, 'crm')));
  await seed().catch(() => seed());
}

export type StripeMock = Awaited<ReturnType<typeof startStripeMock>>;

export interface SignupRig {
  mock: StripeMock;
  auth: ClientAuth;
  /** The duration `provision` reported for each paid webhook. */
  durations: number[];
  close(): Promise<void>;
}

/** The stand-in on a free port; its webhooks reach an app whose paid hook is `provision`. */
export async function signupRig(): Promise<SignupRig> {
  let app: ReturnType<typeof testApp> | undefined;
  const mock = await startStripeMock({
    port: 0,
    deliver: async (payload: string, headers: Record<string, string>) => {
      if (!app) throw new Error('signupRig: the app is not ready');
      const url = `https://${APP_HOST}/api/auth/stripe/webhook`;
      const res = await app.fetch(new Request(url, { method: 'POST', headers, body: payload }));
      return { status: res.status };
    },
  });
  const durations: number[] = [];
  const auth: ClientAuth = createAuth({
    billing: {
      stripe: createStripeClient({ mockUrl: mock.url }),
      webhookSecret: mock.secret,
      onPaid: async (signupId) => {
        durations.push((await provision(signupId, { auth })).durationMs);
      },
    },
  });
  app = testApp({ auth });
  return { mock, auth, durations, close: () => mock.close() };
}

/** Pays the Checkout session behind a Checkout URL on the stand-in. */
export async function payCheckout(mock: StripeMock, checkoutUrl: string): Promise<void> {
  const id = checkoutUrl.split('/').at(-1) as string;
  await fetch(`${mock.url}/checkout/${id}/pay`, { method: 'POST', redirect: 'manual' });
}

/** The funnel events of a signup: event name to tenant id. */
export async function funnelOf(signupId: string): Promise<Record<string, string | null>> {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query(
      'select event, tenant_id::text as tenant_id from platform.funnel_events where signup_id = $1',
      [signupId],
    ),
  );
  return Object.fromEntries(rows.map((r) => [r.event as string, r.tenant_id as string | null]));
}

/** How many funnel rows a signup has. */
export async function funnelCount(signupId: string): Promise<number> {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query('select 1 from platform.funnel_events where signup_id = $1', [signupId]),
  );
  return rows.length;
}

/** What provisioning leaves of a tenant: platform rows, organization and members. */
export async function leftoversOf(tenantId: string) {
  return withConn('migrator', 'platform', async (c) => {
    const count = async (sql: string) => Number((await c.query(sql, [tenantId]))[0]?.n);
    return {
      tenants: await count('select count(*) as n from platform.tenants where id = $1::uuid'),
      domains: await count(
        'select count(*) as n from platform.tenant_domains where tenant_id = $1::uuid',
      ),
      organizations: await count('select count(*) as n from auth.organization where id = $1::uuid'),
      members: await count(
        'select count(*) as n from auth.member where organization_id = $1::uuid',
      ),
    };
  });
}

/** Whether the address of a user is marked verified. */
export async function isVerified(userId: string): Promise<boolean> {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query('select email_verified from auth."user" where id = $1::uuid', [userId]),
  );
  return rows[0]?.email_verified === true;
}

export const signupOf = (id: string) => platformApi().signup_get(id);
