// @vitest-environment node
// The accounts of a connection (Q41.909) beyond the fixtures: every status, damaged cursors, what
// must not come out, and the whole list walked over a made-up set of Business Centers.
import { describe, expect, it } from 'vitest';
import { getAccount, listAccounts } from '../src/accounts.ts';
import { buildBcAccounts, parseBcAccounts } from '../src/bc-accounts.ts';
import type { WireAccount, WireContext, WireRequest, WireResponse } from '../src/wire.ts';
import { expectRefusal } from './refusal.ts';
import { bytesOf } from './support.ts';

const ctx: WireContext = {
  accountId: '7000000000000000001',
  managerId: null,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: null,
  now: '2026-12-22T00:00:00Z',
};
const BC = '7100000000000000001';
const managed: WireContext = { ...ctx, managerId: BC };

const respond = (body: unknown): WireResponse => ({
  status: 200,
  headers: {},
  body: bytesOf(typeof body === 'string' ? body : JSON.stringify(body)),
});
const answer = (data: unknown, code = 0) => respond({ code, message: 'made up', data });

const infoRow = (id: string, more: object = {}) => ({
  advertiser_id: id,
  name: `Account ${id}`,
  currency: 'USD',
  timezone: 'Europe/London',
  status: 'STATUS_ENABLE',
  ...more,
});
const balanceRow = (id: string, more: object = {}) => ({
  advertiser_id: id,
  advertiser_name: `Account ${id}`,
  currency: 'USD',
  timezone: 'Europe/London',
  advertiser_status: 'SHOW_ACCOUNT_STATUS_APPROVED',
  ...more,
});
const balances = (rows: unknown[], pages = 1) =>
  answer({ advertiser_account_list: rows, page_info: { total_page: pages } });

// "Advertiser Status" and "Advertiser Display Status" of doc 1737174886619138.
const STATUSES = [
  ['STATUS_ENABLE', true],
  ['STATUS_DISABLE', false],
  ['STATUS_PENDING_CONFIRM', false],
  ['STATUS_PENDING_VERIFIED', false],
  ['STATUS_CONFIRM_FAIL', false],
  ['STATUS_CONFIRM_FAIL_END', false],
  ['STATUS_PENDING_CONFIRM_MODIFY', false],
  ['STATUS_CONFIRM_MODIFY_FAIL', false],
  ['STATUS_LIMIT', false],
  ['STATUS_WAIT_FOR_BPM_AUDIT', false],
  ['STATUS_WAIT_FOR_PUBLIC_AUTH', false],
  ['STATUS_SELF_SERVICE_UNAUDITED', false],
  ['STATUS_CONTRACT_PENDING', false],
  ['STATUS_MADE_UP', false],
  [null, false],
  [undefined, false],
] as const;
const DISPLAY_STATUSES = [
  ['SHOW_ACCOUNT_STATUS_APPROVED', true],
  ['SHOW_ACCOUNT_STATUS_NOT_APPROVED', false],
  ['SHOW_ACCOUNT_STATUS_IN_REVIEW', false],
  ['SHOW_ACCOUNT_STATUS_PUNISHED', false],
  ['SHOW_ACCOUNT_STATUS_MADE_UP', false],
  ['STATUS_ENABLE', false],
  [null, false],
  [undefined, false],
] as const;

