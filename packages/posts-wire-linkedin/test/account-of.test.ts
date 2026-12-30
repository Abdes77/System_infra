// @vitest-environment node
// Whose account a request acts on: `src/account-of.ts`. The requests of the other files of `src` are written
// here with the builders they use.
import { NO_ACCOUNT_FACTS, type WireRequest } from '@erp/posts';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { accounts, facts } from '../src/accounts.ts';
import { wellFormed } from '../src/json.ts';
import { batchGet, del, finder, get, list, patch, post, record, value } from '../src/request.ts';

const OWN = '7';
const urn = (id: string) => `urn:li:organization:${id}`;
const SHARE = 'urn:li:share:71';
const UGC = 'urn:li:ugcPost:72';
const ACTIVITY = 'urn:li:activity:73';
const VIDEO = 'urn:li:video:C5-x_1';
const commentIn = (thread: string) => `urn:li:comment:(${thread},74)`;
const COMMENT = commentIn(ACTIVITY);
const below = (urnOf: string) => ['rest', 'socialActions', value(urnOf), 'comments'];
const START = { action: value('initializeUpload') };
const FINISH = { action: value('finalizeUpload') };

/** Address or body names the organisation. */
const NAMED: Record<string, WireRequest> = {
  'a new post': post(['rest', 'posts'], { author: urn(OWN), commentary: urn('8') }),
  'a new picture': post(
    ['rest', 'images'],
    { initializeUploadRequest: { owner: urn(OWN) } },
    { query: START },
  ),
  'a new video': post(
    ['rest', 'videos'],
    { initializeUploadRequest: { owner: urn(OWN), fileSizeBytes: 5_000_000_000 } },
    { query: START },
  ),
  'the list of posts': finder(['rest', 'posts'], {
    q: value('author'),
    author: value(urn(OWN)),
    count: value('50'),
  }),
  notices: get(['rest', 'organizationalEntityNotifications'], {
    q: value('criteria'),
    actions: list([value('COMMENT')]),
    organizationalEntity: value(urn(OWN)),
    timeRange: record([['start', value('1800000000000')]]),
  }),
  figures: get(['rest', 'organizationalEntityShareStatistics'], {
    q: value('organizationalEntity'),
    organizationalEntity: value(urn(OWN)),
    shares: list([value(SHARE)]),
  }),
  'an answer to a comment': post(below(COMMENT), {
    actor: urn(OWN),
    object: SHARE,
    parentComment: COMMENT,
    message: { text: urn('8') },
  }),
};

/** Only `account` names it. */
const CARRIED: Record<string, WireRequest> = {
  'the states of pictures': batchGet(
    ['rest', 'images'],
    { ids: list([value('urn:li:image:1')]) },
    OWN,
  ),
  'the state of a video': get(['rest', 'videos', value(VIDEO)], {}, OWN),
  'the end of an upload': post(
    ['rest', 'videos'],
    { finalizeUploadRequest: { video: VIDEO, uploadToken: '', uploadedPartIds: ['a'] } },
    { account: OWN, query: FINISH },
  ),
  'one post': get(['rest', 'posts', value(SHARE)], { viewContext: value('AUTHOR') }, OWN),
  'one ugcPost': get(['rest', 'posts', value(UGC)], {}, OWN),
  'a removal': del(['rest', 'posts', value(UGC)], OWN),
  'a change': patch(
    ['rest', 'posts', value(SHARE)],
    { patch: { $set: { commentary: `@[Ada](${urn('8')})` } } },
    OWN,
  ),
  'the comments of a share': get(below(SHARE), { count: value('50') }, OWN),
  'the comments of a ugcPost': get(below(UGC), {}, OWN),
  'the answers to a comment': get(below(COMMENT), {}, OWN),
  'one comment under a share': get([...below(SHARE), value('74')], {}, OWN),
  'one comment under a ugcPost': get([...below(UGC), value('74')], {}, OWN),
  'one comment under an activity': get([...below(ACTIVITY), value('74')], {}, OWN),
  facts: facts({ externalId: OWN, parentExternalId: null, facts: NO_ACCOUNT_FACTS }),
  'names of organisations': get(
    ['rest', 'organizationsLookup'],
    { ids: list([value('8'), value('9')]) },
    OWN,
  ),
  'names of persons': get(['v2', 'people'], { ids: list([record([['id', value('zZ')]])]) }, OWN),
};

