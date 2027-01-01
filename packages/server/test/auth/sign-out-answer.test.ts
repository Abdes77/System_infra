// What the answer to a sign-out is worth (packages/server/src/auth/sign-out.ts): nobody behind the same
// address can use up a count that keeps others signed in, and `200` means that the session is gone.
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { authRouter, createAuth } from '../../src/auth/index.ts';
import { instanceOf } from '../../src/auth/instance.ts';
import { clientAddresses } from '../support/client-address.ts';
import { appHost } from './second-factor-support.ts';
import { codeBox, cookieOf, post, sql, unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** What `signin_sign_out` does instead of its work, and how often it was asked. */
const database = vi.hoisted(() => ({
  failure: null as Error | null,
  asked: 0,
  /** What `signin_browser_join` throws. */
  join: null as Error | null,
}));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    platformApi: (...args: Parameters<typeof real.platformApi>) => {
      const api = real.platformApi(...args);
      return {
        ...api,
        signin_sign_out: async (token: string) => {
          database.asked += 1;
          if (database.failure) throw database.failure;
          return api.signin_sign_out(token);
        },
        signin_browser_join: async (token: string, browser: string) => {
          if (database.join) throw database.join;
          return api.signin_browser_join(token, browser);
        },
      };
    },
  };
});
afterEach(() => {
  database.failure = null;
  database.join = null;
  vi.restoreAllMocks();
});

const freshAddress = clientAddresses('others');
const box = codeBox();
const auth = createAuth({ sendCode: box.sendCode });
const router = authRouter(auth);

const signOut = (cookie = '', address = freshAddress()) => {
  const request = post(appHost(), '/sign-out', {}, cookie);
  request.headers.set('x-forwarded-for', address);
  return router.fetch(request);
};

async function signedIn() {
  const email = `${unique('out')}@example.test`;
  await router.fetch(
    post(appHost(), '/email-otp/send-verification-otp', { email, type: 'sign-in' }),
  );
  const otp = box.codes.get(email);
  const res = await router.fetch(post(appHost(), '/sign-in/email-otp', { email, otp }));
  expect(res.status).toBe(200);
  const sessions = async () =>
    (
      await sql(
        `select s.id from auth.session s join auth."user" u on u.id = s.user_id where u.email = $1`,
        [email],
      )
    ).length;
  expect(await sessions()).toBe(1);
  return { cookie: cookieOf(res), sessions };
}

describe('the sign-out', () => {
  it('ends the session whatever anybody at the same address asked for before', async () => {
    const who = await signedIn();
    const address = freshAddress();
    const without = await Promise.all(Array.from({ length: 110 }, () => signOut('', address)));
    expect(new Set(without.map((res) => res.status))).toEqual(new Set([200]));
    const mine = await signOut(who.cookie, address);
    expect(mine.status).toBe(200);
    expect(cookieOf(mine)).not.toMatch(/session_token=[^;]/);
    expect(await who.sessions()).toBe(0);
    // No count was kept for the address at all.
    const counted = await sql('select 1 from auth.verification where identifier like $1', [
      `rate-limit:${address}|%`,
    ]);
    expect(counted).toEqual([]);
  });

  it('asks the database nothing for a request without a session of this server', async () => {
    const { internalAdapter } = await instanceOf(auth).$context;
    const read = vi.spyOn(internalAdapter, 'findSession');
    const real = (await signedIn()).cookie;
    read.mockClear();
    database.asked = 0;
    const forged = real.replace(/(session_token=)[^.;]+/, '$1somebody-elses-token');
    for (const cookie of ['', forged]) {
      const res = await signOut(cookie);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ success: true });
    }
    expect(read).not.toHaveBeenCalled();
    expect(database.asked).toBe(0);
  });

  it('a session that is over already: the same answer', async () => {
    const who = await signedIn();
    expect((await signOut(who.cookie)).status).toBe(200);
    expect((await signOut(who.cookie)).status).toBe(200);
  });

  it('does not say it is done when the session could not be ended, and keeps the cookie', async () => {
    const who = await signedIn();
    database.failure = new Error('no room');
    const res = await signOut(who.cookie).catch(() => new Response(null, { status: 500 }));
    expect(res.status).toBe(500);
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(await who.sessions()).toBe(1);
    database.failure = null;
    // The next try of the page does it.
    expect((await signOut(who.cookie)).status).toBe(200);
    expect(await who.sessions()).toBe(0);
  });
});

it('a sign-in that cannot join the one of its browser leaves no session behind (SR-6)', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const email = `${unique('join')}@example.test`;
  await router.fetch(
    post(appHost(), '/email-otp/send-verification-otp', { email, type: 'sign-in' }),
  );
  database.join = new Error('not now');
  const body = { email, otp: box.codes.get(email) };
  const cookie = `__Host-erp.browser=${crypto.randomUUID()}`;
  const res = await router.fetch(post(appHost(), '/sign-in/email-otp', body, cookie));
  expect(res.status).toBe(500);
  expect(res.headers.getSetCookie().join()).not.toMatch(/session_token=[^;]/);
  const left = await sql(
    `select 1 from auth.session s join auth."user" u on u.id = s.user_id where u.email = $1`,
    [email],
  );
  expect(left).toEqual([]);
});
