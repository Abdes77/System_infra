/**
 * The rig of the tests of this folder (track TADY, contract section 14): the Stripe stand-in with
 * the product's client, one clock for both, and tenants that can be charged. Each file makes its
 * own rig: customers, plan and tenants have random ids, so two files never meet in the database.
 */
import {
  type Actor,
  commitChange,
  getTenantDb,
  OUTBOX_SOURCE,
  type OutboxEvent,
  platformApi,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, grantTenantFeature, withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import type Stripe from 'stripe';
import { signature, startStripeMock } from '../../../../../tools/stripe-mock/server.mjs';
import {
  type FundingRow,
  ledgerOf,
  lockFunding,
  readFunding,
  saveFunding,
} from '../../../src/advertising/funds/book.ts';
import {
  type ChargeRow,
  chargeOf,
  insertCharge,
  monthOf,
  type NewCharge,
  saveCharge,
} from '../../../src/advertising/funds/charges.ts';
import {
  changeFunds,
  FUNDS_FEATURE,
  type FundsDeps,
  type FundsPoint,
  fundsActor,
} from '../../../src/advertising/funds/deps.ts';
import { setFeeOverride } from '../../../src/advertising/funds/fee.ts';
import { ensureInvoice } from '../../../src/advertising/funds/invoice.ts';
import { FUNDS_JOB, runFunds } from '../../../src/advertising/funds/job.ts';
import type { RefundRow } from '../../../src/advertising/funds/refund-rows.ts';
import { refundsOf } from '../../../src/advertising/funds/refund-rows.ts';
import { bookSpend } from '../../../src/advertising/funds/spend.ts';
import { syncInvoice } from '../../../src/advertising/funds/sync.ts';
import { createAuth, findOrCreateUser, provisionOrganization } from '../../../src/auth/index.ts';
import { createStripeClient, subscriptionFields } from '../../../src/billing/index.ts';
import { saveSubscription } from '../../../src/billing/store.ts';
import { type RenderRow, renderWithAccess } from '../../../src/notifications/render.ts';
import { testApp } from '../../../src/testing.ts';
import { APP_HOST, seedPlan, unique } from '../../request-path/support.ts';

/** Where every rig's clock starts: 22 days of December are left, today included. */
export const START = new Date('2026-12-10T12:00:00Z');
/** An address the stand-in can work out tax for. */
export const SWEDEN = { country: 'SE', postal_code: '111 51', city: 'Stockholm', line1: 'Gatan 1' };

export interface FundsTenantOptions {
  /** Where the saved card stands; `none`: there is no card and no subscription. */
  card?: 'customer' | 'subscription' | 'none';
  /** Null: the customer has none, so an invoice cannot be finalised. */
  address?: Stripe.AddressParam | null;
  /** The tenant's own fee; null: none is set, so nothing can be charged. */
  feeBp?: number | null;
  /** The currency its funding row starts with. */
  currency?: string;
}

export interface FundsTenant {
  tenantId: string;
  db: TenantDb;
  /** Its one member, the owner. */
  userId: string;
  /** The member as the author of a change. */
  actor(): Actor;
  /** Its Stripe customer, on the organization row. */
  customer: string;
  /** The saved card; null without one. */
  card: string | null;
  currency: string;
}

/** The stand-in's maps that its invoicing and money-back parts add to the server's. */
type AddedState = Record<'invoiceLines' | 'creditNotes', Map<string, unknown>>;
type Mock = Awaited<ReturnType<typeof startStripeMock>>;
const stateOf = (mock: Mock) => mock.state as Mock['state'] & AddedState;

export interface FundsRig {
  mock: Mock;
  stripe: Stripe;
  /** A plan of this file alone; it has no fee. */
  planKey: string;
  now(): Date;
  /** Sets the time of the code under test and of the stand-in, in whole seconds. */
  setClock(at: Date | string): Promise<void>;
  advance(seconds: number): Promise<void>;
  /** The dependencies of a call; `at` is told of every point (`crashAt`, `whileAt`). */
  deps(at?: FundsDeps['at']): FundsDeps;
  /** A control route of the stand-in, for example `/mock/customers/<id>/cards/remove`. */
  control<T = unknown>(path: string, body?: unknown): Promise<T>;
  tenant(options?: FundsTenantOptions): Promise<FundsTenant>;
  /** Signs an event and posts it to the webhook of the whole app; the status of the answer. */
  deliver(event: unknown): Promise<number>;
  /** What the app is given; a test may put another client here and must put `stripe` back. */
  appDeps: FundsDeps;
  close(): Promise<void>;
}

/** `webhooks`: every event of the stand-in goes to the webhook of the whole app, as Stripe sends it. */
export async function fundsRig({ webhooks = false } = {}): Promise<FundsRig> {
  const post = async (payload: string, headers: Record<string, string>) => {
    const url = `https://${APP_HOST}/api/auth/stripe/webhook`;
    const { status } = await app.fetch(
      new Request(url, { method: 'POST', headers, body: payload }),
    );
    return { status };
  };
  const mock = await startStripeMock({ port: 0, ...(webhooks && { deliver: post }) });
  const stripe = createStripeClient({ mockUrl: mock.url });
  const planKey = await seedPlan(['core']);
  let time = START;
  const appDeps: FundsDeps = { stripe, webhookSecret: mock.secret, now: () => new Date(time) };
  const app = testApp({ auth: createAuth({ billing: appDeps }) });

  async function control<T>(path: string, body: unknown = {}): Promise<T> {
    const res = await fetch(`${mock.url}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`stand-in: ${path} answered ${res.status}: ${await res.text()}`);
    return (await res.json()) as T;
  }
  async function setClock(at: Date | string): Promise<void> {
    const next = new Date(at);
    // Stripe counts whole seconds: with a part of one the two clocks would differ.
    if (next.getTime() % 1000 !== 0) throw new Error('fundsRig: the clock takes whole seconds');
    await control('/mock/clock', { now: next.getTime() / 1000 });
    time = next;
  }

  /** A paid subscription of the customer, known to the platform as the tenant's. */
  async function subscribe(tenantId: string, customer: string): Promise<void> {
    const price = await control<Stripe.Price>('/mock/prices', {
      lookup_key: unique('funds'),
      unit_amount: 1_000,
    });
    const { id } = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer,
      line_items: [{ price: price.id, quantity: 1 }],
      success_url: 'https://app.erp.test/done',
      cancel_url: 'https://app.erp.test/cancel',
    });
    const paid = await fetch(`${mock.url}/checkout/${id}/pay`, {
      method: 'POST',
      redirect: 'manual',
    });
    if (paid.status >= 400) throw new Error(`fundsRig: paying answered ${paid.status}`);
    const { subscription } = await stripe.checkout.sessions.retrieve(id);
    const fields = subscriptionFields(await stripe.subscriptions.retrieve(String(subscription)));
    if (!(await saveSubscription(tenantId, planKey, fields))) {
      throw new Error('fundsRig: the subscription was not saved');
    }
  }

  async function tenant(options: FundsTenantOptions = {}): Promise<FundsTenant> {
    const { card = 'customer', address = SWEDEN, feeBp = 1_500, currency = 'EUR' } = options;
    const { tenantId, host } = await createTestTenant({ planKey });
    const userId = await findOrCreateUser(`${unique('funds')}@example.test`);
    await provisionOrganization(tenantId, 'Funds test', userId, undefined, host);
    const customer = (await stripe.customers.create({ ...(address && { address }) })).id;
    await setCustomer(tenantId, customer);
    await grantTenantFeature(tenantId, FUNDS_FEATURE);
    if (card === 'subscription') await subscribe(tenantId, customer);
    const saved =
      card === 'none'
        ? null
        : await control<Stripe.PaymentMethod>(`/mock/customers/${customer}/cards`, {
            default: card,
          });
    const db = getTenantDb(tenantId);
    if (feeBp !== null) {
      await setFeeOverride(db, { userId: null, staffId: newId(), requestId: newId() }, feeBp);
    }
    await change(db, async (tx) => {
      await lockFunding(tx);
      await saveFunding(tx, { currency });
    });
    return {
      tenantId,
      db,
      userId,
      actor: () => ({ userId, staffId: null, requestId: newId() }),
      customer,
      card: saved?.id ?? null,
      currency,
    };
  }

  await setClock(START);
  return {
    mock,
    stripe,
    planKey,
    now: () => new Date(time),
    setClock,
    advance: (seconds) => setClock(new Date(time.getTime() + seconds * 1000)),
    deps: (at) => ({
      stripe,
      webhookSecret: mock.secret,
      now: () => new Date(time),
      ...(at && { at }),
    }),
    control,
    tenant,
    deliver: async (event) => {
      const payload = JSON.stringify(event);
      const headers = {
        'content-type': 'application/json',
        'stripe-signature': signature(payload, mock.secret),
      };
      return (await post(payload, headers)).status;
    },
    appDeps,
    close: () => mock.close(),
  };
}

/** Puts a Stripe customer (null: none) on the tenant's organization row. */
export async function setCustomer(tenantId: string, customer: string | null): Promise<void> {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query(
      `update auth.organization set stripe_customer_id = $2 where id = $1::uuid returning 1 as set`,
      [tenantId, customer],
    ),
  );
  if (rows.length !== 1) throw new Error('setCustomer: the tenant has no organization');
}

/** One committed change of the tenant by the system, as the code under test makes it. */
export const change = <T>(
  db: TenantDb,
  apply: (tx: TenantWriteTx) => Promise<T>,
  events?: (result: T) => OutboxEvent[],
): Promise<T> =>
  changeFunds(db, fundsActor(), {
    action: 'advertising.funds.test',
    apply,
    ...(events && { events }),
  });

/** The events of this track the tenant wrote, without those of its set-up, in the order written. */
export async function eventsOf(
  tenantId: string,
): Promise<{ topic: string; payload: Record<string, unknown> }[]> {
  const rows = await getTenantDb(tenantId, 'admin').read((tx) =>
    tx.query<{ topic: string; payload: Record<string, unknown> }>(
      `select topic, payload from ${OUTBOX_SOURCE} o
        where tenant_id = $1::uuid and topic like 'advertising.funds.%'
          and topic <> 'advertising.funds.updated'
        order by id`,
      [tenantId],
    ),
  );
  return rows;
}

/** What `crashAt` throws. */
export class Crash extends Error {
  constructor(point: FundsPoint) {
    super(`the process died at ${point}`);
    this.name = 'Crash';
  }
}

/** The process dies at this point; call the function again with `deps()` to go on. */
export const crashAt =
  (point: FundsPoint): FundsDeps['at'] =>
  (reached) => {
    if (reached === point) throw new Crash(point);
  };

/**
 * A race: runs `first` until it reaches `point` the first time, runs `second` to its end while
 * `first` waits there, then lets `first` go on. Answers both. Fails at once when `first` ends
 * without having been at the point.
 */
export async function whileAt<A, B>(
  point: FundsPoint,
  first: (at: NonNullable<FundsDeps['at']>) => Promise<A>,
  second: () => Promise<B>,
): Promise<[A, B]> {
  let arrive = () => {};
  const arrived = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  let go = () => {};
  const released = new Promise<void>((resolve) => {
    go = resolve;
  });
  const running = first(async (reached) => {
    if (reached !== point) return;
    arrive();
    await released;
  });
  const missed = running.then(() => {
    throw new Error(`whileAt: the first call never was at ${point}`);
  });
  await Promise.race([arrived, missed]);
  let answer: B;
  try {
    answer = await second();
  } finally {
    go();
  }
  return [await running, answer];
}

/** The moment a claim ends when its attempt never does (contract section 6). */
const LEASE_MS = 10 * 60_000;

/** Claims a charge for one try, as an attempt does before it calls Stripe; answers its row. */
export async function claim(db: TenantDb, chargeId: string, now: Date): Promise<ChargeRow> {
  return change(db, async (tx) => {
    await lockFunding(tx);
    const { tries } = await chargeOf(tx, chargeId);
    const leaseUntil = new Date(now.getTime() + LEASE_MS);
    await saveCharge(tx, chargeId, { tries: tries + 1, leaseUntil });
    return chargeOf(tx, chargeId);
  });
}

/** A charge of the tenant, by default a `first` one for this month, due at once and not tried yet. */
export async function dueCharge(
  { db, currency }: Pick<FundsTenant, 'db' | 'currency'>,
  now: Date,
  more: Partial<NewCharge> = {},
): Promise<ChargeRow> {
  const month = more.month ?? monthOf(now);
  const made = await change(
    db,
    (tx) =>
      insertCharge(
        tx,
        {
          purpose: 'first',
          month,
          throughMonth: month,
          budgetMinor: 100_000,
          mediaMinor: 100_000,
          feeBp: 1_500,
          currency,
          ...more,
        },
        now,
      ),
    ({ events }) => events,
  );
  return made.charge;
}

/** The same, claimed for its first try. */
export async function claimedCharge(
  tenant: Pick<FundsTenant, 'db' | 'currency'>,
  now: Date,
  more: Partial<NewCharge> = {},
): Promise<ChargeRow> {
  return claim(tenant.db, (await dueCharge(tenant, now, more)).id, now);
}

/**
 * A tenant that can be charged by itself: its owner agreed to 1,000.00 a month and 15%, is the one
 * administrator, and gets notifications.
 */
export async function agreedTenant(
  rig: FundsRig,
  options: FundsTenantOptions = {},
): Promise<FundsTenant> {
  const tenant = await rig.tenant(options);
  await grantTenantFeature(tenant.tenantId, 'notifications.inbox');
  await setAdmin(tenant.tenantId, tenant.userId);
  await fund(tenant.db, {
    renew: true,
    agreedAt: rig.now(),
    agreedBy: tenant.userId,
    agreedFeeBp: 1_500,
    agreedBudgetMinor: 100_000,
  });
  return tenant;
}

/** Makes this member the one `tenantAdmins` answers: no role of these tenants manages members. */
export async function setAdmin(tenantId: string, userId: string): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, billing_user_id) values ($1::uuid, $2::uuid)
        on conflict (tenant_id) do update set billing_user_id = excluded.billing_user_id`,
      [tenantId, userId],
    ),
  );
}

/** A stored notification, with the title and body its reader gets. */
export interface Message {
  kind: string;
  userId: string;
  subject: unknown;
  key: string;
  title: string;
  body: string | null;
}

/** The notifications of the tenant in the order written. */
export async function messagesOf(db: TenantDb): Promise<Message[]> {
  const rows = await db.read((tx) =>
    tx.query<{ kind: string; userId: string; subject: unknown; text: unknown; key: string }>(
      `select kind, user_id as "userId", subject, text, dedupe_key as key
        from tenant.notifications where tenant_id = $1::uuid order by id`,
      [db.tenantId],
    ),
  );
  return rows.map(({ kind, userId, subject, text, key }) => {
    const row = { kind, actorUserId: null, typeId: null, recordId: null, subject, text };
    const { title, body } = renderWithAccess(row as RenderRow, undefined, 'en', new Map());
    return { kind, userId, subject, key, title, body };
  });
}

/** Takes the feature key away again. */
export async function switchOff({ tenantId }: FundsTenant): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides set features = features || $2::jsonb
        where tenant_id = $1::uuid`,
      [tenantId, JSON.stringify({ [FUNDS_FEATURE]: false })],
    ),
  );
}

type Call = (...args: unknown[]) => Promise<unknown>;

/**
 * The client with one method (`invoices.pay`) replaced: `around` is given the real call and what
 * the code passed, so it can do something before or after it, change it, or fail in its place.
 */
export function withCall(
  stripe: Stripe,
  path: `${string}.${string}`,
  around: (call: Call, args: unknown[]) => Promise<unknown>,
): Stripe {
  const [resource, method] = path.split('.');
  return new Proxy(stripe, {
    get(client, name) {
      const value = Reflect.get(client, name);
      if (name !== resource) return value;
      return new Proxy(value, {
        get(target, member) {
          const real = Reflect.get(target, member);
          if (member !== method) return typeof real === 'function' ? real.bind(target) : real;
          return (...args: unknown[]) => around((...given) => real.apply(target, given), args);
        },
      });
    },
  });
}

/**
 * The client whose lists of this kind (`refunds.list`) are read as usual, with `before` run just
 * before Stripe is asked and `after` before the code gets the answer.
 */
export const aroundList = (
  stripe: Stripe,
  path: `${string}.list`,
  { before, after }: { before?: () => Promise<unknown>; after?: () => Promise<unknown> },
): Stripe => {
  // `for await` takes the list itself, so what stands in for it is no promise.
  async function* listed(call: Call, args: unknown[]) {
    await before?.();
    const { data } = (await call(...args)) as { data: unknown[] };
    await after?.();
    yield* data;
  }
  return withCall(stripe, path, listed as never);
};

/** What Stripe has of a customer's invoices now, oldest first, with their lines and payments. */
export async function invoicesAt(stripe: Stripe, customer: string) {
  const { data } = await stripe.invoices.list({ customer, limit: 100 });
  return Promise.all(
    data.reverse().map(async (invoice) => ({
      id: invoice.id,
      status: invoice.status,
      lines: invoice.lines.data.map((line) => [line.metadata.part, line.amount]),
      payments: (await stripe.invoicePayments.list({ invoice: invoice.id, status: 'paid' })).data
        .length,
    })),
  );
}

/** Sets members of the tenant's funding row, as `setBudget` does in its one transaction. */
export const fund = (db: TenantDb, patch: Partial<FundingRow>): Promise<void> =>
  change(db, async (tx) => {
    await lockFunding(tx);
    await saveFunding(tx, patch);
  });

/** Every charge of the tenant, oldest first. */
export async function chargesOf(db: TenantDb): Promise<ChargeRow[]> {
  const ids = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select id from tenant.ads_charges where tenant_id = $1::uuid order by id`,
      [db.tenantId],
    ),
  );
  return db.read((tx) => Promise.all(ids.map(({ id }) => chargeOf(tx, id))));
}

