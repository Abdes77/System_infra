// @vitest-environment node
// What a look says of a post, by its id and by the list of the page, and what the caller makes of it after a
// lost sending (`lost.ts`).
import type { LookPost, Prepared, SendPlan, WireRequest, WireResponse } from '@erp/posts';
import { NOTHING_PREPARED } from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { addressesIn } from '../../posts/src/finders.ts';
import { bare, json, mediaOf, planOf, walk } from '../../posts/test/walk/run.ts';
import * as entry from '../src/index.ts';
import { toLittle } from '../src/little.ts';
import { instantOf, msOf } from '../src/time.ts';
import { LOOKS, type Network, settle } from './lost.ts';

const { linkedin } = entry;
const ACCOUNT = '1000001';
const ORG = `urn:li:organization:${ACCOUNT}`;
const SHARE = 'urn:li:share:7000000000000000001';
const UGC = 'urn:li:ugcPost:7000000000000000002';
const SENT_AT = '2027-01-04T08:00:00.000Z';
const SENT = msOf(SENT_AT);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const plan = (more: Partial<SendPlan> = {}) => planOf(ACCOUNT, { sentAt: SENT_AT, ...more });
const byId = (externalId: string) => plan({ externalId });
const readLook = (r: WireResponse, t: SendPlan, step: string | null = null) =>
  linkedin.readLook(r, t, NOTHING_PREPARED, step);
const lookAt = (t: SendPlan, step: string | null = null) =>
  linkedin.look(t, NOTHING_PREPARED, step);
const UNCLEAR = { ok: false, error: { class: 'unclear', code: 'unclear', retryAfterMs: null } };
const STRANGE = { ...UNCLEAR, error: { ...UNCLEAR.error, code: 'strange_answer' } };

type Members = Record<string, unknown>;
/** A post as LinkedIn gives it back; a member that is `undefined` is missing. */
const entryOf = (more: Members = {}): Members => ({
  id: SHARE,
  author: ORG,
  commentary: 'Hello',
  visibility: 'PUBLIC',
  lifecycleState: 'PUBLISHED',
  createdAt: SENT + 1000,
  lastModifiedAt: SENT + 1000,
  publishedAt: SENT + 1000,
  distribution: { feedDistribution: 'MAIN_FEED', thirdPartyDistributionChannels: [] },
  lifecycleStateInfo: { isEditedByAuthor: false },
  isReshareDisabledByAuthor: false,
  ...more,
});
const NOT_PUBLIC = { publishedAt: undefined };
const when = (ms: number): Members => ({ createdAt: ms, lastModifiedAt: ms, publishedAt: ms });
const TIMELESS = { createdAt: undefined, publishedAt: undefined };
const NEXT_LINK = [
  { rel: 'next', type: 'application/json', href: 'https://evil.example/?start=9' },
];
const pageOf = (elements: unknown, count = 50, links: unknown = []) =>
  json(200, { paging: { start: 0, count, links }, elements });
/** What the list says of these entries; null for `unclear`. */
function candidates(elements: unknown, t = plan()): readonly LookPost[] | null {
  const said = readLook(pageOf(elements), t);
  if (!said.ok) {
    expect(said).toStrictEqual(UNCLEAR);
    return null;
  }
  if (said.value.state !== 'candidates') throw new Error(said.value.state);
  return said.value.posts;
}
const linkOf = (more: Members, linkCode: string | null = null) =>
  candidates([entryOf(more)], plan({ linkCode }))?.[0]?.link;

const image = (n: number) => `urn:li:image:L${n}`;
const VIDEO = 'urn:li:video:L1';
const film = mediaOf({ mediaId: 'film', kind: 'video', format: 'mp4', bytes: 1_055_736 });
const pictures = (count: number) =>
  Array.from({ length: count }, (_, i) => mediaOf({ mediaId: `m${i + 1}`, alt: `Picture ${i}` }));

describe('the wire', () => {
  it('is the one export, whole, and a plain object that works through another one', () => {
    expect(Object.keys(entry)).toStrictEqual(['linkedin']);
    expect(Object.keys(linkedin).sort()).toStrictEqual(
      [
        ...['network', 'hosts', 'uploadHosts', 'accounts', 'readAccounts', 'facts', 'readFacts'],
        ...['prepare', 'readPrepare', 'publish', 'readPublish', 'look', 'readLook'],
        ...['edit', 'remove', 'comments', 'figures', 'accountOf', 'errorOf'],
      ].sort(),
    );
    expect(linkedin).toMatchObject({
      network: 'linkedin',
      hosts: ['api.linkedin.com'],
      uploadHosts: ['www.linkedin.com'],
    });
    const other = Object.create(linkedin) as typeof linkedin;
    expect(other.look(byId(SHARE), NOTHING_PREPARED, null)).toStrictEqual(lookAt(byId(SHARE)));
    for (const x of [linkedin, linkedin.figures]) {
      expect(Object.getPrototypeOf(x)).toBe(Object.prototype);
    }
  });
});

const HEADERS = {
  authorization: 'Bearer {{secret:oauthAccessToken}}',
  'linkedin-version': '202611',
  'x-restli-protocol-version': '2.0.0',
};
const LIST = (start: number) =>
  `/rest/posts?q=author&author=${encodeURIComponent(ORG)}&count=50&sortBy=CREATED&start=${start}&viewContext=AUTHOR`;

