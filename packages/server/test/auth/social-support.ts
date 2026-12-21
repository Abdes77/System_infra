// Helpers of the Google and Microsoft tests (signin-social.test.ts and the `google` and `microsoft`
// rows of signin-takeover.test.ts, step T05S13): the stand-in identity provider of tools/idp-mock
// started in this process on a free port, a client instance with the release's own built list
// (`BUILT_METHODS`, which holds both providers since T05S13) and `google,microsoft,totp` switched
// on, the two override addresses pointed at the stand-in (`APP_ENV=test` allows them), and a
// browser that follows the provider's redirect: the start, the stand-in's authorize answer, then
// the callback through the router, every cookie kept in a jar. Nothing of the library is mocked.
// Env stubs: the caller's `afterEach` unstubs them.
import { expect, vi } from 'vitest';
import type { startIdpMock } from '../../../../tools/idp-mock/server.mjs';
import {
  AUTH_BASE_PATH,
  type AuthDeps,
  authRouter,
  type ClientAuth,
  createAuth,
  findOrCreateUser,
  getSession,
} from '../../src/auth/index.ts';
import { REMEMBER_HEADER } from '../../src/auth/signin-session.ts';
import { appHost, Jar } from './second-factor-support.ts';
import { sql } from './support.ts';

export { appHost, Jar };

export type Provider = 'google' | 'microsoft';
export type IdpMock = Awaited<ReturnType<typeof startIdpMock>>;

/** What the next authorize of a provider returns (`POST /control/next` of the stand-in). */
export interface Identity {
  sub: string;
  email: string;
  emailVerified?: boolean;
  verifiedPrimary?: string[];
  verifiedSecondary?: string[];
  tid?: string;
  fault?: 'audience' | 'issuer' | 'nonce' | 'signature' | 'expired';
}

export const CLIENT = {
  GOOGLE_CLIENT_ID: 'google-client-id',
  GOOGLE_CLIENT_SECRET: 'google-client-secret',
  MICROSOFT_CLIENT_ID: 'microsoft-client-id',
  MICROSOFT_CLIENT_SECRET: 'microsoft-client-secret',
} as const;

/** The platform's sign-in page, where a refused provider sign-in ends (`onAPIError.errorURL`). */
export const loginUrl = (): string => `https://${appHost()}/login`;

/** Sets what the stand-in's next authorize of `provider` returns. */
export async function nextIdentity(mock: IdpMock, provider: Provider, identity: Identity) {
  const res = await fetch(`${mock.url}/control/next`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider, ...identity }),
  });
  expect(res.status).toBe(200);
}

/** The JSON body of an answer, or null (read from a clone, so the answer stays readable). */
export async function bodyOf(res: Response): Promise<Record<string, unknown> | null> {
  const text = await res.clone().text();
  return text ? (JSON.parse(text) as Record<string, unknown>) : null;
}

/**
 * A client instance with the release's built list, `methods` switched on (default
 * `google,microsoft,totp`) and both providers pointed at the stand-in.
 */
