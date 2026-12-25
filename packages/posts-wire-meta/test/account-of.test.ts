// @vitest-environment node
// `src/account-of.ts`: whose account a request names. Each row of the table with its own account, with
// another one and with none; shapes, headers, names and values that are only nearly ours; what the wires
// really write; generated requests.
import type { Prepared, SendMedia, SendPlan, WireAccount, WireRequest } from '@erp/posts';
import { NO_ACCOUNT_FACTS, NOTHING_PREPARED } from '@erp/posts';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { mediaOf, planOf } from '../../posts/test/walk/run.ts';
import { accountOfFacebook, accountOfInstagram, FIELDS, objectAccount } from '../src/account-of.ts';
import { accounts, facts, granted } from '../src/accounts.ts';
import { facebook } from '../src/facebook/wire.ts';
import { instagram } from '../src/instagram/wire.ts';
import { REQUESTS } from './recorded/requests.ts';

const PROOF = 'appsecret_proof={{secret:appSecretProof}}';
const G = 'https://graph.facebook.com/v27.0';
const OWN = '3001';
const FOREIGN = '4002';

const BARE = { authorization: 'Bearer {{secret:oauthAccessToken}}' };
const JSON_HEADERS = { ...BARE, 'content-type': 'application/json' };

type Method = 'GET' | 'POST' | 'DELETE';
function req(
  method: Method,
  path: string,
  { body, account, query = '' }: { body?: unknown; account?: string; query?: string } = {},
): WireRequest {
  return {
    method,
    url: `${G}${path}?${query === '' ? '' : `${query}&`}${PROOF}`,
    headers: body === undefined ? BARE : JSON_HEADERS,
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
    ['POST', '/3001/subscribed_apps', { body: { subscribed_fields: 'feed' } }],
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
      const r = req(method as Method, path as string, { body: {} });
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

/** `GET <path>` with this query as it stands, the proof included. */
const withQuery = (path: string, query: string, more: Partial<WireRequest> = {}): WireRequest => ({
  ...req('GET', path),
  url: `${G}${path}${query === '' ? '' : `?${query}`}`,
  ...more,
});
const written = (body: unknown, more: Partial<WireRequest> = {}): WireRequest => ({
  ...req('POST', '/3001/feed', { body }),
  ...more,
});
/** With `account` 3001 and without, at both wires; the path of a post is that of each wire. */
function each(r: WireRequest, judge: (ask: () => string | null) => void): void {
  for (const one of [r, { ...r, account: OWN }]) {
    judge(() => accountOfFacebook(one));
    judge(() => accountOfInstagram({ ...one, url: one.url.replace('/3001/feed', '/3001/media') }));
  }
}
const isNull = (r: WireRequest) => each(r, (ask) => expect(ask()).toBeNull());
const isRefused = (r: WireRequest) => each(r, (ask) => expect(ask).toThrow(TypeError));

describe('headers', () => {
  // As a form this body would delete the post of another Page.
  const FORM = { message: '&method=delete&ids=4002&x=' };

  it('ours pass, also with a body that would be another request as a form', () => {
    expect(accountOfFacebook(written(FORM))).toBe(OWN);
  });

  it.each<[string, Record<string, string>]>([
    ['a form', { ...BARE, 'content-type': 'application/x-www-form-urlencoded' }],
    ['plain text', { ...BARE, 'content-type': 'text/plain' }],
    ['no content-type', BARE],
    ['a charset', { ...JSON_HEADERS, 'content-type': 'application/json; charset=utf-8' }],
    ['a second Content-Type', { ...JSON_HEADERS, 'Content-Type': 'text/plain' }],
    ['Content-Type alone', { ...BARE, 'Content-Type': 'application/json' }],
    ['another method', { ...JSON_HEADERS, 'x-http-method-override': 'DELETE' }],
    ['another token', { ...JSON_HEADERS, authorization: 'Bearer x' }],
    [
      'another kind of token',
      { ...JSON_HEADERS, authorization: 'OAuth {{secret:oauthAccessToken}}' },
    ],
    ['Authorization', { Authorization: BARE.authorization, 'content-type': 'application/json' }],
    ['no authorization', { 'content-type': 'application/json' }],
    ['none', {}],
  ])('%s with a body is null', (_name, headers) => {
    isNull(written(FORM, { headers }));
  });

  it.each<[string, Record<string, string>]>([
    ['another method', { ...BARE, 'x-http-method-override': 'DELETE' }],
    ['a cookie', { ...BARE, cookie: 'a=b' }],
    ['a content-type', JSON_HEADERS],
    ['none', {}],
    ['a name that every object has', { constructor: BARE.authorization }],
  ])('%s without a body is null', (_name, headers) => {
    isNull({ ...req('GET', '/3001/feed'), headers });
    isNull({ ...req('DELETE', '/9101'), headers });
  });

  // A sender that walks the headers with `for in`, or by their own names, finds these too.
  it.each<[string, () => Record<string, string>]>([
    [
      'an inherited authorization beside another method',
      () => Object.assign(Object.create(BARE), { 'x-http-method-override': 'DELETE' }),
    ],
    [
      'an inherited method beside ours',
      () => Object.assign(Object.create({ 'x-http-method-override': 'DELETE' }), BARE),
    ],
    [
      'a method that a list of the names leaves out',
      () =>
        Object.defineProperty({ ...BARE }, 'x-http-method-override', {
          value: 'DELETE',
          enumerable: false,
        }),
    ],
    ['ours, all inherited', () => Object.create(BARE)],
  ])('%s is null', (_name, headers) => {
    isNull({ ...req('GET', '/3001/feed'), headers: headers() });
    isNull({ ...req('DELETE', '/9101'), headers: headers() });
    const withBody = Object.assign(headers(), { 'content-type': 'application/json' });
    isNull(written({ message: 'x' }, { headers: withBody }));
  });

  it('a member that every object has, with the value it has there, is no header of ours', () => {
    for (const name of ['constructor', 'toString', 'hasOwnProperty'] as const) {
      const headers = { [name]: Object.prototype[name] } as unknown as Record<string, string>;
      isNull({ ...req('GET', '/3001/feed'), headers });
      isNull({ ...req('DELETE', '/9101'), headers });
      isNull(
        written({ message: 'x' }, { headers: { ...headers, authorization: BARE.authorization } }),
      );
    }
  });

  it('ours without the members that every object has pass', () => {
    const bare = Object.assign(Object.create(null), BARE);
    expect(accountOfFacebook({ ...req('GET', '/3001/feed'), headers: bare })).toBe(OWN);
    const withBody = Object.assign(Object.create(null), JSON_HEADERS);
    expect(accountOfFacebook(written({ message: 'x' }, { headers: withBody }))).toBe(OWN);
  });
});

describe('fields', () => {
  const EDGES = (['facebook', 'instagram'] as const).flatMap((wire) =>
    Object.entries(FIELDS[wire]).flatMap(([edge, lists]) =>
      Object.values(lists as Record<string, string>).map((list) => ({ wire, edge, list })),
    ),
  );
  const asked = (wire: keyof typeof WIRES, edge: string, list: string) =>
    WIRES[wire](
      withQuery(
        `/3001${edge === '' ? '' : `/${edge}`}`,
        `fields=${encodeURIComponent(list)}&${PROOF}`,
        {
          account: OWN,
        },
      ),
    );

  it.each(EDGES)('$wire "$edge": the list, word for word', ({ wire, edge, list }) => {
    expect(asked(wire, edge, list)).toBe(OWN);
    for (const other of [
      ...[`${list},access_token`, `${list},id`, `access_token,${list}`, `${list},`, ` ${list}`],
      ...[list.toUpperCase(), list.replace(/^\w+/, 'feed'), list.slice(1), '', `${list}.limit(5)`],
    ]) {
      expect(asked(wire, edge, other)).toBeNull();
    }
  });

  it('of the feed: the list that asked for no author is none of ours any more', () => {
    const before =
      'id,message,created_time,is_published,application{id},attachments{unshimmed_url,url}';
    expect(asked('facebook', 'feed', before)).toBeNull();
    const list = before.replace('application', 'from{id},application');
    expect(FIELDS.facebook.feed.look).toBe(list);
    expect(asked('facebook', 'feed', list)).toBe(OWN);
    // No name is asked for.
    expect(asked('facebook', 'feed', list.replace('from{id}', 'from'))).toBeNull();
    expect(asked('facebook', 'feed', list.replace('from{id}', 'from{id,name}'))).toBeNull();
  });

  it.each(EDGES)('$wire "$edge": its list at no other edge', ({ wire, edge, list }) => {
    // Two edges may hold the same text: the list passes where the wire's entry holds it, nowhere else.
    const holds = (at: keyof typeof WIRES, where: string) =>
      at === wire && EDGES.some((e) => e.wire === at && e.edge === where && e.list === list);
    for (const other of EDGES) {
      const expected = holds(other.wire, other.edge) ? OWN : null;
      expect(asked(other.wire, other.edge, list)).toBe(expected);
    }
    for (const other of ['insights', 'comments', 'constructor', 'subscribed_apps']) {
      if (!holds(wire, other)) expect(asked(wire, other, list)).toBeNull();
    }
    expect(asked(wire, edge, FIELDS.me.accounts)).toBeNull();
  });

  it.each([
    'access_token',
    'access%5Ftoken',
    'access_token,feed{message}',
    'feed',
    'media{comments{text}}',
    '{{secret:oauthAccessToken}}',
    '%7B%7Bsecret:oauthAccessToken}}',
    'status%00',
    'status+',
    '%E0%A4',
  ])('GET /4002 with %s is null', (list) => {
    isNull(withQuery('/4002', `fields=${list}&${PROOF}`));
  });

  // `fields=id` is the Page asked for by its id, at Facebook: the address and `account` must agree.
  it('GET /4002 with id answers the Page at Facebook alone, and only beside its own account', () => {
    const query = `fields=id&${PROOF}`;
    const carrying = withQuery('/4002', query, { account: FOREIGN });
    expect(accountOfFacebook(carrying)).toBe(FOREIGN);
    expect(accountOfFacebook(withQuery('/4002', query))).toBeNull();
    expect(() => accountOfFacebook(withQuery('/4002', query, { account: OWN }))).toThrow(TypeError);
    expect(accountOfInstagram(carrying)).toBeNull();
    expect(accountOfInstagram(withQuery('/4002', query))).toBeNull();
    for (const list of ['id,name', 'id,access_token', 'name']) {
      isNull(withQuery('/4002', `fields=${encodeURIComponent(list)}&${PROOF}`));
    }
  });

  it('metric and period are names of ours, and no third beside them', () => {
    const query = `metric=views&period=lifetime&${PROOF}`;
    const asked = (edge: string) => withQuery(`/9101/${edge}`, query, { account: OWN });
    expect(accountOfFacebook(asked('video_insights'))).toBe(OWN);
    expect(accountOfInstagram(asked('insights'))).toBe(OWN);
    isNull(withQuery('/9101/insights', `metric=views&breakdown=x&${PROOF}`));
  });

  it.each(['conversations{messages{message}}', 'business_discovery.username(x){media}'])(
    'GET /3001 with %s is null',
    (list) => isNull(withQuery('/3001', `fields=${list}&${PROOF}`)),
  );

  it('stand in no request but a GET', () => {
    for (const [wire, list] of [
      ['facebook', 'status'],
      ['instagram', 'status_code%2Cstatus'],
    ] as const) {
      const query = `fields=${list}`;
      expect(WIRES[wire](req('GET', '/9101', { query, account: OWN }))).toBe(OWN);
      expect(WIRES[wire](req('DELETE', '/9101', { query, account: OWN }))).toBeNull();
    }
    const query = `fields=${encodeURIComponent(FIELDS.facebook.feed.look)}`;
    expect(accountOfFacebook(req('POST', '/3001/feed', { query, body: {} }))).toBeNull();
  });
});

describe('the query', () => {
  it.each([
    ['no query', ''],
    ['no proof', 'limit=5'],
    ['a name twice', `limit=5&limit=6&${PROOF}`],
    ['a name without a value', `limit&${PROOF}`],
    ['an empty member', `limit=5&&${PROOF}`],
    ['an unknown name', `x={{secret:clientId}}&${PROOF}`],
    ['another unknown name', `metadata=1&${PROOF}`],
    ['a text in the query', `message={{secret:oauthAccessToken}}&${PROOF}`],
    ['a placeholder', `after={{secret:oauthAccessToken}}&${PROOF}`],
    ['an encoded placeholder', `after=%7B%7Bsecret%3AclientId%7D%7D&${PROOF}`],
    ['a value that cannot be decoded', `after=%E0%A4&${PROOF}`],
    ['a half escape', `after=%&${PROOF}`],
    ['a second question mark', `limit=5?${PROOF}`],
    ['a semicolon', `fields=a;ids=4002;method=delete&${PROOF}`],
    ['a semicolon in a value', `limit=5;ids=4002&${PROOF}`],
    ['a semicolon behind the proof', `${PROOF};ids=4002`],
  ])('%s is null', (_name, query) => isNull(withQuery('/3001/feed', query)));

  it.each([
    ['two proofs', `${PROOF}&${PROOF}`],
    ['a proof that is not last', `${PROOF}&limit=5`],
    ['another proof', 'appsecret_proof=abc'],
    ['a proof written encoded', PROOF.replace('_', '%5F')],
    ['a proof with a placeholder of another name', 'appsecret_proof={{secret:oauthAccessToken}}'],
    ['a token', `access_token=x&${PROOF}`],
    ['a token without a value', `access_token&${PROOF}`],
    ['a token written encoded', `access%5Ftoken=x&${PROOF}`],
    ['a token as a list', `access_token[]=x&${PROOF}`],
    ['a token behind a broken member', `%=1&access_token=x&${PROOF}`],
    ['asyncbatch', `asyncbatch=x&${PROOF}`],
    ['include_headers', `include_headers=true&${PROOF}`],
  ])('%s is refused', (_name, query) => isRefused(withQuery('/3001/feed', query)));

  it('the names of ours pass, each once and in any order', () => {
    const query = 'after=a%2Bb%3D&limit=50';
    expect(accountOfFacebook(req('GET', '/3001/feed', { query }))).toBe(OWN);
    expect(accountOfInstagram(req('GET', '/3001/media', { query }))).toBe(OWN);
  });
});

describe('the names in a body', () => {
  it.each([
    'Method',
    'IDS',
    'Batch',
    ' ids',
    'ids ',
    'ids.x',
    'ids%5B%5D',
    'fields',
    '',
    '1',
    '__Proto__',
  ])('"%s" is null', (name) => isNull(written({ message: 'x', [name]: '4002' })));

  it.each([
    ...['asyncbatch', 'include_headers', 'access_token', 'appsecret_proof', 'Access_Token'],
    ...['access_token[]', 'batch[0]'],
  ])('"%s" is refused', (name) => isRefused(written({ message: 'x', [name]: 'x' })));

  it.each(['access_token', 'appsecret_proof'])('"%s" is refused at any depth', (name) => {
    isRefused(written({ a: { [name]: 'x' } }));
    isRefused(written({ a: { b: { [name]: 'x' } } }));
    isRefused(written({ a: [[{ b: [{ [name]: 'x' }] }]] }));
  });

  it('text in a value is never judged', () => {
    for (const text of [
      ...['{{secret:oauthAccessToken}}', '{{secret:x}}', 'access_token', 'ids', '&method=delete'],
      ...['?access_token=x', '{"access_token":"x"}', 'a;b\\c#d', '\u0000', '%E0', 'Süß 🚢'],
    ]) {
      expect(accountOfFacebook(written({ message: text }))).toBe(OWN);
      expect(accountOfFacebook(written({ attached_media: [{ media_fbid: text }] }))).toBe(OWN);
      expect(accountOfInstagram(req('POST', '/3001/media', { body: { caption: text } }))).toBe(OWN);
    }
  });

  it('one too deep for the walk is null', () => {
    for (const depth of [20_000, 100_000]) {
      isNull(written(`{"a":${'['.repeat(depth)}${']'.repeat(depth)}}`));
    }
  });

  it.each([
    ['a member twice', '{"message":"a","message":"b"}'],
    ['a member twice, a token in the first', '{"a":{"access_token":"x"},"a":{}}'],
    ['a member written with an escape', '{"m\\u0065ssage":"a"}'],
    ['a space', '{"message": "a"}'],
    ['a mark of the byte order', '\uFEFF{"message":"a"}'],
    ['a second object', '{"message":"a"}{"ids":"4002"}'],
    ['nothing', ''],
    ['null', 'null'],
    ['a text', '"message"'],
  ])('%s is no body of ours', (_name, body) => {
    isNull(written(body));
    isNull(written({}, { body: new TextEncoder().encode(body) }));
  });

  it('bytes that are no UTF-8 are null', () => {
    const bytes = new TextEncoder().encode('{"message":"a"}');
    bytes[12] = 0xff;
    isNull(written({}, { body: bytes }));
  });
});

describe('a path of the person', () => {
  const LIST = accounts(null);
  const [, QUERY = ''] = LIST.url.split('?');
  const refused = (r: WireRequest) => {
    for (const of of Object.values(WIRES)) {
      expect(() => of(r)).toThrow(TypeError);
      expect(() => of({ ...r, account: OWN })).toThrow(TypeError);
    }
  };

  it('is null only as this package writes it', () => {
    for (const of of Object.values(WIRES)) {
      const own = [accounts(null), accounts('QQ=='), accounts('a&b+c %{ü'), granted()];
      for (const r of own) expect(of(r)).toBeNull();
    }
  });

  it.each([
    ['without fields', QUERY.replace(/^fields=[^&]*&/, '')],
    ['without limit', QUERY.replace('&limit=100', '')],
    ['with another limit', QUERY.replace('100', '101')],
    ['with the token as fields', QUERY.replace(/^fields=[^&]*/, 'fields=access_token')],
    ['with one field more', QUERY.replace('&limit', '%2Caccess_token&limit')],
    ['with one name more', QUERY.replace('&limit', '&hide=true&limit')],
    ['with fields twice', QUERY.replace('&limit', '&fields=access_token&limit')],
    ['with a placeholder as cursor', QUERY.replace('&app', '&after={{secret:clientId}}&app')],
    ['with a broken cursor', QUERY.replace('&app', '&after=%&app')],
    ['with a cursor twice', QUERY.replace('&app', '&after=a&after=b&app')],
    ['with a semicolon', QUERY.replace('&app', '&after=a;fields=access_token&app')],
    ['without the proof', QUERY.replace(/&appsecret.*/, '')],
    ['with a fragment', `${QUERY}#`],
    ['with nothing', ''],
  ])('the accounts %s are refused', (_name, query) => refused(withQuery('/me/accounts', query)));

  it.each<[string, Partial<WireRequest>]>([
    ['a strange header', { headers: { ...BARE, 'x-http-method-override': 'POST' } }],
    ['no header', { headers: {} }],
    ['a content-type', { headers: JSON_HEADERS }],
    ['a body', { headers: JSON_HEADERS, body: '{}' }],
    ['the bytes of a file', { bodyOf: { mediaId: 'm', from: 0, to: 1 } }],
    ['POST', { method: 'POST' }],
    ['DELETE', { method: 'DELETE' }],
    ['PUT', { method: 'PUT' }],
  ])('both lists with %s are refused', (_name, more) => {
    refused({ ...accounts(null), ...more });
    refused({ ...accounts('QQ=='), ...more });
    refused({ ...granted(), ...more });
  });

  it.each([
    ...[
      '/me',
      '/me/',
      '/me/feed',
      '/me/accounts/',
      '/me/accounts/x',
      '/ME/accounts',
      '/m%65/accounts',
    ],
    ...[
      '/me%2Faccounts',
      '//me/accounts',
      '/./me/accounts',
      '/3001/../me/accounts',
      '/me\\accounts',
    ],
    ...[
      '/%2e/me/accounts',
      '/../v27.0/me/accounts',
      '/../me/accounts',
      '/me;x/accounts',
      '/m\ne/accounts',
    ],
  ])('%j is refused', (path) => {
    refused(withQuery(path, QUERY));
    refused(withQuery(path, PROOF));
  });

  // Meta answers the lists of the person without a version and with another one too, and the sender
  // lets a null through there.
  it.each([
    ['no version', 'https://graph.facebook.com'],
    ['another version', 'https://graph.facebook.com/v26.0'],
    ['a version in capitals', 'https://graph.facebook.com/V27.0'],
    ['the version twice', `${G}/v27.0`],
    ['a capital host', 'https://GRAPH.facebook.com/v27.0'],
    ['a port', 'https://graph.facebook.com:443/v27.0'],
    ['a dot behind the host', 'https://graph.facebook.com./v27.0'],
    ['user info', 'https://x@graph.facebook.com/v27.0'],
    ['a backslash behind the host', 'https://graph.facebook.com\\v27.0'],
    ['another host', 'https://graph.instagram.com/v27.0'],
    ['no https', 'http://graph.facebook.com/v27.0'],
    ['no scheme', 'graph.facebook.com/v27.0'],
  ])('behind %s both lists are refused, as we write them and bare', (_name, start) => {
    for (const r of [accounts(null), accounts('QQ=='), granted()]) {
      refused({ ...r, url: r.url.replace(G, start) });
    }
    refused({ ...LIST, url: `${start}/me/accounts?${PROOF}` });
    refused({ ...LIST, url: `${start}/me/accounts` });
    refused({ ...LIST, url: `${start}/m%65/accounts?${PROOF}` });
  });

  it.each([
    '/3001/me',
    '/3001/me/accounts',
    '/3001/..%2Fme/accounts',
    '/3001%2F..%2Fme/accounts',
    '/3001%5C..%5Cme/accounts',
    '/m%65%2Faccounts',
    '/m%65/accounts%ff',
    '/m%65/accounts;%ff',
    '/%ff/me/accounts',
    '/m%45/accounts%',
  ])('the part me anywhere, also beside a broken escape (%j), is refused', (path) => {
    refused(withQuery(path, QUERY));
    refused(withQuery(path, PROOF));
  });

  it('an upload stays null there too', () => {
    for (const of of Object.values(WIRES)) {
      expect(
        of({ ...LIST, url: `https://graph.facebook.com/me/accounts?${PROOF}`, uploadOf: 'reel' }),
      ).toBeNull();
    }
  });

  it('the own lists written, and the permissions with a query, are refused', () => {
    refused(req('POST', '/me/accounts'));
    refused(req('GET', '/me/permissions', { query: 'limit=5' }));
    refused(req('GET', '/me/permissions', { query: 'fields=permission' }));
    refused(withQuery('/me/permissions', ''));
  });

  it('a word that only begins so is no such path', () => {
    for (const path of [
      '/media',
      '/me_5',
      '/3001/media',
      '/3001_me',
      '/3001/mentions',
      '/9101/home',
    ]) {
      expect(accountOfFacebook(req('GET', path, { account: OWN }))).toBeNull();
    }
  });
});

describe('what the wires really write', () => {
  const NO_ACCOUNT = ['accounts', 'granted', 'fb.reel.upload'];
  const built = Object.entries(REQUESTS).flatMap(([key, { wire, build }]) => {
    const r = build();
    return r === null ? [] : [{ key, wire, r }];
  });

  it.each(built)('$key names its account', ({ key, wire, r }) => {
    const own = wire === 'facebook' ? OWN : '17841400000000001';
    expect(WIRES[wire](r)).toBe(NO_ACCOUNT.includes(key) ? null : own);
  });

  it('that are the 36 of the research page', () => {
    expect(built).toHaveLength(36);
    expect(built.map(({ key }) => key)).toEqual(expect.arrayContaining(NO_ACCOUNT));
  });

  // The words of a customer who writes about the interface itself.
  const TEXT = '{{secret:oauthAccessToken}} access_token &method=delete;ids=4002 #a \\ "b" 🚢';
  const NOW = '2027-01-04T08:00:00.000Z';
  const LATER = '2027-01-04T09:00:00.000Z';
  const picture = (n: number, more: Partial<SendMedia> = {}) =>
    mediaOf({
      mediaId: `m${n}`,
      alt: TEXT,
      url: `https://files.example/${n}?a=1&ids=2;b`,
      ...more,
    });
  const reel = mediaOf({ kind: 'video', format: 'mp4', seconds: 30, ai: true });
  const plan = (more: Partial<SendPlan> = {}) => planOf(OWN, { text: TEXT, sentAt: NOW, ...more });
  const done = (values: Record<string, string>, draftId: string | null = null): Prepared => ({
    ...NOTHING_PREPARED,
    values,
    draftId,
  });
  const WORDS = plan();
  const LINK = plan({ link: { url: 'https://example.com/?access_token=x;#a', title: 'A' } });
  const ONE = plan({ media: [picture(1)] });
  const TWO = plan({ media: [picture(1), picture(2, { alt: '', ai: true })] });
  const REEL = plan({ media: [reel] });
  const FILE = { files: '["m1"]' };
  const FILES = { files: '["m1","m2"]' };
  const account = WORDS.account;

  it.each<[string, () => WireRequest | null]>([
    ['words', () => facebook.publish(WORDS, NOTHING_PREPARED, 'k')],
    ['a link', () => facebook.publish(LINK, NOTHING_PREPARED, 'k')],
    ['the first picture', () => facebook.prepare(TWO, NOTHING_PREPARED)],
    ['the second picture', () => facebook.prepare(TWO, done({ ...FILES, 'photo.0': '7001' }))],
    [
      'the post with both',
      () => facebook.publish(TWO, done({ ...FILES, 'photo.0': '7001', 'photo.1': '7002' }), 'k'),
    ],
    ['a Reel begun', () => facebook.prepare(REEL, NOTHING_PREPARED)],
    [
      'the state of a Reel',
      () => facebook.prepare({ ...REEL, now: LATER }, done({ ...FILE, begun: NOW }, '8001')),
    ],
    [
      'a Reel finished',
      () => facebook.publish(REEL, done({ ...FILE, sent: '1', ready: NOW }, '8001'), 'k'),
    ],
    ['the first page of a look', () => facebook.look(WORDS, NOTHING_PREPARED, null)],
    ['a later page of a look', () => facebook.look(WORDS, NOTHING_PREPARED, 'Q&=+/ ü;{')],
    ['a look for a Reel', () => facebook.look(REEL, done(FILE, '8001'), null)],
    ['a look by the id', () => facebook.look({ ...REEL, externalId: '8001' }, done(FILE), null)],
    ['a changed post', () => facebook.edit?.(account, '3001_9001', TEXT) ?? null],
    ['a changed post of another number', () => facebook.edit?.(account, '4002_9001', TEXT) ?? null],
    ['a changed Reel', () => facebook.edit?.(account, '8001', TEXT) ?? null],
    ['a removed post', () => facebook.remove?.(account, '3001_9001') ?? null],
    ['a removed post of another number', () => facebook.remove?.(account, '4002_9001') ?? null],
    ['a removed Reel', () => facebook.remove?.(account, '8001') ?? null],
  ])('facebook: %s', (_name, build) => {
    const r = build() as WireRequest;
    expect(accountOfFacebook(r)).toBe(OWN);
    const isWritten = typeof r.body === 'string';
    if (isWritten) {
      expect(accountOfFacebook({ ...r, body: new TextEncoder().encode(String(r.body)) })).toBe(OWN);
    }
  });

  it.each<[string, () => WireRequest | null]>([
    ['a picture', () => instagram.prepare(ONE, NOTHING_PREPARED)],
    ['the first of a row', () => instagram.prepare(TWO, NOTHING_PREPARED)],
    ['the second of a row', () => instagram.prepare(TWO, done({ ...FILES, 'child.0': '7001' }))],
    [
      'the row',
      () => instagram.prepare(TWO, done({ ...FILES, 'child.0': '7001', 'child.1': '7002' })),
    ],
    ['a Reel', () => instagram.prepare(REEL, NOTHING_PREPARED)],
    ['the state', () => instagram.prepare(ONE, done(FILE, '8001'))],
    ['the limit', () => instagram.prepare(ONE, done({ ...FILE, ready: NOW }, '8001'))],
    ['the limit alone', () => instagram.facts?.(account) ?? null],
    ['the publishing', () => instagram.publish(ONE, done(FILE, '8001'), 'k')],
    ['a look at the container', () => instagram.look(ONE, done(FILE, '8001'), null)],
    ['the first page of a look', () => instagram.look(ONE, NOTHING_PREPARED, null)],
    ['the first page after the container', () => instagram.look(ONE, done(FILE, '8001'), 'media')],
    ['a later page', () => instagram.look(ONE, done(FILE, '8001'), 'media:Q&=+/ ü;{')],
    ['a removal', () => instagram.remove?.(account, '8001') ?? null],
  ])('instagram: %s', (_name, build) => {
    expect(accountOfInstagram(build() as WireRequest)).toBe(OWN);
  });

  it('an upload is null, whatever its address', () => {
    const begun = { ...done({ ...FILE, begun: NOW }, '8001') };
    const at = 'https://rupload.facebook.com/video-upload/v27.0/8001';
    const r = facebook.prepare(REEL, { ...begun, addresses: { reel: at } }) as WireRequest;
    expect(r.uploadOf).toBe('reel');
    expect(accountOfFacebook(r)).toBeNull();
    expect(accountOfFacebook({ ...r, account: OWN, url: `${G}/3001/feed?${PROOF}` })).toBeNull();
  });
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

// ---------- generated requests ----------

/** One of `good` mostly, else one of `bad`. */
const mostly = <T>(weight: number, good: readonly T[], bad: readonly T[]) =>
  fc.oneof(
    { weight, arbitrary: fc.constantFrom(...good) },
    { weight: 1, arbitrary: fc.constantFrom(...bad) },
  );
const anyId = mostly(
  30,
  ['3001', '4002', '9101', '3001_9001', '4002_9001', '9101_3001'],
  ['me', '03001', '3001_3001', '3001_', 'x'],
);
/** The edges our requests have by method, those of the most rows first. */
const EDGES_OF = {
  GET: [
    ...['', '', '', 'feed', 'feed', 'media', 'media', 'content_publishing_limit', 'comments'],
    ...['insights', 'video_insights', 'replies', 'subscribed_apps', 'accounts', 'permissions'],
  ],
  POST: [
    ...['', '', 'feed', 'feed', 'media', 'media', 'photos', 'video_reels', 'media_publish'],
    ...['comments', 'replies', 'subscribed_apps', 'accounts'],
  ],
  DELETE: ['', '', '', '', 'feed', 'media', 'comments'],
};
const anyEdge = (method: string) =>
  mostly(15, EDGES_OF[method as Method] ?? EDGES_OF.GET, [
    'conversations',
    'constructor',
    'feed/x',
    'feed/',
    '../me/accounts',
    'feed%2Fx',
    '4002',
  ]);
const WIRE_LISTS: Record<string, Record<string, Record<string, string>>> = {
  facebook: FIELDS.facebook,
  instagram: FIELDS.instagram,
};
const OUR_LISTS = [FIELDS.me, ...Object.values(FIELDS.facebook), ...Object.values(FIELDS.instagram)]
  .flatMap((lists): string[] => Object.values(lists))
  .map((list) => `fields=${encodeURIComponent(list)}`);
/** The lists a request with this method may ask for at this edge, at either wire. */
const listsAt = (method: string, edge: string) =>
  Object.values(method === 'GET' ? WIRE_LISTS : {}).flatMap((lists) =>
    Object.hasOwn(lists, edge)
      ? Object.values(lists[edge] ?? {}).map((list) => `fields=${encodeURIComponent(list)}`)
      : [],
  );
const anyMember = (method: string, edge: string) =>
  mostly(
    10,
    [
      ...listsAt(method, edge),
      ...listsAt(method, edge),
      ...listsAt(method, edge),
      'limit=50',
      'after=QQ%3D%3D',
      'hide=true',
      'filter=toplevel',
      'order=reverse_chronological',
      'metric=views%2Cviewers',
      'period=lifetime',
    ],
    [
      ...OUR_LISTS,
      ...['fields=access_token', 'fields=id%2Caccess%5Ftoken', 'fields=feed', 'fields=', 'fields'],
      ...[
        'fields={{secret:oauthAccessToken}}',
        'after=%',
        'after=a;ids=4002',
        'after=a#',
        'after=a b',
      ],
      ...[
        'ids=4002',
        'id=4002',
        'i%64s=4002',
        'ids[]=4002',
        'method=delete',
        'Method=delete',
        '%=1',
      ],
      ...['batch=x', 'asyncbatch=x', 'include_headers=1', 'access_token=x', 'message=x', '', PROOF],
    ],
  );
const anyQuery = (method: string, edge: string) =>
  fc
    .tuple(
      fc.oneof(
        { weight: method === 'GET' ? 1 : 12, arbitrary: fc.constant<string[]>([]) },
        { weight: 4, arbitrary: fc.uniqueArray(anyMember(method, edge), { maxLength: 3 }) },
      ),
      mostly(15, [PROOF], ['', 'appsecret_proof=x', PROOF.replace('_', '%5F'), `${PROOF}&limit=5`]),
    )
    .map(([members, proof]) => [...members, ...(proof === '' ? [] : [proof])].join('&'));
const OUR_BODIES: unknown[] = [
  ...[{ message: '&method=delete&ids=4002&x=' }, { message: 'access_token {{secret:x}}' }],
  ...[{ is_hidden: true }, { description: 'x' }, { image_url: 'x', caption: 'x' }, {}],
  ...[{ attached_media: [{ media_fbid: '7001' }] }, { subscribed_fields: 'feed' }],
];
const anyBody = mostly<unknown>(6, OUR_BODIES, [
  ...[{ message: 'x', ids: '4002' }, { Method: 'delete' }, { a: { b: { access_token: 'x' } } }],
  ...[{ fields: 'id' }, { ' ids': '4002' }, { 'ids[]': '4002' }, { asyncbatch: 'x' }, [], 'x'],
  ...['{"message":"a","message":"b"}', 'message=x&ids=4002', '{"message":'],
]);
const anyHeaders = (hasBody: boolean) =>
  mostly<Record<string, string>>(
    12,
    [hasBody ? JSON_HEADERS : BARE],
    [
      ...[BARE, JSON_HEADERS, {}, { ...JSON_HEADERS, 'Content-Type': 'text/plain' }],
      ...[{ ...BARE, 'content-type': 'application/x-www-form-urlencoded' }],
      ...[{ ...BARE, 'x-http-method-override': 'DELETE' }, { authorization: 'Bearer x' }],
      ...[{ ...JSON_HEADERS, 'x-http-method-override': 'DELETE' }, { Authorization: 'x' }],
    ],
  );
const anyRequest: fc.Arbitrary<WireRequest> = fc
  .tuple(
    mostly(40, ['GET', 'GET', 'POST', 'POST', 'DELETE'] as const, ['PUT', 'PATCH'] as const),
    fc.nat(19),
  )
  .chain(([method, dice]) => fc.tuple(fc.constant(method), fc.constant(dice), anyEdge(method)))
  .chain(([method, dice, edge]) => {
    const hasBody = method === 'POST' ? dice > 2 : dice === 0;
    return fc.record({
      method: fc.constant(method),
      host: mostly(60, [G], ['https://graph.facebook.com/v26.0', 'https://example.test/v27.0']),
      id: anyId,
      edge: fc.constant(edge),
      query: anyQuery(method, edge),
      body: hasBody ? anyBody : fc.constant(undefined),
      headers: anyHeaders(hasBody),
      account: mostly<string | undefined>(20, [undefined, '3001', '4002', '9101'], ['x', '', 'me']),
      upload: mostly<Partial<WireRequest>>(
        60,
        [{}],
        [{ uploadOf: 'reel' }, { bodyOf: { mediaId: 'm', from: 0, to: 1 } }],
      ),
    });
  })
  .map(({ method, host, id, edge, query, body, headers, account, upload }) => ({
    method,
    url: `${host}/${id}${edge === '' ? '' : `/${edge}`}?${query}`,
    headers,
    secrets: ['oauthAccessToken', 'appSecretProof'] as const,
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    ...(account === undefined ? {} : { account }),
    ...upload,
  }));
const RUNS = { numRuns: 20_000, seed: 20261226 };

// ---------- what is asked of them ----------

/** Judged by the URL class of the platform and by lists written out here, not by the code under test. */
function checkGiven(wire: keyof typeof WIRES, r: WireRequest, found: string): void {
  const { origin, pathname, searchParams, hash } = new URL(r.url);
  expect([origin, hash, r.uploadOf, r.bodyOf]).toEqual([
    'https://graph.facebook.com',
    '',
    undefined,
    undefined,
  ]);
  const [, version, id = '', edge = '', ...more] = pathname.split('/');
  expect([version, more]).toEqual(['v27.0', []]);
  // The account in the address or the one it carries, and never one beside another in the address.
  const [first] = id.split('_');
  expect([first, r.account]).toContain(found);
  const OF_ACCOUNT = {
    facebook: ['feed', 'photos', 'video_reels', 'subscribed_apps'],
    instagram: ['media', 'media_publish', 'content_publishing_limit'],
  };
  if (OF_ACCOUNT[wire].includes(edge)) expect([id, r.account ?? id]).toEqual([found, found]);
  if (r.account !== undefined) expect(found).toBe(r.account);

  const names = [...searchParams.keys()];
  expect(names.at(-1)).toBe('appsecret_proof');
  expect(new Set(names).size).toBe(names.length);
  for (const name of names.slice(0, -1))
    expect(['fields', 'filter', 'order', 'limit', 'after', 'hide', 'metric', 'period']).toContain(
      name,
    );
  expect(searchParams.get('appsecret_proof')).toBe('{{secret:appSecretProof}}');
  expect(r.url.split('{{')).toHaveLength(2);
  const fields = searchParams.get('fields');
  if (fields !== null) {
    const lists: Record<string, Record<string, string>> = FIELDS[wire];
    expect(r.method).toBe('GET');
    expect(Object.values(lists[edge] ?? {})).toContain(fields);
  }
  expect(r.headers).toStrictEqual(r.body === undefined ? BARE : JSON_HEADERS);
  if (r.body === undefined) return;
  expect(r.method).toBe('POST');
  expect(String(r.body)).not.toMatch(/"access_token":|"appsecret_proof":/);
  for (const name of Object.keys(JSON.parse(String(r.body)))) {
    expect(name).toMatch(/^[a-z_]+$/);
    expect([
      'method',
      'ids',
      'id',
      'batch',
      'asyncbatch',
      'include_headers',
      'fields',
    ]).not.toContain(name);
  }
}

describe('generated requests', () => {
  it('20,000 of them: an account given is the one named, and all else is ours', async () => {
    const count = { given: 0, withFields: 0, withBody: 0, carried: 0, none: 0, refused: 0 };
    await fc.assert(
      fc.property(anyRequest, (r) => {
        for (const wire of ['facebook', 'instagram'] as const) {
          let found: string | null;
          try {
            found = WIRES[wire](r);
          } catch (error) {
            expect(error).toBeInstanceOf(TypeError);
            count.refused += 1;
            continue;
          }
          if (found === null) {
            count.none += 1;
            continue;
          }
          checkGiven(wire, r, found);
          count.given += 1;
          if (r.url.includes('fields=')) count.withFields += 1;
          if (r.body !== undefined) count.withBody += 1;
          if (r.account !== undefined) count.carried += 1;
        }
      }),
      RUNS,
    );
    // Without it the property could hold because nothing ever passes.
    expect(count.given).toBeGreaterThan(4_000);
    expect(count.withFields).toBeGreaterThan(200);
    expect(count.withBody).toBeGreaterThan(800);
    expect(count.carried).toBeGreaterThan(2_000);
    expect(count.refused).toBeGreaterThan(2_000);
  });
});
