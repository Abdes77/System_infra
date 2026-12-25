// @vitest-environment node
// `src/account-of.ts`: whose account a request names. Each row of the table with its own account, with
// another one and with none; shapes that are only nearly ours; generated addresses.
import type { WireAccount, WireRequest } from '@erp/posts';
import { NO_ACCOUNT_FACTS } from '@erp/posts';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { accountOfFacebook, accountOfInstagram, objectAccount } from '../src/account-of.ts';
import { accounts, facts, granted } from '../src/accounts.ts';

const PROOF = 'appsecret_proof={{secret:appSecretProof}}';
const G = 'https://graph.facebook.com/v27.0';
const OWN = '3001';
const FOREIGN = '4002';

type Method = 'GET' | 'POST' | 'DELETE';
function req(
  method: Method,
  path: string,
  { body, account, query = '' }: { body?: unknown; account?: string; query?: string } = {},
): WireRequest {
  return {
    method,
    url: `${G}${path}?${query === '' ? '' : `${query}&`}${PROOF}`,
    headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
    secrets: ['oauthAccessToken', 'appSecretProof'],
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    ...(account === undefined ? {} : { account }),
  };
}

type Extra = { body?: unknown; query?: string };
type Row = [Method, string, Extra?];
const WIRES = { facebook: accountOfFacebook, instagram: accountOfInstagram };
const shown = (rows: Row[]) =>
  rows.map(([method, path, extra = {}]) => [method, path, extra] as const);

/** Rows that answer `a` alone: the address names the account. */
const BY_ADDRESS: Record<keyof typeof WIRES, Row[]> = {
  facebook: [
    ['GET', '/3001/feed'],
    ['POST', '/3001/feed', { body: { message: 'x' } }],
    ['GET', '/3001/subscribed_apps'],
    ['POST', '/3001/subscribed_apps', { query: 'subscribed_fields=feed' }],
    ['POST', '/3001/photos', { body: { url: 'https://files.example/a' } }],
    ['POST', '/3001/video_reels', { body: { upload_phase: 'start' } }],
  ],
  instagram: [
    ['POST', '/3001/media', { body: { image_url: 'x' } }],
    ['GET', '/3001/media'],
    ['POST', '/3001/media_publish', { body: { creation_id: '5' } }],
    ['GET', '/3001/content_publishing_limit'],
  ],
};

/** Rows whose address names a post or comment of the account: `account`, else `a`. */
const BY_PAIR: Row[] = [
  ['GET', '/3001_9001'],
  ['DELETE', '/3001_9001'],
  ['POST', '/3001_9001', { body: { message: 'x' } }],
  ['GET', '/3001_9001/insights'],
  ['GET', '/3001_9001/comments'],
  ['POST', '/3001_9001/comments', { body: { message: 'x' } }],
];

/** Rows that answer only what the request carries. */
const BY_ACCOUNT: Record<keyof typeof WIRES, Row[]> = {
  facebook: [
    ['POST', '/3001_9001', { body: { is_hidden: true } }],
    ['GET', '/9101'],
    ['DELETE', '/9101'],
    ['POST', '/9101', { body: { description: 'x' } }],
    ['GET', '/9101/video_insights'],
    ['GET', '/9101/comments'],
    ['POST', '/9101/comments', { body: { message: 'x' } }],
  ],
  instagram: [
    ['GET', '/9101'],
    ['DELETE', '/9101'],
    ['POST', '/9101', { query: 'hide=true' }],
    ['GET', '/9101/insights'],
    ['GET', '/9101/comments'],
    ['GET', '/9101/replies'],
    ['POST', '/9101/replies', { body: { message: 'x' } }],
  ],
};

