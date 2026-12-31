// @vitest-environment node
// The run over recorded answers fails for each fault it looks for, shown on a made-up request, a made-up
// removal and a made-up list. `failing` names the cases that fail, so that a fault caught by chance does
// not count.
import type { WireAnswer, WireError, WireRequest, WireResponse } from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { POSTS_HOST } from '../../src/constants.ts';
import { readJson } from '../../src/json.ts';
import { at, isId } from '../../src/read.ts';
import { del, get, patch } from '../../src/request.ts';
import type { Recorded } from './requests.ts';
import { casesOf, type Files } from './run.ts';

const FACTS = {
  page: 'https://developers.google.com/my-business/reference/rest/v4/accounts.locations.localPosts',
  read: '2026-12-24',
  confirmed: true,
  note: '',
};
const MADE_UP = { ...FACTS, confirmed: false, note: 'the state is made up' };
const no = (kind: WireError['class'], code: string) => ({
  ok: false as const,
  error: { class: kind, code, retryAfterMs: null },
});

// ---------- a request and a reader that are right ----------

const POSTS = '/v4/accounts/1001/locations/2001/localPosts';
const build = () =>
  patch(POSTS_HOST, `${POSTS}/3001`, { updateMask: 'summary' }, { summary: 'Hi' });

/** What every reader has to ask first, as `errorOf` will. */
function lost(r: WireResponse): WireAnswer<never> | null {
  const error = at(readJson(r.body), 'error');
  if (r.status === 400 && at(error, 'status') === 'INVALID_ARGUMENT') {
    return no('refused', 'invalid');
  }
  return r.status === 200 && error === undefined ? null : no('unclear', 'unknown');
}
const idIn = (x: unknown): string | null => (isId(x) ? x : null);
function read(r: WireResponse): WireAnswer<unknown> {
  const json = readJson(r.body);
  const id = idIn(at(json, 'data', 0, 'id'));
  const state = at(json, 'state');
  if (state !== 'done' && state !== 'open') return lost(r) ?? no('unclear', 'unreadable');
  return (
    lost(r) ?? (id === null ? no('unclear', 'unreadable') : { ok: true, value: { id, state } })
  );
}
const right: Recorded = { build, read, needs: ['data.0.id', 'state'] };

const text = (x: unknown) => JSON.stringify(x);
const REQUEST = {
  method: 'PATCH',
  host: POSTS_HOST,
  path: `${POSTS}/3001`,
  query: { updateMask: 'summary' },
  headers: { 'x-goog-api-format-version': '2', 'content-type': 'application/json' },
  body: { summary: 'Hi' },
};
const good = (state: string) => ({ data: [{ id: '9001' }], state });
const ANSWER = { status: 200, headers: {}, body: good('done') };
const ERROR = {
  status: 400,
  body: { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'Invalid argument' } },
};
const files: Files = {
  'request.json': text({ ...FACTS, request: REQUEST }),
  'answer.json': text({ ...FACTS, answer: ANSWER, value: { id: '9001', state: 'done' } }),
  'answer-open.json': text({
    ...MADE_UP,
    answer: { status: 200, body: good('open') },
    value: { id: '9001', state: 'open' },
  }),
  'error-invalid.json': text({ ...FACTS, answer: ERROR, error: no('refused', 'invalid').error }),
};

/** A file with other members; `undefined` takes one out. */
const changed = (name: string, more: object): Files => ({
  ...files,
  [name]: text({ ...JSON.parse(files[name] as string), ...more }),
});
const withoutFile = (name: string): Files =>
  Object.fromEntries(Object.entries(files).filter(([n]) => n !== name));

/** The names of the cases that fail, without the key. */
function failing(entry: Recorded, all: Files = files, key = 'made.up'): string[] {
  return casesOf(key, entry, all).flatMap(({ name, run }) => {
    expect(name.startsWith(`[${key}] `)).toBe(true);
    try {
      run();
      return [];
    } catch {
      return [name.slice(key.length + 3)];
    }
  });
}
/** The right reader, changed for the answers `when` picks. */
const reader = (
  when: (r: WireResponse, json: unknown) => boolean,
  answer: (r: WireResponse) => WireAnswer<unknown>,
): Recorded => ({
  ...right,
  read: (r) => (when(r, readJson(r.body)) ? answer(r) : read(r)),
});
const built = (change: (r: WireRequest) => object): Recorded => ({
  ...right,
  build: () => ({ ...build(), ...change(build()) }) as WireRequest,
});
const waiting = (kind: WireError['class']) => ({
  ok: false as const,
  error: { class: kind, code: 'unknown', retryAfterMs: 1000 },
});
const asGood = () => ({ ok: true as const, value: { id: '9001', state: 'done' } });

const BUILT = 'request.json is what is built';
const DONE = 'answer.json is read as recorded';
const OPEN = 'answer-open.json is read as recorded';
const ERR = 'error-invalid.json is read as recorded';
const factsOf = (name: string) => `${name} names its page and day`;
const goodAt = (status: number) => `a good body with status ${status} is unclear`;
/** The statuses of those cases, in the order of the run. */
const NOT_GOOD = [500, 302, 408, 201, 202, 204, 206, 400, 401, 403, 404, 409, 410, 429];
const ALL_GOOD_AT = NOT_GOOD.map(goodAt);
const BARE = "a 4xx without Google's error is unclear";
const ELSEWHERE = "Google's error under another status is unclear";
const SCALAR = 'a 200 that is no object is unclear';
const WORD = 'a word nobody named is unclear';
const PAGE_400 = 'a status 400 with a page of HTML is unclear';
const KINDS = 'no member of another kind makes it throw';
const OWN_ERRORS = "Google's own errors are errors";
/** The plants that change what is recorded in `error-invalid.json` alone. */
const isRecordedError = (json: unknown) => at(json, 'error', 'message') === 'Invalid argument';

