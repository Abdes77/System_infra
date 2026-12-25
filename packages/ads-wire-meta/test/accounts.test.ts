// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { getAccount, listAccounts, listIdentities, readAccount } from '../src/accounts.ts';
import { errorOf, expectSturdy, goodOf, queryOf, respond, unreadable } from './answer.ts';
import { defaultContext as ctx } from './conformance/context.ts';

const account = (more: object = {}) => ({
  id: 'act_1001',
  account_id: '1001',
  name: 'Example Plumbing',
  currency: 'USD',
  timezone_name: 'America/New_York',
  account_status: 1,
  spend_cap: '0',
  amount_spent: '12345',
  ...more,
});
const { account_status: _status, ...withoutStatus } = account();
const next = { cursors: { before: 'QQ', after: 'Qg' }, next: 'https://graph.facebook.com/x' };

describe('usable', () => {
  it.each([
    [1, true],
    [2, false],
    [3, true],
    [7, false],
    [8, true],
    [9, true],
    [100, false],
    [101, false],
    [201, true],
    [202, false],
    [999, false],
  ])('accounts-usable: status %i gives %s', (account_status, usable) => {
    expect(readAccount(account({ account_status })).usable).toBe(usable);
    expect(readAccount(account({ account_status: `${account_status}` })).usable).toBe(usable);
  });

  it.each([
    [undefined, true],
    [null, true],
    [['MANAGE'], true],
    [['ANALYZE', 'ADVERTISE'], true],
    [['ANALYZE', 'DRAFT', 'AA_ANALYZE'], false],
    [[], false],
    ['ADVERTISE', false],
  ])('accounts-usable: user_tasks %j give %s', (user_tasks, usable) => {
    expect(readAccount(account({ user_tasks })).usable).toBe(usable);
  });

  it('accounts-usable: the rights do not open a closed account, and no status is an error', () => {
    expect(readAccount(account({ account_status: 2, user_tasks: ['MANAGE'] })).usable).toBe(false);
    expect(() => readAccount(withoutStatus)).toThrow('account_status is missing');
    expect(() => readAccount(account({ account_status: 'ACTIVE' }))).toThrow('account_status');
  });
});

describe('cap and paying', () => {
  it.each([[undefined], [null], ['0'], [0]])('accounts-cap: %j is no cap', (spend_cap) => {
    expect(readAccount(account({ spend_cap })).cap).toBeNull();
  });

  it.each([
    ['USD', '235000', '12345', 235_000, 12_345],
    ['USD', 235_000, 12_345, 235_000, 12_345],
    ['JPY', '1500', '320', 1500, 320],
    ['TWD', '1500', '320', 150_000, 32_000],
    ['JOD', '1500', '320', 15_000, 3200],
    // We have no digits for PKR and Meta has two: the cap never reads as more, spending never as less.
    ['PKR', '150050', '32001', 1500, 321],
  ])(
    'accounts-cap: %s %j with %j spent, by its own currency',
    (currency, spend_cap, amount_spent, amountMinor, spentMinor) => {
      const read = readAccount(account({ currency, spend_cap, amount_spent }));
      expect(read.cap).toEqual({ amountMinor, spentMinor });
    },
  );

  it.each([
    ['an unreadable cap', { spend_cap: '12.5' }],
    ['an empty cap', { spend_cap: '' }],
    ['a cap no number holds', { spend_cap: '9'.repeat(20) }],
    ['a cap without what was spent', { spend_cap: '100', amount_spent: undefined }],
    ['a cap with unreadable spending', { spend_cap: '100', amount_spent: '-5' }],
  ])('accounts-cap: %s is an error, never "no cap" or 0', (_name, more) => {
    const answer = getAccount.parse(ctx, {}, respond(account(more)));
    expect(errorOf(answer)).toMatchObject(unreadable);
  });

  it('accounts-cap: a currency Meta does not list spoils no list', () => {
    // KWD: Meta does not list it. BGN: Meta does, we do not know it. QQQ: nobody does.
    const odd = ['KWD', 'BGN', 'QQQ'].map((currency, index) =>
      account({ account_id: `100${index + 2}`, currency, spend_cap: '100' }),
    );
    const answer = listAccounts.parse(
      ctx,
      { cursor: null },
      respond({ data: [...odd, account()] }),
    );
    const { items } = goodOf(answer);
    expect(items.map(({ cap }) => cap)).toEqual([null, null, null, null]);
    expect(items.map(({ currency }) => currency)).toEqual(['KWD', 'BGN', 'QQQ', 'USD']);
  });

  it.each([
    [1, '9900001', true],
    [1, undefined, null],
    [1, '0', null],
    [1, '', null],
    [2, undefined, null],
    [3, '9900001', false],
    [3, undefined, false],
    [8, '9900001', false],
    [9, '9900001', true],
  ])(
    'accounts-cap: status %i with funding_source %j is payable %s',
    (account_status, funding_source, payable) => {
      expect(readAccount(account({ account_status, funding_source })).payable).toBe(payable);
    },
  );
});

