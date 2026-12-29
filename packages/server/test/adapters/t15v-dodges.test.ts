// The two T15V adapters looked at as an attacker and as a bad day would (autobuild/steps/T15VS07.md):
// hostile or contradictory answers, slow and huge ones, `__proto__` keys, a misconfigured
// environment, a key that could slip into text, the fixture's bounded state, and the rule that
// nothing logs and only the two adapter files reach the network. Local stand-ins on 127.0.0.1 or a
// fake fetch; no outside network.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, relative, sep } from 'node:path';
import { inspect } from 'node:util';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import {
  type EInvoiceAdapter,
  EInvoiceError,
  einvoiceAdapter,
  resetEInvoiceFixture,
  type SenderInput,
} from '../../src/adapters/einvoice.ts';
import {
  type ViesAdapter,
  type ViesAnswer,
  type ViesQuery,
  viesAdapter,
} from '../../src/adapters/vies.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

const TIMEOUT_MS = 500;
const BOUND_MS = TIMEOUT_MS + 2000;
const MAX_BYTES = 1000;
const KEY = 'sc-dodge-key-4b8e2d17';
const NOW = new Date('2026-12-09T11:00:00.000Z');
const now = () => NOW;
const root = join(import.meta.dirname, '..', '..', '..', '..');

// ---------- stand-ins, in the pattern of vendor-http.test.ts ----------

type Recorded = {
  method: string;
  path: string;
  headers: IncomingMessage['headers'];
  body: string;
  json: unknown;
};
type Answer = (req: IncomingMessage, res: ServerResponse, seen: Recorded) => void;

interface StandIn {
  server: Server;
  base: string;
  requests: Recorded[];
  answer: Answer;
}

async function standIn(): Promise<StandIn> {
  const self: StandIn = {
    server: undefined as unknown as Server,
    base: '',
    requests: [],
    answer: (_req, res) => res.end('{}'),
  };
  self.server = createServer((req, res) => {
    res.on('error', () => {});
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      let json: unknown;
      try {
        json = body === '' ? undefined : JSON.parse(body);
      } catch {
        json = undefined;
      }
      const seen: Recorded = {
        method: req.method ?? '',
        path: req.url ?? '',
        headers: req.headers,
        body,
        json,
      };
      self.requests.push(seen);
      self.answer(req, res, seen);
    });
  });
  await new Promise<void>((done) => self.server.listen(0, '127.0.0.1', done));
  self.base = `http://127.0.0.1:${(self.server.address() as AddressInfo).port}`;
  return self;
}

async function stop(s: StandIn) {
  s.server.closeAllConnections();
  await new Promise((done) => s.server.close(done));
}

/** A JSON answer written as raw text, so that keys such as `__proto__` reach the wire as written. */
const raw =
  (status: number, text: string): Answer =>
  (_req, res) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(text);
  };
const json = (status: number, body: unknown): Answer => raw(status, JSON.stringify(body));

/** An answer that sends `text` one byte at a time, every 40 ms, and never ends before it is done. */
const drip =
  (text: string, withLength: boolean): Answer =>
  (_req, res) => {
    const bytes = Buffer.from(text, 'utf8');
    res.writeHead(200, {
      'content-type': 'application/json',
      ...(withLength ? { 'content-length': String(bytes.byteLength) } : {}),
    });
    let at = 0;
    const tick = setInterval(() => {
      if (at >= bytes.byteLength) {
        clearInterval(tick);
        res.end();
        return;
      }
      res.write(bytes.subarray(at, at + 1));
      at += 1;
    }, 40);
    res.on('close', () => clearInterval(tick));
  };

let main: StandIn;
let other: StandIn;

beforeAll(async () => {
  main = await standIn();
  other = await standIn();
});

afterAll(async () => {
  await stop(main);
  await stop(other);
});

beforeEach(() => {
  resetEInvoiceFixture();
  main.requests.length = 0;
  other.requests.length = 0;
  main.answer = json(200, {});
  other.answer = json(200, {});
});

// ---------- the adapters under test ----------

const DE: ViesQuery = { country: 'DE', number: '123456788' };
const GR: ViesQuery = { country: 'GR', number: '123456782' };

const vies = (
  opts: { fetch?: typeof fetch; maxBytes?: number } = {},
  base = main.base,
): ViesAdapter => {
  const adapter = viesAdapter(
    { VIES_SOURCE: 'vies', VIES_URL: `${base}/check-vat-number` },
    { now, timeoutMs: TIMEOUT_MS, maxBytes: MAX_BYTES, ...opts },
  );
  if (!adapter) throw new Error('no adapter');
  return adapter;
};

const unavailable = (detail: string): ViesAnswer => ({
  status: 'unavailable',
  checkedAt: NOW.toISOString(),
  detail,
});

/** A 200 VIES answer for the country and number asked, with the given fields. */
const viesAnswer =
  (fields: Record<string, unknown>): Answer =>
  (req, res, seen) =>
    json(200, {
      countryCode: (seen.json as { countryCode?: string }).countryCode,
      vatNumber: (seen.json as { vatNumber?: string }).vatNumber,
      ...fields,
    })(req, res, seen);

const storecove = (
  opts: { fetch?: typeof fetch; maxBytes?: number } = {},
  key = KEY,
  base = main.base,
): EInvoiceAdapter => {
  const adapter = einvoiceAdapter(
    { EINVOICE_SOURCE: 'storecove', STORECOVE_URL: `${base}/api/v2`, STORECOVE_API_KEY: key },
    { now, timeoutMs: TIMEOUT_MS, ...opts },
  );
  if (!adapter) throw new Error('no adapter');
  return adapter;
};

