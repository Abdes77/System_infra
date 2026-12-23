// The stories of what a company paid (revenue-stories/) are the measure of the code that is built after
// them. This file checks the stories themselves, without the arithmetic of the rules: that they are
// complete, and that what is written twice agrees.
import { readFileSync } from 'node:fs';
import type Stripe from 'stripe';
import { describe, expect, it } from 'vitest';
import { MONEY_STORIES } from './revenue-stories/invoices.ts';
import type { MoneyStory, OwnedRow, RevenueRow, WindowStory } from './revenue-stories/shapes.ts';
import { WINDOW_STORIES } from './revenue-stories/windows.ts';

const numbered = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, i) => `${prefix}${String(i + 1).padStart(2, '0')}`);
const add = (numbers: readonly number[]) => numbers.reduce((sum, n) => sum + n, 0);
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();
const rowsFrom = (story: MoneyStory, source: string, id: string) =>
  story.rows.filter((r) => r.source === source && r.sourceId === id);
const key = (r: RevenueRow) => `${r.source} ${r.sourceId} ${r.line}`;
const inclusive = (line: Stripe.InvoiceLineItem) =>
  add((line.taxes ?? []).filter((t) => t.tax_behavior === 'inclusive').map((t) => t.amount));
const exclusive = (line: Stripe.InvoiceLineItem) =>
  add((line.taxes ?? []).filter((t) => t.tax_behavior === 'exclusive').map((t) => t.amount));
const discounts = (line: Stripe.InvoiceLineItem) =>
  add((line.discount_amounts ?? []).map((d) => d.amount));

/** What holds for every stored row, whatever story it stands in. */
function checkRow(row: RevenueRow) {
  expect(Number.isSafeInteger(row.amountMinor), key(row)).toBe(true);
  expect(row.amountMinor, key(row)).not.toBe(0);
  expect(row.currency).toMatch(/^[A-Z]{3}$/);
  for (const time of [row.paidAt, row.periodFrom, row.periodTo]) {
    expect(new Date(time).toISOString()).toBe(time);
  }
  expect(row.periodFrom < row.periodTo, key(row)).toBe(true);
  // The database refuses a payment ahead of its clock.
  expect(row.paidAt >= '2025-06-01' && row.paidAt < '2026-06-21', key(row)).toBe(true);
}

