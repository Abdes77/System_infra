// @vitest-environment node
// One walk over all 33 operations of the package, by its public entry only: the rules that hold for
// each of them, whatever it does. What an operation does in detail is proven in its own test. The
// tests run in the order they stand in; the last ones count what the others used.
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { errorOf } from '../src/errors.ts';
import * as entry from '../src/index.ts';
import { googleAds, WIRE_NOTES, wire } from '../src/index.ts';
import { isUrl } from '../src/url.ts';
import type {
  CreateLeadFormInput,
  SendResultsInput,
  WireAnswer,
  WireContext,
  WireError,
  WireOperation,
  WireRequest,
  WireResponse,
  WireResult,
} from '../src/wire.ts';
import { jsonBody, unknownNames } from './fields.ts';
import {
  CONTEXT,
  expectRequest,
  type Fixture,
  fixtureFolders,
  fixturesOf,
  leadHookFixtures,
  rawFixturesOf,
  responseOf,
} from './fixtures.ts';

/** Written out, so that an operation cannot disappear from the package and from this test at once. */
const OPERATIONS = [
  'listAccounts',
  'getAccount',
  'listObjects',
  'getObject',
  'findByMarker',
  'findTargets',
  'readFigures',
  'readSearchTerms',
  'createCampaign',
  'createAdGroup',
  'createAd',
  'createKeywords',
  'addNegativeKeywords',
  'setStatus',
  'setBudget',
  'setEndDay',
  'setBid',
  'setAccountCap',
  'uploadImage',
  'listLeadForms',
  'createLeadForm',
  'listLeads',
  'listConversions',
  'createConversion',
  'sendResults',
  'manager.createAccount',
  'manager.findAccounts',
  'manager.closeAccount',
  'googleAds.createAssetGroup',
  'googleAds.linkCampaignAssets',
  'googleAds.accountCapFor',
  'googleAds.readAccountBudget',
];
/** It has no request, so it is walked over by itself. */
const HOOK = 'leadHook';
const ALL = [...OPERATIONS, HOOK];

type AnyOperation = WireOperation<never, unknown>;
type Json = Record<string, unknown>;

/** The operation of a fixture and its input. */
function operationOf(name: string, f: Fixture): { operation: AnyOperation; input: never } {
  const [first = '', second] = name.split('.');
  if (name === 'googleAds.accountCapFor') {
    // Made for one budget, so its fixtures hold the ids beside the input.
    const { ids, value } = f.input as {
      ids: Parameters<typeof googleAds.accountCapFor>[0];
      value: never;
    };
    return { operation: googleAds.accountCapFor(ids) as unknown as AnyOperation, input: value };
  }
  const table: unknown =
    second === undefined ? wire.operations : first === 'manager' ? wire.manager : googleAds;
  const operation = (table as Record<string, AnyOperation>)[second ?? first];
  if (operation === undefined) throw new Error(`the package has no ${name}`);
  return { operation, input: f.input as never };
}

const fixturesByName = new Map(OPERATIONS.map((name) => [name, fixturesOf(name)]));
const fixturesAt = (name: string): Fixture[] => fixturesByName.get(name) ?? [];
const fixtureAt = (name: string, file: string): Fixture => {
  const found = fixturesAt(name).find((f) => f.file === `${name}/${file}`);
  if (found === undefined) throw new Error(`${name}/${file} is missing`);
  return found;
};
const buildOf = (name: string, f: Fixture): WireRequest => {
  const { operation, input } = operationOf(name, f);
  return operation.build(f.context, input);
};

/** Every file that a test below ran. */
const used = new Set<string>();

// ---------- the exports ----------