it('passes when all is right, with more than ten cases of different names', () => {
  expect(failing(right)).toEqual([]);
  const names = casesOf('made.up', right, files).map((c) => c.name);
  expect(new Set(names).size).toBe(names.length);
  expect(names).toEqual(
    [
      'has its files',
      ...Object.keys(files).sort().map(factsOf),
      BUILT,
      DONE,
      'answer.json with unknown members is read the same',
      OPEN,
      'answer-open.json with unknown members is read the same',
      ERR,
      'answer.json without data.0.id is unclear',
      'answer.json without state is unclear',
      'half a body is unclear',
      'a body that is no JSON is unclear',
      'a body of {} is unclear',
      'a good body with status 500 is unclear',
      'a good body with status 302 is unclear',
      'a good body with status 408 is unclear',
      ...['201', '202', '204', '206', '400', '401', '403', '404', '409', '410', '429'].map(
        (status) => `a good body with status ${status} is unclear`,
      ),
      "a 4xx without Google's error is unclear",
      "Google's error under another status is unclear",
      'a 200 that is no object is unclear',
      'a word nobody named is unclear',
      'a status 400 with a page of HTML is unclear',
      'no member of another kind makes it throw',
      "Google's own errors are errors",
    ].map((name) => `[made.up] ${name}`),
  );
});

describe('a request that is not the recorded one', () => {
  it.each<[string, (r: WireRequest) => object]>([
    ['another method', () => ({ method: 'POST' })],
    ['another path', (r) => ({ url: r.url.replace('/localPosts', '/posts') })],
    ['another id', (r) => ({ url: r.url.replace('3001', '3002') })],
    ['another version', (r) => ({ url: r.url.replace('/v4/', '/v1/') })],
    [
      'another of the three hosts',
      (r) => ({ url: r.url.replace('mybusiness.', 'mybusinessaccountmanagement.') }),
    ],
    ['a fourth host', (r) => ({ url: r.url.replace('googleapis.com', 'example.com') })],
    ['no https', (r) => ({ url: r.url.replace('https:', 'http:') })],
    ['another value in the query', (r) => ({ url: r.url.replace('=summary', '=event') })],
    ['a member too much in the query', (r) => ({ url: `${r.url}&pageSize=1` })],
    ['a member missing in the query', (r) => ({ url: r.url.replace(/\?.*/, '') })],
    ['a member twice in the query', (r) => ({ url: `${r.url}&updateMask=summary` })],
    ['a member without a value', (r) => ({ url: `${r.url}&updateMask` })],
    ['another body', () => ({ body: '{"summary":"Ho"}' })],
    ['a member too much in the body', () => ({ body: '{"summary":"Hi","topicType":"EVENT"}' })],
    ['no body', () => ({ body: undefined })],
    ['another header', (r) => ({ headers: { ...r.headers, accept: '*/*' } })],
    [
      'no format version',
      (r) => ({
        headers: {
          authorization: r.headers.authorization,
          'content-type': 'application/json',
        },
      }),
    ],
    ['an account', () => ({ account: 'accounts/1001' })],
    ['a fragment', (r) => ({ url: `${r.url}#x` })],
    ['a second query', (r) => ({ url: `${r.url}?a=1` })],
    [
      'no token',
      (r) => ({
        headers: {
          'x-goog-api-format-version': '2',
          'content-type': r.headers['content-type'],
        },
      }),
    ],
    [
      'another token',
      (r) => ({ headers: { ...r.headers, authorization: 'OAuth {{secret:oauthAccessToken}}' } }),
    ],
    [
      'a secret in another header',
      (r) => ({ headers: { ...r.headers, x: '{{secret:clientId}}' } }),
    ],
    ['a secret too many', () => ({ secrets: ['oauthAccessToken', 'clientId'] })],
    ['a secret that is not named', () => ({ secrets: [] })],
    ['a limit the file does not show', () => ({ maxResponseBytes: 8_388_608 })],
    ['an upload', () => ({ uploadOf: 'picture' })],
  ])('%s', (_name, change) => {
    expect(failing(built(change))).toEqual([BUILT]);
  });

  it('a build that throws', () => {
    const throws = { ...right, build: () => get(POSTS_HOST, '/no/path', {}) };
    expect(failing(throws)).toEqual([BUILT]);
  });

  it('a fourth host or a secret in the wrong place, also when the file says the same', () => {
    const host = 'mybusiness.example.com';
    const elsewhere = built((r) => ({ url: r.url.replace(POSTS_HOST, host) }));
    const there = changed('request.json', { request: { ...REQUEST, host } });
    expect(failing(elsewhere, there)).toEqual([BUILT]);

    const x = '{{secret:clientId}}';
    const leaking = built((r) => ({ headers: { ...r.headers, x } }));
    const headers = { ...REQUEST.headers, x };
    const leaked = changed('request.json', { request: { ...REQUEST, headers } });
    expect(failing(leaking, leaked)).toEqual([BUILT]);
  });

  it('a file with a member the form does not have', () => {
    const wrong = changed('request.json', { request: { ...REQUEST, account: '3001' } });
    expect(failing(right, wrong)).toEqual([BUILT]);
  });

  it('a digit too few in a long bare number', () => {
    const long = (body: string): Recorded => built(() => ({ body }));
    const all = {
      ...files,
      'request.json': (files['request.json'] as string).replace('"Hi"', '17841400000000001'),
    };
    expect(failing(long('{"summary":17841400000000001}'), all)).toEqual([]);
    expect(failing(long('{"summary":17841400000000000}'), all)).toEqual([BUILT]);
    expect(failing(long('{"summary":"17841400000000001"}'), all)).toEqual([BUILT]);
  });
});

