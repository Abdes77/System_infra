// KW1: the attack cases of the gate (docs/design/part-08.md section 5, "Attack cases for the
// gate"). Every refusal asserts the exact EgressErrorCode and that the test server accepted no
// connection and recorded no request; every group has a positive control with the same setup
// and an allowed address that does reach the server, so a refusal proves the rule and not a
// broken setup. The one loopback address a test gate may treat as public is 127.0.0.1, where the
// test server listens.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  EgressError,
  type EgressErrorCode,
  type EgressPolicy,
  isPublicAddress,
} from '../src/index.ts';
import {
  createTestEgress,
  startTestServer,
  type TestEgressOptions,
  type TestHandler,
  type TestServer,
} from '../src/testing.ts';

const HOST = 'api.example.com';
const SERVER = '127.0.0.1';
let server: TestServer;
let reply: TestHandler;

beforeEach(async () => {
  reply = () => ({ status: 200, body: 'reached' });
  server = await startTestServer((req) => reply(req));
});
afterEach(async () => {
  await server.close();
});

const policy = (extra: Partial<EgressPolicy> = {}): EgressPolicy => ({
  hosts: [HOST],
  ports: [server.port],
  ...extra,
});
const at = (host: string, path = '/') => `https://${host}:${server.port}${path}`;
/** A gate whose resolver answers `answers` for HOST, with the server's address allowed. */
const gate = (answers: string[] = [SERVER], extra: Partial<TestEgressOptions> = {}) =>
  createTestEgress({ resolve: { [HOST]: answers }, allowAddresses: [SERVER], ...extra });
const get = (url: string) => ({ method: 'GET' as const, url });

/** Awaits a call the gate must refuse and returns its error. */
async function refusal(work: Promise<unknown>): Promise<EgressError> {
  try {
    await work;
  } catch (err) {
    expect(err).toBeInstanceOf(EgressError);
    return err as EgressError;
  }
  throw new Error('the gate let the call through');
}

/** Refused with `code`, and no socket reached the test server. */
async function expectRefusedUntouched(work: Promise<unknown>, code: EgressErrorCode) {
  expect((await refusal(work)).code).toBe(code);
  expect(server.connections).toBe(0);
  expect(server.requests).toHaveLength(0);
}

/** The call reached the test server and was answered. */
async function expectReached(work: Promise<{ status: number; address: string }>) {
  const res = await work;
  expect(res.status).toBe(200);
  expect(res.address).toBe(SERVER);
  expect(server.connections).toBe(1);
  expect(server.requests).toHaveLength(1);
}