const rows = (table: Record<string, WireRequest>) => Object.entries(table);

describe('a request that names the organisation', () => {
  it.each(rows(NAMED))('%s', (_name, r) => {
    expect(r).not.toHaveProperty('account');
    expect(accountOf(r)).toBe(OWN);
    expect(accountOf({ ...r, account: OWN })).toBe(OWN);
    expect(() => accountOf({ ...r, account: '8' })).toThrow(TypeError);
  });

  it.each(rows(NAMED))('%s for something that is no organisation is null', (_name, r) => {
    for (const other of [
      'urn:li:person:7',
      'urn:li:organizationBrand:7',
      'urn:li:organization:x',
      '7',
    ]) {
      const changed = {
        ...r,
        url: r.url.replace(encodeURIComponent(urn(OWN)), encodeURIComponent(other)),
        ...(typeof r.body === 'string' ? { body: r.body.replace(urn(OWN), other) } : {}),
      };
      expect(accountOf(changed)).toBeNull();
      expect(accountOf({ ...changed, account: OWN })).toBeNull();
    }
  });
});

describe('a request that carries its account', () => {
  it.each(rows(CARRIED))(
    '%s beside another organisation under any name is not ours',
    (_name, r) => {
      if (r.method === 'POST') return expect(r.body).toBeDefined();
      const url = `${r.url}${r.url.includes('?') ? '&' : '?'}onBehalfOf=${encodeURIComponent(urn('8'))}`;
      expect(() => accountOf({ ...r, url })).toThrow(TypeError);
    },
  );

  it.each(['facts', 'names of organisations', 'names of persons', 'the states of pictures'])(
    '%s can only be read',
    (name) => {
      const r = CARRIED[name] as WireRequest;
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
        expect(accountOf({ ...r, method }), method).toBeNull();
      }
    },
  );

  it.each(rows(CARRIED))('%s', (_name, r) => {
    expect(accountOf(r)).toBe(OWN);
    expect(accountOf({ ...r, account: '8' })).toBe('8');
    const { account: _account, ...without } = r;
    expect(accountOf(without)).toBeNull();
  });

  it.each(rows(CARRIED))('%s that names another one in its query is a TypeError', (_name, r) => {
    const url = `${r.url}${r.url.includes('?') ? '&' : '?'}author=${encodeURIComponent(urn('8'))}`;
    if (r.method === 'POST') expect(accountOf({ ...r, url })).toBeNull();
    else expect(() => accountOf({ ...r, url })).toThrow(TypeError);
  });

  it('the end of an upload for another owner is a TypeError', () => {
    const body = JSON.stringify({ finalizeUploadRequest: { video: VIDEO, owner: urn('8') } });
    const r = CARRIED['the end of an upload'] as WireRequest;
    expect(() => accountOf({ ...r, body })).toThrow(TypeError);
  });
});

describe('what a body says of another organisation is never passed over', () => {
  const change = CARRIED['a change'] as WireRequest;
  const end = CARRIED['the end of an upload'] as WireRequest;
  const answer = NAMED['an answer to a comment'] as WireRequest;

  it.each<[string, WireRequest, object]>([
    ['the owner in the end of an upload', end, { finalizeUploadRequest: { owner: urn('8') } }],
    ['the author in a change', change, { patch: { $set: { author: urn('8') } } }],
    [
      'the actor in one of several answers',
      answer,
      { actor: urn(OWN), elements: [{ actor: urn(OWN) }, { actor: urn('8') }] },
    ],
  ])('%s is a TypeError', (_name, r, body) => {
    expect(() => accountOf({ ...r, body: JSON.stringify(body) })).toThrow(TypeError);
    const own = JSON.stringify(body).replace(urn('8'), urn(OWN));
    expect(accountOf({ ...r, body: own })).toBe(OWN);
  });

  it.each<[string, string]>([
    ['with an owner twice', `{"owner":"${urn('8')}","owner":"x"}`],
    ['that is cut', `{"owner":"${urn('8')}"`],
    ['that is empty', ''],
  ])('a body %s makes a request that carries its account null', (_name, body) => {
    for (const r of [change, end]) expect(accountOf({ ...r, body })).toBeNull();
  });

  it('a file in the place of the body makes any request null', () => {
    const bodyOf = { mediaId: 'm1', from: 0, to: 1 };
    for (const r of [...Object.values(NAMED), ...Object.values(CARRIED)]) {
      expect(accountOf({ ...r, bodyOf })).toBeNull();
    }
  });
});