describe('the package', () => {
  it('exports exactly four values', () => {
    expect(Object.keys(entry).sort()).toEqual(['IMAGE_LIMITS', 'WIRE_NOTES', 'googleAds', 'wire']);
    expect(entry.IMAGE_LIMITS).toEqual({ maxBytes: 4_700_000 });
  });

  it('has exactly the 33 operations, and a folder of fixtures for each', () => {
    const under = (name: string, table: object | null): string[] =>
      Object.keys(table ?? {}).map((key) => `${name}.${key}`);
    const exported = [
      ...Object.keys(wire.operations),
      ...under('manager', wire.manager),
      ...under('googleAds', googleAds),
      ...(wire.leadHook === null ? [] : [HOOK]),
    ];
    expect(ALL).toHaveLength(33);
    expect(exported.sort()).toEqual([...ALL].sort());
    expect(fixtureFolders()).toEqual([...ALL, 'errors'].sort());
  });

  it('says what it is, and has no member without a value', () => {
    const { operations, manager, leadHook, accountOf, ...constants } = wire;
    expect(constants).toStrictEqual({
      platform: 'google',
      apiVersion: 'v26',
      apiVersionSunset: '2027-11-01',
      hosts: ['googleads.googleapis.com', 'datamanager.googleapis.com'],
      mediaBy: 'bytes',
      maxResults: wire.maxResults,
    });
    for (const table of [wire, operations, manager, leadHook, googleAds, { accountOf }]) {
      expect(Object.values(table as object)).not.toContain(undefined);
    }
  });
});

// ---------- the notes ----------

const isDay = (text: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(text) && new Date(`${text}T00:00:00Z`).toISOString().startsWith(text);

/** The source of every file of an operation, `leadHook` too. */
const sourcesOf = (name: string) =>
  rawFixturesOf(name).map(
    ({ file, raw }) =>
      ({ ...raw, file }) as unknown as Pick<
        Fixture,
        'file' | 'page' | 'read' | 'confirmed' | 'note'
      >,
  );

/** Every code the wire itself gives in the fixtures: of the whole answer or of one entry. */
function ownCodes(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(ownCodes);
  if (typeof value !== 'object' || value === null) return [];
  const { class: errorClass, code } = value as Partial<WireError>;
  const isOwn =
    errorClass !== undefined && errorClass !== 'unknown' && /^[a-z]+(?:_[a-z]+)+$/.test(code ?? '');
  return [...(isOwn ? [code as string] : []), ...Object.values(value).flatMap(ownCodes)];
}

describe('WIRE_NOTES', () => {
  it('has one note for each, and no other', () => {
    expect(Object.keys(WIRE_NOTES).sort()).toEqual([...ALL].sort());
  });

  it.each(ALL)('%s: page, day, and not confirmed when a fixture is not', (name) => {
    const note = WIRE_NOTES[name];
    if (note === undefined) throw new Error(`${name} has no note`);
    expect(Object.keys(note).sort()).toEqual(['confirmed', 'note', 'page', 'read']);
    const sources = sourcesOf(name);
    expect(sources.map(({ page }) => page)).toContain(note.page);
    expect(sources.map(({ read }) => read)).toContain(note.read);
    expect(isDay(note.read)).toBe(true);
    expect(note.confirmed).toBe(sources.every(({ confirmed }) => confirmed));
    expect(note.note.length).toBeGreaterThan(50);
    // What is refused and with which code, for the operation and for each entry.
    for (const code of new Set(fixturesAt(name).flatMap(({ answer }) => ownCodes(answer)))) {
      expect(note.note).toContain(`\`${code}\``);
    }
  });

  it('says what sendResults takes at most and which test measured it', () => {
    const { note } = WIRE_NOTES.sendResults ?? { note: '' };
    expect(note).toMatch(new RegExp(`(?<!\\d)${wire.maxResults}(?!\\d)`));
    expect(note).toContain('measured: the largest sendResults body fits the gate');
  });

  it('names each member of a result that stops the whole sendResults request', () => {
    const f = fixtureAt('sendResults', 'build.json');
    const input = f.input as SendResultsInput;
    const sentence = /A `TypeError` for the whole request: [^.]*\./.exec(
      WIRE_NOTES.sendResults?.note ?? '',
    )?.[0];
    const broken: Partial<Record<keyof WireResult, unknown>> = {
      key: '',
      kind: 'other',
      at: 'yesterday',
      valueMinor: -1,
    };
    for (const [name, value] of Object.entries(broken)) {
      const results = input.results.map((result, i) =>
        i === 0 ? ({ ...result, [name]: value } as WireResult) : result,
      );
      expect(() => buildOf('sendResults', { ...f, input: { ...input, results } }), name).toThrow(
        TypeError,
      );
      expect(sentence).toContain(`\`${name}\``);
    }
  });

  it('asks for as few days of figures as the error of Google names', () => {
    const { answer } = fixtureAt('readFigures', 'error-too-wide.json');
    const { message } = (answer as { error: WireError }).error;
    const days = /smaller than (\d+) days/.exec(message)?.[1];
    expect(days).toBeDefined();
    expect(WIRE_NOTES.readFigures?.note).toContain(`fewer than ${days} days`);
  });
});

// ---------- every fixture ----------

describe('every fixture', () => {
  it.each(OPERATIONS)('of %s', (name) => {
    for (const f of fixturesAt(name)) {
      const { operation, input } = operationOf(name, f);
      if (f.kind === 'build') expectRequest(operation.build(f.context, input), f);
      else expect(operation.parse(f.context, input, responseOf(f)), f.file).toEqual(f.answer);
      used.add(f.file);
    }
  });

  it('of errors', () => {
    for (const f of fixturesOf('errors')) {
      expect({ ok: false, error: errorOf(responseOf(f)) }, f.file).toEqual(f.answer);
      used.add(f.file);
    }
  });

  it('of leadHook', () => {
    const { leadHook } = wire;
    for (const { file, body, key, verify, leads } of leadHookFixtures()) {
      expect(leadHook?.verify({}, body, key), file).toBe(verify);
      expect(leadHook?.read(body), file).toEqual(leads);
      used.add(file);
    }
    // Its `build` is the webhook, which `createLeadForm` sends.
    const [set] = rawFixturesOf(HOOK).filter(({ file }) => file === 'leadHook/build.json');
    const webhook = set?.raw.webhook as { advertiserWebhookUrl: string; googleSecret: string };
    const form = fixtureAt('createLeadForm', 'build.json');
    const notify = { url: webhook.advertiserWebhookUrl, key: webhook.googleSecret };
    const input: CreateLeadFormInput = { ...(form.input as CreateLeadFormInput), notify };
    const request = buildOf('createLeadForm', { ...form, input });
    expectRequest(request, form);
    expect(jsonBody(request)).toMatchObject({
      operations: [{ create: { leadFormAsset: { deliveryMethods: [{ webhook }] } } }],
    });
    used.add('leadHook/build.json');
  });
});

// ---------- every request ----------

/** Freezes all but bytes, which cannot be frozen: those are compared with a copy. */
function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !ArrayBuffer.isView(value)) {
    Object.values(value).forEach(frozen);
    Object.freeze(value);
  }
  return value;
}