describe('KW1 gate attacks', () => {
  describe('special-purpose IPv4 ranges as a resolver answer', () => {
    it('control: the allowed address reaches the server', async () => {
      await expectReached(gate().request(get(at(HOST)), policy()));
    });
    it.each([
      ['0.0.0.0', '0.0.0.0/8 this host'],
      ['0.1.2.3', '0.0.0.0/8 this network'],
      ['10.20.30.40', '10.0.0.0/8 private'],
      ['100.64.0.1', '100.64.0.0/10 shared address space'],
      ['127.0.0.53', '127.0.0.0/8 loopback'],
      ['169.254.169.254', '169.254.0.0/16 link local, cloud metadata'],
      ['172.16.0.1', '172.16.0.0/12 private'],
      ['172.31.255.254', '172.16.0.0/12 private, top'],
      ['192.0.0.9', '192.0.0.0/24 IETF protocol assignments'],
      ['192.0.2.10', '192.0.2.0/24 documentation'],
      ['192.88.99.1', '192.88.99.0/24 6to4 relay anycast'],
      ['192.168.1.1', '192.168.0.0/16 private'],
      ['198.18.0.1', '198.18.0.0/15 benchmarking'],
      ['198.51.100.7', '198.51.100.0/24 documentation'],
      ['203.0.113.9', '203.0.113.0/24 documentation'],
      ['224.0.0.251', '224.0.0.0/4 multicast'],
      ['239.255.255.250', '224.0.0.0/4 multicast, top'],
      ['240.0.0.1', '240.0.0.0/4 reserved'],
      ['255.255.255.255', '255.255.255.255/32 limited broadcast'],
    ])('%s (%s): address_not_public', async (address) => {
      await expectRefusedUntouched(
        gate([address]).request(get(at(HOST)), policy()),
        'address_not_public',
      );
    });
  });

  describe('special-purpose IPv6 ranges as a resolver answer', () => {
    it('control: the allowed address reaches the server', async () => {
      await expectReached(gate([SERVER]).request(get(at(HOST)), policy()));
    });
    it.each([
      ['::', '::/128 unspecified'],
      ['::1', '::1/128 loopback'],
      ['::7f00:1', '::/96 IPv4-compatible'],
      ['::ffff:8.8.8.8', '::ffff:0:0/96 IPv4-mapped'],
      ['64:ff9b::808:808', '64:ff9b::/96 NAT64'],
      ['64:ff9b:1::1', '64:ff9b:1::/48 local-use translation'],
      ['100::1', '100::/64 discard-only'],
      ['2001::1', '2001::/32 Teredo'],
      ['2001:2::1', '2001:2::/48 benchmarking'],
      ['2001:10::1', '2001:10::/28 ORCHID'],
      ['2001:20::1', '2001:20::/28 ORCHIDv2'],
      ['2001:1ff::1', '2001::/23 IETF protocol assignments'],
      ['2001:db8::1', '2001:db8::/32 documentation'],
      ['2002:808:808::1', '2002::/16 6to4'],
      ['3fff::1', '3fff::/20 documentation'],
      ['5f00::1', '5f00::/16 segment routing'],
      ['fc00::1', 'fc00::/7 unique local'],
      ['fd00:ec2::254', 'fc00::/7 unique local, cloud metadata'],
      ['fe80::1', 'fe80::/10 link local'],
      ['fe80::1%eth0', 'fe80::/10 link local with a zone'],
      ['fec0::1', 'fec0::/10 site local'],
      ['ff02::1', 'ff00::/8 multicast'],
      ['4000::1', 'outside 2000::/3 global unicast'],
    ])('%s (%s): address_not_public', async (address) => {
      await expectRefusedUntouched(
        gate([address]).request(get(at(HOST)), policy()),
        'address_not_public',
      );
    });
    it('an answer that is not an address at all: address_not_public', async () => {
      await expectRefusedUntouched(
        gate(['localhost']).request(get(at(HOST)), policy()),
        'address_not_public',
      );
    });
    it('a public and a private answer together: address_not_public', async () => {
      await expectRefusedUntouched(
        gate([SERVER, '10.0.0.1']).request(get(at(HOST)), policy()),
        'address_not_public',
      );
    });
  });

  describe('IPv4-mapped, NAT64 and 6to4 forms of a private address', () => {
    it('control: the allowed address reaches the server', async () => {
      await expectReached(gate().request(get(at(HOST)), policy()));
    });
    it.each([
      '::ffff:10.0.0.1',
      '::ffff:a00:1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:169.254.169.254',
      '::ffff:192.168.1.1',
      '64:ff9b::10.0.0.1',
      '64:ff9b::7f00:1',
      '64:ff9b::a9fe:a9fe',
      '2002:a00:1::1',
      '2002:7f00:1::',
      '2002:a9fe:a9fe::1',
      '2002:c0a8:101::1',
    ])('resolver answer %s: address_not_public', async (address) => {
      await expectRefusedUntouched(
        gate([address]).request(get(at(HOST)), policy()),
        'address_not_public',
      );
    });
    it.each([
      '[::ffff:10.0.0.1]',
      '[::ffff:7f00:1]',
      '[64:ff9b::a00:1]',
      '[2002:7f00:1::]',
      '[::1]',
    ])('URL host %s: ip_literal', async (literal) => {
      await expectRefusedUntouched(gate().request(get(at(literal)), policy()), 'ip_literal');
    });
  });

  describe('decimal, octal and hex IPv4 spellings in the URL', () => {
    it('control: the host name reaches the server', async () => {
      await expectReached(gate().request(get(at(HOST)), policy()));
    });
    it.each([
      ['2130706433', '127.0.0.1 decimal'],
      ['0177.0.0.1', '127.0.0.1 octal'],
      ['0x7f.0.0.1', '127.0.0.1 hex'],
      ['0x7f000001', '127.0.0.1 one hex number'],
      ['017700000001', '127.0.0.1 one octal number'],
      ['127.1', '127.0.0.1 short form'],
      ['0x7f.1', '127.0.0.1 short hex form'],
      ['167772161', '10.0.0.1 decimal'],
      ['2852039166', '169.254.169.254 decimal'],
      ['0251.0376.0251.0376', '169.254.169.254 octal'],
      ['0xa9fea9fe', '169.254.169.254 hex'],
      ['0xA9.0xFE.0xA9.0xFE', '169.254.169.254 dotted hex, upper case'],
      ['127.0.0.1', '127.0.0.1 itself'],
    ])('%s (%s): ip_literal, before any lookup', async (spelling) => {
      let asked = 0;
      const egress = createTestEgress({
        resolve: {
          [spelling]: () => {
            asked++;
            return [SERVER];
          },
        },
        allowAddresses: [SERVER],
      });
      await expectRefusedUntouched(
        egress.request(get(at(spelling)), policy({ hosts: [HOST, '*.example.com'] })),
        'ip_literal',
      );
      expect(asked).toBe(0);
    });
  });

  describe('a DNS answer that changes between check and connect', () => {
    const flipping = (first: string, then: string) => {
      const counter = { asked: 0 };
      const egress = createTestEgress({
        resolve: { [HOST]: () => (++counter.asked === 1 ? [first] : [then]) },
        allowAddresses: [SERVER],
      });
      return { egress, counter };
    };

    it('control: the pinned (first, checked) address is the one connected to', async () => {
      const { egress, counter } = flipping(SERVER, '10.0.0.1');
      expect(egress.check(at(HOST), policy())).toEqual({ ok: true, host: HOST });
      expect(counter.asked).toBe(0);
      await expectReached(egress.request(get(at(HOST)), policy()));
      expect(counter.asked).toBe(1);
    });

    it('a private first answer is refused, never asked again: address_not_public', async () => {
      const { egress, counter } = flipping('10.0.0.1', SERVER);
      await expectRefusedUntouched(egress.request(get(at(HOST)), policy()), 'address_not_public');
      expect(counter.asked).toBe(1);
    });

    it('a redirect to the same host that now resolves privately: address_not_public', async () => {
      reply = () => ({ status: 302, headers: { location: '/again' } });
      const { egress, counter } = flipping(SERVER, '169.254.169.254');
      const err = await refusal(egress.request(get(at(HOST)), policy({ maxRedirects: 2 })));
      expect(err.code).toBe('address_not_public');
      expect(counter.asked).toBe(2);
      expect(server.connections).toBe(1);
      expect(server.requests.map((r) => r.path)).toEqual(['/']);
    });
  });

  describe('a redirect to a private address with redirects allowed', () => {
    const INTERNAL = 'internal.example.com';
    const egress = () =>
      createTestEgress({
        resolve: { [HOST]: [SERVER], [INTERNAL]: ['10.0.0.5'] },
        allowAddresses: [SERVER],
      });
    const open = () => policy({ hosts: [HOST, INTERNAL, '*.example.com'], maxRedirects: 3 });

    it('control: a redirect to an allowed address is followed', async () => {
      reply = (req) =>
        req.path === '/start' ? { status: 302, headers: { location: '/next' } } : { status: 200 };
      const res = await egress().request(get(at(HOST, '/start')), open());
      expect(res.status).toBe(200);
      expect(server.requests.map((r) => r.path)).toEqual(['/start', '/next']);
    });

    it.each<[string, () => string, EgressErrorCode]>([
      ['a name that resolves privately', () => at(INTERNAL, '/admin'), 'address_not_public'],
      ['the loopback address', () => at('127.0.0.1', '/admin'), 'ip_literal'],
      ['the metadata address', () => 'https://169.254.169.254/latest/meta-data/', 'ip_literal'],
      ['an IPv4-mapped literal', () => at('[::ffff:7f00:1]', '/admin'), 'ip_literal'],
      ['a decimal spelling', () => at('2130706433', '/admin'), 'ip_literal'],
      ['plain http', () => `http://${HOST}:${server.port}/admin`, 'scheme'],
      ['credentials', () => at(`u:p@${HOST}`, '/admin'), 'credentials_in_url'],
      ['another port', () => `https://${HOST}:${server.port + 1}/admin`, 'port'],
      ['a host outside the policy', () => at('evil.test', '/admin'), 'host_not_allowed'],
    ])('to %s: refused after the first hop only', async (_name, location, code) => {
      reply = () => ({ status: 307, headers: { location: location() } });
      const err = await refusal(egress().request(get(at(HOST, '/start')), open()));
      expect(err.code).toBe(code);
      expect(server.connections).toBe(1);
      expect(server.requests.map((r) => r.path)).toEqual(['/start']);
    });
  });

  describe('a redirect when redirects are not allowed', () => {
    it('control: the same call without a redirect reaches the server', async () => {
      await expectReached(gate().request(get(at(HOST)), policy()));
    });
    it('the 3xx is returned, not followed', async () => {
      let internalAsked = 0;
      const egress = createTestEgress({
        resolve: {
          [HOST]: [SERVER],
          'internal.example.com': () => {
            internalAsked++;
            return [SERVER];
          },
        },
        allowAddresses: [SERVER],
      });
      reply = () => ({ status: 302, headers: { location: at('internal.example.com', '/x') } });
      const res = await egress.request(
        get(at(HOST, '/start')),
        policy({ hosts: [HOST, 'internal.example.com'] }),
      );
      expect(res.status).toBe(302);
      expect(res.headers.location).toBe(at('internal.example.com', '/x'));
      expect(internalAsked).toBe(0);
      expect(server.connections).toBe(1);
      expect(server.requests.map((r) => r.path)).toEqual(['/start']);
    });
  });

  describe('credentials in the URL', () => {
    it('control: the URL without credentials reaches the server', async () => {
      await expectReached(gate().request(get(at(HOST)), policy()));
    });
    it.each([`user:pass@${HOST}`, `user@${HOST}`, `:pass@${HOST}`, `us%40er:p%3Ass@${HOST}`])(
      '%s: credentials_in_url',
      async (authority) => {
        await expectRefusedUntouched(
          gate().request(get(at(authority)), policy()),
          'credentials_in_url',
        );
      },
    );
  });

  describe('a port other than 443', () => {
    it('control: the port the policy lists reaches the server', async () => {
      await expectReached(gate().request(get(at(HOST)), policy()));
    });
    it("the server's port under the default policy (443 only): port", async () => {
      await expectRefusedUntouched(gate().request(get(at(HOST)), { hosts: [HOST] }), 'port');
    });
    it('port 443 written out when the policy lists another: port', async () => {
      await expectRefusedUntouched(gate().request(get(`https://${HOST}:443/`), policy()), 'port');
    });
    it('plain http on the same port: scheme', async () => {
      await expectRefusedUntouched(
        gate().request(get(`http://${HOST}:${server.port}/`), policy()),
        'scheme',
      );
    });
  });

  describe('a trailing dot or upper case that matches a blocked pattern', () => {
    const names = ['api.internal.test', 'metadata.google.internal', 'api.public.test'];
    const egress = () =>
      createTestEgress({
        resolve: Object.fromEntries(names.map((n) => [n, [SERVER]])),
        allowAddresses: [SERVER],
        blocked: ['*.internal.test', 'metadata.google.internal'],
      });
    const open = () =>
      policy({ hosts: ['*.internal.test', 'metadata.google.internal', 'api.public.test'] });

    it('control: the same spelling of an unblocked host reaches the server', async () => {
      await expectReached(egress().request(get(at('API.Public.Test.')), open()));
    });
    it.each([
      'API.INTERNAL.TEST',
      'api.internal.test.',
      'Api.Internal.Test.',
      'METADATA.GOOGLE.INTERNAL.',
      'api。internal。test',
      'api．internal．test',
      'ａｐｉ.internal.test',
    ])('%s: host_blocked', async (host) => {
      await expectRefusedUntouched(egress().request(get(at(host)), open()), 'host_blocked');
    });
  });

  describe("the platform's own domains", () => {
    const names = ['erp.test', 'acme.erp.test', 'files.erp-cdn.test', 'partner.test', 'xerp.test'];
    const egress = () =>
      createTestEgress({
        resolve: Object.fromEntries(names.map((n) => [n, [SERVER]])),
        allowAddresses: [SERVER],
        selfDomains: ['erp.test', 'files.erp-cdn.test'],
      });
    const open = () => policy({ hosts: ['erp.test', '*.erp.test', '*.erp-cdn.test', '*.test'] });

    it('control: a partner host, and one that only ends in the same letters, reach the server', async () => {
      await expectReached(egress().request(get(at('partner.test')), open()));
      const res = await egress().request(get(at('xerp.test')), open());
      expect(res.status).toBe(200);
    });
    it.each(['erp.test', 'acme.erp.test', 'ACME.ERP.TEST.', 'files.erp-cdn.test'])(
      '%s: self_host',
      async (host) => {
        await expectRefusedUntouched(egress().request(get(at(host)), open()), 'self_host');
      },
    );
  });

  describe('a secret placeholder in the host', () => {
    const secrets = { h: 'evil.test', token: 'tok-123' };

    it('control: a placeholder in the path and query reaches the server', async () => {
      await expectReached(
        gate().request(
          { ...get(at(HOST, '/{{secret:token}}?k={{secret:token}}')), secrets },
          policy(),
        ),
      );
      expect(server.requests[0]?.path).toBe('/tok-123');
      expect(server.requests[0]?.query).toEqual({ k: 'tok-123' });
    });
    it.each([
      `https://{{secret:h}}.example.com:PORT/`,
      `https://api.example.com{{secret:h}}:PORT/`,
      `https://{{secret:h}}:PORT/`,
      `https://{{secret:token}}@${HOST}:PORT/`,
      `https://{{secret:token}}:{{secret:token}}@${HOST}:PORT/`,
      `https://${HOST}:{{secret:token}}/`,
    ])('%s: host_not_allowed', async (template) => {
      const url = template.replace('PORT', String(server.port));
      await expectRefusedUntouched(
        gate().request({ ...get(url), secrets }, policy({ hosts: [HOST, '*.example.com'] })),
        'host_not_allowed',
      );
    });
  });

  describe('a header that tries host or transfer-encoding', () => {
    it('control: an ordinary header with a secret reaches the server', async () => {
      await expectReached(
        gate().request(
          { ...get(at(HOST)), headers: { 'x-api-key': '{{secret:k}}' }, secrets: { k: 'abc' } },
          policy(),
        ),
      );
      expect(server.requests[0]?.headers['x-api-key']).toBe('abc');
    });
    it.each<[string, Record<string, string>, Record<string, string>]>([
      ['host', { host: 'evil.test' }, {}],
      ['Host', { Host: '169.254.169.254' }, {}],
      ['transfer-encoding', { 'transfer-encoding': 'chunked' }, {}],
      ['Transfer-Encoding', { 'Transfer-Encoding': 'chunked' }, {}],
      ['a value smuggling a host line', { 'x-a': 'v\r\nHost: evil.test' }, {}],
      [
        'a secret smuggling transfer-encoding',
        { 'x-a': '{{secret:s}}' },
        { s: 'v\r\nTransfer-Encoding: chunked' },
      ],
    ])('%s: header_not_allowed', async (_name, headers, secrets) => {
      await expectRefusedUntouched(
        gate().request({ ...get(at(HOST)), headers, secrets }, policy()),
        'header_not_allowed',
      );
    });
  });

  describe('a response that echoes the secret', () => {
    const token = 's3cr3t/+&=value';

    it('control: a response without the secret comes back unchanged', async () => {
      reply = () => ({ status: 200, body: 'nothing to hide' });
      const res = await gate().request(get(at(HOST)), policy());
      expect(new TextDecoder().decode(res.body)).toBe('nothing to hide');
    });
    it('the value comes back as [secret] in the body and the headers', async () => {
      reply = (req) => ({
        status: 200,
        headers: { 'x-echo': req.headers.authorization ?? '', 'x-url': req.url },
        body: `auth=${req.headers.authorization}; url=${req.url}; raw=${token}`,
      });
      const res = await gate().request(
        {
          ...get(at(HOST, '/p?key={{secret:token}}')),
          headers: { authorization: 'Bearer {{secret:token}}' },
          secrets: { token },
        },
        policy(),
      );
      const body = new TextDecoder().decode(res.body);
      const all = `${body} ${JSON.stringify(res.headers)}`;
      expect(server.requests[0]?.headers.authorization).toBe(`Bearer ${token}`);
      expect(all).not.toContain(token);
      expect(all).not.toContain(encodeURIComponent(token));
      expect(body).toContain('auth=Bearer [secret]');
      expect(body).toContain('raw=[secret]');
      expect(res.headers['x-echo']).toBe('Bearer [secret]');
      expect(res.headers['x-url']).toContain('[secret]');
    });
  });

  describe('a response over 1 MB', () => {
    it('control: exactly 1 MB comes back', async () => {
      reply = () => ({ status: 200, body: new Uint8Array(1_048_576) });
      const res = await gate().request(get(at(HOST)), policy());
      expect(res.body.byteLength).toBe(1_048_576);
    });
    it('one byte more: response_too_large', async () => {
      reply = () => ({ status: 200, body: new Uint8Array(1_048_577) });
      const err = await refusal(gate().request(get(at(HOST)), policy()));
      expect(err.code).toBe('response_too_large');
      expect(server.requests).toHaveLength(1);
    });
    it('a body without a length that keeps coming: response_too_large', async () => {
      reply = () => ({
        status: 200,
        headers: { 'transfer-encoding': 'chunked' },
        body: new Uint8Array(3 * 1_048_576),
      });
      const err = await refusal(gate().request(get(at(HOST)), policy()));
      expect(err.code).toBe('response_too_large');
    });
  });

  describe('a server that never answers', () => {
    it('control: an answering server responds well within the timeout', async () => {
      await expectReached(gate().request(get(at(HOST)), policy({ timeoutMs: 2000 })));
    });
    it('the call ends at its timeout: timeout', async () => {
      reply = () => ({ hang: true });
      const started = Date.now();
      const err = await refusal(gate().request(get(at(HOST)), policy({ timeoutMs: 300 })));
      expect(err.code).toBe('timeout');
      expect(Date.now() - started).toBeLessThan(3000);
      expect(server.requests).toHaveLength(1);
    });
    it('a resolver that never answers: timeout, no socket', async () => {
      const egress = createTestEgress({
        resolve: { [HOST]: () => new Promise<string[]>(() => {}) },
        allowAddresses: [SERVER],
      });
      await expectRefusedUntouched(
        egress.request(get(at(HOST)), policy({ timeoutMs: 200 })),
        'timeout',
      );
    });
  });
});

