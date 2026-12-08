// Secrets of the gate (step T08AS02, design 2.9): injected in header values, path and query
// only after every check; never before the path; unknown or empty names refused before any
// request; values that were injected come back as [secret]; records and errors hold none.
import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EgressError, type EgressPolicy, type EgressRequest, redactSecrets } from '../src/index.ts';
import { injectUrl } from '../src/request.ts';
import {
  createTestEgress,
  startTestServer,
  type TestHandler,
  type TestServer,
} from '../src/testing.ts';

const HOST = 'api.example.com';
const SECRETS = { id: 'ID-7f3a9c', key: 'KEY-55e1b2', hdr: 'HDR-c0ffee', other: 'OTHER-9d9d9d' };
let server: TestServer;
let reply: TestHandler;

beforeEach(async () => {
  reply = () => ({ status: 200, body: 'ok' });
  server = await startTestServer((req) => reply(req));
});
afterEach(async () => {
  await server.close();
});

const policy = (extra: Partial<EgressPolicy> = {}): EgressPolicy => ({
  hosts: [HOST, '*.example.com'],
  ports: [server.port],
  ...extra,
});
const url = (path: string) => `https://${HOST}:${server.port}${path}`;
const gate = (answers: string[] = ['127.0.0.1']) =>
  createTestEgress({
    resolve: { [HOST]: answers, 'evil.example.com': ['127.0.0.1'] },
    allowAddresses: ['127.0.0.1'],
  });

async function errorOf(work: Promise<unknown>): Promise<EgressError> {
  const err = await work.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(EgressError);
  return err as EgressError;
}