/** The rows of the tenant's ledger in the order written: kind, key, media, fee, tax, charge. */
export async function ledgerRows(db: TenantDb): Promise<unknown[][]> {
  const rows = await db.read((tx) =>
    tx.query(
      `select kind, source_key, media_minor::int, fee_minor::int, tax_minor::int, charge_id
        from tenant.ads_funds where tenant_id = $1::uuid order by id`,
      [db.tenantId],
    ),
  );
  return rows.map((row) => Object.values(row));
}

export async function fundingOf(db: TenantDb): Promise<FundingRow> {
  const funding = await db.read(readFunding);
  if (!funding) throw new Error('fundingOf: the tenant has no funding row');
  return funding;
}

/** What came in so far, by the tenant's ledger. */
export async function receivedOf(db: TenantDb): Promise<[media: number, fee: number, tax: number]> {
  const { receivedMinor, feeMinor, taxMinor } = await db.read(ledgerOf);
  return [receivedMinor, feeMinor, taxMinor];
}

/** The context the runner gives a run of the job for this tenant. */
export function jobContext(db: TenantDb, signal = new AbortController().signal): JobContext {
  return {
    job: FUNDS_JOB,
    tenantId: db.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal,
    remainingMs: () => 20_000,
    db,
    actor: fundsActor(),
    idempotencyKey: `${FUNDS_JOB}:${newId()}`,
    commit: (one) => commitChange(db, one),
  };
}

