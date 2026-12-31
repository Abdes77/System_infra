// Helpers of the device copy's browser tests (docs/design/part-13.md 2.9, 5.2 cases 8 to 10;
// T13AS08): the feature `device.copy` switched on and off for one tenant through
// `platform.tenant_overrides` (the server reads a tenant's features with a delay of up to 30 s, so
// each switch waits until `me.get` shows it), the raw IndexedDB database `erp-device` read in the
// page with plain IndexedDB calls, the waits for what the app writes, and the support sign-in of
// the seeded staff member (as e2e/support.spec.ts does).
import { createHmac } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { type BrowserContext, expect, type Page } from '@playwright/test';
import { literal, psql } from '../../tools/db/lib.mjs';
import { type ApiSession, api, apiSignIn, call, tenantHost } from '../helpers';
import { emailedCode } from '../ui';

export const ACME = tenantHost('acme');
export const GALLERY = tenantHost('gallery');
export const ADMIN_API = 'localhost:3101';
export const FEATURE = 'device.copy';
const db = { db: 'erp_e2e' };

/** The admin of each tenant the specs switch the feature for. */
const ADMINS: Record<string, string> = {
  [ACME]: 'admin@acme.test',
  [GALLERY]: 'admin@gallery.test',
};

/** The SQL that names the tenant of `host`. */
function tenantOf(host: string): string {
  const hostname = host.split(':')[0] ?? host;
  return `(select tenant_id from platform.tenant_domains where hostname = ${literal(hostname)})`;
}

/** The tenant id of `host`. */
export function tenantIdOf(host: string): string {
  return psql(`select ${tenantOf(host)}`, db);
}

async function featuresOf(session: ApiSession): Promise<string[]> {
  const me = await session.call('me.get');
  return (me.data?.features ?? []) as string[];
}

/**
 * Switches `device.copy` on or off for the tenant of each host (an entry of its row in
 * `platform.tenant_overrides`; other entries are left as they are) and waits until `me.get` of
 * the tenant's admin shows it.
 */
export async function setDeviceCopy(hosts: string[], on: boolean): Promise<void> {
  for (const host of hosts) {
    const tenant = tenantOf(host);
    psql(
      on
        ? `insert into platform.tenant_overrides (tenant_id, features)
             values (${tenant}, '{"${FEATURE}": true}'::jsonb)
           on conflict (tenant_id) do update
             set features = platform.tenant_overrides.features || '{"${FEATURE}": true}'::jsonb`
        : `update platform.tenant_overrides set features = features - ${literal(FEATURE)}
            where tenant_id = ${tenant}`,
      db,
    );
  }
  await Promise.all(
    hosts.map(async (host) => {
      const admin = await apiSignIn(ADMINS[host] as string, host);
      await expect
        .poll(async () => (await featuresOf(admin)).includes(FEATURE), {
          timeout: 45_000,
          intervals: [1000],
          message: `${FEATURE} ${on ? 'on' : 'off'} for ${host}`,
        })
        .toBe(on);
    }),
  );
}

/** A row of the store `profiles`, as stored. */
export interface RawProfile {
  profile: string;
  storeId: string;
  format: number;
  createdAt: string;
  usedAt: string;
  bytes: number;
  index: { iv: string; data: string } | null;
  lastScreen: { iv: string; data: string } | null;
  branding: unknown;
}

/** A row of the store `entries`, as stored. */
export interface RawEntry {
  profile: string;
  key: string;
  kind: string;
  typeId: string | null;
  sealed: { iv: string; data: string };
  bytes: number;
  storedAt: string;
  usedAt: string;
  permissionsVersion: number;
  configVersion: number;
}

/** Every row of both stores of `erp-device` in the page's origin, and all of it as JSON text. */
export interface RawDevice {
  profiles: RawProfile[];
  entries: RawEntry[];
  text: string;
}

