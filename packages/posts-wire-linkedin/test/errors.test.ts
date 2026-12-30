// @vitest-environment node
// What an answer that is no success means: `src/errors.ts`. The table is written out here by itself, so
// that a wrong cell of `src` has to fail.
import type { WireRequest, WireResponse } from '@erp/posts';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type About,
  aboutOf,
  CODES,
  classify,
  errorOf,
  failed,
  isReadable,
  readAnswer,
} from '../src/errors.ts';
import { batchGet, del, finder, get, list, patch, post, value } from '../src/request.ts';

const ABOUTS: readonly About[] = [
  'post',
  'edit',
  'remove',
  'start',
  'picture_upload',
  'part_upload',
  'part_finish',
  'file_state',
  'look',
  'account_one',
  'comments',
  'comment_one',
  'answer',
  'read',
];

const bytes = (text: string) => new TextEncoder().encode(text);
const answer = (status: number, body = '', headers: Record<string, string> = {}): WireResponse => ({
  status,
  headers,
  body: bytes(body),
});
/** A readable error of this status. */
const told = (status: number, more: object = {}, headers: Record<string, string> = {}) =>
  answer(status, JSON.stringify({ status, message: 'Some words', ...more }), headers);

type Cell = [string, string];
const UNCLEAR: Cell = ['unclear', 'unclear'];
const INVALID: Cell = ['refused', 'invalid'];
const SIGNED_OUT: Cell = ['sign_in', 'signed_out'];
const NO_RIGHT: Cell = ['refused', 'no_right'];
const MAYBE: Cell = ['unclear', 'maybe_there'];
const UPLOAD_GONE: Cell = ['not_found', 'upload_gone'];
const GONE: Cell = ['not_found', 'gone'];
const NOT_SEEN: Cell = ['refused', 'gone_or_no_right'];
const MEDIA: Cell = ['refused', 'media'];
const CONFLICT: Cell = ['unclear', 'conflict'];
const VERSION: Cell = ['refused', 'version'];
const RATE: Cell = ['later', 'rate'];

/** One cell for all, but for those named. */
const row = (cell: Cell, but: Partial<Record<About, Cell>> = {}) =>
  Object.fromEntries(ABOUTS.map((about) => [about, but[about] ?? cell])) as Record<About, Cell>;
const uploads = (cell: Cell) => ({ picture_upload: cell, part_upload: cell });

const TABLE: Record<number, Record<About, Cell>> = {
  400: row(INVALID),
  401: row(SIGNED_OUT, { part_upload: UPLOAD_GONE }),
  403: row(NO_RIGHT, uploads(UNCLEAR)),
  404: row(GONE, {
    ...uploads(UNCLEAR),
    account_one: MAYBE,
    post: MAYBE,
    answer: MAYBE,
    edit: NOT_SEEN,
    remove: NOT_SEEN,
    comments: UNCLEAR,
    start: NO_RIGHT,
    part_finish: UPLOAD_GONE,
    file_state: UPLOAD_GONE,
  }),
  405: row(INVALID),
  411: row(INVALID),
  412: row(UNCLEAR),
  414: row(UNCLEAR),
  409: row(CONFLICT),
  413: row(UNCLEAR, uploads(MEDIA)),
  415: row(UNCLEAR, uploads(MEDIA)),
  422: row(INVALID, { ...uploads(MEDIA), post: MAYBE, answer: MAYBE }),
  426: row(VERSION),
  429: row(RATE),
};

const error = ([kind, code]: Cell, retryAfterMs: number | null = null) => ({
  class: kind,
  code,
  retryAfterMs,
});