describe('a file that is missing or wrong', () => {
  it('no request.json', () => {
    expect(failing(right, withoutFile('request.json'))).toEqual(['has its files', BUILT]);
  });

  it('no answer.json', () => {
    const names = failing(right, withoutFile('answer.json'));
    expect(names).toContain('has its files');
    expect(names).toContain(DONE);
  });

  it('no error-<case>.json, also with an error.json', () => {
    const { 'error-invalid.json': error, ...rest } = files;
    expect(failing(right, rest)).toEqual(['has its files']);
    expect(failing(right, { ...rest, 'error.json': error as string })).toEqual(['has its files']);
  });

  it('no file at all', () => {
    expect(failing(right, {}).length).toBeGreaterThan(5);
  });

  it('a file nobody reads, for its name is wrong', () => {
    const all = { ...files, 'anwser-late.json': files['answer.json'] as string };
    expect(failing(right, all)).toContain('has its files');
  });

  it('a file that is no JSON', () => {
    const all = { ...files, 'answer-open.json': '{' };
    expect(failing(right, all)).toEqual(
      expect.arrayContaining([factsOf('answer-open.json'), OPEN]),
    );
  });

  it.each([404, 302, 201])(
    'an ordinary answer of status %i, also when it is believed',
    (status) => {
      const all = changed('answer.json', { answer: { ...ANSWER, status } });
      const entry = reader(
        (r, json) => r.status === status && at(json, 'state') === 'done',
        asGood,
      );
      expect(failing(entry, all)).toContain('has its files');
    },
  );

  it.each([102, 304, 503, 201, 204])(
    'a good answer of status %i, also when it is believed',
    (status) => {
      const all = changed('answer-open.json', { answer: { status, body: good('open') } });
      const entry = reader(
        (r, json) => r.status === status && at(json, 'state') === 'open' && !!at(json, 'data', 0),
        () => ({ ok: true, value: { id: '9001', state: 'open' } }),
      );
      expect(failing(entry, all)).toEqual(
        NOT_GOOD.includes(status) ? [OPEN, goodAt(status)] : [OPEN],
      );
    },
  );

  it('a good answer of status 400 fails, also when it is believed: 200 alone is one', () => {
    const all = changed('answer-open.json', { answer: { status: 400, body: good('open') } });
    const entry = reader(
      (r, json) => r.status === 400 && at(json, 'state') === 'open' && !!at(json, 'data', 0),
      () => ({ ok: true, value: { id: '9001', state: 'open' } }),
    );
    expect(failing(entry, all)).toEqual([OPEN, goodAt(400)]);
  });

  it.each([
    'https://support.google.com/business/answer/1',
    'https://docs.cloud.google.com/docs/quotas',
    'https://google.aip.dev/193',
  ])('takes the page %s', (page) => {
    expect(failing(right, changed('request.json', { page }))).toEqual([]);
  });

  it('an invented variant marked confirmed', () => {
    const all = changed('answer-open.json', { confirmed: true });
    expect(failing(right, all)).toEqual([factsOf('answer-open.json')]);
  });

  it.each([
    ['no page', { page: undefined }],
    ['a page of another host', { page: 'https://example.com/docs' }],
    ['a page of a host that looks like it', { page: 'https://developers.google.com.x.example/' }],
    ['an interface of Google', { page: 'https://mybusiness.googleapis.com/v4/accounts' }],
    ['a page without https', { page: 'http://developers.google.com/my-business' }],
    ['no day', { read: undefined }],
    ['a day in another form', { read: '24-12-2026' }],
    ['a day that does not exist', { read: '2026-02-30' }],
    ['no word on whether it is confirmed', { confirmed: undefined }],
    ['a text for confirmed', { confirmed: 'yes' }],
    ['not confirmed and no note', { confirmed: false, note: undefined }],
    ['not confirmed and an empty note', { confirmed: false, note: ' ' }],
  ])('%s', (_name, more) => {
    for (const name of Object.keys(files)) {
      expect(failing(right, changed(name, more))).toEqual([factsOf(name)]);
    }
  });

  it('not confirmed, with its note, passes', () => {
    const all = changed('answer.json', { confirmed: false, note: 'no page shows the state' });
    expect(failing(right, all)).toEqual([]);
  });

  it('a value that is not said', () => {
    expect(failing(right, changed('answer.json', { value: undefined }))).toEqual([
      DONE,
      'answer.json with unknown members is read the same',
    ]);
    // Also when the reader has nothing to say either.
    const silent = reader(
      (r) => read(r).ok,
      () => ({ ok: true, value: undefined }),
    );
    expect(failing(silent, changed('answer.json', { value: undefined }))).toContain(DONE);
  });

  it.each([
    ['a class nobody knows', { class: 'broken', code: 'invalid', retryAfterMs: null }],
    [
      "a code in Google's words",
      { class: 'refused', code: 'Invalid parameter', retryAfterMs: null },
    ],
    ['no wait', { class: 'refused', code: 'invalid' }],
  ])('an error with %s, also when the reader says the same', (_name, error) => {
    const entry = reader(
      (r) => r.status === 400 && isRecordedError(readJson(r.body)),
      () => ({ ok: false, error: error as WireError }),
    );
    const all = changed('error-invalid.json', { error });
    expect(failing(entry, all)).toEqual([factsOf('error-invalid.json')]);
  });

  it.each([500, 503, 408, 302, 200, 201])(
    'an error of status %i recorded as more than unclear',
    (status) => {
      const entry = reader(
        (r) => r.status === status && isRecordedError(readJson(r.body)),
        () => no('refused', 'invalid'),
      );
      const all = changed('error-invalid.json', { answer: { ...ERROR, status } });
      expect(failing(entry, all)).toEqual([ERR]);
    },
  );

  it.each([
    ['no status', { body: good('open') }],
    ['neither body nor text', { status: 200 }],
    ['body and text', { status: 200, body: good('open'), text: text(good('open')) }],
    ['a header in capitals', { status: 200, body: good('open'), headers: { 'Retry-After': '5' } }],
    ['a member the form does not have', { status: 200, body: good('open'), header: {} }],
  ])('an answer with %s', (_name, answer) => {
    expect(failing(right, changed('answer-open.json', { answer }))).toContain(OPEN);
  });
});

