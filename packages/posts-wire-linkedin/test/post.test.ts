// @vitest-environment node
// Each form of a post from the plan to `accepted`: the exact calls, headers and bodies.
import type { PostWire, Prepared, SendPlan, WireRequest, WireResponse } from '@erp/posts';
import { describe, expect, it } from 'vitest';
import type { Sample } from '../../posts/test/walk/frame.ts';
import { bare, json, mediaOf, planOf, walk } from '../../posts/test/walk/run.ts';
import { accountOf } from '../src/account-of.ts';
import { HOST, UPLOAD_HOST } from '../src/constants.ts';
import { errorOf, failed } from '../src/errors.ts';
import { fromLittle } from '../src/little.ts';
import { prepare, readPrepare } from '../src/picture.ts';
import { publish, readPublish } from '../src/post.ts';
import { get, value } from '../src/request.ts';

const ACCOUNT = '1000001';
const ORG = `urn:li:organization:${ACCOUNT}`;
const POST = 'urn:li:share:7000000000000000001';
const TOKEN = 'Bearer {{secret:oauthAccessToken}}';
const image = (n: number) => `urn:li:image:P${n}`;
const address = (n: number) =>
  `https://www.linkedin.com/dms-uploads/P${n}/uploaded-image/0?ut=x${n}`;

// Looks come with a later step: here every look is a valid request whose answer says nothing.
const wire: Sample & Pick<PostWire, 'uploadHosts'> = {
  network: 'linkedin',
  hosts: [HOST],
  uploadHosts: [UPLOAD_HOST],
  errorOf,
  accountOf,
  prepare,
  readPrepare,
  publish,
  readPublish,
  look: (t) => get(['rest', 'posts', value(t.externalId ?? POST)], {}, t.account.externalId),
  readLook: () => failed('unclear', 'unclear'),
};

const plan = (more: Partial<SendPlan> = {}) => planOf(ACCOUNT, more);
const pictures = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    mediaOf({ mediaId: `m${i + 1}`, alt: `Picture ${i + 1}`, bytes: 1000 + i }),
  );
const link = { url: 'https://example.com/a?b=1&c=ref_(2)', title: 'Our "new" page_1' };

const startedAt = (n: number, expires?: number) =>
  json(200, {
    value: {
      uploadUrl: address(n),
      image: image(n),
      ...(expires === undefined ? {} : { uploadUrlExpiresAt: expires }),
    },
  });
const statuses = (count: number, status = 'AVAILABLE') =>
  json(200, {
    results: Object.fromEntries(
      Array.from({ length: count }, (_, i) => [image(i + 1), { id: image(i + 1), status }]),
    ),
  });
const posted = () => bare(201, { 'x-restli-id': POST });
/** Every answer of a post with `count` pictures, then the 201. */
const answers = (count: number): WireResponse[] => [
  ...Array.from({ length: count }, (_, i) => [startedAt(i + 1), bare(201)]).flat(),
  ...(count === 0 ? [] : [statuses(count)]),
  posted(),
];
const START = 'POST /rest/images?action=initializeUpload';
const uploadCall = (i: number) =>
  `PUT /dms-uploads/P${i + 1}/uploaded-image/0?ut=x${i + 1}, upload image.${i}`;
const statusCall = (count: number) =>
  `GET /rest/images?ids=List(${Array.from({ length: count }, (_, i) =>
    encodeURIComponent(image(i + 1)),
  ).join(',')}), account ${ACCOUNT}`;
const LOOK = `GET /rest/posts/${encodeURIComponent(POST)}, account ${ACCOUNT}`;

const body = (r: WireRequest) => JSON.parse(r.body as string);
const envelope = {
  author: ORG,
  commentary: 'Hello',
  visibility: 'PUBLIC',
  distribution: {
    feedDistribution: 'MAIN_FEED',
    targetEntities: [],
    thirdPartyDistributionChannels: [],
  },
  lifecycleState: 'PUBLISHED',
  isReshareDisabledByAuthor: false,
};
const HEADERS = {
  authorization: TOKEN,
  'linkedin-version': '202611',
  'x-restli-protocol-version': '2.0.0',
};
const JSON_HEADERS = { ...HEADERS, 'content-type': 'application/json' };