describe('the table', () => {
  const cells = Object.entries(TABLE).flatMap(([status, cellsOf]) =>
    ABOUTS.map((about) => [Number(status), about, cellsOf[about]] as const),
  );

  it.each(cells)('%i to %s', (status, about, cell) => {
    expect(classify(told(status), about)).toStrictEqual(error(cell));
  });

  it.each([402, 406, 407, 410, 416, 417, 418, 421, 423, 424, 428, 431, 451, 499])(
    'a status %i that is not in it is unclear to all',
    (status) => {
      for (const about of ABOUTS) expect(classify(told(status), about)).toEqual(error(UNCLEAR));
    },
  );

  it.each(Object.keys(TABLE).map(Number))('an unknown request counts as a post at %i', (status) => {
    expect(classify(told(status), null)).toStrictEqual(classify(told(status), 'post'));
    expect(errorOf(told(status))).toStrictEqual(classify(told(status), 'post'));
  });
});

describe('names and words of LinkedIn', () => {
  const named = (name: string) => [
    told(400, { code: name }),
    told(400, { message: `The request failed: ${name}.` }),
  ];

  it.each([
    ['FIELD_LENGTH_TOO_LONG', 'text'],
    ['INVALID_VALUE_BLANK_FIELD', 'text'],
    ['MEDIA_ASSET_PROCESSING_FAILED', 'media'],
    ['MEDIA_ASSET_WAITING_UPLOAD', 'media'],
    ['UPDATING_ASSET_FAILED', 'media'],
    ['MISSING_FIELD', 'invalid'],
    ['INVALID_URN_ID', 'invalid'],
    ['SOMETHING_NEW', 'invalid'],
  ])('400 %s is refused, %s, to every request', (name, code) => {
    for (const r of named(name)) {
      for (const about of ABOUTS) {
        expect(classify(r, about)).toEqual(error(['refused', code]));
      }
    }
  });

  it('an expired upload address is gone for a part and its end alone', () => {
    for (const r of named('EXPIRED_UPLOAD_URL')) {
      for (const about of ABOUTS) {
        const gone = about === 'part_upload' || about === 'part_finish';
        expect(classify(r, about)).toEqual(error(gone ? UPLOAD_GONE : INVALID));
      }
    }
  });

  it('a 400 NOT_FOUND is a missing file for the question about a file alone', () => {
    for (const r of named('NOT_FOUND')) {
      for (const about of ABOUTS) {
        expect(classify(r, about)).toEqual(error(about === 'file_state' ? UPLOAD_GONE : INVALID));
      }
    }
  });

  it.each([
    'XFIELD_LENGTH_TOO_LONG',
    'FIELD_LENGTH_TOO_LONG_2',
    'FIELD_LENGTH_TOO_LONGé',
    'field_length_too_long',
  ])('%s is not that name', (word) => {
    expect(classify(told(400, { message: word }), 'post')).toEqual(error(INVALID));
  });

  it('a known code counts before the words of the message', () => {
    const r = told(400, { code: 'UPDATING_ASSET_FAILED', message: 'FIELD_LENGTH_TOO_LONG' });
    expect(classify(r, 'post')).toEqual(error(MEDIA));
    const other = told(400, { code: 'BAD_REQUEST', message: 'FIELD_LENGTH_TOO_LONG' });
    expect(classify(other, 'post')).toEqual(error(['refused', 'text']));
  });

  it('a name counts at 400 alone', () => {
    const r = told(403, { code: 'FIELD_LENGTH_TOO_LONG' });
    expect(classify(r, 'post')).toEqual(error(NO_RIGHT));
  });

  it.each([
    ['look', "Member doesn't have author access to view UserGeneratedContent", NO_RIGHT],
    ['look', 'Member doesn’t have author access', NO_RIGHT],
    ['look', 'Member is unauthorized to create UserGeneratedContent', SIGNED_OUT],
    ['post', 'Member is unauthorized to create UserGeneratedContent', NO_RIGHT],
    ['post', "Member doesn't have author access", SIGNED_OUT],
    ['answer', 'Member is unauthorized to create UserGeneratedContent', SIGNED_OUT],
    ['edit', "Member doesn't have author access", SIGNED_OUT],
    ['part_upload', 'Member is unauthorized to create', UPLOAD_GONE],
  ] as const)('a 401 to %s with "%s"', (about, message, cell) => {
    expect(classify(told(401, { message }), about)).toEqual(error(cell));
  });
});

