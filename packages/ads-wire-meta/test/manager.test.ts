// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createAccount, findAccounts, identityState, requestIdentity } from '../src/manager.ts';
import type { CreateAccountInput, WireContext, WireRequest } from '../src/wire.ts';
import { errorOf, expectSturdy, goodOf, queryOf, respond, unreadable } from './answer.ts';
import { defaultContext } from './conformance/context.ts';

const MARKER = 'k3x9m2p7q4wd';
const ctx: WireContext = { ...defaultContext, accountId: '2001', identityId: null };

const input = (more: object = {}): CreateAccountInput => ({
  name: `Example Plumbing [${MARKER}]`,
  marker: MARKER,
  currency: 'USD',
  timeZone: 'America/New_York',
  country: 'US',
  advertiser: {
    legalName: 'Example Plumbing LLC',
    websiteUrl: 'https://example.com',
    trade: 'plumber',
    street: '1 Example Street',
    city: 'New York',
    region: 'NY',
    postalCode: '10001',
    phone: null,
  },
  identityId: null,
  billingId: null,
  ...more,
});
const bodyOf = (request: WireRequest) => JSON.parse(request.body as string);
const create = (more: object = {}, at: Partial<WireContext> = {}) =>
  bodyOf(createAccount.build({ ...ctx, ...at }, input(more)));

const next = (after = 'Qg') => ({
  cursors: { before: 'QQ', after },
  next: 'https://graph.facebook.com/x',
});

describe('createAccount', () => {
  const others = { end_advertiser: '3001', media_agency: '3001', partner: '3001', funding_id: '1' };

  it.each([
    ['no Page', {}, {}],
    ['a Page', { identityId: '3001' }, { identityId: '3001' }],
    ['our own business as the Page', { identityId: '2001' }, {}],
    ['a billing group', { identityId: '3001', billingId: 'group:8001' }, {}],
    ['a manager', {}, { managerId: '3001' }],
    ['members the contract does not know', { ...others, BEHIND: others }, {}],
    ['another customer', { country: 'DE', timeZone: 'Europe/Berlin', currency: 'EUR' }, {}],
  ])('manager-permanent: with %s the three values stay ours', (_what, more, at) => {
    const body = create(more, at);
    expect(body).toMatchObject({
      end_advertiser: 'UNFOUND',
      media_agency: 'UNFOUND',
      partner: 'NONE',
    });
    expect(JSON.stringify(body)).not.toContain('3001');
    const known = ['name', 'currency', 'timezone_id', 'end_advertiser', 'media_agency', 'partner'];
    const billing = ['invoice', 'invoice_group_id'];
    expect(Object.keys(body).filter((name) => ![...known, ...billing].includes(name))).toEqual([]);
  });

  it.each([
    ['an unknown zone', { timeZone: 'Mars/Olympus' }],
    ['a zone of an object itself', { timeZone: 'constructor' }],
    ['a fixed offset', { timeZone: 'Etc/GMT+5' }],
    ['no zone', { timeZone: '' }],
    ['an unknown currency', { currency: 'XXX' }],
    ['a currency Meta does not list', { currency: 'GEL' }],
    ['a currency Meta lists and we do not know', { currency: 'BGN' }],
    ['a currency in small letters', { currency: 'usd' }],
    ['a name without the marker', { name: 'Example Plumbing' }],
    ['a name with the marker inside', { name: `Example [${MARKER}] Plumbing` }],
    ['an empty marker', { name: 'Example []', marker: '' }],
    ['group: alone', { billingId: 'group:' }],
    ['group: and a word', { billingId: 'group:8001x' }],
    ['group: and a blank', { billingId: 'group: 8001' }],
    ['group: twice', { billingId: 'group:group:8001' }],
    ['group: and digits of another script', { billingId: 'group:٨٠٠١' }],
    ['a blank billing id', { billingId: ' ' }],
    ['no billing id at all', { billingId: undefined }],
  ])('manager-throws: %s', (_what, more) => {
    expect(() => create(more)).toThrow(TypeError);
  });

  it('manager-throws: a business that is no id', () => {
    for (const accountId of ['', 'me', '2001/x', 'act_2001']) {
      expect(() => create({}, { accountId })).toThrow(TypeError);
      expect(() =>
        findAccounts.build({ ...ctx, accountId }, { marker: null, cursor: null }),
      ).toThrow(TypeError);
      expect(() => identityState.build({ ...ctx, accountId }, { identityId: '1' })).toThrow();
      expect(() => requestIdentity.build({ ...ctx, accountId }, { identityId: '1' })).toThrow();
    }
  });

  it.each([
    [null, {}],
    ['group:8001', { invoice: true, invoice_group_id: '8001' }],
    ['credit-line', { invoice: true }],
    ['8001', { invoice: true }],
  ])('manager-billing: %j', (billingId, want) => {
    const billing = Object.entries(create({ billingId })).filter(([n]) => n.startsWith('invoice'));
    expect(Object.fromEntries(billing)).toEqual(want);
  });

  it('sends the number of the zone, and nothing of the address or trade', () => {
    expect(create().timezone_id).toBe(7);
    const text = JSON.stringify(create());
    for (const word of ['LLC', 'example.com', 'plumber', 'Street', '10001', 'country']) {
      expect(text).not.toContain(word);
    }
  });

  it('manager-no-success: an account without a readable account_id is unknown', () => {
    for (const body of [
      {},
      { success: true },
      { id: 'act_1002' },
      { account_id: null },
      { account_id: 'act_1002' },
      [],
    ]) {
      expect(errorOf(createAccount.parse(ctx, input(), respond(body)))).toMatchObject(unreadable);
    }
    const good = createAccount.parse(ctx, input(), respond({ account_id: 1002 }));
    expect(goodOf(good)).toEqual({ accountId: '1002' });
  });
});

