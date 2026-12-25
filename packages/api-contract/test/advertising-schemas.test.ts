// The forms of the tenant's advertising procedures (Q41.1185, Q41.1186; steps TADSS25b, TADSS25a), each with
// values that pass and values that do not. A new form without a line here fails the first test. Below the
// tables: the contract that is not mounted yet, and what each of the three screens reads.
import { type ContractRouterClient, isContractProcedure } from '@orpc/contract';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  advertising,
  advertisingErrors,
  contract,
  contractToJson,
  eachProcedure,
  type ProcedureMeta,
  schemas,
} from '../src/index.ts';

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
const AT = '2027-02-10T12:00:00Z';
const PAGE = 'https://pay.example/x';
const LINK = 'https://business.facebook.com/settings/pages?business_id=1';
/** A line of `notKnown`. */
const unknown = (what: string, because = 'no_money_port') => ({ what, because });
const need = { code: 'pay', platform: 'google', accountId: null, name: null, link: null };
const adAccount = {
  accountId: ID,
  platform: 'meta',
  origin: 'managed',
  name: '',
  status: 'active',
  identity: null,
  protection: 'unknown',
};
const status = {
  state: 'on',
  platforms: [{ platform: 'meta', state: 'waiting_for_you', because: null }],
  needs: [need, { ...need, code: 'mailbox', platform: null }],
  pausedBecause: null,
  stoppedByStaff: false,
  only: null,
  accounts: [adAccount],
  figuresReadAt: AT,
};
const money = { amountMinor: 500_000, currency: 'SEK' };
const paragraph = { key: 'linkedinPolitical', text: { en: 'Not political.' } };
const terms = {
  version: '1.1250',
  ready: true,
  paragraphs: [paragraph, { key: 'linkedinDiscrimination', text: { en: 'No.', sv: 'Nej.' } }],
  accepted: null,
};
const openCharge = {
  amountMinor: 84_375,
  taxMinor: 16_875,
  currency: 'SEK',
  because: 'card_declined',
  paymentUrl: PAGE,
};
const budgetGet = {
  budget,
  asked: null,
  feeMinor: 7_500,
  feePercent: 12.5,
  funds: { leftMinor: 0, nextChargeOn: '2027-03-01', nextChargeMinor: 67_500, currency: 'SEK' },
  ceiling: money,
  minimum: { amountMinor: 30_000, currency: 'SEK' },
  only: null,
  mayOrder: true,
  openCharge: null,
  terms,
  notKnown: [],
};
const charge = {
  mediaMinor: 60_000,
  feeMinor: 7_500,
  taxMinor: 16_875,
  totalMinor: 84_375,
  currency: 'SEK',
};
const untaxed = { ...charge, taxMinor: null, totalMinor: null };
const nothing = { mediaMinor: 0, feeMinor: 0, taxMinor: 0, totalMinor: 0, currency: 'SEK' };
const quote = {
  monthly: charge,
  connectedMinor: 0,
  now: charge,
  kind: 'first',
  chargedBy: 'start',
  feePercent: 12.5,
  minimum: money,
  ceiling: money,
  notKnown: [],
};
const noPort = {
  ...quote,
  monthly: { ...untaxed, feeMinor: null },
  now: null,
  kind: null,
  chargedBy: null,
  feePercent: null,
  notKnown: [unknown('now'), unknown('tax')],
};
const set = {
  ok: true,
  chargeMinor: 84_375,
  taxMinor: 16_875,
  currency: 'SEK',
  charged: 84_375,
  heldBy: null,
  paymentUrl: null,
  notKnown: [],
};
const stored = { ...set, chargeMinor: 0, taxMinor: 0, charged: 0, heldBy: 'not_started' };
const started = { state: 'on', charged: 84_375, paymentUrl: null, notKnown: [] };
const running = {
  state: 'stopping',
  running: 2,
  stopping: 1,
  reason: 'feature_off',
  notStoppable: [{ accountId: ID, platform: 'google' }],
  mayStop: true,
};
const resultsRow = { ...row, known: true };
const results = {
  rows: [resultsRow],
  figuresThrough: '2027-02-09',
  leadsFrom: 'platform',
  customersKnown: true,
  total: { spendMinor: 1_234, feeMinor: 0, currency: 'USD' },
  figuresReadAt: AT,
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
const discovered = {
  accounts: [found],
  identities: [{ id: 'p1', name: 'A Page' }],
  again: false,
};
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
/** Every wrong value of an amount but null. */
const known = (member: string) => amounts(member).filter((value) => value[member] !== null);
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
  advertisingMoneySchema: {
    accepted: [money, { amountMinor: 0, currency: 'JPY' }],
    refused: [...amounts('amountMinor'), { currency: 'sek' }],
  },
  advertisingIdentitySchema: {
    accepted: [{ id: 'p1', name: '' }],
    refused: [{ id: '' }, { id: null }, { name: null }, { name: undefined }],
  },
  advertisingNotKnownSchema: {
    accepted: [unknown('now'), unknown('payment_page', 'provider_silent')],
    refused: [{ what: 'fee' }, { because: null }, { because: 'The bank said no.' }],
  },
  advertisingChargeSchema: {
    accepted: [charge, untaxed, nothing],
    refused: [
      ...['mediaMinor', 'feeMinor'].flatMap(amounts),
      ...['taxMinor', 'totalMinor'].flatMap(known),
      // Not the sum; one of tax and total without the other; not known is not 0.
      { totalMinor: 67_500 },
      { taxMinor: null },
      { totalMinor: null },
      { taxMinor: null, totalMinor: 67_500 },
      { taxMinor: undefined },
    ],
  },
  advertisingMonthlyChargeSchema: {
    accepted: [charge, untaxed, nothing, { ...untaxed, feeMinor: null }],
    refused: [
      ...amounts('mediaMinor'),
      ...known('feeMinor'),
      { feeMinor: null },
      { feeMinor: null, totalMinor: null },
      { feeMinor: undefined },
    ],
  },
  advertisingBudgetQuoteInputSchema: {
    accepted: [budget],
    refused: [{ amountMinor: 0 }, { currency: null }, { maxTotalMinor: 5 }],
  },
  advertisingBudgetQuoteOutputSchema: {
    accepted: [
      quote,
      { ...quote, now: nothing, kind: 'none', chargedBy: null },
      { ...quote, now: untaxed, monthly: untaxed, notKnown: [unknown('tax', 'no_address')] },
      // Nothing to pay now is known; what a whole month brings in tax is not.
      {
        ...quote,
        now: nothing,
        kind: 'none',
        chargedBy: null,
        monthly: untaxed,
        notKnown: [unknown('tax')],
      },
      { ...quote, now: null, kind: null, notKnown: [unknown('now', 'no_quote')] },
      noPort,
    ],
    refused: [
      { now: null, kind: null },
      { now: untaxed },
      { monthly: untaxed },
      { feePercent: null },
      { monthly: { ...untaxed, feeMinor: null }, notKnown: [unknown('tax')] },
      { notKnown: [unknown('now')] },
      { notKnown: [unknown('tax')] },
      { now: untaxed, notKnown: [unknown('tax'), unknown('tax', 'no_address')] },
      { kind: null },
      { now: null, notKnown: [unknown('now')] },
      { kind: 'lower' },
      // Nothing is charged, and yet an amount, one that nobody knows, or a call that would charge it.
      { kind: 'none', chargedBy: null },
      { kind: 'none', chargedBy: null, now: untaxed, notKnown: [unknown('tax')] },
      { kind: 'none', now: nothing },
      { chargedBy: 'stop' },
      { minimum: null },
      { ceiling: 5 },
      ...amounts('connectedMinor'),
    ],
  },
  advertisingFundsSchema: {
    // No charge is coming (`FundsPort.summary`).
    accepted: [budgetGet.funds, { ...budgetGet.funds, nextChargeOn: null }],
    refused: [
      ...['leftMinor', 'nextChargeMinor'].flatMap(amounts),
      { nextChargeOn: undefined },
      { nextChargeOn: '2027-02-30' },
      { currency: undefined },
    ],
  },
  advertisingOpenChargeSchema: {
    accepted: [openCharge, { ...openCharge, taxMinor: null, because: null, paymentUrl: null }],
    refused: [
      ...amounts('amountMinor'),
      ...known('taxMinor'),
      { because: 'Your card was declined.' },
      { paymentUrl: 'http://pay.example/x' },
      { paymentUrl: 'javascript:alert(1)' },
      { paymentUrl: undefined },
    ],
  },
  advertisingTermsSchema: {
    accepted: [terms, { ...terms, ready: false, accepted: { version: '1.1000', at: AT } }],
    refused: [
      { version: '' },
      { ready: null },
      { accepted: { version: '1.1000', at: '2027-02-10' } },
      { accepted: { version: '1.1000', at: AT, by: ID } },
      { paragraphs: terms.paragraphs.map((p) => ({ ...p, text: 'A text' })) },
      { paragraphs: [...terms.paragraphs, { key: 'a b', text: { en: 'x' } }] },
      // Without one of LinkedIn's two.
      { paragraphs: [paragraph] },
      { paragraphs: [] },
    ],
  },
  advertisingBudgetGetInputSchema: { accepted: [{}], refused: [{ tenantId: ID }] },
  advertisingBudgetGetOutputSchema: {
    accepted: [
      budgetGet,
      { ...budgetGet, budget: null, asked: budget, funds: null, feeMinor: 0, only: 'meta' },
      { ...budgetGet, openCharge },
      { ...budgetGet, mayOrder: false },
      // No fee is set, or there is no funds port: not known is not 0.
      { ...budgetGet, feeMinor: null, feePercent: null, terms: null, notKnown: [unknown('now')] },
      { ...budgetGet, minimum: null },
      {
        ...budgetGet,
        openCharge: { ...openCharge, taxMinor: null, paymentUrl: null },
        notKnown: [unknown('tax', 'no_address'), unknown('payment_page', 'provider_silent')],
      },
    ],
    refused: [
      ...known('feeMinor'),
      { feeMinor: null },
      { feePercent: null },
      { feePercent: -1 },
      { feePercent: undefined },
      { feeMinor: undefined },
      { notKnown: [unknown('now')] },
      // Of a charge that is not there, or that the caller may not see.
      { notKnown: [unknown('tax')] },
      { mayOrder: false, notKnown: [unknown('payment_page')] },
      { openCharge: { ...openCharge, taxMinor: null } },
      { openCharge: { ...openCharge, paymentUrl: null } },
      { openCharge, notKnown: [unknown('payment_page')] },
      { openCharge, notKnown: [unknown('tax')] },
      // Somebody who is no admin gets no payment address, nor a hint of one.
      { openCharge, mayOrder: false },
      { ceiling: null },
      { ceiling: 500_000 },
      { terms: undefined },
      { notKnown: undefined },
    ],
  },
  advertisingBudgetSetInputSchema: {
    accepted: [
      { ...budget, maxTotalMinor: 84_375 },
      { ...budget, maxTotalMinor: null },
      { ...budget, maxTotalMinor: 0 },
    ],
    refused: [
      { amountMinor: 0 },
      { currency: null },
      { maxTotalMinor: undefined },
      ...known('maxTotalMinor'),
    ],
  },
  advertisingBudgetSetOutputSchema: {
    accepted: [
      set,
      stored,
      { ...set, charged: 0, paymentUrl: PAGE },
      { ...set, charged: 0, notKnown: [unknown('payment_page', 'provider_silent')] },
      {
        ...set,
        chargeMinor: 67_500,
        taxMinor: null,
        charged: 0,
        paymentUrl: PAGE,
        notKnown: [unknown('tax', 'no_address')],
      },
      {
        ...set,
        chargeMinor: null,
        taxMinor: null,
        charged: 0,
        notKnown: ['now', 'tax', 'payment_page'].map((what) => unknown(what, 'provider_silent')),
      },
      {
        ...stored,
        heldBy: 'no_money_port',
        chargeMinor: null,
        taxMinor: null,
        notKnown: [unknown('now'), unknown('tax')],
      },
    ],
    refused: [
      ...['chargeMinor', 'taxMinor'].flatMap(known),
      ...amounts('charged'),
      { ok: false },
      { chargeMinor: null },
      { taxMinor: null },
      // Something is left to pay, or nobody can say whether, and no word of where.
      { charged: 0 },
      {
        chargeMinor: null,
        taxMinor: null,
        charged: 0,
        notKnown: [unknown('now', 'no_quote'), unknown('tax', 'no_quote')],
      },
      { paymentUrl: 'http://pay.example/x' },
      { paymentUrl: undefined },
      { charged: 0, paymentUrl: PAGE, notKnown: [unknown('payment_page')] },
      { notKnown: [unknown('tax')] },
      // Held back, and yet charged or to be paid.
      { heldBy: 'staff_stop' },
      { heldBy: 'staff_stop', charged: 0, paymentUrl: PAGE },
      { heldBy: 'Suspected fraud' },
    ],
  },
  advertisingTotalChangedSchema: {
    accepted: [{ path: 'maxTotalMinor', code: 'total_changed', totalMinor: 84_376 }],
    refused: [...amounts('totalMinor'), { code: 'ceiling' }, { path: 'amountMinor' }],
  },
  advertisingStartInputSchema: {
    accepted: [
      { termsVersion: '1.1250' },
      { termsVersion: '2', only: 'tiktok' },
      { termsVersion: '2', amount: budget, maxTotalMinor: 84_375 },
      { termsVersion: '2', amount: budget, maxTotalMinor: null },
    ],
    refused: [
      { termsVersion: '' },
      { termsVersion: 'x'.repeat(61) },
      { termsVersion: undefined },
      { only: 'x' },
      { only: null },
      { amount: null },
      { amount: 60_000 },
      { amount: { ...budget, amountMinor: 0 } },
      ...known('maxTotalMinor'),
    ],
  },
  advertisingStartOutputSchema: {
    accepted: [
      started,
      { ...started, charged: 0 },
      { ...started, state: 'starting', charged: 0, paymentUrl: PAGE },
      // No member of this answer is the tax; the screen says that the page will show it.
      {
        ...started,
        state: 'starting',
        charged: 0,
        paymentUrl: PAGE,
        notKnown: [unknown('tax', 'no_address')],
      },
      { ...started, state: 'starting', charged: 0, notKnown: [unknown('payment_page')] },
    ],
    refused: [
      { state: 'closing' },
      { state: null },
      { paymentUrl: undefined },
      { state: 'starting', charged: 0 },
      { paymentUrl: PAGE, notKnown: [unknown('payment_page')] },
      ...amounts('charged'),
    ],
  },
  advertisingRunningInputSchema: { accepted: [{}], refused: [{ tenantId: ID }] },
  advertisingRunningOutputSchema: {
    accepted: [running, { ...running, reason: null, notStoppable: [], running: 0 }],
    refused: [
      ...['running', 'stopping'].flatMap(amounts),
      { reason: 'Suspected fraud' },
      { reason: 'staff' },
      { reason: undefined },
      { mayStop: null },
      { notStoppable: [{ accountId: ID, platform: 'google', name: 'Shop' }] },
    ],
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
      need,
      { ...need, code: 'mailbox', platform: null },
      // As long as `ads_accounts.needs` holds.
      { ...need, code: 'x'.repeat(60) },
      { ...need, accountId: ID, name: 'Våren \u{1f331} 2027', link: LINK },
      { ...need, name: 'x'.repeat(200), link: 'https://www.linkedin.com/' },
    ],
    refused: [
      { code: 'x'.repeat(61) },
      { code: 'Pay now' },
      { code: '' },
      { code: null },
      { platform: undefined },
      { accountId: 'x' },
      ...['accountId', 'name', 'link'].map((member) => ({ [member]: undefined })),
      ...['', 'x'.repeat(201), 'a\nb', 'a\u2028b', 'a\u0000', '\ud800'].map((name) => ({ name })),
      ...[
        'http://business.facebook.com/x',
        'https://evil.example/x',
        'https://business.facebook.com.evil.example/x',
        'https://business.facebook.com@evil.example/x',
        'https://me:pw@business.facebook.com/x',
        'https://@business.facebook.com/x',
        'https://business.facebook.com:8443/x',
        'https://business.facebook.com',
        'https:/\\business.facebook.com/x',
        'https://business.f\u0430cebook.com/x',
        'https://business.facebook.com/x y',
        'https://business.facebook.com/x\n',
        ' https://business.facebook.com/x',
        '//business.facebook.com/x',
        'javascript:alert(1)//https://business.facebook.com/',
        `https://business.facebook.com/${'x'.repeat(2_000)}`,
        // A payment page is none of them.
        'https://invoice.stripe.com/i/acct_1/test_1',
        PAGE,
        '',
      ].map((link) => ({ link })),
    ],
  },
  advertisingStatusInputSchema: { accepted: [{}], refused: [{ platform: 'google' }] },
  advertisingStatusOutputSchema: {
    accepted: [
      status,
      {
        ...status,
        state: 'off',
        pausedBecause: 'changed_outside',
        platforms: [{ platform: 'tiktok', state: 'paused', because: 'limit' }],
        needs: [],
        stoppedByStaff: true,
        only: 'tiktok',
        accounts: [],
        figuresReadAt: null,
      },
      {
        ...status,
        // The need of a request that has no account yet.
        needs: [{ ...need, accountId: '0190f12c-7e5f-7000-8000-0000000000ff' }],
        accounts: [
          { ...adAccount, protection: 'guard', status: 'requested' },
          { ...adAccount, origin: 'connected', protection: null, status: 'lost_access' },
          { ...adAccount, protection: 'limit_and_guard', identity: { id: 'p1', name: 'A Page' } },
        ],
      },
    ],
    refused: [
      { pausedBecause: 'Your card was declined.' },
      { pausedBecause: undefined },
      { platforms: [{ platform: 'meta', state: 'ok', because: null }] },
      { platforms: [{ platform: 'meta', state: 'paused' }] },
      { platforms: [{ platform: 'meta', state: 'paused', because: 'Staff said so' }] },
      { platforms: [{ platform: null, state: 'paused', because: null }] },
      { needs: null },
      { only: undefined },
      { figuresReadAt: undefined },
      { figuresReadAt: '2027-02-10' },
      { stoppedByStaff: null },
      ...[
        { protection: null },
        { protection: undefined },
        { protection: 'none' },
        { origin: 'connected' },
        { status: 'closed' },
        { identity: undefined },
        { identity: { id: 'p1' } },
        { name: null },
      ].map((change) => ({ accounts: [{ ...adAccount, ...change }] })),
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
  advertisingResultsRowSchema: {
    accepted: [
      resultsRow,
      { ...resultsRow, known: false, spendMinor: 0 },
      // A managed account spent, and there is no money port to ask for the fee.
      { ...resultsRow, feeMinor: null },
    ],
    refused: [
      { known: undefined },
      { known: null },
      { spendMinor: null },
      { feeMinor: undefined },
      ...known('feeMinor'),
    ],
  },
  advertisingResultsAnswerSchema: {
    accepted: [
      results,
      { ...results, customersKnown: false, total: null, figuresReadAt: null },
      { ...results, rows: [], total: { spendMinor: 0, feeMinor: 0, currency: 'USD' } },
      // One fee nobody knows: the sum of the fees is not known, that of the spending is.
      {
        ...results,
        rows: [resultsRow, { ...resultsRow, key: 'other:meta', platform: 'meta', feeMinor: null }],
        total: { spendMinor: 2_468, feeMinor: null, currency: 'USD' },
      },
      // One row without a figure takes nothing from what was read; figures of none make no sum.
      { ...results, rows: [resultsRow, { ...resultsRow, key: 'other:meta', known: false }] },
      { ...results, rows: [{ ...resultsRow, known: false, spendMinor: 0 }], total: null },
    ],
    refused: [
      // A row of the report as it was, without `known`.
      { rows: [row] },
      { customersKnown: undefined },
      { total: undefined },
      { total: 0 },
      { total: { spendMinor: null, feeMinor: 0, currency: 'USD' } },
      { total: { spendMinor: 1, currency: 'USD' } },
      // A sum with a part nobody knows is not known: neither 0 nor the sum of the others.
      ...[0, 150].map((feeMinor) => ({
        rows: [
          { ...resultsRow, feeMinor: 150 },
          { ...resultsRow, feeMinor: null },
        ],
        total: { spendMinor: 2_468, feeMinor, currency: 'USD' },
      })),
      {
        rows: [{ ...resultsRow, known: false, spendMinor: 0 }],
        total: { spendMinor: 0, feeMinor: 0, currency: 'USD' },
      },
      { figuresReadAt: undefined },
      { figuresThrough: undefined },
    ],
  },
  advertisingResultsErrorSchema: {
    accepted: [{ path: 'from', code: 'DAYS_NOT_KEPT', firstKept: '2025-01-25' }],
    refused: [{ firstKept: 'the 25th' }, { firstKept: undefined }, { code: 'x' }, { path: 'to' }],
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
      // A list was not ready.
      { accounts: [], identities: [], again: true },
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
      { again: undefined },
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
    'total_changed',
  ],
  advertisingChargeRefusalSchema: [
    'terms_changed',
    'terms_not_ready',
    'staff_stop',
    'platform_stop',
    'stage',
    'not_admin',
    'not_started',
    'above_wanted',
    'no_money_port',
  ],
  advertisingStartOwnErrorSchema: [
    'terms_changed',
    'terms_not_ready',
    'no_budget',
    'stopped_by_staff',
    'platform_stop',
    'stage',
    'stopping',
    'above_wanted',
    'no_money_port',
  ],
  advertisingProtectionSchema: ['limit_and_guard', 'guard', 'unknown'],
  advertisingAccountsConnectErrorSchema: [
    'account_in_use',
    'not_usable',
    'currency_unknown',
    'feature_off',
  ],
  advertisingAccountsIdentityErrorSchema: ['not_found', 'account_in_use', 'refused'],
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
    // A language map: its members are languages, whatever they are called.
    (key === 'text' ? [] : withStranger(member)).map((changed) =>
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
      // The errors of `start` are two lists, tried below.
      [
        ...Object.keys(TABLES),
        ...Object.keys(LISTS),
        ...MEMBERS,
        'advertisingStartErrorSchema',
      ].sort(),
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

/** What is looked at of a schema's insides. */
interface Def {
  type: string;
  shape?: Record<string, z.ZodType>;
  catchall?: z.ZodType;
  element?: z.ZodType;
  innerType?: z.ZodType;
  options?: z.ZodType[];
  valueType?: z.ZodType;
}
const defOf = (schema: z.ZodType) => (schema as unknown as { _zod: { def: Def } })._zod.def;
interface Seen {
  path: string;
  schema: z.ZodType;
}
/** Every schema below this one, itself too; `accounts.[].name` is the path of a member. */
function walk(schema: z.ZodType, path = ''): Seen[] {
  const { type, shape = {}, element, innerType, options = [], valueType } = defOf(schema);
  const at = (step: string) => (path === '' ? step : `${path}.${step}`);
  const seen = [
    ...Object.entries(shape).flatMap(([key, member]) => walk(member, at(key))),
    ...(element ? walk(element, at('[]')) : []),
    ...(innerType ? walk(innerType, path) : []),
    ...options.filter((option) => typeof option === 'object').flatMap((o) => walk(o, path)),
    ...(type === 'record' && valueType ? walk(valueType, at('{}')) : []),
  ];
  return [{ path, schema }, ...seen];
}

interface Procedure {
  meta: ProcedureMeta;
  input: z.ZodType;
  output: z.ZodType;
}
function procedures(router: Parameters<typeof eachProcedure>[0]): Record<string, Procedure> {
  const all: Record<string, Procedure> = {};
  eachProcedure(router, (path, procedure) => {
    if (!isContractProcedure(procedure)) return;
    const { meta, inputSchema, outputSchema } = procedure['~orpc'];
    all[path.join('.')] = {
      meta: meta as ProcedureMeta,
      input: inputSchema as z.ZodType,
      output: outputSchema as z.ZodType,
    };
  });
  return all;
}
const OURS = procedures(advertising);

/** Q41.1185, with `budget.quote` and `running`: the effect of each, and whether it is there at every stage. */
const EXPECTED: Record<string, [ProcedureMeta['effect'], 'always'?]> = {
  'budget.quote': ['read'],
  'budget.get': ['read'],
  'budget.set': ['spend'],
  start: ['spend'],
  stop: ['change', 'always'],
  running: ['read', 'always'],
  status: ['read'],
  results: ['read'],
  'accounts.connect': ['change'],
  'accounts.discover': ['read'],
  'accounts.identity': ['change'],
  'accounts.disconnect': ['change', 'always'],
};

/** Compiles only while a client made from the contract has every procedure. */
export const calls = (client: ContractRouterClient<typeof advertising>) => ({
  'budget.quote': () => client.budget.quote({ amountMinor: 1, currency: 'USD' }),
  'budget.get': () => client.budget.get({}),
  'budget.set': () => client.budget.set({ amountMinor: 1, currency: 'USD', maxTotalMinor: null }),
  start: () => client.start({ termsVersion: '1.1250' }),
  stop: () => client.stop({}),
  running: () => client.running({}),
  status: () => client.status({}),
  results: () => client.results({ from: '2027-02-01', to: '2027-02-28', by: 'day' }),
  'accounts.connect': () =>
    client.accounts.connect({ connectionId: ID, externalId: '1', parentExternalId: null }),
  'accounts.discover': () => client.accounts.discover({ connectionId: ID }),
  'accounts.identity': () =>
    client.accounts.identity({ platform: 'meta', connectionId: ID, identityId: '1' }),
  'accounts.disconnect': () => client.accounts.disconnect({ accountId: ID }),
});

/** Free text that is a name or a text of ours, or a platform's id: the only places for a sentence. */
const TEXTS = [
  'budget.get terms.version',
  'budget.get terms.accepted.version',
  'budget.get terms.paragraphs.[].text.{}',
  'status needs.[].name',
  'status accounts.[].name',
  'status accounts.[].identity.id',
  'status accounts.[].identity.name',
  'results rows.[].key',
  'results rows.[].label',
  'accounts.discover accounts.[].externalId',
  'accounts.discover accounts.[].parentExternalId',
  'accounts.discover accounts.[].name',
  'accounts.discover accounts.[].timeZone',
  'accounts.discover identities.[].id',
  'accounts.discover identities.[].name',
];

describe('the contract, not mounted yet', () => {
  it('has every procedure with its feature, grant, effect and scope', () => {
    const none = {} as ContractRouterClient<typeof advertising>;
    expect(Object.keys(calls(none)).sort()).toEqual(Object.keys(EXPECTED).sort());
    const metas = Object.fromEntries(Object.entries(OURS).map(([path, { meta }]) => [path, meta]));
    expect(metas).toEqual(
      Object.fromEntries(
        Object.entries(EXPECTED).map(([path, [effect, always]]) => [
          path,
          {
            feature: always ? 'core' : 'advertising.core',
            scope: 'tenant',
            grant: 'config.edit.workflows',
            effect,
            ...(always && { lockExempt: true }),
          },
        ]),
      ),
    );
  });

  it('can be exported like the mounted ones', () => {
    expect(contractToJson(advertising).procedures).toHaveLength(Object.keys(EXPECTED).length);
  });

  it('takes one amount and one list of errors for quote, set and start', () => {
    const { shape: set } = schemas.advertisingBudgetSetInputSchema;
    const { shape: start } = schemas.advertisingStartInputSchema;
    const amount = schemas.advertisingBudgetSchema;
    expect(OURS['budget.quote']?.input).toBe(amount);
    expect(start.amount.unwrap()).toBe(amount);
    expect(set.amountMinor).toBe(amount.shape.amountMinor);
    expect(set.currency).toBe(amount.shape.currency);
    expect(start.maxTotalMinor.unwrap()).toBe(set.maxTotalMinor);
    const errors = schemas.advertisingBudgetSetErrorSchema;
    expect(advertisingErrors.budget.quote).toBe(errors);
    expect(advertisingErrors.budget.set).toBe(errors);
    expect(advertisingErrors.start.options).toEqual([
      schemas.advertisingStartOwnErrorSchema,
      errors,
    ]);
    expect(advertisingErrors.start.options[1]).toBe(errors);
  });

  it.each(Object.entries(OURS))('%s: strict, and null is told from 0', (_, { input, output }) => {
    for (const { path, schema } of [input, output].flatMap((s) => walk(s))) {
      const { type, catchall, innerType } = defOf(schema);
      if (type === 'object')
        expect([path, catchall && defOf(catchall).type]).toEqual([path, 'never']);
      if (type !== 'nullable' || !/(Minor|Percent)$/.test(path)) continue;
      expect([path, schema.safeParse(null).data, schema.safeParse(0).data]).toEqual([
        path,
        null,
        0,
      ]);
      expect([path, innerType?.safeParse(null).success]).toEqual([path, false]);
      expect([path, schema.safeParse(undefined).success]).toEqual([path, false]);
    }
  });

  it('has no place for what staff wrote, a platform said or its fee costs us', () => {
    const open: string[] = [];
    for (const [name, { output }] of Object.entries(OURS)) {
      for (const { path, schema } of walk(output)) {
        expect(`${name} ${path}`).not.toMatch(/platformFee|errorMessage|staffId|reserve/i);
        const isText = defOf(schema).type === 'string';
        if (isText && schema.safeParse('Looks like fraud, see 12.').success)
          open.push(`${name} ${path}`);
      }
    }
    expect(open.sort()).toEqual([...TEXTS].sort());
  });

  it('carries the new total and the first kept day in an issue', () => {
    const issue = (value: object, message: string) =>
      schemas.issueSchema.strict().safeParse({ ...value, message }).success;
    expect(issue({ path: 'maxTotalMinor', code: 'total_changed' }, '84376')).toBe(true);
    expect(issue({ path: 'from', code: 'DAYS_NOT_KEPT' }, '2025-01-25')).toBe(true);
  });
});

/** Design part 41, section 12: screen, what it must do, the procedure, and the member it reads or sends. */
const SCREENS: [screen: string, does: string, procedure: string, member: string][] = [
  ['Advertise', 'one amount', 'start', '> amount.amountMinor'],
  ['Advertise', 'one amount: the one in force', 'budget.get', 'budget.amountMinor'],
  ['Advertise', 'one amount: the one not paid yet', 'budget.get', 'asked.amountMinor'],
  ['Advertise', 'one amount: the least', 'budget.quote', 'minimum.amountMinor'],
  ['Advertise', 'one amount: the most', 'budget.quote', 'ceiling.amountMinor'],
  ['Advertise', 'what it costs: the fee', 'budget.quote', 'monthly.feeMinor'],
  ['Advertise', 'what it costs: the fee in per cent', 'budget.quote', 'feePercent'],
  ['Advertise', 'what it costs: the tax', 'budget.quote', 'monthly.taxMinor'],
  ['Advertise', 'what it costs: a month', 'budget.quote', 'monthly.totalMinor'],
  ['Advertise', 'what it costs: at once', 'budget.quote', 'now.totalMinor'],
  ['Advertise', 'what it costs: paid to the platforms', 'budget.quote', 'connectedMinor'],
  ['Advertise', 'what it costs: why that is not known', 'budget.quote', 'notKnown.[].because'],
  ['Advertise', 'what it costs: agreed to', 'start', '> maxTotalMinor'],
  ['Advertise', 'what it costs: the next charge', 'budget.get', 'funds.nextChargeOn'],
  ['Advertise', 'the terms: the text', 'budget.get', 'terms.paragraphs.[].text'],
  ['Advertise', 'the terms: may they be accepted', 'budget.get', 'terms.ready'],
  ['Advertise', 'the terms: accepted before', 'budget.get', 'terms.accepted.version'],
  ['Advertise', 'the terms: accept', 'start', '> termsVersion'],
  ['Advertise', 'one button: may I', 'budget.get', 'mayOrder'],
  ['Advertise', 'one button: what became of it', 'start', 'state'],
  ['Advertise', 'one button: where to pay', 'start', 'paymentUrl'],
  ['Advertise', 'one button: another amount', 'budget.set', '> amountMinor'],
  ['Advertise', 'one button: only stored', 'budget.set', 'heldBy'],
  ['Advertise', '"only on Facebook"', 'start', '> only'],
  ['Advertise', '"only on Facebook": chosen before', 'budget.get', 'only'],
  ['Advertise', 'stop', 'stop', 'pausing'],
  ['Advertise', 'stop: my money back now', 'stop', '> refundNow'],
  ['Advertise', 'stop: at every stage', 'running', 'mayStop'],
  ['Advertise', 'stop: what we cannot stop', 'running', 'notStoppable.[].platform'],
  ['Advertise', 'stopped by staff', 'status', 'stoppedByStaff'],
  ['Results', 'spending', 'results', 'rows.[].spendMinor'],
  ['Results', 'spending: was it read', 'results', 'rows.[].known'],
  ['Results', 'spending: in all', 'results', 'total.spendMinor'],
  ['Results', 'fee', 'results', 'rows.[].feeMinor'],
  ['Results', 'fee: in all', 'results', 'total.feeMinor'],
  ['Results', 'leads', 'results', 'rows.[].leads'],
  ['Results', 'leads: who counted', 'results', 'leadsFrom'],
  ['Results', 'customers', 'results', 'rows.[].customers'],
  ['Results', 'customers: are they known', 'results', 'customersKnown'],
  ['Results', 'cost of a lead', 'results', 'rows.[].costPerLeadMinor'],
  ['Results', 'cost of a customer', 'results', 'rows.[].costPerCustomerMinor'],
  ['Results', 'where it runs', 'status', 'platforms.[].state'],
  ['Results', 'why it is paused', 'status', 'pausedBecause'],
  ['Results', 'why it is paused: one platform', 'status', 'platforms.[].because'],
  ['Results', 'how fresh: complete to', 'results', 'figuresThrough'],
  ['Results', 'how fresh: read at', 'results', 'figuresReadAt'],
  ['Results', 'how fresh: on the page of the state', 'status', 'figuresReadAt'],
  ['We need something', 'one thing at a time', 'status', 'needs.[].code'],
  ['We need something', 'one thing at a time: of what', 'status', 'needs.[].name'],
  ['We need something', 'one thing at a time: where', 'status', 'needs.[].link'],
  ['We need something', 'access to your Page: which', 'accounts.discover', 'identities.[].name'],
  ['We need something', 'access to your Page: choose', 'accounts.identity', '> identityId'],
  ['We need something', 'access to your Page: chosen', 'status', 'accounts.[].identity.name'],
  ['We need something', 'pay: where', 'budget.get', 'openCharge.paymentUrl'],
  ['We need something', 'pay: how much', 'budget.get', 'openCharge.amountMinor'],
  ['We need something', 'pay: why it is open', 'budget.get', 'openCharge.because'],
  ['We need something', 'an account you have: sign in', 'connections.list', 'items.[].id'],
  ['We need something', 'an account you have: which', 'accounts.discover', 'accounts.[].name'],
  ['We need something', 'an account you have: not ready', 'accounts.discover', 'again'],
  ['We need something', 'an account you have: connect', 'accounts.connect', '> externalId'],
  ['We need something', 'an account you have: leave', 'status', 'accounts.[].accountId'],
  ['We need something', 'an account you have: gone', 'accounts.disconnect', 'pausing'],
];

describe('the three screens of the customer', () => {
  const mounted = procedures({ connections: contract.connections });

  it.each(SCREENS)('%s: %s', (_screen, _does, name, member) => {
    const procedure = OURS[name] ?? mounted[name];
    expect(procedure).toBeDefined();
    const sent = member.startsWith('> ');
    const schema = sent ? procedure?.input : procedure?.output;
    const paths = schema ? walk(schema).map(({ path }) => path) : [];
    expect(paths).toContain(sent ? member.slice(2) : member);
  });

  it('read or send something of every procedure', () => {
    const used = new Set(SCREENS.map(([, , name]) => name));
    expect(Object.keys(EXPECTED).filter((name) => !used.has(name))).toEqual([]);
  });
});
