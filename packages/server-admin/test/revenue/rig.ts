// What the tests of this folder share: a Stripe stand-in per case, companies with a subscription,
// and paid invoices with their payment and charge, planted as Stripe holds them.
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { createStripeClient, type StripeClient } from '@erp/server';
import { type StripeMock, startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import {
  type InvoiceInput,
  invoiceOf,
  linesOf,
} from '../../../server/test/billing/revenue-stories/shapes.ts';

export const DAY = 24 * 3_600_000;
export const seconds = (at: Date): number => Math.floor(at.getTime() / 1000);

type StripeEvent = Awaited<ReturnType<StripeClient['events']['list']>>['data'][number];

/** One per test file; its ids are its own, so `cleanUp` removes only what the file stored. */
export function revenueRig() {
  const run = newId().replaceAll('-', '').slice(-10);
  let count = 0;
  let mock: StripeMock;
  const sid = (kind: string) => `${kind}_${run}n${++count}`;

  /** A new stand-in, its client, and the list `GET /v1/…` of every request that client makes. */
  async function start() {
    mock = await startStripeMock({ port: 0 });
    const stripe = createStripeClient({ mockUrl: mock.url });
    const calls: string[] = [];
    stripe.on('request', (r: { method: string; path: string }) =>
      calls.push(`${r.method} ${decodeURIComponent(r.path)}`),
    );
    return { mock, stripe, calls };
  }

  async function plant(objects: Record<string, unknown>): Promise<void> {
    const res = await fetch(`${mock.url}/mock/objects`, {
      method: 'POST',
      body: JSON.stringify(objects),
    });
    if (!res.ok) throw new Error(await res.text());
  }

  /** One more subscription of the workspace. */
  async function subscribe(tenantId: string, status = 'active', subscription = sid('sub')) {
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status)
         values ($1::uuid, 'testing', $2::uuid, $3, $4)`,
        [newId(), tenantId, subscription, status],
      ),
    );
    return subscription;
  }

  /** A workspace, with the person who signed up for it; without a subscription for null. */
  async function company(subscription: string | null = sid('sub'), status = 'active') {
    const { tenantId, subdomain } = await createTestTenant();
    const userId = newId();
    await withConn('migrator', 'platform', async (c) => {
      await c.query(
        'insert into auth.organization (id, name, slug, created_at) values ($1::uuid, $2, $2, now())',
        [tenantId, subdomain],
      );
      await c.query(
        `insert into platform.signups
           (id, email, user_id, company_name, subdomain, plan_key, seats, status, tenant_id, created_at)
         values ($1::uuid, 'r@example.test', $2::uuid, 'Revenue', $3, 'testing', 1, 'provisioned',
                 $4::uuid, '2020-01-01T00:00:00Z')`,
        [newId(), userId, `rev-${newId()}`, tenantId],
      );
    });
    if (subscription !== null) await subscribe(tenantId, status, subscription);
    return { tenantId, userId, subscription: subscription ?? '' };
  }

  /** An event at Stripe that no webhook received. */
  async function happened(type: string, object: { id: string }, at: Date): Promise<StripeEvent> {
    const event = { id: sid('evt'), object: 'event', type, created: seconds(at), data: { object } };
    await plant({ events: [event] });
    return event as unknown as StripeEvent;
  }

  /** An invoice paid at `at`, with its payment and charge, and its event. */
  async function paid(subscription: string, at: Date, input: Partial<InvoiceInput> = {}) {
    const id = sid('in');
    const period = { from: at.toISOString(), to: new Date(at.getTime() + 30 * DAY).toISOString() };
    const full: InvoiceInput = {
      id,
      subscription,
      currency: 'eur',
      lines: [{ id: sid('il'), what: 'Seats', amount: 3000, period }],
      total: 3000,
      net: 3000,
      paid: 3000,
      paidAt: at.toISOString(),
      ...input,
    };
    const invoice = invoiceOf(full);
    const charge = { id: sid('ch'), created: seconds(at), payment_intent: sid('pi') };
    await plant({
      invoices: [invoice],
      lines: linesOf(full),
      charges: [charge],
      invoice_payments: [
        {
          id: sid('inpay'),
          created: seconds(at),
          invoice: id,
          status: 'paid',
          payment: { type: 'payment_intent', payment_intent: charge.payment_intent },
        },
      ],
    });
    return { id, charge, event: await happened('invoice.paid', invoice, at) };
  }

  /** The stored rows of an object: source, amount, company and person. */
  async function rowsOf(...sourceIds: string[]) {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select source, amount_minor::int as amount, tenant_id::text as tenant, user_id::text as person
           from platform.revenue_entries where source_id = any($1::text[]) order by source, line`,
        [sourceIds],
      ),
    );
    return rows as {
      source: string;
      amount: number;
      tenant: string | null;
      person: string | null;
    }[];
  }

  return {
    run,
    sid,
    start,
    stop: () => mock.close(),
    plant,
    subscribe,
    company,
    happened,
    paid,
    rowsOf,
    amounts: async (...ids: string[]) => (await rowsOf(...ids)).map((r) => r.amount),
    cleanUp: () =>
      withConn('migrator', 'platform', (c) =>
        c.query('delete from platform.revenue_entries where source_id like $1', [`%\\_${run}n%`]),
      ),
  };
}
