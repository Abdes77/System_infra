// Helpers of the second-factor tests (signin-second-factor.test.ts and the `second-factor` rows of
// signin-takeover.test.ts): a cookie jar that behaves as a browser on the sign-in routes, TOTP
// codes, and a client instance where `password` and `totp` are built and switched on.
import { base32 } from '@better-auth/utils/base32';
import { createOTP } from '@better-auth/utils/otp';
import { expect, vi } from 'vitest';
import { type AuthDeps, authRouter, createAuth, getSession } from '../../src/auth/index.ts';
import { platformAppHost } from '../../src/domain.ts';
import { post, sql, unique } from './support.ts';

export const appHost = (): string => platformAppHost('localhost');

type Notice = { email: string; notice: string; tenantId: string | null };
type Code = { email: string; code: string; kind?: string };

/** A browser's cookies for the sign-in routes: kept from each answer, sent with each request. */
export class Jar {
  readonly cookies = new Map<string, string>();
  take(res: Response): Response {
    for (const line of res.headers.getSetCookie()) {
      const [pair = '', ...attrs] = line.split(';');
      const at = pair.indexOf('=');
      const name = pair.slice(0, at).trim();
      const value = pair.slice(at + 1).trim();
      const expired = value === '' || attrs.some((a) => /^\s*max-age=0\s*$/i.test(a));
      if (expired) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return res;
  }
  header(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  /** The value of the first cookie whose name ends with `suffix`. */
  find(suffix: string): string | undefined {
    for (const [name, value] of this.cookies) if (name.endsWith(suffix)) return value;
    return undefined;
  }
}

/** The current TOTP code, and one that is surely wrong (outside the accepted window). */
export async function totpCodes(secret: Uint8Array): Promise<{ right: string; wrong: string }> {
  const otp = createOTP(secret, { digits: 6, period: 30 });
  const step = Math.floor(Date.now() / 30000);
  const near = new Set(await Promise.all([-2, -1, 0, 1, 2].map((d) => otp.hotp(step + d))));
  const wrong = ['000000', '111111', '222222', '333333'].find((c) => !near.has(c)) ?? '444444';
  return { right: await otp.totp(), wrong };
}

/**
 * A client instance where `password` and `totp` are built and on, with codes and notices kept.
 * Stubs `SIGNIN_METHODS`: the caller's `afterEach` unstubs it. `deps` add to the instance; `host` is
 * the address the browser is on.
 */
export function secondFactorSetup(deps: AuthDeps = {}, host: string = appHost()) {
  vi.stubEnv('SIGNIN_METHODS', 'password,totp');
  const codes: Code[] = [];
  const notices: Notice[] = [];
  const auth = createAuth({
    builtMethods: ['password', 'totp'],
    sendCode: async (m) => void codes.push(m),
    sendNotice: async (m) => void notices.push(m),
    ...deps,
  });
  const router = authRouter(auth);
  const lastCode = (email: string, kind = 'sign-in') =>
    codes.filter((c) => c.email === email && (c.kind ?? 'sign-in') === kind).at(-1)?.code;
  /** A POST through the router as the browser of `jar` sends it. */
  const send = async (
    jar: Jar,
    path: string,
    body: unknown,
    headers: Record<string, string> = {},
  ): Promise<Response> => {
    const req = post(host, path, body, jar.header());
    for (const [k, v] of Object.entries(headers)) req.headers.set(k, v);
    return jar.take(await router.fetch(req));
  };
  /** The emailed code's sign-in (the first step). */
  const signInByCode = async (jar: Jar, email: string, headers: Record<string, string> = {}) => {
    const sent = await send(jar, '/email-otp/send-verification-otp', { email, type: 'sign-in' });
    expect(sent.status).toBe(200);
    return send(jar, '/sign-in/email-otp', { email, otp: lastCode(email) }, headers);
  };
  /** Enables the authenticator in the jar's session and confirms it with a right code. */
  const enrol = async (jar: Jar) => {
    const enabled = await send(jar, '/two-factor/enable', {});
    expect(enabled.status).toBe(200);
    const body = (await enabled.json()) as { totpURI: string; backupCodes: string[] };
    const secret = base32.decode(
      new URL(body.totpURI).searchParams.get('secret') as string,
    ) as Uint8Array;
    const confirmed = await send(jar, '/two-factor/verify-totp', {
      code: (await totpCodes(secret)).right,
    });
    expect(confirmed.status).toBe(200);
    return { secret, backupCodes: body.backupCodes, confirmed };
  };
  /** A person who has an authenticator and, afterwards, no session at all. */
  const enrolledPerson = async (prefix: string) => {
    const email = `${unique(prefix)}@example.test`;
    const jar = new Jar();
    expect((await signInByCode(jar, email)).status).toBe(200);
    const enrolled = await enrol(jar);
    const userId = await userIdOf(email);
    await sql('delete from auth.session where user_id = $1::uuid', [userId]);
    return { email, userId, ...enrolled };
  };
  const sessionOf = (jar: Jar) =>
    getSession(new Request(`https://${appHost()}/`, { headers: { cookie: jar.header() } }), auth);
  return {
    auth,
    router,
    codes,
    notices,
    lastCode,
    send,
    signInByCode,
    enrol,
    enrolledPerson,
    sessionOf,
  };
}

export const userIdOf = async (email: string): Promise<string> => {
  const [row] = await sql('select id from auth."user" where email = $1', [email.toLowerCase()]);
  return String(row?.id);
};

/** The session rows of a person, oldest first. */
export const sessionRows = async (userId: string) =>
  (await sql(
    `select token, methods, authenticated_at, remember, pending, handoff_id, support_staff_id,
            tenant_id, host
       from auth.session where user_id = $1::uuid order by created_at, id`,
    [userId],
  )) as {
    token: string;
    methods: string[] | null;
    authenticated_at: Date | null;
    remember: boolean | null;
    pending: string | null;
    handoff_id: string | null;
    support_staff_id: string | null;
    tenant_id: string | null;
    host: string | null;
  }[];
