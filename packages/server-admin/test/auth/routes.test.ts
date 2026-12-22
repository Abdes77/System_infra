// The staff sign-in instance is contained (R21): every route it registers is either on the
// allow-list or explicitly blocked, and only an allowed route reaches the library.
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  createStaffAuth,
  STAFF_AUTH_ALLOWED,
  STAFF_AUTH_BLOCKED,
  STAFF_PASSKEY_FRESH_ROUTES,
  STAFF_PASSKEY_FRESH_SECONDS,
  STAFF_PASSKEY_SESSION_ROUTES,
  staffAuthRouter,
} from '../../src/auth/index.ts';
import { staffAuthRequest } from '../../src/testing.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

const allowed: readonly string[] = STAFF_AUTH_ALLOWED;
const blocked: readonly string[] = STAFF_AUTH_BLOCKED;

/**
 * The two steps of sign-in, enrolment, the session and sign-out, and the six passkey routes of
 * docs/design/part-05.md 4.7: nothing else.
 */
const EXPECTED_ALLOWED = [
  'GET /get-session',
  'GET /passkey/generate-authenticate-options',
  'GET /passkey/generate-register-options',
  'GET /passkey/list-user-passkeys',
  'POST /email-otp/send-verification-otp',
  'POST /passkey/delete-passkey',
  'POST /passkey/verify-authentication',
  'POST /passkey/verify-registration',
  'POST /sign-in/email-otp',
  'POST /sign-out',
  'POST /two-factor/enable',
  'POST /two-factor/verify-totp',
];

/** The passkey routes that work inside a session; the first, second and fourth add or remove one. */
const EXPECTED_SESSION_ROUTES = [
  'GET /passkey/generate-register-options',
  'POST /passkey/verify-registration',
  'GET /passkey/list-user-passkeys',
  'POST /passkey/delete-passkey',
];

describe('the staff sign-in instance behind staffAuthRouter', () => {
  const auth = createStaffAuth({ sendCode: async () => {} });
  const registered = (): string[] =>
    Object.values(auth.api)
      .filter((e) => e.path)
      .flatMap((e) => [e.options?.method ?? 'GET'].flat().map((m) => `${m} ${e.path}`));

  it('every route the library registers is allowed or explicitly blocked', () => {
    expect(registered().length).toBeGreaterThan(50);
    expect(registered().filter((r) => !allowed.includes(r) && !blocked.includes(r))).toEqual([]);
    expect(allowed.filter((r) => blocked.includes(r))).toEqual([]);
  });

  it('lists no route the library does not register', () => {
    expect([...allowed, ...blocked].filter((r) => !registered().includes(r))).toEqual([]);
  });

  it('allows exactly the sign-in, enrolment, passkey, session and sign-out routes', () => {
    expect([...allowed].sort()).toEqual(EXPECTED_ALLOWED);
  });

  it('gates the four passkey routes that work inside a session, three of them on freshness', () => {
    expect([...STAFF_PASSKEY_SESSION_ROUTES]).toEqual(EXPECTED_SESSION_ROUTES);
    expect([...STAFF_PASSKEY_FRESH_ROUTES].sort()).toEqual(
      EXPECTED_SESSION_ROUTES.filter((r) => r !== 'GET /passkey/list-user-passkeys').sort(),
    );
    expect(STAFF_PASSKEY_FRESH_SECONDS).toBe(900);
    for (const route of STAFF_PASSKEY_SESSION_ROUTES) expect(allowed).toContain(route);
    // Renaming a passkey is not needed: blocked.
    expect(blocked).toContain('POST /passkey/update-passkey');
  });

  it('the gated passkey routes answer 401 without a session, before the library', async () => {
    const handler = vi.spyOn(auth, 'handler');
    const router = staffAuthRouter(auth);
    for (const route of STAFF_PASSKEY_SESSION_ROUTES) {
      const [method = 'GET'] = route.split(' ');
      const res = await router.fetch(staffAuthRequest(route, method === 'POST' ? {} : undefined));
      expect(res.status, route).toBe(401);
      expect(await res.json(), route).toMatchObject({ code: 'SECOND_FACTOR_REQUIRED' });
    }
    expect(handler).not.toHaveBeenCalled();
    // The passkey sign-in routes need no session: they reach the library.
    const start = await router.fetch(
      staffAuthRequest('GET /passkey/generate-authenticate-options'),
    );
    expect(start.status).toBe(200);
    expect(handler).toHaveBeenCalledTimes(1);
    handler.mockRestore();
  });

  it('blocks every admin-plugin, password, account and backup-code route', () => {
    const sensitive = registered().filter((r) =>
      /\/(admin|two-factor\/(disable|get-totp-uri|generate-backup-codes|verify-backup-code|send-otp|verify-otp))|password|sign-up|delete-user|update-user|change-email/.test(
        r,
      ),
    );
    expect(sensitive.length).toBeGreaterThan(15);
    expect(sensitive.filter((r) => !blocked.includes(r))).toEqual([]);
  });

  it('only an allowed route reaches the library; every other answers 404', async () => {
    const handler = vi.spyOn(auth, 'handler');
    const router = staffAuthRouter(auth);
    const others = registered().filter((r) => !allowed.includes(r));
    others.push('GET /sign-out', 'POST /sign-out/', 'POST /no-such-route', 'GET /');
    const open: string[] = [];
    for (const route of others) {
      const [method = 'GET', path = ''] = route.split(' ');
      const res = await router.fetch(
        staffAuthRequest(
          `${method} ${path.replace(/:\w+/g, 'x')}`,
          method === 'POST' ? {} : undefined,
        ),
      );
      if (res.status !== 404) open.push(`${route} answered ${res.status}`);
    }
    expect(open).toEqual([]);
    expect(handler).not.toHaveBeenCalled();
    expect((await router.fetch(staffAuthRequest('GET /get-session'))).status).toBe(200);
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
