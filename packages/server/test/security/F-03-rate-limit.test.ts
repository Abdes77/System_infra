// F-03 (docs/security/findings.json): sending and trying sign-in codes is limited per client
// address and per email address, with counts in auth.verification that every instance of the
// client sign-in shares. Each run uses client addresses of its own (198.18.<random>.<n>), so
// counts left in the database by an earlier run do not interfere.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SqlRunner } from '@erp/db';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { keyUuid } from '../../src/auth/adapter.ts';
import { AUTH_BASE_PATH, authRouter, createAuth } from '../../src/auth/index.ts';
import { countRequest, rateLimitStorage } from '../../src/auth/rate-limit.ts';
import { sql, unique } from '../auth/support.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const appHost = `app.${process.env.APP_DOMAIN ?? 'erp.test'}`;
const savedInbox = process.env.FAKE_INBOX_DIR;

beforeAll(() => {
  vi.stubEnv('FAKE_INBOX_DIR', mkdtempSync(join(tmpdir(), 'erp-inbox-f03-')));
});
afterAll(() => {
  vi.stubEnv('FAKE_INBOX_DIR', savedInbox);
});

/** A client address of this run (198.18.<random>.<random>), never used twice by it. */
const used = new Set<string>();
const octet = (): number => Math.floor(Math.random() * 254) + 1;
function freshAddress(): string {
  for (;;) {
    const address = `198.18.${octet()}.${octet()}`;
    if (used.has(address)) continue;
    used.add(address);
    return address;
  }
}

/** A POST to a sign-in route; `address` is the client address the host forwards, if any. */
function post(path: string, body: unknown, address?: string): Request {
  const headers: Record<string, string> = {
    origin: `https://${appHost}`,
    'content-type': 'application/json',
  };
  if (address) headers['x-forwarded-for'] = address;
  return new Request(`https://${appHost}${AUTH_BASE_PATH}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

const sendCode = (email: string, address?: string) =>
  post('/email-otp/send-verification-otp', { email, type: 'sign-in' }, address);
const trySignIn = (email: string, otp: string, address?: string) =>
  post('/sign-in/email-otp', { email, otp }, address);

const inboxCount = async (emails: string[]): Promise<number> =>
  (await Promise.all(emails.map((e) => readFakeInbox(e)))).reduce((n, m) => n + m.length, 0);

const newEmail = (prefix: string) => `${unique(prefix)}@example.test`;

describe('F-03: sign-in codes are rate limited across instances', () => {
  const routerA = authRouter(createAuth({}));
  const routerB = authRouter(createAuth({}));

  it('F-03: the 6th code requested from one address within 10 minutes answers 429; 5 codes are sent', async () => {
    const address = freshAddress();
    const emails = Array.from({ length: 6 }, () => newEmail('f03send'));
    const statuses: number[] = [];
    for (const email of emails)
      statuses.push((await routerA.fetch(sendCode(email, address))).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    expect(await inboxCount(emails)).toBe(5);
  });

  it('F-03: the count is shared by two separate createAuth() instances', async () => {
    const address = freshAddress();
    const emails = Array.from({ length: 6 }, () => newEmail('f03shared'));
    const statuses: number[] = [];
    for (const [i, email] of emails.entries()) {
      const router = i % 2 === 0 ? routerA : routerB;
      statuses.push((await router.fetch(sendCode(email, address))).status);
    }
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    expect(await inboxCount(emails)).toBe(5);
    // The count lives in the database, where every function instance on the host reads it.
    const identifier = `rate-limit:${address}|/email-otp/send-verification-otp`;
    const rows = await sql('select identifier, value from auth.verification where id = $1::uuid', [
      keyUuid(identifier),
    ]);
    expect(rows).toEqual([{ identifier, value: '6' }]);
  });

  it('F-03: the 11th sign-in attempt from one address within 10 minutes answers 429', async () => {
    const email = newEmail('f03try');
    expect((await routerA.fetch(sendCode(email, freshAddress()))).status).toBe(200);
    const address = freshAddress();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const router = i % 2 === 0 ? routerA : routerB;
      statuses.push((await router.fetch(trySignIn(email, '000000', address))).status);
    }
    expect(statuses.slice(0, 10).every((s) => s >= 400 && s < 500 && s !== 429)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it('F-03: a 6th code for one email address from 6 different client addresses within an hour answers 429 and sends no 6th email', async () => {
    const email = newEmail('f03mail');
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const router = i % 2 === 0 ? routerA : routerB;
      statuses.push((await router.fetch(sendCode(email, freshAddress()))).status);
    }
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    expect((await readFakeInbox(email)).length).toBe(5);
  });

  it('F-03: requests without x-forwarded-for are not counted', async () => {
    const email = newEmail('f03local');
    // The count hosted requests without an address share; another file may be adding to it.
    const shared = async (): Promise<number> => {
      const [row] = await sql(
        'select value::int as n from auth.verification where id = $1::uuid and expires_at > now()',
        [keyUuid('rate-limit:no-trusted-ip|/email-otp/send-verification-otp')],
      );
      return Number(row?.n ?? 0);
    };
    const before = await shared();
    for (let i = 0; i < 7; i++) {
      expect((await routerA.fetch(sendCode(email))).status).toBe(200);
    }
    expect((await readFakeInbox(email)).length).toBe(7);
    const identifiers = [
      `rate-limit:otp-email:${email}`,
      'rate-limit:127.0.0.1|/email-otp/send-verification-otp',
    ];
    const rows = await sql('select identifier from auth.verification where id = any($1::uuid[])', [
      identifiers.map(keyUuid),
    ]);
    expect(rows).toEqual([]);
    expect((await shared()) - before).toBeLessThan(7);
  });
});

describe('F-03: the shared counter', () => {
  it('F-03: rateLimitStorage never queries for a local or unknown client address', async () => {
    const db = {
      query: async () => {
        throw new Error('no query expected');
      },
    };
    const storage = rateLimitStorage('auth', db);
    for (const key of ['127.0.0.1|/sign-in/email-otp', 'no-trusted-ip|/get-session']) {
      expect(await storage.consume(key, { window: 60, max: 1 })).toEqual({
        allowed: true,
        retryAfter: null,
      });
    }
  });

  it('F-03: countRequest counts in one window, refuses above max with the seconds left, and starts again once the window is over', async () => {
    const db: SqlRunner = {
      query: async (text, params) => (await sql(text, [...(params ?? [])])) as never,
    };
    const key = `${freshAddress()}|/f03-${unique('k')}`;
    const rule = { window: 120, max: 2 };
    expect(await countRequest(db, 'auth', key, rule)).toEqual({
      allowed: true,
      retryAfter: null,
    });
    expect((await countRequest(db, 'auth', key, rule)).allowed).toBe(true);
    const refused = await countRequest(db, 'auth', key, rule);
    expect(refused.allowed).toBe(false);
    expect(refused.retryAfter).toBeGreaterThan(100);
    expect(refused.retryAfter).toBeLessThanOrEqual(120);
    await sql(
      `update auth.verification set expires_at = now() - interval '1 second' where id = $1::uuid`,
      [keyUuid(`rate-limit:${key}`)],
    );
    expect(await countRequest(db, 'auth', key, rule)).toEqual({
      allowed: true,
      retryAfter: null,
    });
  });
});
