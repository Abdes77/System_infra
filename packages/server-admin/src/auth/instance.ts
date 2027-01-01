// createStaffAuth(deps): the staff sign-in instance (docs/ARCHITECTURE.md sections 11 and 13,
// R21): Better Auth with the email-code, two-factor and admin plugins on schema `staff`, secret
// ADMIN_AUTH_SECRET, cookies named `erp_admin.*`, 12-hour sessions that are never extended, ids
// from newId(). Sign-in is an email code followed by an authenticator-app code:
//
// - The two-factor plugin only challenges the library's password sign-in routes (SPEC section 4,
//   caveats). Here its own challenge runs after the email-code sign-in too: for a staff user with
//   an authenticator, `POST /sign-in/email-otp` creates no session, only the plugin's short-lived
//   two-factor cookie, and `POST /two-factor/verify-totp` then creates the session. The plugin
//   counts wrong codes per challenge and per account (`staff.two_factor.failed_verification_count`)
//   and locks the account after too many.
// - A staff user without an authenticator gets a session from the email code that counts for
//   nothing but enrolment: `POST /two-factor/enable` and `POST /two-factor/verify-totp`. Only until
//   `enrolUntil` (./enrolment.ts): afterwards the code gives no session, and a session it gave
//   before enrols nothing (403 `ENROLMENT_CLOSED`).
// - A session counts only when the authenticator code was verified in it: verify-totp marks the
//   session it leaves (a `verification` row `staff-second-factor-<session id>` that expires with
//   the session), and `getStaffSession` accepts nothing else.
// - A passkey (docs/design/part-05.md 2.14) replaces both steps: `POST
//   /passkey/verify-authentication` creates the session, and the after-hook below marks it, since
//   user verification is required at registration and sign-in. A passkey is added, listed or
//   removed only in a marked session, registration and removal only in one no older than 15
//   minutes: the staff router checks that before the library sees the request (./router.ts).

import { passkey } from '@better-auth/passkey';
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { scrubSecrets, sendEmail } from '@erp/server/adapters';
import { authAdapter } from '@erp/server/auth/adapter';
import { sameCodeRefusal } from '@erp/server/auth/code-refusal';
import {
  CLIENT_ADDRESS_HEADER,
  limitCodeRequests,
  rateLimitStorage,
  unmailedCodeRequest,
  withClientAddress,
} from '@erp/server/auth/rate-limit';
import { endOwnSession, SIGN_OUT_UNCOUNTED } from '@erp/server/auth/sign-out';
import { settlingTwoFactor, widenTwoFactorAfter } from '@erp/server/auth/two-factor';
import { notingAuthDb, surfacingUnavailable } from '@erp/server/auth/unavailable';
import { adminHost, deployModeTest } from '@erp/server/domain';
import { signInCodeMessage } from '@erp/server/emails';
import { hostCookie } from '@erp/server/middleware/host-cookie';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { admin, emailOTP, twoFactor } from 'better-auth/plugins';
import { STAFF_AUTH_BASE_PATH } from './allow-list.ts';
import { ENROLMENT_CLOSED, enrolmentOpen } from './enrolment.ts';
import { adminAuthSecret } from './secret.ts';
import type { StaffAuth, StaffAuthDeps, StaffAuthEndpoint } from './types.ts';

const HOUR = 60 * 60;
export const STAFF_SESSION_SECONDS = 12 * HOUR;
export const STAFF_CODE_SECONDS = 10 * 60;
const CODE_ATTEMPTS = 3;
export const STAFF_COOKIE_PREFIX = 'erp_admin';
export const SIGN_IN_PATH = '/sign-in/email-otp';
export const VERIFY_TOTP_PATH = '/two-factor/verify-totp';
const ENABLE_PATH = '/two-factor/enable';
export const PASSKEY_SIGN_IN_PATH = '/passkey/verify-authentication';

/** The `verification` identifier that marks a session as having passed the second factor. */
export const secondFactorKey = (sessionId: string): string => `staff-second-factor-${sessionId}`;

/** `APP_DOMAIN` in lower case without a port (the domain the admin host lives under). */
function appDomain(): string {
  const domain = (process.env.APP_DOMAIN ?? '').trim().toLowerCase().replace(/:\d+$/, '');
  return domain === '' ? 'localhost' : domain;
}

