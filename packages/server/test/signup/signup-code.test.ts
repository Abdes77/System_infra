// The code store of the card-less trial (step T06BS07b, review): what `auth.verification` holds for
// a signup's code (its hash, never the code; the attempts; the expiry), that an expired code is
// refused without counting, that parallel guesses are counted one by one under the row's lock, and
// the network-address hash `signup_mark_trial` counts by.
import { createHash, createHmac } from 'node:crypto';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import {
  checkSignupCode,
  clientAddressHash,
  SIGNUP_CODE_ATTEMPTS,
  sendSignupCode,
} from '../../src/auth/index.ts';
import { authSecret, CODE_SECONDS } from '../../src/auth/instance.ts';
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
    const { signupId, code } = await sent(() => Date.now() - (CODE_SECONDS + 60) * 1000);
    expect(await checkSignupCode(signupId, code)).toBe('ended');
    expect(await checkSignupCode(signupId, wrongOf(code))).toBe('ended');
    expect((await rowsOf(signupId))[0]?.value).toMatch(/:0$/);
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

describe('the network-address hash of signup_mark_trial', () => {
  const hash = (forwarded?: string) =>
    clientAddressHash(new Headers(forwarded ? { 'x-forwarded-for': forwarded } : {}));
  const hmac = (text: string) => createHmac('sha256', authSecret()).update(text).digest('hex');

  it('is the HMAC under AUTH_SECRET of the first forwarded address, never the address', () => {
    expect(hash('203.0.113.7, 10.0.0.1')).toBe(hmac('203.0.113.7'));
    expect(hash('203.0.113.7')).toBe(hash('203.0.113.7, 198.51.100.2'));
    expect(hash('203.0.113.7')).not.toBe(hash('203.0.113.8'));
    expect(hash('203.0.113.7')).not.toContain('203.0.113.7');
    expect(hash('203.0.113.7')).not.toBe(createHash('sha256').update('203.0.113.7').digest('hex'));
    expect(hash()).toBe(hmac('no-trusted-ip'));
  });
});
