// The sixteen library facts L1 to L16 of docs/design/part-05.md section 9.1 (step T05S01), proved
// against scratch Better Auth 1.7.29 instances on the library's own memory adapter: no table, and of the
// product code only the adapter's naming rule (L1). Every instance is configured as design 4.2 says the client (or, for L16, the
// staff) instance will be. Nothing of the library is mocked: requests go through `auth.handler`,
// passkey responses come from the software authenticator of ./webauthn-fake.ts, and Google and
// Microsoft are stand-ins answering the library's own fetch calls (discovery, keys, token).
// A fact that does not hold is a passing test of the observed behaviour plus the precondition of
// its fallback, titled "(fails: fallback taken)". The results are in
// docs/research/sign-in-methods.md.
import { generateKeyPairSync, type KeyObject, randomBytes } from 'node:crypto';
import { passkey } from '@better-auth/passkey';
import { base32 } from '@better-auth/utils/base32';
import { createOTP } from '@better-auth/utils/otp';
import { newId } from '@erp/db/id';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { emailOTP, genericOAuth, twoFactor } from 'better-auth/plugins';
import { createRemoteJWKSet, jwtVerify, SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { snakeCase } from '../../src/auth/adapter.ts';
import { type CeremonyOverrides, SoftwareAuthenticator } from './webauthn-fake.ts';

// ---------- addresses and settings ----------

const DOMAIN = 'erp.test';
const APP_HOST = `app.${DOMAIN}`;
const APP = `https://${APP_HOST}`;
const TENANT_HOST = `acme.${DOMAIN}`;
const ADMIN_HOST = `admin.${DOMAIN}`;
const ADMIN = `https://${ADMIN_HOST}`;
const BASE_PATH = '/api/auth';
const SECRET = 'scratch-secret-of-the-library-facts-0123456789abcdef';
const DAY = 24 * 60 * 60;
const GOOGLE = 'https://accounts.google.stand-in.test';
const GOOGLE_CLIENT = 'google-client-id';
const MICROSOFT = 'https://login.microsoft.stand-in.test';
const MICROSOFT_CLIENT = 'microsoft-client-id';
const MS_TENANT = '3f2a9a52-0a7b-4f43-9a51-6c1f0b7c1d10';
const ERROR_URL = `${APP}/login`;

/** The token columns `auth_account_insert` will store as null (design 3.2). */
const TOKEN_COLUMNS = [
  'accessToken',
  'refreshToken',
  'idToken',
  'accessTokenExpiresAt',
  'refreshTokenExpiresAt',
  'scope',
] as const;

// ---------- the identity provider stand-ins ----------

type Claims = Record<string, unknown>;
type ClaimsOf = (nonce: string | undefined) => Claims;

/** An OpenID provider on one origin: discovery, keys and the token endpoint; never a browser page. */
class ProviderStandIn {
  readonly key = generateKeyPairSync('rsa', { modulusLength: 2048 });
  readonly foreign = generateKeyPairSync('rsa', { modulusLength: 2048 });
  readonly kid = `kid-${randomBytes(4).toString('hex')}`;
  private readonly codes = new Map<
    string,
    { nonce?: string; claims: ClaimsOf; foreign: boolean }
  >();

  constructor(
    readonly origin: string,
    private readonly paths: { discovery?: string; jwks: string; token: string },
    private readonly discovery: Claims = {},
  ) {}

  /** What the provider would do after the person signs in: a code for the callback. */
  issueCode(nonce: string | undefined, claims: ClaimsOf, foreign = false): string {
    const code = randomBytes(16).toString('hex');
    this.codes.set(code, { nonce, claims, foreign });
    return code;
  }

  private jwks(): Claims {
    const jwk = this.key.publicKey.export({ format: 'jwk' });
    return { keys: [{ ...jwk, kid: this.kid, alg: 'RS256', use: 'sig' }] };
  }

  private async idToken(claims: Claims, signer: KeyObject): Promise<string> {
    return new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: this.kid, typ: 'JWT' })
      .sign(signer);
  }

  async answer(request: Request, url: URL): Promise<Response> {
    if (this.paths.discovery && url.pathname === this.paths.discovery) {
      return Response.json(this.discovery);
    }
    if (url.pathname === this.paths.jwks) return Response.json(this.jwks());
    if (url.pathname === this.paths.token && request.method === 'POST') {
      const form = new URLSearchParams(await request.text());
      const grant = this.codes.get(form.get('code') ?? '');
      if (!grant) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      this.codes.delete(form.get('code') ?? '');
      const signer = grant.foreign ? this.foreign.privateKey : this.key.privateKey;
      return Response.json({
        access_token: `access-${randomBytes(8).toString('hex')}`,
        refresh_token: `refresh-${randomBytes(8).toString('hex')}`,
        token_type: 'Bearer',
        expires_in: 3600,
        scope: 'openid email profile',
        id_token: await this.idToken(grant.claims(grant.nonce), signer),
      });
    }
    return new Response('not found', { status: 404 });
  }
}

const google = new ProviderStandIn(
  GOOGLE,
  { discovery: '/.well-known/openid-configuration', jwks: '/certs', token: '/token' },
  {
    issuer: GOOGLE,
    authorization_endpoint: `${GOOGLE}/o/oauth2/v2/auth`,
    token_endpoint: `${GOOGLE}/token`,
    userinfo_endpoint: `${GOOGLE}/userinfo`,
    jwks_uri: `${GOOGLE}/certs`,
    response_types_supported: ['code'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['RS256'],
    scopes_supported: ['openid', 'email', 'profile'],
  },
);
const microsoft = new ProviderStandIn(MICROSOFT, {
  jwks: '/common/discovery/v2.0/keys',
  token: '/common/oauth2/v2.0/token',
});
const fetched: string[] = [];

/** The only network of this file: the two stand-ins. Anything else fails the request. */
async function standInFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  const url = new URL(request.url);
  fetched.push(`${request.method} ${url.origin}${url.pathname}`);
  const provider = [google, microsoft].find((p) => p.origin === url.origin);
  if (!provider) throw new TypeError(`no network in the library facts: ${url.href}`);
  return provider.answer(request, url);
}

const now = (): number => Math.floor(Date.now() / 1000);

function googleClaims(over: Claims = {}): ClaimsOf {
  return (nonce) => ({
    iss: GOOGLE,
    aud: GOOGLE_CLIENT,
    sub: 'google-subject-1',
    email: 'ada@example.org',
    email_verified: true,
    name: 'Ada',
    iat: now(),
    exp: now() + 3600,
    ...(nonce ? { nonce } : {}),
    ...over,
  });
}

function microsoftClaims(over: Claims = {}): ClaimsOf {
  return () => ({
    iss: `${MICROSOFT}/${MS_TENANT}/v2.0`,
    aud: MICROSOFT_CLIENT,
    tid: MS_TENANT,
    oid: 'microsoft-object-1',
    sub: 'microsoft-pairwise-1',
    email: 'grace@example.org',
    email_verified: true,
    name: 'Grace',
    iat: now(),
    exp: now() + 3600,
    ...over,
  });
}

// ---------- the scratch instances ----------

type MemoryDb = Record<string, Record<string, unknown>[]>;
const emptyDb = (): MemoryDb => ({
  user: [],
  session: [],
  account: [],
  verification: [],
  passkey: [],
  twoFactor: [],
});
interface AdapterCall {
  readonly route: string;
  readonly model: string;
  readonly operation: string;
  readonly key: string;
  /** The columns an update or increment writes. */
  readonly writes?: readonly string[];
}
interface HookSeen {
  readonly path: string | undefined;
  readonly params: Record<string, string> | undefined;
  readonly contextSessionId: string | undefined;
  readonly cookieToken: string | null;
  readonly data: Record<string, unknown>;
}
interface Where {
  field: string;
  operator?: string;
}

const OPERATIONS = new Set([
  'create',
  'findOne',
  'findMany',
  'count',
  'update',
  'updateMany',
  'delete',
  'deleteMany',
  'consumeOne',
  'incrementOne',
]);
const snake = (field: string): string => field.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
/** The column of a field as design 3.1 names it: snake case, `credentialID` mapped (see L1). */
const column = (field: string): string =>
  field === 'credentialID' ? 'credential_id' : snake(field);

/** The key of one adapter call: `id` for an insert, else every condition, `eq` left unnamed. */
function keyOf(
  operation: string,
  where: Where[] | undefined,
  join: Record<string, unknown> | undefined,
): string {
  const joined =
    join && Object.keys(join).length > 0 ? ` + join ${Object.keys(join).join(', ')}` : '';
  if (operation === 'create') return 'id';
  if (joined && where && where.length > 0) return `${keyOf(operation, where, undefined)}${joined}`;
  if (!where || where.length === 0) return '(none)';
  return where
    .map((w) => {
      const op = (w.operator ?? 'eq').toLowerCase();
      return op === 'eq' ? column(w.field) : `${column(w.field)} ${op}`;
    })
    .join(' & ');
}