const fixture = (): EInvoiceAdapter => {
  const adapter = einvoiceAdapter({ EINVOICE_SOURCE: 'fixture' }, { now });
  if (!adapter) throw new Error('no adapter');
  return adapter;
};

const UBL = new TextEncoder().encode('<Invoice>dodge</Invoice>');
const GUID = '6c1f0e2a-3b4d-4e5f-8a9b-0c1d2e3f4a5b';
const sender: SenderInput = {
  tenantId: 't-dodge',
  legalEntityId: 'le-dodge',
  name: 'Dodge AB',
  country: 'SE',
  vatNumber: 'SE556036079301',
  registrationNumber: '5560360793',
  peppolId: '0007:5560360793',
  address: { line1: 'Gatan 7', postalCode: '11122', city: 'Stockholm' },
};
const sendOf = (over: Partial<Parameters<EInvoiceAdapter['send']>[0]> = {}) => ({
  providerRef: '4711',
  receiverId: '0088:7300010000001',
  documentType: 'invoice' as const,
  ubl: UBL,
  idempotencyKey: 'dodge-inv-1',
  ...over,
});

/** Every operation of the access-point adapter. */
const operations: [string, (a: EInvoiceAdapter) => Promise<unknown>][] = [
  ['registerSender', (a) => a.registerSender(sender)],
  ['lookup', (a) => a.lookup('0007:5560360793')],
  ['send', (a) => a.send(sendOf())],
  ['status', (a) => a.status(GUID)],
];

/** The EInvoiceError a call ends with. */
async function failure(work: () => unknown): Promise<EInvoiceError> {
  try {
    await work();
  } catch (error) {
    if (!(error instanceof EInvoiceError)) {
      throw new Error(`expected an EInvoiceError, got ${inspect(error)}`);
    }
    return error;
  }
  throw new Error('expected an EInvoiceError');
}

/** Everything an error shows as text, along its `cause` chain and over its own properties. */
function surfaces(error: unknown): string[] {
  const out: string[] = [];
  let e: unknown = error;
  for (let i = 0; i < 10 && e !== undefined && e !== null; i += 1) {
    const err = e as Error;
    out.push(
      String(err.message),
      String(err.stack),
      String(err),
      JSON.stringify(err),
      inspect(err, { depth: 8, showHidden: true }),
      ...Object.getOwnPropertyNames(err).map((name) =>
        inspect((err as unknown as Record<string, unknown>)[name], { depth: 8 }),
      ),
    );
    e = err.cause;
  }
  return out;
}

const expectNoKey = (error: unknown, key = KEY) => {
  for (const text of surfaces(error)) expect(text).not.toContain(key);
  expect((error as Error).cause).toBeUndefined();
};

// ---------- 1. VIES answers ----------

it('dodge: vies answers — valid false with any userError other than INVALID is never invalid', async () => {
  const cases: [unknown, string][] = [
    ['VALID', 'bad_answer'],
    [' VALID ', 'bad_answer'],
    [5, 'bad_answer'],
    [true, 'bad_answer'],
    [{ code: 'INVALID' }, 'bad_answer'],
    [['INVALID'], 'bad_answer'],
    ['MS_UNAVAILABLE', 'MS_UNAVAILABLE'],
    ['invalid', 'vies_error'],
    ['', 'vies_error'],
  ];
  let sent = 0;
  for (const [userError, detail] of cases) {
    main.answer = viesAnswer({ valid: false, userError, requestIdentifier: 'WAPI-DODGE' });
    expect(await vies().check(DE), JSON.stringify(userError)).toEqual(unavailable(detail));
    sent += 1;
    expect(main.requests).toHaveLength(sent);
  }
  // INVALID itself (trimmed) and a null userError still give invalid.
  for (const userError of ['INVALID', ' INVALID ', null]) {
    main.answer = viesAnswer({ valid: false, userError });
    expect((await vies().check(DE)).status, String(userError)).toBe('invalid');
  }
  // And the mirror: valid true beside INVALID is no clear answer either.
  main.answer = viesAnswer({ valid: true, userError: 'INVALID', name: 'ACME' });
  expect(await vies().check(DE)).toEqual(unavailable('bad_answer'));
  expect(main.requests).toHaveLength(sent + 4);
  expect(other.requests).toHaveLength(0);
});

it('dodge: vies answers — valid false with an errorWrappers list is never invalid', async () => {
  const cases: [unknown, string][] = [
    [[{ error: 'MS_UNAVAILABLE' }], 'MS_UNAVAILABLE'],
    [[{ error: 'INVALID' }], 'vies_error'],
    [[{}], 'vies_error'],
    [[null], 'vies_error'],
    [['x'], 'vies_error'],
    ['MS_UNAVAILABLE', 'bad_answer'],
    [{ error: 'MS_UNAVAILABLE' }, 'bad_answer'],
    [0, 'bad_answer'],
  ];
  let sent = 0;
  for (const [errorWrappers, detail] of cases) {
    main.answer = viesAnswer({ valid: false, errorWrappers });
    expect(await vies().check(DE), JSON.stringify(errorWrappers)).toEqual(unavailable(detail));
    sent += 1;
    expect(main.requests).toHaveLength(sent);
  }
  // An empty list is no marker (T15VS02) and null is read as absent: those stay invalid.
  for (const errorWrappers of [[], null]) {
    main.answer = viesAnswer({ valid: false, errorWrappers });
    expect((await vies().check(DE)).status, JSON.stringify(errorWrappers)).toBe('invalid');
  }
  // An actionSucceed that is not true is no clear answer.
  for (const actionSucceed of ['true', 1, 'no']) {
    main.answer = viesAnswer({ valid: false, actionSucceed });
    expect(await vies().check(DE), String(actionSucceed)).toEqual(unavailable('bad_answer'));
  }
  expect(main.requests).toHaveLength(sent + 5);
});

