// @vitest-environment node
// `src/facebook/look.ts` and `wire.ts`: what stands on the Page after an answer was lost.
import {
  type LookPost,
  NOTHING_PREPARED,
  type Prepared,
  type SendMedia,
  type SendPlan,
  type WireResponse,
} from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { bare, json, mediaOf, planOf, walk } from '../../../posts/test/walk/run.ts';
import { failed } from '../../src/errors.ts';
import { addressesIn } from '../../src/facebook/look.ts';
import { facebook } from '../../src/facebook/wire.ts';
import * as entry from '../../src/index.ts';
import { lost } from '../lost.ts';

const G = 'https://graph.facebook.com/v27.0';
const PROOF = 'appsecret_proof={{secret:appSecretProof}}';
const SECRETS = ['oauthAccessToken', 'appSecretProof'];
const HEADERS = { authorization: 'Bearer {{secret:oauthAccessToken}}' };
const FIELDS =
  'id,message,created_time,is_published,from{id},application{id},attachments{unshimmed_url,url}';
const UNCLEAR = failed('unclear', 'unknown');
const PAGE = '3001';
const NOW = '2027-01-04T08:00:00.000Z';
const later = (seconds: number, from = NOW) =>
  new Date(Date.parse(from) + seconds * 1000).toISOString();
/** As Meta writes a time. */
const written = (seconds: number) => later(seconds).replace('.000Z', '+0000');

const plan = (more: Partial<SendPlan> = {}) =>
  planOf(PAGE, {
    text: 'Open on Saturday.',
    now: later(60),
    sentAt: NOW,
    linkCode: 'k7Qz',
    appId: '5001',
    ...more,
  });
const errorAnswer = (code: number, error_subcode?: number) =>
  json(400, { error: { message: 'Text', code, error_subcode } });
/** The errors of a question about something that is not there, or not ours to see. */
const ERRORS: [string, WireResponse, string, string][] = [
  ['100 without a subcode', errorAnswer(100), 'refused', 'invalid'],
  ['200', errorAnswer(200), 'refused', 'no_right'],
  ['100/33', errorAnswer(100, 33), 'not_found', 'gone_or_no_right'],
  ['803', errorAnswer(803), 'not_found', 'gone_or_no_right'],
  ['-2/2207020', errorAnswer(-2, 2207020), 'not_found', 'draft_gone'],
];
/** What says nothing at all. */
const NOTHING: [string, WireResponse][] = [
  ['a 500', json(500, { data: [] })],
  ['a 302', bare(302)],
  ['a 408', bare(408)],
  ['a page of HTML', bare(200, {}, '<html></html>')],
  ['an empty body', bare(200)],
  ['{}', json(200, {})],
  ['null', json(200, null)],
  ['a 404 without a body', bare(404)],
  ['success false', json(200, { success: false, data: [] })],
];

const item = (id: string, seconds: number, more: object = {}) => ({
  id,
  created_time: written(seconds),
  is_published: true,
  ...more,
});
const page = (data: unknown, after: string | null = null) =>
  json(200, {
    data,
    paging: {
      cursors: { before: 'b', after: after ?? 'end' },
      ...(after === null ? {} : { next: `${G}/3001/feed?access_token=x&after=${after}` }),
    },
  });
const read = (answer: WireResponse, t = plan(), step: string | null = null) =>
  facebook.readLook(answer, t, NOTHING_PREPARED, step);
/** The posts of a page that was read. */
function postsOf(answer: WireResponse, t = plan()): readonly LookPost[] {
  const said = read(answer, t);
  if (!said.ok || said.value.state !== 'candidates') throw new Error(JSON.stringify(said));
  return said.value.posts;
}
const nextOf = (answer: WireResponse, t = plan(), step: string | null = null) => {
  const said = read(answer, t, step);
  if (!said.ok || said.value.state !== 'candidates') throw new Error(JSON.stringify(said));
  return said.value.next;
};

describe('the entry of the package', () => {
  it('is the two wires and nothing else', () => {
    expect(Object.keys(entry).sort()).toStrictEqual(['facebook', 'instagram']);
    expect([entry.facebook.network, entry.instagram.network]).toStrictEqual([
      'facebook',
      'instagram',
    ]);
    expect(entry.facebook.hosts).toStrictEqual(['graph.facebook.com']);
    expect(entry.instagram.hosts).toStrictEqual(['graph.facebook.com']);
    expect(entry.facebook.uploadHosts).toStrictEqual(['rupload.facebook.com']);
    expect(entry.instagram.uploadHosts).toStrictEqual([]);
    expect(entry.instagram).not.toHaveProperty('edit');
  });
});