describe('the question', () => {
  it.each([SHARE, UGC])('by the id asks for %s and names the account', (id) => {
    const r = lookAt(byId(id));
    expect(r).toStrictEqual({
      method: 'GET',
      url: `https://api.linkedin.com/rest/posts/${encodeURIComponent(id)}?viewContext=AUTHOR`,
      headers: HEADERS,
      secrets: ['oauthAccessToken'],
      account: ACCOUNT,
    });
    expect(linkedin.accountOf(r)).toBe(ACCOUNT);
  });

  it('by the list names the organisation, and begins where a step says', () => {
    const r = lookAt(plan());
    expect(r).toStrictEqual({
      method: 'GET',
      url: `https://api.linkedin.com${LIST(0)}`,
      headers: { ...HEADERS, 'x-restli-method': 'FINDER' },
      secrets: ['oauthAccessToken'],
    });
    expect(linkedin.accountOf(r)).toBe(ACCOUNT);
    expect(lookAt(plan(), '50').url).toBe(`https://api.linkedin.com${LIST(50)}`);
  });

  it.each(['', '-1', '01', '1.5', '1e3', ' 1', '1\n', 'next', '50&start=0', '9'.repeat(12)])(
    'refuses the step %j',
    (step) => {
      expect(() => lookAt(plan(), step)).toThrow(TypeError);
      expect(readLook(pageOf([]), plan(), step)).toStrictEqual(UNCLEAR);
    },
  );

  it('refuses a step beside an id, an id that is no post and a time that is none', () => {
    expect(() => lookAt(byId(SHARE), '50')).toThrow(TypeError);
    expect(readLook(json(200, entryOf()), byId(SHARE), '50')).toStrictEqual(UNCLEAR);
    const activity = 'urn:li:activity:7000000000000000001';
    expect(() => lookAt(byId(activity))).toThrow(TypeError);
    expect(readLook(json(200, entryOf({ id: activity })), byId(activity))).toStrictEqual(UNCLEAR);
    expect(() => lookAt(plan({ sentAt: 'yesterday' }))).toThrow(TypeError);
    expect(readLook(pageOf([entryOf()]), plan({ sentAt: 'yesterday' }))).toStrictEqual(UNCLEAR);
  });
});

const PUBLISHED = (id: string) => ({
  ok: true,
  value: {
    state: 'published',
    externalId: id,
    url: `https://www.linkedin.com/feed/update/${id}/`,
  },
});
const FAILED = { ok: true, value: { state: 'refused', code: 'not_published' } };
const NOT_YET = { ok: true, value: { state: 'not_yet' } };

describe('a post by its id', () => {
  it.each([
    ['PUBLISHED', PUBLISHED(SHARE)],
    ['PUBLISHED_EDITED', PUBLISHED(SHARE)],
    ['PUBLISH_REQUESTED', NOT_YET],
    ['PROCESSING', NOT_YET],
    ['PUBLISH_FAILED', FAILED],
    ['PROCESSING_FAILED', FAILED],
    ['DRAFT', UNCLEAR],
    ['ARCHIVED', UNCLEAR],
    ['DELETED', UNCLEAR],
    ['PUBLISHED_FAILED', UNCLEAR],
    ['published', UNCLEAR],
    ['constructor', UNCLEAR],
    [null, UNCLEAR],
    [undefined, UNCLEAR],
    [['PUBLISHED'], UNCLEAR],
  ])('in the state %s', (lifecycleState, expected) => {
    const post = entryOf({ lifecycleState, ...NOT_PUBLIC });
    expect(readLook(json(200, post), byId(SHARE))).toStrictEqual(expected);
  });

  it('of the other kind has its own address', () => {
    expect(readLook(json(200, entryOf({ id: UGC })), byId(UGC))).toStrictEqual(PUBLISHED(UGC));
  });

  it.each(['PUBLISH_FAILED', 'PROCESSING_FAILED'])(
    'in %s is unclear when an earlier version may stand in public',
    (lifecycleState) => {
      const edited = { lifecycleStateInfo: { isEditedByAuthor: true } };
      for (const more of [{}, { publishedAt: 0 }, { ...NOT_PUBLIC, ...edited }, edited]) {
        const post = entryOf({ lifecycleState, ...more });
        expect(readLook(json(200, post), byId(SHARE))).toStrictEqual(UNCLEAR);
      }
      // Without either, or with a time that says none.
      for (const more of [NOT_PUBLIC, { publishedAt: null }]) {
        const post = entryOf({ lifecycleState, ...more });
        expect(readLook(json(200, post), byId(SHARE))).toStrictEqual(FAILED);
      }
    },
  );

  it('is not told by the answer of another post', () => {
    for (const id of [UGC, 'urn:li:share:7000000000000000009', '', null, undefined, [SHARE]]) {
      expect(readLook(json(200, entryOf({ id })), byId(SHARE))).toStrictEqual(UNCLEAR);
    }
  });

  it.each(['PUBLISHED', 'PUBLISH_REQUESTED', 'PUBLISH_FAILED', 'DRAFT'])(
    'in %s is by the account or strange',
    (lifecycleState) => {
      const said = (author: unknown) =>
        readLook(json(200, entryOf({ lifecycleState, author, ...NOT_PUBLIC })), byId(SHARE));
      const own = said(ORG);
      expect(own.ok).toBe(lifecycleState !== 'DRAFT');
      for (const author of [`urn:li:company:${ACCOUNT}`, undefined, null]) {
        expect(said(author)).toStrictEqual(own);
      }
      for (const author of [
        'urn:li:organization:1000002',
        'urn:li:company:1000002',
        `urn:li:organization:${ACCOUNT}0`,
        `urn:li:company:${ACCOUNT}0`,
        `urn:li:company:0${ACCOUNT}`,
        'urn:li:person:aB3dEf',
        `urn:li:person:${ACCOUNT}`,
        `urn:li:member:${ACCOUNT}`,
        `urn:li:user:${ACCOUNT}`,
        `urn:li:organizationBrand:${ACCOUNT}`,
        ACCOUNT,
        '',
        7,
        {},
      ]) {
        expect(said(author), JSON.stringify(author)).toStrictEqual(STRANGE);
      }
    },
  );
});