const GATE_REQUEST = 262_144;
const bytesOf = (body: WireRequest['body']): number =>
  typeof body === 'string' ? new TextEncoder().encode(body).length : (body?.length ?? 0);

/** What the gate and the design ask of any request. */
function expectInRange(name: string, request: WireRequest): void {
  const { method, url, headers, body, secrets, maxRequestBytes, maxResponseBytes } = request;
  expect(['GET', 'POST']).toContain(method);
  expect(isUrl(url)).toBe(true);
  expect(wire.hosts).toContain(new URL(url).host);
  expect(url.startsWith('https://')).toBe(true);
  expect(Object.values(request)).not.toContain(undefined);

  const names = Object.keys(headers).map((header) => header.toLowerCase());
  expect(['authorization', 'content-type', 'login-customer-id']).toEqual(
    expect.arrayContaining(names),
  );
  expect(names).not.toContain('developer-token');
  const placeholders = [...`${url} ${Object.values(headers).join(' ')}`.matchAll(/\{\{(.*?)\}\}/g)];
  expect(placeholders.map(([, inner]) => inner)).toEqual(['secret:oauthAccessToken']);
  expect(secrets).toEqual(['oauthAccessToken']);

  // Only an image may ask for more; a refused one sends the harmless read.
  const isImage = name === 'uploadImage' && url.endsWith('/assets:mutate');
  expect(maxRequestBytes).toBe(isImage ? 6_291_456 : undefined);
  expect(bytesOf(body)).toBeLessThanOrEqual(maxRequestBytes ?? GATE_REQUEST);
  if (maxResponseBytes !== undefined) {
    expect(maxResponseBytes).toBeGreaterThan(1_048_576);
    expect(maxResponseBytes).toBeLessThanOrEqual(8_388_608);
  }
}