it('dodge: vies answers — a valid that is the string "true" or the number 1 is bad_answer', async () => {
  const values: unknown[] = ['true', 1, 'false', 0, 'VALID', [true], { value: true }, null];
  for (const valid of values) {
    main.answer = viesAnswer({ valid, name: 'ACME GMBH', requestIdentifier: 'WAPI-DODGE' });
    expect(await vies().check(DE), JSON.stringify(valid)).toEqual(unavailable('bad_answer'));
  }
  // No valid at all is bad_answer as well.
  main.answer = viesAnswer({ name: 'ACME GMBH' });
  expect(await vies().check(DE)).toEqual(unavailable('bad_answer'));
  expect(main.requests).toHaveLength(values.length + 1);
});

it('dodge: vies answers — a countryCode other than the code sent is bad_answer; Greece is EL', async () => {
  const answerWith =
    (countryCode: unknown, valid: boolean): Answer =>
    (req, res, seen) =>
      json(200, {
        countryCode,
        vatNumber: (seen.json as { vatNumber: string }).vatNumber,
        valid,
        name: 'ACME',
        requestIdentifier: 'WAPI-DODGE',
      })(req, res, seen);
  for (const countryCode of ['AT', 'de', ' DE', 'GR', null, 49, ['DE']]) {
    for (const valid of [true, false]) {
      main.answer = answerWith(countryCode, valid);
      expect(await vies().check(DE), `${JSON.stringify(countryCode)} ${valid}`).toEqual(
        unavailable('bad_answer'),
      );
    }
  }
  // Greece is sent as EL: an answer that names GR is about another code than the one sent.
  main.requests.length = 0;
  main.answer = answerWith('GR', true);
  expect(await vies().check(GR)).toEqual(unavailable('bad_answer'));
  expect(main.requests[0]?.json).toMatchObject({ countryCode: 'EL' });
  main.answer = answerWith('EL', true);
  expect(await vies().check(GR)).toMatchObject({ status: 'valid', name: 'ACME' });
  // An answer without countryCode is judged as before.
  main.answer = json(200, { valid: true, name: 'ACME', requestIdentifier: 'WAPI-DODGE' });
  expect(await vies().check(DE)).toEqual({
    status: 'valid',
    name: 'ACME',
    requestIdentifier: 'WAPI-DODGE',
    checkedAt: NOW.toISOString(),
  });
  main.answer = json(200, { valid: false });
  expect((await vies().check(DE)).status).toBe('invalid');
  expect(main.requests).toHaveLength(4);
  expect(other.requests).toHaveLength(0);
});

// ---------- 2. slow and large, at the adapter level ----------

it('dodge: slow and large — a VIES answer that drips one byte at a time stops at the timeout', async () => {
  const body = JSON.stringify({
    countryCode: 'DE',
    vatNumber: '123456788',
    valid: true,
    name: 'ACME GMBH',
    requestIdentifier: 'WAPI-DODGE',
  });
  for (const withLength of [false, true]) {
    main.requests.length = 0;
    main.answer = drip(body, withLength);
    const started = Date.now();
    const answer = await vies().check(DE);
    const elapsed = Date.now() - started;
    expect(answer, `content-length ${withLength}`).toEqual(unavailable('timeout'));
    expect(elapsed).toBeLessThan(BOUND_MS);
    expect(main.requests).toHaveLength(1);
  }
  expect(other.requests).toHaveLength(0);
}, 20_000);

it('dodge: slow and large — an access-point answer that drips one byte at a time stops at the timeout', async () => {
  // Each answer is complete and good, but longer than the bytes that drip in within the bound.
  const note = 'n'.repeat(60);
  const answers: Record<string, string> = {
    registerSender: JSON.stringify({ id: 4711, note }),
    lookup: JSON.stringify({ code: 'OK', note }),
    send: JSON.stringify({ guid: GUID, note }),
    status: JSON.stringify({ status: 'delivered', note }),
  };
  for (const [name, run] of operations) {
    for (const withLength of [false, true]) {
      main.requests.length = 0;
      main.answer = drip(answers[name] ?? '{}', withLength);
      const started = Date.now();
      const error = await failure(() => run(storecove()));
      const elapsed = Date.now() - started;
      expect(error.code, `${name} ${withLength}`).toBe('timeout');
      expect(error.transient).toBe(true);
      expect(elapsed).toBeLessThan(BOUND_MS);
      expect(main.requests).toHaveLength(1);
      expectNoKey(error);
    }
  }
  expect(other.requests).toHaveLength(0);
}, 20_000);

it('dodge: slow and large — a lying content-length still stops at the byte limit in both adapters', async () => {
  const big = JSON.stringify({
    countryCode: 'DE',
    valid: true,
    code: 'OK',
    id: 4711,
    guid: GUID,
    name: 'x'.repeat(5000),
  });
  for (const length of ['10', '0', '1', '999', '-1', 'abc', '', '1e2']) {
    const calls: string[] = [];
    const lying: typeof fetch = async (input) => {
      calls.push(String(input));
      return new Response(big, {
        status: 200,
        headers: { 'content-type': 'application/json', 'content-length': length },
      });
    };
    expect(await vies({ fetch: lying }).check(DE), length).toEqual(unavailable('too_large'));
    for (const [name, run] of operations) {
      const error = await failure(() => run(storecove({ fetch: lying, maxBytes: MAX_BYTES })));
      expect(error.code, `${name} ${length}`).toBe('too_large');
      expect(error.transient).toBe(false);
      expectNoKey(error);
    }
    // One call each: VIES, registerSender (the first call fails, so no rollback), lookup, send, status.
    expect(calls).toHaveLength(5);
  }
  // The same over the wire: a body over the limit with no content-length at all.
  main.answer = (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(big);
  };
  expect(await vies().check(DE)).toEqual(unavailable('too_large'));
  const error = await failure(() => storecove({ maxBytes: MAX_BYTES }).lookup('0007:5560360793'));
  expect(error.code).toBe('too_large');
  expect(main.requests).toHaveLength(2);
});