describe('an error in answer to a look', () => {
  it.each([
    [400, 'refused', 'invalid'],
    [401, 'sign_in', 'signed_out'],
    [403, 'refused', 'no_right'],
    [404, 'not_found', 'gone'],
    [429, 'later', 'rate'],
    [500, 'unclear', 'unclear'],
  ])('%i is an error and never a state of the post', (status, kind, code) => {
    const expected = { ok: false, error: { class: kind, code, retryAfterMs: null } };
    const answer = json(status, { message: 'Something', status });
    expect(readLook(answer, byId(SHARE))).toStrictEqual(expected);
    expect(readLook(answer, plan())).toStrictEqual(expected);
    expect(readLook(answer, plan(), '50')).toStrictEqual(expected);
    // Without a body that can be read it says nothing at all.
    expect(readLook(bare(status), byId(SHARE))).toStrictEqual(UNCLEAR);
    expect(readLook(bare(status), plan())).toStrictEqual(UNCLEAR);
  });

  it('by a 401 that speaks of a missing right leaves the sign-in alive', () => {
    const message = "Member doesn't have author access to view UserGeneratedContent";
    const answer = json(401, { message, status: 401 });
    for (const t of [byId(SHARE), plan()]) {
      expect(readLook(answer, t)).toMatchObject({ error: { class: 'refused', code: 'no_right' } });
    }
  });

  it('is unclear for a list that cannot be read, never an empty one', () => {
    for (const elements of [undefined, null, {}, 'x', 0]) expect(candidates(elements)).toBeNull();
    for (const answer of [json(200, null), json(200, []), bare(200), json(204, { elements: [] })]) {
      expect(readLook(answer, plan())).toStrictEqual(UNCLEAR);
    }
    expect(candidates([])).toStrictEqual([]);
  });
});

