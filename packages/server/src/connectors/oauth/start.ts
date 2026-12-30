// The start of a connection's authorization code flow (autobuild/SPEC.md Q37.62; design part 37
// M2): the one place that makes a state and a PKCE verifier and stores them. The state is 32
// random bytes that only the browser holds; `platform.oauth_states` stores its SHA-256 alone, and
// the verifier only sealed, together with the starter's user id and the host the start request
// came on (the finish of TOAUS05 binds the flow to the starter's session with them, RFC 6749
// 10.12). The box is sealed for the tenant and the owner `oauth_state:<state hash>`, so a box
// copied to another row opens nowhere.
//
// Beside it a second box, sealed for `oauth_state:<state hash>:connection`, names what the sign-in
// is for: the connection, its connector, and for account hosts the hosts the authorize URL was
// built from (`apiHost`, `oauthHost`). The finish compares them with the row as it is then, so a
// code goes to no other vendor or account than the one the person signed in at, and its tokens to no
// other connection than the one they started from, whatever the state row's own `connection_id`
// says. The `host` of the first box is another thing: the workspace's own host.
//
// The answer is the vendor's authorize URL and nothing else; the verifier and the state hash
// appear in no answer, audit row, event or error. The redirect URI comes from the environment
// (`oauthRedirectUri`), never from the request.
//
// Where the finish sends the browser back to (Q58.112): a caller of this function on the server may
// name a key of `OAUTH_BACK_PATHS`, never an address. The key is a member of the first sealed box
// and of nothing else; no procedure takes one. Without a key the way back is the page of the
// connections, and the box says nothing about it.
import { type Actor, commitChange, PlatformApiError, platformApi, type TenantDb } from '@erp/db';
import { getConnector, oauthFlowUsable } from '../registry.ts';
import {
  openSecrets,
  type SecretBox,
  SecretsUnavailableError,
  sealSecrets,
} from '../secret-box.ts';
import {
  ConnectionInputError,
  ConnectionNotFoundError,
  lockConnection,
  readConnection,
} from '../store.ts';
import { authorizeUrl, oauthClient } from './flow.ts';
import { challengeOf, newVerifier } from './pkce.ts';
import { oauthRedirectUri } from './redirect.ts';
import { newState, stateHash } from './state.ts';
import { OAuthHostChangedError, signInTarget } from './store.ts';

/**
 * The pages a sign-in may come back to besides `/settings/connections`, by the key a caller names.
 * The table is closed: a key that is no own member of it is no key.
 */
export const OAUTH_BACK_PATHS = Object.freeze({
  post_channels: '/settings/post-channels',
} as const);
export type OAuthBackKey = keyof typeof OAUTH_BACK_PATHS;

/** Whether a value is a key of the table (nothing a plain object inherits is one). */
export function isOAuthBackKey(value: unknown): value is OAuthBackKey {
  return typeof value === 'string' && Object.hasOwn(OAUTH_BACK_PATHS, value);
}

export interface StartOAuthFlowInput {
  /** The person who starts the flow; the finish must come from their session. */
  userId: string;
  connectionId: string;
  /** The tenant host the start request came on; the finish must come back to it. */
  host?: string;
  /** The tenant's feature keys that are on. */
  features: readonly string[];
  /**
   * The page the finish sends the browser back to; left out: the page of the connections. A key the
   * server's own code names, never a value of a request.
   */
  back?: OAuthBackKey;
}

/** The owner a state's box is sealed for: the state's own hash. */
export function oauthStateOwner(hash: string): string {
  return `oauth_state:${hash}`;
}

/** The owner the state's second box is sealed for (the connection's id and its `signInTarget`). */
const targetOwner = (hash: string): string => `${oauthStateOwner(hash)}:connection`;

/**
 * What a state says it was opened for: `null` for one opened before the second box existed,
 * `invalid` when that box is there and does not open.
 */
export function openStateTarget(
  tenantId: string,
  hash: string,
  stored: unknown,
): Record<string, string> | null | 'invalid' {
  if (typeof stored !== 'object' || stored === null || !Object.hasOwn(stored, 'connection')) {
    return null;
  }
  try {
    const { connection } = stored as { connection: SecretBox };
    return openSecrets(tenantId, targetOwner(hash), connection);
  } catch {
    return 'invalid';
  }
}