describe('the wait of a 429', () => {
  it.each([
    ['0', 0],
    ['1', 1_000],
    ['3600', 3_600_000],
    ['86400', 86_400_000],
    ['86401', null],
    ['99999999999999999999', null],
    ['', null],
    ['-1', null],
    ['1.5', null],
    ['1e3', null],
    [' 5', null],
    ['Fri, 25 Dec 2026 00:00:00 GMT', null],
  ])('retry-after "%s" is %s ms', (header, ms) => {
    const r = told(429, {}, { 'retry-after': header });
    for (const about of ABOUTS) expect(classify(r, about)).toStrictEqual(error(RATE, ms));
  });

  it('is told by a 429 alone', () => {
    const r = told(403, {}, { 'retry-after': '60' });
    expect(classify(r, 'post')).toStrictEqual(error(NO_RIGHT));
  });
});

describe('the rules before the table', () => {
  it.each([100, 101, 199, 300, 302, 304, 399, 408, 500, 501, 502, 503, 504, 599])(
    '%i is unclear, whatever its body says',
    (status) => {
      for (const about of [...ABOUTS, null]) {
        expect(classify(told(status), about)).toEqual(error(UNCLEAR));
        const signedOut = answer(status, JSON.stringify({ status: 401, message: 'Expired' }));
        expect(classify(signedOut, about)).toEqual(error(UNCLEAR));
      }
    },
  );

  it.each([200, 201, 202, 204, 206, 299])('%i is a success, but for edit and remove', (status) => {
    for (const about of [...ABOUTS, null]) {
      const changes = about === 'edit' || about === 'remove';
      const expected = changes && status !== 204 ? error(UNCLEAR) : null;
      expect(classify(answer(status, 'anything'), about)).toEqual(expected);
    }
  });

  const unreadable: [string, (status: number) => string][] = [
    ['an empty body', () => ''],
    ['a cut one', (status) => `{"status":${status},"message":"Some wo`],
    ['one without its last sign', (status) => `{"status":${status},"message":"words"`],
    ['HTML', () => '<!DOCTYPE html><html><body>Sorry</body></html>'],
    ['a JSON list', (status) => `[{"status":${status},"message":"words"}]`],
    ['{}', () => '{}'],
    ['null', () => 'null'],
    ['another status', (status) => `{"status":${status === 400 ? 401 : 400},"message":"words"}`],
    ['a status as text', (status) => `{"status":"${status}","message":"words"}`],
    ['no message', (status) => `{"status":${status},"code":"NOT_FOUND"}`],
    ['a message that is no text', (status) => `{"status":${status},"message":{"a":1}}`],
    ['no status', () => '{"message":"words","serviceErrorCode":1}'],
  ];
  const statuses = [401, 403, 404, 409, 422, 429];
  const tried = statuses.flatMap((status) =>
    unreadable.map(([what, body]) => [status, what, body(status)] as const),
  );

  it.each(tried)('a %i with %s is always unclear', (status, _what, body) => {
    const r = answer(status, body, { 'retry-after': '60' });
    expect(isReadable(r)).toBe(false);
    for (const about of [...ABOUTS, null]) expect(classify(r, about)).toStrictEqual(error(UNCLEAR));
  });

  it('no 4xx counts without a readable body, the rows of the table and all others', () => {
    for (let status = 400; status < 500; status += 1) {
      for (const [, body] of unreadable) {
        const r = answer(status, body(status), { 'retry-after': '60' });
        for (const about of [...ABOUTS, null]) {
          expect(classify(r, about), `${status} to ${about}`).toStrictEqual(error(UNCLEAR));
        }
      }
    }
  });

  it('no status of 500 or more is anything but unclear', () => {
    for (let status = 500; status < 600; status += 1) {
      for (const about of [...ABOUTS, null]) {
        expect(classify(told(status), about), `${status}`).toStrictEqual(error(UNCLEAR));
      }
    }
  });

  it('a body that is no UTF-8 is not readable', () => {
    const body = bytes('{"status":401,"message":"x"}');
    body[body.length - 3] = 0xff;
    const r = { status: 401, headers: {}, body };
    expect(isReadable(r)).toBe(false);
    expect(classify(r, 'post')).toEqual(error(UNCLEAR));
  });

  it('a message that is a bare number, however long, is none', () => {
    for (const message of ['7', '18446744073709551616', `-1${'0'.repeat(400)}`]) {
      for (const status of [401, 403, 404, 429]) {
        const r = answer(status, `{"status":${status},"message":${message}}`);
        expect(classify(r, 'look')).toEqual(error(UNCLEAR));
        expect(isReadable(r)).toBe(false);
      }
    }
  });

  it('every other member may be missing or strange', () => {
    const r = told(401, { serviceErrorCode: 'x', code: [1], more: null, message: '' });
    expect(isReadable(r)).toBe(true);
    expect(classify(r, 'post')).toEqual(error(SIGNED_OUT));
  });
});

