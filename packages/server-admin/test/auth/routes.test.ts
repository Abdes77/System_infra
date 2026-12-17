// The staff sign-in instance is contained (R21): every route it registers is either on the
// allow-list or explicitly blocked, and only an allowed route reaches the library.
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  createStaffAuth,
  STAFF_AUTH_ALLOWED,
  STAFF_AUTH_BLOCKED,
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

/** The two steps of sign-in, enrolment, the session and sign-out: nothing else. */
const EXPECTED_ALLOWED = [
  'GET /get-session',
  'POST /email-otp/send-verification-otp',
  'POST /sign-in/email-otp',
  'POST /sign-out',
  'POST /two-factor/enable',
  'POST /two-factor/verify-totp',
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

  it('allows exactly the sign-in, enrolment, session and sign-out routes', () => {
    expect([...allowed].sort()).toEqual(EXPECTED_ALLOWED);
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
