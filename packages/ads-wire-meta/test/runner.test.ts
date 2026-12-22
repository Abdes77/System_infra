// @vitest-environment node
// The runner of the fixtures judges every operation of this package, so it is proven here on a
// small invented wire: one right wire that passes, and one change at a time that must fail.
import { describe, expect, it } from 'vitest';
import type { WireContext, WireRequest, WireResponse } from '../src/wire.ts';
import {
  type AnyOperation,
  type AnyOperations,
  EFFECTS,
  OPERATION_NAMES,
  runConformance,
} from './conformance/run.ts';

type Input = { id: string; name: string; bytes: Uint8Array };
type Json = Record<string, unknown>;

const PROOF = 'appsecret_proof={{secret:appSecretProof}}';
const LONG = '12345678901234567890';
const URL_START = 'https://graph.facebook.com/v27.0/act_1001/things';

const rightRequest = (ctx: WireContext, input: Input): WireRequest => ({
  method: 'POST',
  url: `https://graph.facebook.com/v27.0/act_${ctx.accountId}/things?name=${encodeURIComponent(input.name)}&${PROOF}`,
  headers: {
    authorization: 'Bearer {{secret:oauthAccessToken}}',
    'content-type': 'application/json',
  },
  body: `{"lead_id":${input.id},"size":${input.bytes.length},"list":[1,2]}`,
  secrets: ['oauthAccessToken', 'appSecretProof'],
  maxResponseBytes: 2048,
});

const rightAnswer = (_ctx: WireContext, _input: Input, response: WireResponse): unknown => {
  const text = new TextDecoder().decode(response.body);
  if (response.status === 200) return { ok: true, value: { id: JSON.parse(text).id, end: null } };
  return { ok: false, error: { class: 'unknown', code: String(response.status), message: text } };
};

function operation(change: { [K in keyof AnyOperation]?: unknown } = {}): AnyOperation {
  return { effect: 'change', build: rightRequest, parse: rightAnswer, ...change } as AnyOperation;
}
/** The right request with some members replaced. */
const building = (change: Json) =>
  operation({ build: (c: WireContext, i: Input) => ({ ...rightRequest(c, i), ...change }) });

const about = {
  page: 'https://developers.facebook.com/docs/invented',
  read: '2026-12-22',
  confirmed: true,
  note: '',
  input: { id: LONG, name: 'a b+c&d', bytes: { $bytes: 'AAEC' } },
};
const buildFixture = {
  ...about,
  request: {
    method: 'POST',
    url: `${URL_START}?${PROOF}&name=a%20b%2Bc%26d`,
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer {{secret:oauthAccessToken}}',
    },
    body: { list: [1, 2], size: 3, lead_id: { $int: LONG } },
    secrets: ['appSecretProof', 'oauthAccessToken'],
    maxResponseBytes: 2048,
  },
};
const answerFixture = {
  ...about,
  response: { status: 200, headers: { 'x-a': '1' }, body: { id: '7' } },
  value: { id: '7', end: null },
};
const errorFixture = {
  ...about,
  response: { status: 500, headers: {}, bodyText: '<html>' },
  error: { class: 'unknown', code: '500', message: '<html>' },
};

const NAME = 'setBudget';
const without = (...names: string[]) => OPERATION_NAMES.filter((n) => !names.includes(n));
const filesOf = (name: string, change: Record<string, unknown> = {}): Record<string, string> => {
  const all = { build: buildFixture, answer: answerFixture, error: errorFixture, ...change };
  return Object.fromEntries(
    Object.entries(all)
      .filter(([, fixture]) => fixture !== undefined)
      .map(([file, fixture]) => [
        `${name}/${file}.json`,
        typeof fixture === 'string' ? fixture : JSON.stringify(fixture),
      ]),
  );
};
const open = (fixtures = without(NAME), code = fixtures) => ({ fixtures, code });

/** The problems of one operation, `setBudget`, with one thing changed. */
const problemsOf = (op: AnyOperation, change: Record<string, unknown> = {}) =>
  runConformance({ [NAME]: op }, filesOf(NAME, change), open()).problems;

