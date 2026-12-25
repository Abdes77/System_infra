// F-03 (docs/security/findings.json), the staff instance: sending and trying sign-in codes is
// limited per client address and per email address, with counts in staff.verification that every
// instance of the staff sign-in shares. Each run uses client addresses of its own
// (198.18.<random>.<random>), so counts left by an earlier run do not interfere.
import { withConn } from '@erp/db/testing';
import { keyUuid } from '@erp/server/auth/adapter';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStaffAuth, STAFF_AUTH_BASE_PATH, staffAuthRouter } from '../../src/auth/index.ts';
import { staffInstanceOf } from '../../src/auth/instance.ts';
import { ADMIN_TEST_HOST, createStaffUser } from '../../src/testing.ts';

const delivered: { email: string; code: string }[] = [];
const sendCode = async (m: { email: string; code: string }) => void delivered.push(m);
const routerA = staffAuthRouter(createStaffAuth({ sendCode }));
const routerB = staffAuthRouter(createStaffAuth({ sendCode }));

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

/** A POST to a staff sign-in route; `address` is the client address the host forwards, if any. */
function post(path: string, body: unknown, address?: string): Request {
  const headers: Record<string, string> = {
    origin: `https://${ADMIN_TEST_HOST}`,
    'content-type': 'application/json',
  };
  if (address) headers['x-forwarded-for'] = address;
  return new Request(`https://${ADMIN_TEST_HOST}${STAFF_AUTH_BASE_PATH}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

const sendTo = (email: string, address?: string) =>
  post('/email-otp/send-verification-otp', { email, type: 'sign-in' }, address);
const codesFor = (emails: string[]) =>
  delivered.filter((m) => emails.includes(m.email.toLowerCase())).length;
const staffEmails = async (n: number) =>
  Promise.all(Array.from({ length: n }, async () => (await createStaffUser('support')).email));
const sql = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('F-03: staff sign-in codes are rate limited across instances', () => {
  it('F-03: the 6th staff code requested from one address answers 429, 5 codes are sent, and the count is shared by two instances', async () => {
    const address = freshAddress();
    const emails = await staffEmails(6);
    const statuses: number[] = [];
    for (const [i, email] of emails.entries()) {
      const router = i % 2 === 0 ? routerA : routerB;
      statuses.push((await router.fetch(sendTo(email, address))).status);
    }
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    expect(codesFor(emails)).toBe(5);
    const identifier = `rate-limit:${address}|/email-otp/send-verification-otp`;
    const rows = await sql('select identifier, value from staff.verification where id = $1::uuid', [
      keyUuid(identifier),
    ]);
    expect(rows).toEqual([{ identifier, value: '6' }]);
  });

  it('F-03: the 11th staff sign-in attempt from one address answers 429', async () => {
    const [email = ''] = await staffEmails(1);
    expect((await routerA.fetch(sendTo(email, freshAddress()))).status).toBe(200);
    const address = freshAddress();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const router = i % 2 === 0 ? routerA : routerB;
      statuses.push(
        (await router.fetch(post('/sign-in/email-otp', { email, otp: '000000' }, address))).status,
      );
    }
    expect(statuses.slice(0, 10).every((s) => s >= 400 && s < 500 && s !== 429)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it('F-03: a 6th staff code for one email address from 6 client addresses answers 429 and sends no 6th code', async () => {
    const [email = ''] = await staffEmails(1);
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const router = i % 2 === 0 ? routerA : routerB;
      statuses.push((await router.fetch(sendTo(email, freshAddress()))).status);
    }
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    expect(codesFor([email])).toBe(5);
  });

  it('C-1: behind a proxy that appends, the client is counted, not the entry it wrote', async () => {
    const client = freshAddress();
    const statuses: number[] = [];
    for (const email of await staffEmails(6)) {
      const request = sendTo(email, `${freshAddress()}, ${client}`);
      statuses.push((await routerA.fetch(request)).status);
    }
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it('C-2: a staff request that mails nothing uses up none of the codes of the address', async () => {
    const [email = ''] = await staffEmails(1);
    const silent = [
      { email, type: 'email-verification' },
      { email, type: 'forget-password' },
      { email, type: 'change-email' },
      { email, type: 'x' },
      { email },
      { email: ` ${email}`, type: 'sign-in' },
    ];
    const refused = [200, 200, 400, 400, 400, 400];
    for (const [i, body] of [...silent, ...silent].entries()) {
      const request = post('/email-otp/send-verification-otp', body, freshAddress());
      expect((await routerA.fetch(request)).status).toBe(refused[i % refused.length]);
    }
    expect(codesFor([email])).toBe(0);
    // Nor is a code stored: it would take the place of one that is on its way.
    expect(
      await sql('select identifier from staff.verification where identifier like $1', [
        `%-otp-${email}`,
      ]),
    ).toEqual([]);
    for (let i = 0; i < 5; i++) {
      expect((await routerA.fetch(sendTo(email, freshAddress()))).status).toBe(200);
    }
    expect(codesFor([email])).toBe(5);
  });

  it('C-2: a navigation from another site is refused and uses up none of the codes', async () => {
    const auth = createStaffAuth({ sendCode });
    // The library leaves this check out in a software test; a deployment has it.
    const context = (await staffInstanceOf(auth).$context) as unknown as {
      skipOriginCheck: boolean;
    };
    context.skipOriginCheck = false;
    const router = staffAuthRouter(auth);
    const [email = ''] = await staffEmails(1);
    for (let i = 0; i < 6; i++) {
      const request = sendTo(email, freshAddress());
      request.headers.delete('origin');
      request.headers.set('sec-fetch-site', 'cross-site');
      request.headers.set('sec-fetch-mode', 'navigate');
      expect((await router.fetch(request)).status).toBe(403);
    }
    expect((await router.fetch(sendTo(email, freshAddress()))).status).toBe(200);
    expect(codesFor([email])).toBe(1);
  });

  it('C-1: in production staff requests without a client address share one count', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const id = keyUuid('rate-limit:no-trusted-ip|/email-otp/send-verification-otp');
    const clear = () => sql('delete from staff.verification where id = $1::uuid', [id]);
    await clear();
    const statuses: number[] = [];
    for (const email of await staffEmails(6)) {
      statuses.push((await routerA.fetch(sendTo(email))).status);
    }
    await clear();
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it('F-03: staff requests without x-forwarded-for are not counted', async () => {
    const [email = ''] = await staffEmails(1);
    for (let i = 0; i < 7; i++) expect((await routerA.fetch(sendTo(email))).status).toBe(200);
    expect(codesFor([email])).toBe(7);
    const identifiers = [
      `rate-limit:otp-email:${email}`,
      'rate-limit:127.0.0.1|/email-otp/send-verification-otp',
      'rate-limit:no-trusted-ip|/email-otp/send-verification-otp',
    ];
    const rows = await sql('select identifier from staff.verification where id = any($1::uuid[])', [
      identifiers.map(keyUuid),
    ]);
    expect(rows).toEqual([]);
  });
});