describe('the list of posts', () => {
  it('is asked with its fields, then by the cursor', () => {
    const ask = (after: string) => ({
      method: 'GET',
      url: `${G}/3001/feed?fields=${encodeURIComponent(FIELDS)}&limit=50${after}&${PROOF}`,
      headers: HEADERS,
      secrets: SECRETS,
    });
    expect(facebook.look(plan(), NOTHING_PREPARED, null)).toStrictEqual(ask(''));
    expect(facebook.look(plan(), NOTHING_PREPARED, 'Q=&g')).toStrictEqual(ask('&after=Q%3D%26g'));
  });

  it('throws for an empty step, a time that is none and an account that is none', () => {
    const account = { ...plan().account, externalId: 'x' };
    expect(() => facebook.look(plan(), NOTHING_PREPARED, '')).toThrow(TypeError);
    expect(() => facebook.look(plan({ account }), NOTHING_PREPARED, null)).toThrow(TypeError);
    for (const wrong of ['2027-01-04T08:00:00.123456Z', '2027-01-04T08:00:00+00:00']) {
      expect(() => facebook.look(plan({ sentAt: wrong }), NOTHING_PREPARED, null)).toThrow(
        TypeError,
      );
      const unsent = plan({ sentAt: null, now: wrong });
      expect(() => facebook.look(unsent, NOTHING_PREPARED, null)).toThrow(TypeError);
      expect(read(page([item('3001_1', 0)]), plan({ sentAt: wrong }))).toStrictEqual(UNCLEAR);
    }
  });

  it('gives a post by its code in the link, one by its code in the text, one by its text alone', () => {
    const attached = (url: string, unshimmed_url?: string) => ({
      attachments: { data: [{ url, unshimmed_url }] },
    });
    const ours = { application: { id: '5001' } };
    const said = read(
      page([
        item('3001_14', 4, {
          message: 'Read this',
          ...attached('https://l.facebook.com/l.php?u=x', 'https://example.com/l/k7Qz'),
          ...ours,
        }),
        item('3001_13', 3, { message: 'See https://example.com/l/k7Qz.', ...ours }),
        item('3001_12', 2, { message: 'Open on Saturday.', ...ours }),
        item('3001_11', 1, { message: 'Open on Saturday.', application: { id: '5002' } }),
        item('3001_10', 0, { message: 'By hand' }),
      ]),
    );
    const post = (n: number, text: string, link: string | null, isOurs: boolean | null) => ({
      externalId: `3001_1${n}`,
      state: 'public',
      url: `https://www.facebook.com/3001_1${n}`,
      text,
      link,
      at: later(n),
      ours: isOurs,
    });
    expect(said).toStrictEqual({
      ok: true,
      value: {
        state: 'candidates',
        posts: [
          post(4, 'Read this', 'https://example.com/l/k7Qz', true),
          post(3, 'See https://example.com/l/k7Qz.', 'https://example.com/l/k7Qz', true),
          post(2, 'Open on Saturday.', null, true),
          post(1, 'Open on Saturday.', null, false),
          post(0, 'By hand', null, null),
        ],
        next: null,
      },
    });
  });

  it.each<[string, unknown, string | null, boolean | null]>([
    ['the same as a number', { id: 5001 }, '5001', true],
    ['another', { id: '5002' }, '5001', false],
    ['no application', undefined, '5001', null],
    ['an application without an id', { name: 'x' }, '5001', null],
    ['an id that is none', { id: 'x' }, '5001', null],
    ['our id not known', { id: '5001' }, null, null],
    ['our id empty', { id: '5001' }, '', null],
  ])('ours: %s', (_name, application, appId, ours) => {
    expect(postsOf(page([item('3001_1', 0, { application })]), plan({ appId }))[0]?.ours).toBe(
      ours,
    );
  });

  describe('whose post: our app, another one or none, beside the Page, another author or none', () => {
    // An id as Meta may write it; `{}` and what cannot be read count as missing.
    const forms = (id: number) => [{ id }, { id: String(id) }];
    const unread = [undefined, null, {}, { id: null }, { id: 'x' }, { id: ['3001'] }, 'x', 7, []];
    const said = (id: string, application: unknown, from: unknown, appId: string | null) =>
      postsOf(page([item(id, 0, { application, from })]), plan({ appId }))[0]?.ours;
    const every = (
      id: string,
      applications: unknown[],
      authors: unknown[],
      ours: boolean | null,
      appId: string | null = '5001',
    ) => {
      for (const application of applications) {
        for (const from of authors) {
          expect([application, from, said(id, application, from, appId)]).toStrictEqual([
            application,
            from,
            ours,
          ]);
        }
      }
    };

    it.each<[string, string, unknown[], unknown[], boolean | null]>([
      ['another app, the Page', '3001_1', forms(5002), forms(3001), false],
      ['another app, another author', '3001_1', forms(5002), forms(6001), false],
      ['another app, no author', '3001_1', forms(5002), unread, false],
      ['another app, tagged by another Page', '4002_1', forms(5002), forms(4002), false],
      ['our app, the Page', '3001_1', forms(5001), forms(3001), true],
      ['our app, no author', '3001_1', forms(5001), unread, true],
      ['our app, no author, another number', '4002_1', forms(5001), unread, true],
      ['our app, the Page under another number', '4002_1', forms(5001), forms(3001), true],
      ['our app, another author', '3001_1', forms(5001), forms(6001), null],
      ['our app, tagged by another customer', '4002_1', forms(5001), forms(4002), null],
      ['no app, a visitor', '3001_1', unread, forms(6001), false],
      ['no app, another author than the number', '4002_1', unread, forms(6001), false],
      ['no app, the Page', '3001_1', unread, forms(3001), null],
      ['no app, the Page under another number', '4002_1', unread, forms(3001), null],
      ['no app, tagged by another Page', '4002_1', unread, forms(4002), null],
      ['no app, no author', '3001_1', unread, unread, null],
    ])('%s', (_name, id, applications, authors, ours) => {
      every(id, applications, authors, ours);
    });

    it('our id not known: the author alone', () => {
      const any = [...forms(5001), ...forms(5002), ...unread];
      for (const appId of [null, '', 'x']) {
        every('3001_1', any, forms(6001), false, appId);
        every('4002_1', any, forms(6001), false, appId);
        every('3001_1', any, [...forms(3001), ...unread], null, appId);
        every('4002_1', any, [...forms(3001), ...forms(4002), ...unread], null, appId);
      }
    });

    it('the second number of an id is no author', () => {
      every('3001_6001', [undefined], forms(6001), false);
    });

    it('an author of 17 digits sent as a bare number', () => {
      const from = (id: string) =>
        bare(200, {}, `{"data":[{"id":"10000000000000001_1","from":{"id":${id}}}],"paging":null}`);
      expect(postsOf(from('10000000000000001'))[0]?.ours).toBeNull();
      expect(postsOf(from('10000000000000002'))[0]?.ours).toBe(false);
    });
  });

  it.each<[string, object, string | null, string | null]>([
    ['the code in url alone', { url: 'https://a.example/k7Qz' }, null, 'https://a.example/k7Qz'],
    [
      'the code in the second attachment',
      { unshimmed_url: 'https://a.example/x' },
      'and https://b.example/k7Qz',
      'https://b.example/k7Qz',
    ],
    [
      'no code: unshimmed_url first',
      { unshimmed_url: 'https://a.example/x', url: 'https://b.example' },
      'https://c.example',
      'https://a.example/x',
    ],
    [
      'no code: then the first of the text',
      { url: 'https://b.example/x' },
      'see https://c.example/1, https://d.example',
      'https://c.example/1',
    ],
    ['no code, no text: nothing', { url: 'https://b.example/x' }, null, null],
    ['the code without an address', {}, 'k7Qz', null],
    ['the code behind http', { url: 'http://a.example/k7Qz' }, null, null],
    ['no address at all', { unshimmed_url: 'javascript:k7Qz' }, null, null],
  ])('link: %s', (_name, attachment, message, link) => {
    const one = item('3001_1', 0, { message, attachments: { data: [attachment] } });
    expect(postsOf(page([one]))[0]?.link).toBe(link);
  });

  it('link: without a code of ours the first address, and an empty code is none', () => {
    const attachments = {
      data: [{ url: 'https://b.example/1' }, { unshimmed_url: 'https://a.example/2' }],
    };
    const one = item('3001_1', 0, { attachments });
    for (const linkCode of [null, '']) {
      expect(postsOf(page([one]), plan({ linkCode }))[0]?.link).toBe('https://a.example/2');
      // An empty code stands in every address.
      const shimmed = item('3001_1', 0, {
        attachments: { data: [{ url: 'https://b.example/1' }] },
      });
      expect(postsOf(page([shimmed]), plan({ linkCode }))[0]?.link).toBeNull();
    }
  });

  it('addresses of a text end before the signs of a sentence or a bracket', () => {
    const text =
      '(https://a.example/x), "https://b.example/y" https://c.example/z_(1). HTTPS://D.example/!';
    expect(addressesIn(text)).toStrictEqual([
      'https://a.example/x',
      'https://b.example/y',
      'https://c.example/z_(1)',
      'HTTPS://D.example/',
    ]);
    expect(addressesIn(null)).toStrictEqual([]);
  });

  it('a long run of such signs in the post of a visitor takes no time', () => {
    // The time of a pattern grows with the square of the run: a minute for this one.
    const address = `https://a.example/${'.'.repeat(400_000)}x`;
    expect(addressesIn(`${address}.!`)).toStrictEqual([address]);
    expect(addressesIn(`https://a.example/x${'.'.repeat(400_000)}`)).toStrictEqual([
      'https://a.example/x',
    ]);
  });

  it('leaves out what is not public', () => {
    for (const is_published of [false, 'false']) {
      const all = [item('3001_2', 9_000, { is_published }), item('3001_1', 0)];
      expect(postsOf(page(all)).map((p) => p.externalId)).toStrictEqual(['3001_1']);
    }
    expect(postsOf(page([item('3001_1', 0, { is_published: undefined })]))).toHaveLength(1);
  });

  it('a post whose id begins with another number than the Page is there too', () => {
    expect(postsOf(page([item('4002_1', 0)]))[0]).toMatchObject({
      externalId: '4002_1',
      url: 'https://www.facebook.com/4002_1',
    });
  });

  it.each([undefined, null, '', 'x', '3001_1_2', '3001', 1.5])(
    'one entry with the id %j makes the page unclear',
    (id) => {
      const all = (between: unknown) =>
        page([item('3001_3', 2), { ...item('3001_2', 1), id: between }, item('3001_1', 0)], 'c');
      expect(read(all('3001_2')).ok).toBe(true);
      expect(read(all(id))).toStrictEqual(UNCLEAR);
    },
  );

  it.each([null, 7, 'x', []])('an entry %j makes the page unclear', (one) => {
    expect(read(page([item('3001_2', 2), one]))).toStrictEqual(UNCLEAR);
  });

  it('goes on to the second page and ends with the last one', () => {
    expect(nextOf(page([item('3001_2', 20)], 'c1'))).toBe('c1');
    expect(nextOf(page([item('3001_1', 10)]), plan(), 'c1')).toBeNull();
  });

  it.each([
    [-119, 'c1'],
    [-120, 'c1'],
    [-121, null],
    [-9_000, null],
  ])('a last entry %i seconds after the sending', (seconds, next) => {
    expect(nextOf(page([item('3001_2', 5), item('3001_1', seconds)], 'c1'))).toBe(next);
    // Before a sending is known, from the moment of the call on.
    const unsent = plan({ sentAt: null, now: NOW });
    expect(nextOf(page([item('3001_1', seconds)], 'c1'), unsent)).toBe(next);
  });

  it('an old entry before a newer one, and one without a time, end nothing', () => {
    expect(nextOf(page([item('3001_1', -9_000), item('3001_2', 5)], 'c1'))).toBe('c1');
    for (const created_time of [undefined, null, 'yesterday']) {
      const last = item('3001_2', 0, { created_time });
      expect(nextOf(page([item('3001_1', -9_000), last], 'c1'))).toBe('c1');
      expect(postsOf(page([last]))[0]?.at).toBeNull();
    }
  });

  it('a page of nothing with a next one goes on', () => {
    expect(read(page([], 'c1'))).toStrictEqual({
      ok: true,
      value: { state: 'candidates', posts: [], next: 'c1' },
    });
  });

  it('a list that cannot be read is unclear, never empty', () => {
    for (const data of [undefined, null, {}, 'x']) expect(read(page(data))).toStrictEqual(UNCLEAR);
    // The same cursor again would be read for ever.
    expect(read(page([], 'c1'), plan(), 'c1')).toStrictEqual(UNCLEAR);
  });

  it.each(NOTHING)('%s is unclear', (_name, answer) => {
    expect(read(answer)).toStrictEqual(UNCLEAR);
    expect(read(answer, plan({ externalId: 'p' }))).toStrictEqual(UNCLEAR);
  });

  it.each(ERRORS)('an error %s stays an error', (_name, answer, kind, code) => {
    expect(read(answer)).toStrictEqual(failed(kind as 'refused', code));
  });
});

