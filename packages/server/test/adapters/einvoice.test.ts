import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { inspect } from 'node:util';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EINVOICE_DEFAULT_TIMEOUT_MS,
  EINVOICE_MAX_BYTES,
  type EInvoiceAdapter,
  EInvoiceError,
  type EInvoiceErrorCode,
  einvoiceAdapter,
  resetEInvoiceFixture,
  type SenderInput,
  STORECOVE_DEFAULT_URL,
} from '../../src/adapters/einvoice.js';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

const NOW = new Date('2026-12-09T10:20:30.000Z');
const now = () => NOW;
const fetchCalls: unknown[] = [];
const noFetch: typeof fetch = (input) => {
  fetchCalls.push(input);
  throw new Error('the fixture must not call fetch');
};
const fixture = (): EInvoiceAdapter => {
  const adapter = einvoiceAdapter({ EINVOICE_SOURCE: 'fixture' }, { now, fetch: noFetch });
  if (!adapter) throw new Error('no adapter');
  return adapter;
};
const SECRET = 'sk_live_Abc123-very-secret-KEY';
const storecove = (extra: Record<string, string | undefined> = {}) =>
  einvoiceAdapter(
    { EINVOICE_SOURCE: 'storecove', STORECOVE_API_KEY: SECRET, ...extra },
    { fetch: noFetch },
  );
const UBL = new TextEncoder().encode('<Invoice/>');
const sender: SenderInput = {
  tenantId: 't1',
  legalEntityId: 'le1',
  name: 'Fixture AB',
  country: 'SE',
  vatNumber: 'SE556036079301',
  registrationNumber: '5560360793',
  peppolId: '0007:5560360793',
  address: { line1: 'Gatan 1', postalCode: '11122', city: 'Stockholm' },
};

/** The error a promise or function ends with, asserted to be an EInvoiceError. */
async function failure(work: () => unknown): Promise<EInvoiceError> {
  try {
    await work();
  } catch (error) {
    expect(error).toBeInstanceOf(EInvoiceError);
    return error as EInvoiceError;
  }
  throw new Error('expected an EInvoiceError');
}

const ALL_CODES: EInvoiceErrorCode[] = [
  'not_configured',
  'invalid_participant',
  'unauthorized',
  'rate_limited',
  'refused',
  'not_found',
  'receiver_rejected',
  'unavailable',
  'timeout',
  'redirect_refused',
  'too_large',
  'bad_answer',
];

