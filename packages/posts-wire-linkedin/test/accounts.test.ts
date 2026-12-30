// @vitest-environment node
// The organisations a person may post for, over all pages, and what is said of one: `src/accounts.ts`.
import { type FoundAccount, NO_ACCOUNT_FACTS, type WireResponse } from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { bare, json } from '../../posts/test/walk/run.ts';
import { accounts, facts, readAccounts, readFacts } from '../src/accounts.ts';
import { CODES } from '../src/errors.ts';

const urn = (id: string | number) => `urn:li:organization:${id}`;
const row = (id: string | number, role = 'ADMINISTRATOR', more: object = {}) => ({
  state: 'APPROVED',
  role,
  roleAssignee: 'urn:li:person:aB3dEf',
  organizationTarget: urn(id),
  ...more,
});
const NEXT = [{ type: 'application/json', rel: 'next', href: '/rest/organizationAcls?start=77' }];
const roles = (elements: unknown, count = 50, links: unknown[] = []) =>
  json(200, { elements, paging: { start: 0, count, links } });
const entry = (id: string | number) => ({
  id: Number(id),
  localizedName: `Page ${id}`,
  vanityName: `page${id}`,
});
const closed = (id: string | number, status = 404) => ({
  message: `Organization ${id} is inactive`,
  status,
});
const UNCLEAR = { class: 'unclear', code: 'unclear', retryAfterMs: null };

/** The names of all that are asked for, as LinkedIn would answer. */
function namesFor(url: string): WireResponse {
  const ids = (/ids=List\(([\d,]+)\)$/.exec(url)?.[1] ?? '').split(',');
  return json(200, {
    results: Object.fromEntries(ids.map((id) => [id, entry(id)])),
    statuses: Object.fromEntries(ids.map((id) => [id, 200])),
    errors: {},
  });
}

/** Reads the whole list: `pages` answers the requests for roles by their `start`. */
function readAll(pages: Readonly<Record<string, WireResponse>>) {
  const found: FoundAccount[] = [];
  const asked: string[] = [];
  let page: string | null = null;
  do {
    const { url } = accounts(page);
    const start = /organizationAcls\?.*&start=(\d+)$/.exec(url)?.[1];
    asked.push(start === undefined ? 'names' : `roles ${start}`);
    const answer = start === undefined ? namesFor(url) : pages[start];
    if (answer === undefined) throw new Error(`nobody answers ${url}`);
    const said = readAccounts(answer, page);
    if (!said.ok) return { error: said.error, asked, found };
    found.push(...said.value.items);
    page = said.value.next;
  } while (page !== null);
  return { error: null, asked, found };
}
const blockedOf = (found: readonly FoundAccount[]) =>
  found.map(({ externalId, blocked }) => [externalId, blocked]);

describe('the pages of accounts', () => {
  it('asks for the approved roles of the person, with no account', () => {
    const r = accounts('roles:50:7=1,8=0');
    expect(r.url).toBe(
      'https://api.linkedin.com/rest/organizationAcls?q=roleAssignee&state=APPROVED&count=50&start=50',
    );
    expect(r).toMatchObject({ method: 'GET', secrets: ['oauthAccessToken'] });
    expect(r).not.toHaveProperty('account');
    expect(r).not.toHaveProperty('body');
    expect(accounts('names:7=1')).not.toHaveProperty('account');
    expect(accounts('roles:0:').url).toBe(accounts(null).url);
  });

  it.each([
    '',
    'roles',
    'roles:',
    'roles::',
    'roles:0',
    'roles:-1:7=1',
    'roles:1.5:7=1',
    'roles:0:7',
    'roles:0:7=2',
    'roles:0:7=1,',
    'roles:0:7=1,7=0',
    'roles:0:urn=1',
    'names:',
    'names:7',
    'names:7=1\n',
    'names:7=1&ids=8',
    'people',
    ' names:7=1',
  ])('a page of another form, %j, is a TypeError and never read', (page) => {
    expect(() => accounts(page)).toThrow(TypeError);
    expect(readAccounts(roles([row(7)]), page)).toStrictEqual({ ok: false, error: UNCLEAR });
  });
});

