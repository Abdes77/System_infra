// The end of a connection's authorization code flow, in two hops (autobuild/SPEC.md Q37.63, Q37.66
// and its "Decisions taken by default"; RFC 6749 10.12). The flow is bound to the signed-in session
// of the person who started it, so an authorize URL sent to someone else's browser connects
// nothing:
//
// 1. `oauthForward`: the vendor sends the browser to the platform's one callback on the app host.
//    It only looks the state up (`oauth_state_peek`, nothing consumed) and names the tenant's own
//    host to go on to: the host the start came on, sealed in the state's box, when it is still a
//    host of that tenant, else the tenant's registered `<subdomain>.<tenantDomain()>`. The tenant
//    comes from the state row alone, never from the request's host or query.
// 2. `finishOAuthFlow`: on that tenant host, the starter's own session (still a member, still
//    holding `config.edit.workflows`, on an active workspace with the features on) takes the state
//    (`oauth_state_take`, once), exchanges the code through the gate with no transaction open and
//    seals the tokens into the connection (`storeTokens`). A connection that is no longer the one
//    the sign-in was opened for (another connector, or another account host) gets no token call,
//    and one that changed during the exchange no token: both are `oauth_state_invalid`.
//
// Where the browser goes in the end (Q58.112): `/settings/connections`, or the page whose key the
// start sealed into the box (`OAUTH_BACK_PATHS`). Every outcome of a state whose box opened holds
// that page, whatever happened; nothing of the request has a say in it.
//
// A vendor that names its code `auth_code` (`codeParam` of the connector's dialect) may send a
// `code` with another value beside it: for its connector `auth_code` alone counts, for every other
// connector `auth_code` is ignored (Q41.403).
//
// Nothing here returns, throws or logs the state, its hash, the code, the verifier, a token or the
// vendor's own text: the answers are codes of `^[a-z0-9_]{1,60}$` and the finish URL the browser
// carries on (which holds the state and the code by design, on the tenant's host only).
import { type Actor, getTenantDb, platformApi, servesDatabase } from '@erp/db';
import { EgressError } from '@erp/egress';
import { egress } from '../../adapters/egress.ts';
import { accessFor } from '../../context.ts';
import { resolveWorkspace, tenantDomain } from '../../domain.ts';
import type { HostInfo } from '../../middleware/context.ts';
import { stageRefusal } from '../../middleware/rpc.ts';
import { authenticate } from '../../middleware/session.ts';
import { runtimeReader } from '../../middleware/tenant-state.ts';
import {
  getConnector,
  hostsForm,
  oauthFeaturesOn,
  oauthFlowUsable,
  platformValues,
} from '../registry.ts';
import { openSecrets, type SecretBox, SecretsUnavailableError } from '../secret-box.ts';
import {
  ConnectionInputError,
  ConnectionNotFoundError,
  type ConnectionRow,
  readConnection,
} from '../store.ts';
import { oauthDialect } from './dialects.ts';
import {
  cleanTokenAnswer,
  clientSecretValues,
  oauthClient,
  readTokenAnswer,
  tokenRequest,
  vendorErrorCode,
} from './flow.ts';
import { isVerifierShape } from './pkce.ts';
import { OAUTH_FINISH_PATH, oauthRedirectUri } from './redirect.ts';
import {
  isOAuthBackKey,
  OAUTH_BACK_PATHS,
  type OAuthBackKey,
  oauthStateOwner,
  openStateTarget,
} from './start.ts';
import { isStateShape, stateHash } from './state.ts';
import { OAuthHostChangedError, signInTarget, storeTokens } from './store.ts';

/** The grant of `connections.*`, read from the published configuration. */
const GRANT = 'config.edit.workflows';
/** The page the finish sends the browser back to on the tenant's host, unless the start named one. */
export const OAUTH_SETTINGS_PATH = '/settings/connections';
/** The longest code taken from a vendor. */
export const MAX_CODE_LENGTH = 2048;

