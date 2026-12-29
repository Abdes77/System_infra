// @vitest-environment node
// Whether a post stands there, by its id and in the list of its place. The ids here are not those of the
// recorded answers.
import {
  type LookAnswer,
  type LookPost,
  NO_ACCOUNT_FACTS,
  NOTHING_PREPARED,
  type SendPlan,
  type WireAccount,
  type WireAnswer,
} from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { bare, json, planOf } from '../../posts/test/walk/run.ts';
import { look, postPath, readLook } from '../src/look.ts';

const PLACE: WireAccount = {
  externalId: 'locations/71',
  parentExternalId: 'accounts/72',
  facts: NO_ACCOUNT_FACTS,
};
const HOST = 'https://mybusiness.googleapis.com';
const NAME = 'accounts/72/locations/71/localPosts/73';
const CODE = 'c0de77';
const LINK = `https://shop.example.com/a?utm_campaign=${CODE}`;
const OTHER_LINK = 'https://shop.example.com/b?utm_campaign=other1';
const SEARCH = 'https://local.google.com/place?id=9';
const HTML = '<!DOCTYPE html><html><body>Sorry</body></html>';
const UNCLEAR = { ok: false, error: { class: 'unclear', code: 'unreadable', retryAfterMs: null } };

const plan = (more: Partial<SendPlan> = {}): SendPlan =>
  planOf(PLACE.externalId, { account: PLACE, linkCode: CODE, ...more });
const known = (more: Partial<SendPlan> = {}) => plan({ externalId: NAME, ...more });
const ask = (t: SendPlan, step: string | null = null) => look(t, NOTHING_PREPARED, step);
const read = (body: unknown, t = plan(), step: string | null = null, status = 200) =>
  readLook(json(status, body), t, NOTHING_PREPARED, step);

const entry = (more: object = {}, id: string | number = 73) => ({
  name: `accounts/72/locations/71/localPosts/${id}`,
  state: 'LIVE',
  summary: 'Hello',
  createTime: '2027-01-04T08:00:00Z',
  ...more,
});
/** The candidates of an answer; fails when it is none. */
function found(said: WireAnswer<LookAnswer>) {
  if (!said.ok || said.value.state !== 'candidates') throw new Error(JSON.stringify(said));
  return said.value;
}
/** The one candidate made of an entry. */
function one(more: object = {}, t = plan()): LookPost {
  const { posts } = found(read({ localPosts: [entry(more)] }, t));
  expect(posts).toHaveLength(1);
  return posts[0] as LookPost;
}
function thrown(run: () => unknown): Error {
  try {
    run();
  } catch (error) {
    return error as Error;
  }
  throw new Error('nothing was thrown');
}
const google = (code: number, status: string) => ({ error: { code, status, message: 'Words' } });

describe('the request', () => {
  it('asks for the post itself once its id is known, and ignores the step', () => {
    for (const step of [null, 'n2', '{{x']) {
      const request = ask(known(), step);
      expect(request.method).toBe('GET');
      expect(request.url).toBe(`${HOST}/v4/accounts/72/locations/71/localPosts/73`);
      expect(request).not.toHaveProperty('body');
    }
  });

  it('asks for 100 posts of the place, and for the next page with its token', () => {
    const url = `${HOST}/v4/accounts/72/locations/71/localPosts?pageSize=100`;
    expect(ask(plan())).toMatchObject({ method: 'GET', url });
    expect(ask(plan(), 'a/b+c=').url).toBe(`${url}&pageToken=a%2Fb%2Bc%3D`);
  });

  it('is built with the account of now when the place has moved', () => {
    const moved = { ...PLACE, parentExternalId: 'accounts/88' };
    expect(ask(known({ account: moved })).url).toBe(
      `${HOST}/v4/accounts/88/locations/71/localPosts/73`,
    );
    expect(ask(plan({ account: moved })).url).toContain('/v4/accounts/88/locations/71/');
    expect(postPath(moved, NAME)).toBe('/v4/accounts/88/locations/71/localPosts/73');
  });

  const secret = 'Zq9Planted';
  it.each<[string, Partial<SendPlan>, unknown]>([
    [
      'a post of another place',
      { externalId: `accounts/72/locations/${secret}/localPosts/1` },
      null,
    ],
    ['an id that is no name', { externalId: secret }, null],
    ['an empty id', { externalId: '' }, null],
    ['an id with ..', { externalId: `accounts/72/locations/71/localPosts/..${secret}` }, null],
    ['an id with %2F', { externalId: `${NAME}%2F${secret}` }, null],
    ['an id with a verb', { externalId: `${NAME}:${secret}` }, null],
    ['an id with a query', { externalId: `${NAME}?${secret}` }, null],
    ['no account', { account: { ...PLACE, parentExternalId: null } }, null],
    [
      'no account, by id',
      { externalId: NAME, account: { ...PLACE, parentExternalId: null } },
      null,
    ],
    ['a bad place', { account: { ...PLACE, externalId: secret } }, null],
    ['a step with a placeholder', {}, `{{${secret}`],
    ['a step with half a character', {}, `${secret}\ud800`],
    ['a step that is too long', {}, secret.repeat(300)],
    ['an empty step', {}, ''],
    ['a step that is missing', {}, undefined],
    ['a step that is no text', {}, 5],
  ])('is refused with fixed words: %s', (_name, more, step) => {
    const error = thrown(() => look(plan(more), NOTHING_PREPARED, step as string));
    expect(error).toBeInstanceOf(TypeError);
    for (const not of [secret, '72', '71', '73']) expect(error.message).not.toContain(not);
    expect(error.cause).toBeUndefined();
  });
});