for (const wire of ['facebook', 'instagram'] as const) {
  const of = WIRES[wire];
  describe(`${wire}: rows that the address answers`, () => {
    it.each(shown(BY_ADDRESS[wire]))('%s %s', (method, path, extra) => {
      expect(of(req(method, path, extra))).toBe(OWN);
      expect(of(req(method, path, { ...extra, account: OWN }))).toBe(OWN);
      expect(() => of(req(method, path, { ...extra, account: FOREIGN }))).toThrow(TypeError);
    });
  });

  describe(`${wire}: rows that account answers`, () => {
    it.each(shown(BY_ACCOUNT[wire]))('%s %s', (method, path, extra) => {
      expect(of(req(method, path, { ...extra, account: OWN }))).toBe(OWN);
      expect(of(req(method, path, { ...extra, account: FOREIGN }))).toBe(FOREIGN);
      expect(of(req(method, path, extra))).toBeNull();
      expect(of(req(method, path, { ...extra, account: 'x' }))).toBeNull();
    });
  });

  describe(`${wire}: what both know`, () => {
    it('the lists of the person and an upload name no account', () => {
      for (const r of [accounts(null), accounts('Qg'), granted()]) {
        expect(of(r)).toBeNull();
        expect(of({ ...r, account: OWN })).toBeNull();
      }
      const upload = req('POST', '/3001/media', { account: OWN });
      expect(of({ ...upload, uploadOf: 'reel' })).toBeNull();
      const part = { mediaId: 'm', from: 0, to: 1 };
      expect(of({ ...upload, bodyOf: part } as WireRequest)).toBeNull();
    });

    it('reads a body of bytes like one of text', () => {
      const [method, path] = wire === 'facebook' ? ['POST', '/3001/feed'] : ['POST', '/3001/media'];
      const r = req(method as Method, path as string);
      expect(of({ ...r, body: new TextEncoder().encode('{"message":"x"}') })).toBe(OWN);
      expect(() => of({ ...r, body: new TextEncoder().encode('{"ids":"1"}') })).toThrow(TypeError);
    });
  });
}

describe('facebook: a post or comment of two numbers', () => {
  it.each(shown(BY_PAIR))('%s %s', (method, path, extra) => {
    expect(accountOfFacebook(req(method, path, extra))).toBe(OWN);
    expect(accountOfFacebook(req(method, path, { ...extra, account: OWN }))).toBe(OWN);
    expect(accountOfFacebook(req(method, path, { ...extra, account: FOREIGN }))).toBe(FOREIGN);
    expect(accountOfFacebook(req(method, path, { ...extra, account: 'x' }))).toBeNull();
    expect(accountOfInstagram(req(method, path, { ...extra, account: OWN }))).toBeNull();
  });
});

it('the day limit of Instagram names its account', () => {
  const account = { externalId: OWN, parentExternalId: null, facts: NO_ACCOUNT_FACTS };
  expect(accountOfInstagram(facts(account))).toBe(OWN);
  expect(accountOfFacebook(facts(account))).toBeNull();
});

