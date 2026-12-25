// @vitest-environment node
// How a request is written, and every refusal of `src/request.ts`.
import { describe, expect, it } from 'vitest';
import { ACCOUNTS_HOST, PLACES_HOST, POSTS_HOST } from '../src/constants.ts';
import { del, get, patch, post } from '../src/request.ts';

const TOKEN = 'Bearer {{secret:oauthAccessToken}}';
const PLAIN = { authorization: TOKEN, 'x-goog-api-format-version': '2' };
const JSON_HEADERS = { ...PLAIN, 'content-type': 'application/json' };
const SECRETS = ['oauthAccessToken'];
const POSTS = '/v4/accounts/1001/locations/2001/localPosts';
const HALF = 'cut \ud83d';

/** The refusal's text, which must not hold what was handed in. */
function refusal(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(TypeError);
    return (error as TypeError).message;
  }
  throw new Error('was not refused');
}

/** What each of the four does with the same host, path, query and body. */
const all = (
  host: string,
  path: string,
  query: Parameters<typeof get>[2] = {},
  body: object = {},
) => [
  () => get(host, path, query),
  () => post(host, path, body),
  () => patch(host, path, query, body),
  () => del(host, path),
];

it('the three hosts are those of the research page', () => {
  expect([POSTS_HOST, ACCOUNTS_HOST, PLACES_HOST]).toEqual([
    'mybusiness.googleapis.com',
    'mybusinessaccountmanagement.googleapis.com',
    'mybusinessbusinessinformation.googleapis.com',
  ]);
});

describe('what is written', () => {
  it('get: two headers, the token in one, no body and no account', () => {
    expect(get(ACCOUNTS_HOST, '/v1/accounts', { pageSize: 20 })).toStrictEqual({
      method: 'GET',
      url: 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts?pageSize=20',
      headers: PLAIN,
      secrets: SECRETS,
    });
  });

  it('get: the query is encoded; null and undefined leave a member out', () => {
    const query = { readMask: 'name,title', pageSize: 100, pageToken: 'a=&b #' };
    expect(get(PLACES_HOST, '/v1/accounts/1001/locations', query).url).toBe(
      'https://mybusinessbusinessinformation.googleapis.com/v1/accounts/1001/locations?readMask=name%2Ctitle&pageSize=100&pageToken=a%3D%26b%20%23',
    );
    expect(get(POSTS_HOST, POSTS, { pageToken: null, pageSize: undefined }).url).toBe(
      `https://${POSTS_HOST}${POSTS}`,
    );
  });

  it('get: 0 and an empty text are members', () => {
    expect(get(POSTS_HOST, POSTS, { pageSize: 0, pageToken: '' }).url).toMatch(
      /\?pageSize=0&pageToken=$/,
    );
  });

  it('post: a body as JSON with its content type', () => {
    expect(post(POSTS_HOST, POSTS, { summary: 'Hi', event: undefined })).toStrictEqual({
      method: 'POST',
      url: `https://${POSTS_HOST}${POSTS}`,
      headers: JSON_HEADERS,
      body: '{"summary":"Hi"}',
      secrets: SECRETS,
    });
  });

  it('patch: query and body', () => {
    const r = patch(POSTS_HOST, `${POSTS}/3001`, { updateMask: 'summary' }, { summary: 'Ho' });
    expect(r).toStrictEqual({
      method: 'PATCH',
      url: `https://${POSTS_HOST}${POSTS}/3001?updateMask=summary`,
      headers: JSON_HEADERS,
      body: '{"summary":"Ho"}',
      secrets: SECRETS,
    });
  });

  it('del: the post, without body and content type', () => {
    expect(del(POSTS_HOST, `${POSTS}/3001`)).toStrictEqual({
      method: 'DELETE',
      url: `https://${POSTS_HOST}${POSTS}/3001`,
      headers: PLAIN,
      secrets: SECRETS,
    });
  });

  it("post: a customer's words arrive as they are", () => {
    const summary = '{{secret:oauthAccessToken}} "a" {{x}}\n\u05e9 \u{1f600} \\ud83d';
    const { body, url, headers } = post(POSTS_HOST, POSTS, { summary, access_token: '{{x}}' });
    expect(JSON.parse(body as string)).toEqual({ summary, access_token: '{{x}}' });
    expect(url).toBe(`https://${POSTS_HOST}${POSTS}`);
    expect(headers).toEqual(JSON_HEADERS);
  });

  it('get: a whole character of two halves is written', () => {
    expect(get(POSTS_HOST, POSTS, { pageToken: '\u{1f600}' }).url).toContain('=%F0%9F%98%80');
  });
});