interface Scratch {
  // biome-ignore lint/suspicious/noExplicitAny: each scratch instance has its own plugin set.
  readonly auth: any;
  readonly db: MemoryDb;
  readonly calls: AdapterCall[];
  readonly sessionCreates: HookSeen[];
  readonly userCreates: HookSeen[];
  /** Codes the email-code plugin would send, by `<type>:<address>`. */
  readonly codes: Map<string, string>;
  readonly sent: { email: string; type: string }[];
  /** The label adapter calls are recorded under: the route of the request in flight. */
  route: string;
  /** When set, `session.create.before` gives the session this expiry. */
  nextExpiresAt: Date | null;
}

/** The memory adapter, wrapped to record every call and to store account tokens as null. */
function recordingAdapter(db: MemoryDb, scratch: () => Scratch) {
  const base = memoryAdapter(db);
  // biome-ignore lint/suspicious/noExplicitAny: the adapter's methods take differently shaped inputs.
  const wrap = (adapter: any): any =>
    new Proxy(adapter, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);
        if (typeof value !== 'function') return value;
        if (prop === 'transaction') {
          return (cb: (trx: unknown) => Promise<unknown>) =>
            value.call(target, (trx: unknown) => cb(wrap(trx)));
        }
        if (typeof prop !== 'string' || !OPERATIONS.has(prop)) return value.bind(target);
        return (input: {
          model: string;
          where?: Where[];
          join?: Record<string, unknown>;
          data?: Record<string, unknown>;
          update?: Record<string, unknown>;
          increment?: Record<string, unknown>;
          set?: Record<string, unknown>;
        }) => {
          const s = scratch();
          const written = { ...input.update, ...input.increment, ...input.set };
          s.calls.push({
            route: s.route,
            model: input.model,
            operation: prop,
            key: keyOf(prop, input.where, input.join),
            ...(Object.keys(written).length > 0
              ? { writes: Object.keys(written).map(column).sort() }
              : {}),
          });
          if (prop === 'create' && input.model === 'account' && input.data) {
            const data = { ...input.data };
            for (const column of TOKEN_COLUMNS) data[column] = null;
            return value.call(target, { ...input, data });
          }
          return value.call(target, input);
        };
      },
    });
  return (options: Parameters<ReturnType<typeof memoryAdapter>>[0]) => wrap(base(options));
}

/** The method a session's route stands for (design 4.2), from the route the hook sees. */
function methodOf(path: string | undefined, params: Record<string, string> | undefined): string {
  if (path === '/sign-in/email-otp') return 'email-code';
  if (path === '/sign-in/email') return 'password';
  if (path === '/passkey/verify-authentication') return 'passkey';
  if (path?.startsWith('/callback/')) return params?.id ?? path.slice('/callback/'.length);
  if (path === '/two-factor/verify-totp') return 'totp';
  if (path === '/two-factor/verify-backup-code') return 'backup-code';
  return 'server';
}

// biome-ignore lint/suspicious/noExplicitAny: the hook context of the library is loosely typed.
type HookCtx = any;

async function seen(ctx: HookCtx, data: Record<string, unknown>): Promise<HookSeen> {
  let cookieToken: string | null = null;
  if (ctx?.getSignedCookie && ctx.context?.authCookies) {
    cookieToken =
      (await ctx.getSignedCookie(ctx.context.authCookies.sessionToken.name, ctx.context.secret)) ||
      null;
  }
  return {
    path: ctx?.path,
    params: ctx?.params,
    contextSessionId: ctx?.context?.session?.session?.id,
    cookieToken,
    data,
  };
}

/** The two-factor plugin with its challenge also after the email-code sign-in (as the staff's). */
function twoFactorAfterEmailCode() {
  const plugin = twoFactor({ issuer: 'ERP', allowPasswordless: true });
  const after = plugin.hooks.after.map((hook) => ({
    ...hook,
    matcher: (context: { path?: string }) =>
      context.path === '/sign-in/email-otp' || hook.matcher(context as never),
  }));
  return { ...plugin, hooks: { ...plugin.hooks, after } };
}

/** Google through `genericOAuth`, as design 2.13 configures it. */
const googleProvider = {
  providerId: 'google',
  discoveryUrl: `${GOOGLE}/.well-known/openid-configuration`,
  clientId: GOOGLE_CLIENT,
  clientSecret: 'google-client-secret',
  scopes: ['openid', 'email', 'profile'],
  requireIdTokenVerification: true,
};

/** Microsoft through `genericOAuth` with fixed addresses: the fallback of L10. */
function microsoftGenericProvider() {
  const keys = createRemoteJWKSet(new URL(`${MICROSOFT}/common/discovery/v2.0/keys`));
  return {
    providerId: 'microsoft',
    clientId: MICROSOFT_CLIENT,
    clientSecret: 'microsoft-client-secret',
    authorizationUrl: `${MICROSOFT}/common/oauth2/v2.0/authorize`,
    tokenUrl: `${MICROSOFT}/common/oauth2/v2.0/token`,
    scopes: ['openid', 'profile', 'email'],
    // Our own: the signature, the audience, and the issuer of the token's own `tid`.
    async getUserInfo(tokens: { idToken?: string }) {
      if (!tokens.idToken) return null;
      try {
        const { payload } = await jwtVerify(tokens.idToken, keys, {
          audience: MICROSOFT_CLIENT,
          algorithms: ['RS256'],
        });
        const tid = payload.tid;
        if (typeof tid !== 'string' || payload.iss !== `${MICROSOFT}/${tid}/v2.0`) return null;
        if (typeof payload.oid !== 'string') return null;
        const email = typeof payload.email === 'string' ? payload.email : undefined;
        return {
          id: payload.oid,
          email,
          // Rule 1 of design 2.13, as the built-in provider reads it.
          emailVerified:
            payload.email_verified !== undefined
              ? payload.email_verified === true
              : email !== undefined &&
                [payload.verified_primary_email, payload.verified_secondary_email].some(
                  (list) => Array.isArray(list) && list.includes(email),
                ),
          name: typeof payload.name === 'string' ? payload.name : '',
        };
      } catch {
        return null;
      }
    },
  };
}

interface ScratchOptions {
  /** Leave session refresh on (the contrast of L13). */
  readonly refresh?: boolean;
  /** Microsoft as the built-in provider (default) or through genericOAuth (the L10 fallback). */
  readonly microsoft?: 'built-in' | 'generic';
}

/** A client-shaped instance (design 4.2) on the memory adapter. */
function clientInstance(options: ScratchOptions = {}): Scratch {
  const db: MemoryDb = emptyDb();
  const scratch: Scratch = {
    auth: undefined,
    db,
    calls: [],
    sessionCreates: [],
    userCreates: [],
    codes: new Map(),
    sent: [],
    route: 'setup',
    nextExpiresAt: null,
  };
  const auth = betterAuth({
    appName: 'ERP',
    secret: SECRET,
    basePath: BASE_PATH,
    baseURL: { allowedHosts: ['*'], protocol: 'auto', fallback: APP },
    trustedOrigins: (request) => (request ? [new URL(request.url).origin] : []),
    database: recordingAdapter(db, () => scratch),
    telemetry: { enabled: false },
    logger: { disabled: true },
    rateLimit: { enabled: false },
    // As today's instance: expired rows are swept by our own function, not the library.
    verification: { disableCleanup: true },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
    },
    account: { accountLinking: { enabled: true }, updateAccountOnSignIn: false },
    session: {
      expiresIn: 90 * DAY,
      disableSessionRefresh: !options.refresh,
      freshAge: 900,
      additionalFields: {
        methods: { type: 'string[]', required: false, input: false },
        authenticatedAt: { type: 'date', required: false, input: false },
        remember: { type: 'boolean', required: false, input: false },
        idleSeconds: { type: 'number', required: false, input: false },
        absoluteExpiresAt: { type: 'date', required: false, input: false },
        pending: { type: 'string', required: false, input: false },
      },
    },
    advanced: { cookiePrefix: 'erp', database: { generateId: () => newId() } },
    onAPIError: { errorURL: ERROR_URL },
    databaseHooks: {
      session: {
        create: {
          before: async (session, ctx) => {
            const hook = await seen(ctx, session as Record<string, unknown>);
            scratch.sessionCreates.push(hook);
            const at = new Date();
            return {
              data: {
                ...session,
                methods: [methodOf(hook.path, hook.params)],
                authenticatedAt: at,
                remember: true,
                idleSeconds: 30 * DAY,
                absoluteExpiresAt: new Date(at.getTime() + 90 * DAY * 1000),
                pending: null,
                ...(scratch.nextExpiresAt ? { expiresAt: scratch.nextExpiresAt } : {}),
              },
            };
          },
        },
      },
      user: {
        create: {
          // Rule 1 of design 2.13: no person from an address the provider did not verify.
          before: async (user, ctx) => {
            const hook = await seen(ctx, user as Record<string, unknown>);
            scratch.userCreates.push(hook);
            if (hook.path?.startsWith('/callback/') && user.emailVerified !== true) {
              throw new APIError('FORBIDDEN', {
                message: 'the provider did not verify this address',
                code: 'PROVIDER_EMAIL_NOT_VERIFIED',
              });
            }
          },
        },
      },
    },
    ...(options.microsoft === 'generic'
      ? {}
      : {
          socialProviders: {
            microsoft: {
              clientId: MICROSOFT_CLIENT,
              clientSecret: 'microsoft-client-secret',
              tenantId: 'common',
              authority: MICROSOFT,
              disableProfilePhoto: true,
              disableDefaultScope: true,
              scope: ['openid', 'profile', 'email'],
            },
          },
        }),
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: 600,
        storeOTP: 'hashed',
        disableSignUp: false,
        async sendVerificationOTP({ email, otp, type }) {
          scratch.codes.set(`${type}:${email}`, otp);
          scratch.sent.push({ email, type });
        },
      }),
      twoFactorAfterEmailCode(),
      passkey({
        rpID: APP_HOST,
        rpName: 'ERP',
        origin: APP,
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      }),
      genericOAuth({
        config:
          options.microsoft === 'generic'
            ? [googleProvider, microsoftGenericProvider()]
            : [googleProvider],
      }),
    ],
  });
  (scratch as { auth: unknown }).auth = auth;
  return scratch;
}