describe('findAccounts', () => {
  const account = (name: string) => ({
    account_id: '1001',
    name,
    currency: 'USD',
    timezone_name: 'America/New_York',
    account_status: 2,
  });
  const find = (marker: string | null, body: unknown) =>
    findAccounts.parse(ctx, { marker, cursor: null }, respond(body));

  it('keeps every account that holds the marker, closed ones too, and the cursor', () => {
    const data = [account(`A [${MARKER}]`), account('B'), account(`C [${MARKER}] renamed`)];
    const { items, nextCursor } = goodOf(find(MARKER, { data, paging: next() }));
    expect(items.map(({ name }) => name)).toEqual([data[0]?.name, data[2]?.name]);
    expect(nextCursor).toBe('Qg');
    expect(goodOf(find(null, { data })).items).toHaveLength(3);
  });

  it('an account that cannot be read is an error: it could be the one looked for', () => {
    const data = [{ ...account('B'), name: undefined }];
    expect(errorOf(find(MARKER, { data }))).toMatchObject(unreadable);
  });

  it('an empty marker would be in every name', () => {
    expect(() => findAccounts.build(ctx, { marker: '', cursor: null })).toThrow(TypeError);
    expect(errorOf(find('', { data: [account('B')] }))).toMatchObject(unreadable);
    expect(() => findAccounts.build(ctx, { marker: null, cursor: '' })).toThrow(TypeError);
  });
});

describe('requestIdentity', () => {
  const ask = (body: unknown) => requestIdentity.parse(ctx, { identityId: '3001' }, respond(body));

  it('manager-no-success: only PENDING or CONFIRMED is a yes', () => {
    for (const access_status of ['PENDING', 'CONFIRMED']) {
      expect(goodOf(ask({ access_status }))).toEqual({ ok: true });
    }
    for (const body of [
      {},
      { success: true },
      { id: '1' },
      ...[null, true, '', 'pending', 'DENIED', ['PENDING'], {}].map((access_status) => ({
        success: true,
        access_status,
      })),
    ]) {
      expect(errorOf(ask(body))).toMatchObject(unreadable);
    }
  });
});

