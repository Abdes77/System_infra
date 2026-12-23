// T18RS01: the forms of the six ledger reports, accepted and refused cases.
import { describe, expect, it } from 'vitest';
import { schemas as s } from '../src/index.ts';

type Form = { safeParse(v: unknown): { success: boolean } };
const accepts = (form: Form, value: unknown): void => {
  expect(form.safeParse(value).success, JSON.stringify(value)).toBe(true);
};
const refuses = (form: Form, value: unknown): void => {
  expect(form.safeParse(value).success, JSON.stringify(value)).toBe(false);
};

const entity = { legalEntityId: 'e' };
const range = { ...entity, from: '2026-01-01', to: '2026-12-31' };
const name = { en: 'Goods' };

describe('ledger report inputs', () => {
  it('periods takes the entity and nothing else', () => {
    accepts(s.ledgerReportPeriodsInputSchema, entity);
    refuses(s.ledgerReportPeriodsInputSchema, {});
    refuses(s.ledgerReportPeriodsInputSchema, { ...entity, extra: 1 });
  });

  it('days are real and between 1900 and 2999', () => {
    const form = s.ledgerReportTrialBalanceInputSchema;
    accepts(form, { ...range, includeZero: true });
    accepts(form, { ...range, from: '1900-01-01', to: '2999-12-31' });
    accepts(form, { ...range, to: '2028-02-29' });
    for (const bad of ['1899-12-31', '3000-01-01', '2026-02-30', '2026-02-29', '2026-13-01']) {
      refuses(form, { ...range, from: bad });
      refuses(form, { ...range, to: bad });
    }
    refuses(form, { ...range, from: '2026-1-1' });
    refuses(form, { ...range, from: '2026-01-01T00:00:00Z' });
    refuses(form, { ...range, extra: 1 });
    refuses(form, { ...entity, from: range.from });
    // `from` after `to` is the server's `invalid_range`, not the form's.
    accepts(form, { ...range, from: '2026-12-31', to: '2026-01-01' });
  });

  it('balance sheet takes a day and an optional comparison day', () => {
    const form = s.ledgerReportBalanceSheetInputSchema;
    accepts(form, { ...entity, at: '2026-12-31' });
    accepts(form, { ...entity, at: '2026-12-31', compareAt: '2025-12-31' });
    refuses(form, { ...entity, at: '2026-04-31' });
    refuses(form, { ...entity, at: '2026-12-31', compareAt: '1899-01-01' });
    refuses(form, { ...entity, at: '2026-12-31', from: '2026-01-01' });
  });

  it('income statement wants both comparison days or neither', () => {
    const form = s.ledgerReportIncomeStatementInputSchema;
    accepts(form, range);
    accepts(form, { ...range, costCenterId: 'c', projectId: 'p' });
    accepts(form, { ...range, compareFrom: '2025-01-01', compareTo: '2025-12-31' });
    refuses(form, { ...range, compareFrom: '2025-01-01' });
    refuses(form, { ...range, compareTo: '2025-12-31' });
    refuses(form, { ...range, compareFrom: '2025-02-30', compareTo: '2025-12-31' });
    refuses(form, { ...range, extra: 1 });
  });

  it.each([
    ['account statement', s.ledgerReportAccountStatementInputSchema, { accountId: 'a' }, 500, 200],
    ['journal', s.ledgerReportJournalInputSchema, {}, 200, 50],
  ] as const)('%s has limit and cursor bounds', (_, form, extra, max, byDefault) => {
    const base = { ...range, ...extra };
    expect(form.parse(base).limit).toBe(byDefault);
    accepts(form, { ...base, limit: 1 });
    accepts(form, { ...base, limit: max });
    refuses(form, { ...base, limit: 0 });
    refuses(form, { ...base, limit: max + 1 });
    refuses(form, { ...base, limit: 1.5 });
    accepts(form, { ...base, cursor: 'x'.repeat(1000) });
    refuses(form, { ...base, cursor: 'x'.repeat(1001) });
    refuses(form, { ...base, extra: 1 });
  });

  it('account statement wants the account', () => {
    refuses(s.ledgerReportAccountStatementInputSchema, range);
  });
});

const account = { accountId: 'a', number: '4000', name: 'Goods', amount: -5 };
const section = { line: 'pl.goods', label: name, amount: -5, accounts: [account] };
const sheetTotals = { assets: 5, equityAndLiabilities: 5, difference: 0 };