/** Requests that no row knows, sent with `account` set so that nothing but the shape speaks. */
const UNKNOWN: [string, Method, string, Extra?][] = [
  ['a third segment', 'GET', '/3001/feed/x'],
  ['a third segment of words', 'GET', '/3001/comments/insights'],
  ['a trailing slash', 'GET', '/3001/feed/'],
  ['a trailing slash after an id', 'GET', '/3001/'],
  ['an encoded slash', 'GET', '/3001%2Ffeed'],
  ['a second slash', 'GET', '//3001/feed'],
  ['a second slash inside', 'GET', '/3001//feed'],
  ['dots', 'GET', '/9101/../3001/feed'],
  ['encoded dots', 'GET', '/%2e%2e/3001/feed'],
  ['three numbers', 'GET', '/3001_9001_5'],
  ['a pair that ends in a word', 'GET', '/3001_me'],
  ['a pair that ends in a zero in front', 'DELETE', '/3001_09001'],
  ['a pair without its end', 'GET', '/3001_/comments'],
  ['a zero in front', 'GET', '/03001/feed'],
  ['21 digits', 'GET', `/${'1'.repeat(21)}/feed`],
  ['a word for the id', 'GET', '/me/feed'],
  ['me alone', 'GET', '/me'],
  ['the own lists written', 'POST', '/me/accounts'],
  ['leaving a subscription', 'DELETE', '/3001/subscribed_apps'],
  ['a removal of the feed', 'DELETE', '/3001/feed'],
  ['a read of photos', 'GET', '/3001/photos'],
  ['a read of reels', 'GET', '/3001/video_reels'],
  ['a read of publishing', 'GET', '/3001/media_publish'],
  ['a written limit', 'POST', '/3001/content_publishing_limit'],
  ['a written insight', 'POST', '/3001_9001/insights'],
  ['a change of another member', 'POST', '/3001_9001', { body: { is_published: true } }],
  ['a text and more', 'POST', '/3001_9001', { body: { message: 'x', is_hidden: true } }],
  [
    'a text with a second change in the query',
    'POST',
    '/3001_9001',
    { body: { message: 'x' }, query: 'is_hidden=true' },
  ],
  ['a change without body', 'POST', '/3001_9001'],
  ['a video change and more', 'POST', '/9101', { body: { description: 'x', published: true } }],
  ['a hiding with a body', 'POST', '/9101', { query: 'hide=true', body: { message: 'x' } }],
  ['a hiding and more', 'POST', '/9101', { query: 'hide=true&comment_enabled=false' }],
  ['a written comment of a media', 'POST', '/9101/replies_x'],
  ['a read with a body', 'GET', '/3001/feed', { body: {} }],
  ['a removal with a body', 'DELETE', '/3001_9001', { body: { message: 'x' } }],
  ['a body that is no JSON', 'POST', '/3001/feed', { body: 'message=x' }],
  ['a body that is a list', 'POST', '/3001/feed', { body: [1] }],
  ['half a body', 'POST', '/3001/media', { body: '{"a":' }],
  ['a name in another form', 'GET', '/3001/feed', { query: 'Limit=1' }],
  ['a name written encoded', 'GET', '/3001/feed', { query: 'li%6Dit=1' }],
];