const isReading = (name: string): boolean =>
  /^(?:list|get|find|read)[A-Z]/.test(name.slice(name.indexOf('.') + 1));

describe('every request', () => {
  it.each(OPERATIONS)(
    'of %s is the same twice, in range, and asks Google only for known names',
    (name) => {
      for (const f of fixturesAt(name)) {
        const { operation, input } = operationOf(name, f);
        const before = structuredClone({ context: f.context, input });
        frozen(f.context);
        frozen(input);
        const request = operation.build(f.context, input);
        expect(operation.build(f.context, input), f.file).toStrictEqual(request);
        expect({ context: f.context, input }, f.file).toStrictEqual(before);

        expectInRange(name, request);
        expect(unknownNames(request), f.file).toEqual([]);
        expect(operation.effect).toBe(isReading(name) ? 'read' : 'change');
        if (operation.effect === 'read') expect(request.url).not.toMatch(/mutate|:create/i);
      }
    },
  );
});

// ---------- the account ----------

const OTHER = '5555555555';
const NAMES_ACCOUNT = /^customers\/(\d+)(?=\/|$)/;

/** The account a fixture's request is for: of `listAccounts` the one whose turn it is. */
function accountFor(name: string, { context, input }: Fixture): string | null {
  if (name !== 'listAccounts') return context.accountId;
  const { cursor } = input as { cursor: string | null };
  if (cursor === null) return null;
  const [, , token = ''] = Buffer.from(cursor, 'base64url').toString().split('.');
  return token.split(/[,:]/)[0] as string;
}

/** The body once for each account number that stands in it as part of a name, that one exchanged. */
function exchanged(body: unknown): unknown[] {
  if (typeof body === 'string') {
    return NAMES_ACCOUNT.test(body) ? [body.replace(NAMES_ACCOUNT, `customers/${OTHER}`)] : [];
  }
  if (typeof body !== 'object' || body === null) return [];
  return Object.entries(body).flatMap(([key, value]) =>
    exchanged(value).map((changed) =>
      Array.isArray(body)
        ? body.map((item, i) => (String(i) === key ? changed : item))
        : { ...body, [key]: changed },
    ),
  );
}

describe('accountOf', () => {
  /** How many numbers were exchanged, so that no operation passes because it had none. */
  const exchanges = new Map<string, number>();

  it.each(OPERATIONS)('gives the account of %s, and throws for a second one', (name) => {
    let count = 0;
    for (const f of fixturesAt(name)) {
      const account = accountFor(name, f);
      const request = buildOf(name, f);
      expect(wire.accountOf(request), f.file).toBe(account);
      if (account === null) {
        expect(f.context).toMatchObject({ accountId: CONTEXT.accountId });
        continue;
      }
      const body = jsonBody(request) as Json;
      // Also inside a query no other account may stand.
      const named = [...JSON.stringify(body).matchAll(/customers\/(\d+)/g)].map(([, id]) => id);
      expect(new Set([account, ...named]), f.file).toEqual(new Set([account]));
      const withBody = (changed: unknown): WireRequest => ({
        ...request,
        body: JSON.stringify(changed),
      });
      for (const changed of exchanged(body)) {
        expect(() => wire.accountOf(withBody(changed)), f.file).toThrow(TypeError);
        count += 1;
      }
      const { destinations } = body as { destinations?: Json[] };
      if (destinations === undefined) {
        // The address decides: another number there is another account, or two of them.
        const moved = { ...request, url: request.url.replace(/(?<=\/customers\/)\d+/, OTHER) };
        if (exchanged(body).length > 0) expect(() => wire.accountOf(moved)).toThrow(TypeError);
        else expect(wire.accountOf(moved)).toBe(OTHER);
        continue;
      }
      // At Data Manager the destination alone names the account: another one there is told, and
      // two of them throw.
      const [destination] = destinations as [Json];
      const operatingAccount = { ...(destination.operatingAccount as Json), accountId: OTHER };
      const other = { ...destination, operatingAccount };
      expect(wire.accountOf(withBody({ ...body, destinations: [other] }))).toBe(OTHER);
      expect(() =>
        wire.accountOf(withBody({ ...body, destinations: [destination, other] })),
      ).toThrow(TypeError);
      count += 1;
    }
    exchanges.set(name, count);
  });

  it('had a number to exchange in each request that names something of the account', () => {
    expect(OPERATIONS.filter((name) => exchanges.get(name) === 0)).toEqual([
      // Reading: the body is a query.
      ...OPERATIONS.slice(0, 8),
      // Refused, so a query too.
      'setAccountCap',
      // What is made here names nothing that exists.
      'uploadImage',
      'listLeadForms',
      'createLeadForm',
      'listLeads',
      'listConversions',
      'createConversion',
      'manager.createAccount',
      'manager.findAccounts',
      'manager.closeAccount',
      'googleAds.readAccountBudget',
    ]);
  });
});

