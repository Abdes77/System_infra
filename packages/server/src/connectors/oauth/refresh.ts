// The refresh of a connection's OAuth token (autobuild/SPEC.md Q37.64; design part 37 section 3):
// `callConnector` asks for it before every call of an OAuth connector (a token that runs out within
// 60 seconds), the schedule of TOAUS07 for every connection (within the hour). Client-credentials
// connectors get their token here too, with no person.
//
// One refresh at a time per connection: the refresh lease of `store.ts` (claimed in its own
// transaction, then the vendor is called with no transaction open, then the tokens are stored or
// the failure marked by the lease holder only). A caller that finds the lease taken waits for the
// holder's token instead of calling the vendor itself, so a refresh token the vendor rotates is
// never spent twice. Right before the vendor is called the holder makes sure its lease still runs
// the call's whole timeout and a margin to store the answer (`ensureRefreshLease`, renewed when
// less is left; no call when the lease was lost), so no other caller can claim the lease, and spend
// the same refresh token, while the call runs, and the rotated token the vendor answers is stored
// (chain review S1). A still-valid token is used whatever the failure state.
//
// What a refusal means (repairs 7 of chain F):
//   - `invalid_grant` (and what a vendor says in its place, `ALSO_DEAD`), or no refresh token held:
//     the token is dead. A code-flow connection is marked and not refreshed again until a new
//     sign-in (`storeTokens` of kind `connect`), a client-credentials one at most every 15 minutes.
//   - `invalid_client` and the like (`OUR_FAULTS`), a 401 without a code: the fault is ours, and so
//     every customer's at once. Nothing is marked, no customer is told; the vendor is asked again
//     after growing pauses (`pauseRefresh`), and staff get one alert per connector. Unless other
//     connections of the connector refreshed since this one's first refusal: then it is this
//     customer's account, and it ends as the next point says.
//   - With a client of the connection (`ConnectionOAuth`) none of that is ours: every refusal that
//     does not pass marks the connection at once with its code, its administrators are told, and it
//     is asked again after 15 minutes or as soon as another client is given. Staff hear nothing,
//     and neither its refusals nor its refreshes are noted for the connector.
//   - A refusal nobody listed (another code, 403, 404, a page of HTML) pauses the same way and its
//     code is kept; staff see it from the third in a row. After a day of nothing else the
//     connection is marked (`oauth_refresh_refused`) and its administrators are told.
//   - 408, 429, 5xx, `temporarily_unavailable` and `server_error` pass: nothing is written, the next
//     caller asks again.
//
// The request is built from the row read under the lease. With account hosts its host must be the
// one its settings give, there and again under the row lock of `storeTokens` or, when the vendor
// refused, of `markRefreshFailed` or `pauseRefresh`: otherwise the row was changed by something other than
// `updateConnection` (which ends the lease), and the answer is `secrets_unavailable` with nothing
// stored, marked or paused and the lease given back. A row that does not fit at the first read gets no lease.
//
// A client of the connection (`ConnectionOAuth`) is read twice. The first read only finds what needs
// no lease: no client, or a box that does not open. The client that is sent is the one of the row
// read under the lease: an update before the claim is seen there, and one after it ends the lease,
// so no token of an old client is stored beside a new one.
//
// Nothing here returns, throws or logs a token or the vendor's text: the answers are codes; the
// vendor's own code is kept only in the `integration_oauth` row (`markRefreshFailed`).
import { type Actor, platformApi, type TenantDb } from '@erp/db';
import { EgressError, type EgressResponse } from '@erp/egress';
import { egress } from '../../adapters/egress.ts';
import { getConnector, oauthFlowUsable, platformValues } from '../registry.ts';
import { SecretsUnavailableError } from '../secret-box.ts';
import { ConnectionNotFoundError, readConnection } from '../store.ts';
import {
  cleanTokenAnswer,
  OAUTH_TIMEOUT_MS,
  type OAuthClient,
  readTokenAnswer,
  type TokenGrant,
  tokenRequest,
} from './flow.ts';
import {
  claimRefreshLease,
  clientOf,
  ensureRefreshLease,
  markRefreshFailed,
  OAuthHostChangedError,
  OAuthLeaseLostError,
  type OAuthStatus,
  openTokens,
  pauseRefresh,
  readOAuthStatus,
  refreshLeaseRunning,
  releaseRefreshLease,
  signInTarget,
  storeTokens,
} from './store.ts';

