// The forms of the tenant's advertising procedures (Q41.1185, Q41.1186; step TADSS25b), each with values
// that pass and values that do not. A new form without a line here fails the first test.
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { schemas } from '../src/index.ts';

const ID = '0190f12c-7e5f-7000-8000-000000000001';
const row = {
  key: 'other:google',
  label: 'google',
  platform: 'google',
  spendMinor: 1_234,
  feeMinor: 0,
  currency: 'USD',
  impressions: 900,
  clicks: 14,
  leads: 0,
  customers: 0,
  costPerLeadMinor: null,
  costPerCustomerMinor: null,
};
const budget = { amountMinor: 60_000, currency: 'SEK' };
const status = {
  state: 'on',
  platforms: [{ platform: 'meta', state: 'waiting_for_you' }],
  needs: [
    { code: 'pay', platform: 'google' },
    { code: 'mailbox', platform: null },
  ],
  pausedBecause: null,
};
const budgetGet = {
  budget,
  feeMinor: 7_500,
  feePercent: 12.5,
  funds: { leftMinor: 0, nextChargeOn: '2027-03-01', nextChargeMinor: 67_500 },
  ceilingMinor: 500_000,
  termsVersion: '1.1250',
};
const found = {
  externalId: '1000000001',
  parentExternalId: '9000000001',
  name: '',
  currency: 'JPY',
  timeZone: 'Asia/Tokyo',
  usable: true,
  inUse: false,
};
const discovered = { accounts: [found], identities: [{ id: 'p1', name: 'A Page' }] };
const connect = { connectionId: ID, externalId: 'act_1', parentExternalId: null };
const identity = { platform: 'linkedin', connectionId: ID, identityId: 'urn:li:organization:1' };
const span = { from: '2027-02-01', to: '2027-02-28', by: 'day' };

/** The first is a whole valid value; what is refused is the first with these members instead. */
interface Table {
  accepted: [Record<string, unknown>, ...Record<string, unknown>[]];
  refused: Record<string, unknown>[];
}
const amounts = (member: string) =>
  [-1, 0.5, 2 ** 53, Number.NaN, '5', null].map((value) => ({ [member]: value }));
const externalIds = (member: string) =>
  ['', 'x'.repeat(201), 'a\nb', 'a\u0000', '\ud800', 5].map((value) => ({ [member]: value }));

