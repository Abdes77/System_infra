// The http connector through the real gate and a local HTTPS server: the request the server
// received (method, path, query, headers, body), each authentication with its secret injected
// only by the gate, the call record with placeholders, the paths it refuses and the policy.
import { createTestEgress } from '@erp/egress/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ConnectorInputError,
  getConnector,
  http,
  insideBase,
  policyFor,
  readDeclared,
} from '../../src/connectors/index.ts';
import { type Harness, startHarness } from './support.ts';

const HOST = 'api.example.com';
const TOKEN = 'tok-3f9a-planted-secret';
let reply: { status: number; headers?: Record<string, string>; body?: string } = {
  status: 200,
  body: '{}',
};
let h: Harness;

beforeAll(async () => {
  h = await startHarness([HOST], () => reply);
});
afterAll(async () => {
  await h.server.close();
});
beforeEach(() => {
  h.server.requests.length = 0;
  reply = { status: 200, body: '{}' };
});

const settings = (extra: Record<string, string> = {}) => ({
  baseUrl: `https://${HOST}/v1`,
  auth: 'none',
  ...extra,
});

function refusal(fn: () => unknown): { code: string; path: string } | null {
  try {
    fn();
    return null;
  } catch (error) {
    if (error instanceof ConnectorInputError) return { code: error.code, path: error.path };
    throw error;
  }
}

