// The revoke of a connection's OAuth grant at the vendor (autobuild/SPEC.md Q37.65; RFC 7009),
// asked for before `connections.remove` deletes the connection. The removal never depends on the
// vendor: this never throws for the vendor's sake, and the answer is a short code, never a token
// or the vendor's text.
//
// The vendor is called through the gate with no transaction open (design part 8, 2.17). The token
// travels in the body of the request (`revokeRequest`), a form or, for `tokenBody: 'json'`, a JSON
// object, which the gate never records; only the client's Basic proof is a placeholder secret. The refresh token is revoked when there is one (the
// vendor then also ends the access tokens it issued), else the access token. A connection removed twice at once may be revoked twice: the
// vendor answers 200 for an unknown token (RFC 7009 2.2). Token, host and a client of the
// connection's own come from one read of the row: a row that no longer gives its host opens no token (`openTokens`) and asks no vendor.
import type { TenantDb } from '@erp/db';
import { EgressError } from '@erp/egress';
import { egress } from '../../adapters/egress.ts';
import { getConnector } from '../registry.ts';
import { SecretsUnavailableError } from '../secret-box.ts';
import { readConnection } from '../store.ts';
import { revokeRequest } from './flow.ts';
import { clientOf, openTokens } from './store.ts';

/** `ok` (the vendor answered 2xx), `none` (nothing to revoke) or the code of what went wrong. */
export type RevokeOutcome = string;

/**
 * Asks the vendor to forget the grant of a connection. `none` when the connection is gone, its
 * connector has no `oauth.revokeUrl`, or its box holds no token.
 */
export async function revokeTokens(db: TenantDb, connectionId: string): Promise<RevokeOutcome> {
  try {
    const row = await readConnection(db, connectionId);
    if (row === null) return 'none';
    const def = getConnector(row.connector);
    if (def?.oauth?.revokeUrl === undefined) return 'none';
    const { accessToken, refreshToken } = openTokens(row, def);
    const token = refreshToken ?? accessToken;
    if (token === undefined) return 'none';
    const client = clientOf(row, def);
    if (client === null) return 'oauth_not_configured';
    const { request, secrets, policy } = revokeRequest(
      def,
      client,
      token,
      refreshToken !== undefined ? 'refresh_token' : 'access_token',
      row.settings,
    );
    const res = await egress().request({ ...request, secrets }, policy);
    return res.status >= 200 && res.status < 300 ? 'ok' : `http_${res.status}`;
  } catch (error) {
    if (error instanceof EgressError) return error.code;
    if (error instanceof SecretsUnavailableError) return 'secrets_unavailable';
    // Anything else (a vendor-side surprise) must not stop the removal and holds no text here.
    return 'revoke_failed';
  }
}