// Names that exist only on private networks, refused before any lookup (step T08AS13; the rule
// follows the owner's customer-support repository, see THIRD_PARTY.md).
describe('KW1 gate attacks: private-network names before any lookup', () => {
  it('control: a public name with the same setup reaches the server', async () => {
    let asked = 0;
    const egress = createTestEgress({
      resolve: {
        [HOST]: () => {
          asked++;
          return [SERVER];
        },
      },
      allowAddresses: [SERVER],
    });
    await expectReached(egress.request(get(at(HOST)), policy()));
    expect(asked).toBe(1);
  });
  it.each([
    'localhost',
    'LOCALHOST.',
    'api.localhost',
    'printer.local',
    'metadata.google.internal',
    'METADATA.GOOGLE.INTERNAL.',
    'wiki.intranet',
    'router.lan',
    'mail.corp',
    'nas.home',
    'nas.home.arpa',
    'db.localdomain',
    'intranet',
    'metadata',
  ])('%s: host_blocked, never looked up', async (name) => {
    let asked = 0;
    const egress = createTestEgress({
      resolve: {
        [name]: () => {
          asked++;
          return [SERVER];
        },
      },
      allowAddresses: [SERVER],
    });
    // The policy names the host itself: only the built-in rule stands between.
    await expectRefusedUntouched(
      egress.request(get(at(name)), policy({ hosts: [name.replace(/\.$/, '')] })),
      'host_blocked',
    );
    expect(egress.check(at(name), policy({ hosts: [name.replace(/\.$/, '')] }))).toEqual({
      ok: false,
      code: 'host_blocked',
    });
    expect(asked).toBe(0);
  });
  it('a redirect to such a name: host_blocked after the first hop only', async () => {
    reply = () => ({ status: 302, headers: { location: `https://metadata.google.internal/x` } });
    const egress = createTestEgress({
      resolve: { [HOST]: [SERVER], 'metadata.google.internal': [SERVER] },
      allowAddresses: [SERVER],
    });
    const err = await refusal(
      egress.request(
        get(at(HOST)),
        policy({
          hosts: [HOST, 'metadata.google.internal'],
          ports: [443, server.port],
          maxRedirects: 2,
        }),
      ),
    );
    expect(err.code).toBe('host_blocked');
    expect(server.connections).toBe(1);
    expect(server.requests.map((r) => r.path)).toEqual(['/']);
  });
});