// ---------- 3. JSON keys __proto__ and constructor ----------

/** The own names of Object.prototype and a fresh object's view of the fields an answer could set. */
function prototypeSnapshot() {
  const probe = {} as Record<string, unknown>;
  return {
    names: Object.getOwnPropertyNames(Object.prototype).sort(),
    fields: ['valid', 'name', 'id', 'code', 'guid', 'status', 'actions', 'polluted'].map(
      (field) => probe[field],
    ),
  };
}

it('dodge: json keys — __proto__ and constructor in a VIES answer change no prototype and no field', async () => {
  const before = prototypeSnapshot();
  const evil = '{"valid":true,"name":"EVIL","address":"EVIL","polluted":true}';
  // The inherited fields would make a valid answer: the own fields must decide.
  main.answer = raw(
    200,
    `{"countryCode":"DE","__proto__":${evil},"constructor":{"prototype":${evil}}}`,
  );
  expect(await vies().check(DE)).toEqual(unavailable('bad_answer'));
  main.answer = raw(
    200,
    `{"countryCode":"DE","valid":false,"__proto__":{"userError":"MS_UNAVAILABLE","name":"EVIL"},"constructor":{"name":"EVIL"}}`,
  );
  const invalid = await vies().check(DE);
  expect(invalid).toEqual({ status: 'invalid', checkedAt: NOW.toISOString() });
  main.answer = raw(
    200,
    `{"countryCode":"DE","valid":true,"name":"ACME","__proto__":{"address":"EVIL","requestIdentifier":"EVIL"},"constructor":{"prototype":{"address":"EVIL"}}}`,
  );
  const valid = await vies().check(DE);
  expect(valid).toEqual({ status: 'valid', name: 'ACME', checkedAt: NOW.toISOString() });
  expect(Object.getPrototypeOf(valid)).toBe(Object.prototype);
  expect(Object.keys(valid).sort()).toEqual(['checkedAt', 'name', 'status']);
  // A member-state error hidden in a nested __proto__ is no error code.
  main.answer = raw(500, `{"errorWrappers":[{"__proto__":{"error":"MS_UNAVAILABLE"}}]}`);
  expect(await vies().check(DE)).toEqual(unavailable('http_500'));
  expect(prototypeSnapshot()).toEqual(before);
  expect(main.requests).toHaveLength(4);
});

it('dodge: json keys — __proto__ and constructor in access-point answers change no prototype and no field', async () => {
  const before = prototypeSnapshot();
  const evil =
    '{"id":4711,"code":"OK","guid":"6c1f0e2a-3b4d-4e5f-8a9b-0c1d2e3f4a5b","status":"delivered","actions":[{"transmission_result":"accepted"}],"polluted":true}';
  const proto = `{"__proto__":${evil},"constructor":{"prototype":${evil}}}`;
  main.answer = raw(200, proto);
  const a = storecove();
  for (const [name, run] of operations) {
    const error = await failure(() => run(a));
    expect(error.code, name).toBe('bad_answer');
    expectNoKey(error);
  }
  // registerSender stopped at the first call: no identifier call and no rollback.
  expect(main.requests.map((r) => `${r.method} ${r.path}`)).toEqual([
    'POST /api/v2/legal_entities',
    'POST /api/v2/discovery/receives',
    'POST /api/v2/document_submissions',
    `GET /api/v2/document_submissions/${GUID}/evidence/sending`,
  ]);
  // Inside actions, an inherited transmission_result is not read: the submission stays pending.
  main.answer = raw(
    200,
    `{"status":"queued","actions":[{"__proto__":{"transmission_result":"accepted","transmission_datetime":"2026-12-09T10:00:00Z"}},{"constructor":{"transmission_result":"rejected"}}]}`,
  );
  const state = await a.status(GUID);
  expect(state).toEqual({ state: 'pending' });
  expect(Object.getPrototypeOf(state)).toBe(Object.prototype);
  // An error body's inherited code is no provider code in the message.
  main.answer = raw(422, '{"__proto__":{"code":"EVIL_CODE"},"constructor":{"code":"EVIL_CODE"}}');
  const refused = await failure(() => a.lookup('0007:5560360793'));
  expect(refused.code).toBe('refused');
  expect(refused.message).not.toContain('EVIL_CODE');
  // lookup with OK only behind __proto__ for one type is no OK.
  main.answer = (_req, res, seen) => {
    const types = (seen.json as { documentTypes: string[] }).documentTypes;
    raw(
      200,
      types[0] === 'invoice' ? '{"code":"NOK","__proto__":{"code":"OK"}}' : '{"code":"NOK"}',
    )(_req, res, seen);
  };
  expect(await a.lookup('0007:5560360793')).toEqual({ reachable: false, documentTypes: [] });
  expect(prototypeSnapshot()).toEqual(before);
  expect(other.requests).toHaveLength(0);
});

// ---------- 4. configuration ----------