/** Goes the way of `prepare` and returns every request and the last `done`. */
function prepareAll(t: SendPlan, told: readonly WireResponse[], from = EMPTY) {
  let done = from;
  const requests: WireRequest[] = [];
  for (const answer of told) {
    const r = prepare(t, done);
    if (r === null) break;
    requests.push(r);
    const said = readPrepare(answer, t, done);
    if (!said.ok) throw new Error(said.error.code);
    if (said.value.kind === 'prepared') done = said.value;
  }
  return { requests, done };
}
const EMPTY: Prepared = {
  kind: 'prepared',
  values: {},
  draftId: null,
  addresses: {},
  keptUntil: null,
};

function freeze<T>(x: T): T {
  if (typeof x === 'object' && x !== null) {
    for (const inner of Object.values(x)) freeze(inner);
    Object.freeze(x);
  }
  return x;
}

describe('each form goes to accepted', () => {
  it.each([
    ['words', plan(), 0, [], {}],
    [
      'words with a link',
      plan({ link }),
      0,
      [],
      { article: { source: link.url, title: link.title } },
    ],
    [
      'an article with our own picture',
      plan({ link, media: pictures(1) }),
      1,
      [START, uploadCall(0), statusCall(1)],
      {
        article: {
          source: link.url,
          title: link.title,
          thumbnail: image(1),
          thumbnailAltText: 'Picture 1',
        },
      },
    ],
    [
      'one picture',
      plan({ media: pictures(1) }),
      1,
      [START, uploadCall(0), statusCall(1)],
      { media: { id: image(1), altText: 'Picture 1' } },
    ],
    [
      'two pictures',
      plan({ media: pictures(2) }),
      2,
      [START, uploadCall(0), START, uploadCall(1), statusCall(2)],
      {
        multiImage: {
          images: [
            { id: image(1), altText: 'Picture 1' },
            { id: image(2), altText: 'Picture 2' },
          ],
        },
      },
    ],
  ] as const)('%s', (_name, t, count, before, content) => {
    const w = walk(wire, t, answers(count));
    expect(w.calls).toStrictEqual([...before, 'POST /rest/posts']);
    expect(w.published).toStrictEqual({ state: 'accepted', externalId: POST });
    const last = publish(t, w.done, 'attempt-1');
    expect(last.url).toBe('https://api.linkedin.com/rest/posts');
    expect(last.headers).toStrictEqual(JSON_HEADERS);
    expect(last.secrets).toStrictEqual(['oauthAccessToken']);
    expect(last.account).toBeUndefined();
    expect(accountOf(last)).toBe(ACCOUNT);
    expect(body(last)).toStrictEqual({
      ...envelope,
      ...(Object.keys(content).length === 0 ? {} : { content }),
    });
    expect(prepare(t, w.done)).toBeNull();
  });

  it('asks for a look by the id after the 201', () => {
    const w = walk(wire, plan(), [posted(), bare(500)]);
    expect(w.calls).toStrictEqual(['POST /rest/posts', LOOK]);
    expect(w.last).toStrictEqual(failed('unclear', 'unclear'));
  });

  it('writes the start, the upload and the question exactly', () => {
    const t = plan({ media: pictures(2) });
    const { requests } = prepareAll(t, answers(2));
    const [start, put, , , question] = requests as WireRequest[];
    expect(start).toStrictEqual({
      method: 'POST',
      url: 'https://api.linkedin.com/rest/images?action=initializeUpload',
      headers: JSON_HEADERS,
      body: JSON.stringify({ initializeUploadRequest: { owner: ORG } }),
      secrets: ['oauthAccessToken'],
    });
    expect(put).toStrictEqual({
      method: 'PUT',
      url: address(1),
      headers: { authorization: TOKEN },
      bodyOf: { mediaId: 'm1', from: 0, to: 1000 },
      secrets: ['oauthAccessToken'],
      maxRequestBytes: 6_291_456,
      uploadOf: 'image.0',
    });
    expect(question).toStrictEqual({
      method: 'GET',
      url: `https://api.linkedin.com/rest/images?ids=List(${encodeURIComponent(image(1))},${encodeURIComponent(image(2))})`,
      headers: { ...HEADERS, 'x-restli-method': 'BATCH_GET' },
      secrets: ['oauthAccessToken'],
      account: ACCOUNT,
    });
  });

  it('leaves out an empty alternative text and only that', () => {
    const media = [mediaOf({ alt: '' }), mediaOf({ mediaId: 'm2', alt: ' ' })];
    const two = plan({ media });
    const w = walk(wire, two, answers(2));
    expect(body(publish(two, w.done, 'k')).content.multiImage.images).toStrictEqual([
      { id: image(1) },
      { id: image(2), altText: ' ' },
    ]);
    const one = plan({ link, media: [mediaOf({ alt: '' })] });
    const article = body(publish(one, walk(wire, one, answers(1)).done, 'k')).content.article;
    expect(article).toStrictEqual({ source: link.url, title: link.title, thumbnail: image(1) });
  });
});

