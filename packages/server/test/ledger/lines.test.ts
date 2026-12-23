import { newId } from '@erp/db/id';
import { ACCOUNT_KINDS, REPORT_LINES } from '@erp/ledger';
import type { Values } from '@erp/records';
import { describe, expect, it } from 'vitest';
import {
  entryLinesOf,
  headerTotals,
  lineCopies,
  type PostingAccount,
  type PostingEntity,
  postingIssues,
  vatRoleOf,
} from '../../src/ledger/lines.ts';
import { ledgerFixture, row } from './support.ts';

const types = ledgerFixture();
const L = types.line.f;
const A = types.account.f;
const H = types.entry.f;
const entity: PostingEntity = { baseCurrency: 'SEK', archivedAt: null, packId: 'se' };
const sek = (amount: number) => ({ amount, currency: 'SEK' });

function account(over: Partial<Record<'kind' | 'report_line' | 'pack', string>> = {}) {
  return row(types.account.type.id, {
    [A.kind]: over.kind ?? 'asset',
    [A.report_line]: over.report_line ?? 'bs.assets.cash',
    [A.pack]: over.pack ?? 'se',
    [A.active]: true,
  }) as PostingAccount;
}

const bank = account();
const sales = account({ kind: 'income', report_line: 'pl.revenue' });
const byId = (...rows: PostingAccount[]) => new Map(rows.map((r) => [r.id, r]));
const accounts = byId(bank, sales);

const line = (values: Values) => row(types.line.type.id, values);
const debit = (id: string, amount: number) => line({ [L.account]: id, [L.debit]: sek(amount) });
const credit = (id: string, amount: number) => line({ [L.account]: id, [L.credit]: sek(amount) });

const issues = (lines: ReturnType<typeof line>[], map = accounts, who = entity) =>
  postingIssues({ types, lines, accounts: map, entity: who });

describe('entry lines of stored rows', () => {
  it('reads every member; a side without a value counts as 0', () => {
    const rows = [
      line({
        [L.account]: bank.id,
        [L.debit]: sek(250),
        [L.description]: 'd',
        [L.cost_center]: 'cc',
        [L.project]: 'pr',
        [L.partner]: 'pa',
        [L.vat_number]: 'SE1',
        [L.tax_code]: 'S25',
        [L.amount_currency as string]: { amount: 25, currency: 'EUR' },
      }),
      line({ [L.account]: sales.id, [L.credit]: sek(250) }),
    ];
    expect(entryLinesOf(types, rows)).toEqual([
      {
        accountId: bank.id,
        debit: 250,
        credit: 0,
        description: 'd',
        costCenterId: 'cc',
        projectId: 'pr',
        partnerId: 'pa',
        vatNumber: 'SE1',
        taxCode: 'S25',
        amountCurrency: { amount: 25, currency: 'EUR' },
      },
      { accountId: sales.id, debit: 0, credit: 250 },
    ]);
  });

  it('never rounds or coerces an amount', () => {
    const rows = [
      line({ [L.account]: bank.id, [L.debit]: sek(10.5) }),
      line({ [L.account]: sales.id, [L.credit]: '10' }),
    ];
    const [first, second] = entryLinesOf(types, rows);
    expect(first?.debit).toBe(10.5);
    expect(second?.credit).toBeNaN();
    expect(issues(rows)).toEqual([
      { path: 'lines.0.debit', code: 'out_of_range' },
      { path: 'lines.1.credit', code: 'out_of_range' },
    ]);
  });
});

