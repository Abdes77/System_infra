// Tenants with advertising money for the tests of `advertisingFunds.funds.*` (TADYS13d). The state
// a tenant is in is made with the engine's own functions; money comes in through the Stripe
// stand-in, whose client a test passes in, so that a refund finds a real paid invoice.
import {
  AUDIT_LOG_SOURCE,
  commitChange,
  getTenantDb,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, grantTenantFeature, withConn } from '@erp/db/testing';
import { type StripeClient, setFeeOverride } from '@erp/server';
import { findOrCreateUser, provisionOrganization } from '@erp/server/auth';
import {
  bookEntry,
  type FundingRow,
  lockFunding,
  saveFunding,
} from '../../../server/src/advertising/funds/book.ts';
import { insertCharge } from '../../../server/src/advertising/funds/charges.ts';
import { setBudget } from '../../../server/src/advertising/funds/set-budget.ts';
import { bookSpend } from '../../../server/src/advertising/funds/spend.ts';
import type { LedgerEntry } from '../../../server/src/advertising/funds/types.ts';
import { sql } from '../plans/support.ts';

const system = () => ({ userId: null, staffId: null, requestId: newId() });

/** One committed change of the tenant's money by the system. */
export const change = <T>(db: TenantDb, apply: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
  commitChange(db, {
    actor: system(),
    action: 'advertising.funds.test',
    object: { kind: 'test', id: db.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await lockFunding(tx);
      return apply(tx);
    },
    audit: () => ({}),
    events: () => [{ topic: 'advertising.funds.updated', payload: { what: 'test' } }],
  });

export const fund = (db: TenantDb, patch: Partial<FundingRow>): Promise<void> =>
  change(db, (tx) => saveFunding(tx, patch));

/** A row of the ledger, by default a correction. */
export const book = (
  db: TenantDb,
  sourceKey: string,
  mediaMinor: number,
  more: Partial<LedgerEntry> = {},
) =>
  change(db, (tx) =>
    bookEntry(tx, {
      sourceKey,
      kind: 'adjusted',
      mediaMinor,
      feeMinor: 0,
      taxMinor: 0,
      currency: 'EUR',
      accountId: null,
      day: null,
      chargeId: null,
      note: null,
      ...more,
    }),
  );

export const spend = (db: TenantDb, accountId: string, day: string, spendMinor: number) =>
  change(db, (tx) => bookSpend(tx, { accountId, day, spendMinor, currency: 'EUR' }));

/** A tenant whose money is in euro, with a fee of 15% and nothing in its ledger. */
export async function eurTenant(): Promise<{ tenantId: string; db: TenantDb }> {
  const { tenantId } = await createTestTenant();
  const db = getTenantDb(tenantId);
  await setFeeOverride(db, { ...system(), staffId: newId() }, 1_500);
  await fund(db, { currency: 'EUR' });
  return { tenantId, db };
}

/** What nobody may find in an answer of the staff API: the owner's name part and address. */
export const OWNER = 'zq7ownerperson';

/** The same with the key, a member who is told of the money, and a customer with a saved card. */
async function customerTenant(stripe: StripeClient, mockUrl: string) {
  const { tenantId, host } = await createTestTenant();
  const db = getTenantDb(tenantId);
  const email = `${OWNER}-${newId()}@example.test`;
  const userId = await findOrCreateUser(email);
  await provisionOrganization(tenantId, `${OWNER} Ltd`, userId, undefined, host);
  const customer = await stripe.customers.create({
    email,
    address: { country: 'SE', postal_code: '111 51', city: 'Stockholm', line1: 'Gatan 1' },
  });
  await sql('update auth.organization set stripe_customer_id = $2 where id = $1::uuid', [
    tenantId,
    customer.id,
  ]);
  await sql(
    'insert into platform.tenant_billing (tenant_id, billing_user_id) values ($1::uuid, $2::uuid)',
    [tenantId, userId],
  );
  const saved = await fetch(`${mockUrl}/mock/customers/${customer.id}/cards`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ default: 'customer' }),
  });
  if (!saved.ok) throw new Error(`stand-in: saving a card answered ${saved.status}`);
  for (const key of ['advertising.funds', 'notifications.inbox']) {
    await grantTenantFeature(tenantId, key);
  }
  await setFeeOverride(db, { ...system(), staffId: newId() }, 1_500);
  return { tenantId, db, userId };
}