describe('by the id', () => {
  const published = (url: string | null = null, externalId = NAME) => ({
    ok: true,
    value: { state: 'published', externalId, url },
  });

  it.each([
    ['LIVE', { state: 'published', externalId: NAME, url: SEARCH }],
    ['RECURRING', { state: 'published', externalId: NAME, url: SEARCH }],
    ['PROCESSING', { state: 'not_yet' }],
    ['SCHEDULED', { state: 'not_yet' }],
    ['REJECTED', { state: 'refused', code: 'rejected' }],
  ])('reads %s', (state, value) => {
    expect(read(entry({ state, searchUrl: SEARCH }), known())).toStrictEqual({ ok: true, value });
  });

  it.each([
    'LOCAL_POST_STATE_UNSPECIFIED',
    'live',
    'constructor',
    '',
    null,
    undefined,
    1,
    ['LIVE'],
  ])('is unclear with the state %j', (state) => {
    expect(read(entry({ state }), known())).toStrictEqual(UNCLEAR);
  });

  it.each([
    ['another post', 'accounts/72/locations/71/localPosts/74'],
    ['a longer id', `${NAME}4`],
    ['another place', 'accounts/72/locations/70/localPosts/73'],
    ['no name', undefined],
    ['a list', [NAME]],
  ])('is unclear when the answer names %s', (_name, name) => {
    expect(read(entry({ name }), known())).toStrictEqual(UNCLEAR);
  });

  it('takes the post of a place that has moved', () => {
    const name = 'accounts/88/locations/71/localPosts/73';
    expect(read(entry({ name }), known())).toStrictEqual(published(null, name));
  });

  it('is unclear, and never throws, when the plan holds an id that is not ours', () => {
    for (const externalId of ['p', '', 'accounts/72/locations/70/localPosts/73']) {
      expect(read(entry(), plan({ externalId }))).toStrictEqual(UNCLEAR);
    }
  });

  it('is unclear when a list comes back, whatever id the plan holds', () => {
    for (const externalId of [NAME, 'p', '']) {
      const said = read({ localPosts: [entry()] }, plan({ externalId }));
      expect(said).toStrictEqual(UNCLEAR);
    }
  });

  it.each(['searchUrl', 'callToAction', 'offer', 'createTime'])(
    'is published whatever stands in %s',
    (member) => {
      for (const value of [undefined, null, 5, 'x', [], {}, true]) {
        expect(read(entry({ [member]: value }), known())).toStrictEqual(published());
      }
    },
  );

  it.each([401, 404, 429])('%i without a body or with HTML is unclear', (status) => {
    for (const text of ['', HTML]) {
      const said = readLook(bare(status, {}, text), known(), NOTHING_PREPARED, null);
      expect(said).toStrictEqual(UNCLEAR);
    }
  });

  it('hands a 404 on as not_found, never as a state of the post', () => {
    expect(read(google(404, 'NOT_FOUND'), known(), null, 404)).toStrictEqual({
      ok: false,
      error: { class: 'not_found', code: 'gone', retryAfterMs: null },
    });
  });
});