const TABLES: Record<string, Table> = {
  advertisingBudgetSchema: {
    accepted: [budget, { amountMinor: Number.MAX_SAFE_INTEGER, currency: 'KWD' }],
    refused: [
      ...amounts('amountMinor'),
      { amountMinor: 0 },
      { currency: 'usd' },
      { currency: 'US' },
      { currency: 'USDX' },
      { currency: undefined },
    ],
  },
  advertisingBudgetGetInputSchema: { accepted: [{}], refused: [{ tenantId: ID }] },
  advertisingBudgetGetOutputSchema: {
    accepted: [
      budgetGet,
      { ...budgetGet, budget: null, funds: null, feePercent: 0 },
      // No charge is coming (`FundsPort.summary`).
      { ...budgetGet, funds: { ...budgetGet.funds, nextChargeOn: null } },
      // No fee is set, or there is no funds port: not known is not 0.
      { ...budgetGet, feeMinor: null, feePercent: null, termsVersion: null },
    ],
    refused: [
      ...amounts('feeMinor').filter(({ feeMinor }) => feeMinor !== null),
      ...amounts('ceilingMinor'),
      { feePercent: -1 },
      { feePercent: undefined },
      { feeMinor: undefined },
      { termsVersion: undefined },
      { termsVersion: '' },
      { funds: { ...budgetGet.funds, nextChargeOn: undefined } },
      { funds: { ...budgetGet.funds, nextChargeOn: '2027-02-30' } },
      { funds: { ...budgetGet.funds, leftMinor: -1 } },
    ],
  },
  advertisingBudgetSetInputSchema: {
    accepted: [budget],
    refused: [{ amountMinor: 0 }, { currency: null }],
  },
  advertisingBudgetSetOutputSchema: {
    accepted: [
      { ok: true, chargeMinor: 0, paymentUrl: null },
      { ok: true, chargeMinor: 5, paymentUrl: 'https://pay.example/x' },
    ],
    refused: [
      ...amounts('chargeMinor'),
      { ok: false },
      { paymentUrl: 'javascript:alert(1)' },
      { paymentUrl: 'http://pay.example/x' },
      { paymentUrl: undefined },
    ],
  },
  advertisingStartInputSchema: {
    accepted: [{ termsVersion: '1.1250' }, { termsVersion: '2', only: 'tiktok' }],
    refused: [
      { termsVersion: '' },
      { termsVersion: 'x'.repeat(61) },
      { termsVersion: undefined },
      { only: 'x' },
      { only: null },
    ],
  },
  advertisingStartOutputSchema: {
    accepted: [{ state: 'starting', paymentUrl: null }],
    refused: [{ state: 'closing' }, { state: null }, { paymentUrl: undefined }],
  },
  advertisingStopInputSchema: {
    accepted: [{}, { refundNow: true }],
    refused: [{ refundNow: null }, { refundNow: 'yes' }],
  },
  advertisingStopOutputSchema: {
    accepted: [{ state: 'stopping', pausing: 2 }],
    refused: [...amounts('pausing'), { state: 'stopped' }],
  },
  advertisingNeedSchema: {
    accepted: [
      { code: 'pay', platform: 'google' },
      { code: 'mailbox', platform: null },
      // As long as `ads_accounts.needs` holds.
      { code: 'x'.repeat(60), platform: 'meta' },
    ],
    refused: [
      { code: 'x'.repeat(61) },
      { code: 'Pay now' },
      { code: '' },
      { code: null },
      { platform: undefined },
    ],
  },
  advertisingStatusInputSchema: { accepted: [{}], refused: [{ platform: 'google' }] },
  advertisingStatusOutputSchema: {
    accepted: [status, { ...status, pausedBecause: 'changed_outside', needs: [] }],
    refused: [
      { pausedBecause: 'Your card was declined.' },
      { pausedBecause: undefined },
      { platforms: [{ platform: 'meta', state: 'ok' }] },
      { platforms: [{ platform: null, state: 'paused' }] },
      { needs: null },
    ],
  },
  advertisingReportRowSchema: {
    accepted: [row, { ...row, key: ID, label: 'x'.repeat(200), costPerLeadMinor: 5 }],
    refused: [
      ...['spendMinor', 'feeMinor', 'impressions', 'clicks', 'leads', 'customers'].flatMap(amounts),
      { platform: undefined },
      { platform: 'other' },
      { key: '' },
      { label: 'x'.repeat(201) },
      { label: null },
      { costPerLeadMinor: -1 },
      { costPerLeadMinor: 0.5 },
      { costPerLeadMinor: undefined },
      { costPerCustomerMinor: undefined },
    ],
  },
  advertisingResultsInputSchema: {
    accepted: [
      span,
      { ...span, from: '2027-02-28', by: 'ad' },
      // 400 days with both ends, over the 29 February of 2028.
      { from: '2027-02-01', to: '2028-03-06', by: 'platform' },
    ],
    refused: [
      { to: '2028-03-07' },
      { to: '2027-01-31' },
      { to: '2027-02-29' },
      { from: '2027-2-1' },
      { from: '2027-02-01T00:00:00Z' },
      { from: undefined },
      { by: 'campaign' },
    ],
  },
  advertisingResultsOutputSchema: {
    accepted: [
      { rows: [row], figuresThrough: '2027-02-09', leadsFrom: 'platform' },
      { rows: [], figuresThrough: null, leadsFrom: 'crm' },
    ],
    refused: [{ rows: [{}] }, { figuresThrough: undefined }, { leadsFrom: null }],
  },
  advertisingAccountsConnectInputSchema: {
    accepted: [connect, { ...connect, externalId: 'å'.repeat(200), parentExternalId: '9' }],
    refused: [
      ...externalIds('externalId'),
      ...externalIds('parentExternalId'),
      { externalId: null },
      { parentExternalId: undefined },
      { connectionId: 'k2' },
      { connectionId: null },
    ],
  },
  advertisingAccountsConnectOutputSchema: {
    accepted: [{ accountId: ID }],
    refused: [{ accountId: null }, { accountId: '1' }],
  },
  advertisingAccountsDiscoverInputSchema: {
    accepted: [{ connectionId: ID }],
    refused: [{ connectionId: '1' }, { connectionId: undefined }],
  },
  advertisingAccountsDiscoverOutputSchema: {
    accepted: [
      discovered,
      { accounts: [], identities: [] },
      // `WireAccount.managerId` is null for an account below no manager.
      { ...discovered, accounts: [{ ...found, parentExternalId: null }] },
    ],
    refused: [
      { accounts: [{ ...found, inUse: 'by another workspace' }] },
      { accounts: [{ ...found, usable: null }] },
      { accounts: [{ ...found, name: null }] },
      { accounts: [{ ...found, parentExternalId: undefined }] },
      { identities: [{ id: '', name: 'x' }] },
      { identities: undefined },
    ],
  },
  advertisingAccountsIdentityInputSchema: {
    accepted: [identity],
    refused: [...externalIds('identityId'), { platform: null }, { connectionId: 'x' }],
  },
  advertisingAccountsIdentityOutputSchema: { accepted: [{ ok: true }], refused: [{ ok: false }] },
  advertisingAccountsDisconnectInputSchema: {
    accepted: [{ accountId: ID }],
    refused: [{ accountId: '1' }, { accountId: undefined }],
  },
  advertisingAccountsDisconnectOutputSchema: {
    accepted: [{ pausing: 0 }],
    refused: amounts('pausing'),
  },
};

