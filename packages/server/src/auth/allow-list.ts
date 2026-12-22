// The sign-in endpoints of the client instance, by exact method and path below the base path
// (docs/contracts/tenancy.md §7, R34; docs/design/part-05.md 4.4). `authRouter()` (./router.ts)
// forwards a request to the library only when (a) its method and exact path are in AUTH_ALLOWED,
// (b) the path is not in AUTH_PLATFORM_ONLY or the host is the platform address, and (c) the
// sign-in method the route belongs to (AUTH_ROUTE_METHOD) is switched on and, on a tenant host,
// accepted by that tenant's policy; everything else under /api/auth answers 404.
// Every route the library registers must be in exactly one of AUTH_ALLOWED and AUTH_BLOCKED, the
// library's `GET /callback/:id` read as the routes AUTH_CALLBACK_PROVIDERS expands it to: the
// frozen test packages/server/test/contract/auth-routes.test.ts fails on a route in neither.
// Source of the routes: docs/research/sign-in-library.md (client instance). Of the routes of the
// Stripe plugin only the webhook is allowed (its signature is always verified, see
// ../billing/webhook.ts); subscriptions are bought through Checkout and managed in the billing
// portal, both reached through the API (`signup.*`, `billing.portal`), never through these.

export type AuthRoute = `${'GET' | 'POST'} /${string}`;

export const AUTH_BASE_PATH = '/api/auth';

export const AUTH_ALLOWED: readonly AuthRoute[] = [
  // email code
  'POST /email-otp/send-verification-otp',
  'POST /sign-in/email-otp',
  // session
  'GET /get-session',
  // sign-out
  'POST /sign-out',
  // invitation acceptance
  'POST /organization/accept-invitation',
  // billing: Stripe's webhook
  'POST /stripe/webhook',
  // password (design 2.12): set and changed only with an emailed code
  'POST /sign-in/email',
  'POST /email-otp/request-password-reset',
  'POST /email-otp/reset-password',
  // authenticator (design 2.10)
  'POST /two-factor/enable',
  'POST /two-factor/verify-totp',
  'POST /two-factor/verify-backup-code',
  'POST /two-factor/disable',
  'POST /two-factor/generate-backup-codes',
  // passkey (design 2.11)
  'GET /passkey/generate-authenticate-options',
  'POST /passkey/verify-authentication',
  'GET /passkey/generate-register-options',
  'POST /passkey/verify-registration',
  'POST /passkey/delete-passkey',
  // Google and Microsoft (design 2.13): the start, and the library's `GET /callback/:id` for
  // exactly these two providers (AUTH_CALLBACK_PROVIDERS)
  'POST /sign-in/social',
  'GET /callback/google',
  'GET /callback/microsoft',
];

/** The allowed routes that answer only on the platform address `app.<APP_DOMAIN>` (design 4.4). */
export const AUTH_PLATFORM_ONLY: readonly AuthRoute[] = [
  'POST /two-factor/disable',
  'POST /two-factor/generate-backup-codes',
  'GET /passkey/generate-authenticate-options',
  'POST /passkey/verify-authentication',
  'GET /passkey/generate-register-options',
  'POST /passkey/verify-registration',
  'POST /passkey/delete-passkey',
  'POST /sign-in/social',
  'GET /callback/google',
  'GET /callback/microsoft',
];

/**
 * The sign-in methods an allowed route belongs to: the route opens when one of them is switched
 * on (`email-code` always is) and, on a tenant host, a first factor among them is in that tenant's
 * effective policy (`totp` is no first factor: switched on is enough). An allowed route not listed
 * belongs to no method and is always open. `POST /sign-in/social` opens with Google or Microsoft;
 * the provider named in its body is checked by the method's own hook (T05S13, `guardSocialStart`).
 */
