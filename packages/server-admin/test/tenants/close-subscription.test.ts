// What closing and opening a workspace does to its subscription (keeper repairs 18), through the real
// staff procedures and against the Stripe stand-in: it ends with the paid period, before the workspace is
// closed; no closed workspace is one that is still charged, whatever Stripe answers or two people do at
// once; opening takes back the end of the closing and no other.
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { platformApi } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { createStripeClient, goOnAfterOpening, type StripeClient } from '@erp/server';
import { seedTenant } from '@erp/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { alertText } from '../../src/fleet/text.ts';
import {
  BILLING_CLOSED_CHARGED_RULE,
  billingEndLeftRule,
  CLOSING_ASKED,
  CLOSING_SETTLED,
  closingEnds,
  createClosingEnds,
} from '../../src/lifecycle/closing.ts';
import { cancelTenantSubscriptions } from '../../src/lifecycle/delete.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { waiterFor } from '../lifecycle/delete-support.ts';
import { useOwnDatabase } from '../staff-tasks/beside.ts';
import { setTrialEnd, sql, unique } from '../trials/support.ts';

useOwnDatabase();

const staff = staffApp();
const DAY = 86_400;
let owner: StaffTestSession;
// biome-ignore lint/suspicious/noExplicitAny: the stand-in is plain JavaScript
let mock: any;
let stripe: StripeClient;
let proxy: Server;

/** What happens to a request to Stripe: `down` is not taken, `lost` is done and its answer is not given. */
type Fault = 'down' | 'lost' | 'refuse' | undefined;
let fault: (method: string, path: string, body: string) => Fault | Promise<Fault>;
/** The changing requests that reached Stripe. */
let asked: string[];

const bodyOf = async (req: IncomingMessage) => {
  let text = '';
  for await (const part of req) text += part;
  return text;
};

