// Helpers of the tests of TUI08S12c (signup-checkout-once, events-again): the Stripe stand-in wired
// to an app whose paid webhook runs the real `provision`, its webhooks held back or delivered by
// hand, and readers of everything an event may change. No live call.
import { AUDIT_LOG_SOURCE, platformApi, type Signup } from '@erp/db';
import { withConn } from '@erp/db/testing';
import type Stripe from 'stripe';
import { startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { type ClientAuth, createAuth } from '../../src/auth/index.ts';
import { checkoutParams, createStripeClient, priceOf } from '../../src/billing/index.ts';
import type { BillingDeps } from '../../src/billing/types.ts';
import { provision } from '../../src/provision.ts';
import { testApp } from '../../src/testing.ts';
import {
  buildEvent,
  type StripeMock,
  signature,
  startSignup,
  subscriptionsOf,
  WEBHOOK_URL,
} from './support.ts';

export type Session = Stripe.Checkout.Session;

export interface OnceRig {
  mock: StripeMock;
  stripe: Stripe;
  auth: ClientAuth;
  /** What the webhook of this rig applies events with: for a try that is made to fail. */
  deps: BillingDeps;
  /** Signs an event, delivers it, and answers the HTTP status. */
  post(event: unknown): Promise<number>;
  /** Runs `work` with the stand-in's webhooks held back; answers the events it sent. */
  hold(work: () => Promise<unknown>): Promise<Stripe.Event[]>;
  close(): Promise<void>;
}

/** The stand-in on a free port. */
export async function onceRig(): Promise<OnceRig> {
  let app: ReturnType<typeof testApp> | undefined;
  let held: Stripe.Event[] | null = null;
  const deliver = async (payload: string, headers: Record<string, string>) => {
    if (!app) throw new Error('onceRig: the app is not ready');
    const res = await app.fetch(
      new Request(WEBHOOK_URL, { method: 'POST', headers, body: payload }),
    );
    return { status: res.status };
  };
  const mock = await startStripeMock({
    port: 0,
    deliver: async (payload: string, headers: Record<string, string>) => {
      if (!held) return deliver(payload, headers);
      held.push(JSON.parse(payload) as Stripe.Event);
      return { status: 200 };
    },
  });
  const stripe = createStripeClient({ mockUrl: mock.url });
  const deps: BillingDeps = {
    stripe,
    webhookSecret: mock.secret,
    onPaid: async (signupId) => {
      await provision(signupId, { auth });
    },
  };
  const auth: ClientAuth = createAuth({ billing: deps });
  app = testApp({ auth });
  return {
    mock,
    stripe,
    auth,
    deps,
    post: async (event) => {
      const payload = JSON.stringify(event);
      const headers = {
        'content-type': 'application/json',
        'stripe-signature': signature(payload, mock.secret),
      };
      return (await deliver(payload, headers)).status;
    },
    hold: async (work) => {
      const sent: Stripe.Event[] = [];
      held = sent;
      try {
        await work();
      } finally {
        held = null;
      }
      return sent;
    },
    close: () => mock.close(),
  };
}

export const allSessions = (rig: OnceRig): Session[] =>
  [...rig.mock.state.sessions.values()] as unknown as Session[];
export const sessionAt = (rig: OnceRig, id: string): Session => {
  const session = allSessions(rig).find((s) => s.id === id);
  if (!session) throw new Error(`no session ${id}`);
  return session;
};
export const subscriptionAt = (rig: OnceRig, id: string): Stripe.Subscription => {
  const all = [...rig.mock.state.subscriptions.values()] as unknown as Stripe.Subscription[];
  const sub = all.find((s) => s.id === id);
  if (!sub) throw new Error(`no subscription ${id}`);
  return sub;
};

/** Pays a session; its webhooks are held back. Answers its subscription. */
export async function paySession(rig: OnceRig, id: string): Promise<string> {
  if (sessionAt(rig, id).status !== 'open') throw new Error('only an open session can be paid');
  await rig.hold(() => rig.mock.pay(id));
  return sessionAt(rig, id).subscription as string;
}

/** The event of a paid session, with a new id each time. */
export async function sessionEvent(
  rig: OnceRig,
  id: string,
  type = 'checkout.session.completed',
): Promise<Stripe.Event> {
  const session = await rig.stripe.checkout.sessions.retrieve(id);
  return { ...buildEvent('checkout.session.completed', session), type } as unknown as Stripe.Event;
}

/** A session of the signup made past `createCheckout`, as the server of the release before made it. */
export async function straySession(rig: OnceRig, signup: Signup, seats = 1): Promise<string> {
  const session = await rig.stripe.checkout.sessions.create(
    checkoutParams({
      signupId: signup.id,
      seats,
      successUrl: 'https://x.erp.test/',
      cancelUrl: 'https://x.erp.test/',
      email: signup.email,
      priceId: await priceOf(rig.stripe, signup.planKey),
    }),
  );
  return session.id;
}

/** A workspace: its tenant id and the address of its owner. */
export interface Workspace {
  tenantId: string;
  email: string;
}

/** A session of `billing.checkout` for the workspace, made past the rule of one open session. */
export async function workspaceSession(
  rig: OnceRig,
  workspace: Workspace,
  customer?: string,
): Promise<string> {
  const session = await rig.stripe.checkout.sessions.create(
    checkoutParams({
      tenantId: workspace.tenantId,
      seats: 1,
      successUrl: 'https://x.erp.test/',
      cancelUrl: 'https://x.erp.test/',
      email: workspace.email,
      priceId: await priceOf(rig.stripe, 'standard'),
      ...(customer ? { customer } : {}),
    }),
  );
  return session.id;
}

/** A workspace that has no subscription and never had one. */
export async function freeWorkspace(rig: OnceRig): Promise<Workspace> {
  const signup = await startSignup(1);
  await platformApi().signup_mark_paid(signup.id);
  await provision(signup.id, { auth: rig.auth });
  return { tenantId: await tenantOf(signup.id), email: signup.email };
}

export const platformSql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

export const tenantOf = async (signupId: string): Promise<string> => {
  const tenantId = (await platformApi().signup_get(signupId))?.tenantId;
  if (!tenantId) throw new Error('the signup has no workspace');
  return tenantId;
};

/** The workspaces that carry the signup's company name. */
export const workspacesOf = async (signup: Pick<Signup, 'companyName'>): Promise<number> => {
  const [row] = await platformSql(
    'select count(*)::int as n from platform.tenants where name = $1',
    [signup.companyName],
  );
  return row?.n as number;
};

export const tracesOf = (tenantId: string) =>
  platformSql(
    `select key, code, subject_kind, subject_id, params, resolved_at is not null as resolved
       from platform.alerts where subject_id = $1 order by first_seen_at`,
    [tenantId],
  );

/** The rows of the workspace's audit log, one text each (action and detail). */
export const auditOf = (tenantId: string): Promise<{ action: string; detail: unknown }[]> =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(
      `select action, detail from ${AUDIT_LOG_SOURCE} a where tenant_id = $1::uuid
        order by action, detail::text`,
      [tenantId],
    );
    await c.query('commit');
    return rows as unknown as { action: string; detail: unknown }[];
  });

export const CURRENT = ['active', 'trialing', 'past_due'];
export const currentOf = async (tenantId: string): Promise<unknown[]> =>
  (await subscriptionsOf(tenantId))
    .filter((r) => CURRENT.includes(String(r.status)))
    .map((r) => r.stripe_subscription_id);

/** Everything a payment event may change of a workspace. */
export async function everythingOf(tenantId: string) {
  const [plan] = await platformSql(
    `select t.plan_key, t.status, b.past_due_since,
            (select count(*)::int from platform.funnel_events f where f.tenant_id = t.id) as funnel,
            (select count(*)::int from auth.member m where m.organization_id = t.id) as members
       from platform.tenants t join platform.tenant_billing b on b.tenant_id = t.id
      where t.id = $1::uuid`,
    [tenantId],
  );
  return {
    ...plan,
    subscriptions: await subscriptionsOf(tenantId),
    traces: await tracesOf(tenantId),
    audit: await auditOf(tenantId),
  };
}
