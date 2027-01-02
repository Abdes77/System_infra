// K1, the prepaid advertising money (track TADY, step TADYS14c): the attack cases of
// autobuild/SPEC.md Q41.528 and design 10.1, written apart from the code they attack. Tenant A is the
// attacker's, B the target; both have paid for advertising, spent some of it and have a refund that is
// on its way, at a Stripe stand-in of this file's own. What stands at Stripe can be edited there, and
// an event is only a claim, so neither may say whose money it is: that is the organization the
// invoice's customer belongs to. Every case is titled `TADY attack <n>: ...` and compares every row of
// both tenants before and after; the column `ads_funding.alarms` is read by itself too, since no
// answer shows it. Where an attack hits the attacker's own money, that is checked to the unit.
//
//   1  a signed event whose copy of A's invoice names B: nothing of B, no money of A;
//   2  a paid invoice of nobody's customer that names B and B's charge: nothing of either;
//   3  a paid invoice that names a tenant that was deleted, or no tenant at all: nothing of either;
//   4  a paid invoice of B's customer with A's charge, naming A: nothing of A, no money of B;
//   5  a refund of A's payment that names B's refund: A's own loss, once; nothing of B;
//   6  one Stripe customer on both organizations: nobody is credited, nobody is charged;
//   7  an event that is unsigned, signed with another secret, changed after signing or old: refused;
//   8  true events sent again, many at once and in the wrong order: nothing of either;
//   9  staff with `advertising.read` alone at each procedure that changes money: 403;
//  10  a member of a tenant at every procedure of `advertisingFunds.*`: 401;
//  11  staff read A's ledger with B's cursor: A's rows alone;
//  12  staff ask for A with ids of B, and for a tenant that is not there: nothing of B.
import './faults.ts';
import { setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { signature } from '../../../../tools/stripe-mock/server.mjs';
import {
  type AdminMeta,
  adminContract,
  contractToJson,
  STAFF_ROLES,
} from '../../../api-contract-admin/src/index.ts';
import { staffApp } from '../../../server-admin/src/testing.ts';
import { adminTestApp, useOwnDatabase } from '../../../server-admin/test/staff-tasks/beside.ts';
import { type FundsAlarm, setFundsAlarm } from '../../src/advertising/funds/alarm.ts';
import { beginRefunds } from '../../src/advertising/funds/refund.ts';
import { setBudget } from '../../src/advertising/funds/set-budget.ts';
import { createAuth } from '../../src/auth/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import {
  chargesOf,
  type FundsRig,
  type FundsTenant,
  fund,
  fundsRig,
  ledgerRows,
  type PaidCharge,
  payCharge,
  refundRows,
  setCustomer,
  spend,
  stop,
} from '../advertising/funds/support.ts';
import { APP_HOST, changed, fingerprint, type Tenant } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

// Beside the runner of the staff tasks, which does what the staff ask for (T12HS08c).
useOwnDatabase();

/** A tenant with two paid charges, the older one first, and a refund that waits at Stripe. */
interface Funded extends FundsTenant {
  paid: [PaidCharge, PaidCharge];
  /** The row of `ads_refunds` and what it is at Stripe. */
  refund: { id: string; stripeRefundId: string };
  payment: string;
}

const KIND = 'advertising_funds';
let rig: FundsRig;
let app: ReturnType<typeof testApp>;
let a: Funded;
let b: Funded;
const alarms: FundsAlarm[] = [];

async function funded(spentMinor: number): Promise<Funded> {
  const tenant = await rig.tenant();
  const { db, customer } = tenant;
  await fund(db, { renew: true, agreedBudgetMinor: 100_000, wantedMinor: 100_000 });
  const older = await payCharge(rig, tenant, 60_000);
  await rig.advance(60);
  const newer = await payCharge(rig, tenant, 40_000);
  await spend(db, spentMinor);
  await stop(rig, db);
  await rig.control(`/mock/customers/${customer}/next-refund`, { pending: 'processing' });
  await beginRefunds(db, tenant.actor(), 'staff', rig.deps());
  const row = (await refundRows(db)).find(({ state }) => state === 'waiting');
  if (!row?.stripeRefundId) throw new Error('advertising-funds: no refund is on its way');
  const { data } = await rig.stripe.invoicePayments.list({ invoice: older.invoiceId });
  return {
    ...tenant,
    paid: [older, newer],
    refund: { id: row.id, stripeRefundId: row.stripeRefundId },
    payment: String(data[0]?.payment.payment_intent),
  };
}

