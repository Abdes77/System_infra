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
    expect((error as TypeError).cause).toBeUndefined();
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

const ID128 = 'a'.repeat(128);
const PATH_REFUSED = 'the path of a request must be a version, words of Google and ids';
const HOSTS = [POSTS_HOST, ACCOUNTS_HOST, PLACES_HOST];

describe('the paths of the research page', () => {
  it.each([
    [POSTS_HOST, '/v4/accounts/1001/locations/2001/localPosts'],
    [POSTS_HOST, '/v4/accounts/1001/locations/2001/localPosts/A-b_9'],
    [POSTS_HOST, `/v4/accounts/${ID128}/locations/${ID128}/localPosts/${ID128}`],
    [ACCOUNTS_HOST, '/v1/accounts'],
    [PLACES_HOST, '/v1/accounts/1001/locations'],
    [PLACES_HOST, '/v1/locations/2001'],
  ])('%s takes %s, and the two other hosts refuse it', (host, path) => {
    expect(get(host, path, {}).url).toBe(`https://${host}${path}`);
    for (const other of HOSTS.filter((each) => each !== host)) {
      for (const run of all(other, path)) expect(refusal(run)).toBe(PATH_REFUSED);
    }
  });

  it.each(HOSTS)('%s is not asked for /v1/accounts/1001', (host) => {
    for (const run of all(host, '/v1/accounts/1001')) expect(refusal(run)).toBe(PATH_REFUSED);
  });

  it.each([
    [POSTS_HOST, `/v4/accounts/1001/locations/2001/localPosts/${ID128}a`],
    [POSTS_HOST, '/v4/accounts/1001/locations/2001/localPosts/3001/x'],
    [POSTS_HOST, '/v4/accounts/1001/locations/2001'],
    [PLACES_HOST, '/v1/accounts/1001/locations/2001'],
    [PLACES_HOST, '/v4/locations/2001'],
    [ACCOUNTS_HOST, '/v1/accounts\n'],
    [ACCOUNTS_HOST, 'x/v1/accounts'],
  ])('%s refuses %j', (host, path) => {
    for (const run of all(host, path)) expect(refusal(run)).toBe(PATH_REFUSED);
  });

  it('refuses a path that is no text, also one that says it is one', () => {
    let asked = 0;
    const twice = {
      split: () => ['', 'v1', 'accounts'],
      toString: () => {
        asked += 1;
        return '@evil.example/{{secret:oauthAccessToken}}';
      },
    };
    for (const path of [twice, ['/v1/accounts'], undefined, null, 1]) {
      for (const run of all(ACCOUNTS_HOST, path as unknown as string)) {
        expect(refusal(run)).toBe(PATH_REFUSED);
      }
    }
    expect(asked).toBe(0);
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
    for (const host of HOSTS) {
      for (const run of all(host, path)) expect(refusal(run)).toBe(PATH_REFUSED);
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
    expect(refusal(() => patch(POSTS_HOST, `${POSTS}/3001`, query, {}))).toMatch(text);
  });
});

describe('a query value', () => {
  const word = 'PLANTED';
  it.each([
    ['an object', { toString: () => word }],
    ['a list', [word]],
    ['a function', () => word],
    ['true', true],
    ['false', false],
    ['a bigint', 1n],
    ['an object with a text inside', new String(word)],
  ])('refuses %s instead of turning it into text', (_name, value) => {
    const query = { pageToken: value as unknown as string };
    for (const run of [
      () => get(POSTS_HOST, POSTS, query),
      () => patch(POSTS_HOST, `${POSTS}/3001`, query, {}),
    ]) {
      expect(refusal(run)).toBe('pageToken must be a text or a whole number');
    }
  });

  it('takes a text and a whole number', () => {
    const query = { pageSize: -0, pageToken: '1.5' };
    expect(get(POSTS_HOST, POSTS, query).url).toContain('?pageSize=0&pageToken=1.5');
  });
});

describe('the limits of an address', () => {
  const over = 'the query of a request is over 4000 characters';
  const ask = (length: number) => () =>
    get(POSTS_HOST, POSTS, { pageToken: 'a'.repeat(length - 'pageToken='.length) });

  it('the longest query passes, one character more does not', () => {
    const url = ask(4000)().url;
    expect(url.slice(url.indexOf('?') + 1)).toHaveLength(4000);
    expect(refusal(ask(4001))).toBe(over);
  });

  it('counts the query as it is written, all members and their signs', () => {
    const query = { pageSize: 1, pageToken: '='.repeat(1323) };
    expect(get(POSTS_HOST, POSTS, query).url.split('?')[1]).toHaveLength(11 + 10 + 3969);
    expect(refusal(() => get(POSTS_HOST, POSTS, { ...query, pageToken: '='.repeat(1327) }))).toBe(
      over,
    );
  });

  it('the longest address of a post stays under 8,000', () => {
    const path = `/v4/accounts/${ID128}/locations/${ID128}/localPosts/${ID128}`;
    const url = get(POSTS_HOST, path, { pageToken: 'a'.repeat(3990) }).url;
    expect(url.length).toBeLessThanOrEqual(8000);
  });
});

describe('a body that is refused', () => {
  const sends = (body: object) => [
    () => post(POSTS_HOST, POSTS, body),
    () => patch(POSTS_HOST, `${POSTS}/3001`, {}, body),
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

describe('a body that is no plain JSON', () => {
  const sentence = 'a body must be plain JSON of finite numbers, at most 20 deep';
  const word = 'PLANTED customer words at https://example.test/PLANTED';
  const nested = (levels: number, inner: unknown = 'x') => {
    let body = inner;
    for (let n = 0; n < levels; n += 1) body = { PLANTEDname: body };
    return body as object;
  };
  const loop: Record<string, unknown> = { summary: word };
  loop.self = loop;
  const lists = (levels: number) => {
    let inner: unknown = 'x';
    for (let n = 1; n < levels; n += 1) inner = [inner];
    return { a: inner };
  };

  it.each([
    ['a loop', loop],
    [
      'a toJSON that throws',
      {
        summary: {
          toJSON: () => {
            throw new Error(word);
          },
        },
      },
    ],
    [
      'a getter that throws',
      {
        get summary(): string {
          throw new Error(word);
        },
      },
    ],
    ['a bigint', { summary: word, n: 1n }],
    ['NaN', { summary: word, n: Number.NaN }],
    ['infinity', { n: [Number.POSITIVE_INFINITY] }],
    ['minus infinity', { n: { m: Number.NEGATIVE_INFINITY } }],
    ['a boxed NaN', { n: new Number(Number.NaN) }],
    ['21 objects in one another', nested(21)],
    ['21 lists and objects', lists(21)],
    ['50,000 levels', nested(50_000)],
  ])('%s', (_name, body) => {
    for (const send of [
      () => post(POSTS_HOST, POSTS, body),
      () => patch(POSTS_HOST, `${POSTS}/3001`, {}, body),
    ]) {
      const text = refusal(send);
      expect(text).toBe(sentence);
      expect(text).not.toMatch(/PLANTED|example|https/);
    }
  });

  it('20 levels pass, also as lists', () => {
    expect(JSON.parse(post(POSTS_HOST, POSTS, nested(20)).body as string)).toEqual(nested(20));
    expect(post(POSTS_HOST, POSTS, lists(20)).body).toContain('[[[');
  });
});

describe('a placeholder in a body', () => {
  const words = '{{secret:oauthAccessToken}}';

  it('stays in a text and in a name', () => {
    const body = { summary: words, [words]: 'x' };
    const { headers, ...sent } = post(POSTS_HOST, POSTS, body);
    expect(sent.body).toBe(JSON.stringify(body));
    expect(headers).toEqual(JSON_HEADERS);
  });
});

const METHOD_REFUSED = 'the method of a request does not belong to its path';
const ASKED = {
  GET: (host: string, path: string) => get(host, path, {}),
  POST: (host: string, path: string) => post(host, path, {}),
  PATCH: (host: string, path: string) => patch(host, path, {}, {}),
  DELETE: del,
};
const MAP = [
  [ACCOUNTS_HOST, '/v1/accounts', ['GET']],
  [PLACES_HOST, '/v1/accounts/1001/locations', ['GET']],
  [PLACES_HOST, '/v1/locations/2002', ['GET']],
  [POSTS_HOST, POSTS, ['GET', 'POST']],
  [POSTS_HOST, `${POSTS}/3001`, ['GET', 'PATCH', 'DELETE']],
] as const;

describe('the method belongs to the path', () => {
  const pairs = MAP.flatMap(([host, path, methods]) =>
    (['GET', 'POST', 'PATCH', 'DELETE'] as const).map(
      (method) => [method, path, host, (methods as readonly string[]).includes(method)] as const,
    ),
  );

  it.each(pairs.filter((pair) => pair[3]))('%s of %s is written', (method, path, host) => {
    expect(ASKED[method](host, path)).toMatchObject({ method, url: `https://${host}${path}` });
  });

  it.each(pairs.filter((pair) => !pair[3]))('%s of %s is refused', (method, path, host) => {
    expect(refusal(() => ASKED[method](host, path))).toBe(METHOD_REFUSED);
  });

  it('the profile of a place is never deleted', () => {
    expect(refusal(() => del(PLACES_HOST, '/v1/locations/2002'))).toBe(METHOD_REFUSED);
  });
});

const PLANTED = 'PLANTED customer words';
const boom = (): never => {
  throw new Error(PLANTED);
};
const ONE = `${POSTS}/3001`;
/** The refusal holds nothing of the input. */
function fixed(run: () => unknown, words: string): void {
  const text = refusal(run);
  expect(text).toBe(words);
  expect(text).not.toContain('PLANTED');
}

describe('callers past the types', () => {
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a number', 1],
    ['a text', PLANTED],
    ['true', true],
  ])('post and patch refuse a body that is %s', (_name, body) => {
    const past = body as unknown as object;
    for (const run of [
      () => post(POSTS_HOST, POSTS, past),
      () => patch(POSTS_HOST, ONE, { updateMask: 'summary' }, past),
    ]) {
      fixed(run, 'a body must be an object');
    }
  });

  it.each([
    ['a Map', new Map([['pageToken', PLANTED]])],
    ['URLSearchParams', new URLSearchParams({ pageToken: PLANTED })],
    ['a list', [PLANTED]],
    ['an empty text', ''],
    ['a text', PLANTED],
    ['a number', 7],
    ['null', null],
    ['undefined', undefined],
    [
      'an object of a class',
      new (class Words {
        pageToken = PLANTED;
      })(),
    ],
  ])('refuses a query that is %s', (_name, query) => {
    const past = query as unknown as Parameters<typeof get>[2];
    for (const run of [
      () => get(POSTS_HOST, POSTS, past),
      () => patch(POSTS_HOST, ONE, past, {}),
    ]) {
      fixed(run, 'the query of a request must be a plain object');
    }
  });

  it('takes a query without a prototype', () => {
    const query = Object.assign(Object.create(null), { pageSize: 2 });
    expect(get(POSTS_HOST, POSTS, query).url).toContain('?pageSize=2');
  });

  it.each([
    [
      'a getter',
      {
        get pageToken(): string {
          return boom();
        },
      },
    ],
    ['a Proxy that throws at a member', new Proxy({ pageToken: 'a' }, { get: boom })],
    ['a Proxy that throws at its members', new Proxy({}, { ownKeys: boom })],
    ['a Proxy that throws at its prototype', new Proxy({}, { getPrototypeOf: boom })],
  ])('refuses a query with %s in one fixed sentence', (_name, query) => {
    fixed(() => get(POSTS_HOST, POSTS, query), 'the query of a request cannot be read');
    fixed(() => patch(POSTS_HOST, ONE, query, {}), 'the query of a request cannot be read');
  });

  const notPlain = 'a body must be plain JSON of finite numbers, at most 20 deep';
  const noDate = new Date(Number.NaN);

  it.each([
    ['undefined in a list', { list: [PLANTED, undefined] }],
    ['a function in a list', { list: [() => PLANTED] }],
    ['a symbol in a list', { list: [Symbol(PLANTED)] }],
    ['a hole in a list', { list: new Array(1) }],
    ['a list in a list with undefined', { list: [[undefined]] }],
    ['a date that is none', { from: noDate, words: PLANTED }],
    ['a date that is none in a list', { days: [noDate] }],
  ])('refuses %s, which would be written as null', (_name, body) => {
    fixed(() => post(POSTS_HOST, POSTS, body), notPlain);
    fixed(() => patch(POSTS_HOST, ONE, {}, body), notPlain);
  });

  it('leaves out a member of an object that is undefined, and writes null and a real date', () => {
    const body = { a: undefined, b: null, c: [null], d: new Date(0), e: () => 1 };
    expect(post(POSTS_HOST, POSTS, body).body).toBe(
      '{"b":null,"c":[null],"d":"1970-01-01T00:00:00.000Z"}',
    );
  });
});
