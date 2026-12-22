// Talks to Microsoft's sign-in service (Entra ID, the `common` tenant) with the platform's own app
// registration (docs/design/part-05.md sections 2.13 and 8). Run with
// `pnpm test:live signin-microsoft`; skipped unless ERP_LIVE=1 (which `pnpm test:live` sets) and
// MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET are set. It takes the fixed addresses the product
// configures (`oauthProviders`, under Microsoft's own authority), asks the authorize address with
// our redirect address `https://app.<LIVE_APP_DOMAIN>/api/auth/callback/microsoft` (LIVE_APP_DOMAIN
// defaults to vanyretechnologies.com), which Microsoft must accept, and sends the token address a
// made-up code, which Microsoft must refuse as `invalid_grant` (a wrong client id or secret would
// be `invalid_client`). Nobody signs in: that is done once by hand (docs/HUMAN_TODO.md 9).
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MICROSOFT_DEFAULT_AUTHORITY, oauthProviders } from '../../src/auth/signin-providers.ts';

const clientId = (process.env.MICROSOFT_CLIENT_ID ?? '').trim();
const clientSecret = (process.env.MICROSOFT_CLIENT_SECRET ?? '').trim();
const live = process.env.ERP_LIVE === '1' && clientId !== '' && clientSecret !== '';
const domain = (process.env.LIVE_APP_DOMAIN ?? '').trim() || 'vanyretechnologies.com';
const redirectUri = `https://app.${domain}/api/auth/callback/microsoft`;

/** The authorize and token addresses the product configures for Microsoft. */
function addresses(): { authorizationUrl: string; tokenUrl: string } {
  const [microsoft] = oauthProviders(['microsoft'], {
    MICROSOFT_CLIENT_ID: clientId,
    MICROSOFT_CLIENT_SECRET: clientSecret,
  });
  expect(microsoft?.authorizationUrl).toBe(
    `${MICROSOFT_DEFAULT_AUTHORITY}/common/oauth2/v2.0/authorize`,
  );
  return {
    authorizationUrl: microsoft?.authorizationUrl as string,
    tokenUrl: microsoft?.tokenUrl as string,
  };
}

describe.skipIf(!live)('live Microsoft sign-in', () => {
  it('accepts our authorize address (client id and redirect address)', async () => {
    const url = new URL(addresses().authorizationUrl);
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('response_mode', 'query');
    url.searchParams.set('scope', 'openid profile email');
    url.searchParams.set('state', randomBytes(16).toString('base64url'));
    const res = await fetch(url, { redirect: 'manual' });
    const text = await res.text();
    expect(res.status).toBeLessThan(400);
    // The errors Microsoft shows for an unknown application (AADSTS700016), a redirect address
    // that is not registered (AADSTS50011) or a request it cannot read (AADSTS900144, AADSTS90014).
    expect(text).not.toMatch(/AADSTS(700016|50011|900144|90014)\b/);
    expect(res.headers.get('location') ?? '').not.toMatch(/[?&]error=/);
  });

  it('answers a made-up code with invalid_grant, not invalid_client', async () => {
    const res = await fetch(addresses().tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: `made-up-${randomBytes(12).toString('hex')}`,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        scope: 'openid profile email',
      }),
    });
    const body = (await res.json()) as { error?: string };
    expect(res.status).toBe(400);
    expect(body.error).toBe('invalid_grant');
  });
});
