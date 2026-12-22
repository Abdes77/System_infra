// The payment rule's case tables. Every expected result is worked out by hand from design part 18,
// section 4.1 "Payment rule" and D18: the method's account debited with the bank amount,
// receivables credited with the amount cleared (with the customer as partner), the difference to
// `fx_gain` (bank more) or `fx_loss` (bank less); a refund swaps every side; lines merge (a line
// of 0 disappears); the first refusal wins (method role, receivables, exchange role).
import type { PaymentPostingInput, RuleResult } from '../../src/index.ts';

export type PaymentCase = {
  name: string;
  input: PaymentPostingInput;
  roles: Record<string, string>;
  expected: RuleResult;
};

export type SettlementCase = {
  name: string;
  left: number;
  roles: Record<string, string>;
  customerId?: string | null;
  expected: RuleResult;
};

/** All seven payment roles, each on its own account. */
const ROLES: Record<string, string> = {
  bank: 'acc-1930',
  card: 'acc-1580',
  cash: 'acc-1910',
  other_payment: 'acc-1940',
  receivables: 'acc-1510',
  fx_gain: 'acc-3960',
  fx_loss: 'acc-7960',
};

/** `ROLES` without the named roles. */
function without(...keys: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, account] of Object.entries(ROLES)) if (!keys.includes(key)) out[key] = account;
  return out;
}

// Builder of the input only; expected lines are written out in full.
function pay(
  method: PaymentPostingInput['method'],
  bankBase: number,
  clearedBase: number,
  customerId: string | null = 'cust-1',
  refund = false,
): PaymentPostingInput {
  return { method, bankBase, clearedBase, customerId, refund };
}

