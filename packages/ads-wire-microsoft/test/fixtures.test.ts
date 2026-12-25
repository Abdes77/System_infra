// @vitest-environment node
// The loader judges every later step, so it is judged here first: a made-up operation that is right
// gives no problem, and each kind of wrong request, answer or refusal is found. Then every fixture
// file is checked for its form and for invented values only, the packed files are made again from
// their texts, and the hashes are worked out again from the texts in the notes.
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { WireContext, WireError, WireOperation, WireRequest } from '../src/wire.ts';
import {
  type AnswerFixture,
  answerProblems,
  BASE_CONTEXT,
  type BuildFixture,
  type CaseFolder,
  caseProblems,
  FIXTURES,
  type Fixture,
  fixtureProblems,
  loadAccountCases,
  loadChangeCases,
  loadErrorCases,
  loadFixtures,
  refusalProblems,
  requestProblems,
  runFixtures,
  shapeProblems,
  type ThrowsFixture,
} from './fixtures.ts';
// @ts-expect-error make-report.mjs has no declaration file
import { packedFiles as untypedPackedFiles } from './make-report.mjs';

const packedFiles = untypedPackedFiles as Record<string, Uint8Array>;
const PAGE = 'https://learn.microsoft.com/en-us/advertising/guides/rest-api?view=bingads-13';
const CASE_FOLDERS = ['accountOf', 'changes', 'errors'];

// ---------- a made-up operation ----------

interface MadeUpInput {
  name: string;
  bytes: Uint8Array;
}
const refusal: WireError = {
  class: 'invalid',
  code: 'missing_field',
  message: 'A name is needed.',
  retryAfterMs: null,
  field: 'name',
  outcome: 'not_applied',
};
const vendorError: WireError = {
  class: 'permission',
  code: '106',
  message: 'Not authorized.',
  retryAfterMs: null,
  field: null,
  outcome: 'not_applied',
};
const ownError: WireError = {
  class: 'unknown',
  code: 'unreadable',
  message: 'The answer cannot be read.',
  retryAfterMs: null,
  field: 'Id',
  outcome: 'unknown',
};
const madeUp: WireOperation<MadeUpInput, { id: string }> = {
  effect: 'read',
  build(ctx, input) {
    if (input.name === '') throw new TypeError(refusal.message, { cause: refusal });
    return {
      method: 'POST',
      url: 'https://api.example.com/things',
      headers: {
        Authorization: 'Bearer {{secret:oauthAccessToken}}',
        CustomerAccountId: ctx.accountId,
      },
      body: JSON.stringify({ Size: input.bytes.length, Name: input.name, Amount: 0.29 }),
      secrets: ['oauthAccessToken'],
      maxResponseBytes: 8_388_608,
    };
  },
  parse(_ctx, _input, response) {
    const body = JSON.parse(new TextDecoder().decode(response.body));
    if (response.status !== 200) return { ok: false, error: vendorError };
    return body.Id ? { ok: true, value: { id: body.Id } } : { ok: false, error: ownError };
  },
};
const madeUpAccountOf = (request: WireRequest) => request.headers.CustomerAccountId ?? null;

const head = { operation: 'madeUp', page: PAGE, read: '2026-12-22', confirmed: true };
const input = { name: 'Example', bytes: { $base64: 'AAEC' } };
const files: Record<string, Record<string, unknown>> = {
  'build.json': {
    ...head,
    ctx: { accountId: '9000000102' },
    input,
    request: {
      method: 'POST',
      url: 'https://api.example.com/things',
      headers: {
        Authorization: 'Bearer {{secret:oauthAccessToken}}',
        CustomerAccountId: '9000000102',
      },
      json: { Name: 'Example', Size: 3, Amount: 0.29 },
      secrets: ['oauthAccessToken'],
      maxResponseBytes: 8_388_608,
    },
    account: '9000000102',
  },
  'answer.json': {
    ...head,
    input,
    response: { status: 200, headers: {}, json: { Id: '1' } },
    result: { ok: true, value: { id: '1' } },
  },
  'error-vendor.json': {
    ...head,
    input,
    response: { status: 500, headers: {}, json: { Message: 'Not authorized.' } },
    result: { ok: false, error: vendorError },
  },
  'error-own.json': {
    ...head,
    input,
    response: { status: 200, headers: {}, text: '{}' },
    result: { ok: false, error: { ...ownError, message: undefined } },
  },
  'throws.json': { ...head, input: { ...input, name: '' }, code: 'missing_field', field: 'name' },
};

