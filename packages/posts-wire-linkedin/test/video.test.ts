// @vitest-environment node
// A video from the plan to `accepted`: the exact calls, the borders of the parts, and what a run that
// stopped or was refused keeps.
import type { PostWire, Prepared, SendPlan, WireRequest, WireResponse } from '@erp/posts';
import { describe, expect, it } from 'vitest';
import type { Sample } from '../../posts/test/walk/frame.ts';
import { bare, json, mediaOf, planOf, walk } from '../../posts/test/walk/run.ts';
import { accountOf } from '../src/account-of.ts';
import { HOST, UPLOAD_HOST } from '../src/constants.ts';
import { errorOf, failed } from '../src/errors.ts';
import { prepare, publish, readPrepare, readPublish } from '../src/post.ts';
import { get, value } from '../src/request.ts';

const ACCOUNT = '1000001';
const VIDEO = 'urn:li:video:V1';
const POST = 'urn:li:ugcPost:7000000000000000001';
const MB4 = 4_194_304;
const LARGEST = 26_214_400;
const address = (i: number) => `https://www.linkedin.com/dms-uploads/V1/uploadedVideo?sau=s${i}`;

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

const EMPTY: Prepared = {
  kind: 'prepared',
  values: {},
  draftId: null,
  addresses: {},
  keptUntil: null,
};
const film = (bytes: number, more: object = {}) =>
  mediaOf({ mediaId: 'film', kind: 'video', format: 'mp4', bytes, alt: 'A film', ...more });
const plan = (bytes = LARGEST, more: Partial<SendPlan> = {}) =>
  planOf(ACCOUNT, { media: [film(bytes)], ...more });

interface Instruction {
  uploadUrl?: unknown;
  firstByte?: unknown;
  lastByte?: unknown;
}
/** As LinkedIn divides a file: parts of 4,194,304 bytes, the last one to the end. */
const instructionsFor = (bytes: number): Instruction[] =>
  Array.from({ length: Math.ceil(bytes / MB4) }, (_, i) => ({
    uploadUrl: address(i),
    firstByte: i * MB4,
    lastByte: Math.min((i + 1) * MB4, bytes) - 1,
  }));
const startedWith = (instructions: unknown, more: object = {}) =>
  json(200, {
    value: { video: VIDEO, uploadToken: '', uploadInstructions: instructions, ...more },
  });
const tagged = (i: number) => bare(200, { etag: `"tag-${i}"` });
const state = (status: string, id = VIDEO) => json(200, { id, status });
const posted = () => bare(201, { 'x-restli-id': POST });
/** The answers of `prepare` for a file of `bytes` bytes, with these states of the video. */
const answers = (bytes: number, states: readonly string[] = ['AVAILABLE']): WireResponse[] => [
  startedWith(instructionsFor(bytes)),
  ...instructionsFor(bytes).map((_, i) => tagged(i)),
  bare(200),
  ...states.map((s) => state(s)),
];