const CODE = /^[a-z0-9_]{1,60}$/;
const CONTROL = /\p{Cc}/u;
/** A code the callback forwards for a vendor's `error` (`vendorErrorCode`). */
const FORWARDED_ERROR = /^oauth_[a-z_]{1,40}$/;
const LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const HOSTNAME = new RegExp(`^(?=.{1,253}$)${LABEL}(?:\\.${LABEL})+$`);
const SUBDOMAIN = new RegExp(`^${LABEL}$`);

/** The parameters of either hop: one state, at most one code and one error. */
export interface OAuthQuery {
  state: string;
  code?: string;
  error?: string;
  /** Every `auth_code` found, in order; left out without one. Only a dialect's connector uses it. */
  authCodes?: readonly string[];
}

/**
 * The query of a callback or finish URL, or null when it does not have exactly one `state` of the
 * shape this platform makes, or has more than one `code` or `error`. Other parameters are ignored.
 */
export function readOAuthQuery(url: string): OAuthQuery | null {
  let params: URLSearchParams;
  try {
    params = new URL(url).searchParams;
  } catch {
    return null;
  }
  const states = params.getAll('state');
  const codes = params.getAll('code');
  const errors = params.getAll('error');
  const authCodes = params.getAll('auth_code');
  if (states.length !== 1 || codes.length > 1 || errors.length > 1) return null;
  const state = states[0];
  if (!isStateShape(state)) return null;
  return {
    state,
    ...(codes[0] !== undefined ? { code: codes[0] } : {}),
    ...(errors[0] !== undefined ? { error: errors[0] } : {}),
    ...(authCodes.length > 0 ? { authCodes } : {}),
  };
}

/**
 * The query name of a connector's code and the code the browser brought under it; more than one
 * `auth_code` is none. An unknown connector (a connection that is gone) uses `code`.
 */
function codeOf(
  query: OAuthQuery,
  connector: string | undefined,
): { name: 'code' | 'auth_code'; code: string | undefined } {
  const dialect = connector === undefined ? undefined : oauthDialect(connector);
  if (dialect?.codeParam !== 'auth_code') return { name: 'code', code: query.code };
  return {
    name: 'auth_code',
    code: query.authCodes?.length === 1 ? query.authCodes[0] : undefined,
  };
}

/** Whether a code is one the token request may carry: 1 to 2048 characters, no control character. */
function codeOk(code: string | undefined): code is string {
  return (
    typeof code === 'string' && code !== '' && code.length <= MAX_CODE_LENGTH && !CONTROL.test(code)
  );
}

/** The opened box of a state (sealed for its tenant and `oauth_state:<hash>`), or null. */
function openStateBox(tenantId: string, hash: string, box: unknown): Record<string, string> | null {
  try {
    return openSecrets(tenantId, oauthStateOwner(hash), box as SecretBox);
  } catch {
    // A box that does not open, for whatever reason, is no box.
    return null;
  }
}

/**
 * The page the opened box names, or undefined for the default: no box, no key (every state of the
 * connections page and of before Q58.112) or a key that is not in the table.
 */
function backOf(box: Record<string, string> | null): OAuthBackPath | undefined {
  if (box === null || !Object.hasOwn(box, 'back')) return undefined;
  return isOAuthBackKey(box.back) ? OAUTH_BACK_PATHS[box.back] : undefined;
}

/** The tenant's registered host, `<subdomain>.<tenantDomain()>`; null when it cannot be built. */
async function registeredHost(tenantId: string): Promise<string | null> {
  const domain = tenantDomain();
  if (domain === '') return null;
  const { subdomain } = await platformApi().email_tenant_info(tenantId);
  const label = (subdomain ?? '').trim().toLowerCase();
  return SUBDOMAIN.test(label) ? `${label}.${domain}` : null;
}

