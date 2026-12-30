// The wrong passwords and second-step codes tried inside a session are counted per person (order
// 588's step): the library counts codes only at a sign-in, and passwords at the authenticator's
// routes not at all. A stranger's tries at the sign-in form are another count, so they keep nobody
// from their authenticator.
import { base32 } from '@better-auth/utils/base32';
import { newId } from '@erp/db/id';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Jar,
  secondFactorSetup,
  sessionRows,
  totpCodes,
  userIdOf,
} from '../auth/second-factor-support.ts';
import { sql, unique } from '../auth/support.ts';

const PASSWORD = 'correct horse battery';
const TOO_MANY = 429;

afterEach(() => vi.unstubAllEnvs());

type Setup = ReturnType<typeof secondFactorSetup>;

/** A person with a password, signed in by the emailed code. */
async function withPassword(s: Setup) {
  const email = `${unique('tries')}@example.test`;
  const jar = new Jar();
  await s.signInByCode(new Jar(), email);
  expect((await s.send(jar, '/email-otp/request-password-reset', { email })).status).toBe(200);
  await vi.waitFor(() => expect(s.lastCode(email, 'password')).toBeDefined());
  const otp = s.lastCode(email, 'password');
  const reset = await s.send(jar, '/email-otp/reset-password', { email, otp, password: PASSWORD });
  expect(reset.status).toBe(200);
  expect((await s.signInByCode(jar, email)).status).toBe(200);
  return { email, jar };
}

async function statuses(times: number, send: () => Promise<Response>): Promise<number[]> {
  const out: number[] = [];
  for (let i = 0; i < times; i += 1) out.push((await send()).status);
  return out;
}

describe('wrong passwords inside a session', () => {
  it('ten an hour for one person over all routes and sessions, then 429 for the right one too', async () => {
    const s = secondFactorSetup();
    const { email, jar } = await withPassword(s);
    const other = new Jar();
    expect((await s.signInByCode(other, email)).status).toBe(200);
    const routes = ['enable', 'disable', 'generate-backup-codes'];
    const got: number[] = [];
    for (let i = 0; i < 10; i += 1) {
      const path = `/two-factor/${routes[i % routes.length]}`;
      got.push((await s.send(i % 2 ? jar : other, path, { password: `wrong ${i}` })).status);
    }
    expect(got).toEqual(Array(10).fill(400));
    for (const route of routes) {
      const refused = await s.send(jar, `/two-factor/${route}`, { password: PASSWORD });
      expect(refused.status).toBe(TOO_MANY);
    }
    // Another person is not touched.
    const second = await withPassword(s);
    expect((await s.send(second.jar, '/two-factor/enable', { password: PASSWORD })).status).toBe(
      200,
    );
  });

  it('the right password starts the count anew', async () => {
    const s = secondFactorSetup();
    const { jar } = await withPassword(s);
    const enable = (password: string) => s.send(jar, '/two-factor/enable', { password });
    // At once: each password costs a hash, and the count does not ask for an order.
    const nineWrong = async () =>
      (await Promise.all(Array.from({ length: 9 }, () => enable('wrong')))).map((r) => r.status);
    expect(await nineWrong()).toEqual(Array(9).fill(400));
    expect((await enable(PASSWORD)).status).toBe(200);
    expect(await nineWrong()).toEqual(Array(9).fill(400));
    expect((await enable(PASSWORD)).status).toBe(200);
  });

  it('a stranger cannot use the count up: not at the sign-in form, not without a session', async () => {
    const s = secondFactorSetup();
    const { email, jar } = await withPassword(s);
    const stranger = new Jar();
    await statuses(12, () => s.send(stranger, '/sign-in/email', { email, password: 'wrong' }));
    expect(
      await statuses(12, () => s.send(stranger, '/two-factor/enable', { password: 'wrong' })),
    ).toEqual(Array(12).fill(401));
    expect((await s.send(jar, '/two-factor/enable', { password: PASSWORD })).status).toBe(200);
  });
});