describe('ten pictures', () => {
  const t = freeze(plan({ media: pictures(10) }));
  const all = answers(10);

  it('are 22 calls', () => {
    expect(walk(wire, t, all).calls).toHaveLength(22);
  });

  it('go on from `done` alone after any call, and upload nothing twice', () => {
    const whole = prepareAll(t, all);
    expect(whole.requests).toHaveLength(21);
    for (let stop = 0; stop <= 21; stop += 1) {
      const first = prepareAll(t, all.slice(0, stop));
      const stored = freeze(JSON.parse(JSON.stringify(first.done)) as Prepared);
      const rest = prepareAll(t, all.slice(stop, 21), stored);
      expect([...first.requests, ...rest.requests]).toStrictEqual(whole.requests);
      expect(publish(t, rest.done, 'k').body).toStrictEqual(publish(t, whole.done, 'k').body);
    }
    const uploads = whole.requests.flatMap((r) => (r.bodyOf ? [r.bodyOf.mediaId] : []));
    expect(uploads).toStrictEqual(t.media.map((m) => m.mediaId));
  });

  it('give the same bytes for the same input', () => {
    const { done } = prepareAll(t, all);
    expect(publish(freeze(t), freeze(done), 'a')).toStrictEqual(publish(t, done, 'b'));
  });
});

describe('how long an upload is kept', () => {
  const t = plan({ media: pictures(2) });
  const DAY_LATER = '2027-01-05T08:00:00.000Z';
  const kept = (first?: number, second?: number) =>
    prepareAll(t, [startedAt(1, first), bare(201), startedAt(2, second), bare(201)]).done.keptUntil;
  const at = (iso: string) => Date.parse(iso);

  it('is the earliest end that LinkedIn told, and stays', () => {
    const early = at('2027-01-04T09:00:00.000Z');
    const late = at('2027-01-04T11:00:00.000Z');
    expect(kept(early, late)).toBe('2027-01-04T09:00:00.000Z');
    expect(kept(late, early)).toBe('2027-01-04T09:00:00.000Z');
  });

  it('is a day where none can be read', () => {
    expect(kept()).toBe(DAY_LATER);
    expect(kept(0)).toBe(DAY_LATER);
    expect(kept(at('2027-01-04T09:00:00.000Z'))).toBe('2027-01-04T09:00:00.000Z');
  });
});

describe('the state of the pictures', () => {
  const t = plan({ media: pictures(3) });
  const done = prepareAll(t, answers(3).slice(0, 6)).done;
  const ask = (states: readonly (string | undefined)[], more: object = {}) =>
    readPrepare(
      json(200, {
        results: Object.fromEntries(
          states.flatMap((status, i) =>
            status === undefined ? [] : [[image(i + 1), { id: image(i + 1), status }]],
          ),
        ),
        ...more,
      }),
      t,
      done,
    );
  const unclear = {
    ok: false,
    error: { class: 'unclear', code: 'strange_answer', retryAfterMs: null },
  };

  it('waits for one that is not there yet', () => {
    const wait = { ok: true, value: { kind: 'wait', ms: 5000, most: 24 } };
    expect(ask(['AVAILABLE', 'PROCESSING', 'AVAILABLE'])).toStrictEqual(wait);
    expect(ask(['AVAILABLE', 'AVAILABLE', 'WAITING_UPLOAD'])).toStrictEqual(wait);
  });

  it('refuses one that failed', () => {
    expect(ask(['AVAILABLE', 'PROCESSING', 'PROCESSING_FAILED'])).toStrictEqual(
      failed('refused', 'media'),
    );
  });

  it('is unclear about one that is missing, in errors, another or unnamed', () => {
    expect(ask(['AVAILABLE', 'AVAILABLE', undefined])).toStrictEqual(unclear);
    expect(ask(['AVAILABLE', 'DONE', 'PROCESSING_FAILED'])).toStrictEqual(unclear);
    const all = ['AVAILABLE', 'AVAILABLE', 'AVAILABLE'];
    expect(ask(all, { errors: { [image(2)]: { status: 500 } } })).toStrictEqual(unclear);
    const other = json(200, {
      results: Object.fromEntries(
        [1, 2, 3].map((n) => [image(n), { id: image(1), status: 'AVAILABLE' }]),
      ),
    });
    expect(readPrepare(other, t, done)).toStrictEqual(unclear);
  });
});