describe('the runner: what the wire does', () => {
  it('runner: a right operation passes, whatever the order of query, headers, members, secrets', () => {
    const run = runConformance({ [NAME]: operation() }, filesOf(NAME), open());
    expect(run.problems).toEqual([]);
    expect(run.complete).toEqual([NAME]);
  });

  it('runner: a body as bytes and a space written as plus are the same request', () => {
    const op = operation({
      build: (c: WireContext, i: Input) => {
        const right = rightRequest(c, i);
        return {
          ...right,
          url: right.url.replace('%20', '+'),
          body: new TextEncoder().encode(right.body as string),
          maxRequestBytes: undefined,
        };
      },
    });
    expect(problemsOf(op)).toEqual([]);
  });

  const NAMED = 'name=a%20b%2Bc%26d';
  const body = (text: string) => ({ body: text });
  it.each<[string, Json, string]>([
    ['another method', { method: 'GET' }, 'request.method'],
    [
      'another host',
      { url: `https://graph.facebook.co/v27.0/act_1001/things?${NAMED}&${PROOF}` },
      'url host',
    ],
    [
      'a host with a port',
      { url: `https://graph.facebook.com:443/v27.0/act_1001/things?${NAMED}&${PROOF}` },
      'url host',
    ],
    [
      'plain http',
      { url: `http://graph.facebook.com/v27.0/act_1001/things?${NAMED}&${PROOF}` },
      'request.url',
    ],
    ['a wrong path', { url: `${URL_START}2?${NAMED}&${PROOF}` }, 'url path'],
    ['a slash at the end of the path', { url: `${URL_START}/?${NAMED}&${PROOF}` }, 'url path'],
    [
      'a path that only new URL would repair',
      { url: `https://graph.facebook.com/x/../v27.0/act_1001/things?${NAMED}&${PROOF}` },
      'url path',
    ],
    ['a wrong query part', { url: `${URL_START}?name=a&${PROOF}` }, 'url query'],
    ['a missing query part', { url: `${URL_START}?${PROOF}` }, 'url query: missing'],
    [
      'a query part too many',
      { url: `${URL_START}?${NAMED}&${PROOF}&x=1` },
      'url query: unexpected',
    ],
    [
      'a query part twice',
      { url: `${URL_START}?${NAMED}&${NAMED}&${PROOF}` },
      'url query: unexpected',
    ],
    ['a plus that was not encoded', { url: `${URL_START}?name=a%20b+c%26d&${PROOF}` }, 'url query'],
    ['a broken percent sign', { url: `${URL_START}?name=%&${PROOF}` }, 'request.url'],
    ['a bare space', { url: `${URL_START}?name=a b%2Bc%26d&${PROOF}` }, 'must be encoded'],
    ['a fragment', { url: `${URL_START}?${NAMED}&${PROOF}#x` }, 'request.url'],
    [
      'an encoded placeholder',
      {
        url: `${URL_START}?${NAMED}&appsecret_proof=${encodeURIComponent('{{secret:appSecretProof}}')}`,
      },
      'plainly',
    ],
    ['no proof', { url: `${URL_START}?${NAMED}` }, 'plainly'],
    ['an address that is no text', { url: null }, 'request.url'],
    [
      'a header too few',
      { headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' } },
      'request.headers.content-type',
    ],
    [
      'a header too many',
      { headers: { ...buildFixture.request.headers, 'x-b': '1' } },
      'request.headers.x-b',
    ],
    [
      'a wrong header value',
      { headers: { ...buildFixture.request.headers, authorization: 'Bearer x' } },
      'request.headers.authorization',
    ],
    [
      'a header not in lower case',
      {
        headers: {
          'Content-Type': 'application/json',
          authorization: buildFixture.request.headers.authorization,
        },
      },
      'request.headers',
    ],
    ['a wrong body value', body(`{"lead_id":${LONG},"size":4,"list":[1,2]}`), 'request.body.size'],
    [
      'a body member too many',
      body(`{"lead_id":${LONG},"size":3,"list":[1,2],"x":null}`),
      'request.body.x',
    ],
    [
      'a list in another order',
      body(`{"lead_id":${LONG},"size":3,"list":[2,1]}`),
      'request.body.list',
    ],
    [
      'a long bare number sent as text',
      body(`{"lead_id":"${LONG}","size":3,"list":[1,2]}`),
      'request.body.lead_id',
    ],
    [
      'a long bare number one digit off',
      body(`{"lead_id":${LONG.slice(0, -1)}1,"size":3,"list":[1,2]}`),
      'request.body.lead_id',
    ],
    [
      'a long number sent as the marker of the fixture',
      body(`{"lead_id":{"$int":"${LONG}"},"size":3,"list":[1,2]}`),
      'request.body.lead_id',
    ],
    [
      'a number sent as text',
      body(`{"lead_id":${LONG},"size":"3","list":[1,2]}`),
      'request.body.size',
    ],
    [
      'a body member named twice',
      body(`{"lead_id":${LONG},"size":4,"size":3,"list":[1,2]}`),
      'stands twice',
    ],
    ['a body that is no JSON', body('size=3'), 'request.body'],
    ['no body', { body: undefined }, 'request.body'],
    ['a body as an object', { body: { size: 3 } }, 'request.body'],
    ['a missing secret', { secrets: ['appSecretProof'] }, 'request.secrets: missing'],
    [
      'a secret too many',
      { secrets: ['appSecretProof', 'oauthAccessToken', 'clientId'] },
      'request.secrets: unexpected',
    ],
    [
      'a secret twice',
      { secrets: ['appSecretProof', 'oauthAccessToken', 'clientId', 'clientId'] },
      'request.secrets: unexpected',
    ],
    ['no secrets', { secrets: undefined }, 'request.secrets'],
    ['another size of the answer', { maxResponseBytes: 4096 }, 'request.maxResponseBytes'],
    ['a size the fixture does not have', { maxRequestBytes: 4096 }, 'request.maxRequestBytes'],
    ['a member outside the contract', { timeout: 5 }, 'request.timeout'],
  ])('runner: fails on %s', (_name, change, said) => {
    const problems = problemsOf(building(change));
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.join('\n')).toContain(said);
    expect(problems.every((p) => p.startsWith('setBudget/build.json: '))).toBe(true);
  });

  it('runner: fails on a body where the fixture has none', () => {
    const { body: _, ...request } = buildFixture.request;
    const build = { ...buildFixture, request };
    expect(problemsOf(operation(), { build })).toHaveLength(1);
    expect(problemsOf(building({ body: undefined }), { build })).toEqual([]);
  });

  const parsing = (answer: unknown) => operation({ parse: () => answer });
  it.each<[string, unknown]>([
    ['a wrong value', { ok: true, value: { id: '8', end: null } }],
    ['a number for a text', { ok: true, value: { id: 7, end: null } }],
    ['a missing member', { ok: true, value: { id: '7' } }],
    ['undefined for null', { ok: true, value: { id: '7', end: undefined } }],
    ['an undefined member too many', { ok: true, value: { id: '7', end: null, x: undefined } }],
    ['an error for a value', { ok: false, error: errorFixture.error }],
    ['a promise', Promise.resolve({ ok: true, value: answerFixture.value })],
    ['nothing', undefined],
  ])('runner: fails on %s', (_name, answer) => {
    const problems = problemsOf(parsing(answer), { error: undefined, 'answer-b': answerFixture });
    expect(problems.join('\n')).toContain('setBudget/answer.json: answer');
    expect(problems.join('\n')).toContain('setBudget/answer-b.json: answer');
  });

  it.each<[string, Json]>([
    ['another class', { class: 'invalid' }],
    ['another code', { code: '501' }],
    ['a member of the error too many', { field: null }],
  ])('runner: fails on %s', (_name, change) => {
    const error = { ...errorFixture.error, ...change };
    expect(problemsOf(operation(), { error: { ...errorFixture, error } })).toHaveLength(1);
  });

  it('runner: an error answer may stand for a value', () => {
    const { error: _, ...rest } = errorFixture;
    const op = operation({
      parse: (c: WireContext, i: Input, r: WireResponse) =>
        r.status === 500 ? { ok: true, value: null } : rightAnswer(c, i, r),
    });
    expect(problemsOf(op, { error: { ...rest, value: null } })).toEqual([]);
    // The right answer is an error, so `ok`, the missing value and the error itself all differ.
    expect(problemsOf(operation(), { error: { ...rest, value: null } })).toHaveLength(3);
  });

  it('runner: a function that throws is a problem, not a crash', () => {
    const boom = () => {
      throw new TypeError('boom');
    };
    expect(problemsOf(operation({ build: boom, parse: boom }))).toEqual([
      'setBudget/answer.json: parse threw: boom',
      'setBudget/build.json: build threw: boom',
      'setBudget/error.json: parse threw: boom',
    ]);
  });

  it('runner: a wrong effect fails and is not complete', () => {
    const run = runConformance({ [NAME]: operation({ effect: 'read' }) }, filesOf(NAME), open());
    expect(run.problems).toEqual(['setBudget: effect: want "change", have "read"']);
    expect(run.complete).toEqual([]);
  });

  it('runner: ctx is merged over the default, bytes and the exact text reach the operation', () => {
    const seen: unknown[] = [];
    const op = operation({
      parse: (ctx: WireContext, input: Input, response: WireResponse) => {
        seen.push(
          ctx.accountId,
          ctx.currency,
          input.bytes,
          new TextDecoder().decode(response.body),
        );
        return { ok: true, value: null };
      },
    });
    const answer = {
      ...answerFixture,
      ctx: { accountId: '1002' },
      response: { status: 200, headers: {}, bodyText: `{"id": ${LONG}}` },
      value: null,
    };
    runConformance({ [NAME]: op }, { 'setBudget/answer.json': JSON.stringify(answer) }, open());
    expect(seen).toEqual(['1002', 'USD', new Uint8Array([0, 1, 2]), `{"id": ${LONG}}`]);
  });
});