describe('an entry of the list', () => {
  it('is told with everything by which it can be known again', () => {
    const post = entryOf({
      commentary: 'Best \\(so far\\) {hashtag|\\#|coding}',
      content: { article: { source: 'https://a.example/x?c=abc', title: 'T' } },
      createdAt: SENT + 500,
    });
    expect(candidates([post])).toStrictEqual([
      {
        externalId: SHARE,
        state: 'public',
        url: `https://www.linkedin.com/feed/update/${SHARE}/`,
        text: 'Best (so far) #coding',
        link: 'https://a.example/x?c=abc',
        at: '2027-01-04T08:00:01.000Z',
        ours: null,
      },
    ]);
  });

  it.each([
    ['PUBLISHED', 'public'],
    ['PUBLISHED_EDITED', 'public'],
    ['PUBLISH_REQUESTED', 'working'],
    ['PROCESSING', 'working'],
    ['PUBLISH_FAILED', 'refused'],
    ['PROCESSING_FAILED', 'refused'],
  ])('in the state %s is %s', (lifecycleState, state) => {
    const post = entryOf({ lifecycleState, ...NOT_PUBLIC });
    expect(candidates([post])).toMatchObject([{ externalId: SHARE, state }]);
  });

  const YOUNG = when(SENT);
  const OLD = when(SENT - 2 * MINUTE - 1);
  const EDITED = { lifecycleStateInfo: { isEditedByAuthor: true } };
  it.each<[string, Members]>([
    ['a state nobody named', { lifecycleState: 'IN_REVIEW' }],
    ['no state', { lifecycleState: undefined }],
    ['the state ARCHIVED', { lifecycleState: 'ARCHIVED' }],
    ['the state DELETED', { lifecycleState: 'DELETED' }],
    ['another kind of id', { id: 'urn:li:groupPost:1-7000000000000000001' }],
    ['the id of an activity', { id: 'urn:li:activity:7000000000000000001' }],
    ['no id', { id: undefined }],
    ['a version that failed after it was edited', { lifecycleState: 'PUBLISH_FAILED', ...EDITED }],
    ['the older failed state, edited', { lifecycleState: 'PROCESSING_FAILED', ...EDITED }],
    ['another organisation as author', { author: 'urn:li:organization:1000002' }],
    ['a person as author', { author: `urn:li:person:${ACCOUNT}` }],
    ['an author that is no text', { author: { id: ORG } }],
    ['words that are no text', { commentary: ['Hello'] }],
    ['an article that is a list', { content: { article: [{ source: 'https://a.example/' }] } }],
    ['a content that is a text', { content: 'https://a.example/' }],
    ['a link that is no text', { content: { article: { source: { url: 'https://a.example/' } } } }],
  ])('with %s spoils the look unless it is older than the sending', (_what, more) => {
    const beside = entryOf({ id: UGC });
    expect(candidates([beside, entryOf({ ...YOUNG, ...more })])).toBeNull();
    expect(candidates([beside, entryOf({ ...TIMELESS, ...more })])).toBeNull();
    // Exactly two minutes before is not older.
    expect(candidates([beside, entryOf({ ...when(SENT - 2 * MINUTE), ...more })])).toBeNull();
    const left = candidates([beside, entryOf({ ...OLD, ...more })]);
    expect(left?.map((post) => post.externalId)).toStrictEqual([UGC]);
  });

  it.each(['PUBLISH_FAILED', 'PROCESSING_FAILED'])(
    'in %s that has a time of publishing counts as one nobody named',
    (lifecycleState) => {
      expect(candidates([entryOf({ lifecycleState })])).toBeNull();
      expect(candidates([entryOf({ lifecycleState, ...OLD })])).toStrictEqual([]);
    },
  );

  it('that is no object at all spoils the look', () => {
    for (const strange of [null, 'x', 7, []]) expect(candidates([strange])).toBeNull();
  });

  it.each<[string, Members]>([
    ['an advertisement that shows nowhere', { distribution: { feedDistribution: 'NONE' } }],
    ['an advertisement by its mark', { adContext: { isDsc: true } }],
    ['a reshare', { reshareContext: { parent: UGC, root: UGC } }],
    ['a reshare that names its parent alone', { reshareContext: { parent: UGC } }],
    ['a reshare that names its root alone', { reshareContext: { root: UGC } }],
    ['a draft', { lifecycleState: 'DRAFT', ...NOT_PUBLIC }],
  ])('is left out when it is %s', (_what, more) => {
    expect(candidates([entryOf(more), entryOf({ id: UGC })])).toMatchObject([{ externalId: UGC }]);
    // Nor does it spoil anything, whatever its id.
    expect(candidates([entryOf({ ...more, id: 'urn:li:sponsored:1' })])).toStrictEqual([]);
  });

  it('is never left out because a member is missing or says nothing', () => {
    for (const more of [
      { distribution: undefined, author: undefined, visibility: undefined },
      { distribution: {}, lifecycleStateInfo: undefined },
      { adContext: null, reshareContext: null },
      { adContext: { isDsc: false }, reshareContext: {} },
      { author: 'urn:li:company:1000001' },
      { ...TIMELESS },
    ]) {
      expect(candidates([entryOf(more)]), JSON.stringify(more)).toHaveLength(1);
    }
  });

  it('has the time of its publishing, else that of its making, else none', () => {
    const atOf = (more: Members) => candidates([entryOf(more)])?.[0]?.at;
    expect(atOf({ publishedAt: SENT + 5, createdAt: SENT })).toBe('2027-01-04T08:00:00.005Z');
    expect(atOf({ publishedAt: undefined, createdAt: SENT })).toBe(SENT_AT);
    expect(atOf({ publishedAt: `${SENT}` })).toBe(SENT_AT);
    expect(atOf({ publishedAt: 0, createdAt: 'soon' })).toBeNull();
  });

  it('without words has an empty text', () => {
    for (const more of [{ commentary: '' }, { commentary: undefined }, { content: {} }]) {
      const [post] = candidates([entryOf({ commentary: '', ...more })]) ?? [];
      expect(post).toMatchObject({ text: '', link: null });
    }
  });

  it('has no half characters or U+0000 in what is read', () => {
    const source = 'https://a.example/\u0000';
    const [post] =
      candidates([entryOf({ commentary: 'a\ud800\u0000', content: { article: { source } } })]) ??
      [];
    expect(post).toMatchObject({ text: 'a\ufffd\ufffd', link: 'https://a.example/\ufffd' });
  });
});

describe('the pages of the list', () => {
  /** What the list says to a page asked from `step` on. */
  const nextOf = (answer: WireResponse, step: string | null = null, t = plan()) => {
    const said = readLook(answer, t, step);
    if (!said.ok || said.value.state !== 'candidates') throw new Error('no candidates');
    return said.value.next;
  };
  const rows = (count: number, ms = SENT + 1000) =>
    Array.from({ length: count }, (_, i) =>
      entryOf({ id: `urn:li:share:80000000000000000${10 + i}`, ...when(ms - i) }),
    );

  it('go on after a full page and end at a short one', () => {
    expect(nextOf(pageOf(rows(50)))).toBe('50');
    expect(nextOf(pageOf(rows(50)), '50')).toBe('100');
    expect(nextOf(pageOf(rows(49)))).toBeNull();
    expect(nextOf(pageOf([]))).toBeNull();
  });

  it('go on after a short page that names a next one, also an empty one', () => {
    expect(nextOf(pageOf(rows(3), 50, NEXT_LINK))).toBe('50');
    expect(nextOf(pageOf([], 50, NEXT_LINK), '50')).toBe('100');
    // A list of links without a next one ends it.
    expect(nextOf(pageOf(rows(50), 50, [{ rel: 'prev' }]))).toBeNull();
  });

  it('end at an entry older than two minutes before the sending', () => {
    const last = (ms: number) => [...rows(2), entryOf(when(ms))];
    const goesOn = pageOf(last(SENT - 2 * MINUTE), 50, NEXT_LINK);
    expect(nextOf(goesOn)).toBe('50');
    expect(nextOf(pageOf(last(SENT - 2 * MINUTE - 1), 50, NEXT_LINK))).toBeNull();
    // Without a time of the sending that of the call counts.
    const t = plan({ sentAt: null, now: instantOf(SENT + HOUR) });
    expect(nextOf(goesOn, null, t)).toBeNull();
  });

  it('go on behind an old entry that is not the last one', () => {
    const old = entryOf({ id: UGC, ...when(SENT - HOUR) });
    expect(nextOf(pageOf([old, ...rows(2)], 50, NEXT_LINK))).toBe('50');
  });

  it('do not end at an entry without a time, and do at one that is left out', () => {
    const with_ = (more: Members) => pageOf([...rows(2), entryOf(more)], 50, NEXT_LINK);
    expect(nextOf(with_(TIMELESS))).toBe('50');
    expect(nextOf(with_({ ...when(SENT - HOUR), lifecycleState: 'ARCHIVED' }))).toBeNull();
    expect(nextOf(with_({ ...when(SENT - HOUR), adContext: { isDsc: true } }))).toBeNull();
  });
});

