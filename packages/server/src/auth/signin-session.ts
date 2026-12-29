// The session rule of docs/design/part-05.md sections 2.8, 2.10 and 4.2 (docs/contracts/tenancy.md
// §6.1, §6.4, §6.6): what a new session records of how and when the person proved who they are,
// how a session row is read (the null rules of design 3.1 for rows from before the release),
// whether it counts (`sessionState`), when it is extended (`touchIfDue`, the only caller of
// `signin_session_touch`) and the freshness check of a step-up (`assertFreshSignIn`).
import { ERRORS, SIGNIN_FIRST_FACTORS, type SigninRequiredData } from '@erp/api-contract';
import { platformApi } from '@erp/db';
import { ORPCError } from '@orpc/server';
import { SSO_METHOD } from '../sso/connections.ts';

const DAY = 86400;

/**
 * The methods that hold a second factor: a passkey counts as both factors (design 2.5), and so does a
 * single sign-on, whose second step is the identity provider's (design part 12, 2.20).
 */
export const SECOND_FACTOR_METHODS: readonly string[] = [
  'passkey',
  'totp',
  'backup-code',
  SSO_METHOD,
];

/** The method of a support session (design 4.2): outside every policy, never extended. */
export const SUPPORT_METHOD = 'support';

/** The request header that carries the "Stay signed in" choice (design 2.8). */
export const REMEMBER_HEADER = 'x-erp-remember';

/** The null rules of design 3.1: how a column that is null (a row from before the release) reads. */
export const NULL_METHODS: readonly string[] = ['email-code'];
export const NULL_IDLE_SECONDS = 30 * DAY;
export const NULL_REMEMBER = true;

/** The share of the idle limit below which a request extends the session (design 2.8). */
export const TOUCH_SHARE = 0.9;

/** The routes whose first factor the two-factor challenge may follow (library fact L4). */
export const CHALLENGE_ROUTES: readonly string[] = ['/sign-in/email-otp', '/sign-in/email'];

/** The route of the authenticator code: enrolment inside a session, else the challenge. */
export const VERIFY_TOTP_ROUTE = '/two-factor/verify-totp';
export const VERIFY_BACKUP_CODE_ROUTE = '/two-factor/verify-backup-code';
/** The routes that end a two-factor challenge with a session (design 4.2). */
export const CHALLENGE_VERIFY_ROUTES: readonly string[] = [
  VERIFY_TOTP_ROUTE,
  VERIFY_BACKUP_CODE_ROUTE,
];
/** The routes that change the authenticator inside a session. */
export const ENABLE_ROUTE = '/two-factor/enable';
export const DISABLE_ROUTE = '/two-factor/disable';
export const BACKUP_CODES_ROUTE = '/two-factor/generate-backup-codes';
/**
 * The routes where the library replaces the request's session with a new one (its
 * `replaceSession`): the first enrolment code, removing the authenticator, and enabling where
 * it replaces the session. The new row keeps the old one's sign-in time, tenant and limits.
 */
export const REPLACE_ROUTES: readonly string[] = [VERIFY_TOTP_ROUTE, DISABLE_ROUTE, ENABLE_ROUTE];
/** The factors of the authenticator: removing it takes both out of a session's methods. */
const AUTHENTICATOR_METHODS: readonly string[] = ['totp', 'backup-code'];

/** The first factor each route creates a session with (design 4.2, "What a new session gets"). */
const ROUTE_FIRST_FACTOR: Readonly<Record<string, string>> = {
  '/sign-in/email-otp': 'email-code',
  '/sign-in/email': 'password',
  '/passkey/verify-authentication': 'passkey',
};

/** The first factor a route signs in with, or null for a route that is no first factor. */
export const firstFactorOfRoute = (path: string | undefined): string | null =>
  path !== undefined && Object.hasOwn(ROUTE_FIRST_FACTOR, path)
    ? (ROUTE_FIRST_FACTOR[path] as string)
    : null;

