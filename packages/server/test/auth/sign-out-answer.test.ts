// What the answer to a sign-out is worth (packages/server/src/auth/sign-out.ts): nobody behind the same
// address can use up a count that keeps others signed in, and `200` means that the session is gone.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authRouter, createAuth } from '../../src/auth/index.ts';
import { instanceOf } from '../../src/auth/instance.ts';
import { clientAddresses } from '../support/client-address.ts';
import { appHost } from './second-factor-support.ts';
import { codeBox, cookieOf, post, sql, unique } from './support.ts';

afterEach(() => {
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
    const ended = vi.spyOn(internalAdapter, 'deleteSession');
    const real = (await signedIn()).cookie;
    read.mockClear();
    const forged = real.replace(/(session_token=)[^.;]+/, '$1somebody-elses-token');
    for (const cookie of ['', forged]) {
      const res = await signOut(cookie);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ success: true });
    }
    expect(read).not.toHaveBeenCalled();
    expect(ended).not.toHaveBeenCalled();
  });

  it('a session that is over already: the same answer', async () => {
    const who = await signedIn();
    expect((await signOut(who.cookie)).status).toBe(200);
    expect((await signOut(who.cookie)).status).toBe(200);
  });

  it('does not say it is done when the session could not be ended, and keeps the cookie', async () => {
    const who = await signedIn();
    const { internalAdapter } = await instanceOf(auth).$context;
    vi.spyOn(internalAdapter, 'deleteSession').mockRejectedValue(new Error('no room'));
    const res = await signOut(who.cookie).catch(() => new Response(null, { status: 500 }));
    expect(res.status).toBe(500);
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(await who.sessions()).toBe(1);
    vi.restoreAllMocks();
    // The next try of the page does it.
    expect((await signOut(who.cookie)).status).toBe(200);
    expect(await who.sessions()).toBe(0);
  });
});
