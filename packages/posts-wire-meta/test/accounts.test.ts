// @vitest-environment node
// `src/accounts.ts`: the Pages of a person with their Instagram accounts, the permissions, the day's limit.
import type { FoundAccount, WireAccount, WireResponse } from '@erp/posts';
import { NO_ACCOUNT_FACTS } from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { accounts, facts, granted, readAccounts, readFacts, readGranted } from '../src/accounts.ts';

const PROOF = 'appsecret_proof={{secret:appSecretProof}}';
const G = 'https://graph.facebook.com/v27.0';
const FIELDS =
  'fields=id%2Cname%2Cusername%2Ctasks%2Cinstagram_business_account%7Bid%2Cusername%2Cname%7D';

const answer = (body: unknown, status = 200): WireResponse => ({
  status,
  headers: {},
  body: new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body)),
});
const UNCLEAR = { ok: false, error: { class: 'unclear', code: 'unknown', retryAfterMs: null } };
const IG: WireAccount = {
  externalId: '17841400000000001',
  parentExternalId: '3001',
  facts: NO_ACCOUNT_FACTS,
};

const entry = (id: string, tasks: unknown = ['CREATE_CONTENT'], ig?: object) => ({
  id,
  name: `Page ${id}`,
  tasks,
  ...(ig === undefined ? {} : { instagram_business_account: ig }),
});
const list = (...data: unknown[]) => readAccounts(answer({ data }), null);
function itemsOf(...data: unknown[]): readonly FoundAccount[] {
  const read = list(...data);
  if (!read.ok) throw new Error(read.error.code);
  return read.value.items;
}
const blockedFor = (tasks: unknown) =>
  itemsOf(entry('3001', tasks, { id: '17', username: 'a' })).map((a) => a.blocked);

describe('accounts', () => {
  it('asks with its fields on the first and on a later page, never for a token', () => {
    for (const [page, more] of [
      [null, ''],
      ['Qg', '&after=Qg'],
    ] as const) {
      const r = accounts(page);
      expect(r.method).toBe('GET');
      expect(r.url).toBe(`${G}/me/accounts?${FIELDS}&limit=100${more}&${PROOF}`);
      expect(r.url).not.toContain('access_token');
      expect(r).not.toHaveProperty('body');
      expect(r).not.toHaveProperty('account');
    }
  });

  it('a Page, and its Instagram account with the Page as parent', () => {
    const ig = { id: '17', username: 'ex.ample', name: 'Example' };
    expect(itemsOf({ ...entry('3001', [], ig), username: 'example' })).toStrictEqual([
      {
        network: 'facebook',
        externalId: '3001',
        parentExternalId: null,
        facts: NO_ACCOUNT_FACTS,
        name: 'Page 3001',
        detail: '@example',
        blocked: 'role_missing',
      },
      {
        network: 'instagram',
        externalId: '17',
        parentExternalId: '3001',
        facts: NO_ACCOUNT_FACTS,
        name: 'Example',
        detail: '@ex.ample',
        blocked: 'role_missing',
      },
    ]);
  });

  it.each([
    ['CREATE_CONTENT', null, null],
    ['PROFILE_PLUS_CREATE_CONTENT', null, null],
    ['PROFILE_PLUS_FULL_CONTROL', null, null],
    ['MANAGE', 'role_missing', null],
    ['PROFILE_PLUS_MANAGE', 'role_missing', null],
    ['MODERATE', 'role_missing', 'role_missing'],
    ['ANALYZE', 'role_missing', 'role_missing'],
  ])('the task %s: the Page %s, Instagram %s', (task, page, instagram) => {
    expect(blockedFor([task])).toEqual([page, instagram]);
  });

  it('tasks that are no list give no right', () => {
    for (const tasks of ['CREATE_CONTENT', null, { 0: 'CREATE_CONTENT' }]) {
      expect(blockedFor(tasks)).toEqual(['role_missing', 'role_missing']);
    }
    expect(itemsOf({ id: '3001', name: 'x' })[0]?.blocked).toBe('role_missing');
  });

  it('a number that only rounding made an id spoils the answer', () => {
    const body = '{"data":[{"id":3001.00000000000000001,"name":"x"}]}';
    expect(readAccounts(answer(body), null)).toStrictEqual(UNCLEAR);
  });

  it.each([
    ['without an id', { name: 'x', tasks: [] }],
    ['without a name', { id: '3002', tasks: [] }],
    ['that is no object', 'x'],
    ['with a joined account without an id', entry('3002', [], { username: 'a' })],
    ['with a joined account without any name', entry('3002', [], { id: '17' })],
    ['with a joined account that is a text', { ...entry('3002'), instagram_business_account: 'x' }],
  ])('an entry %s spoils the whole answer', (_name, bad) => {
    expect(list(entry('3001'), bad)).toStrictEqual(UNCLEAR);
  });

  it('an exact repeat counts once', () => {
    const one = entry('3001', ['CREATE_CONTENT'], { id: '17', username: 'a' });
    expect(itemsOf(one, one).map((a) => a.externalId)).toEqual(['3001', '17']);
  });

  it('one Page twice with different entries is unclear', () => {
    const ig = { id: '17', username: 'a' };
    expect(list(entry('3001'), entry('3001', []))).toStrictEqual(UNCLEAR);
    expect(list(entry('3001'), entry('3001', undefined, ig))).toStrictEqual(UNCLEAR);
    expect(list(entry('3001'), { ...entry('3001'), name: 'other' })).toStrictEqual(UNCLEAR);
  });

  it('one Instagram account under two Pages is unclear', () => {
    const ig = { id: '17', username: 'a' };
    expect(list(entry('3001', [], ig), entry('3002', [], ig))).toStrictEqual(UNCLEAR);
  });

  it('goes on by the cursor, and not by the same one again', () => {
    const body = { data: [], paging: { next: 'x', cursors: { after: 'B' } } };
    expect(readAccounts(answer(body), 'A')).toStrictEqual({
      ok: true,
      value: { items: [], next: 'B' },
    });
    expect(readAccounts(answer(body), 'B')).toStrictEqual(UNCLEAR);
  });
});

