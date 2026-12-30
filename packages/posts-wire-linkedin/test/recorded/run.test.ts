// @vitest-environment node
// The run over recorded answers fails for each fault it looks for, shown on made-up requests of each kind
// and a made-up notice. `failing` names the cases that fail, so that a fault caught by chance does not count.
import type { WireAnswer, WireError, WireRequest, WireResponse } from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { readJson } from '../../src/json.ts';
import { at, textOf } from '../../src/read.ts';
import { del, get, post, value } from '../../src/request.ts';
import { KEYS, STATUS_ONLY } from './keys.ts';
import type { Recorded } from './requests.ts';
import { casesOf, type Files } from './run.ts';

const FACTS = {
  page: 'https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api',
  read: '2026-12-24',
  confirmed: true,
  note: '',
};
const text = (x: unknown) => JSON.stringify(x);
const no = (kind: WireError['class'], code: string, retryAfterMs: number | null = null) => ({
  ok: false as const,
  error: { class: kind, code, retryAfterMs },
});
const yes = (x: unknown) => ({ ok: true as const, value: x });

// ---------- readers that are right ----------

/** What every reader has to ask first, as `errorOf` will. */
function lost(r: WireResponse, statuses: readonly number[]): WireAnswer<never> | null {
  const json = readJson(r.body);
  if (statuses.includes(r.status)) return null;
  const isReadable = at(json, 'status') === r.status && typeof at(json, 'message') === 'string';
  if (!isReadable) return no('unclear', 'unclear');
  if (r.status === 400) return no('refused', 'invalid');
  if (r.status === 401) return no('sign_in', 'signed_out');
  return no('unclear', 'unclear');
}

const ERROR = { status: 400, body: { status: 400, message: 'Invalid', serviceErrorCode: 100 } };
const ERROR_FILE = text({ ...FACTS, answer: ERROR, error: no('refused', 'invalid').error });
const answerFile = (answer: object, value: unknown) => text({ ...FACTS, answer, value });
const requestFile = (request: object) => text({ ...FACTS, request });

interface Made {
  key: string;
  entry: Recorded;
  files: Files;
}

/** The names of the cases that fail, without the key. */
function failing({ key, entry, files }: Made): string[] {
  return casesOf(key, entry, files).flatMap(({ name, run }) => {
    expect(name.startsWith(`[${key}] `)).toBe(true);
    try {
      run();
      return [];
    } catch {
      return [name.slice(key.length + 3)];
    }
  });
}

/** A made-up key with another entry, or with other members in its files; `undefined` takes one out. */
const entryOf = (made: Made, more: Partial<Recorded>): Made => ({
  ...made,
  entry: { ...made.entry, ...more },
});
const fileOf = (made: Made, name: string, more: object): Made => ({
  ...made,
  files: { ...made.files, [name]: text({ ...JSON.parse(made.files[name] ?? '{}'), ...more }) },
});
const withoutFile = (made: Made, name: string): Made => ({
  ...made,
  files: Object.fromEntries(Object.entries(made.files).filter(([n]) => n !== name)),
});
/** The right reader, changed for the answers `when` picks. */
const readerOf = (
  made: Made,
  when: (r: WireResponse, json: unknown) => boolean,
  answer: (r: WireResponse) => WireAnswer<unknown>,
): Made =>
  entryOf(made, { read: (r) => (when(r, readJson(r.body)) ? answer(r) : made.entry.read(r)) });
const builtOf = (made: Made, change: (r: WireRequest) => object): Made =>
  entryOf(made, {
    build: () => {
      const r = made.entry.build() as WireRequest;
      return { ...r, ...change(r) } as WireRequest;
    },
  });

// ---------- one of each kind ----------

const TOKEN = 'Bearer {{secret:oauthAccessToken}}';
const HEADERS = { 'linkedin-version': '202611', 'x-restli-protocol-version': '2.0.0' };
const URN = 'urn:li:share:7000000000000000001';

/** A request whose answer has a body. */
const good = (state: string) => ({ elements: [{ id: URN }], state });
const body: Made = {
  key: 'made.up',
  entry: {
    build: () =>
      post(
        ['rest', 'things', value(URN)],
        { message: 'Hi' },
        { account: '1000001', query: { count: value('5') } },
      ),
    read: (r) => {
      const json = readJson(r.body);
      const id = textOf(at(json, 'elements', 0, 'id'));
      const state = at(json, 'state');
      const isKnown = state === 'done' || state === 'open';
      return lost(r, [200]) ?? (id && isKnown ? yes({ id, state }) : no('unclear', 'unclear'));
    },
    needs: ['body.elements.0.id', 'body.state'],
  },
  files: {
    'request.json': requestFile({
      method: 'POST',
      url: 'https://api.linkedin.com/rest/things/urn%3Ali%3Ashare%3A7000000000000000001?count=5',
      headers: { ...HEADERS, 'content-type': 'application/json' },
      body: { message: 'Hi' },
      account: '1000001',
    }),
    'answer.json': answerFile({ status: 200, body: good('done') }, { id: URN, state: 'done' }),
    'answer-open.json': answerFile({ status: 200, body: good('open') }, { id: URN, state: 'open' }),
    'error-invalid.json': ERROR_FILE,
  },
};
const asDone = () => yes({ id: URN, state: 'done' });