describe('usable', () => {
  it.each(STATUSES)('of an account with status %s is %s', (status, usable) => {
    const response = answer({ list: [infoRow(ctx.accountId, { status })] });
    const one = getAccount.parse(ctx, {}, response);
    expect(one.ok && one.value.usable).toBe(usable);
    const cursor = `account:${BC}:${ctx.accountId}::1:0`;
    const listed = listAccounts.parse(ctx, { cursor }, response);
    expect(listed.ok && listed.value.items.map((item) => item.usable)).toEqual([usable]);
  });

  it.each(DISPLAY_STATUSES)('of a balance row with status %s is %s', (status, usable) => {
    const response = balances([balanceRow('1', { advertiser_status: status })]);
    const read = listAccounts.parse(managed, { cursor: null }, response);
    expect(read.ok && read.value.items.map((item) => item.usable)).toEqual([usable]);
  });

  it.each([
    ['ADMIN', true],
    ['OPERATOR', true],
    ['ANALYST', false],
    ['MADE_UP', false],
    [null, false],
  ])('of an approved account in the role %s is %s', (advertiser_role, usable) => {
    const assets = answer({
      list: [{ asset_id: '11', asset_type: 'ADVERTISER', advertiser_role }],
      page_info: { total_page: 1 },
    });
    const found = listAccounts.parse(ctx, { cursor: `assets:${BC}:1:0` }, assets);
    const cursor = found.ok ? found.value.nextCursor : null;
    const read = listAccounts.parse(ctx, { cursor }, answer({ list: [infoRow('11')] }));
    expect(read.ok && read.value.items.map((item) => item.usable)).toEqual([usable]);
  });
});

describe('an account that is not as it should be', () => {
  it.each(['advertiser_id', 'name', 'currency', 'timezone'])('is an error without %s', (key) => {
    for (const value of [undefined, null, {}]) {
      const response = answer({ list: [infoRow(ctx.accountId, { [key]: value })] });
      const read = getAccount.parse(ctx, {}, response);
      expect(read.ok ? null : read.error.field).toBe(key);
    }
  });

  it.each(['advertiser_id', 'advertiser_name', 'currency', 'timezone'])(
    'is an error in the balance list without %s',
    (key) => {
      const response = balances([balanceRow('1'), balanceRow('2', { [key]: null })]);
      const read = listAccounts.parse(managed, { cursor: null }, response);
      expect(read.ok ? null : read.error.field).toBe(key);
    },
  );

  it('is an error when another account comes with it', () => {
    const response = answer({ list: [infoRow(ctx.accountId), infoRow('2')] });
    expect(getAccount.parse(ctx, {}, response).ok).toBe(false);
  });

  it('is refused as an input when its id is no id', () => {
    const wrong = { ...ctx, accountId: 'act_1' };
    expectRefusal(() => getAccount.build(wrong, {}), 'id_invalid', 'accountId');
    const wrongManager = { ...ctx, managerId: '' };
    const build = () => listAccounts.build(wrongManager, { cursor: null });
    expectRefusal(build, 'id_invalid', 'managerId');
  });

  it('ends the list, unless the account no longer exists', () => {
    const cursor = `account:${BC}:11.12::1:0`;
    for (const code of [40300, 40301]) {
      const read = listAccounts.parse(ctx, { cursor }, answer({}, code));
      const value = { items: [], nextCursor: `account:${BC}:12::1:0` };
      expect(read).toEqual({ ok: true, value });
    }
    // 40007 also stands for a path that is gone: passed over, the whole list would look empty.
    for (const code of [40001, 40007, 40100, 40105, 40119, 50000]) {
      expect(listAccounts.parse(ctx, { cursor }, answer({}, code)).ok).toBe(false);
    }
    expect(getAccount.parse(ctx, {}, answer({}, 40300)).ok).toBe(false);
  });
});

describe('a page of a list', () => {
  it('is an error without page_info, or with more rows than were asked for', () => {
    const rows = Array.from({ length: 51 }, (_, i) => balanceRow(String(i + 1)));
    const none = answer({ advertiser_account_list: [] });
    expect(listAccounts.parse(managed, { cursor: null }, none)).toMatchObject({
      ok: false,
      error: { field: 'page_info' },
    });
    expect(listAccounts.parse(managed, { cursor: null }, balances(rows)).ok).toBe(false);
    expect(listAccounts.parse(managed, { cursor: null }, balances(rows.slice(1))).ok).toBe(true);
  });
});

