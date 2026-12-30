// What staff are told about a line of a platform's invoice, and about an account without one (TADMS26c):
// each verdict against its schema, what is not known, and whose row it is.
import { INVOICE_WHY, invoiceRowSchema, missingInvoiceRowSchema } from '@erp/api-contract-admin';
import { describe, expect, it } from 'vitest';
import {
  type InvoiceFacts,
  invoiceRowOf,
  type MissingInvoiceFacts,
  missingInvoiceRowOf,
  type StoredInvoiceLine,
} from '../../src/advertising/invoice-views.ts';
import { ACCOUNT, BAKERY, EXTERNAL, MARKS, STAFF, T1, T2, time } from './view-facts.ts';

const line = (more: Partial<StoredInvoiceLine> = {}): StoredInvoiceLine => ({
  tenantId: T1,
  platform: 'google',
  month: '2027-02',
  accountId: ACCOUNT,
  externalId: EXTERNAL,
  invoicedMinor: 100_00,
  surchargeMinor: 2_00,
  taxMinor: 19_00,
  currency: 'EUR',
  countedMinor: 98_00,
  ledgerMinor: 98_00,
  unexplainedMinor: 0,
  why: [],
  ok: true,
  comparedAt: time(0),
  acceptedAt: null,
  acceptedNote: null,
  version: 1,
  ...more,
});
const facts = (more: Partial<InvoiceFacts> = {}): InvoiceFacts => ({
  tenant: BAKERY,
  line: line(),
  timeZone: 'Europe/Berlin',
  expected: null,
  setBy: { id: STAFF, name: 'Sam' },
  acceptedBy: null,
  mayMoney: true,
  ...more,
});
const view = (more: Partial<InvoiceFacts> = {}) => {
  const out = invoiceRowOf(facts(more));
  expect(invoiceRowSchema.parse(out)).toEqual(out);
  return out;
};
const of = (more: Partial<StoredInvoiceLine>, rest: Partial<InvoiceFacts> = {}) =>
  view({ line: line(more), ...rest });