/**
 * Reads `erp-device` in `page` with plain IndexedDB calls. A database that does not exist yet is
 * not created (the app creates it with its stores); it reads as empty.
 */
export async function readDevice(page: Page): Promise<RawDevice> {
  const rows = await page.evaluate(
    () =>
      new Promise<{ profiles: unknown[]; entries: unknown[] }>((resolve, reject) => {
        const empty = { profiles: [], entries: [] };
        const opening = indexedDB.open('erp-device');
        opening.onupgradeneeded = () => {
          // It does not exist: leave it to the app.
          opening.transaction?.abort();
        };
        opening.onerror = () => resolve(empty);
        opening.onblocked = () => reject(new Error('erp-device is blocked'));
        opening.onsuccess = () => {
          const database = opening.result;
          const names = ['profiles', 'entries'];
          if (!names.every((n) => database.objectStoreNames.contains(n))) {
            database.close();
            resolve(empty);
            return;
          }
          const tx = database.transaction(names, 'readonly');
          const profiles = tx.objectStore('profiles').getAll();
          const entries = tx.objectStore('entries').getAll();
          tx.oncomplete = () => {
            database.close();
            resolve({ profiles: profiles.result, entries: entries.result });
          };
          tx.onerror = () => {
            database.close();
            reject(tx.error);
          };
        };
      }),
  );
  return {
    profiles: rows.profiles as RawProfile[],
    entries: rows.entries as RawEntry[],
    text: JSON.stringify(rows),
  };
}

/** Waits until the profile holds an entry of each kind in `kinds` (writes land within ~2 s). */
export async function waitForEntries(
  page: Page,
  kinds: string[],
  timeout = 45_000,
): Promise<RawDevice> {
  await expect
    .poll(
      async () => {
        const { entries } = await readDevice(page);
        return kinds.filter((k) => !entries.some((e) => e.kind === k));
      },
      { timeout, intervals: [500], message: `entries of the kinds ${kinds.join(', ')}` },
    )
    .toEqual([]);
  return readDevice(page);
}

/** Waits until the browser holds one profile row (the background start without a profile). */
export async function waitForProfile(page: Page, timeout = 30_000): Promise<RawDevice> {
  await expect
    .poll(async () => (await readDevice(page)).profiles.length, { timeout, intervals: [500] })
    .toBe(1);
  return readDevice(page);
}

/** Waits until no profile row and no entry is left. */
export async function waitForEmpty(page: Page, timeout = 15_000): Promise<void> {
  await expect
    .poll(
      async () => {
        const { profiles, entries } = await readDevice(page);
        return profiles.length + entries.length;
      },
      { timeout, intervals: [250], message: 'an empty device copy' },
    )
    .toBe(0);
}

/**
 * Opens `path` on `host` until the page starts from a stored profile: the first visit opens a
 * profile in the background, the reload starts from it (so every answer of the page is written).
 * Returns once the profile holds entries of `kinds`.
 */
export async function visitWithCopy(
  page: Page,
  host: string,
  path: string,
  kinds: string[],
): Promise<RawDevice> {
  await page.goto(`http://${host}${path}`);
  await waitForProfile(page);
  await page.reload();
  return waitForEntries(page, kinds);
}

/** The session cookie of `context` on `host`, as a `cookie` header. */
export async function cookieOf(context: BrowserContext, host: string): Promise<string> {
  const cookies = await context.cookies(`http://${host}`);
  return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
}

/** Ends the browser's session on the server, from Node, with the browser's own cookie. */
export async function endSessionOnServer(context: BrowserContext, host: string): Promise<void> {
  const cookie = await cookieOf(context, host);
  const res = await api(host, '/api/auth/sign-out', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: '{}',
  });
  expect(res.status).toBe(200);
}

