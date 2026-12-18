// The Google and Microsoft provider settings of docs/design/part-05.md section 2.13 as data (the
// plugins that use them come with the method steps) and the start-up checks of the sign-in switches.
import { LOCAL_ENVS } from './instance.ts';
import { deployedMethods } from './signin-methods.ts';

type Env = Record<string, string | undefined>;

/** Google: `genericOAuth` provider `google`; the discovery URL may be moved only locally. */
export const GOOGLE_PROVIDER = {
  providerId: 'google',
  defaultDiscoveryUrl: 'https://accounts.google.com/.well-known/openid-configuration',
  discoveryEnv: 'GOOGLE_OIDC_DISCOVERY_URL',
  clientIdEnv: 'GOOGLE_CLIENT_ID',
  clientSecretEnv: 'GOOGLE_CLIENT_SECRET',
  scopes: ['openid', 'email', 'profile'],
  requireIdTokenVerification: true,
} as const;

/** Microsoft: the built-in provider, the `common` tenant, no photo, only the three scopes. */
export const MICROSOFT_PROVIDER = {
  providerId: 'microsoft',
  tenantId: 'common',
  authorityEnv: 'MICROSOFT_AUTHORITY',
  clientIdEnv: 'MICROSOFT_CLIENT_ID',
  clientSecretEnv: 'MICROSOFT_CLIENT_SECRET',
  scope: ['openid', 'profile', 'email'],
  disableProfilePhoto: true,
  disableDefaultScope: true,
} as const;

/** The two settings that stand in for the real providers: local environments only. */
export const LOCAL_ONLY_SETTINGS = ['GOOGLE_OIDC_DISCOVERY_URL', 'MICROSOFT_AUTHORITY'] as const;

/**
 * The start-up warning of a deployment whose `SIGNIN_METHODS` is set and lacks `totp`
 * (docs/DECISIONS.md, T05 plan review round 1): the authenticator's challenge routes then answer
 * 404 while rule R-A still refuses a session without the second factor, so a person who enrolled
 * an authenticator can sign in only with a passkey.
 */
export const TOTP_REMOVED_WARNING =
  'SIGNIN_METHODS is set without "totp": the authenticator challenge routes answer 404, so a person who has an authenticator cannot finish an emailed-code or password sign-in and can sign in only with a passkey. Never remove "totp" once anyone has enrolled (going back to dormant counts).';

/**
 * Throws when `SIGNIN_METHODS` is invalid or when a local-only provider setting is set outside
 * a local environment (`APP_ENV` not in `LOCAL_ENVS`). The client API refuses to start then.
 * Logs `TOTP_REMOVED_WARNING` when `SIGNIN_METHODS` names anything while `totp` is not deployed.
 */
export function assertSigninConfig(env: Env = process.env): void {
  const deployed = deployedMethods(env);
  if ((env.SIGNIN_METHODS ?? '').trim() !== '' && !deployed.includes('totp')) {
    console.warn(TOTP_REMOVED_WARNING);
  }
  const appEnv = (env.APP_ENV ?? '').trim().toLowerCase();
  if (LOCAL_ENVS.has(appEnv)) return;
  for (const name of LOCAL_ONLY_SETTINGS) {
    if ((env[name] ?? '').trim() !== '') {
      throw new Error(`${name} may be set only in a local environment (APP_ENV is "${appEnv}")`);
    }
  }
}
