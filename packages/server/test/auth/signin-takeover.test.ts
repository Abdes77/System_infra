// The takeover matrix (docs/design/part-05.md 5.4): each row is an attempt to take over or tell
// apart a person's sign-in, and must end with no session row and no session cookie. One literal
// title per row, on its own line: `takeover: <group>: <row>`. The groups `password` (T05S07a),
// `second-factor` (T05S08a), `passkey` (T05S09), `google` and `microsoft` (T05S13, against the
// stand-in of tools/idp-mock started in this process) are here; `staff` lives in
// packages/server-admin/test/auth/passkey.test.ts. Every method counts as built only through the
// instance's seam (`createAuth({ builtMethods })`) and is switched on with `SIGNIN_METHODS`.
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startIdpMock } from '../../../../tools/idp-mock/server.mjs';
import { afterAnswerDone } from '../../src/auth/after-answer.ts';
import { authRouter, createAuth, findOrCreateUser } from '../../src/auth/index.ts';
import { instanceOf } from '../../src/auth/instance.ts';
import { stepCookie } from '../../src/auth/signin-step.ts';
import { platformAppHost } from '../../src/domain.ts';
import { seedTenant } from '../../src/testing.ts';
import {
  bodyOf,
  features,
  passkeySetup,
  passkeysOf,
  policyRow,
  sessionsOf,
} from './passkey-support.ts';
import { Jar, secondFactorSetup, totpCodes } from './second-factor-support.ts';
import {
  type Identity,
  type IdpMock,
  localPerson,
  loginUrl,
  nextIdentity,
  sessionCookieOf,
  socialSetup,
} from './social-support.ts';
import { cookieOf, post, sql, unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const appHost = () => platformAppHost('localhost');
const PASSWORD = 'correct horse battery staple';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** The session rows of the person with this address (none for an unknown address). */
const sessionRowsOf = async (email: string) =>
  sql(
    `select s.id from auth.session s join auth."user" u on u.id = s.user_id
      where u.email = $1`,
    [email.toLowerCase()],
  );

/** What every refusal row asserts: no session row of the person and no session cookie. */
async function expectNoSession(email: string, ...answers: Response[]): Promise<void> {
  expect(await sessionRowsOf(email)).toEqual([]);
  for (const res of answers) expect(cookieOf(res)).not.toMatch(/session_token=[^;]/);
}

describe('password', () => {
  type Code = { email: string; code: string; kind?: string };
  let codes: Code[];
  let auth: ReturnType<typeof createAuth>;
  let router: ReturnType<typeof authRouter>;

  beforeEach(() => {
    vi.stubEnv('SIGNIN_METHODS', 'password');
    codes = [];
    auth = createAuth({
      builtMethods: ['password'],
      sendCode: async (m) => void codes.push(m),
      sendNotice: async () => undefined,
    });
    router = authRouter(auth);
  });

  const lastCode = (email: string, kind: string) =>
    codes.filter((c) => c.email === email && c.kind === kind).at(-1)?.code;
  const send = (path: string, body: unknown, cookie = '') =>
    router.fetch(post(appHost(), path, body, cookie));
  const signIn = (email: string, password: string) => send('/sign-in/email', { email, password });

  /** A person whose password was set with an emailed code; they have no session afterwards. */
  async function personWithPassword(prefix: string): Promise<string> {
    const email = `${unique(prefix)}@example.test`;
    await findOrCreateUser(email, auth);
    expect((await send('/email-otp/request-password-reset', { email })).status).toBe(200);
    await afterAnswerDone();
    const otp = lastCode(email, 'password');
    const set = await send('/email-otp/reset-password', { email, otp, password: PASSWORD });
    expect(set.status).toBe(200);
    return email;
  }

  it('takeover: password: 11 wrong tries', async () => {
    const email = await personWithPassword('tk-tries');
    const context = await instanceOf(auth).$context;
    const verify = vi.spyOn(context.password, 'verify');
    const answers: Response[] = [];
    for (let i = 1; i <= 10; i += 1) answers.push(await signIn(email, `wrong password ${i}`));
    expect(verify).toHaveBeenCalledTimes(10);
    const first = answers[0] as Response;
    expect(first.status).toBe(401);
    const body = await first.clone().text();
    expect(JSON.parse(body)).toMatchObject({ code: 'INVALID_EMAIL_OR_PASSWORD' });
    for (const res of answers) {
      expect(res.status).toBe(401);
      expect(await res.clone().text()).toBe(body);
    }
    // The 11th, even with the right password, gets the same answer without a check.
    const eleventh = await signIn(email, PASSWORD);
    expect(eleventh.status).toBe(401);
    expect(await eleventh.clone().text()).toBe(body);
    expect(verify).toHaveBeenCalledTimes(10);
    await expectNoSession(email, ...answers, eleventh);
    // Another address is not blocked, and the emailed code still signs this person in.
    const other = await personWithPassword('tk-tries-other');
    const otherIn = await signIn(other, PASSWORD);
    expect(otherIn.status).toBe(200);
    expect(
      (await send('/email-otp/send-verification-otp', { email, type: 'sign-in' })).status,
    ).toBe(200);
    const byCode = await send('/sign-in/email-otp', { email, otp: lastCode(email, 'sign-in') });
    expect(byCode.status).toBe(200);
  });

  it('takeover: password: unknown address and no password look the same', async () => {
    const unknown = `${unique('tk-unknown')}@example.test`;
    const noPassword = `${unique('tk-nopw')}@example.test`;
    await findOrCreateUser(noPassword, auth);
    const wrong = await personWithPassword('tk-wrong');
    const timed = async (email: string) => {
      const started = performance.now();
      const res = await signIn(email, 'some long password guess');
      return { res, ms: performance.now() - started, body: await res.clone().text() };
    };
    const runs: Record<'unknown' | 'noPassword', number[]> = { unknown: [], noPassword: [] };
    const answers: Response[] = [];
    let reference: string | null = null;
    // Interleaved, five each (under the ten tries an address has).
    for (let i = 0; i < 5; i += 1) {
      for (const [name, email] of [
        ['unknown', unknown],
        ['noPassword', noPassword],
      ] as const) {
        const { res, ms, body } = await timed(email);
        expect(res.status).toBe(401);
        reference ??= body;
        expect(body).toBe(reference);
        runs[name].push(ms);
        answers.push(res);
      }
    }
    // A wrong password of a person who has one: the same status and body too.
    const third = await timed(wrong);
    expect(third.res.status).toBe(401);
    expect(third.body).toBe(reference);
    const median = (xs: number[]) =>
      [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] as number;
    expect(Math.abs(median(runs.unknown) - median(runs.noPassword))).toBeLessThan(50);
    await expectNoSession(unknown, ...answers, third.res);
    await expectNoSession(noPassword);
    await expectNoSession(wrong);
  });

  it('takeover: password: reset for an unknown address sends nothing', async () => {
    const known = `${unique('tk-reset-known')}@example.test`;
    await findOrCreateUser(known, auth);
    const unknown = `${unique('tk-reset-unknown')}@example.test`;
    const forKnown = await send('/email-otp/request-password-reset', { email: known });
    const forUnknown = await send('/email-otp/request-password-reset', { email: unknown });
    await afterAnswerDone();
    expect(forUnknown.status).toBe(forKnown.status);
    expect(forUnknown.status).toBe(200);
    expect(await forUnknown.clone().text()).toBe(await forKnown.clone().text());
    expect(codes.filter((c) => c.email === known)).toHaveLength(1);
    expect(codes.filter((c) => c.email === unknown)).toEqual([]);
    expect(await sql('select id from auth."user" where email = $1', [unknown])).toEqual([]);
    // Any code then is refused: nobody is created, no password is set.
    const guess = await send('/email-otp/reset-password', {
      email: unknown,
      otp: '123456',
      password: PASSWORD,
    });
    expect(guess.status).toBeGreaterThanOrEqual(400);
    expect(await sql('select id from auth."user" where email = $1', [unknown])).toEqual([]);
    await expectNoSession(unknown, forUnknown, guess);
    await expectNoSession(known, forKnown);
  });

  it('takeover: password: reset code used twice', async () => {
    const email = `${unique('tk-twice')}@example.test`;
    await findOrCreateUser(email, auth);
    expect((await send('/email-otp/request-password-reset', { email })).status).toBe(200);
    await afterAnswerDone();
    const otp = lastCode(email, 'password');
    const first = await send('/email-otp/reset-password', { email, otp, password: PASSWORD });
    expect(first.status).toBe(200);
    const again = await send('/email-otp/reset-password', {
      email,
      otp,
      password: 'the attacker password',
    });
    expect(again.status).toBe(400);
    await expectNoSession(email, first, again);
    // The second use changed nothing: its password signs nobody in.
    const attacker = await signIn(email, 'the attacker password');
    expect(attacker.status).toBe(401);
    await expectNoSession(email, attacker);
  });

  it('takeover: password: password equal to the address', async () => {
    const email = `${unique('tk-equal')}@example.test`;
    const userId = await findOrCreateUser(email, auth);
    expect((await send('/email-otp/request-password-reset', { email })).status).toBe(200);
    await afterAnswerDone();
    const otp = lastCode(email, 'password');
    const local = email.split('@')[0] as string;
    const answers: Response[] = [];
    for (const password of [email, email.toUpperCase(), local, local.toUpperCase()]) {
      const res = await send('/email-otp/reset-password', { email, otp, password });
      expect(res.status, password).toBe(400);
      expect(((await res.clone().json()) as { code?: string }).code).toBe(
        'password_equals_address',
      );
      answers.push(res);
    }
    expect(
      await sql(
        `select id from auth.account where user_id = $1::uuid and provider_id = 'credential'`,
        [userId],
      ),
    ).toEqual([]);
    const tried = await signIn(email, email);
    expect(tried.status).toBe(401);
    await expectNoSession(email, ...answers, tried);
  });

  it('takeover: password: sign-up and change-password are 404', async () => {
    const stranger = `${unique('tk-signup')}@example.test`;
    const signUp = await send('/sign-up/email', {
      email: stranger,
      password: PASSWORD,
      name: 'Stranger',
    });
    expect(signUp.status).toBe(404);
    expect(await sql('select id from auth."user" where email = $1', [stranger])).toEqual([]);
    await expectNoSession(stranger, signUp);

    // A stolen session cannot change the password without the emailed code.
    const email = await personWithPassword('tk-change');
    const signedIn = await signIn(email, PASSWORD);
    expect(signedIn.status).toBe(200);
    const cookie = cookieOf(signedIn);
    const before = await sessionRowsOf(email);
    const change = await send(
      '/change-password',
      {
        currentPassword: PASSWORD,
        newPassword: 'the attacker password',
        revokeOtherSessions: true,
      },
      cookie,
    );
    expect(change.status).toBe(404);
    expect(cookieOf(change)).not.toMatch(/session_token=[^;]/);
    expect(await sessionRowsOf(email)).toEqual(before);
    expect((await signIn(email, 'the attacker password')).status).toBe(401);
  });
});

describe('second-factor', () => {
  /** What every row asserts besides `expectNoSession`: no trusted device was remembered. */
  const noTrustCookie = (...answers: Response[]) => {
    for (const res of answers) {
      expect(res.headers.getSetCookie().some((c) => /trust_device=[^;]/.test(c))).toBe(false);
    }
  };
  const authenticatorOf = async (userId: string) =>
    (
      await sql(
        `select failed_verification_count::int as failed, locked_until
           from auth.two_factor where user_id = $1::uuid`,
        [userId],
      )
    )[0] as { failed: number; locked_until: Date | null };

  it('takeover: second-factor: 5 wrong codes end the challenge', async () => {
    const s = secondFactorSetup();
    const { email, userId, secret, backupCodes } = await s.enrolledPerson('tk-sf-five');
    const jar = new Jar();
    const challenged = await s.signInByCode(jar, email);
    expect(await challenged.clone().json()).toMatchObject({ twoFactorRedirect: true });
    const { right, wrong } = await totpCodes(secret);
    const answers: Response[] = [challenged];
    for (let i = 0; i < 5; i += 1) {
      const res = await s.send(jar, '/two-factor/verify-totp', { code: wrong });
      expect(res.status).toBe(401);
      answers.push(res);
    }
    // The sixth, even right (an authenticator code or a backup code), is refused: sign in again.
    const sixth = await s.send(jar, '/two-factor/verify-totp', { code: right });
    expect(sixth.status).toBe(400);
    expect(await sixth.clone().json()).toMatchObject({
      code: 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE',
    });
    const backup = await s.send(jar, '/two-factor/verify-backup-code', { code: backupCodes[0] });
    expect(backup.status).toBe(401);
    expect((await authenticatorOf(userId)).failed).toBe(5);
    await expectNoSession(email, ...answers, sixth, backup);
  });

  it('takeover: second-factor: 10 wrong codes lock 15 minutes', async () => {
    const s = secondFactorSetup();
    const { email, userId, secret, backupCodes } = await s.enrolledPerson('tk-sf-ten');
    const { wrong } = await totpCodes(secret);
    const answers: Response[] = [];
    for (let round = 0; round < 2; round += 1) {
      const jar = new Jar();
      expect(await (await s.signInByCode(jar, email)).clone().json()).toMatchObject({
        twoFactorRedirect: true,
      });
      for (let i = 0; i < 5; i += 1) {
        const res = await s.send(jar, '/two-factor/verify-totp', { code: wrong });
        expect(res.status).toBe(401);
        answers.push(res);
      }
    }
    const counted = await authenticatorOf(userId);
    expect(counted.failed).toBe(10);
    const ahead = (counted.locked_until?.getTime() ?? 0) - Date.now();
    expect(ahead).toBeGreaterThan(14 * 60 * 1000);
    expect(ahead).toBeLessThanOrEqual(15 * 60 * 1000);
    // A new challenge with the right code, or a backup code: locked.
    const jar = new Jar();
    expect((await s.signInByCode(jar, email)).status).toBe(200);
    const locked = await s.send(jar, '/two-factor/verify-totp', {
      code: (await totpCodes(secret)).right,
    });
    expect(locked.status).toBe(429);
    expect(await locked.clone().json()).toMatchObject({ code: 'ACCOUNT_TEMPORARILY_LOCKED' });
    const lockedBackup = await s.send(jar, '/two-factor/verify-backup-code', {
      code: backupCodes[0],
    });
    expect(lockedBackup.status).toBe(429);
    await expectNoSession(email, ...answers, locked, lockedBackup);
  });

  it('takeover: second-factor: a backup code works once', async () => {
    const s = secondFactorSetup();
    const { email, userId, backupCodes } = await s.enrolledPerson('tk-sf-backup');
    const code = backupCodes[0] as string;
    const first = new Jar();
    await s.signInByCode(first, email);
    const used = await s.send(first, '/two-factor/verify-backup-code', { code });
    expect(used.status).toBe(200);
    expect((await s.sessionOf(first))?.methods).toEqual(['email-code', 'backup-code']);
    await sql('delete from auth.session where user_id = $1::uuid', [userId]);

    const second = new Jar();
    await s.signInByCode(second, email);
    const again = await s.send(second, '/two-factor/verify-backup-code', { code });
    expect(again.status).toBe(401);
    expect(await again.clone().json()).toMatchObject({ code: 'INVALID_BACKUP_CODE' });
    await expectNoSession(email, again);
  });

  it('takeover: second-factor: trustDevice refused', async () => {
    const s = secondFactorSetup();
    const { email, secret, backupCodes } = await s.enrolledPerson('tk-sf-trust');
    const jar = new Jar();
    await s.signInByCode(jar, email);
    const answers: Response[] = [];
    for (const [path, code] of [
      ['/two-factor/verify-totp', (await totpCodes(secret)).right],
      ['/two-factor/verify-backup-code', backupCodes[0]],
    ] as const) {
      const res = await s.send(jar, path, { code, trustDevice: true });
      expect(res.status, path).toBe(400);
      expect(await res.clone().json()).toMatchObject({ code: 'TRUST_DEVICE_NOT_ALLOWED' });
      answers.push(res);
    }
    // Before the library: no code was spent, no device remembered.
    noTrustCookie(...answers);
    expect(jar.find('trust_device')).toBeUndefined();
    await expectNoSession(email, ...answers);
  });

  it('takeover: second-factor: second step without or with a foreign step cookie', async () => {
    const s = secondFactorSetup();
    const victim = await s.enrolledPerson('tk-sf-step-a');
    const other = await s.enrolledPerson('tk-sf-step-b');
    const answers: Response[] = [];

    // Without the step cookie (the challenge cookie alone): sign in again.
    const bare = new Jar();
    await s.signInByCode(bare, victim.email);
    expect(bare.cookies.has(stepCookie())).toBe(true);
    bare.cookies.delete(stepCookie());
    const without = await s.send(bare, '/two-factor/verify-totp', {
      code: (await totpCodes(victim.secret)).right,
    });
    expect(without.status).toBe(403);
    expect(await without.clone().json()).toMatchObject({ code: 'sign_in_again' });
    answers.push(without);

    // With another person's step cookie (their own first step): sign in again.
    const foreign = new Jar();
    await s.signInByCode(foreign, victim.email);
    const theirs = new Jar();
    await s.signInByCode(theirs, other.email);
    foreign.cookies.set(stepCookie(), theirs.cookies.get(stepCookie()) as string);
    const swapped = await s.send(foreign, '/two-factor/verify-backup-code', {
      code: victim.backupCodes[0],
    });
    expect(swapped.status).toBe(403);
    expect(await swapped.clone().json()).toMatchObject({ code: 'sign_in_again' });
    answers.push(swapped);

    // With an altered one: sign in again.
    const altered = new Jar();
    await s.signInByCode(altered, victim.email);
    const value = altered.cookies.get(stepCookie()) as string;
    altered.cookies.set(stepCookie(), `${value.slice(0, -2)}${value.endsWith('AA') ? 'BB' : 'AA'}`);
    const forged = await s.send(altered, '/two-factor/verify-totp', {
      code: (await totpCodes(victim.secret)).right,
    });
    expect(forged.status).toBe(403);
    answers.push(forged);

    await expectNoSession(victim.email, ...answers);
    await expectNoSession(other.email);
  });
});

describe('passkey', () => {
  /**
   * A person signed in by code on the platform address with a fresh full session, and what a
   * refused registration must leave as it was: their sessions (tokens and methods) and no passkey.
   */
  async function registering(s: ReturnType<typeof passkeySetup>, prefix: string) {
    const email = `${unique(prefix)}@example.test`;
    const jar = new Jar();
    const signedIn = await s.signInByCode(jar, email);
    expect(signedIn.status).toBe(200);
    const userId = String(((await signedIn.json()) as { user: { id: string } }).user.id);
    const sessions = await sessionsOf(userId);
    s.notices.length = 0;
    /** Nothing changed: no passkey, the same sessions with the same methods, no notice. */
    const unchanged = async (...answers: Response[]) => {
      expect(await passkeysOf(userId)).toEqual([]);
      expect(await sessionsOf(userId)).toEqual(sessions);
      expect(s.notices).toEqual([]);
      for (const res of answers) expect(res.status).toBeGreaterThanOrEqual(400);
    };
    return { email, userId, jar, unchanged };
  }

  /** A refused sign-in with a passkey: no session row, no session cookie, the counter kept. */
  async function refusedSignIn(email: string, userId: string, res: Response, counter: number) {
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
    await expectNoSession(email, res);
    expect((await passkeysOf(userId)).map((p) => p.counter)).toEqual([counter]);
  }

  it('takeover: passkey: response for another origin', async () => {
    const s = passkeySetup();
    const t = await seedTenant({
      subdomain: unique('tkpk'),
      plan: 'standard',
      users: [`${unique('tkpk-o')}@example.test`],
    });
    // Registration: an answer made for the tenant's origin or a stranger's.
    const r = await registering(s, 'tk-pk-origin-reg');
    const answers: Response[] = [];
    for (const origin of [`https://${t.host}`, 'https://evil.example']) {
      const { verified } = await s.register(r.jar, s.newKey(), { origin });
      expect(verified?.status, origin).toBe(400);
      answers.push(verified as Response);
    }
    await r.unchanged(...answers);
    // Sign-in: a registered passkey's answer for another origin.
    const p = await s.personWithPasskey('tk-pk-origin-in');
    for (const origin of [`https://${t.host}`, 'https://evil.example']) {
      const res = await s.signInWithPasskey(new Jar(), p.key, { origin, counter: 5 });
      await refusedSignIn(p.email, p.userId, res, 1);
    }
  });

  it('takeover: passkey: response for another rpID', async () => {
    const s = passkeySetup();
    const parent = appHost().split('.').slice(1).join('.');
    const tenantHost = `${unique('tkpk')}.${parent}`;
    const r = await registering(s, 'tk-pk-rpid-reg');
    const answers: Response[] = [];
    for (const rpID of [parent, tenantHost]) {
      const { verified } = await s.register(r.jar, s.newKey(), { rpID });
      expect(verified?.status, rpID).toBe(400);
      answers.push(verified as Response);
    }
    await r.unchanged(...answers);
    const p = await s.personWithPasskey('tk-pk-rpid-in');
    for (const rpID of [parent, tenantHost]) {
      const res = await s.signInWithPasskey(new Jar(), p.key, { rpID, counter: 5 });
      await refusedSignIn(p.email, p.userId, res, 1);
    }
  });

  it('takeover: passkey: no user verification', async () => {
    const s = passkeySetup();
    const r = await registering(s, 'tk-pk-uv-reg');
    const { verified } = await s.register(r.jar, s.newKey({ userVerified: false }));
    expect(verified?.status).toBe(400);
    await r.unchanged(verified as Response);
    const p = await s.personWithPasskey('tk-pk-uv-in');
    const res = await s.signInWithPasskey(new Jar(), p.key, { userVerified: false, counter: 5 });
    await refusedSignIn(p.email, p.userId, res, 1);
  });

  it('takeover: passkey: counter went back', async () => {
    const s = passkeySetup();
    const p = await s.personWithPasskey('tk-pk-counter');
    // A sign-in moves the stored counter to 7.
    const used = await s.signInWithPasskey(new Jar(), p.key, { counter: 7 });
    expect(used.status).toBe(200);
    await sql('delete from auth.session where user_id = $1::uuid', [p.userId]);
    expect((await passkeysOf(p.userId)).map((k) => k.counter)).toEqual([7]);
    // A cloned key answering with the same counter or an older one.
    for (const counter of [7, 3]) {
      const res = await s.signInWithPasskey(new Jar(), p.key, { counter });
      await refusedSignIn(p.email, p.userId, res, 7);
    }
  });

  it('takeover: passkey: registration in a session older than 15 minutes', async () => {
    const s = passkeySetup();
    const r = await registering(s, 'tk-pk-fresh');
    // The options of a fresh session, then the sign-in falls 16 minutes back: our gate, not the
    // library's (which measures from the row's `created_at`, left as it is).
    const key = s.newKey();
    const options = await s.registerOptions(r.jar);
    expect(options.status).toBe(200);
    await sql(
      `update auth.session set authenticated_at = now() - interval '16 minutes'
        where user_id = $1::uuid`,
      [r.userId],
    );
    const stale = await sessionsOf(r.userId);
    const verified = await s.send(r.jar, '/passkey/verify-registration', {
      response: key.register((await bodyOf(options)) as never),
    });
    const again = await s.registerOptions(r.jar);
    for (const res of [verified, again]) {
      expect(res.status).toBe(403);
      expect(await bodyOf(res)).toMatchObject({ code: 'SIGNIN_REQUIRED', reason: 'fresh' });
    }
    expect(await passkeysOf(r.userId)).toEqual([]);
    expect(await sessionsOf(r.userId)).toEqual(stale);
    expect(s.notices).toEqual([]);
  });

  it('takeover: passkey: registration in an enrolment-only session', async () => {
    const s = passkeySetup();
    // A workspace that requires a second factor: its emailed-code session is enrolment-only.
    const t = await seedTenant({
      subdomain: unique('tkpk'),
      plan: 'standard',
      users: [`${unique('tk-pk-pending')}@example.test`],
    });
    await features(t.tenantId, ['signin.methods', 'signin.policy']);
    await policyRow(t.tenantId, { methods: ['email-code'], secondFactor: 'required' });
    const email = Object.keys(t.users)[0] as string;
    const userId = t.users[email] as string;
    const jar = new Jar();
    expect((await s.signInByCode(jar, email, t.host)).status).toBe(200);
    expect((await s.sessionOf(jar, t.host))?.pending).toBe('second-factor');
    const sessions = await sessionsOf(userId);
    // Its cookie on the platform address's passkey routes.
    const options = await s.registerOptions(jar);
    expect(options.status).toBe(403);
    expect(await bodyOf(options)).toMatchObject({
      code: 'SIGNIN_REQUIRED',
      reason: 'second-factor',
    });
    const verified = await s.send(jar, '/passkey/verify-registration', {
      response: s.newKey().register({
        challenge: 'AAAA',
        rp: { name: 'ERP', id: appHost() },
        user: { id: 'AAAA', name: email, displayName: email },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      }),
    });
    expect(verified.status).toBe(403);
    // And on the workspace's own host the routes do not exist.
    const onTenant = await s.registerOptions(jar, t.host);
    expect(onTenant.status).toBe(404);
    expect(await passkeysOf(userId)).toEqual([]);
    expect(await sessionsOf(userId)).toEqual(sessions);
    expect(s.notices).toEqual([]);
  });

  it('takeover: passkey: registration in a session without a second factor', async () => {
    const s = passkeySetup();
    const r = await registering(s, 'tk-pk-weak');
    await s.enrol(r.jar);
    const options = await s.registerOptions(r.jar);
    expect(options.status).toBe(200);
    // The session no longer holds the authenticator its person has (a session from before the
    // enrolment that outlived it): it counts as absent.
    await sql(`update auth.session set methods = '{email-code}' where user_id = $1::uuid`, [
      r.userId,
    ]);
    const weak = await sessionsOf(r.userId);
    s.notices.length = 0;
    const verified = await s.send(r.jar, '/passkey/verify-registration', {
      response: s.newKey().register((await bodyOf(options)) as never),
    });
    const again = await s.registerOptions(r.jar);
    for (const res of [verified, again]) {
      expect(res.status).toBe(401);
      expect(await bodyOf(res)).toMatchObject({ code: 'second_factor_required' });
    }
    expect(await passkeysOf(r.userId)).toEqual([]);
    expect(await sessionsOf(r.userId)).toEqual(weak);
    expect(s.notices).toEqual([]);
  });

  it("takeover: passkey: deleting another person's passkey", async () => {
    const s = passkeySetup();
    const victim = await s.personWithPasskey('tk-pk-del-victim');
    const [theirs] = await passkeysOf(victim.userId);
    const r = await registering(s, 'tk-pk-del-attacker');
    const refused = await s.send(r.jar, '/passkey/delete-passkey', { id: theirs?.id });
    expect(refused.status).toBe(401);
    await r.unchanged(refused);
    expect(await passkeysOf(victim.userId)).toEqual([theirs]);
    await expectNoSession(victim.email, refused);
    // The victim's passkey still signs the victim in.
    const still = await s.signInWithPasskey(new Jar(), victim.key);
    expect(still.status).toBe(200);
  });
});

describe('google and microsoft', () => {
  // The stand-in of tools/idp-mock, started in this process on a free port (step T05S13).
  let mock: IdpMock;
  beforeAll(async () => {
    mock = await startIdpMock({ port: 0 });
  });
  afterAll(async () => {
    await mock.close();
  });
  beforeEach(async () => {
    await fetch(`${mock.url}/control/reset`, { method: 'POST' });
  });

  const address = (prefix: string): string => `${unique(prefix)}@example.test`;
  const accountRows = async (email: string) =>
    sql(
      `select a.provider_id from auth.account a join auth."user" u on u.id = a.user_id
        where u.email = $1`,
      [email.toLowerCase()],
    );
  const personRows = async (email: string) =>
    sql('select id from auth."user" where email = $1', [email.toLowerCase()]);

  /** A callback that ended at the platform's sign-in page with `code`, and set no session. */
  function expectRefusedAt(res: Response, code: string): URL {
    expect(res.status).toBe(302);
    const location = new URL(res.headers.get('location') as string);
    expect(`${location.origin}${location.pathname}`).toBe(loginUrl());
    expect(location.searchParams.get('error')).toBe(code);
    expect(sessionCookieOf(res)).toBeUndefined();
    return location;
  }

  /**
   * A person whose address is verified here and who has no Google or Microsoft account: what a
   * refused sign-in in their name must leave as it was (one person, no account, no session).
   */
  async function target(s: ReturnType<typeof socialSetup>, prefix: string) {
    const email = address(prefix);
    const userId = await localPerson(email, true, s.auth);
    const untouched = async (...answers: Response[]) => {
      expect(await personRows(email)).toHaveLength(1);
      expect(await accountRows(email)).toEqual([]);
      await expectNoSession(email, ...answers);
    };
    return { email, userId, untouched };
  }

  /** A token broken in one claim (or its signature) is refused, and the sound one is not. */
  async function faultRow(fault: NonNullable<Identity['fault']>) {
    const s = socialSetup(mock);
    const t = await target(s, `tk-g-${fault}`);
    const sub = unique('g-sub');
    const { callback } = await s.signIn(new Jar(), 'google', {
      sub,
      email: t.email,
      emailVerified: true,
      fault,
    });
    expectRefusedAt(callback, 'unable_to_get_user_info');
    await t.untouched(callback);
    // A new address with the same fault creates no person either.
    const stranger = address(`tk-g-${fault}-new`);
    const fresh = await s.signIn(new Jar(), 'google', {
      sub: unique('g-sub'),
      email: stranger,
      emailVerified: true,
      fault,
    });
    expectRefusedAt(fresh.callback, 'unable_to_get_user_info');
    expect(await personRows(stranger)).toEqual([]);
    // The control: the same subject and address with a sound token links and signs in.
    const sound = await s.signIn(new Jar(), 'google', { sub, email: t.email, emailVerified: true });
    expect(sound.location).toBe('/home');
  }

  it('takeover: google: address not verified creates no person', async () => {
    const s = socialSetup(mock);
    const email = address('tk-g-unverified');
    const { callback } = await s.signIn(new Jar(), 'google', {
      sub: unique('g-sub'),
      email,
      emailVerified: false,
    });
    expectRefusedAt(callback, 'provider_email_not_verified');
    expect(await personRows(email)).toEqual([]);
    await expectNoSession(email, callback);
    // A known person verified here: the library's linking rule refuses the link.
    const t = await target(s, 'tk-g-unverified-known');
    const link = await s.signIn(new Jar(), 'google', {
      sub: unique('g-sub'),
      email: t.email,
      emailVerified: false,
    });
    expectRefusedAt(link.callback, 'account_not_linked');
    await t.untouched(link.callback);
  });

  it('takeover: google: wrong audience', async () => {
    await faultRow('audience');
  });

  it('takeover: google: wrong issuer', async () => {
    await faultRow('issuer');
  });

  it('takeover: google: wrong nonce', async () => {
    await faultRow('nonce');
  });

  it('takeover: google: wrong signature', async () => {
    await faultRow('signature');
  });

  it('takeover: google: expired token', async () => {
    await faultRow('expired');
  });

  it('takeover: google: state used twice', async () => {
    const s = socialSetup(mock);
    const email = address('tk-g-state');
    const jar = new Jar();
    const first = await s.signIn(jar, 'google', {
      sub: unique('g-sub'),
      email,
      emailVerified: true,
    });
    expect(first.location).toBe('/home');
    const userId = String((await personRows(email))[0]?.id);
    const sessions = await sessionsOf(userId);
    expect(sessions).toHaveLength(1);
    // The same callback address again, from the same browser and from another one.
    for (const browser of [jar, new Jar()]) {
      const again = await s.callback(browser, first.at);
      expect(again.status).toBe(302);
      expect(
        new URL(again.headers.get('location') as string).searchParams.get('error'),
      ).toBeTruthy();
      expect(sessionCookieOf(again)).toBeUndefined();
    }
    expect(await sessionsOf(userId)).toEqual(sessions);
    expect(await accountRows(email)).toEqual([{ provider_id: 'google' }]);
  });

  it('takeover: google: idToken posted to /sign-in/social', async () => {
    const s = socialSetup(mock);
    const t = await target(s, 'tk-g-idtoken');
    // A token signed by the stand-in for the target: the start never reaches the library.
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'idp-mock-key-1' })).toString(
      'base64url',
    );
    const claims = Buffer.from(
      JSON.stringify({ sub: 'x', email: t.email, email_verified: true, aud: 'google-client-id' }),
    ).toString('base64url');
    const res = await s.start(new Jar(), {
      provider: 'google',
      idToken: { token: `${header}.${claims}.c2lnbmF0dXJl` },
    });
    expect([res.status, (await bodyOf(res))?.code]).toEqual([400, 'field_not_allowed']);
    await t.untouched(res);
  });

  it('takeover: google: absolute callbackURL', async () => {
    const s = socialSetup(mock);
    for (const callbackURL of [
      'https://evil.example/',
      `https://${appHost()}/home`,
      '//evil.example',
    ]) {
      const jar = new Jar();
      const res = await s.start(jar, { provider: 'google', callbackURL });
      expect([res.status, (await bodyOf(res))?.code], callbackURL).toEqual([
        400,
        'callback_not_allowed',
      ]);
      expect(jar.find(stepCookie())).toBeUndefined();
      expect(sessionCookieOf(res)).toBeUndefined();
    }
  });

  it('takeover: google: callback on a tenant host', async () => {
    const s = socialSetup(mock);
    const tenant = await seedTenant({
      subdomain: unique('tkg'),
      plan: 'standard',
      users: [address('tk-g-tenant-owner')],
    });
    await features(tenant.tenantId, ['signin.methods']);
    const email = address('tk-g-tenant');
    await nextIdentity(mock, 'google', { sub: unique('g-sub'), email, emailVerified: true });
    const jar = new Jar();
    // Neither the start nor the callback answers on the workspace's host.
    const onTenant = await s.start(
      jar,
      { provider: 'google', callbackURL: '/home' },
      { host: tenant.host },
    );
    expect(onTenant.status).toBe(404);
    const started = await s.start(jar, { provider: 'google', callbackURL: '/home' });
    const at = await s.authorize(String((await bodyOf(started))?.url));
    const res = await s.callback(jar, at, tenant.host);
    expect(res.status).toBe(404);
    expect(sessionCookieOf(res)).toBeUndefined();
    expect(await personRows(email)).toEqual([]);
    await expectNoSession(email, res);
  });

  it('takeover: google: person with an authenticator', async () => {
    const s = socialSetup(mock);
    // A person verified here with an authenticator and no Google account: no link, no session.
    const t = await target(s, 'tk-g-totp');
    await sql('update auth."user" set two_factor_enabled = true where id = $1::uuid', [t.userId]);
    const { callback } = await s.signIn(new Jar(), 'google', {
      sub: unique('g-sub'),
      email: t.email,
      emailVerified: true,
    });
    const refused = expectRefusedAt(callback, 'second_factor_required');
    // The message names the other methods (rule R-A).
    expect(refused.searchParams.get('error_description')).toMatch(/passkey/);
    expect(refused.searchParams.get('error_description')).toMatch(/emailed code/);
    await t.untouched(callback);
    // A person whose Google account is linked and who added an authenticator since: no session.
    const email = address('tk-g-totp-linked');
    const sub = unique('g-sub');
    const linked = await s.signIn(new Jar(), 'google', { sub, email, emailVerified: true });
    expect(linked.location).toBe('/home');
    const userId = String((await personRows(email))[0]?.id);
    await sql('delete from auth.session where user_id = $1::uuid', [userId]);
    await sql('update auth."user" set two_factor_enabled = true where id = $1::uuid', [userId]);
    const again = await s.signIn(new Jar(), 'google', { sub, email, emailVerified: true });
    expectRefusedAt(again.callback, 'second_factor_required');
    await expectNoSession(email, again.callback);
  });

  it('takeover: google: local person whose address is not verified here', async () => {
    const s = socialSetup(mock);
    const email = address('tk-g-local-unverified');
    const userId = await localPerson(email, false, s.auth);
    const { callback } = await s.signIn(new Jar(), 'google', {
      sub: unique('g-sub'),
      email,
      emailVerified: true,
    });
    expectRefusedAt(callback, 'account_not_linked');
    expect(await personRows(email)).toHaveLength(1);
    expect(await accountRows(email)).toEqual([]);
    await expectNoSession(email, callback);
    const [row] = await sql('select email_verified from auth."user" where id = $1::uuid', [userId]);
    expect(row?.email_verified).toBe(false);
  });

  it("takeover: google: a known subject id signs in its own person even when the token's address is another person's", async () => {
    const s = socialSetup(mock);
    const own = address('tk-g-own');
    const sub = unique('g-sub');
    expect(
      (await s.signIn(new Jar(), 'google', { sub, email: own, emailVerified: true })).location,
    ).toBe('/home');
    const ownId = String((await personRows(own))[0]?.id);
    const victim = await target(s, 'tk-g-victim');
    const jar = new Jar();
    const { callback, location } = await s.signIn(jar, 'google', {
      sub,
      email: victim.email,
      emailVerified: true,
    });
    expect(location).toBe('/home');
    expect(sessionCookieOf(callback)).toBeTruthy();
    expect((await s.sessionOf(jar))?.userId).toBe(ownId);
    await victim.untouched();
  });

  it('takeover: microsoft: email without any verified claim', async () => {
    const s = socialSetup(mock);
    // A new address: no person.
    const email = address('tk-m-plain');
    const { callback } = await s.signIn(new Jar(), 'microsoft', { sub: unique('m-oid'), email });
    expectRefusedAt(callback, 'provider_email_not_verified');
    expect(await personRows(email)).toEqual([]);
    await expectNoSession(email, callback);
    // A person verified here: the plain `email` claim links nothing.
    const t = await target(s, 'tk-m-plain-known');
    const link = await s.signIn(new Jar(), 'microsoft', { sub: unique('m-oid'), email: t.email });
    expectRefusedAt(link.callback, 'account_not_linked');
    await t.untouched(link.callback);
  });

  it('takeover: microsoft: tid and issuer that do not match', async () => {
    const s = socialSetup(mock);
    const t = await target(s, 'tk-m-issuer');
    const oid = unique('m-oid');
    const { callback } = await s.signIn(new Jar(), 'microsoft', {
      sub: oid,
      email: t.email,
      emailVerified: true,
      tid: '11111111-2222-3333-4444-555555555555',
      fault: 'issuer',
    });
    expectRefusedAt(callback, 'unable_to_get_user_info');
    await t.untouched(callback);
    // A token of another directory whose issuer is that directory's own signs in (the control).
    const sound = await s.signIn(new Jar(), 'microsoft', {
      sub: oid,
      email: t.email,
      emailVerified: true,
      tid: '11111111-2222-3333-4444-555555555555',
    });
    expect(sound.location).toBe('/home');
  });
});