describe('ledger report outputs', () => {
  it('periods', () => {
    const year = {
      label: 2026,
      start: '2026-01-01',
      end: '2026-12-31',
      months: [{ start: '2026-01-01', end: '2026-01-31', locked: false }],
    };
    accepts(s.ledgerReportPeriodsSchema, { years: [year] });
    refuses(s.ledgerReportPeriodsSchema, { years: [{ ...year, label: '2026' }] });
    refuses(s.ledgerReportPeriodsSchema, { years: [{ ...year, months: [{ start: 'a' }] }] });
  });

  it('trial balance', () => {
    const row = {
      accountId: 'a',
      number: '1930',
      name,
      kind: 'asset',
      reportLine: 'bs.assets.cash',
      opening: -1,
      debit: 5,
      credit: 0,
      closing: 4,
    };
    const good = {
      currency: 'SEK',
      engine: 'balances',
      rows: [row, { ...row, name: 'Bank' }],
      totals: { opening: 200, debit: 5, credit: 5, closing: 200 },
      resultEarlier: 200,
    };
    const form = s.ledgerReportTrialBalanceSchema;
    accepts(form, good);
    refuses(form, { ...good, resultEarlier: undefined });
    refuses(form, { ...good, resultEarlier: 0.5 });
    refuses(form, { ...good, engine: 'both' });
    refuses(form, { ...good, rows: [{ ...row, kind: 'other' }] });
    refuses(form, { ...good, rows: [{ ...row, closing: Number.MAX_SAFE_INTEGER + 1 }] });
    refuses(form, { ...good, rows: [{ ...row, number: null }] });
  });

  it('balance sheet, with and without a comparison', () => {
    const good = {
      currency: 'SEK',
      engine: 'records',
      assets: [section],
      equityAndLiabilities: [],
      resultOfYear: -5,
      resultEarlier: 0,
      totals: sheetTotals,
    };
    const compare = { resultOfYear: 0, resultEarlier: 0, totals: sheetTotals };
    const form = s.ledgerReportBalanceSheetSchema;
    accepts(form, good);
    accepts(form, {
      ...good,
      assets: [{ ...section, compare: 1, accounts: [{ ...account, compare: 1 }] }],
      compare,
    });
    refuses(form, { ...good, compare: null });
    refuses(form, { ...good, assets: [{ ...section, compare: null }] });
    refuses(form, { ...good, resultEarlier: undefined });
    refuses(form, { ...good, totals: { ...sheetTotals, assets: 0.5 } });
    accepts(s.ledgerReportSectionSchema, section);
    refuses(s.ledgerReportSectionSchema, { ...section, label: 'Goods' });
  });

  it('income statement', () => {
    const good = {
      currency: 'SEK',
      engine: 'records',
      layout: 'by_function',
      sections: [section],
      subtotals: [
        { key: 'gross_profit', amount: -5 },
        { key: 'result', amount: -5, compare: 0 },
      ],
    };
    const form = s.ledgerReportIncomeStatementSchema;
    accepts(form, good);
    accepts(form, { ...good, layout: 'by_nature' });
    refuses(form, { ...good, layout: undefined });
    refuses(form, { ...good, layout: 'other' });
    refuses(form, { ...good, subtotals: [{ key: 'ebitda', amount: 1 }] });
    refuses(form, { ...good, subtotals: [{ key: 'result', amount: 1, compare: null }] });
  });

  it('account statement allows null number and description only', () => {
    const line = {
      lineId: 'l',
      entryId: 'n',
      number: 'JE-2026-000001',
      date: '2026-01-01',
      description: 'x',
      debit: 5,
      credit: 0,
      running: 5,
    };
    const good = { currency: 'SEK', opening: 0, lines: [line], closing: 5, nextCursor: 'c' };
    const form = s.ledgerReportAccountStatementSchema;
    accepts(form, good);
    accepts(form, { ...good, lines: [{ ...line, number: null }], nextCursor: null });
    accepts(form, { ...good, lines: [{ ...line, description: null }] });
    for (const key of ['lineId', 'entryId', 'date', 'debit', 'credit', 'running'] as const) {
      refuses(form, { ...good, lines: [{ ...line, [key]: null }] });
    }
    refuses(form, { ...good, opening: null });
    refuses(form, { ...good, closing: 0.5 });
    refuses(form, { ...good, nextCursor: undefined });
  });

  it('journal allows null kind, description, total, line number and line name only', () => {
    const line = { account: 'a', number: '1930', name, debit: 5, credit: 0 };
    const entry = {
      id: 'n',
      number: 'JE-2026-000001',
      date: '2026-01-01',
      kind: 'manual',
      description: 'x',
      total: 5,
      lines: [line],
    };
    const of = (e: unknown) => ({ entries: [e], nextCursor: null });
    const form = s.ledgerReportJournalSchema;
    accepts(form, of(entry));
    for (const key of ['kind', 'description', 'total'] as const) {
      accepts(form, of({ ...entry, [key]: null }));
    }
    for (const key of ['number', 'name'] as const) {
      accepts(form, of({ ...entry, lines: [{ ...line, [key]: null }] }));
    }
    for (const key of ['id', 'number', 'date'] as const) {
      refuses(form, of({ ...entry, [key]: null }));
    }
    for (const key of ['account', 'debit', 'credit'] as const) {
      refuses(form, of({ ...entry, lines: [{ ...line, [key]: null }] }));
    }
    refuses(form, of({ ...entry, total: 0.5 }));
  });
});
