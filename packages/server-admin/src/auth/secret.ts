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

/**
 * Why the staff instance may not run with this environment, or null when it may: the staff side can
 * open neither a tenant's secret box (design 2.14) nor a manager credential it handed over
 * (Q41.410). Names the variable, never its value. The admin app checks it (`start()`, and each
 * call of the hosted function).
 */
export function adminKeysProblem(env: NodeJS.ProcessEnv = process.env): string | null {
  const keys = env.TENANT_SECRETS_KEYS ?? '';
  if (keys !== '') return 'TENANT_SECRETS_KEYS must not be set on the admin API';
  if ((env.ADS_MANAGER_PRIVATE_KEY ?? '') !== '') {
    return 'ADS_MANAGER_PRIVATE_KEY must not be set on the admin API';
  }
  return null;
}

/** ADMIN_AUTH_SECRET; throws when it is unset or equal to AUTH_SECRET. */
export function adminAuthSecret(env: NodeJS.ProcessEnv = process.env): string {
  const problem = adminSecretProblem(env);
  if (problem) throw new Error(problem);
  return env.ADMIN_AUTH_SECRET as string;
}