describe('the 28 money stories', () => {
  it('are complete, each with ids of its own', () => {
    expect(MONEY_STORIES.map((s) => s.id)).toEqual(numbered('MS', 28));
    expect(new Set(MONEY_STORIES.map((s) => s.title)).size).toBe(28);
    expect(new Set(MONEY_STORIES.map((s) => s.invoice.id)).size).toBe(28);
    const lines = MONEY_STORIES.flatMap((s) => s.lines.map((l) => l.id));
    expect(new Set(lines).size).toBe(lines.length);
    const rows = MONEY_STORIES.flatMap((s) => s.rows.map(key));
    expect(new Set(rows).size).toBe(rows.length);
  });

  it('hold the kinds of invoice and return the rules speak of', () => {
    const some = (test: (s: MoneyStory) => boolean) => MONEY_STORIES.some(test);
    expect(some((s) => s.invoice.total_excluding_tax === null)).toBe(true);
    const netUnnamed = (s: MoneyStory) => s.invoice.total_excluding_tax === null;
    expect(some((s) => netUnnamed(s) && s.lines.some((l) => inclusive(l) > 0))).toBe(true);
    expect(some((s) => netUnnamed(s) && s.lines.some((l) => exclusive(l) > 0))).toBe(true);
    expect(some((s) => s.invoice.parent === null)).toBe(true);
    expect(some((s) => s.invoice.total < 0)).toBe(true);
    expect(some((s) => s.invoice.total === 0)).toBe(true);
    expect(some((s) => s.invoice.total > 0 && s.invoice.amount_paid === 0)).toBe(true);
    expect(some((s) => s.invoice.amount_paid_off_stripe === s.invoice.amount_paid)).toBe(true);
    expect(some((s) => s.invoice.lines.has_more && s.lines.length === 12)).toBe(true);
    expect(some((s) => s.lines.some((l) => inclusive(l) > 0))).toBe(true);
    expect(some((s) => s.lines.some((l) => exclusive(l) > 0))).toBe(true);
    expect(some((s) => s.lines.some((l) => l.discount_amounts?.length === 2))).toBe(true);
    expect(some((s) => s.rows.some((r) => r.source === 'refund' && r.amountMinor > 0))).toBe(true);
    expect(some((s) => s.noRow?.some((n) => n.status === 'pending') ?? false)).toBe(true);
    const currencies = new Set(MONEY_STORIES.map((s) => s.invoice.currency));
    expect(currencies.has('jpy') && currencies.has('kwd')).toBe(true);
    const sources = new Set(MONEY_STORIES.flatMap((s) => s.returns.map((r) => r.source)));
    expect([...sources].sort()).toEqual(['dispute', 'dispute_won', 'refund', 'refund_failed']);
  });

  it.each(MONEY_STORIES)('$id: the header of the invoice agrees with its lines ($title)', (s) => {
    const { invoice, lines } = s;
    expect(invoice.lines.data).toEqual(lines.slice(0, 10));
    expect(invoice.lines.has_more).toBe(lines.length > 10);
    for (const line of lines) {
      expect(line.invoice).toBe(invoice.id);
      expect(line.currency).toBe(invoice.currency);
    }

    expect(invoice.subtotal).toBe(add(lines.map((l) => l.amount)));
    const off = add(lines.map(discounts));
    expect(add((invoice.total_discount_amounts ?? []).map((d) => d.amount))).toBe(off);
    const onTop = add(lines.map(exclusive));
    expect(invoice.total).toBe(invoice.subtotal - off + onTop + invoice.amount_shipping);

    for (const tax of invoice.total_taxes ?? []) {
      const same = lines
        .flatMap((l) => l.taxes ?? [])
        .filter((t) => t.tax_rate_details?.tax_rate === tax.tax_rate_details?.tax_rate);
      expect(tax.amount).toBe(add(same.map((t) => t.amount)));
      for (const t of same) expect(t.tax_behavior).toBe(tax.tax_behavior);
    }
    const taxes = add((invoice.total_taxes ?? []).map((t) => t.amount));
    expect(taxes).toBe(onTop + add(lines.map(inclusive)));
    const net = invoice.total - taxes;
    if (invoice.total_excluding_tax !== null) expect(invoice.total_excluding_tax).toBe(net);

    const weights = add(lines.map((l) => l.amount - discounts(l) - inclusive(l)));
    if (s.offNet === undefined) expect(weights).toBe(net);
    else expect(weights).not.toBe(net);

    // Money, the balance and what is still open cover the total; a credit stays in the balance.
    const balance = (invoice.ending_balance ?? 0) - invoice.starting_balance;
    expect(invoice.amount_paid + invoice.amount_remaining + balance).toBe(invoice.total);
    expect(invoice.amount_paid_off_stripe ?? 0).toBeLessThanOrEqual(invoice.amount_paid);
  });

  it.each(MONEY_STORIES)('$id: the rows are rows of this invoice and add up to its sum', (s) => {
    for (const row of s.rows) {
      checkRow(row);
      expect(row.invoice).toBe(s.invoice.id);
      expect(row.subscription).toBe(s.invoice.parent?.subscription_details?.subscription);
      expect(row.currency).toBe(s.invoice.currency.toUpperCase());
      expect(row.paidAt).toBe(iso(s.invoice.status_transitions.paid_at ?? s.invoice.created));
      const line = s.lines.find((l) => l.id === row.line);
      expect([row.periodFrom, row.periodTo]).toEqual([
        iso(line?.period.start ?? 0),
        iso(line?.period.end ?? 0),
      ]);
    }
    expect(add(rowsFrom(s, 'invoice', s.invoice.id).map((r) => r.amountMinor))).toBe(s.sum);
    // Every row comes from the invoice or from a return the story names.
    const named = [{ source: 'invoice', id: s.invoice.id }, ...s.returns];
    const count = add(named.map((n) => rowsFrom(s, n.source, n.id).length));
    expect(s.rows).toHaveLength(count);
  });

  it.each(MONEY_STORIES.filter((s) => s.returns.length > 0))(
    '$id: every return has rows with the sign of its source, for the days of the invoice',
    (s) => {
      const paid = rowsFrom(s, 'invoice', s.invoice.id);
      for (const back of s.returns) {
        const rows = rowsFrom(s, back.source, back.id);
        const givesBack = back.source === 'refund_failed' || back.source === 'dispute_won';
        expect(add(rows.map((r) => r.amountMinor))).toBe(back.sum);
        expect(Math.sign(back.sum)).toBe(givesBack ? 1 : -1);
        for (const row of rows) {
          const first = paid.find((r) => r.line === row.line);
          expect([row.paidAt, row.periodFrom, row.periodTo]).toEqual([
            first?.paidAt,
            first?.periodFrom,
            first?.periodTo,
          ]);
        }
        if (givesBack) {
          const source = back.source === 'refund_failed' ? 'refund' : 'dispute';
          const taken = rowsFrom(s, source, back.id);
          expect(taken.map((r) => [r.line, -r.amountMinor])).toEqual(
            rows.map((r) => [r.line, r.amountMinor]),
          );
        }
      }
      const amounts = s.returns.filter((r) => r.source === 'refund' || r.source === 'dispute');
      const byCard = s.invoice.amount_paid - (s.invoice.amount_paid_off_stripe ?? 0);
      expect(add(amounts.map((r) => r.amount))).toBeLessThanOrEqual(byCard);
    },
  );

  it('hold whole numbers only', () => {
    const whole = (value: unknown): boolean =>
      typeof value === 'number'
        ? Number.isSafeInteger(value)
        : typeof value !== 'object' || value === null || Object.values(value).every(whole);
    for (const s of MONEY_STORIES) expect(whole(s), s.id).toBe(true);
  });
});