export const AUTH_ROUTE_METHOD: Readonly<Partial<Record<AuthRoute, readonly string[]>>> = {
  'POST /email-otp/send-verification-otp': ['email-code'],
  'POST /sign-in/email-otp': ['email-code'],
  'POST /sign-in/email': ['password'],
  'POST /email-otp/request-password-reset': ['password'],
  'POST /email-otp/reset-password': ['password'],
  'POST /two-factor/enable': ['totp'],
  'POST /two-factor/verify-totp': ['totp'],
  'POST /two-factor/verify-backup-code': ['totp'],
  'POST /two-factor/disable': ['totp'],
  'POST /two-factor/generate-backup-codes': ['totp'],
  'GET /passkey/generate-authenticate-options': ['passkey'],
  'POST /passkey/verify-authentication': ['passkey'],
  'GET /passkey/generate-register-options': ['passkey'],
  'POST /passkey/verify-registration': ['passkey'],
  'POST /passkey/delete-passkey': ['passkey'],
  'POST /sign-in/social': ['google', 'microsoft'],
  'GET /callback/google': ['google'],
  'GET /callback/microsoft': ['microsoft'],
};

/**
 * A registered route with a parameter, and the only values of that parameter an allowed route
 * names: the library's `GET /callback/:id` is `GET /callback/google` and `GET /callback/microsoft`,
 * nothing else (no other provider, no other letter case, no encoding).
 */
export const AUTH_CALLBACK_PROVIDERS: Readonly<Partial<Record<AuthRoute, readonly string[]>>> = {
  'GET /callback/:id': ['google', 'microsoft'],
};

/** The routes a registered route stands for: its expansion by AUTH_CALLBACK_PROVIDERS, else itself. */
export function expandRoute(route: AuthRoute): AuthRoute[] {
  const values = AUTH_CALLBACK_PROVIDERS[route];
  if (!values) return [route];
  return values.map((v) => route.replace(/:[A-Za-z]+$/, v) as AuthRoute);
}

export const AUTH_BLOCKED: readonly AuthRoute[] = [
  'GET /account-info',
  'POST /callback/:id',
  'POST /change-email',
  'POST /change-password',
  'POST /delete-user',
  'GET /delete-user/callback',
  'POST /email-otp/change-email',
  'POST /email-otp/check-verification-otp',
  'POST /email-otp/request-email-change',
  'POST /email-otp/verify-email',
  'GET /error',
  'POST /forget-password/email-otp',
  'POST /get-access-token',
  'POST /get-session',
  'POST /link-social',
  'GET /list-accounts',
  'GET /list-sessions',
  'GET /ok',
  'POST /organization/cancel-invitation',
  'POST /organization/check-slug',
  'POST /organization/create',
  'POST /organization/delete',
  'GET /organization/get-active-member',
  'GET /organization/get-active-member-role',
  'GET /organization/get-full-organization',
  'GET /organization/get-invitation',
  'GET /organization/get-organization',
  'POST /organization/has-permission',
  'POST /organization/invite-member',
  'POST /organization/leave',
  'GET /organization/list',
  'GET /organization/list-invitations',
  'GET /organization/list-members',
  'GET /organization/list-user-invitations',
  'POST /organization/reject-invitation',
  'POST /organization/remove-member',
  'POST /organization/set-active',
  'POST /organization/update',
  'POST /organization/update-member-role',
  'GET /passkey/list-user-passkeys',
  'POST /passkey/update-passkey',
  'POST /refresh-token',
  'POST /request-password-reset',
  'POST /reset-password',
  'GET /reset-password/:token',
  'POST /revoke-other-sessions',
  'POST /revoke-session',
  'POST /revoke-sessions',
  'POST /send-verification-email',
  'POST /sign-up/email',
  'POST /subscription/billing-portal',
  'POST /subscription/cancel',
  'GET /subscription/list',
  'POST /subscription/restore',
  'GET /subscription/success',
  'POST /subscription/upgrade',
  'POST /two-factor/get-totp-uri',
  'POST /two-factor/send-otp',
  'POST /two-factor/verify-otp',
  'POST /unlink-account',
  'POST /update-session',
  'POST /update-user',
  'GET /verify-email',
  'POST /verify-password',
];