/** Goes the way of `prepare`; a wait asks again with the same `done`. Stops when the answers end. */
function prepareAll(t: SendPlan, told: readonly WireResponse[], from: Prepared = EMPTY) {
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
const stored = (done: Prepared) => JSON.parse(JSON.stringify(done)) as Prepared;

const START = 'POST /rest/videos?action=initializeUpload';
const FINISH = `POST /rest/videos?action=finalizeUpload, account ${ACCOUNT}`;
const ASK = `GET /rest/videos/${encodeURIComponent(VIDEO)}, account ${ACCOUNT}`;
const partCall = (i: number) => `PUT /dms-uploads/V1/uploadedVideo?sau=s${i}, upload part.${i}`;
const HEADERS = {
  authorization: 'Bearer {{secret:oauthAccessToken}}',
  'linkedin-version': '202611',
  'x-restli-protocol-version': '2.0.0',
};
const JSON_HEADERS = { ...HEADERS, 'content-type': 'application/json' };

describe('the way of a video', () => {
  const t = plan(LARGEST, { title: 'Our film', text: 'Look' });
  const all = [...answers(LARGEST, ['PROCESSING', 'WAITING_UPLOAD', 'AVAILABLE']), posted()];

  it('goes to accepted with the exact calls', () => {
    const w = walk(wire, t, [...answers(LARGEST), posted()]);
    expect(w.calls).toStrictEqual([
      START,
      ...[0, 1, 2, 3, 4, 5, 6].map(partCall),
      FINISH,
      ASK,
      'POST /rest/posts',
    ]);
    expect(w.published).toStrictEqual({ state: 'accepted', externalId: POST });
    expect(prepare(t, w.done)).toBeNull();
  });

  it('asks once more for each time the video is not ready', () => {
    const { requests, done } = prepareAll(t, all.slice(0, -1));
    expect(requests).toHaveLength(12);
    expect(prepare(t, done)).toBeNull();
    expect(done.values.ready).toBe('1');
  });

  it('writes the start, a part, the finish, the question and the post exactly', () => {
    const { requests, done } = prepareAll(t, answers(LARGEST));
    const [start, first] = requests as WireRequest[];
    expect(start).toStrictEqual({
      method: 'POST',
      url: 'https://api.linkedin.com/rest/videos?action=initializeUpload',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        initializeUploadRequest: {
          owner: `urn:li:organization:${ACCOUNT}`,
          fileSizeBytes: LARGEST,
          uploadCaptions: false,
          uploadThumbnail: false,
        },
      }),
      secrets: ['oauthAccessToken'],
    });
    expect(first).toStrictEqual({
      method: 'PUT',
      url: address(0),
      headers: { 'content-type': 'application/octet-stream' },
      bodyOf: { mediaId: 'film', from: 0, to: MB4 },
      secrets: [],
      maxRequestBytes: MB4,
      uploadOf: 'part.0',
    });
    expect(requests[8]).toStrictEqual({
      method: 'POST',
      url: 'https://api.linkedin.com/rest/videos?action=finalizeUpload',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        finalizeUploadRequest: {
          video: VIDEO,
          uploadToken: '',
          uploadedPartIds: [0, 1, 2, 3, 4, 5, 6].map((i) => `tag-${i}`),
        },
      }),
      secrets: ['oauthAccessToken'],
      account: ACCOUNT,
    });
    expect(requests[9]).toStrictEqual({
      method: 'GET',
      url: `https://api.linkedin.com/rest/videos/${encodeURIComponent(VIDEO)}`,
      headers: HEADERS,
      secrets: ['oauthAccessToken'],
      account: ACCOUNT,
    });
    for (const r of requests.filter((x) => x.uploadOf === undefined)) {
      expect(accountOf(r)).toBe(ACCOUNT);
    }
    const last = publish(t, done, 'k');
    expect(JSON.parse(last.body as string).content).toStrictEqual({
      media: { id: VIDEO, altText: 'A film', title: 'Our film' },
    });
  });

  it('leaves out an empty alternative text and a title that is not set', () => {
    for (const title of [null, '']) {
      const bareFilm = planOf(ACCOUNT, { media: [film(5, { alt: '' })], title });
      const { done } = prepareAll(bareFilm, answers(5));
      const made = JSON.parse(publish(bareFilm, done, 'k').body as string);
      expect(made.content).toStrictEqual({ media: { id: VIDEO } });
    }
  });

  it('goes on from `done` alone after any call, and uploads no part twice', () => {
    const told = all.slice(0, -1);
    const whole = prepareAll(t, told);
    for (let stop = 0; stop <= told.length; stop += 1) {
      const first = prepareAll(t, told.slice(0, stop));
      const rest = prepareAll(t, told.slice(stop), stored(first.done));
      expect([...first.requests, ...rest.requests]).toStrictEqual(whole.requests);
      expect(publish(t, rest.done, 'k').body).toStrictEqual(publish(t, whole.done, 'k').body);
    }
    const parts = whole.requests.flatMap((r) => (r.uploadOf ? [r.uploadOf] : []));
    expect(parts).toStrictEqual([0, 1, 2, 3, 4, 5, 6].map((i) => `part.${i}`));
  });

  it('keeps the token and the address out of an upload, but for `url`', () => {
    const uploads = prepareAll(t, answers(LARGEST)).requests.filter((r) => r.uploadOf);
    expect(uploads).toHaveLength(7);
    for (const [i, r] of uploads.entries()) {
      const { url, ...others } = r;
      expect(url).toBe(address(i));
      expect(JSON.stringify(others)).not.toMatch(/sau=|authorization|oauthAccessToken|Bearer/i);
    }
  });
});

