// What the second-factor page asks the server, and what an answer means. Plain `fetch`: a query or
// mutation of the app's client would keep the inputs and answers, which are secrets here. An answer
// is read by its status and `code`, never by its text. The good answer of a `verify-*` route holds
// the raw session token: its body is never read. `trustDevice` is never sent.
import { emitAppEvent } from '../api';

/** What an answer other than "yes" means for the page. */
export type Refusal =
  | { is: 'wrong'; problem: 'wrongCode' | 'wrongBackup' | 'wrongPassword' }
  /** Two backup codes at once: the same one may be tried again. */
  | { is: 'again' }
  /** Too many calls. `early`: from this address, so nothing was looked at; else the server is busy. */
  | { is: 'wait'; seconds: number; early: boolean }
  | { is: 'unavailable' }
  /** The authenticator was never confirmed: only a backup code lets this person in. */
  | { is: 'halfEnrolled' }
  /** `noSignIn`: there was no sign-in under way any more, so nothing was done with the code. */
  | { is: 'ended'; why: EndedWhy; noSignIn?: true }
  /** No answer, or a failure of the server: what was asked may have been done all the same. */
  | { is: 'lost' };
export type Outcome = { is: 'ok' } | Refusal;
export type EndedWhy =
  | 'expired'
  | 'tooMany'
  | 'locked'
  | 'networkRefused'
  | 'elsewhere'
  /** Of a set-up of one's own free will: the sign-in is not recent enough for it. */
  | 'tooOld';

/** What a new authenticator needs, shown once. */
export interface Enrolment {
  uri: string;
  secret: string;
  codes: string[];
}

export interface SessionState {
  session: 'none' | 'pending' | 'full';
  /** Whether an authenticator can be used here at all. */
  authenticator: boolean;
}

type Route = 'enable' | 'verify-totp' | 'verify-backup-code';

/** Longer than any answer takes; a call that hangs is one without an answer. */
const ANSWER_LIMIT_MS = 20_000;
/** The window of the server's limit per address, for an answer that does not say how long. */
const WAIT_SECONDS = 60;

/** The answer, or null without one. */
export async function call(path: string, body?: unknown): Promise<Response | null> {
  try {
    const res = await fetch(path, {
      cache: 'no-store',
      signal: AbortSignal.timeout(ANSWER_LIMIT_MS),
      headers: { 'content-type': 'application/json', 'x-build-id': __BUILD_ID__ },
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
    });
    return res.ok || (res.status >= 400 && res.status < 500) ? res : null;
  } catch {
    return null;
  }
}

/**
 * The `code` of a refusal. The sign-in routes answer it at the top; what stands before every route
 * (a build too old, a busy server) answers in the form of the API, under `json`.
 */
export async function codeOf(res: Response): Promise<string | undefined> {
  try {
    const body: unknown = await res.json();
    const said = body as { code?: unknown; json?: { code?: unknown } | null } | null;
    const code = said?.code ?? said?.json?.code;
    return typeof code === 'string' ? code : undefined;
  } catch {
    return undefined;
  }
}

/** This build is too old for the server: nothing was done, and the app offers the reload. */
export function tooOld(code: string | undefined): boolean {
  if (code !== 'REFRESH_REQUIRED') return false;
  emitAppEvent('refresh-required');
  return true;
}

const ended = (why: EndedWhy): Refusal => ({ is: 'ended', why });