/** A new post: its id stands in a header, and there is no body. */
const header: Made = {
  key: 'made.header',
  entry: {
    build: () => post(['rest', 'posts'], { author: 'urn:li:organization:1000001' }),
    read: (r) => {
      const id = textOf(r.headers['x-restli-id']);
      return lost(r, [201]) ?? (id === null ? no('unclear', 'unclear') : yes(id));
    },
    needs: ['headers.x-restli-id'],
  },
  files: {
    'request.json': requestFile({
      method: 'POST',
      url: 'https://api.linkedin.com/rest/posts',
      headers: { ...HEADERS, 'content-type': 'application/json' },
      body: { author: 'urn:li:organization:1000001' },
    }),
    'answer.json': answerFile({ status: 201, headers: { 'x-restli-id': URN } }, URN),
    'error-invalid.json': ERROR_FILE,
  },
};

/** A status alone, 204. */
const remove: Made = {
  key: 'remove',
  entry: {
    build: () => del(['rest', 'posts', value(URN)], '1000001'),
    read: (r) => lost(r, [204]) ?? yes(null),
    needs: [],
  },
  files: {
    'request.json': requestFile({
      method: 'DELETE',
      url: 'https://api.linkedin.com/rest/posts/urn%3Ali%3Ashare%3A7000000000000000001',
      headers: { ...HEADERS, 'x-restli-method': 'DELETE' },
      account: '1000001',
    }),
    'answer.json': answerFile({ status: 204 }, null),
    'error-invalid.json': ERROR_FILE,
  },
};

/** A status alone, 200: whole JSON beside it is as good as nothing. */
const finish: Made = {
  key: 'video.finish',
  entry: {
    build: () => post(['rest', 'videos'], { video: 'urn:li:video:A1' }, { account: '1000001' }),
    read: (r) =>
      lost(r, [200]) ??
      (r.body.length === 0 || readJson(r.body) !== undefined
        ? yes({ whole: '1' })
        : no('unclear', 'unclear')),
    needs: [],
  },
  files: {
    'request.json': requestFile({
      method: 'POST',
      url: 'https://api.linkedin.com/rest/videos',
      headers: { ...HEADERS, 'content-type': 'application/json' },
      body: { video: 'urn:li:video:A1' },
      account: '1000001',
    }),
    'answer.json': answerFile({ status: 200 }, { whole: '1' }),
    'error-invalid.json': ERROR_FILE,
  },
};

/** The bytes of a picture, with the token, to an address that LinkedIn handed out. */
const PICTURE = {
  method: 'PUT',
  url: 'https://www.linkedin.com/dms-uploads/A1/uploaded-image/0?ut=A1',
  bodyOf: { mediaId: 'm1', from: 0, to: 1_000 },
  uploadOf: 'image.0',
} as const;
const upload: Made = {
  key: 'image.upload',
  entry: {
    build: () => ({
      ...PICTURE,
      headers: { authorization: TOKEN },
      secrets: ['oauthAccessToken'],
      maxRequestBytes: 1_000,
    }),
    read: (r) => lost(r, [201]) ?? yes(null),
    needs: [],
  },
  files: {
    'request.json': requestFile(PICTURE),
    'answer.json': answerFile({ status: 201 }, null),
    'error-invalid.json': ERROR_FILE,
  },
};

/** A part of a video: the one request that carries no token. */
const PART = {
  method: 'PUT',
  url: 'https://www.linkedin.com/dms-uploads/A1/uploadedVideo?sau=A1',
  headers: { 'content-type': 'application/octet-stream' },
  bodyOf: { mediaId: 'm1', from: 0, to: 4_194_304 },
  uploadOf: 'part.0',
} as const;
const part: Made = {
  key: 'video.part',
  entry: {
    build: () => ({ ...PART, secrets: [], maxRequestBytes: 4_194_304 }),
    read: (r) => {
      const etag = textOf(r.headers.etag);
      return lost(r, [200]) ?? (etag === null ? no('unclear', 'unclear') : yes(etag));
    },
    needs: ['headers.etag'],
  },
  files: {
    'request.json': requestFile(PART),
    'answer.json': answerFile({ status: 200, headers: { etag: '/A1.bin' } }, '/A1.bin'),
    'error-invalid.json': ERROR_FILE,
  },
};

const NOTICE = { type: 'NOTIFICATIONS', notifications: [{ action: 'COMMENT' }] };
const notice: Made = {
  key: 'made.notice',
  entry: {
    build: () => null,
    read: (r) => {
      const action = textOf(at(readJson(r.body), 'notifications', 0, 'action'));
      return action === null ? no('unclear', 'unclear') : yes([action]);
    },
    needs: ['body.notifications.0.action'],
  },
  files: { 'answer.json': answerFile({ body: NOTICE }, ['COMMENT']) },
};

// ---------- the names of the cases ----------

const FILES = 'has its files';
const BUILT = 'request.json is what is built';
const DONE = 'answer.json is read as recorded';
const OPEN = 'answer-open.json is read as recorded';
const ERR = 'error-invalid.json is read as recorded';
const DONE_NEW = 'answer.json with unknown members is read the same';
const OPEN_NEW = 'answer-open.json with unknown members is read the same';
const HALF = 'half a body is unclear';
const NO_JSON = 'a body that is no JSON is unclear';
const EMPTY = 'a body of {} is unclear';
const NO_OBJECT = 'whole JSON that is no object is unclear';
const EMPTY_GOOD = 'a body of {} is read as the good answer';
const HTML_400 = 'a status 400 with a page of HTML is unclear';
const factsOf = (name: string) => `${name} names its page and day`;
const needOf = (path: string) =>
  ['without', 'with null at', 'with an empty text at'].map(
    (how) => `answer.json ${how} ${path} is unclear`,
  );