export const PAYMENT_CASES: PaymentCase[] = [
  // Each method, at the invoice's rate, at a gain and at a loss.
  {
    name: 'bank payment at the invoice rate',
    input: pay('bank', 10000, 10000),
    roles: ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1930', debit: 10000, credit: 0 },
        { accountId: 'acc-1510', debit: 0, credit: 10000, partnerId: 'cust-1' },
      ],
    },
  },
  {
    name: 'bank payment with an exchange gain',
    input: pay('bank', 10250, 10000),
    roles: ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1930', debit: 10250, credit: 0 },
        { accountId: 'acc-1510', debit: 0, credit: 10000, partnerId: 'cust-1' },
        { accountId: 'acc-3960', debit: 0, credit: 250 },
      ],
    },
  },
  {
    name: 'bank payment with an exchange loss',
    input: pay('bank', 9800, 10000),
    roles: ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1930', debit: 9800, credit: 0 },
        { accountId: 'acc-1510', debit: 0, credit: 10000, partnerId: 'cust-1' },
        { accountId: 'acc-7960', debit: 200, credit: 0 },
      ],
    },
  },
  {
    name: 'card payment at the invoice rate',
    input: pay('card', 4999, 4999, 'cust-2'),
    roles: ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1580', debit: 4999, credit: 0 },
        { accountId: 'acc-1510', debit: 0, credit: 4999, partnerId: 'cust-2' },
      ],
    },
  },
  {
    name: 'card payment with an exchange gain',
    input: pay('card', 5100, 5000),
    roles: ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1580', debit: 5100, credit: 0 },
        { accountId: 'acc-1510', debit: 0, credit: 5000, partnerId: 'cust-1' },
        { accountId: 'acc-3960', debit: 0, credit: 100 },
      ],
    },
  },
  {
    name: 'card payment with an exchange loss',
    input: pay('card', 4900, 5000),
    roles: ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1580', debit: 4900, credit: 0 },
        { accountId: 'acc-1510', debit: 0, credit: 5000, partnerId: 'cust-1' },
        { accountId: 'acc-7960', debit: 100, credit: 0 },
      ],
    },
  },
  {
    name: 'cash payment without a customer carries no partner',
    input: pay('cash', 300, 300, null),
    roles: ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1910', debit: 300, credit: 0 },
        { accountId: 'acc-1510', debit: 0, credit: 300 },
      ],
    },
  },
  {
    name: 'cash payment with a gain of one cent',
    input: pay('cash', 301, 300),
    roles: ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1910', debit: 301, credit: 0 },
        { accountId: 'acc-1510', debit: 0, credit: 300, partnerId: 'cust-1' },
        { accountId: 'acc-3960', debit: 0, credit: 1 },
      ],
    },
  },
  {
    name: 'cash payment with a loss of one cent',
    input: pay('cash', 299, 300),
    roles: ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1910', debit: 299, credit: 0 },
        { accountId: 'acc-1510', debit: 0, credit: 300, partnerId: 'cust-1' },
        { accountId: 'acc-7960', debit: 1, credit: 0 },
      ],
    },
  },
  {
    name: 'other payment at the invoice rate',
    input: pay('other', 777, 777),
    roles: ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1940', debit: 777, credit: 0 },
        { accountId: 'acc-1510', debit: 0, credit: 777, partnerId: 'cust-1' },
      ],
    },
  },
  {
    name: 'other payment with an exchange gain',
    input: pay('other', 1000, 999),
    roles: ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1940', debit: 1000, credit: 0 },
        { accountId: 'acc-1510', debit: 0, credit: 999, partnerId: 'cust-1' },
        { accountId: 'acc-3960', debit: 0, credit: 1 },
      ],
    },
  },
  {
    name: 'other payment with an exchange loss',
    input: pay('other', 700, 777),
    roles: ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1940', debit: 700, credit: 0 },
        { accountId: 'acc-1510', debit: 0, credit: 777, partnerId: 'cust-1' },
        { accountId: 'acc-7960', debit: 77, credit: 0 },
      ],
    },
  },
  // Refunds swap every side.
  {
    name: 'bank refund at the invoice rate',
    input: pay('bank', 10000, 10000, 'cust-1', true),
    roles: ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1930', debit: 0, credit: 10000 },
        { accountId: 'acc-1510', debit: 10000, credit: 0, partnerId: 'cust-1' },
      ],
    },
  },
  {
    name: 'card refund with a gain books the gain on the debit side',
    input: pay('card', 5100, 5000, 'cust-1', true),
    roles: ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1580', debit: 0, credit: 5100 },
        { accountId: 'acc-1510', debit: 5000, credit: 0, partnerId: 'cust-1' },
        { accountId: 'acc-3960', debit: 100, credit: 0 },
      ],
    },
  },
  {
    name: 'cash refund with a loss books the loss on the credit side',
    input: pay('cash', 4900, 5000, 'cust-3', true),
    roles: ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1910', debit: 0, credit: 4900 },
        { accountId: 'acc-1510', debit: 5000, credit: 0, partnerId: 'cust-3' },
        { accountId: 'acc-7960', debit: 0, credit: 100 },
      ],
    },
  },
  {
    name: 'other refund without a customer',
    input: pay('other', 250, 250, null, true),
    roles: ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1940', debit: 0, credit: 250 },
        { accountId: 'acc-1510', debit: 250, credit: 0 },
      ],
    },
  },
  // A line of 0 disappears.
  {
    name: 'a bank amount of 0 leaves only receivables and the loss',
    input: pay('bank', 0, 1200),
    roles: ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 0, credit: 1200, partnerId: 'cust-1' },
        { accountId: 'acc-7960', debit: 1200, credit: 0 },
      ],
    },
  },
  {
    name: 'a refund with a bank amount of 0',
    input: pay('card', 0, 1200, 'cust-1', true),
    roles: ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 1200, credit: 0, partnerId: 'cust-1' },
        { accountId: 'acc-7960', debit: 0, credit: 1200 },
      ],
    },
  },
  {
    name: 'a cleared amount of 0 leaves only the bank and the gain',
    input: pay('bank', 50, 0),
    roles: ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1930', debit: 50, credit: 0 },
        { accountId: 'acc-3960', debit: 0, credit: 50 },
      ],
    },
  },
  {
    name: 'the largest safe amounts',
    input: pay('bank', 9_007_199_254_740_991, 9_007_199_254_740_990),
    roles: ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1930', debit: 9_007_199_254_740_991, credit: 0 },
        { accountId: 'acc-1510', debit: 0, credit: 9_007_199_254_740_990, partnerId: 'cust-1' },
        { accountId: 'acc-3960', debit: 0, credit: 1 },
      ],
    },
  },
  // Roles sharing an account merge.
  {
    name: 'bank and fx_gain on one account net to one line',
    input: pay('bank', 10250, 10000),
    roles: { ...ROLES, fx_gain: 'acc-1930' },
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1930', debit: 10000, credit: 0 },
        { accountId: 'acc-1510', debit: 0, credit: 10000, partnerId: 'cust-1' },
      ],
    },
  },
  {
    name: 'fx_gain and fx_loss on one account',
    input: pay('bank', 9800, 10000),
    roles: { ...ROLES, fx_loss: 'acc-3960' },
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1930', debit: 9800, credit: 0 },
        { accountId: 'acc-1510', debit: 0, credit: 10000, partnerId: 'cust-1' },
        { accountId: 'acc-3960', debit: 200, credit: 0 },
      ],
    },
  },
  {
    name: 'card on the bank account',
    input: pay('card', 600, 600),
    roles: { ...ROLES, card: 'acc-1930' },
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1930', debit: 600, credit: 0 },
        { accountId: 'acc-1510', debit: 0, credit: 600, partnerId: 'cust-1' },
      ],
    },
  },
  {
    name: 'the partner keeps receivables apart from fx_loss on the same account',
    input: pay('cash', 900, 1000),
    roles: { ...ROLES, fx_loss: 'acc-1510' },
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1910', debit: 900, credit: 0 },
        { accountId: 'acc-1510', debit: 0, credit: 1000, partnerId: 'cust-1' },
        { accountId: 'acc-1510', debit: 100, credit: 0 },
      ],
    },
  },
  {
    name: 'without a customer receivables and fx_loss on the same account merge',
    input: pay('cash', 900, 1000, null),
    roles: { ...ROLES, fx_loss: 'acc-1510' },
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1910', debit: 900, credit: 0 },
        { accountId: 'acc-1510', debit: 0, credit: 900 },
      ],
    },
  },
  // Refusals, in the order method role, receivables, exchange role.
  {
    name: 'bank unmapped',
    input: pay('bank', 100, 100),
    roles: without('bank'),
    expected: { ok: false, issue: { code: 'account_missing', role: 'bank' } },
  },
  {
    name: 'card unmapped',
    input: pay('card', 100, 100),
    roles: without('card'),
    expected: { ok: false, issue: { code: 'account_missing', role: 'card' } },
  },
  {
    name: 'cash unmapped',
    input: pay('cash', 100, 100),
    roles: without('cash'),
    expected: { ok: false, issue: { code: 'account_missing', role: 'cash' } },
  },
  {
    name: 'other_payment unmapped for the method other',
    input: pay('other', 100, 100),
    roles: without('other_payment'),
    expected: { ok: false, issue: { code: 'account_missing', role: 'other_payment' } },
  },
  {
    name: 'receivables unmapped',
    input: pay('bank', 100, 100),
    roles: without('receivables'),
    expected: { ok: false, issue: { code: 'account_missing', role: 'receivables' } },
  },
  {
    name: 'fx_gain unmapped for a gain',
    input: pay('bank', 101, 100),
    roles: without('fx_gain'),
    expected: { ok: false, issue: { code: 'account_missing', role: 'fx_gain' } },
  },
  {
    name: 'fx_loss unmapped for a loss',
    input: pay('card', 99, 100),
    roles: without('fx_loss'),
    expected: { ok: false, issue: { code: 'account_missing', role: 'fx_loss' } },
  },
  {
    name: 'fx_loss unmapped for a refund with a loss',
    input: pay('cash', 99, 100, 'cust-1', true),
    roles: without('fx_loss'),
    expected: { ok: false, issue: { code: 'account_missing', role: 'fx_loss' } },
  },
  {
    name: 'the method role wins over receivables',
    input: pay('card', 99, 100),
    roles: without('card', 'receivables', 'fx_loss'),
    expected: { ok: false, issue: { code: 'account_missing', role: 'card' } },
  },
  {
    name: 'receivables wins over fx_gain',
    input: pay('bank', 101, 100),
    roles: without('receivables', 'fx_gain'),
    expected: { ok: false, issue: { code: 'account_missing', role: 'receivables' } },
  },
  {
    name: 'no difference needs neither exchange role',
    input: pay('bank', 100, 100),
    roles: without('fx_gain', 'fx_loss'),
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1930', debit: 100, credit: 0 },
        { accountId: 'acc-1510', debit: 0, credit: 100, partnerId: 'cust-1' },
      ],
    },
  },
  {
    name: 'a gain needs no fx_loss',
    input: pay('other', 120, 100),
    roles: without('fx_loss'),
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1940', debit: 120, credit: 0 },
        { accountId: 'acc-1510', debit: 0, credit: 100, partnerId: 'cust-1' },
        { accountId: 'acc-3960', debit: 0, credit: 20 },
      ],
    },
  },
  {
    name: 'only the method of the payment is needed',
    input: pay('cash', 100, 100),
    roles: without('bank', 'card', 'other_payment'),
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1910', debit: 100, credit: 0 },
        { accountId: 'acc-1510', debit: 0, credit: 100, partnerId: 'cust-1' },
      ],
    },
  },
];