it('the list of accounts and an upload are for no account', () => {
  for (const r of [accounts(null), accounts('names:7=1')]) expect(accountOf(r)).toBeNull();
  expect(accountOf({ ...accounts(null), account: OWN })).toBeNull();
  for (const r of [...Object.values(NAMED), ...Object.values(CARRIED)]) {
    expect(accountOf({ ...r, uploadOf: 'image.m1' })).toBeNull();
  }
  const url = 'https://www.linkedin.com/dms-uploads/x?author=urn%3Ali%3Aorganization%3A7';
  expect(
    accountOf({ method: 'PUT', url, headers: {}, secrets: [], uploadOf: 'part.0' }),
  ).toBeNull();
});

const HOST = 'https://api.linkedin.com';
const LISTED = `${HOST}/rest/posts?q=author&author=urn%3Ali%3Aorganization%3A7`;
const LOOK = `${HOST}/rest/posts/urn%3Ali%3Ashare%3A71`;
const reading = (url: string): WireRequest => ({
  method: 'GET',
  url,
  headers: {},
  secrets: ['oauthAccessToken'],
  account: OWN,
});

describe('a request close to one of ours is null, also with an account', () => {
  it.each([
    ['another host', LISTED.replace('api.', 'www.')],
    ['a longer host', LISTED.replace('.com/', '.com.example.com/')],
    ['user info', LISTED.replace('https://', 'https://api.linkedin.com@')],
    ['a port', LISTED.replace('.com/', '.com:444/')],
    ['no https', LISTED.replace('https', 'http')],
    ['a host in capitals', LISTED.replace('api', 'API')],
    ['a fragment', `${LISTED}#x`],
    ['another version', LISTED.replace('/rest/', '/v2/')],
    ['a blank in front', ` ${LISTED}`],
    ['a backslash', LISTED.replace('/rest/posts', '/rest\\posts')],
    ['a line end in the path', LISTED.replace('/posts', '/po\nsts')],
    ['a trailing slash', LISTED.replace('posts?', 'posts/?')],
    ['two slashes', LISTED.replace('/rest/', '//rest/')],
    ['an encoded name of the path', LISTED.replace('posts', '%70osts')],
    ['a step upwards', LISTED.replace('/posts', '/posts/../posts')],
    ['another search', LISTED.replace('q=author', 'q=owner')],
    ['no search', LISTED.replace('q=author&', '')],
    ['an author in an encoded name', `${LISTED}&%61uthor=urn%3Ali%3Aorganization%3A8`],
    ['an author with a place in a list', `${LISTED}&author[0]=urn%3Ali%3Aorganization%3A8`],
    ['a member without a value', `${LISTED}&x`],
    ['a value that is wrongly encoded', `${LISTED}&x=%zz`],
    ['an author encoded twice', LISTED.replaceAll('%3A', '%253A')],
    [
      'a list of authors',
      LISTED.replace(/author=urn.*$/, 'author=List(urn%3Ali%3Aorganization%3A7)'),
    ],
    ['an activity for a post', LOOK.replace('share', 'activity')],
    ['a slash behind the post', `${LOOK}/`],
    ['an encoded slash in the post', `${LOOK}%2Fx`],
    ['a segment more', `${LOOK}/comments`],
    ['pictures without ids', `${HOST}/rest/images`],
    ['one picture', `${HOST}/rest/images/urn%3Ali%3Aimage%3A1`],
    ['a picture for a video', `${HOST}/rest/videos/urn%3Ali%3Aimage%3A1`],
    ['the comments of an activity', `${HOST}/rest/socialActions/urn%3Ali%3Aactivity%3A73/comments`],
    ['the likes of a post', `${HOST}/rest/socialActions/urn%3Ali%3Ashare%3A71/likes`],
    ['a comment without a number', `${HOST}/rest/socialActions/urn%3Ali%3Ashare%3A71/comments/x`],
    [
      'a segment behind a comment',
      `${HOST}/rest/socialActions/urn%3Ali%3Ashare%3A71/comments/74/x`,
    ],
    [
      'a comment under a comment',
      `${HOST}/rest/socialActions/urn%3Ali%3Acomment%3A(urn%3Ali%3Aactivity%3A73%2C74)/comments/75`,
    ],
    ['a thread in its short form', `${HOST}/rest/socialActions/share%3A71/comments/74`],
    ['a comment with a blank', `${HOST}/rest/socialActions/urn%3Ali%3Ashare%3A71/comments/%2074`],
    [
      'the answers to a comment in its short form',
      `${HOST}/rest/socialActions/urn%3Ali%3Acomment%3A(activity%3A73%2C74)/comments`,
    ],
    ['administered organisations', `${HOST}/rest/organizations?ids=List(7)`],
    ['one person', `${HOST}/v2/people/x`],
    ['the person', `${HOST}/v2/me`],
    ['nothing', `${HOST}/`],
    ['no address', 'posts'],
  ])('%s', (_name, url) => {
    expect(accountOf(reading(url))).toBeNull();
  });

  it('while those they are close to are known', () => {
    expect(accountOf(reading(LISTED))).toBe(OWN);
    expect(accountOf(reading(LOOK))).toBe(OWN);
  });

  const creating = NAMED['a new post'] as WireRequest;
  const text = creating.body as string;
  it.each<[string, Partial<WireRequest>]>([
    ['PUT', { method: 'PUT' }],
    ['DELETE without a post', { method: 'DELETE' }],
    ['with a method of its own', { headers: { 'x-restli-method': 'BATCH_CREATE' } }],
    ['with that header in capitals', { headers: { 'X-RestLi-Method': 'BATCH_CREATE' } }],
    ['with another method behind it', { headers: { 'X-HTTP-Method-Override': 'DELETE' } }],
    ['with a query', { url: `${creating.url}?action=x` }],
    ['without a body', { body: '' }],
    ['with half a body', { body: text.slice(0, -1) }],
    ['with a list for a body', { body: `[${text}]` }],
    ['with a second author', { body: text.replace('{', '{"author":"urn:li:organization:8",') }],
    [
      'nested without end',
      { body: text.replace('{', `{"x":${'['.repeat(1e5)}${']'.repeat(1e5)},`) },
    ],
  ])('a new post %s', (_name, more) => {
    expect(accountOf({ ...creating, ...more })).toBeNull();
    expect(accountOf({ ...creating, ...more, account: OWN })).toBeNull();
  });

  it('a new post as bytes is read the same', () => {
    expect(accountOf({ ...creating, body: new TextEncoder().encode(text) })).toBe(OWN);
  });

  it.each<[string, WireRequest]>([
    ['a change without its header', post(['rest', 'posts', value(SHARE)], {}, { account: OWN })],
    ['an answer to a post', post(below(SHARE), { actor: urn(OWN) })],
    ['an upload with another end', post(['rest', 'images'], {}, { account: OWN, query: FINISH })],
    ['a removal of a comment', del([...below(SHARE), value('74')], OWN)],
    ['a removal of a video', del(['rest', 'videos', value(VIDEO)], OWN)],
  ])('%s', (_name, r) => {
    expect(accountOf(r)).toBeNull();
    expect(accountOf({ ...r, account: OWN })).toBeNull();
  });
});