const statusOf = (status: number) => `a good answer with status ${status} is unclear`;
const UNREADABLE = ['an empty body', 'a cut body', 'a body that is no JSON'];
const unreadableOf = (status: number) =>
  UNREADABLE.map((what) => `a status ${status} with ${what} is unclear`);
const REFUSALS = [401, 403, 404, 409, 422, 429];
const AFTER = [
  ...[500, 503, 302, 408, 202].map(statusOf),
  HTML_400,
  ...REFUSALS.flatMap(unreadableOf),
];

describe('passes when all is right', () => {
  it.each<[string, Made, number]>([
    ['a request with a body', body, 35],
    ['one with its id in a header', header, 35],
    ['a part of a video', part, 35],
    ['one of STATUS_ONLY with 204', remove, 34],
    ['one of STATUS_ONLY with 201 and a file', upload, 34],
    ['video.finish', finish, 33],
    ['a notice', notice, 9],
  ])('%s, in as many cases of different names as the KPI counts', (_name, made, least) => {
    expect(failing(made)).toEqual([]);
    const names = casesOf(made.key, made.entry, made.files).map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.length).toBeGreaterThanOrEqual(least);
  });

  it('each thing the run looks for is a case of its own', () => {
    const namesOf = ({ key, entry, files }: Made) =>
      casesOf(key, entry, files).map(({ name }) => name.slice(key.length + 3));
    expect(namesOf(body)).toEqual([
      FILES,
      ...['answer-open.json', 'answer.json', 'error-invalid.json', 'request.json'].map(factsOf),
      BUILT,
      DONE,
      DONE_NEW,
      OPEN,
      OPEN_NEW,
      ERR,
      ...needOf('body.elements.0.id'),
      ...needOf('body.state'),
      HALF,
      NO_JSON,
      EMPTY,
      NO_OBJECT,
      ...AFTER,
    ]);
    const facts = ['answer.json', 'error-invalid.json', 'request.json'].map(factsOf);
    const start = [FILES, ...facts, BUILT, DONE, ERR];
    expect(namesOf(remove)).toEqual([...start, HALF, NO_JSON, EMPTY, NO_OBJECT, ...AFTER]);
    expect(namesOf(finish)).toEqual([...start, HALF, NO_JSON, EMPTY_GOOD, ...AFTER]);
    expect(namesOf(notice)).toEqual([
      FILES,
      factsOf('answer.json'),
      DONE,
      DONE_NEW,
      ...needOf('body.notifications.0.action'),
      HALF,
      NO_JSON,
      EMPTY,
      NO_OBJECT,
    ]);
  });

  it('there are 30 keys, four of them with a status alone', () => {
    expect(new Set(KEYS).size).toBe(30);
    expect(STATUS_ONLY).toEqual(['image.upload', 'video.finish', 'edit', 'remove']);
  });
});