// ---------- broken answers ----------

const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const DEPTH = 10_000;

/** The same answer with every value in it of another type. */
function wrongTyped(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(wrongTyped);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, wrongTyped(item)]));
  }
  return typeof value === 'string' ? 7 : { value: 'x' };
}

interface Broken {
  what: string;
  body: Uint8Array;
  /** A JSON object: only such an answer may still hold something. */
  isJson: boolean;
}

/** Broken answers, two of them made from a right one. */
function brokenAnswers(right: Uint8Array): Broken[] {
  const one = (what: string, body: Uint8Array | string, isJson = false): Broken => ({
    what,
    body: typeof body === 'string' ? text(body) : body,
    isJson,
  });
  const member = (value: unknown): Json =>
    Object.fromEntries(
      [
        ...['results', 'mutateOperationResponses', 'partialFailureError', 'resourceNames'],
        ...['resourceName', 'result', 'nextPageToken', 'error', 'fieldWarnings'],
      ].map((key) => [key, value]),
    );
  const deep = `${'['.repeat(DEPTH)}${']'.repeat(DEPTH)}`;
  const deepObject = `${'{"details":'.repeat(DEPTH)}1${'}'.repeat(DEPTH)}`;
  return [
    one('empty', ''),
    one('cut', right.slice(0, Math.floor(right.length / 2))),
    one('a list', '[]'),
    one('null', 'null'),
    one(
      'wrong types',
      JSON.stringify(wrongTyped(JSON.parse(new TextDecoder().decode(right)))),
      true,
    ),
    ...[5, 'x', [null], [[]], [{}], { a: 1 }, true].map((value) =>
      one(`members ${JSON.stringify(value)}`, JSON.stringify(member(value)), true),
    ),
    one(
      'deep lists',
      `{"results":${deep},"mutateOperationResponses":${deep},"resourceNames":${deep}}`,
      true,
    ),
    one('deep objects', `{"error":${deepObject},"partialFailureError":${deepObject}}`, true),
    one(
      'binary',
      Uint8Array.from({ length: 1_024 }, (_, i) => (i * 7) % 256),
    ),
    one('HTML', '<!DOCTYPE html><html><body><h1>502 Bad Gateway</h1></body></html>'),
  ];
}

/** What an answer means that says nothing itself: by its HTTP status. */
const CLASSES = {
  200: 'unknown',
  400: 'invalid',
  401: 'auth',
  403: 'permission',
  404: 'notFound',
  429: 'rate',
  500: 'transient',
} as const satisfies Record<number, WireError['class']>;
const STATUSES = Object.keys(CLASSES).map(Number) as (keyof typeof CLASSES)[];

const responseWith = (status: number, body: Uint8Array): WireResponse => ({
  status,
  headers: { 'content-type': 'application/json; charset=UTF-8' },
  body,
});

function expectFits(status: keyof typeof CLASSES, error: WireError): void {
  const wanted = CLASSES[status];
  expect(error).toEqual({
    class: wanted,
    code: expect.any(String),
    message: expect.any(String),
    retryAfterMs: null,
    field: null,
    outcome: wanted === 'unknown' || wanted === 'transient' ? 'unknown' : 'not_applied',
  });
  expect(error.code).not.toBe('');
  expect(error.code.length).toBeLessThanOrEqual(100);
  expect(error.message.length).toBeLessThanOrEqual(1_000);
}