/**
 * The job, with its continuations: tells Stripe of the voids, books what was paid, tries what is due
 * and renews. `deps.now` must be past the lease of a try that died.
 */
export async function finishCharges(db: TenantDb, deps: FundsDeps): Promise<void> {
  for (let runs = 0; runs < 50; runs += 1) {
    if (!(await runFunds(jobContext(db), deps))) return;
  }
  throw new Error('finishCharges: the job never ends');
}

/** How many invoices of the customer can be paid at Stripe at this moment. */
export function payableNow({ mock }: FundsRig, customer: string): number {
  const invoices = [...mock.state.invoices.values()] as { customer: string; status: string }[];
  return invoices.filter((one) => one.customer === customer && one.status === 'open').length;
}

// ---- Refunds ----

/** The day before `START`, for what is spent before a stop. */
const SPENT_DAY = '2026-12-09';

/** Books `spendMinor` as the whole spending of one account on one day. */
export const spend = (db: TenantDb, spendMinor: number, accountId = 'act_1'): Promise<void> =>
  change(db, (tx) => bookSpend(tx, { accountId, day: SPENT_DAY, spendMinor, currency: 'EUR' }));

export interface PaidCharge {
  chargeId: string;
  invoiceId: string;
}

/** Charges the tenant this media with 15% and has it paid on Stripe's page and booked. */
export async function payCharge(
  rig: FundsRig,
  tenant: FundsTenant,
  mediaMinor: number,
  more: Partial<NewCharge> = {},
): Promise<PaidCharge> {
  const { db } = tenant;
  const charge = await claimedCharge(tenant, rig.now(), { mediaMinor, ...more });
  const invoice = (await ensureInvoice(db, charge, rig.deps())) as Stripe.Invoice;
  if (invoice.status === 'open') await rig.control(`/mock/invoices/${invoice.id}/pay`);
  await syncInvoice(invoice.id, rig.deps());
  return { chargeId: charge.id, invoiceId: invoice.id };
}

