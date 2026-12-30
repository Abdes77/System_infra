/** What the administrators are told when a month was paid (Q41.508, Q41.525). */
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { attemptCharge } from '../../../src/advertising/funds/attempt.ts';
import { type ChargeRow, chargeOf } from '../../../src/advertising/funds/charges.ts';
import { ensureInvoice } from '../../../src/advertising/funds/invoice.ts';
import { syncInvoice } from '../../../src/advertising/funds/sync.ts';
import { tellFunds } from '../../../src/advertising/funds/tell.ts';
import { addOrganizationMember, findOrCreateUser } from '../../../src/auth/index.ts';
import {
  agreedTenant,
  claim,
  dueCharge,
  type FundsRig,
  type FundsTenant,
  fundsRig,
  messagesOf,
  START,
  setAdmin,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let rig: FundsRig;
beforeAll(async () => {
  rig = await fundsRig();
});
afterEach(() => rig.setClock(START));
afterAll(async () => {
  await rig.close();
});

const JANUARY = { purpose: 'renewal', month: '2027-01', throughMonth: '2027-01' } as const;
const rowOf = ({ db }: FundsTenant, id: string) => db.read((tx) => chargeOf(tx, id));
const renewedFor = (month: string) => ({
  kind: 'advertising.funds.renewed',
  key: `ads-funds:renewed:${month}`,
});

describe('tell: renewed', () => {
  it('media, fee and tax apart, once, also after a repeat', async () => {
    const tenant = await agreedTenant(rig);
    const { id } = await dueCharge(tenant, rig.now(), JANUARY);
    expect((await attemptCharge(tenant.db, id, rig.deps())).state).toBe('paid');
    const told = await messagesOf(tenant.db);
    expect(told).toEqual([
      {
        ...renewedFor('2027-01'),
        userId: tenant.userId,
        subject: { chargeId: id },
        title: 'Your advertising budget for January 2027 is ready',
        body: 'The payment for January 2027 was made. Advertising: €1,000.00. Service fee (15%): €150.00. Tax: €287.50. Advertising stops when this money runs out, and nothing is owed.',
      },
    ]);
    const charge = await rowOf(tenant, id);
    await attemptCharge(tenant.db, id, rig.deps(), { asked: true });
    await syncInvoice(charge.stripeInvoiceId as string, rig.deps());
    await tellFunds(tenant.db, 'renewed', charge, rig.deps());
    expect(await messagesOf(tenant.db)).toEqual(told);
  });

  it('one message per month and person', async () => {
    const tenant = await agreedTenant(rig);
    const { id } = await dueCharge(tenant, rig.now(), JANUARY);
    await attemptCharge(tenant.db, id, rig.deps());
    const charge = await rowOf(tenant, id);
    const second = await findOrCreateUser(`second-${newId()}@example.test`);
    await addOrganizationMember(tenant.tenantId, second);
    await setAdmin(tenant.tenantId, second);
    await tellFunds(tenant.db, 'renewed', charge, rig.deps());
    await tellFunds(tenant.db, 'renewed', charge, rig.deps());
    const february: ChargeRow = { ...charge, throughMonth: '2027-02' };
    await tellFunds(tenant.db, 'renewed', february, rig.deps());
    expect((await messagesOf(tenant.db)).map(({ key, userId }) => [key, userId])).toEqual([
      ['ads-funds:renewed:2027-01', tenant.userId],
      ['ads-funds:renewed:2027-01', second],
      ['ads-funds:renewed:2027-02', second],
    ]);
  });

  it('also when the customer paid on the page and only the sync sees it', async () => {
    const tenant = await agreedTenant(rig);
    const { id } = await dueCharge(tenant, rig.now(), JANUARY);
    const invoice = await ensureInvoice(tenant.db, await claim(tenant.db, id, START), rig.deps());
    if (typeof invoice === 'string') throw new Error(invoice);
    await syncInvoice(invoice.id, rig.deps());
    expect(await messagesOf(tenant.db)).toEqual([]);
    await rig.control(`/mock/invoices/${invoice.id}/pay`);
    await Promise.all([1, 2].map(() => syncInvoice(invoice.id, rig.deps())));
    expect(await messagesOf(tenant.db)).toMatchObject([renewedFor('2027-01')]);
  });

  it('a paid first charge or raise tells nothing', async () => {
    const tenant = await agreedTenant(rig);
    for (const purpose of ['first', 'raise'] as const) {
      const { id } = await dueCharge(tenant, rig.now(), { purpose });
      expect((await attemptCharge(tenant.db, id, rig.deps())).state).toBe('paid');
    }
    expect(await messagesOf(tenant.db)).toEqual([]);
  });

  it.each([
    ['JPY', 'Advertising: ¥1,234,567. Service fee (12.5%): ¥154,321. Tax: ¥0.'],
    ['USD', 'Advertising: $12,345.67. Service fee (12.5%): $1,543.21. Tax: $0.00.'],
    ['TWD', 'Advertising: NT$12,345.67. Service fee (12.5%): NT$1,543.21. Tax: NT$0.00.'],
    ['SEK', 'Advertising: SEK 12,345.67. Service fee (12.5%): SEK 1,543.21. Tax: SEK 0.00.'],
  ])('the amounts are in the currency of the charge: %s', async (currency, amounts) => {
    const tenant = await agreedTenant(rig, { currency });
    const charge = await dueCharge(tenant, rig.now(), JANUARY);
    await tellFunds(
      tenant.db,
      'renewed',
      { ...charge, mediaMinor: 1_234_567, feeMinor: 154_321, feeBp: 1_250, taxMinor: 0 },
      rig.deps(),
    );
    const [message] = await messagesOf(tenant.db);
    expect(message?.body?.replaceAll('\u00a0', ' ')).toContain(amounts);
  });

  it('an amount too large for a floating point number with two decimals is exact', async () => {
    const tenant = await agreedTenant(rig);
    const charge = await dueCharge(tenant, rig.now(), JANUARY);
    const mediaMinor = Number.MAX_SAFE_INTEGER;
    await tellFunds(tenant.db, 'renewed', { ...charge, mediaMinor, feeMinor: 5 }, rig.deps());
    const [message] = await messagesOf(tenant.db);
    expect(message?.body).toContain('Advertising: €90,071,992,547,409.91.');
    expect(message?.body).toContain('Service fee (15%): €0.05.');
  });
});