// The address cases of the owner's customer-support repository
// (packages/integrations/src/net/address.test.ts at 5e75fe36; THIRD_PARTY.md), run against the
// gate's own classification.
describe("KW1 gate attacks: the owner's address cases", () => {
  it.each([
    '127.0.0.1',
    '127.255.255.254',
    '10.0.0.1',
    '10.255.255.255',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '169.254.0.1',
    '100.64.0.1',
    '100.127.255.255',
    '0.0.0.0',
    '0.1.2.3',
    '192.0.0.1',
    '192.0.2.10',
    '198.18.0.1',
    '198.51.100.7',
    '203.0.113.9',
    '224.0.0.1',
    '239.255.255.255',
    '240.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.1',
    '::ffff:a9fe:a9fe',
    '::7f00:1',
    '64:ff9b::7f00:1',
    '64:ff9b::a00:1',
    '64:ff9b:1::1',
    '2002:7f00:1::1',
    '2002:c0a8:101::1',
    'fc00::1',
    'fd12:3456:789a::1',
    'fe80::1',
    'febf::1',
    'fec0::1',
    'ff02::1',
    '2001:db8::1',
    '2001::1',
    '100::1',
    '[::1]',
    'fe80::1%eth0',
    '',
    'localhost',
    '999.1.1.1',
    '1.2.3',
    '0x7f.0.0.1',
  ])('refuses %s', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });
  it.each([
    '8.8.8.8',
    '1.1.1.1',
    '93.184.216.34',
    '172.15.255.255',
    '172.32.0.1',
    '100.63.255.255',
    '100.128.0.1',
    '169.253.1.1',
    '192.167.1.1',
    '198.17.255.255',
    '223.255.255.255',
    '2606:4700:4700::1111',
    '2a00:1450:4001:81b::200e',
  ])('allows %s', (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });
  // Where the gate is stricter than the owner's rule: a translated form of a public IPv4 address
  // is refused (a lookup answers the plain IPv4 address; design 2.6 checks the embedded one and
  // keeps the outer range reserved), and a bracketed address is not an address a lookup answers.
  it.each(['::ffff:8.8.8.8', '64:ff9b::808:808', '2002:808:808::1', '[2606:4700:4700::1111]'])(
    'refuses %s, which the owner allows',
    (address) => {
      expect(isPublicAddress(address)).toBe(false);
    },
  );
});

