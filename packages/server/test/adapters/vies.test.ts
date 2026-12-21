import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  VIES_DEFAULT_MAX_BYTES,
  VIES_DEFAULT_TIMEOUT_MS,
  VIES_DEFAULT_URL,
  type ViesAnswer,
  type ViesQuery,
  viesAdapter,
} from '../../src/adapters/vies.js';

const NOW = new Date('2026-12-09T10:20:30.000Z');
const now = () => NOW;
const noFetch: typeof fetch = () => {
  throw new Error('the fixture must not call fetch');
};
const fixture = () => {
  const adapter = viesAdapter({ VIES_SOURCE: 'fixture' }, { now, fetch: noFetch });
  if (!adapter) throw new Error('no adapter');
  return adapter;
};

describe('vies adapter source', () => {
  it('source: the default is vies unless APP_ENV is development or test', () => {
    for (const APP_ENV of [undefined, '', 'staging', 'production']) {
      expect(viesAdapter({ APP_ENV })?.source, String(APP_ENV)).toBe('vies');
    }
    for (const APP_ENV of ['development', 'test', ' Test ']) {
      expect(viesAdapter({ APP_ENV })?.source, APP_ENV).toBe('fixture');
    }
    expect(viesAdapter({ VIES_SOURCE: '  ', APP_ENV: 'test' })?.source).toBe('fixture');
  });

  it('source: VIES_SOURCE chooses the adapter, off gives null', () => {
    expect(viesAdapter({ VIES_SOURCE: 'vies', APP_ENV: 'test' })?.source).toBe('vies');
    expect(viesAdapter({ VIES_SOURCE: 'fixture', APP_ENV: 'production' })?.source).toBe('fixture');
    expect(viesAdapter({ VIES_SOURCE: 'off', APP_ENV: 'production' })).toBeNull();
  });

  it('source: an unknown VIES_SOURCE throws and names the allowed values', () => {
    expect(() => viesAdapter({ VIES_SOURCE: 'soap' })).toThrow(/vies, fixture, off/);
    expect(() => viesAdapter({ VIES_SOURCE: 'VIES' })).toThrow(/vies, fixture, off/);
  });

  it('source: VIES_URL needs https, no user info, http only to loopback', () => {
    const env = (VIES_URL: string) => ({ VIES_SOURCE: 'vies', VIES_URL });
    expect(() => viesAdapter(env('https://user:pw@vies.example/check'))).toThrow(/user info/);
    expect(() => viesAdapter(env('https://user@vies.example/check'))).toThrow(/user info/);
    expect(() => viesAdapter(env('ftp://vies.example/check'))).toThrow(/https/);
    expect(() => viesAdapter(env('http://vies.example/check'))).toThrow(/https/);
    expect(() => viesAdapter(env('http://10.0.0.1/check'))).toThrow(/https/);
    expect(() => viesAdapter(env('not a url'))).toThrow(/VIES_URL/);
    expect(viesAdapter(env('http://127.0.0.1:4010/check'))?.source).toBe('vies');
    expect(viesAdapter(env('http://localhost:4010/check'))?.source).toBe('vies');
    expect(viesAdapter(env('http://[::1]:4010/check'))?.source).toBe('vies');
    expect(viesAdapter(env('https://vies.example/check'))?.source).toBe('vies');
  });

  it('source: the defaults are the Commission URL, 8 seconds and 1 MiB', () => {
    expect(VIES_DEFAULT_URL).toBe(
      'https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number',
    );
    expect(VIES_DEFAULT_TIMEOUT_MS).toBe(8_000);
    expect(VIES_DEFAULT_MAX_BYTES).toBe(1024 * 1024);
  });
});

