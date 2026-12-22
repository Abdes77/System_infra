// @vitest-environment node
// KPI KP1: 5,000 generated sound invoices and credit notes all post balanced entries.
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import { checkEntry, type EntryLine, invoiceEntry, reverseLines } from '../../src/index.ts';
import { accountMap } from '../helpers/account-map.ts';
import { GENERATED_TAX_CODES, generateInvoices, INVOICE_SEED } from './invoice-generate.ts';

const INVOICES = generateInvoices(INVOICE_SEED, 5000);
const RESULTS = INVOICES.map(({ input, roles, taxAccounts }) =>
  invoiceEntry(input, accountMap(roles, taxAccounts)),
);

/** The lines of a sound result; an empty list for a refusal (the `ok` property reports those). */
function linesOf(i: number): EntryLine[] {
  const result = RESULTS[i];
  return result?.ok ? result.lines : [];
}

/** The first 20 indices where `holds` is false or throws. */
function failing(holds: (i: number) => boolean): number[] {
  const out: number[] = [];
  for (let i = 0; i < INVOICES.length && out.length < 20; i++) {
    let ok = false;
    try {
      ok = holds(i);
    } catch {
      ok = false;
    }
    if (!ok) out.push(i);
  }
  return out;
}

function invoiceAt(i: number) {
  return INVOICES[i] as (typeof INVOICES)[number];
}

function sign(i: number): 1 | -1 {
  return invoiceAt(i).input.kind === 'credit_note' ? -1 : 1;
}

/** Debit minus credit of the lines on the accounts of `accounts`. */
function net(lines: readonly EntryLine[], accounts: ReadonlySet<string>): number {
  return lines.reduce((sum, l) => (accounts.has(l.accountId) ? sum + l.debit - l.credit : sum), 0);
}

describe('invoiceEntry over 5,000 generated invoices', () => {
  it('generates the same invoices for one seed, as the step asks', { timeout: 30_000 }, () => {
    expect(INVOICES).toHaveLength(5000);
    expect(generateInvoices(INVOICE_SEED, 200)).toEqual(INVOICES.slice(0, 200));
    const credit = INVOICES.filter((g) => g.input.kind === 'credit_note').length;
    expect(credit).toBeGreaterThan(1400);
    expect(credit).toBeLessThan(1950);
    const vat = INVOICES.filter((g) => g.input.buyerVatNumber !== null).length;
    expect(vat).toBeGreaterThan(2200);
    expect(vat).toBeLessThan(2800);
    const codes = new Set(INVOICES.flatMap((g) => g.input.lines.map((l) => l.taxCode)));
    expect(codes.size).toBe(GENERATED_TAX_CODES.length);
    const sizes = new Set(INVOICES.map((g) => g.input.lines.length));
    expect(Math.min(...sizes)).toBe(1);
    expect(Math.max(...sizes)).toBe(12);
  });

  it('has bases that add up to their tax rows', { timeout: 30_000 }, () => {
    expect(
      failing((i) => {
        const { input } = invoiceAt(i);
        const nets = input.lines.reduce((s, l) => s + l.netBase, 0);
        const tax = input.taxRows.reduce((s, r) => s + r.taxBase, 0);
        return (
          input.totalBase === nets + tax &&
          input.taxRows.every(
            (r) =>
              r.taxableBase ===
              input.lines.filter((l) => l.taxCode === r.taxCode).reduce((s, l) => s + l.netBase, 0),
          )
        );
      }),
    ).toEqual([]);
  });

  it('posts every invoice', { timeout: 30_000 }, () => {
    expect(failing((i) => RESULTS[i]?.ok === true)).toEqual([]);
  });

  it('gives a balanced entry (no lines only for a total of 0)', { timeout: 30_000 }, () => {
    expect(
      failing((i) => {
        const lines = linesOf(i);
        if (lines.length === 0) return invoiceAt(i).input.totalBase === 0;
        return checkEntry(lines).length === 0;
      }),
    ).toEqual([]);
  });

  it('debits receivables with the total (credited for a credit note)', { timeout: 30_000 }, () => {
    expect(
      failing((i) => {
        const { input, roles } = invoiceAt(i);
        const receivables = new Set([roles.receivables as string]);
        return net(linesOf(i), receivables) === sign(i) * input.totalBase;
      }),
    ).toEqual([]);
  });

  it('credits revenue with the nets (debited for a credit note)', { timeout: 30_000 }, () => {
    expect(
      failing((i) => {
        const { input, roles } = invoiceAt(i);
        const revenue = new Set<string>();
        for (const [role, account] of Object.entries(roles)) {
          if (role.startsWith('sales_')) revenue.add(account);
        }
        for (const l of input.lines)
          if (l.revenueAccountId !== null) revenue.add(l.revenueAccountId);
        const nets = input.lines.reduce((s, l) => s + l.netBase, 0);
        return -net(linesOf(i), revenue) === sign(i) * nets;
      }),
    ).toEqual([]);
  });

  it('carries the party on every line', { timeout: 30_000 }, () => {
    expect(
      failing((i) => {
        const { customerId, buyerVatNumber } = invoiceAt(i).input;
        return linesOf(i).every(
          (l) =>
            (customerId === null ? !('partnerId' in l) : l.partnerId === customerId) &&
            (buyerVatNumber === null ? !('vatNumber' in l) : l.vatNumber === buyerVatNumber),
        );
      }),
    ).toEqual([]);
  });

  it("gives a credit note the invoice's lines reversed", { timeout: 30_000 }, () => {
    expect(
      failing((i) => {
        const { input, roles, taxAccounts } = invoiceAt(i);
        if (input.kind !== 'credit_note') return true;
        const asInvoice = invoiceEntry(
          { ...input, kind: 'invoice' },
          accountMap(roles, taxAccounts),
        );
        if (!asInvoice.ok) return false;
        return isDeepStrictEqual(linesOf(i), reverseLines(asInvoice.lines));
      }),
    ).toEqual([]);
  });
});