describe('granted', () => {
  it('asks for the permissions and nothing else', () => {
    expect(granted().url).toBe(`${G}/me/permissions?${PROOF}`);
    expect(granted().method).toBe('GET');
  });

  it('names what was given, not what was declined or has expired', () => {
    const data = [
      { permission: 'a', status: 'granted' },
      { permission: 'b', status: 'declined' },
      { permission: 'c', status: 'expired' },
      { permission: 'd', status: 'GRANTED' },
    ];
    expect(readGranted(answer({ data }))).toStrictEqual({ ok: true, value: ['a'] });
  });

  it('the same entry twice counts once', () => {
    const one = { permission: 'a', status: 'granted' };
    const no = { permission: 'b', status: 'declined' };
    expect(readGranted(answer({ data: [one, no, one, no] }))).toStrictEqual({
      ok: true,
      value: ['a'],
    });
  });

  it.each([
    ['declined', 'granted'],
    ['granted', 'declined'],
    ['granted', 'expired'],
    ['declined', 'expired'],
  ])('is unclear for one permission that is %s and %s', (first, second) => {
    const data = [
      { permission: 'a', status: first },
      { permission: 'b', status: 'granted' },
      { permission: 'a', status: second },
    ];
    expect(readGranted(answer({ data }))).toStrictEqual(UNCLEAR);
  });

  it.each([
    ['an entry without permission', { data: [{ status: 'declined' }] }],
    ['an entry without status', { data: [{ permission: 'a' }] }],
    ['a next page', { data: [], paging: { next: 'x', cursors: { after: 'B' } } }],
    ['a next page without a cursor', { data: [], paging: { next: 'x' } }],
  ])('is unclear for %s', (_name, body) => {
    expect(readGranted(answer(body))).toStrictEqual(UNCLEAR);
  });
});

describe('facts', () => {
  const limit = (total: unknown, used: unknown = 3) =>
    readFacts(answer({ data: [{ quota_usage: used, config: { quota_total: total } }] }), IG);

  it('asks the limit of this account with both fields', () => {
    expect(facts(IG).url).toBe(
      `${G}/17841400000000001/content_publishing_limit?fields=config%2Cquota_usage&${PROOF}`,
    );
    expect(facts(IG)).not.toHaveProperty('account');
  });

  it.each(['', '3001_9001', 'me', '03001'])('refuses the account "%s"', (externalId) => {
    expect(() => facts({ ...IG, externalId })).toThrow(TypeError);
  });

  it.each([
    [100, 50],
    [51, 50],
    [50, 50],
    [25, 25],
    [0, 0],
  ])('a total of %i gives %i a day', (total, perDay) => {
    expect(limit(total)).toStrictEqual({
      ok: true,
      value: { ...NO_ACCOUNT_FACTS, perDay, postedToday: 3 },
    });
  });

  it.each([
    ['no total', undefined, 3],
    ['a total below 0', -1, 3],
    ['no usage', 50, null],
    ['a usage that is no number', 50, 'many'],
  ])('is unclear with %s', (_name, total, used) => {
    expect(limit(total, used)).toStrictEqual(UNCLEAR);
  });
});
