// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { bareNumber } from '../src/json.ts';
import { getRequest, postRequest } from '../src/request.ts';
import type { WireRequest } from '../src/wire.ts';
import { EFFECTS, EXTRA_EFFECTS } from './conformance/run.ts';
import { fixtureFiles } from './fixture-files.ts';

/** Q41.708 for every operation; a list for the files that differ, by the end of their name. */
const EXPECTED: Record<string, string | null | Record<string, string | null>> = {
  listAccounts: null,
  getAccount: '1001',
  listIdentities: null,
  // Below a parent only that parent is named.
  listObjects: {
    'build-campaign.json': '1001',
    'build-ad-group.json': '1001',
    'build-ad.json': '1001',
    'build-parent-campaign.json': null,
    'build-parent.json': null,
  },
  getObject: null,
  findByMarker: { 'build.json': '1001', 'build-ad-group.json': null, 'build-ad.json': null },
  findTargets: null,
  readFigures: '1001',
  createCampaign: '1001',
  createAdGroup: '1001',
  createAd: '1001',
  setStatus: null,
  setBudget: null,
  setEndDay: null,
  setBid: null,
  setAccountCap: '1001',
  uploadImage: '1001',
  uploadVideo: '1001',
  videoState: null,
  listLeadForms: null,
  createLeadForm: null,
  subscribeLeads: null,
  listLeads: null,
  getLead: null,
  listConversions: '1001',
  createConversion: '1001',
  sendResults: null,
  createAccount: '2001',
  findAccounts: '2001',
  requestIdentity: '2001',
  identityState: '2001',
  // The extras (Q41.1544): those that name a Page act on no account.
  readDsaDefaults: '1001',
  setDsaDefaults: '1001',
  readPageInstagram: null,
  createPageInstagram: null,
  createAdOnInstagram: '1001',
  readSpendByCountry: '1001',
  readPageFields: null,
  removeLeadField: null,
  readAccountCounter: '1001',
};

type Build = { request: Omit<WireRequest, 'body'> & { body?: object } };
const builds = fixtureFiles<Build>('build');
const get = (rest: string): WireRequest => ({
  method: 'GET',
  url: `https://graph.facebook.com/v27.0${rest}`,
  headers: {},
  secrets: [],
});

describe('accountOf', () => {
  it('account-of: all 31 operations and the 9 extras have an expected answer and a build fixture', () => {
    const all = Object.keys({ ...EFFECTS, ...EXTRA_EFFECTS });
    expect(Object.keys(EXPECTED).sort()).toEqual(all.sort());
    expect(new Set(builds.map(([file]) => file.split('/')[0])).size).toBe(40);
  });

  it.each(builds)('account-of: %s', (file, { request }) => {
    const [operation = '', name = ''] = file.split('/');
    const entry = EXPECTED[operation];
    const want = typeof entry === 'object' && entry !== null ? entry[name] : entry;
    expect(want).not.toBeUndefined();
    const { body, ...rest } = request;
    const text = body === undefined ? {} : { body: JSON.stringify(body) };
    expect(accountOf({ ...rest, ...text })).toBe(want);
  });

  it('account-of: two different ids throw, wherever they stand; the same id twice does not', () => {
    const act = '/act_1001/campaigns';
    expect(() => accountOf(get('/act_1001/act_1002'))).toThrow(TypeError);
    expect(() => accountOf(get(`${act}?account_id=1002`))).toThrow(TypeError);
    expect(() => accountOf(get('/2001/owned_ad_accounts?act=act_1001'))).toThrow(TypeError);
    expect(() => accountOf(postRequest(act, {}, { a: [{ account_id: '1002' }] }))).toThrow();
    expect(() => accountOf(postRequest('/1', { act: '1' }, { act: '2' }))).toThrow(TypeError);
    expect(accountOf(postRequest(act, { act: 'act_1001' }, { account_id: 1001 }))).toBe('1001');
  });

  it.each([
    ['a query', '/me?account_id=1001'],
    ['a query with act_', '/me?ad_account_id=act_1001'],
    ['a query, encoded', '/me?%61ccount%5Fid=%61ct%5F1001'],
    ['JSON in a query', '/me?spec=%5B%7B%22x%22%3A%7B%22act%22%3A%22act_1001%22%7D%7D%5D'],
    ['a list in a query', '/me?account_id=%5B%221001%22%5D'],
    ['an encoded path', '/%61ct_1001/ads'],
    ['a path with an encoded slash', '/act_1001%2Fads'],
    ['a path with dots', '/act_1002/../act_1001/ads'],
    ['a business path, encoded', '/%31001/%61daccount'],
    ['the Pages of a business, as a list', '/1001?fields=%5B%22id%22%2C%22client_pages%22%5D'],
    ['the Pages of a business', '/1001?fields=id,pending_client_pages.limit(5)%7Bid%7D'],
  ])('account-of: an id in %s is found', (_where, rest) => {
    expect(accountOf(get(rest))).toBe('1001');
  });

  it('account-of: an id in a body is found as text, long number and bytes', () => {
    const long = '12345678901234567';
    const body = { a: { b: [{ account_id: bareNumber(long) }] } };
    const request = postRequest('/1', {}, body);
    expect(accountOf(request)).toBe(long);
    const bytes = new TextEncoder().encode(request.body as string);
    expect(accountOf({ ...request, body: bytes })).toBe(long);
    expect(accountOf(postRequest('/1', {}, { ad_account_id: ['act_7'] }))).toBe('7');
  });

  it('account-of: a body that cannot be read throws, for nobody can say whose it is', () => {
    expect(() => accountOf({ ...get('/act_1001/ads'), body: 'act=2' })).toThrow();
  });

  it('account-of: only the edges of a business give the id before them', () => {
    expect(accountOf(get('/2001/adaccount'))).toBe('2001');
    expect(accountOf(get('/2001/client_pages'))).toBe('2001');
    for (const rest of [
      '/2001',
      '/2001/leads',
      '/me/adaccounts',
      '/2001?fields=a%7Bclient_pages%7D',
    ]) {
      expect(accountOf(get(rest))).toBeNull();
    }
  });

  it.each([
    'act_2024',
    'contact_2024',
    'https://example.com/act_2024/?account_id=2024',
    '{"account_id":"2024"}',
    '["act_2024"]',
    '{{{ %zz act_2024',
  ])('account-free-text: %j in a name, text, link, cursor or search changes nothing', (text) => {
    const body = { name: text, message: text, link: text, creative: { data: [{ text }] } };
    expect(accountOf(postRequest('/act_1001/ads', {}, body))).toBe('1001');
    expect(accountOf(postRequest('/3001/leadgen_forms', {}, body))).toBeNull();
    expect(accountOf(getRequest('/search', { q: text }))).toBeNull();
    expect(accountOf(getRequest('/act_1001/ads', { after: text, name: text }))).toBe('1001');
  });

  it('account-free-text: a part of a value under the account name is no id', () => {
    for (const text of ['my act_2024', 'act_2024 x', 'act_', '20-24', '']) {
      expect(accountOf(postRequest('/1', { act: text }, { account_id: text }))).toBeNull();
    }
  });
});