describe('the borders of the parts', () => {
  it.each([1, MB4 - 1, MB4, MB4 + 1, LARGEST])(
    'the parts of %d bytes side by side are the file',
    (bytes) => {
      const file = Buffer.alloc(bytes);
      for (let i = 0; i < bytes; i += 1) file[i] = (i * 31 + Math.floor(i / 65_521)) % 251;
      const { requests } = prepareAll(plan(bytes), answers(bytes));
      const sent = requests.flatMap((r) =>
        r.bodyOf ? [file.subarray(r.bodyOf.from, r.bodyOf.to)] : [],
      );
      expect(sent).toHaveLength(Math.ceil(bytes / MB4));
      expect(Buffer.concat(sent).equals(file)).toBe(true);
    },
  );

  const read = (bytes: number, instructions: unknown) =>
    readPrepare(startedWith(instructions), plan(bytes), EMPTY);

  it('ends at the file where LinkedIn names a last byte behind it', () => {
    const said = read(1_055_736, [{ uploadUrl: address(0), firstByte: 0, lastByte: MB4 - 1 }]);
    expect(said).toMatchObject({ ok: true, value: { values: { 'to.0': '1055736' } } });
  });

  const good = instructionsFor(3 * MB4) as [Instruction, Instruction, Instruction];
  const [a, b, c] = good;
  it.each([
    ['a gap', [a, { ...b, firstByte: MB4 + 1 }, c]],
    ['an overlap', [a, { ...b, firstByte: MB4 - 1 }, c]],
    ['another order', [b, a, c]],
    ['a missing part in the middle', [a, c]],
    ['a missing last part', [a, b]],
    ['a part too many', [...good, { ...c, firstByte: 3 * MB4, lastByte: 4 * MB4 - 1 }]],
    ['no beginning at 0', [{ ...a, firstByte: 1 }, b, c]],
    ['8 MB in one part', [{ ...a, lastByte: 2 * MB4 - 1 }, { ...c }]],
    ['one byte too many in a part', [{ ...a, lastByte: MB4 }, { ...b, firstByte: MB4 + 1 }, c]],
    ['a part that ends before it begins', [a, { ...b, lastByte: 5 }, c]],
    ['no part', []],
    ['no list', {}],
    ['no last byte', [a, b, { uploadUrl: address(2), firstByte: 2 * MB4 }]],
    ['an address that is no text', [a, b, { ...c, uploadUrl: 7 }]],
  ])('is unclear for %s', (_name, instructions) => {
    expect(read(3 * MB4, instructions)).toStrictEqual(failed('unclear', 'strange_answer'));
  });

  it('takes 64 parts and not one more', () => {
    const small = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ uploadUrl: address(i), firstByte: i, lastByte: i }));
    expect(read(64, small(64)).ok).toBe(true);
    expect(read(65, small(65))).toStrictEqual(failed('unclear', 'strange_answer'));
  });

  it('of 64, with the longest token and etags that are taken, can still be put together', () => {
    const instructions = Array.from({ length: 64 }, (_, i) => ({
      uploadUrl: address(i),
      firstByte: i,
      lastByte: i,
    }));
    const t = plan(64);
    // Signs that take the most bytes in the body of the finish, against letters.
    for (const sign of ['\u0001', '"', '\\', 'é', '\u{1F600}', 'x']) {
      const longest = (take: (count: number) => boolean) => {
        let [most, over] = [0, 8_001];
        while (over - most > 1) {
          const middle = Math.floor((most + over) / 2);
          if (take(middle)) most = middle;
          else over = middle;
        }
        return sign.repeat(most);
      };
      const start = (uploadToken: string) =>
        readPrepare(startedWith(instructions, { uploadToken }), t, EMPTY);
      const token = longest((n) => start(sign.repeat(n)).ok);
      const said = start(token);
      let done = said.ok ? (said.value as Prepared) : EMPTY;
      const etag = longest((n) => readPrepare(bare(200, { etag: sign.repeat(n) }), t, done).ok);
      expect(etag.length).toBeGreaterThan(300);
      for (let i = 0; i < 64; i += 1) {
        const sent = readPrepare(bare(200, { etag }), t, done);
        if (sent.ok) done = sent.value as Prepared;
      }
      expect(prepare(t, done)?.url).toMatch(/finalizeUpload$/);
    }
  });

  it.each([
    'https://uploads.example.invalid/dms-uploads/a',
    'http://www.linkedin.com/dms-uploads/a',
    'https://www.linkedin.com/other/a',
  ])('is unclear for the address %s', (uploadUrl) => {
    const said = read(3 * MB4, [a, b, { ...c, uploadUrl }]);
    expect(said).toStrictEqual(failed('unclear', 'strange_address'));
  });

  it.each([
    ['missing', undefined],
    ['null', null],
    ['no text', 7],
    ['endless', 'x'.repeat(8001)],
    ['too long once its signs are escaped', '"'.repeat(4001)],
  ])('is unclear for a token that is %s', (_name, uploadToken) => {
    const answer = startedWith(instructionsFor(5), { uploadToken });
    expect(readPrepare(answer, plan(5), EMPTY)).toStrictEqual(failed('unclear', 'unclear'));
  });

  it('keeps a token as it came, also an empty one', () => {
    for (const uploadToken of ['', 'abc']) {
      const answer = startedWith(instructionsFor(5), { uploadToken });
      const said = readPrepare(answer, plan(5), EMPTY);
      expect(said).toMatchObject({ ok: true, value: { values: { token: uploadToken } } });
    }
  });

  it('is kept until the addresses end, else a day', () => {
    const kept = (more: object) =>
      readPrepare(startedWith(instructionsFor(5), more), plan(5), EMPTY);
    expect(kept({ uploadUrlsExpireAt: Date.parse('2027-01-09T08:00:00Z') })).toMatchObject({
      value: { keptUntil: '2027-01-09T08:00:00.000Z' },
    });
    expect(kept({})).toMatchObject({ value: { keptUntil: '2027-01-05T08:00:00.000Z' } });
  });
});

