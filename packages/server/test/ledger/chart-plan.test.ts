import { describe, expect, it } from 'vitest';
import { chartPlan } from '../../src/ledger/chart-plan.ts';

const chart = {
  accounts: [
    { number: '1930', name: 'Bank' },
    { number: '3001', name: 'Sales' },
    { number: '2611', name: 'VAT' },
  ],
  roles: { bank: '1930', sales_goods: '3001', output_vat: '2611' },
};

describe('chart plan', () => {
  it('adds every account and maps every role into an empty pack', () => {
    expect(chartPlan(chart, new Set(), {})).toEqual({
      add: chart.accounts,
      skipped: [],
      roles: chart.roles,
      issues: [],
    });
  });

  it('skips existing numbers, keeps the chart order and leaves mapped roles alone', () => {
    const plan = chartPlan(chart, new Set(['3001']), { bank: 'an-account-id' });
    expect(plan.add.map((a) => a.number)).toEqual(['1930', '2611']);
    expect(plan.skipped).toEqual(['3001']);
    expect(plan.roles).toEqual({ sales_goods: '3001', output_vat: '2611' });
    expect(plan.issues).toEqual([]);
  });

  it('adds nothing the second time', () => {
    const all = new Set(chart.accounts.map((a) => a.number));
    const mapped = { bank: 'a', sales_goods: 'b', output_vat: 'c' };
    expect(chartPlan(chart, all, mapped)).toEqual({
      add: [],
      skipped: ['1930', '3001', '2611'],
      roles: {},
      issues: [],
    });
  });

  it('maps a role to an existing account the chart does not hold', () => {
    const plan = chartPlan({ accounts: [], roles: { cash: '1910' } }, new Set(['1910']), {});
    expect(plan.roles).toEqual({ cash: '1910' });
    expect(plan.issues).toEqual([]);
  });

  it('reports a number twice (only the first is added) and a role without an account', () => {
    const plan = chartPlan(
      {
        accounts: [{ number: '1' }, { number: '2' }, { number: '1' }],
        roles: { constructor: '9', bank: '2' },
      },
      new Set(),
      {},
    );
    expect(plan.add).toEqual([{ number: '1' }, { number: '2' }]);
    expect(plan.roles).toEqual({ bank: '2' });
    expect(plan.issues).toEqual([
      { path: 'accounts.2.number', code: 'duplicate_number' },
      { path: 'roles.constructor', code: 'unknown_account' },
    ]);
  });

  it('does not list a duplicated existing number as skipped twice', () => {
    const plan = chartPlan(
      { accounts: [{ number: '1' }, { number: '1' }], roles: {} },
      new Set(['1']),
      {},
    );
    expect(plan.skipped).toEqual(['1']);
    expect(plan.add).toEqual([]);
  });
});
