// Talks to Google's sign-in service with the platform's own OAuth client (docs/design/part-05.md
// sections 2.13 and 8). Run with `pnpm test:live signin-google`; skipped unless ERP_LIVE=1 (which
// `pnpm test:live` sets) and GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set. It reads the
// addresses the product configures (`oauthProviders`: Google's discovery document), asks the
// authorize address with our redirect address `https://app.<LIVE_APP_DOMAIN>/api/auth/callback/google`
// (LIVE_APP_DOMAIN defaults to vanyretechnologies.com), which Google must accept, and sends the token
// address a made-up code, which Google must refuse as `invalid_grant` (a wrong client id or secret
// would be `invalid_client`). Nobody signs in: that is done once by hand (docs/HUMAN_TODO.md 9).
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { oauthProviders } from '../../src/auth/signin-providers.ts';

const clientId = (process.env.GOOGLE_CLIENT_ID ?? '').trim();
const clientSecret = (process.env.GOOGLE_CLIENT_SECRET ?? '').trim();
const live = process.env.ERP_LIVE === '1' && clientId !== '' && clientSecret !== '';
const domain = (process.env.LIVE_APP_DOMAIN ?? '').trim() || 'vanyretechnologies.com';
const redirectUri = `https://app.${domain}/api/auth/callback/google`;

/** The discovery document of the address the product configures for Google. */
async function discovery(): Promise<{ authorization_endpoint: string; token_endpoint: string }> {
  const [google] = oauthProviders(['google'], {
    GOOGLE_CLIENT_ID: clientId,
    GOOGLE_CLIENT_SECRET: clientSecret,
  });
  expect(google?.discoveryUrl).toBe('https://accounts.google.com/.well-known/openid-configuration');
  const res = await fetch(google?.discoveryUrl as string);
  expect(res.status).toBe(200);
  return (await res.json()) as { authorization_endpoint: string; token_endpoint: string };
}

describe.skipIf(!live)('live Google sign-in', () => {
  it('accepts our authorize address (client id and redirect address)', async () => {
    const { authorization_endpoint } = await discovery();
    const url = new URL(authorization_endpoint);
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('state', randomBytes(16).toString('base64url'));
    url.searchParams.set('nonce', randomBytes(16).toString('base64url'));
    const res = await fetch(url, { redirect: 'manual' });
    // An unknown client is 401 and a redirect address that is not registered 400; an accepted
    // request goes on to the account chooser.
    expect(res.status, await res.clone().text()).toBeLessThan(400);
    const location = res.headers.get('location') ?? '';
    expect(location).not.toMatch(/[?&]error=|redirect_uri_mismatch|invalid_client/);
  });

  it('answers a made-up code with invalid_grant, not invalid_client', async () => {
    const { token_endpoint } = await discovery();
    const res = await fetch(token_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: `made-up-${randomBytes(12).toString('hex')}`,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
      }),
    });
    const body = (await res.json()) as { error?: string };
    expect(res.status).toBe(400);
    expect(body.error).toBe('invalid_grant');
  });
});
