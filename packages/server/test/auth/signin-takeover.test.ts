// The takeover matrix (docs/design/part-05.md 5.4): each row is an attempt to take over or tell
// apart a person's sign-in, and must end with no session row and no session cookie. One literal
// title per row, on its own line: `takeover: <group>: <row>`. The groups `second-factor`,
// `passkey`, `google` and `microsoft` add their rows here in their steps; `staff` lives in
// packages/server-admin/test/auth/passkey.test.ts. Every method counts as built only through the
// instance's seam (`createAuth({ builtMethods })`) and is switched on with `SIGNIN_METHODS`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authRouter, createAuth, findOrCreateUser } from '../../src/auth/index.ts';
import { instanceOf } from '../../src/auth/instance.ts';
import { platformAppHost } from '../../src/domain.ts';
import { cookieOf, post, sql, unique } from './support.ts';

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
