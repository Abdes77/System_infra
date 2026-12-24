// @vitest-environment node
// The run over recorded answers fails for each fault it looks for, shown on a made-up request and a
// made-up notice. `failing` names the cases that fail, so that a fault caught by chance does not count.
import type { WireAnswer, WireError, WireRequest, WireResponse } from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { readJson } from '../../src/json.ts';
import { at, idOf } from '../../src/read.ts';
import { get, post } from '../../src/request.ts';
import type { Recorded } from './requests.ts';
import { casesOf, type Files } from './run.ts';

const FACTS = {
  page: 'https://developers.facebook.com/docs/graph-api/reference/page/feed',
  read: '2026-12-24',
  confirmed: true,
  note: '',
};
const no = (kind: WireError['class'], code: string) => ({
  ok: false as const,
  error: { class: kind, code, retryAfterMs: null },
});

// ---------- a request and a reader that are right ----------

const build = () => post('/3001/feed', { message: 'Hi' }, { account: '3001', query: { limit: 5 } });

/** What every reader has to ask first, as `errorOf` will. */
function lost(r: WireResponse): WireAnswer<never> | null {
  const code = at(readJson(r.body), 'error', 'code');
  if (r.status >= 400 && r.status < 500 && r.status !== 408 && code === 100) {
    return no('refused', 'invalid');
  }
  return r.status >= 200 && r.status < 300 && code === undefined ? null : no('unclear', 'lost');
}
function read(r: WireResponse): WireAnswer<unknown> {
  const json = readJson(r.body);
  const id = idOf(at(json, 'data', 0, 'id'));
  const state = at(json, 'state');
  if (state !== 'done' && state !== 'open') return lost(r) ?? no('unclear', 'unreadable');
  return (
    lost(r) ?? (id === null ? no('unclear', 'unreadable') : { ok: true, value: { id, state } })
  );
}
const right: Recorded = { wire: 'facebook', build, read, needs: ['data.0.id', 'state'] };

const text = (x: unknown) => JSON.stringify(x);
const REQUEST = {
  method: 'POST',
  path: '/3001/feed',
  query: { limit: 5 },
  headers: { 'content-type': 'application/json' },
  body: { message: 'Hi' },
  account: '3001',
};
const good = (state: string) => ({ data: [{ id: '9001' }], state });
const ANSWER = { status: 200, headers: {}, body: good('done') };
const ERROR = { status: 400, body: { error: { code: 100, message: 'Invalid parameter' } } };
const files: Files = {
  'request.json': text({ ...FACTS, request: REQUEST }),
  'answer.json': text({ ...FACTS, answer: ANSWER, value: { id: '9001', state: 'done' } }),
  'answer-open.json': text({
    ...FACTS,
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
    ['another method', () => ({ method: 'GET' })],
    ['another path', (r) => ({ url: r.url.replace('/feed', '/photos') })],
    ['another id', (r) => ({ url: r.url.replace('3001', '3002') })],
    ['another value in the query', (r) => ({ url: r.url.replace('limit=5', 'limit=50') })],
    ['a member too much in the query', (r) => ({ url: r.url.replace('?', '?a=1&') })],
    ['a member missing in the query', (r) => ({ url: r.url.replace('limit=5&', '') })],
    ['a member twice in the query', (r) => ({ url: r.url.replace('?', '?limit=5&') })],
    ['another body', () => ({ body: '{"message":"Ho"}' })],
    ['a member too much in the body', () => ({ body: '{"message":"Hi","published":true}' })],
    ['no body', () => ({ body: undefined })],
    ['another header', (r) => ({ headers: { ...r.headers, accept: '*/*' } })],
    ['another account', () => ({ account: '3002' })],
    ['no account', () => ({ account: undefined })],
    ['another host', (r) => ({ url: r.url.replace('graph.', 'graph-video.') })],
    ['another version', (r) => ({ url: r.url.replace('v27.0', 'v26.0') })],
    ['no proof', (r) => ({ url: r.url.replace(/&appsecret_proof.*/, '') })],
    ['the proof not last', (r) => ({ url: r.url.replace(/\?(limit=5)&(.*)/, '?$2&$1') })],
    ['a fragment', (r) => ({ url: `${r.url}#x` })],
    ['a second query', (r) => ({ url: `${r.url}?a=1` })],
    ['no token', () => ({ headers: { 'content-type': 'application/json' } })],
    [
      'the token of an upload',
      (r) => ({ headers: { ...r.headers, authorization: 'OAuth {{secret:oauthAccessToken}}' } }),
    ],
    [
      'a secret in another header',
      (r) => ({ headers: { ...r.headers, x: '{{secret:clientId}}' } }),
    ],
    ['a secret that is not named', () => ({ secrets: ['oauthAccessToken'] })],
    ['a limit the file does not show', () => ({ maxResponseBytes: 8_388_608 })],
    ['an upload', () => ({ uploadOf: 'reel' })],
  ])('%s', (_name, change) => {
    expect(failing(built(change))).toEqual([BUILT]);
  });

  it('a build that throws', () => {
    const throws = { ...right, build: () => get('/no/path', {}) };
    expect(failing(throws)).toEqual(['has its files', BUILT]);
  });

  it('a request that writes nothing, as if it were a notice', () => {
    expect(failing({ ...right, build: () => null })).toEqual(['has its files', BUILT]);
  });

  it('a file with a member the form does not have', () => {
    const wrong = changed('request.json', { request: { ...REQUEST, acount: '3001' } });
    expect(failing(right, wrong)).toEqual([BUILT]);
  });

  it('a digit too few in a long bare number', () => {
    const long = (body: string): Recorded => built(() => ({ body }));
    const all = {
      ...files,
      'request.json': (files['request.json'] as string).replace('"Hi"', '17841400000000001'),
    };
    expect(failing(long('{"message":17841400000000001}'), all)).toEqual([]);
    expect(failing(long('{"message":17841400000000000}'), all)).toEqual([BUILT]);
    expect(failing(long('{"message":"17841400000000001"}'), all)).toEqual([BUILT]);
  });
});