export const SETTLEMENT_CASES: SettlementCase[] = [
  {
    name: 'one cent left owed is a loss',
    left: 1,
    roles: ROLES,
    customerId: 'cust-1',
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 0, credit: 1, partnerId: 'cust-1' },
        { accountId: 'acc-7960', debit: 1, credit: 0 },
      ],
    },
  },
  {
    name: 'three cents left owed without a customer',
    left: 3,
    roles: ROLES,
    customerId: null,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 0, credit: 3 },
        { accountId: 'acc-7960', debit: 3, credit: 0 },
      ],
    },
  },
  {
    name: 'a large amount left owed',
    left: 1_000_000,
    roles: ROLES,
    customerId: 'cust-9',
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 0, credit: 1_000_000, partnerId: 'cust-9' },
        { accountId: 'acc-7960', debit: 1_000_000, credit: 0 },
      ],
    },
  },
  {
    name: 'one cent overpaid is a gain',
    left: -1,
    roles: ROLES,
    customerId: 'cust-1',
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 1, credit: 0, partnerId: 'cust-1' },
        { accountId: 'acc-3960', debit: 0, credit: 1 },
      ],
    },
  },
  {
    name: 'two cents overpaid, the customer left out',
    left: -2,
    roles: ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 2, credit: 0 },
        { accountId: 'acc-3960', debit: 0, credit: 2 },
      ],
    },
  },
  {
    name: 'nothing left gives no lines',
    left: 0,
    roles: ROLES,
    customerId: 'cust-1',
    expected: { ok: true, lines: [] },
  },
  {
    name: 'nothing left needs no account',
    left: 0,
    roles: {},
    expected: { ok: true, lines: [] },
  },
  {
    name: 'receivables unmapped',
    left: 1,
    roles: without('receivables'),
    expected: { ok: false, issue: { code: 'account_missing', role: 'receivables' } },
  },
  {
    name: 'fx_loss unmapped for an amount owed',
    left: 2,
    roles: without('fx_loss'),
    expected: { ok: false, issue: { code: 'account_missing', role: 'fx_loss' } },
  },
  {
    name: 'fx_gain unmapped for an overpayment',
    left: -2,
    roles: without('fx_gain'),
    expected: { ok: false, issue: { code: 'account_missing', role: 'fx_gain' } },
  },
  {
    name: 'receivables wins over fx_loss',
    left: 5,
    roles: without('receivables', 'fx_loss'),
    expected: { ok: false, issue: { code: 'account_missing', role: 'receivables' } },
  },
  {
    name: 'an amount owed needs no fx_gain',
    left: 4,
    roles: without('fx_gain'),
    customerId: 'cust-4',
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 0, credit: 4, partnerId: 'cust-4' },
        { accountId: 'acc-7960', debit: 4, credit: 0 },
      ],
    },
  },
];