describe('the roles', () => {
  it.each([
    ['the weak one first', 'ANALYST', 'ADMINISTRATOR', null],
    ['the strong one first', 'CONTENT_ADMINISTRATOR', 'CURATOR', null],
    ['twice a weak one', 'ANALYST', 'DIRECT_SPONSORED_CONTENT_POSTER', 'role_missing'],
  ])('one organisation on two pages, %s: given once', (_name, first, second, blocked) => {
    const said = readAll({
      0: roles([row(7, first)], 50, NEXT),
      50: roles([row(7, second)]),
    });
    expect(said.asked).toEqual(['roles 0', 'roles 50', 'names']);
    expect(blockedOf(said.found)).toEqual([['7', blocked]]);
  });

  it.each([
    ['ADMINISTRATOR', 1],
    ['CONTENT_ADMINISTRATOR', 1],
    ['CONTENT_ADMIN', 1],
    ['DIRECT_SPONSORED_CONTENT_POSTER', 0],
    ['RECRUITING_POSTER', 0],
    ['LEAD_CAPTURE_ADMINISTRATOR', 0],
    ['administrator', 0],
    ['constructor', 0],
  ])('the role %s', (role, mayPost) => {
    expect(readAccounts(roles([row(7, role)]), null)).toStrictEqual({
      ok: true,
      value: { items: [], next: `names:7=${mayPost}` },
    });
  });

  it('51 organisations over two pages of roles and two of names, each once', () => {
    const ids = Array.from({ length: 51 }, (_, i) => String(1000 + i));
    const said = readAll({
      0: roles(
        ids.slice(0, 50).map((id) => row(id)),
        50,
        NEXT,
      ),
      50: roles(ids.slice(49).map((id) => row(id, 'ANALYST'))),
    });
    expect(said.asked).toEqual(['roles 0', 'roles 50', 'names', 'names']);
    expect(blockedOf(said.found)).toEqual(
      ids.map((id) => [id, id === '1050' ? 'role_missing' : null]),
    );
  });

  it.each([
    ['half a body', bare(200, {}, '{"elements":[')],
    ['no list', json(200, { paging: { count: 50 } })],
    ['a 500', json(500, { message: 'Internal', status: 500 })],
  ])('an unreadable second page is an error, never a shorter list: %s', (_name, second) => {
    const said = readAll({ 0: roles([row(7)], 50, NEXT), 50: second });
    expect(said.error).toStrictEqual(UNCLEAR);
    expect(said.found).toEqual([]);
  });

  it('counts the next page by what LinkedIn says: asked for 50, answered with 10', () => {
    const ten = Array.from({ length: 10 }, (_, i) => row(100 + i));
    const seen = ten.map((_, i) => `${100 + i}=1`).join(',');
    const value = { items: [], next: `roles:10:${seen}` };
    expect(readAccounts(roles(ten, 10, NEXT), null)).toStrictEqual({ ok: true, value });
    // A full page that names no links at all is asked on too.
    expect(readAccounts(roles(ten, 10), null)).toStrictEqual({ ok: true, value });
    const later = readAccounts(roles([row(1)], 10, NEXT), 'roles:10:');
    expect(later).toMatchObject({ value: { next: 'roles:20:1=1' } });
  });

  it('an empty page with a next one goes on, and none at all ends the list', () => {
    const more = readAccounts(roles([], 50, NEXT), null);
    expect(more).toStrictEqual({ ok: true, value: { items: [], next: 'roles:50:' } });
    const end = readAccounts(roles([]), 'roles:50:');
    expect(end).toStrictEqual({ ok: true, value: { items: [], next: null } });
    expect(readAccounts(roles([]), 'roles:50:7=1')).toMatchObject({ value: { next: 'names:7=1' } });
  });

  it.each([
    ['a brand page', row(7, 'ADMINISTRATOR', { organizationTarget: 'urn:li:organizationBrand:7' })],
    ['a role that was asked for', row(7, 'ADMINISTRATOR', { state: 'REQUESTED' })],
    ['a role that was taken away', row(7, 'ADMINISTRATOR', { state: 'REVOKED' })],
  ])('%s is left out and the others stay', (_name, other) => {
    expect(readAccounts(roles([other, row(8)]), null)).toMatchObject({
      value: { next: 'names:8=1' },
    });
  });

  it.each([
    ['no organisation', { organizationTarget: undefined }],
    ['an organisation without a number', { organizationTarget: 'urn:li:organization:' }],
    ['a bare number', { organizationTarget: 7 }],
    ['two organisations', { organization: urn(9) }],
    ['a brand page beside an organisation', { organization: 'urn:li:organizationBrand:7' }],
    ['no role', { role: undefined }],
    ['an empty role', { role: '' }],
    ['a state that is no text', { state: null }],
  ])('a row with %s makes the page unclear', (_name, more) => {
    const page = roles([row(8), row(7, 'ADMINISTRATOR', more)]);
    expect(readAccounts(page, null)).toStrictEqual({ ok: false, error: UNCLEAR });
  });

  it('a row without a state, and one with both members alike, count', () => {
    const page = roles([
      row(7, 'ADMINISTRATOR', { state: undefined }),
      row(8, 'ADMINISTRATOR', { organization: urn(8) }),
    ]);
    expect(readAccounts(page, null)).toMatchObject({ value: { next: 'names:7=1,8=1' } });
  });
});

