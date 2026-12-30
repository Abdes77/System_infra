// T07AS09: the push adapter (docs/design/part-07.md 2.6 to 2.8, 4.1). A key pair from
// `pnpm push:keys` signs an RFC 8292 token that `crypto.verify` accepts; `sendPush` maps the push
// service's answers (RFC 8030) and sends nothing without VAPID; the fake service writes one file
// per push; an endpoint is called only on a listed host whose addresses are all public; the
// lookup seam works only while FAKE_PUSH_DIR is set outside production.
import { createPublicKey, verify } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateVapidKeys } from '../../../../tools/push/keys.mjs';
import {
  isPublicAddress,
  PUSH_HOSTS,
  type PushAddress,
  pushAllowed,
  readFakePushes,
  sendPush,
  setPushLookup,
  vapidHeader,
} from '../../src/adapters/push.ts';
import { stopPushServices, stubPushServices } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

/** The real lookup the adapter calls (`dns.promises.lookup`), recorded and answered here. */
const realDns = vi.hoisted(() => ({
  lookup: vi.fn(async (_host: string, _options?: unknown) => [
    { address: '203.0.114.7', family: 4 },
  ]),
}));

vi.mock('node:dns', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:dns')>();
  const promises = { ...actual.promises, lookup: realDns.lookup };
  return { ...actual, default: { ...actual, promises }, promises };
});

const FCM = 'https://fcm.googleapis.com/fcm/send/abc123:APA91bTest';
const APPLE = 'https://web.push.apple.com/QGuQyavXutnMbaqlaVNnN';
const PUBLIC: PushAddress[] = [{ address: '142.250.74.10', family: 4 }];
const NOW = new Date('2026-12-09T10:00:00Z');

/** SubjectPublicKeyInfo prefix of an uncompressed P-256 point (RFC 5480). */
const SPKI_P256 = Buffer.from('3059301306072a8648ce3d020106082a8648ce3d030107034200', 'hex');

const keys = generateVapidKeys();
let pushDir: string;

/** The lookup the seam answers with, and the hosts it was asked for. */
let seamAnswer: PushAddress[] | Error;
const seamHosts: string[] = [];

function useVapid(): void {
  vi.stubEnv('VAPID_PUBLIC_KEY', keys.publicKey);
  vi.stubEnv('VAPID_PRIVATE_KEY', keys.privateKey);
  vi.stubEnv('VAPID_SUBJECT', 'mailto:ops@example.com');
}

function parseHeader(value: string): { token: string; k: string } {
  const match =
    /^vapid t=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+), k=([A-Za-z0-9_-]+)$/.exec(value);
  if (!match?.[1] || !match[2]) throw new Error(`not a vapid header: ${value}`);
  return { token: match[1], k: match[2] };
}

const decode = (part: string): Record<string, unknown> =>
  JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;

/** A fetch that answers `status` and records its calls. */
function fakeFetch(status: number, headers: Record<string, string> = {}) {
  return vi.fn(
    async (_input: string | URL | Request, _init?: RequestInit) =>
      new Response(null, { status, headers }),
  );
}

beforeEach(() => {
  pushDir = mkdtempSync(join(tmpdir(), 'push-adapter-'));
  vi.stubEnv('FAKE_PUSH_DIR', pushDir);
  vi.stubEnv('APP_ENV', 'test');
  seamAnswer = PUBLIC;
  seamHosts.length = 0;
  setPushLookup(async (host) => {
    seamHosts.push(host);
    if (seamAnswer instanceof Error) throw seamAnswer;
    return seamAnswer;
  });
  realDns.lookup.mockClear();
});

afterEach(() => {
  setPushLookup(null);
  vi.unstubAllEnvs();
});

