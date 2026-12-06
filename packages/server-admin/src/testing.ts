// @erp/server-admin/testing: the staff API without a network. `adminTestApp` takes the staff
// session the app should see; `signInStaff(role)` signs a new staff user in for real (email code,
// then authenticator code) and returns the session cookie. Nothing outside tests imports this file.
import { newId } from '@erp/db/id';
import { type AdminDeps, createAdminApp } from './app.ts';
import {
  createStaffAuth,
  ensureStaffUser,
  STAFF_AUTH_BASE_PATH,
  type StaffAuth,
  staffAuthRouter,
} from './auth/index.ts';
import { newTotpSecret, totpCode } from './auth/totp.ts';
import type { StaffSession } from './gate.ts';

export const ADMIN_TEST_HOST = 'admin.erp.test';

export interface AdminTestOptions extends Omit<AdminDeps, 'getStaffSession'> {
  /** The fake staff session every request carries; `null` for nobody signed in. */
  session: StaffSession | null;
}
export interface AdminCallResult {
  /** The HTTP status. */
  status: number;
  /** The procedure's output, or the error body when the status is not 2xx. */
  data: unknown;
}
export interface AdminTestApp {
  fetch(request: Request): Promise<Response>;
  /** Calls a procedure of the staff API by its dotted name, for example `staff.me`. */
  call(procedure: string, input?: unknown): Promise<AdminCallResult>;
  /** `GET https://admin.erp.test<path>`. */
  get(path: string): Promise<Response>;
}

