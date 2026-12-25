// The policy member `maxRequestBytes` of the gate (autobuild/SPEC.md Q41.414, step TADHS11):
// without it 262,144 bytes are the limit as before; with it up to 6,291,456 bytes pass, counted
// in bytes, refused before any lookup or connection and checked again on every hop.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EgressError, type EgressPolicy, validatePolicy } from '../src/index.ts';
import {
  createTestEgress,
  startTestServer,
  type TestReply,
  type TestServer,
} from '../src/testing.ts';

const DEFAULT = 262_144;
const CEILING = 6_291_456;
const HOST = 'api.example.com';
const OTHER = 'upload.example.com';
let server: TestServer;
let lookups = 0;
let reply: (path: string) => TestReply;

beforeAll(async () => {
  server = await startTestServer((req) => reply(req.path));
});
afterAll(async () => {
  await server.close();
});
beforeEach(() => {
  server.requests.length = 0;
  lookups = 0;
  reply = () => ({ status: 200, body: 'ok' });
});

const answer = () => {
  lookups++;
  return ['127.0.0.1'];
};
const gate = () =>
  createTestEgress({
    resolve: { [HOST]: answer, [OTHER]: answer },
    allowAddresses: ['127.0.0.1'],
  });
const policyOf = (extra: Partial<EgressPolicy> = {}): EgressPolicy => ({
  hosts: [HOST, OTHER],
  ports: [server.port],
  timeoutMs: 15_000,
  ...extra,
});
const at = (host: string, path: string) => `https://${host}:${server.port}${path}`;
const send = (body: string | Uint8Array, policy: EgressPolicy = policyOf()) =>
  gate().request({ method: 'POST', url: at(HOST, '/upload'), body }, policy);

const utf8 = (text: string) => new Uint8Array(Buffer.from(text, 'utf8'));
const bytesOf = (body: string | Uint8Array) =>
  typeof body === 'string' ? Buffer.byteLength(body, 'utf8') : body.byteLength;
const textOf = (body: string | Uint8Array) =>
  typeof body === 'string' ? body : Buffer.from(body).toString('utf8');

/** Bodies of exactly `limit` bytes; 'é' is one character and two bytes. */
function within(limit: number): [string, string | Uint8Array][] {
  return [
    ['text', 'x'.repeat(limit)],
    ['bytes', utf8('x'.repeat(limit))],
    ['text with a two-byte character at the border', `${'x'.repeat(limit - 2)}é`],
    ['text of two-byte characters only', 'é'.repeat(limit / 2)],
    ['bytes that are part of a larger buffer', new Uint8Array(limit + 64).subarray(7, 7 + limit)],
  ];
}
/** Bodies of exactly `limit + 1` bytes; a count of characters would pass the last three. */
function over(limit: number): [string, string | Uint8Array][] {
  return [
    ['text', 'x'.repeat(limit + 1)],
    ['bytes', utf8('x'.repeat(limit + 1))],
    ['text with a two-byte character across the border', `${'x'.repeat(limit - 1)}é`],
    ['text of two-byte characters and one more byte', `${'é'.repeat(limit / 2)}x`],
    ['bytes that are part of a larger buffer', new Uint8Array(limit + 64).subarray(7, 8 + limit)],
  ];
}

async function passes(body: string | Uint8Array, policy?: EgressPolicy): Promise<void> {
  const res = await send(body, policy ?? policyOf());
  expect(res.status).toBe(200);
  expect(server.requests).toHaveLength(1);
  const [received] = server.requests;
  expect(received?.headers['content-length']).toBe(String(bytesOf(body)));
  expect(received?.body === textOf(body)).toBe(true);
}

async function isTooLarge(body: string | Uint8Array, policy?: EgressPolicy): Promise<void> {
  const before = server.connections;
  const error = await send(body, policy ?? policyOf()).then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(EgressError);
  expect((error as EgressError).code).toBe('body_too_large');
  expect((error as EgressError).call).toEqual({ method: 'POST', host: HOST, path: '/upload' });
  // Refused before the lookup: no connection was made.
  expect(lookups).toBe(0);
  expect(server.connections).toBe(before);
  expect(server.requests).toHaveLength(0);
}

describe('without the member', () => {
  it.each(within(DEFAULT))('262,144 bytes pass: %s', async (_name, body) => {
    expect(bytesOf(body)).toBe(DEFAULT);
    await passes(body);
  });

  it.each(over(DEFAULT))('262,145 bytes are body_too_large: %s', async (_name, body) => {
    expect(bytesOf(body)).toBe(DEFAULT + 1);
    await isTooLarge(body);
  });
});