/** A staff-shaped instance (design 2.14) with the after-hook of L16 writing the mark. */
function staffInstance(): Scratch {
  const db: MemoryDb = emptyDb();
  const scratch: Scratch = {
    auth: undefined,
    db,
    calls: [],
    sessionCreates: [],
    userCreates: [],
    codes: new Map(),
    sent: [],
    route: 'setup',
    nextExpiresAt: null,
  };
  const auth = betterAuth({
    appName: 'ERP admin',
    secret: SECRET,
    basePath: '/api/admin/auth',
    baseURL: { allowedHosts: ['*'], protocol: 'auto', fallback: ADMIN },
    trustedOrigins: (request) => (request ? [new URL(request.url).origin] : []),
    database: recordingAdapter(db, () => scratch),
    telemetry: { enabled: false },
    logger: { disabled: true },
    rateLimit: { enabled: false },
    emailAndPassword: { enabled: false },
    session: { expiresIn: 12 * 60 * 60, disableSessionRefresh: true, freshAge: 900 },
    advanced: { cookiePrefix: 'erp_admin', database: { generateId: () => newId() } },
    hooks: {
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/passkey/verify-authentication') return;
        const created = ctx.context.newSession?.session;
        if (!created) return;
        await ctx.context.internalAdapter.createVerificationValue({
          identifier: `staff-second-factor-${created.id}`,
          value: created.userId,
          expiresAt: new Date(created.expiresAt),
        });
      }),
    },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: 600,
        storeOTP: 'hashed',
        disableSignUp: true,
        async sendVerificationOTP({ email, otp, type }) {
          scratch.codes.set(`${type}:${email}`, otp);
        },
      }),
      twoFactorAfterEmailCode(),
      passkey({
        rpID: ADMIN_HOST,
        rpName: 'ERP admin',
        origin: ADMIN,
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      }),
    ],
  });
  (scratch as { auth: unknown }).auth = auth;
  return scratch;
}

// ---------- a browser with a cookie jar ----------

interface Answer {
  readonly status: number;
  // biome-ignore lint/suspicious/noExplicitAny: JSON answers of many shapes.
  readonly body: any;
  readonly location: string | null;
  /** Cookies this answer set (value '' when it expired one). */
  readonly setCookies: Map<string, string>;
}

class Browser {
  readonly jar = new Map<string, string>();
  constructor(
    private readonly scratch: Scratch,
    readonly host: string = APP_HOST,
    private readonly basePath: string = BASE_PATH,
  ) {}