describe('http connector: requests through the gate', () => {
  it('is registered under its feature key', () => {
    expect(getConnector('http')).toBe(http);
    expect(http.feature).toBe('connectors.http');
    expect(http.hosts).toEqual({ fromSetting: 'baseUrl' });
  });

  it('sends a POST with the path under the base path, query, JSON body and headers', async () => {
    reply = { status: 201, body: '{"id":"o-1","total":"12.5","paid":true,"at":"2026-01-02"}' };
    const res = await h.run(http, settings(), 'request', {
      method: 'POST',
      path: '/orders/new',
      query: { page: '2', limit: 10 },
      body: { name: 'Ada', items: [1, 2] },
      headers: { 'X-Trace': 'abc' },
    });
    expect(res.status).toBe(201);
    const got = h.server.requests[0];
    expect(got?.method).toBe('POST');
    expect(got?.path).toBe('/v1/orders/new');
    expect(got?.query).toEqual({ page: '2', limit: '10' });
    expect(got?.headers.host).toBe(HOST);
    expect(got?.headers['content-type']).toBe('application/json');
    expect(got?.headers['x-trace']).toBe('abc');
    expect(got?.headers.authorization).toBeUndefined();
    expect(JSON.parse(got?.body ?? '')).toEqual({ name: 'Ada', items: [1, 2] });
    expect(res.call).toEqual({ method: 'POST', host: HOST, path: '/v1/orders/new' });
    const out = http.operations[0]?.read(res, [
      { name: 'id', pointer: '/id', type: 'text' },
      { name: 'total', pointer: '/total', type: 'number' },
      { name: 'paid', pointer: '/paid', type: 'boolean' },
      { name: 'at', pointer: '/at', type: 'date' },
      { name: 'missing', pointer: '/nope/0', type: 'text' },
    ]);
    expect(out).toEqual({
      status: 201,
      id: 'o-1',
      total: 12.5,
      paid: true,
      at: '2026-01-02T00:00:00.000Z',
      missing: null,
    });
  });

  it('injects a bearer token inside the gate only', async () => {
    const op = http.operations[0];
    const req = op?.build(
      { host: HOST, settings: settings({ auth: 'bearer' }) },
      { method: 'GET', path: '/me' },
    );
    expect(req?.headers?.authorization).toBe('Bearer {{secret:token}}');
    expect(JSON.stringify(req)).not.toContain(TOKEN);
    const res = await h.run(
      http,
      settings({ auth: 'bearer' }),
      'request',
      {
        method: 'GET',
        path: '/me',
      },
      { token: TOKEN },
    );
    expect(h.server.requests[0]?.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(h.server.requests[0]?.path).toBe('/v1/me');
    expect(JSON.stringify(res.call)).not.toContain(TOKEN);
  });

  it('derives and injects basic authentication from user name and password', async () => {
    expect(http.deriveSecrets?.({ username: 'ada', password: 'pa:ss' })).toEqual({
      basic: Buffer.from('ada:pa:ss').toString('base64'),
    });
    expect(http.deriveSecrets?.({ password: 'x' })).toEqual({});
    expect(refusal(() => http.deriveSecrets?.({ username: 'a:b', password: 'x' }))).toEqual({
      code: 'invalid_secret',
      path: 'secrets.username',
    });
    await h.run(
      http,
      settings({ auth: 'basic' }),
      'request',
      { method: 'DELETE', path: '/x/1' },
      {
        username: 'ada',
        password: 'pa:ss',
      },
    );
    const got = h.server.requests[0];
    expect(got?.method).toBe('DELETE');
    expect(got?.headers.authorization).toBe(`Basic ${Buffer.from('ada:pa:ss').toString('base64')}`);
  });

  it('puts the token in a named header for header authentication', async () => {
    await h.run(
      http,
      settings({ auth: 'header', authHeader: 'X-Api-Key' }),
      'request',
      { method: 'PUT', path: '/items/7', body: { ok: true }, headers: { 'x-api-key': 'mine' } },
      { token: TOKEN },
    );
    const got = h.server.requests[0];
    expect(got?.method).toBe('PUT');
    // The connection's authentication wins over an input header of the same name.
    expect(got?.headers['x-api-key']).toBe(TOKEN);
    expect(got?.headers.authorization).toBeUndefined();
  });

  it('runs the test operation: GET of the base URL, success below 500', async () => {
    const test = http.test;
    expect(test).toBeDefined();
    if (!test) return;
    reply = { status: 404 };
    const res = await h.run(http, settings(), test.operation, test.input);
    expect(h.server.requests[0]?.method).toBe('GET');
    expect(h.server.requests[0]?.path).toBe('/v1');
    expect(test.ok?.(res.status)).toBe(true);
    expect(test.ok?.(500)).toBe(false);
    expect(test.ok?.(503)).toBe(false);
  });

  it('reads status only when nothing is declared, and empty values from a body that is not JSON', () => {
    const res = {
      status: 200,
      headers: {},
      body: new TextEncoder().encode('not json'),
      address: '127.0.0.1',
      ms: 1,
      call: { method: 'GET' as const, host: HOST, path: '/v1' },
    };
    expect(readDeclared(res)).toEqual({ status: 200 });
    expect(readDeclared(res, [{ name: 'a', pointer: '/a', type: 'text' }])).toEqual({
      status: 200,
      a: null,
    });
  });

  it('keeps a declared output named __proto__ as an own value, never as the prototype', () => {
    const res = {
      status: 200,
      headers: {},
      body: new TextEncoder().encode('{"p":{"polluted":true},"s":"x"}'),
      address: '127.0.0.1',
      ms: 1,
      call: { method: 'GET' as const, host: HOST, path: '/v1' },
    };
    const out = readDeclared(res, [
      { name: '__proto__', pointer: '/p', type: 'text' },
      { name: 's', pointer: '/s', type: 'text' },
    ]);
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(Object.hasOwn(out, '__proto__')).toBe(true);
    expect(Object.getOwnPropertyDescriptor(out, '__proto__')?.value).toBe('{"polluted":true}');
    expect(Object.keys(out)).toEqual(['status', '__proto__', 's']);
  });
});

describe('http connector: paths it refuses', () => {
  const build =
    (path: string, base = `https://${HOST}/v1`) =>
    () =>
      http.operations[0]?.build(
        { host: HOST, settings: { baseUrl: base, auth: 'none' } },
        { method: 'GET', path },
      );

  it.each([
    '../x',
    '//evil.test/x',
    'https://evil.test/x',
    '/a/%2e%2e/b',
    '/a/%2E%2e/b',
    '/a/.%2e/b',
    '/a/%2fb',
    '/a\tb',
    '/a\nb',
    '/a\rb',
    '/a\u0000b',
    '/a#b',
    '/a?b',
    '/a/../b',
    '/a//b',
    '/a\\b',
    '/x/https://evil.test',
    'x',
    '/a/{{secret:token}}',
  ])('refuses %j', (path) => {
    expect(refusal(build(path))).toEqual({ code: 'invalid_path', path: 'path' });
  });

  it('accepts a path under the base path', () => {
    const req = build('/a/b.json')();
    expect(req?.url).toBe(`https://${HOST}/v1/a/b.json`);
  });

  it('keeps a base path /v1 from reaching /v10', () => {
    const base = new URL(`https://${HOST}/v1`);
    expect(insideBase(base, new URL(`https://${HOST}/v1`))).toBe(true);
    expect(insideBase(base, new URL(`https://${HOST}/v1/x`))).toBe(true);
    expect(insideBase(base, new URL(`https://${HOST}/v10`))).toBe(false);
    expect(insideBase(base, new URL(`https://${HOST}/v10/x`))).toBe(false);
    expect(insideBase(base, new URL(`https://${HOST}/`))).toBe(false);
    expect(insideBase(base, new URL(`https://evil.test/v1/x`))).toBe(false);
    expect(insideBase(base, new URL(`https://${HOST}:8443/v1/x`))).toBe(false);
    expect(insideBase(new URL(`https://${HOST}/v1/`), new URL(`https://${HOST}/v10`))).toBe(false);
    // Every path the connector accepts stays under /v1 on a segment boundary.
    for (const path of ['/0', '/', '/.', '/./0']) {
      const url = new URL(build(path)()?.url ?? '');
      expect(url.pathname === '/v1' || url.pathname.startsWith('/v1/')).toBe(true);
    }
  });

  it('refuses a bad method, query, body on GET and input headers', () => {
    const op = http.operations[0];
    const conn = { host: HOST, settings: settings() };
    expect(refusal(() => op?.build(conn, { method: 'TRACE' }))).toEqual({
      code: 'invalid_method',
      path: 'method',
    });
    expect(refusal(() => op?.build(conn, { method: 'GET', query: { a: { b: 1 } } }))).toEqual({
      code: 'invalid_query',
      path: 'query.a',
    });
    expect(refusal(() => op?.build(conn, { method: 'GET', body: { a: 1 } }))).toEqual({
      code: 'invalid_body',
      path: 'body',
    });
    expect(
      refusal(() => op?.build(conn, { method: 'GET', headers: { 'x-a': '{{secret:token}}' } })),
    ).toEqual({ code: 'invalid_headers', path: 'headers.x-a' });
    expect(refusal(() => op?.build(conn, { method: 'GET', headers: { 'x a': 'b' } }))).toEqual({
      code: 'invalid_headers',
      path: 'headers.x a',
    });
  });
});

describe('http connector: the policy', () => {
  it('allows the host of baseUrl on port 443 only', () => {
    expect(policyFor(http, settings())).toEqual({ hosts: [HOST], ports: [443] });
    expect(policyFor(http, { baseUrl: 'https://API.Example.com/x', auth: 'none' })).toEqual({
      hosts: [HOST],
      ports: [443],
    });
  });

  it("refuses a baseUrl with another port in the gate's check with port", () => {
    const gate = createTestEgress({ resolve: {} });
    const s = { baseUrl: `https://${HOST}:8443/v1`, auth: 'none' };
    const req = http.operations[0]?.build({ host: HOST, settings: s }, { method: 'GET' });
    expect(gate.check(req?.url ?? '', policyFor(http, s))).toEqual({ ok: false, code: 'port' });
    expect(gate.check(`https://${HOST}/v1`, policyFor(http, settings()))).toEqual({
      ok: true,
      host: HOST,
    });
  });
});