/** How long a refused client-credentials connection waits before one new try. */
export const CLIENT_CREDENTIALS_RETRY_MS = 15 * 60_000;
/** How long a caller that could not claim the lease waits for the holder's token. */
export const REFRESH_WAIT_MS = 5_000;
/** How often that caller reads the lease again. */
export const REFRESH_POLL_MS = 250;
/** What the lease must run beyond the vendor call's timeout: reading and storing the answer. */
export const REFRESH_CALL_MARGIN_SECONDS = 40;
/** The least time the lease must still run when the vendor is called (renewed when less). */
export const REFRESH_CALL_LEASE_SECONDS =
  Math.ceil(OAUTH_TIMEOUT_MS / 1000) + REFRESH_CALL_MARGIN_SECONDS;

export interface RefreshOptions {
  /** A token that runs out within this many seconds is refreshed. */
  within: number;
  /** The tenant's feature keys that are on. */
  features: readonly string[];
  /**
   * The `updatedAt` of the connection row the caller already read (`callConnector`): a token
   * stored after it (by another caller) answers `refreshed: true`, so the caller reads the new box
   * instead of sending the one it holds, which may have run out.
   */
  heldSince?: Date;
}

export type RefreshResult =
  | { ok: true; refreshed: boolean }
  | { ok: false; code: string; transient: boolean };

const TRANSIENT_CODES: ReadonlySet<string> = new Set(['timeout', 'connect_failed', 'dns_failed']);

/**
 * The marks only a new sign-in heals: the refresh token is dead, or (`oauth_refresh_refused`) the
 * vendor refused for a day with a code that says nothing we know.
 */
export const DEAD_TOKEN_CODES: readonly string[] = [
  'oauth_invalid_grant',
  'oauth_no_refresh_token',
  'oauth_refresh_refused',
];
/**
 * What a vendor says instead of `invalid_grant` when only a new sign-in helps
 * (docs/research/advertising-sign-in.md, "Dead tokens"), by the host of its token address; marked
 * as `oauth_invalid_grant`. Never a code of `OUR_FAULTS`: LinkedIn says `invalid_request` of a dead
 * token, but of a malformed request of ours too, which would end every connection at once (`EITHER`).
 */
const ALSO_DEAD: ReadonlyMap<string, readonly string[]> = new Map([
  ['login.microsoftonline.com', ['oauth_interaction_required', 'oauth_consent_required']],
]);
/** What a vendor says of the platform's own client or request (RFC 6749 section 5.2). */
const OUR_FAULTS: ReadonlySet<string> = new Set([
  'oauth_invalid_client',
  'oauth_unauthorized_client',
  'oauth_invalid_request',
  'oauth_invalid_scope',
  'oauth_unsupported_grant_type',
]);

/**
 * Codes that say either of two things, by the host of the token address: LinkedIn answers
 * `invalid_request` to a dead refresh token and to a malformed request. Taken as a refusal nobody
 * listed: a pause, a warning to staff, and after a day the customer connects again.
 */
const EITHER: ReadonlyMap<string, readonly string[]> = new Map([
  ['www.linkedin.com', ['oauth_invalid_request']],
]);
/** Whether the vendor at `host` says of our own client or request with `code`. */
const isOurs = (host: string, code: string): boolean =>
  (code === 'http_401' || OUR_FAULTS.has(code)) && EITHER.get(host)?.includes(code) !== true;

/** Refusals that pass by themselves: nothing is written, the next caller asks again. */
const PASSES: ReadonlySet<string> = new Set([
  'http_408',
  'oauth_temporarily_unavailable',
  'oauth_server_error',
]);
/** Refusals in a row that last this long, and are at least so many, end the connection. */
export const REFUSED_FOR_GOOD = { ms: 24 * 60 * 60_000, tries: 10 } as const;
/** From this many in a row on staff see a code nobody listed. */
const STAFF_SEE_AFTER = 3;

const NOT_REFRESHED: RefreshResult = { ok: true, refreshed: false };
/** The token in the box changed since this call began (here or by another caller). */
const REFRESHED: RefreshResult = { ok: true, refreshed: true };
const BUSY: RefreshResult = { ok: false, code: 'oauth_refresh_busy', transient: true };

/** The refresh is paused through a fault of ours, or the vendor's answer said nothing of the token. */
const PAUSED: RefreshResult = { ok: false, code: 'oauth_refresh_paused', transient: true };
const PASSING: RefreshResult = { ok: false, code: 'oauth_refresh_unavailable', transient: true };