describe('vies adapter fixture', () => {
  it('fixture: an even last digit is valid with a name and request identifier', async () => {
    expect(await fixture().check({ country: 'DE', number: '123456788' })).toEqual({
      status: 'valid',
      name: 'Fixture DE 123456788',
      requestIdentifier: 'FIX-123456788',
      checkedAt: '2026-12-09T10:20:30.000Z',
    });
  });

  it('fixture: an odd last digit or a letter last is invalid', async () => {
    for (const number of ['123456789', 'ATU1234567X', '12345']) {
      expect(await fixture().check({ country: 'DE', number }), number).toEqual({
        status: 'invalid',
        requestIdentifier: `FIX-${number}`,
        checkedAt: '2026-12-09T10:20:30.000Z',
      });
    }
  });

  it('fixture: a number starting with 000 is unavailable', async () => {
    expect(await fixture().check({ country: 'DE', number: '000123456' })).toEqual({
      status: 'unavailable',
      checkedAt: '2026-12-09T10:20:30.000Z',
      detail: 'fixture',
    });
  });

  it('fixture: Greece is sent as EL whether GR or EL is given', async () => {
    for (const country of ['GR', 'EL', ' gr ']) {
      for (const number of ['123456782', 'EL123456782', 'GR123456782']) {
        const answer = await fixture().check({ country, number });
        expect(answer.status, `${country} ${number}`).toBe('valid');
        expect(answer.name, `${country} ${number}`).toBe('Fixture EL 123456782');
      }
    }
  });

  it('fixture: the prefix of the country and spaces are stripped, case is ignored', async () => {
    const answer = await fixture().check({ country: ' de ', number: ' de 123 456 788 ' });
    expect(answer.name).toBe('Fixture DE 123456788');
    expect(answer.requestIdentifier).toBe('FIX-123456788');
    // another country's letters are not a prefix: they stay in the number
    expect((await fixture().check({ country: 'DE', number: 'FR123456788' })).name).toBe(
      'Fixture DE FR123456788',
    );
  });

  it('fixture: a Swedish number (ending in 01) is never valid', async () => {
    const answer = await fixture().check({ country: 'SE', number: 'SE556677889901' });
    expect(answer.status).toBe('invalid');
  });

  it('fixture: a bad country or number is a RangeError, also for the requester', async () => {
    const bad = [
      { country: 'D', number: '123456788' },
      { country: 'DEU', number: '123456788' },
      { country: 'D1', number: '123456788' },
      { country: '', number: '123456788' },
      { country: 'DE', number: '' },
      { country: 'DE', number: 'DE1' },
      { country: 'DE', number: '1' },
      { country: 'DE', number: '123456789012345' },
      { country: 'DE', number: '12345-678' },
      { country: 'DE', number: '12345/678' },
    ];
    for (const q of bad) {
      await expect(fixture().check(q), JSON.stringify(q)).rejects.toBeInstanceOf(RangeError);
    }
    const ok = { country: 'DE', number: '123456788' };
    await expect(
      fixture().check({ ...ok, requester: { country: 'SWE', number: '556677889901' } }),
    ).rejects.toBeInstanceOf(RangeError);
    await expect(
      fixture().check({ ...ok, requester: { country: 'SE', number: '!' } }),
    ).rejects.toBeInstanceOf(RangeError);
    expect(
      (await fixture().check({ ...ok, requester: { country: 'SE', number: 'SE556677889901' } }))
        .status,
    ).toBe('valid');
  });

  it('fixture: never calls the fetch it is given, whatever its environment', async () => {
    const adapter = viesAdapter(
      { APP_ENV: 'test', VIES_URL: 'https://vies.example/check' },
      { fetch: noFetch, now },
    );
    expect(adapter?.source).toBe('fixture');
    await expect(adapter?.check({ country: 'FR', number: '12345678902' })).resolves.toMatchObject({
      status: 'valid',
    });
  });
});

// The live source against local HTTP stand-ins on 127.0.0.1 (autobuild/steps/T15VS03.md): every
// failure of VIES is `unavailable`, never `invalid` (design part 15, D13).

type Recorded = {
  method: string;
  path: string;
  headers: IncomingMessage['headers'];
  body: string;
  json: Record<string, string>;
};
type Answer = (req: IncomingMessage, res: ServerResponse, seen: Recorded) => void;

interface StandIn {
  server: Server;
  base: string;
  requests: Recorded[];
  answer: Answer;
}

/** Answers like VIES: the request's country and number echoed, a name and address. */
const echoValid: Answer = (_req, res, seen) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(
    JSON.stringify({
      countryCode: seen.json.countryCode,
      vatNumber: seen.json.vatNumber,
      requestDate: '2026-12-09T10:20:29.000Z',
      valid: true,
      requestIdentifier: 'WAPIAAAAABCD1234',
      name: 'ACME GMBH',
      address: 'MAIN STREET 1\n10115 BERLIN',
    }),
  );
};

/** A JSON answer with VIES's echo fields and the given extra fields. */
const json =
  (status: number, extra: Record<string, unknown>): Answer =>
  (_req, res, seen) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        countryCode: seen.json.countryCode,
        vatNumber: seen.json.vatNumber,
        ...extra,
      }),
    );
  };

