// The request body limit of the gate on both sides, as it is without any policy member for it
// (autobuild/SPEC.md Q41.414, step TADHS02): 262,144 bytes pass and arrive whole, 262,145 are
// `body_too_large` and reach no server. Bytes count, never characters.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EgressError, type EgressPolicy } from '../src/index.ts';
import { createTestEgress, startTestServer, type TestServer } from '../src/testing.ts';

const LIMIT = 262_144;
const HOST = 'api.example.com';
let server: TestServer;
let lookups = 0;

beforeAll(async () => {
  server = await startTestServer(() => ({ status: 200, body: 'ok' }));
});
afterAll(async () => {
  await server.close();
});
beforeEach(() => {
  server.requests.length = 0;
  lookups = 0;
});

function send(body: string | Uint8Array) {
  const gate = createTestEgress({
    resolve: {
      [HOST]: () => {
        lookups++;
        return ['127.0.0.1'];
      },
    },
    allowAddresses: ['127.0.0.1'],
  });
  const policy: EgressPolicy = { hosts: [HOST], ports: [server.port] };
  const url = `https://${HOST}:${server.port}/upload`;
  return gate.request({ method: 'POST', url, body }, policy);
}

const utf8 = (text: string) => new Uint8Array(Buffer.from(text, 'utf8'));
/** `size` bytes of a larger buffer: what counts is the view. */
const view = (size: number) => new Uint8Array(LIMIT * 2).fill(120).subarray(7, 7 + size);

// 'é' is two bytes: one character fewer than bytes, so a count of characters would pass both.
const WITHIN: [string, string | Uint8Array][] = [
  ['text', 'x'.repeat(LIMIT)],
  ['bytes', utf8('x'.repeat(LIMIT))],
  ['bytes that are part of a larger buffer', view(LIMIT)],
  ['text with a two-byte character at the border', `${'x'.repeat(LIMIT - 2)}é`],
  ['bytes with a two-byte character at the border', utf8(`${'x'.repeat(LIMIT - 2)}é`)],
];
const OVER: [string, string | Uint8Array][] = [
  ['text', 'x'.repeat(LIMIT + 1)],
  ['bytes', utf8('x'.repeat(LIMIT + 1))],
  ['bytes that are part of a larger buffer', view(LIMIT + 1)],
  ['text with a two-byte character across the border', `${'x'.repeat(LIMIT - 1)}é`],
  ['bytes with a two-byte character across the border', utf8(`${'x'.repeat(LIMIT - 1)}é`)],
];

describe('the body limit of the gate', () => {
  it.each(WITHIN)('262,144 bytes pass: %s', async (_name, body) => {
    const res = await send(body);
    expect(res.status).toBe(200);
    expect(server.requests).toHaveLength(1);
    const [received] = server.requests;
    expect(received?.headers['content-length']).toBe(String(LIMIT));
    const expected = typeof body === 'string' ? body : Buffer.from(body).toString('utf8');
    expect(received?.body === expected).toBe(true);
  });

  it.each(OVER)('262,145 bytes are body_too_large: %s', async (_name, body) => {
    const before = server.connections;
    const error = await send(body).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(EgressError);
    expect((error as EgressError).code).toBe('body_too_large');
    expect((error as EgressError).call).toEqual({ method: 'POST', host: HOST, path: '/upload' });
    // Refused before the lookup: no socket was opened.
    expect(lookups).toBe(0);
    expect(server.connections).toBe(before);
    expect(server.requests).toHaveLength(0);
  });
});