  async send(method: string, path: string, body?: unknown, note?: string): Promise<Answer> {
    this.scratch.route = `${method} ${path.split('?')[0]}${note ? ` (${note})` : ''}`;
    const headers = new Headers({
      origin: `https://${this.host}`,
      'x-forwarded-for': '203.0.113.7',
      'user-agent': 'library-facts',
    });
    if (body !== undefined) headers.set('content-type', 'application/json');
    if (this.jar.size > 0) {
      headers.set('cookie', [...this.jar].map(([name, value]) => `${name}=${value}`).join('; '));
    }
    const response: Response = await this.scratch.auth.handler(
      new Request(`https://${this.host}${this.basePath}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'manual',
      }),
    );
    const setCookies = new Map<string, string>();
    for (const line of response.headers.getSetCookie()) {
      const [pair, ...attributes] = line.split(';');
      const at = pair.indexOf('=');
      const name = pair.slice(0, at).trim();
      const value = pair.slice(at + 1).trim();
      const expired = value === '' || attributes.some((a) => /^\s*max-age=0\s*$/i.test(a));
      setCookies.set(name, expired ? '' : value);
      if (expired) this.jar.delete(name);
      else this.jar.set(name, value);
    }
    const text = await response.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }
    return {
      status: response.status,
      body: parsed,
      location: response.headers.get('location'),
      setCookies,
    };
  }

  cookie(suffix: string): string | undefined {
    for (const [name, value] of this.jar) if (name.endsWith(suffix)) return value;
    return undefined;
  }
}

const sessionCookieOf = (answer: Answer): string | undefined => {
  for (const [name, value] of answer.setCookies) if (name.endsWith('.session_token')) return value;
  return undefined;
};

// ---------- flows ----------

// biome-ignore lint/suspicious/noExplicitAny: the library's context is typed per instance.
const contextOf = async (s: Scratch): Promise<any> => s.auth.$context;

async function seedUser(
  s: Scratch,
  email: string,
  options: { verified?: boolean; password?: string } = {},
): Promise<{ id: string; email: string }> {
  s.route = 'seed';
  const ctx = await contextOf(s);
  const user = await ctx.internalAdapter.createUser({
    email,
    name: '',
    emailVerified: options.verified ?? true,
  });
  if (options.password) {
    await ctx.internalAdapter.linkAccount({
      userId: user.id,
      providerId: 'credential',
      accountId: user.id,
      password: await ctx.password.hash(options.password),
    });
  }
  return user;
}

async function signInByCode(s: Scratch, b: Browser, email: string, note?: string) {
  await b.send('POST', '/email-otp/send-verification-otp', { email, type: 'sign-in' });
  const otp = s.codes.get(`sign-in:${email}`);
  return b.send('POST', '/sign-in/email-otp', { email, otp }, note);
}

/** The current TOTP code, and one that is surely wrong (outside the accepted window). */
async function totpCodes(secret: Uint8Array): Promise<{ right: string; wrong: string }> {
  const otp = createOTP(secret, { digits: 6, period: 30 });
  const step = Math.floor(Date.now() / 30000);
  const near = new Set(await Promise.all([-2, -1, 0, 1, 2].map((d) => otp.hotp(step + d))));
  const wrong = ['000000', '111111', '222222', '333333'].find((c) => !near.has(c)) ?? '444444';
  return { right: await otp.totp(), wrong };
}

/** Enables the authenticator in the browser's session and confirms it with a right code. */
async function enrolAuthenticator(b: Browser) {
  const enabled = await b.send('POST', '/two-factor/enable', {});
  expect(enabled.status).toBe(200);
  const secret = base32.decode(
    new URL(enabled.body.totpURI).searchParams.get('secret') as string,
  ) as Uint8Array;
  const confirmed = await b.send(
    'POST',
    '/two-factor/verify-totp',
    { code: (await totpCodes(secret)).right },
    'enrolment',
  );
  expect(confirmed.status).toBe(200);
  return { secret, backupCodes: enabled.body.backupCodes as string[], confirmed };
}

async function registerPasskey(
  b: Browser,
  authenticator: SoftwareAuthenticator,
  o?: CeremonyOverrides,
) {
  const options = await b.send('GET', '/passkey/generate-register-options');
  expect(options.status).toBe(200);
  return b.send('POST', '/passkey/verify-registration', {
    response: authenticator.register(options.body, o),
    name: 'laptop',
  });
}

async function passkeySignIn(
  b: Browser,
  authenticator: SoftwareAuthenticator,
  o?: CeremonyOverrides,
) {
  const options = await b.send('GET', '/passkey/generate-authenticate-options');
  expect(options.status).toBe(200);
  return b.send('POST', '/passkey/verify-authentication', {
    response: authenticator.authenticate(options.body, o),
  });
}

/** Starts a provider sign-in, lets the stand-in issue a code, and follows the callback. */
async function providerSignIn(
  b: Browser,
  provider: 'google' | 'microsoft',
  claims: ClaimsOf,
  options: { foreignKey?: boolean; nonce?: string } = {},
): Promise<{ start: Answer; callback: Answer; authorize: URL }> {
  const start = await b.send('POST', '/sign-in/social', { provider, callbackURL: '/home' });
  expect(start.status).toBe(200);
  const authorize = new URL(start.body.url);
  const standIn = provider === 'google' ? google : microsoft;
  const nonce = options.nonce ?? authorize.searchParams.get('nonce') ?? undefined;
  const code = standIn.issueCode(nonce, claims, options.foreignKey);
  const state = authorize.searchParams.get('state') ?? '';
  const callback = await b.send(
    'GET',
    `/callback/${provider}?code=${code}&state=${encodeURIComponent(state)}`,
  );
  return { start, callback, authorize };
}

const rows = (s: Scratch, model: string): Record<string, unknown>[] => s.db[model] ?? [];
const sessionsOf = (s: Scratch, userId: string) =>
  rows(s, 'session').filter((r) => r.userId === userId);

/** Every (model, operation, key) recorded under each route label, sorted and de-duplicated. */
function callsByRoute(calls: AdapterCall[]): Record<string, string[]> {
  const out: Record<string, Set<string>> = {};
  for (const c of calls) {
    if (c.route === 'seed' || c.route === 'setup') continue;
    out[c.route] ??= new Set();
    out[c.route].add(`${c.model} ${c.operation} ${c.key}`);
  }
  return Object.fromEntries(
    Object.entries(out)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([route, set]) => [route, [...set].sort()]),
  );
}

/** The columns each (model, operation) of the routes writes, sorted and de-duplicated. */
function writesOf(calls: AdapterCall[]): Record<string, string[]> {
  const out: Record<string, Set<string>> = {};
  for (const c of calls) {
    if (!c.writes || c.route === 'seed' || c.route === 'setup') continue;
    out[`${c.model} ${c.operation}`] ??= new Set();
    for (const w of c.writes) out[`${c.model} ${c.operation}`].add(w);
  }
  return Object.fromEntries(
    Object.entries(out)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, set]) => [k, [...set].sort()]),
  );
}

// ---------- the facts ----------

beforeAll(() => {
  vi.stubGlobal('fetch', standInFetch);
});
// Undone after the last case, so the file can share its worker with other files.
afterAll(() => {
  vi.unstubAllGlobals();
});

describe('library facts L1 to L16 (docs/design/part-05.md section 9.1)', () => {
  it('L1: @better-auth/passkey 1.7.29 loads with the installed library; its routes and fields are those of design 3.1 and 4.4', async () => {
    const plugin = passkey({ rpID: APP_HOST, origin: APP });
    expect(plugin.id).toBe('passkey');
    expect(plugin.version).toBe('1.7.29');
    // The two-factor plugin carries the installed library's own version.
    expect(twoFactor().version).toBe('1.7.29');

    const own = Object.values(plugin.endpoints)
      .map((e) => `${e.options.method} ${e.path}`)
      .sort();
    expect(own).toEqual([
      'GET /passkey/generate-authenticate-options',
      'GET /passkey/generate-register-options',
      'GET /passkey/list-user-passkeys',
      'POST /passkey/delete-passkey',
      'POST /passkey/update-passkey',
      'POST /passkey/verify-authentication',
      'POST /passkey/verify-registration',
    ]);

    // Fields of the library's schema against the columns of design 3.1. The product's adapter
    // names a column by the snake case of the field (`snakeCase` of src/auth/adapter.ts, the same
    // rule as `snake` here), which turns `credentialID` into `credential_i_d`; the plugin's own
    // `schema` option maps that one field to `credential_id`.
    expect(snakeCase('credentialID')).toBe('credential_i_d');
    for (const field of ['userId', 'publicKey', 'deviceType', 'backedUp', 'createdAt']) {
      expect(snake(field)).toBe(snakeCase(field));
    }
    const mapped = passkey({
      rpID: APP_HOST,
      origin: APP,
      schema: { passkey: { fields: { credentialID: 'credential_id' } } },
    });
    const passkeyFields = Object.entries(
      mapped.schema.passkey.fields as Record<string, { fieldName?: string }>,
    )
      .map(([field, spec]) => spec.fieldName ?? snake(field))
      .sort();
    expect(passkeyFields).toEqual(
      [
        'name',
        'public_key',
        'user_id',
        'credential_id',
        'counter',
        'device_type',
        'backed_up',
        'transports',
        'created_at',
        'aaguid',
      ].sort(),
    );
    expect(Object.keys(plugin.schema.passkey.fields).sort()).toEqual(
      Object.keys(mapped.schema.passkey.fields).sort(),
    );
    const twoFactorSchema = twoFactor().schema;
    expect(Object.keys(twoFactorSchema.twoFactor.fields).map(snake).sort()).toEqual(
      [
        'secret',
        'backup_codes',
        'user_id',
        'verified',
        'failed_verification_count',
        'locked_until',
      ].sort(),
    );
    expect(Object.keys(twoFactorSchema.user.fields).map(snake)).toEqual(['two_factor_enabled']);

    // Every route design 4.4 allows or names as blocked exists on a client-shaped instance.
    const s = clientInstance();
    const routes = new Set<string>();
    for (const endpoint of Object.values(s.auth.api) as {
      path?: string;
      options?: { method?: string | string[] };
    }[]) {
      if (!endpoint.path || !endpoint.options?.method) continue;
      const methods = [endpoint.options.method].flat();
      for (const m of methods) routes.add(`${m === '*' ? 'ANY' : m} ${endpoint.path}`);
    }
    const allowed = [
      'POST /email-otp/send-verification-otp',
      'POST /sign-in/email-otp',
      'GET /get-session',
      'POST /sign-out',
      'POST /sign-in/email',
      'POST /email-otp/request-password-reset',
      'POST /email-otp/reset-password',
      'POST /two-factor/enable',
      'POST /two-factor/verify-totp',
      'POST /two-factor/verify-backup-code',
      'POST /two-factor/disable',
      'POST /two-factor/generate-backup-codes',
      'GET /passkey/generate-authenticate-options',
      'POST /passkey/verify-authentication',
      'GET /passkey/generate-register-options',
      'POST /passkey/verify-registration',
      'POST /passkey/delete-passkey',
      'POST /sign-in/social',
      'GET /callback/:id',
    ];
    const blocked = [
      'POST /callback/:id',
      'GET /error',
      'POST /sign-up/email',
      'POST /change-password',
      'GET /list-sessions',
      'POST /revoke-session',
      'POST /link-social',
      'POST /unlink-account',
      'GET /passkey/list-user-passkeys',
      'POST /passkey/update-passkey',
      'POST /two-factor/send-otp',
      'POST /two-factor/verify-otp',
      'POST /two-factor/get-totp-uri',
    ];
    expect([...allowed, ...blocked].filter((r) => !routes.has(r))).toEqual([]);
    // The instance is usable with the plugin: registration options come from its route.
    const ctx = await contextOf(s);
    expect(ctx.options.plugins.map((p: { id: string }) => p.id)).toContain('passkey');
  });

  it('L2: with rpID and origin set, a response for another origin or rpID is refused although any host is allowed', async () => {
    const s = clientInstance();
    const user = await seedUser(s, 'l2@example.org');
    const b = new Browser(s);
    expect((await signInByCode(s, b, user.email)).status).toBe(200);
    const key = new SoftwareAuthenticator({ origin: APP, rpID: APP_HOST });

    // Registration for another origin or another rpID is refused; nothing is stored.
    const foreignOrigin = await registerPasskey(b, key, { origin: `https://${TENANT_HOST}` });
    expect(foreignOrigin.status).toBe(400);
    const foreignRp = await registerPasskey(b, key, { rpID: TENANT_HOST });
    expect(foreignRp.status).toBe(400);
    expect(rows(s, 'passkey')).toHaveLength(0);
    // The right origin and rpID register it.
    expect((await registerPasskey(b, key)).status).toBe(200);
    expect(rows(s, 'passkey')).toHaveLength(1);

    const sessionsBefore = rows(s, 'session').length;
    // A tenant host (allowed by `allowedHosts: ['*']`) posting a response made for its own origin.
    const onTenant = new Browser(s, TENANT_HOST);
    const tenantOrigin = await passkeySignIn(onTenant, key, {
      origin: `https://${TENANT_HOST}`,
      rpID: TENANT_HOST,
    });
    expect(tenantOrigin.status).toBe(400);
    expect(sessionCookieOf(tenantOrigin)).toBeUndefined();
    // On the platform host: another origin, then another rpID.
    const fresh = new Browser(s);
    const otherOrigin = await passkeySignIn(fresh, key, { origin: 'https://evil.example' });
    expect(otherOrigin.status).toBe(400);
    const otherRp = await passkeySignIn(fresh, key, { rpID: DOMAIN });
    expect(otherRp.status).toBe(400);
    expect(rows(s, 'session').length).toBe(sessionsBefore);
    // The right one signs in.
    const good = await passkeySignIn(fresh, key);
    expect(good.status).toBe(200);
    expect(sessionCookieOf(good)).toBeTruthy();
  });

  it("L3: userVerification 'required' is enforced when a registration and a sign-in are verified", async () => {
    const s = clientInstance();
    const user = await seedUser(s, 'l3@example.org');
    const b = new Browser(s);
    await signInByCode(s, b, user.email);
    const key = new SoftwareAuthenticator({ origin: APP, rpID: APP_HOST });

    const unverifiedRegistration = await registerPasskey(b, key, { userVerified: false });
    expect(unverifiedRegistration.status).toBe(400);
    expect(rows(s, 'passkey')).toHaveLength(0);
    expect((await registerPasskey(b, key)).status).toBe(200);

    const fresh = new Browser(s);
    const unverifiedSignIn = await passkeySignIn(fresh, key, { userVerified: false });
    expect(unverifiedSignIn.status).toBe(400);
    expect(sessionCookieOf(unverifiedSignIn)).toBeUndefined();
    expect((await passkeySignIn(fresh, key)).status).toBe(200);
  });

  it('L4: the two-factor challenge fires after /sign-in/email-otp with the widened matcher; no session row or cookie exists before the code; failures are counted per challenge and per account', async () => {
    const s = clientInstance();
    const user = await seedUser(s, 'l4@example.org');
    const first = new Browser(s);
    await signInByCode(s, first, user.email);
    const { secret } = await enrolAuthenticator(first);
    for (const row of [...rows(s, 'session')]) {
      await (await contextOf(s)).internalAdapter.deleteSession(row.token);
    }

    // The emailed code alone: a challenge, no session row, the session cookie expired.
    const b = new Browser(s);
    const createsBefore = s.sessionCreates.length;
    const challenged = await signInByCode(s, b, user.email);
    expect(challenged.status).toBe(200);
    expect(challenged.body).toMatchObject({ twoFactorRedirect: true, twoFactorMethods: ['totp'] });
    expect(sessionsOf(s, user.id)).toHaveLength(0);
    expect(sessionCookieOf(challenged)).toBe('');
    expect(b.cookie('.session_token')).toBeUndefined();
    expect(b.cookie('.two_factor')).toBeTruthy();
    // The library made a session for the first factor and deleted it inside the same request.
    expect(s.sessionCreates.slice(createsBefore).map((h) => h.path)).toEqual([
      '/sign-in/email-otp',
    ]);

    // Per challenge: five wrong codes, then even the right code is refused.
    const { right, wrong } = await totpCodes(secret);
    for (let i = 0; i < 5; i++) {
      expect((await b.send('POST', '/two-factor/verify-totp', { code: wrong })).status).toBe(401);
    }
    const spent = await b.send('POST', '/two-factor/verify-totp', { code: right });
    expect(spent.status).toBe(400);
    expect(spent.body.code).toBe('TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE');
    expect(sessionsOf(s, user.id)).toHaveLength(0);
    const row = () =>
      rows(s, 'twoFactor').find((r) => r.userId === user.id) as Record<string, unknown>;
    expect(row().failedVerificationCount).toBe(5);

    // Per account: five more wrong codes in a new challenge make ten, and lock it for 15 minutes.
    const again = new Browser(s);
    expect((await signInByCode(s, again, user.email)).body.twoFactorRedirect).toBe(true);
    for (let i = 0; i < 5; i++) {
      expect((await again.send('POST', '/two-factor/verify-totp', { code: wrong })).status).toBe(
        401,
      );
    }
    expect(row().failedVerificationCount).toBe(10);
    const lockedUntil = new Date(row().lockedUntil as Date).getTime();
    expect(lockedUntil - Date.now()).toBeGreaterThan(14 * 60 * 1000);
    expect(lockedUntil - Date.now()).toBeLessThanOrEqual(15 * 60 * 1000);
    const third = new Browser(s);
    await signInByCode(s, third, user.email);
    const locked = await third.send('POST', '/two-factor/verify-totp', {
      code: (await totpCodes(secret)).right,
    });
    expect(locked.status).toBe(429);
    expect(locked.body.code).toBe('ACCOUNT_TEMPORARILY_LOCKED');
    expect(sessionsOf(s, user.id)).toHaveLength(0);
  });

  it('L5: allowPasswordless lets a person without a password enable and disable the authenticator', async () => {
    const s = clientInstance();
    const user = await seedUser(s, 'l5@example.org');
    const b = new Browser(s);
    await signInByCode(s, b, user.email);
    expect(rows(s, 'account').filter((a) => a.userId === user.id)).toHaveLength(0);

    await enrolAuthenticator(b);
    const enrolled = rows(s, 'user').find((u) => u.id === user.id);
    expect(enrolled?.twoFactorEnabled).toBe(true);

    const disabled = await b.send('POST', '/two-factor/disable', {});
    expect(disabled.status).toBe(200);
    expect(rows(s, 'user').find((u) => u.id === user.id)?.twoFactorEnabled).toBe(false);
    expect(rows(s, 'twoFactor').filter((r) => r.userId === user.id)).toHaveLength(0);
  });

  it('L6: during enrolment, session.create.before sees the route and the old session', async () => {
    const s = clientInstance();
    const user = await seedUser(s, 'l6@example.org');
    const b = new Browser(s);
    await signInByCode(s, b, user.email);
    const old = sessionsOf(s, user.id)[0] as Record<string, unknown>;
    const before = s.sessionCreates.length;
    await enrolAuthenticator(b);

    const enrolment = s.sessionCreates.slice(before);
    expect(enrolment).toHaveLength(1);
    const hook = enrolment[0] as HookSeen;
    expect(hook.path).toBe('/two-factor/verify-totp');
    expect(hook.contextSessionId).toBe(old.id);
    expect(hook.cookieToken).toBe(old.token);
    // The new row is built from the old one: its first sign-in time and its own fields go along.
    expect(new Date(hook.data.createdAt as Date).getTime()).toBe(
      new Date(old.createdAt as Date).getTime(),
    );
    expect(hook.data.methods).toEqual(old.methods);
    // The old session is gone, the new one carries the method of the route.
    const current = sessionsOf(s, user.id);
    expect(current).toHaveLength(1);
    expect(current[0]?.id).not.toBe(old.id);
    expect(current[0]?.methods).toEqual(['totp']);
  });

  it('L7: /sign-in/email gives the same status and body for a wrong password, an unknown address and no password; disableSignUp refuses sign-up', async () => {
    const s = clientInstance();
    const password = 'correct horse battery staple';
    const withPassword = await seedUser(s, 'l7-password@example.org', { password });
    const without = await seedUser(s, 'l7-code-only@example.org');
    const b = new Browser(s);

    const wrong = await b.send('POST', '/sign-in/email', {
      email: withPassword.email,
      password: 'not the password at all',
    });
    const unknown = await b.send('POST', '/sign-in/email', {
      email: 'l7-nobody@example.org',
      password: 'not the password at all',
    });
    const none = await b.send('POST', '/sign-in/email', {
      email: without.email,
      password: 'not the password at all',
    });
    expect(wrong.status).toBe(401);
    expect([unknown.status, none.status]).toEqual([wrong.status, wrong.status]);
    expect(unknown.body).toEqual(wrong.body);
    expect(none.body).toEqual(wrong.body);
    expect(rows(s, 'session')).toHaveLength(0);
    // The right password signs in (the contrast).
    expect(
      (await b.send('POST', '/sign-in/email', { email: withPassword.email, password })).status,
    ).toBe(200);

    const users = rows(s, 'user').length;
    const signUp = await new Browser(s).send('POST', '/sign-up/email', {
      email: 'l7-new@example.org',
      password,
      name: 'New',
    });
    expect(signUp.status).toBe(400);
    expect(signUp.body.code).toBe('EMAIL_PASSWORD_SIGN_UP_DISABLED');
    expect(rows(s, 'user').length).toBe(users);
  });

  it('L8: request-password-reset answers the same for an unknown address and sends nothing; reset-password creates the credential account, marks the address verified and ends the sessions', async () => {
    const s = clientInstance();
    const user = await seedUser(s, 'l8@example.org', { verified: false });
    const ctx = await contextOf(s);
    s.route = 'seed';
    await ctx.internalAdapter.createSession(user.id);
    await ctx.internalAdapter.createSession(user.id);
    expect(sessionsOf(s, user.id)).toHaveLength(2);
    const b = new Browser(s);

    const unknown = await b.send('POST', '/email-otp/request-password-reset', {
      email: 'l8-nobody@example.org',
    });
    const known = await b.send('POST', '/email-otp/request-password-reset', { email: user.email });
    expect(unknown.status).toBe(200);
    expect(unknown.body).toEqual(known.body);
    expect(s.sent).toEqual([{ email: user.email, type: 'forget-password' }]);

    const password = 'a long enough new password';
    const reset = await b.send('POST', '/email-otp/reset-password', {
      email: user.email,
      otp: s.codes.get(`forget-password:${user.email}`),
      password,
    });
    expect(reset.status).toBe(200);
    const credential = rows(s, 'account').find(
      (a) => a.userId === user.id && a.providerId === 'credential',
    );
    expect(credential?.accountId).toBe(user.id);
    expect(typeof credential?.password).toBe('string');
    expect(rows(s, 'user').find((u) => u.id === user.id)?.emailVerified).toBe(true);
    expect(sessionsOf(s, user.id)).toHaveLength(0);
    // The password now signs in.
    expect((await b.send('POST', '/sign-in/email', { email: user.email, password })).status).toBe(
      200,
    );
  });

  it('L9: genericOAuth with id google and a discovery address runs through /sign-in/social and /callback/google and refuses a wrong signature, issuer, audience, nonce or expiry', async () => {
    const s = clientInstance();
    const b = new Browser(s);
    const good = await providerSignIn(b, 'google', googleClaims({ sub: 'l9-subject' }));
    expect(good.authorize.origin + good.authorize.pathname).toBe(`${GOOGLE}/o/oauth2/v2/auth`);
    expect(good.authorize.searchParams.get('redirect_uri')).toBe(
      `${APP}${BASE_PATH}/callback/google`,
    );
    expect(good.authorize.searchParams.get('nonce')).toBeTruthy();
    expect(good.authorize.searchParams.get('scope')?.split(' ').sort()).toEqual([
      'email',
      'openid',
      'profile',
    ]);
    expect(good.callback.status).toBe(302);
    expect(good.callback.location).toBe('/home');
    expect(sessionCookieOf(good.callback)).toBeTruthy();
    const people = rows(s, 'user').length;
    const sessions = rows(s, 'session').length;

    const bad: [string, ClaimsOf, { foreignKey?: boolean; nonce?: string }][] = [
      ['signature', googleClaims({ sub: 'l9-other' }), { foreignKey: true }],
      ['issuer', googleClaims({ sub: 'l9-other', iss: 'https://evil.example' }), {}],
      ['audience', googleClaims({ sub: 'l9-other', aud: 'another-client' }), {}],
      ['nonce', googleClaims({ sub: 'l9-other' }), { nonce: 'not-the-nonce' }],
      ['expiry', googleClaims({ sub: 'l9-other', iat: now() - 7200, exp: now() - 3600 }), {}],
    ];
    for (const [what, claims, options] of bad) {
      const { callback } = await providerSignIn(new Browser(s), 'google', claims, options);
      expect(callback.status, what).toBe(302);
      // Refused by the token check, not by a later step such as linking.
      expect(callback.location, what).toBe(`${ERROR_URL}?error=unable_to_get_user_info`);
      expect(sessionCookieOf(callback), what).toBeUndefined();
    }
    expect(rows(s, 'user').length).toBe(people);
    expect(rows(s, 'session').length).toBe(sessions);
    // The control: the same subject and address with a sound token signs in (it links to the
    // person of the first sign-in), so each refusal above came from the one claim changed.
    const control = await providerSignIn(
      new Browser(s),
      'google',
      googleClaims({ sub: 'l9-other' }),
    );
    expect(control.callback.location).toBe('/home');
    expect(sessionCookieOf(control.callback)).toBeTruthy();
  });

  it('L10: the Microsoft provider works against the stand-in through authority and checks tid against the issuer (fails: fallback taken)', async () => {
    const s = clientInstance();
    const good = await providerSignIn(new Browser(s), 'microsoft', microsoftClaims());
    expect(good.authorize.origin + good.authorize.pathname).toBe(
      `${MICROSOFT}/common/oauth2/v2.0/authorize`,
    );
    expect(good.callback.status).toBe(302);
    expect(good.callback.location).toBe('/home');
    expect(fetched).toContain(`POST ${MICROSOFT}/common/oauth2/v2.0/token`);
    // The account is found by the object id `oid`.
    const account = rows(s, 'account').find((a) => a.providerId === 'microsoft');
    expect(account?.accountId).toBe('microsoft-object-1');

    // Observed: a token whose issuer names another tenant than its `tid`, even one signed by a
    // key the provider never published, signs in: the code flow decodes the token unverified.
    const mismatch = await providerSignIn(
      new Browser(s),
      'microsoft',
      microsoftClaims({
        oid: 'microsoft-object-2',
        email: 'mallory@example.org',
        iss: `${MICROSOFT}/00000000-0000-0000-0000-000000000bad/v2.0`,
      }),
      { foreignKey: true },
    );
    expect(mismatch.callback.location).toBe('/home');
    expect(sessionCookieOf(mismatch.callback)).toBeTruthy();

    // The fallback's precondition: genericOAuth takes a provider with the id `microsoft`, fixed
    // addresses and our own getUserInfo, which runs at /callback/microsoft and can refuse.
    const fallback = clientInstance({ microsoft: 'generic' });
    const ok = await providerSignIn(new Browser(fallback), 'microsoft', microsoftClaims());
    expect(ok.authorize.origin + ok.authorize.pathname).toBe(
      `${MICROSOFT}/common/oauth2/v2.0/authorize`,
    );
    expect(ok.authorize.searchParams.get('redirect_uri')).toBe(
      `${APP}${BASE_PATH}/callback/microsoft`,
    );
    expect(ok.callback.location).toBe('/home');
    expect(rows(fallback, 'account').find((a) => a.providerId === 'microsoft')?.accountId).toBe(
      'microsoft-object-1',
    );
    const refusedIssuer = await providerSignIn(
      new Browser(fallback),
      'microsoft',
      microsoftClaims({
        oid: 'microsoft-object-2',
        iss: `${MICROSOFT}/00000000-0000-0000-0000-000000000bad/v2.0`,
      }),
    );
    const refusedKey = await providerSignIn(
      new Browser(fallback),
      'microsoft',
      microsoftClaims({ oid: 'microsoft-object-3' }),
      { foreignKey: true },
    );
    for (const refused of [refusedIssuer, refusedKey]) {
      expect(refused.callback.location).toBe(`${ERROR_URL}?error=unable_to_get_user_info`);
      expect(sessionCookieOf(refused.callback)).toBeUndefined();
    }
    expect(rows(fallback, 'user')).toHaveLength(1);
    // What L14 and L15 prove for the built-in provider holds for the fallback that is built: the
    // session is made at `/callback/:id` with the parameter `microsoft`, and the callback's
    // adapter calls are the list recorded for `GET /callback/microsoft`.
    expect(fallback.sessionCreates.map((h) => [h.path, h.params?.id])).toEqual([
      ['/callback/:id', 'microsoft'],
    ]);
    expect(callsByRoute(fallback.calls)['GET /callback/microsoft']).toEqual(
      EXPECTED_CALLS['GET /callback/microsoft'],
    );
  });

  it('L11: an unverified provider address creates no person and no link; user.create.before can refuse at /callback/*', async () => {
    const s = clientInstance();
    // A new address Google does not vouch for: refused by the hook, nothing created.
    const unverified = await providerSignIn(
      new Browser(s),
      'google',
      googleClaims({ sub: 'l11-new', email: 'l11-new@example.org', email_verified: false }),
    );
    expect(unverified.callback.location).toMatch(new RegExp(`^${ERROR_URL}\\?error=`));
    expect(s.userCreates.map((h) => h.path)).toEqual(['/callback/:id']);
    expect(s.userCreates[0]?.params).toEqual({ id: 'google' });
    expect(rows(s, 'user')).toHaveLength(0);
    expect(rows(s, 'account')).toHaveLength(0);
    expect(rows(s, 'session')).toHaveLength(0);

    // A known person: the library's linking rule refuses the link.
    const known = await seedUser(s, 'l11-known@example.org');
    const link = await providerSignIn(
      new Browser(s),
      'google',
      googleClaims({ sub: 'l11-link', email: known.email, email_verified: false }),
    );
    expect(link.callback.location).toMatch(new RegExp(`^${ERROR_URL}\\?error=account_not_linked`));
    // Microsoft: `email` without any verified claim is not trusted either.
    const plainEmail = microsoftClaims({ oid: 'l11-ms', email: known.email });
    const microsoftLink = await providerSignIn(new Browser(s), 'microsoft', (n) => {
      const { email_verified: _dropped, ...rest } = plainEmail(n);
      return rest;
    });
    expect(microsoftLink.callback.location).toMatch(
      new RegExp(`^${ERROR_URL}\\?error=account_not_linked`),
    );
    expect(rows(s, 'account')).toHaveLength(0);
    expect(rows(s, 'session')).toHaveLength(0);
    // With a verified claim the same person is linked (the contrast).
    const verified = await providerSignIn(
      new Browser(s),
      'microsoft',
      microsoftClaims({
        oid: 'l11-ms',
        email: known.email,
        email_verified: undefined,
        verified_primary_email: [known.email],
      }),
    );
    expect(verified.callback.location).toBe('/home');
    expect(rows(s, 'account').map((a) => a.userId)).toEqual([known.id]);
  });

  it('L12: with updateAccountOnSignIn false and null token columns, sign-in works again and again', async () => {
    const s = clientInstance();
    for (let i = 0; i < 3; i++) {
      const { callback } = await providerSignIn(
        new Browser(s),
        'google',
        googleClaims({ sub: 'l12-subject', email: 'l12@example.org' }),
      );
      expect(callback.location).toBe('/home');
      expect(sessionCookieOf(callback)).toBeTruthy();
    }
    const accounts = rows(s, 'account');
    expect(accounts).toHaveLength(1);
    for (const column of TOKEN_COLUMNS) expect(accounts[0]?.[column]).toBeNull();
    expect(rows(s, 'session')).toHaveLength(3);
    // No sign-in wrote to the account row.
    expect(
      s.calls.filter((c) => c.model === 'account' && c.operation.startsWith('update')),
    ).toEqual([]);
  });

  it('L13: disableSessionRefresh stops every change of expires_at; session.create.before may set expiresAt and the additional fields', async () => {
    for (const refresh of [false, true]) {
      const s = clientInstance({ refresh });
      const user = await seedUser(s, 'l13@example.org');
      // An hour left: far inside the refresh window of a 90-day session.
      s.nextExpiresAt = new Date(Date.now() + 60 * 60 * 1000);
      const b = new Browser(s);
      await signInByCode(s, b, user.email);
      const row = sessionsOf(s, user.id)[0] as Record<string, unknown>;
      expect(new Date(row.expiresAt as Date).getTime()).toBe(s.nextExpiresAt.getTime());
      expect(row.methods).toEqual(['email-code']);
      expect(row.authenticatedAt).toBeInstanceOf(Date);
      expect(row.remember).toBe(true);
      expect(row.idleSeconds).toBe(30 * DAY);
      expect(row.absoluteExpiresAt).toBeInstanceOf(Date);
      expect(row.pending).toBeNull();

      const got = await b.send('GET', '/get-session');
      expect(got.status).toBe(200);
      expect(got.body.session.methods).toEqual(['email-code']);
      const after = new Date(sessionsOf(s, user.id)[0]?.expiresAt as Date).getTime();
      const updates = s.calls.filter((c) => c.model === 'session' && c.operation === 'update');
      if (refresh) {
        // The contrast: with refresh on, the same read moves expires_at 90 days out.
        expect(after).toBeGreaterThan(s.nextExpiresAt.getTime() + 80 * DAY * 1000);
        expect(updates.length).toBeGreaterThan(0);
      } else {
        expect(after).toBe(s.nextExpiresAt.getTime());
        expect(updates).toEqual([]);
      }
    }
  });

  it('L14: passkey sign-in and the callback create their session through session.create.before with the route visible', async () => {
    const s = clientInstance();
    const user = await seedUser(s, 'l14@example.org');
    const b = new Browser(s);
    await signInByCode(s, b, user.email);
    const key = new SoftwareAuthenticator({ origin: APP, rpID: APP_HOST });
    expect((await registerPasskey(b, key)).status).toBe(200);

    let before = s.sessionCreates.length;
    expect((await passkeySignIn(new Browser(s), key)).status).toBe(200);
    expect(s.sessionCreates.slice(before).map((h) => h.path)).toEqual([
      '/passkey/verify-authentication',
    ]);

    for (const provider of ['google', 'microsoft'] as const) {
      before = s.sessionCreates.length;
      const claims =
        provider === 'google'
          ? googleClaims({ sub: 'l14-g', email: 'l14-g@example.org' })
          : microsoftClaims({ oid: 'l14-m', email: 'l14-m@example.org' });
      const { callback } = await providerSignIn(new Browser(s), provider, claims);
      expect(callback.location).toBe('/home');
      const hooks = s.sessionCreates.slice(before);
      // The path is the route's pattern; the provider is its parameter.
      expect(hooks.map((h) => [h.path, h.params?.id])).toEqual([['/callback/:id', provider]]);
    }
    const methods = rows(s, 'session')
      .map((r) => (r.methods as string[])[0])
      .sort();
    expect(methods).toEqual(['email-code', 'google', 'microsoft', 'passkey']);
  });

  it('L15: the adapter calls (model, operation, key) of every new allowed route', async () => {
    const s = clientInstance();
    const user = await seedUser(s, 'l15@example.org');
    const b = new Browser(s);
    expect((await signInByCode(s, b, user.email)).status).toBe(200);
    const key = new SoftwareAuthenticator({ origin: APP, rpID: APP_HOST });
    const registered = await registerPasskey(b, key);
    expect(registered.status).toBe(200);
    // Enable twice: the second call rewrites the row that was not confirmed yet.
    expect((await b.send('POST', '/two-factor/enable', {})).status).toBe(200);
    const { secret } = await enrolAuthenticator(b);
    const regenerated = await b.send('POST', '/two-factor/generate-backup-codes', {});
    expect(regenerated.status).toBe(200);
    const backupCodes = regenerated.body.backupCodes as string[];

    const viaPasskey = new Browser(s);
    expect((await passkeySignIn(viaPasskey, key)).status).toBe(200);
    expect(
      (await viaPasskey.send('POST', '/passkey/delete-passkey', { id: registered.body.id })).status,
    ).toBe(200);

    const challenge = new Browser(s);
    expect((await signInByCode(s, challenge, user.email, 'challenge')).body.twoFactorRedirect).toBe(
      true,
    );
    const { right, wrong } = await totpCodes(secret);
    expect(
      (await challenge.send('POST', '/two-factor/verify-totp', { code: wrong }, 'challenge'))
        .status,
    ).toBe(401);
    expect(
      (await challenge.send('POST', '/two-factor/verify-totp', { code: right }, 'challenge'))
        .status,
    ).toBe(200);
    const withBackup = new Browser(s);
    await signInByCode(s, withBackup, user.email, 'challenge');
    expect(
      (await withBackup.send('POST', '/two-factor/verify-backup-code', { code: backupCodes[0] }))
        .status,
    ).toBe(200);
    expect((await withBackup.send('POST', '/two-factor/disable', {})).status).toBe(200);

    // The account lock: ten wrong codes lock it, a code while locked is refused, and the first
    // code after the lock ran out clears it (the clock is moved by ending the lock in the row).
    const locked = await seedUser(s, 'l15-lock@example.org');
    const enrolling = new Browser(s);
    await signInByCode(s, enrolling, locked.email);
    const lockSecret = (await enrolAuthenticator(enrolling)).secret;
    const codes = await totpCodes(lockSecret);
    for (let round = 0; round < 2; round++) {
      const attempt = new Browser(s);
      await signInByCode(s, attempt, locked.email, 'challenge');
      for (let i = 0; i < 5; i++) {
        await attempt.send(
          'POST',
          '/two-factor/verify-totp',
          { code: codes.wrong },
          'challenge, lock',
        );
      }
    }
    const whileLocked = new Browser(s);
    await signInByCode(s, whileLocked, locked.email, 'challenge');
    expect(
      (
        await whileLocked.send(
          'POST',
          '/two-factor/verify-totp',
          { code: codes.right },
          'challenge, lock',
        )
      ).status,
    ).toBe(429);
    const lockRow = rows(s, 'twoFactor').find((r) => r.userId === locked.id) as Record<
      string,
      unknown
    >;
    lockRow.lockedUntil = new Date(Date.now() - 1000);
    const afterLock = new Browser(s);
    await signInByCode(s, afterLock, locked.email, 'challenge');
    expect(
      (
        await afterLock.send(
          'POST',
          '/two-factor/verify-totp',
          { code: (await totpCodes(lockSecret)).right },
          'challenge, lock',
        )
      ).status,
    ).toBe(200);

    // The first password creates the credential account; the second changes it.
    const password = 'a long enough new password';
    for (const [note, next] of [
      ['first password', 'a first long password'],
      ['password change', password],
    ] as const) {
      await b.send('POST', '/email-otp/request-password-reset', { email: user.email });
      expect(
        (
          await b.send(
            'POST',
            '/email-otp/reset-password',
            {
              email: user.email,
              otp: s.codes.get(`forget-password:${user.email}`),
              password: next,
            },
            note,
          )
        ).status,
      ).toBe(200);
    }
    expect(
      (await new Browser(s).send('POST', '/sign-in/email', { email: user.email, password })).status,
    ).toBe(200);
    for (const provider of ['google', 'microsoft'] as const) {
      const claims =
        provider === 'google'
          ? googleClaims({ sub: 'l15-g', email: 'l15-g@example.org' })
          : microsoftClaims({ oid: 'l15-m', email: 'l15-m@example.org' });
      expect((await providerSignIn(new Browser(s), provider, claims)).callback.location).toBe(
        '/home',
      );
    }

    const byRoute = callsByRoute(s.calls);
    // Every call but an insert names a key.
    expect(s.calls.filter((c) => c.key === '(none)')).toEqual([]);
    expect(byRoute).toEqual(EXPECTED_CALLS);
    expect(writesOf(s.calls)).toEqual(EXPECTED_WRITES);
  });

  it('L16: on the staff instance an after-hook on /passkey/verify-authentication can write the mark', async () => {
    const s = staffInstance();
    const staff = await seedUser(s, 'l16@example.org');
    const b = new Browser(s, ADMIN_HOST, '/api/admin/auth');
    await b.send('POST', '/email-otp/send-verification-otp', {
      email: staff.email,
      type: 'sign-in',
    });
    const signedIn = await b.send('POST', '/sign-in/email-otp', {
      email: staff.email,
      otp: s.codes.get(`sign-in:${staff.email}`),
    });
    expect(signedIn.status).toBe(200);
    const key = new SoftwareAuthenticator({ origin: ADMIN, rpID: ADMIN_HOST });
    expect((await registerPasskey(b, key)).status).toBe(200);
    const marks = () =>
      rows(s, 'verification').filter((v) =>
        String(v.identifier).startsWith('staff-second-factor-'),
      );
    expect(marks()).toHaveLength(0);

    // A refused passkey writes no mark; an accepted one marks the session it created.
    const fresh = new Browser(s, ADMIN_HOST, '/api/admin/auth');
    expect((await passkeySignIn(fresh, key, { userVerified: false })).status).toBe(400);
    expect(marks()).toHaveLength(0);
    const ok = await passkeySignIn(fresh, key);
    expect(ok.status).toBe(200);
    const sessionId = ok.body.session.id as string;
    expect(marks().map((v) => [v.identifier, v.value])).toEqual([
      [`staff-second-factor-${sessionId}`, staff.id],
    ]);
  });
});

