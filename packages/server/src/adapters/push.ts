// Push adapter (docs/design/part-07.md 2.6 to 2.8, 4.1). A push has no body: the browser shows a
// neutral text it stored itself, so no payload encryption (RFC 8291) is needed, only the signed
// VAPID header of RFC 8292 on `node:crypto` (`web-push` is not used: MPL-2.0; `jose` is not a
// dependency of this package). Delivery follows RFC 8030: a `POST` with a `TTL` header; 201 (or
// 200) is accepted, 404 or 410 means the subscription is gone.
//
// Nothing can aim a push at an address of a member's choosing: an endpoint is called only when it
// is `https:` on the default port, without user info, its host is on `PUSH_HOSTS`, and every
// address the host resolves to is public. The check runs when a subscription is stored and again
// before every send (an address may change).
//
// With `FAKE_PUSH_DIR` set (development and tests) a push is one JSON file in that folder instead
// of a call, and `readFakePushes(endpoint)` reads them, as the fake inbox of `email.ts` does. The
// test seam `setPushLookup` replaces the address lookup only while `FAKE_PUSH_DIR` is set and
// `APP_ENV` is not `production`.
//
// No key is ever written to a log line, an error or a fake push file (the public key is part of
// the header, the private key never leaves this module).
import { createPrivateKey, randomUUID, sign } from 'node:crypto';
import { promises as dns } from 'node:dns';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { BlockList, isIPv4, isIPv6 } from 'node:net';
import { join } from 'node:path';
import { vapidConfig } from '../notifications/vapid.ts';

/**
 * The push services an endpoint may point at (checked against the vendors' documentation on
 * 2026-12-09: Firebase "Configure your network for FCM", Mozilla autopush, WebKit "Meet Web Push",
 * Microsoft "Adding WNS traffic to the firewall allowlist"). A `*.` entry matches one or more
 * labels before the suffix, never the bare suffix. Part 8's gate for outgoing calls takes it over.
 */
export const PUSH_HOSTS: readonly string[] = Object.freeze([
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  '*.push.apple.com',
  '*.notify.windows.com',
]);

export type PushResult = 'sent' | 'gone' | 'failed';

/** One resolved address, as `dns.promises.lookup(host, { all: true })` answers. */
export interface PushAddress {
  address: string;
  family: number;
}

export type PushLookup = (host: string) => Promise<PushAddress[]>;

/** A push the fake service received (`FAKE_PUSH_DIR`): what would have been sent, never a key. */
export interface StoredPush {
  id: string;
  endpoint: string;
  sentAt: string;
  headers: { TTL: string; Authorization: string };
}

export interface SendPushOptions {
  /** The HTTP call; given, it is used instead of the fake folder and the global `fetch`. */
  fetch?: typeof fetch;
}

/** Longest endpoint accepted (the push services' URLs are a few hundred characters). */
export const PUSH_ENDPOINT_MAX = 2000;
/** How long a push service may keep an undelivered message: one day (RFC 8030 5.2). */
const TTL_SECONDS = '86400';
/** The token's lifetime; RFC 8292 2 allows at most 24 hours. */
const TOKEN_SECONDS = 12 * 3600;
const SEND_TIMEOUT_MS = 10_000;

const fakeDir = (): string => process.env.FAKE_PUSH_DIR?.trim() ?? '';

// ---- The address lookup and its test seam ----

let seamLookup: PushLookup | null = null;

/**
 * Tests only: answer address lookups with `fn` (null restores the real lookup). The given lookup
 * is used only while `FAKE_PUSH_DIR` is set and `APP_ENV` is not `production`; otherwise the real
 * lookup runs whatever was set.
 */
export function setPushLookup(fn: PushLookup | null): void {
  seamLookup = fn;
}

const realLookup: PushLookup = async (host) => dns.lookup(host, { all: true, verbatim: true });

function activeLookup(): PushLookup {
  const production = (process.env.APP_ENV ?? '').trim().toLowerCase() === 'production';
  if (seamLookup && fakeDir() && !production) return seamLookup;
  return realLookup;
}

// ---- Which addresses are public ----

/** IPv4 ranges that are not on the public internet (RFC 6890 and the multicast block). */
const privateV4 = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8], // "this network", the unspecified address
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.88.99.0', 24], // 6to4 relay anycast
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, the broadcast address
] as const) {
  privateV4.addSubnet(net, prefix, 'ipv4');
}

