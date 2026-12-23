// @vitest-environment node
// The pure decisions of automatic posting (design part 18, D18 and L4), as tables of cases.
import { entryTotals, invoiceEntry, type RuleIssue } from '@erp/ledger';
import { describe, expect, it } from 'vitest';
import {
  accountsFrom,
  type DocumentSource,
  issueOf,
  paymentAmounts,
  receivableEffect,
  settlement,
  type TaxAccountRow,
} from '../../../src/ledger/sources/amounts.ts';

const ROLES = {
  receivables: 'a1510',
  fx_gain: 'a3960',
  fx_loss: 'a7960',
  bank: 'a1930',
  card: null,
};

function row(taxCode: string, over: Partial<TaxAccountRow> = {}): TaxAccountRow {
  return {
    taxCode,
    outputAccountId: null,
    inputAccountId: null,
    reverseOutputAccountId: null,
    reverseInputAccountId: null,
    salesAccountId: null,
    ...over,
  };
}

const MAP = accountsFrom(ROLES, [
  row('SE25', { outputAccountId: 'a2611', inputAccountId: 'a2641', salesAccountId: 'a3001' }),
  row('SERC', { reverseOutputAccountId: 'a2614', reverseInputAccountId: 'a2645' }),
  row('OSS', { outputAccountId: 'a2619', salesAccountId: 'a3106' }),
  row('OSS_FI_STD', { outputAccountId: 'a2620' }),
]);

describe('accountsFrom', () => {
  it('gives the role of the settings, or null', () => {
    expect(MAP.role('receivables')).toBe('a1510');
    expect(MAP.role('card')).toBeNull();
    expect(MAP.role('cash')).toBeNull();
    expect(MAP.role('toString')).toBeNull();
  });

  it.each([
    ['SE25', 'output', 'a2611'],
    ['SE25', 'input', 'a2641'],
    ['SE25', 'reverseOutput', null],
    ['SERC', 'reverseOutput', 'a2614'],
    ['SERC', 'reverseInput', 'a2645'],
    ['SE06', 'output', null],
    ['OSS', 'output', 'a2619'],
    ['OSS_DE_STD', 'output', 'a2619'],
    ['OSS_DE_STD', 'input', null],
    // A row of its own wins; a column it leaves empty comes from the family row.
    ['OSS_FI_STD', 'output', 'a2620'],
    // Only `OSS_` codes are of the family.
    ['OSSX', 'output', null],
  ] as const)('taxAccount(%s, %s) is %s', (code, side, account) => {
    expect(MAP.taxAccount(code, side)).toBe(account);
  });

  it.each([
    ['SE25', 'a3001'],
    ['SERC', null],
    ['SE06', null],
    ['OSS_DE_STD', 'a3106'],
    ['OSS_FI_STD', 'a3106'],
  ])('salesAccount(%s) is %s', (code, account) => {
    expect(MAP.salesAccount(code)).toBe(account);
  });

  it('has no OSS account without the family row', () => {
    const map = accountsFrom({}, [row('SE25', { outputAccountId: 'a2611' })]);
    expect(map.taxAccount('OSS_DE_STD', 'output')).toBeNull();
    expect(map.salesAccount('OSS_DE_STD')).toBeNull();
  });

  it('serves the invoice rule an OSS line', () => {
    const result = invoiceEntry(
      {
        kind: 'invoice',
        customerId: null,
        buyerVatNumber: null,
        totalBase: 119,
        lines: [
          {
            netBase: 100,
            taxCode: 'OSS_DE_STD',
            category: 'S',
            supply: 'goods',
            revenueAccountId: MAP.salesAccount('OSS_DE_STD'),
          },
        ],
        taxRows: [{ taxCode: 'OSS_DE_STD', category: 'S', taxableBase: 100, taxBase: 19 }],
      },
      MAP,
    );
    expect(result.ok && result.lines.map((l) => l.accountId)).toEqual(['a1510', 'a3106', 'a2619']);
  });
});

