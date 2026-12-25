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
// (chain review S1). A refused grant is not hammered: a code-flow connection is not refreshed again
// until a new sign-in (`storeTokens` of kind `connect`), a client-credentials one at most every 15
// minutes. A still-valid token is used whatever the failure state.
//
// The request is built from the row read under the lease. With account hosts its host must be the
// one its settings give, there and again under the row lock of `storeTokens` or, when the vendor
// refused, of `markRefreshFailed`: otherwise the row was changed by something other than
// `updateConnection` (which ends the lease), and the answer is `secrets_unavailable` with nothing
// stored or marked and the lease given back. A row that does not fit at the first read gets no lease.
//
// A client of the connection (`ConnectionOAuth`) is read twice. The first read only finds what needs
// no lease: no client, or a box that does not open. The client that is sent is the one of the row
// read under the lease: an update before the claim is seen there, and one after it ends the lease,
// so no token of an old client is stored beside a new one.
//
// Nothing here returns, throws or logs a token or the vendor's text: the answers are codes; the
// vendor's own code is kept only in the `integration_oauth` row (`markRefreshFailed`).
import type { Actor, TenantDb } from '@erp/db';
import { EgressError, type EgressResponse } from '@erp/egress';
import { egress } from '../../adapters/egress.ts';
import { getConnector, oauthFlowUsable } from '../registry.ts';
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

const NOT_REFRESHED: RefreshResult = { ok: true, refreshed: false };
/** The token in the box changed since this call began (here or by another caller). */
const REFRESHED: RefreshResult = { ok: true, refreshed: true };
const BUSY: RefreshResult = { ok: false, code: 'oauth_refresh_busy', transient: true };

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
 * The connection is failed and the vendor is not called: always for the code flow (until a new
 * sign-in), for client credentials within 15 minutes of the last refusal.
 */
function failedNow(flow: 'code' | 'client_credentials', status: OAuthStatus | null): boolean {
  const at = status?.refreshFailedAt ?? null;
  if (at === null) return false;
  return flow === 'code' || Date.now() - at.getTime() < CLIENT_CREDENTIALS_RETRY_MS;
}

/**
 * Another caller holds the lease: reads again every 250 ms for at most 5 s until it is gone. A
 * fresh token then is `ok`; a refusal the holder marked is `oauth_refresh_failed`; else busy.
 */
async function waitForHolder(
  db: TenantDb,
  connectionId: string,
  within: number,
  before: OAuthStatus | null,
): Promise<RefreshResult> {
  const deadline = Date.now() + REFRESH_WAIT_MS;
  for (;;) {
    if (!(await refreshLeaseRunning(db, connectionId))) {
      const now = await readOAuthStatus(db, connectionId);
      if (fresh(now, within)) return REFRESHED;
      const failedAt = now?.refreshFailedAt ?? null;
      const earlier = before?.refreshFailedAt ?? null;
      if (failedAt !== null && (earlier === null || failedAt.getTime() > earlier.getTime())) {
        return refusal('oauth_refresh_failed');
      }
      return BUSY;
    }
    if (Date.now() + REFRESH_POLL_MS > deadline) return BUSY;
    await sleep(REFRESH_POLL_MS);
  }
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
  if (failedNow(flow, status)) return refusal('oauth_refresh_failed');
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
    if (failedNow(flow, now)) return refusal('oauth_refresh_failed');

    // Before a failure can be marked: a row that names another host says nothing of the vendor.
    const target = signInTarget(row, def);
    // Only this client is sent, never the one of step 5.
    const client = clientOf(row, def);
    if (client === null) return refusal('oauth_not_configured');

    /** The vendor refused: its code only in the row, while that is still the row it refused. */
    const refused = async (code: string): Promise<RefreshResult> => {
      await markRefreshFailed(db, actor, id, code, leaseId, target);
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
    const read = readTokenAnswer(res, new Date(), requested, undefined, {
      defaultLifetimeSeconds,
    });
    const answer = cleanTokenAnswer(def, read, {
      client,
      ...(grant.type === 'refresh_token' ? { refreshToken: grant.refreshToken } : {}),
    });
    if (!answer.ok) return refused(answer.code);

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
  // Every other exit that neither stored tokens nor marked the failure gives the lease back.
  if (!settled) await releaseRefreshLease(db, actor, id, leaseId);
  return result;
}
