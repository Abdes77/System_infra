// Push adapter (docs/design/part-07.md 2.6 to 2.8, 4.1). A push has no body: the browser shows a
// neutral text it stored itself, so no payload encryption (RFC 8291) is needed, only the signed
// VAPID header of RFC 8292 on `node:crypto` (`web-push` is not used: MPL-2.0; `jose` is not a
// dependency of this package). Delivery follows RFC 8030: a `POST` with a `TTL` header; 201 (or
// 200) is accepted, 404 or 410 means the subscription is gone.
//
// Nothing can aim a push at an address of a member's choosing: an endpoint is called only when it
// is `https:` on the default port, without user info, its host is on `PUSH_HOSTS`, and every
// address the host resolves to is public. The check runs when a subscription is stored and again
// before every send (an address may change). The send itself goes through the gate for outgoing
// calls of part 8 (`egress()`, docs/design/part-08.md 4.1) with `PUSH_HOSTS` as its policy, which
// checks the host and the addresses once more and connects to the address it checked; whether an
// address is public is the gate's one list of ranges (`isPublicAddress` of `@erp/egress`).
//
// With `FAKE_PUSH_DIR` set (development and tests) a push is one JSON file in that folder instead
// of a call, and `readFakePushes(endpoint)` reads them, as the fake inbox of `email.ts` does. The
// test seam `setPushLookup` replaces the address lookup only while `FAKE_PUSH_DIR` is set. Both
// are off in production (`APP_ENV` or `VERCEL_ENV` is `production`, as `domain.ts` reads it):
// there `FAKE_PUSH_DIR` is ignored, so a push goes through the gate and no file is written.
//
// No key is ever written to a log line, an error or a fake push file (the public key is part of
// the header, the private key never leaves this module).
import { createPrivateKey, randomUUID, sign } from 'node:crypto';
import { promises as dns } from 'node:dns';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { addressClass, type EgressPolicy, isPublicAddress as gatePublic } from '@erp/egress';
import { vapidConfig } from '../notifications/vapid.ts';
import { egress } from './egress.ts';

/**
 * The push services an endpoint may point at (checked against the vendors' documentation on
 * 2026-12-09: Firebase "Configure your network for FCM", Mozilla autopush, WebKit "Meet Web Push",
 * Microsoft "Adding WNS traffic to the firewall allowlist"). A `*.` entry matches one or more
 * labels before the suffix, never the bare suffix. It is also the host list of the gate's policy
 * for a send (`PUSH_POLICY`).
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
  /** The HTTP call (tests); given, it is used instead of the fake folder and the gate. */
  fetch?: typeof fetch;
}

/** Longest endpoint accepted (the push services' URLs are a few hundred characters). */
export const PUSH_ENDPOINT_MAX = 2000;
/** How long a push service may keep an undelivered message: one day (RFC 8030 5.2). */
const TTL_SECONDS = '86400';
/** The token's lifetime; RFC 8292 2 allows at most 24 hours. */
const TOKEN_SECONDS = 12 * 3600;
const SEND_TIMEOUT_MS = 10_000;

/** The gate's policy of a push: the push services only, port 443, no redirect followed. */
const PUSH_POLICY: EgressPolicy = {
  hosts: PUSH_HOSTS,
  maxRedirects: 0,
  timeoutMs: SEND_TIMEOUT_MS,
  maxResponseBytes: 65_536,
};

const isProduction = (value: string | undefined): boolean =>
  (value ?? '').trim().toLowerCase() === 'production';

/**
 * Production: `APP_ENV` is `production`, or the host says this is its production deployment
 * (`VERCEL_ENV`), so a missing or mistyped `APP_ENV` does not switch the test seams on.
 */
const production = (): boolean =>
  isProduction(process.env.APP_ENV) || isProduction(process.env.VERCEL_ENV);

/** The fake push service's folder; never in production. */
const fakeDir = (): string => (production() ? '' : (process.env.FAKE_PUSH_DIR?.trim() ?? ''));

// ---- The address lookup and its test seam ----

let seamLookup: PushLookup | null = null;

/**
 * Tests only: answer address lookups with `fn` (null restores the real lookup). The given lookup
 * is used only while `FAKE_PUSH_DIR` is set outside production (`fakeDir`); otherwise the real
 * lookup runs whatever was set.
 */
export function setPushLookup(fn: PushLookup | null): void {
  seamLookup = fn;
}

const realLookup: PushLookup = async (host) => dns.lookup(host, { all: true, verbatim: true });

function activeLookup(): PushLookup {
  if (seamLookup && fakeDir() && !production()) return seamLookup;
  return realLookup;
}

// ---- Which addresses are public ----

const isIPv4 = (text: string): boolean => !text.includes(':') && addressClass(text) !== 'invalid';
const isIPv6 = (text: string): boolean => text.includes(':') && addressClass(text) !== 'invalid';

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

/**
 * True for an address on the public internet, as the gate of part 8 judges it (only global
 * unicast for IPv6, every special-purpose range refused); every other form (and nonsense) is
 * refused. An IPv4-mapped address (::ffff:0:0/96), which a lookup may answer, is judged as the
 * IPv4 address inside.
 */
export function isPublicAddress(address: string): boolean {
  if (typeof address !== 'string') return false;
  const bytes = ipv6Bytes(address) ?? [];
  const mapped =
    bytes.length === 16 && bytes.slice(0, 12).join('.') === '0.0.0.0.0.0.0.0.0.0.255.255';
  return gatePublic(mapped ? bytes.slice(12).join('.') : address);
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

  if (options.fetch) {
    try {
      const response = await options.fetch(endpoint, {
        method: 'POST',
        headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      await response.body?.cancel().catch(() => undefined);
      if (response.type === 'opaqueredirect') return 'failed';
      return resultOf(response.status);
    } catch {
      return 'failed';
    }
  }

  // The gate checks the endpoint against `PUSH_HOSTS` and its addresses again, and follows no
  // redirect: a 3xx answer is `failed`.
  try {
    const response = await egress().request(
      { method: 'POST', url: endpoint, headers },
      PUSH_POLICY,
    );
    return resultOf(response.status);
  } catch {
    return 'failed';
  }
}

/** `sent` for 201 or 200, `gone` for 404 or 410, `failed` for anything else. */
function resultOf(status: number): PushResult {
  if (status === 201 || status === 200) return 'sent';
  if (status === 404 || status === 410) return 'gone';
  return 'failed';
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
