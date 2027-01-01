// `fetchLink` (track TIMPFB, step TIMPFBS05; docs/design/part-40-settings.md 4.2): a test per
// refusal with what the lookup and the local servers saw, and KTIMPFB1 over generated addresses.
// The gate is `createTestEgress` (the production checks). The attack cases are in
// `test/isolation/kept-files.test.ts`.
import { readFileSync } from 'node:fs';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { EgressError, type EgressErrorCode, type EgressPolicy, normalizeHost } from '@erp/egress';
import {
  createTestEgress,
  startTestServer,
  type TestReply,
  type TestServer,
} from '@erp/egress/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Rng } from '../../../config/test/gen.ts';
import { createEgress } from '../../../egress/src/request.ts';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { fetchLink, type LinkHost, type LinkRefusal } from '../../src/kept-files/fetch-link.ts';

const HOST = 'files.example.com';
const OTHER = 'other.example.com';
const LOOPBACK = '127.0.0.1';
const HOSTS: readonly LinkHost[] = [{ host: HOST, pathPrefix: '/allowed/' }];
/** Stands in for a signature: it may be in no error of the program. */
const MARK = 'signedmark7f3a';
const GOOD = `https://${HOST}/allowed/a.pdf?sig=${MARK}`;
const CONTENT = 'the file behind the address';
const MAX_BYTES = 1000;
const TIMEOUT_MS = 10_000;
const SHORT_MS = 500;

