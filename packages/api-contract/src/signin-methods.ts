// The names of the sign-in methods (docs/design/part-05.md section 4.2). Browser-safe: the server
// and the client page import the same lists. A first factor proves who the person is; a second
// factor is asked after it (a passkey counts as both, design 2.5).

/** The first factors a policy may accept; `email-code` is always the fallback. */
export const SIGNIN_FIRST_FACTORS = [
  'email-code',
  'password',
  'passkey',
  'google',
  'microsoft',
] as const;
export type SigninFirstFactor = (typeof SIGNIN_FIRST_FACTORS)[number];

/** The second factors: an authenticator code or one of the saved backup codes. */
export const SIGNIN_SECOND_FACTORS = ['totp', 'backup-code'] as const;
export type SigninSecondFactor = (typeof SIGNIN_SECOND_FACTORS)[number];