/** The first factors the two-factor challenge may follow (the first factors of CHALLENGE_ROUTES). */
export const CHALLENGE_FIRST_FACTORS: readonly string[] = CHALLENGE_ROUTES.map(
  (route) => ROUTE_FIRST_FACTOR[route] as string,
);

/** The library's callback route (`/callback/:id`); the provider is its parameter (fact L14). */
export const CALLBACK_ROUTE = '/callback/:id';
export const CALLBACK_PROVIDERS: readonly string[] = ['google', 'microsoft'];

/** The six columns of design 3.1 as the library names them, nullable. */
export interface SessionSigninFields {
  methods?: readonly string[] | null;
  authenticatedAt?: Date | string | null;
  remember?: boolean | null;
  idleSeconds?: number | null;
  absoluteExpiresAt?: Date | string | null;
  pending?: string | null;
}

/** A session row as the library returns it, as far as the rule reads it. */
export interface SessionRowLike extends SessionSigninFields {
  token?: string;
  createdAt: Date | string;
  expiresAt: Date | string;
  supportStaffId?: string | null;
}

/** A session row read through the null rules. */
export interface SessionSignin {
  methods: string[];
  authenticatedAt: Date;
  remember: boolean;
  idleSeconds: number;
  /** Null for a row from before the release until its first touch sets it. */
  absoluteExpiresAt: Date | null;
  pending: 'second-factor' | null;
}

const toDate = (value: Date | string): Date => (value instanceof Date ? value : new Date(value));

/** The six values of a row, each null read as design 3.1 says. */
export function readSessionSignin(row: SessionRowLike): SessionSignin {
  return {
    methods: row.methods ? [...row.methods] : [...NULL_METHODS],
    authenticatedAt: row.authenticatedAt ? toDate(row.authenticatedAt) : toDate(row.createdAt),
    remember: row.remember ?? NULL_REMEMBER,
    idleSeconds: row.idleSeconds ?? NULL_IDLE_SECONDS,
    absoluteExpiresAt: row.absoluteExpiresAt ? toDate(row.absoluteExpiresAt) : null,
    pending: row.pending === 'second-factor' ? 'second-factor' : null,
  };
}

/** True when `methods` hold a second factor (`SECOND_FACTOR_METHODS`). */
export const hasSecondFactor = (methods: readonly string[]): boolean =>
  methods.some((m) => SECOND_FACTOR_METHODS.includes(m));

/** The first factor of `methods` (one of `SIGNIN_FIRST_FACTORS`), or null. */
export function firstFactorOf(methods: readonly string[]): string | null {
  const first: readonly string[] = SIGNIN_FIRST_FACTORS;
  return methods.find((m) => first.includes(m)) ?? null;
}

/**
 * The methods a session created by the library's route `path` gets, from the route and never
 * from input; `old` is the session the request already has, `step` the first step of the sign-in
 * (the `erp.signin_step` cookie of ./signin-step.ts, already checked to be this person's). Null
 * when the route creates no session this rule knows: the hook then refuses it.
 *
 * - `/sign-in/email-otp`, `/sign-in/email`, `/passkey/verify-authentication`: their first factor.
 * - `/callback/:id`: the provider of `params.id` (`google` or `microsoft`).
 * - `/two-factor/verify-totp` inside a session (enrolment): the old session's methods plus `totp`.
 * - `/two-factor/verify-totp`, `/two-factor/verify-backup-code` after a challenge: the first
 *   factor of `step` (`email-code` or `password`, the only ones a challenge follows) plus `totp`
 *   or `backup-code`; null without a step.
 * - `/two-factor/disable` inside a session: the old session's methods without `totp` and
 *   `backup-code` (the authenticator is gone).
 * - `/two-factor/enable` inside a session: the old session's methods.
 */