describe('einvoice adapter source', () => {
  it('source: unset or empty EINVOICE_SOURCE is the fixture only in development and test', () => {
    for (const APP_ENV of ['development', 'test', ' Test ', 'DEVELOPMENT']) {
      expect(einvoiceAdapter({ APP_ENV })?.provider, APP_ENV).toBe('fixture');
      expect(einvoiceAdapter({ APP_ENV, EINVOICE_SOURCE: '  ' })?.provider, APP_ENV).toBe(
        'fixture',
      );
    }
  });

  it('source: unset EINVOICE_SOURCE is off (null) in production, staging or without APP_ENV', () => {
    for (const APP_ENV of [undefined, '', 'production', 'staging', 'preview']) {
      expect(einvoiceAdapter({ APP_ENV }), String(APP_ENV)).toBeNull();
      expect(einvoiceAdapter({ APP_ENV, EINVOICE_SOURCE: '' }), String(APP_ENV)).toBeNull();
    }
  });

  it('source: an explicit fixture works everywhere, off is null everywhere', () => {
    for (const APP_ENV of ['production', 'staging', 'test', undefined]) {
      expect(einvoiceAdapter({ APP_ENV, EINVOICE_SOURCE: 'fixture' })?.provider).toBe('fixture');
      expect(einvoiceAdapter({ APP_ENV, EINVOICE_SOURCE: 'off' })).toBeNull();
    }
  });

  it('source: an unknown EINVOICE_SOURCE throws an Error naming the allowed values', () => {
    for (const EINVOICE_SOURCE of ['peppol', 'Storecove', 'FIXTURE', 'none']) {
      let thrown: unknown;
      try {
        einvoiceAdapter({ EINVOICE_SOURCE, APP_ENV: 'test' });
      } catch (error) {
        thrown = error;
      }
      expect(thrown, EINVOICE_SOURCE).toBeInstanceOf(Error);
      expect(thrown).not.toBeInstanceOf(EInvoiceError);
      expect((thrown as Error).message).toMatch(/storecove, fixture, off/);
      expect((thrown as Error).message).not.toContain(EINVOICE_SOURCE);
    }
  });

  it('source: storecove without a usable key is not_configured and never shows a value', async () => {
    const bad: (string | undefined)[] = [
      undefined,
      '',
      '   ',
      'sk_live_Abc\nsecret-tail',
      'sk_live_Abc\r\nsecret-tail',
      'sk_live_Abc secret-tail',
      'sk_live_Abc\tsecret-tail',
      'sk_live_Åbc-secret-tail',
    ];
    for (const STORECOVE_API_KEY of bad) {
      const error = await failure(() =>
        einvoiceAdapter({ EINVOICE_SOURCE: 'storecove', STORECOVE_API_KEY }),
      );
      expect(error.code).toBe('not_configured');
      expect(error.transient).toBe(false);
      expect(error.message).toContain('STORECOVE_API_KEY');
      expect(error.message).not.toMatch(/sk_live|secret-tail/);
      expect(error.cause).toBeUndefined();
    }
    // A key with spaces around it is trimmed and accepted.
    expect(storecove({ STORECOVE_API_KEY: `  ${SECRET}\n` })?.provider).toBe('storecove');
  });

  it('source: STORECOVE_URL needs https without user info, http only to a loopback host', async () => {
    for (const STORECOVE_URL of [
      'https://user:pw@api.storecove.example/api/v2',
      'https://user@api.storecove.example/api/v2',
      'http://api.storecove.example/api/v2',
      'http://10.0.0.1/api/v2',
      'ftp://api.storecove.example/api/v2',
      'not a url',
    ]) {
      const error = await failure(() => storecove({ STORECOVE_URL }));
      expect(error.code, STORECOVE_URL).toBe('not_configured');
      expect(error.message).toContain('STORECOVE_URL');
      expect(error.message).not.toContain(SECRET);
      expect(error.message).not.toMatch(/pw@|user@/);
    }
    for (const STORECOVE_URL of [
      'http://127.0.0.1:4010/api/v2',
      'http://localhost:4010/api/v2',
      'http://[::1]:4010/api/v2',
      'https://sandbox.storecove.example/api/v2',
      undefined,
      '',
    ]) {
      expect(storecove({ STORECOVE_URL })?.provider, String(STORECOVE_URL)).toBe('storecove');
    }
  });

  it('source: the storecove adapter keeps its key out of every property', () => {
    const adapter = storecove();
    expect(adapter?.provider).toBe('storecove');
    expect(Object.keys(adapter ?? {}).sort()).toEqual(
      ['lookup', 'provider', 'registerSender', 'send', 'status'].sort(),
    );
    expect(JSON.stringify(adapter)).not.toContain(SECRET);
    for (const value of Object.values(adapter ?? {})) {
      expect(String(value)).not.toContain(SECRET);
    }
    expect(fetchCalls).toEqual([]);
  });

  it('source: the constants are the Storecove URL, 15 seconds and 1 MiB', () => {
    expect(STORECOVE_DEFAULT_URL).toBe('https://api.storecove.com/api/v2');
    expect(EINVOICE_DEFAULT_TIMEOUT_MS).toBe(15_000);
    expect(EINVOICE_MAX_BYTES).toBe(1024 * 1024);
  });

  it('source: transient is true exactly for rate_limited, unavailable and timeout', () => {
    for (const code of ALL_CODES) {
      const error = new EInvoiceError(code, 'case');
      expect(error.code).toBe(code);
      expect(error.name).toBe('EInvoiceError');
      expect(error.message).toContain(code);
      expect(error.transient, code).toBe(['rate_limited', 'unavailable', 'timeout'].includes(code));
    }
  });

  it('source: a malformed participant id is invalid_participant before any network call', async () => {
    const adapter = storecove();
    if (!adapter) throw new Error('no adapter');
    for (const id of [
      '5560360793',
      '007:5560360793',
      '0007-5560360793',
      '0007:',
      'abcd:12',
      '0007: 1',
    ]) {
      expect((await failure(() => adapter.lookup(id))).code, id).toBe('invalid_participant');
    }
    // A well-formed id with a scheme outside the table is refused the same way.
    expect((await failure(() => adapter.lookup('9999:123'))).code).toBe('invalid_participant');
    expect(
      (await failure(() => adapter.registerSender({ ...sender, peppolId: '0007' }))).code,
    ).toBe('invalid_participant');
    expect(
      (
        await failure(() =>
          adapter.send({
            providerRef: '123',
            receiverId: 'x:1',
            documentType: 'invoice',
            ubl: UBL,
            idempotencyKey: 'k',
          }),
        )
      ).code,
    ).toBe('invalid_participant');
    expect(fetchCalls).toEqual([]);
  });

  it('source: a Storecove providerRef that is not a safe integer is refused before any network call', async () => {
    const adapter = storecove();
    if (!adapter) throw new Error('no adapter');
    // Number('9007199254740993') is 9007199254740992: sending under it would name another entity.
    for (const providerRef of ['9007199254740993', '9999999999999999', 'FIXREF-le1', '0', '01']) {
      const error = await failure(() =>
        adapter.send({
          providerRef,
          receiverId: '0007:5560360793',
          documentType: 'invoice',
          ubl: UBL,
          idempotencyKey: 'k',
        }),
      );
      expect(error.code, providerRef).toBe('refused');
    }
    expect(fetchCalls).toEqual([]);
  });
});