describe('the cursor', () => {
  it.each([
    'managed:1',
    'centers:0',
    'centers:x',
    'assets::1:0',
    'assets:1.:1:0',
    'assets:1.x:1:0',
    'assets:1:0:0',
    'assets:1:1',
    'account:1::2:1:0',
    'account:1:2w::1:0',
    'account:1:2vv::1:0',
    'account:1:2::0:0',
    'account:x:2::1:0',
    'account:1:2.::1:0',
  ])('%s is refused', (cursor) => {
    expectRefusal(() => listAccounts.build(ctx, { cursor }), 'cursor', 'cursor');
    expect(listAccounts.parse(ctx, { cursor }, answer({ list: [] })).ok).toBe(false);
  });

  it.each(['centers:1', 'assets:1:1:0', 'managed:0', 'managed:1:1'])(
    '%s is refused with a managerId',
    (cursor) => {
      expectRefusal(() => listAccounts.build(managed, { cursor }), 'cursor', 'cursor');
    },
  );
});

describe('the accounts of a Business Center', () => {
  it('are searched by a keyword, and only names that hold it exactly stay', () => {
    const request = buildBcAccounts(managed, BC, 2, '[ab12]');
    const query = new URL(request.url).searchParams;
    expect(query.get('filtering')).toBe('{"keyword":"[ab12]"}');
    expect(query.get('page')).toBe('2');
    const names = ['Gym [ab12]', 'Gym [AB12]', 'Gym ab12', 'Gym [ab12] old'];
    const rows = names.map((name, i) => balanceRow(String(i + 1), { advertiser_name: name }));
    const read = parseBcAccounts(managed, BC, 1, '[ab12]', balances(rows, 2));
    expect(read.ok && read.value.rows.map(({ account }) => account.accountId)).toEqual(['1', '4']);
    expect(read.ok && read.value.nextPage).toBe(2);
    const all = parseBcAccounts(managed, BC, 1, null, balances(rows));
    expect(all.ok && all.value.rows).toHaveLength(4);
    expectRefusal(() => buildBcAccounts(managed, BC, 1, ''), 'marker_missing', 'keyword');
  });

  it("hand on TikTok's balance fields as they came, a portfolio's id without loss", () => {
    const row = JSON.stringify(
      balanceRow('1', { account_balance: 12.5, tax: 0, payment_portfolio_type: 'SHARED' }),
    ).replace(/\}$/, ',"payment_portfolio_id":7300000000000000019}');
    const body = `{"code":0,"data":{"advertiser_account_list":[${row}],"page_info":{"total_page":1}}}`;
    const read = parseBcAccounts(managed, BC, 1, null, respond(body));
    expect(read.ok && read.value.rows[0]?.balance).toEqual({
      account_balance: 12.5,
      valid_account_balance: undefined,
      frozen_balance: undefined,
      tax: 0,
      cash_balance: undefined,
      grant_balance: undefined,
      transferable_amount: undefined,
      payment_portfolio_id: '7300000000000000019',
      payment_portfolio_type: 'SHARED',
      budget_mode: undefined,
      budget: undefined,
    });
  });

  it('never bring out the people TikTok names beside them', () => {
    const people = {
      company: 'MARKED-1',
      contact_name: 'MARKED-2',
      contact_email: 'MARKED-3',
    };
    const good = balances([balanceRow('1', people)]);
    const bad = balances([balanceRow('1', { ...people, currency: null })]);
    for (const response of [good, bad]) {
      const raw = parseBcAccounts(managed, BC, 1, null, response);
      const read = listAccounts.parse(managed, { cursor: null }, response);
      expect(raw.ok).toBe(response === good);
      expect(JSON.stringify([raw, read])).not.toContain('MARKED');
    }
  });
});

// ---------- the whole list ----------

interface Center {
  id: string;
  accounts: { id: string; role: string }[];
}

/** Answers the requests of the three stages as TikTok's pages describe them. */
function server(centers: Center[]) {
  const cut = (rows: unknown[], query: URLSearchParams) => {
    const page = Number(query.get('page'));
    const size = Number(query.get('page_size'));
    const total_page = Math.ceil(rows.length / size);
    const page_info = { page, page_size: size, total_number: rows.length, total_page };
    return answer({ list: rows.slice((page - 1) * size, page * size), page_info });
  };
  return ({ url }: WireRequest): WireResponse => {
    const { pathname, searchParams: query } = new URL(url);
    const path = pathname.replace('/open_api/v1.3', '');
    if (path === '/bc/get/') {
      return cut(
        centers.map(({ id }) => ({ bc_info: { bc_id: id }, user_role: 'ADMIN' })),
        query,
      );
    }
    if (path === '/bc/asset/get/') {
      const center = centers.find(({ id }) => id === query.get('bc_id'));
      const rows = center?.accounts.map(({ id, role }) => ({
        asset_id: id,
        asset_type: 'ADVERTISER',
        advertiser_role: role,
      }));
      return cut(rows ?? [], query);
    }
    expect(path).toBe('/advertiser/info/');
    const [id] = JSON.parse(query.get('advertiser_ids') as string) as [string];
    return answer({ list: [infoRow(id)] });
  };
}

