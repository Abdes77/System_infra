// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { ACCOUNT_NOTES, getAccount, listAccounts, readAccount } from '../src/accounts.ts';
import { BASE_CONTEXT, refusalProblems, runFixtures } from './fixtures.ts';

runFixtures('listAccounts', listAccounts, accountOf);
runFixtures('getAccount', getAccount, accountOf);

const ROW = {
  Id: '9000000101',
  ParentCustomerId: '9000000201',
  Name: 'Example 01',
  CurrencyCode: 'USD',
  TimeZone: 'EasternTimeUSCanada',
  AccountLifeCycleStatus: 'Active',
  AccountFinancialStatus: 'ClearFinancialStatus',
  PauseReason: null,
  AccountMode: 'Expert',
};
const answer = (body: unknown, status = 200) => ({
  status,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(body)),
});
const rows = (n: number) =>
  answer({ Accounts: Array.from({ length: n }, (_, i) => ({ ...ROW, Id: `${9000001000 + i}` })) });

describe('readAccount', () => {
  it('reads an account', () => {
    expect(readAccount(ROW)).toEqual({
      accountId: '9000000101',
      managerId: '9000000201',
      name: 'Example 01',
      currency: 'USD',
      timeZone: 'America/New_York',
      usable: true,
      payable: true,
      cap: null,
    });
  });

  it.each(['Draft', 'Inactive', 'Pause', 'Pending', 'Suspended', 'Frozen', null, undefined])(
    'is not usable with the life cycle %s',
    (status) => {
      expect(readAccount({ ...ROW, AccountLifeCycleStatus: status })?.usable).toBe(false);
    },
  );

  it('is usable without a mode, and not with one that is not Expert', () => {
    const usable = (AccountMode: unknown) => readAccount({ ...ROW, AccountMode })?.usable;
    expect([null, undefined, 'Expert'].map(usable)).toEqual([true, true, true]);
    expect(['Smart', 'UnifiedSmart', 'Dreamy', '', 7].map(usable)).not.toContain(true);
  });

  it('is payable only when Microsoft says so', () => {
    const payable = (AccountFinancialStatus: unknown, PauseReason: unknown) =>
      readAccount({ ...ROW, AccountFinancialStatus, PauseReason })?.payable;
    const open = ['CreditWarning', 'PendingCreditCheck', 'Proposed', 'SoldToOnly', 'TaxOnHold'];
    for (const word of [...open, 'UserHold', 'Unheard', null, undefined]) {
      expect(payable(word, null)).toBeNull();
      expect(payable(word, 2)).toBe(false);
    }
    expect(payable('ClearFinancialStatus', 1)).toBe(true);
    for (const reason of [2, 4, '2', '4']) {
      expect(payable('ClearFinancialStatus', reason)).toBe(false);
    }
    for (const reason of [0, 1, '1', '', undefined]) {
      expect(payable('ClearFinancialStatus', reason)).toBe(true);
    }
    // A flag that may hold the 2 of the billing service, or no number at all.
    for (const reason of [3, 6, '3', 'Billing', {}, true]) {
      expect(payable('ClearFinancialStatus', reason)).toBeNull();
      expect(payable('Hold', reason)).toBe(false);
    }
    expect(payable('Hold', null)).toBe(false);
    expect(payable('WriteOff', null)).toBe(false);
  });

  it('has no zone it can use without a name', () => {
    expect(readAccount({ ...ROW, TimeZone: null })).toMatchObject({ timeZone: '', usable: false });
  });

  it('is not usable in a currency we do not know, and keeps its code', () => {
    // An old account in Venezuela: Microsoft's list has VEF, our own table has not.
    for (const CurrencyCode of ['VEF', 'BGN', 'ABC']) {
      const account = readAccount({ ...ROW, CurrencyCode });
      expect(account).toMatchObject({ currency: CurrencyCode, usable: false, payable: true });
    }
    for (const CurrencyCode of ['USD', 'JPY', 'KWD']) {
      expect(readAccount({ ...ROW, CurrencyCode })?.usable).toBe(true);
    }
    for (const { note } of Object.values(ACCOUNT_NOTES)) {
      expect(note).toContain('a currency we know');
    }
  });

  it('is nothing without an id or a currency', () => {
    for (const Id of [null, '0', 0, '', 2 ** 53]) expect(readAccount({ ...ROW, Id })).toBeNull();
    for (const CurrencyCode of [null, '', 'dollars']) {
      expect(readAccount({ ...ROW, CurrencyCode })).toBeNull();
    }
    for (const raw of [null, 'x', []]) expect(readAccount(raw)).toBeNull();
  });
});

describe('pages of listAccounts', () => {
  it('counts on after a full page and stops after a shorter one', () => {
    const next = (cursor: string, n: number) => {
      const result = listAccounts.parse(BASE_CONTEXT, { cursor }, rows(n));
      return result.ok ? result.value.nextCursor : result.error;
    };
    expect(next('9000000901:0', 100)).toBe('9000000901:1');
    expect(next('9000000901:9', 100)).toBe('9000000901:10');
    expect(next('9000000901:0', 99)).toBeNull();
  });

  it.each(['', ':', ':0', '9000000901:', '9000000901:01', '9000000901:1.5', '9000000901:0 ', '0'])(
    'refuses the cursor "%s"',
    (cursor) => {
      const run = () => listAccounts.build(BASE_CONTEXT, { cursor });
      expect(refusalProblems({ code: 'bad_cursor', field: 'cursor' }, run)).toEqual([]);
    },
  );
});

describe('getAccount', () => {
  it('refuses an account id that is no id', () => {
    const run = () => getAccount.build({ ...BASE_CONTEXT, accountId: '1"' }, {});
    expect(refusalProblems({ code: 'bad_id', field: 'accountId' }, run)).toEqual([]);
  });
});

it('notes say what a caller must know', () => {
  expect(Object.keys(ACCOUNT_NOTES)).toEqual(['listAccounts', 'getAccount']);
  expect(ACCOUNT_NOTES.listAccounts?.note).toContain('follow nextCursor even when items is empty');
  for (const { note } of Object.values(ACCOUNT_NOTES)) expect(note).toContain('role 100');
});