describe('aboutOf', () => {
  const post1 = value('urn:li:share:7000000000000000001');
  const comments = ['rest', 'socialActions', post1, 'comments'];
  const video = value('urn:li:video:C5');
  const account = '1000001';
  const upload = (uploadOf: string): WireRequest => ({
    method: 'PUT',
    url: 'https://www.linkedin.com/dms-uploads/x',
    headers: {},
    secrets: [],
    uploadOf,
  });

  it.each<[About, string, WireRequest]>([
    ['picture_upload', 'the bytes of a picture', upload('image.1')],
    ['part_upload', 'a part', upload('part.0')],
    ['post', 'another upload', upload('thumbnail.0')],
    ['post', 'a name that only holds the mark', upload('my.image.0')],
    ['post', 'a new post', post(['rest', 'posts'], {}, { account })],
    ['edit', 'a change', patch(['rest', 'posts', post1], {}, account)],
    ['remove', 'a removal', del(['rest', 'posts', post1], account)],
    ['look', 'a post by its id', get(['rest', 'posts', post1], {}, account)],
    ['look', 'the list of an author', finder(['rest', 'posts'], { q: value('author') })],
    ['read', 'another list of posts', finder(['rest', 'posts'], { q: value('dscAdAccount') })],
    ['read', 'posts without a question', get(['rest', 'posts'], {})],
    ['post', 'a POST to a post without its method', post(['rest', 'posts', post1], {})],
    ['post', 'a path below a post', patch(['rest', 'posts', post1, 'x'], {}, account)],
    [
      'start',
      'a picture',
      post(['rest', 'images'], {}, { query: { action: value('initializeUpload') } }),
    ],
    [
      'start',
      'a video',
      post(['rest', 'videos'], {}, { query: { action: value('initializeUpload') } }),
    ],
    [
      'part_finish',
      'the end of a video',
      post(['rest', 'videos'], {}, { query: { action: value('finalizeUpload') } }),
    ],
    [
      'post',
      'an end of a picture',
      post(['rest', 'images'], {}, { query: { action: value('finalizeUpload') } }),
    ],
    ['post', 'another action', post(['rest', 'videos'], {}, { query: { action: value('other') } })],
    [
      'post',
      'an upload of a document',
      post(['rest', 'documents'], {}, { query: { action: value('initializeUpload') } }),
    ],
    [
      'file_state',
      'pictures',
      batchGet(['rest', 'images'], { ids: list([value('urn:li:image:C4')]) }),
    ],
    ['file_state', 'a video', get(['rest', 'videos', video], {}, account)],
    ['read', 'pictures without ids', get(['rest', 'images'], {})],
    ['read', 'one picture by its path', get(['rest', 'images', value('urn:li:image:C4')], {})],
    ['read', 'videos without one', get(['rest', 'videos'], {})],
    ['comments', 'the comments', get(comments, {}, account)],
    ['comment_one', 'one comment', get([...comments, value('12')], {}, account)],
    ['answer', 'an answer', post(comments, {})],
    ['post', 'a removal of a comment', del([...comments, value('12')], account)],
    ['post', 'a POST to one comment', post([...comments, value('12')], {})],
    ['read', 'likes', get(['rest', 'socialActions', post1, 'likes'], {})],
    [
      'account_one',
      'the account itself',
      batchGet(['rest', 'organizationsLookup'], { ids: list([value(account)]) }, account),
    ],
    [
      'read',
      'another account',
      batchGet(['rest', 'organizationsLookup'], { ids: list([value('1000002')]) }, account),
    ],
    [
      'read',
      'the account among others',
      batchGet(
        ['rest', 'organizationsLookup'],
        { ids: list([value(account), value('1000002')]) },
        account,
      ),
    ],
    [
      'read',
      'a lookup without an account',
      batchGet(['rest', 'organizationsLookup'], { ids: list([value(account)]) }),
    ],
    ['read', 'the roles', finder(['rest', 'organizationAcls'], { q: value('roleAssignee') })],
    ['read', 'the people', batchGet(['v2', 'people'], { ids: list([value('a')]) })],
    ['post', 'a POST nobody knows', post(['rest', 'reactions'], {})],
  ])('%s: %s', (about, _what, request) => {
    expect(aboutOf(request)).toBe(about);
  });

  it.each([
    'https://api.linkedin.com.example.com/rest/posts/x',
    'https://www.linkedin.com/rest/posts/x',
    'http://api.linkedin.com/rest/posts/x',
    'https://apiXlinkedin.com/rest/posts/x',
    'no address',
  ])('a request to %s is taken as a post', (url) => {
    const request: WireRequest = { method: 'GET', url, headers: {}, secrets: [] };
    expect(aboutOf(request)).toBe('post');
  });

  // One mark is another one, or there twice: `remove`, `edit` and `look` give a 404 another meaning.
  it.each<[About, WireRequest['method'], string]>([
    ['post', 'PUT', 'rest/posts/x'],
    ['post', 'PATCH', 'rest/posts/x'],
    ['post', 'DELETE', 'rest/posts'],
    ['post', 'DELETE', 'v2/posts/x'],
    ['post', 'DELETE', 'rest/posts/x/y'],
    ['post', 'DELETE', 'rest/posts/'],
    ['post', 'POST', 'rest/posts/'],
    ['post', 'DELETE', 'rest/posts/x#y'],
    ['read', 'GET', 'rest/posts/'],
    ['read', 'GET', 'v2/posts/x'],
    ['read', 'GET', 'rest/posts?author=x'],
    ['read', 'GET', 'rest/posts?q=author&q=other'],
    ['read', 'GET', 'rest/posts?q=authors'],
    ['post', 'PUT', 'rest/images?action=initializeUpload'],
    ['read', 'GET', 'rest/videos?action=finalizeUpload'],
    ['post', 'POST', 'rest/videos?action=initializeUpload&action=finalizeUpload'],
    ['post', 'POST', 'rest/videos/x?action=finalizeUpload'],
    ['post', 'PUT', 'rest/socialActions/x/comments'],
    ['post', 'DELETE', 'rest/socialActions/x/comments'],
    ['read', 'GET', 'rest/socialActions/x/comments/'],
    ['read', 'GET', 'rest/socialActions/x/comments/1/likes'],
    ['read', 'GET', 'rest/socialActions/x'],
    ['post', 'POST', 'rest/organizationsLookup?ids=List(1000001)'],
  ])('%s: %s %s', (about, method, path) => {
    const request: WireRequest = {
      method,
      url: `https://api.linkedin.com/${path}`,
      headers: { 'x-restli-method': method === 'POST' ? 'CREATE' : 'PARTIAL_UPDATE' },
      secrets: [],
      account,
    };
    expect(aboutOf(request)).toBe(about);
  });

  it('errorOf takes the kind from the request it answers', () => {
    const removal = del(['rest', 'posts', post1], account);
    expect(errorOf(told(404), removal)).toEqual(error(NOT_SEEN));
    expect(errorOf(answer(200), removal)).toEqual(error(UNCLEAR));
    expect(errorOf(answer(204), removal)).toBeNull();
    expect(errorOf(answer(200))).toBeNull();
  });
});