/** `done` before the part, the finish and the question. */
const t = plan(5);
const before = (calls: number) => prepareAll(t, answers(5).slice(0, calls)).done;
const UPLOADING = before(1);
const FINISHING = before(2);
const ASKING = before(3);
const readable = (status: number, message = 'Something') => json(status, { status, message });

describe('a part', () => {
  const read = (r: WireResponse) => readPrepare(r, t, UPLOADING);

  it.each([
    ['without etag', bare(200), 'unclear', 'unclear'],
    ['with an empty etag', bare(200, { etag: '""' }), 'unclear', 'unclear'],
    ['with 201', bare(201, { etag: 'a' }), 'unclear', 'unclear'],
    ['with an endless etag', bare(200, { etag: 'x'.repeat(2001) }), 'unclear', 'unclear'],
    ['by 401', readable(401), 'not_found', 'upload_gone'],
    ['by 400 EXPIRED', readable(400, 'EXPIRED_UPLOAD_URL'), 'not_found', 'upload_gone'],
    ['by 401 without a body', bare(401), 'unclear', 'unclear'],
    ['by 500', bare(500), 'unclear', 'unclear'],
  ] as const)('answered %s', (_name, answer, kind, code) => {
    const was = stored(UPLOADING);
    expect(read(answer)).toStrictEqual(failed(kind, code));
    expect(UPLOADING).toStrictEqual(was);
    expect(prepare(t, UPLOADING)?.url).toBe(address(0));
  });

  it.each([
    ['"abc"', 'abc'],
    ['/ambry-videoei/signedId/A.bin', '/ambry-videoei/signedId/A.bin'],
    ['"a"b"', 'a"b'],
    ['"abc', '"abc'],
    ['x'.repeat(2000), 'x'.repeat(2000)],
    [`"${'x'.repeat(2000)}"`, 'x'.repeat(2000)],
  ])('keeps the etag %s', (etag, kept) => {
    expect(read(bare(200, { etag }))).toMatchObject({
      ok: true,
      value: { values: { 'etag.0': kept } },
    });
  });
});

describe('a start that LinkedIn refuses', () => {
  const read = (r: WireResponse) => readPrepare(r, t, EMPTY);

  // Nothing is public yet, so neither can be a post that stands there after all.
  it.each([
    [404, 'no_right'],
    [422, 'invalid'],
  ] as const)('by %d is refused', (status, code) => {
    expect(read(readable(status))).toStrictEqual(failed('refused', code));
  });

  it('is unclear by a status the page does not promise', () => {
    const body = {
      value: { video: VIDEO, uploadToken: '', uploadInstructions: instructionsFor(5) },
    };
    expect(read(json(200, body)).ok).toBe(true);
    expect(read(json(201, body))).toStrictEqual(failed('unclear', 'unclear'));
  });
});