describe('the link of a post', () => {
  const CODE = 'abc123';
  const LINKS = [
    `https://a.example/x?c=${CODE}`,
    `http://www.a.example/x_y/z?a=1&b_2=3&c=${CODE}`,
    `https://a.example/x?c=${CODE}#part_2`,
    `https://a.example/x?c=${CODE}&d=`,
    `https://a.example/x_(y)?c=${CODE}`,
    `https://a.example/[a]{b}<c>/"d"|e?c=${CODE}`,
    `https://a.example/новости/день?c=${CODE}`,
    `https://a.example/أخبار/يوم_1?c=${CODE}`,
    `https://user:pw@a.example:8080/${CODE}/(1)?c=${CODE}`,
  ];
  const PLACES: [string, (link: string) => string][] = [
    ['at the end', (link) => `Read this: ${link}`],
    ['at the beginning', (link) => `${link} says it`],
    ['in brackets', (link) => `Read (${link}) now`],
    ['before a full stop', (link) => `Read ${link}.`],
    ['in brackets before a full stop', (link) => `Read this (see ${link}).`],
    ['between lines, after another', (link) => `See https://b.example/1\n\n${link}\n\n#news`],
  ];

  /** What the look says of the link of this post, once it stands there. */
  const linkSaid = (more: Partial<SendPlan>) => {
    const t = toSend({ linkCode: CODE, ...more });
    return candidates([standingAs(t)], { ...t, sentAt: SENT_AT })?.[0]?.link;
  };

  describe.each([
    ['words', []],
    ['a picture', pictures(1)],
    ['pictures', pictures(3)],
    ['a video', [film]],
  ])('of %s', (_form, media) => {
    it.each(PLACES)('stands sign for sign when it is in the text %s', (_where, put) => {
      for (const link of LINKS) expect(linkSaid({ text: put(link), media }), link).toBe(link);
    });
  });

  it.each([
    ['without a picture', []],
    ['with one', pictures(1)],
  ])('of an article %s stands sign for sign as it was sent in its field', (_what, media) => {
    for (const url of LINKS) {
      const text = 'See https://b.example/1';
      expect(linkSaid({ text, link: { url, title: 'A title' }, media }), url).toBe(url);
    }
  });

  it.each([
    ['(https://a.example/x?c=abc).', null, 'https://a.example/x?c=abc'],
    ['https://a.example/x_(y)?c=abc).', 'abc', 'https://a.example/x_(y)?c=abc'],
    ['https://a.example/x_(y)?c=abc).', null, 'https://a.example/x_'],
    ['https://a.example/x?c=abc). "Yes"', 'none', 'https://a.example/x?c=abc'],
    ['abc and https://a.example/?c=abc', 'abc', 'https://a.example/?c=abc'],
    ['https://a.example/ abc', 'abc', 'https://a.example/'],
    ['abc/https://a.example/', 'abc', 'https://a.example/'],
    ['https://a.example,https://b.example/?c=abc', 'abc', 'https://b.example/?c=abc'],
    // Nothing tells where the first one ends: `,` and `:` are signs of an address.
    [
      'https://a.example/?c=abc,https://b.example/',
      'abc',
      'https://a.example/?c=abc,https://b.example/',
    ],
    // One address in another, in the clear: the outer one was sent.
    [
      '(https://a.example/x?to=https://b.example/y&c=abc)',
      'abc',
      'https://a.example/x?to=https://b.example/y&c=abc',
    ],
    [
      'https://a.example/(x)/день?to=https://b.example&c=abc.',
      'abc',
      'https://a.example/(x)/день?to=https://b.example&c=abc',
    ],
    [
      'https://a.example/2027/https://b.example,https://d.example/?c=abc',
      'abc',
      'https://a.example/2027/https://b.example,https://d.example/?c=abc',
    ],
    // Two that stand side by side.
    ['[https://a.example/x](https://b.example/?c=abc)', 'abc', 'https://b.example/?c=abc'],
    ['https://a.example/x"https://b.example/?c=abc', 'abc', 'https://b.example/?c=abc'],
    ['https:///x?to=https://b.example/?c=abc', 'abc', 'https://b.example/?c=abc'],
    ['HTTPS://A.example/x!', null, 'HTTPS://A.example/x'],
    ['https://b.example/ HTTPS://A.example/x?c=abc!', 'abc', 'HTTPS://A.example/x?c=abc'],
    ['https://a.example/é/ü?', null, 'https://a.example/é/ü'],
    ['https:// and http://b.example', null, 'http://b.example'],
    ['www.a.example and a@b.example', null, null],
    ['no address', 'abc', null],
  ])('in %j with the code %j', (text, code, link) => {
    expect(linkOf({ commentary: toLittle(text) }, code)).toBe(link);
  });

  it('ends without a code where the finder of @erp/posts ends an address', () => {
    // The signs are written a second time in `look.ts`: this holds the two together.
    for (let code = 0; code <= 0x250; code += 1) {
      const sign = String.fromCharCode(code);
      for (const text of [`https://a.com/x${sign}y z`, `https://a.com/x${sign} z`]) {
        const [first] = addressesIn(text);
        const link = first && text.slice(first.from, first.to);
        expect(linkOf({ commentary: toLittle(text) }), JSON.stringify(text)).toBe(link);
      }
    }
  });

  it('is found in a long text without walking it again and again', () => {
    const commentary = `${'https://'.repeat(20_000)} ${'abc '.repeat(20_000)}https://a.example/?c=abc`;
    expect(linkOf({ commentary }, 'abc')).toBe('https://a.example/?c=abc');
    const nested = `${'https://a.example/'.repeat(10_000)}?c=abc`;
    expect(linkOf({ commentary: nested }, 'abc')).toBe(nested);
    const marks = `https://a.example/${'?'.repeat(200_000)}https://b.example/?c=abc`;
    expect(linkOf({ commentary: marks }, 'abc')).toBe(marks);
  });
});