describe('in the list', () => {
  it('reads an entry whole', () => {
    const more = { searchUrl: SEARCH, callToAction: { actionType: 'LEARN_MORE', url: LINK } };
    expect(one(more)).toStrictEqual({
      externalId: NAME,
      state: 'public',
      url: SEARCH,
      text: 'Hello',
      link: LINK,
      at: '2027-01-04T08:00:00.000Z',
      ours: null,
    });
  });

  it.each([
    ['LIVE', 'public'],
    ['RECURRING', 'public'],
    ['REJECTED', 'refused'],
    ['PROCESSING', 'working'],
    ['SCHEDULED', 'working'],
    ['LOCAL_POST_STATE_UNSPECIFIED', 'working'],
    ['A_NEW_STATE', 'working'],
    [undefined, 'working'],
    [null, 'working'],
    [7, 'working'],
  ])('reads the state %j as %s', (state, expected) => {
    expect(one({ state }).state).toBe(expected);
  });

  it('finds ours beside posts that somebody planned by hand', () => {
    const { posts } = found(
      read({
        localPosts: [
          entry({ state: 'SCHEDULED' }, 1),
          entry({ state: undefined }, 2),
          entry({ callToAction: { url: LINK } }),
        ],
      }),
    );
    expect(posts.map(({ state, link }) => [state, link])).toEqual([
      ['working', null],
      ['working', null],
      ['public', LINK],
    ]);
  });

  it('is known by the code in the button', () => {
    expect(one({ callToAction: { url: LINK } }).link).toBe(LINK);
  });

  it('is known by the code in the address of an offer, sign for sign', () => {
    const redeemOnlineUrl = `https://Shop.example.com/r?x=%20&utm_campaign=${CODE}`;
    expect(one({ offer: { redeemOnlineUrl } }).link).toBe(redeemOnlineUrl);
  });

  it('takes of two addresses the one with the code, else the first', () => {
    const both = (button: string, redeem: string) => ({
      callToAction: { url: button },
      offer: { redeemOnlineUrl: redeem },
    });
    expect(one(both(OTHER_LINK, LINK)).link).toBe(LINK);
    expect(one(both(LINK, OTHER_LINK)).link).toBe(LINK);
    expect(one(both(OTHER_LINK, SEARCH)).link).toBe(OTHER_LINK);
    expect(one(both(OTHER_LINK, LINK), plan({ linkCode: null })).link).toBe(OTHER_LINK);
  });

  it.each([
    ['without an address', { offer: { couponCode: 'C1' } }, null],
    ['without the code in it', { offer: { redeemOnlineUrl: OTHER_LINK } }, OTHER_LINK],
  ])('leaves an offer %s to be known by its text', (_name, more, link) => {
    expect(one(more)).toMatchObject({ link, text: 'Hello', state: 'public' });
  });

  it('gives a lost picture without words the empty text', () => {
    expect(one({ summary: undefined, media: [{ mediaFormat: 'PHOTO' }] }).text).toBe('');
    expect(one({ summary: '' }).text).toBe('');
  });

  it.each([null, 5, ['Hello'], { text: 'Hello' }, true])(
    'is unclear as a page with the summary %j',
    (summary) => {
      expect(read({ localPosts: [entry({}, 1), entry({ summary })] })).toStrictEqual(UNCLEAR);
    },
  );

  it.each(['searchUrl', 'callToAction', 'offer', 'createTime'])(
    'reads an entry whatever stands in %s',
    (member) => {
      for (const value of [undefined, null, 5, 'x', [], {}, true]) {
        expect(one({ [member]: value })).toStrictEqual({
          externalId: NAME,
          state: 'public',
          url: null,
          text: 'Hello',
          link: null,
          at: member === 'createTime' ? null : '2027-01-04T08:00:00.000Z',
          ours: null,
        });
      }
    },
  );

  it.each([
    ['2027-01-04T08:00:00Z', '2027-01-04T08:00:00.000Z'],
    ['2027-01-04T08:00:00.120Z', '2027-01-04T08:00:00.120Z'],
    ['2027-01-04T08:00:00.123456Z', '2027-01-04T08:00:00.123Z'],
    ['2027-01-04T08:00:00.123456789Z', '2027-01-04T08:00:00.123Z'],
    ['2027-01-04T09:00:00+01:00', '2027-01-04T08:00:00.000Z'],
    ['yesterday', null],
  ])('reads the time %s as %s', (createTime, at) => {
    expect(one({ createTime }).at).toBe(at);
  });

  it.each([
    ['of another place', entry({ name: 'accounts/72/locations/70/localPosts/73' })],
    ['without a name', entry({ name: undefined })],
    ['with a name that is no text', entry({ name: 73 })],
    ['with the name of a place', entry({ name: 'accounts/72/locations/71' })],
    ['that is null', null],
    ['that is a text', NAME],
  ])('is unclear as a page with an entry %s', (_name, bad) => {
    expect(read({ localPosts: [entry({}, 1), bad] })).toStrictEqual(UNCLEAR);
    expect(read({ localPosts: [bad], nextPageToken: 'n2' })).toStrictEqual(UNCLEAR);
  });

  it('takes the posts of a place that has moved', () => {
    const name = 'accounts/88/locations/71/localPosts/73';
    expect(one({ name }).externalId).toBe(name);
  });
});