describe('a request to the upload host', () => {
  const upload = (more: object = {}): Recorded =>
    ({
      ...right,
      build: () => ({
        method: 'POST',
        url: 'https://rupload.facebook.com/video-upload/v27.0/9101',
        headers: {
          authorization: 'OAuth {{secret:oauthAccessToken}}',
          file_url: 'https://files.example/one',
        },
        secrets: ['oauthAccessToken'],
        uploadOf: 'reel',
        ...more,
      }),
    }) as Recorded;
  const all = changed('request.json', {
    request: {
      method: 'POST',
      path: '/video-upload/v27.0/9101',
      headers: { file_url: 'https://files.example/one' },
      uploadOf: 'reel',
    },
  });

  it('passes as recorded', () => {
    expect(failing(upload(), all)).toEqual([]);
  });

  it.each([
    ['on another host', { url: 'https://graph.facebook.com/video-upload/v27.0/9101' }],
    ['with the proof', { secrets: ['oauthAccessToken', 'appSecretProof'] }],
    ['under another name', { uploadOf: 'video' }],
  ])('fails %s', (_name, more) => {
    expect(failing(upload(more), all)).toEqual([BUILT]);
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
    ['no page', { page: undefined }],
    ['a page of another host', { page: 'https://example.com/docs' }],
    ['a page of a host that looks like it', { page: 'https://developers.facebook.com.x.example/' }],
    ['a page without https', { page: 'http://developers.facebook.com/docs' }],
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
    ["a code in Meta's words", { class: 'refused', code: 'Invalid parameter', retryAfterMs: null }],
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
      idOf(at(x, 'id')) ??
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

  it("an unclear answer with Meta's words as its code", () => {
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

describe('a notice', () => {
  const body = { object: 'page', entry: [{ id: '3001', comment: '9101' }] };
  const notice: Recorded = {
    wire: 'facebook',
    build: () => null,
    read: (r) => {
      const id = idOf(at(readJson(r.body), 'entry', 0, 'id'));
      return id === null ? no('unclear', 'unreadable') : { ok: true, value: [id] };
    },
    needs: ['entry.0.id'],
  };
  const all: Files = { 'answer.json': text({ ...FACTS, answer: { body }, value: ['3001'] }) };
  const fails = (entry: Recorded, some: Files) => failing(entry, some, 'made.notice');

  it('passes with answer.json alone, in five cases or more', () => {
    expect(fails(notice, all)).toEqual([]);
    const names = casesOf('made.notice', notice, all).map((c) => c.name);
    expect(names).toHaveLength(8);
    expect(names.join()).not.toMatch(/status|request/);
  });

  it('fails when it builds a request', () => {
    expect(fails({ ...notice, build }, all)).toEqual(['has its files']);
  });

  it('fails with a request.json, with a status and without answer.json', () => {
    const request = files['request.json'] as string;
    expect(fails(notice, { ...all, 'request.json': request })).toEqual(['has its files']);
    const answer = { status: 200, body };
    const wrong = { 'answer.json': text({ ...FACTS, answer, value: ['3001'] }) };
    expect(fails(notice, wrong)).toContain(DONE);
    expect(fails(notice, {})).toContain('has its files');
  });

  it('fails when half a body, none, {} or a missing id counts', () => {
    const blind = { ...notice, read: () => ({ ok: true as const, value: ['3001'] }) };
    expect(fails(blind, all)).toEqual([
      'answer.json without entry.0.id is unclear',
      'half a body is unclear',
      'a body that is no JSON is unclear',
      'a body of {} is unclear',
    ]);
  });
});