const root = mkdtempSync(join(tmpdir(), 'ads-wire-fixtures-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
function folder(name: string, content: Record<string, unknown>): string {
  mkdirSync(join(root, name));
  for (const [file, value] of Object.entries(content)) {
    writeFileSync(join(root, name, file), JSON.stringify(value));
  }
  return name;
}
folder('madeUp', files);
const loaded = new Map(loadFixtures('madeUp', root).map((f) => [f.file, f]));
const fixture = <T extends Fixture>(file: string) => loaded.get(file) as T;

/** The problems of the made-up operation by one file, after a change to what it does. */
const withBuild = (file: string, change: (request: WireRequest, ctx: WireContext) => unknown) =>
  fixtureProblems(
    fixture(file),
    { ...madeUp, build: (ctx, i) => change(madeUp.build(ctx, i), ctx) as WireRequest },
    madeUpAccountOf,
  );
const withParse = (file: string, answer: () => unknown) =>
  fixtureProblems(fixture(file), { ...madeUp, parse: answer as typeof madeUp.parse });

// The way later steps use it: five tests, one per file.
runFixtures('madeUp', madeUp, madeUpAccountOf, root);

describe('a right operation', () => {
  it.each(Object.keys(files))('gives no problem for %s', (file) => {
    expect(fixtureProblems(fixture(file), madeUp, madeUpAccountOf)).toEqual([]);
  });

  it('gets the context with the members of the file, and bytes as a plain Uint8Array', () => {
    const { ctx, input: read } = fixture<BuildFixture>('build.json');
    expect(ctx).toEqual({ ...BASE_CONTEXT, accountId: '9000000102' });
    const { bytes } = read as MadeUpInput;
    expect(Object.getPrototypeOf(bytes)).toBe(Uint8Array.prototype);
    expect([...bytes]).toEqual([0, 1, 2]);
    const { body } = fixture<AnswerFixture>('answer.json').response;
    expect(Object.getPrototypeOf(body)).toBe(Uint8Array.prototype);
  });

  it('may send its body as bytes', () => {
    const asBytes = (r: WireRequest) => ({
      ...r,
      body: new TextEncoder().encode(r.body as string),
    });
    expect(withBuild('build.json', asBytes)).toEqual([]);
  });
});

describe('a wrong request is found', () => {
  const body = (r: WireRequest) => JSON.parse(r.body as string);
  const wrong: [string, string, (request: WireRequest) => unknown][] = [
    [
      'a wrong header',
      'request.headers.CustomerAccountId',
      (r) => ({ ...r, headers: { ...r.headers, CustomerAccountId: '1' } }),
    ],
    [
      'an extra header',
      'request.headers.Accept: not expected',
      (r) => ({ ...r, headers: { ...r.headers, Accept: '*/*' } }),
    ],
    [
      'a missing header',
      'request.headers.Authorization: missing',
      (r) => ({ ...r, headers: { CustomerAccountId: '9000000102' } }),
    ],
    [
      'a header in another case',
      'request.headers.authorization: not expected',
      (r) => ({
        ...r,
        headers: { authorization: r.headers.Authorization, CustomerAccountId: '9000000102' },
      }),
    ],
    [
      'a wrong body value',
      'request.body.Size',
      (r) => ({ ...r, body: JSON.stringify({ ...body(r), Size: 4 }) }),
    ],
    [
      'a number sent as text',
      'request.body.Amount',
      (r) => ({ ...r, body: JSON.stringify({ ...body(r), Amount: '0.29' }) }),
    ],
    [
      'a null that is not in the file',
      'request.body.Extra: not expected',
      (r) => ({ ...r, body: JSON.stringify({ ...body(r), Extra: null }) }),
    ],
    [
      'a missing body member',
      'request.body.Name: missing',
      (r) => ({ ...r, body: '{"Size":3,"Amount":0.29}' }),
    ],
    ['no body', 'request.body: expected JSON', (r) => ({ ...r, body: undefined })],
    ['a body that is no JSON', 'request.body: not JSON', (r) => ({ ...r, body: 'Name=Example' })],
    [
      'a byte order mark before the body',
      'request.body: not JSON',
      (r) => ({ ...r, body: new TextEncoder().encode(`\uFEFF${r.body}`) }),
    ],
    ['a body as an object', 'request.body: expected JSON', (r) => ({ ...r, body: body(r) })],
    ['a wrong secret', 'request.secrets[0]', (r) => ({ ...r, secrets: ['developerToken'] })],
    [
      'an extra secret',
      'request.secrets: 1 entries',
      (r) => ({ ...r, secrets: ['oauthAccessToken', 'developerToken'] }),
    ],
    ['a wrong method', 'request.method', (r) => ({ ...r, method: 'PUT' })],
    ['a wrong address', 'request.url', (r) => ({ ...r, url: `${r.url}/` })],
    ['a missing limit', 'request.maxResponseBytes', ({ maxResponseBytes: _, ...r }) => r],
    [
      'a limit the file does not have',
      'request.maxRequestBytes',
      (r) => ({ ...r, maxRequestBytes: 6_291_456 }),
    ],
    ['a member the contract does not have', 'request.timeout', (r) => ({ ...r, timeout: 5 })],
    ['nothing at all', 'request: expected an object', () => undefined],
  ];
  it.each(wrong)('%s', (_, place, change) => {
    const problems = withBuild('build.json', change);
    expect(problems.join('\n')).toContain(place);
  });

  it('a body where the file has none', () => {
    const { request } = fixture<BuildFixture>('build.json');
    const { json: _, ...rest } = request as { json: unknown } & typeof request;
    const none = { request: { ...rest, body: null }, account: null };
    const { body: __, ...sent } = madeUp.build(
      { ...BASE_CONTEXT, accountId: '9000000102' },
      input as never,
    ) as WireRequest;
    const changed = { ...sent, headers: rest.headers };
    expect(requestProblems(none, changed)).toEqual([]);
    expect(requestProblems(none, { ...changed, body: '' })).toHaveLength(1);
  });

  it('a wrong account, null for an account, and an accountOf that throws', () => {
    const build = fixture<BuildFixture>('build.json');
    const by = (accountOf: (r: WireRequest) => string | null) =>
      fixtureProblems(build, madeUp, accountOf).join('\n');
    expect(by(() => '9000000101')).toContain("account: expected '9000000102', got '9000000101'");
    expect(by(() => null)).toContain('account: expected');
    expect(
      by(() => {
        throw new Error('two accounts');
      }),
    ).toContain('accountOf threw');
  });

  it('a build that throws', () => {
    const refuses = () => {
      throw new TypeError('no', { cause: refusal });
    };
    expect(withBuild('build.json', refuses).join('\n')).toContain('build threw');
  });
});

describe('a wrong answer is found', () => {
  const wrong: [string, string, string, unknown][] = [
    ['a wrong result', 'answer.json', 'result.value.id', { ok: true, value: { id: '2' } }],
    ['a number for a text', 'answer.json', 'result.value.id', { ok: true, value: { id: 1 } }],
    [
      'an extra member',
      'answer.json',
      'result.value.name: not',
      { ok: true, value: { id: '1', name: undefined } },
    ],
    ['an error for a result', 'answer.json', 'result.ok', { ok: false, error: ownError }],
    ['a result for an error', 'error-own.json', 'result.ok', { ok: true, value: { id: '1' } }],
    ['nothing', 'answer.json', 'result: expected', undefined],
    [
      'a wrong vendor message',
      'error-vendor.json',
      'result.error.message',
      { ok: false, error: { ...vendorError, message: 'Not authorised.' } },
    ],
    [
      'a wrong class',
      'error-vendor.json',
      'result.error.class',
      { ok: false, error: { ...vendorError, class: 'auth' } },
    ],
    [
      'an empty own message',
      'error-own.json',
      'result.error.message: expected a text',
      { ok: false, error: { ...ownError, message: '' } },
    ],
    [
      'an own message that is too long',
      'error-own.json',
      'result.error.message: expected a text',
      { ok: false, error: { ...ownError, message: 'a'.repeat(1001) } },
    ],
    [
      'a missing own message',
      'error-own.json',
      'result.error.message: expected a text',
      { ok: false, error: { ...ownError, message: undefined } },
    ],
    [
      'a wrong field beside an own message',
      'error-own.json',
      'result.error.field',
      { ok: false, error: { ...ownError, field: null } },
    ],
    [
      'a wrong outcome beside an own message',
      'error-own.json',
      'result.error.outcome',
      { ok: false, error: { ...ownError, outcome: 'not_applied' } },
    ],
  ];
  it.each(wrong)('%s', (_, file, place, answer) => {
    expect(withParse(file, () => answer).join('\n')).toContain(place);
  });

  it('a parse that throws', () => {
    const throws = () => {
      throw new Error('unexpected end');
    };
    expect(withParse('answer.json', throws).join('\n')).toContain('parse threw');
  });

  it('a wrong entry, a wrong order and a missing entry of a list', () => {
    const { message: _, ...own } = ownError;
    const expected = [
      { key: 'a', error: own },
      { key: 'b', error: null },
    ];
    const [a, b] = [
      { key: 'a', error: ownError },
      { key: 'b', error: null },
    ];
    expect(answerProblems(expected, [a, b])).toEqual([]);
    expect(answerProblems(expected, [b, a])).not.toEqual([]);
    expect(answerProblems(expected, [a])).not.toEqual([]);
    expect(answerProblems(expected, [{ key: 'a', error: null }, b])).not.toEqual([]);
    expect(answerProblems(null, ownError)).not.toEqual([]);
  });
});

describe('a wrong refusal is found', () => {
  const throws = fixture<ThrowsFixture>('throws.json');
  const by = (error: unknown) =>
    refusalProblems(throws, () => {
      throw error;
    }).join('\n');
  const withCause = (change: object) => new TypeError('no', { cause: { ...refusal, ...change } });

  it('a missing throw', () => {
    const sends = {
      ...madeUp,
      build: (ctx: WireContext) => madeUp.build(ctx, { name: 'x', bytes: new Uint8Array() }),
    };
    expect(fixtureProblems(throws, sends).join('\n')).toContain('throws: expected a TypeError');
  });

  it.each([
    ['a wrong cause.code', 'cause.code', withCause({ code: 'too_long' })],
    ['a wrong cause.field', 'cause.field', withCause({ field: null })],
    ['a wrong class', 'cause.class', withCause({ class: 'unknown' })],
    ['a wrong outcome', 'cause.outcome', withCause({ outcome: 'unknown' })],
    ['an empty message', 'cause.message', withCause({ message: '' })],
    ['no cause', 'cause: expected a WireError', new TypeError('x is not a function')],
    ['another kind of error', 'throws: expected a TypeError', new Error('no', { cause: refusal })],
  ])('%s', (_, place, error) => {
    expect(by(error)).toContain(place);
  });

  it('nothing is wrong with the right one', () => {
    expect(by(withCause({}))).toBe('');
  });
});

describe('the loader refuses', () => {
  const good = files['answer.json'] as Record<string, unknown>;
  it('a folder without a file, and one that does not exist', () => {
    expect(() => runFixtures(folder('empty', {}), madeUp, undefined, root)).toThrow('no fixture');
    expect(() => loadFixtures('nowhere', root)).toThrow('ENOENT');
  });

  it('a file of no known kind', () => {
    for (const [i, file] of ['sample.json', 'answer.txt', 'Answer.json'].entries()) {
      const name = folder(`kind${i}`, {
        'answer.json': { ...good, operation: `kind${i}` },
        [file]: good,
      });
      expect(() => runFixtures(name, madeUp, undefined, root)).toThrow('no known kind');
    }
  });

  it('a file that is no JSON', () => {
    folder('cut', {});
    writeFileSync(join(root, 'cut', 'answer.json'), '{"operation":');
    expect(() => loadFixtures('cut', root)).toThrow('answer.json');
  });

  const build = files['build.json'] as { request: object };
  const own = files['error-own.json'] as Record<string, unknown>;
  const vendor = files['error-vendor.json'] as Record<string, unknown>;
  const { message: _, ...withoutMessage } = vendorError;
  it.each<[string, string, Record<string, unknown>, string]>([
    ['another operation', 'answer.json', { ...good, operation: 'other' }, '"operation"'],
    ['a page elsewhere', 'answer.json', { ...good, page: 'https://www.example.com/' }, '"page"'],
    ['a day that does not exist', 'answer.json', { ...good, read: '2026-02-30' }, '"read"'],
    [
      'an unconfirmed shape without its open part',
      'answer.json',
      { ...good, confirmed: false },
      '"note"',
    ],
    ['a member it does not know', 'answer.json', { ...good, results: 1 }, '"results" is no member'],
    ['a missing result', 'answer.json', { ...good, result: undefined }, 'result: no object'],
    [
      'an answer that is an error',
      'answer.json',
      { ...good, result: { ok: false, error: ownError } },
      '"ok" must be true',
    ],
    [
      'an error that is an answer',
      'error.json',
      { ...own, result: { ok: true, value: 1 } },
      '"ok" must be false',
    ],
    ['a context member it does not know', 'answer.json', { ...good, ctx: { zone: 'x' } }, '"zone"'],
    [
      'a context member that does not differ',
      'answer.json',
      { ...good, ctx: { currency: 'USD' } },
      'the same',
    ],
    [
      'two bodies',
      'answer.json',
      { ...good, response: { status: 200, headers: {}, json: 1, text: '' } },
      'exactly one',
    ],
    [
      'a header name in capitals',
      'answer.json',
      { ...good, response: { status: 200, headers: { TrackingId: 'x' }, text: '' } },
      'lower-case',
    ],
    [
      'bytes that are no base64',
      'answer.json',
      { ...good, response: { status: 200, headers: {}, base64: '***' } },
      'base64',
    ],
    [
      'a secret that no placeholder names',
      'build.json',
      { ...build, request: { ...build.request, secrets: [] } },
      '"secrets"',
    ],
    [
      'a vendor error without its message',
      'error.json',
      { ...vendor, result: { ok: false, error: withoutMessage } },
      "Microsoft's message",
    ],
    [
      'a vendor error without its message, the answer written as text',
      'error.json',
      {
        ...vendor,
        response: { status: 500, headers: {}, text: '{"Message":"Not authorized."}' },
        result: { ok: false, error: withoutMessage },
      },
      "Microsoft's message",
    ],
    [
      'half an error',
      'error.json',
      { ...own, result: { ok: false, error: { code: 'unreadable' } } },
      '"outcome" is missing',
    ],
  ])('%s', (_, file, raw, problem) => {
    expect(shapeProblems('madeUp', file, raw).join('\n')).toContain(problem);
  });
});

describe('an error file of sendResults', () => {
  const { message: _, ...refused } = ownError;
  const wrongWith = (result: object, operation = 'sendResults', file = 'error.json') => {
    const raw = { ...(files['error-own.json'] as object), operation, result };
    return shapeProblems(operation, file, raw).join('\n');
  };
  const a = { key: 'a', error: refused };
  const b = { key: 'b', error: refused };

  it('passes with an error in every entry', () => {
    expect(wrongWith({ ok: true, value: [a, b] })).toBe('');
    expect(wrongWith({ ok: true, value: [a] })).toBe('');
  });

  it.each<[string, object, string]>([
    ['one applied entry', { ok: true, value: [a, { key: 'b', error: null }] }, 'value[1]: has no'],
    ['an entry without the member', { ok: true, value: [{ key: 'a' }, b] }, 'value[0]: has no'],
    ['an error that says nothing', { ok: true, value: [{ key: 'a', error: {} }] }, 'has no error'],
    [
      'half an error',
      { ok: true, value: [{ key: 'a', error: { class: 'auth' } }] },
      '"outcome" is missing',
    ],
    ['an empty list', { ok: true, value: [] }, 'no list with entries'],
    ['a value that is no list', { ok: true, value: a }, 'no list with entries'],
    ['"ok" false', { ok: false, error: refused }, '"ok" must be true'],
    ['"ok" false beside the entries', { ok: false, value: [a, b] }, '"ok" must be true'],
  ])('is refused with %s', (_, result, problem) => {
    expect(wrongWith(result)).toContain(problem);
  });

  it('is a rule of that operation and that kind alone', () => {
    expect(wrongWith({ ok: true, value: [a, b] }, 'createKeywords')).toContain('must be false');
    const mixed = { ok: true, value: [a, { key: 'b', error: null }] };
    expect(wrongWith(mixed, 'sendResults', 'answer.json')).toBe('');
  });
});

// ---------- every fixture file ----------

const VENDOR_HOSTS = [
  'learn.microsoft.com',
  'campaign.api.bingads.microsoft.com',
  'reporting.api.bingads.microsoft.com',
  'clientcenter.api.bingads.microsoft.com',
];
const EXAMPLE_HOST = /(^|\.)(example(\.(com|net|org))?|test|invalid)$/;

/** Hosts of web addresses, with or without `https://`, and e-mail addresses of somebody. */
function foreignHosts(raw: string): string[] {
  const text = raw.replaceAll('\\/', '/');
  const web = [...text.matchAll(/https?:\/\/(?:[^\s"'/?#@]*@)?([^\s"'/?#:<>\\]*)/gi)];
  const mail = [...text.matchAll(/[\w.%+-]+@([\w-]+(?:\.[\w-]+)*)/g)];
  const bare = [...text.matchAll(/(?<![\w.@/-])(www\.[\w-]+(?:\.[\w-]+)+)/gi)];
  return [...new Set([...web, ...mail, ...bare].map((m) => (m[1] ?? '').toLowerCase()))]
    .filter((host) => !EXAMPLE_HOST.test(host))
    .filter((host) => !VENDOR_HOSTS.includes(host) && !host.endsWith('blob.core.windows.net'));
}

describe('every fixture', () => {
  const folders = readdirSync(FIXTURES, { withFileTypes: true }).filter((e) => e.isDirectory());
  const all = folders.flatMap(({ name }) =>
    readdirSync(join(FIXTURES, name)).map((file) => [`${name}/${file}`, name, file] as const),
  );
  const text = (path: string) => readFileSync(join(FIXTURES, path), 'utf8');

  it('stands in a folder, with only CORRECTIONS.md beside them', () => {
    const beside = readdirSync(FIXTURES, { withFileTypes: true }).filter((e) => !e.isDirectory());
    expect(beside.map((e) => e.name)).toEqual(['CORRECTIONS.md']);
    expect(text('CORRECTIONS.md')).toContain('| File | Step | Page | What it says |');
    expect(folders.map((f) => f.name)).toEqual(expect.arrayContaining(CASE_FOLDERS));
  });

  it.each(all)('%s has the members its kind needs, a page and a date', (path, name, file) => {
    const raw = JSON.parse(text(path));
    if (!CASE_FOLDERS.includes(name)) {
      expect(shapeProblems(name, file, raw)).toEqual([]);
      return;
    }
    expect(file).toBe('cases.json');
    const problems = (c: { name?: string }) =>
      caseProblems(name as CaseFolder, c).map((p) => `${c.name}: ${p}`);
    expect(raw.flatMap(problems)).toEqual([]);
  });

  it.each(all)('%s names no address outside the example domains', (path) => {
    expect(foreignHosts(text(path))).toEqual([]);
  });

  it('would be found with a real address in it', () => {
    expect(foreignHosts('"https://www.contoso.com/a"')).toEqual(['www.contoso.com']);
    expect(foreignHosts('"https://example.com.evil.io/a"')).toEqual(['example.com.evil.io']);
    expect(foreignHosts('"https://www.example.com@evil.io"')).toEqual(['evil.io']);
    expect(foreignHosts('"jo@contoso.com"')).toEqual(['contoso.com']);
    expect(foreignHosts('"call us: www.contoso.com/a"')).toEqual(['www.contoso.com']);
    expect(foreignHosts('"https:\\/\\/www.contoso.com\\/a"')).toEqual(['www.contoso.com']);
    expect(foreignHosts('"jo@example.com", "http://www.example.com:80/"')).toEqual([]);
  });

  it('loads: each operation and the three lists of cases', () => {
    for (const { name } of folders.filter((f) => !CASE_FOLDERS.includes(f.name))) {
      expect(loadFixtures(name).length).toBeGreaterThan(0);
    }
    const errors = loadErrorCases();
    const classes = new Set(errors.map((c) => (c.error as WireError | null)?.class));
    const wanted =
      'auth permission rate policy billing invalid notFound conflict transient unknown';
    expect([...classes]).toEqual(expect.arrayContaining(wanted.split(' ')));
    expect(errors[0]?.response.body).toBeInstanceOf(Uint8Array);
    expect(loadChangeCases().map((c) => c.member)).toContain('NestedPartialErrors');
    const accounts = loadAccountCases();
    expect(typeof accounts[0]?.request.body).toBe('string');
    expect(accounts.filter((c) => 'throws' in c).length).toBeGreaterThan(0);
    const download = accounts.find((c) => c.request.method === 'GET');
    expect(download && 'body' in download.request).toBe(false);
  });
});

describe('the packed files', () => {
  const inFixtures = ['downloadReport', 'placesFile'].flatMap((operation) =>
    readdirSync(join(FIXTURES, operation)).flatMap((file) => {
      const { response } = JSON.parse(readFileSync(join(FIXTURES, operation, file), 'utf8'));
      return response?.base64 === undefined ? [] : [[`${operation}/${file}`, response.base64]];
    }),
  );

  it('are the ones make-report.mjs makes, none more and none less', () => {
    expect(inFixtures.map(([file]) => file).sort()).toEqual(Object.keys(packedFiles).sort());
  });

  it.each(inFixtures)('%s: the same text gives the same bytes', (file, base64) => {
    expect(Buffer.from(packedFiles[file] ?? []).toString('base64')).toBe(base64);
  });
});

describe('the hashes of sendResults', () => {
  const builds = loadFixtures('sendResults').filter((f) => f.kind === 'build');
  const sentBy = (f: BuildFixture) => JSON.stringify(f.request);
  const hashesOf = (f: BuildFixture) => sentBy(f).match(/[0-9a-f]{64}/g) ?? [];

  it('stand in the requests', () => {
    expect(builds.filter((f) => hashesOf(f).length > 0).length).toBeGreaterThanOrEqual(6);
  });

  it.each(builds.map((f) => [f.file, f] as const))(
    '%s: each is that of a text in the note',
    (file, f) => {
      const { note = '' } = JSON.parse(readFileSync(join(FIXTURES, 'sendResults', file), 'utf8'));
      const texts = [...note.matchAll(/"([^"]+)"/g)].map((m) => m[1] as string);
      const known = texts.map((text) => createHash('sha256').update(text).digest('hex'));
      expect(hashesOf(f).filter((hash) => !known.includes(hash))).toEqual([]);
    },
  );

  it.each(builds.map((f) => [f.file, f] as const))('%s: nothing plain is sent', (_, f) => {
    const { results } = f.input as { results: { email: string | null; phone: string | null }[] };
    const plain = results.flatMap((r) => [r.email, r.phone]).filter((text) => text !== null);
    expect(plain.filter((text) => sentBy(f).includes(text))).toEqual([]);
    expect(sentBy(f)).not.toMatch(/@|5550142|555-0142/);
  });
});