describe('the pages of the list', () => {
  it('goes on after an empty page with a token', () => {
    const body = { localPosts: [], nextPageToken: 'n2' };
    expect(read(body)).toStrictEqual({
      ok: true,
      value: { state: 'candidates', posts: [], next: 'n2' },
    });
  });

  it('has no candidates in a list that is there and empty', () => {
    expect(found(read({ localPosts: [] }))).toStrictEqual({
      state: 'candidates',
      posts: [],
      next: null,
    });
  });

  it.each([[{}], [{ nextPageToken: 'n2' }]])('is unclear without a list: %j', (body) => {
    expect(read(body)).toStrictEqual(UNCLEAR);
  });

  it.each([null, 'x', {}, 0, { 0: entry(), length: 1 }])(
    'is unclear when localPosts is %j, alone or beside a token',
    (localPosts) => {
      expect(read({ localPosts })).toStrictEqual(UNCLEAR);
      expect(read({ localPosts, nextPageToken: 'n2' })).toStrictEqual(UNCLEAR);
    },
  );

  it('is unclear when the token is the one just used, or none that can be used', () => {
    expect(read({ localPosts: [], nextPageToken: 'n2' }, plan(), 'n2')).toStrictEqual(UNCLEAR);
    expect(found(read({ localPosts: [], nextPageToken: 'n3' }, plan(), 'n2')).next).toBe('n3');
    for (const nextPageToken of [5, {}, 'a{{b', '\ud800', 'x'.repeat(2049)]) {
      expect(read({ localPosts: [entry()], nextPageToken })).toStrictEqual(UNCLEAR);
    }
  });

  it('finds ours last on the second page, behind 100 others that are all older', () => {
    const old = { createTime: '2024-01-04T08:00:00Z' };
    const others = Array.from({ length: 100 }, (_, n) => entry(old, 1000 + n));
    const first = found(read({ localPosts: others, nextPageToken: 'n2' }));
    expect(first.posts).toHaveLength(100);
    expect(first.next).toBe('n2');
    expect(ask(plan(), first.next).url).toMatch(/\?pageSize=100&pageToken=n2$/);
    const mine = entry({ callToAction: { url: LINK } });
    const second = found(read({ localPosts: [entry(old, 2000), mine] }, plan(), 'n2'));
    expect(second.next).toBeNull();
    expect(second.posts.at(-1)).toMatchObject({ externalId: NAME, state: 'public', link: LINK });
  });

  it.each([
    [401, 'UNAUTHENTICATED', 'sign_in', 'signed_out'],
    [403, 'PERMISSION_DENIED', 'refused', 'no_right'],
    [404, 'NOT_FOUND', 'not_found', 'gone'],
    [429, 'RESOURCE_EXHAUSTED', 'later', 'rate'],
    [500, 'INTERNAL', 'unclear', 'unknown'],
  ])(
    'hands a %i on as an error, on the first and on the third page',
    (status, word, kind, code) => {
      for (const step of [null, 'n3']) {
        expect(read(google(status, word), plan(), step, status)).toStrictEqual({
          ok: false,
          error: { class: kind, code, retryAfterMs: null },
        });
      }
    },
  );
});