/**
 * Copies a paid charge so often, each copy with its own invoice, payment and `received` row, at the
 * stand-in and in the database: hundreds of them, without a call for each. Oldest first; every copy
 * is a second younger than the one before it and was read at `syncedAt`. What our own
 * refunds sent back of the charge by then is copied with it, in the order the code under test keeps:
 * the newest charge first. A refund of the dashboard or a dispute is not copied.
 */
export async function copyPaid(
  { mock }: FundsRig,
  { db }: Pick<FundsTenant, 'db'>,
  { chargeId, invoiceId }: PaidCharge,
  times: number,
  syncedAt: Date,
): Promise<PaidCharge[]> {
  const { invoices, invoiceLines, invoicePayments, creditNotes, refunds } = stateOf(mock);
  const mine: (readonly [Map<string, unknown>, unknown])[] = [
    invoices,
    invoiceLines,
    invoicePayments,
  ].map((map) => {
    const entry = [...map].find((one) => JSON.stringify(one).includes(invoiceId));
    if (!entry) throw new Error('copyPaid: the stand-in does not have the invoice');
    return [map, entry];
  });
  const back = await db.read(async (tx) => {
    const rowsOf = (table: 'ads_refunds' | 'ads_funds', where: string) =>
      tx.query<{ row: { id: string; stripe_refund_id?: string } }>(
        `select to_jsonb(t) as row from tenant.${table} t
          where t.tenant_id = $1::uuid and t.charge_id = $2::uuid and ${where} order by t.id`,
        [tx.tenantId, chargeId],
      );
    return {
      ads_refunds: (await rowsOf('ads_refunds', 'true')).map(({ row }) => row),
      ads_funds: (await rowsOf('ads_funds', "t.kind = 'refunded'")).map(({ row }) => row),
    };
  });
  for (const entry of creditNotes) {
    if (JSON.stringify(entry).includes(invoiceId)) mine.push([creditNotes, entry]);
  }
  for (const { stripe_refund_id: id } of back.ads_refunds) {
    if (id) mine.push([refunds, [id, refunds.get(id)]]);
  }
  const backRows = [...back.ads_refunds, ...back.ads_funds];
  const backIds = Array.from({ length: times * backRows.length }, () => newId());
  const copies = Array.from({ length: times }, (_, n) => {
    const id = newId();
    const ids = new Map([[chargeId, id]]);
    for (const [at, row] of backRows.entries()) {
      ids.set(row.id, backIds[(times - 1 - n) * backRows.length + at] as string);
    }
    const named = (text: string) =>
      [...ids].reduce(
        (now, [from, to]) => now.replaceAll(from, to),
        text.replace(/\b(?:in|il|ii|inpay|pi|ch|txn|re|cn|cnli)_\w+/g, `$&x${n}`),
      );
    const again = <T>(value: T) => JSON.parse(named(JSON.stringify(value))) as T;
    for (const [map, entry] of mine) map.set(...(again(entry) as [string, unknown]));
    return { chargeId: id, invoiceId: named(invoiceId), back: again(back) };
  });
  const ids = copies.map((copy) => copy.chargeId);
  const invoiceIds = copies.map((copy) => copy.invoiceId);
  await change(db, async (tx) => {
    await lockFunding(tx);
    await tx.query(
      `insert into tenant.ads_charges (tenant_id, id, purpose, period, through_month, budget_minor,
          media_minor, fee_minor, fee_bp, tax_minor, currency, stripe_invoice_id, state, tries,
          created_at, paid_at, synced_at)
        select c.tenant_id, n.id, 'raise', left(c.period, 7) || '#' || (n.nr + 1), c.through_month,
          c.budget_minor, c.media_minor, c.fee_minor, c.fee_bp, c.tax_minor, c.currency,
          n.invoice_id, 'paid', 1, c.created_at + n.nr * interval '1 second',
          c.paid_at + n.nr * interval '1 second', $5::timestamptz
        from tenant.ads_charges c, unnest($3::uuid[], $4::text[]) with ordinality n(id, invoice_id, nr)
        where c.tenant_id = $1::uuid and c.id = $2::uuid`,
      [tx.tenantId, chargeId, ids, invoiceIds, syncedAt.toISOString()],
    );
    const keys = ids.map(() => newId());
    await tx.query(
      `insert into tenant.ads_funds (tenant_id, id, source_key, kind, media_minor, fee_minor,
          tax_minor, currency, charge_id)
        select f.tenant_id, n.key, 'paid:' || n.invoice_id, f.kind, f.media_minor, f.fee_minor,
          f.tax_minor, f.currency, n.id
        from tenant.ads_funds f, unnest($3::uuid[], $4::uuid[], $5::text[]) n(key, id, invoice_id)
        where f.tenant_id = $1::uuid and f.charge_id = $2::uuid and f.kind = 'received'`,
      [tx.tenantId, chargeId, keys, ids, invoiceIds],
    );
    for (const table of ['ads_refunds', 'ads_funds'] as const) {
      await tx.query(
        `insert into tenant.${table}
          select t.* from jsonb_populate_recordset(null::tenant.${table}, $2::jsonb) t
            where t.tenant_id = $1::uuid`,
        [tx.tenantId, copies.flatMap((copy) => copy.back[table])],
      );
    }
  });
  return copies.map((copy) => ({ chargeId: copy.chargeId, invoiceId: copy.invoiceId }));
}