describe('a request that is not the recorded one', () => {
  it.each<[string, (r: WireRequest) => object]>([
    ['another method', () => ({ method: 'GET' })],
    ['another path', (r) => ({ url: r.url.replace('/things', '/posts') })],
    ['another id', (r) => ({ url: r.url.replace('0001?', '0002?') })],
    ['an id that is not encoded', (r) => ({ url: decodeURIComponent(r.url) })],
    ['another value in the query', (r) => ({ url: r.url.replace('count=5', 'count=50') })],
    ['a member too much in the query', (r) => ({ url: `${r.url}&start=0` })],
    ['no query', (r) => ({ url: r.url.replace(/\?.*/, '') })],
    ['another body', () => ({ body: '{"message":"Ho"}' })],
    ['a member too much in the body', () => ({ body: '{"message":"Hi","draft":true}' })],
    ['a body that is no JSON', () => ({ body: 'message=Hi' })],
    ['no body', () => ({ body: undefined })],
    ['another version', (r) => ({ headers: { ...r.headers, 'linkedin-version': '202511' } })],
    ['a header too much', (r) => ({ headers: { ...r.headers, accept: '*/*' } })],
    ['another account', () => ({ account: '1000002' })],
    ['no account', () => ({ account: undefined })],
    ['no token', (r) => ({ headers: { ...r.headers, authorization: undefined } })],
    [
      'the token in another form',
      (r) => ({ headers: { ...r.headers, authorization: 'OAuth {{secret:oauthAccessToken}}' } }),
    ],
    ['no secret named', () => ({ secrets: [] })],
    ['a secret too much', () => ({ secrets: ['oauthAccessToken', 'clientId'] })],
    ['a limit the file does not show', () => ({ maxResponseBytes: 8_388_608 })],
    ['a limit for a file without one', () => ({ maxRequestBytes: 6_291_456 })],
    ['a file beside the body', () => ({ bodyOf: PICTURE.bodyOf, maxRequestBytes: 1_000 })],
    ['an upload', () => ({ uploadOf: 'image.0' })],
  ])('%s', (_name, change) => {
    expect(failing(builtOf(body, change))).toEqual([BUILT]);
  });

  it.each<[string, object]>([
    ['on another host', { url: 'https://api.linkedin.com.x.example/rest/posts' }],
    ['without https', { url: 'http://api.linkedin.com/rest/posts' }],
    ['with a fragment', { url: 'https://api.linkedin.com/rest/posts#x' }],
    ['with a secret in the address', { url: 'https://api.linkedin.com/rest/{{secret:clientId}}' }],
  ])('an address %s, also when the file says the same', (_name, more) => {
    const { request } = JSON.parse(body.files['request.json'] as string);
    const made = fileOf(body, 'request.json', { request: { ...request, ...more } });
    expect(failing(builtOf(made, () => more))).toEqual([BUILT]);
  });

  it.each<[string, Record<string, string>]>([
    ['a secret in another header', { 'x-key': '{{secret:clientId}}' }],
    ['the token in capitals beside the right one', { Authorization: TOKEN }],
    ['a header in capitals', { Accept: '*/*' }],
  ])('%s, also when the file says the same', (_name, headers) => {
    const { request } = JSON.parse(body.files['request.json'] as string);
    const made = fileOf(body, 'request.json', {
      request: { ...request, headers: { ...request.headers, ...headers } },
    });
    const built = builtOf(made, (r) => ({ headers: { ...r.headers, ...headers } }));
    expect(failing(built)).toEqual([BUILT]);
  });

  it('two bodies, also when the file says the same', () => {
    const { request } = JSON.parse(upload.files['request.json'] as string);
    const made = fileOf(upload, 'request.json', { request: { ...request, body: {} } });
    expect(failing(builtOf(made, () => ({ body: '{}' })))).toEqual([BUILT]);
  });

  it.each<[string, Made, object]>([
    ['a picture without the token', upload, { headers: {}, secrets: [] }],
    ['a part with the token', part, { headers: { ...PART.headers, authorization: TOKEN } }],
    ['a part that names a secret', part, { secrets: ['oauthAccessToken'] }],
    ['another file', upload, { bodyOf: { ...PICTURE.bodyOf, mediaId: 'm2' } }],
    ['a byte too few', part, { bodyOf: { ...PART.bodyOf, to: 4_194_303 } }],
    ['another upload', part, { uploadOf: 'part.1' }],
    ['an upload that is not named', part, { uploadOf: undefined }],
    ['no limit for the bytes', upload, { maxRequestBytes: undefined }],
    ['a limit under the bytes', upload, { maxRequestBytes: 999 }],
    ['a limit over the contract', upload, { maxRequestBytes: 6_291_457 }],
  ])('%s', (_name, made, more) => {
    expect(failing(builtOf(made, () => more))).toEqual([BUILT]);
  });

  it('a build that throws', () => {
    const made = entryOf(body, { build: () => get(['rest'], {}) });
    expect(failing(made)).toEqual([FILES, BUILT]);
  });

  it('a request that writes nothing, as if it were a notice', () => {
    expect(failing(entryOf(body, { build: () => null }))).toEqual([FILES, BUILT]);
  });

  it.each([
    ['a member the form does not have', { acount: '1000001' }],
    ['the authorization header', { headers: { authorization: TOKEN } }],
  ])('a file with %s', (_name, more) => {
    const request = { ...JSON.parse(upload.files['request.json'] as string).request, ...more };
    expect(failing(fileOf(upload, 'request.json', { request }))).toEqual([BUILT]);
  });

  it('a digit too few in a long bare number', () => {
    const made = {
      ...body,
      files: {
        ...body.files,
        'request.json': (body.files['request.json'] as string).replace(
          '"Hi"',
          '7000000000000000001',
        ),
      },
    };
    const long = (sent: string) => failing(builtOf(made, () => ({ body: `{"message":${sent}}` })));
    expect(long('7000000000000000001')).toEqual([]);
    expect(long('7000000000000000000')).toEqual([BUILT]);
    expect(long('"7000000000000000001"')).toEqual([BUILT]);
  });
});

