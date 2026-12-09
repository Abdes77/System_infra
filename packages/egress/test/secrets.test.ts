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

  it('redacts a value in the form the URL serializer sent it in', async () => {
    // The server echoes the request target as it arrived. The serializer encodes less than
    // encodeURI does (| ^ [ ] % stay), encodes ' in a query only, writes \ as / in a path and
    // drops a tab.
    reply = (req) => ({ status: 200, headers: { 'x-target': req.url }, body: req.url });
    for (const value of ['a b|c', 'a%zz b', "it's a", 'a^b c', 'a[b] c', 'x\\y z', 'tab\tin']) {
      const res = await gate().request(
        { method: 'GET', url: url('/e/{{secret:v}}/t?k={{secret:v}}&z=1'), secrets: { v: value } },
        policy(),
      );
      expect(new TextDecoder().decode(res.body)).toBe('/e/[secret]/t?k=[secret]&z=1');
      expect(res.headers['x-target']).toBe('/e/[secret]/t?k=[secret]&z=1');
    }
    const seen = server.requests.map((r) => r.url);
    expect(seen[0]).toBe('/e/a%20b|c/t?k=a%20b|c&z=1');
    expect(seen[2]).toBe("/e/it's%20a/t?k=it%27s%20a&z=1");
    expect(seen[5]).toBe('/e/x/y%20z/t?k=x\\y%20z&z=1');
    expect(seen[6]).toBe('/e/tabin/t?k=tabin&z=1');
  });

  it('redacts what was sent of a value the URL parser cut short', async () => {
    reply = (req) => ({ status: 200, body: req.url });
    // Cut at '#': only what stands before it is sent.
    const cut = await gate().request(
      { method: 'GET', url: url('/e/{{secret:v}}/t'), secrets: { v: 'KEY-55e1b2#frag' } },
      policy(),
    );
    expect(server.requests[0]?.url).toBe('/e/KEY-55e1b2');
    expect(new TextDecoder().decode(cut.body)).toBe('/e/[secret]');
    // White space at the end of the URL is removed.
    const trimmed = await gate().request(
      { method: 'GET', url: url('/e?k={{secret:v}}'), secrets: { v: 'KEY-55e1b2 ' } },
      policy(),
    );
    expect(server.requests[1]?.url).toBe('/e?k=KEY-55e1b2');
    expect(new TextDecoder().decode(trimmed.body)).toBe('/e?k=[secret]');
  });

  it('does not shorten a value that went into a header only', async () => {
    reply = () => ({ status: 200, body: 'KEY-55 and KEY-55#e1b2' });
    const res = await gate().request(
      {
        method: 'GET',
        url: url('/'),
        headers: { 'x-api-key': '{{secret:v}}' },
        secrets: { v: 'KEY-55#e1b2' },
      },
      policy(),
    );
    expect(new TextDecoder().decode(res.body)).toBe('KEY-55 and [secret]');
  });

  it('redacts a header value that comes back as the bytes it was sent in', async () => {
    // Node sends a header value one byte per character; a server that echoes those bytes
    // answers the value in latin1, not in UTF-8.
    const value = 'clé-secrète';
    reply = (req) => ({
      status: 200,
      body: Buffer.from(`key=${req.headers['x-api-key']} `, 'latin1'),
    });
    const res = await gate().request(
      {
        method: 'GET',
        url: url('/'),
        headers: { 'x-api-key': '{{secret:v}}' },
        secrets: { v: value },
      },
      policy(),
    );
    expect(server.requests[0]?.headers['x-api-key']).toBe(value);
    expect(Buffer.from(res.body).toString('latin1')).toBe('key=[secret] ');
  });

  it('redacts a value that comes back escaped as a JSON string', async () => {
    // JSON.stringify escapes " and \; PHP's json_encode also writes / as \/.
    const value = 'pa"ss\\w/rd+1=';
    reply = (req) => {
      const json = JSON.stringify({ key: req.headers['x-api-key'] });
      return { status: 200, body: `${json}\n${json.replace(/\//g, '\\/')}` };
    };
    const res = await gate().request(
      {
        method: 'GET',
        url: url('/'),
        headers: { 'x-api-key': '{{secret:v}}' },
        secrets: { v: value },
      },
      policy(),
    );
    expect(server.requests[0]?.headers['x-api-key']).toBe(value);
    expect(new TextDecoder().decode(res.body)).toBe('{"key":"[secret]"}\n{"key":"[secret]"}');
  });

  it('redacts a large answer of a hostile server without holding the thread', async () => {
    // Values and answer are both the tenant's: each value fits for 2 000 letters at every place
    // of the body before it fails, in each of its forms.
    const secrets = {
      a: `${'a'.repeat(2040)} "/${'a'.repeat(2040)}`,
      b: `${'a'.repeat(2030)} "/${'a'.repeat(2040)}`,
      c: `${'a'.repeat(2020)} "/${'a'.repeat(2040)}`,
    };
    reply = (req) => ({
      status: 200,
      headers: { 'x-echo': String(req.headers['x-a']) },
      body: 'a'.repeat(1_048_576),
    });
    const started = performance.now();
    const res = await gate().request(
      {
        method: 'GET',
        url: url('/'),
        headers: { 'x-a': '{{secret:a}}', 'x-b': '{{secret:b}}', 'x-c': '{{secret:c}}' },
        secrets,
      },
      policy(),
    );
    expect(performance.now() - started).toBeLessThan(3000);
    expect(res.body.byteLength).toBe(1_048_576);
    expect(res.headers['x-echo']).toBe('[secret]');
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

  it('redactSecrets works in one pass: a short value does not reach into [secret]', () => {
    expect(redactSecrets('KEY-1 e', { a: 'KEY-1', b: 'e' })).toBe('[secret] [secret]');
    expect(redactSecrets('a.b (c)', { a: 'a.b', b: '(c)' })).toBe('[secret] [secret]');
    expect(redactSecrets('axb', { a: 'a.b' })).toBe('axb');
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