const video = (more: Partial<SendMedia> = {}) =>
  mediaOf({ kind: 'video', format: 'mp4', height: 1920, seconds: 30, ...more });
const REEL = plan({ media: [video()] });
const SENT: Prepared = {
  ...NOTHING_PREPARED,
  values: { files: '["m1"]', begun: NOW, sent: '1', ready: NOW },
  draftId: '8001',
};
/** What Meta says of a Reel: the video, its three phases and `publish_status`. */
const status = (
  video_status: string,
  uploading?: string,
  processing?: string,
  publishing?: string,
  publish_status?: string,
  more: object = {},
) =>
  json(200, {
    status: {
      video_status,
      uploading_phase: { status: uploading },
      processing_phase: { status: processing },
      ...(publishing === undefined
        ? {}
        : { publishing_phase: { status: publishing, publish_status } }),
    },
    ...more,
  });
const reel = (answer: WireResponse, done = SENT, step: string | null = null, t = REEL) =>
  facebook.readLook(answer, t, done, step);
const is = (value: object) => ({ ok: true, value });
const PUBLISHED = { state: 'published', externalId: '8001', url: null };
const NOT_YET = is({ state: 'not_yet' });
const GONE = is({ state: 'draft_gone' });
const FAILED = is({ state: 'refused', code: 'media' });