async function refusal(route: Route, res: Response): Promise<Refusal> {
  const code = await codeOf(res);
  if (tooOld(code)) return { is: 'lost' };
  switch (`${res.status} ${code ?? ''}`) {
    case '401 INVALID_CODE':
      return { is: 'wrong', problem: 'wrongCode' };
    case '401 INVALID_BACKUP_CODE':
      return { is: 'wrong', problem: 'wrongBackup' };
    case '400 INVALID_PASSWORD':
      return { is: 'wrong', problem: 'wrongPassword' };
    case '400 TOTP_NOT_ENABLED':
      return route === 'verify-totp' ? { is: 'halfEnrolled' } : ended('expired');
    case '429 ACCOUNT_TEMPORARILY_LOCKED':
      return ended('locked');
    case '400 TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE':
      return ended('tooMany');
    case '403 NETWORK_NOT_ALLOWED':
      return ended('networkRefused');
    case '400 TOTP_ALREADY_ENABLED':
      return ended('elsewhere');
    case '401 INVALID_TWO_FACTOR_COOKIE':
      return { is: 'ended', why: 'expired', noSignIn: true };
  }
  if (res.status === 429) {
    const seconds = Math.ceil(
      Number(res.headers.get('x-retry-after') ?? res.headers.get('retry-after')),
    );
    return {
      is: 'wait',
      seconds: seconds > 0 ? Math.min(seconds, 3600) : WAIT_SECONDS,
      early: code === undefined,
    };
  }
  if (res.status === 409 && route === 'verify-backup-code') return { is: 'again' };
  if (res.status === 404) return { is: 'unavailable' };
  return ended('expired');
}

/** The session this browser has here; null without an answer. Never `me.get`: see the plan. */
export async function readSession(): Promise<SessionState | null> {
  const res = await call('/api/signin/options');
  if (!res) return null;
  if (!res.ok) {
    tooOld(await codeOf(res));
    return null;
  }
  try {
    const { session, authenticator } = (await res.json()) as Record<string, unknown>;
    if (session !== 'none' && session !== 'pending' && session !== 'full') return null;
    return { session, authenticator: authenticator === true };
  } catch {
    return null;
  }
}

/** Whose session this browser has here, and whether that person has an authenticator already. */
export interface Account {
  id: string;
  email: string;
  authenticator: boolean;
}

/** That person; null for nobody, undefined without an answer. The session in the answer is not kept. */
export async function readAccount(): Promise<Account | null | undefined> {
  const res = await call('/api/auth/get-session');
  if (!res) return undefined;
  if (res.status === 401) return null;
  if (!res.ok) {
    tooOld(await codeOf(res));
    return undefined;
  }
  try {
    const answer = await res.json();
    if (answer === null) return null;
    const { id, email, twoFactorEnabled } = answer.user;
    if (typeof id !== 'string' || typeof email !== 'string') return undefined;
    return { id, email, authenticator: twoFactorEnabled === true };
  } catch {
    return undefined;
  }
}

/** The Base32 secret of an `otpauth://totp/...?secret=...` address. */
export function secretOf(uri: string): string {
  try {
    return new URL(uri).searchParams.get('secret') ?? '';
  } catch {
    return '';
  }
}

/** Makes a new secret and new backup codes, in the place of any that were never confirmed. */
export async function enable(
  issuer: string,
  password?: string,
): Promise<{ is: 'started'; enrolment: Enrolment } | Refusal> {
  const res = await call('/api/auth/two-factor/enable', {
    issuer,
    ...(password === undefined ? {} : { password }),
  });
  if (!res) return { is: 'lost' };
  if (!res.ok) return refusal('enable', res);
  try {
    const { totpURI: uri, backupCodes: codes } = (await res.json()) as Record<string, unknown>;
    if (typeof uri !== 'string' || !Array.isArray(codes) || codes.length === 0) {
      return { is: 'lost' };
    }
    const secret = secretOf(uri);
    return secret ? { is: 'started', enrolment: { uri, secret, codes } } : { is: 'lost' };
  } catch {
    return { is: 'lost' };
  }
}

/** Sends a code of the app, or a backup code. */
export async function verify(route: Exclude<Route, 'enable'>, code: string): Promise<Outcome> {
  const res = await call(`/api/auth/two-factor/${route}`, { code });
  if (!res) return { is: 'lost' };
  return res.ok ? { is: 'ok' } : refusal(route, res);
}

/** A typed app code: Arabic-Indic and Persian digits become 0-9, spaces go. */
export const appCode = (typed: string): string =>
  typed
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\s/g, '');

/** A typed backup code: spaces go, the hyphen after five characters is added; the case stays. */
export function backupCode(typed: string): string {
  const code = typed.replace(/\s/g, '');
  return code.includes('-') || code.length <= 5 ? code : `${code.slice(0, 5)}-${code.slice(5)}`;
}
