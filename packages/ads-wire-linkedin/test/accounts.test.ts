// @vitest-environment node
// Q41.1010 and Q41.1011: accounts and Pages, beyond what the fixtures show.
import { describe, expect, it } from 'vitest';
import { listIdentities } from '../src/identities.ts';
import { wire } from '../src/index.ts';
import type { WireAnswer, WireResponse } from '../src/wire.ts';
import { BASE_CONTEXT as ctx } from './fixtures.ts';

const { listAccounts, getAccount } = wire.operations;
const answer = (body: unknown, status = 200): WireResponse => {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return { status, headers: {}, body: new TextEncoder().encode(text) };
};
function okValue<T>(parsed: WireAnswer<T>): T {
  if (!parsed.ok) throw new Error(`was not ok: ${parsed.error.message}`);
  return parsed.value;
}
const unknown = { ok: false, error: { class: 'unknown', code: 'unreadable', outcome: 'unknown' } };

const ACCOUNT = { id: 510000001, name: 'Example', currency: 'USD', status: 'ACTIVE' };
const one = (body: unknown, accountId = ctx.accountId) =>
  getAccount.parse({ ...ctx, accountId }, {}, answer(body));
const many = (body: unknown, cursor: string | null = null) =>
  listAccounts.parse(ctx, { cursor }, answer(body));

describe('an account', () => {
  it.each<[string, unknown, boolean, boolean | null]>([
    ['ACTIVE', ['RUNNABLE'], true, true],
    ['ACTIVE', ['BILLING_HOLD'], true, false],
    ['ACTIVE', ['BILLING_HOLD', 'RUNNABLE'], true, false],
    ['ACTIVE', ['RESTRICTED_HOLD'], false, null],
    ['ACTIVE', ['STOPPED', 'INTERNAL_HOLD', 'BILLING_HOLD'], false, false],
    ['ACTIVE', ['ACCOUNT_END_DATE_HOLD'], true, null],
    ['ACTIVE', [], true, null],
    ['ACTIVE', undefined, true, null],
    ['CANCELED', ['RUNNABLE'], false, true],
    ['DRAFT', ['RUNNABLE'], false, true],
    ['PENDING_DELETION', ['STOPPED'], false, null],
    ['A_NEW_WORD', ['A_NEW_WORD'], false, null],
  ])('with %s and %j: usable %s, payable %s', (status, servingStatuses, usable, payable) => {
    const account = { ...ACCOUNT, status, servingStatuses };
    const wanted = { managerId: null, timeZone: 'UTC', cap: null, usable, payable };
    expect(okValue(one(account))).toMatchObject(wanted);
    expect(okValue(many({ elements: [account] })).items).toEqual([okValue(one(account))]);
  });

  it('without a status is not usable', () => {
    expect(okValue(one({ ...ACCOUNT, status: undefined })).usable).toBe(false);
  });

  it('keeps every digit of a long id', () => {
    const text = '{"id":6755260984438374401,"name":"Example","currency":"USD","status":"ACTIVE"}';
    expect(okValue(one(text, '6755260984438374401')).accountId).toBe('6755260984438374401');
  });

  it('is unknown when it is another one than that of the context', () => {
    for (const id of ['51000000', '5100000010', '0510000001']) {
      expect(one(ACCOUNT, id)).toMatchObject(unknown);
    }
  });

  it.each<[string, unknown]>([
    ['no id', { ...ACCOUNT, id: undefined }],
    ['an id that is no number', { ...ACCOUNT, id: 'abc' }],
    ['a negative id', { ...ACCOUNT, id: -1 }],
    ['the id of something else', { ...ACCOUNT, id: 'urn:li:organization:1' }],
    ['no name', { ...ACCOUNT, name: undefined }],
    ['an empty name', { ...ACCOUNT, name: '' }],
    ['no currency', { ...ACCOUNT, currency: undefined }],
    ['a currency that is none', { ...ACCOUNT, currency: 'dollar' }],
    ['null', null],
    ['a list', [ACCOUNT]],
  ])('with %s makes the answer unknown, also beside a good one', (_, account) => {
    expect(one(account)).toMatchObject(unknown);
    expect(many({ elements: [ACCOUNT, account] })).toMatchObject(unknown);
  });
});

