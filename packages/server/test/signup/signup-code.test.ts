// The code store of the card-less trial (step T06BS07b, review): what `auth.verification` holds for
// a signup's code (its hash, never the code; the attempts; the expiry), that an expired code is
// refused without counting, that parallel guesses are counted one by one under the row's lock, and
// the network-address hash `signup_mark_trial` counts by; and that the signup codes share one
// count per address with the sign-in codes and the codes that set a password.
import { createHash, createHmac } from 'node:crypto';
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  checkSignupCode,
  clientAddressHash,
  SIGNUP_CODE_ATTEMPTS,
  sendSignupCode,
} from '../../src/auth/index.ts';
import { authSecret, CODE_SECONDS } from '../../src/auth/instance.ts';
import {
  CODES_PER_ADDRESS,
  limitCodeRequests,
  PASSWORD_CODE_PATH,
  SEND_CODE_PATH,
} from '../../src/auth/rate-limit.ts';
import { unique } from './support.ts';

const rowsOf = (signupId: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `select value, expires_at from auth.verification where identifier = 'signup-code:' || $1`,
      [signupId],
    ),
  ) as Promise<{ value: string; expires_at: Date }[]>;

/** A code sent for a fresh signup id to a fresh address; the code the mail would carry. */
async function sent(now?: () => number): Promise<{ signupId: string; code: string }> {
  const signupId = newId();
  let code = '';
  const outcome = await sendSignupCode(signupId, `${unique('code')}@example.test`, {
    sendCode: async (_email, c) => {
      code = c;
    },
    ...(now ? { now } : {}),
  });
  expect(outcome).toBe('sent');
  expect(code).toMatch(/^\d{6}$/);
  return { signupId, code };
}

const wrongOf = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

describe('the signup code store', () => {
  it('keeps the hash of the code with no attempts and an expiry of CODE_SECONDS, never the code', async () => {
    const before = Date.now();
    const { signupId, code } = await sent();
    const [row, ...more] = await rowsOf(signupId);
    expect(more).toEqual([]);
    const hash = createHash('sha256').update(code).digest('hex');
    expect(row?.value).toBe(`${hash}:0`);
    expect(row?.value).not.toContain(`${code}:`);
    const expires = new Date(row?.expires_at as Date).getTime();
    expect(expires).toBeGreaterThanOrEqual(before + CODE_SECONDS * 1000 - 1000);
    expect(expires).toBeLessThanOrEqual(Date.now() + CODE_SECONDS * 1000 + 1000);

    expect(await checkSignupCode(signupId, wrongOf(code))).toBe('wrong');
    expect((await rowsOf(signupId))[0]?.value).toBe(`${hash}:1`);
    expect(await checkSignupCode(signupId, code)).toBe('ok');
    expect(await rowsOf(signupId)).toEqual([]);
  });

  it('refuses an expired code, the right one included, and counts nothing', async () => {
    // A sign-in of another test file may sweep expired codes at any moment, this row too: then the
    // proof is taken on another expired code, never skipped.
    let rows: Awaited<ReturnType<typeof rowsOf>> = [];
    for (let n = 0; n < 5 && rows.length === 0; n += 1) {
      const { signupId, code } = await sent(() => Date.now() - (CODE_SECONDS + 60) * 1000);
      expect(await checkSignupCode(signupId, code)).toBe('ended');
      expect(await checkSignupCode(signupId, wrongOf(code))).toBe('ended');
      rows = await rowsOf(signupId);
    }
    expect(rows).toHaveLength(1);
    expect(rows[0]?.value).toMatch(/:0$/);
  });

  it('counts parallel wrong guesses one by one: never more than the allowed attempts', async () => {
    const { signupId, code } = await sent();
    const guesses = await Promise.all(
      Array.from({ length: SIGNUP_CODE_ATTEMPTS + 3 }, () =>
        checkSignupCode(signupId, wrongOf(code)),
      ),
    );
    expect(guesses.filter((g) => g === 'wrong')).toHaveLength(SIGNUP_CODE_ATTEMPTS);
    expect(guesses.filter((g) => g === 'ended')).toHaveLength(3);
    expect((await rowsOf(signupId))[0]?.value).toMatch(new RegExp(`:${SIGNUP_CODE_ATTEMPTS}$`));
    expect(await checkSignupCode(signupId, code)).toBe('ended');
  });

  it('refuses a malformed signup id and a code of another form without accepting it', async () => {
    expect(await checkSignupCode('not-a-signup', '123456')).toBe('ended');
    const { signupId, code } = await sent();
    expect(await checkSignupCode(signupId, ` ${code}x`)).toBe('wrong');
    expect(await checkSignupCode(signupId, code)).toBe('ok');
  });
});