describe('identityState', () => {
  const list = (...data: unknown[]) => ({ data });
  const page = (id: unknown) => ({ id });
  const request = (id: unknown) => ({ id: '5500001', page: { id } });
  const state = (body: object, identityId = '3001') =>
    identityState.parse(ctx, { identityId }, respond({ id: '2001', ...body }));
  const truncated = { class: 'unknown', code: 'list_truncated', outcome: 'unknown' };

  it('manager-truncated: a Page not found while a list goes on is unknown', () => {
    for (const body of [
      { client_pages: { ...list(page('3002')), paging: next() } },
      { client_pages: { ...list(), paging: next() } },
      { client_pages: list(page('3002')), pending_client_pages: { ...list(), paging: next() } },
      { pending_client_pages: { ...list(request('3002')), paging: next() } },
    ]) {
      expect(errorOf(state(body))).toMatchObject(truncated);
    }
  });

  it('manager-truncated: a Page that is there counts although a list goes on', () => {
    const more = { client_pages: { ...list(page(3001)), paging: next() } };
    expect(goodOf(state(more))).toEqual({ state: 'granted' });
    const waiting = { pending_client_pages: { ...list(request('3001')), paging: next() } };
    expect(goodOf(state(waiting))).toEqual({ state: 'pending' });
  });

  it('manager-truncated: granted goes before pending', () => {
    const both = { client_pages: list(page('3001')), pending_client_pages: list(request('3001')) };
    expect(goodOf(state(both))).toEqual({ state: 'granted' });
  });

  it.each([
    ['no page', { id: '5500001' }],
    ['its own id being the Page', { id: '3001' }],
    ['a page without id', { id: '5500001', page: { name: 'Example' } }],
    ['a page as text', { id: '5500001', page: '3001' }],
    ['another name for it', { id: '5500001', page_id: '3001' }],
    ['a page id that is none', request('x')],
    ['nothing', null],
  ])('manager-truncated: a waiting request with %s is unknown, never none', (_what, entry) => {
    const answer = state({ client_pages: list(), pending_client_pages: list(entry) });
    expect(errorOf(answer)).toMatchObject(unreadable);
  });

  it.each([
    ['both lists absent', {}],
    ['one absent', { client_pages: list(page('3002')) }],
    ['the other absent', { pending_client_pages: list(request('3002')) }],
    ['both empty', { client_pages: list(), pending_client_pages: { data: [], paging: {} } }],
    [
      'the request having the number of the Page',
      {
        pending_client_pages: list({ id: '3001', page: { id: '3002' } }),
      },
    ],
  ])('manager-truncated: none with %s', (_what, body) => {
    expect(goodOf(state(body))).toEqual({ state: 'none' });
  });

  it('manager-truncated: a list or an answer that cannot be read is never none', () => {
    for (const body of [
      { client_pages: {} },
      { client_pages: [] },
      { client_pages: 'x' },
      { client_pages: list(page('x')) },
      { client_pages: { data: [], paging: { next: 'x' } } },
      { pending_client_pages: { data: {} } },
      { id: undefined },
      { id: '2002' },
    ]) {
      expect(errorOf(state(body))).toMatchObject(unreadable);
    }
    for (const body of [[], '{}', 'null', '""']) {
      const answer = identityState.parse(ctx, { identityId: '3001' }, respond(body));
      expect(errorOf(answer)).toMatchObject(unreadable);
    }
  });

  it('manager-truncated: a Page id written otherwise than Meta writes it is never none', () => {
    for (const identityId of ['03001', '', 'x', '3001 ']) {
      expect(() => identityState.build(ctx, { identityId })).toThrow(TypeError);
      expect(() => requestIdentity.build(ctx, { identityId })).toThrow(TypeError);
      expect(errorOf(state({}, identityId))).toMatchObject(unreadable);
    }
  });

  it('asks our business for both lists', () => {
    const { url } = identityState.build(ctx, { identityId: '3001' });
    expect(new URL(url).pathname).toBe('/v27.0/2001');
    expect(queryOf(url).fields).toBe('client_pages.limit(100){id},pending_client_pages.limit(100)');
  });
});

it('sturdy: 5,000 broken answers never make parse throw', () => {
  const pages = { data: [{ id: '3002' }], paging: next() };
  const waiting = { data: [{ id: '5500001', page: { id: '3001' } }] };
  const body = { id: '2001', client_pages: pages, pending_client_pages: waiting };
  expectSturdy(identityState, { identityId: '3001' }, [body], ctx);
  expectSturdy(requestIdentity, { identityId: '3001' }, [{ access_status: 'PENDING' }], ctx);
  expectSturdy(createAccount, input(), [{ id: 'act_1002', account_id: '1002' }], ctx);
  const account = {
    account_id: '1001',
    name: `A [${MARKER}]`,
    currency: 'USD',
    timezone_name: 'America/New_York',
    account_status: 1,
  };
  const found = { data: [account], paging: next() };
  expectSturdy(findAccounts, { marker: MARKER, cursor: null }, [found], ctx);
});