describe('the runner: what a fixture must be', () => {
  it.each(['build', 'answer', 'error'])('runner: a missing %s fixture fails', (kind) => {
    const run = runConformance(
      { [NAME]: operation() },
      filesOf(NAME, { [kind]: undefined }),
      open(),
    );
    expect(run.problems).toEqual(['open.json fixtures: missing "setBudget"']);
    expect(run.complete).toEqual([]);
  });

  const request = (change: Json) => ({ request: { ...buildFixture.request, ...change } });
  const response = (change: Json) => ({ response: { ...answerFixture.response, ...change } });
  it.each<[string, 'build' | 'answer' | 'error', Json, string]>([
    ['no page', 'build', { page: undefined }, 'page'],
    [
      'a page of another site',
      'build',
      { page: 'https://example.com/developers.facebook.com/' },
      'page',
    ],
    ['no day', 'answer', { read: undefined }, 'read'],
    ['an impossible day', 'answer', { read: '2026-02-30' }, 'read'],
    ['a day in another form', 'answer', { read: '22-12-2026' }, 'read'],
    ['no word on confirmed', 'error', { confirmed: 'yes' }, 'confirmed'],
    ['no note', 'error', { note: undefined }, 'note'],
    ['no input', 'build', { input: undefined }, 'input'],
    ['an unknown member', 'build', { requests: {} }, 'requests'],
    ['an unknown member of ctx', 'build', { ctx: { acountId: '1' } }, 'acountId'],
    ['no request', 'build', { request: undefined }, 'request'],
    [
      'an encoded placeholder',
      'build',
      request({ url: `${URL_START}?appsecret_proof=%7B%7Bsecret:appSecretProof%7D%7D` }),
      'plainly',
    ],
    [
      'a header not in lower case',
      'build',
      request({ headers: { Authorization: 'x' } }),
      'lower case',
    ],
    [
      'a placeholder it does not list as a secret',
      'build',
      request({ secrets: ['appSecretProof'] }),
      'request.secrets: missing "oauthAccessToken"',
    ],
    [
      'a secret without a placeholder',
      'build',
      request({ secrets: ['appSecretProof', 'oauthAccessToken', 'clientId'] }),
      'request.secrets: unexpected "clientId"',
    ],
    ['a safe number as $int', 'build', request({ body: { lead_id: { $int: '5' } } }), '$int'],
    ['bytes in a request body', 'build', request({ body: { $bytes: 'AAEC' } }), '$bytes'],
    ['bytes that are no base64', 'build', { input: { bytes: { $bytes: '?' } } }, 'base64'],
    ['$int in an input', 'build', { input: { id: { $int: LONG } } }, '$int'],
    ['no value', 'answer', { value: undefined }, 'value'],
    ['an error in an answer', 'answer', { error: {} }, 'error'],
    ['both kinds of body', 'answer', response({ bodyText: '{}' }), 'bodyText'],
    ['no body', 'answer', response({ body: undefined }), 'bodyText'],
    ['a status as text', 'answer', response({ status: '200' }), 'status'],
    ['an error and a value', 'error', { value: null }, 'either error or value'],
    ['neither error nor value', 'error', { error: undefined }, 'either error or value'],
  ])('runner: fails on a fixture with %s', (_name, kind, change, said) => {
    const right = { build: buildFixture, answer: answerFixture, error: errorFixture }[kind];
    const run = runConformance(
      { [NAME]: operation() },
      filesOf(NAME, { [kind]: { ...right, ...change } }),
      open(),
    );
    expect(run.problems[0]).toContain(`setBudget/${kind}.json: `);
    expect(run.problems[0]).toContain(said);
    // The file does not count, so the operation has no complete fixtures either.
    expect(run.problems[1]).toBe('open.json fixtures: missing "setBudget"');
    expect(run.complete).toEqual([]);
  });

  it('runner: a wrong fixture fails also while the operation is listed open', () => {
    const files = filesOf(NAME, { answer: { ...answerFixture, page: '' } });
    const { problems } = runConformance({}, files, open([...OPERATION_NAMES]));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('setBudget/answer.json: page');
  });

  it('runner: a bare long number, a member named twice or broken JSON in a file fails', () => {
    const text = JSON.stringify(answerFixture);
    for (const broken of [
      text.replace('{"id":"7"}', `{"id":${LONG}}`),
      text.replace('"note":""', '"note":"","note":"b"'),
      text.slice(1),
    ]) {
      expect(broken).not.toBe(text);
      expect(problemsOf(operation(), { answer: broken })[0]).toContain('setBudget/answer.json: ');
    }
  });

  it.each([
    'setBudget/request.json',
    'setBudget/build_x.json',
    'setBudget/build.txt',
    'setBudget/more/build.json',
    'setbudget/build.json',
    'constructor/build.json',
    'build.json',
  ])('runner: a file at %s fails', (path) => {
    const files = { ...filesOf(NAME), [path]: JSON.stringify(buildFixture) };
    const { problems } = runConformance({ [NAME]: operation() }, files, open());
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(path);
  });
});