const REFUSED_URLS = [
  'https://user:pw-dodge@ec.europa.eu/x',
  'https://user-dodge@ec.europa.eu/x',
  'https://:pw-dodge@ec.europa.eu/x',
  'http://user:pw-dodge@127.0.0.1:4010/x',
  'ftp://ec.europa.eu/x',
  'file:///etc/passwd',
  'ws://127.0.0.1:4010/x',
  'wss://ec.europa.eu/x',
  'javascript:alert(1)',
  'data:application/json,{}',
  'http://ec.europa.eu/x',
  'http://10.0.0.1/x',
  'http://0.0.0.0/x',
  'http://127.0.0.1.nip.io/x',
  'http://localhost.evil.example/x',
  'http://localhost./x',
  'http://[::ffff:127.0.0.1]/x',
  'not a url',
];
const ACCEPTED_URLS = [
  'https://ec.europa.eu/x',
  'HTTPS://EC.EUROPA.EU/x',
  'http://127.0.0.1:4010/x',
  'http://localhost:4010/x',
  'http://[::1]:4010/x',
];

it('dodge: config — VIES_URL and STORECOVE_URL with user info, another scheme or http to a non-loopback host are refused when built', () => {
  for (const url of REFUSED_URLS) {
    let thrown: unknown;
    try {
      viesAdapter({ VIES_SOURCE: 'vies', VIES_URL: url });
    } catch (error) {
      thrown = error;
    }
    expect(thrown, `VIES_URL ${url}`).toBeInstanceOf(Error);
    expect((thrown as Error).message).toContain('VIES_URL');
    expect((thrown as Error).message).not.toMatch(/pw-dodge|user-dodge|user:/);

    let refused: unknown;
    try {
      einvoiceAdapter({ EINVOICE_SOURCE: 'storecove', STORECOVE_URL: url, STORECOVE_API_KEY: KEY });
    } catch (error) {
      refused = error;
    }
    expect(refused, `STORECOVE_URL ${url}`).toBeInstanceOf(EInvoiceError);
    expect((refused as EInvoiceError).code).toBe('not_configured');
    expect((refused as EInvoiceError).message).toContain('STORECOVE_URL');
    expect((refused as EInvoiceError).message).not.toMatch(/pw-dodge|user-dodge|user:/);
    expectNoKey(refused);
  }
  for (const url of ACCEPTED_URLS) {
    expect(viesAdapter({ VIES_SOURCE: 'vies', VIES_URL: url })?.source, url).toBe('vies');
    expect(
      einvoiceAdapter({ EINVOICE_SOURCE: 'storecove', STORECOVE_URL: url, STORECOVE_API_KEY: KEY })
        ?.provider,
      url,
    ).toBe('storecove');
  }
});

it('dodge: config — a key with a line break, a space inside or non-ASCII is not_configured without the value in any text', () => {
  const head = 'tok3nHEAD';
  const tail = 'tok3nTAIL';
  const bad = [
    `${head}\n${tail}`,
    `${head}\r${tail}`,
    `${head}\r\n${tail}`,
    `${head} ${tail}`,
    `${head}\u0085${tail}`,
    `${head} ${tail}`,
    `${head}\t${tail}`,
    `${head} ${tail}`,
    `${head}​${tail}`,
    `​${head}${tail}`,
    `${head}é${tail}`,
    `${head}€${tail}`,
    `${head}\u0000${tail}`,
    `${head}\u007f${tail}`,
  ];
  for (const STORECOVE_API_KEY of bad) {
    let thrown: unknown;
    try {
      einvoiceAdapter({ EINVOICE_SOURCE: 'storecove', STORECOVE_API_KEY });
    } catch (error) {
      thrown = error;
    }
    expect(thrown, JSON.stringify(STORECOVE_API_KEY)).toBeInstanceOf(EInvoiceError);
    expect((thrown as EInvoiceError).code).toBe('not_configured');
    expect((thrown as EInvoiceError).message).toContain('STORECOVE_API_KEY');
    for (const text of surfaces(thrown)) {
      expect(text).not.toContain(head);
      expect(text).not.toContain(tail);
    }
    expect((thrown as Error).cause).toBeUndefined();
  }
});

it('dodge: config — a STORECOVE_URL that holds the key is not_configured without the key in any text', () => {
  for (const STORECOVE_URL of [
    `https://api.storecove.example/${KEY}/api/v2`,
    `https://api.storecove.example/api/v2?token=${KEY}`,
    `https://api.storecove.example/api/v2#${KEY}`,
    `https://${KEY}.storecove.example/api/v2`,
    `https://api.storecove.example/${encodeURIComponent(KEY).replace(/-/g, '%2D')}/api/v2`,
  ]) {
    const thrown = (() => {
      try {
        einvoiceAdapter({ EINVOICE_SOURCE: 'storecove', STORECOVE_URL, STORECOVE_API_KEY: KEY });
      } catch (error) {
        return error;
      }
      return undefined;
    })();
    expect(thrown, STORECOVE_URL).toBeInstanceOf(EInvoiceError);
    expect((thrown as EInvoiceError).code).toBe('not_configured');
    expect((thrown as EInvoiceError).message).toContain('STORECOVE_URL');
    expectNoKey(thrown);
  }
});

it('dodge: config — a STORECOVE_URL with the key percent-encoded beside a malformed escape, or encoded twice, is not_configured', () => {
  const encoded = KEY.replace(/-/g, '%2D');
  for (const STORECOVE_URL of [
    `https://api.storecove.example/%ZZ/${encoded}/api/v2`,
    `https://api.storecove.example/api/v2/${encoded}%E0%A4%A`,
    `https://api.storecove.example/${encoded.replace(/%/g, '%25')}/api/v2`,
  ]) {
    let thrown: unknown;
    try {
      einvoiceAdapter({ EINVOICE_SOURCE: 'storecove', STORECOVE_URL, STORECOVE_API_KEY: KEY });
    } catch (error) {
      thrown = error;
    }
    expect(thrown, STORECOVE_URL).toBeInstanceOf(EInvoiceError);
    expect((thrown as EInvoiceError).code).toBe('not_configured');
    expect((thrown as EInvoiceError).message).toContain('STORECOVE_URL');
    expectNoKey(thrown);
    expect((thrown as Error).message).not.toContain(encoded);
  }
  // A URL with a malformed escape and no key stays usable.
  expect(
    einvoiceAdapter({
      EINVOICE_SOURCE: 'storecove',
      STORECOVE_URL: 'https://api.storecove.example/%ZZ/api/v2',
      STORECOVE_API_KEY: KEY,
    })?.provider,
  ).toBe('storecove');
});