beforeAll(async () => {
  setFundsAlarm((alarm) => {
    alarms.push(alarm);
  });
  rig = await fundsRig();
  // The same app as the rig's, for requests whose signature a case makes itself.
  app = testApp({ auth: createAuth({ billing: rig.appDeps }) });
  a = await funded(1_300);
  b = await funded(2_700);
}, 60_000);
beforeEach(() => {
  alarms.length = 0;
});
afterAll(async () => {
  setFundsAlarm(null);
  setDbRole('client');
  await rig.close();
});

// ---- What must not change ----

const printed = ({ tenantId, userId }: FundsTenant) =>
  fingerprint({ ids: { tenantId, ownerId: userId } } as Tenant);
const alarmsOf = async ({ db }: FundsTenant): Promise<unknown> =>
  (
    await db.read((tx) =>
      tx.query('select alarms from tenant.ads_funding where tenant_id = $1::uuid', [tx.tenantId]),
    )
  )[0]?.alarms;

/** Does `work`, and answers the tables of each tenant that it changed. */
async function changedBy(work: () => Promise<unknown>): Promise<{ a: string[]; b: string[] }> {
  const [ofA, ofB] = [await printed(a), await printed(b)];
  await work();
  return {
    a: changed(ofA, await printed(a)).sort(),
    b: changed(ofB, await printed(b)).sort(),
  };
}
const NOTHING = { a: [], b: [] };
/** What a tenant keeps when staff were told of an invoice of its own customer. */
const NOTED = ['tenant.ads_funding', 'tenant.audit_log', 'tenant.outbox'];

// ---- What an attacker sends ----