/** The host sealed at the start, when it still names that same (active) tenant; else null. */
async function sealedHost(tenantId: string, host: string | undefined): Promise<string | null> {
  if (typeof host !== 'string') return null;
  const name = host.toLowerCase();
  if (!HOSTNAME.test(name)) return null;
  const ref = await resolveWorkspace(name);
  return ref !== null && ref.tenantId === tenantId && ref.status === 'active' ? name : null;
}

/** Whether another region's deployment serves the tenant's database; asked of the platform only. */
async function servedElsewhere(tenantId: string): Promise<boolean> {
  const runtime = await platformApi().tenant_runtime(tenantId);
  return runtime !== null && !(await servesDatabase(runtime.databaseId));
}

/**
 * Hop 1, the callback on the app host: the absolute finish URL on the state's tenant host, or null
 * (`400`) for a state that is unknown, used, expired or of a tenant that is not active. Consumes
 * nothing. A vendor `error` is forwarded as a code only, never as its text; a code that could
 * never be exchanged is not forwarded (the finish answers `oauth_bad_code`). The state's connection
 * is read only for a query with an `auth_code`, to learn whether its connector uses that name; of a
 * tenant whose database another region's deployment serves it is not read (docs/design/part-31.md
 * 2.18): both names go on, and the finish on the tenant's own host takes the one that counts.
 */
export async function oauthForward(query: OAuthQuery): Promise<string | null> {
  if (!isStateShape(query.state)) return null;
  const hash = stateHash(query.state);
  // Nothing of a tenant is read before this row names one.
  const row = await platformApi().oauth_state_peek(hash);
  if (row === null) return null;
  // The verifier stays in this process: only the host is read from the box.
  const box = openStateBox(row.tenantId, hash, row.codeVerifierBox);
  const host = (await sealedHost(row.tenantId, box?.host)) ?? (await registeredHost(row.tenantId));
  if (host === null) return null;
  const params = new URLSearchParams();
  params.set('state', query.state);
  if (query.error !== undefined) params.set('error', vendorErrorCode(query.error));
  else if (query.authCodes !== undefined && (await servedElsewhere(row.tenantId))) {
    const { authCodes, code } = query;
    if (codeOk(code)) params.set('code', code);
    if (authCodes.length === 1 && codeOk(authCodes[0])) params.set('auth_code', authCodes[0]);
  } else {
    const connection =
      query.authCodes === undefined
        ? null
        : await readConnection(getTenantDb(row.tenantId), row.connectionId);
    const { name, code } = codeOf(query, connection?.connector);
    if (codeOk(code)) params.set(name, code);
  }
  return `https://${host}${OAUTH_FINISH_PATH}?${params.toString()}`;
}

/**
 * The outcome of a finish: `invalid` is the `400` and `network` the `403` of a session outside the
 * workspace's network allow-list (nothing consumed by either); the others are sent back, to `back`
 * when they have it, else to `OAUTH_SETTINGS_PATH`.
 */
export type FinishOutcome =
  | { kind: 'invalid' }
  | { kind: 'network' }
  | { kind: 'ok'; back?: OAuthBackPath }
  | { kind: 'failed'; code: string; back?: OAuthBackPath };

/** A page of the closed table, as a constant: no text of a box or a request is ever one. */
export type OAuthBackPath = (typeof OAUTH_BACK_PATHS)[OAuthBackKey];

export interface FinishInput {
  request: Request;
  /** The host of the request; the finish runs only on a workspace host. */
  host: HostInfo;
  requestId: string;
  query: OAuthQuery;
}

const failed = (code: string): FinishOutcome => ({
  kind: 'failed',
  code: CODE.test(code) ? code : 'oauth_error',
});