describe('paymentAmounts', () => {
  const eur = { currency: 'EUR', base: 'SEK', dayRate: '11.5', invoiceRate: '11' };
  it.each([
    [
      'a payment in another currency',
      { ...eur, amount: 1000 },
      { ok: true, bankBase: 11500, clearedBase: 11000, refund: false },
    ],
    [
      'a refund',
      { ...eur, amount: -1000 },
      { ok: true, bankBase: 11500, clearedBase: 11000, refund: true },
    ],
    [
      'currencies with other digits',
      {
        amount: 1000,
        currency: 'JPY',
        base: 'USD',
        dayRate: '0.0067',
        invoiceRate: '0.007',
      },
      { ok: true, bankBase: 670, clearedBase: 700, refund: false },
    ],
    [
      'the base currency, without rates',
      { amount: -250, currency: 'SEK', base: 'SEK', dayRate: null, invoiceRate: null },
      { ok: true, bankBase: 250, clearedBase: 250, refund: true },
    ],
    ['no day rate', { ...eur, amount: 1, dayRate: null }, { ok: false, issue: 'no_rate' }],
    ['no invoice rate', { ...eur, amount: 1, invoiceRate: null }, { ok: false, issue: 'no_rate' }],
  ])('%s', (_name, input, answer) => {
    expect(paymentAmounts(input)).toEqual(answer);
  });

  it.each([1.5, Number.NaN, 2 ** 53])('refuses the amount %s', (amount) => {
    expect(() => paymentAmounts({ ...eur, amount })).toThrow(RangeError);
    expect(() => paymentAmounts({ ...eur, amount, base: 'EUR' })).toThrow(RangeError);
  });
});

describe('receivableEffect', () => {
  it.each([
    [{ kind: 'invoice', totalBase: 100 }, 100],
    [{ kind: 'credit_note', totalBase: 100 }, -100],
    [{ kind: 'payment', clearedBase: 100, refund: false }, -100],
    [{ kind: 'payment', clearedBase: 100, refund: true }, 100],
    [{ kind: 'credit_note', totalBase: 0 }, 0],
  ] as const)('%o is %s', (source, effect) => {
    expect(receivableEffect(source)).toBe(effect);
  });

  it('refuses a fraction', () => {
    expect(() => receivableEffect({ kind: 'invoice', totalBase: 0.5 })).toThrow(RangeError);
    expect(() => receivableEffect({ kind: 'payment', clearedBase: 0.5, refund: true })).toThrow(
      RangeError,
    );
  });
});

function src(
  source: string,
  sourceId: string,
  receivableBase: number,
  state: DocumentSource['state'] = 'posted',
  over: Partial<DocumentSource> = {},
): DocumentSource {
  return { source, sourceId, voided: false, state, issue: '', receivableBase, ...over };
}

const INVOICE = src('invoice', 'i', 1000);
const voided = { voided: true };
const skip = (issue: string) => ({ issue });

function settle(own: DocumentSource, others: DocumentSource[], openAmount = 0, map = MAP) {
  return settlement({ openAmount, own, others: Object.freeze(others), customerId: 'c1' }, map);
}