const HARMLESS = 'SELECT customer.id FROM customer LIMIT 1';
/** The build fixtures whose request changes nothing, each with what `parse` always has to say. */
const refusedOf = (name: string): { f: Fixture; answers: unknown[] }[] =>
  fixturesAt(name)
    .filter(
      ({ kind, request }) =>
        kind === 'build' && (request as { body?: { query?: string } }).body?.query === HARMLESS,
    )
    .map((f) => ({
      f,
      answers: fixturesAt(name)
        .filter(
          ({ kind, context, input }) =>
            kind !== 'build' &&
            JSON.stringify([context, input]) === JSON.stringify([f.context, f.input]),
        )
        .map(({ answer }) => answer),
    }));

/** These refuse everything, so they have no answer of Google to break. */
const REFUSING = ['setAccountCap', 'manager.closeAccount'];

/** Whether something may be given for a broken answer to `input`. */
function mayBeValue(
  name: string,
  status: number,
  broken: Broken,
  input: object,
  value: unknown,
): boolean {
  // An account that may not be read is left out, and the list goes on.
  if (name === 'listAccounts' && (status === 403 || status === 404)) return true;
  if (status !== 200 || !broken.isJson) return false;
  if (['sendResults', 'createKeywords', 'addNegativeKeywords'].includes(name)) {
    const { results, keywords, texts } = input as Record<string, unknown[] | undefined>;
    const entries = value as { error: WireError | null }[];
    // None may be missing: the caller would take it for sent.
    if (entries.length !== (results ?? keywords ?? texts)?.length) return false;
    // Accepted: the status alone says it.
    if (name === 'sendResults') return true;
    return entries.every(({ error }) => error?.class === 'unknown' && error.outcome === 'unknown');
  }
  // Google leaves an empty list out, so only an answer without any rows is an empty one.
  return isReading(name) && broken.what === 'deep objects';
}

describe('a broken answer', () => {
  it.each(OPERATIONS.filter((name) => !REFUSING.includes(name)))(
    'of %s never throws and never says "done"',
    (name) => {
      const f = fixtureAt(name, 'answer.json');
      const { operation, input } = operationOf(name, f);
      for (const status of STATUSES) {
        const right = responseOf(status === 200 ? f : fixtureAt(name, 'error.json')).body;
        for (const broken of brokenAnswers(right)) {
          const what = `${status}, ${broken.what}`;
          let answer: WireAnswer<unknown>;
          try {
            answer = operation.parse(f.context, input, responseWith(status, broken.body));
          } catch (thrown) {
            throw new Error(`parse threw for ${what}`, { cause: thrown });
          }
          if (answer.ok)
            expect(mayBeValue(name, status, broken, input, answer.value), what).toBe(true);
          else expectFits(status, answer.error);
        }
      }
    },
  );

  it('changes nothing about a refusal', () => {
    const refused: string[] = [];
    for (const name of OPERATIONS) {
      for (const { f, answers } of refusedOf(name)) {
        expect(answers.length, `${f.file} has no answer fixture`).toBeGreaterThan(0);
        const { operation, input } = operationOf(name, f);
        for (const status of STATUSES) {
          for (const { what, body } of brokenAnswers(text('{"results":[]}'))) {
            const got = operation.parse(f.context, input, responseWith(status, body));
            for (const wanted of answers)
              expect(got, `${f.file}: ${status}, ${what}`).toEqual(wanted);
          }
        }
        refused.push(f.file);
      }
      if (REFUSING.includes(name)) expect(refusedOf(name)).toHaveLength(1);
    }
    // `sendResults` refuses single results and sends the others, so its files are named alike.
    const named = OPERATIONS.filter((name) => name !== 'sendResults')
      .flatMap(fixturesAt)
      .map(({ file }) => file)
      .filter((file) => file.includes('/build-refused'));
    expect(refused).toEqual(expect.arrayContaining([...named, 'sendResults/build-none-sent.json']));
  });

  it('is no notification', () => {
    const [right] = leadHookFixtures().filter(({ file }) => file === 'leadHook/answer.json');
    if (right === undefined) throw new Error('leadHook/answer.json is missing');
    for (const { what, body } of brokenAnswers(right.body)) {
      expect(wire.leadHook?.verify({}, body, right.key), what).toBe(false);
      expect(wire.leadHook?.read(body), what).toBeNull();
    }
  });
});

