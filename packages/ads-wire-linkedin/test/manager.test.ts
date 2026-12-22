// @vitest-environment node
// Q41.1025: the manager operations, beyond what the fixtures show.
import { describe, expect, it } from 'vitest';
import { WIRE_NOTES, wire } from '../src/index.ts';
import {
  closeAccount,
  createAccount,
  findAccounts,
  identityState,
  requestIdentity,
} from '../src/manager.ts';
import type { CreateAccountInput, WireOperation, WireResponse } from '../src/wire.ts';
import { BASE_CONTEXT, buildFixture, fixtureFile } from './fixtures.ts';

const ctx = { ...BASE_CONTEXT, accountId: 'aBcD_12' };
const answer = (status: number, body?: unknown, headers = {}): WireResponse => {
  const text = typeof body === 'string' ? body : body === undefined ? '' : JSON.stringify(body);
  return { status, headers, body: new TextEncoder().encode(text) };
};
const unknown = (code = 'unreadable') => ({
  ok: false,
  error: { class: 'unknown', code, outcome: 'unknown' },
});
const bodyOf = <I, O>(operation: WireOperation<I, O>, input: I) =>
  JSON.parse(String(operation.build(ctx, input).body));

const { input: NEW } = buildFixture<CreateAccountInput>(
  fixtureFile('manager.createAccount', 'build'),
);
const PAGE = { identityId: '2414183' };

describe('the status of an answer', () => {
  const operations: [string, WireOperation<never, unknown>, unknown, number][] = [
    ['createAccount', createAccount, NEW, 201],
    ['requestIdentity', requestIdentity, PAGE, 204],
    ['closeAccount', closeAccount, { accountId: '1' }, 204],
  ];
  const headers = { 'x-restli-id': '510000001' };

  it.each(operations)('%s: one alone is ok', (_, operation, input, success) => {
    for (const status of [200, 201, 202, 204, 207, 302]) {
      const parsed = operation.parse(ctx, input as never, answer(status, undefined, headers));
      if (status === success) expect(parsed.ok).toBe(true);
      else expect(parsed).toMatchObject(unknown());
    }
    const failed = operation.parse(ctx, input as never, answer(503));
    expect(failed).toMatchObject({ error: { class: 'transient', outcome: 'unknown' } });
  });
});

describe('createAccount', () => {
  const CURRENCIES =
    'AED ARS AUD BRL CAD CHF CLP CNY COP DKK EGP EUR GBP HKD IDR INR JPY KRW MXN MYR NOK NZD PEN PLN SAR SEK SGD THB TRY USD ZAR';

  it('sends each of the 31 currencies, and nothing LinkedIn has no field for', () => {
    const all = CURRENCIES.split(' ');
    expect(all).toHaveLength(31);
    for (const currency of all) {
      const body = bodyOf(createAccount, { ...NEW, currency, billingId: '9' });
      expect(body).toEqual({
        name: NEW.name,
        currency,
        type: 'BUSINESS',
        reference: 'urn:li:organization:2414183',
      });
    }
  });

  it.each<[string, Partial<CreateAccountInput>]>([
    ['a currency LinkedIn does not have', { currency: 'CZK' }],
    ['a currency in small letters', { currency: 'usd' }],
    ['no currency', { currency: '' }],
    ['two currencies', { currency: 'USD EUR' }],
    ['a name without its marker', { name: 'Example Roofing' }],
    ['an empty marker', { name: 'Example []', marker: '' }],
    ['a page that is a URN', { identityId: 'urn:li:organization:1' }],
    ['an empty page', { identityId: '' }],
  ])('throws for %s', (_, change) => {
    expect(() => createAccount.build(ctx, { ...NEW, ...change })).toThrow(TypeError);
  });

  it('cuts a long name before its marker', () => {
    const { name } = bodyOf(createAccount, { ...NEW, name: `${'é'.repeat(150)} [ab12]` });
    expect(name).toBe(`${'é'.repeat(96)} [ab12]`);
  });

  it.each<[string, Record<string, string>, string | null]>([
    ['a URN', { 'x-restli-id': 'urn:li:sponsoredAccount:510000001' }, '510000001'],
    ['nothing', {}, null],
    ['the id of something else', { 'x-restli-id': 'urn:li:organization:1' }, null],
  ])('reads %s in x-restli-id', (_, headers, accountId) => {
    const parsed = createAccount.parse(ctx, NEW, answer(201, undefined, headers));
    if (accountId === null) expect(parsed).toMatchObject(unknown());
    else expect(parsed).toEqual({ ok: true, value: { accountId } });
  });
});