describe('with maxRequestBytes', () => {
  const large = () => policyOf({ maxRequestBytes: CEILING });

  it.each(within(CEILING))(
    '6,291,456 bytes pass: %s',
    async (_name, body) => {
      expect(bytesOf(body)).toBe(CEILING);
      await passes(body, large());
    },
    30_000,
  );

  it.each(over(CEILING))('6,291,457 bytes are body_too_large: %s', async (_name, body) => {
    expect(bytesOf(body)).toBe(CEILING + 1);
    await isTooLarge(body, large());
  });

  it('is the limit itself, above or below the default', async () => {
    for (const limit of [2, 300_000]) {
      const policy = policyOf({ maxRequestBytes: limit });
      server.requests.length = 0;
      lookups = 0;
      await isTooLarge('x'.repeat(limit + 1), policy);
      await passes('é'.repeat(limit / 2), policy);
    }
    server.requests.length = 0;
    lookups = 0;
    await isTooLarge('é', policyOf({ maxRequestBytes: 1 }));
    await passes('x', policyOf({ maxRequestBytes: 1 }));
  });

  it('changes nothing for a request without a body', async () => {
    const res = await gate().request(
      { method: 'GET', url: at(HOST, '/upload') },
      policyOf({ maxRequestBytes: 1 }),
    );
    expect(res.status).toBe(200);
  });
});

describe('validatePolicy and maxRequestBytes', () => {
  const hosts = [HOST];
  const BAD: unknown[] = [
    0,
    -1,
    1.5,
    CEILING - 0.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    '262144',
    '',
    true,
    null,
    CEILING + 1,
    Number.MAX_SAFE_INTEGER,
  ];

  it('takes a whole number from 1 to 6,291,456, or nothing', () => {
    for (const maxRequestBytes of [undefined, 1, DEFAULT, DEFAULT + 1, CEILING]) {
      expect(() => validatePolicy({ hosts, maxRequestBytes })).not.toThrow();
    }
  });

  it.each(BAD)('refuses %j with a TypeError', (value) => {
    const policy = { hosts, maxRequestBytes: value as number };
    expect(() => validatePolicy(policy)).toThrow(TypeError);
    expect(() => validatePolicy(policy)).toThrow(/maxRequestBytes must be 1\.\.6291456/);
  });

  it.each(BAD)('the gate refuses %j before any lookup', async (value) => {
    const before = server.connections;
    const work = send('x', policyOf({ maxRequestBytes: value as number }));
    await expect(work).rejects.toThrow(TypeError);
    expect(lookups).toBe(0);
    expect(server.connections).toBe(before);
  });
});

describe('a redirect that keeps the body', () => {
  const body = 'é'.repeat(CEILING / 2);
  const follow = (status: number, location: () => string) => {
    reply = (path) =>
      path === '/upload'
        ? { status, headers: { location: location() } }
        : { status: 200, body: 'ok' };
  };

  it.each([
    [307, 'the same host', HOST],
    [308, 'another host', OTHER],
  ])(
    '%i to %s sends the large body again',
    async (status, _name, host) => {
      follow(status, () => at(host, '/next'));
      const res = await send(body, policyOf({ maxRedirects: 1, maxRequestBytes: CEILING }));
      expect(res.status).toBe(200);
      expect(server.requests.map((r) => [r.method, r.path])).toEqual([
        ['POST', '/upload'],
        ['POST', '/next'],
      ]);
      expect(server.requests.every((r) => r.body === body)).toBe(true);
    },
    30_000,
  );

  it('is checked again on the next hop, before its lookup and connection', async () => {
    const policy = policyOf({ maxRedirects: 1, maxRequestBytes: CEILING });
    // The limit is lowered while the first hop is answered: only a check of the second hop sees it.
    follow(307, () => {
      policy.maxRequestBytes = DEFAULT;
      return at(OTHER, '/next');
    });
    const before = server.connections;
    const error = await send(body, policy).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(EgressError);
    expect((error as EgressError).code).toBe('body_too_large');
    expect((error as EgressError).call).toEqual({ method: 'POST', host: OTHER, path: '/next' });
    expect(lookups).toBe(1);
    expect(server.connections).toBe(before + 1);
    expect(server.requests.map((r) => r.path)).toEqual(['/upload']);
  }, 30_000);
});