/** Page ids, type ids and field ids by key, from the resolved configuration of `page`'s user. */
export async function configOf(page: Page, host: string) {
  const { data } = await call(page, host, 'config.resolved');
  const config = data.config as {
    pages: { id: string; key: string }[];
    recordTypes: { id: string; key: string; fields: { id: string; key: string }[] }[];
  };
  const type = (key: string) => config.recordTypes.find((t) => t.key === key);
  return {
    pageId: (key: string) => config.pages.find((p) => p.key === key)?.id as string,
    typeId: (key: string) => type(key)?.id as string,
    fieldId: (typeKey: string, key: string) =>
      type(typeKey)?.fields.find((f) => f.key === key)?.id as string,
  };
}

// ---------- the support sign-in (as e2e/support.spec.ts) ----------

const STAFF = { email: 'support@staff.test', totpSecret: 'ERPSUPPORTSTAFFTESTAUTHENTICATOR' };

/** The authenticator-app code of a Base32 secret now (RFC 6238: SHA-1, six digits, 30 s). */
function totpCode(secret: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of secret.replace(/=+$/, '')) {
    bits += alphabet.indexOf(char).toString(2).padStart(5, '0');
  }
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000 / 30)));
  const hmac = createHmac('sha1', key).update(counter).digest();
  const offset = (hmac[hmac.length - 1] as number) & 0x0f;
  const value = hmac.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 1_000_000).padStart(6, '0');
}

/** The cookies a response sets, added to a `cookie` header (cleared ones removed). */
function withCookies(res: Response, before = ''): string {
  const jar = new Map<string, string>();
  for (const part of before.split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name) jar.set(name, value.join('='));
  }
  for (const line of res.headers.getSetCookie()) {
    const [name, ...value] = (line.split(';')[0] ?? '').trim().split('=');
    if (!name) continue;
    if (/max-age=0\b/i.test(line) || value.join('=') === '') jar.delete(name);
    else jar.set(name, value.join('='));
  }
  return [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
}

const adminPost = (path: string, body: unknown, cookie = '') =>
  api(ADMIN_API, path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });

/** The number of messages in the fake inbox for an address. */
function inboxCount(email: string): number {
  const configured = process.env.FAKE_INBOX_DIR || '.tmp/inbox-e2e';
  const dir = isAbsolute(configured) ? configured : join(import.meta.dirname, '../..', configured);
  try {
    return readdirSync(dir)
      .filter((n) => n.endsWith('.json'))
      .map((n) => JSON.parse(readFileSync(join(dir, n), 'utf8')) as { to?: string })
      .filter((m) => m.to?.toLowerCase() === email.toLowerCase()).length;
  } catch {
    return 0;
  }
}

/**
 * Signs the seeded support staff member in to the admin API and starts a support session for
 * `userId` of `tenantId`; returns the one-time link the browser follows.
 */
export async function supportLink(tenantId: string, userId: string): Promise<string> {
  const before = inboxCount(STAFF.email);
  const sent = await adminPost('/api/auth/email-otp/send-verification-otp', {
    email: STAFF.email,
    type: 'sign-in',
  });
  expect(sent.status).toBe(200);
  const otp = await emailedCode(STAFF.email, before);
  const first = await adminPost('/api/auth/sign-in/email-otp', { email: STAFF.email, otp });
  expect(first.status).toBe(200);
  const second = await adminPost(
    '/api/auth/two-factor/verify-totp',
    { code: totpCode(STAFF.totpSecret) },
    withCookies(first),
  );
  expect(second.status, await second.clone().text()).toBe(200);
  const cookie = withCookies(second, withCookies(first));
  const me = await adminPost('/api/rpc/staff/me', { json: {} }, cookie);
  expect(me.status).toBe(200);
  const { staffId } = ((await me.json()) as { json: { staffId: string } }).json;
  const started = await adminPost(
    '/api/rpc/support/start',
    { json: { staffId, tenantId, userId, reason: 'E2E: the device copy is wiped' } },
    cookie,
  );
  expect(started.status, await started.clone().text()).toBe(200);
  return ((await started.json()) as { json: { url: string } }).json.url;
}
