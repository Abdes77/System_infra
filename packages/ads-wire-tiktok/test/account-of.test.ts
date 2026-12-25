import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { wire } from '../src/index.ts';
import { get, type Json, post } from '../src/request.ts';
import type { WireRequest } from '../src/wire.ts';

const BASE = 'https://business-api.tiktok.com/open_api/v1.3';
const OURS = '7000000000000000001';
const OTHER = '7000000000000000002';
const CENTER = '7100000000000000001';

const seen = get('/campaign/get/', { advertiser_id: OURS, page: 1 });
const made = post('/smart_plus/campaign/create/', { advertiser_id: OURS, campaign_name: 'Spring' });
const at = (url: string): WireRequest => ({ ...seen, url });
const query = (text: string): WireRequest => at(`${BASE}/campaign/get/?${text}`);
const body = (text: string | Uint8Array): WireRequest => ({ ...made, body: text });
const bytes = (text: string) => new TextEncoder().encode(text);

function reasonOf(request: WireRequest): string {
  try {
    return `answered ${accountOf(request)}`;
  } catch (error) {
    expect(error).toBeInstanceOf(TypeError);
    return (error as Error).message;
  }
}

describe('the account of a request', () => {
  it('is what the wire answers', () => {
    expect(wire.accountOf).toBe(accountOf);
  });

  it.each<[string, WireRequest, string | null]>([
    ['the advertiser in the query', seen, OURS],
    ['the advertiser in the body', made, OURS],
    ['the body as bytes', body(bytes(made.body as string)), OURS],
    ['a list of one', get('/advertiser/info/', { advertiser_ids: [OURS] }), OURS],
    [
      'the same account in query and body',
      { ...made, url: `${made.url}?advertiser_id=${OURS}` },
      OURS,
    ],
    [
      'the same account named again deeper inside',
      get('/campaign/get/', { advertiser_id: OURS, filtering: { advertiser_ids: [OURS] } }),
      OURS,
    ],
    [
      'another party of an ad, whose field has a name of its own',
      post('/smart_plus/ad/create/', {
        advertiser_id: OURS,
        creative_list: [{ creative_info: { identity_authorized_bc_id: CENTER } }],
      }),
      OURS,
    ],
    [
      'text that looks like a field',
      post('/smart_plus/campaign/create/', {
        advertiser_id: OURS,
        campaign_name: `","advertiser_id":"${OTHER}`,
      }),
      OURS,
    ],
    [
      'query text that looks like a field',
      get('/campaign/get/', { advertiser_id: OURS, name: `a&advertiser_id=${OTHER}#` }),
      OURS,
    ],
    [
      'the Business Center of its assets',
      get('/bc/asset/get/', { bc_id: CENTER, asset_type: 'ADVERTISER' }),
      CENTER,
    ],
    [
      'the Business Center of the balance list',
      get('/advertiser/balance/get/', { bc_id: CENTER, filtering: { keyword: OURS } }),
      CENTER,
    ],
    [
      'the Business Center of a transfer, not the account that gets the money',
      post('/bc/transfer/', { bc_id: CENTER, advertiser_id: OURS, cash_amount: 5 }),
      CENTER,
    ],
    ['none for the list of Business Centers', get('/bc/get/', { page: 1 }), null],
    ['none for the list of trades', get('/bc/industry/get/', { lang: 'en' }), null],
    [
      'none for events, which name an event set',
      post('/event/track/', { event_source: 'crm', event_source_id: '7200000000000000001' }),
      null,
    ],
  ])('is %s', (_name, request, account) => {
    expect(accountOf(request)).toBe(account);
  });
});

describe('whatever request.ts writes', () => {
  it.each<[string, Json]>([
    ['quotes, line ends and separators', `a"b\\c\n\t\u2028&=+;#%20'<>`],
    ['other scripts and an emoji', '\u00e5\u4e2d\u{1F600}'],
    ['small and negative numbers', [0, -0, 0.1, 1e-7, -25.5, 9_007_199_254_740_991]],
    ['keys that are numbers', { b: 1, 10: 2, 2: 3 }],
    ['the key __proto__', JSON.parse('{"__proto__":{"a":1},"constructor":null}')],
    ['empty values', { a: '', b: [], c: {}, d: null }],
  ])('can be read back: %s', (_name, x) => {
    expect(accountOf(post('/toy/create/', { advertiser_id: OURS, x }))).toBe(OURS);
    expect(accountOf(get('/toy/get/', { x: { x }, advertiser_id: OURS }))).toBe(OURS);
  });
});