describe('invoiceRowOf', () => {
  it('a line that fits', () => {
    expect(view()).toMatchObject({
      verdict: 'fits',
      why: [],
      invoicedMinor: 100_00,
      withTaxMinor: 119_00,
      mediaMinor: 98_00,
      ourCostMinor: 21_00,
      countedMinor: 98_00,
      ledgerMinor: 98_00,
      unexplainedMinor: 0,
      accepted: null,
      mayAct: true,
      accept: { mayAct: false, whyNot: 'not_open' },
    });
  });

  it('a line that differs, with each reason', () => {
    for (const code of INVOICE_WHY) {
      const out = of({ ok: false, why: [code] });
      expect([out.verdict, out.why.map((w) => w.code)]).toEqual(['differs', [code]]);
      expect(out.countedMinor).toBe(code === 'currency' ? null : 98_00);
      expect(out.ledgerMinor).toBe(code === 'currency' ? null : 98_00);
      expect(out.unexplainedMinor).toBe(code === 'currency' ? null : 0);
    }
  });

  it('a line not compared, and a verdict that the row does not bear out', () => {
    for (const more of [
      { comparedAt: null, ok: null },
      { countedMinor: null },
      { ledgerMinor: null },
      { why: ['more'] },
      { ok: false, why: [MARKS] },
    ] satisfies Partial<StoredInvoiceLine>[]) {
      expect(of(more)).toMatchObject({
        verdict: 'not_compared',
        why: [],
        comparedAt: null,
        countedMinor: null,
        ledgerMinor: null,
        unexplainedMinor: null,
      });
    }
  });

  it('a fee that is not certain: no media and no cost, never 0', () => {
    const none = { surchargeMinor: null };
    expect(of(none)).toMatchObject({ mediaMinor: null, ourCostMinor: null, surchargeMinor: null });
    const exact = { expected: { lowMinor: 2_00, highMinor: 2_00 } };
    expect(of(none, exact)).toMatchObject({ mediaMinor: 98_00, ourCostMinor: 21_00 });
    expect(of(none, { expected: { lowMinor: 0, highMinor: 0 } }).mediaMinor).toBe(100_00);
    expect(of(none, { expected: { lowMinor: 1_00, highMinor: 2_00 } }).mediaMinor).toBeNull();
    expect(of(none, { expected: { lowMinor: 200_00, highMinor: 200_00 } }).mediaMinor).toBeNull();
    const unsure = { ...none, ok: false, why: ['surcharge_unsure'] };
    expect(of(unsure, exact).mediaMinor).toBeNull();
    // The fee that the invoice names wins over the one that was expected.
    expect(of({}, { expected: { lowMinor: 3_00, highMinor: 3_00 } }).mediaMinor).toBe(98_00);
  });

  it('accepted once, and only a line that has a rate', () => {
    const by = { id: STAFF, name: 'Sam', email: MARKS };
    const out = of({ acceptedAt: time(1), acceptedNote: 'ZZNOTE' }, { acceptedBy: by, setBy: by });
    expect(out.accepted).toEqual({ by: { id: STAFF, name: 'Sam' }, at: time(1), note: 'ZZNOTE' });
    expect(out.setBy).toEqual({ id: STAFF, name: 'Sam' });
    expect(out.accept.whyNot).toBe('done');
    const held = { ok: false, why: ['tax_unusual'] };
    expect(of({ ...held, invoicedMinor: 0, surchargeMinor: null }).accept.whyNot).toBe('not_known');
    expect(of({ ...held, taxMinor: 101_00 }).accept.whyNot).toBe('not_known');
    expect(of({ ...held, taxMinor: 100_00 }).accept.mayAct).toBe(true);
    const read = of(held, { mayMoney: false });
    expect([read.whyNot, read.accept.whyNot]).toEqual(['no_right', 'no_right']);
    expect(() => of({ acceptedAt: time(1) })).toThrow(/who accepted/);
  });

  it('a tax is accepted only where it is held against the line', () => {
    // Accepted where nothing is wrong with it, a tax of 0 would set a rate of 0.
    for (const code of INVOICE_WHY) {
      const { accept } = of({ ok: false, why: [code] });
      expect(accept.whyNot, code).toBe(code === 'tax_unusual' ? null : 'not_open');
    }
    expect(of({ taxMinor: 0 }).accept.mayAct).toBe(false);
    expect(of({ ok: false, why: ['more', 'tax_unusual'] }).accept.mayAct).toBe(true);
  });

  it('throws for a line of another customer', () => {
    for (const more of [
      { line: line({ tenantId: T2, acceptedNote: MARKS }) },
      { line: line({ tenantId: null }) },
      { tenant: null },
    ]) {
      expect(() => invoiceRowOf(facts(more))).toThrow(/another customer/);
      expect(() => invoiceRowOf(facts(more))).not.toThrow(/ZZ/);
    }
    expect(view({ tenant: null, line: line({ tenantId: null, accountId: null }) })).toMatchObject({
      tenantId: null,
      tenantName: null,
    });
  });
});

describe('missingInvoiceRowOf', () => {
  const missing = (more: Partial<MissingInvoiceFacts> = {}) => {
    const out = missingInvoiceRowOf({
      tenant: BAKERY,
      tenantId: T1,
      platform: 'meta',
      month: '2027-02',
      accountId: ACCOUNT,
      externalId: EXTERNAL,
      timeZone: 'UTC',
      currency: 'EUR',
      counted: { minor: 40_00, currency: 'EUR', complete: true },
      ledger: { minor: 39_00, currency: 'EUR' },
      mayMoney: true,
      ...more,
    });
    expect(missingInvoiceRowSchema.parse(out)).toEqual(out);
    return out;
  };

  it('says what is known of the month', () => {
    expect(missing()).toMatchObject({
      countedMinor: 40_00,
      ledgerMinor: 39_00,
      mayAct: true,
      whyText: expect.any(String),
    });
    expect(missing({ mayMoney: false }).whyNot).toBe('no_right');
  });

  it('a figure that is not known, not settled or of another currency is null', () => {
    const none = missing({ counted: null, ledger: null, currency: null });
    expect(none).toMatchObject({ countedMinor: null, ledgerMinor: null, currencyDigits: null });
    const partly = missing({ counted: { minor: 1, currency: 'EUR', complete: false } });
    expect(partly.countedMinor).toBeNull();
    const other = missing({ ledger: { minor: 1, currency: 'USD' } });
    expect(other.ledgerMinor).toBeNull();
    expect(missing({ currency: null }).currency).toBe('EUR');
  });

  it('throws for another customer', () => {
    expect(() => missing({ tenantId: T2 })).toThrow(/another customer/);
    expect(() => missing({ tenant: null })).toThrow(/another customer/);
  });
});
