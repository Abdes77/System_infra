// The secret of the sign-in, for whoever derives a key from it. In a file of its own so that code the
// websites' server loads too (domain-proof.ts through custom-domains.ts) brings no sign-in library into
// that process (`pnpm check:deploy-build`, TWS1). The websites' server never holds AUTH_SECRET.

/** The environments that run only on a developer's machine or in CI, never hosted. */
export const LOCAL_ENVS: ReadonlySet<string> = new Set(['development', 'test']);

/**
 * AUTH_SECRET; a fixed, public secret only in a local environment. Hosted ones (production,
 * preview, staging, ...) must set it: a known secret would let anyone sign session cookies.
 */
export function authSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (secret) return secret;
  const env = (process.env.APP_ENV ?? '').trim().toLowerCase();
  if (LOCAL_ENVS.has(env)) return `local-only-auth-secret-for-${env}-0123456789abcdef`;
  throw new Error('AUTH_SECRET is not set');
}