/** An HTTPS server whose answer never ends: `chunk` again every `everyMs`. */
interface EndlessServer {
  port: number;
  requests: number;
  connections: number;
  close(): Promise<void>;
}
async function endlessServer(chunk: Uint8Array, everyMs: number): Promise<EndlessServer> {
  const pem = (name: string) =>
    readFileSync(new URL(`../../../egress/src/testing/${name}.pem`, import.meta.url), 'utf8');
  const server = https.createServer({ key: pem('key'), cert: pem('cert') }, (_req, res) => {
    self.requests += 1;
    res.on('error', () => {});
    res.writeHead(200);
    res.write(chunk);
    const tick = setInterval(() => {
      if (!res.writableNeedDrain) res.write(chunk);
    }, everyMs);
    res.on('close', () => clearInterval(tick));
  });
  const self: EndlessServer = {
    port: 0,
    requests: 0,
    connections: 0,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
  server.on('connection', () => {
    self.connections += 1;
  });
  await new Promise<void>((resolve) => server.listen(0, LOOPBACK, () => resolve()));
  self.port = (server.address() as AddressInfo).port;
  return self;
}

/** Behind the allowed hosts; behind every other host; the two whose bodies never end. */
let site: TestServer;
let trap: TestServer;
let fast: EndlessServer;
let slow: EndlessServer;
/** A port of the loopback nobody listens on. */
let deadPort: number;
let reply: () => TestReply;
const ok = (): TestReply => ({ status: 200, body: CONTENT });

beforeAll(async () => {
  site = await startTestServer(() => reply());
  trap = await startTestServer(() => ({ status: 200, body: 'trap' }));
  fast = await endlessServer(new Uint8Array(200), 1);
  slow = await endlessServer(new Uint8Array(1), 20);
  const gone = await startTestServer(ok);
  deadPort = gone.port;
  await gone.close();
});
afterAll(async () => {
  setEgressForTests(null);
  await Promise.all([site?.close(), trap?.close(), fast?.close(), slow?.close()]);
});

/** Names looked up and the calls the gate was given since the last reset. */
const lookups: string[] = [];
const gateCalls: { url: string; request: object; policy: EgressPolicy }[] = [];

function counts() {
  const servers = [site, trap, fast, slow];
  return {
    connections: servers.reduce((n, s) => n + s.connections, 0),
    requests: site.requests.length + trap.requests.length + fast.requests + slow.requests,
  };
}

interface GateOptions {
  /** The answers of the lookup, in turn; the last one stays. */
  addresses?: string[][];
  port?: number;
  notFound?: boolean;
}

/** Puts `createTestEgress` in place, counting its calls and lookups. */
function openGate({ addresses = [[LOOPBACK]], port, notFound }: GateOptions = {}): void {
  let asked = 0;
  const answer = (host: string) => {
    lookups.push(host);
    if (notFound) throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' });
    return addresses[Math.min(asked++, addresses.length - 1)] as string[];
  };
  const gate = createTestEgress({
    resolve: { [HOST]: answer },
    allowAddresses: [LOOPBACK],
    connect: { [HOST]: { address: LOOPBACK, port: port ?? site.port } },
  });
  setEgressForTests({
    check: gate.check,
    request: (request, policy) => {
      gateCalls.push({ url: request.url, request, policy });
      return gate.request(request, policy);
    },
  });
}

type Query = Parameters<typeof fetchLink>[0];
const query = (over: Partial<Query> = {}): Query => ({
  url: GOOD,
  hosts: HOSTS,
  maxBytes: MAX_BYTES,
  timeoutMs: TIMEOUT_MS,
  ...over,
});

/** One call, with what it alone caused. */
async function call(over: Partial<Query> = {}) {
  lookups.length = 0;
  gateCalls.length = 0;
  const before = counts();
  const answer = await fetchLink(query(over));
  const after = counts();
  return {
    answer,
    seen: {
      lookups: lookups.length,
      connections: after.connections - before.connections,
      requests: after.requests - before.requests,
    },
  };
}
const refusedWith = (reason: LinkRefusal) => ({ ok: false, reason });
const file = { ok: true, bytes: new Uint8Array(Buffer.from(CONTENT)) };
const NOTHING = { lookups: 0, connections: 0, requests: 0 };
const LOOKED_UP = { lookups: 1, connections: 0, requests: 0 };
const ASKED = { lookups: 1, connections: 1, requests: 1 };

beforeEach(() => {
  reply = ok;
  openGate();
});

describe('fetchLink: the one call of the gate', () => {
  it('asks GET with a policy of exactly the matched host, and resolves once', async () => {
    const hosts = [{ host: OTHER }, ...HOSTS];
    const { answer, seen } = await call({ hosts, timeoutMs: 1234, maxBytes: 99 });
    expect(answer).toEqual(file);
    expect(seen).toEqual(ASKED);
    expect(gateCalls.map((c) => ({ request: c.request, policy: c.policy }))).toEqual([
      {
        request: { method: 'GET', url: GOOD },
        policy: {
          hosts: [HOST],
          ports: [443],
          maxRedirects: 0,
          timeoutMs: 1234,
          maxResponseBytes: 99,
        },
      },
    ]);
  });

  it('sends the user-agent of the gate and no header of its own', async () => {
    await call();
    expect(site.requests.at(-1)?.headers).toEqual({
      host: HOST,
      'user-agent': 'ERP-Connector/1',
      connection: 'keep-alive',
    });
  });

  it.each([
    ['/allowed/x/../x/a.pdf', '/allowed/x/a.pdf'],
    ['/elsewhere/../allowed/a.pdf', '/allowed/a.pdf'],
    ['/allowed/./a.pdf', '/allowed/a.pdf'],
  ])('judges and calls the parsed form: %s', async (written, called) => {
    const { answer } = await call({ url: `https://${HOST}${written}` });
    expect(answer).toEqual(file);
    // The server alone proves nothing: the gate would parse the text as it was written too.
    expect(gateCalls.map((c) => c.url)).toEqual([`https://${HOST}${called}`]);
    expect(site.requests.at(-1)?.url).toBe(called);
  });

  it('an encoded slash, dot or backslash in the query is ok: signed storage links have it', async () => {
    const path = '/allowed/a.pdf?X-Credential=key%2F2026%2Fs3&n=a%2Eb%5Cc&back=/../x//y';
    const { answer, seen } = await call({ url: `https://${HOST}${path}` });
    expect(answer).toEqual(file);
    expect(seen).toEqual(ASKED);
    expect(site.requests.at(-1)?.url).toBe(path);
  });

  it('a parameter or dots that are part of a name are ok', async () => {
    const names = ['a;v=1', 'a..;b', '...;/a', 'a.;', 'a%3Bv=1', 'a..%3bb'];
    for (const path of names.map((name) => `/allowed/${name}`)) {
      const { answer } = await call({ url: `https://${HOST}${path}` });
      expect(answer, path).toEqual(file);
      expect(site.requests.at(-1)?.url).toBe(path);
    }
  });

  it('without a pathPrefix every path of the host is allowed, encoded ones too', async () => {
    for (const path of ['/', '/a%2Fb', '/a//b', '/a%5cb']) {
      const { answer } = await call({ url: `https://${HOST}${path}`, hosts: [{ host: HOST }] });
      expect(answer, path).toEqual(file);
    }
  });

  it('takes the bounds themselves: timeoutMs 15000, maxBytes of the whole body, prefix "/"', async () => {
    const { answer } = await call({
      timeoutMs: 15_000,
      maxBytes: CONTENT.length,
      hosts: [{ host: HOST, pathPrefix: '/' }],
    });
    expect(answer).toEqual(file);
  });
});

describe('fetchLink: two entries of one host', () => {
  const one = { host: HOST, pathPrefix: '/one/' };
  const two = { host: HOST, pathPrefix: '/two/' };

  it.each([
    ['in this order', [one, two]],
    ['in the other order', [two, one]],
  ])('allows both prefixes and no third, %s', async (_name, hosts) => {
    for (const prefix of ['one', 'two']) {
      const { answer, seen } = await call({ url: `https://${HOST}/${prefix}/a`, hosts });
      expect(answer, prefix).toEqual(file);
      expect(seen, prefix).toEqual(ASKED);
    }
    const third = await call({ url: `https://${HOST}/three/a`, hosts });
    expect(third.answer).toEqual(refusedWith('not_allowed'));
    expect(third.seen).toEqual(NOTHING);
    expect(gateCalls).toEqual([]);
  });

  it('an empty list allows nothing', async () => {
    const { answer, seen } = await call({ hosts: [] });
    expect(answer).toEqual(refusedWith('not_allowed'));
    expect(seen).toEqual(NOTHING);
    expect(gateCalls).toEqual([]);
  });
});

describe('fetchLink: an address refused from its text', () => {
  it.each([
    ['no address', 'not an address'],
    ['not text', 5 as never],
    ['another host', `https://${OTHER}/allowed/a`],
    ['http', `http://${HOST}/allowed/a`],
    ['a user name', `https://u@${HOST}/allowed/a`],
    ['a password', `https://:p@${HOST}/allowed/a`],
    ['another port', `https://${HOST}:8443/allowed/a`],
    ['a brace', `https://${HOST}/allowed/a{`],
    ['a space', `https://${HOST}/allowed/a b`],
    ['4097 characters', `https://${HOST}/allowed/`.padEnd(4097, 'a')],
    ['an encoded slash in the path', `https://${HOST}/allowed/a%2Fb`],
    ['two slashes in the path', `https://${HOST}/allowed//a`],
    ['a path that goes up', `https://${HOST}/allowed/../a`],
    ['a path that goes up with a parameter', `https://${HOST}/allowed/..;/a`],
    ['a path that goes up with a parameter further in', `https://${HOST}/allowed/b/..;x=1/a`],
    ['a path that stays with a parameter', `https://${HOST}/allowed/.;/a`],
    ['a path that goes up with an encoded parameter', `https://${HOST}/allowed/..%3b/a`],
    ['the same in capitals, further in', `https://${HOST}/allowed/b/..%3Bx=1/a`],
  ])('%s: not_allowed, nothing asked', async (_name, url) => {
    const { answer, seen } = await call({ url });
    expect(answer).toEqual(refusedWith('not_allowed'));
    expect(seen).toEqual(NOTHING);
    expect(gateCalls).toEqual([]);
  });
});

describe('fetchLink: what stands behind the name', () => {
  it.each([
    ['a private address', ['10.0.0.5']],
    ['a private address of 172.16', ['172.16.3.4']],
    ['a private address of 192.168', ['192.168.1.1']],
    ['a loopback address that is not allowed', ['127.0.0.2']],
    ['the IPv6 loopback address', ['::1']],
    ['a link-local address', ['169.254.169.254']],
    ['a link-local IPv6 address', ['fe80::1']],
    ['a unique-local IPv6 address', ['fd00::1']],
    ['a private address after a good one', [LOOPBACK, '10.0.0.5']],
  ])('%s: not_allowed, no connection', async (_name, addresses) => {
    openGate({ addresses: [addresses] });
    const { answer, seen } = await call();
    expect(answer).toEqual(refusedWith('not_allowed'));
    expect(seen).toEqual(LOOKED_UP);
  });

  it('a name that resolves differently the second time: one lookup a call, each judged', async () => {
    openGate({ addresses: [[LOOPBACK], ['10.0.0.5']] });
    const first = await call();
    expect(first.answer).toEqual(file);
    expect(first.seen).toEqual(ASKED);
    const second = await call();
    expect(second.answer).toEqual(refusedWith('not_allowed'));
    expect(second.seen).toEqual(LOOKED_UP);
  });

  it('name not found: unreachable', async () => {
    openGate({ notFound: true });
    const { answer, seen } = await call();
    expect(answer).toEqual(refusedWith('unreachable'));
    expect(seen).toEqual(LOOKED_UP);
  });

  it('refused connection: unreachable', async () => {
    openGate({ port: deadPort });
    const { answer, seen } = await call();
    expect(answer).toEqual(refusedWith('unreachable'));
    expect(seen).toEqual(LOOKED_UP);
  });

  it('a certificate the gate does not trust: unreachable, no request', async () => {
    const strict = createEgress({
      resolve: async (host) => {
        lookups.push(host);
        return [LOOPBACK];
      },
      allowAddresses: [LOOPBACK],
      connect: { [HOST]: { address: LOOPBACK, port: site.port } },
    });
    setEgressForTests(strict);
    const { answer, seen } = await call();
    expect(answer).toEqual(refusedWith('unreachable'));
    expect(seen).toEqual({ lookups: 1, connections: 1, requests: 0 });
  });
});

describe('fetchLink: answers that are no file', () => {
  it.each([
    ['to another host', `https://${OTHER}/allowed/a.pdf`],
    ['to the same host', `https://${HOST}/allowed/next.pdf`],
  ])('a redirect %s: refused, not followed', async (_name, location) => {
    reply = () => ({ status: 302, headers: { location } });
    const { answer, seen } = await call();
    expect(answer).toEqual(refusedWith('refused'));
    expect(seen).toEqual(ASKED);
  });

  it.each([201, 204, 206, 301, 304, 403, 404, 500])('status %i: refused', async (status) => {
    reply = () => ({
      status,
      headers: status === 301 ? { location: '/allowed/next.pdf' } : {},
      ...(status === 204 || status === 304 ? {} : { body: CONTENT }),
    });
    const { answer, seen } = await call();
    expect(answer).toEqual(refusedWith('refused'));
    expect(seen).toEqual(ASKED);
  });
});

describe('fetchLink: the limits', () => {
  it.each([
    ['with a stated length', { 'content-length': String(MAX_BYTES + 1) }],
    ['without a stated length', {}],
  ])('a body over maxBytes %s: too_large', async (_name, headers) => {
    reply = () => ({ status: 200, headers, body: new Uint8Array(MAX_BYTES + 1) });
    const { answer, seen } = await call();
    expect(answer).toEqual(refusedWith('too_large'));
    expect(seen).toEqual(ASKED);
  });

  it('a compressed body is what was sent, never unpacked: maxBytes holds for the bytes returned', async () => {
    const packed = new Uint8Array(gzipSync(new Uint8Array(1_000_000), { level: 9 }));
    expect(packed.byteLength).toBeLessThan(2000);
    reply = () => ({ status: 200, headers: { 'content-encoding': 'gzip' }, body: packed });
    const whole = await call({ maxBytes: packed.byteLength });
    expect(whole.answer).toEqual({ ok: true, bytes: packed });
    expect(site.requests.at(-1)?.headers).not.toHaveProperty('accept-encoding');
    const over = await call({ maxBytes: packed.byteLength - 1 });
    expect(over.answer).toEqual(refusedWith('too_large'));
  });

  it('an endless fast body: too_large', async () => {
    openGate({ port: fast.port });
    const { answer, seen } = await call();
    expect(answer).toEqual(refusedWith('too_large'));
    expect(seen).toEqual(ASKED);
  });

  it('an endless slow body: timeout', async () => {
    openGate({ port: slow.port });
    const { answer, seen } = await call({ timeoutMs: SHORT_MS, maxBytes: 1_000_000 });
    expect(answer).toEqual(refusedWith('timeout'));
    expect(seen).toEqual(ASKED);
  });

  it('a server that never answers: timeout', async () => {
    reply = () => ({ hang: true });
    const { answer, seen } = await call({ timeoutMs: SHORT_MS });
    expect(answer).toEqual(refusedWith('timeout'));
    expect(seen).toEqual(ASKED);
  });
});

describe('fetchLink: errors of the gate', () => {
  const WORDS: Record<EgressErrorCode, LinkRefusal> = {
    scheme: 'not_allowed',
    credentials_in_url: 'not_allowed',
    ip_literal: 'not_allowed',
    port: 'not_allowed',
    host_not_allowed: 'not_allowed',
    host_blocked: 'not_allowed',
    self_host: 'not_allowed',
    dns_failed: 'unreachable',
    address_not_public: 'not_allowed',
    header_not_allowed: 'not_allowed',
    secret_unknown: 'not_allowed',
    body_too_large: 'refused',
    response_too_large: 'too_large',
    timeout: 'timeout',
    connect_failed: 'unreachable',
    tls: 'unreachable',
    too_many_redirects: 'refused',
  };
  const throwing = (error: unknown) =>
    setEgressForTests({
      check: () => ({ ok: true, host: HOST }),
      request: async () => {
        throw error;
      },
    });

  it.each(Object.entries(WORDS) as [EgressErrorCode, LinkRefusal][])(
    '%s: %s',
    async (code, word) => {
      throwing(new EgressError(code, { method: 'GET', host: HOST, path: `/${MARK}` }));
      expect(await fetchLink(query())).toEqual(refusedWith(word));
    },
  );

  it('an error that is no EgressError: a new error with nothing of the old one', async () => {
    const old = Object.assign(new TypeError(`broke at ${GOOD}`, { cause: GOOD }), { input: GOOD });
    throwing(old);
    const error = await fetchLink(query()).then(
      () => undefined,
      (e: unknown) => e as Error,
    );
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBe(old);
    expect(error?.message).toBe('fetchLink: the gate for outgoing calls failed');
    expect(Object.keys(error ?? {})).toEqual([]);
    expect(error?.cause).toBeUndefined();
    expect(error?.stack).not.toContain(MARK);
  });
});

describe('fetchLink: errors of the program', () => {
  const badHost = (host: string): [string, Partial<Query>, string] => [
    `the host "${host}"`,
    { hosts: [...HOSTS, { host }] },
    'host',
  ];
  const badPrefix = (pathPrefix: string): [string, Partial<Query>, string] => [
    `the pathPrefix "${pathPrefix}"`,
    { hosts: [{ host: HOST, pathPrefix }] },
    'pathPrefix',
  ];
  const badTimeout = (timeoutMs: number): [string, Partial<Query>, string] => [
    `timeoutMs ${timeoutMs}`,
    { timeoutMs },
    'timeoutMs',
  ];
  const badMax = (maxBytes: number): [string, Partial<Query>, string] => [
    `maxBytes ${maxBytes}`,
    { maxBytes },
    'maxBytes',
  ];

  it.each([
    ...[
      '*',
      '*.example.com',
      'files.*.com',
      'Files.example.com',
      'files.example.com.',
      ' files.example.com',
      'files.example.com:443',
      'files.example.com/allowed',
      `https://${HOST}`,
      'bücher.example',
      '1.2',
      '',
    ].map(badHost),
    ...['', 'allowed/', '/allowed', 'allowed'].map(badPrefix),
    ...[0, -1, 1.5, 15_001, Number.NaN, Number.POSITIVE_INFINITY].map(badTimeout),
    ...[0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY].map(badMax),
  ])('%s: TypeError before any lookup, naming the setting', async (_name, over, setting) => {
    // With a good address and with one that would be refused: the settings are judged first.
    for (const url of [GOOD, `not an address ${MARK}`]) {
      lookups.length = 0;
      gateCalls.length = 0;
      const before = counts();
      const error = await fetchLink(query({ url, ...over })).then(
        () => undefined,
        (e: unknown) => e as Error,
      );
      expect(error).toBeInstanceOf(TypeError);
      expect(error?.message).toContain(setting);
      expect(error?.message).not.toContain(MARK);
      expect(error?.message).not.toContain('https://');
      expect({ lookups, gateCalls, ...counts() }).toEqual({
        lookups: [],
        gateCalls: [],
        ...before,
      });
    }
  });
});

// ---------- KTIMPFB1 ----------

const SEED = 40_556;
const ADDRESSES = 500;
const CDN = 'cdn.example.net';
/** One host only under its two prefixes, one host under every path. */
const GENERATED_HOSTS: readonly LinkHost[] = [
  { host: HOST, pathPrefix: '/allowed/' },
  { host: CDN },
  { host: HOST, pathPrefix: '/shared/' },
];

/** A piece of an address and whether it may stand in an allowed one. */
type Piece = readonly [text: string, ok: boolean];
const good = (...texts: string[]): Piece[] => texts.map((t) => [t, true]);
const bad = (...texts: string[]): Piece[] => texts.map((t) => [t, false]);

const SCHEMES: Piece[] = [
  ...good('https://', 'HTTPS://', 'hTtPs://'),
  ...bad('http://', 'ftp://', 'ws://', 'wss://', 'file://', 'gopher://', 'javascript://'),
  ...bad('data:', 'httpss://', 'https//', '//', ''),
];
const USERS: Piece[] = [
  ...good('', '@'),
  ...bad('user@', 'user:pass@', ':pass@', `${HOST}@`, `${HOST}:443@`, '%40@', 'a@b@'),
];
/** Hosts: whether it is one of the two, and whether its paths are bound to a prefix. */
const ALLOWED_HOSTS: (readonly [text: string, prefixed: boolean])[] = [
  ...[
    HOST,
    'FILES.Example.COM',
    '%66iles.example.com',
    'files%2Eexample%2ecom',
    'ｆｉｌｅｓ.example.com',
    'files。example。com',
  ].map((t) => [t, true] as const),
  ...[CDN, 'Cdn.Example.NET', 'cdn%2eexample.net'].map((t) => [t, false] as const),
];
const LOOK_ALIKES = [
  OTHER,
  `x.${HOST}`,
  `evil${HOST}`,
  `${HOST}.evil.com`,
  `a.${HOST}.evil.com`,
  `${HOST}.`,
  `${HOST}..`,
  `${CDN}.`,
  'files.example.co',
  'files.examp1e.com',
  'filesexample.com',
  'files-example.com',
  'fіles.example.com',
  'example.com',
  'evil.com',
  'files%2eexample%2ecom%2eevil.com',
  'localhost',
];
const BROKEN_HOSTS = [
  '127.0.0.1',
  '2130706433',
  '0x7f000001',
  '0177.0.0.1',
  '127.1',
  '[::1]',
  '[::ffff:127.0.0.1]',
  `${HOST}%00`,
  `${HOST}%2Fallowed`,
  `evil.com#@${HOST}`,
  `evil.com?@${HOST}`,
  `evil.com/@${HOST}`,
  '',
];
const PORTS: Piece[] = [
  ...good('', ':443', ':0443', ':'),
  ...bad(':80', ':444', ':8443', ':1', ':0', ':65536', ':443x', ':-1'),
];
/** Whether the path as it is called lies under `/allowed/` or `/shared/` and reads one way only. */
const PATHS: Piece[] = [
  ...good('/allowed/a.pdf', '/allowed/', '/shared/b.pdf', '/allowed/a/b/c', '/allowed/x%20y'),
  ...good('/allowed/café.pdf', '/allowed/a/../b.pdf', '/x/../allowed/b.pdf', '/allowed/./b'),
  ...good('/allowed/%2e/b.pdf', '/allowed/a..b', '/allowed/a%252Fb'),
  ...bad('', '/', '/allowed', '/allowedx/b', '/ALLOWED/b', '/x/allowed/b', '/other/b'),
  ...bad('/allowed/..', '/allowed/../secret.pdf', '/allowed/%2e%2e/secret.pdf'),
  ...bad('/allowed/.%2E/secret.pdf', '/shared/../other/b', '/allowed/a%2fb', '/allowed/%2F..%2Fx'),
  ...bad('/allowed/a%5cb', '/allowed/a%5Cb', '/allowed/a%2Eb', '/allowed//b', '//allowed/b'),
];
/** Query or fragment: no part of what decides, except for the length. */
const TAILS: Piece[] = [
  ...good('', '?sig=abc', '?sig=a%2Fb%2e%2E%5c', '?next=/../..//x', '?u=https://evil.com@x', '#f'),
  ...good('#%2f/../..'),
  ...bad(`?pad=${'x'.repeat(4096)}`),
];
/** Put anywhere into the address, it is refused. */
const JUNK = ['{', '}', '{{secret:x}}', '\\', ' ', '\t', '\n', '\r', '\u0000', '\u007f', '\u00a0'];

/** Mostly a good piece, so that enough addresses are allowed and most refused ones have one fault. */
function draw(rng: Rng, pieces: Piece[]): Piece {
  const fitting = pieces.filter(([, fits]) => fits);
  return rng.chance(0.85) ? rng.pick(fitting) : rng.pick(pieces.filter(([, fits]) => !fits));
}

function generate(rng: Rng): { url: string; allowed: boolean } {
  const scheme = draw(rng, SCHEMES);
  const user = draw(rng, USERS);
  let host: string;
  let hostOk = false;
  let prefixed = false;
  if (rng.chance(0.8)) {
    [host, prefixed] = rng.pick(ALLOWED_HOSTS);
    hostOk = true;
  } else {
    host = rng.pick(rng.chance(0.6) ? LOOK_ALIKES : BROKEN_HOSTS);
  }
  const port = draw(rng, PORTS);
  const path = draw(rng, PATHS);
  const tail = draw(rng, TAILS);
  let url = `${scheme[0]}${user[0]}${host}${port[0]}${path[0]}${tail[0]}`;
  const junk = rng.chance(0.12);
  if (junk) {
    // Half of them at the end, where the parser would drop or keep it without a word.
    const at = rng.chance(0.5) ? url.length : rng.int(url.length + 1);
    url = `${url.slice(0, at)}${rng.pick(JUNK)}${url.slice(at)}`;
  }
  const allowed =
    !junk && scheme[1] && user[1] && hostOk && port[1] && tail[1] && (!prefixed || path[1]);
  return { url, allowed };
}

/** Every name the generator can make leads to a server: the two hosts to `site`, the rest to `trap`. */
function openTrapGate(): void {
  const names = new Set<string>();
  for (const made of [...LOOK_ALIKES, ...BROKEN_HOSTS, `b@${HOST}`, 'x.example.com']) {
    // The test gate keys its hosts without a trailing dot: `name.` would take the place of `name`.
    const name = normalizeHost(made).replace(/\.+$/, '');
    if (name !== '') names.add(name);
  }
  names.add(HOST);
  names.add(CDN);
  const to = (name: string) => ({
    address: LOOPBACK,
    port: name === HOST || name === CDN ? site.port : trap.port,
  });
  const gate = createTestEgress({
    resolve: Object.fromEntries(
      [...names].map((name) => [
        name,
        () => {
          lookups.push(name);
          return [LOOPBACK];
        },
      ]),
    ),
    allowAddresses: [LOOPBACK],
    connect: Object.fromEntries([...names].map((name) => [name, to(name)])),
  });
  setEgressForTests({
    check: gate.check,
    request: (request, policy) => {
      gateCalls.push({ url: request.url, request, policy });
      return gate.request(request, policy);
    },
  });
}

it('KTIMPFB1: of 500 generated addresses none reaches a host that is not allowed', async () => {
  openTrapGate();
  const rng = new Rng(SEED);
  const total = { allowed: 0, refused: 0, lookups: 0, requests: 0 };
  const trapBefore = trap.connections;
  for (let i = 0; i < ADDRESSES; i++) {
    const { url, allowed } = generate(rng);
    const at = `seed ${SEED}, address ${i}: ${JSON.stringify(url.slice(0, 200))}`;
    const { answer, seen } = await call({ url, hosts: GENERATED_HOSTS });
    total.lookups += seen.lookups;
    total.requests += seen.requests;
    if (allowed) {
      total.allowed += 1;
      expect(answer, at).toEqual(file);
      expect(seen, at).toEqual(ASKED);
    } else {
      total.refused += 1;
      expect(answer, at).toEqual(refusedWith('not_allowed'));
      expect(seen, at).toEqual(NOTHING);
      // The gate would refuse many of these too: the code must have stopped them itself.
      expect(gateCalls, at).toEqual([]);
    }
  }
  console.log(
    `KTIMPFB1 generated addresses: seed ${SEED}, allowed ${total.allowed}, refused ${total.refused}, lookups ${total.lookups}, requests ${total.requests}`,
  );
  expect(total.allowed).toBeGreaterThanOrEqual(50);
  expect(total.refused).toBeGreaterThanOrEqual(50);
  expect(total.requests).toBe(total.allowed);
  expect(trap.connections).toBe(trapBefore);
}, 60_000);