const LISTS: Record<string, string[]> = {
  advertisingPlatformSchema: ['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'],
  advertisingStateSchema: ['off', 'starting', 'on', 'stopping'],
  advertisingBudgetSetErrorSchema: [
    'ceiling',
    'below_minimum',
    'fee_not_set',
    'currency',
    'no_customer',
  ],
  advertisingStartErrorSchema: [
    'terms_changed',
    'terms_not_ready',
    'no_budget',
    'stopped_by_staff',
  ],
};
/** Values of one member, tried in the forms that hold them. */
const MEMBERS = ['Amount', 'Currency', 'Day', 'Id', 'ExternalId', 'Code'].map(
  (n) => `advertising${n}Schema`,
);

const all = schemas as unknown as Record<string, z.ZodType>;
const passes = (name: string, value: unknown) => (all[name] as z.ZodType).safeParse(value).success;

/** `value` with an unknown member, once in every object that stands in it. */
function withStranger(value: unknown): unknown[] {
  if (value === null || typeof value !== 'object') return [];
  const inside = Object.entries(value).flatMap(([key, member]) =>
    withStranger(member).map((changed) =>
      Array.isArray(value)
        ? value.map((old, n) => (String(n) === key ? changed : old))
        : { ...value, [key]: changed },
    ),
  );
  return Array.isArray(value) ? inside : [{ ...value, errorMessage: 'x' }, ...inside];
}

describe('the forms of the advertising procedures', () => {
  it('are all in the tables of this file', () => {
    const forms = Object.keys(all).filter((name) => /^advertising.*Schema$/.test(name));
    expect(forms.sort()).toEqual(
      [...Object.keys(TABLES), ...Object.keys(LISTS), ...MEMBERS].sort(),
    );
  });

  it.each(Object.entries(TABLES))('%s', (name, { accepted, refused }) => {
    for (const value of accepted) expect([value, passes(name, value)]).toEqual([value, true]);
    for (const change of refused) {
      expect([change, passes(name, { ...accepted[0], ...change })]).toEqual([change, false]);
    }
    for (const value of accepted.flatMap(withStranger)) {
      expect([value, passes(name, value)]).toEqual([value, false]);
    }
  });

  it.each(Object.entries(LISTS))('%s has these and no other', (name, options) => {
    expect((all[name] as unknown as { options: string[] }).options).toEqual(options);
  });
});