/** The adapter calls of each route (L15); docs/research/sign-in-methods.md "Adapter calls". */
const EXPECTED_CALLS: Record<string, string[]> = {
  'GET /callback/google': [
    'account create id',
    'account findMany provider_id & account_id + join user',
    'session create id',
    'user create id',
    'user findOne email + join account',
    'verification delete identifier',
    'verification findMany identifier',
  ],
  'GET /callback/microsoft': [
    'account create id',
    'account findMany provider_id & account_id + join user',
    'session create id',
    'user create id',
    'user findOne email + join account',
    'verification delete identifier',
    'verification findMany identifier',
  ],
  'GET /passkey/generate-authenticate-options': ['verification create id'],
  'GET /passkey/generate-register-options': [
    'passkey findMany user_id',
    'session findOne token + join user',
    'verification create id',
  ],
  'POST /email-otp/request-password-reset': [
    'user findOne email',
    'verification create id',
    'verification findMany identifier',
  ],
  'POST /email-otp/reset-password (first password)': [
    'account create id',
    'account findOne user_id & provider_id & account_id',
    'session deleteMany user_id',
    'session findMany user_id',
    'user findOne email',
    'verification consumeOne id',
    'verification create id',
    'verification deleteMany identifier & id ne & created_at lte',
    'verification findMany identifier',
  ],
  'POST /email-otp/reset-password (password change)': [
    'account findOne user_id & provider_id & account_id',
    'account updateMany user_id & provider_id & account_id',
    'session deleteMany user_id',
    'session findMany user_id',
    'user findOne email',
    'verification consumeOne id',
    'verification create id',
    'verification deleteMany identifier & id ne & created_at lte',
    'verification findMany identifier',
  ],
  'POST /email-otp/send-verification-otp': [
    'user findOne email',
    'verification create id',
    'verification findMany identifier',
  ],
  'POST /passkey/delete-passkey': [
    'passkey delete id',
    'passkey findOne id',
    'session findOne token + join user',
  ],
  'POST /passkey/verify-authentication': [
    'passkey findOne credential_id',
    'passkey update id',
    'session create id',
    'user findOne id',
    'verification consumeOne id',
    'verification deleteMany identifier & id ne & created_at lte',
    'verification findMany identifier',
  ],
  'POST /passkey/verify-registration': [
    'passkey create id',
    'session findOne token + join user',
    'verification consumeOne id',
    'verification deleteMany identifier & id ne & created_at lte',
    'verification findMany identifier',
  ],
  'POST /sign-in/email': ['session create id', 'user findOne email + join account'],
  'POST /sign-in/email-otp': [
    'session create id',
    'user findOne email',
    'verification consumeOne id',
    'verification deleteMany identifier & id ne & created_at lte',
    'verification findMany identifier',
  ],
  'POST /sign-in/email-otp (challenge)': [
    'session create id',
    'session delete token',
    'session findMany token',
    'twoFactor findOne user_id',
    'user findOne email',
    'verification consumeOne id',
    'verification create id',
    'verification deleteMany identifier & id ne & created_at lte',
    'verification findMany identifier',
  ],
  'POST /sign-in/social': ['verification create id'],
  'POST /two-factor/disable': [
    'account findOne user_id & provider_id & account_id',
    'session create id',
    'session delete token',
    'session findMany token',
    'session findOne token + join user',
    'twoFactor delete user_id',
    'user update id',
  ],
  'POST /two-factor/enable': [
    'account findOne user_id & provider_id & account_id',
    'session findOne token + join user',
    'twoFactor create id',
    'twoFactor findOne user_id',
    'twoFactor update id',
  ],
  'POST /two-factor/generate-backup-codes': [
    'account findOne user_id & provider_id & account_id',
    'session findOne token + join user',
    'twoFactor findOne user_id',
    'twoFactor update id',
  ],
  'POST /two-factor/verify-backup-code': [
    'session create id',
    'twoFactor findOne user_id',
    'twoFactor incrementOne id & backup_codes',
    'twoFactor update id',
    'user findOne id',
    'verification consumeOne id',
    'verification deleteMany identifier & id ne & created_at lte',
    'verification findMany identifier',
  ],
  'POST /two-factor/verify-totp (challenge, lock)': [
    'session create id',
    'twoFactor findOne user_id',
    'twoFactor incrementOne id',
    'twoFactor incrementOne id & failed_verification_count gte',
    'twoFactor incrementOne id & locked_until lte',
    'twoFactor update id',
    'user findOne id',
    'verification consumeOne id',
    'verification create id',
    'verification deleteMany identifier & id ne & created_at lte',
    'verification findMany identifier',
  ],
  'POST /two-factor/verify-totp (challenge)': [
    'session create id',
    'twoFactor findOne user_id',
    'twoFactor incrementOne id',
    'twoFactor update id',
    'user findOne id',
    'verification consumeOne id',
    'verification create id',
    'verification deleteMany identifier & id ne & created_at lte',
    'verification findMany identifier',
  ],
  'POST /two-factor/verify-totp (enrolment)': [
    'session create id',
    'session delete token',
    'session findMany token',
    'session findOne token + join user',
    'twoFactor findOne user_id',
    'twoFactor update id',
    'user update id',
  ],
};

/** The columns each (model, operation) writes on those routes (L15): the writable lists of 3.2. */
const EXPECTED_WRITES: Record<string, string[]> = {
  'account updateMany': ['password'],
  'passkey update': ['counter'],
  'twoFactor incrementOne': ['backup_codes', 'failed_verification_count', 'locked_until'],
  'twoFactor update': [
    'backup_codes',
    'failed_verification_count',
    'locked_until',
    'secret',
    'verified',
  ],
  'user update': ['two_factor_enabled'],
};