describe('what a second reading found', () => {
  const list = (entries: unknown[], token?: string) => ({
    localPosts: entries,
    ...(token !== undefined && { nextPageToken: token }),
  });

  it('tells a page wholly older than the sending, and still hands on next', () => {
    const t = plan({ sentAt: '2027-01-04T08:00:00.000Z' });
    const old = { createTime: '2020-01-01T00:00:00Z' };
    const said = found(read(list([entry(old, 1), entry(old, 2)], 'n2'), t));
    expect(said.posts.map((post) => post.at)).toEqual([
      '2020-01-01T00:00:00.000Z',
      '2020-01-01T00:00:00.000Z',
    ]);
    expect(said.next).toBe('n2');
  });

  it('goes on after a page of two entries with a token', () => {
    expect(found(read(list([entry({}, 1), entry({}, 2)], 'n2'))).next).toBe('n2');
  });

  it.each([
    ['PROCESSING', 'working'],
    ['REJECTED', 'refused'],
  ])('tells an entry with our link that is %s, with its link', (state, told) => {
    const post = one({ state, callToAction: { url: LINK } });
    expect(post).toMatchObject({ state: told, link: LINK, externalId: NAME });
  });

  it.each([5, 'http://shop.example.com/r', `ftp://shop.example.com/r?${CODE}`])(
    'has no link for an offer whose address is %j',
    (redeemOnlineUrl) => {
      expect(one({ offer: { redeemOnlineUrl } }).link).toBeNull();
    },
  );

  it('takes at from createTime, also beside another updateTime', () => {
    const post = one({ createTime: '2027-01-04T08:00:00Z', updateTime: '2027-01-06T09:00:00Z' });
    expect(post.at).toBe('2027-01-04T08:00:00.000Z');
    expect(one({ createTime: undefined, updateTime: '2027-01-06T09:00:00Z' }).at).toBeNull();
  });

  it('keeps the wait of an error', () => {
    const r = json(429, google(429, 'RESOURCE_EXHAUSTED'), { 'retry-after': '30' });
    expect(readLook(r, plan(), NOTHING_PREPARED, null)).toEqual({
      ok: false,
      error: { class: 'later', code: 'rate', retryAfterMs: 30_000 },
    });
  });

  it('knows the code in the middle of an address', () => {
    const middle = `https://shop.example.com/${CODE}/page?x=1`;
    const more = { callToAction: { url: OTHER_LINK }, offer: { redeemOnlineUrl: middle } };
    expect(one(more).link).toBe(middle);
  });

  it.each([
    ['a digit behind', `${LINK}7`],
    ['a letter behind', `${LINK}x`],
    ['a digit before', `https://shop.example.com/a?u=1${CODE}`],
    ['a letter before', `https://shop.example.com/a?u=x${CODE}`],
    ['a letter of another alphabet behind', `${LINK}\u00e9`],
    ['a letter of another alphabet before', `https://shop.example.com/a?u=\u00e9${CODE}`],
  ])('prefers the address with the code as a whole over one with %s', (_name, longer) => {
    for (const [button, redeem] of [
      [longer, LINK],
      [LINK, longer],
    ]) {
      const more = { callToAction: { url: button }, offer: { redeemOnlineUrl: redeem } };
      expect(one(more).link).toBe(LINK);
    }
  });

  it('takes an address that holds the code inside a word where no other holds it whole', () => {
    const more = {
      callToAction: { url: OTHER_LINK },
      offer: { redeemOnlineUrl: `${LINK}7` },
    };
    expect(one(more).link).toBe(`${LINK}7`);
  });

  it('reads a code with signs of a pattern as text', () => {
    const code = 'a.b(c';
    const link = 'https://shop.example.com/a?u=a.b(c';
    const t = plan({ linkCode: code });
    const more = {
      callToAction: { url: 'https://shop.example.com/a?u=aXb' },
      offer: { redeemOnlineUrl: link },
    };
    expect(one(more, t).link).toBe(link);
  });

  it.each([
    ['missing', undefined],
    ['a number that stands in an address', 77],
    ['an object', {}],
    ['longer than any pattern', CODE.repeat(5_000_000)],
  ])('never throws for a plan whose code is %s', (_name, linkCode) => {
    const more = { callToAction: { url: OTHER_LINK }, offer: { redeemOnlineUrl: LINK } };
    expect(one(more, plan({ linkCode: linkCode as string })).link).toBe(OTHER_LINK);
  });

  it('tells all of 101 entries on a page', () => {
    const entries = Array.from({ length: 101 }, (_, i) => entry({}, i + 1));
    expect(found(read(list(entries))).posts).toHaveLength(101);
  });

  it('is unclear when a list answers a look by id, also one that holds the post', () => {
    expect(read(list([entry()]), known())).toEqual(UNCLEAR);
  });

  it('does not take the title of an event for the text of a post', () => {
    const post = one({ summary: undefined, event: { title: 'Sale' }, topicType: 'EVENT' });
    expect(post.text).toBe('');
  });

  it.each([
    ['null', null],
    ['missing', undefined],
  ])('is unclear for a plan whose account is %s, never "not found"', (_name, account) => {
    const t = plan({ account: account as unknown as WireAccount });
    expect(read(list([]), t)).toEqual(UNCLEAR);
    expect(read(list([entry()]), t)).toEqual(UNCLEAR);
    expect(read(entry(), { ...t, externalId: NAME })).toEqual(UNCLEAR);
  });

  it('is unclear for a plan whose place is none of ours, also beside an empty list', () => {
    const t = plan({ account: { ...PLACE, externalId: 'accounts/1' } });
    expect(read(list([]), t)).toEqual(UNCLEAR);
  });
});