describe('the names', () => {
  const batch = (results: object, errors: object = {}, statuses: object = {}) =>
    json(200, { results, statuses, errors });
  const good = { 7: entry(7), 8: entry(8) };
  const read = (r: WireResponse) => readAccounts(r, 'names:7=1,8=0');

  it('one that may not be used is given with what keeps it from being used', () => {
    const base = { network: 'linkedin', parentExternalId: null, facts: NO_ACCOUNT_FACTS };
    const answer = batch({ 7: { id: '7', localizedName: 'A\u0000\uD800' } }, { 8: closed(8) });
    expect(read(answer)).toStrictEqual({
      ok: true,
      value: {
        items: [
          { ...base, externalId: '7', name: 'A\uFFFD\uFFFD', detail: null, blocked: null },
          { ...base, externalId: '8', name: '8', detail: null, blocked: 'not_available' },
        ],
        next: null,
      },
    });
  });

  it.each([
    ['an id in neither place', batch({ 7: entry(7) })],
    ['an id in both places', batch(good, { 8: closed(8) })],
    ['nothing at all beside the error', batch({ ...good, 8: null }, { 8: closed(8) })],
    ['an entry of 403', batch({ 7: entry(7) }, { 8: closed(8, 403) })],
    ['an entry of 500', batch({ 7: entry(7) }, { 8: closed(8, 500) })],
    ['a 404 as a text', batch({ 7: entry(7) }, { 8: { ...closed(8), status: '404' } })],
    ['a 404 without words', batch({ 7: entry(7) }, { 8: { status: 404 } })],
    ['a 404 beside statuses 200', batch({ 7: entry(7) }, { 8: closed(8) }, { 8: 200 })],
    ['an unreadable entry', batch({ 7: entry(7) }, { 8: null })],
    ['another organisation', batch({ 7: entry(7), 8: entry(9) })],
    ['no id', batch({ 7: entry(7), 8: { localizedName: 'Page 8' } })],
    ['no name', batch({ 7: entry(7), 8: { id: 8, vanityName: 'page8' } })],
    ['a result beside statuses 403', batch(good, {}, { 8: 403 })],
  ])('%s makes the answer unclear', (_name, answer) => {
    expect(read(answer)).toStrictEqual({ ok: false, error: UNCLEAR });
  });
});

it.each([null, 'names:7=1'])('a readable 404 to the whole request (%j) ends no list', (page) => {
  expect(readAccounts(json(404, closed(7)), page)).toStrictEqual({
    ok: false,
    error: { class: 'unclear', code: 'maybe_there', retryAfterMs: null },
  });
});