const DAY_MS = 86_400_000;
const BUDGET = 1_000_000;

/**
 * A tenant that paid its first charge at the stand-in and stopped so many days ago; `mediaMinor` is
 * what it paid for the advertising.
 */
export async function stoppedTenant(
  stripe: StripeClient,
  mockUrl: string,
  { stoppedDays }: { stoppedDays: number },
) {
  const tenant = await customerTenant(stripe, mockUrl);
  const { db, userId } = tenant;
  const actor = { userId, staffId: null, requestId: newId() };
  const set = await setBudget(db, actor, { budgetMinor: BUDGET, currency: 'EUR' }, { stripe });
  if (!set.ok || !set.paid)
    throw new Error(`the first charge was not paid: ${JSON.stringify(set)}`);
  await fund(db, {
    renew: false,
    budgetMinor: null,
    wantedMinor: null,
    stoppedAt: new Date(Date.now() - stoppedDays * DAY_MS),
  });
  const [paid] = await db.read((tx) =>
    tx.query<{ media: number; invoice: string }>(
      `select media_minor::int as "media", stripe_invoice_id as "invoice"
         from tenant.ads_charges where tenant_id = $1::uuid`,
      [tx.tenantId],
    ),
  );
  if (!paid) throw new Error('the tenant has no charge');
  return { ...tenant, mediaMinor: paid.media, invoiceId: paid.invoice };
}

/** A running tenant whose renewal of this month nobody paid. */
export async function unpaidTenant(stripe: StripeClient, mockUrl: string) {
  const tenant = await customerTenant(stripe, mockUrl);
  const now = new Date();
  const month = now.toISOString().slice(0, 7);
  const before = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const charge = { budgetMinor: BUDGET, feeBp: 1_500, currency: 'EUR' };
  const past = before.toISOString().slice(0, 7);
  await fund(tenant.db, {
    renew: true,
    currency: 'EUR',
    wantedMinor: BUDGET,
    agreedAt: before,
    agreedBy: tenant.userId,
    agreedFeeBp: 1_500,
    agreedBudgetMinor: BUDGET,
  });
  await change(tenant.db, async (tx) => {
    const first = { ...charge, month: past, throughMonth: past, mediaMinor: 0 };
    await insertCharge(tx, { ...first, purpose: 'first' }, before);
    const renewal = { ...charge, month, throughMonth: month, mediaMinor: BUDGET };
    await insertCharge(tx, { ...renewal, purpose: 'renewal' }, now);
    // Its invoice was finalised, so that it has a page on which it can be paid.
    await tx.query(
      `update tenant.ads_charges set payment_url = 'https://pay.example.test/secret'
        where tenant_id = $1::uuid and purpose = 'renewal'`,
      [tx.tenantId],
    );
  });
  return { ...tenant, month, budgetMinor: BUDGET };
}

export const closeTenant = (tenantId: string) =>
  sql(`update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`, [
    tenantId,
  ]);

/** The rows staff left in the tenant's own log, oldest first. */
export async function tenantLog(tenantId: string, staffId: string) {
  const rows = await getTenantDb(tenantId, 'admin').read((tx) =>
    tx.query<{ action: string; procedure: string | null; detail: unknown }>(
      `select a.action, a.detail ->> 'procedure' as procedure, a.detail from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.actor_staff_id = $2::uuid order by a.at, a.id`,
      [tenantId, staffId],
    ),
  );
  return rows;
}

/**
 * The rows a staff member's requests left in the log of the platform, oldest first; not those of the
 * staff tasks they made, which are about the tasks.
 */
export const staffLog = (staffId: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query<{ action: string; target: string | null; input: unknown }>(
      `select action, target, detail -> 'input' as input
         from platform.staff_audit where staff_id = $1::uuid and action not like 'staff_task.%' order by at, id`,
      [staffId],
    ),
  );