// ---------- 5. the key ----------

it('dodge: key — a fetch that rejects with an object, a string or a broken answer leaves the key in no error', async () => {
  const leaky = { message: `Bearer ${KEY}`, authorization: `Bearer ${KEY}`, toString: () => KEY };
  const fetches: [string, typeof fetch][] = [
    ['rejects with an object', () => Promise.reject(leaky)],
    ['rejects with a string', () => Promise.reject(`fetch failed: Bearer ${KEY}`)],
    ['rejects with null', () => Promise.reject(null)],
    [
      'throws an object',
      () => {
        throw leaky;
      },
    ],
    [
      'answers an object whose status throws',
      async () =>
        ({
          get status(): number {
            throw new Error(`status of Bearer ${KEY}`);
          },
        }) as unknown as Response,
    ],
    ['answers no response at all', async () => undefined as unknown as Response],
    ['returns no promise', (() => leaky) as unknown as typeof fetch],
  ];
  for (const [what, f] of fetches) {
    for (const [name, run] of operations) {
      const a = storecove({ fetch: f });
      const error = await failure(() => run(a));
      expect(error.code, `${what} ${name}`).toBe('unavailable');
      expect(error.transient).toBe(true);
      expectNoKey(error);
    }
    expect(await vies({ fetch: f }).check(DE), what).toEqual(unavailable('network'));
  }
  expect(main.requests).toHaveLength(0);
});

it('dodge: key — a body that is no JSON, an error body and a failing DELETE rollback leave the key in no error', async () => {
  // 2xx bodies that JSON.parse refuses, holding the key.
  for (const text of [`{"guid":"${KEY}"`, `Bearer ${KEY}`, `<html>${KEY}</html>`]) {
    main.answer = raw(200, text);
    for (const [name, run] of operations) {
      const error = await failure(() => run(storecove()));
      expect(error.code, `${name} ${text}`).toBe('bad_answer');
      expectNoKey(error);
    }
  }
  // Error bodies that carry the key in every field a provider code is read from.
  for (const status of [400, 404, 409, 422, 429, 500, 503]) {
    main.answer = json(status, [
      { code: KEY, error_code: KEY, source: KEY, details: `Bearer ${KEY}` },
    ]);
    for (const [name, run] of operations) {
      const error = await failure(() => run(storecove()));
      expect(error.message, `${name} ${status}`).toContain(`HTTP ${status}`);
      expectNoKey(error);
    }
  }
  // The identifier call fails, and the DELETE of the rollback fails as well: over the wire...
  for (const deleteAnswer of [
    json(500, { code: KEY, message: `Bearer ${KEY}` }),
    json(401, { code: KEY }),
    ((req) => req.socket.destroy()) as Answer,
    (() => {}) as Answer,
  ]) {
    main.requests.length = 0;
    main.answer = (req, res, seen) => {
      if (seen.method === 'DELETE') return deleteAnswer(req, res, seen);
      if (seen.path.endsWith('/peppol_identifiers')) {
        return json(422, { code: KEY, error_code: 'IDENTIFIER_TAKEN' })(req, res, seen);
      }
      return json(200, { id: 4711 })(req, res, seen);
    };
    const error = await failure(() => storecove().registerSender(sender));
    expect(error.code).toBe('refused');
    expect(error.message).toContain('/legal_entities/4711/peppol_identifiers');
    expectNoKey(error);
    expect(main.requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'POST /api/v2/legal_entities',
      'POST /api/v2/legal_entities/4711/peppol_identifiers',
      'DELETE /api/v2/legal_entities/4711',
    ]);
  }
  // ...and a fetch that rejects with the key only for the DELETE.
  main.requests.length = 0;
  main.answer = (req, res, seen) =>
    json(seen.path.endsWith('/peppol_identifiers') ? 500 : 200, { id: 4711, code: KEY })(
      req,
      res,
      seen,
    );
  const viaWire: typeof fetch = (input, init) =>
    init?.method === 'DELETE'
      ? Promise.reject({ message: KEY, cause: new Error(KEY) })
      : fetch(input, init);
  const error = await failure(() => storecove({ fetch: viaWire }).registerSender(sender));
  expect(error.code).toBe('unavailable');
  expectNoKey(error);
  expect(main.requests).toHaveLength(2);
  expect(other.requests).toHaveLength(0);
}, 20_000);

it('dodge: key — a legal entity id or a status id that holds a digits-only key is never used', async () => {
  const digits = '73100042731';
  // The provider echoes the key as the new legal entity's id, as a number and as text.
  for (const id of [Number(digits), digits]) {
    main.requests.length = 0;
    main.answer = json(200, { id });
    const error = await failure(() => storecove({}, digits).registerSender(sender));
    expect(error.code).toBe('bad_answer');
    expectNoKey(error, digits);
    // No identifier call put it into a path, and no DELETE either.
    expect(main.requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'POST /api/v2/legal_entities',
    ]);
  }
  // A status id that holds the key is not sent.
  main.requests.length = 0;
  for (const providerId of [digits, `9${digits}0`, `${GUID.slice(0, 9)}${digits}`]) {
    const error = await failure(() => storecove({}, digits).status(providerId));
    expect(error.code).toBe('not_found');
    expectNoKey(error, digits);
  }
  expect(main.requests).toHaveLength(0);
  // A send whose guid is the key is bad_answer (T15VS05), with this key too.
  main.answer = json(200, { guid: digits });
  const sent = await failure(() => storecove({}, digits).send(sendOf()));
  expect(sent.code).toBe('bad_answer');
  expectNoKey(sent, digits);
  // An ordinary id still works with that key.
  main.answer = json(200, { id: 4711 });
  expect(await storecove({}, digits).registerSender(sender)).toEqual({ providerRef: '4711' });
  expect(other.requests).toHaveLength(0);
});