// ---------- after a lost sending ----------

const CODE = 'k7Q2x9';
const CODED = `https://example.com/a_(b)?ref=${CODE}`;

/** Each form of a post, known again by a code in its link where it has one, else by its words. */
const FORMS: Record<string, Partial<SendPlan>> = {
  words: { text: `Words (${CODED}).`, linkCode: CODE },
  article: {
    text: 'An article *for* you',
    link: { url: CODED, title: 'A title' },
    linkCode: CODE,
    media: pictures(1),
  },
  picture: { text: 'One  picture\n\n#coding #Größe_1 \\o/ {hashtag|x}', media: pictures(1) },
  pictures: { text: `Three pictures: ${CODED}`, linkCode: CODE, media: pictures(3) },
  video: { text: 'A film [new] @home http://example.com/film', media: [film], title: 'Film' },
};

/** LinkedIn's answer to a step before the sending; `started`: how many pictures it has named so far. */
function preparing(r: WireRequest, t: SendPlan, started: number): WireResponse {
  if (r.uploadOf !== undefined) {
    return r.uploadOf.startsWith('part.') ? bare(200, { etag: 'tag' }) : bare(201);
  }
  if (r.url.endsWith('finalizeUpload')) return bare(200);
  const uploadUrl = `https://www.linkedin.com/dms-uploads/L/${started}`;
  if (r.url.endsWith('/images?action=initializeUpload')) {
    return json(200, { value: { uploadUrl, image: image(started) } });
  }
  if (r.url.endsWith('/videos?action=initializeUpload')) {
    const uploadInstructions = [{ uploadUrl, firstByte: 0, lastByte: film.bytes - 1 }];
    return json(200, { value: { video: VIDEO, uploadToken: '', uploadInstructions } });
  }
  if (r.url.includes('/videos/')) return json(200, { id: VIDEO, status: 'AVAILABLE' });
  const ids = t.media.map((_, i) => image(i));
  if (r.method === 'GET') {
    const results = ids.map((id) => [id, { id, status: 'AVAILABLE' }]);
    return json(200, { results: Object.fromEntries(results) });
  }
  throw new Error(`not expected: ${r.url}`);
}

/** Every answer before the sending, and what is prepared then. */
function prepared(t: SendPlan): { told: WireResponse[]; done: Prepared } {
  const told: WireResponse[] = [];
  let done: Prepared = NOTHING_PREPARED;
  let started = 0;
  for (let r = linkedin.prepare(t, done); r !== null; r = linkedin.prepare(t, done)) {
    const answer = preparing(r, t, started);
    if (r.url.endsWith('/images?action=initializeUpload')) started += 1;
    told.push(answer);
    const said = linkedin.readPrepare(answer, t, done);
    if (!said.ok || said.value.kind !== 'prepared') throw new Error('the post got stuck');
    done = said.value;
  }
  return { told, done };
}

/** The post as the list shows it once it stands there: made of the very body that was sent. */
function standingAs(t: SendPlan, more: Members = {}): Members {
  const sent = JSON.parse(linkedin.publish(t, prepared(t).done, 'attempt-1').body as string);
  const { commentary, content } = sent;
  return entryOf({ commentary, content, ...more });
}
/** The first request of the sending is the plan's; `sentAt` is written before it. */
const toSend = (more: Partial<SendPlan>) => planOf(ACCOUNT, { now: SENT_AT, ...more });

/** The list of the page, newest first, as it is at the time of the look. */
const lists =
  (entries: (now: number) => unknown[]): Network =>
  (r, now) => {
    const { searchParams } = new URL(r.url);
    const start = Number(searchParams.get('start'));
    const count = Number(searchParams.get('count'));
    const all = entries(msOf(now));
    const links = all.length > start + count ? NEXT_LINK : [];
    return pageOf(all.slice(start, start + count), count, links);
  };
const lookCalls = (looks: number, start = 0) =>
  Array.from({ length: looks }, () => `GET ${LIST(start)}`);

/** The walk to a sending with this answer, and what comes of it. */
function lose(
  more: Partial<SendPlan>,
  network: Network,
  known?: ReadonlySet<string>,
  answer: WireResponse = bare(500),
) {
  const t = toSend(more);
  const { told } = prepared(t);
  const w = walk(linkedin, t, [...told, answer]);
  expect(w.calls).toHaveLength(told.length + 1);
  return settle(linkedin, t, w, network, known);
}
const FOUND = { end: 'published', externalId: SHARE, mayAppear: false, calls: lookCalls(1) };
const NOT_FOUND = { end: 'unsure', externalId: null, mayAppear: false, calls: lookCalls(4) };