describe('the count of codes per address', () => {
  /** The before hook's check of a sign-in code or a password code for `email`, as the host sends it. */
  const askCode = (path: string, email: string) =>
    limitCodeRequests(
      {
        path,
        body: { email },
        headers: new Headers({ 'x-forwarded-for': `198.18.${Math.floor(Math.random() * 250)}.9` }),
      },
      authDb(),
      'auth',
    );
  const signupCode = async (email: string) => {
    const mailed: string[] = [];
    const outcome = await sendSignupCode(newId(), email, {
      sendCode: async (_email, c) => {
        mailed.push(c);
      },
    });
    return { outcome, mailed: mailed.length };
  };
  const counter = (email: string) =>
    withConn('migrator', 'platform', (c) =>
      c.query(`select value from auth.verification where identifier = $1`, [
        `rate-limit:otp-email:${email}`,
      ]),
    ) as Promise<{ value: string }[]>;

  it('signup codes, sign-in codes and password codes share the five an hour of one address', async () => {
    expect(CODES_PER_ADDRESS).toEqual({ window: 3600, max: 5 });
    const email = `${unique('shared-codes')}@example.test`;
    await askCode(SEND_CODE_PATH, email);
    await askCode(SEND_CODE_PATH, email);
    await askCode(PASSWORD_CODE_PATH, email);
    expect(await signupCode(email)).toEqual({ outcome: 'sent', mailed: 1 });
    // Another spelling of the same address counts against the same key.
    expect(await signupCode(`  ${email.toUpperCase()} `)).toEqual({ outcome: 'sent', mailed: 1 });
    expect(await counter(email)).toEqual([{ value: '5' }]);
    // The sixth code of any kind is refused, and a signup code refused is not mailed.
    expect(await signupCode(email)).toEqual({ outcome: 'limited', mailed: 0 });
    await expect(askCode(SEND_CODE_PATH, email)).rejects.toMatchObject({
      statusCode: 429,
      message: expect.stringMatching(/too many sign-in codes/),
    });
    await expect(askCode(PASSWORD_CODE_PATH, email)).rejects.toMatchObject({ statusCode: 429 });
  });

  it('five signup codes leave no sign-in code for the address within the hour', async () => {
    const email = `${unique('shared-signup')}@example.test`;
    for (let i = 0; i < CODES_PER_ADDRESS.max; i += 1) {
      expect((await signupCode(email)).outcome).toBe('sent');
    }
    await expect(askCode(SEND_CODE_PATH, email)).rejects.toMatchObject({ statusCode: 429 });
    await expect(askCode(PASSWORD_CODE_PATH, email)).rejects.toMatchObject({ statusCode: 429 });
    // Another address keeps its own count.
    await expect(
      askCode(SEND_CODE_PATH, `${unique('shared-other')}@example.test`),
    ).resolves.toBeUndefined();
  });
});

describe('the network-address hash of signup_mark_trial', () => {
  const hash = (forwarded?: string) =>
    clientAddressHash(new Headers(forwarded ? { 'x-forwarded-for': forwarded } : {}));
  const hmac = (text: string) => createHmac('sha256', authSecret()).update(text).digest('hex');

  afterEach(() => vi.unstubAllEnvs());

  it('is the HMAC under AUTH_SECRET of the address our proxy wrote, never the address', () => {
    // What stands before the entry of our own proxy is what the caller sent: it counts for nothing.
    expect(hash('10.0.0.1, 203.0.113.7')).toBe(hmac('203.0.113.7'));
    expect(hash('203.0.113.7')).toBe(hash('198.51.100.2, 203.0.113.7'));
    vi.stubEnv('TRUSTED_PROXY_HOPS', '2');
    expect(hash('198.51.100.2, 203.0.113.7, 10.0.0.1')).toBe(hmac('203.0.113.7'));
    vi.unstubAllEnvs();
    // One subscriber holds a whole /64 of IPv6.
    expect(hash('2001:db8:1:2::5')).toBe(hash('2001:DB8:1:2:ffff::9'));
    expect(hash('2001:db8:1:2::5')).not.toBe(hash('2001:db8:1:3::5'));
    expect(hash('203.0.113.7')).not.toBe(hash('203.0.113.8'));
    expect(hash('203.0.113.7')).not.toContain('203.0.113.7');
    expect(hash('203.0.113.7')).not.toBe(createHash('sha256').update('203.0.113.7').digest('hex'));
    expect(hash()).toBe(hmac('no-trusted-ip'));
  });
});