beforeAll(async () => {
  mock = await startStripeMock({ port: 0 });
  proxy = createServer(async (req, res) => {
    const body = await bodyOf(req);
    const [method, path] = [req.method ?? '', req.url ?? ''];
    const answer = (status: number, error: Record<string, unknown>) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error }));
    };
    const what = await fault(method, path, body);
    if (what === 'down') return answer(500, { type: 'api_error', message: 'down' });
    if (what === 'refuse') return answer(400, { type: 'invalid_request_error', message: 'no' });
    if (method !== 'GET') asked.push(`${method} ${path} ${body}`);
    const { host: _host, connection: _connection, ...headers } = req.headers;
    const real = await fetch(`${mock.url}${path}`, {
      method,
      headers: headers as Record<string, string>,
      ...(method === 'GET' ? {} : { body }),
    });
    const text = await real.text();
    if (what === 'lost') return answer(500, { type: 'api_error', message: 'lost' });
    res.writeHead(real.status, { 'content-type': 'application/json' });
    res.end(text);
  });
  await new Promise<void>((done) => proxy.listen(0, '127.0.0.1', done));
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`);
  stripe = createStripeClient({ mockUrl: mock.url });
  owner = await signInStaff('owner');
});
beforeEach(() => {
  fault = () => undefined;
  asked = [];
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await new Promise((done) => proxy?.close(done));
  await mock?.close();
});

const call = (name: string, input: unknown) => staff.call(name, input, owner.cookie);
const close = (tenantId: string) => call('tenants.close', { tenantId });
const statusOf = async (tenantId: string) =>
  (
    await sql<{ status: string }>('select status from platform.tenants where id = $1', [tenantId])
  )[0]?.status;
async function reopen(tenantId: string) {
  const [row] = await sql<{ closed_at: Date }>(
    'select closed_at from platform.tenants where id = $1',
    [tenantId],
  );
  return call('tenants.reopen', {
    tenantId,
    reason: 'They asked us to go on',
    expectedClosedAt: row?.closed_at.toISOString() ?? null,
  });
}
const opened = async (tenantId: string) => {
  const res = await reopen(tenantId);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { subscription?: string }).subscription;
};
/** What `tenants.get` says of the subscription. */
const said = async (tenantId: string) => {
  const res = await call('tenants.get', { tenantId });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { billing: { subscription?: Record<string, unknown> } }).billing.subscription;
};
const reasonOf = (res: { status: number; data: unknown }) => {
  expect(res.status, JSON.stringify(res.data)).toBe(409);
  return (res.data as { data: { reason: string; fields?: string[] } }).data;
};
const at = (id: string) => mock.state.subscriptions.get(id);
const ends = (id: string) => at(id).cancel_at_period_end as boolean;

const workspace = async () =>
  (
    await seedTenant({
      subdomain: unique('cs'),
      plan: 'standard',
      users: [`${unique('cs')}@example.test`],
    })
  ).tenantId;
/** A subscription the workspace bought: at the stand-in, and our row of it as it was then. */
async function buy(tenantId: string, trialDays?: number): Promise<string> {
  const [price] = (await stripe.prices.list({ lookup_keys: ['standard'] })).data;
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price: price?.id as string, quantity: 2 }],
    customer_email: `${unique('pay')}@example.test`,
    success_url: 'https://app.erp.test/done',
    cancel_url: 'https://app.erp.test/no',
    metadata: { tenantId },
    subscription_data: {
      metadata: { tenantId },
      ...(trialDays ? { trial_period_days: trialDays } : {}),
    },
  });
  await mock.pay(session.id);
  const id = (await stripe.checkout.sessions.retrieve(session.id)).subscription as string;
  await row(tenantId, id);
  return id;
}
async function row(tenantId: string, id: string, status = at(id).status as string) {
  const sub = at(id);
  const item = sub.items.data[0];
  await sql(
    `insert into auth.subscription
       (id, plan, reference_id, stripe_customer_id, stripe_subscription_id, status, seats,
        period_start, period_end, cancel_at_period_end)
     values (gen_random_uuid(), 'standard', $1, $2, $3, $4, 2, to_timestamp($5), to_timestamp($6), $7)`,
    [
      tenantId,
      sub.customer,
      id,
      status,
      item.current_period_start,
      item.current_period_end,
      sub.cancel_at_period_end,
    ],
  );
}
const rowOf = async (id: string) =>
  (
    await sql<{ status: string; ends: boolean }>(
      `select status, coalesce(cancel_at_period_end, false) as ends from auth.subscription
        where stripe_subscription_id = $1`,
      [id],
    )
  )[0];
const notes = async (tenantId: string) =>
  (
    await sql<{ action: string }>(
      `select action from platform.staff_audit where target = $1 and action like 'billing.%'
        order by at, id`,
      [`tenant:${tenantId}`],
    )
  ).map((one) => one.action);
/** The hourly part and its alert, of one workspace, with the call that asked just over. */
const hourly = (tenantId: string) =>
  createClosingEnds(0)({
    now: new Date(),
    left: () => 60_000,
    cursorPrefix: 'test',
    tenantIds: [tenantId],
  });
const now = (tenantId: string) => ({ now: new Date(), tenantIds: [tenantId] });
const charged = (tenantId: string) => BILLING_CLOSED_CHARGED_RULE.evaluate(now(tenantId));
const endLeft = (tenantId: string) => billingEndLeftRule(0).evaluate(now(tenantId));
/** Our request that sets or takes back the end of a subscription. */
const isEnd = (method: string, path: string) =>
  method === 'POST' && path.startsWith('/v1/subscriptions/');

describe('the hourly part', () => {
  it('leaves its hour to a host that can ask Stripe (T12HS04c)', () => {
    expect(closingEnds.ready?.()).toBeNull();
    vi.stubEnv('STRIPE_MOCK_URL', '');
    try {
      expect(closingEnds.ready?.()).toBe('no_stripe');
      vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_x');
      expect(closingEnds.ready?.()).toBeNull();
    } finally {
      vi.stubEnv('STRIPE_SECRET_KEY', '');
      vi.stubEnv('STRIPE_MOCK_URL', `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`);
    }
  });
});

describe('closing', () => {
  it('ends the subscription with its paid period: nothing at once, nothing paid back, audited', async () => {
    const id = await workspace();
    const sub = await buy(id);
    const paidUntil = at(sub).items.data[0].current_period_end;
    const invoices = JSON.stringify([...mock.state.invoices.values()]);
    expect((await close(id)).status).toBe(200);
    expect(await statusOf(id)).toBe('closed');
    expect(at(sub)).toMatchObject({ status: 'active', cancel_at_period_end: true, ended_at: null });
    expect(at(sub).items.data[0].current_period_end).toBe(paidUntil);
    expect(await rowOf(sub)).toEqual({ status: 'active', ends: true });
    expect(JSON.stringify([...mock.state.invoices.values()])).toBe(invoices);
    expect(asked).toHaveLength(1);
    const [audit] = await sql<{ staff_id: string; detail: Record<string, unknown> }>(
      `select staff_id::text as staff_id, detail from platform.staff_audit
        where action = 'tenants.close' and target = $1`,
      [`tenant:${id}`],
    );
    expect(audit?.staff_id).toBe(owner.staffId);
    expect(audit?.detail).toMatchObject({ subscriptionsEnding: [sub], subscriptionsLeft: [] });
    expect(await charged(id)).toEqual([]);
    expect(await endLeft(id)).toEqual([]);
    // Closed twice: asked once.
    expect((await close(id)).status).toBe(200);
    expect(asked).toHaveLength(1);
  });

  it('asks Stripe before the workspace is closed', async () => {
    const id = await workspace();
    await buy(id);
    const seen: (string | undefined)[] = [];
    fault = async (method, path) => {
      if (isEnd(method, path)) seen.push(await statusOf(id));
      return undefined;
    };
    expect((await close(id)).status).toBe(200);
    expect(seen).toEqual(['active']);
  });

  it('without a subscription, in a trial without a card and on a free plan: Stripe is not asked', async () => {
    fault = () => 'down';
    const [plain, trial, free] = [await workspace(), await workspace(), await workspace()];
    await setTrialEnd(trial, 9);
    const plan = unique('free');
    await sql('insert into platform.plans (key, name) values ($1, $1)', [plan]);
    await sql('update platform.tenants set plan_key = $2 where id = $1', [free, plan]);
    for (const id of [plain, trial, free]) {
      expect((await close(id)).status).toBe(200);
      expect(await statusOf(id)).toBe('closed');
      expect(await notes(id)).toEqual([]);
    }
    expect(await opened(plain)).toBeUndefined();
  });

  it('in a trial with a card: it ends with the trial, before the first charge', async () => {
    const id = await workspace();
    const sub = await buy(id, 14);
    expect(at(sub).status).toBe('trialing');
    expect((await close(id)).status).toBe(200);
    expect(at(sub)).toMatchObject({ status: 'trialing', cancel_at_period_end: true });
    expect(await opened(id)).toBe('goes_on');
    expect(ends(sub)).toBe(false);
  });

  it('with a subscription that is over already: nothing is changed at Stripe', async () => {
    const id = await workspace();
    const sub = await buy(id);
    await mock.cancel(sub);
    // Our row does not know it yet.
    expect((await close(id)).status).toBe(200);
    expect(asked).toEqual([]);
    expect((await rowOf(sub))?.status).toBe('canceled');
    expect(await opened(id)).toBe('ended');
  });

  it('with a subscription Stripe does not have: over, when Stripe knows the customer; else refused', async () => {
    const id = await workspace();
    const sub = await buy(id);
    const customer = at(sub).customer as string;
    mock.state.subscriptions.delete(sub);
    const known = mock.state.customers.get(customer);
    mock.state.customers.delete(customer);
    expect(reasonOf(await close(id))).toEqual({ reason: 'stripe_not_found', fields: [sub] });
    expect(await statusOf(id)).toBe('active');
    // Nothing was set, so nothing is left to do every hour.
    expect(await endLeft(id)).toEqual([]);
    mock.state.customers.set(customer, known);
    expect((await close(id)).status).toBe(200);
    expect((await rowOf(sub))?.status).toBe('canceled');
  });

  it('with a debt: it stays owed, and the subscription ends all the same', async () => {
    const id = await workspace();
    const sub = await buy(id);
    const invoice = await mock.renew(sub, 'failed');
    expect((await close(id)).status).toBe(200);
    expect(at(sub)).toMatchObject({ status: 'past_due', cancel_at_period_end: true });
    expect(mock.state.invoices.get(invoice.id).status).toBe('open');
  });

  it('every subscription it has, also one with a later day of its own', async () => {
    const id = await workspace();
    const [one, two] = [await buy(id), await buy(id)];
    const day = Math.floor(Date.now() / 1000) + 200 * DAY;
    await stripe.subscriptions.update(two, { cancel_at: day });
    expect((await close(id)).status).toBe(200);
    expect([ends(one), ends(two)]).toEqual([true, true]);
    await opened(id);
    expect(ends(one)).toBe(false);
    expect(at(two)).toMatchObject({ cancel_at: day, cancel_at_period_end: false });
  });

  it('expires an open payment page, so that nobody pays for a closed workspace', async () => {
    const id = await workspace();
    const [price] = (await stripe.prices.list({ lookup_keys: ['standard'] })).data;
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: price?.id as string, quantity: 1 }],
      success_url: 'https://app.erp.test/done',
      metadata: { tenantId: id },
    });
    const { version } = await platformApi('admin').billing_checkout_session(id);
    expect(
      await platformApi('admin').billing_checkout_store(id, version, session.id, 'a'.repeat(64)),
    ).toBe(true);
    fault = () => 'down';
    expect(reasonOf(await close(id))).toEqual({ reason: 'stripe_no_answer', fields: [] });
    expect(await statusOf(id)).toBe('active');
    fault = () => undefined;
    expect((await close(id)).status).toBe(200);
    expect((await stripe.checkout.sessions.retrieve(session.id)).status).toBe('expired');
  });
});

describe('a payment page', () => {
  async function pageOf(id: string) {
    const [price] = (await stripe.prices.list({ lookup_keys: ['standard'] })).data;
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: price?.id as string, quantity: 1 }],
      customer_email: 'payer@example.test',
      success_url: 'https://app.erp.test/done',
      metadata: { tenantId: id },
      subscription_data: { metadata: { tenantId: id } },
    });
    const api = platformApi('admin');
    const { version } = await api.billing_checkout_session(id);
    expect(await api.billing_checkout_store(id, version, session.id, 'a'.repeat(64))).toBe(true);
    return session.id;
  }

  it('paid a moment ago, its event not here yet: that subscription ends too, and can go on', async () => {
    const id = await workspace();
    const session = await pageOf(id);
    await mock.pay(session);
    const sub = (await stripe.checkout.sessions.retrieve(session)).subscription as string;
    expect(await rowOf(sub)).toBeUndefined();
    expect((await close(id)).status).toBe(200);
    expect(ends(sub)).toBe(true);
    expect(await rowOf(sub)).toEqual({ status: 'active', ends: true });
    expect(await opened(id)).toBe('goes_on');
    expect(ends(sub)).toBe(false);
  });

  it('made while it closes: expired as well', async () => {
    const id = await workspace();
    await buy(id);
    let second = '';
    fault = async (method, path) => {
      if (isEnd(method, path) && !second) {
        // The store refuses a workspace with a subscription; a page of an older server is there all the same.
        second = 'made';
        const session = await stripe.checkout.sessions.create({
          mode: 'subscription',
          line_items: [{ price: at(await firstSub(id)).items.data[0].price.id, quantity: 1 }],
          success_url: 'https://app.erp.test/done',
          metadata: { tenantId: id },
        });
        second = session.id;
        await sql(
          `insert into platform.tenant_billing (tenant_id, checkout_session_id, checkout_terms)
           values ($1, $2, $3) on conflict (tenant_id) do update
             set checkout_session_id = excluded.checkout_session_id,
                 checkout_terms = excluded.checkout_terms`,
          [id, second, 'b'.repeat(64)],
        );
      }
      return undefined;
    };
    expect((await close(id)).status).toBe(200);
    expect((await stripe.checkout.sessions.retrieve(second)).status).toBe('expired');
  });
});
const firstSub = async (tenantId: string) =>
  (
    await sql<{ id: string }>(
      'select stripe_subscription_id as id from auth.subscription where reference_id = $1',
      [tenantId],
    )
  )[0]?.id as string;

describe('closing when Stripe does not do it', () => {
  it('no answer: refused, nothing is closed, nothing is left set', async () => {
    const id = await workspace();
    const sub = await buy(id);
    fault = () => 'down';
    expect(reasonOf(await close(id))).toEqual({ reason: 'stripe_no_answer', fields: [sub] });
    expect(await statusOf(id)).toBe('active');
    expect(ends(sub)).toBe(false);
    fault = () => undefined;
    expect((await close(id)).status).toBe(200);
    expect(ends(sub)).toBe(true);
  });

  it('the answer is lost but it was done: Stripe is asked what it has, and the workspace closes', async () => {
    const id = await workspace();
    const sub = await buy(id);
    fault = (method, path) => (isEnd(method, path) ? 'lost' : undefined);
    expect((await close(id)).status).toBe(200);
    expect(ends(sub)).toBe(true);
    expect(await statusOf(id)).toBe('closed');
  });

  it('lost, and no answer afterwards: refused; the hourly part takes back what was done unseen', async () => {
    const id = await workspace();
    const sub = await buy(id);
    let gone = false;
    fault = (method, path) => {
      if (gone) return 'down';
      if (!isEnd(method, path)) return undefined;
      gone = true;
      return 'lost';
    };
    expect(reasonOf(await close(id)).reason).toBe('stripe_no_answer');
    expect(await statusOf(id)).toBe('active');
    expect(ends(sub)).toBe(true);
    expect(await endLeft(id)).toMatchObject([{ key: `billing_end_left:${id}`, subjectId: id }]);
    expect((await hourly(id)).detail).toEqual({ waiting: 1, failed: 1 });
    fault = () => undefined;
    expect(await hourly(id)).toMatchObject({ units: 1, detail: { waiting: 1, failed: 0 } });
    expect(ends(sub)).toBe(false);
    expect(await endLeft(id)).toEqual([]);
    expect(await hourly(id)).toMatchObject({ units: 0, detail: { waiting: 0 } });
  });

  it('the customer pressed before the end was set, and the undoing fails: that end is not his', async () => {
    const id = await workspace();
    const sub = await buy(id);
    let gone = false;
    fault = async (method, path) => {
      if (gone) return 'down';
      if (!isEnd(method, path)) return undefined;
      gone = true;
      await sql(
        `insert into platform.tenant_billing (tenant_id, end_pressed_at) values ($1, clock_timestamp())
         on conflict (tenant_id) do update set end_pressed_at = excluded.end_pressed_at`,
        [id],
      );
      return 'lost';
    };
    expect(reasonOf(await close(id)).reason).toBe('stripe_no_answer');
    expect(ends(sub)).toBe(true);
    const [row] = await sql(
      `select platform.billing_closing_waits($1::uuid) as waits,
              (select end_pressed_at is not null from platform.tenant_billing where tenant_id = $1) as pressed`,
      [id],
    );
    expect(row).toEqual({ waits: true, pressed: true });
    fault = () => undefined;
    await hourly(id);
    expect(ends(sub)).toBe(false);
  });

  it('the second of two fails: the first goes on', async () => {
    const id = await workspace();
    const [one, two] = [await buy(id), await buy(id)];
    let set = 0;
    fault = (method, path, body) => {
      if (!isEnd(method, path) || !body.includes('cancel_at_period_end=true')) return undefined;
      set += 1;
      return set === 2 ? 'down' : undefined;
    };
    expect(reasonOf(await close(id)).reason).toBe('stripe_no_answer');
    expect([ends(one), ends(two)]).toEqual([false, false]);
    expect(await notes(id)).toEqual([CLOSING_ASKED, CLOSING_SETTLED]);
  });

  it('Stripe says no for one that is charged: refused, and says which; for an unpaid one: closed', async () => {
    const id = await workspace();
    const sub = await buy(id);
    fault = (method, path) => (isEnd(method, path) ? 'refuse' : undefined);
    expect(reasonOf(await close(id))).toEqual({ reason: 'stripe_refused', fields: [sub] });
    expect(await statusOf(id)).toBe('active');
    at(sub).status = 'unpaid';
    expect((await close(id)).status).toBe(200);
    // It charges nothing by itself, but would again once it is paid: staff are told.
    expect(await charged(id)).toMatchObject([{ params: { tenantId: id, subscriptions: 1 } }]);
  });

  it('taken up again at Stripe before it is closed: it is asked for once more', async () => {
    const id = await workspace();
    const sub = await buy(id);
    let closing: ReturnType<typeof close> | undefined;
    // The closing waits for the workspace's row, its end is set: then the payer takes it back, and the event
    // of that writes our row.
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      await c.query('select 1 from platform.tenants where id = $1 for key share', [id]);
      closing = close(id);
      await vi.waitFor(async () => expect((await rowOf(sub))?.ends).toBe(true), 5_000);
      await stripe.subscriptions.update(sub, { cancel_at_period_end: false });
      await c.query(
        'update auth.subscription set cancel_at_period_end = false where stripe_subscription_id = $1',
        [sub],
      );
      await c.query('commit');
    });
    expect((await closing)?.status).toBe(200);
    expect(asked).toHaveLength(2);
    expect(ends(sub)).toBe(true);
    expect(await charged(id)).toEqual([]);
  });
});

/** Two subscriptions, in the order in which they are asked about. */
async function buyTwo(tenantId: string): Promise<[string, string]> {
  const made = [await buy(tenantId), await buy(tenantId)];
  const rows = await sql<{ id: string }>(
    `select stripe_subscription_id as id from auth.subscription
      where stripe_subscription_id = any($1::text[]) order by subscription.id`,
    [made],
  );
  return rows.map((one) => one.id) as [string, string];
}

describe('two people at once', () => {
  it('a refused closing takes back what another one set, and Stripe is silent: the hourly part ends it', async () => {
    const id = await workspace();
    const [one, two] = await buyTwo(id);
    let other: 'waits' | 'done' = 'waits';
    fault = async (method, path, body) => {
      if (!isEnd(method, path)) return undefined;
      const set = body.includes('cancel_at_period_end=true');
      if (set && path.includes(two) && other === 'waits') return 'down';
      if (!set && other === 'waits') {
        other = 'done';
        expect((await close(id)).status).toBe(200);
      } else if (set && other === 'done' && (await statusOf(id)) === 'closed') return 'down';
      return undefined;
    };
    expect(reasonOf(await close(id)).reason).toBe('stripe_no_answer');
    expect(await statusOf(id)).toBe('closed');
    expect([ends(one), ends(two)]).toContain(false);
    expect(await charged(id)).toHaveLength(1);
    fault = () => undefined;
    expect(await hourly(id)).toMatchObject({ units: 1, detail: { waiting: 1, failed: 0 } });
    expect([ends(one), ends(two)]).toEqual([true, true]);
    expect(await charged(id)).toEqual([]);
    expect((await hourly(id)).units).toBe(0);
  });

  it.each(['done', 'lost'] as const)(
    'opened while the hourly part ends it again: it goes on (%s)',
    async (how) => {
      const id = await workspace();
      const sub = await buy(id);
      await close(id);
      // Closed and charged again, as two calls that crossed can leave it.
      await stripe.subscriptions.update(sub, {
        cancel_at_period_end: false,
        metadata: { closing_end: '' },
      });
      await sql(
        'update auth.subscription set cancel_at_period_end = false where stripe_subscription_id = $1',
        [sub],
      );
      let once = false;
      fault = async (method, path) => {
        if (once || !isEnd(method, path)) return undefined;
        once = true;
        expect(await opened(id)).toBe('goes_on');
        return how === 'lost' ? 'lost' : undefined;
      };
      await hourly(id);
      expect(once).toBe(true);
      expect(await statusOf(id)).toBe('active');
      expect(ends(sub)).toBe(false);
      expect(await endLeft(id)).toEqual([]);
      expect(await hourly(id)).toMatchObject({ detail: { waiting: 0 } });
    },
  );

  it('a closing that failed while the hourly part was at work is not settled by it', async () => {
    const id = await workspace();
    const [one, two] = await buyTwo(id);
    await close(id);
    fault = () => 'down';
    await opened(id);
    let failing: 'no' | 'now' | 'over' = 'no';
    fault = async (method, path) => {
      if (failing === 'now') return isEnd(method, path) && !ends(one) ? 'lost' : 'down';
      // The first goes on already; then somebody closes, without luck.
      if (failing === 'no' && isEnd(method, path) && !ends(one)) {
        failing = 'now';
        await stripe.subscriptions.update(one, {
          cancel_at_period_end: true,
          metadata: { closing_end: 'none' },
        });
        expect(reasonOf(await close(id)).reason).toBe('stripe_no_answer');
        failing = 'over';
      }
      return undefined;
    };
    await hourly(id);
    expect([ends(one), ends(two)]).toEqual([true, false]);
    expect(await endLeft(id)).toHaveLength(1);
    await hourly(id);
    expect([ends(one), ends(two)]).toEqual([false, false]);
    expect(await endLeft(id)).toEqual([]);
  });
});

describe('opening again', () => {
  it('before the period ends: the subscription goes on, the same one, charged once', async () => {
    const id = await workspace();
    const sub = await buy(id);
    const invoices = mock.state.invoices.size;
    await close(id);
    expect(await opened(id)).toBe('goes_on');
    expect(at(sub)).toMatchObject({
      status: 'active',
      cancel_at_period_end: false,
      cancel_at: null,
    });
    expect(await rowOf(sub)).toEqual({ status: 'active', ends: false });
    expect(mock.state.invoices.size).toBe(invoices);
    expect(await notes(id)).toEqual([CLOSING_ASKED, CLOSING_ASKED, CLOSING_SETTLED]);
    expect(await endLeft(id)).toEqual([]);
    // And closed once more, it ends once more.
    expect((await close(id)).status).toBe(200);
    expect(ends(sub)).toBe(true);
  });

  it('after the period ended: over, a new plan must be bought', async () => {
    const id = await workspace();
    const sub = await buy(id);
    await close(id);
    await mock.endPeriod(sub);
    asked = [];
    expect(await opened(id)).toBe('ended');
    expect(asked).toEqual([]);
    expect(at(sub).status).toBe('canceled');
  });

  it('over at Stripe, unheard until the opening asks: the answer says that it stays shut', async () => {
    const id = await workspace();
    const sub = await buy(id);
    await close(id);
    // Ended a day ago, paid until then; our row still says that it runs.
    const over = Math.floor(Date.now() / 1000) - DAY;
    Object.assign(at(sub), { status: 'canceled', ended_at: over, cancel_at: over });
    at(sub).items.data[0].current_period_end = over;
    const res = await reopen(id);
    expect(res.data).toMatchObject({ status: 'active', shut: true, subscription: 'ended' });
  });

  it('one that the customer had cancelled before the closing still ends', async () => {
    const id = await workspace();
    const sub = await buy(id);
    await stripe.subscriptions.update(sub, { cancel_at_period_end: true });
    await close(id);
    expect(await opened(id)).toBe('ends');
    expect(ends(sub)).toBe(true);
    expect((await hourly(id)).units).toBe(0);
  });

  it('a cancellation of the customer after the opening is never taken back', async () => {
    const id = await workspace();
    const sub = await buy(id);
    await close(id);
    await opened(id);
    await stripe.subscriptions.update(sub, { cancel_at_period_end: true });
    await hourly(id);
    await goOnAfterOpening(id, [sub]);
    expect(ends(sub)).toBe(true);
  });

  it('Stripe does not answer: open, said, and the hourly part does it', async () => {
    const id = await workspace();
    const sub = await buy(id);
    await close(id);
    fault = () => 'down';
    expect(await said(id)).toMatchObject({ ended: false, at: expect.any(String) });
    expect(await said(id)).not.toHaveProperty('closing');
    expect(await opened(id)).toBe('pending');
    expect(await statusOf(id)).toBe('active');
    expect(await endLeft(id)).toHaveLength(1);
    // Nobody cancelled it: staff are told whose end this may be.
    expect(await said(id)).toMatchObject({ ended: false, cancelled: false, closing: true });
    fault = () => undefined;
    await hourly(id);
    expect(ends(sub)).toBe(false);
    expect(await endLeft(id)).toEqual([]);
    expect(await said(id)).toBeUndefined();
  });

  it('Stripe does not answer, and the customer had cancelled: his end is called his once that is known', async () => {
    const id = await workspace();
    const sub = await buy(id);
    at(sub).cancel_at_period_end = true;
    await sql(
      `update auth.subscription set cancel_at_period_end = true where stripe_subscription_id = $1`,
      [sub],
    );
    await close(id);
    fault = () => 'down';
    expect(await opened(id)).toBe('pending');
    expect(await said(id)).toMatchObject({ closing: true });
    fault = () => undefined;
    await hourly(id);
    expect(ends(sub)).toBe(true);
    expect(await said(id)).toMatchObject({ ended: false, closing: false });
  });

  it('closed again while Stripe is asked: the end is set again', async () => {
    const id = await workspace();
    const sub = await buy(id);
    await close(id);
    let once = false;
    fault = async (method, path) => {
      if (isEnd(method, path) && !once) {
        once = true;
        // The second closing finds the end still set, and commits first.
        expect((await close(id)).status).toBe(200);
      }
      return undefined;
    };
    await reopen(id);
    expect(once).toBe(true);
    expect(await statusOf(id)).toBe('closed');
    expect(ends(sub)).toBe(true);
    expect(await charged(id)).toEqual([]);
  });

  it('a refused opening leaves the end as it is', async () => {
    const id = await workspace();
    const sub = await buy(id);
    await close(id);
    const res = await call('tenants.reopen', {
      tenantId: id,
      reason: 'x',
      expectedClosedAt: new Date(0).toISOString(),
    });
    expect(reasonOf(res).reason).toBe('stale');
    expect(ends(sub)).toBe(true);
  });
});

describe('an older subscription that is `unpaid`', () => {
  /** Its period ends in three days, that of the one that runs later. `ids`: the older one, the other. */
  async function owing(id: string) {
    const [old, sub] = await buyTwo(id);
    at(old).status = 'unpaid';
    at(old).items.data[0].current_period_end = Math.floor(Date.now() / 1000) + 3 * DAY;
    await sql(
      `update auth.subscription set status = 'unpaid', period_end = to_timestamp($2)
        where stripe_subscription_id = $1`,
      [old, at(old).items.data[0].current_period_end],
    );
    return { old, sub };
  }

  it('ends after the one that runs: closed at once, no alert, and both go on after the opening', async () => {
    const id = await workspace();
    const { old, sub } = await owing(id);
    expect((await close(id)).status).toBe(200);
    expect(ends(sub)).toBe(true);
    expect(at(old)).toMatchObject({
      status: 'unpaid',
      cancel_at: at(sub).items.data[0].current_period_end + 3600,
    });
    // One request for each: the closing did not take that day for a change.
    expect(asked).toHaveLength(2);
    expect(await charged(id)).toEqual([]);
    expect((await hourly(id)).detail).toEqual({ waiting: 0, failed: 0 });
    expect(await opened(id)).toBe('goes_on');
    for (const one of [old, sub]) {
      expect(at(one)).toMatchObject({ cancel_at: null, cancel_at_period_end: false });
    }
  });

  it('paid while it is closed it runs again: named, and the hourly part ends it with its period', async () => {
    const id = await workspace();
    const { old } = await owing(id);
    await close(id);
    at(old).status = 'active';
    await sql(`update auth.subscription set status = 'active' where stripe_subscription_id = $1`, [
      old,
    ]);
    expect(await charged(id)).toHaveLength(1);
    expect((await hourly(id)).units).toBe(1);
    expect(at(old).items.data[0].current_period_end).toBe(at(old).cancel_at);
    expect(await charged(id)).toEqual([]);
    await opened(id);
    expect(at(old)).toMatchObject({ cancel_at: null, cancel_at_period_end: false });
  });

  it('left beside one that is over: the answer says that the subscription is over', async () => {
    const id = await workspace();
    const { sub } = await owing(id);
    await close(id);
    await mock.endPeriod(sub);
    expect(await opened(id)).toBe('ended');
  });

  it('left beside one that our rows call over, and Stripe is silent: over, not set to end', async () => {
    const id = await workspace();
    const { sub } = await owing(id);
    await close(id);
    await sql(
      `update auth.subscription set status = 'canceled', ended_at = now(), period_end = now()
        where stripe_subscription_id = $1`,
      [sub],
    );
    fault = () => 'down';
    expect(await opened(id)).toBe('ended');
  });

  it('alone: its end is taken back, and the answer does not say that it still ends', async () => {
    const id = await workspace();
    const sub = await buy(id);
    at(sub).status = 'unpaid';
    await sql(`update auth.subscription set status = 'unpaid' where stripe_subscription_id = $1`, [
      sub,
    ]);
    expect((await close(id)).status).toBe(200);
    expect(ends(sub)).toBe(true);
    expect(await opened(id)).toBeUndefined();
    expect(at(sub)).toMatchObject({ cancel_at: null, cancel_at_period_end: false });
  });
});

describe('the alerts, and what comes after', () => {
  /** Closed as it was before a closing asked for the end: nothing is noted, and nothing was asked of Stripe. */
  const closedBefore = async () => {
    const id = await workspace();
    const sub = await buy(id);
    await sql(`update platform.tenants set status = 'closed', closed_at = now() where id = $1`, [
      id,
    ]);
    asked = [];
    return { id, sub };
  };

  it('a workspace closed before this repair is named until the hour sets its subscription to end, once', async () => {
    const { id, sub } = await closedBefore();
    expect(await charged(id)).toEqual([
      {
        key: `billing_closed_charged:${id}`,
        subjectId: id,
        params: { tenantId: id, subscriptions: 1 },
      },
    ]);
    const { title, body } = alertText('billing_closed_charged', { tenantId: id, subscriptions: 1 });
    expect(`${title} ${body}`).not.toContain('{{');
    expect(await hourly(id)).toMatchObject({ units: 1, detail: { waiting: 1, failed: 0 } });
    expect(ends(sub)).toBe(true);
    expect(await rowOf(sub)).toMatchObject({ ends: true });
    expect(await charged(id)).toEqual([]);
    expect(await notes(id)).toEqual([CLOSING_ASKED]);
    const once = asked.length;
    expect(await hourly(id)).toMatchObject({ detail: { waiting: 0 } });
    expect(asked).toHaveLength(once);
    // It is kept for 90 days from what it paid for, and no later period puts that off.
    const [kept] = await sql<{ same: boolean }>(
      `select e.delete_at = s.period_end + interval '2160 hours' as same
         from platform_api.workspace_end($1::uuid) e, auth.subscription s where s.reference_id = $1::uuid`,
      [id],
    );
    expect(kept?.same).toBe(true);
    // Opened again, it goes on: the end was that of a closing.
    expect(await opened(id)).toBe('goes_on');
    expect(ends(sub)).toBe(false);
  });

  it('Stripe refuses: it stays named, and the next hour asks again', async () => {
    const { id, sub } = await closedBefore();
    fault = (method) => (method === 'GET' ? undefined : 'down');
    expect(await hourly(id)).toMatchObject({ detail: { waiting: 1, failed: 1 } });
    expect(await charged(id)).toHaveLength(1);
    fault = () => undefined;
    expect(await hourly(id)).toMatchObject({ detail: { waiting: 1, failed: 0 } });
    expect(ends(sub)).toBe(true);
    expect(await charged(id)).toEqual([]);
  });

  it('opened again before the hour, or while it begins: nothing is asked', async () => {
    const before = await closedBefore();
    await sql(`update platform.tenants set status = 'active', closed_at = null where id = $1`, [
      before.id,
    ]);
    expect(await hourly(before.id)).toMatchObject({ detail: { waiting: 0 } });
    const { id, sub } = await closedBefore();
    // The row is held by who opens it: the hour waits for it, and finds it open.
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      await c.query(
        `update platform.tenants set status = 'active', closed_at = null where id = $1::uuid`,
        [id],
      );
      const [me] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
      const hour = hourly(id);
      await waiterFor(me?.pid as number);
      await c.query('commit');
      await hour;
    });
    expect(asked).toEqual([]);
    expect([ends(before.sub), ends(sub)]).toEqual([false, false]);
    expect([...(await notes(before.id)), ...(await notes(id))]).toEqual([]);
  });

  it('one whose deletion is past its line is left to that', async () => {
    const { id } = await closedBefore();
    await sql(
      `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor)
       values (gen_random_uuid(), $1, 'delete', 'running', '{"removalStartedAt":"2026-12-25T10:00:00.000Z"}')`,
      [id],
    );
    try {
      expect(await hourly(id)).toMatchObject({ detail: { waiting: 0 } });
      expect(asked).toEqual([]);
    } finally {
      await sql('delete from platform.tenant_operations where tenant_id = $1', [id]);
    }
  });

  it('a deletion after the closing still cancels what is left of it', async () => {
    const id = await workspace();
    const sub = await buy(id);
    await close(id);
    await cancelTenantSubscriptions(id);
    expect(at(sub).status).toBe('canceled');
  });

  it('a workspace that is closed is not touched by the taking back', async () => {
    const id = await workspace();
    const sub = await buy(id);
    await close(id);
    expect(await goOnAfterOpening(id, [sub])).toMatchObject({ closed: true, takenBack: [] });
    expect(ends(sub)).toBe(true);
  });
});