const refuse = (code: string): never => {
  throw new ConnectionInputError([{ path: 'connectionId', code }]);
};

/**
 * Starts the authorization code flow of a connection and answers the vendor's URL. Throws
 * `ConnectionNotFoundError` for no connection of this tenant (also a malformed id), and
 * `ConnectionInputError` with one issue at `connectionId`: `oauth_off`, `oauth_flow`,
 * `connector_off`, `connection_disabled`, `oauth_not_configured`, `secrets_unavailable` or
 * `oauth_state_limit`.
 */
export async function startOAuthFlow(
  db: TenantDb,
  actor: Actor,
  input: StartOAuthFlowInput,
): Promise<{ url: string }> {
  const { userId, connectionId, host, features, back } = input;
  if (typeof userId !== 'string' || userId === '') {
    throw new TypeError('startOAuthFlow: no user starts the flow');
  }
  if (host !== undefined && (typeof host !== 'string' || host === '')) {
    throw new TypeError('startOAuthFlow: the host is not a host name');
  }
  if (!Array.isArray(features)) throw new TypeError('startOAuthFlow: no feature list');
  if (back !== undefined && !isOAuthBackKey(back)) {
    throw new TypeError('startOAuthFlow: not a key of a page to come back to');
  }
  const connection = await readConnection(db, connectionId);
  if (connection === null) throw new ConnectionNotFoundError();
  const def = getConnector(connection.connector);
  if (def?.oauth === undefined) return refuse('oauth_off');
  if (def.oauth.flow !== 'code') return refuse('oauth_flow');
  // The one rule of the finish and the refresh too (`oauthFlowUsable`): `connectors.core`,
  // `connectors.oauth` and the connector's own.
  if (!oauthFlowUsable(def, features)) {
    return refuse('connector_off');
  }
  if (connection.status !== 'active') return refuse('connection_disabled');
  const client = oauthClient(def);
  const redirectUri = oauthRedirectUri();
  if (client === null || redirectUri === null) return refuse('oauth_not_configured');

  // From the one read above: the hosts sealed are the hosts of the URL. A connection changed after
  // it is found by the finish.
  let target: Record<string, string>;
  try {
    target = { connectionId: connection.id, ...signInTarget(connection, def) };
  } catch (error) {
    if (error instanceof OAuthHostChangedError) return refuse('secrets_unavailable');
    throw error;
  }

  const state = newState();
  const verifier = newVerifier();
  const hash = stateHash(state);
  const sealed: Record<string, string> = {
    verifier,
    userId,
    ...(host ? { host } : {}),
    ...(back ? { back } : {}),
  };
  let box: SecretBox & { connection: SecretBox };
  try {
    box = {
      ...sealSecrets(db.tenantId, oauthStateOwner(hash), sealed),
      connection: sealSecrets(db.tenantId, targetOwner(hash), target),
    };
  } catch (error) {
    if (error instanceof SecretsUnavailableError) return refuse('secrets_unavailable');
    throw error;
  }
  try {
    await platformApi().oauth_state_put(hash, db.tenantId, connection.id, box);
  } catch (error) {
    if (error instanceof PlatformApiError && error.code === 'OAUTH_STATE_LIMIT') {
      return refuse('oauth_state_limit');
    }
    // `TENANT_NOT_FOUND` (a tenant closed meanwhile) and anything else: an error, no answer.
    throw error;
  }

  const connector = def.key;
  await commitChange(db, {
    actor,
    action: 'connection.oauth.start',
    object: { kind: 'connection', id: connection.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      if ((await lockConnection(tx, connection.id, 'key share')) === null) {
        throw new ConnectionNotFoundError();
      }
    },
    // The connector only: no state, hash, verifier or URL.
    audit: () => ({ connector }),
    events: () => [{ topic: 'connection.oauth.started', payload: { connectionId: connection.id } }],
  });

  return {
    url: authorizeUrl(
      def,
      { clientId: client.id, redirectUri, state, challenge: challengeOf(verifier) },
      connection.settings,
    ),
  };
}