describe('findAccounts', () => {
  const account = (name: string) => ({ id: 1, name, currency: 'USD', status: 'ACTIVE' });

  it('sends the request of listAccounts, with and without a marker', () => {
    for (const cursor of [null, 'next']) {
      const wanted = wire.operations.listAccounts.build(ctx, { cursor });
      for (const marker of [null, 'ab12']) {
        expect(findAccounts.build(ctx, { cursor, marker })).toEqual(wanted);
      }
    }
  });

  it('keeps only names that end with the marker', () => {
    const names = ['A [ab12]', 'A [ab12] ', 'A [AB12]', 'A[ab12]', 'A [xab12]', 'ab12', 'B [ab12]'];
    const response = answer(200, { elements: names.map(account) });
    const parsed = findAccounts.parse(ctx, { cursor: null, marker: 'ab12' }, response);
    const kept = parsed.ok && parsed.value.items.map(({ name }) => name);
    expect(kept).toEqual(['A [ab12]', 'B [ab12]']);
  });

  it('does not hide an account it cannot read', () => {
    const response = answer(200, { elements: [account('A [ab12]'), { id: 2 }] });
    const input = { cursor: null, marker: 'ab12' };
    expect(findAccounts.parse(ctx, input, response)).toMatchObject(unknown());
  });

  it('takes no empty marker', () => {
    const input = { cursor: null, marker: '' };
    expect(() => findAccounts.build(ctx, input)).toThrow(TypeError);
    const response = answer(200, { elements: [account('A')] });
    expect(findAccounts.parse(ctx, input, response)).toMatchObject(unknown());
  });
});

describe('requestIdentity', () => {
  it.each<[string, string, string]>([
    ['a page that is a URN', 'aBcD_12', 'urn:li:organization:1'],
    ['a page that is a word', 'aBcD_12', 'a,b'],
    ['a member that is a URN', 'urn:li:person:aBcD_12', '1'],
    ['a member that would end the key', 'a),(', '1'],
    ['no member', '', '1'],
  ])('throws for %s', (_, accountId, identityId) => {
    expect(() => requestIdentity.build({ ...ctx, accountId }, { identityId })).toThrow(TypeError);
  });

  it('takes a member id that starts with a sign', () => {
    const { url } = requestIdentity.build({ ...ctx, accountId: '-f_Ut43' }, PAGE);
    expect(url.endsWith(',roleAssignee:urn%3Ali%3Aperson%3A-f_Ut43)')).toBe(true);
  });
});