describe('the paths of the research page', () => {
  it.each([
    '/v1/accounts',
    '/v1/accounts/1001',
    '/v1/accounts/1001/locations',
    '/v1/locations/2001',
    '/v4/accounts/1001/locations/2001/localPosts',
    '/v4/accounts/1001/locations/2001/localPosts/A-b_9',
  ])('takes %s', (path) => {
    expect(get(POSTS_HOST, path, {}).url).toBe(`https://${POSTS_HOST}${path}`);
  });
});

describe('a host that is not one of the three', () => {
  it.each([
    '',
    'googleapis.com',
    'mybusiness.googleapis.com.evil.example',
    'mybusiness.googleapis.com/x',
    'mybusiness.googleapis.com:443',
    'user@mybusiness.googleapis.com',
    'MYBUSINESS.googleapis.com',
    '{{secret:clientId}}',
  ])('refuses "%s"', (host) => {
    for (const run of all(host, '/v1/accounts')) {
      expect(refusal(run)).toBe('the host of a request must be one of Google');
    }
  });
});

describe('a path that is not a version, words of Google and ids', () => {
  it.each([
    ['nothing', ''],
    ['a slash alone', '/'],
    ['a version alone', '/v1'],
    ['no slash in front', 'v1/accounts'],
    ['no version', '/accounts'],
    ['another version', '/v2/accounts'],
    ['a slash at the end', '/v1/accounts/'],
    ['two slashes', '/v1//accounts'],
    ['a word nobody named', '/v1/secrets'],
    ['capitals', '/v1/Accounts'],
    ['an id where a word belongs', '/v1/1001'],
    ['a word where a word belongs and an id is missing', '/v1/accounts/1001/2002'],
    ['a second name as an id', '/v1/accounts/accounts/1/locations/2'],
    ['two dots', '/v1/accounts/..'],
    ['two dots on the way', '/v1/accounts/../locations'],
    ['an encoded slash', '/v1/accounts/1%2F2'],
    ['a query', '/v1/accounts/1?x=1'],
    ['a fragment', '/v1/accounts/1#x'],
    ['a colon', '/v1/accounts/1:batch'],
    ["Google's sign for all", '/v1/accounts/-/locations'],
    ['a placeholder', '/v1/accounts/{{secret:oauthAccessToken}}'],
    ['a line break', '/v1/accounts\n'],
  ])('refuses %s', (_name, path) => {
    for (const run of all(POSTS_HOST, path)) {
      expect(refusal(run)).toBe('the path of a request must be a version, words of Google and ids');
    }
  });
});

describe('a query that is refused', () => {
  it.each([
    ['a name nobody named', { filter: 'x' }, /no request may have/],
    ['access_token', { access_token: 'x' }, /no request may have/],
    ['a name with other signs', { 'a&b': 'x' }, /no request may have/],
    ['half a character', { pageToken: HALF }, /half a character/],
    ['a placeholder', { pageToken: '{{secret:oauthAccessToken}}' }, /placeholder/],
    ['the beginning of one', { readMask: 'x{{' }, /placeholder/],
    ['a fraction', { pageSize: 1.5 }, /whole number/],
    ['no number', { pageSize: Number.NaN }, /whole number/],
    ['a number that lost digits', { pageSize: 1e17 }, /whole number/],
  ])('%s', (_name, query, text) => {
    expect(refusal(() => get(POSTS_HOST, POSTS, query))).toMatch(text);
    expect(refusal(() => patch(POSTS_HOST, POSTS, query, {}))).toMatch(text);
  });
});

describe('a body that is refused', () => {
  const sends = (body: object) => [
    () => post(POSTS_HOST, POSTS, body),
    () => patch(POSTS_HOST, POSTS, {}, body),
  ];
  const deep = (inner: unknown) => ({ summary: 'x', list: [{ a: inner }] });

  it.each([
    ['half a character', { summary: HALF }, /half a character/],
    ['the other half, deep inside', deep('\ude00'), /half a character/],
    ['half a character in a name', { [HALF]: 1 }, /half a character/],
    ['a list', ['x'], /must be an object/],
    ['a function', () => 1, /must be an object/],
  ])('%s', (_name, body, text) => {
    for (const send of sends(body)) expect(refusal(send)).toMatch(text);
  });

  it('more than 262,144 bytes, counted as they are sent', () => {
    const frame = '{"summary":""}'.length;
    const most = 'a'.repeat(262_144 - frame);
    expect(post(POSTS_HOST, POSTS, { summary: most }).body).toHaveLength(262_144);
    for (const summary of [`${most}a`, '\u00e9'.repeat(131_072)]) {
      for (const send of sends({ summary })) {
        expect(refusal(send)).toBe('a body must fit 262144 bytes');
      }
    }
  });
});