async function standIn(): Promise<StandIn> {
  const self: StandIn = {
    server: undefined as unknown as Server,
    base: '',
    requests: [],
    answer: echoValid,
  };
  self.server = createServer((req, res) => {
    res.on('error', () => {});
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      let parsed: Record<string, string> = {};
      try {
        parsed = JSON.parse(body) as Record<string, string>;
      } catch {
        // a body that is not JSON stays `{}`; the request tests would fail on it
      }
      const seen: Recorded = {
        method: req.method ?? '',
        path: req.url ?? '',
        headers: req.headers,
        body,
        json: parsed,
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

describe('vies adapter live source against a local stand-in', () => {
  const TIMEOUT_MS = 500;
  const MAX_BYTES = 2000;
  const PATH = '/check-vat-number';
  const DE: ViesQuery = { country: 'DE', number: '123456788' };
  let main: StandIn;
  let other: StandIn;

  const live = (opts: { timeoutMs?: number; maxBytes?: number } = {}, base = main.base) => {
    const adapter = viesAdapter(
      { VIES_SOURCE: 'vies', VIES_URL: `${base}${PATH}` },
      { timeoutMs: TIMEOUT_MS, maxBytes: MAX_BYTES, ...opts, now },
    );
    if (!adapter) throw new Error('no adapter');
    return adapter;
  };

  /** The answer, and how long the check took; fails when `check` throws. */
  async function timed(q: ViesQuery = DE, opts?: { timeoutMs?: number; maxBytes?: number }) {
    const started = Date.now();
    const answer: ViesAnswer = await live(opts).check(q);
    return { answer, elapsed: Date.now() - started };
  }
  const unavailable = (detail: string): ViesAnswer => ({
    status: 'unavailable',
    checkedAt: NOW.toISOString(),
    detail,
  });

  beforeAll(async () => {
    main = await standIn();
    other = await standIn();
  });
  afterAll(async () => {
    await stop(main);
    await stop(other);
  });
  beforeEach(() => {
    main.requests.length = 0;
    other.requests.length = 0;
    main.answer = echoValid;
    other.answer = echoValid;
  });

  it('stand-in: request is one JSON POST to the path of VIES_URL with the cleaned body', async () => {
    const answer = await live().check({ country: ' de ', number: ' de 123 456 788 ' });
    expect(answer.status).toBe('valid');
    expect(main.requests).toHaveLength(1);
    expect(other.requests).toHaveLength(0);
    const seen = main.requests[0];
    expect(seen?.method).toBe('POST');
    expect(seen?.path).toBe(PATH);
    expect(seen?.headers['content-type']).toBe('application/json');
    expect(JSON.parse(seen?.body ?? '')).toEqual({ countryCode: 'DE', vatNumber: '123456788' });
  });

  it('stand-in: request with a requester adds requesterMemberStateCode and requesterNumber', async () => {
    const answer = await live().check({
      ...DE,
      requester: { country: 'se', number: 'SE 5566 7788 9901' },
    });
    expect(answer.status).toBe('valid');
    expect(main.requests).toHaveLength(1);
    expect(main.requests[0]?.path).toBe(PATH);
    expect(main.requests[0]?.json).toEqual({
      countryCode: 'DE',
      vatNumber: '123456788',
      requesterMemberStateCode: 'SE',
      requesterNumber: '556677889901',
    });
  });

  it('stand-in: request sends GR and EL both as EL, for the requester too', async () => {
    let sent = 0;
    for (const country of ['GR', 'EL', ' gr ']) {
      for (const number of ['123456782', 'EL123456782', 'GR123456782']) {
        await live().check({ country, number, requester: { country, number } });
        sent += 1;
        expect(main.requests, `${country} ${number}`).toHaveLength(sent);
        expect(main.requests[sent - 1]?.json, `${country} ${number}`).toEqual({
          countryCode: 'EL',
          vatNumber: '123456782',
          requesterMemberStateCode: 'EL',
          requesterNumber: '123456782',
        });
      }
    }
    expect(other.requests).toHaveLength(0);
  });

  it('stand-in: request is not sent for a malformed number (RangeError before the network)', async () => {
    await expect(live().check({ country: 'DE', number: '!' })).rejects.toBeInstanceOf(RangeError);
    await expect(
      live().check({ ...DE, requester: { country: 'SWE', number: '1234' } }),
    ).rejects.toBeInstanceOf(RangeError);
    expect(main.requests).toHaveLength(0);
  });

  it('stand-in: valid reads name, address and request identifier, checkedAt from the clock', async () => {
    const answer = await live().check(DE);
    expect(answer).toEqual({
      status: 'valid',
      name: 'ACME GMBH',
      address: 'MAIN STREET 1\n10115 BERLIN',
      requestIdentifier: 'WAPIAAAAABCD1234',
      checkedAt: '2026-12-09T10:20:30.000Z',
    });
    expect(main.requests).toHaveLength(1);
    // the stand-in echoes what it was asked, as VIES does
    expect(main.requests[0]?.json).toMatchObject({ countryCode: 'DE', vatNumber: '123456788' });
  });

  it('stand-in: valid drops --- and empty name, address and identifier', async () => {
    main.answer = json(200, { valid: true, name: '---', address: '', requestIdentifier: '  ' });
    expect(await live().check(DE)).toEqual({
      status: 'valid',
      checkedAt: '2026-12-09T10:20:30.000Z',
    });
    main.answer = json(200, {
      valid: true,
      name: ' A B ',
      address: '---',
      requestIdentifier: '---',
    });
    expect(await live().check(DE)).toEqual({
      status: 'valid',
      name: 'A B',
      checkedAt: '2026-12-09T10:20:30.000Z',
    });
    main.answer = json(200, { valid: true, name: 7, address: null });
    expect(await live().check(DE)).toEqual({
      status: 'valid',
      checkedAt: '2026-12-09T10:20:30.000Z',
    });
    expect(main.requests).toHaveLength(3);
  });

  it('stand-in: invalid is valid false without an error marker', async () => {
    main.answer = json(200, {
      valid: false,
      name: '---',
      address: '---',
      requestIdentifier: 'WAPIAAAAAINV1',
    });
    expect(await live().check(DE)).toEqual({
      status: 'invalid',
      requestIdentifier: 'WAPIAAAAAINV1',
      checkedAt: '2026-12-09T10:20:30.000Z',
    });
    expect(main.requests).toHaveLength(1);
    // the explicit user error values of a plain answer are no error either
    main.answer = json(200, { valid: false, userError: 'INVALID', errorWrappers: [] });
    expect((await live().check(DE)).status).toBe('invalid');
    main.answer = json(200, { valid: true, userError: 'VALID', actionSucceed: true });
    expect((await live().check(DE)).status).toBe('valid');
    expect(main.requests).toHaveLength(3);
  });

  it('stand-in: member-state error valid false with userError MS_UNAVAILABLE is unavailable', async () => {
    main.answer = json(200, { valid: false, userError: 'MS_UNAVAILABLE' });
    expect(await live().check(DE)).toEqual(unavailable('MS_UNAVAILABLE'));
    expect(main.requests).toHaveLength(1);
  });

  it('stand-in: member-state error actionSucceed false with errorWrappers is unavailable', async () => {
    main.answer = json(200, {
      actionSucceed: false,
      errorWrappers: [{ error: 'MS_MAX_CONCURRENT_REQ', message: 'busy' }],
    });
    expect(await live().check(DE)).toEqual(unavailable('MS_MAX_CONCURRENT_REQ'));
    expect(main.requests).toHaveLength(1);
  });

  it('stand-in: member-state error with HTTP 500 and the code in the body keeps the code', async () => {
    main.answer = json(500, {
      actionSucceed: false,
      errorWrappers: [{ error: 'MS_MAX_CONCURRENT_REQ' }],
    });
    expect(await live().check(DE)).toEqual(unavailable('MS_MAX_CONCURRENT_REQ'));
    expect(main.requests).toHaveLength(1);
    main.answer = json(500, { userError: 'TIMEOUT', valid: false });
    expect(await live().check(DE)).toEqual(unavailable('TIMEOUT'));
    expect(main.requests).toHaveLength(2);
  });

  it('stand-in: member-state error shapes that are not a plain code are unavailable', async () => {
    const shapes: Array<[Record<string, unknown>, string]> = [
      [{ valid: true, actionSucceed: false }, 'vies_error'],
      [{ valid: false, errorWrappers: [{ message: 'no code' }] }, 'vies_error'],
      [{ valid: true, errorWrappers: [{ error: 'lower case, long and odd' }] }, 'vies_error'],
      [
        { valid: true, userError: 'SERVICE_UNAVAILABLE', actionSucceed: true },
        'SERVICE_UNAVAILABLE',
      ],
      [{ valid: false, userError: 'GLOBAL_MAX_CONCURRENT_REQ' }, 'GLOBAL_MAX_CONCURRENT_REQ'],
    ];
    let sent = 0;
    for (const [extra, detail] of shapes) {
      main.answer = json(200, extra);
      expect(await live().check(DE), JSON.stringify(extra)).toEqual(unavailable(detail));
      sent += 1;
      expect(main.requests).toHaveLength(sent);
    }
    // an empty errorWrappers list alone is not a marker
    main.answer = json(200, { valid: false, errorWrappers: [] });
    expect((await live().check(DE)).status).toBe('invalid');
    expect(main.requests).toHaveLength(sent + 1);
  });

  it('stand-in: timeout when the stand-in never answers is unavailable within the bound', async () => {
    main.answer = () => {};
    const { answer, elapsed } = await timed();
    expect(answer).toEqual(unavailable('timeout'));
    expect(main.requests).toHaveLength(1);
    expect(elapsed).toBeLessThan(TIMEOUT_MS + 2000);
  });

  it('stand-in: timeout when the headers come and the body stalls is unavailable within the bound', async () => {
    main.answer = (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"valid":tr');
    };
    const { answer, elapsed } = await timed();
    expect(answer).toEqual(unavailable('timeout'));
    expect(main.requests).toHaveLength(1);
    expect(elapsed).toBeLessThan(TIMEOUT_MS + 2000);
  });

  it('stand-in: 5xx with a non-JSON body is unavailable with http_<status>', async () => {
    let sent = 0;
    for (const status of [500, 502, 503]) {
      main.answer = (_req, res) => {
        res.writeHead(status, { 'content-type': 'text/html' });
        res.end('<html>Service Unavailable</html>');
      };
      expect(await live().check(DE), String(status)).toEqual(unavailable(`http_${status}`));
      sent += 1;
      expect(main.requests).toHaveLength(sent);
    }
  });

  it('stand-in: 5xx with a JSON body that carries no error code is still http_<status>', async () => {
    for (const body of ['{}', '[]', 'null', '{"valid":true}', '{"message":"boom"}', '']) {
      main.requests.length = 0;
      main.answer = (_req, res) => {
        res.writeHead(502, { 'content-type': 'application/json' });
        res.end(body);
      };
      expect(await live().check(DE), body).toEqual(unavailable('http_502'));
      expect(main.requests, body).toHaveLength(1);
    }
  });

  it('stand-in: 5xx also 400, 404 and 429 are unavailable and never invalid', async () => {
    let sent = 0;
    for (const status of [400, 404, 429, 401, 403]) {
      main.answer = (_req, res) => {
        res.writeHead(status, { 'content-type': 'text/plain' });
        res.end('no');
      };
      const answer = await live().check(DE);
      expect(answer, String(status)).toEqual(unavailable(`http_${status}`));
      expect(answer.status).not.toBe('invalid');
      sent += 1;
      expect(main.requests).toHaveLength(sent);
    }
    // a non-200 success status with a valid-looking body is no answer either
    main.answer = json(201, { valid: true });
    expect(await live().check(DE)).toEqual(unavailable('http_201'));
    expect(main.requests).toHaveLength(sent + 1);
  });

  it('stand-in: redirect to another host is unavailable and the other host sees nothing', async () => {
    for (const status of [302, 307, 301, 308]) {
      main.requests.length = 0;
      main.answer = (_req, res) => {
        res.writeHead(status, { location: `${other.base}${PATH}` });
        res.end();
      };
      expect(await live().check(DE), String(status)).toEqual(unavailable('redirect'));
      expect(main.requests, String(status)).toHaveLength(1);
      expect(other.requests, String(status)).toHaveLength(0);
    }
  });

  it('stand-in: oversized answer with a content-length over maxBytes is unavailable too_large', async () => {
    main.answer = (_req, res) => {
      const body = JSON.stringify({ valid: true, name: 'X'.repeat(MAX_BYTES * 2) });
      res.writeHead(200, { 'content-type': 'application/json', 'content-length': body.length });
      res.end(body);
    };
    expect(await live().check(DE)).toEqual(unavailable('too_large'));
    expect(main.requests).toHaveLength(1);
  });

  it('stand-in: oversized answer without a content-length is unavailable too_large', async () => {
    main.answer = (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"valid":true,"name":"');
      res.write('X'.repeat(MAX_BYTES * 2));
      res.end('"}');
    };
    const { answer, elapsed } = await timed();
    expect(answer).toEqual(unavailable('too_large'));
    expect(main.requests).toHaveLength(1);
    expect(elapsed).toBeLessThan(TIMEOUT_MS + 2000);
    // an answer under the bound still passes with the same adapter
    main.answer = echoValid;
    expect((await live().check(DE)).status).toBe('valid');
    expect(main.requests).toHaveLength(2);
  });

  it('stand-in: oversized answer applies the bound of the default size too', async () => {
    expect(VIES_DEFAULT_MAX_BYTES).toBe(1024 * 1024);
    main.answer = (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"valid":true,"name":"');
      for (let i = 0; i < 20; i++) res.write('X'.repeat(100_000));
      res.end('"}');
    };
    const answer = await viesAdapter(
      { VIES_SOURCE: 'vies', VIES_URL: `${main.base}${PATH}` },
      { now, timeoutMs: 5000 },
    )?.check(DE);
    expect(answer).toEqual(unavailable('too_large'));
    expect(main.requests).toHaveLength(1);
  });

  it('stand-in: invalid is never said when the body is not JSON or valid is not a boolean is unavailable', async () => {
    const bodies = [
      'not json',
      '',
      '<xml/>',
      'null',
      '[]',
      '"valid"',
      '42',
      '{}',
      '{"valid":"true"}',
      '{"valid":1}',
      '{"valid":null}',
      '{"name":"ACME","requestIdentifier":"X"}',
    ];
    let sent = 0;
    for (const body of bodies) {
      main.answer = (_req, res) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(body);
      };
      expect(await live().check(DE), body).toEqual(unavailable('bad_answer'));
      sent += 1;
      expect(main.requests).toHaveLength(sent);
    }
  });

  it('stand-in: timeout is not the only transport fault: a closed port is unavailable with network', async () => {
    const probe = createServer();
    await new Promise<void>((done) => probe.listen(0, '127.0.0.1', done));
    const port = (probe.address() as AddressInfo).port;
    await new Promise((done) => probe.close(done));
    const answer = await live({}, `http://127.0.0.1:${port}`).check(DE);
    expect(answer).toEqual(unavailable('network'));
    expect(main.requests).toHaveLength(0);
    expect(other.requests).toHaveLength(0);
  });

  it('stand-in: timeout is not the only transport fault: a cut connection is unavailable with network', async () => {
    main.answer = (req) => req.socket.destroy();
    expect(await live().check(DE)).toEqual(unavailable('network'));
    expect(main.requests).toHaveLength(1);
  });

  it('stand-in: member-state error or any other answer never makes check throw, whatever the answer is', async () => {
    const answers: Answer[] = [
      (_req, res) => res.destroy(),
      (_req, res) => {
        res.writeHead(204);
        res.end();
      },
      (_req, res) => {
        res.writeHead(200, { 'content-length': '50' });
        res.end('short');
      },
      (_req, res) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(Buffer.from([0xff, 0xfe, 0x7b, 0x7d]));
      },
      (_req, res) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{"valid":true,"errorWrappers":"x","userError":5,"actionSucceed":"no"}');
      },
      (_req, res) => {
        res.writeHead(500);
        res.end('{"errorWrappers":[null,1,"x",{"error":7}]}');
      },
      (_req, res) => {
        res.writeHead(500);
        res.end('{"errorWrappers":[{"error":"MS_UNAVAILABLE"}],"actionSucceed":false}');
      },
    ];
    let sent = 0;
    for (const [i, answer] of answers.entries()) {
      main.answer = answer;
      const result = await live()
        .check(DE)
        .then(
          (a) => a,
          (e: unknown) => {
            throw new Error(`answer ${i} made check throw: ${String(e)}`);
          },
        );
      sent += 1;
      expect(main.requests, `answer ${i}`).toHaveLength(sent);
      expect(result.checkedAt, `answer ${i}`).toBe(NOW.toISOString());
      expect(['valid', 'invalid', 'unavailable'], `answer ${i}`).toContain(result.status);
      if (i !== 4) expect(result.status, `answer ${i}`).toBe('unavailable');
    }
  });
});
