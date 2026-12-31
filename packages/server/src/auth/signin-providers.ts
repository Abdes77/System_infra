// The Google and Microsoft providers of docs/design/part-05.md section 2.13 and the start-up checks
// of the sign-in switches. This is the one file where the provider addresses are configured
// (tools/checks/egress-allow.json): the sign-in library, configured here through `oauthProviders`,
// calls the fixed Google and Microsoft hosts (discovery, token, keys) with the platform's own
// client credentials. The two override addresses `GOOGLE_OIDC_DISCOVERY_URL` and
// `MICROSOFT_AUTHORITY` (the stand-in of tools/idp-mock) are refused outside local environments
// (`assertSigninConfig`); no tenant setting chooses a host.
import { validateToken } from 'better-auth/oauth2';
import type { genericOAuth } from 'better-auth/plugins';
// A cycle (./instance.ts imports `oauthProviders` from here): `LOCAL_ENVS` is read only inside
// `assertSigninConfig`, never while the modules load.
import { LOCAL_ENVS } from './instance.ts';
import { deployedMethods } from './signin-methods.ts';

type Env = Record<string, string | undefined>;

const setting = (env: Env, name: string): string => (env[name] ?? '').trim();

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

/**
 * Microsoft: a `genericOAuth` provider `microsoft` (the fallback of library fact L10, see
 * `oauthProviders`) with fixed addresses of the `common` tenant under `MICROSOFT_AUTHORITY`, only
 * the three scopes. `disableProfilePhoto` and `disableDefaultScope` are the built-in provider's
 * settings design 2.13 names; the generic provider fetches no photo and asks only `scope`.
 */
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

/** Microsoft's own sign-in authority, unless a local environment points `MICROSOFT_AUTHORITY` elsewhere. */
export const MICROSOFT_DEFAULT_AUTHORITY = 'https://login.microsoftonline.com';

/** The claims of a Microsoft identity token that the provider reads. */
interface MicrosoftClaims {
  iss?: unknown;
  tid?: unknown;
  oid?: unknown;
  email?: unknown;
  email_verified?: unknown;
  verified_primary_email?: unknown;
  verified_secondary_email?: unknown;
  name?: unknown;
}

/**
 * The person a Microsoft identity token names, or null when the token is not sound: signed (RS256)
 * by a key Microsoft published at `<authority>/common/discovery/v2.0/keys`, for this client,
 * issued by `<authority>/<tid>/v2.0` of its own `tid`, with an `oid`. The address counts as
 * verified (design 2.13, rule 1) only when the token says `email_verified: true`, or, only when
 * the token has no `email_verified` claim at all, lists it in `verified_primary_email` or
 * `verified_secondary_email`: `email_verified: false` stays unverified whatever the lists say, and
 * the plain `email` claim (which a work account's admin can set) is never trusted alone.
 */
export async function microsoftUserInfo(
  idToken: string | undefined,
  options: { authority: string; clientId: string },
): Promise<{ id: string; email?: string; emailVerified: boolean; name: string } | null> {
  if (!idToken) return null;
  const { authority, clientId } = options;
  try {
    const { payload } = await validateToken<MicrosoftClaims>(
      idToken,
      `${authority}/${MICROSOFT_PROVIDER.tenantId}/discovery/v2.0/keys`,
      { audience: clientId, algorithms: ['RS256'] },
    );
    const tid = payload.tid;
    if (typeof tid !== 'string' || payload.iss !== `${authority}/${tid}/v2.0`) return null;
    if (typeof payload.oid !== 'string' || payload.oid === '') return null;
    const email = typeof payload.email === 'string' ? payload.email : undefined;
    const listed = (list: unknown): boolean =>
      email !== undefined && Array.isArray(list) && list.includes(email);
    const emailVerified =
      payload.email_verified !== undefined
        ? payload.email_verified === true
        : listed(payload.verified_primary_email) || listed(payload.verified_secondary_email);
    return {
      id: payload.oid,
      ...(email !== undefined ? { email } : {}),
      emailVerified,
      name: typeof payload.name === 'string' ? payload.name : '',
    };
  } catch {
    return null;
  }
}

/**
 * The `genericOAuth` providers of design 2.13, each only when `deployed` holds it. Google from its
 * discovery address, the identity token verified by the library (signature, issuer, audience,
 * nonce, expiry). Microsoft is the fallback of library fact L10 (docs/research/sign-in-methods.md):
 * the built-in provider checks neither the signature nor the issuer of the identity token in the
 * code flow, so it is a `genericOAuth` provider with fixed addresses and `microsoftUserInfo` as its
 * `getUserInfo`; the account is keyed by the token's `oid`.
 */
export function oauthProviders(deployed: readonly string[], env: Env = process.env) {
  const providers: Parameters<typeof genericOAuth>[0]['config'] = [];
  if (deployed.includes('google')) {
    providers.push({
      providerId: GOOGLE_PROVIDER.providerId,
      discoveryUrl:
        setting(env, GOOGLE_PROVIDER.discoveryEnv) || GOOGLE_PROVIDER.defaultDiscoveryUrl,
      clientId: setting(env, GOOGLE_PROVIDER.clientIdEnv),
      clientSecret: setting(env, GOOGLE_PROVIDER.clientSecretEnv),
      scopes: [...GOOGLE_PROVIDER.scopes],
      requireIdTokenVerification: GOOGLE_PROVIDER.requireIdTokenVerification,
    });
  }
  if (deployed.includes('microsoft')) {
    const authority = (
      setting(env, MICROSOFT_PROVIDER.authorityEnv) || MICROSOFT_DEFAULT_AUTHORITY
    ).replace(/\/+$/, '');
    const clientId = setting(env, MICROSOFT_PROVIDER.clientIdEnv);
    const common = `${authority}/${MICROSOFT_PROVIDER.tenantId}`;
    providers.push({
      providerId: MICROSOFT_PROVIDER.providerId,
      clientId,
      clientSecret: setting(env, MICROSOFT_PROVIDER.clientSecretEnv),
      authorizationUrl: `${common}/oauth2/v2.0/authorize`,
      tokenUrl: `${common}/oauth2/v2.0/token`,
      scopes: [...MICROSOFT_PROVIDER.scope],
      getUserInfo: (tokens) => microsoftUserInfo(tokens.idToken, { authority, clientId }),
    });
  }
  return providers;
}

/** The two settings that stand in for the real providers: local environments only. */
export const LOCAL_ONLY_SETTINGS = ['GOOGLE_OIDC_DISCOVERY_URL', 'MICROSOFT_AUTHORITY'] as const;

/**
 * The start-up warning of a deployment whose `SIGNIN_METHODS` is set and lacks `totp`
 * (docs/DECISIONS.md, T05 plan review round 1): the authenticator's challenge routes then answer
 * 404 while rule R-A still refuses a session without the second factor, so a person who enrolled
 * an authenticator can sign in only with a passkey. And a saved policy that requires a second factor
 * goes on requiring it (J-3): whoever has none yet cannot enrol one.
 */
export const TOTP_REMOVED_WARNING =
  'SIGNIN_METHODS is set without "totp": the authenticator challenge routes answer 404, so a person who has an authenticator cannot finish an emailed-code or password sign-in and can sign in only with a passkey, and a workspace that requires a second factor keeps out everybody who has none yet (pnpm signin:rules names them). Never remove "totp" once anyone has enrolled (going back to dormant counts).';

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