describe('einvoice adapter fixture', () => {
  beforeEach(() => {
    resetEInvoiceFixture();
  });

  const sendOf = (over: Partial<Parameters<EInvoiceAdapter['send']>[0]> = {}) => ({
    providerRef: 'FIXREF-le1',
    receiverId: '0007:5560360793',
    documentType: 'invoice' as const,
    ubl: UBL,
    idempotencyKey: 'delivery-1',
    ...over,
  });

  it('fixture: registerSender returns FIXREF-<legalEntityId> and checks the participant id', async () => {
    const adapter = fixture();
    expect(await adapter.registerSender(sender)).toEqual({ providerRef: 'FIXREF-le1' });
    expect(await adapter.registerSender({ ...sender, legalEntityId: '019a-xyz' })).toEqual({
      providerRef: 'FIXREF-019a-xyz',
    });
    const error = await failure(() => adapter.registerSender({ ...sender, peppolId: 'SE5560' }));
    expect(error.code).toBe('invalid_participant');
  });

  it('fixture: lookup of an id ending in 0 is unreachable, every other reachable for both types', async () => {
    const adapter = fixture();
    expect(await adapter.lookup('0007:5560360790')).toEqual({
      reachable: false,
      documentTypes: [],
    });
    expect(await adapter.lookup('9999:1230')).toEqual({ reachable: false, documentTypes: [] });
    expect(await adapter.lookup('0007:5560360793')).toEqual({
      reachable: true,
      documentTypes: ['invoice', 'credit_note'],
    });
    expect(await adapter.lookup('0088:7300010000001')).toEqual({
      reachable: true,
      documentTypes: ['invoice', 'credit_note'],
    });
  });

  it('fixture: a malformed participant id is invalid_participant in lookup and send', async () => {
    const adapter = fixture();
    for (const id of ['5560360793', '07:123', '0007:', ':123', '0007:12 3', '']) {
      expect((await failure(() => adapter.lookup(id))).code, id).toBe('invalid_participant');
      expect((await failure(() => adapter.send(sendOf({ receiverId: id })))).code, id).toBe(
        'invalid_participant',
      );
    }
  });

  it('fixture: send returns FIXSEND-<n> counting from 1; a receiver ending in 9 is receiver_rejected', async () => {
    const adapter = fixture();
    expect(await adapter.send(sendOf())).toEqual({ providerId: 'FIXSEND-1' });
    expect(await adapter.send(sendOf({ idempotencyKey: 'delivery-2' }))).toEqual({
      providerId: 'FIXSEND-2',
    });
    const error = await failure(() =>
      adapter.send(sendOf({ receiverId: '0007:5560360799', idempotencyKey: 'delivery-3' })),
    );
    expect(error.code).toBe('receiver_rejected');
    expect(error.transient).toBe(false);
    // A rejected send uses no number.
    expect(
      await adapter.send(sendOf({ idempotencyKey: 'delivery-4', documentType: 'credit_note' })),
    ).toEqual({ providerId: 'FIXSEND-3' });
  });

  it('fixture: idempotency is keyed on providerRef and key; another receiver or type is refused', async () => {
    const adapter = fixture();
    const first = await adapter.send(sendOf());
    expect(await adapter.send(sendOf())).toEqual(first);
    const otherReceiver = await failure(() =>
      adapter.send(sendOf({ receiverId: '0088:7300010000001' })),
    );
    expect(otherReceiver.code).toBe('refused');
    const otherType = await failure(() => adapter.send(sendOf({ documentType: 'credit_note' })));
    expect(otherType.code).toBe('refused');
    // The same key under another providerRef is a new submission.
    expect(await adapter.send(sendOf({ providerRef: 'FIXREF-le2' }))).toEqual({
      providerId: 'FIXSEND-2',
    });
    expect(await adapter.send(sendOf())).toEqual(first);
  });

  it('fixture: status is pending first, then delivered at the clock; unknown ids', async () => {
    const adapter = fixture();
    const { providerId } = await adapter.send(sendOf());
    expect(await adapter.status(providerId)).toEqual({ state: 'pending' });
    expect(await adapter.status(providerId)).toEqual({
      state: 'delivered',
      at: '2026-12-09T10:20:30.000Z',
    });
    expect(await adapter.status(providerId)).toEqual({
      state: 'delivered',
      at: '2026-12-09T10:20:30.000Z',
    });
    // A well-formed id this process did not send (another process did) is delivered.
    expect(await adapter.status('FIXSEND-4711')).toEqual({
      state: 'delivered',
      at: '2026-12-09T10:20:30.000Z',
    });
    for (const id of [
      'FIXSEND-0',
      'FIXSEND-',
      'FIXSEND-01',
      'fixsend-1',
      'SEND-1',
      'FIXSEND-1x',
      '',
    ]) {
      const error = await failure(() => adapter.status(id));
      expect(error.code, id).toBe('not_found');
    }
  });

  it('fixture: state is shared across two einvoiceAdapter calls and cleared by resetEInvoiceFixture', async () => {
    const a = fixture();
    const b = einvoiceAdapter({ APP_ENV: 'test' }, { now, fetch: noFetch });
    if (!b) throw new Error('no adapter');
    const sent = await a.send(sendOf());
    expect(await b.send(sendOf())).toEqual(sent);
    expect(await b.send(sendOf({ idempotencyKey: 'other' }))).toEqual({ providerId: 'FIXSEND-2' });
    expect(await b.status(sent.providerId)).toEqual({ state: 'pending' });
    expect((await a.status(sent.providerId)).state).toBe('delivered');

    resetEInvoiceFixture();
    expect(await b.send(sendOf({ idempotencyKey: 'other' }))).toEqual({ providerId: 'FIXSEND-1' });
    expect(await a.status('FIXSEND-1')).toEqual({ state: 'pending' });
  });

  it('fixture: keeps at most 10,000 submissions, the oldest dropped first', async () => {
    const adapter = fixture();
    expect(await adapter.send(sendOf({ idempotencyKey: 'k-0' }))).toEqual({
      providerId: 'FIXSEND-1',
    });
    for (let i = 1; i <= 10_000; i += 1) {
      await adapter.send(sendOf({ idempotencyKey: `k-${i}` }));
    }
    // k-0 was dropped: the same pair is a new submission now; k-1 is still known.
    expect(await adapter.send(sendOf({ idempotencyKey: 'k-0' }))).toEqual({
      providerId: 'FIXSEND-10002',
    });
    expect(await adapter.send(sendOf({ idempotencyKey: 'k-2' }))).toEqual({
      providerId: 'FIXSEND-3',
    });
    // The status of a dropped id is that of an unknown well-formed id.
    expect((await adapter.status('FIXSEND-1')).state).toBe('delivered');
  });

  it('fixture: a send without a providerRef, key, document type or UBL is refused', async () => {
    const adapter = fixture();
    for (const over of [
      { providerRef: '' },
      { idempotencyKey: '' },
      { documentType: 'order' as unknown as 'invoice' },
      { ubl: new Uint8Array() },
    ]) {
      expect((await failure(() => adapter.send(sendOf(over)))).code).toBe('refused');
    }
  });

  it('fixture: never calls the given fetch', async () => {
    fetchCalls.length = 0;
    const adapter = fixture();
    await adapter.registerSender(sender);
    await adapter.lookup('0007:5560360793');
    await adapter.lookup('0007:5560360790');
    const { providerId } = await adapter.send(sendOf());
    await adapter.status(providerId);
    await adapter.status(providerId);
    await failure(() => adapter.send(sendOf({ receiverId: '0007:1239', idempotencyKey: 'x' })));
    expect(fetchCalls).toEqual([]);
    expect(adapter.provider).toBe('fixture');
  });
});