describe('the state of a Reel', () => {
  it('is asked of the video', () => {
    const ask = {
      method: 'GET',
      url: `${G}/8001?fields=status&${PROOF}`,
      headers: HEADERS,
      secrets: SECRETS,
      account: PAGE,
    };
    expect(facebook.look(REEL, SENT, null)).toStrictEqual(ask);
    // Known from the answer to the finish, when nothing else is kept.
    const known = { ...REEL, externalId: '8001' };
    expect(facebook.look(known, NOTHING_PREPARED, null)).toStrictEqual(ask);
    expect(
      reel(status('expired', 'complete', 'complete', 'not_started'), NOTHING_PREPARED, null, known),
    ).toStrictEqual(GONE);
    expect(facebook.look({ ...REEL, externalId: 'p' }, SENT, null)).toStrictEqual(ask);
  });

  it('throws without a video, and for a step', () => {
    expect(() => facebook.look(REEL, NOTHING_PREPARED, null)).toThrow(TypeError);
    expect(() => facebook.look(REEL, { ...SENT, draftId: '3001_1' }, null)).toThrow(TypeError);
    expect(() => facebook.look(REEL, SENT, 'media')).toThrow(TypeError);
    const published = status('ready', 'complete', 'complete', 'complete', 'published');
    expect(reel(published, NOTHING_PREPARED)).toStrictEqual(UNCLEAR);
    expect(reel(published, SENT, 'media')).toStrictEqual(UNCLEAR);
  });

  it.each<[string, WireResponse, object]>([
    ['published', status('ready', 'complete', 'complete', 'complete', 'published'), is(PUBLISHED)],
    [
      'published, though expired',
      status('expired', 'error', 'error', 'error', 'published'),
      is(PUBLISHED),
    ],
    ['publishing', status('ready', 'complete', 'complete', 'in_progress'), NOT_YET],
    ['processing', status('processing', 'complete', 'in_progress', 'not_started'), NOT_YET],
    [
      'unseen, the upload complete',
      status('ready', 'complete', 'complete', 'not_started'),
      is({ state: 'not_public' }),
    ],
    [
      'a draft, the upload complete',
      status('ready', 'complete', 'complete', 'complete', 'draft'),
      is({ state: 'not_public' }),
    ],
    [
      'unseen, the upload not complete',
      status('uploading', 'in_progress', 'not_started', 'not_started'),
      NOT_YET,
    ],
    [
      'the upload failed',
      status('upload_failed', 'error', 'not_started', 'not_started'),
      is({ state: 'refused', code: 'upload' }),
    ],
    ['a state nobody named', status('published', 'complete', 'complete', 'complete'), UNCLEAR],
    [
      'a publish_status nobody named',
      status('ready', 'complete', 'complete', 'not_started', 'live'),
      UNCLEAR,
    ],
    ['nothing about publishing', status('ready', 'complete', 'complete'), UNCLEAR],
  ])('%s', (_name, answer, expected) => {
    expect(reel(answer)).toStrictEqual(expected);
  });

  // A second Reel would be begun beside one that is on its way to the Page, or stands there.
  it.each<[string, string, string, object]>([
    ['expired', 'expired', 'complete', GONE],
    ['in error', 'error', 'complete', FAILED],
    ['with a failed phase', 'ready', 'error', FAILED],
  ])('%s: only beside a publishing that did not start', (_name, seen, processing, ends) => {
    const beside = (...how: [string?, string?]) =>
      reel(status(seen, 'complete', processing, ...how));
    expect(beside('in_progress')).toStrictEqual(NOT_YET);
    expect(beside('complete')).toStrictEqual(UNCLEAR);
    expect(beside('completed')).toStrictEqual(UNCLEAR);
    expect(beside()).toStrictEqual(UNCLEAR);
    expect(beside('not_started')).toStrictEqual(ends);
  });

  it('takes a post_id as another id of the same post', () => {
    const seen = (more: object) =>
      reel(status('ready', 'complete', 'complete', 'complete', 'published', more));
    expect(seen({ post_id: '9001' })).toStrictEqual(is({ ...PUBLISHED, otherIds: ['9001'] }));
    expect(seen({ post_id: '3001_9001' })).toStrictEqual(
      is({ ...PUBLISHED, otherIds: ['3001_9001'] }),
    );
    for (const post_id of ['8001', 8001, '3001', 3001, 'x', null]) {
      expect(seen({ post_id })).toStrictEqual(is(PUBLISHED));
    }
  });

  it('of another video is unclear', () => {
    for (const how of [
      ['ready', 'complete', 'complete', 'complete', 'published'],
      ['expired', 'complete', 'complete', 'not_started', undefined],
      ['ready', 'complete', 'complete', 'not_started', undefined],
    ] as [string, string, string, string, string | undefined][]) {
      for (const id of ['8002', '3001', 'x', null]) {
        expect(reel(status(...how, { id }))).toStrictEqual(UNCLEAR);
      }
      expect(reel(status(...how, { id: 8001 })).ok).toBe(true);
    }
  });

  it.each(NOTHING)('%s is unclear', (_name, answer) => {
    expect(reel(answer)).toStrictEqual(UNCLEAR);
    expect(reel(answer, SENT, null, { ...REEL, externalId: 'p' })).toStrictEqual(UNCLEAR);
  });

  it.each(ERRORS)('an error %s stays an error', (_name, answer, kind, code) => {
    expect(reel(answer)).toStrictEqual(failed(kind as 'refused', code));
  });
});

