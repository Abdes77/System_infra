// The deployment switch of docs/design/part-05.md section 2.4: `SIGNIN_METHODS`, a comma list out
// of `password, passkey, google, microsoft, totp`. Empty (the default) means the deployment is
// dormant: only the emailed code exists. Nothing here reads the database.
import { SIGNIN_FIRST_FACTORS } from '@erp/api-contract';

/**
 * The names this build can serve. Each method's step adds its name, so a half-built method cannot
 * be switched on: a built-in name missing here is dropped with a warning whatever `SIGNIN_METHODS`
 * says. A built name is still served only when `SIGNIN_METHODS` names it: with the variable unset
 * the deployment stays dormant whatever this list holds.
 */
export const BUILT_METHODS: string[] = ['password', 'totp', 'passkey', 'google', 'microsoft'];

/**
 * The names `SIGNIN_METHODS` may hold: the first factors but the emailed code, and `totp`. `sso` is
 * no deployment switch either: a workspace's active connection offers it (./signin-policy.ts).
 */
export const SWITCHABLE_METHODS: readonly string[] = [
  ...SIGNIN_FIRST_FACTORS.filter((m) => m !== 'email-code' && m !== 'sso'),
  'totp',
];

/** The providers that also need a client id and a secret. */
const PROVIDER_ENV = {
  google: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
  microsoft: ['MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET'],
} as const;

const warned = new Set<string>();

/** One warning per distinct text and process: the variable is read at every call. */
function warnOnce(text: string): void {
  if (warned.has(text)) return;
  warned.add(text);
  console.warn(text);
}

/** Forgets the warnings given so far (tests only). */
export function resetSigninWarnings(): void {
  warned.clear();
}

type Env = Record<string, string | undefined>;

/**
 * The names in `SIGNIN_METHODS`, checked: unknown names throw; a known name not in `built` is
 * dropped with a warning; `google` and `microsoft` without both client id and secret are dropped
 * with a warning. The list keeps the order of `SWITCHABLE_METHODS`, without repeats. The variable
 * is read at each call.
 */
export function deployedMethods(
  env: Env = process.env,
  built: readonly string[] = BUILT_METHODS,
): string[] {
  const names = (env.SIGNIN_METHODS ?? '')
    .split(',')
    .map((n) => n.trim().toLowerCase())
    .filter((n) => n !== '');
  const unknown = names.filter((n) => !SWITCHABLE_METHODS.includes(n));
  if (unknown.length > 0) {
    throw new Error(
      `SIGNIN_METHODS names ${unknown.map((n) => `"${n}"`).join(', ')}, which is not a sign-in method (known: ${SWITCHABLE_METHODS.join(', ')})`,
    );
  }
  const out: string[] = [];
  for (const name of SWITCHABLE_METHODS) {
    if (!names.includes(name)) continue;
    if (!built.includes(name)) {
      warnOnce(`SIGNIN_METHODS: "${name}" is not built in this release and is ignored`);
      continue;
    }
    const need = PROVIDER_ENV[name as keyof typeof PROVIDER_ENV];
    if (need && !need.every((v) => (env[v] ?? '').trim() !== '')) {
      warnOnce(`SIGNIN_METHODS: "${name}" needs ${need.join(' and ')} and is ignored`);
      continue;
    }
    out.push(name);
  }
  return out;
}

/** True when the deployment offers nothing but the emailed code. */
export function dormant(env: Env = process.env, built: readonly string[] = BUILT_METHODS): boolean {
  return deployedMethods(env, built).length === 0;
}
