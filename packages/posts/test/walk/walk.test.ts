// @vitest-environment node
// The seven networks walked through the types, with written answers; and what no reader may believe.
import { describe, expect, it } from 'vitest';
import type { WireRequest as AdsRequest } from '../../../ads-wire-linkedin/src/wire.ts';
import type {
  FoundAccount,
  SendPlan,
  WirePage,
  WireRequest,
  WireResponse,
} from '../../src/wire.ts';
import type { Sample } from './frame.ts';
import { google } from './google.ts';
import { linkedin } from './linkedin.ts';
import { facebook, instagram } from './meta.ts';
import { tiktok, x, youtube } from './others.ts';
import { bare, json, mediaOf, planOf, walk } from './run.ts';

const film = mediaOf({
  kind: 'video',
  format: 'mp4',
  width: 1080,
  height: 1920,
  seconds: 20,
  bytes: 11_000_000,
});
const place = planOf('locations/2', {
  account: { ...planOf('locations/2').account, parentExternalId: 'accounts/1' },
  media: [mediaOf()],
  link: { url: 'https://ours.example/a', title: null },
});
const article = planOf('77', {
  text: 'New (and good)',
  link: { url: 'https://ours.example/a', title: 'Our title' },
  media: [mediaOf()],
});

interface Case {
  name: string;
  wire: Sample;
  plan: SendPlan;
  told: WireResponse[];
  calls: string[];
}
const cases: Case[] = [
  {
    name: 'instagram, a row of two, found in two looks',
    wire: instagram,
    plan: planOf('17', { media: [mediaOf(), mediaOf({ mediaId: 'm2' })] }),
    told: [
      json(200, { id: 'c1' }),
      json(200, { id: 'c2' }),
      json(200, { id: 'c3' }),
      json(200, { status_code: 'IN_PROGRESS' }),
      json(200, { status_code: 'FINISHED' }),
      json(200, { id: 'p1' }),
      json(200, { status_code: 'PUBLISHED' }),
      json(200, { data: [{ id: 'p1', caption: 'Hello', permalink: 'https://i/p1' }] }),
    ],
    calls: [
      'POST /v27.0/17/media',
      'POST /v27.0/17/media',
      'POST /v27.0/17/media',
      'GET /v27.0/c3?fields=status_code, account 17',
      'GET /v27.0/c3?fields=status_code, account 17',
      'POST /v27.0/17/media_publish',
      'GET /v27.0/c3?fields=status_code, account 17',
      'GET /v27.0/17/media?fields=id,caption,permalink,timestamp',
    ],
  },
  {
    name: 'facebook, two photos, then the post',
    wire: facebook,
    plan: planOf('5', { media: [mediaOf(), mediaOf({ mediaId: 'm2' })] }),
    told: [
      json(200, { id: 'f1' }),
      json(200, { id: 'f2' }),
      json(200, { id: '5_9' }),
      json(200, { data: [] }),
    ],
    calls: [
      'POST /v27.0/5/photos',
      'POST /v27.0/5/photos',
      'POST /v27.0/5/feed',
      'GET /v27.0/5/feed?fields=id,message,created_time,application',
    ],
  },
  {
    name: 'facebook, a Reel',
    wire: facebook,
    plan: planOf('5', { media: [film] }),
    told: [
      json(200, {
        video_id: 'v1',
        upload_url: 'https://rupload.facebook.com/video-upload/v27.0/v1',
      }),
      json(200, { success: true }),
      json(200, { success: true }),
      json(200, { status: { publishing_phase: { status: 'in_progress' } } }),
      json(200, { status: { publishing_phase: { status: 'complete' } } }),
    ],
    calls: [
      'POST /v27.0/5/video_reels',
      'POST /video-upload/v27.0/v1, upload reel',
      'POST /v27.0/5/video_reels',
      'GET /v27.0/v1?fields=status, account 5',
      'GET /v27.0/v1?fields=status, account 5',
    ],
  },
  {
    name: 'linkedin, an article with our picture, asked for by its id',
    wire: linkedin,
    plan: article,
    told: [
      json(200, {
        value: { image: 'urn:li:image:i', uploadUrl: 'https://www.linkedin.com/dms-uploads/i' },
      }),
      bare(201),
      bare(201, { 'x-restli-id': 'urn:li:share:8' }),
      json(200, { id: 'urn:li:share:8', lifecycleState: 'PUBLISH_REQUESTED' }),
      json(200, { id: 'urn:li:share:8', lifecycleState: 'PUBLISHED' }),
    ],
    calls: [
      'POST /rest/images?action=initializeUpload',
      'PUT /dms-uploads/i, upload image',
      'POST /rest/posts',
      'GET /rest/posts/urn%3Ali%3Ashare%3A8?viewContext=AUTHOR, account 77',
      'GET /rest/posts/urn%3Ali%3Ashare%3A8?viewContext=AUTHOR, account 77',
    ],
  },
  {
    name: 'google, one request by address, taken and later live',
    wire: google,
    plan: place,
    told: [
      json(200, { name: 'accounts/1/locations/2/localPosts/3', state: 'PROCESSING' }),
      json(200, {
        name: 'accounts/1/locations/2/localPosts/3',
        state: 'LIVE',
        searchUrl: 'https://g/3',
      }),
    ],
    calls: [
      'POST /v4/accounts/1/locations/2/localPosts',
      'GET /v4/accounts/1/locations/2/localPosts/3',
    ],
  },
  {
    name: 'youtube, a video in three parts, private, then public',
    wire: youtube,
    plan: planOf('yt', { media: [film], title: 'A film' }),
    told: [
      bare(200, { location: 'https://www.googleapis.com/upload/session' }),
      bare(308, { range: 'bytes=0-4980735' }),
      bare(308, { range: 'bytes=0-9961471' }),
      json(200, { id: 'v' }),
      json(200, { id: 'v', status: { privacyStatus: 'public' } }),
      json(200, { items: [{ status: { privacyStatus: 'public' } }] }),
    ],
    calls: [
      'POST /upload/youtube/v3/videos?uploadType=resumable&part=snippet,status, account yt',
      'PUT /upload/session, upload video',
      'PUT /upload/session, upload video',
      'PUT /upload/session, upload video',
      'PUT /youtube/v3/videos?part=status, account yt',
      'GET /youtube/v3/videos?part=status&id=v, account yt',
    ],
  },
  {
    name: 'tiktok, the last part is the publishing',
    wire: tiktok,
    plan: planOf('tt', { media: [film], options: { visibility: 'SELF_ONLY' } }),
    told: [
      json(200, {
        data: { publish_id: 'q', upload_url: 'https://open-upload.tiktokapis.com/u' },
        error: { code: 'ok' },
      }),
      bare(206),
      bare(201),
      json(200, { data: { status: 'PROCESSING_UPLOAD' }, error: { code: 'ok' } }),
      json(200, { data: { status: 'PUBLISH_COMPLETE' }, error: { code: 'ok' } }),
    ],
    calls: [
      'POST /v2/post/publish/video/init/, account tt',
      'PUT /u, upload video',
      'PUT /u, upload video',
      'POST /v2/post/publish/status/fetch/, account tt',
      'POST /v2/post/publish/status/fetch/, account tt',
    ],
  },
  {
    name: 'x, a picture, the post with its key, the list',
    wire: x,
    plan: planOf('42', { media: [mediaOf()] }),
    told: [
      json(200, { data: { id: 'm' } }),
      json(201, { data: { id: '9' } }),
      json(200, { data: [{ id: '9', text: 'Hello https://t.co/a' }], meta: { result_count: 1 } }),
    ],
    calls: [
      'POST /2/media/upload, account 42',
      'POST /2/tweets, account 42',
      'GET /2/users/42/tweets?tweet.fields=created_at,entities',
    ],
  },
];