describe('a tampered request', () => {
  const same = `"advertiser_id":"${OURS}"`;
  const other = `"advertiser_id":"${OTHER}"`;

  it.each<[string, WireRequest, string]>([
    // Two accounts.
    [
      'an id in the query and another in the body',
      { ...made, url: `${made.url}?advertiser_id=${OTHER}` },
      'two different accounts',
    ],
    [
      'a body on a GET with another id',
      { ...seen, body: `{${other}}` } as WireRequest,
      'two different accounts',
    ],
    [
      'an id and another in the list',
      get('/report/integrated/get/', { advertiser_id: OURS, advertiser_ids: [OTHER] }),
      'two different accounts',
    ],
    [
      'another id inside a filter',
      get('/campaign/get/', { advertiser_id: OURS, filtering: { advertiser_id: OTHER } }),
      'two different accounts',
    ],
    [
      'another id deep in the body',
      post('/smart_plus/ad/create/', { advertiser_id: OURS, a: [{ b: { advertiser_id: OTHER } }] }),
      'two different accounts',
    ],
    [
      'another account that pictures are shared with',
      post('/creative/asset/share/', { advertiser_id: OURS, shared_advertiser_ids: [OTHER] }),
      'two different accounts',
    ],
    [
      'several accounts that an audience is shared with',
      post('/dmp/custom_audience/share/', {
        advertiser_id: OURS,
        shared_advertiser_ids: [OURS, OTHER],
      }),
      'not one account in the list',
    ],
    [
      'another account that an audience was shared with',
      post('/dmp/custom_audience/share/cancel/', {
        advertiser_id: OURS,
        shared_advertiser_id: OTHER,
      }),
      'two different accounts',
    ],
    [
      'only an account to share with',
      post('/creative/asset/share/', { shared_advertiser_ids: [OURS] }),
      'no account',
    ],
    [
      'two Business Centers',
      { ...post('/bc/transfer/', { bc_id: CENTER }), url: `${BASE}/bc/transfer/?bc_id=${OTHER}` },
      'two different accounts',
    ],
    [
      'a list of several',
      get('/advertiser/info/', { advertiser_ids: [OURS, OTHER] }),
      'not one account in the list',
    ],
    [
      'several accounts beside a Business Center',
      post('/bc/advertiser/disable/', { bc_id: CENTER, advertiser_ids: [OURS, OTHER] }),
      'not one account in the list',
    ],
    ['an empty list', get('/advertiser/info/', { advertiser_ids: [] }), 'not one account'],
    ['a list that is none', query(`advertiser_ids=${OURS}`), 'not one account in the list'],
    // The same field twice.
    [
      'a repeated query key',
      query(`advertiser_id=${OURS}&advertiser_id=${OTHER}`),
      'a field twice',
    ],
    [
      'a repeated query key, same id',
      query(`advertiser_id=${OURS}&advertiser_id=${OURS}`),
      'twice',
    ],
    ['a repeated JSON key', body(`{${same},${other}}`), 'a key twice'],
    ['a repeated JSON key, the true one last', body(`{${other},${same}}`), 'a key twice'],
    ['a repeated JSON key in bytes', body(bytes(`{${other},${same}}`)), 'a key twice'],
    [
      'a repeated JSON key, one of them escaped',
      body(`{"advertiser\\u005fid":"${OTHER}",${same}}`),
      'a key twice',
    ],
    ['a repeated JSON key deeper inside', body(`{${same},"a":{"b":1,"b":2}}`), 'a key twice'],
    [
      'a repeated JSON key inside a query value',
      query(`advertiser_id=${OURS}&filtering=${encodeURIComponent(`{${other},${same}}`)}`),
      'a key twice',
    ],
    // Spellings that two readers take for different fields.
    [
      'a query key with a code',
      query(`advertiser_id=${OURS}&advertiser%5Fid=${OTHER}`),
      'the query',
    ],
    [
      'a semicolon in the query',
      query(`advertiser_id=${OURS};advertiser_id=${OTHER}`),
      'the query',
    ],
    ['a plus sign in the query', query(`advertiser_id=+${OURS}`), 'the query'],
    ['a line end in the query', query(`advertiser_id=${OURS}\n&advertiser_id=${OTHER}`), 'address'],
    ['a fragment', query(`advertiser_id=${OURS}#`), 'the query'],
    ['half a character', query(`advertiser_id=${OURS}&a=\ud83d`), 'the query'],
    ['a name without a value', query(`advertiser_id=${OURS}&a`), 'the query'],
    [
      'JSON after a space in the query',
      get('/campaign/get/', { advertiser_id: OURS, filtering: ` {"advertiser_id":"${OTHER}"}` }),
      'another way',
    ],
    ['a broken percent code', query(`advertiser_id=${OURS}&a=%zz`), 'the query'],
    ['a query key with brackets', get('/campaign/get/', { 'advertiser_id[]': OURS }), 'the name'],
    ['a query key in capitals', get('/campaign/get/', { ADVERTISER_ID: OURS }), 'the name'],
    [
      'a body key with a space',
      post('/campaign/create/', { advertiser_id: OURS, 'advertiser_id ': OTHER }),
      'the name',
    ],
    // Ids of another form.
    ['an empty id', query('advertiser_id='), 'an id that is not digits'],
    ['an id with a sign', get('/campaign/get/', { advertiser_id: `-${OURS}` }), 'not digits'],
    ['an id with a line end', get('/campaign/get/', { advertiser_id: `${OURS}\n` }), 'not digits'],
    [
      'an id in other digits',
      get('/campaign/get/', { advertiser_id: '\u0661\u0662' }),
      'not digits',
    ],
    ['two ids in one', get('/campaign/get/', { advertiser_id: `${OURS},${OTHER}` }), 'not digits'],
    ['a small id as a number', body('{"advertiser_id":7000000001}'), 'not digits'],
    ['a long id as a number', body(`{"advertiser_id":${OURS}}`), 'another way'],
    ['no id', body('{"advertiser_id":null}'), 'not digits'],
    ['an id in a list', body(`{"advertiser_id":["${OURS}"]}`), 'not digits'],
    ['the placeholder as id', query('advertiser_id={{secret:oauthAccessToken}}'), 'the query'],
    // Another address.
    ['another host', at(seen.url.replace('business-api', 'ads')), 'another address'],
    ['a longer host', at(seen.url.replace('.com/', '.com.example.com/')), 'another address'],
    ['a name before the host', at(seen.url.replace('https://', 'https://a@')), 'another address'],
    ['a port', at(seen.url.replace('.com/', '.com:8443/')), 'another address'],
    ['no TLS', at(seen.url.replace('https:', 'http:')), 'another address'],
    ['another version', at(seen.url.replace('v1.3', 'v1.2')), 'another address'],
    ['the sandbox prefix', at(seen.url.replace('open_api', 'sandbox_api')), 'another address'],
    ['steps up in the path', at(`${BASE}/bc/../campaign/get/?bc_id=${CENTER}`), 'another address'],
    ['codes in the path', at(`${BASE}/%62c/get/`), 'another address'],
    ['a double slash', at(`${BASE}//campaign/get/?advertiser_id=${OURS}`), 'another address'],
    ['no slash at the end', at(`${BASE}/bc/get`), 'another address'],
    ['no path', at(`${BASE}/`), 'another address'],
    // A body that cannot be read, or reads otherwise.
    ['half a body', body((made.body as string).slice(0, -1)), 'cannot be read'],
    ['an empty body', body(''), 'cannot be read'],
    ['bytes that are no UTF-8', body(new Uint8Array([0x7b, 0xff, 0x7d])), 'the body'],
    ['a byte order mark', body(bytes(`\ufeff${made.body}`)), 'cannot be read'],
    ['a list as body', body(`[{${same}}]`), 'the body'],
    ['a text as body', body(`"${OURS}"`), 'the body'],
    [
      'a body sent as a form',
      {
        ...post('/campaign/create/', { advertiser_id: OURS, x: `&advertiser_id=${OTHER}&` }),
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
      },
      'not JSON',
    ],
    [
      'a body nested too deep',
      body(`{"a":${'['.repeat(2e5)}${']'.repeat(2e5)}}`),
      'cannot be read',
    ],
    // An account of another kind, or none.
    ['no account', get('/campaign/get/', { page: 1 }), 'no account'],
    ['no query and no body', get('/campaign/get/', {}), 'no account'],
    [
      'only an id inside a filter',
      get('/ad/get/', { filtering: { advertiser_id: OURS } }),
      'no acc',
    ],
    ['no Business Center', post('/bc/transfer/', { advertiser_id: OURS }), 'no account'],
    [
      'the balance list by advertiser',
      get('/advertiser/balance/get/', { advertiser_id: OURS }),
      'no',
    ],
    [
      'a Business Center beside an account',
      get('/report/integrated/get/', { advertiser_id: OURS, bc_id: CENTER }),
      'a Business Center beside an account',
    ],
    [
      'a form library beside an account',
      get('/page/get/', { advertiser_id: OURS, library_id: OTHER }),
      'a form library',
    ],
    ['an account on /bc/get/', get('/bc/get/', { bc_id: CENTER }), 'where none belongs'],
    [
      'a Business Center on /bc/industry/get/',
      get('/bc/industry/get/', { lang: 'en', bc_id: CENTER }),
      'where none belongs',
    ],
    [
      'an account on /bc/industry/get/',
      get('/bc/industry/get/', { lang: 'en', advertiser_id: OURS }),
      'where none belongs',
    ],
    [
      'an account on /event/track/',
      post('/event/track/', { event_source: 'crm', data: [{ advertiser_id: OTHER }] }),
      'where none belongs',
    ],
  ])('throws for %s', (_name, request, reason) => {
    const message = reasonOf(request);
    expect(message).toMatch(/^ads-wire-tiktok: account_of: /);
    expect(message).toContain(reason);
    // It ends up in a log: no id and no text of the request.
    expect(message).not.toMatch(/\d{4}|Spring/);
  });
});