describe('settlement', () => {
  const pay = src('payment', 'p', -990);

  it('empties what is left, with the partner, against fx_loss', () => {
    expect(settle(pay, [INVOICE])).toEqual({
      ok: true,
      lines: [
        { accountId: 'a1510', debit: 0, credit: 10, partnerId: 'c1' },
        { accountId: 'a7960', debit: 10, credit: 0 },
      ],
      receivableBase: -1000,
    });
  });

  it('books against fx_gain when more was cleared than was owed', () => {
    const result = settle(src('payment', 'p', -1003), [INVOICE]);
    expect(result).toMatchObject({ ok: true, receivableBase: -1000 });
    expect(result.ok && result.lines[1]).toEqual({ accountId: 'a3960', debit: 0, credit: 3 });
  });

  const none = { ok: true, lines: [], receivableBase: -990 };

  it('adds nothing while an amount is open', () => {
    expect(settle(pay, [INVOICE], 1)).toEqual(none);
    expect(settle(pay, [INVOICE], -1)).toEqual(none);
  });

  it('adds nothing when nothing is left', () => {
    expect(settle(src('payment', 'p', -1000), [INVOICE])).toMatchObject({
      lines: [],
      receivableBase: -1000,
    });
  });

  it.each([
    ['missing', src('payment', 'q', 0, 'missing')],
    ['failed', src('payment', 'q', 0, 'failed', skip('no_rate'))],
    ['skipped before_start', src('credit_note', 'n', 0, 'skipped', skip('before_start'))],
    ['skipped by_hand', src('payment', 'q', 0, 'skipped', skip('by_hand'))],
  ])('waits while another source is %s', (_name, other) => {
    expect(settle(pay, [INVOICE, other])).toEqual(none);
  });

  it('never closes an invoice that was skipped before_start', () => {
    const skipped = src('invoice', 'i', 0, 'skipped', skip('before_start'));
    expect(settle(pay, [skipped])).toEqual(none);
  });

  it('counts a source that rounded to zero as done', () => {
    const tiny = src('payment', 'q', 0, 'skipped', skip('zero_total'));
    expect(settle(pay, [INVOICE, tiny])).toMatchObject({ receivableBase: -1000 });
  });

  it('books the closing lines alone for a last source that rounds to zero', () => {
    const result = settle(src('payment', 'q', 0), [INVOICE, pay]);
    expect(result).toMatchObject({ ok: true, receivableBase: -10 });
    expect(result.ok && result.lines).toHaveLength(2);
  });

  it('closes nothing at the first of two payments, then only the rounding', () => {
    const first = src('payment', 'p', -500);
    const waiting = src('payment', 'q', 0, 'missing');
    expect(settle(first, [INVOICE, waiting])).toMatchObject({ lines: [], receivableBase: -500 });
    const second = settle(src('payment', 'q', -499), [INVOICE, first]);
    expect(second).toMatchObject({ ok: true, receivableBase: -500 });
    expect(second.ok && second.lines[0]).toMatchObject({ accountId: 'a1510', credit: 1 });
  });

  // Paid (1000), credited at another rate (1005), the payment voided.
  const credit = src('credit_note', 'n', -1005);

  it('lets the void of a posted payment settle', () => {
    const paid = src('payment', 'p', -1000, 'posted', voided);
    const result = settle(src('payment_void', 'p', 1000, 'missing', voided), [
      INVOICE,
      credit,
      paid,
    ]);
    expect(result).toMatchObject({ ok: true, receivableBase: 1005 });
  });

  it('lets the void of a payment never posted settle', () => {
    for (const state of ['missing', 'skipped', 'failed'] as const) {
      const paid = src('payment', 'p', 0, state, voided);
      const result = settle(src('payment_void', 'p', 0, 'missing', voided), [
        INVOICE,
        credit,
        paid,
      ]);
      expect(result).toMatchObject({ ok: true, receivableBase: 5 });
    }
  });

  it('waits for the void while the voided payment is posted', () => {
    const paid = src('payment', 'p', -1000, 'posted', voided);
    const waiting = src('payment_void', 'p', 0, 'missing', voided);
    for (const others of [
      [INVOICE, paid, waiting],
      [INVOICE, paid],
    ]) {
      expect(settle(credit, others)).toMatchObject({ lines: [], receivableBase: -1005 });
    }
    // The voided payment itself, posted late, waits for its void too.
    const late = src('payment', 'p', -1000, 'missing', voided);
    expect(settle(late, [INVOICE, waiting])).toMatchObject({ lines: [] });
  });

  it('does not wait for a voided payment that was never posted', () => {
    const paid = src('payment', 'p', 0, 'missing', voided);
    for (const others of [
      [INVOICE, paid],
      [INVOICE, paid, src('payment_void', 'p', 0, 'missing', voided)],
    ]) {
      expect(settle(credit, others)).toMatchObject({ ok: true, receivableBase: -1000 });
    }
  });

  it('refuses when the map lacks an account it needs', () => {
    const map = accountsFrom({ receivables: 'a1510' }, []);
    expect(settle(pay, [INVOICE], 0, map)).toEqual({
      ok: false,
      issue: { code: 'account_missing', role: 'fx_loss' },
    });
    expect(settle(pay, [INVOICE], 1, map)).toEqual(none);
  });

  it('refuses values that are not safe integers', () => {
    expect(() => settle(pay, [INVOICE], 0.5)).toThrow(RangeError);
    expect(() => settle(src('payment', 'p', Number.NaN), [INVOICE])).toThrow(RangeError);
    expect(() => settle(pay, [src('invoice', 'i', 1.5, 'missing')])).toThrow(RangeError);
    const max = Number.MAX_SAFE_INTEGER;
    expect(() => settle(src('payment', 'p', max), [src('invoice', 'i', max)])).toThrow(RangeError);
  });

  it('gives balanced lines', () => {
    const result = settle(pay, [INVOICE]);
    expect(result.ok && entryTotals(result.lines).difference).toBe(0);
  });
});

describe('issueOf', () => {
  it.each<[RuleIssue, object]>([
    [
      { code: 'account_missing', role: 'bank' },
      { issue: 'account_missing', detail: { role: 'bank' } },
    ],
    [
      { code: 'account_missing', taxCode: 'SE25' },
      { issue: 'account_missing', detail: { taxCode: 'SE25' } },
    ],
    [
      { code: 'source_unbalanced', difference: -2 },
      { issue: 'source_unbalanced', detail: { difference: -2 } },
    ],
  ])('%o', (issue, answer) => {
    expect(issueOf(issue)).toEqual(answer);
  });
});