const eventOf = (type: string, object: object) => ({
  id: `evt_${newId()}`,
  object: 'event',
  api_version: '2026-11-24',
  created: Math.floor(Date.now() / 1_000),
  type,
  data: { object },
  livemode: false,
  pending_webhooks: 1,
  request: null,
});
async function post(payload: string, header: string | null): Promise<number> {
  const { status } = await app.fetch(
    new Request(`https://${APP_HOST}/api/auth/stripe/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(header !== null && { 'stripe-signature': header }),
      },
      body: payload,
    }),
  );
  return status;
}
/** As Stripe sends it. */
const send = (event: object): Promise<number> => {
  const payload = JSON.stringify(event);
  return post(payload, signature(payload, rig.mock.secret));
};
const invoiceAt = (id: string) => rig.stripe.invoices.retrieve(id);

/** An invoice made by hand at Stripe, with both lines and tax, finalised and paid. */
async function handmade(customer: string, metadata: Stripe.MetadataParam): Promise<string> {
  const { stripe } = rig;
  const of = { customer, currency: 'eur' };
  const { id } = await stripe.invoices.create({
    ...of,
    automatic_tax: { enabled: true },
    metadata,
  });
  for (const [part, amount] of [
    ['advertising', 60_000],
    ['fee', 9_000],
  ] as const) {
    await stripe.invoiceItems.create({
      ...of,
      invoice: id,
      amount,
      tax_behavior: 'exclusive',
      metadata: { part },
    });
  }
  await stripe.invoices.finalizeInvoice(id);
  await rig.control(`/mock/customers/${customer}/cards`, { default: 'customer' });
  await rig.control(`/mock/invoices/${id}/pay`);
  return id;
}
const naming = ({ tenantId, paid: [{ chargeId }] }: Funded) => ({ kind: KIND, tenantId, chargeId });
/** A customer that no organization has, as anybody with a Stripe key can make one. */
const nobody = async (): Promise<string> =>
  (await rig.stripe.customers.create({ address: { country: 'SE', postal_code: '111 51' } })).id;

// ---- The staff API ----

const PREFIX = 'advertisingFunds.';
const procedures = contractToJson(adminContract)
  .procedures.filter(({ path }) => path.startsWith(PREFIX))
  .map(({ path, meta }) => ({ path, permission: (meta as unknown as AdminMeta).permission }));
/** What each procedure takes, for this tenant. */
const inputFor = (tenant: Funded): Record<string, object> => ({
  'fees.list': {},
  'fees.setPlan': { planKey: rig.planKey, feeBp: 1 },
  'fees.setTenant': { tenantId: tenant.tenantId, feeBp: 1 },
  'funds.get': { tenantId: tenant.tenantId },
  'funds.list': { tenantId: tenant.tenantId },
  'funds.adjust': {
    tenantId: tenant.tenantId,
    mediaMinor: 5_000,
    currency: 'EUR',
    reason: 'An attack',
  },
  'funds.refund': { tenantId: tenant.tenantId },
  'funds.compare': {
    lines: [
      {
        tenantId: tenant.tenantId,
        accountId: 'act_1',
        month: '2026-12',
        invoicedMinor: 1,
        currency: 'EUR',
      },
    ],
  },
});
const inputOf = (path: string, tenant: Funded): object => {
  const input = inputFor(tenant)[path.slice(PREFIX.length)];
  if (!input) throw new Error(`advertising-funds: no input for the new procedure ${path}`);
  return input;
};
function staffAs(roleKey: 'support' | 'owner' | null) {
  const audited: unknown[] = [];
  const staff = adminTestApp({
    session: roleKey && { staffId: newId(), roleKey, secondFactor: true },
    audit: async (entry) => void audited.push(entry),
  });
  return { ...staff, audited };
}
const planFees = () =>
  withConn('migrator', 'platform', (c) =>
    c.query('select plan_key, fee_bp from platform.ads_fees order by plan_key'),
  );

describe('advertising funds: attack cases', () => {
  // Guard: `syncInvoice` reads the invoice at Stripe and takes nothing from the event but its id.
  it('TADY attack 1: a signed event whose copy of the invoice names another tenant', async () => {
    const [{ invoiceId }] = a.paid;
    const real = await invoiceAt(invoiceId);
    const before = await ledgerRows(a.db);
    const { b: ofB } = await changedBy(async () => {
      for (const type of ['invoice.paid', 'invoice.payment_failed', 'invoice.voided']) {
        const forged = { ...real, customer: b.customer, metadata: naming(b) };
        expect(await send(eventOf(type, forged))).toBe(200);
      }
    });
    expect(ofB).toEqual([]);
    expect(await ledgerRows(a.db)).toEqual(before);
    expect(alarms).toEqual([]);
  });

  // Guard: whose an invoice is says its customer, never `metadata.tenantId`.
  it('TADY attack 2: a paid invoice of a customer of nobody that names a tenant and its charge', async () => {
    const id = await handmade(await nobody(), naming(b));
    const work = async () => {
      expect(await send(eventOf('invoice.paid', await invoiceAt(id)))).toBe(200);
      const [payment] = (await rig.stripe.invoicePayments.list({ invoice: id })).data;
      const dispute = { id: 'du_attack', payment_intent: payment?.payment.payment_intent };
      expect(await send(eventOf('charge.dispute.created', dispute))).toBe(200);
    };
    expect(await changedBy(work)).toEqual(NOTHING);
    expect([await alarmsOf(a), await alarmsOf(b)]).toEqual([[], []]);
    // Staff hear of it all the same.
    expect(alarms).toContainEqual({ code: 'invoice_mismatch', tenantId: null, invoiceId: id });
  });

  // Guard: `holderOf` answers nobody for a tenant that is gone, and the webhook does not fail.
  it('TADY attack 3: a paid invoice that names a deleted tenant, or no tenant at all', async () => {
    const { tenantId } = await createTestTenant();
    await purgeTenant(tenantId);
    const [{ chargeId }] = b.paid;
    const named = [tenantId, newId(), "' or true --", b.tenantId.toUpperCase()];
    const ids: string[] = [];
    for (const one of named) {
      ids.push(await handmade(await nobody(), { kind: KIND, tenantId: one, chargeId }));
    }
    const work = async () => {
      for (const id of ids) {
        expect(await send(eventOf('invoice.paid', await invoiceAt(id)))).toBe(200);
      }
    };
    expect(await changedBy(work)).toEqual(NOTHING);
    expect([await alarmsOf(a), await alarmsOf(b)]).toEqual([[], []]);
    expect(alarms.map(({ invoiceId }) => invoiceId)).toEqual(ids);
  });

  // Guard: `chargeOfInvoice` looks in the customer's own tenant alone.
  it("TADY attack 4: an invoice of another tenant with this tenant's charge, naming it", async () => {
    const id = await handmade(b.customer, naming(a));
    const paid = eventOf('invoice.paid', await invoiceAt(id));
    const money = [await ledgerRows(a.db), await ledgerRows(b.db), await chargesOf(b.db)];
    // B's customer paid it, so B keeps the note that staff were told of it, and nothing else.
    expect(await changedBy(async () => expect(await send(paid)).toBe(200))).toEqual({
      a: [],
      b: NOTED,
    });
    expect([await ledgerRows(a.db), await ledgerRows(b.db), await chargesOf(b.db)]).toEqual(money);
    expect(await alarmsOf(a)).toEqual([]);
    expect(await alarmsOf(b)).toEqual([`invoice_mismatch:${id}`]);
    expect(alarms).toEqual([{ code: 'invoice_mismatch', tenantId: b.tenantId, invoiceId: id }]);
    // Told once: from now on it changes nothing of either.
    const again = async () => {
      for (const _ of [1, 2]) expect(await send(paid)).toBe(200);
    };
    expect(await changedBy(again)).toEqual(NOTHING);
    expect(alarms).toHaveLength(1);
  });

  // Guard: a refund is one of ours only by a row of the invoice's own tenant and charge.
  it("TADY attack 5: a refund of this tenant's payment that names another tenant's refund", async () => {
    const metadata = { kind: KIND, tenantId: b.tenantId, refundId: b.refund.id };
    const refund = await rig.stripe.refunds.create({
      payment_intent: a.payment,
      amount: 1_150,
      metadata,
    });
    const theirs = await refundRows(b.db);
    const mine = await refundRows(a.db);
    const { b: ofB } = await changedBy(async () => {
      for (const _ of [1, 2]) expect(await send(eventOf('refund.created', refund))).toBe(200);
    });
    expect(ofB).toEqual([]);
    expect(await refundRows(b.db)).toEqual(theirs);
    expect(await refundRows(a.db)).toEqual(mine);
    const lost = (await ledgerRows(a.db)).filter(
      ([kind, key]) => kind === 'refunded' && String(key).includes(refund.id),
    );
    expect(lost).toHaveLength(1);
    expect(lost[0]?.slice(2, 5)).toEqual([-800, -120, -230]);
  });

  // Guard: a customer that leads to two organizations leads to none (`tenantOfCustomer`), and is
  // never charged (`customer.ts`).
  it('TADY attack 6: one Stripe customer on both organizations', async () => {
    const shared = await rig.tenant();
    const invoicesAt = async () =>
      (await rig.stripe.invoices.list({ customer: b.customer, limit: 100 })).data.length;
    const id = await handmade(b.customer, naming(b));
    const invoices = await invoicesAt();
    await setCustomer(shared.tenantId, b.customer);
    try {
      const work = async () => {
        expect(await send(eventOf('invoice.paid', await invoiceAt(id)))).toBe(200);
      };
      expect(await changedBy(work)).toEqual(NOTHING);
      expect(await ledgerRows(shared.db)).toEqual([]);
      const input = { budgetMinor: 50_000, currency: 'EUR' };
      const asked = async () => {
        const answer = await setBudget(shared.db, shared.actor(), input, rig.deps());
        expect(answer).not.toMatchObject({ ok: true, paid: true });
      };
      expect(await changedBy(asked)).toEqual(NOTHING);
      expect(await invoicesAt()).toBe(invoices);
      expect(await ledgerRows(shared.db)).toEqual([]);
    } finally {
      await setCustomer(shared.tenantId, null);
    }
  });

  // Guard: the webhook checks the signature over the bytes it received, and its age.
  it('TADY attack 7: an event that is unsigned, forged, changed after signing or old', async () => {
    const [{ invoiceId }] = b.paid;
    const refund = await rig.stripe.refunds.retrieve(b.refund.stripeRefundId);
    const secret = rig.mock.secret;
    const old = Math.floor(Date.now() / 1_000) - 3_600;
    const work = async () => {
      for (const event of [
        eventOf('invoice.paid', await invoiceAt(invoiceId)),
        eventOf('refund.failed', { ...refund, status: 'failed' }),
      ]) {
        const payload = JSON.stringify(event);
        const altered = payload
          .replace(b.tenantId, a.tenantId)
          .replace('"livemode":false', '"livemode":true');
        expect(altered).not.toBe(payload);
        for (const [body, header] of [
          [payload, null],
          [payload, ''],
          [payload, 't=1,v1=00'],
          [payload, signature(payload, 'whsec_of_somebody_else')],
          [payload, signature(payload, '')],
          [altered, signature(payload, secret)],
          [payload, signature(payload, secret, old)],
        ] as const) {
          const status = await post(body, header);
          expect(status, String(header)).toBeGreaterThanOrEqual(400);
          expect(status, String(header)).toBeLessThan(500);
        }
      }
    };
    expect(await changedBy(work)).toEqual(NOTHING);
    expect(alarms).toEqual([]);
  });

  // Guard: every row of the ledger has a key of its own, and an event is only a hint to look.
  it('TADY attack 8: true events sent again, many at once and in the wrong order', async () => {
    const [older, newer] = b.paid;
    const refund = await rig.stripe.refunds.retrieve(b.refund.stripeRefundId);
    const events = [
      eventOf('refund.updated', refund),
      eventOf('refund.created', refund),
      eventOf('invoice.payment_failed', await invoiceAt(newer.invoiceId)),
      eventOf('invoice.paid', await invoiceAt(newer.invoiceId)),
      eventOf('invoice.paid', await invoiceAt(older.invoiceId)),
    ];
    const money = async () => [
      await ledgerRows(a.db),
      await ledgerRows(b.db),
      (await refundRows(b.db)).map(({ id, state }) => [id, state]),
      (await chargesOf(b.db)).map(({ id, state }) => [id, state]),
      await alarmsOf(b),
    ];
    const before = await money();
    const { a: ofA } = await changedBy(async () => {
      const sent = await Promise.all([...events, ...events, ...events].map((event) => send(event)));
      expect(new Set(sent)).toEqual(new Set([200]));
    });
    expect(ofA).toEqual([]);
    expect(await money()).toEqual(before);
    expect(alarms).toEqual([]);
  });

  // Guard: the permission in the contract of each procedure (`advertising.money`).
  it('TADY attack 9: staff who may only read, at each procedure that changes money', async () => {
    expect(STAFF_ROLES.support).toContain('advertising.read');
    const writes = procedures.filter(({ path }) =>
      ['setPlan', 'setTenant', 'adjust', 'refund'].includes(String(path.split('.').at(-1))),
    );
    expect(writes).toHaveLength(4);
    // Whatever is not one of the known readers counts as a writer here, also a procedure to come.
    const readers = ['fees.list', 'funds.get', 'funds.list', 'funds.compare'];
    const others = procedures.filter(({ path }) => !readers.includes(path.slice(PREFIX.length)));
    expect(others.map(({ path }) => path).sort()).toEqual(writes.map(({ path }) => path).sort());
    const fees = await planFees();
    const support = staffAs('support');
    const work = async () => {
      for (const { path } of writes) {
        for (const tenant of [a, b]) {
          const { status } = await support.call(path, inputOf(path, tenant));
          expect(status, path).toBe(403);
        }
      }
    };
    expect(await changedBy(work)).toEqual(NOTHING);
    expect(await planFees()).toEqual(fees);
    expect(support.audited).toEqual([]);
  });

  // Guard: the staff API knows staff sessions alone. It reads the cookies here as in the product, and
  // the member's own also under the name of the staff's.
  it('TADY attack 10: a member of a tenant, or nobody, at every procedure of the staff', async () => {
    expect(procedures.length).toBeGreaterThanOrEqual(8);
    const fees = await planFees();
    const { cookie } = await signInAs(`tady.${newId()}@example.test`, APP_HOST);
    const token = /session_token=([^;]+)/.exec(cookie)?.[1];
    expect(token).toEqual(expect.any(String));
    const renamed = ['', '__Secure-'].map((p) => `${p}erp_admin.session_token=${token}`).join('; ');
    const staff = staffApp();
    const work = async () => {
      for (const { path } of procedures) {
        for (const sent of ['', cookie, renamed]) {
          const { status, data } = await staff.call(path, inputOf(path, b), sent);
          expect(status, path).toBe(401);
          expect(JSON.stringify(data)).not.toContain(b.tenantId);
        }
      }
    };
    expect(await changedBy(work)).toEqual(NOTHING);
    expect(await planFees()).toEqual(fees);
  });

  /** What B has, by which an answer about A would show it. */
  async function idsOfB(): Promise<string[]> {
    const rows = await b.db.read((tx) =>
      tx.query<{ id: string }>('select id from tenant.ads_funds where tenant_id = $1::uuid', [
        tx.tenantId,
      ]),
    );
    const { paid, refund, tenantId, customer } = b;
    const charges = paid.flatMap(({ chargeId, invoiceId }) => [chargeId, invoiceId]);
    return [
      ...rows.map(({ id }) => id),
      ...charges,
      refund.id,
      refund.stripeRefundId,
      tenantId,
      customer,
    ];
  }
  type Page = { rows: { id: string }[]; nextCursor: string | null };

  // Guard: the rows are read in the tenant named alone; a cursor says only where to go on.
  it("TADY attack 11: staff read a ledger with another tenant's cursor", async () => {
    const support = staffAs('support');
    const list = async (input: object) => {
      const { status, data } = await support.call('advertisingFunds.funds.list', input);
      expect(status, JSON.stringify(data)).toBe(200);
      return data as Page;
    };
    const mine = (await list({ tenantId: a.tenantId })).rows.map(({ id }) => id);
    const theirs = (await list({ tenantId: b.tenantId, limit: 1 })).nextCursor;
    expect(theirs).toEqual(expect.any(String));
    const secrets = await idsOfB();
    const { b: ofB } = await changedBy(async () => {
      for (const cursor of secrets.slice(0, 3).concat(String(theirs))) {
        const page = await list({ tenantId: a.tenantId, cursor });
        for (const { id } of page.rows) expect(mine).toContain(id);
        for (const secret of secrets.filter((one) => one !== cursor)) {
          expect(JSON.stringify(page)).not.toContain(secret);
        }
      }
    });
    expect(ofB).toEqual([]);
  });

  // Guard: every reading is one of the tenant named, and an id of no tenant opens none.
  it('TADY attack 12: staff ask for one tenant with what belongs to another, or for none', async () => {
    const owner = staffAs('owner');
    const secrets = await idsOfB();
    const month = '2026-12';
    const { b: ofB } = await changedBy(async () => {
      const { status, data } = await owner.call('advertisingFunds.funds.get', {
        tenantId: a.tenantId,
      });
      expect(status).toBe(200);
      for (const secret of secrets) expect(JSON.stringify(data)).not.toContain(secret);
      const line = { accountId: 'act_1', month, invoicedMinor: 0, currency: 'EUR' };
      const compared = await owner.call('advertisingFunds.funds.compare', {
        lines: [{ ...line, tenantId: a.tenantId }],
      });
      expect(compared.status).toBe(200);
      // What A spent, and not the 2,700 of B on the same account and day.
      expect(compared.data).toMatchObject({
        lines: [{ tenantId: a.tenantId, ledgerMinor: 1_300 }],
      });
      // An id that is a charge, a refund or a row of B, and one of nobody, is no tenant.
      for (const tenantId of [b.paid[0].chargeId, b.refund.id, secrets[0], newId()]) {
        for (const [name, more] of [
          ['fees.setTenant', { feeBp: 1 }],
          ['funds.get', {}],
          ['funds.list', {}],
          ['funds.adjust', { mediaMinor: 5_000, currency: 'EUR', reason: 'An attack' }],
          ['funds.refund', {}],
        ] as const) {
          const answer = await owner.call(PREFIX + name, { tenantId, ...more });
          expect(answer.status, `${name} ${JSON.stringify(answer.data)}`).toBe(404);
        }
      }
    });
    expect(ofB).toEqual([]);
  });
});
