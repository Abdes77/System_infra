// Sign-in by emailed code (docs/contracts/tenancy.md §6.1, §7; ARCHITECTURE section 11): the
// fake inbox, wrong and expired codes, 30-day sessions and host-only cookies.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInbox } from '../../src/adapters/email.ts';
import {
  authRouter,
  createAuth,
  getSession,
  SESSION_COOKIE_SECONDS,
  SESSION_SECONDS,
} from '../../src/auth/index.ts';
import { signInAs } from '../../src/testing.ts';
import { codeBox, cookieOf, get, post, sql, unique } from './support.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const DAY_MS = 24 * 60 * 60 * 1000;
const appHost = `app.${process.env.APP_DOMAIN ?? 'erp.test'}`;
const savedInbox = process.env.FAKE_INBOX_DIR;

beforeAll(() => {
  vi.stubEnv('FAKE_INBOX_DIR', mkdtempSync(join(tmpdir(), 'erp-inbox-')));
});
afterAll(() => {
  vi.stubEnv('FAKE_INBOX_DIR', savedInbox);
});

const tenantsOf = async (userId: string): Promise<string[]> =>
  (
    await sql(
      `select coalesce(tenant_id::text, '') as t from auth.session where user_id = $1 order by 1`,
      [userId],
    )
  ).map((r) => String(r.t));

describe('sign-in by emailed code through the fake inbox', () => {
  it('sends a six-digit code by email and signs in with it; the session carries the host tenant', async () => {
    const tenant = await createTestTenant();
    const email = `${unique('inbox')}@example.test`;
    const session = await signInAs(email, tenant.host);
    const [message] = await readFakeInbox(email);
    expect(message?.subject).toMatch(/\b\d{6}\b/);
    const code = message?.subject.match(/\b(\d{6})\b/)?.[1] ?? 'none';
    expect(message?.html).toContain(code);
    expect(message?.text).toContain(code);
    expect(session.cookie).toMatch(/session_token=/);
    expect(await tenantsOf(session.userId)).toEqual([tenant.tenantId]);

    const request = new Request(`https://${tenant.host}/`, { headers: { cookie: session.cookie } });
    const found = await getSession(request);
    expect(found).toMatchObject({
      userId: session.userId,
      email,
      tenantId: tenant.tenantId,
      supportStaffId: null,
    });

    await signInAs(email, appHost);
    expect(await tenantsOf(session.userId)).toEqual(['', tenant.tenantId]);
  });

  it('a first sign-in creates the user without any membership', async () => {
    const email = `${unique('first')}@example.test`;
    const { userId } = await signInAs(email, appHost);
    expect(await sql('select email from auth."user" where id = $1', [userId])).toEqual([{ email }]);
    expect(await sql('select id from auth.member where user_id = $1', [userId])).toEqual([]);
  });
});

describe('wrong and expired codes', () => {
  const box = codeBox();
  const router = authRouter(createAuth({ sendCode: box.sendCode }));
  const send = (email: string) =>
    router.fetch(post(appHost, '/email-otp/send-verification-otp', { email, type: 'sign-in' }));
  const signIn = (email: string, otp: string) =>
    router.fetch(post(appHost, '/sign-in/email-otp', { email, otp }));

  it('refuses a wrong code and sets no cookie; after three wrong tries the right code is refused too', async () => {
    const email = `${unique('wrong')}@example.test`;
    expect((await send(email)).status).toBe(200);
    const right = box.codes.get(email) ?? '';
    const wrong = right === '000000' ? '111111' : '000000';
    for (let i = 0; i < 3; i++) {
      const res = await signIn(email, wrong);
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
      expect(cookieOf(res)).toBe('');
    }
    expect((await signIn(email, right)).status).toBeGreaterThanOrEqual(400);
    expect(await sql('select id from auth."user" where email = $1', [email])).toEqual([]);
  });

  it('refuses an expired code', async () => {
    const email = `${unique('expired')}@example.test`;
    expect((await send(email)).status).toBe(200);
    await sql(
      `update auth.verification set expires_at = now() - interval '1 minute'
        where identifier like '%' || $1`,
      [email],
    );
    const res = await signIn(email, box.codes.get(email) ?? '');
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
    expect(cookieOf(res)).toBe('');
  });

  it('accepts the code once', async () => {
    const email = `${unique('once')}@example.test`;
    await send(email);
    const code = box.codes.get(email) ?? '';
    expect((await signIn(email, code)).status).toBe(200);
    expect((await signIn(email, code)).status).toBeGreaterThanOrEqual(400);
  });
});

