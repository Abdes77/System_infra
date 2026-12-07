// The signing secret of the staff instance (docs/ARCHITECTURE.md section 11, R21): its own
// `ADMIN_AUTH_SECRET`, never the client's `AUTH_SECRET`. Unlike the client instance there is no
// local fallback: the admin entry refuses to start without it, in every environment.

/** Why the staff instance may not run with this environment, or null when it may. */
export function adminSecretProblem(env: NodeJS.ProcessEnv = process.env): string | null {
  const secret = env.ADMIN_AUTH_SECRET ?? '';
  if (secret.trim() === '') return 'ADMIN_AUTH_SECRET is not set';
  const client = env.AUTH_SECRET ?? '';
  if (client !== '' && client === secret) return 'ADMIN_AUTH_SECRET must differ from AUTH_SECRET';
  return null;
}

/** ADMIN_AUTH_SECRET; throws when it is unset or equal to AUTH_SECRET. */
export function adminAuthSecret(env: NodeJS.ProcessEnv = process.env): string {
  const problem = adminSecretProblem(env);
  if (problem) throw new Error(problem);
  return env.ADMIN_AUTH_SECRET as string;
}