describe('an answer that is misread', () => {
  it('a good answer read as another value', () => {
    const entry = reader(
      (_r, json) => at(json, 'state') === 'open',
      (r) => lost(r) ?? asGood(),
    );
    expect(failing(entry)).toEqual([
      OPEN,
      'answer-open.json with unknown members is read the same',
    ]);
  });

  it('a member too much in the value, undefined too', () => {
    const entry: Recorded = {
      ...right,
      read: (r) => {
        const answer = read(r);
        return answer.ok
          ? { ok: true, value: { ...(answer.value as object), url: undefined } }
          : answer;
      },
    };
    expect(failing(entry)).toContain(DONE);
  });

  it.each<[string, WireAnswer<unknown>]>([
    ['as good', asGood()],
    ['with another class', no('later', 'invalid')],
    ['with another code', no('refused', 'gone')],
    ['with a wait', { ok: false, error: { class: 'refused', code: 'invalid', retryAfterMs: 5 } }],
  ])('an error read %s', (_name, answer) => {
    const entry = reader(
      (_r, json) => isRecordedError(json),
      () => answer,
    );
    expect(failing(entry)).toEqual([ERR]);
  });

  it('a reader that stumbles over a member it does not know', () => {
    const entry = reader(
      (_r, json) => Object.keys(Object(at(json, 'data', 0))).length > 1,
      () => no('unclear', 'unreadable'),
    );
    expect(failing(entry)).toEqual([
      'answer.json with unknown members is read the same',
      'answer-open.json with unknown members is read the same',
    ]);
  });

  it('a reader that takes the first member for the id', () => {
    const entry = reader(
      (r, json) => lost(r) === null && at(json, 'data', 0, 'id') !== undefined,
      (r) => {
        const json = readJson(r.body);
        const [id] = Object.values(at(json, 'data', 0) as object);
        return { ok: true, value: { id, state: at(json, 'state') } };
      },
    );
    expect(failing(entry)).toContain('answer.json with unknown members is read the same');
  });

  it('a reader that takes the last member for the state', () => {
    const entry = reader(
      (r, json) => lost(r) === null && !!at(json, 'data', 0, 'id') && !!at(json, 'state'),
      (r) => ({
        ok: true,
        value: { id: '9001', state: Object.values(readJson(r.body) as object).at(-1) },
      }),
    );
    expect(failing(entry)).toEqual([
      'answer.json with unknown members is read the same',
      'answer-open.json with unknown members is read the same',
    ]);
  });

  it('a reader that takes the first id it finds at any depth', () => {
    const firstId = (x: unknown): string | null =>
      idIn(at(x, 'id')) ??
      Object.values(Object(typeof x === 'object' ? x : null))
        .map(firstId)
        .find((id) => id !== null) ??
      null;
    const entry = reader(
      (r, json) => lost(r) === null && !!at(json, 'data', 0, 'id') && !!at(json, 'state'),
      (r) => {
        const json = readJson(r.body);
        return { ok: true, value: { id: firstId(json), state: at(json, 'state') } };
      },
    );
    expect(failing(entry)).toEqual([
      'answer.json with unknown members is read the same',
      'answer-open.json with unknown members is read the same',
    ]);
  });

  it('a reader that does without a member that must be there', () => {
    const entry = reader((r, json) => lost(r) === null && Array.isArray(at(json, 'data')), asGood);
    const names = failing(entry);
    expect(names).toContain('answer.json without data.0.id is unclear');
    expect(names).toContain('answer.json without state is unclear');
  });

  it('a missing member read as a refusal', () => {
    const entry = reader(
      (r, json) =>
        lost(r) === null && at(json, 'state') !== undefined && !at(json, 'data', 0, 'id'),
      () => no('refused', 'invalid'),
    );
    expect(failing(entry)).toEqual(['answer.json without data.0.id is unclear']);
  });

  it('"needs" names what the answer does not hold, or nothing', () => {
    for (const path of [
      'data.1.id',
      'data[].id',
      'data.length',
      'paging',
      'state.x',
      'constructor',
    ]) {
      expect(failing({ ...right, needs: [path] })).toEqual([
        `answer.json without ${path} is unclear`,
      ]);
    }
    expect(failing({ ...right, needs: [] })).toEqual(['has its files']);
  });

  it.each(NOT_GOOD)('a good body with status %i believed', (status) => {
    const entry = reader((r, json) => r.status === status && at(json, 'state') === 'open', asGood);
    expect(failing(entry)).toEqual([goodAt(status)]);
  });

  it.each<[string, (r: WireResponse) => boolean, string[]]>([
    [
      'half a body',
      (r) =>
        r.status === 200 &&
        r.body[0] === 0x7b &&
        r.body.length > 2 &&
        readJson(r.body) === undefined,
      ['half a body is unclear', SCALAR],
    ],
    ['an empty body', (r) => r.body.length === 0, ['a body that is no JSON is unclear', BARE]],
    ['a word', (r) => r.body[0] === 0x4f, ['a body that is no JSON is unclear']],
    [
      'a page of HTML with 200',
      (r) => r.status === 200 && r.body[0] === 0x3c,
      ['a body that is no JSON is unclear'],
    ],
    [
      '{}',
      (r) => r.status === 200 && r.body.length === 2 && r.body[0] === 0x7b,
      ['a body of {} is unclear'],
    ],
    ['a page of HTML with 400', (r) => r.status === 400 && r.body[0] === 0x3c, [BARE, PAGE_400]],
  ])('%s believed, refused or thrown at', (_name, when, names) => {
    expect(failing(reader(when, asGood))).toEqual(names);
    expect(failing(reader(when, () => no('refused', 'invalid')))).toEqual(names);
    const throws = () => {
      throw new Error('broken');
    };
    expect(failing(reader(when, throws))).toEqual(names);
  });

  it('[good body beside an error] falls: the body is believed before the error is asked for', () => {
    const entry = reader((r, json) => {
      const isGood = at(json, 'state') === 'open' && !!at(json, 'data', 0, 'id');
      return r.status === 200 && isGood && at(json, 'error') !== undefined;
    }, asGood);
    expect(failing(entry)).toEqual([ELSEWHERE]);
  });

  it.each<[string, WireError['class'], number]>([
    ['no wait written as 0', 'later', 0],
    ['a wait on a refusal', 'refused', 5000],
    ['a wait on an unclear answer', 'unclear', 5000],
  ])('[wait] %s falls in the file, also when the reader says the same', (_name, kind, wait) => {
    const error: WireError = { class: kind, code: 'invalid', retryAfterMs: wait };
    const entry = reader(
      (_r, json) => isRecordedError(json),
      () => ({ ok: false, error }),
    );
    expect(failing(entry, changed('error-invalid.json', { error }))).toEqual([
      factsOf('error-invalid.json'),
    ]);
  });

  it('passes with the wait of a "later"', () => {
    const error: WireError = { class: 'later', code: 'rate', retryAfterMs: 5000 };
    const entry = reader(
      (_r, json) => isRecordedError(json),
      () => ({ ok: false, error }),
    );
    expect(failing(entry, changed('error-invalid.json', { error }))).toEqual([]);
  });

  it("an unclear answer with Google's words as its code", () => {
    const entry = reader(
      (r) => r.status === 500,
      () => no('unclear', 'Sorry, something went wrong'),
    );
    expect(failing(entry)).toEqual([goodAt(500), ELSEWHERE]);
  });

  it('digits lost in a long bare number, also beside unknown members', () => {
    const body = '{"data":[{"id":17841400000000001}],"state":"done"}';
    const all = changed('answer.json', {
      answer: { status: 200, text: body },
      value: { id: '17841400000000001', state: 'done' },
    });
    expect(failing(right, all)).toEqual([]);
    const sloppy = reader(
      (r, json) => lost(r) === null && !!at(json, 'data', 0, 'id') && !!at(json, 'state'),
      (r) => {
        const json = JSON.parse(new TextDecoder().decode(r.body));
        return { ok: true, value: { id: String(json.data[0].id), state: json.state } };
      },
    );
    expect(failing(sloppy, all)).toEqual([
      DONE,
      'answer.json with unknown members is read the same',
    ]);
    // The same number written into "body", where a JavaScript tool would round it.
    const bare = {
      ...all,
      'answer.json': (all['answer.json'] as string).replace(
        /"text":"(.*)"\},"value"/,
        `"body":${body}},"value"`,
      ),
    };
    expect(bare['answer.json']).toContain('"body":{"data":[{"id":17841400000000001');
    expect(failing(right, bare)).toEqual([]);
  });
});