export function socialSetup(mock: IdpMock, methods = 'google,microsoft,totp', deps: AuthDeps = {}) {
  vi.stubEnv('SIGNIN_METHODS', methods);
  vi.stubEnv('GOOGLE_OIDC_DISCOVERY_URL', `${mock.url}/google/.well-known/openid-configuration`);
  vi.stubEnv('MICROSOFT_AUTHORITY', `${mock.url}/microsoft`);
  for (const [name, value] of Object.entries(CLIENT)) vi.stubEnv(name, value);
  const auth = createAuth({
    sendCode: async () => {},
    sendNotice: async () => {},
    sendInvitation: async () => {},
    seatLimit: async () => 100,
    ...deps,
  });
  const router = authRouter(auth);

  /** `POST /sign-in/social` with `body` as the browser of `jar` sends it on `host`. */
  const start = async (
    jar: Jar,
    body: unknown,
    options: { remember?: boolean; host?: string } = {},
  ) => {
    const host = options.host ?? appHost();
    const headers: Record<string, string> = {
      origin: `https://${host}`,
      'content-type': 'application/json',
      cookie: jar.header(),
    };
    if (options.remember) headers[REMEMBER_HEADER] = '1';
    return jar.take(
      await router.fetch(
        new Request(`https://${host}${AUTH_BASE_PATH}/sign-in/social`, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
        }),
      ),
    );
  };

  /** The stand-in's answer to the authorize address: the callback address with code and state. */
  const authorize = async (url: string): Promise<URL> => {
    const answer = await fetch(url, { redirect: 'manual' });
    expect(answer.status).toBe(302);
    return new URL(answer.headers.get('location') as string);
  };

  /** A GET of the callback address as the browser of `jar` follows it (on `host`, if given). */
  const callback = async (jar: Jar, at: URL, host?: string) => {
    const url = new URL(at);
    if (host) url.host = host;
    return jar.take(await router.fetch(new Request(url, { headers: { cookie: jar.header() } })));
  };

  /**
   * A whole provider sign-in: `identity` set at the stand-in, the start (with the stay-signed-in
   * choice), the authorize answer and the callback. `location` is where the callback sends the
   * browser.
   */
  const signIn = async (
    jar: Jar,
    provider: Provider,
    identity: Identity | null,
    options: { remember?: boolean; callbackURL?: string } = {},
  ) => {
    if (identity) await nextIdentity(mock, provider, identity);
    const started = await start(
      jar,
      { provider, callbackURL: options.callbackURL ?? '/home' },
      { remember: options.remember ?? false },
    );
    expect(started.status, JSON.stringify(await bodyOf(started))).toBe(200);
    const at = await authorize(String((await bodyOf(started))?.url));
    const res = await callback(jar, at);
    return { started, at, callback: res, location: res.headers.get('location') };
  };

  const sessionOf = (jar: Jar, host = appHost()) =>
    getSession(new Request(`https://${host}/`, { headers: { cookie: jar.header() } }), auth);

  return { auth, router, start, authorize, callback, signIn, sessionOf };
}

/** The person with this address, or null. */
export async function personOf(email: string) {
  const [row] = await sql(
    `select id::text as id, email_verified, two_factor_enabled from auth."user" where email = $1`,
    [email.toLowerCase()],
  );
  return (row ?? null) as {
    id: string;
    email_verified: boolean;
    two_factor_enabled: boolean | null;
  } | null;
}

/** The accounts of a person (all columns that could hold a provider's token), oldest first. */
export const accountsOf = async (userId: string) =>
  (await sql(
    `select provider_id, account_id, access_token, refresh_token, id_token,
            access_token_expires_at, refresh_token_expires_at, scope, password
       from auth.account where user_id = $1::uuid order by created_at, id`,
    [userId],
  )) as Record<string, unknown>[];

/** The account rows of a provider subject id, whoever they belong to. */
export const accountsOfSubject = async (provider: Provider, subject: string) =>
  sql(
    'select user_id::text as user_id from auth.account where provider_id = $1 and account_id = $2',
    [provider, subject],
  );

/** The session rows of a person, oldest first. */
export const sessionsOfUser = async (userId: string) =>
  (await sql(
    `select token, methods, remember, tenant_id::text as tenant_id, pending
       from auth.session where user_id = $1::uuid order by created_at, id`,
    [userId],
  )) as {
    token: string;
    methods: string[] | null;
    remember: boolean | null;
    tenant_id: string | null;
    pending: string | null;
  }[];

/** A person with this address whose address is verified here (or not), without any session. */
export async function localPerson(email: string, verified: boolean, auth: ClientAuth) {
  const userId = await findOrCreateUser(email, auth);
  await sql('update auth."user" set email_verified = $2 where id = $1::uuid', [userId, verified]);
  return userId;
}

/** The cookie line of a session cookie in an answer, if any. */
export const sessionCookieOf = (res: Response): string | undefined =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0] as string)
    .find((c) => /session_token=[^;]+/.test(c));