/** What a person wrote by hand on the same page at the same time. */
const BY_HAND = entryOf({
  id: 'urn:li:share:7000000000000000077',
  commentary: 'By hand, see https://example.com/a',
});
const readable = (status: number) => json(status, { message: 'Something', status });

describe.each(Object.entries(FORMS))('a lost sending of %s', (_form, more) => {
  const t = toSend(more);

  it.each<[string, WireResponse]>([
    ['no whole answer', bare(201)],
    ['a 500', readable(500)],
    ['a readable 404', readable(404)],
    ['a readable 409', readable(409)],
    ['a readable 422', readable(422)],
    ['a 401 without a body', bare(401)],
    ['a 404 without a body', bare(404)],
    ['a 429 without a body', bare(429)],
  ])('answered by %s', (_what, answer) => {
    const done = lists(() => [BY_HAND, standingAs(t)]);
    expect(lose(more, done, undefined, answer)).toStrictEqual(FOUND);
    const notDone = lists(() => [BY_HAND]);
    expect(lose(more, notDone, undefined, answer)).toStrictEqual(NOT_FOUND);
  });

  it('is found by a later look when it comes late', () => {
    const late = lists((now) => (now >= SENT + 10 * MINUTE ? [standingAs(t)] : []));
    expect(lose(more, late)).toStrictEqual({ ...FOUND, calls: lookCalls(3) });
  });

  it('that failed after its 201 is refused by its id, and no list is asked', () => {
    const { told } = prepared(t);
    const failed = standingAs(t, { lifecycleState: 'PUBLISH_FAILED', ...NOT_PUBLIC });
    const w = walk(linkedin, t, [...told, bare(201, { 'x-restli-id': SHARE }), json(200, failed)]);
    expect(w.published).toStrictEqual({ state: 'accepted', externalId: SHARE });
    expect(w.look).toStrictEqual(FAILED.value);
    const path = `/rest/posts/${encodeURIComponent(SHARE)}?viewContext=AUTHOR`;
    expect(w.calls.at(-1)).toBe(`GET ${path}, account ${ACCOUNT}`);
  });
});