/** IPv6 ranges inside global unicast (2000::/3) that are still not public. */
const privateV6 = new BlockList();
for (const [net, prefix] of [
  ['2001::', 23], // IETF protocol assignments (Teredo among them)
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4: an IPv4 address inside, possibly a private one
  ['3fff::', 20], // documentation
] as const) {
  privateV6.addSubnet(net, prefix, 'ipv6');
}

/** The 16 bytes of an IPv6 address in any text form (with `::` and a trailing IPv4), or null. */
function ipv6Bytes(text: string): number[] | null {
  let address = (text.split('%')[0] ?? '').toLowerCase();
  if (!isIPv6(address)) return null;
  const lastColon = address.lastIndexOf(':');
  const last = address.slice(lastColon + 1);
  if (last.includes('.')) {
    // A trailing IPv4 address is the last two groups.
    if (!isIPv4(last)) return null;
    const [a = 0, b = 0, c = 0, d = 0] = last.split('.').map(Number);
    address = `${address.slice(0, lastColon + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const parse = (part: string): number[] =>
    part === '' ? [] : part.split(':').map((h) => Number.parseInt(h, 16));
  let groups: number[];
  const gap = address.indexOf('::');
  if (gap >= 0) {
    const head = parse(address.slice(0, gap));
    const rest = parse(address.slice(gap + 2));
    const zeros = 8 - head.length - rest.length;
    if (zeros < 0) return null;
    groups = [...head, ...new Array<number>(zeros).fill(0), ...rest];
  } else {
    groups = parse(address);
  }
  if (groups.length !== 8 || groups.some((g) => !Number.isInteger(g) || g < 0 || g > 0xffff)) {
    return null;
  }
  return groups.flatMap((g) => [g >> 8, g & 0xff]);
}

/** True for an address on the public internet; every other form (and nonsense) is refused. */
export function isPublicAddress(address: string): boolean {
  if (isIPv4(address)) return !privateV4.check(address, 'ipv4');
  const bytes = ipv6Bytes(address);
  if (!bytes) return false;
  // IPv4-mapped (::ffff:0:0/96): judged as the IPv4 address inside.
  if (bytes.slice(0, 10).every((b) => b === 0) && bytes[10] === 0xff && bytes[11] === 0xff) {
    return isPublicAddress(bytes.slice(12).join('.'));
  }
  // Only global unicast (2000::/3) is public: this refuses the unspecified address, loopback,
  // IPv4-compatible and NAT64 forms, unique-local (fc00::/7), link-local (fe80::/10), site-local
  // and multicast (ff00::/8).
  if (((bytes[0] ?? 0) & 0xe0) !== 0x20) return false;
  const canonical: string[] = [];
  for (let i = 0; i < 16; i += 2)
    canonical.push((((bytes[i] ?? 0) << 8) | (bytes[i + 1] ?? 0)).toString(16));
  return !privateV6.check(canonical.join(':'), 'ipv6');
}

// ---- Which endpoints are allowed ----

const LABELS = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;

/** True when the host is on `PUSH_HOSTS`; `*.x` needs at least one label before `x`. */
export function pushHostListed(host: string): boolean {
  const name = host.toLowerCase();
  return PUSH_HOSTS.some((entry) => {
    if (!entry.startsWith('*.')) return name === entry;
    const suffix = entry.slice(1);
    if (!name.endsWith(suffix)) return false;
    const labels = name.slice(0, -suffix.length);
    return labels.length > 0 && LABELS.test(labels);
  });
}

/** The URL of an endpoint that passes the form rules (no lookup), or null. */
function parseEndpoint(endpoint: string): URL | null {
  if (typeof endpoint !== 'string' || endpoint.length > PUSH_ENDPOINT_MAX) return null;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username !== '' || url.password !== '') return null;
  if (url.port !== '') return null;
  if (!pushHostListed(url.hostname)) return null;
  return url;
}

/**
 * True when the server may call this endpoint: `https:`, no user or password, the default port,
 * at most 2,000 characters, the host on `PUSH_HOSTS`, and every address it resolves to public.
 * A lookup error or an empty answer refuses.
 */
export async function pushAllowed(endpoint: string): Promise<boolean> {
  const url = parseEndpoint(endpoint);
  if (!url) return false;
  let addresses: PushAddress[];
  try {
    addresses = await activeLookup()(url.hostname);
  } catch {
    return false;
  }
  if (!Array.isArray(addresses) || addresses.length === 0) return false;
  return addresses.every((a) => typeof a?.address === 'string' && isPublicAddress(a.address));
}

// ---- The VAPID header (RFC 8292) ----

const b64url = (data: string | Buffer): string => Buffer.from(data).toString('base64url');

/**
 * The `Authorization` header value for a push to `endpoint`: `vapid t=<token>, k=<public key>`,
 * the token an ES256 JWT with `aud` = the endpoint's origin, `exp` = `now` + 12 hours and `sub` =
 * `VAPID_SUBJECT`. Null without the VAPID variables; throws (naming no key) when they are not a
 * P-256 pair.
 */
export function vapidHeader(endpoint: string, now: Date = new Date()): string | null {
  const config = vapidConfig();
  if (!config) return null;
  const point = Buffer.from(config.publicKey, 'base64url');
  const scalar = Buffer.from(config.privateKey, 'base64url');
  if (point.length !== 65 || point[0] !== 4 || scalar.length !== 32) {
    throw new Error('push: VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are not a P-256 pair');
  }
  let key: ReturnType<typeof createPrivateKey>;
  try {
    key = createPrivateKey({
      format: 'jwk',
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: b64url(point.subarray(1, 33)),
        y: b64url(point.subarray(33, 65)),
        d: b64url(scalar),
      },
    });
  } catch {
    throw new Error('push: VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are not a P-256 pair');
  }
  const header = b64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64url(
    JSON.stringify({
      aud: new URL(endpoint).origin,
      exp: Math.floor(now.getTime() / 1000) + TOKEN_SECONDS,
      sub: config.subject,
    }),
  );
  const data = `${header}.${claims}`;
  const signature = sign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${data}.${b64url(signature)}, k=${b64url(point)}`;
}

// ---- Sending ----

/**
 * Sends one push without a body. `sent` for 201 or 200, `gone` for 404 or 410 (the caller deletes
 * the subscription), `failed` for anything else, a redirect, an error, a timeout, an endpoint that
 * is no longer allowed, or no VAPID configuration (then nothing is sent).
 */
export async function sendPush(
  endpoint: string,
  options: SendPushOptions = {},
): Promise<PushResult> {
  if (!vapidConfig()) return 'failed';
  if (!(await pushAllowed(endpoint))) return 'failed';
  let authorization: string | null;
  try {
    authorization = vapidHeader(endpoint, new Date());
  } catch {
    return 'failed';
  }
  if (!authorization) return 'failed';
  const headers = { TTL: TTL_SECONDS, Authorization: authorization };

  const dir = fakeDir();
  if (!options.fetch && dir) {
    await mkdir(dir, { recursive: true });
    const id = randomUUID();
    const stored: StoredPush = { id, endpoint, sentAt: new Date().toISOString(), headers };
    await writeFile(join(dir, `${Date.now()}-${id}.json`), JSON.stringify(stored), 'utf8');
    return 'sent';
  }

  const call = options.fetch ?? fetch;
  try {
    const response = await call(endpoint, {
      method: 'POST',
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    await response.body?.cancel().catch(() => undefined);
    if (response.type === 'opaqueredirect') return 'failed';
    if (response.status === 201 || response.status === 200) return 'sent';
    if (response.status === 404 || response.status === 410) return 'gone';
    return 'failed';
  } catch {
    return 'failed';
  }
}

/** The pushes the fake service received for one endpoint, oldest first (tests only). */
export async function readFakePushes(endpoint: string): Promise<StoredPush[]> {
  const dir = fakeDir();
  if (!dir) return [];
  let names: string[];
  try {
    names = (await readdir(dir)).filter((n) => n.endsWith('.json')).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const out: StoredPush[] = [];
  for (const name of names) {
    let text: string;
    try {
      text = await readFile(join(dir, name), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    const push = JSON.parse(text) as StoredPush;
    if (push.endpoint === endpoint) out.push(push);
  }
  return out.sort((a, b) => a.sentAt.localeCompare(b.sentAt));
}