function walk(answerTo: (request: WireRequest) => WireResponse, context: WireContext) {
  const items: WireAccount[] = [];
  const cursors = new Set<string | null>();
  const paths: string[] = [];
  let cursor: string | null = null;
  do {
    expect(cursors.has(cursor), `the cursor ${cursor} came twice`).toBe(false);
    cursors.add(cursor);
    const request = listAccounts.build(context, { cursor });
    paths.push(new URL(request.url).pathname.replace('/open_api/v1.3', ''));
    const read = listAccounts.parse(context, { cursor }, answerTo(request));
    if (!read.ok) throw new Error(read.error.message);
    items.push(...read.value.items);
    cursor = read.value.nextCursor;
  } while (cursor !== null);
  const count = (path: string) => paths.filter((entry) => entry === path).length;
  const requests = ['/bc/get/', '/bc/asset/get/', '/advertiser/info/'].map(count);
  return { items, requests, cursors: [...cursors] };
}

/** `count` accounts, the last one only to view. */
const accounts = (prefix: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: String(prefix * 1000 + i),
    role: i === count - 1 ? 'ANALYST' : 'ADMIN',
  }));
const idsOf = (centers: Center[]) => centers.flatMap(({ accounts: a }) => a.map(({ id }) => id));

describe('the whole list', () => {
  it('of three Business Centers comes once each, in order, and ends', () => {
    // An empty one first, then one of two pages, then one of exactly one page.
    const centers = [
      { id: '901', accounts: [] },
      { id: '902', accounts: accounts(2, 51) },
      { id: '903', accounts: accounts(3, 50) },
    ];
    const { items, requests } = walk(server(centers), ctx);
    expect(items.map(({ accountId }) => accountId)).toEqual(idsOf(centers));
    expect(requests).toEqual([1, 4, 101]);
    const views = items.filter(({ usable }) => !usable).map(({ accountId }) => accountId);
    expect(views).toEqual(['2050', '3049']);
    expect(new Set(items.map(({ managerId }) => managerId))).toEqual(new Set(['902', '903']));
  });

  it('of more than one page of Business Centers carries at most one page of each', () => {
    const centers = Array.from({ length: 101 }, (_, i) => ({
      id: String(5000 + i),
      accounts: i % 40 === 0 ? accounts(10 + i, 2) : [],
    }));
    const { items, requests, cursors } = walk(server(centers), ctx);
    expect(items.map(({ accountId }) => accountId)).toEqual(idsOf(centers));
    expect(requests).toEqual([3, 101, 6]);
    for (const cursor of cursors) {
      for (const part of cursor?.split(':') ?? []) {
        expect(part.split('.').length).toBeLessThanOrEqual(50);
      }
    }
  });

  it('is empty without a Business Center, and when all of them are empty', () => {
    expect(walk(server([]), ctx).items).toEqual([]);
    expect(walk(server([{ id: '901', accounts: [] }]), ctx).items).toEqual([]);
  });

  it('with a managerId is read page by page, an empty page included', () => {
    const pages = [[balanceRow('1'), balanceRow('2')], [], [balanceRow('3')]];
    const { items } = walk(({ url }) => {
      const page = Number(new URL(url).searchParams.get('page'));
      return balances(pages[page - 1] as unknown[], 3);
    }, managed);
    expect(items.map(({ accountId }) => accountId)).toEqual(['1', '2', '3']);
    expect(new Set(items.map(({ managerId }) => managerId))).toEqual(new Set([BC]));
  });
});