describe('wrong second-step codes inside a session', () => {
  it('ten an hour for one person, authenticator and backup codes together, then 429', async () => {
    const s = secondFactorSetup();
    const email = `${unique('tries')}@example.test`;
    const jar = new Jar();
    await s.signInByCode(jar, email);
    const { secret, backupCodes } = await s.enrol(jar);
    const { right, wrong } = await totpCodes(secret);
    const got: number[] = [];
    for (let i = 0; i < 10; i += 1) {
      const path = `/two-factor/verify-${i % 2 ? 'totp' : 'backup-code'}`;
      got.push((await s.send(jar, path, { code: i % 2 ? wrong : 'aaaaa-aaaaa' })).status);
    }
    expect(got).toEqual(Array(10).fill(401));
    const totp = await s.send(jar, '/two-factor/verify-totp', { code: right });
    expect(totp.status).toBe(TOO_MANY);
    const backup = await s.send(jar, '/two-factor/verify-backup-code', { code: backupCodes[0] });
    expect(backup.status).toBe(TOO_MANY);
    // The session itself goes on, and the next sign-in with the second step is not held up.
    expect(await sessionRows(await userIdOf(email))).toHaveLength(1);
    const next = new Jar();
    expect((await s.signInByCode(next, email)).status).toBe(200);
    const code = (await totpCodes(secret)).right;
    expect((await s.send(next, '/two-factor/verify-totp', { code })).status).toBe(200);
  });

  /** Whether the right code of the enrolment that `enabled` began is taken. */
  async function takesRightCode(s: Setup, jar: Jar, enabled: Response): Promise<boolean> {
    const { totpURI } = (await enabled.json()) as { totpURI: string };
    const secret = base32.decode(new URL(totpURI).searchParams.get('secret') as string);
    const { right } = await totpCodes(secret as Uint8Array);
    return (await s.send(jar, '/two-factor/verify-totp', { code: right })).status === 200;
  }

  it('a session the guards refuse adds to neither count', async () => {
    const s = secondFactorSetup();
    const { email, jar } = await withPassword(s);
    const userId = await userIdOf(email);
    const wrongPassword = () => s.send(jar, '/two-factor/enable', { password: 'wrong' });
    // Staff acting as the person: refused before anything is counted.
    const staff = (id: string | null) =>
      sql('update auth.session set support_staff_id = $2::uuid where user_id = $1::uuid', [
        userId,
        id,
      ]);
    await staff(newId());
    expect(await statuses(11, wrongPassword)).toEqual(Array(11).fill(403));
    const code = () => s.send(jar, '/two-factor/verify-totp', { code: '000000' });
    expect(await statuses(11, code)).toEqual(Array(11).fill(403));
    await staff(null);
    // With 11 on either count the right one would be refused too.
    const enabled = await s.send(jar, '/two-factor/enable', { password: PASSWORD });
    expect(enabled.status).toBe(200);
    expect(await takesRightCode(s, jar, enabled)).toBe(true);
  });

  it('codes and passwords are two counts', async () => {
    const s = secondFactorSetup();
    const { jar } = await withPassword(s);
    const enabled = await s.send(jar, '/two-factor/enable', { password: PASSWORD });
    expect(enabled.status).toBe(200);
    const wrongPassword = () => s.send(jar, '/two-factor/enable', { password: 'wrong' });
    expect(await statuses(11, wrongPassword)).toEqual([...Array(10).fill(400), TOO_MANY]);
    // The passwords are used up; the code of the enrolment under way still counts by itself.
    expect(await takesRightCode(s, jar, enabled)).toBe(true);
  });

  it('the right code starts the count anew', async () => {
    const s = secondFactorSetup();
    const jar = new Jar();
    await s.signInByCode(jar, `${unique('tries')}@example.test`);
    const { secret } = await s.enrol(jar);
    const { wrong } = await totpCodes(secret);
    const verify = (code: string) => s.send(jar, '/two-factor/verify-totp', { code });
    for (let round = 0; round < 2; round += 1) {
      expect(await statuses(9, () => verify(wrong))).toEqual(Array(9).fill(401));
      expect((await verify((await totpCodes(secret)).right)).status).toBe(200);
    }
  });
});