/** Secure cookies everywhere but a plain-HTTP local domain. */
function secureCookies(): boolean {
  const domain = appDomain();
  return !(domain === 'localhost' || domain.endsWith('.localhost'));
}

/**
 * The base URL of a call without a request: `https://<ADMIN_HOST>` in test hosting (QDEP.2, its
 * own project's host), else `admin.<APP_DOMAIN>` as before. A request's own host always wins.
 */
export function staffFallbackBaseUrl(): string {
  if (deployModeTest()) return `https://${adminHost()}`;
  return `${secureCookies() ? 'https' : 'http'}://admin.${appDomain()}`;
}

/**
 * The origin of the admin host with the port `APP_DOMAIN` names (a local stack sets
 * `localhost:<port>`): the origin staff passkey ceremonies are bound to (design 2.14).
 */
export function staffPasskeyOrigin(): string {
  const base = staffFallbackBaseUrl();
  if (deployModeTest()) return base;
  const port = /:(\d+)\.?$/.exec((process.env.APP_DOMAIN ?? '').trim())?.[1];
  return `${base}${port ? `:${port}` : ''}`;
}

/** The staff passkey relying party: the host of the admin address without its port (design 2.14). */
export function staffPasskeyRpId(): string {
  return new URL(staffFallbackBaseUrl()).hostname;
}

/** The parts of the library's context the hooks below use. */
interface HookLibrary {
  secret: string;
  authCookies: { sessionToken: { name: string } };
  adapter: {
    findOne<T>(input: {
      model: string;
      where: { field: string; value: unknown }[];
    }): Promise<T | null>;
  };
  internalAdapter: {
    findSession(
      token: string,
    ): Promise<{ session: { id: string; userId: string; expiresAt: Date } } | null>;
    findUserById(userId: string): Promise<object | null>;
    deleteSession(token: string): Promise<unknown>;
    findVerificationValue(identifier: string): Promise<{ value: string; expiresAt: Date } | null>;
    createVerificationValue(input: {
      identifier: string;
      value: string;
      expiresAt: Date;
    }): Promise<unknown>;
  };
}

/** The session row of the request's own session cookie, or null. */
async function cookieSession(ctx: {
  context: HookLibrary;
  getSignedCookie(name: string, secret: string): Promise<string | null | false | undefined>;
}): Promise<{ id: string; userId: string; expiresAt: Date } | null> {
  const token = await ctx.getSignedCookie(
    ctx.context.authCookies.sessionToken.name,
    ctx.context.secret,
  );
  if (!token) return null;
  const found = await ctx.context.internalAdapter.findSession(token);
  if (!found || new Date(found.session.expiresAt).getTime() <= Date.now()) return null;
  return found.session;
}

const enrolmentClosed = (): APIError =>
  new APIError('FORBIDDEN', {
    message: 'the time to set up an authenticator is over: ask somebody who manages staff',
    code: ENROLMENT_CLOSED,
  });

/** The staff user as the enrolment rules read them. */
type EnrolUser = { twoFactorEnabled?: boolean | null; enrolUntil?: Date | string | null } | null;

/**
 * Refuses enrolling in a session of the emailed code alone once the person's time is over. A
 * marked session (a passkey) has proven more than the mailbox and may enrol at any time.
 */
async function assertMayEnrol(
  library: HookLibrary,
  session: { id: string; userId: string },
): Promise<void> {
  const user = (await library.internalAdapter.findUserById(session.userId)) as EnrolUser;
  if (enrolmentOpen(user)) return;
  const mark = await library.internalAdapter.findVerificationValue(secondFactorKey(session.id));
  if (mark?.value === session.userId && new Date(mark.expiresAt).getTime() > Date.now()) return;
  throw enrolmentClosed();
}

/** Marks a session as having passed the second factor, until the session expires. */
async function markSecondFactor(
  library: HookLibrary,
  session: { id: string; userId: string; expiresAt: Date },
): Promise<void> {
  await library.internalAdapter.createVerificationValue({
    identifier: secondFactorKey(session.id),
    value: session.userId,
    expiresAt: new Date(session.expiresAt),
  });
}