it('blocked is only ever null, role_missing or not_available', () => {
  const planted = ['AQXsecret-token_0123456789', 'You may not post for this page.', 'not_verified'];
  const seen = new Set<string | null>();
  for (const word of planted) {
    const headers = { 'x-planted': word, 'x-restli-id': word };
    const error = { ...closed(8), message: word, code: word };
    const answers: [WireResponse, string | null][] = [
      [json(200, { elements: [row(7, word)] }, headers), null],
      [json(200, { elements: [row(7, 'ADMINISTRATOR', { state: word })] }, headers), null],
      [
        json(
          200,
          { results: { 7: { ...entry(7), role: word, state: word } }, errors: { 8: error } },
          headers,
        ),
        'names:7=0,8=1',
      ],
      [
        json(200, { results: { 7: entry(7) }, errors: { 8: { ...error, status: 403 } } }),
        'names:7=1,8=1',
      ],
      [json(403, { ...error, status: 403 }, headers), null],
      [json(403, { ...error, status: 403 }, headers), 'names:7=1'],
    ];
    for (const [answer, page] of answers) {
      const said = readAccounts(answer, page);
      if (said.ok) {
        for (const { blocked } of said.value.items) seen.add(blocked);
        expect(said.value.next ?? '').not.toContain(word);
      } else {
        expect(CODES).toContain(said.error.code);
        expect(JSON.stringify(said)).not.toContain(word);
      }
    }
  }
  expect([...seen].sort()).toEqual(['not_available', 'role_missing']);
});

describe('facts', () => {
  const account = { externalId: '7', parentExternalId: null, facts: NO_ACCOUNT_FACTS };
  const read = (r: WireResponse) => readFacts(r, account);
  const batch = (results: unknown, errors: unknown = {}, statuses: unknown = {}) =>
    json(200, { results, statuses, errors });
  const failed = (kind: string, code: string, retryAfterMs: number | null = null) => ({
    ok: false,
    error: { class: kind, code, retryAfterMs },
  });

  it('asks for the one number, with the account', () => {
    const { url, account: own } = facts(account);
    expect(url).toBe('https://api.linkedin.com/rest/organizationsLookup?ids=List(7)');
    expect(own).toBe('7');
    expect(() => facts({ ...account, externalId: '7,8' })).toThrow(TypeError);
    expect(() => facts({ ...account, externalId: '' })).toThrow(TypeError);
  });

  it('one that stands there tells nothing that a post needs', () => {
    const there = { ok: true, value: NO_ACCOUNT_FACTS };
    expect(read(batch({ 7: entry(7) }, {}, { 7: 200 }))).toStrictEqual(there);
    expect(read(json(200, { results: { 7: { id: 7 } } }))).toStrictEqual(there);
  });

  it.each([
    [404, failed('not_found', 'gone')],
    [403, failed('refused', 'no_right')],
    [400, failed('unclear', 'unclear')],
    [500, failed('unclear', 'unclear')],
  ])('an entry of %d', (status, expected) => {
    expect(read(batch({}, { 7: closed(7, status) }, { 7: status }))).toStrictEqual(expected);
    expect(read(batch({}, { 7: closed(7, status) }))).toStrictEqual(expected);
  });

  it.each([
    ['in neither place', batch({}, {}, { 7: 404 })],
    ['in both', batch({ 7: entry(7) }, { 7: closed(7) }, { 7: 404 })],
    ['another organisation', batch({ 7: entry(8) })],
    ['the error of another one', batch({}, { 8: closed(8) }, { 8: 404 })],
    ['a 404 beside statuses 200', batch({}, { 7: closed(7) }, { 7: 200 })],
    ['a 404 without words', batch({}, { 7: { status: 404 } })],
    ['a 404 as a text', batch({}, { 7: { message: 'x', status: '404' } })],
    ['a 404 without words', batch({}, { 7: { message: '7000000000000000009', status: 404 } })],
    ['lists', batch([], [])],
    ['an empty body', bare(200)],
  ])('is unclear: %s', (_name, answer) => {
    expect(read(answer)).toStrictEqual(failed('unclear', 'unclear'));
  });

  it.each([
    [401, failed('sign_in', 'signed_out')],
    [403, failed('refused', 'no_right')],
    [404, failed('unclear', 'maybe_there')],
    [429, failed('later', 'rate')],
    [500, failed('unclear', 'unclear')],
  ])('the whole request answered with %d never says that it is gone', (status, expected) => {
    expect(read(json(status, closed(7, status)))).toStrictEqual(expected);
    for (const text of ['', '{"status":404', '<html></html>']) {
      expect(read(bare(status, {}, text))).toStrictEqual(failed('unclear', 'unclear'));
    }
  });
});