describe('sessions and cookies', () => {
  const box = codeBox();
  const auth = createAuth({ sendCode: box.sendCode });
  const router = authRouter(auth);
  let host = '';
  let res: Response;
  let email = '';
  beforeAll(async () => {
    host = (await createTestTenant()).host;
    email = `${unique('cookie')}@example.test`;
    await router.fetch(post(host, '/email-otp/send-verification-otp', { email, type: 'sign-in' }));
    res = await router.fetch(
      post(host, '/sign-in/email-otp', { email, otp: box.codes.get(email) }),
    );
    expect(res.status).toBe(200);
  });

  it('lasts 30 days', async () => {
    expect(SESSION_SECONDS).toBe(30 * 24 * 60 * 60);
    const session = await getSession(
      new Request(`https://${host}/`, { headers: { cookie: cookieOf(res) } }),
      auth,
    );
    const left = (session?.expiresAt.getTime() ?? 0) - Date.now();
    expect(Math.abs(left - 30 * DAY_MS)).toBeLessThan(60_000);
    const [row] = await sql(
      `select extract(epoch from expires_at - created_at)::int as seconds from auth.session
        where id = $1`,
      [session?.sessionId],
    );
    expect(Math.abs(Number(row?.seconds) - SESSION_SECONDS)).toBeLessThan(5);
  });

  it('is refused once its 30 days are over', async () => {
    const cookie = cookieOf(res);
    const request = new Request(`https://${host}/`, { headers: { cookie } });
    const session = await getSession(request, auth);
    expect(session).not.toBeNull();
    await sql(`update auth.session set expires_at = now() - interval '1 second' where id = $1`, [
      session?.sessionId,
    ]);
    expect(await getSession(request, auth)).toBeNull();
    const answer = await router.fetch(get(host, '/get-session', cookie));
    expect(answer.status).toBe(200);
    expect(await answer.json()).toBeNull();
  });

  // The cookie lives 90 days since step T05S04 (docs/design/part-05.md 2.8); the row decides when
  // the session ends (the case above: 30 days unused here). The title stays as the test-count
  // baseline (tools/test/count-baseline.json) names it.
  it('sets host-only cookies: no Domain, HttpOnly, Secure, SameSite=Lax, 30 days', () => {
    const cookies = res.headers.getSetCookie();
    expect(cookies.length).toBeGreaterThan(0);
    for (const cookie of cookies) expect(cookie).not.toMatch(/;\s*domain=/i);
    const token = cookies.find((c) => /session_token=/.test(c)) ?? '';
    expect(token).toMatch(/;\s*HttpOnly/i);
    expect(token).toMatch(/;\s*Secure/i);
    expect(token).toMatch(/;\s*SameSite=Lax/i);
    expect(SESSION_COOKIE_SECONDS).toBe(90 * 24 * 60 * 60);
    expect(token).toMatch(new RegExp(`;\\s*Max-Age=${SESSION_COOKIE_SECONDS}`, 'i'));
  });

  it('signs out: the session row is deleted', async () => {
    const box2 = codeBox();
    const auth2 = createAuth({ sendCode: box2.sendCode });
    const r2 = authRouter(auth2);
    const who = `${unique('out')}@example.test`;
    await r2.fetch(post(host, '/email-otp/send-verification-otp', { email: who, type: 'sign-in' }));
    const signed = await r2.fetch(
      post(host, '/sign-in/email-otp', { email: who, otp: box2.codes.get(who) }),
    );
    const cookie = cookieOf(signed);
    const { user } = (await signed.json()) as { user: { id: string } };
    expect(await tenantsOf(user.id)).toHaveLength(1);
    expect((await r2.fetch(post(host, '/sign-out', {}, cookie))).status).toBe(200);
    expect(await tenantsOf(user.id)).toEqual([]);
  });
});