describe('readAnswer', () => {
  const read = (json: unknown) => (json === undefined ? null : json);

  it('hands on what the reader makes of a promised status', () => {
    expect(readAnswer(answer(200, '{"a":1}'), 'read', [200], read)).toEqual({
      ok: true,
      value: { a: 1 },
    });
    expect(readAnswer(answer(201), 'post', [201], () => 'made')).toEqual({
      ok: true,
      value: 'made',
    });
  });

  it('another 2xx and a reader that finds nothing are unclear', () => {
    const unclear = failed('unclear', 'unclear');
    expect(readAnswer(answer(202, '{"a":1}'), 'read', [200], read)).toEqual(unclear);
    expect(readAnswer(answer(200, '{"a":'), 'read', [200], read)).toEqual(unclear);
  });

  it('an error is read by the kind named, and the reader is not asked', () => {
    let asked = 0;
    const result = readAnswer(told(404), 'look', [200], () => ++asked);
    expect(result).toEqual({ ok: false, error: error(GONE) });
    expect(asked).toBe(0);
  });

  it('failed has no wait unless one is named', () => {
    expect(failed('refused', 'text')).toStrictEqual({
      ok: false,
      error: error(['refused', 'text']),
    });
    expect(failed('later', 'rate', 5).error.retryAfterMs).toBe(5);
  });
});