describe('the runner: open.json and the line', () => {
  const files = filesOf(NAME);
  const all = [...OPERATION_NAMES];

  it('runner: knows 31 operations, 15 of them reading', () => {
    expect(all).toHaveLength(31);
    expect(Object.values(EFFECTS).filter((effect) => effect === 'read')).toHaveLength(15);
  });

  it.each<[string, AnyOperations, unknown, string[]]>([
    [
      'built but listed open',
      { [NAME]: operation() },
      open(without(NAME), all),
      ['open.json code: unexpected "setBudget"'],
    ],
    ['open but not listed', {}, open(without(NAME)), ['open.json code: missing "setBudget"']],
    [
      'fixtures complete but listed open',
      { [NAME]: operation() },
      open(all, without(NAME)),
      ['open.json fixtures: unexpected "setBudget"'],
    ],
    [
      'a name listed twice',
      {},
      open(without(NAME), [...all, NAME]),
      ['open.json code: unexpected "setBudget"'],
    ],
    ['an unknown name', {}, open(without(NAME), [...all, 'x']), ['open.json code: unexpected "x"']],
    [
      'an operation of no wire',
      { [NAME]: operation(), pollReport: operation() },
      open(),
      ['pollReport: not an operation of this wire'],
    ],
    [
      'no lists',
      { [NAME]: operation() },
      {},
      ['open.json must hold the lists fixtures and code, and nothing else'],
    ],
  ])('runner: fails on %s', (_name, operations, list, problems) => {
    expect(runConformance(operations, files, list).problems).toEqual(problems);
  });

  it('runner: a name with nothing behind it is not built', () => {
    expect(runConformance({ [NAME]: undefined }, files, open(without(NAME), all)).problems).toEqual(
      [],
    );
  });

  it('runner: the KAD14 line at 0, in part and at 31', () => {
    const none = runConformance({}, {}, open(all));
    expect(none.problems).toEqual([]);
    expect(none.line).toBe(
      `KAD14 meta: 0 of 31 operations complete (0 %); open: ${all.join(', ')}`,
    );

    const eight = all.slice(0, 8);
    const wire = (names: string[]) =>
      Object.fromEntries(names.map((n) => [n, operation({ effect: EFFECTS[n] })]));
    const filesFor = (names: string[]) =>
      Object.assign({}, ...names.map((n) => filesOf(n))) as Record<string, string>;
    const part = runConformance(wire(eight), filesFor(eight), open(without(...eight)));
    expect(part.problems).toEqual([]);
    expect(part.line).toBe(
      `KAD14 meta: 8 of 31 operations complete (25 %); open: ${all.slice(8).join(', ')}`,
    );

    const full = runConformance(wire(all), filesFor(all), open([]));
    expect(full.problems).toEqual([]);
    expect(full.line).toBe('KAD14 meta: 31 of 31 operations complete (100 %)');
  });

  it('runner: an operation with one failing fixture is not complete', () => {
    const run = runConformance({ [NAME]: building({ method: 'GET' }) }, files, open());
    expect(run.line).toContain('KAD14 meta: 0 of 31 operations complete (0 %); open: ');
    expect(run.line).toContain('setBudget');
  });
});
