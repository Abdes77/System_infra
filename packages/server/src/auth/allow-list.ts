// The sign-in endpoints of the client instance, by exact method and path below the base path
// (docs/contracts/tenancy.md §7, R34). `authRouter()` forwards a request to the library only
// when its method and path are in AUTH_ALLOWED; everything else under /api/auth answers 404.
// Every route the library registers must be in exactly one of the two lists: the frozen test
// packages/server/test/contract/auth-routes.test.ts fails on a route in neither.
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
];

export const AUTH_BLOCKED: readonly AuthRoute[] = [
  'GET /account-info',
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
  'POST /subscription/billing-portal',
  'POST /subscription/cancel',
  'GET /subscription/list',
  'POST /subscription/restore',
  'GET /subscription/success',
  'POST /subscription/upgrade',
  'POST /unlink-account',
  'POST /update-session',
  'POST /update-user',
  'GET /verify-email',
  'POST /verify-password',
];