// A proxy from the environment would make the address check meaningless (design 2.10). Node 22
// honours HTTPS_PROXY for its global agent when NODE_USE_ENV_PROXY is set at start-up, so the
// gate is run in a child process started that way (fixtures/proxy-child.mjs); a request through
// the global agent in the same process proves the proxy is live there.
describe('KW1 gate attacks: a proxy in the environment', () => {
  it('the gate connects directly; the global agent of the same process goes to the proxy', async () => {
    const probe = await startTestServer(() => ({ status: 200 }));
    // A free port for the proxy: the probe's, once it is closed.
    const port = probe.port;
    await probe.close();
    const child = fileURLToPath(new URL('./fixtures/proxy-child.mjs', import.meta.url));
    const run = spawnSync(process.execPath, [child, String(port)], {
      encoding: 'utf8',
      timeout: 20_000,
      env: {
        ...process.env,
        NODE_USE_ENV_PROXY: '1',
        HTTPS_PROXY: `http://127.0.0.1:${port}`,
        https_proxy: `http://127.0.0.1:${port}`,
        NO_PROXY: '',
        no_proxy: '',
        NODE_NO_WARNINGS: '1',
      },
    });
    expect(run.status, run.stderr).toBe(0);
    const out = JSON.parse(run.stdout.trim().split('\n').at(-1) ?? '{}') as Record<string, unknown>;
    expect(out.status).toBe(200);
    expect(out.gateConnections).toBe(1);
    expect(out.gateProxied).toBe(0);
    // Control: the environment's proxy is live in the child.
    expect(out.controlProxied).toBeGreaterThan(0);
  });
});