describe('lists', () => {
  const page = (id: string, tasks?: unknown) => ({ id, name: `Page ${id}`, tasks });

  it('accounts: one without its id or zone makes the whole list an error', () => {
    for (const more of [
      { account_id: undefined },
      { account_id: 'act_1' },
      { timezone_name: null },
    ]) {
      const body = { data: [account(), account(more)] };
      const answer = listAccounts.parse(ctx, { cursor: null }, respond(body));
      expect(errorOf(answer)).toMatchObject(unreadable);
    }
  });

  it('accounts: a list that is cut off is an error, never a whole one', () => {
    for (const body of [
      {},
      { data: {} },
      { data: [], paging: 'x' },
      { data: [], paging: { next: 'https://graph.facebook.com/x' } },
      { data: [], paging: { next: 'https://graph.facebook.com/x', cursors: { after: '' } } },
    ]) {
      const answer = listAccounts.parse(ctx, { cursor: null }, respond(body));
      expect(errorOf(answer)).toMatchObject(unreadable);
    }
    const good = listAccounts.parse(ctx, { cursor: null }, respond({ data: [], paging: next }));
    expect(goodOf(good)).toEqual({ items: [], nextCursor: 'Qg' });
    expect(() => listAccounts.build(ctx, { cursor: '' })).toThrow(TypeError);
  });

  it('identities: only Pages with the task ADVERTISE, and the cursor of a page without one', () => {
    const data = [page('1', ['ANALYZE']), page('2'), page('3', ['ADVERTISE']), page('4', [])];
    const read = (list: unknown[]) =>
      goodOf(listIdentities.parse(ctx, { cursor: null }, respond({ data: list, paging: next })));
    expect(read(data).items).toEqual([{ id: '3', name: 'Page 3', kind: 'page' }]);
    expect(read(data.slice(0, 2))).toEqual({ items: [], nextCursor: 'Qg' });
    expect(queryOf(listIdentities.build(ctx, { cursor: null }).url).fields).toBe('id,name,tasks');
  });

  it('text: no control character and no half character comes out', () => {
    const read = readAccount(account({ name: 'A\u0000B\ud800' }));
    expect(read.name).toBe('A B\ufffd');
  });

  it('sturdy: 5,000 broken answers never make parse throw', () => {
    const capped = account({ spend_cap: '100', business: { id: '1' }, user_tasks: ['MANAGE'] });
    expectSturdy(getAccount, {}, [capped]);
    expectSturdy(listAccounts, { cursor: null }, [{ data: [capped, account()], paging: next }]);
    expectSturdy(listIdentities, { cursor: null }, [
      { data: [page('3', ['ADVERTISE'])], paging: next },
    ]);
  });
});