describe('a sign-in that ended', () => {
  it.each([
    ['the start', EMPTY, 0],
    ['the finish', FINISHING, 2],
    ['the question', ASKING, 3],
  ] as const)('at %s is sign_in, and nothing is uploaded again', (_name, done, calls) => {
    const was = stored(done);
    expect(readPrepare(readable(401), t, done)).toStrictEqual(failed('sign_in', 'signed_out'));
    expect(done).toStrictEqual(was);
    const rest = prepareAll(t, answers(5).slice(calls), done);
    expect(rest.requests.filter((r) => r.uploadOf)).toHaveLength(calls === 0 ? 1 : 0);
  });

  it('at a finish whose address ended is upload_gone', () => {
    expect(readPrepare(readable(400, 'EXPIRED_UPLOAD_URL'), t, FINISHING)).toStrictEqual(
      failed('not_found', 'upload_gone'),
    );
  });
});

describe('the finish', () => {
  it.each([
    ['nothing', bare(200)],
    ['{}', json(200, {})],
  ])('answered by 200 with %s is whole', (_name, answer) => {
    expect(readPrepare(answer, t, FINISHING)).toMatchObject({
      ok: true,
      value: { values: { whole: '1' } },
    });
  });

  it.each([
    ['half a body', bare(200, {}, '{"a":')],
    ['HTML', bare(200, {}, '<!DOCTYPE html><html></html>')],
    ['201', bare(201)],
    ['204', bare(204)],
  ])('answered by %s is unclear and leaves `done`', (_name, answer) => {
    const was = stored(FINISHING);
    expect(readPrepare(answer, t, FINISHING)).toStrictEqual(failed('unclear', 'unclear'));
    expect(FINISHING).toStrictEqual(was);
  });
});

describe('the state of the video', () => {
  const read = (r: WireResponse) => readPrepare(r, t, ASKING);

  it.each(['PROCESSING', 'WAITING_UPLOAD'])('waits while it is %s', (status) => {
    expect(read(state(status))).toStrictEqual({
      ok: true,
      value: { kind: 'wait', ms: 15_000, most: 40 },
    });
  });

  it('refuses one that failed', () => {
    expect(read(state('PROCESSING_FAILED'))).toStrictEqual(failed('refused', 'media'));
  });

  it.each([
    ['a state nobody named', state('DONE')],
    ['a state in small letters', state('available')],
    ['another video', state('AVAILABLE', 'urn:li:video:V2')],
    ['no id', json(200, { status: 'AVAILABLE' })],
  ])('is unclear for %s', (_name, answer) => {
    expect(read(answer)).toStrictEqual(failed('unclear', 'strange_answer'));
  });

  it('is not ready by a status the page does not promise', () => {
    for (const status of [201, 202, 203, 206]) {
      const said = read(json(status, { id: VIDEO, status: 'AVAILABLE' }));
      expect(said).toStrictEqual(failed('unclear', 'unclear'));
    }
  });

  it('is begun anew where LinkedIn no longer knows the video', () => {
    expect(read(readable(404))).toStrictEqual(failed('not_found', 'upload_gone'));
  });
});

describe('what a builder refuses', () => {
  it.each([
    ['two videos', { media: [film(5), film(5)] }],
    ['a mov', { media: [film(5, { format: 'mov' })] }],
    ['an empty file', { media: [film(0)] }],
    ['a video and a picture', { media: [film(5), mediaOf()] }],
  ])('%s', (_name, more) => {
    expect(() => prepare(planOf(ACCOUNT, more), EMPTY)).toThrow(TypeError);
  });

  it('a link beside a video, and a video that is not ready', () => {
    const done = before(4);
    const link = { url: 'https://example.com/a', title: 'A' };
    expect(() => publish({ ...t, link }, done, 'k')).toThrow(TypeError);
    // Before anything is sent, not after the whole film is up.
    expect(() => prepare({ ...t, link }, EMPTY)).toThrow(TypeError);
    expect(() => publish(t, ASKING, 'k')).toThrow(TypeError);
  });

  it('and reads without a throw for a plan no request was made with', () => {
    const two = planOf(ACCOUNT, { media: [film(5), film(5)] });
    expect(readPrepare(startedWith([]), two, EMPTY)).toStrictEqual(failed('unclear', 'unclear'));
  });
});