describe.each(cases)('$name', ({ wire, plan, told, calls }) => {
  it('makes these calls and ends without a failure', () => {
    const w = walk(wire, plan, told);
    expect(w.calls).toEqual(calls);
    expect(w.last.ok).toBe(true);
  });

  const bad: [string, WireResponse][] = [
    ['a 500', json(500, { error: 'x' })],
    ['a 503 without a body', bare(503)],
    ['a 408', bare(408)],
    ['a 302', bare(302, { location: 'https://elsewhere.example/' })],
    ['a 400 with a page', bare(400, {}, '<html>Bad request</html>')],
    ...[401, 404, 429].flatMap((status): [string, WireResponse][] => [
      [`a ${status} without a body`, bare(status, { 'retry-after': '60' })],
      [`a ${status} with a page`, bare(status, {}, '<html>Sorry</html>')],
    ]),
    ['a 200 without a body', bare(200)],
    ['a 200 with a page', bare(200, {}, '<html>Hello</html>')],
    ['a 200 with nothing in it', json(200, {})],
    ['a 200 with a list', json(200, [])],
    [
      'a state nobody knows',
      json(200, {
        id: 7,
        state: 'NEW',
        status_code: 'NEW',
        status: 'NEW',
        lifecycleState: 'NEW',
        data: { status: 'NEW' },
        items: [{ status: { privacyStatus: 'NEW' } }],
      }),
    ],
  ];
  it.each(bad)('believes nothing of %s, at any call', (_name, answer) => {
    for (const [at] of told.entries()) {
      const w = walk(wire, plan, [...told.slice(0, at), answer]);
      expect([at, w.last]).toMatchObject([at, { ok: false, error: { class: 'unclear' } }]);
    }
  });

  it('knows a dead sign-in and a full quota at every call', () => {
    for (const [at] of told.entries()) {
      const after = (answer: WireResponse) => walk(wire, plan, [...told.slice(0, at), answer]).last;
      expect(after(json(401, {}))).toMatchObject({ ok: false, error: { class: 'sign_in' } });
      expect(after(json(429, {}, { 'retry-after': '60' }))).toMatchObject({
        ok: false,
        error: { class: 'later', retryAfterMs: 60_000 },
      });
    }
  });
});