it('dodge: key — util.inspect of the adapter and of every failure shows no key', async () => {
  const a = storecove();
  for (const text of [
    inspect(a, { depth: Number.POSITIVE_INFINITY, showHidden: true, getters: true }),
    String(a),
    JSON.stringify(a),
    ...Object.values(a).map((value) => String(value)),
    inspect(Object.getOwnPropertyDescriptors(a), { depth: 8, showHidden: true }),
  ]) {
    expect(text).not.toContain(KEY);
  }
  main.answer = json(401, { code: KEY, message: KEY });
  for (const [name, run] of operations) {
    const error = await failure(() => run(a));
    expect(error.code, name).toBe('unauthorized');
    expectNoKey(error);
  }
  main.answer = (_req, res) => {
    res.writeHead(302, { location: `${other.base}/steal?k=${KEY}` });
    res.end();
  };
  for (const [name, run] of operations) {
    const error = await failure(() => run(a));
    expect(error.code, name).toBe('redirect_refused');
    expectNoKey(error);
  }
  expect(other.requests).toHaveLength(0);
});

// ---------- 6. the fixture's state ----------

it('dodge: fixture — the pair rules of T15VS04 hold with receivers and keys of this file', async () => {
  const a = fixture();
  const first = await a.send(
    sendOf({
      providerRef: 'FIXREF-dodge-a',
      receiverId: '0088:7300010000101',
      idempotencyKey: 'dk-1',
    }),
  );
  // Same providerRef and key: the same id, from another adapter of the process as well.
  expect(
    await fixture().send(
      sendOf({
        providerRef: 'FIXREF-dodge-a',
        receiverId: '0088:7300010000101',
        idempotencyKey: 'dk-1',
      }),
    ),
  ).toEqual(first);
  // Same pair with another receiver or document type: refused, and the first stays.
  for (const over of [
    { receiverId: '0088:7300010000102' },
    { documentType: 'credit_note' as const },
  ]) {
    const error = await failure(() =>
      a.send(
        sendOf({
          providerRef: 'FIXREF-dodge-a',
          receiverId: '0088:7300010000101',
          idempotencyKey: 'dk-1',
          ...over,
        }),
      ),
    );
    expect(error.code).toBe('refused');
  }
  expect(
    await a.send(
      sendOf({
        providerRef: 'FIXREF-dodge-a',
        receiverId: '0088:7300010000101',
        idempotencyKey: 'dk-1',
      }),
    ),
  ).toEqual(first);
  // Same key under another providerRef: a new id, even with another receiver.
  const second = await a.send(
    sendOf({
      providerRef: 'FIXREF-dodge-b',
      receiverId: '0088:7300010000102',
      idempotencyKey: 'dk-1',
    }),
  );
  expect(second.providerId).not.toBe(first.providerId);
  expect(first).toEqual({ providerId: 'FIXSEND-1' });
  expect(second).toEqual({ providerId: 'FIXSEND-2' });
});

it('dodge: fixture — a providerRef and key written to look like another pair stay two pairs', async () => {
  const a = fixture();
  const receiverId = '0088:7300010000201';
  const one = await a.send(
    sendOf({ providerRef: 'FIXREF-dodge\u0000x', idempotencyKey: 'k', receiverId }),
  );
  const two = await a.send(
    sendOf({ providerRef: 'FIXREF-dodge', idempotencyKey: 'x\u0000k', receiverId }),
  );
  expect(two.providerId).not.toBe(one.providerId);
  // Nor does another receiver under the look-alike pair count as a reuse of the first pair.
  const three = await a.send(
    sendOf({
      providerRef: 'FIXREF-dodge',
      idempotencyKey: 'x\u0000k\u0000',
      receiverId: '0088:7300010000202',
    }),
  );
  expect(new Set([one.providerId, two.providerId, three.providerId]).size).toBe(3);
  const comma = await a.send(
    sendOf({ providerRef: 'FIXREF-dodge","k', idempotencyKey: 'x', receiverId }),
  );
  const quote = await a.send(
    sendOf({ providerRef: 'FIXREF-dodge', idempotencyKey: 'k","x', receiverId }),
  );
  expect(comma.providerId).not.toBe(quote.providerId);
});

it('dodge: fixture — state stays at 10,000 entries, the oldest dropped first, for submissions and status counts', async () => {
  const a = fixture();
  const receiverId = '0088:7300010000301';
  const ref = 'FIXREF-dodge-bound';
  for (let i = 0; i <= 10_000; i += 1) {
    const { providerId } = await a.send(
      sendOf({ providerRef: ref, idempotencyKey: `dk-${i}`, receiverId }),
    );
    if (i === 0 || i === 10_000) expect(providerId).toBe(`FIXSEND-${i + 1}`);
  }
  // The status count of the oldest submission is gone (an unknown well-formed id is delivered),
  // the newest one is still counted (pending first, then delivered).
  expect(await a.status('FIXSEND-1')).toEqual({ state: 'delivered', at: NOW.toISOString() });
  expect(await a.status('FIXSEND-10001')).toEqual({ state: 'pending' });
  expect(await a.status('FIXSEND-10001')).toEqual({ state: 'delivered', at: NOW.toISOString() });
  // The newest pair is kept; the second-oldest too (exactly 10,000 entries are kept).
  expect(
    await a.send(sendOf({ providerRef: ref, idempotencyKey: 'dk-10000', receiverId })),
  ).toEqual({
    providerId: 'FIXSEND-10001',
  });
  expect(await a.send(sendOf({ providerRef: ref, idempotencyKey: 'dk-1', receiverId }))).toEqual({
    providerId: 'FIXSEND-2',
  });
  // The oldest pair was dropped: it is a new submission now, so another receiver is not refused.
  expect(
    await a.send(
      sendOf({ providerRef: ref, idempotencyKey: 'dk-0', receiverId: '0088:7300010000302' }),
    ),
  ).toEqual({ providerId: 'FIXSEND-10002' });
}, 20_000);