describe('secrets', () => {
  it('injects header, path and query placeholders at the server', async () => {
    const res = await gate().request(
      {
        method: 'GET',
        url: url('/v1/{{secret:id}}/items?key={{secret:key}}&plain=1'),
        headers: { 'x-api-key': '{{secret:hdr}}', authorization: 'Bearer {{secret:hdr}}' },
        secrets: SECRETS,
      },
      policy(),
    );
    const seen = server.requests[0];
    expect(seen?.path).toBe(`/v1/${SECRETS.id}/items`);
    expect(seen?.query).toEqual({ key: SECRETS.key, plain: '1' });
    expect(seen?.headers['x-api-key']).toBe(SECRETS.hdr);
    expect(seen?.headers.authorization).toBe(`Bearer ${SECRETS.hdr}`);
    expect(res.call).toEqual({ method: 'GET', host: HOST, path: '/v1/{{secret:id}}/items' });
    expect(JSON.stringify(res.call)).not.toContain('key=');
  });

  it('injects a placeholder in a query without a path', async () => {
    await gate().request(
      { method: 'GET', url: `https://${HOST}:${server.port}?k={{secret:key}}`, secrets: SECRETS },
      policy(),
    );
    expect(server.requests[0]?.query.k).toBe(SECRETS.key);
  });

  it('refuses a placeholder before the path', async () => {
    const before = [
      `https://{{secret:id}}.example.com:${server.port}/`,
      `https://${HOST}{{secret:id}}:${server.port}/`,
      `https://${HOST}:{{secret:id}}/`,
      `https://${HOST}:${server.port}{{secret:id}}/x`,
      `https://u:{{secret:id}}@${HOST}:${server.port}/`,
      `https://{{secret:id}}@${HOST}:${server.port}/`,
      `{{secret:id}}://${HOST}:${server.port}/`,
      `https://{{secret:id}}/x`,
    ];
    for (const target of before) {
      const err = await errorOf(
        gate().request({ method: 'GET', url: target, secrets: SECRETS }, policy()),
      );
      expect(err.code, target).toBe('host_not_allowed');
    }
    expect(server.requests).toHaveLength(0);
  });

  it('refuses an unknown or empty secret before any request', async () => {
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
    const cases: Omit<EgressRequest, 'method'>[] = [
      { url: url('/{{secret:missing}}'), secrets: SECRETS },
      { url: url('/x'), headers: { 'x-k': '{{secret:missing}}' }, secrets: SECRETS },
      { url: url('/x?k={{secret:empty}}'), secrets: { ...SECRETS, empty: '' } },
      { url: url('/x'), headers: { 'x-k': '{{secret:empty}}' }, secrets: { empty: '' } },
      { url: url('/{{secret:id}}') },
      { url: url('/{{secret:toString}}'), secrets: {} },
    ];
    for (const req of cases) {
      const err = await errorOf(egress.request({ method: 'GET', ...req }, policy()));
      expect(err.code).toBe('secret_unknown');
    }
    expect(server.requests).toHaveLength(0);
    expect(asked).toBe(cases.length);
  });

  it('refuses a value that would change the host', async () => {
    const changes = [
      { url: `https://${HOST}{{secret:h}}/x`, secrets: { h: '.evil.example.com' } },
      { url: `https://api{{secret:h}}/x`, secrets: { h: '.example.com' } },
      { url: `https://{{secret:h}}/x`, secrets: { h: `${HOST}:${server.port}` } },
    ];
    for (const req of changes) {
      const err = await errorOf(gate().request({ method: 'GET', ...req }, policy()));
      expect(err.code).toBe('host_not_allowed');
    }
    expect(server.requests).toHaveLength(0);
    // The last net: the final URL is parsed again and compared with the checked one.
    const checked = { host: HOST, port: 443 };
    expect(() => injectUrl('https://{{secret:h}}/x', { h: 'evil.example.com' }, checked)).toThrow(
      EgressError,
    );
    expect(() => injectUrl(`https://${HOST}{{secret:h}}/x`, { h: ':8443' }, checked)).toThrow(
      EgressError,
    );
    expect(() =>
      injectUrl(`https://${HOST}{{secret:h}}/x`, { h: '@evil.example.com' }, checked),
    ).toThrow(EgressError);
    expect(
      injectUrl(`https://${HOST}/{{secret:h}}`, { h: '@evil.example.com' }, checked).host,
    ).toBe(HOST);
  });

  it('keeps the host when a path value holds URL syntax', async () => {
    for (const value of [
      '@evil.example.com',
      '\\\\evil.example.com',
      '//evil.example.com',
      '../..',
    ]) {
      await gate().request(
        { method: 'GET', url: url('/a/{{secret:v}}'), secrets: { v: value } },
        policy(),
      );
    }
    expect(server.requests).toHaveLength(4);
    for (const r of server.requests) expect(r.headers.host).toBe(`${HOST}:${server.port}`);
  });

  it('refuses a value that would split a header', async () => {
    const err = await errorOf(
      gate().request(
        {
          method: 'GET',
          url: url('/'),
          headers: { 'x-k': '{{secret:v}}' },
          secrets: { v: 'a\r\nx-evil: 1' },
        },
        policy(),
      ),
    );
    expect(err.code).toBe('header_not_allowed');
    expect(server.requests).toHaveLength(0);
  });

  it('redacts an echoed secret in body and headers, and only an injected one', async () => {
    reply = (req) => ({
      status: 200,
      headers: { 'x-echo': `got ${req.headers['x-api-key']}`, 'x-other': SECRETS.other },
      body: `key=${req.query.key} hdr=${req.headers['x-api-key']} other=${SECRETS.other}`,
    });
    const res = await gate().request(
      {
        method: 'GET',
        url: url('/echo?key={{secret:key}}'),
        headers: { 'x-api-key': '{{secret:hdr}}' },
        secrets: SECRETS,
      },
      policy(),
    );
    const body = new TextDecoder().decode(res.body);
    expect(body).toBe(`key=[secret] hdr=[secret] other=${SECRETS.other}`);
    expect(res.headers['x-echo']).toBe('got [secret]');
    expect(res.headers['x-other']).toBe(SECRETS.other);
  });

  it('redacts an injected value that comes back percent-encoded', async () => {
    // The server echoes the request target as it arrived: the value is percent-encoded there.
    reply = (req) => ({ status: 200, headers: { 'x-target': req.url }, body: req.url });
    const value = 'p\u00e4ss w/rd+1';
    const res = await gate().request(
      { method: 'GET', url: url('/e/{{secret:v}}?k={{secret:v}}'), secrets: { v: value } },
      policy(),
    );
    const seen = server.requests[0]?.url ?? '';
    expect(seen).not.toContain(value);
    expect(seen).toContain('p%C3%A4ss%20w/rd');
    const body = new TextDecoder().decode(res.body);
    expect(body).toBe('/e/[secret]?k=[secret]');
    expect(res.headers['x-target']).toBe('/e/[secret]?k=[secret]');
  });

  it('never injects or redacts an empty value', async () => {
    reply = () => ({ status: 200, body: 'abc' });
    const res = await gate().request(
      { method: 'GET', url: url('/'), secrets: { empty: '' } },
      policy(),
    );
    expect(new TextDecoder().decode(res.body)).toBe('abc');
    expect(redactSecrets('abc', { empty: '' })).toBe('abc');
  });

  it('redactSecrets replaces every occurrence, longest value first', () => {
    expect(redactSecrets('a SEC b SEC SECRET', { a: 'SEC', b: 'SECRET' })).toBe(
      'a [secret] b [secret] [secret]',
    );
    expect(redactSecrets('nothing here', {})).toBe('nothing here');
  });

  it('keeps every secret value and the query out of every error', async () => {
    const req = (path: string) => ({
      method: 'GET' as const,
      url: url(path),
      headers: { 'x-api-key': '{{secret:hdr}}' },
      secrets: SECRETS,
    });
    const errors: EgressError[] = [];
    reply = () => ({ hang: true });
    errors.push(
      await errorOf(
        gate().request(req('/{{secret:id}}?key={{secret:key}}'), policy({ timeoutMs: 300 })),
      ),
    );
    reply = () => ({ status: 200, body: `${SECRETS.id}${SECRETS.key}${SECRETS.hdr}` });
    errors.push(
      await errorOf(
        gate().request(req('/{{secret:id}}?key={{secret:key}}'), policy({ maxResponseBytes: 5 })),
      ),
    );
    errors.push(
      await errorOf(gate(['10.0.0.1']).request(req('/{{secret:id}}?key={{secret:key}}'), policy())),
    );
    errors.push(
      await errorOf(gate().request({ ...req('/{{secret:id}}?key={{secret:missing}}') }, policy())),
    );
    errors.push(
      await errorOf(
        gate().request(req(`/{{secret:id}}?key=${SECRETS.key}`), { hosts: ['other.example.com'] }),
      ),
    );
    reply = (r) =>
      r.path.startsWith('/r')
        ? { status: 302, headers: { location: `/r${r.url}` } }
        : { status: 200 };
    errors.push(
      await errorOf(
        gate().request(req('/r/{{secret:id}}?key={{secret:key}}'), policy({ maxRedirects: 2 })),
      ),
    );
    const closed = server.port;
    await server.close();
    errors.push(await errorOf(gate().request(req('/{{secret:id}}?key={{secret:key}}'), policy())));
    server = await startTestServer(() => ({ status: 200 }));
    expect(closed).toBeGreaterThan(0);

    expect(errors.map((e) => e.code)).toEqual([
      'timeout',
      'response_too_large',
      'address_not_public',
      'secret_unknown',
      'port',
      'too_many_redirects',
      'connect_failed',
    ]);
    for (const err of errors) {
      expect(err.cause).toBeUndefined();
      const shown = `${inspect(err, { depth: 10 })}\n${JSON.stringify(err)}\n${err.message}\n${err.stack}`;
      for (const value of Object.values(SECRETS)) expect(shown).not.toContain(value);
      expect(shown).not.toContain('key=');
      expect(shown).not.toContain('?');
      expect(err.call?.host).toBe(HOST);
    }
    expect(errors[0]?.call?.path).toBe('/{{secret:id}}');
  });
});
