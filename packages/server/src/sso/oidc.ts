// OpenID Connect sign-on (docs/design/part-12.md 2.16, step T12ES07b) on `openid-client`, with the
// options proven in docs/research/company-sign-on.md (facts S1 to S3): the authorization code flow
// with PKCE `S256`, `state` and `nonce`. The library checks the issuer, the audience, the nonce, the
// expiry and, with `enableNonRepudiationChecks`, the signature of the ID token. Every request goes
// through `ssoFetch`, the gate for outgoing calls.
import * as client from 'openid-client';
import type { ClaimMap, SsoConnection } from './connections.ts';
import { namesOneIssuer, SSO_FETCH_TIMEOUT_MS, ssoFetch } from './fetch.ts';
import type { SsoClaims, SsoContext, SsoProtocol } from './protocol.ts';
import { SsoRefused } from './refusal.ts';
import { openClientSecret } from './secrets.ts';

/**
 * Where the provider sends the browser back to: this path and the connection's id (`connectionView`
 * lists it for every host). Each connection has an address of its own, so that a code one provider
 * gave is never sent to another connection's token endpoint (the mix-up attack, RFC 9700 section
 * 4.4): the route refuses an answer whose address names another connection than the browser's cookie.
 * A provider's own `iss` beside the code is not enough: most send none.
 */
export const OIDC_CALLBACK_PATH = '/api/sso/oidc/callback';

const SCOPE = 'openid email profile';

/** The redirect address of a connection on the host of `ctx`. */
export const oidcCallbackUrl = (ctx: SsoContext, connectionId: string): string =>
  `${ctx.origin}${OIDC_CALLBACK_PATH}/${connectionId}`;

/** Runs a step of the library; what it throws is the refusal's cause. */
async function step<T>(
  code: 'sso_provider_unavailable' | 'sso_response_invalid',
  run: () => T | Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (cause) {
    throw new SsoRefused(code, { cause });
  }
}

/** The library's configuration of a connection, from the issuer's discovery document. */
async function configurationOf(
  connection: SsoConnection,
  tenantId: string,
): Promise<client.Configuration> {
  const { oidc } = connection;
  if (!oidc?.clientSecret) throw new Error('sso: the connection has no OpenID Connect settings');
  const secret = openClientSecret(tenantId, connection.id, oidc.clientSecret);
  return step('sso_provider_unavailable', async () => {
    const config = await client.discovery(
      new URL(oidc.issuer),
      oidc.clientId,
      undefined,
      client.ClientSecretPost(secret),
      {
        [client.customFetch]: ssoFetch(oidc.issuer),
        execute: [client.enableNonRepudiationChecks],
        timeout: SSO_FETCH_TIMEOUT_MS / 1000,
      },
    );
    // Else the library's issuer check passes a token of any Microsoft directory.
    if (!namesOneIssuer(config)) throw new Error('the discovery document names no single issuer');
    return config;
  });
}

const textOf = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

/** The claims under the names the connection takes them from. */
function claimsOf(map: ClaimMap, token: client.IDToken): SsoClaims {
  const claims: Record<string, unknown> = token;
  const emailClaim = map.email ?? 'email';
  // The provider itself says that nobody proved this address (some write it as text): it opens nothing.
  const unproven = emailClaim === 'email' && /^false$/i.test(String(claims.email_verified));
  const name = textOf(claims[map.name ?? 'name']);
  const listed = claims[map.groups ?? 'groups'];
  const groups = (Array.isArray(listed) ? listed : [listed]).filter(
    (group): group is string => typeof group === 'string',
  );
  return {
    subject: token.sub,
    email: unproven ? '' : (textOf(claims[emailClaim]) ?? ''),
    ...(name === undefined ? {} : { name }),
    ...(groups.length === 0 ? {} : { groups }),
  };
}

export const oidcProtocol: SsoProtocol = {
  async start(connection, ctx) {
    const config = await configurationOf(connection, ctx.tenantId);
    const state = client.randomState();
    const nonce = client.randomNonce();
    const codeVerifier = client.randomPKCECodeVerifier();
    const url = await step('sso_provider_unavailable', async () => {
      const to = client.buildAuthorizationUrl(config, {
        redirect_uri: oidcCallbackUrl(ctx, connection.id),
        scope: SCOPE,
        code_challenge: await client.calculatePKCECodeChallenge(codeVerifier),
        code_challenge_method: 'S256',
        nonce,
        state,
      });
      if (to.protocol !== 'https:') throw new Error('the authorization endpoint is not https');
      return to.href;
    });
    return { url, state: { state, nonce, codeVerifier } };
  },

  async finish(connection, input, flow, ctx) {
    const { state, nonce, codeVerifier } = flow;
    // Before anything is asked of the provider; the library compares `state` again.
    if (!nonce || !codeVerifier || input.get('state') !== state) {
      throw new SsoRefused('sso_state_invalid');
    }
    const config = await configurationOf(connection, ctx.tenantId);
    const answer = new URL(oidcCallbackUrl(ctx, connection.id));
    answer.search = input.toString();
    const token = await step('sso_response_invalid', async () => {
      const tokens = await client.authorizationCodeGrant(config, answer, {
        pkceCodeVerifier: codeVerifier,
        expectedNonce: nonce,
        expectedState: state,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      if (!claims) throw new Error('the answer holds no ID token');
      return claims;
    });
    return claimsOf(connection.claimMap, token);
  },
};