describe('two names in one request are a TypeError', () => {
  it.each([
    ['the author twice, another one', `${LISTED}&author=urn%3Ali%3Aorganization%3A8`],
    ['the author twice, the same', `${LISTED}&author=urn%3Ali%3Aorganization%3A7`],
    ['another member twice', `${LISTED}&count=10&count=20`],
    [
      'another organisation beside the author',
      `${LISTED}&organizationalEntity=urn%3Ali%3Aorganization%3A8`,
    ],
  ])('%s', (_name, url) => {
    const { account: _account, ...r } = reading(url);
    expect(() => accountOf(r)).toThrow(TypeError);
  });

  it.each([
    ['owner', { owner: urn('8') }],
    ['actor', { actor: urn('8') }],
    ['the owner of an upload', { initializeUploadRequest: { owner: urn('8') } }],
  ])('author and %s', (_name, more) => {
    const both = (author: string) => post(['rest', 'posts'], { author, ...more });
    expect(() => accountOf(both(urn('7')))).toThrow(TypeError);
    expect(accountOf(both(urn('8')))).toBe('8');
  });

  it('the text of the error quotes nothing of the request', () => {
    const url = `${LISTED}&organizationalEntity=urn%3Ali%3Aorganization%3A987654`;
    expect(() => accountOf(reading(url))).toThrow(/^[a-z ]+$/);
  });
});