describe('an answer that is no success leaves `done` as it was', () => {
  const t = freeze(plan({ media: pictures(1) }));
  const uploading = freeze(prepareAll(t, [startedAt(1)]).done);

  it.each([
    ['401 without a body', bare(401), 'unclear', 'unclear'],
    ['401 readable', json(401, { status: 401, message: 'Expired' }), 'sign_in', 'signed_out'],
    ['200', bare(200), 'unclear', 'unclear'],
    ['500', bare(500), 'unclear', 'unclear'],
  ] as const)('an upload answered by %s', (_name, answer, kind, code) => {
    expect(readPrepare(answer, t, uploading)).toStrictEqual(failed(kind, code));
    expect(prepare(t, uploading)?.url).toBe(address(1));
  });

  it.each([
    'https://uploads.example.invalid/dms-uploads/a',
    'http://www.linkedin.com/dms-uploads/a',
    'https://user@www.linkedin.com/dms-uploads/a',
    'https://www.linkedin.com:443/dms-uploads/a',
    'https://www.linkedin.com:8443/dms-uploads/a',
    'https://www.linkedin.com.example.com/dms-uploads/a',
    'https://api.linkedin.com/dms-uploads/a',
    'https://www.linkedin.com/dms-uploads/',
    'https://www.linkedin.com/other/a',
    'https://www.linkedin.com/dms-uploads/../oauth/a',
    'https://www.linkedin.com/dms-uploads/%2e%2e/a',
    'https://www.linkedin.com/dms-uploads/a#b',
    'https://www.linkedin.com/dms-uploads/a b',
    'https://www.linkedin.com/dms-uploads/a\\b',
    'https://www.linkedin.com/dms-uploads/ä',
    'https://www.linkedin.com/dms-uploads/{{secret:clientId}}',
    `https://www.linkedin.com/dms-uploads/${'a'.repeat(8000)}`,
  ])('a start with the address %s', (url) => {
    const answer = json(200, { value: { uploadUrl: url, image: image(1) } });
    expect(readPrepare(answer, t, EMPTY)).toStrictEqual(failed('unclear', 'strange_address'));
  });

  it.each([
    ['no address', { image: image(1) }],
    ['an empty address', { image: image(1), uploadUrl: '' }],
    ['an id of another kind', { image: 'urn:li:video:x', uploadUrl: address(1) }],
  ])('a start with %s', (_name, value) => {
    expect(readPrepare(json(200, { value }), t, EMPTY)).toStrictEqual(failed('unclear', 'unclear'));
  });

  // Two statuses that mean something else to the post itself: the start and the question are known by name.
  const started = startedAt(1);
  const asking = freeze(prepareAll(t, [started, bare(201)]).done);
  const readable = (status: number) => json(status, { status, message: 'Something' });
  it.each([
    ['a start', '201', { ...started, status: 201 }, EMPTY, 'unclear', 'unclear'],
    ['a start', '404', readable(404), EMPTY, 'refused', 'no_right'],
    ['a start', '422', readable(422), EMPTY, 'refused', 'invalid'],
    ['the question', '206', { ...statuses(1), status: 206 }, asking, 'unclear', 'unclear'],
    ['the question', '404', readable(404), asking, 'not_found', 'upload_gone'],
    ['the question', '422', readable(422), asking, 'refused', 'invalid'],
  ] as const)('%s answered by %s', (_what, _status, answer, done, kind, code) => {
    expect(readPrepare(answer, t, done)).toStrictEqual(failed(kind, code));
  });

  it('a second start with the picture of the first one: the post would show that one twice', () => {
    const two = plan({ media: pictures(2) });
    const { done } = prepareAll(two, [startedAt(1), bare(201)]);
    expect(readPrepare(startedAt(1), two, done)).toStrictEqual(failed('unclear', 'strange_answer'));
    expect(readPrepare(startedAt(2), two, done).ok).toBe(true);
  });

  it('keeps the address in `url` alone', () => {
    const put = prepare(t, uploading) as WireRequest;
    const { url, ...others } = put;
    expect(url).toBe(address(1));
    expect(JSON.stringify(others)).not.toContain('ut=x1');
  });

  it('is read without a throw for a plan no request was made with', () => {
    const video = plan({ media: [mediaOf({ kind: 'video', format: 'mp4' })] });
    expect(readPrepare(startedAt(1), video, EMPTY)).toStrictEqual(failed('unclear', 'unclear'));
    expect(readPrepare(startedAt(1), plan(), EMPTY)).toStrictEqual(failed('unclear', 'unclear'));
  });
});