describe('what the caller takes for the lost post', () => {
  const WORDS = { text: 'The same words' };
  const words = (id: string, more: Members = {}) =>
    entryOf({ id, commentary: 'The same words', ...more });
  const other = 'urn:li:share:7000000000000000050';

  it('looks 1, 5, 15 and 60 minutes after the sending and never writes', () => {
    const seen: string[] = [];
    const network: Network = (r, now) => {
      expect(r.method).toBe('GET');
      seen.push(now);
      return pageOf([]);
    };
    expect(lose(WORDS, network)).toStrictEqual(NOT_FOUND);
    expect(seen).toStrictEqual(LOOKS.map((minutes) => instantOf(SENT + minutes * MINUTE)));
  });

  it('knows a post by its words alone, with hashtags and escaped signs', () => {
    const text = 'New *and* (good) #coding #tag_1 @all';
    // LinkedIn gives a hashtag back as a template, also where it was sent as a word.
    const commentary = 'New \\*and\\* \\(good\\) {hashtag|\\#|coding} {hashtag|#|tag\\_1} \\@all';
    expect(
      lose(
        { text },
        lists(() => [BY_HAND, entryOf({ commentary })]),
      ),
    ).toStrictEqual(FOUND);
    const near = entryOf({ commentary: `${commentary} now` });
    expect(
      lose(
        { text },
        lists(() => [near]),
      ),
    ).toStrictEqual(NOT_FOUND);
  });

  it('knows a post by its words when LinkedIn arranges the blanks anew', () => {
    const text = 'Two  lines\n\nof words ';
    const again = lists(() => [entryOf({ commentary: 'Two lines\nof words' })]);
    expect(lose({ text }, again)).toStrictEqual(FOUND);
  });

  it('does not take a post without a time, whose age nobody knows', () => {
    const timeless = lists(() => [words(SHARE, TIMELESS)]);
    expect(lose(WORDS, timeless)).toStrictEqual(NOT_FOUND);
  });

  it('knows a post by its code also when its words were changed', () => {
    const changed = entryOf({ commentary: toLittle(`Shorter: ${CODED}`) });
    expect(
      lose(
        FORMS.words ?? {},
        lists(() => [changed]),
      ),
    ).toStrictEqual(FOUND);
  });

  it('is not misled by the same words with another link', () => {
    const link = { url: 'https://example.com/ours', title: 'T' };
    const article = (id: string, source: string) =>
      words(id, { content: { article: { source, title: 'T' } } });
    const beside = article(other, 'https://example.com/theirs');
    const ours = article(SHARE, link.url);
    expect(
      lose(
        { ...WORDS, link },
        lists(() => [beside, ours]),
      ),
    ).toStrictEqual(FOUND);
    expect(
      lose(
        { ...WORDS, link },
        lists(() => [beside, words(SHARE)]),
      ),
    ).toStrictEqual(NOT_FOUND);
    // Nor has a post without a link one.
    expect(
      lose(
        WORDS,
        lists(() => [beside, words(SHARE)]),
      ),
    ).toStrictEqual(FOUND);
    // With a code the words prove nothing.
    const coded = { ...WORDS, link: { url: CODED, title: 'T' }, linkCode: CODE };
    expect(
      lose(
        coded,
        lists(() => [beside, words(SHARE)]),
      ),
    ).toStrictEqual(NOT_FOUND);
  });

  it('does not choose between two posts of the same words', () => {
    const two = lists(() => [words(SHARE), words(other)]);
    expect(lose(WORDS, two)).toStrictEqual(NOT_FOUND);
    const one = lists(() => [words(SHARE), words(other, { lifecycleState: 'PUBLISH_REQUESTED' })]);
    expect(lose(WORDS, one)).toStrictEqual(NOT_FOUND);
  });

  it('leaves out what belongs to another target', () => {
    const two = lists(() => [words(SHARE), words(other)]);
    expect(lose(WORDS, two, new Set([other]))).toStrictEqual(FOUND);
    expect(lose(WORDS, two, new Set([other, SHARE]))).toStrictEqual(NOT_FOUND);
  });

  it('leaves out a post older than two minutes before the sending', () => {
    const at = (ms: number) => lists(() => [words(SHARE, when(ms))]);
    expect(lose(WORDS, at(SENT - 2 * MINUTE))).toStrictEqual(FOUND);
    expect(lose(WORDS, at(SENT - 2 * MINUTE - 1))).toStrictEqual(NOT_FOUND);
  });

  it('counts an id on two pages once', () => {
    // Someone posts between the two calls, so the last row of the first page comes again.
    const rows = Array.from({ length: 49 }, (_, i) =>
      words(`urn:li:share:80000000000000000${10 + i}`, { commentary: `Post ${i}` }),
    );
    const network: Network = (r) =>
      r.url.includes('start=0')
        ? pageOf([...rows, words(SHARE)], 50, NEXT_LINK)
        : pageOf([words(SHARE)]);
    const calls = [...lookCalls(1), ...lookCalls(1, 50)];
    expect(lose(WORDS, network)).toStrictEqual({ ...FOUND, calls });
  });

  it('finds a post on the second page, also behind a short one', () => {
    const network: Network = (r) =>
      r.url.includes('start=0') ? pageOf([BY_HAND], 50, NEXT_LINK) : pageOf([words(SHARE)]);
    const calls = [...lookCalls(1), ...lookCalls(1, 50)];
    expect(lose(WORDS, network)).toStrictEqual({ ...FOUND, calls });
  });

  it.each([
    ['a next link', NEXT_LINK],
    ['no links', []],
  ])('finds it in row 12 when LinkedIn gives ten at a time, with %s', (_what, links) => {
    const all = Array.from({ length: 14 }, (_, i) =>
      i === 11
        ? words(SHARE)
        : entryOf({ id: `urn:li:share:80000000000000000${10 + i}`, commentary: `Post ${i}` }),
    );
    const network: Network = (r) => {
      const start = Number(new URL(r.url).searchParams.get('start'));
      const rows = all.slice(start, start + 10);
      return pageOf(rows, 10, start + 10 < all.length ? links : []);
    };
    const calls = [...lookCalls(1), ...lookCalls(1, 10)];
    expect(lose(WORDS, network)).toStrictEqual({ ...FOUND, calls });
  });

  it('says of one that stays at work that it may still appear', () => {
    const working = lists(() => [words(SHARE, { lifecycleState: 'PROCESSING', ...NOT_PUBLIC })]);
    expect(lose(WORDS, working)).toStrictEqual({ ...NOT_FOUND, mayAppear: true });
    const later = lists((now) => [
      now > SENT + 10 * MINUTE
        ? words(SHARE)
        : words(SHARE, { lifecycleState: 'PUBLISH_REQUESTED', ...NOT_PUBLIC }),
    ]);
    expect(lose(WORDS, later)).toStrictEqual({ ...FOUND, calls: lookCalls(3) });
    // One that failed meanwhile will not appear.
    const failsLater = lists((now) => [
      words(SHARE, {
        lifecycleState: now > SENT + 10 * MINUTE ? 'PUBLISH_FAILED' : 'PROCESSING',
        ...NOT_PUBLIC,
      }),
    ]);
    expect(lose(WORDS, failsLater)).toStrictEqual(NOT_FOUND);
    const failed = lists(() => [words(SHARE, { lifecycleState: 'PUBLISH_FAILED', ...NOT_PUBLIC })]);
    expect(lose(WORDS, failed)).toStrictEqual(NOT_FOUND);
  });

  it.each([401, 403, 404, 429, 500])('takes a %i to a look for no move', (status) => {
    const only =
      (from: number): Network =>
      (r, now) =>
        msOf(now) < SENT + from * MINUTE ? readable(status) : lists(() => [words(SHARE)])(r, now);
    expect(lose(WORDS, only(5))).toStrictEqual({ ...FOUND, calls: lookCalls(2) });
    expect(lose(WORDS, only(99))).toStrictEqual(NOT_FOUND);
  });

  it('takes nothing from a look whose second page is lost', () => {
    const network: Network = (r) =>
      r.url.includes('start=0') ? pageOf([words(SHARE)], 50, NEXT_LINK) : bare(500);
    const both = [...lookCalls(1), ...lookCalls(1, 50)];
    const calls = [...both, ...both, ...both, ...both];
    expect(lose(WORDS, network)).toStrictEqual({ ...NOT_FOUND, calls });
  });

  it('stays unsure while an entry that may be the post cannot be read', () => {
    const network = lists(() => [words(SHARE, { lifecycleState: 'IN_REVIEW' })]);
    expect(lose(WORDS, network)).toStrictEqual(NOT_FOUND);
  });

  it('is asked only after a sending that is unclear', () => {
    const t = toSend(WORDS);
    const network = lists(() => []);
    for (const answer of [readable(403), readable(429), bare(201, { 'x-restli-id': SHARE })]) {
      expect(() => settle(linkedin, t, walk(linkedin, t, [answer]), network)).toThrow();
    }
  });
});