/** Who may finish: the session's member, or the refusal that leaves the state alone. */
async function finisherOf(
  input: FinishInput,
  tenantId: string,
  connectionId: string,
  box: Record<string, string> | null,
): Promise<{ ok: true; actor: Actor } | { ok: false; refusal: FinishOutcome }> {
  const refused = (code: string) => ({ ok: false as const, refusal: failed(code) });
  // The tenant's state read now, not from a cache: a workspace locked a moment ago finishes nothing.
  const runtime = await runtimeReader().get(tenantId);
  const features = runtime?.features ?? [];
  const outcome = await authenticate(input.request, input.host, input.requestId, undefined);
  if (!outcome.ok) {
    if (outcome.status === 'NETWORK_NOT_ALLOWED')
      return { ok: false, refusal: { kind: 'network' } };
    return refused('oauth_not_signed_in');
  }
  if (box === null || !isVerifierShape(box.verifier) || typeof box.userId !== 'string') {
    return refused('secrets_unavailable');
  }
  if (outcome.user.id !== box.userId) return refused('oauth_wrong_user');
  if (
    runtime === null ||
    runtime.status !== 'active' ||
    stageRefusal({ effect: 'change' }, runtime.billing.stage) !== null
  ) {
    return refused('tenant_locked');
  }
  const db = getTenantDb(tenantId);
  const connection = await readConnection(db, connectionId);
  const def = connection === null ? undefined : getConnector(connection.connector);
  // The one rule of the start and the refresh too (`oauthFlowUsable`); a connection that is gone
  // is answered below, after the same two features.
  if (def === undefined ? !oauthFeaturesOn(features) : !oauthFlowUsable(def, features)) {
    return refused('connector_off');
  }
  // The member's own grants in the published configuration, never a preview's.
  const access = await accessFor({
    tenantId,
    user: { id: outcome.user.id },
    features,
    db,
    actor: outcome.actor,
  });
  if ((access.grants as Record<string, boolean | undefined>)[GRANT] !== true) {
    return refused('oauth_no_grant');
  }
  return { ok: true, actor: outcome.actor };
}

/**
 * Whether the connection as it is now is the one the state was opened for: the same id, the same
 * connector, and for account hosts the same two hosts, which its row must still fit. A box that names
 * no connection is good for none: no deployed code ever wrote one. A state without the second box
 * (`null`), as all were before it existed, is still good for a connector with fixed hosts, and then
 * its connector is not compared; whether the box was never there or was taken out, nothing here can
 * tell.
 */
function targetFits(target: Record<string, string> | null, row: ConnectionRow): boolean {
  const def = getConnector(row.connector);
  if (target === null) return def === undefined || hostsForm(def).form !== 'account';
  if (target.connectionId !== row.id) return false;
  // A connector gone from the registry gets no token call either: `oauth_off`.
  if (def === undefined) return true;
  try {
    return Object.entries(signInTarget(row, def)).every(([name, value]) => target[name] === value);
  } catch (error) {
    if (error instanceof OAuthHostChangedError) return false;
    throw error;
  }
}

/**
 * Hop 2, the finish on the tenant's host. Before the state is taken, a refusal leaves it alone (it
 * runs out after 10 minutes); from the take on the state is spent and every outcome is `ok` or a
 * failure code. The tenant is the state row's, and it must be the host's. Every outcome that is sent
 * back gets the page its box names, here and nowhere else, so that no refusal can forget it.
 */
export async function finishOAuthFlow(input: FinishInput): Promise<FinishOutcome> {
  const tenant = input.host.tenant;
  const { query } = input;
  if (tenant === null || !isStateShape(query.state)) return { kind: 'invalid' };
  const hash = stateHash(query.state);
  const row = await platformApi().oauth_state_peek(hash);
  if (row === null || row.tenantId !== tenant.id) return { kind: 'invalid' };
  const box = openStateBox(row.tenantId, hash, row.codeVerifierBox);
  const { tenantId, connectionId } = row;
  const outcome = await finishState(input, { hash, tenantId, connectionId, box });
  const back = backOf(box);
  if (back === undefined || outcome.kind === 'invalid' || outcome.kind === 'network') {
    return outcome;
  }
  return { ...outcome, back };
}