describe('a publishing whose answer was lost', () => {
  const FEED = `GET /3001/feed?fields=${FIELDS}&limit=50`;
  const STATE = 'GET /8001?fields=status, account 3001';
  const link = { url: 'https://example.com/l/k7Qz', title: null };
  const words = plan({ sentAt: null, now: NOW, link });
  const pictured = plan({
    sentAt: null,
    now: NOW,
    media: [mediaOf(), mediaOf({ mediaId: 'm2' })],
  });
  const film = plan({ sentAt: null, now: NOW, media: [video()] });
  const photos = [json(200, { id: '7001' }), json(200, { id: '7002' })];
  const begun = [
    json(200, { video_id: '8001', upload_url: 'https://rupload.facebook.com/v/8001' }),
    json(200, { success: true }),
    status('upload_complete', 'complete', 'not_started', 'not_started'),
  ];
  const REEL_CALLS = [
    'POST /3001/video_reels, start',
    'POST /v/8001',
    STATE,
    'POST /3001/video_reels, finish',
  ];
  const hand = item('3001_8', 30, { message: 'By hand' });
  const old = item('3001_1', -9_000, { message: 'Open on Saturday.' });
  const ids = (said: ReturnType<typeof lost>['said']) =>
    said.map((one) =>
      one.ok && one.value.state === 'candidates'
        ? one.value.posts.map((p) => `${p.externalId} ${p.text} ${p.link} ${p.ours}`)
        : one,
    );

  it('words, done: found by the code on the second page', () => {
    const made = item('3001_9', 2, {
      message: 'Open on Saturday.',
      application: { id: '5001' },
      attachments: { data: [{ unshimmed_url: link.url }] },
    });
    const { calls, said } = lost(
      facebook,
      words,
      [],
      [page([hand], 'c1'), page([made, old], 'c2')],
    );
    expect(calls).toStrictEqual(['POST /3001/feed', FEED, `${FEED}&after=c1`]);
    expect(ids(said)).toStrictEqual([
      ['3001_8 By hand null null'],
      [
        '3001_9 Open on Saturday. https://example.com/l/k7Qz true',
        '3001_1 Open on Saturday. null null',
      ],
    ]);
  });

  it('words, not done: four looks, none of them says that it is there or that it is not', () => {
    const { calls, said } = lost(
      facebook,
      words,
      [],
      [page([hand, old], 'c1'), errorAnswer(200), page([]), page([hand])],
    );
    expect(calls).toStrictEqual(['POST /3001/feed', FEED, FEED, FEED, FEED]);
    expect(ids(said)).toStrictEqual([
      ['3001_8 By hand null null', '3001_1 Open on Saturday. null null'],
      failed('refused', 'no_right'),
      [],
      ['3001_8 By hand null null'],
    ]);
  });

  it('pictures, done and not done', () => {
    const made = item('3001_9', 2, { message: 'Open on Saturday.', application: { id: '5001' } });
    const sent = ['POST /3001/photos', 'POST /3001/photos', 'POST /3001/feed'];
    const done = lost(facebook, pictured, photos, [page([made])]);
    expect(done.calls).toStrictEqual([...sent, FEED]);
    expect(ids(done.said)).toStrictEqual([['3001_9 Open on Saturday. null true']]);
    // The uploaded pictures are listed, and nobody sees them.
    const unseen = { ...made, id: '3001_7001', is_published: false };
    const not = lost(facebook, pictured, photos, [page([unseen, old])]);
    expect(not.calls).toStrictEqual([...sent, FEED]);
    expect(ids(not.said)).toStrictEqual([['3001_1 Open on Saturday. null null']]);
  });

  it('a publishing that was answered: the wire takes the readers of its form', () => {
    const published = status('ready', 'complete', 'complete', 'complete', 'published');
    const w = walk(facebook, film, [...begun, json(200, { success: true }), published]);
    expect(w.published).toStrictEqual({ state: 'accepted', externalId: '8001' });
    expect(w.look).toStrictEqual(PUBLISHED);
    const made = item('3001_9', 2);
    const said = walk(facebook, pictured, [...photos, json(200, { id: '3001_9' }), page([made])]);
    expect(said.published).toMatchObject({ state: 'published', externalId: '3001_9' });
    expect(said.look).toMatchObject({ state: 'candidates', posts: [{ externalId: '3001_9' }] });
  });

  it('a Reel, done and not done', () => {
    const published = status('ready', 'complete', 'complete', 'complete', 'published');
    const done = lost(facebook, film, begun, [published]);
    expect(done.calls).toStrictEqual([...REEL_CALLS, STATE]);
    expect(done.said).toStrictEqual([is(PUBLISHED)]);
    const waiting = status('ready', 'complete', 'complete', 'not_started');
    const not = lost(facebook, film, begun, [waiting, waiting]);
    expect(not.calls).toStrictEqual([...REEL_CALLS, STATE, STATE]);
    expect(not.said).toStrictEqual([is({ state: 'not_public' }), is({ state: 'not_public' })]);
  });

  it('a Reel seen expired while it is published: one start, one finish', () => {
    const { calls, said } = lost(facebook, film, begun, [
      status('expired', 'complete', 'complete', 'in_progress'),
      status('ready', 'complete', 'complete', 'complete', 'published'),
    ]);
    expect(said).toStrictEqual([NOT_YET, is(PUBLISHED)]);
    expect(calls).toStrictEqual([...REEL_CALLS, STATE, STATE]);
    expect(calls.filter((c) => c.endsWith('start'))).toHaveLength(1);
    expect(calls.filter((c) => c.endsWith('finish'))).toHaveLength(1);
  });
});