export function methodsOfRoute(
  path: string | undefined,
  params: Record<string, string | undefined> | undefined,
  old: SessionRowLike | null | undefined,
  step?: { method: string } | null,
): string[] | null {
  if (path === undefined) return null;
  const first = ROUTE_FIRST_FACTOR[path];
  if (first) return [first];
  if (path === CALLBACK_ROUTE) {
    const provider = params?.id;
    return provider && CALLBACK_PROVIDERS.includes(provider) ? [provider] : null;
  }
  if (old) {
    const methods = readSessionSignin(old).methods;
    if (path === VERIFY_TOTP_ROUTE) return [...methods.filter((m) => m !== 'totp'), 'totp'];
    if (path === DISABLE_ROUTE) return methods.filter((m) => !AUTHENTICATOR_METHODS.includes(m));
    if (path === ENABLE_ROUTE) return methods;
    return null;
  }
  if (CHALLENGE_VERIFY_ROUTES.includes(path)) {
    if (!step || !CHALLENGE_FIRST_FACTORS.includes(step.method)) return null;
    return [step.method, path === VERIFY_TOTP_ROUTE ? 'totp' : 'backup-code'];
  }
  return null;
}

/** What `sessionState` reads of the user: whether they have an authenticator. */
export interface SessionUserLike {
  twoFactorEnabled?: boolean | null;
}

export type SessionState = 'full' | 'pending' | 'insufficient';

/**
 * `insufficient` (rule R-A, its second layer, design 2.10): the user has an authenticator and the
 * session's methods hold no second factor (`SECOND_FACTOR_METHODS`); never for a support session.
 * `pending`: an enrolment-only session (`pending = 'second-factor'`, rule R-B). Else `full`.
 */
export function sessionState(
  session: { methods: readonly string[]; pending: string | null; supportStaffId: string | null },
  user: SessionUserLike,
): SessionState {
  if (session.supportStaffId) return 'full';
  if (user.twoFactorEnabled === true && !hasSecondFactor(session.methods)) return 'insufficient';
  if (session.pending === 'second-factor') return 'pending';
  return 'full';
}

/**
 * True when a request on this row should extend it: not a support session, and either less than
 * 90 % of its idle limit is left or its total limit was never set (a row from before the release,
 * whose total limit is set at its first use, design 3.5). Reads only the row already in hand.
 */
export function touchDue(session: SessionRowLike, now: Date = new Date()): boolean {
  if (session.supportStaffId) return false;
  const signin = readSessionSignin(session);
  if (signin.absoluteExpiresAt === null) return true;
  const left = toDate(session.expiresAt).getTime() - now.getTime();
  return left < signin.idleSeconds * 1000 * TOUCH_SHARE;
}

/**
 * Calls `platform_api.signin_session_touch` when `touchDue` says so, and only then: an ordinary
 * request costs no statement. The new `expires_at`, or null when it did not move (or no call).
 */
export async function touchIfDue(
  session: SessionRowLike,
  now: Date = new Date(),
): Promise<Date | null> {
  if (!session.token || !touchDue(session, now)) return null;
  return platformApi().signin_session_touch(session.token);
}

/** `SIGNIN_REQUIRED` (design 4.6) with its data. */
export function signinRequired(
  data: SigninRequiredData,
  message?: string,
): ORPCError<string, unknown> {
  const { status, message: text } = ERRORS.SIGNIN_REQUIRED;
  return new ORPCError('SIGNIN_REQUIRED', {
    defined: true,
    status,
    message: message ?? text,
    data,
  });
}

/**
 * Throws `SIGNIN_REQUIRED` (`reason: 'fresh'`) when the session's sign-in is more than `seconds`
 * old (a step-up, design 2.7: `SIGNIN_FRESH_SECONDS` = 900).
 */
export function assertFreshSignIn(
  session: { authenticatedAt: Date },
  seconds: number,
  now: Date = new Date(),
): void {
  const age = now.getTime() - session.authenticatedAt.getTime();
  if (!(age <= seconds * 1000)) throw signinRequired({ reason: 'fresh' });
}