describe('a file that is missing or wrong', () => {
  it('no request.json', () => {
    expect(failing(withoutFile(body, 'request.json'))).toEqual([FILES, BUILT]);
  });

  it('no answer.json', () => {
    expect(failing(withoutFile(body, 'answer.json'))).toEqual(
      expect.arrayContaining([FILES, DONE, DONE_NEW]),
    );
  });

  it('no error-<case>.json, also with an error.json', () => {
    const made = withoutFile(body, 'error-invalid.json');
    expect(failing(made)).toEqual([FILES]);
    expect(failing({ ...made, files: { ...made.files, 'error.json': ERROR_FILE } })).toEqual([
      FILES,
    ]);
  });

  it('a file nobody reads, for its name is wrong', () => {
    const files = { ...body.files, 'anwser-late.json': body.files['answer.json'] as string };
    expect(failing({ ...body, files })).toContain(FILES);
  });

  it('a file that is no JSON', () => {
    const files = { ...body.files, 'answer-open.json': '{' };
    expect(failing({ ...body, files })).toEqual(
      expect.arrayContaining([factsOf('answer-open.json'), OPEN, OPEN_NEW]),
    );
  });

  it('a file with a member the form does not have', () => {
    const more = { comfirmed: true };
    const names = (name: string) => failing(fileOf(body, name, more));
    expect(names('request.json')).toEqual([factsOf('request.json'), BUILT]);
    expect(names('answer-open.json')).toEqual(
      expect.arrayContaining([factsOf('answer-open.json'), OPEN, OPEN_NEW]),
    );
    expect(names('error-invalid.json')).toEqual([factsOf('error-invalid.json'), ERR]);
  });

  it('an empty "needs", but for STATUS_ONLY, and there one that is not empty', () => {
    expect(failing(entryOf(body, { needs: [] }))).toEqual([FILES]);
    expect(failing(entryOf(header, { needs: [] }))).toEqual([FILES]);
    expect(failing(entryOf(notice, { needs: [] }))).toEqual([FILES]);
    expect(failing(entryOf(remove, { needs: ['headers.etag'] }))).toContain(FILES);
  });

  it.each([
    'body.elements.1.id',
    'body.elements[].id',
    'body.elements.length',
    'body.paging',
    'body.state.x',
    'body.constructor',
    'body',
    'elements.0.id',
    'headers.x-restli-id',
    'status',
  ])('"needs" names %s, which the answer does not hold', (path) => {
    expect(failing(entryOf(body, { needs: [path] }))).toEqual(needOf(path));
  });

  it.each([302, 404])('an ordinary answer of status %i, also when it is believed', (status) => {
    const made = fileOf(body, 'answer.json', { answer: { status, body: good('done') } });
    const when = (r: WireResponse, json: unknown) =>
      r.status === status && at(json, 'state') === 'done';
    expect(failing(readerOf(made, when, asDone))).toContain(FILES);
  });

  it.each([102, 304, 408, 503])('a good answer recorded with %i, also when it is believed', (s) => {
    const made = fileOf(body, 'answer-open.json', { answer: { status: s, body: good('open') } });
    const when = (r: WireResponse, json: unknown) =>
      r.status === s && at(json, 'state') === 'open' && typeof at(json, 'elements', 0) === 'object';
    const names = failing(readerOf(made, when, () => yes({ id: URN, state: 'open' })));
    expect(names).toContain(OPEN);
  });

  it('a good answer of status 404 passes when it can be read, and fails when not', () => {
    const none = { status: 404, message: 'No comments found' };
    const made = fileOf(body, 'answer-none.json', {
      ...FACTS,
      answer: { status: 404, body: none },
    });
    const withNone = fileOf(made, 'answer-none.json', { value: [] });
    const when = (r: WireResponse, json: unknown) =>
      r.status === 404 && at(json, 'message') === none.message;
    expect(failing(readerOf(withNone, when, () => yes([])))).toEqual([]);
    const cut = fileOf(withNone, 'answer-none.json', { answer: { status: 404, text: '' } });
    const blind = readerOf(
      cut,
      (r) => r.status === 404,
      () => yes([]),
    );
    expect(failing(blind)).toContain('answer-none.json is read as recorded');
  });

  it('an ordinary answer of STATUS_ONLY with a body that the page does not show', () => {
    const made = fileOf(remove, 'answer.json', { answer: { status: 204, body: { done: true } } });
    expect(failing(made)).toEqual([FILES]);
  });

  it.each([
    ['no page', { page: undefined }],
    ['a page of another host', { page: 'https://example.com/linkedin' }],
    ['a page of a host that looks like it', { page: 'https://www.linkedin.com.x.example/legal' }],
    ['a page without https', { page: 'http://learn.microsoft.com/en-us/linkedin' }],
    ['no day', { read: undefined }],
    ['a day in another form', { read: '24-12-2026' }],
    ['a day that does not exist', { read: '2026-02-30' }],
    ['no word on whether it is confirmed', { confirmed: undefined }],
    ['a text for confirmed', { confirmed: 'yes' }],
    ['not confirmed and no note', { confirmed: false, note: undefined }],
    ['not confirmed and an empty note', { confirmed: false, note: ' ' }],
  ])('%s', (_name, more) => {
    for (const name of Object.keys(body.files)) {
      expect(failing(fileOf(body, name, more))).toEqual([factsOf(name)]);
    }
  });

  it('pages of both hosts, and what is not confirmed with its note, pass', () => {
    const page = 'https://www.linkedin.com/legal/l/api-terms-of-use';
    expect(failing(fileOf(body, 'answer.json', { page }))).toEqual([]);
    const more = { confirmed: false, note: 'no page shows the state' };
    expect(failing(fileOf(body, 'answer.json', more))).toEqual([]);
  });

  it('a value that is not said, also when the reader has nothing to say either', () => {
    const made = fileOf(body, 'answer.json', { value: undefined });
    expect(failing(made)).toEqual([DONE, DONE_NEW]);
    const silent = readerOf(
      made,
      (r) => body.entry.read(r).ok,
      () => yes(undefined),
    );
    expect(failing(silent)).toContain(DONE);
  });

  it.each([
    ['a class nobody knows', { class: 'broken', code: 'invalid', retryAfterMs: null }],
    ["a code in LinkedIn's words", { class: 'refused', code: 'Not found', retryAfterMs: null }],
    ['no wait', { class: 'refused', code: 'invalid' }],
  ])('an error with %s, also when the reader says the same', (_name, error) => {
    const made = readerOf(
      fileOf(body, 'error-invalid.json', { error }),
      (_r, json) => at(json, 'serviceErrorCode') === 100,
      () => ({ ok: false, error: error as WireError }),
    );
    expect(failing(made)).toEqual([factsOf('error-invalid.json')]);
  });

  it.each<[string, object]>([
    ...[102, 302, 408, 500, 503].map((status): [string, object] => [
      `of status ${status}`,
      { ...ERROR, status },
    ]),
    ['of status 413 without a body', { status: 413 }],
    ['of status 413 with a page of HTML', { status: 413, text: '<html></html>' }],
  ])('an error %s recorded as more than unclear', (_name, answer) => {
    const { status } = answer as { status: number };
    const made = readerOf(
      fileOf(body, 'error-invalid.json', { answer }),
      (r, json) =>
        r.status === status && (status === 413 || at(json, 'serviceErrorCode') !== undefined),
      () => no('refused', 'invalid'),
    );
    expect(failing(made)).toEqual([ERR]);
  });

  it('an error of status 500 recorded as unclear passes', () => {
    const made = fileOf(body, 'error-late.json', {
      ...FACTS,
      answer: { ...ERROR, status: 500 },
      error: no('unclear', 'unclear').error,
    });
    expect(failing(made)).toEqual([]);
  });

  it.each([
    ['no status', { body: good('open') }],
    ['no body', { status: 200 }],
    ['body and text', { status: 200, body: good('open'), text: text(good('open')) }],
    ['a header in capitals', { status: 200, body: good('open'), headers: { ETag: '5' } }],
    ['a member the form does not have', { status: 200, body: good('open'), header: {} }],
  ])('an answer with %s', (_name, answer) => {
    expect(failing(fileOf(body, 'answer-open.json', { answer }))).toContain(OPEN);
  });
});