function build(deps: StaffAuthDeps) {
  const sendCode =
    deps.sendCode ??
    (async ({ email, code }: { email: string; code: string }) =>
      sendEmail({
        ...(await signInCodeMessage(email, { code, minutes: STAFF_CODE_SECONDS / 60 })),
        platform: true,
      }));

  // The staff tables, and the counts of the rate limits in staff.verification (F-03).
  const db = notingAuthDb(authDb('admin'), 'counters');

  return betterAuth({
    appName: 'ERP admin',
    secret: adminAuthSecret(),
    basePath: STAFF_AUTH_BASE_PATH,
    baseURL: {
      allowedHosts: ['*'],
      protocol: 'auto',
      fallback: staffFallbackBaseUrl(),
    },
    trustedOrigins: (request) => (request ? [new URL(request.url).origin] : []),
    database: authAdapter({ schema: 'staff', db: notingAuthDb(authDb('admin')) }),
    telemetry: { enabled: false },
    logger: {
      level: 'error',
      log: (level, message, ...args) =>
        console.error(
          `[auth] ${level}`,
          scrubSecrets(message),
          ...args.map((a) => scrubSecrets(String(a))),
        ),
    },
    emailAndPassword: { enabled: false },
    // Limits per client address and path, on in every environment and counted in the database,
    // so every function instance on the host shares them. Answers above a limit are 429.
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      customRules: {
        '/email-otp/send-verification-otp': { window: 600, max: 5 },
        '/sign-in/email-otp': { window: 600, max: 10 },
        [PASSKEY_SIGN_IN_PATH]: { window: 60, max: 20 },
        ...SIGN_OUT_UNCOUNTED,
      },
      customStorage: rateLimitStorage('staff', db),
    },
    user: {
      additionalFields: {
        /** The staff role, a key of `staff.roles`; set by server code only. */
        roleKey: { type: 'string', required: false, input: false },
        /** Until when an authenticator may be enrolled (./enrolment.ts); no answer shows it. */
        enrolUntil: { type: 'date', required: false, input: false, returned: false },
      },
    },
    session: {
      expiresIn: STAFF_SESSION_SECONDS,
      // 12 hours from sign-in, never extended.
      disableSessionRefresh: true,
      updateAge: STAFF_SESSION_SECONDS,
    },
    advanced: {
      // As the client instance's (`middleware/host-cookie.ts` of @erp/server).
      cookiePrefix: hostCookie(STAFF_COOKIE_PREFIX, secureCookies()),
      useSecureCookies: false,
      defaultCookieAttributes: { secure: secureCookies() },
      crossSubDomainCookies: { enabled: false },
      database: { generateId: () => newId() },
      // The client address, the key of the rate limits: ours (`withClientAddress`), never the
      // library's own reading of `x-forwarded-for`.
      ipAddress: { ipAddressHeaders: [CLIENT_ADDRESS_HEADER] },
    },
    databaseHooks: {
      session: {
        create: {
          // The emailed code of somebody without an authenticator opens the enrolment session: only
          // while their time runs. The code was right by now, so the refusal tells nobody but the
          // reader of the mailbox. With an authenticator the library's challenge follows.
          before: async (session, ctx) => {
            if ((ctx as { path?: string } | null)?.path !== SIGN_IN_PATH) return;
            const library = (ctx as unknown as { context: HookLibrary }).context;
            const user = (await library.internalAdapter.findUserById(session.userId)) as EnrolUser;
            if (user?.twoFactorEnabled !== true && !enrolmentOpen(user)) throw enrolmentClosed();
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        await endOwnSession(ctx, (token) =>
          (ctx.context as unknown as HookLibrary).internalAdapter.deleteSession(token),
        );
        // At most five sign-in codes an hour for one address, from any client address.
        if (unmailedCodeRequest(ctx)) return ctx.json({ success: true });
        await limitCodeRequests(ctx, db, 'staff');
        if (ctx.path === ENABLE_PATH) {
          const own = await cookieSession(ctx as never);
          if (own) await assertMayEnrol(ctx.context as unknown as HookLibrary, own);
          return;
        }
        if (ctx.path !== VERIFY_TOTP_PATH) return;
        // A trusted device would skip the authenticator code at the next sign-in.
        if ((ctx.body as { trustDevice?: unknown } | undefined)?.trustDevice) {
          throw new APIError('BAD_REQUEST', {
            message: 'devices are never trusted',
            code: 'TRUST_DEVICE_NOT_ALLOWED',
          });
        }
        // With a session, verify-totp is enrolment only: an enrolled staff user gives the code at
        // sign-in, where wrong codes are counted and the account locks.
        const current = await cookieSession(ctx as never);
        if (!current) return;
        const library = ctx.context as unknown as HookLibrary;
        const enrolled = await library.adapter.findOne<{ verified: boolean | null }>({
          model: 'twoFactor',
          where: [{ field: 'userId', value: current.userId }],
        });
        if (enrolled && enrolled.verified !== false) {
          throw new APIError('FORBIDDEN', {
            message: 'sign in again: the authenticator code is given at sign-in',
            code: 'SIGN_IN_AGAIN',
          });
        }
        await assertMayEnrol(library, current);
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== VERIFY_TOTP_PATH && ctx.path !== PASSKEY_SIGN_IN_PATH) return;
        const returned = ctx.context.returned as { token?: unknown } | Error | undefined;
        if (!returned || returned instanceof Error || typeof returned !== 'object') return;
        const library = ctx.context as unknown as HookLibrary;
        // A passkey sign-in (user verified, design 2.14) passes both steps: the session it created
        // is marked. A refused one created none and is not marked.
        if (ctx.path === PASSKEY_SIGN_IN_PATH) {
          const created = ctx.context.newSession?.session;
          if (created) await markSecondFactor(library, created);
          return;
        }
        // The session the code was given for: the one it created (sign-in, enrolment), else the
        // request's own.
        const created = ctx.context.newSession?.session;
        if (created) {
          await markSecondFactor(library, created);
          return;
        }
        if (typeof returned.token !== 'string') return;
        const own = await library.internalAdapter.findSession(returned.token);
        if (own) await markSecondFactor(library, own.session);
      }),
    },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: STAFF_CODE_SECONDS,
        allowedAttempts: CODE_ATTEMPTS,
        storeOTP: 'hashed',
        // Staff users are made by server code (the seed) only, never by a sign-in.
        disableSignUp: true,
        async sendVerificationOTP({ email, otp, type }) {
          if (type !== 'sign-in') return;
          await sendCode({ email, code: otp });
        },
      }),
      // The authenticator; its sign-in challenge also runs after the email-code sign-in, and a
      // failed enrolment leaves nobody marked as having one.
      settlingTwoFactor(
        widenTwoFactorAfter(
          twoFactor({
            issuer: 'ERP admin',
            // Staff have no passwords: enrolment is guarded by the email-code session instead.
            allowPasswordless: true,
            totpOptions: { digits: 6, period: 30 },
          }),
          SIGN_IN_PATH,
        ),
      ),
      // Design 2.14: staff passkeys on the admin host. `rpID` and `origin` are fixed because the
      // instance answers any host, and user verification is required at registration and sign-in,
      // so a passkey counts as both steps. Table `staff.passkey`; the adapter maps the field
      // `credentialID` to the column `credential_id`.
      passkey({
        rpID: staffPasskeyRpId(),
        rpName: 'ERP admin',
        origin: staffPasskeyOrigin(),
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      }),
      admin(),
    ],
  });
}

export type StaffAuthInstance = ReturnType<typeof build>;

const instances = new WeakMap<StaffAuth, StaffAuthInstance>();

/** Builds the staff instance; throws when ADMIN_AUTH_SECRET is unset or equals AUTH_SECRET. */
export function createStaffAuthInstance(deps: StaffAuthDeps = {}): StaffAuth {
  const instance = surfacingUnavailable(build(deps));
  const auth: StaffAuth = {
    // A staff code goes to staff addresses only: one refusal, staff address or not.
    handler: async (request: Request) =>
      sameCodeRefusal(request, SIGN_IN_PATH, await instance.handler(withClientAddress(request))),
    api: instance.api as unknown as Record<string, StaffAuthEndpoint>,
  };
  instances.set(auth, instance);
  return auth;
}

/** The typed library instance behind a `StaffAuth` made by `createStaffAuth`. */
export function staffInstanceOf(auth: StaffAuth): StaffAuthInstance {
  const instance = instances.get(auth);
  if (!instance) throw new TypeError('staff auth: the instance was not made by createStaffAuth');
  return instance;
}
