// Redirects of the gate (step T08AS02): none followed by default; every hop checked again;
// at most maxRedirects hops; 303 (and 301/302 after POST) become GET without a body, 307 and 308
// keep both; a hop to another host drops every header that held a placeholder.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EgressError, type EgressPolicy } from '../src/index.ts';
import {
  createTestEgress,
  startTestServer,
  type TestHandler,
  type TestServer,
} from '../src/testing.ts';

const A = 'a.example.com';
const B = 'b.example.com';
const INTERNAL = 'internal.example.com';
let server: TestServer;
let reply: TestHandler;

beforeEach(async () => {
  reply = () => ({ status: 200, body: 'done' });
  server = await startTestServer((req) => reply(req));
});
afterEach(async () => {
  await server.close();
});

const policy = (extra: Partial<EgressPolicy> = {}): EgressPolicy => ({
  hosts: [A, B, INTERNAL],
  ports: [server.port],
  ...extra,
});
const at = (host: string, path: string) => `https://${host}:${server.port}${path}`;
const gate = () =>
  createTestEgress({
    resolve: { [A]: ['127.0.0.1'], [B]: ['127.0.0.1'], [INTERNAL]: ['10.0.0.5'] },
    allowAddresses: ['127.0.0.1'],
  });

describe('redirects', () => {
  it('returns a 3xx as the response by default', async () => {
    reply = () => ({ status: 302, headers: { location: '/next' } });
    const res = await gate().request({ method: 'GET', url: at(A, '/start') }, policy());
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/next');
    expect(server.requests).toHaveLength(1);
  });

  it('follows a redirect when the policy allows it', async () => {
    reply = (req) =>
      req.path === '/start'
        ? { status: 302, headers: { location: '/next' } }
        : { status: 200, body: 'ok' };
    const res = await gate().request(
      { method: 'GET', url: at(A, '/start') },
      policy({ maxRedirects: 1 }),
    );
    expect(res.status).toBe(200);
    expect(res.call.path).toBe('/next');
    expect(server.requests.map((r) => r.path)).toEqual(['/start', '/next']);
  });

  it('refuses a redirect to a private address', async () => {
    reply = () => ({ status: 302, headers: { location: at(INTERNAL, '/admin') } });
    const err = await gate()
      .request({ method: 'GET', url: at(A, '/start') }, policy({ maxRedirects: 3 }))
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EgressError);
    expect((err as EgressError).code).toBe('address_not_public');
    expect((err as EgressError).call?.host).toBe(INTERNAL);
    expect(server.requests).toHaveLength(1);
  });

  it('checks every hop against the policy', async () => {
    reply = () => ({
      status: 301,
      headers: { location: `https://elsewhere.test:${server.port}/` },
    });
    const err = await gate()
      .request({ method: 'GET', url: at(A, '/start') }, policy({ maxRedirects: 3 }))
      .catch((e: unknown) => e);
    expect((err as EgressError).code).toBe('host_not_allowed');
    reply = () => ({ status: 301, headers: { location: `http://${A}:${server.port}/` } });
    const plain = await gate()
      .request({ method: 'GET', url: at(A, '/start') }, policy({ maxRedirects: 3 }))
      .catch((e: unknown) => e);
    expect((plain as EgressError).code).toBe('scheme');
  });

  it('stops after maxRedirects hops', async () => {
    reply = (req) => {
      const n = Number(req.path.split('/').pop());
      return { status: 302, headers: { location: `/hop/${n + 1}` } };
    };
    const err = await gate()
      .request({ method: 'GET', url: at(A, '/hop/0') }, policy({ maxRedirects: 5 }))
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EgressError);
    expect((err as EgressError).code).toBe('too_many_redirects');
    expect(server.requests).toHaveLength(6);
  });

  it('follows exactly maxRedirects hops', async () => {
    reply = (req) => {
      const n = Number(req.path.split('/').pop());
      return n < 5 ? { status: 307, headers: { location: `/hop/${n + 1}` } } : { status: 200 };
    };
    const res = await gate().request(
      { method: 'GET', url: at(A, '/hop/0') },
      policy({ maxRedirects: 5 }),
    );
    expect(res.status).toBe(200);
    expect(server.requests).toHaveLength(6);
  });

  it('turns a 303 into a GET without a body', async () => {
    reply = (req) =>
      req.path === '/form' ? { status: 303, headers: { location: '/result' } } : { status: 200 };
    await gate().request(
      {
        method: 'POST',
        url: at(A, '/form'),
        headers: { 'content-type': 'application/json' },
        body: '{"a":1}',
      },
      policy({ maxRedirects: 1 }),
    );
    const [first, second] = server.requests;
    expect(first?.method).toBe('POST');
    expect(first?.body).toBe('{"a":1}');
    expect(second?.method).toBe('GET');
    expect(second?.body).toBe('');
    expect(second?.headers['content-length']).toBeUndefined();
    expect(second?.headers['content-type']).toBeUndefined();
  });

  it('turns a 301 or 302 after a POST into a GET', async () => {
    for (const status of [301, 302]) {
      server.requests.length = 0;
      reply = (req) =>
        req.path === '/form' ? { status, headers: { location: '/r' } } : { status: 200 };
      await gate().request(
        { method: 'POST', url: at(A, '/form'), body: 'x=1' },
        policy({ maxRedirects: 1 }),
      );
      expect(server.requests[1]?.method).toBe('GET');
      expect(server.requests[1]?.body).toBe('');
    }
  });

  it('keeps method and body on 307 and 308', async () => {
    for (const status of [307, 308]) {
      server.requests.length = 0;
      reply = (req) =>
        req.path === '/form' ? { status, headers: { location: '/again' } } : { status: 200 };
      await gate().request(
        { method: 'PUT', url: at(A, '/form'), body: '{"keep":true}' },
        policy({ maxRedirects: 1 }),
      );
      expect(server.requests[1]?.method).toBe('PUT');
      expect(server.requests[1]?.path).toBe('/again');
      expect(server.requests[1]?.body).toBe('{"keep":true}');
    }
  });

  it('drops the headers that held a placeholder on a hop to another host', async () => {
    reply = (req) =>
      req.headers.host?.startsWith(A)
        ? { status: 302, headers: { location: at(B, '/landing') } }
        : { status: 200 };
    await gate().request(
      {
        method: 'GET',
        url: at(A, '/start'),
        headers: { authorization: 'Bearer {{secret:token}}', 'x-plain': 'kept' },
        secrets: { token: 'tok-123456' },
      },
      policy({ maxRedirects: 2 }),
    );
    const [first, second] = server.requests;
    expect(first?.headers.authorization).toBe('Bearer tok-123456');
    expect(second?.headers.host).toBe(`${B}:${server.port}`);
    expect(second?.headers.authorization).toBeUndefined();
    expect(second?.headers['x-plain']).toBe('kept');
  });

  it('keeps those headers on a hop to the same host', async () => {
    reply = (req) =>
      req.path === '/start' ? { status: 302, headers: { location: '/next' } } : { status: 200 };
    await gate().request(
      {
        method: 'GET',
        url: at(A, '/start'),
        headers: { authorization: 'Bearer {{secret:token}}' },
        secrets: { token: 'tok-123456' },
      },
      policy({ maxRedirects: 2 }),
    );
    expect(server.requests[1]?.headers.authorization).toBe('Bearer tok-123456');
  });

  it('never lets a location ask for a secret', async () => {
    reply = (req) =>
      req.path === '/start'
        ? { status: 302, headers: { location: at(B, '/x?leak={{secret:token}}') } }
        : { status: 200 };
    const res = await gate().request(
      {
        method: 'GET',
        url: at(A, '/start'),
        headers: { authorization: 'Bearer {{secret:token}}' },
        secrets: { token: 'tok-123456' },
      },
      policy({ maxRedirects: 2 }),
    );
    expect(res.status).toBe(200);
    expect(server.requests[1]?.url).not.toContain('tok-123456');
    expect(server.requests[1]?.query.leak).toBe('{{secret:token}}');
  });
});
