// Talks to a real Microsoft Entra ID and Okta tenant through the product's own OpenID Connect code
// (docs/design/part-12.md sections 2.16 and 8, Q12.65). Run with `pnpm test:live sso`; each vendor is
// skipped unless ERP_LIVE=1 (which `pnpm test:live` sets) and its three settings are set:
// SSO_LIVE_ENTRA_ISSUER, SSO_LIVE_ENTRA_CLIENT_ID, SSO_LIVE_ENTRA_CLIENT_SECRET, and the same with
// OKTA. The application at the vendor has the redirect address
// `https://app.<LIVE_APP_DOMAIN>/api/sso/oidc/callback/<LIVE_CONNECTION_ID>` (LIVE_APP_DOMAIN defaults
// to vanyre.ai; every connection has an address of its own, so this check uses one fixed
// connection id). Per vendor: discovery of the issuer works; the vendor accepts the
// authorization address the product builds; a made-up code is refused as `invalid_grant` (a wrong
// client id or secret would be `invalid_client`). Nobody signs in and SAML is not checked here:
// both are done once by hand (docs/HUMAN_TODO.md 9). No database is used.
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SsoConnection } from '../../src/sso/connections.ts';
import { discoveryWorks } from '../../src/sso/fetch.ts';
import { oidcCallbackUrl, oidcProtocol } from '../../src/sso/oidc.ts';
import { SsoRefused } from '../../src/sso/refusal.ts';
import { sealClientSecret } from '../../src/sso/secrets.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const setting = (name: string): string => (process.env[name] ?? '').trim();
const domain = setting('LIVE_APP_DOMAIN') || 'vanyre.ai';
const origin = `https://app.${domain}`;

/** The connection of this check: its id is part of the redirect address registered at the vendor. */
const LIVE_CONNECTION_ID = '0190f300-0000-7000-8000-0000000550e1';

const VENDORS = [
  { name: 'Microsoft Entra ID', prefix: 'SSO_LIVE_ENTRA' },
  { name: 'Okta', prefix: 'SSO_LIVE_OKTA' },
];

for (const vendor of VENDORS) {
  const issuer = setting(`${vendor.prefix}_ISSUER`);
  const clientId = setting(`${vendor.prefix}_CLIENT_ID`);
  const clientSecret = setting(`${vendor.prefix}_CLIENT_SECRET`);
  const live =
    process.env.ERP_LIVE === '1' && issuer !== '' && clientId !== '' && clientSecret !== '';

  describe.skipIf(!live)(`live company sign-on: ${vendor.name}`, () => {
    const ctx = { tenantId: randomUUID(), origin };
    let connection: SsoConnection;

    beforeAll(() => {
      // The vendor itself, never the file fake; a master key of this run only, for the sealed box.
      vi.stubEnv('FAKE_EGRESS_DIR', '');
      vi.stubEnv('TENANT_SECRETS_KEYS', `live:${randomBytes(32).toString('base64')}`);
      const id = LIVE_CONNECTION_ID;
      connection = {
        id,
        protocol: 'oidc',
        name: vendor.name,
        status: 'active',
        oidc: {
          issuer,
          clientId,
          clientSecret: sealClientSecret(ctx.tenantId, id, clientSecret),
          companyOnly: false,
        },
        saml: null,
        claimMap: {},
        jit: false,
        defaultRoleIds: [],
        version: 1,
      };
    });

    it('discovers the issuer', async () => {
      expect(await discoveryWorks(issuer, clientId)).toBe(true);
    });

    it('accepts our authorization address (client id and redirect address)', async () => {
      const { url } = await oidcProtocol.start(connection, ctx);
      const sent = new URL(url).searchParams;
      expect(sent.get('redirect_uri')).toBe(oidcCallbackUrl(ctx, LIVE_CONNECTION_ID));
      expect(sent.get('redirect_uri')).toBe(
        `${origin}/api/sso/oidc/callback/${LIVE_CONNECTION_ID}`,
      );
      expect(sent.get('code_challenge_method')).toBe('S256');
      expect(sent.get('nonce')).toBeTruthy();

      const res = await fetch(url, { redirect: 'manual' });
      const page = await res.text();
      // Okta refuses an unknown client or redirect address with a 4xx.
      expect(res.status, page.slice(0, 500)).toBeLessThan(400);
      expect(res.headers.get('location') ?? '').not.toMatch(
        /[?&]error=|redirect_uri_mismatch|invalid_client/,
      );
      // Microsoft answers 200 also for its error page, which names the error by an AADSTS code.
      expect(page.match(/AADSTS\d+/)?.[0]).toBeUndefined();
    });

    it('answers a made-up code with invalid_grant, not invalid_client', async () => {
      const { state } = await oidcProtocol.start(connection, ctx);
      // Some providers put their issuer beside the code, and the library then wants it (RFC 9207).
      const document = (await (
        await fetch(`${issuer.replace(/\/$/, '')}/.well-known/openid-configuration`)
      ).json()) as { issuer: string };
      const answer = new URLSearchParams({
        code: `made-up-${randomBytes(12).toString('hex')}`,
        state: state.state,
        iss: document.issuer,
      });
      const refused: unknown = await oidcProtocol.finish(connection, answer, state, ctx).then(
        () => null,
        (error: unknown) => error,
      );
      expect(refused).toBeInstanceOf(SsoRefused);
      const cause = (refused as SsoRefused).cause as { error?: string; message?: string };
      expect(cause.error, cause.message).toBe('invalid_grant');
    });
  });
}