const refusal = (code: string, transient = false): RefreshResult => ({
  ok: false,
  code,
  transient,
});

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A token is held and runs out later than `within` seconds from now (or never). */
function fresh(status: OAuthStatus | null, within: number): boolean {
  if (status === null || !status.connected) return false;
  return status.expiresAt === null || status.expiresAt.getTime() > Date.now() + within * 1000;
}

/** A token was stored (connect or refresh) after the caller's read of the row at `since`. */
function storedAfter(status: OAuthStatus | null, since: Date | undefined): boolean {
  if (since === undefined || status === null) return false;
  return [status.connectedAt, status.refreshedAt].some(
    (at) => at !== null && at.getTime() > since.getTime(),
  );
}

/**
 * Why the vendor is not called now, or null: the connection is failed (the code flow until a new
 * sign-in, client credentials within 15 minutes of the last refusal), or its refresh is paused. A
 * code-flow mark with another code than a dead token's is from before that was told apart: asked.
 */
function notNow(
  flow: 'code' | 'client_credentials',
  status: OAuthStatus | null,
): RefreshResult | null {
  if (status === null) return null;
  const { refreshFailedAt: at, refreshFailedCode: code, refreshRetryAt: retry } = status;
  if (retry !== null && retry.getTime() > Date.now()) return PAUSED;
  if (at === null) return null;
  const failed =
    flow === 'code'
      ? DEAD_TOKEN_CODES.includes(code ?? '')
      : Date.now() - at.getTime() < CLIENT_CREDENTIALS_RETRY_MS;
  return failed ? refusal('oauth_refresh_failed') : null;
}

/**
 * Tells staff that a vendor refuses the platform's own client: one row per connector type, which
 * the staff alert `oauth_client_refused` reads, and one line, with no tenant, connection or vendor
 * text. A failing note changes no answer.
 */
async function noteOurFault(connector: string, code: string): Promise<void> {
  console.error('oauth.client_refused', { connector, code });
  try {
    await platformApi().oauth_client_refusal_note(connector, code);
  } catch {
    // The line above stands in the log; the next refusal notes it again.
  }
}

/** Lets staff see a code nobody listed (`oauth_refusal_unlisted`), as `noteOurFault` does. */
async function noteUnlisted(connector: string, code: string): Promise<void> {
  console.error('oauth.refusal_unlisted', { connector, code });
  await platformApi()
    .oauth_refresh_outcome_note(connector, code)
    .catch(() => {});
}

/**
 * Whether a refresh of the connector worked, for anybody, after `since` (this connection's first
 * refusal in a row, so never its own). Without an answer the fault stays ours.
 */
async function othersRefreshed(connector: string, since: Date): Promise<boolean> {
  const at = await platformApi()
    .oauth_refreshed_at(connector)
    .catch(() => null);
  return at !== null && at.getTime() > since.getTime();
}

/**
 * Whether no refresh of a connection is under way: one that is, is waited for, read again every
 * 250 ms for at most 5 s. The vendor may end the old token the moment it answers the holder, and
 * the new one is in the box once the lease is gone. Never claims a lease, never calls the vendor.
 */
export async function refreshSettled(db: TenantDb, connectionId: string): Promise<boolean> {
  const deadline = Date.now() + REFRESH_WAIT_MS;
  while (await refreshLeaseRunning(db, connectionId)) {
    if (Date.now() + REFRESH_POLL_MS > deadline) return false;
    await sleep(REFRESH_POLL_MS);
  }
  return true;
}

/**
 * Another caller holds the lease: waits for it (`refreshSettled`). A fresh token then is `ok`; a
 * refusal the holder marked is `oauth_refresh_failed`; else busy.
 */
async function waitForHolder(
  db: TenantDb,
  connectionId: string,
  within: number,
  before: OAuthStatus | null,
): Promise<RefreshResult> {
  if (!(await refreshSettled(db, connectionId))) return BUSY;
  const now = await readOAuthStatus(db, connectionId);
  if (fresh(now, within)) return REFRESHED;
  const failedAt = now?.refreshFailedAt ?? null;
  const earlier = before?.refreshFailedAt ?? null;
  if (failedAt !== null && (earlier === null || failedAt.getTime() > earlier.getTime())) {
    return refusal('oauth_refresh_failed');
  }
  return BUSY;
}

/**
 * Makes sure a connection of an OAuth connector holds a token that runs out later than `within`
 * seconds from now: refreshes it (code flow) or fetches a new one (client credentials) when not.
 * A connection of a connector without OAuth is `ok` and nothing is done. Never opens a
 * transaction around the vendor's call.
 */