describe('a removal, whose answer is the empty object', () => {
  const removal = () => del(POSTS_HOST, `${POSTS}/3001`);
  const removed = { ok: true as const, value: null };
  const isEmpty = (json: unknown) =>
    typeof json === 'object' &&
    json !== null &&
    !Array.isArray(json) &&
    Object.keys(json).length === 0;
  const strict: Recorded = {
    build: removal,
    read: (r) => lost(r) ?? (isEmpty(readJson(r.body)) ? removed : no('unclear', 'unreadable')),
    needs: [],
    emptyIs: null,
    emptyOnly: true,
  };
  /** Takes every object for done. */
  const loose: Recorded = {
    ...strict,
    read: (r) => {
      const json = readJson(r.body);
      const isObject = typeof json === 'object' && json !== null && !Array.isArray(json);
      return lost(r) ?? (isObject ? removed : no('unclear', 'unreadable'));
    },
  };
  const all: Files = {
    'request.json': text({
      ...FACTS,
      request: {
        method: 'DELETE',
        host: POSTS_HOST,
        path: `${POSTS}/3001`,
        query: {},
        headers: { 'x-goog-api-format-version': '2' },
      },
    }),
    'answer.json': text({ ...FACTS, answer: { status: 200, body: {} }, value: null }),
    'error-invalid.json': files['error-invalid.json'] as string,
  };
  const without = (entry: Recorded, ...members: (keyof Recorded)[]): Recorded =>
    Object.fromEntries(
      Object.entries(entry).filter(([name]) => !members.includes(name as keyof Recorded)),
    ) as unknown as Recorded;
  const EMPTY = 'a body of {} is read as emptyIs';
  const UNKNOWN = 'answer.json with unknown members is unclear';
  const SAME = 'answer.json with unknown members is read the same';

  it('passes, with ten cases or more', () => {
    expect(failing(strict, all)).toEqual([]);
    const names = casesOf('made.up', strict, all).map((c) => c.name);
    expect(names.length).toBeGreaterThanOrEqual(10);
    expect(names).toContain(`[made.up] ${UNKNOWN}`);
    expect(names).toContain(`[made.up] ${EMPTY}`);
  });

  it('emptyIs missing: "needs" may not be empty then, and {} must be unclear', () => {
    expect(failing(without(strict, 'emptyIs', 'emptyOnly'), all)).toEqual([
      'has its files',
      'answer.json with unknown members is read the same',
      'a body of {} is unclear',
    ]);
  });

  it.each([
    ['another value', 'gone'],
    ['undefined', undefined],
    ['an empty list', []],
  ])('emptyIs with %s, while {} is read as null', (_name, emptyIs) => {
    expect(failing({ ...strict, emptyIs }, all)).toEqual([EMPTY]);
  });

  it('emptyOnly with a reader that takes an object with members', () => {
    expect(failing(loose, all)).toEqual([UNKNOWN]);
  });

  it('without emptyOnly the unknown members must be read the same', () => {
    expect(failing(without(loose, 'emptyOnly'), all)).toEqual([]);
    expect(failing(without(strict, 'emptyOnly'), all)).toEqual([SAME]);
  });

  it('emptyOnly without emptyIs', () => {
    expect(failing(without(strict, 'emptyIs'), all)).toContain('has its files');
    // Also when "needs" is not empty, which alone would fail the same case.
    const named = { ...without(strict, 'emptyIs'), needs: ['name'] };
    expect(failing(named, all)).toContain('has its files');
    expect(failing(without(named, 'emptyOnly'), all)).not.toContain('has its files');
  });

  /** The strict removal that takes for done (or says) what `answer` gives, and else reads right. */
  const planted = (
    answer: (r: WireResponse, json: unknown) => WireAnswer<unknown> | null,
  ): Recorded => ({
    ...strict,
    read: (r) => answer(r, readJson(r.body)) ?? strict.read(r),
  });
  const is4xx = (r: WireResponse) => r.status >= 400 && r.status < 500;
  const gone = no('not_found', 'gone');
  const isGone = (json: unknown) => at(json, 'error', 'status') === 'NOT_FOUND';
  const word = (r: WireResponse, json: unknown): string | null => {
    const name = at(json, 'error', 'status');
    const isOwn = is4xx(r) && at(json, 'error', 'code') === r.status;
    return isOwn && typeof name === 'string' && name !== 'INVALID_ARGUMENT' ? name : null;
  };

  it.each<[string, string[], Recorded]>([
    [
      '[status alone] falls where a 404 has no error of Google, a foreign one or a good body',
      [goodAt(404), BARE, ELSEWHERE, WORD],
      planted((r) => (r.status === 404 ? gone : null)),
    ],
    [
      '[other 2xx] falls at a good body with status 201, 202, 204 and 206',
      [goodAt(201), goodAt(202), goodAt(204), goodAt(206)],
      planted((r, json) => (r.status > 200 && r.status < 300 && isEmpty(json) ? removed : null)),
    ],
    [
      "[4xx with an empty object] falls at every good body of a 4xx and a 4xx without Google's error",
      [408, 400, 401, 403, 404, 409, 410, 429].map(goodAt).concat(BARE),
      planted((r, json) => (is4xx(r) && isEmpty(json) ? removed : null)),
    ],
    [
      '[scalar as empty] falls at a 200 that is no object',
      [SCALAR],
      planted((r, json) =>
        r.status === 200 && json !== null && json !== undefined && !Object.keys(Object(json)).length
          ? removed
          : null,
      ),
    ],
    [
      '[throws at null] falls at a 200 that is no object',
      [SCALAR],
      planted((r, json) => {
        if (r.status !== 200 || json === undefined) return null;
        Object.keys(json as object);
        return null;
      }),
    ],
    [
      "[gone under 200] falls at Google's error under another status",
      [ELSEWHERE],
      planted((r, json) => (r.status === 200 && isGone(json) ? gone : null)),
    ],
    [
      "[gone under 500] falls at Google's error under another status",
      [ELSEWHERE],
      planted((r, json) => (r.status === 500 && isGone(json) ? gone : null)),
    ],
    [
      "[gone at any 4xx] falls at Google's error under another status",
      [ELSEWHERE],
      planted((r, json) =>
        is4xx(r) && isGone(json) && at(json, 'error', 'code') === r.status ? gone : null,
      ),
    ],
    [
      "[code unread] falls at Google's error under another status",
      [ELSEWHERE],
      planted((r, json) => (r.status === 404 && isGone(json) ? gone : null)),
    ],
    [
      '[foreign word as refusal] falls at a word nobody named and at one of another status',
      [ELSEWHERE, WORD],
      planted((r, json) => (word(r, json) === null ? null : no('refused', 'invalid'))),
    ],
    [
      '[foreign word as code] falls at a word nobody named and at one of another status',
      [ELSEWHERE, WORD, OWN_ERRORS],
      planted((r, json) => {
        const name = word(r, json);
        return name === null ? null : no('unclear', name.toLowerCase());
      }),
    ],
  ])('%s', (_name, names, entry) => {
    expect(failing(entry, all)).toEqual(names);
  });

  it('emptyIs does not excuse the other broken answers', () => {
    const blind = { ...strict, read: () => removed };
    expect(failing(blind, all)).toEqual([
      UNKNOWN,
      'error-invalid.json is read as recorded',
      'half a body is unclear',
      'a body that is no JSON is unclear',
      ...ALL_GOOD_AT,
      BARE,
      ELSEWHERE,
      SCALAR,
      WORD,
      PAGE_400,
      OWN_ERRORS,
    ]);
  });
});