// ---------- 7. no log and one gate ----------

const ADAPTER_FILES = ['vendor-http.ts', 'vies.ts', 'einvoice.ts', 'speech.ts'].map((f) =>
  join(root, 'packages', 'server', 'src', 'adapters', f),
);

it('dodge: no log — vendor-http.ts, vies.ts and einvoice.ts hold no console, stdout, stderr or debug log call', () => {
  const LOGGING =
    /console\.|process\.stdout|process\.stderr|process\.emitWarning|\bdebuglog\b|\bdebug\(|node:util|['"]util['"]|\blogger\b|\blog\(/;
  for (const file of ADAPTER_FILES) {
    const lines = readFileSync(file, 'utf8').split('\n');
    const hits = lines.filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line) && LOGGING.test(line));
    expect(hits, file).toEqual([]);
  }
});

it('dodge: no log — failing calls of both adapters write nothing to the console, stdout or stderr', async () => {
  const consoleSpies = (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((name) =>
    vi.spyOn(console, name).mockImplementation(() => {}),
  );
  const written: string[] = [];
  const outSpy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => {
    written.push(String(chunk));
    return true;
  });
  const errSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
    written.push(String(chunk));
    return true;
  });
  try {
    for (const answer of [
      json(500, { code: KEY }),
      json(401, { code: KEY }),
      raw(200, `not json ${KEY}`),
      ((req) => req.socket.destroy()) as Answer,
    ]) {
      main.answer = answer;
      for (const [, run] of operations) await run(storecove()).catch(() => undefined);
      await vies().check(DE);
    }
    await vies({ fetch: () => Promise.reject(new Error(KEY)) }).check(DE);
    await storecove({ fetch: () => Promise.reject(new Error(KEY)) })
      .lookup('0007:5560360793')
      .catch(() => undefined);
    await fixture()
      .send(sendOf({ receiverId: '0088:7300010000409' }))
      .catch(() => undefined);
  } finally {
    outSpy.mockRestore();
    errSpy.mockRestore();
    for (const spy of consoleSpies) spy.mockRestore();
  }
  for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled();
  expect(written).toEqual([]);
});

it('dodge: one gate — the global fetch is called only in vies.ts and einvoice.ts, and egress-only passes', () => {
  const GLOBAL_FETCH = /(^|[^A-Za-z0-9_.$])fetch\s*\(/;
  const calls = (file: string) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line) && GLOBAL_FETCH.test(line));
  const [vendorHttp, viesFile, einvoiceFile, speechFile] = ADAPTER_FILES as [
    string,
    string,
    string,
    string,
  ];
  expect(calls(vendorHttp)).toEqual([]);
  expect(calls(viesFile)).toHaveLength(1);
  expect(calls(einvoiceFile)).toHaveLength(1);
  expect(calls(speechFile)).toHaveLength(1);
  const allow = JSON.parse(
    readFileSync(join(root, 'tools', 'checks', 'egress-allow.json'), 'utf8'),
  ) as { file: string }[];
  const files = allow.map((entry) => entry.file);
  expect(files).toContain('packages/server/src/adapters/vies.ts');
  expect(files).toContain('packages/server/src/adapters/einvoice.ts');
  expect(files).toContain('packages/server/src/adapters/speech.ts');
  expect(files.filter((f) => f.includes('vendor-http'))).toEqual([]);
  const out = execFileSync(process.execPath, [join(root, 'tools', 'checks', 'egress-only.mjs')], {
    cwd: root,
    encoding: 'utf8',
  });
  expect(out).toMatch(/egress-only ok/);
}, 20_000);

it('dodge: one gate — outside the two adapters no source file of any package, app, template or tool imports vendor-http', () => {
  const SKIP = new Set([
    'node_modules',
    'dist',
    'build',
    '.next',
    '.turbo',
    '.output',
    'coverage',
    'test',
    'tests',
  ]);
  const IMPORT =
    /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)['"`]([^'"`]*\bvendor-http(?:\.[cm]?[jt]sx?)?)['"`]/;
  const files: string[] = [];
  const walk = (dir: string) => {
    const entries = (() => {
      try {
        return readdirSync(dir, { withFileTypes: true });
      } catch {
        return [];
      }
    })();
    for (const entry of entries) {
      if (SKIP.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && /\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(entry.name))
        files.push(full);
    }
  };
  for (const top of ['packages', 'apps', 'templates', 'tools']) walk(join(root, top));
  const named = files.map((f) => relative(root, f).split(sep).join('/'));
  expect(named).toContain('packages/server/src/adapters/vendor-http.ts');
  const importers = named.filter((f) => IMPORT.test(readFileSync(join(root, f), 'utf8')));
  expect(importers.sort()).toEqual([
    'packages/server/src/adapters/einvoice.ts',
    'packages/server/src/adapters/speech.ts',
    'packages/server/src/adapters/vies.ts',
  ]);
});
