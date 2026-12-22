// The sign-in endpoints of the staff instance, by exact method and path below the base path of
// the admin host (docs/ARCHITECTURE.md sections 11 and 13, R21). `staffAuthRouter()` forwards a
// request to the library only when its method and path are in STAFF_AUTH_ALLOWED; everything else
// under /api/auth answers 404. Every route the library registers must be in exactly one of the two
// lists: test/auth/routes.test.ts fails on a route in neither.
// Source of the routes: docs/research/sign-in-library.md (staff instance). Staff users are made by
// server code only (the seed), never by sign-up, the admin plugin's routes or an invitation, and
// the product has no passwords, so none of those routes is reachable.

export type StaffAuthRoute = `${'GET' | 'POST'} /${string}`;

export const STAFF_AUTH_BASE_PATH = '/api/auth';

export const STAFF_AUTH_ALLOWED: readonly StaffAuthRoute[] = [
  // step 1: the email code
  'POST /email-otp/send-verification-otp',
  'POST /sign-in/email-otp',
  // step 2: the authenticator-app code (and enrolment of an authenticator, once)
  'POST /two-factor/verify-totp',
  'POST /two-factor/enable',
  // a passkey instead of both steps (docs/design/part-05.md 2.14 and 4.7)
  'GET /passkey/generate-authenticate-options',
  'POST /passkey/verify-authentication',
  // passkeys of the signed-in staff member: a marked session only, the first two and the last in
  // one no older than 15 minutes (STAFF_PASSKEY_SESSION_ROUTES, checked by ./router.ts)
  'GET /passkey/generate-register-options',
  'POST /passkey/verify-registration',
  'GET /passkey/list-user-passkeys',
  'POST /passkey/delete-passkey',
  // session
  'GET /get-session',
  'POST /sign-out',
];

/**
 * The allowed passkey routes that work inside a session: `staffAuthRouter()` answers 401 before
 * the library unless the session is one the admin API accepts (marked: it passed the second
 * factor or a passkey).
 */
export const STAFF_PASSKEY_SESSION_ROUTES: readonly StaffAuthRoute[] = [
  'GET /passkey/generate-register-options',
  'POST /passkey/verify-registration',
  'GET /passkey/list-user-passkeys',
  'POST /passkey/delete-passkey',
];

/** Of those, the routes that add or remove a passkey: also a session no older than this. */
export const STAFF_PASSKEY_FRESH_ROUTES: readonly StaffAuthRoute[] = [
  'GET /passkey/generate-register-options',
  'POST /passkey/verify-registration',
  'POST /passkey/delete-passkey',
];

/** How old (seconds since sign-in) a session may be to add or remove a passkey. */
export const STAFF_PASSKEY_FRESH_SECONDS = 15 * 60;

export const STAFF_AUTH_BLOCKED: readonly StaffAuthRoute[] = [
  'GET /account-info',
  'POST /admin/ban-user',
  'POST /admin/create-user',
  'GET /admin/get-user',
  'POST /admin/has-permission',
  'POST /admin/impersonate-user',
  'POST /admin/list-user-sessions',
  'GET /admin/list-users',
  'POST /admin/remove-user',
  'POST /admin/revoke-user-session',
  'POST /admin/revoke-user-sessions',
  'POST /admin/set-role',
  'POST /admin/set-user-password',
  'POST /admin/stop-impersonating',
  'POST /admin/unban-user',
  'POST /admin/update-user',
  'GET /callback/:id',
  'POST /callback/:id',
  'POST /change-email',
  'POST /change-password',
  'POST /delete-user',
  'GET /delete-user/callback',
  'POST /email-otp/change-email',
  'POST /email-otp/check-verification-otp',
  'POST /email-otp/request-email-change',
  'POST /email-otp/request-password-reset',
  'POST /email-otp/reset-password',
  'POST /email-otp/verify-email',
  'GET /error',
  'POST /forget-password/email-otp',
  'POST /get-access-token',
  'POST /get-session',
  'POST /link-social',
  'POST /passkey/update-passkey',
  'GET /list-accounts',
  'GET /list-sessions',
  'GET /ok',
  'POST /refresh-token',
  'POST /request-password-reset',
  'POST /reset-password',
  'GET /reset-password/:token',
  'POST /revoke-other-sessions',
  'POST /revoke-session',
  'POST /revoke-sessions',
  'POST /send-verification-email',
  'POST /sign-in/email',
  'POST /sign-in/social',
  'POST /sign-up/email',
  'POST /two-factor/disable',
  'POST /two-factor/generate-backup-codes',
  'POST /two-factor/get-totp-uri',
  'POST /two-factor/send-otp',
  'POST /two-factor/verify-backup-code',
  'POST /two-factor/verify-otp',
  'POST /unlink-account',
  'POST /update-session',
  'POST /update-user',
  'GET /verify-email',
  'POST /verify-password',
];