describe('a list that may be empty', () => {
  const list: Recorded = {
    ...right,
    read: (r) =>
      r.status === 200 && new TextDecoder().decode(r.body) === '{}'
        ? { ok: true, value: [] }
        : read(r),
    emptyIs: [],
  };

  it('reads {} as emptyIs and still misses every member of "needs"', () => {
    expect(failing(list)).toEqual([]);
    const blind = { ...list, needs: ['data.0.id', 'state'], read: () => asGood() };
    expect(failing(blind)).toContain('answer.json without state is unclear');
    expect(failing(blind)).toContain('a body of {} is read as emptyIs');
  });

  it('fails when {} is believed whatever the status', () => {
    const hasty: Recorded = {
      ...list,
      read: (r) => (new TextDecoder().decode(r.body) === '{}' ? { ok: true, value: [] } : read(r)),
    };
    expect(failing(hasty)).toEqual([...ALL_GOOD_AT, BARE]);
  });

  it('fails when {} is still read as unclear', () => {
    expect(failing({ ...right, emptyIs: [] })).toEqual(['a body of {} is read as emptyIs']);
  });
});

describe('a request that says the recorded one in another way', () => {
  const planted = (change: (r: WireRequest) => object, more: Files = files) =>
    failing(built(change), more);
  const BODY = '{"summary":"Hi"}';
  const bytes = (body: string) => () => ({ body: new TextEncoder().encode(body) });

  it('passes with the same body as bytes', () => {
    expect(planted(bytes(BODY))).toEqual([]);
  });

  it.each<[string, (r: WireRequest) => object]>([
    ['[member twice] falls in the request', () => ({ body: '{"summary":"Ho","summary":"Hi"}' })],
    ['[BOM] falls in the request, as a text', () => ({ body: `\ufeff${BODY}` })],
    ['[BOM] falls in the request, as bytes', bytes(`\ufeff${BODY}`)],
    ['[blanks] falls in the request', () => ({ body: '{"summary": "Hi"}' })],
    [
      '[member twice] with the same value falls in the request',
      () => ({
        body: '{"summary":"Hi","summary":"Hi"}',
      }),
    ],
    [
      '[computed member] in the headers falls in the request',
      (r) => ({
        headers: {
          ...r.headers,
          get authorization() {
            return 'Bearer {{secret:oauthAccessToken}}';
          },
        },
      }),
    ],
    ['[address] that is an object falls in the request', (r) => ({ url: new URL(r.url) })],
    [
      '[raw query] with a member __proto__ falls in the request',
      (r) => ({ url: `${r.url}&__proto__=x` }),
    ],
    ['[blanks] at the end falls in the request', () => ({ body: `${BODY}\n` })],
    ['another spelling of a sign falls in the request', () => ({ body: '{"summary":"\\u0048i"}' })],
    [
      'bytes that are no UTF-8 fall in the request',
      () => ({
        body: Uint8Array.of(...new TextEncoder().encode('{"summary":"H'), 0xff, 0x22, 0x7d),
      }),
    ],
    [
      '[inherited header] falls in the request',
      (r) => ({ headers: Object.assign(Object.create({ accept: '*/*' }), r.headers) }),
    ],
    [
      '[inherited header] of no prototype falls in the request',
      (r) => ({ headers: Object.assign(Object.create(null), r.headers) }),
    ],
    [
      '[hidden member] in the headers falls in the request',
      (r) => ({
        headers: Object.defineProperty({ ...r.headers }, 'accept', { value: '*/*' }),
      }),
    ],
    [
      '[hidden member] under a symbol falls in the request',
      (r) => ({ headers: { ...r.headers, [Symbol('accept')]: '*/*' } }),
    ],
  ])('%s', (_name, change) => {
    expect(planted(change)).toEqual([BUILT]);
  });

  it.each<[string, () => WireRequest]>([
    [
      '[hidden member] of the request falls in the request',
      () => Object.defineProperty(build(), 'uploadOf', { value: 'picture' }),
    ],
    [
      '[inherited header] in a request that inherits falls in the request',
      () => Object.assign(Object.create({ uploadOf: 'picture' }), build()),
    ],
  ])('%s', (_name, build) => {
    expect(failing({ ...right, build })).toEqual([BUILT]);
  });

  it('a broken byte falls also when the file holds the sign that would replace it', () => {
    const summary = 'H\ufffd';
    const all = changed('request.json', { request: { ...REQUEST, body: { summary } } });
    expect(planted(bytes(JSON.stringify({ summary })), all)).toEqual([]);
    const [head, tail] = ['{"summary":"H', '"}'].map((part) => new TextEncoder().encode(part));
    const broken = Uint8Array.of(...(head as Uint8Array), 0xff, ...(tail as Uint8Array));
    expect(planted(() => ({ body: broken }), all)).toEqual([BUILT]);
  });

  /** The file and a query that hold `value`, which a query has to encode. */
  const asking = (written: string) =>
    planted(
      (r) => ({ url: r.url.replace('=summary', `=${written}`) }),
      changed('request.json', { request: { ...REQUEST, query: { updateMask: 'a b,c' } } }),
    );

  it('passes with a query written as encodeURIComponent writes it', () => {
    expect(asking('a%20b%2Cc')).toEqual([]);
  });

  it.each(['a b,c', 'a%20b,c', 'a+b%2Cc', 'a%20b%2cc', '%61%20b%2Cc'])(
    '[raw query] falls in the request: %s',
    (written) => {
      expect(asking(written)).toEqual([BUILT]);
    },
  );

  it('[raw query] in the name falls in the request', () => {
    expect(planted((r) => ({ url: r.url.replace('updateMask', 'update%4Dask') }))).toEqual([BUILT]);
  });
});