describe('whatever comes back', () => {
  const PLANTED = 'Zq7PlantedToken';

  it('every code has the form of the contract and stands once', () => {
    for (const code of CODES) expect(code).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
    expect(new Set(CODES).size).toBe(CODES.length);
    for (const code of ['strange_answer', 'strange_address', 'not_published']) {
      expect(CODES).toContain(code);
    }
  });

  it('nothing of the answer is in the error', () => {
    const more = { message: PLANTED, code: PLANTED, serviceErrorCode: PLANTED };
    for (let status = 100; status < 600; status += 1) {
      const r = told(status, more, { 'retry-after': PLANTED, 'x-li-uuid': PLANTED });
      for (const about of [...ABOUTS, null]) {
        expect(JSON.stringify(classify(r, about))).not.toContain(PLANTED);
      }
    }
  });

  it('5,000 generated answers', () => {
    const status = fc.integer({ min: 100, max: 599 });
    const words = fc.oneof(
      fc.string(),
      fc.constantFrom('EXPIRED_UPLOAD_URL', 'NOT_FOUND', 'unauthorized to create', 'x'),
    );
    const generated = status.chain((code) =>
      fc.record({
        status: fc.constant(code),
        headers: fc.oneof(
          fc.constant({}),
          fc.record({ 'retry-after': fc.oneof(fc.string(), fc.nat().map(String)) }),
        ),
        body: fc.oneof(
          fc.uint8Array(),
          fc.json().map(bytes),
          fc
            .record({
              status: fc.oneof(fc.constant(code), status, fc.jsonValue()),
              message: fc.oneof(words, fc.jsonValue()),
              code: fc.oneof(words, fc.jsonValue()),
            })
            .map((body) => bytes(JSON.stringify(body))),
        ),
      }),
    );
    void fc.assert(
      fc.property(generated, fc.constantFrom(...ABOUTS, null), (r, about) => {
        const result = classify(r, about);
        if (result === null) {
          expect(r.status).toBeGreaterThanOrEqual(200);
          expect(r.status).toBeLessThan(300);
          return;
        }
        // No member but these three, and each of them from a fixed set: no text of the answer.
        expect(Object.keys(result).sort()).toEqual(['class', 'code', 'retryAfterMs']);
        expect(['refused', 'later', 'sign_in', 'not_found', 'unclear']).toContain(result.class);
        expect(CODES).toContain(result.code);
        const wait = result.retryAfterMs;
        expect(wait === null || (result.class === 'later' && wait >= 0 && wait <= 86_400_000)).toBe(
          true,
        );
        if (r.status >= 500) expect(result.class).toBe('unclear');
      }),
      { numRuns: 5_000, seed: 20261225 },
    );
  });
});
