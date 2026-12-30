// @vitest-environment node
// How a request is written, and every refusal of `src/request.ts`.
import { describe, expect, it } from 'vitest';
import {
  batchGet,
  del,
  finder,
  get,
  list,
  type Path,
  patch,
  post,
  type Query,
  record,
  value,
  type Written,
} from '../src/request.ts';

const API = 'https://api.linkedin.com';
const ACCOUNT = '1000001';
const ORGANIZATION = 'urn:li:organization:1000001';
const SHARE = 'urn:li:share:7000000000000000001';
const UGC = 'urn:li:ugcPost:7000000000000000004';
const COMMENT = 'urn:li:comment:(urn:li:activity:7000000000000000002,7000000000000000003)';
const HALF = 'cut \ud83d';
const POSTS = ['rest', 'posts'] as const;
const HEADERS = {
  authorization: 'Bearer {{secret:oauthAccessToken}}',
  'linkedin-version': '202611',
  'x-restli-protocol-version': '2.0.0',
};
const secrets = ['oauthAccessToken'];
const byHand = (written: unknown) => ({ written }) as Written;

/** The refusal's text. */
function refusal(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(TypeError);
    return (error as TypeError).message;
  }
  throw new Error('was not refused');
}

/** Each function with this path and query. */
const all = (path: Path, query: Query): [string, () => unknown][] => [
  ['get', () => get(path, query)],
  ['finder', () => finder(path, query)],
  ['batchGet', () => batchGet(path, query)],
  ['post', () => post(path, {}, { query })],
  ['del', () => del(path, ACCOUNT, query)],
];

describe('what is written', () => {
  it('get: host, path, query, and the headers of every request', () => {
    const query = { q: value('roleAssignee'), count: value('10'), start: value('0') };
    expect(get(['rest', 'organizationAcls'], query)).toStrictEqual({
      method: 'GET',
      url: `${API}/rest/organizationAcls?q=roleAssignee&count=10&start=0`,
      headers: HEADERS,
      secrets,
    });
  });

  it('get: the URN of a post in the path, and the account acted on', () => {
    const query = { viewContext: value('AUTHOR') };
    expect(get(['rest', 'posts', value(SHARE)], query, ACCOUNT)).toStrictEqual({
      method: 'GET',
      url: `${API}/rest/posts/urn%3Ali%3Ashare%3A7000000000000000001?viewContext=AUTHOR`,
      headers: HEADERS,
      secrets,
      account: ACCOUNT,
    });
  });

  it('get: the URN of a comment in the path, encoded whole', () => {
    const { url } = get(['rest', 'socialActions', value(COMMENT), 'comments'], {}, ACCOUNT);
    expect(url).toBe(
      `${API}/rest/socialActions/urn%3Ali%3Acomment%3A%28urn%3Ali%3Aactivity%3A7000000000000000002%2C7000000000000000003%29/comments`,
    );
  });

  it('get: below v2 the protocol header alone', () => {
    const ids = list([record([['id', value('aB3dEf')]]), record([['id', value('zZ9-_w')]])]);
    expect(get(['v2', 'people'], { ids }, ACCOUNT)).toStrictEqual({
      method: 'GET',
      url: `${API}/v2/people?ids=List((id:aB3dEf),(id:zZ9-_w))`,
      headers: {
        authorization: HEADERS.authorization,
        'x-restli-protocol-version': '2.0.0',
      },
      secrets,
      account: ACCOUNT,
    });
  });

  it('get: a list of URNs, its commas and brackets plain', () => {
    const path = ['rest', 'organizationalEntityShareStatistics'];
    const query = {
      q: value('organizationalEntity'),
      organizationalEntity: value(ORGANIZATION),
      shares: list([value(SHARE), value('urn:li:share:7000000000000000005')]),
      ugcPosts: list([value(UGC)]),
    };
    expect(get(path, query).url).toBe(
      `${API}/rest/organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=urn%3Ali%3Aorganization%3A1000001&shares=List(urn%3Ali%3Ashare%3A7000000000000000001,urn%3Ali%3Ashare%3A7000000000000000005)&ugcPosts=List(urn%3Ali%3AugcPost%3A7000000000000000004)`,
    );
  });

  it('get: a span of time as a record', () => {
    const query = { timeRange: record([['start', value('1800000000000')]]) };
    expect(get(['rest', 'organizationalEntityNotifications'], query).url).toBe(
      `${API}/rest/organizationalEntityNotifications?timeRange=(start:1800000000000)`,
    );
  });

  it('finder: with its method in a header', () => {
    expect(finder(POSTS, { q: value('author'), author: value(ORGANIZATION) })).toStrictEqual({
      method: 'GET',
      url: `${API}/rest/posts?q=author&author=urn%3Ali%3Aorganization%3A1000001`,
      headers: { ...HEADERS, 'x-restli-method': 'FINDER' },
      secrets,
    });
    expect(finder(POSTS, {}, ACCOUNT).account).toBe(ACCOUNT);
  });

  it('batchGet: several ids, with its method in a header', () => {
    const ids = list([value('urn:li:image:EXAMPLE1'), value('urn:li:image:EXAMPLE2')]);
    expect(batchGet(['rest', 'images'], { ids }, ACCOUNT)).toStrictEqual({
      method: 'GET',
      url: `${API}/rest/images?ids=List(urn%3Ali%3Aimage%3AEXAMPLE1,urn%3Ali%3Aimage%3AEXAMPLE2)`,
      headers: { ...HEADERS, 'x-restli-method': 'BATCH_GET' },
      secrets,
      account: ACCOUNT,
    });
  });

  it('post: a body as JSON with its content type, no address query', () => {
    expect(post(POSTS, { author: ORGANIZATION, content: undefined })).toStrictEqual({
      method: 'POST',
      url: `${API}/rest/posts`,
      headers: { ...HEADERS, 'content-type': 'application/json' },
      body: `{"author":"${ORGANIZATION}"}`,
      secrets,
    });
  });

  it('post: query and account', () => {
    const query = { action: value('finalizeUpload') };
    const sent = post(['rest', 'videos'], { a: 1 }, { account: ACCOUNT, query });
    expect(sent.url).toBe(`${API}/rest/videos?action=finalizeUpload`);
    expect(sent.account).toBe(ACCOUNT);
    expect(post(POSTS, {}, { account: undefined })).not.toHaveProperty('account');
  });

  it('patch: a POST that names its method', () => {
    const body = { patch: { $set: { commentary: 'New' } } };
    expect(patch(['rest', 'posts', value(UGC)], body, ACCOUNT)).toStrictEqual({
      method: 'POST',
      url: `${API}/rest/posts/urn%3Ali%3AugcPost%3A7000000000000000004`,
      headers: {
        ...HEADERS,
        'x-restli-method': 'PARTIAL_UPDATE',
        'content-type': 'application/json',
      },
      body: '{"patch":{"$set":{"commentary":"New"}}}',
      secrets,
      account: ACCOUNT,
    });
  });

  it('del: names its method, with and without a query', () => {
    const path = ['rest', 'posts', value(SHARE)];
    expect(del(path, ACCOUNT)).toStrictEqual({
      method: 'DELETE',
      url: `${API}/rest/posts/urn%3Ali%3Ashare%3A7000000000000000001`,
      headers: { ...HEADERS, 'x-restli-method': 'DELETE' },
      secrets,
      account: ACCOUNT,
    });
    expect(del(path, ACCOUNT, { actor: value(ORGANIZATION) }).url).toMatch(
      /\?actor=urn%3Ali%3Aorganization%3A1000001$/,
    );
  });

  it("post: a customer's words arrive as they are, a placeholder too", () => {
    const message = '{{secret:oauthAccessToken}} {{secret:x}} "a"\n\u05e9 \u{1f600} \\ud83d';
    const { body, url, secrets: used } = post(POSTS, { commentary: message, '{{x': [message] });
    expect(JSON.parse(body as string)).toEqual({ commentary: message, '{{x': [message] });
    expect(url).toBe(`${API}/rest/posts`);
    expect(used).toEqual(secrets);
  });
});