describe('a code that is not in CODES', () => {
  it('fails in the file and where it is read', () => {
    const error = { class: 'refused', code: 'invalid_argument', retryAfterMs: null };
    const all = changed('error-invalid.json', { error });
    const entry = reader(
      (r) => r.status === 400 && isRecordedError(readJson(r.body)),
      () => ({ ok: false, error: error as WireError }),
    );
    expect(failing(entry, all)).toEqual([factsOf('error-invalid.json')]);
  });
});

describe('a reader that throws or takes an error of Google for done', () => {
  /** `answer.json` with a member that the value does not use, so that a plant can stumble over it alone. */
  const withUrl = changed('answer.json', {
    answer: { ...ANSWER, body: { ...good('done'), url: 'https://local.google.com/x' } },
  });
  const boom = (): never => {
    throw new TypeError('broken');
  };

  it('the right reader passes with the member', () => {
    expect(failing(right, withUrl)).toEqual([]);
  });

  it('[throws at a missing member] falls', () => {
    const entry = reader(
      (r, json) => r.status === 200 && at(json, 'state') === 'done' && !at(json, 'url'),
      boom,
    );
    expect(failing(entry, withUrl)).toEqual([KINDS]);
  });

  it('[throws at another kind] falls', () => {
    const entry = reader((r, json) => {
      const url = at(json, 'url');
      return r.status === 200 && url !== undefined && typeof url !== 'string';
    }, boom);
    expect(failing(entry, withUrl)).toEqual([KINDS]);
  });

  const reasonOf = (json: unknown) => at(json, 'error', 'details', 0, 'reason');

  it.each([
    ['as it came', (word: string) => word],
    ['in small letters', (word: string) => word.toLowerCase()],
    ['without its sign', (word: string) => word.toLowerCase().replace('_', '')],
  ])('[reason as code] falls, %s', (_name, spell) => {
    const entry = reader(
      (_r, json) => typeof reasonOf(json) === 'string',
      (r) => no('refused', spell(reasonOf(readJson(r.body)) as string)),
    );
    expect(failing(entry)).toEqual([OWN_ERRORS]);
  });

  it("[gone at any 404] falls: Google's 404 is taken for done", () => {
    const entry = reader(
      (r, json) =>
        r.status === 404 &&
        at(json, 'error', 'code') === 404 &&
        at(json, 'error', 'status') === 'NOT_FOUND',
      () => ({ ok: true, value: null }),
    );
    expect(failing(entry)).toEqual([OWN_ERRORS]);
  });

  // Each plant below stumbles over one thing alone: were it not asked any more, nothing would fall.

  it.each<[string, (url: unknown) => boolean]>([
    ['gone', (url) => url === undefined],
    ['null', (url) => url === null],
    ['0', (url) => url === 0],
    ['"x"', (url) => url === 'x'],
    ['[]', (url) => Array.isArray(url)],
    ['{}', (url) => text(url) === '{}'],
    ['true', (url) => url === true],
  ])('a reader that throws only when a member is %s falls', (_name, isIt) => {
    const entry = reader(
      (r, json) => r.status === 200 && at(json, 'state') === 'done' && isIt(at(json, 'url')),
      boom,
    );
    expect(failing(entry, withUrl)).toEqual([KINDS]);
  });

  it('a reader that throws at a member deep in a list falls', () => {
    const deep = { data: [{ id: '9001', button: { url: 'https://example.com/' } }], state: 'done' };
    const all = changed('answer.json', { answer: { ...ANSWER, body: deep } });
    expect(failing(right, all)).toEqual([]);
    const entry = reader((_r, json) => at(json, 'data', 0, 'button', 'url') === null, boom);
    expect(failing(entry, all)).toEqual([KINDS]);
  });

  it('a reader that throws at a member of another good answer falls', () => {
    const all = changed('answer-open.json', {
      answer: { status: 200, body: { ...good('open'), url: 'https://example.com/' } },
    });
    expect(failing(right, all)).toEqual([]);
    const entry = reader(
      (_r, json) => at(json, 'state') === 'open' && at(json, 'url') === null,
      boom,
    );
    expect(failing(entry, all)).toEqual([KINDS]);
  });

  it.each<[string, unknown]>([
    ['a code of its own', no('unclear', 'no_url')],
    ['a class of its own', no('gone' as WireError['class'], 'gone')],
    ['a wait that is no "later"', waiting('unclear')],
    ['neither good nor an error', {}],
  ])('a reader that answers a member of another kind with %s falls', (_name, answer) => {
    const entry = reader(
      (_r, json) => at(json, 'url') === null,
      () => answer as WireAnswer<unknown>,
    );
    expect(failing(entry, withUrl)).toEqual([KINDS]);
  });

  /** Whether `json` is the error of the case itself, with words of Google. */
  const isTheirs = (json: unknown) => typeof reasonOf(json) === 'string';

  it.each([
    [401, 'UNAUTHENTICATED'],
    [403, 'PERMISSION_DENIED'],
    [404, 'NOT_FOUND'],
    [429, 'RESOURCE_EXHAUSTED'],
    [400, 'INVALID_ARGUMENT'],
    [400, 'FAILED_PRECONDITION'],
  ])('a reader that takes %s %s alone for done falls', (status, word) => {
    const entry = reader(
      (r, json) => r.status === status && at(json, 'error', 'status') === word && isTheirs(json),
      asGood,
    );
    expect(failing(entry)).toEqual([OWN_ERRORS]);
  });

  it.each<[string, (json: unknown) => unknown]>([
    ['message', (json) => at(json, 'error', 'message')],
    ['reason', reasonOf],
    ['metadata', (json) => at(json, 'error', 'details', 0, 'metadata')],
  ])('a reader that hands on the %s beside a right error falls', (_name, wordsIn) => {
    const entry = reader(
      (_r, json) => isTheirs(json) && wordsIn(json) !== undefined,
      (r) => {
        const said = text(wordsIn(readJson(r.body))).toLowerCase();
        return { ...no('unclear', 'unknown'), said };
      },
    );
    expect(failing(entry)).toEqual([OWN_ERRORS]);
  });
});