export function adminTestApp({ session, ...deps }: AdminTestOptions): AdminTestApp {
  const app = createAdminApp({ ...deps, getStaffSession: () => session });
  const fetch = async (request: Request): Promise<Response> => app.fetch(request);
  return {
    fetch,
    async call(procedure, input) {
      const path = procedure.split('.').join('/');
      const res = await fetch(
        new Request(`https://${ADMIN_TEST_HOST}/api/rpc/${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ json: input }),
        }),
      );
      const text = await res.text();
      const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
      return { status: res.status, data: body.json };
    },
    get: (path) => fetch(new Request(`https://${ADMIN_TEST_HOST}${path}`)),
  };
}

// ---- real staff sign-in ----

/** The sign-in codes the test instance delivered, by email address. */
const deliveredCodes = new Map<string, string>();
let testAuth: StaffAuth | undefined;

/** The staff instance of the tests: codes are kept in memory (`staffCode`), not emailed. */
export function staffTestAuth(): StaffAuth {
  testAuth ??= createStaffAuth({ sendCode: async (m) => void deliveredCodes.set(m.email, m.code) });
  return testAuth;
}

/** The newest sign-in code the test instance delivered to an address. */
export const staffCode = (email: string): string | undefined =>
  deliveredCodes.get(email.trim().toLowerCase());

/** The `cookie` request header for the cookies a response sets (cleared ones left out). */
export function cookiesOf(res: Response, before = ''): string {
  const jar = new Map<string, string>();
  for (const part of before.split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name) jar.set(name, value.join('='));
  }
  for (const line of res.headers.getSetCookie()) {
    const [pair = ''] = line.split(';');
    const [name, ...value] = pair.trim().split('=');
    if (!name) continue;
    const cleared = /max-age=0\b/i.test(line) || value.join('=') === '';
    if (cleared) jar.delete(name);
    else jar.set(name, value.join('='));
  }
  return [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
}

/** A request to the staff sign-in routes as a browser on the admin host sends it. */
export function staffAuthRequest(route: string, body?: unknown, cookie = ''): Request {
  const [method = 'GET', path = ''] = route.split(' ');
  const headers: Record<string, string> = { origin: `https://${ADMIN_TEST_HOST}` };
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers['content-type'] = 'application/json';
  return new Request(`https://${ADMIN_TEST_HOST}${STAFF_AUTH_BASE_PATH}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export interface StaffTestUser {
  staffId: string;
  email: string;
  roleKey: string;
  /** The Base32 secret of the enrolled authenticator; null when none is enrolled. */
  totpSecret: string | null;
}

/** A new staff user (unique address) with a role and, unless `enrolled` is false, an authenticator. */
export async function createStaffUser(
  roleKey: string,
  options: { enrolled?: boolean } = {},
): Promise<StaffTestUser> {
  const email = `${roleKey}.${newId().slice(-12)}@staff.test`;
  const totpSecret = options.enrolled === false ? null : newTotpSecret();
  const staffId = await ensureStaffUser(
    { email, name: roleKey, roleKey, totpSecret },
    staffTestAuth(),
  );
  return { staffId, email, roleKey, totpSecret };
}

/** Step 1: the email code. Returns the answer and the cookies it set (the two-factor cookie). */
export async function signInWithEmailCode(
  email: string,
): Promise<{ res: Response; body: Record<string, unknown>; cookie: string }> {
  const router = staffAuthRouter(staffTestAuth());
  const send = await router.fetch(
    staffAuthRequest('POST /email-otp/send-verification-otp', { email, type: 'sign-in' }),
  );
  if (send.status !== 200) throw new Error(`signInStaff: sending a code answered ${send.status}`);
  const otp = staffCode(email);
  if (!otp) throw new Error(`signInStaff: no sign-in code was delivered to ${email}`);
  const res = await router.fetch(staffAuthRequest('POST /sign-in/email-otp', { email, otp }));
  const body = (await res.clone().json()) as Record<string, unknown>;
  return { res, body, cookie: cookiesOf(res) };
}

/** Step 2: the authenticator code, with the cookies of step 1. */
export async function verifyAuthenticatorCode(
  code: string,
  cookie: string,
): Promise<{ res: Response; cookie: string }> {
  const router = staffAuthRouter(staffTestAuth());
  const res = await router.fetch(
    staffAuthRequest('POST /two-factor/verify-totp', { code }, cookie),
  );
  return { res, cookie: cookiesOf(res, cookie) };
}

export interface StaffTestSession extends StaffTestUser {
  /** The `cookie` request header that carries the staff session. */
  cookie: string;
}

/**
 * A new staff user of the role, signed in through the staff router with both steps: the email
 * code, then the authenticator code. The cookie is accepted by `createAdminApp()`.
 */
export async function signInStaff(roleKey: string): Promise<StaffTestSession> {
  const user = await createStaffUser(roleKey);
  const first = await signInWithEmailCode(user.email);
  if (first.res.status !== 200 || first.body.twoFactorRedirect !== true) {
    throw new Error(
      `signInStaff: the email code answered ${first.res.status} without a challenge: ${JSON.stringify(first.body)}`,
    );
  }
  const second = await verifyAuthenticatorCode(totpCode(user.totpSecret as string), first.cookie);
  if (second.res.status !== 200) {
    throw new Error(
      `signInStaff: the authenticator code answered ${second.res.status}: ${await second.res.text()}`,
    );
  }
  return { ...user, cookie: second.cookie };
}

/** The staff API with the real session provider over the test instance. */
export function staffApp(deps: Omit<AdminDeps, 'getStaffSession' | 'staffAuth'> = {}) {
  const app = createAdminApp({ ...deps, staffAuth: staffTestAuth() });
  return {
    fetch: async (request: Request): Promise<Response> => app.fetch(request),
    /** Calls a procedure with a `cookie` header (none when empty). */
    async call(procedure: string, input: unknown, cookie: string): Promise<AdminCallResult> {
      const headers: Record<string, string> = {
        'content-type': 'application/json',
        origin: `https://${ADMIN_TEST_HOST}`,
      };
      if (cookie) headers.cookie = cookie;
      const res = await app.fetch(
        new Request(`https://${ADMIN_TEST_HOST}/api/rpc/${procedure.split('.').join('/')}`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ json: input }),
        }),
      );
      const text = await res.text();
      const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
      return { status: res.status, data: body.json };
    },
  };
}