describe('a value stays inside its place', () => {
  it.each([
    '/',
    '../../v2/me',
    'a?b=c&d=e#f',
    '1),account:(values:List(2',
    '%2F%7B',
    "!'()*",
    '\r\nx-other: 1',
    '\0',
    '{a}{b',
    'D\u00e4cher \u5c4b\u6839 \u{1f600}',
  ])('%j', (text) => {
    const path = ['rest', 'posts', value(text), 'comments'];
    const { url } = get(path, { q: value(text), ids: list([value(text), value('2')]) });
    const read = new URL(url);
    const place = read.pathname.split('/');
    expect([place.length, place[2], place[4]]).toEqual([5, 'posts', 'comments']);
    expect(decodeURIComponent(place[3] as string)).toBe(text);
    expect([...read.searchParams]).toEqual([
      ['q', text],
      ['ids', `List(${text},2)`],
    ]);
    expect(read.search.replace(/[^(),]/g, '')).toBe('(,)');
    expect([read.host, read.hash]).toEqual(['api.linkedin.com', '']);
  });
});

describe('a path that is refused', () => {
  it.each<[string, Path]>([
    ['nothing', []],
    ['rest alone', ['rest']],
    ['another beginning', ['posts', 'rest']],
    ['a value as the beginning', [value('rest'), 'posts']],
    ['v3', ['v3', 'people']],
    ['an empty name', ['rest', '']],
    ['an empty name in the middle', ['rest', '', 'posts']],
    ['a name of dots', ['rest', '..']],
    ['a name with a slash', ['rest', 'posts/x']],
    ['a URN that is not encoded', ['rest', 'posts', SHARE]],
    ['a placeholder as a name', ['rest', '{{secret:x}}']],
    ['a value of one dot', ['rest', 'posts', value('.')]],
    ['a value of two dots', ['rest', value('..'), 'posts']],
    ['a value of three dots', ['rest', 'posts', value('...')]],
    ['a value with a placeholder', ['rest', 'posts', value('{{secret:oauthAccessToken}}')]],
    ['a list', ['rest', 'posts', list([value('1')])]],
    ['nothing written by hand', ['rest', 'posts', byHand('')]],
    ['a slash written by hand', ['rest', 'posts', byHand('a/b')]],
    ['encoded dots written by hand', ['rest', 'posts', byHand('%2e%2E')]],
    ['a placeholder written by hand', ['rest', 'posts', byHand('{{secret:x}}')]],
    ['half a code written by hand', ['rest', 'posts', byHand('%E0%A4')]],
    ['no text written by hand', ['rest', 'posts', byHand(5)]],
    ['null', ['rest', null as unknown as Written]],
    ['a number', ['rest', 5 as unknown as Written]],
  ])('%s', (_name, path) => {
    for (const [name, run] of all(path, {})) expect(refusal(run), name).not.toMatch(/secret|%|li:/);
    expect(refusal(() => patch(path, {}, ACCOUNT))).not.toMatch(/secret|%|li:/);
  });
});

