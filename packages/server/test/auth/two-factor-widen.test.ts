// `widenTwoFactorAfter(plugin, path)` (packages/server/src/auth/two-factor.ts, docs/design/part-05.md
// 4.2): the two-factor plugin's sign-in challenge also after the emailed code. The helper on its
// own, then on the client instance: a person with a confirmed authenticator who signs in by code
// gets the challenge, not a session, and a wrong code is counted on the authenticator (the
// `twoFactor` keys of the function adapter). The two-factor routes are dormant behind the router
// (`totp` is not built), so these cases call the library itself, as server code may.
import { base32 } from '@better-auth/utils/base32';
import { createOTP } from '@better-auth/utils/otp';
import { twoFactor } from 'better-auth/plugins';
import { describe, expect, it } from 'vitest';
import { authRouter, createAuth } from '../../src/auth/index.ts';
import { widenTwoFactorAfter } from '../../src/auth/two-factor.ts';
import { codeBox, cookieOf, post, sql, unique } from './support.ts';

const SIGN_IN_CODE = '/sign-in/email-otp';

describe('widenTwoFactorAfter', () => {
  const plugin = twoFactor({ issuer: 'ERP', allowPasswordless: true });
  const widened = widenTwoFactorAfter(plugin, SIGN_IN_CODE);
  const runsAfter = (p: typeof plugin, path: string) =>
    p.hooks.after.some((hook) => hook.matcher({ path } as never));

  it('runs every after-hook also after the given path', () => {
    expect(runsAfter(plugin, SIGN_IN_CODE)).toBe(false);
    expect(runsAfter(widened, SIGN_IN_CODE)).toBe(true);
    expect(widened.hooks.after).toHaveLength(plugin.hooks.after.length);
  });

  it("keeps the library's own routes and adds no other", () => {
    expect(runsAfter(plugin, '/sign-in/email')).toBe(true);
    expect(runsAfter(widened, '/sign-in/email')).toBe(true);
    for (const path of ['/sign-out', '/get-session', '/sign-in/email-otp/', '/Sign-in/email-otp']) {
      expect(runsAfter(widened, path), path).toBe(false);
    }
  });

  it('changes nothing else of the plugin, and not the plugin given', () => {
    expect(widened.id).toBe(plugin.id);
    expect(widened.endpoints).toBe(plugin.endpoints);
    expect(widened.schema).toBe(plugin.schema);
    expect(widened.rateLimit).toBe(plugin.rateLimit);
    expect(widened.hooks.after.map((h) => h.handler)).toEqual(
      plugin.hooks.after.map((h) => h.handler),
    );
    expect(widened.hooks.after).not.toBe(plugin.hooks.after);
    expect(runsAfter(plugin, SIGN_IN_CODE)).toBe(false);
  });
});

describe('the client instance: the challenge after the emailed code', () => {
  const box = codeBox();
  const auth = createAuth({ sendCode: box.sendCode });
  const router = authRouter(auth);
  const host = `app.${process.env.APP_DOMAIN ?? 'erp.test'}`;

  /** A response of the library itself, with its JSON body. */
  async function library(request: Request) {
    const res = await auth.handler(request);
    const text = await res.text();
    return { res, status: res.status, body: text ? JSON.parse(text) : null };
  }

  async function signInByCode(email: string) {
    await router.fetch(post(host, '/email-otp/send-verification-otp', { email, type: 'sign-in' }));
    return library(post(host, SIGN_IN_CODE, { email, otp: box.codes.get(email) }));
  }

  async function wrongCode(secret: Uint8Array): Promise<string> {
    const otp = createOTP(secret, { digits: 6, period: 30 });
    const step = Math.floor(Date.now() / 30000);
    const near = new Set(await Promise.all([-2, -1, 0, 1, 2].map((d) => otp.hotp(step + d))));
    return ['000000', '111111', '222222', '333333'].find((c) => !near.has(c)) ?? '444444';
  }

  const authenticatorOf = async (email: string) =>
    (
      await sql(
        `select t.verified, t.failed_verification_count from auth.two_factor t
           join auth."user" u on u.id = t.user_id where u.email = $1`,
        [email],
      )
    ).map((r) => ({ verified: r.verified, failed: Number(r.failed_verification_count) }));

  it('a person without an authenticator gets a session, as before', async () => {
    const email = `${unique('tf-none')}@example.test`;
    const first = await signInByCode(email);
    expect(first.status).toBe(200);
    expect(first.body.twoFactorRedirect).toBeUndefined();
    expect(first.body.token).toEqual(expect.any(String));
  });

  it('a person with a confirmed authenticator gets the challenge and no session; a wrong code is counted', async () => {
    const email = `${unique('tf-on')}@example.test`;
    const first = await signInByCode(email);
    expect(first.status).toBe(200);
    const cookie = cookieOf(first.res);
    const enabled = await library(post(host, '/two-factor/enable', {}, cookie));
    expect(enabled.status).toBe(200);
    const secret = base32.decode(
      new URL(enabled.body.totpURI).searchParams.get('secret') as string,
    ) as Uint8Array;
    const code = await createOTP(secret, { digits: 6, period: 30 }).totp();
    const confirmed = await library(post(host, '/two-factor/verify-totp', { code }, cookie));
    expect(confirmed.status).toBe(200);
    expect(await authenticatorOf(email)).toEqual([{ verified: true, failed: 0 }]);

    const userId = String(first.body.user.id);
    const sessionsBefore = await sql('select id from auth.session where user_id = $1::uuid', [
      userId,
    ]);
    const second = await signInByCode(email);
    expect(second.status).toBe(200);
    expect(second.body).toEqual({ twoFactorRedirect: true, twoFactorMethods: ['totp'] });
    const sessionsAfter = await sql('select id from auth.session where user_id = $1::uuid', [
      userId,
    ]);
    expect(sessionsAfter).toHaveLength(sessionsBefore.length);

    const wrong = await library(
      post(
        host,
        '/two-factor/verify-totp',
        { code: await wrongCode(secret) },
        cookieOf(second.res),
      ),
    );
    expect(wrong.status).toBe(401);
    expect(await authenticatorOf(email)).toEqual([{ verified: true, failed: 1 }]);
  });
});