describe('the pages of accounts', () => {
  it('starts without a token and encodes the one it gets', () => {
    expect(listAccounts.build(ctx, { cursor: null }).url).toMatch(/&pageSize=100$/);
    const { url } = listAccounts.build(ctx, { cursor: 'a&b=(c)/+' });
    expect(url).toMatch(/&pageToken=a%26b%3D%28c%29%2F%2B$/);
    // An empty one would ask for the first page again.
    expect(() => listAccounts.build(ctx, { cursor: '' })).toThrow(TypeError);
  });

  it('are unknown when the next one is the page that was asked for: they would never end', () => {
    const body = { elements: [ACCOUNT], metadata: { nextPageToken: 'x' } };
    expect(many(body, 'x')).toMatchObject(unknown);
    expect(okValue(many(body, 'w')).nextCursor).toBe('x');
  });

  it.each<[unknown, string | null]>([
    [undefined, null],
    [null, null],
    [{}, null],
    [{ nextPageToken: null }, null],
    [{ nextPageToken: '' }, null],
    [{ nextPageToken: 'x' }, 'x'],
  ])('with the metadata %j go on at %j', (metadata, next) => {
    expect(okValue(many({ elements: [], metadata }))).toEqual({ items: [], nextCursor: next });
  });

  it.each<[string, unknown]>([
    ['no rows', {}],
    ['rows that are no list', { elements: {} }],
    ['metadata that is a list', { elements: [], metadata: [] }],
    ['a token that is no text', { elements: [], metadata: { nextPageToken: { a: 1 } } }],
    ['no JSON', '<html>'],
  ])('with %s are unknown', (_, body) => {
    expect(many(body)).toMatchObject(unknown);
  });
});

describe('one account', () => {
  it.each(['', '1/2', '..', 'urn:li:sponsoredAccount:1'])('refuses the id %j', (accountId) => {
    expect(() => getAccount.build({ ...ctx, accountId }, {})).toThrow(TypeError);
  });
});

const URN = 'urn:li:organization:';
const role = (organization: unknown, name = 'ADMINISTRATOR') => ({ role: name, organization });
const pages = (body: unknown, cursor: string | null = null) =>
  listIdentities.parse(ctx, { cursor }, answer(body));
const idsOf = (...elements: unknown[]) => okValue(pages({ elements })).items.map((i) => i.id);

describe('the Pages', () => {
  it('keeps the two roles that may advertise', () => {
    const roles = [
      'ADMINISTRATOR',
      'DIRECT_SPONSORED_CONTENT_POSTER',
      'RECRUITING_POSTER',
      'LEAD_CAPTURE_ADMINISTRATOR',
      'LEAD_GEN_FORMS_MANAGER',
      'ANALYST',
      'CURATOR',
      'CONTENT_ADMINISTRATOR',
    ];
    expect(idsOf(...roles.map((name, i) => role(`${URN}${i + 1}`, name)))).toEqual(['1', '2']);
  });

  it('gives an organization once, in either form of its URN and under either name', () => {
    const target = { role: 'ADMINISTRATOR', organizationTarget: `${URN}7` };
    const forms = [`${URN}7`, 'urn:li:company:7', 'urn%3Ali%3Acompany%3A7', `${URN}8`];
    expect(idsOf(target, ...forms.map((form) => role(form)))).toEqual(['7', '8']);
  });

  it('leaves a brand page out', () => {
    expect(idsOf(role('urn:li:organizationBrand:7'), role(`${URN}8`))).toEqual(['8']);
  });

  it.each<[string, unknown]>([
    ['no organization', role(undefined)],
    ['another URN', role('urn:li:person:7')],
    ['an id that is no number', role(`${URN}a`)],
    ['an id that is no number in the older form', role('urn:li:company:a')],
    ['no role', { organization: `${URN}7` }],
    ['null', null],
  ])('is unknown with an entry that has %s', (_, entry) => {
    expect(pages({ elements: [role(`${URN}8`), entry] })).toMatchObject(unknown);
  });

  it.each<[string, unknown]>([
    ['no rows', {}],
    ['no JSON', '<html>'],
  ])('is unknown with %s', (_, body) => {
    expect(pages(body)).toMatchObject(unknown);
  });

  const rows = (n: number, name: string) =>
    Array.from({ length: n }, (_, i) => role(`${URN}${i}`, name));
  it.each<[string, number, unknown, string | null, string | null]>([
    ['a full page', 100, { count: 100 }, null, '100'],
    ['a full page further on', 100, { count: 100 }, '300', '400'],
    ['a page as full as LinkedIn allows', 10, { count: 10 }, '10', '20'],
    ['a link to the next', 3, { count: 100, links: [{ rel: 'next' }] }, null, '3'],
    ['fewer rows than asked', 99, { count: 100, links: [] }, null, null],
    ['no rows', 0, { count: 100 }, '100', null],
  ])('after %s goes on right, also when every row is left out', (_, n, paging, cursor, next) => {
    for (const name of ['ANALYST', 'ADMINISTRATOR']) {
      const { items, nextCursor } = okValue(pages({ elements: rows(n, name), paging }, cursor));
      expect(items).toHaveLength(name === 'ANALYST' ? 0 : n);
      expect(nextCursor).toBe(next);
    }
  });

  it.each(['', 'a', '-1', '1.5', '1e3', ' 1', '1&q=x', '99999999999999999999'])(
    'refuses the cursor %j',
    (cursor) => {
      expect(() => listIdentities.build(ctx, { cursor })).toThrow(TypeError);
    },
  );
});