/** The state of a finish as it was found before the take, its box opened (null: it does not open). */
interface FoundState {
  hash: string;
  tenantId: string;
  connectionId: string;
  box: Record<string, string> | null;
}

/** The finish of a state of the host's own tenant, without the page it is sent back to. */
async function finishState(input: FinishInput, found: FoundState): Promise<FinishOutcome> {
  const { query } = input;
  const { hash, tenantId } = found;

  // 1. The starter's own session, the workspace, the features and the grant: else nothing taken.
  const finisher = await finisherOf(input, tenantId, found.connectionId, found.box);
  if (!finisher.ok) return finisher.refusal;

  // 2. The take: once, whoever else is finishing the same state at this moment.
  const taken = await platformApi().oauth_state_take(hash);
  if (taken === null || taken.tenantId !== tenantId || taken.connectionId !== found.connectionId) {
    return failed('oauth_state_invalid');
  }
  const box = openStateBox(taken.tenantId, hash, taken.codeVerifierBox);
  const verifier = box?.verifier;
  if (!isVerifierShape(verifier)) return failed('secrets_unavailable');
  const target = openStateTarget(taken.tenantId, hash, taken.codeVerifierBox);
  if (target === 'invalid') return failed('oauth_state_invalid');

  // 3. What the browser brought back.
  if (query.error !== undefined) {
    return failed(FORWARDED_ERROR.test(query.error) ? query.error : 'oauth_vendor_error');
  }
  // The connection as it is now, still the one the sign-in was opened for; its connector says
  // under which name the code came.
  const db = getTenantDb(tenantId);
  const connection = await readConnection(db, taken.connectionId);
  if (connection !== null && !targetFits(target, connection)) {
    return failed('oauth_state_invalid');
  }
  const { code } = codeOf(query, connection?.connector);
  if (!codeOk(code)) return failed('oauth_bad_code');

  // 4. The connection and its connector.
  if (connection === null) return failed('connection_missing');
  if (connection.status !== 'active') return failed('connection_disabled');
  const def = getConnector(connection.connector);
  if (def?.oauth === undefined || def.oauth.flow !== 'code') return failed('oauth_off');
  const client = oauthClient(def);
  const redirectUri = oauthRedirectUri();
  if (client === null || redirectUri === null) return failed('oauth_not_configured');

  // 5. The exchange through the gate, no transaction open, at the host of the row just compared.
  const { request, secrets, policy } = tokenRequest(
    def,
    client,
    { type: 'authorization_code', code, verifier, redirectUri },
    connection.settings,
  );
  let answer: ReturnType<typeof readTokenAnswer>;
  try {
    const res = await egress().request({ ...request, secrets }, policy);
    const read = readTokenAnswer(res, new Date(), def.oauth.scopes, oauthDialect(def.key), {
      sent: [code, ...clientSecretValues(def, client)],
      platform: Object.values(platformValues(def).values),
      defaultLifetimeSeconds: def.oauth.defaultLifetimeSeconds,
    });
    answer = cleanTokenAnswer(def, read, { client });
  } catch (error) {
    if (error instanceof EgressError) return failed(error.code);
    throw error;
  }
  if (!answer.ok) return failed(answer.code);

  // 6. The tokens into the connection's box, as the session's actor.
  try {
    await storeTokens(db, finisher.actor, {
      connectionId: connection.id,
      flow: 'code',
      tokens: answer.tokens,
      kind: 'connect',
      ...signInTarget(connection, def),
    });
  } catch (error) {
    if (error instanceof OAuthHostChangedError) return failed('oauth_state_invalid');
    if (error instanceof ConnectionNotFoundError) return failed('connection_missing');
    if (error instanceof SecretsUnavailableError) return failed('secrets_unavailable');
    if (error instanceof ConnectionInputError) {
      return failed(error.issues[0]?.code ?? 'oauth_off');
    }
    throw error;
  }
  return { kind: 'ok' };
}
