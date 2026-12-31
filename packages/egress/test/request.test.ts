// The pinned request (step T08AS02): one lookup, every answer public, the socket on the first
// answer, no proxy, one timer, the size limits, forbidden headers, the connect map of the test
// factory, and the gate built from the environment.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as egressIndex from '../src/index.ts';
import { EgressError, type EgressPolicy, egressFromEnv } from '../src/index.ts';
import { createEgress } from '../src/request.ts';
import {
  createTestEgress,
  startTestServer,
  type TestHandler,
  type TestServer,
} from '../src/testing.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.useRealTimers();
});

const HOST = 'api.example.com';
let server: TestServer;
let reply: TestHandler;

beforeEach(async () => {
  reply = () => ({ status: 200, headers: { 'content-type': 'text/plain' }, body: 'hello' });
  server = await startTestServer((req) => reply(req));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await server.close();
});

const policy = (extra: Partial<EgressPolicy> = {}): EgressPolicy => ({
  hosts: [HOST],
  ports: [server.port],
  ...extra,
});
const url = (path = '/') => `https://${HOST}:${server.port}${path}`;
const gate = (answers: string[] = ['127.0.0.1']) =>
  createTestEgress({ resolve: { [HOST]: answers }, allowAddresses: ['127.0.0.1'] });

async function codeOf(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (err) {
    expect(err).toBeInstanceOf(EgressError);
    return (err as EgressError).code;
  }
  return 'no error';
}