export async function refreshConnection(
  db: TenantDb,
  actor: Actor,
  connectionId: string,
  options: RefreshOptions,
): Promise<RefreshResult> {
  const { within, features } = options;
  if (typeof within !== 'number' || !Number.isFinite(within) || within < 0) {
    throw new TypeError('refreshConnection: within is a number of seconds, 0 or more');
  }
  // 1. The connection and its OAuth state.
  const connection = await readConnection(db, connectionId);
  if (connection === null) return refusal('connection_missing');
  const def = getConnector(connection.connector);
  if (def?.oauth === undefined) return NOT_REFRESHED;
  const flow = def.oauth.flow;
  const granted = def.oauth.scopes;
  const { defaultLifetimeSeconds } = def.oauth;
  const ownClient = def.oauth.client === 'connection';
  const id = connection.id;
  const status = await readOAuthStatus(db, id);
  // 2. The one feature rule of OAuth (start, finish, refresh and its schedule): `connectors.core`,
  //    `connectors.oauth` and the connector's own.
  if (!oauthFlowUsable(def, features)) return refusal('connector_off');
  // 3. A token that is still good is used, whatever the failure state: no lease, no vendor call.
  //    A token another caller stored after the caller's own read is `refreshed`: read it again.
  if (fresh(status, within)) {
    return storedAfter(status, options.heldSince) ? REFRESHED : NOT_REFRESHED;
  }
  // 4. A refused grant is not asked again (client credentials: not within 15 minutes).
  //    A paused one is asked when its pause ends.
  const wait = notNow(flow, status);
  if (wait !== null) return wait;
  // 5. A code-flow connection needs a sign-in first; the client must be there: the platform's
  //    configured, the connection's own given.
  if (flow === 'code' && status?.connected !== true) return refusal('oauth_not_connected');
  let early: OAuthClient | null;
  try {
    // A box that does not open stays so too: no lease, and no token asked for that nothing can hold.
    openTokens(connection, def);
    early = clientOf(connection, def);
  } catch (error) {
    if (error instanceof SecretsUnavailableError) return refusal('secrets_unavailable');
    throw error;
  }
  if (early === null) return refusal('oauth_not_configured');
  // A row whose host no longer fits stays so until somebody changes it, and it stays due: refused
  // here, before a lease is claimed and given back (two audit rows and two events every time).
  try {
    signInTarget(connection, def);
  } catch (error) {
    if (error instanceof OAuthHostChangedError) return refusal('secrets_unavailable');
    throw error;
  }

  // 6. One refresh at a time.
  const leaseId = await claimRefreshLease(db, actor, id, def);
  if (leaseId === null) return waitForHolder(db, id, within, status);

  /** Tokens stored or the failure marked (each clears the lease), or the lease was lost. */
  let settled = false;
  const attempt = async (): Promise<RefreshResult> => {
    // Read again under the lease: a holder that finished between step 1 and the claim already
    // spent the refresh token read there.
    const row = await readConnection(db, id);
    if (row === null) return refusal('connection_missing');
    const now = await readOAuthStatus(db, id);
    if (fresh(now, within)) return REFRESHED;
    const held = notNow(flow, now);
    if (held !== null) return held;

    // Before a failure can be marked: a row that names another host says nothing of the vendor.
    const target = signInTarget(row, def);
    // Only this client is sent, never the one of step 5.
    const client = clientOf(row, def);
    if (client === null) return refusal('oauth_not_configured');

    /** The connection is refused: the code only in the row, while that is still the row refused. */
    const refused = async (code: string, vendorCode?: string): Promise<RefreshResult> => {
      await markRefreshFailed(db, actor, id, code, leaseId, vendorCode, target);
      settled = true;
      return refusal('oauth_refresh_failed');
    };

    // 7. The grant.
    let grant: TokenGrant;
    if (flow === 'client_credentials') {
      grant = { type: 'client_credentials' };
    } else {
      if (now?.connected !== true) return refusal('oauth_not_connected');
      const { refreshToken } = openTokens(row, def);
      if (refreshToken === undefined) return refused('oauth_no_refresh_token');
      grant = { type: 'refresh_token', refreshToken };
    }

    // 8. The vendor, through the gate, no transaction open; first the lease is made to outlive
    //    the call and the store of its answer (`OAuthLeaseLostError` when it was lost: no call).
    const { request, secrets, policy } = tokenRequest(def, client, grant, row.settings);
    await ensureRefreshLease(db, actor, id, leaseId, REFRESH_CALL_LEASE_SECONDS);
    let res: EgressResponse;
    try {
      res = await egress().request({ ...request, secrets }, policy);
    } catch (error) {
      if (!(error instanceof EgressError)) throw error;
      return refusal(error.code, TRANSIENT_CODES.has(error.code));
    }
    if (res.status === 429 || res.status >= 500) return refusal(`http_${res.status}`, true);
    // Without `scope` in a refresh answer the scopes are the ones granted (RFC 6749 section 6).
    const requested =
      flow === 'code' && now !== null && now.scopes.length > 0 ? now.scopes : granted;
    const refreshToken = grant.type === 'refresh_token' ? grant.refreshToken : undefined;
    const read = readTokenAnswer(res, new Date(), requested, undefined, {
      sent: [client.secret, ...(refreshToken === undefined ? [] : [refreshToken])],
      platform: Object.values(platformValues(def).values),
      refresh: true,
      defaultLifetimeSeconds,
    });
    const answer = cleanTokenAnswer(def, read, {
      client,
      ...(refreshToken === undefined ? {} : { refreshToken }),
    });
    if (!answer.ok) {
      const bare = answer.code === 'oauth_bad_answer' && res.status >= 400;
      const code = bare ? `http_${res.status}` : answer.code;
      // The host that answered: with account hosts the definition names none.
      const host = new URL(request.url).hostname;
      const dead = ALSO_DEAD.get(host)?.includes(code);
      if (dead || code === 'oauth_invalid_grant') return refused('oauth_invalid_grant');
      if (PASSES.has(code)) return PASSING;
      // The client is the customer's own, and so is whatever the vendor says of it: no pause for a
      // fault of ours, and no word to staff.
      if (ownClient) return refused(code);
      const ours = isOurs(host, code);
      // The day and the count are of one kind of refusal: a day of a wrong secret of ours says
      // nothing of the block page that comes after it.
      const last = now?.refreshRefusedCode ?? null;
      const anew = last !== null && isOurs(host, last) !== ours;
      const tries = anew ? 1 : (now?.refreshTries ?? 0) + 1;
      const since = anew ? null : (now?.refreshRefusedSince ?? null);
      const longRefused =
        tries >= REFUSED_FOR_GOOD.tries &&
        since !== null &&
        Date.now() - since.getTime() >= REFUSED_FOR_GOOD.ms;
      // Others of the connector still refresh: it is not our client, but this customer's account.
      const theirs = ours && since !== null && (await othersRefreshed(def.key, since));
      if (longRefused && (!ours || theirs)) return refused('oauth_refresh_refused', code);
      await pauseRefresh(db, actor, id, code, leaseId, anew, target);
      settled = true;
      if (ours && !theirs) await noteOurFault(def.key, code);
      else if (!ours && tries >= STAFF_SEE_AFTER) await noteUnlisted(def.key, code);
      return PAUSED;
    }

    // 9. The tokens, only while this caller still holds the lease.
    const first = flow === 'client_credentials' && (now?.connectedAt ?? null) === null;
    await storeTokens(db, actor, {
      connectionId: id,
      flow,
      tokens: answer.tokens,
      kind: first ? 'connect' : 'refresh',
      leaseId,
      ...target,
    });
    settled = true;
    // Only a hint (`othersRefreshed`): a failing note changes no answer. A client of the connection
    // says nothing of the others'.
    if (!ownClient) {
      await platformApi()
        .oauth_refresh_outcome_note(def.key, 'refreshed')
        .catch(() => {});
    }
    return REFRESHED;
  };

  let result: RefreshResult;
  try {
    result = await attempt();
  } catch (error) {
    if (error instanceof OAuthLeaseLostError) {
      // The lease was taken over: nothing was written, and it is not this caller's to give back.
      settled = true;
      result = BUSY;
    } else if (error instanceof SecretsUnavailableError || error instanceof OAuthHostChangedError) {
      result = refusal('secrets_unavailable');
    } else if (error instanceof ConnectionNotFoundError) {
      result = refusal('connection_missing');
    } else {
      // A thrown error gives the lease back before it goes on; an error of the release itself
      // does not hide it (the lease then runs out by itself).
      if (!settled) await releaseRefreshLease(db, actor, id, leaseId).catch(() => false);
      throw error;
    }
  }
  // Every other exit, with no tokens stored and no failure or pause written, gives the lease back.
  if (!settled) await releaseRefreshLease(db, actor, id, leaseId);
  return result;
}