describe('the 201', () => {
  const read = (r: WireResponse) => readPublish(r, plan(), EMPTY);
  it('takes a share and a ugcPost', () => {
    for (const id of [POST, 'urn:li:ugcPost:5']) {
      expect(read(bare(201, { 'x-restli-id': id }))).toStrictEqual({
        ok: true,
        value: { state: 'accepted', externalId: id },
      });
    }
  });

  it.each([
    bare(201),
    bare(201, { 'x-restli-id': 'urn:li:activity:1' }),
    bare(201, { 'x-restli-id': encodeURIComponent(POST) }),
    bare(200, { 'x-restli-id': POST }),
    bare(204, { 'x-restli-id': POST }),
  ])('is unclear without it: %#', (answer) => {
    expect(read(answer)).toStrictEqual(failed('unclear', 'unclear'));
  });
});

describe('what a builder refuses', () => {
  const t = (more: Partial<SendPlan>) => () => prepare(plan(more), EMPTY);
  it.each([
    ['a video', { media: [mediaOf({ kind: 'video', format: 'mp4' })] }],
    ['a png', { media: [mediaOf({ format: 'png' })] }],
    ['eleven pictures', { media: pictures(11) }],
    ['two pictures with a link', { link, media: pictures(2) }],
    ['an empty file', { media: [mediaOf({ bytes: 0 })] }],
    ['a file too large for one request', { media: [mediaOf({ bytes: 6_291_457 })] }],
  ] as const)('%s', (_name, more) => {
    expect(t(more)).toThrow(TypeError);
  });

  it('a link without a title', () => {
    for (const title of [null, '']) {
      const bare = plan({ link: { url: link.url, title } });
      expect(() => publish(bare, EMPTY, 'k')).toThrow(TypeError);
    }
  });

  it('a post whose pictures are not ready', () => {
    const one = plan({ media: pictures(1) });
    const { done } = prepareAll(one, [startedAt(1), bare(201)]);
    expect(() => publish(one, done, 'k')).toThrow(TypeError);
    expect(() => publish(one, { ...EMPTY, values: { ready: '1' } }, 'k')).toThrow(TypeError);
  });

  it('a text with half a character, without quoting it', () => {
    expect(() => publish(plan({ text: 'secret \ud800' }), EMPTY, 'k')).toThrow(
      /^a text holds half/,
    );
  });
});

describe('the words', () => {
  it('arrive as written, escaped', () => {
    const text =
      'He said "no" \'x\'\r\nשלום (ok) {{secret:oauthAccessToken}} @[a](urn:li:person:1) #t';
    const sent = body(publish(plan({ text }), EMPTY, 'k')).commentary as string;
    expect(sent).toContain('\\{\\{secret:oauthAccessToken\\}\\}');
    expect(sent).toContain('\\@\\[a\\]\\(urn:li:person:1\\) {hashtag|\\#|t}');
    expect(fromLittle(sent)).toBe(text);
  });

  it('are not counted or cut, nor is a title or an alternative text', () => {
    const long = 'x'.repeat(5000);
    const t = plan({ text: long, link: { url: link.url, title: long }, media: pictures(1) });
    const media = [mediaOf({ alt: long })];
    const done = prepareAll({ ...t, media }, answers(1).slice(0, 3)).done;
    const made = body(publish({ ...t, media }, done, 'k'));
    expect(made.commentary).toBe(long);
    expect(made.content.article.title).toBe(long);
    expect(made.content.article.thumbnailAltText).toBe(long);
  });
});