describe('Egress.request', () => {
  it('calls the test server and reports the pinned address', async () => {
    const res = await gate().request({ method: 'GET', url: url('/v1/items?x=1') }, policy());
    expect(res.status).toBe(200);
    expect(new TextDecoder().decode(res.body)).toBe('hello');
    expect(res.headers['content-type']).toBe('text/plain');
    expect(res.address).toBe('127.0.0.1');
    expect(res.call).toEqual({ method: 'GET', host: HOST, path: '/v1/items' });
    expect(res.ms).toBeGreaterThanOrEqual(0);
    expect(server.requests).toHaveLength(1);
    expect(server.requests[0]?.path).toBe('/v1/items');
    expect(server.requests[0]?.query).toEqual({ x: '1' });
    expect(server.requests[0]?.headers.host).toBe(`${HOST}:${server.port}`);
    expect(server.requests[0]?.headers['user-agent']).toBe('ERP-Connector/1');
  });

  it('keeps a user-agent the request sets', async () => {
    await gate().request(
      { method: 'GET', url: url(), headers: { 'User-Agent': 'Mine/2' } },
      policy(),
    );
    expect(server.requests[0]?.headers['user-agent']).toBe('Mine/2');
  });

  it('sends a body and its length', async () => {
    await gate().request({ method: 'POST', url: url('/in'), body: '{"a":1}' }, policy());
    expect(server.requests[0]?.method).toBe('POST');
    expect(server.requests[0]?.body).toBe('{"a":1}');
    expect(server.requests[0]?.headers['content-length']).toBe('7');
  });

  it('asks the resolver once and connects to its first answer', async () => {
    let asked = 0;
    const egress = createTestEgress({
      resolve: { [HOST]: () => (++asked === 1 ? ['127.0.0.1'] : ['10.0.0.1']) },
      allowAddresses: ['127.0.0.1'],
    });
    const res = await egress.request({ method: 'GET', url: url() }, policy());
    expect(asked).toBe(1);
    expect(res.address).toBe('127.0.0.1');
    expect(server.requests).toHaveLength(1);
  });

  it('connects to the first of several allowed answers only', async () => {
    const both = ['127.0.0.1', '127.0.0.2'];
    const egress = createTestEgress({ resolve: { [HOST]: both }, allowAddresses: both });
    const res = await egress.request({ method: 'GET', url: url() }, policy());
    expect(res.address).toBe('127.0.0.1');
    // The server listens on 127.0.0.1 only: pinned to 127.0.0.2, the call cannot reach it.
    const reversed = createTestEgress({
      resolve: { [HOST]: ['127.0.0.2', '127.0.0.1'] },
      allowAddresses: both,
    });
    expect(await codeOf(reversed.request({ method: 'GET', url: url() }, policy()))).toBe(
      'connect_failed',
    );
    expect(server.requests).toHaveLength(1);
  });

  it('refuses when any answer is not public, with no request at the server', async () => {
    for (const answers of [
      ['127.0.0.1', '10.0.0.1'],
      ['10.0.0.1', '127.0.0.1'],
      ['127.0.0.1', '169.254.169.254'],
      ['127.0.0.2'],
      ['::ffff:127.0.0.1'],
      ['::1'],
    ]) {
      expect(await codeOf(gate(answers).request({ method: 'GET', url: url() }, policy()))).toBe(
        'address_not_public',
      );
    }
    expect(server.requests).toHaveLength(0);
  });

  it('refuses a host that does not resolve or resolves to nothing', async () => {
    const egress = createTestEgress({ resolve: { 'other.example.com': ['127.0.0.1'] } });
    expect(await codeOf(egress.request({ method: 'GET', url: url() }, policy()))).toBe(
      'dns_failed',
    );
    expect(await codeOf(gate([]).request({ method: 'GET', url: url() }, policy()))).toBe(
      'dns_failed',
    );
  });

  it('refuses before any lookup what the URL check refuses', async () => {
    let asked = 0;
    const egress = createTestEgress({
      resolve: {
        [HOST]: () => {
          asked++;
          return ['127.0.0.1'];
        },
      },
      allowAddresses: ['127.0.0.1'],
    });
    const cases: [string, string][] = [
      [`http://${HOST}:${server.port}/`, 'scheme'],
      [`https://u:p@${HOST}:${server.port}/`, 'credentials_in_url'],
      [`https://127.0.0.1:${server.port}/`, 'ip_literal'],
      [`https://${HOST}/`, 'port'],
      [`https://other.example.com:${server.port}/`, 'host_not_allowed'],
    ];
    for (const [target, code] of cases) {
      expect(await codeOf(egress.request({ method: 'GET', url: target }, policy()))).toBe(code);
    }
    expect(asked).toBe(0);
  });

  it('ignores the proxy settings of the environment', async () => {
    vi.stubEnv('HTTPS_PROXY', 'http://127.0.0.1:9');
    vi.stubEnv('https_proxy', 'http://127.0.0.1:9');
    vi.stubEnv('HTTP_PROXY', 'http://127.0.0.1:9');
    vi.stubEnv('NO_PROXY', '');
    const res = await gate().request({ method: 'GET', url: url() }, policy());
    expect(res.status).toBe(200);
  });

  it('ends a call that hangs at its timeout', async () => {
    reply = () => ({ hang: true });
    const started = Date.now();
    const err = await gate()
      .request({ method: 'GET', url: url('/slow') }, policy({ timeoutMs: 300 }))
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EgressError);
    expect((err as EgressError).code).toBe('timeout');
    expect((err as EgressError).call).toEqual({ method: 'GET', host: HOST, path: '/slow' });
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it('times out a lookup that does not answer', async () => {
    const egress = createTestEgress({
      resolve: { [HOST]: () => new Promise<string[]>(() => {}) },
      allowAddresses: ['127.0.0.1'],
    });
    expect(
      await codeOf(egress.request({ method: 'GET', url: url() }, policy({ timeoutMs: 200 }))),
    ).toBe('timeout');
  });

  it('refuses a timeout above 15 seconds', async () => {
    await expect(
      gate().request({ method: 'GET', url: url() }, policy({ timeoutMs: 15_001 })),
    ).rejects.toThrow(TypeError);
  });

  it('holds the body limit', async () => {
    const limit = 262_144;
    const ok = await gate().request(
      { method: 'POST', url: url(), body: new Uint8Array(limit) },
      policy(),
    );
    expect(ok.status).toBe(200);
    expect(
      await codeOf(
        gate().request({ method: 'POST', url: url(), body: 'x'.repeat(limit + 1) }, policy()),
      ),
    ).toBe('body_too_large');
    expect(server.requests).toHaveLength(1);
  });

  it('holds the response limit', async () => {
    reply = () => ({ status: 200, body: '0123456789' });
    const ok = await gate().request(
      { method: 'GET', url: url() },
      policy({ maxResponseBytes: 10 }),
    );
    expect(ok.body.byteLength).toBe(10);
    reply = () => ({ status: 200, body: '0123456789A' });
    expect(
      await codeOf(gate().request({ method: 'GET', url: url() }, policy({ maxResponseBytes: 10 }))),
    ).toBe('response_too_large');
  });

  it('refuses a method outside EgressMethod before any request', async () => {
    for (const method of ['TRACE', 'CONNECT', 'get', 'G ET']) {
      await expect(
        gate().request({ method: method as 'GET', url: url() }, policy()),
      ).rejects.toThrow(TypeError);
    }
    expect(server.requests).toHaveLength(0);
  });

  it('refuses the headers a caller may not set', async () => {
    for (const name of [
      'host',
      'Host',
      'connection',
      'Transfer-Encoding',
      'upgrade',
      'te',
      'proxy-authorization',
      'Proxy-Connection',
      'bad name',
    ]) {
      expect(
        await codeOf(
          gate().request({ method: 'GET', url: url(), headers: { [name]: 'x' } }, policy()),
        ),
      ).toBe('header_not_allowed');
    }
    expect(
      await codeOf(
        gate().request({ method: 'GET', url: url(), headers: { 'x-a': 'a\r\nx-b: b' } }, policy()),
      ),
    ).toBe('header_not_allowed');
    expect(server.requests).toHaveLength(0);
  });

  it('sends a fixed-host connector to the test server through connect', async () => {
    const egress = createTestEgress({
      resolve: { 'hooks.slack.com': ['127.0.0.1'] },
      allowAddresses: ['127.0.0.1'],
      connect: { 'hooks.slack.com': { address: '127.0.0.1', port: server.port } },
    });
    const res = await egress.request(
      { method: 'POST', url: 'https://hooks.slack.com/services/T0/B0/xyz', body: '{"text":"hi"}' },
      { hosts: ['hooks.slack.com'] },
    );
    expect(res.status).toBe(200);
    expect(res.call).toEqual({
      method: 'POST',
      host: 'hooks.slack.com',
      path: '/services/T0/B0/xyz',
    });
    expect(server.requests[0]?.headers.host).toBe('hooks.slack.com');
    expect(server.requests[0]?.path).toBe('/services/T0/B0/xyz');
    // The port check still sees the URL.
    expect(
      await codeOf(
        egress.request(
          { method: 'GET', url: `https://hooks.slack.com:${server.port}/x` },
          { hosts: ['hooks.slack.com'] },
        ),
      ),
    ).toBe('port');
  });

  it('lets only loopback addresses be allowed in a test instance', () => {
    expect(() => createTestEgress({ resolve: {}, allowAddresses: ['10.0.0.1'] })).toThrow(
      TypeError,
    );
  });

  it('verifies certificates normally outside the test factory', async () => {
    const egress = createEgress({
      resolve: async () => ['127.0.0.1'],
      allowAddresses: ['127.0.0.1'],
    });
    expect(await codeOf(egress.request({ method: 'GET', url: url() }, policy()))).toBe('tls');
  });

  it('verifies certificates even when the environment turns verification off', async () => {
    vi.stubEnv('NODE_TLS_REJECT_UNAUTHORIZED', '0');
    const egress = createEgress({
      resolve: async () => ['127.0.0.1'],
      allowAddresses: ['127.0.0.1'],
    });
    expect(await codeOf(egress.request({ method: 'GET', url: url() }, policy()))).toBe('tls');
    expect(server.requests).toHaveLength(0);
  });

  it('refuses a body that is neither text nor bytes, and leaves no timer behind', async () => {
    vi.useFakeTimers();
    try {
      for (const body of [5, null, { text: 'x' }]) {
        await expect(
          gate().request({ method: 'POST', url: url(), body: body as never }, policy()),
        ).rejects.toThrow(TypeError);
      }
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
    expect(server.requests).toHaveLength(0);
  });

  it('reports a refused connection as connect_failed', async () => {
    const port = server.port;
    await server.close();
    expect(await codeOf(gate().request({ method: 'GET', url: url() }, policy()))).toBe(
      'connect_failed',
    );
    server = await startTestServer(() => ({ status: 200 }));
    expect(port).toBeGreaterThan(0);
  });

  it('does not export the factory that can open the gate', () => {
    expect(Object.keys(egressIndex)).not.toContain('createEgress');
    expect(Object.keys(egressIndex)).not.toContain('createTestEgress');
  });
});

describe('egressFromEnv', () => {
  it('refuses a host of the block list', async () => {
    const egress = egressFromEnv({ EGRESS_BLOCKED_HOSTS: '*.bad.test' });
    expect(egress.check('https://api.bad.test/', { hosts: ['*.bad.test'] })).toEqual({
      ok: false,
      code: 'host_blocked',
    });
    expect(
      await codeOf(
        egress.request({ method: 'GET', url: 'https://api.bad.test/' }, { hosts: ['*.bad.test'] }),
      ),
    ).toBe('host_blocked');
  });

  it('throws on an invalid block list entry', () => {
    expect(() => egressFromEnv({ EGRESS_BLOCKED_HOSTS: 'http://x' })).toThrow(TypeError);
    expect(() => egressFromEnv({ EGRESS_BLOCKED_HOSTS: 'ok.test, ,*.also.test' })).not.toThrow();
  });

  it('refuses the platform domains', () => {
    const egress = egressFromEnv({
      APP_DOMAIN: 'erp.test:3001',
      TENANT_DOMAIN: 'tenants.test',
      FALLBACK_EMAIL_DOMAIN: 'mail.erp.test',
      FILES_DOMAIN: 'files.test',
    });
    const open = { hosts: ['*.test', 'erp.test'] };
    for (const host of ['erp.test', 'acme.erp.test', 'x.tenants.test', 'files.test']) {
      expect(egress.check(`https://${host}/`, open)).toEqual({ ok: false, code: 'self_host' });
    }
    expect(egress.check('https://other.test/', open)).toEqual({ ok: true, host: 'other.test' });
  });

  it('refuses a platform domain that is written with a port', () => {
    const egress = egressFromEnv({
      TENANT_DOMAIN: 'tenants.test:3001',
      FALLBACK_EMAIL_DOMAIN: ' mail.erp.test:3001 ',
      FILES_DOMAIN: 'files.test:8443',
    });
    const open = { hosts: ['*.test', 'files.test'] };
    for (const host of ['x.tenants.test', 'in.mail.erp.test', 'files.test']) {
      expect(egress.check(`https://${host}/`, open)).toEqual({ ok: false, code: 'self_host' });
    }
    expect(egress.check('https://partner.test/', { hosts: ['partner.test'] })).toEqual({
      ok: true,
      host: 'partner.test',
    });
  });

  it.each([
    ['sites.test', true],
    [' Sites.Test.:3003 ', true],
    ['', false],
    [undefined, false],
    // One label would refuse every host of that ending; the others are no host name.
    ['test', false],
    ['.', false],
    ['.sites.test', false],
    ['*.sites.test', false],
    ['https://sites.test', false],
    ['sites.test,partner.test', false],
    ['[::1]', false],
  ])('refuses the websites the platform makes, SITES_DOMAIN %j: %s', (value, refuses) => {
    const egress = egressFromEnv({ APP_DOMAIN: 'erp.test', SITES_DOMAIN: value });
    const open = { hosts: ['*.test', '*.sites.test', 'sites.test'] };
    for (const host of ['sites.test', 'acme.sites.test', 'a.b.sites.test']) {
      expect(egress.check(`https://${host}/`, open)).toEqual(
        refuses ? { ok: false, code: 'self_host' } : { ok: true, host },
      );
    }
    for (const host of ['notsites.test', 'sites.test.partner.test', 'partner.test']) {
      expect(egress.check(`https://${host}/`, open)).toEqual({ ok: true, host });
    }
    expect(egress.check('https://acme.erp.test/', open)).toEqual({ ok: false, code: 'self_host' });
  });

  it('reads no variable that opens the gate to a local address', async () => {
    const egress = egressFromEnv({
      EGRESS_BLOCKED_HOSTS: '',
      EGRESS_ALLOW_ADDRESSES: '127.0.0.1',
      EGRESS_RESOLVE: 'localhost=127.0.0.1',
    });
    // localhost would resolve to a loopback address through the real lookup; it is refused
    // before any lookup as a name that exists only on private networks (T08AS13).
    expect(
      await codeOf(
        egress.request(
          { method: 'GET', url: `https://localhost:${server.port}/` },
          {
            hosts: ['localhost'],
            ports: [server.port],
          },
        ),
      ),
    ).toBe('host_blocked');
    expect(server.requests).toHaveLength(0);
  });
});