describe('the 12 window stories', () => {
  it('are complete, and hold values, zeros and nulls', () => {
    expect(WINDOW_STORIES.map((s) => s.id)).toEqual(numbered('WS', 12));
    expect(new Set(WINDOW_STORIES.map((s) => s.title)).size).toBe(12);
    const values = WINDOW_STORIES.map((s) => s.value);
    expect(values.filter((v) => v === null)).toHaveLength(2);
    expect(values.filter((v) => v === 0)).toHaveLength(3);
    const units = WINDOW_STORIES.map((s) => s.unit.unit.startsWith('user:'));
    expect(new Set(units)).toEqual(new Set([true, false]));
  });

  it('hold the periods, payments and rates that are easy to get wrong', () => {
    const day = (time: string) => time.slice(0, 10);
    const daysLater = (from: string, to: string) =>
      (Date.parse(day(to)) - Date.parse(day(from))) / 86_400_000;
    const some = (test: (s: WindowStory, r: OwnedRow) => boolean) =>
      WINDOW_STORIES.some((s) => s.value !== null && s.value > 0 && s.rows.some((r) => test(s, r)));
    // A period over long before the goal begins, and one that begins long after it ends.
    expect(some((s, r) => daysLater(r.periodTo, s.unit.seenAt) > 1)).toBe(true);
    expect(some((s, r) => daysLater(s.unit.seenAt, r.periodFrom) > s.afterHours / 24 + 1)).toBe(
      true,
    );
    // The two ends of a period at another time of the day, either way.
    expect(some((_, r) => r.periodTo.slice(11) < r.periodFrom.slice(11))).toBe(true);
    expect(
      some(
        (_, r) =>
          daysLater(r.periodFrom, r.periodTo) > 1 && r.periodTo.slice(11) > r.periodFrom.slice(11),
      ),
    ).toBe(true);
    // Paid on another day than the period begins, and both days have rates.
    expect(
      some(
        (s, r) =>
          day(r.paidAt) !== day(r.periodFrom) &&
          s.rates[day(r.paidAt)]?.[r.currency] !== undefined &&
          s.rates[day(r.periodFrom)]?.[r.currency] !== undefined,
      ),
    ).toBe(true);
  });

  it.each(WINDOW_STORIES)('$id: the rows, times and rates are well formed ($title)', (s) => {
    expect(new Date(s.unit.seenAt).toISOString()).toBe(s.unit.seenAt);
    expect(Number.isSafeInteger(s.afterHours) && s.afterHours >= 24).toBe(true);
    if (s.value !== null) expect(Number.isSafeInteger(s.value) && s.value >= 0).toBe(true);
    expect(new Set(s.rows.map(key)).size).toBe(s.rows.length);
    for (const row of s.rows) {
      checkRow(row);
      if (row.signedUpAt !== null) {
        expect(new Date(row.signedUpAt).toISOString()).toBe(row.signedUpAt);
        expect(row.signedUpAt < row.paidAt).toBe(true);
      }
      if (row.source === 'invoice') continue;
      const first = s.rows.find((r) => r.source === 'invoice' && r.line === row.line);
      expect(first).toMatchObject({
        invoice: row.invoice,
        paidAt: row.paidAt,
        periodFrom: row.periodFrom,
        periodTo: row.periodTo,
      });
    }
    for (const [day, rates] of Object.entries(s.rates)) {
      expect(new Date(`${day}T00:00:00.000Z`).toISOString().slice(0, 10)).toBe(day);
      // The ECB gives no rates on a Saturday or a Sunday, and none for the euro itself.
      expect([0, 6]).not.toContain(new Date(day).getUTCDay());
      expect(Object.keys(rates)).not.toContain('EUR');
      for (const rate of Object.values(rates)) expect(rate).toMatch(/^\d{1,12}(\.\d{1,12})?$/);
    }
  });
});

describe('the story files', () => {
  it.each(['shapes', 'invoices', 'windows'])('%s.ts imports only the types of the SDK', (name) => {
    const text = readFileSync(new URL(`./revenue-stories/${name}.ts`, import.meta.url), 'utf8');
    const code = text.replace(/^\s*\/\/.*$/gm, '');
    const imports = [...code.matchAll(/^import\s([^;]*?)from\s'([^']+)';$/gm)];
    // No other way to bring code in: every word `import` or `require` is one of these statements.
    expect(code.match(/\b(import|require)\b/g) ?? []).toHaveLength(imports.length);
    for (const [, what, from] of imports) {
      if (from === './shapes.ts' && name !== 'shapes') continue;
      expect(from).toBe('stripe');
      expect(what?.trim()).toBe('type Stripe');
    }
    expect(code).not.toMatch(/^export\s[^;]*\sfrom\s/m);
  });
});