describe('a look', () => {
  it('says that a post stands there before its id is known', () => {
    const [row] = cases as [Case];
    const w = walk(row.wire, row.plan, [...row.told.slice(0, 7), json(200, { data: [] })]);
    expect(w).toMatchObject({ isPublic: true, look: { state: 'candidates', posts: [] } });
  });

  it.each([
    ['EXPIRED', { state: 'draft_gone' }],
    ['FINISHED', { state: 'not_public' }],
    ['ERROR', { state: 'refused', code: 'media' }],
  ])('of a container that is %s', (status_code, answer) => {
    const [row] = cases as [Case];
    const w = walk(row.wire, row.plan, [...row.told.slice(0, 6), json(200, { status_code })]);
    expect(w.look).toEqual(answer);
  });

  it('tells a public post in a list from one that failed or is under way', () => {
    const list = (state: string) => [
      {
        id: 'urn:li:share:1',
        lifecycleState: state,
        commentary: 'New \\(and good\\)',
        createdAt: 0,
      },
    ];
    const seen = (state: string) =>
      linkedin.readLook(
        json(200, { elements: list(state) }),
        article,
        walk(linkedin, article, []).done,
        null,
      );
    for (const [state, ours] of [
      ['PUBLISHED', 'public'],
      ['PUBLISH_REQUESTED', 'working'],
      ['PUBLISH_FAILED', 'refused'],
    ] as const) {
      expect(seen(state)).toMatchObject({
        ok: true,
        value: { posts: [{ state: ours, text: 'New (and good)' }], next: null },
      });
    }
    expect(seen('DRAFT')).toMatchObject({ ok: false, error: { class: 'unclear' } });
  });

  it('knows a post without its id at TikTok', () => {
    const w = walk(cases[6]?.wire as Sample, cases[6]?.plan as SendPlan, cases[6]?.told ?? []);
    expect(w.look).toEqual({ state: 'published', externalId: null, url: null });
  });
});

describe('the accounts of Google', () => {
  it('come from both accounts of the person, page by page', () => {
    const answers: [string, WireResponse][] = [
      ['/v1/accounts', json(200, { accounts: [{ name: 'accounts/1' }, { name: 'accounts/2' }] })],
      [
        '/v1/accounts/1/locations',
        json(200, { locations: [{ name: 'locations/a', title: 'A' }], nextPageToken: 'n' }),
      ],
      ['/v1/accounts/1/locations', json(200, { locations: [{ name: 'locations/b', title: 'B' }] })],
      ['/v1/accounts/2/locations', json(200, { locations: [{ name: 'locations/c', title: 'C' }] })],
    ];
    const found: FoundAccount[] = [];
    let page: string | null = null;
    for (const [path, answer] of answers) {
      expect(new URL(google.accounts(page).url).pathname).toBe(path);
      const said = google.readAccounts(answer, page);
      if (!said.ok) throw new Error(said.error.code);
      const { items, next }: WirePage<FoundAccount> = said.value;
      found.push(...items);
      page = next;
    }
    expect(page).toBeNull();
    expect(found.map((one) => [one.parentExternalId, one.externalId])).toEqual([
      ['accounts/1', 'locations/a'],
      ['accounts/1', 'locations/b'],
      ['accounts/2', 'locations/c'],
    ]);
  });
});

describe('a request', () => {
  it('that names two accounts is refused', () => {
    const r = instagram.publish(
      planOf('17'),
      walk(instagram, planOf('17', { media: [mediaOf()] }), []).done,
      'k',
    );
    expect(() => instagram.accountOf({ ...r, account: '18' })).toThrow(TypeError);
  });

  it('without the three members of posting is one of advertising', () => {
    const same = (r: Omit<WireRequest, 'bodyOf' | 'uploadOf' | 'account'>): AdsRequest => r;
    const {
      bodyOf: _a,
      uploadOf: _b,
      account: _c,
      ...r
    } = x.publish(planOf('42'), walk(x, planOf('42'), []).done, 'k');
    expect(same(r).headers['idempotency-key']).toBe('k');
  });
});