describe('identityState', () => {
  const OURS = 'urn:li:organization:2414183';
  const row = (state: unknown, organization = OURS, role = 'DIRECT_SPONSORED_CONTENT_POSTER') => ({
    ...{ role, organization, state },
    roleAssignee: 'urn:li:person:aBcD_12',
  });
  const others = (n: number) =>
    Array.from({ length: n }, (_, i) => row('APPROVED', `urn:li:organization:${9_000_000 + i}`));
  const parse = (elements: unknown[], paging: object = { start: 0, count: 500, links: [] }) =>
    identityState.parse(ctx, PAGE, answer(200, { elements, paging }));
  const is = (state: string) => ({ ok: true, value: { state } });

  it.each<[string, unknown[], string]>([
    ['APPROVED', ['APPROVED'], 'granted'],
    ['REQUESTED', ['REQUESTED'], 'pending'],
    ['REJECTED', ['REJECTED'], 'none'],
    ['REVOKED', ['REVOKED'], 'none'],
    ['a new word', ['A_NEW_WORD'], 'none'],
    ['small letters', ['approved'], 'none'],
    ['the best last', ['REVOKED', 'REQUESTED', 'APPROVED'], 'granted'],
    ['the best first', ['APPROVED', 'REQUESTED', 'REJECTED'], 'granted'],
    ['pending above none', ['REJECTED', 'REQUESTED', 'REVOKED'], 'pending'],
    ['no state beside a right', [undefined, 'APPROVED'], 'granted'],
  ])('%s', (_, states, wanted) => {
    expect(parse(states.map((state) => row(state)))).toEqual(is(wanted));
  });

  it('takes the best of both forms of the URN', () => {
    const older = row('APPROVED', 'urn:li:company:2414183');
    expect(parse([row('REJECTED'), older])).toEqual(is('granted'));
  });

  it('counts no other page, no other role and no brand page', () => {
    const rows = [
      row('APPROVED', 'urn:li:organization:24141830'),
      row('APPROVED', OURS, 'ANALYST'),
      row('APPROVED', 'urn:li:organizationBrand:2414183'),
    ];
    expect(parse(rows)).toEqual(is('none'));
  });

  const next = [{ rel: 'next', href: '/rest/organizationAcls?start=3' }];
  const full: [string, number, object][] = [
    ['500 rows', 500, { start: 0, count: 500, links: [] }],
    ['500 rows without paging', 500, {}],
    ['100 rows and a count of 100', 100, { start: 0, count: 100, links: [] }],
    ['a next link', 3, { start: 0, count: 500, links: next }],
    ['a greater total', 3, { start: 0, count: 500, total: 4 }],
  ];
  it.each(full)('a full answer with %s: truncated without the page', (_, n, paging) => {
    expect(parse(others(n), paging)).toMatchObject(unknown('truncated'));
    // With the page in it, its row counts.
    expect(parse([...others(n - 1), row('REQUESTED')], paging)).toEqual(is('pending'));
    expect(parse([...others(n - 1), row('REJECTED')], paging)).toEqual(is('none'));
  });

  it.each<[string, number, object]>([
    ['499 rows', 499, { start: 0, count: 500, links: [] }],
    ['99 of 100 rows', 99, { start: 0, count: 100, links: [] }],
    ['no rows', 0, { start: 0, count: 500, links: [] }],
  ])('an answer that is not full with %s: none', (_, n, paging) => {
    expect(parse(others(n), paging)).toEqual(is('none'));
  });

  it('counts the rows it leaves out when it looks whether the answer is full', () => {
    const rows = Array.from({ length: 100 }, () => row('APPROVED', OURS, 'ANALYST'));
    expect(parse(rows, { count: 100 })).toMatchObject(unknown('truncated'));
  });

  it.each<[string, unknown]>([
    ['no JSON', '<html>'],
    ['no rows', {}],
    ['a row without a role', { elements: [{ organization: OURS, state: 'APPROVED' }] }],
    ['a row without its page', { elements: [{ ...row('APPROVED'), organization: 'x' }] }],
    ['the page without a state', { elements: [row(undefined)] }],
  ])('is unknown, never none, with %s', (_, body) => {
    expect(identityState.parse(ctx, PAGE, answer(200, body))).toMatchObject(unknown());
  });

  it('throws for a page it could never find', () => {
    for (const identityId of ['', OURS, '02x']) {
      expect(() => identityState.build(ctx, { identityId })).toThrow(TypeError);
    }
  });
});

describe('closeAccount', () => {
  it('throws for what is no account', () => {
    for (const accountId of ['', '..', 'aBcD_12', '1/adCampaigns', 'urn:li:sponsoredAccount:1']) {
      expect(() => closeAccount.build(ctx, { accountId })).toThrow(TypeError);
    }
  });
});

describe('the notes', () => {
  it.each<[string, string[]]>([
    [
      'manager.createAccount',
      ['timeZone', 'country', 'trade', 'street', 'billingId', 'BRL is billed in USD'],
    ],
    ['manager.requestIdentity', ['401 "Malformed requests"', 'second request']],
    ['manager.closeAccount', ['billing admin']],
  ])('%s says what a caller must know', (name, words) => {
    for (const word of words) expect(WIRE_NOTES[name]?.note).toContain(word);
  });
});