describe('shapes close to ours', () => {
  it.each(UNKNOWN)('%s is null', (_name, method, path, extra) => {
    for (const of of Object.values(WIRES)) {
      expect(of(req(method, path, { ...extra, account: OWN }))).toBeNull();
    }
  });

  it.each([
    ['another host', 'https://graph.instagram.com/v27.0/3001/feed'],
    ['a host that goes on', 'https://graph.facebook.com.example.test/v27.0/3001/feed'],
    ['another version', 'https://graph.facebook.com/v26.0/3001/feed'],
    ['no version', 'https://graph.facebook.com/3001/feed'],
    ['user info', 'https://x@graph.facebook.com/v27.0/3001/feed'],
    ['a host as user info', 'https://graph.facebook.com@example.test/v27.0/3001/feed'],
    ['no https', 'http://graph.facebook.com/v27.0/3001/feed'],
    ['a port', 'https://graph.facebook.com:8443/v27.0/3001/feed'],
    ['a capital host', 'https://GRAPH.facebook.com/v27.0/3001/feed'],
    ['a backslash', 'https://graph.facebook.com/v27.0/3001\\feed'],
    ['a line break', 'https://graph.facebook.com/v27.0/3001/fe\ned'],
    ['a fragment', 'https://graph.facebook.com/v27.0/3001/feed#x'],
    ['a broken escape in a name', 'https://graph.facebook.com/v27.0/3001/feed?%=1'],
  ])('%s is never the account', (_name, url) => {
    const r = { ...req('GET', '/3001/feed', { account: OWN }), url };
    expect(accountOfFacebook(r)).toBeNull();
    expect(accountOfInstagram({ ...r, url: url.replace('feed', 'media') })).toBeNull();
  });

  it.each(['limit=5#x', 'limit=5\\', 'after=B\nx', 'after=B x'])(
    'a value that a reader of addresses changes (%j) is null',
    (query) => {
      const r = req('GET', '/3001/feed', { query, account: OWN });
      expect(accountOfFacebook(r)).toBeNull();
      expect(accountOfInstagram({ ...r, url: r.url.replace('feed', 'media') })).toBeNull();
    },
  );

  it('another method is null', () => {
    const r = req('GET', '/3001/feed', { account: OWN });
    for (const method of ['PUT', 'PATCH'] as const) {
      expect(accountOfFacebook({ ...r, method })).toBeNull();
    }
  });

  it.each(['ids=4002', 'id=4002', 'method=delete', 'batch=x', 'i%64s=4002', 'ids%5B%5D=4002'])(
    'a query with %s is refused',
    (query) => {
      for (const path of ['/3001/feed', '/me/accounts', '/3001_9001']) {
        for (const of of Object.values(WIRES)) {
          expect(() => of(req('GET', path, { query, account: OWN }))).toThrow(TypeError);
        }
      }
    },
  );

  it.each(['method', 'ids', 'id', 'batch'])('a body with %s is refused', (name) => {
    const body = { message: 'x', [name]: '4002' };
    expect(() => accountOfFacebook(req('POST', '/3001/feed', { body }))).toThrow(TypeError);
    expect(() => accountOfInstagram(req('POST', '/3001/media', { body }))).toThrow(TypeError);
  });

  it('a body with ids[] is refused', () => {
    const body = { message: 'x', 'ids[]': '4002' };
    expect(() => accountOfFacebook(req('POST', '/3001/feed', { body }))).toThrow(TypeError);
    expect(() => accountOfInstagram(req('POST', '/3001/media', { body }))).toThrow(TypeError);
  });

  it.each(['/3001/3001', '/3001_3001', '/3001/comments/3001', '/3001_9001/9001'])(
    'an id twice in %s is refused',
    (path) => {
      for (const of of Object.values(WIRES)) {
        expect(() => of(req('GET', path, { account: OWN }))).toThrow(TypeError);
      }
    },
  );
});

describe('every method on every edge', () => {
  const EDGES = [
    ...['', 'accounts', 'comments', 'content_publishing_limit', 'feed', 'insights', 'media'],
    ...['media_publish', 'permissions', 'photos', 'replies', 'subscribed_apps'],
    ...['video_insights', 'video_reels', 'likes'],
  ];
  /** The table of the brief. A change of an object itself (`POST /<id>`) is known by its body or query. */
  const KNOWN: Record<keyof typeof WIRES, string[]> = {
    facebook: [
      ...['GET /9101', 'DELETE /9101', 'GET /9101/video_insights'],
      ...['GET /9101/feed', 'POST /9101/feed', 'POST /9101/photos', 'POST /9101/video_reels'],
      ...['GET /9101/subscribed_apps', 'POST /9101/subscribed_apps'],
      ...['GET /9101/comments', 'POST /9101/comments'],
      ...['GET /9101_5', 'DELETE /9101_5', 'GET /9101_5/insights'],
      ...['GET /9101_5/comments', 'POST /9101_5/comments'],
    ],
    instagram: [
      ...['GET /9101', 'DELETE /9101', 'GET /9101/insights', 'GET /9101/comments'],
      ...['GET /9101/replies', 'POST /9101/replies', 'GET /9101/media', 'POST /9101/media'],
      ...['POST /9101/media_publish', 'GET /9101/content_publishing_limit'],
    ],
  };

  it.each(['facebook', 'instagram'] as const)('%s knows those of its table alone', (wire) => {
    const known: string[] = [];
    for (const method of ['GET', 'POST', 'DELETE'] as const) {
      for (const id of ['9101', '9101_5']) {
        for (const edge of EDGES) {
          const path = `/${id}${edge === '' ? '' : `/${edge}`}`;
          if (WIRES[wire](req(method, path, { account: '9101' })) !== null) {
            known.push(`${method} ${path}`);
          }
        }
      }
    }
    expect(known.sort()).toEqual(KNOWN[wire].sort());
  });
});