// ---------- the Storecove source against a local HTTP stand-in (autobuild/steps/T15VS05.md) ----------

describe('einvoice adapter, Storecove source, against a local stand-in', () => {
  const KEY = 'sc-test-key-7f3a9c41';
  const TIMEOUT_MS = 500;
  const BOUND_MS = TIMEOUT_MS + 2000;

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

  const json = (status: number, body: unknown): Answer => {
    return (_req, res) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
  };

  let main: StandIn;
  let other: StandIn;
  const spies: { name: string; spy: ReturnType<typeof vi.spyOn> }[] = [];

  beforeAll(async () => {
    for (const name of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      spies.push({ name, spy: vi.spyOn(console, name).mockImplementation(() => {}) });
    }
    main = await standIn();
    other = await standIn();
  });

  afterAll(async () => {
    const logged = spies.flatMap(({ spy }) => spy.mock.calls.map((c) => inspect(c, { depth: 8 })));
    for (const { spy } of spies) spy.mockRestore();
    await stop(main);
    await stop(other);
    expect(logged.filter((line) => line.includes(KEY))).toEqual([]);
  });

  beforeEach(() => {
    main.requests.length = 0;
    other.requests.length = 0;
    main.answer = json(200, {});
    other.answer = json(200, {});
  });

  const adapterAt = (
    base: string,
    opts: { fetch?: typeof fetch; timeoutMs?: number } = {},
  ): EInvoiceAdapter => {
    const adapter = einvoiceAdapter(
      { EINVOICE_SOURCE: 'storecove', STORECOVE_URL: `${base}/api/v2`, STORECOVE_API_KEY: KEY },
      { now, timeoutMs: TIMEOUT_MS, ...opts },
    );
    if (!adapter) throw new Error('no adapter');
    return adapter;
  };
  const adapter = (opts: { fetch?: typeof fetch; timeoutMs?: number } = {}) =>
    adapterAt(main.base, opts);
  const GUID = '2f1b6a52-8f4c-4d1e-9a77-0c3e5b1d9a10';
  const sendNow = (
    a: EInvoiceAdapter,
    over: Partial<Parameters<EInvoiceAdapter['send']>[0]> = {},
  ) =>
    a.send({
      providerRef: '4711',
      receiverId: '0088:7300010000001',
      documentType: 'invoice',
      ubl: UBL,
      idempotencyKey: 'inv-1',
      ...over,
    });

  /** Every operation of the adapter, for tests that must hold for each of them. */
  const operations: [string, (a: EInvoiceAdapter) => Promise<unknown>][] = [
    ['registerSender', (a) => a.registerSender(sender)],
    ['lookup', (a) => a.lookup('0007:5560360793')],
    ['send', (a) => sendNow(a)],
    ['status', (a) => a.status(GUID)],
  ];

  /** Everything an error shows, along its `cause` chain, as text. */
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
        inspect(err, { depth: 5 }),
      );
      e = err.cause;
    }
    return out;
  }
  const expectNoKey = (error: unknown) => {
    for (const text of surfaces(error)) expect(text).not.toContain(KEY);
    expect((error as Error).cause).toBeUndefined();
  };

  it('stand-in: register sender makes the legal entity, then the identifier, with the key', async () => {
    main.answer = (req, res, seen) =>
      json(200, seen.path.endsWith('/peppol_identifiers') ? { ok: true } : { id: 4711 })(
        req,
        res,
        seen,
      );
    const result = await adapter().registerSender(sender);
    expect(result).toEqual({ providerRef: '4711' });
    expect(main.requests).toHaveLength(2);
    expect(other.requests).toHaveLength(0);
    const [first, second] = main.requests as [Recorded, Recorded];
    expect(first.method).toBe('POST');
    expect(first.path).toBe('/api/v2/legal_entities');
    expect(first.json).toEqual({
      party_name: 'Fixture AB',
      country: 'SE',
      line1: 'Gatan 1',
      city: 'Stockholm',
      zip: '11122',
    });
    expect(second.method).toBe('POST');
    expect(second.path).toBe('/api/v2/legal_entities/4711/peppol_identifiers');
    expect(second.json).toEqual({
      superscheme: 'iso6523-actorid-upis',
      scheme: 'SE:ORGNR',
      identifier: '5560360793',
    });
    for (const r of main.requests) {
      expect(r.headers.authorization).toBe(`Bearer ${KEY}`);
      expect(r.headers.accept).toBe('application/json');
      expect(r.headers['content-type']).toBe('application/json');
    }
  });

  it('stand-in: register sender takes a legal entity id given as text and refuses an unusable one', async () => {
    main.answer = (req, res, seen) =>
      json(200, seen.path.endsWith('/peppol_identifiers') ? {} : { id: '88' })(req, res, seen);
    expect(await adapter().registerSender(sender)).toEqual({ providerRef: '88' });
    expect(main.requests).toHaveLength(2);

    for (const body of [{}, { id: 'abc' }, { id: 0 }, { id: -3 }, { id: 1.5 }, [], 'x']) {
      main.requests.length = 0;
      main.answer = json(200, body);
      const error = await failure(() => adapter().registerSender(sender));
      expect(error.code, JSON.stringify(body)).toBe('bad_answer');
      expect(main.requests).toHaveLength(1);
    }
  });

  it('stand-in: register sender deletes the new entity once when the identifier call fails', async () => {
    for (const [status, code, transient] of [
      [422, 'refused', false],
      [500, 'unavailable', true],
      [401, 'unauthorized', false],
      [429, 'rate_limited', true],
    ] as const) {
      main.requests.length = 0;
      main.answer = (req, res, seen) => {
        if (seen.path === '/api/v2/legal_entities') return json(200, { id: 4711 })(req, res, seen);
        if (seen.method === 'DELETE') return json(500, { code: 'DELETE_FAILED' })(req, res, seen);
        return json(status, { code: 'NO' })(req, res, seen);
      };
      const error = await failure(() => adapter().registerSender(sender));
      expect(error.code).toBe(code);
      expect(error.transient).toBe(transient);
      expect(error.message).toContain('/legal_entities/4711/peppol_identifiers');
      expect(main.requests.map((r) => `${r.method} ${r.path}`)).toEqual([
        'POST /api/v2/legal_entities',
        'POST /api/v2/legal_entities/4711/peppol_identifiers',
        'DELETE /api/v2/legal_entities/4711',
      ]);
      expect(main.requests[2]?.headers.authorization).toBe(`Bearer ${KEY}`);
    }
  });

  it('stand-in: register sender deletes the new entity when the identifier answer is not JSON', async () => {
    main.answer = (req, res, seen) => {
      if (seen.path === '/api/v2/legal_entities') return json(200, { id: 4711 })(req, res, seen);
      if (seen.method === 'DELETE') return json(204, {})(req, res, seen);
      res.writeHead(200);
      res.end('<html>no</html>');
    };
    const error = await failure(() => adapter().registerSender(sender));
    expect(error.code).toBe('bad_answer');
    expect(main.requests.filter((r) => r.method === 'DELETE')).toHaveLength(1);
    expect(main.requests).toHaveLength(3);
  });

  it('stand-in: register sender with an unknown scheme makes no request', async () => {
    const error = await failure(() =>
      adapter().registerSender({ ...sender, peppolId: '0009:123' }),
    );
    expect(error.code).toBe('invalid_participant');
    expect(main.requests).toHaveLength(0);
  });

  it('stand-in: lookup maps reachable and unreachable answers', async () => {
    const answers: Record<string, string> = { invoice: 'OK', creditnote: 'OK' };
    main.answer = (req, res, seen) => {
      const types = (seen.json as { documentTypes: string[] }).documentTypes;
      return json(200, { code: answers[types[0] as string] })(req, res, seen);
    };
    expect(await adapter().lookup('0007:5560360793')).toEqual({
      reachable: true,
      documentTypes: ['invoice', 'credit_note'],
    });
    expect(main.requests).toHaveLength(2);
    expect(main.requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'POST /api/v2/discovery/receives',
      'POST /api/v2/discovery/receives',
    ]);
    expect(main.requests.map((r) => r.json)).toEqual([
      {
        documentTypes: ['invoice'],
        network: 'peppol',
        metaScheme: 'iso6523-actorid-upis',
        scheme: 'SE:ORGNR',
        identifier: '5560360793',
      },
      {
        documentTypes: ['creditnote'],
        network: 'peppol',
        metaScheme: 'iso6523-actorid-upis',
        scheme: 'SE:ORGNR',
        identifier: '5560360793',
      },
    ]);
    for (const r of main.requests) expect(r.headers.authorization).toBe(`Bearer ${KEY}`);

    for (const [invoice, credit, expected] of [
      ['OK', 'NOK', ['invoice']],
      ['NOK', 'OK', ['credit_note']],
      ['NOK', 'NOK', []],
    ] as const) {
      main.requests.length = 0;
      answers.invoice = invoice;
      answers.creditnote = credit;
      expect(await adapter().lookup('0088:7300010000001')).toEqual({
        reachable: expected.length > 0,
        documentTypes: expected,
      });
      expect(main.requests).toHaveLength(2);
    }
  });

  it('stand-in: lookup of an answer without OK or NOK is bad_answer', async () => {
    for (const body of [{}, { code: 'MAYBE' }, [], { code: 1 }]) {
      main.requests.length = 0;
      main.answer = json(200, body);
      expect((await failure(() => adapter().lookup('0007:5560360793'))).code).toBe('bad_answer');
      expect(main.requests).toHaveLength(1);
    }
  });

  it('stand-in: scheme sends each supported code with its Storecove name', async () => {
    const names: [string, string][] = [
      ['0007', 'SE:ORGNR'],
      ['0088', 'GLN'],
      ['0192', 'NO:ORG'],
      ['9955', 'SE:VAT'],
      ['0208', 'BE:EN'],
    ];
    main.answer = json(200, { code: 'OK', guid: GUID, id: 4711 });
    for (const [code, name] of names) {
      main.requests.length = 0;
      await adapter().lookup(`${code}:12345678`);
      expect(main.requests).toHaveLength(2);
      for (const r of main.requests) {
        expect(r.json).toMatchObject({ scheme: name, identifier: '12345678' });
      }
      main.requests.length = 0;
      await sendNow(adapter(), { receiverId: `${code}:12345678` });
      expect(main.requests).toHaveLength(1);
      expect(main.requests[0]?.json).toMatchObject({
        routing: { eIdentifiers: [{ scheme: name, id: '12345678' }], emails: [] },
      });
      main.requests.length = 0;
      await adapter().registerSender({ ...sender, peppolId: `${code}:12345678` });
      expect(main.requests).toHaveLength(2);
      expect(main.requests[1]?.json).toMatchObject({ scheme: name, identifier: '12345678' });
    }
  });

  it('stand-in: scheme with an unknown code is invalid_participant and makes no request', async () => {
    for (const code of ['0009', '0151', '9999', '0000']) {
      const a = adapter();
      const results = await Promise.all([
        failure(() => a.lookup(`${code}:123`)),
        failure(() => sendNow(a, { receiverId: `${code}:123` })),
        failure(() => a.registerSender({ ...sender, peppolId: `${code}:123` })),
      ]);
      for (const error of results) {
        expect(error.code).toBe('invalid_participant');
        expect(error.transient).toBe(false);
      }
    }
    expect((await failure(() => adapter().lookup('SE:ORGNR:1'))).code).toBe('invalid_participant');
    expect(main.requests).toHaveLength(0);
    expect(other.requests).toHaveLength(0);
  });

  it('stand-in: send posts the UBL, routed to the receiver, for the legal entity of the providerRef', async () => {
    main.answer = json(200, { guid: GUID });
    // A view into a larger buffer: only its own bytes may be sent.
    const backing = new Uint8Array(64).fill(0xff);
    const bytes = Uint8Array.from([0x3c, 0x49, 0x00, 0xc3, 0xa5, 0xff, 0x80, 0x0a, 0x3e]);
    backing.set(bytes, 10);
    const view = backing.subarray(10, 10 + bytes.length);
    expect(await sendNow(adapter(), { ubl: view })).toEqual({ providerId: GUID });
    expect(main.requests).toHaveLength(1);
    const r = main.requests[0] as Recorded;
    expect(r.method).toBe('POST');
    expect(r.path).toBe('/api/v2/document_submissions');
    expect(r.headers.authorization).toBe(`Bearer ${KEY}`);
    const body = r.json as {
      legalEntityId: unknown;
      idempotencyGuid: string;
      routing: unknown;
      document: { documentType: string; rawDocumentData: Record<string, unknown> };
    };
    expect(body.legalEntityId).toBe(4711);
    expect(body.routing).toEqual({
      eIdentifiers: [{ scheme: 'GLN', id: '7300010000001' }],
      emails: [],
    });
    expect(body.document.documentType).toBe('invoice');
    const raw = body.document.rawDocumentData;
    expect(new Uint8Array(Buffer.from(raw.document as string, 'base64'))).toEqual(bytes);
    expect(raw.parse).toBe(false);
    expect(raw.processId).toBe('urn:fdc:peppol.eu:2017:poacc:billing:01:1.0');
    expect(raw.documentTypeId).toContain('Invoice-2::Invoice##');

    main.requests.length = 0;
    await sendNow(adapter(), { documentType: 'credit_note' });
    const credit = main.requests[0]?.json as typeof body;
    expect(credit.document.documentType).toBe('invoice');
    expect(credit.document.rawDocumentData.documentTypeId).toContain('CreditNote-2::CreditNote##');
  });

  it('stand-in: send keeps the idempotencyGuid per (providerRef, key) and separates providerRefs', async () => {
    main.answer = json(200, { guid: GUID });
    const guids = async (over: Partial<Parameters<EInvoiceAdapter['send']>[0]>) => {
      main.requests.length = 0;
      await sendNow(adapter(), over);
      expect(main.requests).toHaveLength(1);
      return ((main.requests[0] as Recorded).json as { idempotencyGuid: string }).idempotencyGuid;
    };
    const a = await guids({});
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(a).toHaveLength(36);
    expect(await guids({})).toBe(a);
    expect(await guids({ receiverId: '0007:5560360793', documentType: 'credit_note' })).toBe(a);
    expect(await guids({ providerRef: '4712' })).not.toBe(a);
    expect(await guids({ idempotencyKey: 'inv-2' })).not.toBe(a);
    // The separator keeps ("1", "23-x") and ("12", "3-x") apart.
    expect(await guids({ providerRef: '1', idempotencyKey: '23-x' })).not.toBe(
      await guids({ providerRef: '12', idempotencyKey: '3-x' }),
    );
  });

  it('stand-in: send with a providerRef that is no legal entity id, or no UBL, makes no request', async () => {
    for (const over of [
      { providerRef: 'FIXREF-le1' },
      { providerRef: '../x' },
      { providerRef: '0' },
      { providerRef: '' },
      { idempotencyKey: '' },
      { ubl: new Uint8Array() },
      { documentType: 'order' as unknown as 'invoice' },
    ]) {
      const error = await failure(() => sendNow(adapter(), over));
      expect(error.code).toBe('refused');
    }
    expect(main.requests).toHaveLength(0);
  });

  it('stand-in: send without a submission guid in the answer is bad_answer', async () => {
    for (const body of [{}, { guid: 5 }, { guid: '../../x' }, { guid: '' }, []]) {
      main.requests.length = 0;
      main.answer = json(200, body);
      expect((await failure(() => sendNow(adapter()))).code).toBe('bad_answer');
      expect(main.requests).toHaveLength(1);
    }
  });

  it('stand-in: send never returns a submission guid that holds the key (an echo)', async () => {
    for (const guid of [KEY, `x-${KEY}-y`]) {
      main.requests.length = 0;
      main.answer = json(200, { guid });
      const error = await failure(() => sendNow(adapter()));
      expect(error.code).toBe('bad_answer');
      expect(error.transient).toBe(false);
      expectNoKey(error);
      expect(main.requests).toHaveLength(1);
    }
    // A guid that is only a part of the key is an ordinary id.
    main.requests.length = 0;
    main.answer = json(200, { guid: '7f3a9c41' });
    expect(await sendNow(adapter())).toEqual({ providerId: '7f3a9c41' });
    expect(main.requests).toHaveLength(1);
    expect(other.requests).toHaveLength(0);
  });

  it('stand-in: status maps each provider state', async () => {
    const cases: [unknown, { state: string; detail?: string; at?: string }][] = [
      [{ status: 'delivered' }, { state: 'delivered' }],
      [{ status: ' Transmitted ' }, { state: 'delivered' }],
      [{ status: 'success' }, { state: 'delivered' }],
      [
        {
          status: 'processing',
          actions: [
            { transmission_result: 'accepted', transmission_datetime: '2026-12-08T09:00:00+01:00' },
          ],
        },
        { state: 'delivered', at: '2026-12-08T08:00:00.000Z' },
      ],
      [
        { actions: [{ transmission_result: 'accepted', transmission_datetime: 'garbage' }] },
        { state: 'delivered' },
      ],
      [{ status: 'failed' }, { state: 'failed', detail: 'failed' }],
      [{ status: 'REJECTED' }, { state: 'failed', detail: 'rejected' }],
      [{ status: 'undeliverable' }, { state: 'failed', detail: 'undeliverable' }],
      [
        { actions: [{ transmission_result: 'unknown' }, { transmission_result: 'send_error' }] },
        { state: 'failed', detail: 'send_error' },
      ],
      [{ actions: [{ transmission_result: 'rejected' }] }, { state: 'failed', detail: 'rejected' }],
      [{ status: 'queued' }, { state: 'pending' }],
      [
        { status: 'processing', actions: [{ transmission_result: 'unknown' }] },
        { state: 'pending' },
      ],
      [{ actions: [] }, { state: 'pending' }],
    ];
    for (const [body, expected] of cases) {
      main.requests.length = 0;
      main.answer = json(200, body);
      expect(await adapter().status(GUID), JSON.stringify(body)).toEqual(expected);
      expect(main.requests).toHaveLength(1);
      const r = main.requests[0] as Recorded;
      expect(r.method).toBe('GET');
      expect(r.path).toBe(`/api/v2/document_submissions/${GUID}/evidence/sending`);
      expect(r.headers.authorization).toBe(`Bearer ${KEY}`);
      expect(r.body).toBe('');
    }
  });

  it('stand-in: status of an unreadable answer is bad_answer and of a malformed id makes no request', async () => {
    for (const body of [{}, [], 'x', { other: 1 }]) {
      main.requests.length = 0;
      main.answer = json(200, body);
      expect((await failure(() => adapter().status(GUID))).code).toBe('bad_answer');
      expect(main.requests).toHaveLength(1);
    }
    main.requests.length = 0;
    for (const id of ['', '../secrets', 'a/b', 'a?b=1', 'x y']) {
      expect((await failure(() => adapter().status(id))).code).toBe('not_found');
    }
    expect(main.requests).toHaveLength(0);
  });

  it('stand-in: invalid answers 400 and 422 are refused, 404 is not_found, none transient', async () => {
    for (const [status, code] of [
      [400, 'refused'],
      [422, 'refused'],
      [409, 'refused'],
      [404, 'not_found'],
    ] as const) {
      for (const [name, run] of operations) {
        main.requests.length = 0;
        main.answer = json(status, { code: 'SOME_CODE', message: 'long text that is not shown' });
        const error = await failure(() => run(adapter()));
        expect(error.code, `${status} ${name}`).toBe(code);
        expect(error.transient).toBe(false);
        expect(error.message).toContain(`HTTP ${status}`);
        expect(error.message).toContain('provider code SOME_CODE');
        expect(error.message).not.toContain('long text');
        expect(main.requests.length).toBeGreaterThanOrEqual(1);
        expect(main.requests.length).toBeLessThanOrEqual(2);
      }
    }
  });

  it('stand-in: invalid 2xx bodies that are not the expected JSON are bad_answer', async () => {
    const bodies: [number, string | undefined][] = [
      [200, '<html>maintenance</html>'],
      [200, ''],
      [200, '{"id":'],
      [204, undefined],
    ];
    for (const [status, text] of bodies) {
      for (const [name, run] of operations) {
        main.requests.length = 0;
        main.answer = (_req, res) => {
          res.writeHead(status, { 'content-type': 'text/html' });
          res.end(text);
        };
        const error = await failure(() => run(adapter()));
        expect(error.code, `${status} ${name}`).toBe('bad_answer');
        expect(error.transient).toBe(false);
        expect(main.requests).toHaveLength(1);
      }
    }
  });

  it('stand-in: invalid provider codes of an odd shape are left out of the message', async () => {
    for (const code of ['has space', 'x'.repeat(65), '<script>', 'a\nb', '']) {
      main.answer = json(400, [{ code, message: code }]);
      const error = await failure(() => adapter().lookup('0007:5560360793'));
      expect(error.code).toBe('refused');
      expect(error.message).not.toContain('provider code');
      expect(error.message).not.toContain('script');
    }
    main.answer = json(400, [{ code: 'VALIDATION_ERROR' }]);
    expect((await failure(() => adapter().lookup('0007:5560360793'))).message).toContain(
      'provider code VALIDATION_ERROR',
    );
    // A provider code that is the key itself (an echo) is never put into the message.
    main.answer = json(400, { code: KEY });
    const echoed = await failure(() => adapter().lookup('0007:5560360793'));
    expect(echoed.code).toBe('refused');
    expectNoKey(echoed);
  });

  it('stand-in: timeout when there is no answer at all', async () => {
    main.answer = () => {};
    for (const [name, run] of operations) {
      main.requests.length = 0;
      const started = Date.now();
      const error = await failure(() => run(adapter()));
      const elapsed = Date.now() - started;
      expect(error.code, name).toBe('timeout');
      expect(error.transient).toBe(true);
      expect(elapsed).toBeLessThan(BOUND_MS);
      expect(main.requests).toHaveLength(1);
    }
    expect(other.requests).toHaveLength(0);
  });

  it('stand-in: timeout when the body stalls or trickles past the bound', async () => {
    main.answer = (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"code":"O');
    };
    let started = Date.now();
    let error = await failure(() => adapter().lookup('0007:5560360793'));
    expect(error.code).toBe('timeout');
    expect(error.transient).toBe(true);
    expect(Date.now() - started).toBeLessThan(BOUND_MS);
    expect(main.requests).toHaveLength(1);

    main.requests.length = 0;
    main.answer = (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      const tick = setInterval(() => res.write(' '), 50);
      res.on('close', () => clearInterval(tick));
    };
    started = Date.now();
    error = await failure(() => adapter().status(GUID));
    expect(error.code).toBe('timeout');
    expect(Date.now() - started).toBeLessThan(BOUND_MS);
    expect(main.requests).toHaveLength(1);
  });

  it('stand-in: 5xx answers and a closed port are unavailable and transient, 429 is rate_limited', async () => {
    for (const status of [500, 502, 503]) {
      for (const [name, run] of operations) {
        main.requests.length = 0;
        main.answer = json(status, { code: 'UPSTREAM' });
        const error = await failure(() => run(adapter()));
        expect(error.code, `${status} ${name}`).toBe('unavailable');
        expect(error.transient).toBe(true);
        expect(error.message).toContain(`HTTP ${status}`);
        expect(main.requests).toHaveLength(1);
      }
    }
    for (const [name, run] of operations) {
      main.requests.length = 0;
      main.answer = (_req, res) => {
        res.writeHead(429, { 'retry-after': '30' });
        res.end('slow down');
      };
      const error = await failure(() => run(adapter()));
      expect(error.code, name).toBe('rate_limited');
      expect(error.transient).toBe(true);
      expect(main.requests).toHaveLength(1);
    }
    const dead = await standIn();
    const closed = dead.base;
    await stop(dead);
    for (const [name, run] of operations) {
      const error = await failure(() => run(adapterAt(closed)));
      expect(error.code, name).toBe('unavailable');
      expect(error.transient).toBe(true);
      expectNoKey(error);
    }
    expect(dead.requests).toHaveLength(0);
  });

  it('stand-in: redirect to another host is redirect_refused and the other host sees no request', async () => {
    for (const status of [302, 307]) {
      for (const [name, run] of operations) {
        main.requests.length = 0;
        main.answer = (_req, res) => {
          res.writeHead(status, { location: `${other.base}/api/v2/stolen` });
          res.end();
        };
        const error = await failure(() => run(adapter()));
        expect(error.code, `${status} ${name}`).toBe('redirect_refused');
        expect(error.transient).toBe(false);
        expect(main.requests).toHaveLength(1);
        expect(other.requests).toHaveLength(0);
        expectNoKey(error);
      }
    }
    expect(other.requests).toHaveLength(0);
  });

  it('stand-in: oversized answer over 1 MB is too_large with and without content-length', async () => {
    const big = Buffer.alloc(EINVOICE_MAX_BYTES + 1, 0x20);
    const withLength: Answer = (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json', 'content-length': big.length });
      res.end(big);
    };
    const withoutLength: Answer = (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      for (let at = 0; at < big.length; at += 16 * 1024)
        res.write(big.subarray(at, at + 16 * 1024));
      res.end();
    };
    for (const answer of [withLength, withoutLength]) {
      for (const [name, run] of operations) {
        main.requests.length = 0;
        main.answer = answer;
        const error = await failure(() => run(adapter({ timeoutMs: 5000 })));
        expect(error.code, name).toBe('too_large');
        expect(error.transient).toBe(false);
        expect(main.requests).toHaveLength(1);
      }
    }
    // The limit is on the body: exactly 1 MiB of JSON is still read.
    const exact = Buffer.alloc(EINVOICE_MAX_BYTES, 0x20);
    exact.write('{"guid":"abc"}', 0);
    main.requests.length = 0;
    main.answer = (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(exact);
    };
    expect(await sendNow(adapter({ timeoutMs: 5000 }))).toEqual({ providerId: 'abc' });
    expect(main.requests).toHaveLength(1);
  });

  it('stand-in: 401 without the key — 401 and 403 are unauthorized and nothing shows the key', async () => {
    for (const status of [401, 403]) {
      for (const [name, run] of operations) {
        main.requests.length = 0;
        main.answer = (req, res, seen) =>
          json(status, {
            code: KEY,
            error: `invalid key ${KEY}`,
            authorization: req.headers.authorization,
            echoed: seen.headers,
          })(req, res, seen);
        const error = await failure(() => run(adapter()));
        expect(error.code, `${status} ${name}`).toBe('unauthorized');
        expect(error.transient).toBe(false);
        expect(error.message).toContain(`HTTP ${status}`);
        expect(error.message).not.toContain('Bearer');
        expectNoKey(error);
        // The key did go out, in the one header, to the configured host only.
        expect(main.requests[0]?.headers.authorization).toBe(`Bearer ${KEY}`);
        expect(main.requests).toHaveLength(1);
      }
    }
    // The same with a plain text echo.
    main.answer = (req, res) => {
      res.writeHead(401, { 'content-type': 'text/plain' });
      res.end(`Authorization: ${req.headers.authorization}`);
    };
    const error = await failure(() => adapter().lookup('0007:5560360793'));
    expect(error.code).toBe('unauthorized');
    expectNoKey(error);
    expect(other.requests).toHaveLength(0);
  });

  it('stand-in: fetch error without the key — an error of fetch carrying the key is unavailable and clean', async () => {
    const throwing: typeof fetch = () =>
      Promise.reject(
        new TypeError(`fetch failed: bad header Bearer ${KEY} in request`, {
          cause: new Error(`inner ${KEY}`),
        }),
      );
    const throwingSync: typeof fetch = () => {
      throw new TypeError(`bad header authorization: Bearer ${KEY}`);
    };
    const calls: unknown[] = [];
    const observing: typeof fetch = (input, init) => {
      calls.push([String(input), init?.headers]);
      return throwing(input, init);
    };
    for (const f of [throwing, throwingSync, observing]) {
      for (const [name, run] of operations) {
        const a = adapter({ fetch: f });
        const error = await failure(() => run(a));
        expect(error.code, name).toBe('unavailable');
        expect(error.transient).toBe(true);
        expectNoKey(error);
        for (const text of [inspect(a, { depth: 5 }), String(a), JSON.stringify(a)]) {
          expect(text).not.toContain(KEY);
        }
      }
    }
    expect(calls.length).toBeGreaterThan(0);
    // A rejected register leaves nothing behind: no request reached the stand-in.
    expect(main.requests).toHaveLength(0);
    expect(other.requests).toHaveLength(0);
  });
});