describe('a query that is refused', () => {
  it.each<[string, Query]>([
    ['a placeholder', { q: value('{{secret:oauthAccessToken}}') }],
    ['the beginning of one', { q: value('x{{') }],
    ['one in a list', { ids: list([value('1'), value('{{secret:x}}')]) }],
    ['one in a record in a list', { ids: list([record([['id', value('{{')]])]) }],
    ['a name with other signs', { 'a&b': value('x') }],
    ['a name that is a placeholder', { '{{secret:x}}': value('x') }],
    ['an empty name', { '': value('x') }],
    ['a second member written by hand', { q: byHand('x&author=y') }],
    ['a blank written by hand', { q: byHand('a b') }],
    ['nothing written by hand', { q: byHand('') }],
    ['a plain text', { q: 'author' as unknown as Written }],
    ['undefined', { q: undefined as unknown as Written }],
  ])('%s', (_name, query) => {
    for (const [name, run] of all(POSTS, query)) expect(refusal(run), name).not.toMatch(/secret|&/);
  });

  it('half a character and an empty text make no value at all', () => {
    expect(refusal(() => value(HALF))).not.toContain('cut');
    refusal(() => value(''));
  });
});

describe('an account that is refused', () => {
  it.each([
    ['a placeholder', '{{secret:clientId}}'],
    ['a placeholder behind digits', '1{{'],
    ['nothing', ''],
    ['a URN', ORGANIZATION],
    ['a line break', '1000001\n'],
    ['a number', 1000001 as unknown as string],
  ])('%s', (_name, account) => {
    const text = 'an organisation must be named by its number';
    expect(refusal(() => get(POSTS, {}, account))).toBe(text);
    expect(refusal(() => finder(POSTS, {}, account))).toBe(text);
    expect(refusal(() => batchGet(POSTS, {}, account))).toBe(text);
    expect(refusal(() => post(POSTS, {}, { account }))).toBe(text);
    expect(refusal(() => patch(POSTS, {}, account))).toBe(text);
    expect(refusal(() => del(POSTS, account))).toBe(text);
  });
});

describe('what is too long', () => {
  it('an address over 8,000', () => {
    const frame = `${API}/rest/posts?q=`.length;
    expect(get(POSTS, { q: value('a'.repeat(8_000 - frame)) }).url).toHaveLength(8_000);
    const over = { q: value('a'.repeat(8_001 - frame)) };
    for (const [name, run] of all(POSTS, over)) {
      expect(refusal(run), name).toBe('an address must fit 8000 bytes');
    }
    // Counted as it is sent: three signs for each.
    refusal(() => get(POSTS, { q: value(':'.repeat(2_700)) }));
  });

  it('a body over 262,144 bytes, counted as it is sent', () => {
    const most = 'a'.repeat(262_144 - '{"a":""}'.length);
    expect(post(POSTS, { a: most }).body).toHaveLength(262_144);
    const text = 'a body must fit 262144 bytes';
    expect(refusal(() => post(POSTS, { a: `${most}a` }))).toBe(text);
    expect(refusal(() => patch(POSTS, { a: `${most}a` }, ACCOUNT))).toBe(text);
    // Two bytes each.
    expect(refusal(() => post(POSTS, { a: '\u00e9'.repeat(131_072) }))).toBe(text);
  });
});

describe('a body that is refused', () => {
  it.each<[string, object, RegExp]>([
    ['half a character', { a: HALF }, /half a character/],
    ['the other half, deep inside', { a: [{ b: 'x\ude00' }] }, /half a character/],
    ['half a character in a name', { a: { [HALF]: 1 } }, /half a character/],
    ['a list', ['x'], /must be an object/],
    ['a function', () => 1, /must be an object/],
    ['null', null as unknown as object, /must be an object/],
  ])('%s', (_name, body, text) => {
    expect(refusal(() => post(POSTS, body))).toMatch(text);
    expect(refusal(() => patch(POSTS, body, ACCOUNT))).toMatch(text);
  });
});