it('2,000 generated requests never give an id that is not in the request', async () => {
  const id = fc.stringMatching(/^[1-9]\d{0,5}$/);
  const kind = fc.constantFrom(
    'organization',
    'organization',
    'person',
    'share',
    'activity',
    'video',
  );
  const anyUrn = fc.tuple(kind, id).map(([k, n]) => `urn:li:${k}:${n}`);
  const comment = fc.tuple(anyUrn, id).map(([thread, n]) => `urn:li:comment:(${thread},${n})`);
  const word = fc.oneof(anyUrn, comment, id, fc.string());
  const encoded = word.map((text) => encodeURIComponent(wellFormed(text)));
  const name = fc.constantFrom('q', 'author', 'organizationalEntity', 'action', 'ids', 'x');
  const member = fc.oneof(
    fc.constantFrom('q=author', 'action=initializeUpload', 'action=finalizeUpload'),
    fc.tuple(name, encoded).map(([n, v]) => `${n}=${v}`),
  );
  const resource = fc.constantFrom(
    'posts',
    'images',
    'videos',
    'socialActions',
    'organizationsLookup',
    'organizationalEntityNotifications',
  );
  const part = fc.oneof(encoded, fc.constant('comments'));
  const url = fc
    .tuple(
      fc.constantFrom('rest', 'rest', 'rest', 'v2'),
      resource,
      fc.array(part, { maxLength: 3 }),
      fc.array(member, { maxLength: 3 }),
    )
    .map(([version, first, more, query]) => {
      const path = [version, first, ...more].join('/');
      return `https://api.linkedin.com/${path}${query.length > 0 ? `?${query.join('&')}` : ''}`;
    });
  const owners = fc.record(
    { author: word, owner: word, actor: word, commentary: word },
    { requiredKeys: [] },
  );
  const body = fc
    .record({ initializeUploadRequest: owners, message: fc.jsonValue() }, { requiredKeys: [] })
    .chain((more) => owners.map((own) => JSON.stringify({ ...own, ...more })));
  const strange = fc.record(
    {
      method: fc.constantFrom('GET', 'POST', 'DELETE'),
      url,
      headers: fc.constantFrom<Record<string, string>>({}, { 'x-restli-method': 'PARTIAL_UPDATE' }),
      secrets: fc.constant([]),
      body: fc.oneof(body, fc.string()),
      account: id,
    },
    { requiredKeys: ['method', 'url', 'headers', 'secrets'] },
  );
  // Ours, for another organisation, with a member more or another body.
  const ours = fc
    .record(
      {
        r: fc.constantFrom(...Object.values(NAMED), ...Object.values(CARRIED)),
        own: id,
        more: fc.option(member, { freq: 3 }),
        body: fc.option(body, { freq: 3 }),
        account: id,
      },
      { requiredKeys: ['r', 'own', 'more', 'body'] },
    )
    .map(({ r, own, more, body: other, account }) => ({
      ...r,
      url: `${r.url.replace('organization%3A7', `organization%3A${own}`)}${more === null ? '' : `${r.url.includes('?') ? '&' : '?'}${more}`}`,
      ...(typeof r.body === 'string' ? { body: other ?? r.body.replace(urn(OWN), urn(own)) } : {}),
      ...(account === undefined ? {} : { account }),
    }));
  const request = fc.oneof(strange, ours);
  let [given, refused] = [0, 0];
  await fc.assert(
    fc.property(request, (made) => {
      const r = made as WireRequest;
      let said: string | null;
      try {
        said = accountOf(r);
      } catch (error) {
        expect(error).toBeInstanceOf(TypeError);
        refused += 1;
        return;
      }
      if (said === null) return;
      given += 1;
      // Whole, not as the beginning of a longer number.
      const isNamed =
        new RegExp(`${encodeURIComponent(urn(said))}(?!\\d)`).test(r.url) ||
        (typeof r.body === 'string' && r.body.includes(`"${urn(said)}"`));
      expect(isNamed || r.account === said).toBe(true);
      if (r.account !== undefined) expect(said).toBe(r.account);
    }),
    { numRuns: 2_000, seed: 20261225 },
  );
  // Else the run would prove nothing.
  expect(given).toBeGreaterThan(200);
  expect(refused).toBeGreaterThan(100);
});