describe('pnpm push:keys', () => {
  it('makes a 65-byte uncompressed public point and a 32-byte private scalar, base64url', () => {
    const point = Buffer.from(keys.publicKey, 'base64url');
    expect(keys.publicKey).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(keys.privateKey).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(point).toHaveLength(65);
    expect(point[0]).toBe(4);
    expect(Buffer.from(keys.privateKey, 'base64url')).toHaveLength(32);
    expect(generateVapidKeys().privateKey).not.toBe(keys.privateKey);
  });
});

describe('vapidHeader', () => {
  it('signs an ES256 token that crypto.verify accepts with the public key', () => {
    useVapid();
    const value = vapidHeader(FCM, NOW);
    expect(value).not.toBeNull();
    const { token, k } = parseHeader(value as string);
    expect(k).toBe(keys.publicKey);
    const [head, claims, signature] = token.split('.') as [string, string, string];
    const publicKey = createPublicKey({
      key: Buffer.concat([SPKI_P256, Buffer.from(k, 'base64url')]),
      format: 'der',
      type: 'spki',
    });
    const sig = Buffer.from(signature, 'base64url');
    expect(sig).toHaveLength(64);
    const data = Buffer.from(`${head}.${claims}`);
    expect(verify('sha256', data, { key: publicKey, dsaEncoding: 'ieee-p1363' }, sig)).toBe(true);
    // Another pair's key does not verify it.
    const other = Buffer.from(generateVapidKeys().publicKey, 'base64url');
    const otherKey = createPublicKey({
      key: Buffer.concat([SPKI_P256, other]),
      format: 'der',
      type: 'spki',
    });
    expect(verify('sha256', data, { key: otherKey, dsaEncoding: 'ieee-p1363' }, sig)).toBe(false);
  });

  it('carries aud = the endpoint origin, exp = now + 12 h in seconds, sub = VAPID_SUBJECT', () => {
    useVapid();
    const { token } = parseHeader(vapidHeader(APPLE, NOW) as string);
    const [head, claims] = token.split('.') as [string, string];
    expect(decode(head)).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(decode(claims)).toEqual({
      aud: 'https://web.push.apple.com',
      exp: Math.floor(NOW.getTime() / 1000) + 12 * 3600,
      sub: 'mailto:ops@example.com',
    });
  });

  it('is null without the VAPID variables and names no key when they are wrong', () => {
    expect(vapidHeader(FCM, NOW)).toBeNull();
    useVapid();
    vi.stubEnv('VAPID_PRIVATE_KEY', 'c2hvcnQ');
    let message = '';
    try {
      vapidHeader(FCM, NOW);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('P-256');
    expect(message).not.toContain(keys.publicKey);
  });
});

describe('sendPush', () => {
  it('posts no body with TTL and the VAPID header, redirect manual and a timeout; 201 and 200 are sent', async () => {
    useVapid();
    const fetch201 = fakeFetch(201);
    expect(await sendPush(FCM, { fetch: fetch201 })).toBe('sent');
    expect(fetch201).toHaveBeenCalledTimes(1);
    const [url, init] = fetch201.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(FCM);
    expect(init.method).toBe('POST');
    expect(init.body).toBeUndefined();
    expect(init.redirect).toBe('manual');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    const headers = init.headers as Record<string, string>;
    expect(headers.TTL).toBe('86400');
    expect(parseHeader(headers.Authorization as string).k).toBe(keys.publicKey);
    expect(await sendPush(FCM, { fetch: fakeFetch(200) })).toBe('sent');
    // The fake folder is not used when a fetch is given.
    expect(readdirSync(pushDir)).toEqual([]);
  });

  it('maps 410 and 404 to gone, 500, a redirect and an error to failed', async () => {
    useVapid();
    expect(await sendPush(FCM, { fetch: fakeFetch(410) })).toBe('gone');
    expect(await sendPush(FCM, { fetch: fakeFetch(404) })).toBe('gone');
    expect(await sendPush(FCM, { fetch: fakeFetch(500) })).toBe('failed');
    expect(await sendPush(FCM, { fetch: fakeFetch(429) })).toBe('failed');
    expect(
      await sendPush(FCM, { fetch: fakeFetch(307, { location: 'http://127.0.0.1/admin' }) }),
    ).toBe('failed');
    const broken = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    expect(await sendPush(FCM, { fetch: broken })).toBe('failed');
  });

  it('sends nothing and answers failed without VAPID', async () => {
    const fetch201 = fakeFetch(201);
    expect(await sendPush(FCM, { fetch: fetch201 })).toBe('failed');
    expect(await sendPush(FCM)).toBe('failed');
    expect(fetch201).not.toHaveBeenCalled();
    expect(readdirSync(pushDir)).toEqual([]);
    expect(await readFakePushes(FCM)).toEqual([]);
  });

  it('checks the endpoint again before each send: a host that now resolves privately fails', async () => {
    useVapid();
    seamAnswer = [{ address: '10.0.0.5', family: 4 }];
    const fetch201 = fakeFetch(201);
    expect(await sendPush(FCM, { fetch: fetch201 })).toBe('failed');
    expect(await sendPush('http://fcm.googleapis.com/fcm/send/x', { fetch: fetch201 })).toBe(
      'failed',
    );
    expect(fetch201).not.toHaveBeenCalled();
    expect(seamHosts).toEqual(['fcm.googleapis.com']);
  });

  it('with FAKE_PUSH_DIR writes one file per push with the endpoint and header, never the private key', async () => {
    useVapid();
    expect(await sendPush(FCM)).toBe('sent');
    expect(await sendPush(FCM)).toBe('sent');
    expect(await sendPush(APPLE)).toBe('sent');
    const files = readdirSync(pushDir);
    expect(files).toHaveLength(3);
    for (const name of files) {
      expect(readFileSync(join(pushDir, name), 'utf8')).not.toContain(keys.privateKey);
    }
    const pushes = await readFakePushes(FCM);
    expect(pushes).toHaveLength(2);
    for (const push of pushes) {
      expect(push.endpoint).toBe(FCM);
      expect(push.headers.TTL).toBe('86400');
      const { token } = parseHeader(push.headers.Authorization);
      expect(decode(token.split('.')[1] as string).aud).toBe('https://fcm.googleapis.com');
    }
    expect(await readFakePushes(APPLE)).toHaveLength(1);
    expect(await readFakePushes('https://fcm.googleapis.com/fcm/send/other')).toEqual([]);
  });
});

describe('pushAllowed: the host rules', () => {
  it('lists the four push services', () => {
    expect(PUSH_HOSTS).toEqual([
      'fcm.googleapis.com',
      'updates.push.services.mozilla.com',
      '*.push.apple.com',
      '*.notify.windows.com',
    ]);
  });

  it.each([
    FCM,
    'https://updates.push.services.mozilla.com/wpush/v2/gAAAAABtest',
    'https://x.push.apple.com/abc',
    APPLE,
    'https://a.b.push.apple.com/abc',
    'https://wns2-by3p.notify.windows.com/w/?token=BQYAAAD',
    'https://FCM.googleapis.com/fcm/send/x',
    'https://fcm.googleapis.com:443/fcm/send/x',
  ])('allows %s', async (endpoint) => {
    expect(await pushAllowed(endpoint)).toBe(true);
  });

  it.each([
    ['the bare suffix', 'https://push.apple.com/abc'],
    ['the bare windows suffix', 'https://notify.windows.com/abc'],
    ['an unlisted host', 'https://example.com/push'],
    ['a look-alike host', 'https://fcm.googleapis.com.evil.example/x'],
    ['a suffix without the dot', 'https://evilpush.apple.com/x'],
    ['a listed name as a label', 'https://fcm.googleapis.com.push.apple.com.evil.example/x'],
    ['http:', 'http://fcm.googleapis.com/fcm/send/x'],
    ['another scheme', 'wss://fcm.googleapis.com/fcm/send/x'],
    ['a port', 'https://fcm.googleapis.com:8443/fcm/send/x'],
    ['user info', 'https://user@fcm.googleapis.com/fcm/send/x'],
    ['user and password', 'https://user:secret@fcm.googleapis.com/fcm/send/x'],
    ['an IP literal', 'https://142.250.74.10/fcm/send/x'],
    ['a trailing dot', 'https://fcm.googleapis.com./fcm/send/x'],
    ['not a URL', 'fcm.googleapis.com/fcm/send/x'],
    ['over 2,000 characters', `https://fcm.googleapis.com/fcm/send/${'a'.repeat(2000)}`],
  ])('refuses %s', async (_name, endpoint) => {
    expect(await pushAllowed(endpoint)).toBe(false);
  });

  it('accepts exactly 2,000 characters', async () => {
    const base = 'https://fcm.googleapis.com/fcm/send/';
    expect(await pushAllowed(base + 'a'.repeat(2000 - base.length))).toBe(true);
  });
});

describe('pushAllowed: the addresses, through the seam', () => {
  it.each([
    ['loopback', '127.0.0.1'],
    ['private 10/8', '10.1.2.3'],
    ['private 172.16/12', '172.20.0.1'],
    ['private 192.168/16', '192.168.1.1'],
    ['link-local (cloud metadata)', '169.254.169.254'],
    ['carrier-grade NAT', '100.64.0.1'],
    ['multicast', '224.0.0.1'],
    ['unspecified', '0.0.0.0'],
    ['broadcast', '255.255.255.255'],
    ['IPv6 loopback', '::1'],
    ['IPv6 unspecified', '::'],
    ['IPv6 unique-local', 'fd12:3456:789a::1'],
    ['IPv6 unique-local fc00::/8', 'fc00::1'],
    ['IPv6 link-local', 'fe80::1'],
    ['IPv6 multicast', 'ff02::1'],
    ['IPv4-mapped loopback', '::ffff:127.0.0.1'],
    ['IPv4-mapped private, hex form', '::ffff:a00:1'],
    ['IPv4-mapped link-local, long form', '0:0:0:0:0:ffff:169.254.169.254'],
    ['IPv4-compatible loopback', '::127.0.0.1'],
    ['NAT64 of a private address', '64:ff9b::10.0.0.1'],
    ['6to4 of a private address', '2002:a00:1::1'],
    ['not an address', 'fcm.googleapis.com'],
  ])('refuses a host resolving to %s', async (_name, address) => {
    seamAnswer = [{ address, family: address.includes(':') ? 6 : 4 }];
    expect(await pushAllowed(FCM)).toBe(false);
  });

  it('refuses when one of several addresses is private', async () => {
    seamAnswer = [
      { address: '142.250.74.10', family: 4 },
      { address: '2a00:1450:4001:82b::200a', family: 6 },
      { address: '192.168.0.10', family: 4 },
    ];
    expect(await pushAllowed(FCM)).toBe(false);
  });

  it('allows public IPv4, IPv6 and IPv4-mapped public addresses', async () => {
    seamAnswer = [
      { address: '142.250.74.10', family: 4 },
      { address: '2a00:1450:4001:82b::200a', family: 6 },
      { address: '::ffff:142.250.74.10', family: 6 },
    ];
    expect(await pushAllowed(FCM)).toBe(true);
    expect(seamHosts).toEqual(['fcm.googleapis.com']);
  });

  it('refuses on a lookup error or an empty answer', async () => {
    seamAnswer = new Error('ENOTFOUND');
    expect(await pushAllowed(FCM)).toBe(false);
    seamAnswer = [];
    expect(await pushAllowed(FCM)).toBe(false);
  });

  it('judges the address forms directly', () => {
    expect(isPublicAddress('8.8.8.8')).toBe(true);
    expect(isPublicAddress('2606:4700::1111')).toBe(true);
    expect(isPublicAddress('::ffff:8.8.8.8')).toBe(true);
    expect(isPublicAddress('::ffff:808:808')).toBe(true);
    expect(isPublicAddress('::ffff:192.168.0.1')).toBe(false);
    expect(isPublicAddress('fe80::1%eth0')).toBe(false);
    expect(isPublicAddress('2001:db8::1')).toBe(false);
    expect(isPublicAddress('')).toBe(false);
  });
});

describe('the lookup seam', () => {
  it('is used while FAKE_PUSH_DIR is set outside production', async () => {
    seamAnswer = [{ address: '127.0.0.1', family: 4 }];
    expect(await pushAllowed(FCM)).toBe(false);
    expect(seamHosts).toEqual(['fcm.googleapis.com']);
    expect(realDns.lookup).not.toHaveBeenCalled();
  });

  it('is ignored without FAKE_PUSH_DIR: the real lookup runs', async () => {
    vi.stubEnv('FAKE_PUSH_DIR', '');
    seamAnswer = [{ address: '127.0.0.1', family: 4 }];
    realDns.lookup.mockResolvedValueOnce([{ address: '142.250.74.10', family: 4 }]);
    expect(await pushAllowed(FCM)).toBe(true);
    expect(seamHosts).toEqual([]);
    expect(realDns.lookup).toHaveBeenCalledWith(
      'fcm.googleapis.com',
      expect.objectContaining({ all: true }),
    );
  });

  it('is ignored with APP_ENV=production: the real lookup runs', async () => {
    vi.stubEnv('APP_ENV', 'production');
    seamAnswer = PUBLIC;
    realDns.lookup.mockResolvedValueOnce([{ address: '10.0.0.7', family: 4 }]);
    expect(await pushAllowed(FCM)).toBe(false);
    expect(seamHosts).toEqual([]);
    expect(realDns.lookup).toHaveBeenCalledTimes(1);
    realDns.lookup.mockRejectedValueOnce(new Error('ENOTFOUND'));
    expect(await pushAllowed(FCM)).toBe(false);
  });

  it('is ignored with VERCEL_ENV=production whatever APP_ENV says: the real lookup runs', async () => {
    // As the other production refusals (domain.ts, F-15): a missing or mistyped APP_ENV on the
    // hosted production does not switch the refusal off.
    vi.stubEnv('VERCEL_ENV', 'production');
    seamAnswer = PUBLIC;
    realDns.lookup.mockResolvedValueOnce([{ address: '10.0.0.7', family: 4 }]);
    expect(await pushAllowed(FCM)).toBe(false);
    expect(seamHosts).toEqual([]);
    expect(realDns.lookup).toHaveBeenCalledTimes(1);
  });
});

describe('FAKE_PUSH_DIR in production', () => {
  afterEach(() => {
    // Runs before the file's own `afterEach`: the seam is removed while APP_ENV is `test` again.
    vi.stubEnv('APP_ENV', 'test');
    stopPushServices();
  });

  for (const [name, value] of [
    ['APP_ENV', 'production'],
    ['VERCEL_ENV', 'production'],
  ] as const) {
    it(`is not used with ${name}=${value}: the push goes through the gate and no file is written`, async () => {
      useVapid();
      const calls: string[] = [];
      // The stub is set while APP_ENV is still `test` (`setEgressForTests` refuses otherwise).
      stubPushServices((call) => {
        calls.push(call.url);
        return 201;
      });
      vi.stubEnv(name, value);
      // No answer left queued by an earlier case.
      realDns.lookup.mockReset();
      realDns.lookup.mockResolvedValue([{ address: '142.250.74.10', family: 4 }]);
      try {
        expect(await sendPush(FCM)).toBe('sent');
      } finally {
        realDns.lookup.mockReset();
        realDns.lookup.mockImplementation(async () => [{ address: '203.0.114.7', family: 4 }]);
      }
      expect(calls).toEqual([FCM]);
      expect(seamHosts).toEqual([]);
      expect(readdirSync(pushDir)).toEqual([]);
      expect(await readFakePushes(FCM)).toEqual([]);
    });
  }
});