describe('an answer that is misread', () => {
  it('a good answer read as another value', () => {
    const made = readerOf(
      body,
      (r, json) => r.status === 200 && at(json, 'state') === 'open',
      asDone,
    );
    expect(failing(made)).toEqual([OPEN, OPEN_NEW]);
  });

  it('a member too much in the value, undefined too', () => {
    const made = readerOf(
      body,
      (r) => body.entry.read(r).ok,
      (r) => {
        const answer = body.entry.read(r) as { ok: true; value: object };
        return yes({ ...answer.value, url: undefined });
      },
    );
    expect(failing(made)).toContain(DONE);
  });

  it.each<[string, WireAnswer<unknown>]>([
    ['as good', asDone()],
    ['with another class', no('later', 'invalid')],
    ['with another code', no('refused', 'other')],
    ['with a wait', no('refused', 'invalid', 5)],
  ])('an error read %s', (_name, answer) => {
    const made = readerOf(
      body,
      (_r, json) => at(json, 'serviceErrorCode') === 100,
      () => answer,
    );
    expect(failing(made)).toEqual([ERR]);
  });

  const isWhole = (r: WireResponse) => body.entry.read(r).ok;
  const firstId = (x: unknown): string | null =>
    textOf(at(x, 'id')) ??
    Object.values(Object(typeof x === 'object' ? x : null))
      .map(firstId)
      .find((id) => id !== null) ??
    null;
  it.each<[string, (json: unknown) => WireAnswer<unknown>]>([
    [
      'stumbles over a member it does not know',
      (json) =>
        Object.keys(at(json, 'elements', 0) as object).length > 1
          ? no('unclear', 'unclear')
          : yes({ id: URN, state: at(json, 'state') }),
    ],
    [
      'takes the first member for the id',
      (json) =>
        yes({ id: Object.values(at(json, 'elements', 0) as object)[0], state: at(json, 'state') }),
    ],
    [
      'takes the last member for the state',
      (json) => yes({ id: URN, state: Object.values(json as object).at(-1) }),
    ],
    [
      'takes the first id it finds at any depth',
      (json) => yes({ id: firstId(json), state: at(json, 'state') }),
    ],
  ])('a reader that %s', (_name, answer) => {
    const made = readerOf(body, isWhole, (r) => answer(readJson(r.body)));
    expect(failing(made)).toEqual([DONE_NEW, OPEN_NEW]);
  });

  it.each([0, -1])('a reader that takes the entry at %i of a map by numbers', (place) => {
    const results = { 1000001: { name: 'One' }, 1000002: { name: 'Two' } };
    const names = place === 0 ? ['One', 'Two'] : ['Two', 'One'];
    const nameIn = (r: WireResponse) => {
      const all = Object.values(Object(at(readJson(r.body), 'results')));
      return textOf(at(all.at(place), 'name'));
    };
    const made: Made = {
      ...body,
      entry: {
        ...body.entry,
        read: (r) => {
          const name = nameIn(r);
          return lost(r, [200]) ?? (name === null ? no('unclear', 'unclear') : yes(name));
        },
        needs: ['body.results'],
      },
      files: {
        'request.json': body.files['request.json'] as string,
        'answer.json': answerFile({ status: 200, body: { results } }, names[0]),
        'error-invalid.json': ERROR_FILE,
      },
    };
    expect(failing(made)).toEqual([DONE_NEW]);
  });

  it('a missing id read as a good answer', () => {
    const made = readerOf(
      body,
      (r, json) => r.status === 200 && Array.isArray(at(json, 'elements')),
      (r) => yes({ id: URN, state: at(readJson(r.body), 'state') }),
    );
    expect(failing(made)).toEqual([...needOf('body.elements.0.id'), ...needOf('body.state')]);
  });

  it.each<[string, (id: unknown) => boolean, number]>([
    ['none', (id) => id === undefined, 0],
    ['null', (id) => id === null, 1],
    ['an empty text', (id) => id === '', 2],
  ])('%s in the place of an id believed, or taken for a refusal', (_name, isSo, which) => {
    const when = (r: WireResponse, json: unknown) =>
      r.status === 200 && at(json, 'state') === 'done' && isSo(at(json, 'elements', 0, 'id'));
    const expected = [needOf('body.elements.0.id')[which]];
    expect(failing(readerOf(body, when, asDone))).toEqual(expected);
    expect(failing(readerOf(body, when, () => no('refused', 'invalid')))).toEqual(expected);
    const inHeader = readerOf(
      header,
      (r) => r.status === 201 && r.body.length === 0 && isSo(r.headers['x-restli-id']),
      () => yes(URN),
    );
    // Without a body and without its header a new post is the same answer twice.
    expect(failing(inHeader)).toEqual([
      needOf('headers.x-restli-id')[which],
      ...(which === 0 ? [NO_JSON] : []),
    ]);
  });

  it.each([500, 503, 302, 408, 202])('a good answer with status %i believed', (status) => {
    const isIt = (r: WireResponse) => r.status === status;
    const name = statusOf(status);
    expect(failing(readerOf(body, (r, json) => isIt(r) && !!at(json, 'state'), asDone))).toEqual([
      name,
    ]);
    expect(failing(readerOf(body, isIt, () => no('later', 'busy')))).toEqual([name]);
    expect(failing(readerOf(header, isIt, () => yes(URN)))).toEqual([name]);
    expect(failing(readerOf(remove, isIt, () => yes(null)))).toEqual([name]);
    expect(failing(readerOf(finish, isIt, () => yes({ whole: '1' })))).toEqual([name]);
  });

  it('a second good answer believed with status 500, or by half of it', () => {
    const isOpen = (r: WireResponse) => new TextDecoder().decode(r.body).startsWith('{"open"');
    const made = fileOf(body, 'answer-open.json', {
      answer: { status: 200, body: { open: 1, ...good('open') } },
    });
    const believes = (when: (r: WireResponse) => boolean) =>
      failing(readerOf(made, (r) => isOpen(r) && when(r), asDone));
    expect(believes((r) => r.status === 500)).toEqual([statusOf(500)]);
    expect(believes((r) => readJson(r.body) === undefined)).toEqual([HALF]);
  });

  it.each<[string, Made]>([
    ['a body', body],
    ['an id in a header', header],
    ['a part', part],
  ])('a reader that believes every 2xx: %s', (_name, made) => {
    const status = made === header ? 201 : 200;
    const every2xx = entryOf(made, {
      read: (r) => made.entry.read(r.status >= 200 && r.status <= 299 ? { ...r, status } : r),
    });
    expect(failing(every2xx)).toEqual([statusOf(202)]);
  });

  it('a body that lacks its last sign alone, believed for the ids that stand in it', () => {
    const repaired = (r: WireResponse) => ({
      ...r,
      body: new TextEncoder().encode(`${new TextDecoder().decode(r.body)}}`),
    });
    const made = readerOf(
      body,
      (r) => r.status === 200 && readJson(r.body) === undefined,
      (r) => body.entry.read(repaired(r)),
    );
    expect(failing(made)).toEqual([HALF]);
  });

  it('a good answer in a list of one, believed for what stands in it', () => {
    const isListed = (r: WireResponse) => {
      const json = readJson(r.body);
      return r.status === 200 && Array.isArray(json) && at(json, 0, 'elements') !== undefined;
    };
    expect(failing(readerOf(body, isListed, asDone))).toEqual([NO_OBJECT]);
  });

  it('a body cut in the middle, believed for how it begins', () => {
    const long = text(good('done')).length;
    const when = (r: WireResponse) =>
      r.status === 200 &&
      r.body.length < long - 1 &&
      new TextDecoder().decode(r.body).startsWith('{"elements":[{"id":"urn:') &&
      readJson(r.body) === undefined;
    expect(failing(readerOf(body, when, asDone))).toEqual([HALF]);
  });

  const starts = (r: WireResponse, sign: string) => r.body[0] === sign.charCodeAt(0);
  const isHalf = (r: WireResponse) =>
    r.body.length > 2 && starts(r, '{') && readJson(r.body) === undefined;
  const isBraces = (r: WireResponse) => r.body.length === 2 && starts(r, '{');
  it.each<[string, (r: WireResponse) => boolean, string]>([
    ['half a body', (r) => r.status === 200 && isHalf(r), HALF],
    ['an empty body', (r) => r.status === 200 && r.body.length === 0, NO_JSON],
    ['a word', (r) => r.status === 200 && starts(r, 'O'), NO_JSON],
    ['a page of HTML', (r) => r.status === 200 && starts(r, '<'), NO_JSON],
    ['{}', (r) => r.status === 200 && isBraces(r), EMPTY],
    ['null', (r) => r.status === 200 && starts(r, 'n'), NO_OBJECT],
    ['a number', (r) => r.status === 200 && starts(r, '0'), NO_OBJECT],
    ['a list', (r) => r.status === 200 && starts(r, '['), NO_OBJECT],
    ['a page of HTML with 400', (r) => r.status === 400 && starts(r, '<'), HTML_400],
  ])('%s believed, refused or thrown at', (_name, when, name) => {
    const throws = () => {
      throw new Error('broken');
    };
    for (const answer of [asDone, () => no('refused', 'invalid'), throws]) {
      expect(failing(readerOf(body, when, answer))).toEqual([name]);
      // A delete whose answer cannot be read is not a delete.
      expect(failing(readerOf(remove, when, answer))).toEqual([name]);
    }
  });

  it('a delete or an upload that believes every 2xx', () => {
    const is2xx = (r: WireResponse) => r.status >= 200 && r.status <= 299;
    for (const made of [remove, upload]) {
      expect(failing(readerOf(made, is2xx, () => yes(null)))).toEqual([
        HALF,
        NO_JSON,
        EMPTY,
        NO_OBJECT,
        statusOf(202),
      ]);
    }
  });

  it('a delete recorded with 200, which the page does not promise', () => {
    const made = fileOf(remove, 'answer.json', { answer: { status: 200 } });
    const reader = readerOf(
      made,
      (r) => r.status === 200 && r.body.length === 0,
      () => yes(null),
    );
    expect(failing(reader)).toEqual([NO_JSON]);
  });

  it('a video.finish that believes half a body, or a body that is no JSON', () => {
    const believes = (when: (r: WireResponse) => boolean) =>
      failing(
        readerOf(
          finish,
          (r) => r.status === 200 && when(r),
          () => yes({ whole: '1' }),
        ),
      );
    expect(believes(isHalf)).toEqual([HALF]);
    expect(believes((r) => starts(r, '<'))).toEqual([NO_JSON]);
    expect(believes((r) => starts(r, 'O'))).toEqual([NO_JSON]);
  });

  it('a video.finish that refuses {}, or reads something else in it', () => {
    const when = (r: WireResponse) => r.status === 200 && isBraces(r);
    for (const answer of [no('unclear', 'unclear'), yes({ whole: '0' })]) {
      expect(failing(readerOf(finish, when, () => answer))).toEqual([EMPTY_GOOD]);
    }
  });

  const kinds: [string, (r: WireResponse) => boolean][] = [
    ['an empty body', (r) => r.body.length === 0],
    ['a cut body', isHalf],
    ['a body that is no JSON', (r) => starts(r, '<') || starts(r, 'O')],
  ];
  const wrong: [string, (status: number) => WireAnswer<unknown>][] = [
    ['not sent', (status) => (status === 429 ? no('later', 'rate') : no('sign_in', 'signed_out'))],
    ['refused', () => no('refused', 'no_right')],
    ['not there', () => no('not_found', 'gone')],
    ['a good answer', () => yes(null)],
  ];
  describe.each(REFUSALS)('a %i that nobody can read', (status) => {
    it.each(kinds)('%s, taken for more than unclear', (what, isIt) => {
      for (const made of [body, header, remove, finish, upload, part]) {
        for (const [, answer] of wrong) {
          const reader = readerOf(
            made,
            (r) => r.status === status && isIt(r),
            () => answer(status),
          );
          expect(failing(reader)).toEqual([`a status ${status} with ${what} is unclear`]);
        }
      }
    });
  });

  it('a 429 without a body that is believed for its wait', () => {
    const made = readerOf(
      body,
      (r) => r.status === 429 && r.headers['retry-after'] !== undefined,
      (r) => no('later', 'rate', Number(r.headers['retry-after']) * 1_000),
    );
    expect(failing(made)).toEqual(unreadableOf(429));
  });

  it('a cut error whose status and message are searched for in the text', () => {
    const made = readerOf(
      body,
      (r) => new RegExp(`"message":".*"status":${r.status}`).test(new TextDecoder().decode(r.body)),
      () => no('refused', 'invalid'),
    );
    expect(failing(made)).toEqual(REFUSALS.map((s) => `a status ${s} with a cut body is unclear`));
  });

  it("an unclear answer with LinkedIn's words as its code", () => {
    const made = readerOf(
      body,
      (r) => r.status === 500,
      () => no('unclear', 'Internal error'),
    );
    expect(failing(made)).toEqual([statusOf(500)]);
  });

  it('digits lost in a long bare number, also beside unknown members', () => {
    const long = '{"elements":[{"id":7000000000000000001}],"state":"done"}';
    const value = { id: '7000000000000000001', state: 'done' };
    const made = fileOf(body, 'answer.json', { answer: { status: 200, text: long }, value });
    expect(failing(made)).toEqual([]);
    const sloppy = readerOf(
      made,
      (r) => body.entry.read(r).ok,
      (r) => {
        const json = JSON.parse(new TextDecoder().decode(r.body));
        return yes({ id: String(json.elements[0].id), state: json.state });
      },
    );
    expect(failing(sloppy)).toEqual([DONE, DONE_NEW]);
    // The same number written into "body", where a JavaScript tool would round it.
    const inBody = text({ ...FACTS, answer: { status: 200, body: 0 }, value }).replace(
      '"body":0',
      `"body":${long}`,
    );
    expect(failing({ ...made, files: { ...made.files, 'answer.json': inBody } })).toEqual([]);
  });
});

describe('a notice', () => {
  it('fails when it builds a request', () => {
    expect(failing(entryOf(notice, { build: body.entry.build }))).toEqual([FILES]);
  });

  it('fails with a request.json, with a status and without answer.json', () => {
    const files = { ...notice.files, 'request.json': body.files['request.json'] as string };
    expect(failing({ ...notice, files })).toEqual([FILES]);
    const answer = { status: 200, body: NOTICE };
    expect(failing(fileOf(notice, 'answer.json', { answer }))).toContain(DONE);
    expect(failing({ ...notice, files: {} })).toContain(FILES);
  });

  it('fails when half a body, none, {} or a missing action counts', () => {
    expect(failing(entryOf(notice, { read: () => yes(['COMMENT']) }))).toEqual([
      ...needOf('body.notifications.0.action'),
      HALF,
      NO_JSON,
      EMPTY,
      NO_OBJECT,
    ]);
  });
});
