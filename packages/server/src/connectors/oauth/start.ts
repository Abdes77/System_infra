// The start of a connection's authorization code flow (autobuild/SPEC.md Q37.62; design part 37
// M2): the one place that makes a state and a PKCE verifier and stores them. The state is 32
// random bytes that only the browser holds; `platform.oauth_states` stores its SHA-256 alone, and
// the verifier only sealed, together with the starter's user id and the host the start request
// came on (the finish of TOAUS05 binds the flow to the starter's session with them, RFC 6749
// 10.12). The box is sealed for the tenant and the owner `oauth_state:<state hash>`, so a box
// copied to another row opens nowhere.
//
// The answer is the vendor's authorize URL and nothing else; the verifier and the state hash
// appear in no answer, audit row, event or error. The redirect URI comes from the environment
// (`oauthRedirectUri`), never from the request.
import { type Actor, commitChange, PlatformApiError, platformApi, type TenantDb } from '@erp/db';
import { getConnector, oauthUsable } from '../registry.ts';
import { SecretsUnavailableError, sealSecrets } from '../secret-box.ts';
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

/** The feature the procedures of `connections.*` need, which every connector call needs too. */
const CORE_FEATURE = 'connectors.core';

export interface StartOAuthFlowInput {
  /** The person who starts the flow; the finish must come from their session. */
  userId: string;
  connectionId: string;
  /** The tenant host the start request came on; the finish must come back to it. */
  host?: string;
  /** The tenant's feature keys that are on. */
  features: readonly string[];
}

/** The owner a state's box is sealed for: the state's own hash. */
export function oauthStateOwner(hash: string): string {
  return `oauth_state:${hash}`;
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
  const { userId, connectionId, host, features } = input;
  if (typeof userId !== 'string' || userId === '') {
    throw new TypeError('startOAuthFlow: no user starts the flow');
  }
  if (host !== undefined && (typeof host !== 'string' || host === '')) {
    throw new TypeError('startOAuthFlow: the host is not a host name');
  }
  if (!Array.isArray(features)) throw new TypeError('startOAuthFlow: no feature list');
  const connection = await readConnection(db, connectionId);
  if (connection === null) throw new ConnectionNotFoundError();
  const def = getConnector(connection.connector);
  if (def?.oauth === undefined) return refuse('oauth_off');
  if (def.oauth.flow !== 'code') return refuse('oauth_flow');
  // The same rule as the finish: `connectors.core`, `connectors.oauth` and the connector's own.
  if (!features.includes(CORE_FEATURE) || !oauthUsable(def, features)) {
    return refuse('connector_off');
  }
  if (connection.status !== 'active') return refuse('connection_disabled');
  const client = oauthClient(def);
  const redirectUri = oauthRedirectUri();
  if (client === null || redirectUri === null) return refuse('oauth_not_configured');

  const state = newState();
  const verifier = newVerifier();
  const hash = stateHash(state);
  const sealed: Record<string, string> = { verifier, userId, ...(host ? { host } : {}) };
  let box: ReturnType<typeof sealSecrets>;
  try {
    box = sealSecrets(db.tenantId, oauthStateOwner(hash), sealed);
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
    url: authorizeUrl(def, {
      clientId: client.id,
      redirectUri,
      state,
      challenge: challengeOf(verifier),
    }),
  };
}