describe('objectAccount', () => {
  const account: WireAccount = { externalId: OWN, parentExternalId: null, facts: NO_ACCOUNT_FACTS };

  it('is nothing only for a post of two numbers that begins with the own id', () => {
    expect(objectAccount(account, '3001_9001', true)).toBeUndefined();
    expect(objectAccount(account, '3001_9001', false)).toBe(OWN);
    expect(objectAccount(account, '4002_9001', true)).toBe(OWN);
    expect(objectAccount(account, '9001_3001', true)).toBe(OWN);
    expect(objectAccount(account, '9101', true)).toBe(OWN);
    expect(objectAccount(account, OWN, true)).toBe(OWN);
  });

  it('refuses a malformed id', () => {
    expect(() => objectAccount(account, '3001_9001/x', true)).toThrow(TypeError);
  });
});

describe('generated addresses', () => {
  // Mostly ids, so that many of the addresses are ones a row knows.
  const number = fc.oneof(
    { weight: 6, arbitrary: fc.constantFrom('3001', '4002', '9001', '9101') },
    { weight: 1, arbitrary: fc.constantFrom('0', '01', 'me') },
  );
  const id = fc.oneof(
    number,
    fc.tuple(number, number).map(([a, b]) => `${a}_${b}`),
  );
  const word = fc.constantFrom(
    'feed',
    'photos',
    'video_reels',
    'subscribed_apps',
    'comments',
    'replies',
    'insights',
    'video_insights',
    'media',
    'media_publish',
    'content_publishing_limit',
    'accounts',
    'x',
  );
  const path = fc
    .tuple(
      id,
      fc.oneof(
        { weight: 6, arbitrary: fc.tuple(word) },
        { weight: 2, arbitrary: fc.constant([]) },
        { weight: 2, arbitrary: fc.array(fc.oneof(word, id), { maxLength: 2 }) },
      ),
      fc.oneof(
        { weight: 8, arbitrary: fc.constant('') },
        { weight: 1, arbitrary: fc.constantFrom('/', '%2F') },
      ),
    )
    .map(([first, more, end]) => `/${[first, ...more].join('/')}${end}`);
  const request = fc.record({
    method: fc.constantFrom<Method>('GET', 'POST', 'DELETE'),
    path,
    // Body and query are mostly absent, so that most requests have the shape of a row.
    extra: fc
      .record({
        account: fc.option(number, { nil: undefined, freq: 4 }),
        body: fc.oneof(
          { weight: 6, arbitrary: fc.constant(undefined) },
          {
            weight: 4,
            arbitrary: fc.constantFrom<unknown>(
              { message: 'x' },
              { is_hidden: true },
              { description: 'x' },
              'x',
            ),
          },
        ),
        query: fc.oneof(
          { weight: 7, arbitrary: fc.constant(undefined) },
          {
            weight: 3,
            arbitrary: fc.constantFrom('hide=true', 'limit=5', 'ids=4002', 'after=7007'),
          },
        ),
      })
      .map((x) => JSON.parse(JSON.stringify(x)) as { account?: string } & Extra),
  });

  it('2,000 of them never give an id that is not in the address or in account', async () => {
    let answered = 0;
    await fc.assert(
      fc.property(request, ({ method, path: where, extra }) => {
        const r = req(method, where, extra);
        for (const of of Object.values(WIRES)) {
          let found: string | null;
          try {
            found = of(r);
          } catch (error) {
            expect(error).toBeInstanceOf(TypeError);
            continue;
          }
          if (found === null) continue;
          answered += 1;
          const inPath = where.split(/[/_]/);
          expect(inPath.includes(found) || found === r.account).toBe(true);
          expect(found).toMatch(/^[1-9]\d*$/);
        }
      }),
      { numRuns: 2000, seed: 20261225 },
    );
    expect(answered).toBeGreaterThan(200);
  });
});