describe('posting issues', () => {
  it('accepts a balanced entry', () => {
    expect(issues([debit(bank.id, 100), credit(sales.id, 100)])).toEqual([]);
  });

  it('answers checkEntry at the line path, and no lines', () => {
    expect(issues([])).toEqual([{ path: 'lines', code: 'no_lines' }]);
    expect(issues([debit(bank.id, 100), credit(sales.id, 99)])).toEqual([
      { path: 'lines', code: 'unbalanced' },
    ]);
    expect(
      issues([debit(bank.id, 1), line({ [L.account]: sales.id }), credit(sales.id, 1)]),
    ).toEqual([{ path: 'lines.1', code: 'line_empty' }]);
  });

  it('answers every issue in a fixed order', () => {
    const off = account({ pack: 'us' });
    off.values[A.active] = false;
    const gone = account();
    gone.deleted = true;
    const lines = [
      line({ [L.account]: off.id, [L.debit]: { amount: 1, currency: 'EUR' } }),
      line({ [L.account]: gone.id, [L.credit]: { amount: 1, currency: 'USD' } }),
      line({ [L.account]: newId(), [L.debit]: sek(5) }),
      line({ [L.debit]: sek(5) }),
    ];
    const got = issues(lines, byId(off, gone), { ...entity, archivedAt: '2026-01-01T00:00:00Z' });
    expect(got).toEqual([
      { path: 'lines', code: 'unbalanced' },
      { path: 'lines.0.account', code: 'inactive_account' },
      { path: 'lines.0.account', code: 'account_other_pack' },
      { path: 'lines.0.debit', code: 'currency_mismatch' },
      { path: 'lines.1.account', code: 'unknown_account' },
      { path: 'lines.1.credit', code: 'currency_mismatch' },
      { path: 'lines.2.account', code: 'unknown_account' },
      { path: 'lines.3.account', code: 'unknown_account' },
      { path: 'legal_entity', code: 'archived_entity' },
    ]);
  });

  it('refuses every account when the entity has no pack', () => {
    expect(
      issues([debit(bank.id, 1), credit(sales.id, 1)], accounts, { ...entity, packId: null }),
    ).toEqual([
      { path: 'lines.0.account', code: 'account_other_pack' },
      { path: 'lines.1.account', code: 'account_other_pack' },
    ]);
  });

  it('finds no issue in 500 balanced entries and the one fault seeded in each', () => {
    let seed = 7;
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    const inactive = account();
    inactive.values[A.active] = false;
    const foreign = account({ pack: 'us' });
    const map = byId(bank, sales, inactive, foreign);
    const found: Record<string, number> = {};
    for (let n = 0; n < 500; n++) {
      const amounts = Array.from({ length: 1 + random(8) }, () => 1 + random(1_000_000));
      const lines = amounts.map((v) => debit(bank.id, v));
      lines.push(
        credit(
          sales.id,
          amounts.reduce((a, b) => a + b, 0),
        ),
      );
      expect(issues(lines, map)).toEqual([]);

      const at = random(amounts.length);
      const amount = amounts[at] as number;
      const faults = [
        ['lines', 'unbalanced', debit(bank.id, amount + 1)],
        [`lines.${at}.account`, 'unknown_account', debit(newId(), amount)],
        [`lines.${at}.account`, 'inactive_account', debit(inactive.id, amount)],
        [`lines.${at}.account`, 'account_other_pack', debit(foreign.id, amount)],
        [`lines.${at}.debit`, 'line_negative', debit(bank.id, -amount)],
        [
          `lines.${at}.debit`,
          'currency_mismatch',
          line({ [L.account]: bank.id, [L.debit]: { amount, currency: 'EUR' } }),
        ],
        [
          `lines.${at}`,
          'line_both_sides',
          line({ [L.account]: bank.id, [L.debit]: sek(amount), [L.credit]: sek(1) }),
        ],
      ] as const;
      const [path, code, bad] = faults[n % faults.length] as (typeof faults)[number];
      lines[at] = bad;
      expect(issues(lines, map)).toEqual([{ path, code }]);
      found[code] = (found[code] ?? 0) + 1;
    }
    expect(Object.keys(found)).toHaveLength(7);
  });
});

describe('vat role (D17)', () => {
  const cases = ACCOUNT_KINDS.flatMap((kind) => REPORT_LINES.map((l) => [kind, l.key] as const));
  it.each(cases)('%s on %s', (kind, key) => {
    const expected =
      key === 'bs.vat.output'
        ? 'sales_tax'
        : key === 'bs.vat.input'
          ? 'purchase_tax'
          : { income: 'sales_base', expense: 'purchase_base', asset: 'purchase_base' }[
              kind as string
            ];
    expect(vatRoleOf(kind, key, 'S25')).toBe(expected ?? null);
    for (const none of [undefined, null, '']) expect(vatRoleOf(kind, key, none)).toBeNull();
  });
});

describe('copies and totals', () => {
  it('gives each line the system values of the posting', () => {
    const header = row(types.entry.type.id, {
      [H.legal_entity]: 'entity-1',
      [H.entry_date]: '2026-03-31',
      [H.kind]: 'manual',
    });
    const lines = [
      debit(bank.id, 125),
      line({ [L.account]: sales.id, [L.credit]: sek(125), [L.tax_code]: 'S25' }),
    ];
    const copies = lineCopies({
      types,
      header,
      lines,
      accounts,
      number: 'JE-2026-000001',
      currency: 'SEK',
    });
    const base = {
      [L.legal_entity]: 'entity-1',
      [L.entry_date]: '2026-03-31',
      [L.entry_kind]: 'manual',
      [L.entry_number]: 'JE-2026-000001',
      [L.posted]: true,
    };
    expect(copies).toEqual([
      { id: lines[0]?.id, values: { ...base, [L.balance]: sek(125), [L.vat_role]: null } },
      {
        id: lines[1]?.id,
        values: { ...base, [L.balance]: sek(-125), [L.vat_role]: 'sales_base' },
      },
    ]);
  });

  it('totals the debits in the given currency', () => {
    const rows = [debit(bank.id, 3), debit(bank.id, 4), credit(sales.id, 7)];
    expect(headerTotals(entryLinesOf(types, rows), 'SEK')).toEqual({
      currency: 'SEK',
      total: sek(7),
    });
  });
});
