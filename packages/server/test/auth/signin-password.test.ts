// The password (docs/design/part-05.md 2.12, 4.3; step T05S07). A password is set only with an
// emailed code (`/email-otp/request-password-reset`, then `/email-otp/reset-password`), so it
// exists only for an address that was proven; it is 12 to 128 characters and not the address nor
// its local part; setting it ends every session of the person and emails the notice "password
// set". With it, a person signs in on a tenant host whose policy accepts it and on the platform
// address; elsewhere the router answers 404. `password` counts as built through the instance's
// seam (`createAuth({ builtMethods })`) and is switched on with `SIGNIN_METHODS`.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeConnections, createTestTenant, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { afterAnswerDone } from '../../src/auth/after-answer.ts';
import {
  type AuthDeps,
  authRouter,
  createAuth,
  findOrCreateUser,
  getSession,
} from '../../src/auth/index.ts';
import { instanceOf } from '../../src/auth/instance.ts';
import { platformAppHost } from '../../src/domain.ts';
import { emailText } from '../../src/emails/index.ts';
import { cookieOf, get, post, sql, unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

type Tenant = Awaited<ReturnType<typeof createTestTenant>>;
type Notice = { email: string; notice: string; tenantId: string | null };
type Code = { email: string; code: string; kind?: string };

const appHost = () => platformAppHost('localhost');
const PASSWORD = 'correct horse battery staple';

let accepting: Tenant;
let legacy: Tenant;
/** `accepting` offers the deployed methods (`signin.methods`); every other tenant is legacy. */
const tenantFeatures = async (tenantId: string): Promise<readonly string[]> =>
  tenantId === accepting.tenantId ? ['signin.methods'] : [];

beforeAll(async () => {
  [accepting, legacy] = [await createTestTenant(), await createTestTenant()];
});
beforeEach(() => {
  vi.stubEnv('SIGNIN_METHODS', 'password');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** A client instance where `password` is built, with its codes and notices kept. */
function instance(deps: AuthDeps = {}) {
  const codes: Code[] = [];
  const notices: Notice[] = [];
  const auth = createAuth({
    builtMethods: ['password'],
    tenantFeatures,
    sendCode: async (m) => void codes.push(m),
    sendNotice: async (m) => void notices.push(m),
    ...deps,
  });
  const router = authRouter(auth);
  const lastCode = (email: string, kind: string): string | undefined =>
    codes.filter((c) => c.email === email && c.kind === kind).at(-1)?.code;
  return { auth, router, codes, notices, lastCode };
}
type Setup = ReturnType<typeof instance>;

async function signInByCode(s: Setup, host: string, email: string): Promise<string> {
  const sent = await s.router.fetch(
    post(host, '/email-otp/send-verification-otp', { email, type: 'sign-in' }),
  );
  expect(sent.status).toBe(200);
  const otp = s.lastCode(email, 'sign-in');
  const res = await s.router.fetch(post(host, '/sign-in/email-otp', { email, otp }));
  expect(res.status).toBe(200);
  return cookieOf(res);
}

/** Asks for the code that sets a password; the code delivered, if any. */
async function requestPasswordCode(s: Setup, host: string, email: string) {
  const res = await s.router.fetch(post(host, '/email-otp/request-password-reset', { email }));
  await afterAnswerDone();
  return { res, otp: s.lastCode(email, 'password') };
}

async function setPassword(s: Setup, host: string, email: string, password = PASSWORD) {
  const { res: asked, otp } = await requestPasswordCode(s, host, email);
  expect(asked.status).toBe(200);
  expect(otp).toMatch(/^\d{6}$/);
  const res = await s.router.fetch(
    post(host, '/email-otp/reset-password', { email, otp, password }),
  );
  expect(res.status, await res.clone().text()).toBe(200);
  return res;
}

const signInWithPassword = (s: Setup, host: string, email: string, password = PASSWORD) =>
  s.router.fetch(post(host, '/sign-in/email', { email, password }));

interface SessionRow {
  methods: string[] | null;
  tenant_id: string | null;
  host: string | null;
}

const sessionsOf = async (userId: string): Promise<SessionRow[]> =>
  (await sql(
    `select methods, tenant_id::text, host from auth.session
      where user_id = $1::uuid order by created_at, id`,
    [userId],
  )) as unknown as SessionRow[];

const credentialOf = async (userId: string) =>
  sql(
    `select account_id::text, password is not null as has_password from auth.account
      where user_id = $1::uuid and provider_id = 'credential'`,
    [userId],
  );

const sessionCookie = (res: Response): boolean => /session_token=[^;]/.test(cookieOf(res));

describe('a password is set only with the emailed code', () => {
  it('the code goes out as the password code, the password is set, the address is verified and the person is told', async () => {
    const s = instance();
    const email = `${unique('pw-set')}@example.test`;
    const userId = await findOrCreateUser(email, s.auth);
    expect(await credentialOf(userId)).toEqual([]);

    const { res: asked, otp } = await requestPasswordCode(s, appHost(), email);
    expect(asked.status).toBe(200);
    expect(await asked.json()).toEqual({ success: true });
    // Delivered as the password code, not as a sign-in code.
    expect(s.codes.filter((c) => c.email === email).map((c) => c.kind)).toEqual(['password']);

    // Without the code nothing is set: a wrong code is refused.
    const wrong = otp === '000000' ? '111111' : '000000';
    const refused = await s.router.fetch(
      post(appHost(), '/email-otp/reset-password', { email, otp: wrong, password: PASSWORD }),
    );
    expect(refused.status).toBe(400);
    expect(await credentialOf(userId)).toEqual([]);
    expect(s.notices).toEqual([]);

    const set = await s.router.fetch(
      post(appHost(), '/email-otp/reset-password', { email, otp, password: PASSWORD }),
    );
    expect(set.status).toBe(200);
    expect(sessionCookie(set)).toBe(false);
    expect(await credentialOf(userId)).toEqual([{ account_id: userId, has_password: true }]);
    const [user] = await sql('select email_verified from auth."user" where id = $1::uuid', [
      userId,
    ]);
    expect(user?.email_verified).toBe(true);
    expect(s.notices).toEqual([{ email, notice: 'password-set', tenantId: null }]);
  });

  it('on a tenant host the notice names the tenant (its emails_sent)', async () => {
    const s = instance();
    const email = `${unique('pw-tenant')}@example.test`;
    await findOrCreateUser(email, s.auth);
    await setPassword(s, accepting.host, email);
    expect(s.notices).toEqual([{ email, notice: 'password-set', tenantId: accepting.tenantId }]);
    expect(s.codes.at(-1)).toMatchObject({ email, kind: 'password', tenantId: accepting.tenantId });
  });

  it('by default the code is the password code email and the notice the security notice email', async () => {
    const saved = process.env.FAKE_INBOX_DIR;
    process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'erp-inbox-'));
    try {
      const auth = createAuth({ builtMethods: ['password'], tenantFeatures });
      const router = authRouter(auth);
      const email = `${unique('pw-mail')}@example.test`;
      await findOrCreateUser(email, auth);
      const since = Date.now();
      expect(
        (await router.fetch(post(appHost(), '/email-otp/request-password-reset', { email })))
          .status,
      ).toBe(200);
      // The code is mailed after the answer (T05S14a F3: the answer does not wait for the mail).
      const [codeMail] = await vi.waitFor(
        async () => {
          const mails = await readFakeInboxSince(email, since);
          expect(mails).toHaveLength(1);
          return mails;
        },
        { timeout: 5000, interval: 25 },
      );
      const otp = /(\d{6})/.exec(codeMail?.subject ?? '')?.[1] ?? '';
      expect(codeMail?.subject).toBe(emailText('passwordCode.subject', 'en', { code: otp }));
      expect(codeMail?.text).toContain(emailText('passwordCode.sessions', 'en'));
      const set = await router.fetch(
        post(appHost(), '/email-otp/reset-password', { email, otp, password: PASSWORD }),
      );
      expect(set.status).toBe(200);
      const mails = await readFakeInboxSince(email, since);
      expect(mails.map((m) => m.subject)).toEqual([
        codeMail?.subject,
        emailText('securityNotice.passwordSet.subject', 'en'),
      ]);
      // Neither email carries the password.
      for (const m of mails) expect(`${m.html}${m.text}`).not.toContain(PASSWORD);
    } finally {
      if (saved === undefined) delete process.env.FAKE_INBOX_DIR;
      else process.env.FAKE_INBOX_DIR = saved;
    }
  });
});

describe('signing in with the password', () => {
  it('works on a tenant host whose policy accepts it and on the platform address; the session records {password}', async () => {
    const s = instance();
    const email = `${unique('pw-signin')}@example.test`;
    const userId = await findOrCreateUser(email, s.auth);
    await setPassword(s, appHost(), email);

    const onTenant = await signInWithPassword(s, accepting.host, email);
    expect(onTenant.status).toBe(200);
    expect(sessionCookie(onTenant)).toBe(true);
    const onPlatform = await signInWithPassword(s, appHost(), email);
    expect(onPlatform.status).toBe(200);
    expect(await sessionsOf(userId)).toEqual([
      { methods: ['password'], tenant_id: accepting.tenantId, host: accepting.host },
      { methods: ['password'], tenant_id: null, host: appHost() },
    ]);
    const session = await getSession(
      get(accepting.host, '/get-session', cookieOf(onTenant)),
      s.auth,
    );
    expect(session?.methods).toEqual(['password']);
  });

  it('is refused on a tenant whose policy lacks it: every password route answers 404 at the router', async () => {
    const s = instance();
    const email = `${unique('pw-legacy')}@example.test`;
    const userId = await findOrCreateUser(email, s.auth);
    await setPassword(s, appHost(), email);
    const before = s.codes.length;
    for (const [path, body] of [
      ['/sign-in/email', { email, password: PASSWORD }],
      ['/email-otp/request-password-reset', { email }],
      ['/email-otp/reset-password', { email, otp: '123456', password: PASSWORD }],
    ] as const) {
      const res = await s.router.fetch(post(legacy.host, path, body));
      expect(res.status, path).toBe(404);
      expect(sessionCookie(res), path).toBe(false);
    }
    expect(s.codes).toHaveLength(before);
    expect(await sessionsOf(userId)).toEqual([]);
  });

  it('a callbackURL is refused and creates no session', async () => {
    const s = instance();
    const email = `${unique('pw-callback')}@example.test`;
    const userId = await findOrCreateUser(email, s.auth);
    await setPassword(s, appHost(), email);
    for (const callbackURL of ['https://evil.example.test/', '/next', '']) {
      const res = await s.router.fetch(
        post(appHost(), '/sign-in/email', { email, password: PASSWORD, callbackURL }),
      );
      expect(res.status).toBe(400);
      expect(((await res.json()) as { code?: string }).code).toBe('callback_not_allowed');
      expect(sessionCookie(res)).toBe(false);
    }
    expect(await sessionsOf(userId)).toEqual([]);
  });
});

describe('setting a password ends every session of the person', () => {
  it('sessions on every host, by code and by password, are gone; their cookies sign in nothing', async () => {
    const s = instance();
    const email = `${unique('pw-revoke')}@example.test`;
    const onPlatform = await signInByCode(s, appHost(), email);
    const onTenant = await signInByCode(s, accepting.host, email);
    const userId = await findOrCreateUser(email, s.auth);
    await setPassword(s, appHost(), email);
    const byPassword = cookieOf(await signInWithPassword(s, accepting.host, email));
    expect(await sessionsOf(userId)).toHaveLength(1);
    expect(await getSession(get(appHost(), '/get-session', onPlatform), s.auth)).toBeNull();
    expect(await getSession(get(accepting.host, '/get-session', onTenant), s.auth)).toBeNull();

    // Changing the password (a second code) ends the password session too.
    await setPassword(s, appHost(), email, 'another long passphrase');
    expect(await sessionsOf(userId)).toEqual([]);
    expect(await getSession(get(accepting.host, '/get-session', byPassword), s.auth)).toBeNull();
    expect((await signInWithPassword(s, appHost(), email)).status).toBe(401);
    expect((await signInWithPassword(s, appHost(), email, 'another long passphrase')).status).toBe(
      200,
    );
    expect(s.notices.map((n) => n.notice)).toEqual(['password-set', 'password-set']);
  });
});

describe('the rules of a new password', () => {
  it('12 to 128 characters, not the address nor its local part; a refusal does not spend the code', async () => {
    const s = instance();
    const email = `${unique('pw-rules')}@example.test`;
    const userId = await findOrCreateUser(email, s.auth);
    const { otp } = await requestPasswordCode(s, appHost(), email);
    const local = email.split('@')[0] as string;
    const refused: [string, string][] = [
      ['x'.repeat(11), 'PASSWORD_TOO_SHORT'],
      ['x'.repeat(129), 'PASSWORD_TOO_LONG'],
      [email, 'password_equals_address'],
      [email.toUpperCase(), 'password_equals_address'],
      [local, 'password_equals_address'],
      [` ${local.toUpperCase()} `, 'password_equals_address'],
    ];
    for (const [password, code] of refused) {
      const res = await s.router.fetch(
        post(appHost(), '/email-otp/reset-password', { email, otp, password }),
      );
      expect(res.status, password).toBe(400);
      expect(((await res.json()) as { code?: string }).code, password).toBe(code);
    }
    expect(await credentialOf(userId)).toEqual([]);
    expect(s.notices).toEqual([]);
    // Each of the bounds is accepted (the code was not spent by the refusals).
    const twelve = 'abcdefghijk!';
    const set = await s.router.fetch(
      post(appHost(), '/email-otp/reset-password', { email, otp, password: twelve }),
    );
    expect(set.status).toBe(200);
    expect((await signInWithPassword(s, appHost(), email, twelve)).status).toBe(200);
    const longest = 'y'.repeat(128);
    await setPassword(s, appHost(), email, longest);
    expect((await signInWithPassword(s, appHost(), email, longest)).status).toBe(200);
  });
});

describe('the limits', () => {
  it('codes that set a password share the five an hour of sign-in codes for one address', async () => {
    const s = instance();
    const email = `${unique('pw-codes')}@example.test`;
    await findOrCreateUser(email, s.auth);
    let n = 0;
    // A different client address each time: only the count per address can refuse.
    const from = () => ({ 'x-forwarded-for': `10.77.${Math.floor(Math.random() * 250)}.${++n}` });
    const send = (path: string, body: unknown) => {
      const req = post(appHost(), path, body);
      for (const [k, v] of Object.entries(from())) req.headers.set(k, v);
      return s.router.fetch(req);
    };
    for (let i = 0; i < 3; i += 1) {
      expect(
        (await send('/email-otp/send-verification-otp', { email, type: 'sign-in' })).status,
      ).toBe(200);
    }
    for (let i = 0; i < 2; i += 1) {
      expect((await send('/email-otp/request-password-reset', { email })).status).toBe(200);
    }
    const sixth = await send('/email-otp/request-password-reset', { email });
    expect(sixth.status).toBe(429);
    expect((await sixth.json()) as { message?: string }).toMatchObject({
      message: expect.stringMatching(/too many sign-in codes/),
    });
    expect(
      (await send('/email-otp/send-verification-otp', { email, type: 'sign-in' })).status,
    ).toBe(429);
    await afterAnswerDone();
    expect(s.codes.filter((c) => c.email === email)).toHaveLength(5);

    // An unknown address is counted and answered the same way.
    const unknown = `${unique('pw-codes-unknown')}@example.test`;
    for (let i = 0; i < 5; i += 1) {
      expect((await send('/email-otp/request-password-reset', { email: unknown })).status).toBe(
        200,
      );
    }
    expect((await send('/email-otp/request-password-reset', { email: unknown })).status).toBe(429);
  });

  it('a right password forgets the wrong tries before it: ten wrong ones after it are still checked', async () => {
    const s = instance();
    const email = `${unique('pw-forget')}@example.test`;
    await findOrCreateUser(email, s.auth);
    await setPassword(s, appHost(), email);
    const verify = vi.spyOn((await instanceOf(s.auth).$context).password, 'verify');
    for (let i = 1; i <= 9; i += 1) {
      expect((await signInWithPassword(s, appHost(), email, `wrong password ${i}`)).status).toBe(
        401,
      );
    }
    // The tenth try is the right one: it is checked, signs in and forgets the nine before it.
    expect((await signInWithPassword(s, appHost(), email)).status).toBe(200);
    for (let i = 1; i <= 10; i += 1) {
      expect((await signInWithPassword(s, appHost(), email, `again wrong ${i}`)).status).toBe(401);
    }
    expect(verify).toHaveBeenCalledTimes(20);
    // The eleventh wrong try since the right one is refused without a check, even when right.
    expect((await signInWithPassword(s, appHost(), email)).status).toBe(401);
    expect(verify).toHaveBeenCalledTimes(20);
  });
});

describe('nothing is logged', () => {
  it('no password, code or hash reaches the console on any password route', async () => {
    const lines: string[] = [];
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        lines.push(args.map(String).join(' '));
      });
    }
    const s = instance({
      // A failing notice is logged: its line must not carry the address either.
      sendNotice: async () => {
        throw new Error('provider down');
      },
    });
    const email = `${unique('pw-quiet')}@example.test`;
    const userId = await findOrCreateUser(email, s.auth);
    const { otp } = await requestPasswordCode(s, appHost(), email);
    await s.router.fetch(
      post(appHost(), '/email-otp/reset-password', { email, otp, password: email }),
    );
    const set = await s.router.fetch(
      post(appHost(), '/email-otp/reset-password', { email, otp, password: PASSWORD }),
    );
    expect(set.status).toBe(200);
    await signInWithPassword(s, appHost(), email, 'a wrong long password');
    await signInWithPassword(s, appHost(), `${unique('nobody')}@example.test`);
    await signInWithPassword(s, appHost(), email);
    const [hash] = await sql(
      `select password from auth.account where user_id = $1::uuid and provider_id = 'credential'`,
      [userId],
    );
    const text = lines.join('\n');
    expect(lines.some((l) => l.includes('security notice'))).toBe(true);
    for (const secret of [
      PASSWORD,
      'a wrong long password',
      otp as string,
      String(hash?.password),
    ]) {
      expect(text).not.toContain(secret);
    }
    expect(text).not.toContain(email);
  });
});

describe('routes that could set a password otherwise', () => {
  it("/sign-up/email, /change-password and the library's other reset routes answer 404", async () => {
    const s = instance();
    const email = `${unique('pw-blocked')}@example.test`;
    const cookie = await signInByCode(s, appHost(), email);
    const userId = await findOrCreateUser(email, s.auth);
    const blocked: [string, unknown][] = [
      [
        '/sign-up/email',
        { email: `${unique('pw-new')}@example.test`, password: PASSWORD, name: 'x' },
      ],
      ['/change-password', { currentPassword: PASSWORD, newPassword: `${PASSWORD}!` }],
      ['/set-password', { newPassword: PASSWORD }],
      ['/forget-password/email-otp', { email }],
      ['/request-password-reset', { email }],
      ['/reset-password', { newPassword: PASSWORD, token: 'x' }],
    ];
    for (const host of [appHost(), accepting.host]) {
      for (const [path, body] of blocked) {
        const res = await s.router.fetch(post(host, path, body, cookie));
        expect(res.status, `${path} on ${host}`).toBe(404);
      }
    }
    expect(await credentialOf(userId)).toEqual([]);
  });
});

afterAll(() => {
  vi.unstubAllEnvs();
});