/** Collection has ended now, and what is left is due back. */
export const stop = (rig: FundsRig, db: TenantDb): Promise<void> =>
  fund(db, { renew: false, stoppedAt: rig.now(), refundAfter: rig.now() });

/**
 * A stopped tenant that paid one invoice for each media, oldest first, an hour apart, and spent
 * some of it. `credit`: customer credit it had before the first one.
 */
export async function stoppedTenant(
  rig: FundsRig,
  medias: number[],
  { spent = 0, credit = 0 }: { spent?: number; credit?: number } = {},
) {
  const tenant = await rig.tenant();
  const { db, customer } = tenant;
  if (credit > 0) {
    await rig.stripe.customers.createBalanceTransaction(customer, {
      amount: -credit,
      currency: 'eur',
    });
  }
  await fund(db, { renew: true, agreedBudgetMinor: 100_000, wantedMinor: 100_000 });
  const paid: PaidCharge[] = [];
  for (const mediaMinor of medias) {
    paid.push(await payCharge(rig, tenant, mediaMinor));
    await rig.advance(3_600);
  }
  if (spent > 0) await spend(db, spent);
  await stop(rig, db);
  return { ...tenant, paid };
}

/** Every refund row of the tenant, oldest first. */
export async function refundRows(db: TenantDb): Promise<RefundRow[]> {
  const charges = await chargesOf(db);
  const rows = await db.read((tx) => Promise.all(charges.map(({ id }) => refundsOf(tx, id))));
  return rows.flat().sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** What is left, by the tenant's ledger. */
export const leftOf = async (db: TenantDb): Promise<number> => (await db.read(ledgerOf)).leftMinor;

/**
 * What was left and what we carried after each change that wrote to the ledger, oldest first: all
 * that anybody else could ever read.
 */
export async function leftMoments(db: TenantDb): Promise<[left: number, absorbed: number][]> {
  const rows = await db.read((tx) =>
    tx.query<{ media: string; absorbed: string }>(
      `select sum(media_minor)::text as media,
          coalesce(sum(media_minor) filter (where kind = 'absorbed'), 0)::text as absorbed
        from tenant.ads_funds where tenant_id = $1::uuid group by xmin::text order by min(id::text)`,
      [db.tenantId],
    ),
  );
  let left = 0;
  let absorbed = 0;
  return rows.map((row) => {
    left += Number(row.media);
    absorbed += Number(row.absorbed);
    return [left, absorbed];
  });
}

/** By invoice, what went back or is on its way: by our ledger, and by the stand-in's own. */
export async function wentBack(rig: FundsRig, { db, customer }: FundsTenant) {
  const rows = await db.read((tx) =>
    tx.query<{ id: string; minor: string }>(
      `select c.stripe_invoice_id as id,
          -coalesce(sum(f.media_minor + f.fee_minor + f.tax_minor), 0)::bigint as minor
        from tenant.ads_charges c left join tenant.ads_funds f
          on f.tenant_id = c.tenant_id and f.charge_id = c.id and f.kind = 'refunded'
        where c.tenant_id = $1::uuid and c.stripe_invoice_id is not null group by c.id, 1 order by c.id`,
      [db.tenantId],
    ),
  );
  const answer = await fetch(`${rig.mock.url}/mock/ledger?customer=${customer}`);
  const { invoices } = (await answer.json()) as {
    invoices: { id: string; refundedMinor: number }[];
  };
  return {
    ours: rows.map(({ id, minor }) => [id, Number(minor)]),
    stripes: invoices.map(({ id, refundedMinor }) => [id, refundedMinor]),
  };
}

/** The refunds and credit notes the stand-in has for a customer, oldest first. */
export function moneyBackAt({ mock }: FundsRig, customer: string) {
  const mine = <T>(all: Map<string, unknown>): T[] =>
    ([...all.values()] as (T & { customer: string })[]).filter((one) => one.customer === customer);
  return {
    refunds: mine<Stripe.Refund>(mock.state.refunds),
    notes: mine<Stripe.CreditNote>(stateOf(mock).creditNotes),
  };
}

/** The billing state of a tenant as the platform works it out, by when its payment began to fail. */
export async function overdueSince({ tenantId }: { tenantId: string }, days: number | null) {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since)
       values ($1::uuid, now() - $2::int * interval '1 day')
       on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
      [tenantId, days],
    ),
  );
  return (await platformApi().billing_state(tenantId)).stage;
}

/** `deps` that count the questions about the account: the reads of the runtime and of billing. */
export function countingAccount(deps: FundsDeps) {
  const real = platformApi();
  const asked = { runtime: 0, billing: 0 };
  const platform = Object.assign(Object.create(real) as typeof real, {
    tenant_runtime: (id: string) => {
      asked.runtime += 1;
      return real.tenant_runtime(id);
    },
    billing_state: (id: string) => {
      asked.billing += 1;
      return real.billing_state(id);
    },
  });
  return { asked, deps: { ...deps, platform } };
}
