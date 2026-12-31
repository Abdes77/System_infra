// The names of the sign-in methods (docs/design/part-05.md section 4.2). Browser-safe: the server
// and the client page import the same lists. A first factor proves who the person is; a second
// factor is asked after it (a passkey counts as both, design 2.5).

/**
 * The first factors a policy may accept; `email-code` is always the fallback. `sso` (company
 * sign-on, docs/design/part-12.md 2.20) is offered by a workspace's active connection, never by
 * the deployment switch `SIGNIN_METHODS`.
 */
export const SIGNIN_FIRST_FACTORS = [
  'email-code',
  'password',
  'passkey',
  'google',
  'microsoft',
  'sso',
] as const;
export type SigninFirstFactor = (typeof SIGNIN_FIRST_FACTORS)[number];

/** The second factors: an authenticator code or one of the saved backup codes. */
export const SIGNIN_SECOND_FACTORS = ['totp', 'backup-code'] as const;
export type SigninSecondFactor = (typeof SIGNIN_SECOND_FACTORS)[number];