// ---------- the most results ----------

describe('maxResults', () => {
  const inputs = fixturesAt('sendResults').filter(({ file }) => file.includes('/build-full-'));
  const full = inputs.map(({ input }) => (input as SendResultsInput).results[0] as WireResult);
  const { sendResults } = wire.operations;
  const context: WireContext = inputs[0]?.context ?? CONTEXT;
  const build = (entries: readonly WireResult[], count: number): WireRequest => {
    if (sendResults === undefined) throw new Error('the package has no sendResults');
    const results = Array.from(
      { length: count },
      (_, i) => entries[i % entries.length] as WireResult,
    );
    return sendResults.build(context, { conversionId: '888', results });
  };
  const sizeOf = (entry: WireResult, count: number): number => bytesOf(build([entry], count).body);

  it('full entries fit one request, and 50 more would not', () => {
    expect(full).toHaveLength(2);
    expectInRange('sendResults', build(full, wire.maxResults));
    const sizes = full.map((entry) => {
      const step = sizeOf(entry, 2) - sizeOf(entry, 1);
      expect(sizeOf(entry, wire.maxResults)).toBeLessThanOrEqual(GATE_REQUEST);
      return sizeOf(entry, wire.maxResults) + 50 * step;
    });
    expect(wire.maxResults === 2_000 || Math.max(...sizes) > GATE_REQUEST).toBe(true);
  });

  it('is the most: one more is a TypeError', () => {
    expect(() => build(full, wire.maxResults + 1)).toThrow(TypeError);
  });
});

// ---------- the count ----------

describe('the fixtures', () => {
  it('were all used', () => {
    const folder = fileURLToPath(new URL('./fixtures/', import.meta.url));
    expect(existsSync(`${folder}v26-fields.json`)).toBe(true);
    const onDisk = readdirSync(folder, { recursive: true, encoding: 'utf8' })
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => file.endsWith('.json') && file !== 'v26-fields.json');
    console.info(`fixtures: ${used.size} used, ${onDisk.length} on disk`);
    expect([...used].sort()).toEqual(onDisk.sort());
  });

  it('are there for every operation: KAD14', () => {
    const rows = ALL.map((name) => {
      const sources = sourcesOf(name);
      const count = (kind: Fixture['kind']): number =>
        sources.filter(({ file }) => file.startsWith(`${name}/${kind}`)).length;
      const isNamed = sources.every(
        ({ page, read }) => isUrl(page) && page.startsWith('https://') && isDay(read),
      );
      const [build, answer, error] = [count('build'), count('answer'), count('error')];
      const confirmed = sources.filter((source) => source.confirmed).length;
      return {
        cells: [name, build, answer, error, `${confirmed} of ${sources.length}`].map(String),
        isComplete: isNamed && Math.min(build, answer, error) > 0,
      };
    });
    const table = [
      ['operation', 'build', 'answer', 'error', 'confirmed'],
      ...rows.map((row) => row.cells),
    ];
    const widths = [30, 6, 7, 6, 10];
    const lines = table.map((cells) =>
      cells
        .map((cell, i) =>
          i === 0 ? cell.padEnd(widths[i] as number) : cell.padStart(widths[i] as number),
        )
        .join(' '),
    );
    const complete = rows.filter(({ isComplete }) => isComplete).length;
    const percent = Math.floor((100 * complete) / rows.length);
    console.info(
      `${lines.join('\n')}\nKAD14 ${complete} of ${rows.length} operations (${percent} %)`,
    );
    expect(rows.filter(({ isComplete }) => !isComplete).map(({ cells }) => cells[0])).toEqual([]);
    expect(percent).toBe(100);
  });
});
