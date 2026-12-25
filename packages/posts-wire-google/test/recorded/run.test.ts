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
  return r.status >= 200 && r.status < 300 && error === undefined ? null : no('unclear', 'lost');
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
const asGood = () => ({ ok: true as const, value: { id: '9001', state: 'done' } });

const BUILT = 'request.json is what is built';
const DONE = 'answer.json is read as recorded';
const OPEN = 'answer-open.json is read as recorded';
const ERR = 'error-invalid.json is read as recorded';
const factsOf = (name: string) => `${name} names its page and day`;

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
      'a status 400 with a page of HTML is unclear',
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

  it.each([404, 302])('an ordinary answer of status %i, also when it is believed', (status) => {
    const all = changed('answer.json', { answer: { ...ANSWER, status } });
    const entry = reader((r, json) => r.status === status && at(json, 'state') === 'done', asGood);
    expect(failing(entry, all)).toContain('has its files');
  });

  it.each([102, 304, 503])('a good answer of status %i, also when it is believed', (status) => {
    const all = changed('answer-open.json', { answer: { status, body: good('open') } });
    const entry = reader(
      (r, json) => r.status === status && at(json, 'state') === 'open' && !!at(json, 'data', 0),
      () => ({ ok: true, value: { id: '9001', state: 'open' } }),
    );
    expect(failing(entry, all)).toEqual([OPEN]);
  });

  it('a good answer of status 400 passes: some codes are an answer', () => {
    const all = changed('answer-open.json', { answer: { status: 400, body: good('open') } });
    const entry = reader(
      (r, json) => r.status === 400 && at(json, 'state') === 'open',
      () => ({ ok: true, value: { id: '9001', state: 'open' } }),
    );
    expect(failing(entry, all)).toEqual([]);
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
      (r) => r.status === 400 && at(readJson(r.body), 'error') !== undefined,
      () => ({ ok: false, error: error as WireError }),
    );
    const all = changed('error-invalid.json', { error });
    expect(failing(entry, all)).toEqual([factsOf('error-invalid.json')]);
  });

  it.each([500, 503, 408, 302])('an error of status %i recorded as more than unclear', (status) => {
    const entry = reader(
      (r) => r.status === status && at(readJson(r.body), 'error') !== undefined,
      () => no('refused', 'invalid'),
    );
    const all = changed('error-invalid.json', { answer: { ...ERROR, status } });
    expect(failing(entry, all)).toEqual([ERR]);
  });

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
    ['with another code', no('refused', 'other')],
    ['with a wait', { ok: false, error: { class: 'refused', code: 'invalid', retryAfterMs: 5 } }],
  ])('an error read %s', (_name, answer) => {
    const entry = reader(
      (_r, json) => at(json, 'error') !== undefined,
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

  it.each([500, 302, 408])('a good body with status %i believed', (status) => {
    const entry = reader((r, json) => r.status === status && at(json, 'state') === 'open', asGood);
    expect(failing(entry)).toEqual([`a good body with status ${status} is unclear`]);
  });

  it.each<[string, (r: WireResponse) => boolean, string]>([
    [
      'half a body',
      (r) =>
        r.status === 200 &&
        r.body[0] === 0x7b &&
        r.body.length > 2 &&
        readJson(r.body) === undefined,
      'half a body is unclear',
    ],
    ['an empty body', (r) => r.body.length === 0, 'a body that is no JSON is unclear'],
    ['a word', (r) => r.body[0] === 0x4f, 'a body that is no JSON is unclear'],
    [
      'a page of HTML with 200',
      (r) => r.status === 200 && r.body[0] === 0x3c,
      'a body that is no JSON is unclear',
    ],
    ['{}', (r) => r.body.length === 2 && r.body[0] === 0x7b, 'a body of {} is unclear'],
    [
      'a page of HTML with 400',
      (r) => r.status === 400 && r.body[0] === 0x3c,
      'a status 400 with a page of HTML is unclear',
    ],
  ])('%s believed, refused or thrown at', (_name, when, name) => {
    expect(failing(reader(when, asGood))).toEqual([name]);
    expect(failing(reader(when, () => no('refused', 'invalid')))).toEqual([name]);
    const throws = () => {
      throw new Error('broken');
    };
    expect(failing(reader(when, throws))).toEqual([name]);
  });

  it("an unclear answer with Google's words as its code", () => {
    const entry = reader(
      (r) => r.status === 500,
      () => no('unclear', 'Sorry, something went wrong'),
    );
    expect(failing(entry)).toEqual(['a good body with status 500 is unclear']);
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

  it('emptyIs does not excuse the other broken answers', () => {
    const blind = { ...strict, read: () => removed };
    expect(failing(blind, all)).toEqual([
      UNKNOWN,
      'error-invalid.json is read as recorded',
      'half a body is unclear',
      'a body that is no JSON is unclear',
      'a good body with status 500 is unclear',
      'a good body with status 302 is unclear',
      'a good body with status 408 is unclear',
      'a status 400 with a page of HTML is unclear',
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
    expect(failing(hasty)).toEqual([
      'a good body with status 500 is unclear',
      'a good body with status 302 is unclear',
      'a good body with status 408 is unclear',
    ]);
  });

  it('fails when {} is still read as unclear', () => {
    expect(failing({ ...right, emptyIs: [] })).toEqual(['a body of {} is read as emptyIs']);
  });
});
