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
 * Throws when `SIGNIN_METHODS` is invalid or when a local-only provider setting is set outside
 * a local environment (`APP_ENV` not in `LOCAL_ENVS`). The client API refuses to start then.
 */
export function assertSigninConfig(env: Env = process.env): void {
  deployedMethods(env);
  const appEnv = (env.APP_ENV ?? '').trim().toLowerCase();
  if (LOCAL_ENVS.has(appEnv)) return;
  for (const name of LOCAL_ONLY_SETTINGS) {
    if ((env[name] ?? '').trim() !== '') {
      throw new Error(`${name} may be set only in a local environment (APP_ENV is "${appEnv}")`);
    }
  }
}
