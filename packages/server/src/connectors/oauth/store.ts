// The OAuth token store (autobuild/SPEC.md Q37.61, Q37.64; design part 37 section 3): the one
// module that writes and reads a connection's OAuth state. The routes (TOAUS05), the refresh
// (TOAUS06, TOAUS07) and revoke (TOAUS08) go through it and never touch a box or the table.
//
// Where things live: the tokens only in the connection's own secret box
// (`tenant.integration_connections.secret_box`) under `oauthAccessToken` and `oauthRefreshToken`,
// sealed for the row's `boxOwner` exactly as `createConnection` and `updateConnection` seal; the
// metadata (flow, expiry, the end of the refresh token, scopes, when connected and refreshed, the
// last refresh failure, the refresh lease) in `tenant.integration_oauth`. No token is written to the
// table, an audit row, an event, an error or a log.
//
// One lock order everywhere: the `integration_connections` row first, then the `integration_oauth`
// row (`storeTokens`, `claimRefreshLease` with its `for key share`, `ensureRefreshLease`,
// `markRefreshFailed`, `releaseRefreshLease`, and `updateConnection` and `removeConnection` in
// `../store.ts`).
//
// A token write does not raise the connection's version, so an administrator's
// `connections.update` from the settings page gets no spurious `CONFLICT` from an hourly refresh.
// Old tokens are kept out in two ways: a refresher writes only while its row holds its lease
// (`OAuthLeaseLostError` otherwise), and `updateConnection` reseals from the box as it is under its
// row lock.
//
// The refresh lease is the "one refresh at a time, through a row lock" of Q37.64, the claim
// pattern of `claimSend` (`packages/server/src/inbox/send/job.ts`) as an upsert, so a connection
// with no OAuth row yet (client credentials) is leased too. The vendor is called with no
// transaction open (design part 8, 2.17): claim, call, then store or mark failed.
import { type Actor, commitChange, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { CONNECTIONS_OAUTH_FAILED } from '../../notifications/kinds.ts';
import { notifyAll } from '../../notifications/notify.ts';
import { tenantAdmins } from '../../tenant-admins.ts';
import {
  accountHosts,
  type ConnectorDef,
  ConnectorInputError,
  getConnector,
  hostOf,
  hostsForm,
} from '../registry.ts';
import { openSecrets, SecretsUnavailableError, sealSecrets } from '../secret-box.ts';
import {
  boxOwner,
  ConnectionInputError,
  ConnectionNotFoundError,
  type ConnectionRow,
  lockConnection,
} from '../store.ts';
import {
  MAX_SCOPES,
  MAX_TOKEN_BYTES,
  type OAuthClient,
  type OAuthTokens,
  oauthClient,
} from './flow.ts';

const ACCESS = 'oauthAccessToken';
const REFRESH = 'oauthRefreshToken';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[a-z0-9_]{1,60}$/;
const CONTROL = /\p{Cc}/u;
/**
 * The default length of a refresh lease, in seconds: longer than the least that must be left when
 * the vendor is called (`REFRESH_CALL_LEASE_SECONDS` of `refresh.ts`, the call's timeout and a
 * margin to store the answer), so a claim normally covers the call without a renewal.
 */
export const REFRESH_LEASE_SECONDS = 60;

/** The refresh lease named is no longer this caller's: nothing was written. */
export class OAuthLeaseLostError extends Error {
  constructor() {
    super('the refresh lease of the connection was lost');
    this.name = 'OAuthLeaseLostError';
  }
}

/**
 * The connection is no longer the one the request was built for: another connector stands under its
 * id, or its account host is another one or none. Nothing was written. A class of its own, for the
 * finish and the refresh answer it with different codes.
 */
export class OAuthHostChangedError extends Error {
  constructor() {
    super('the connection is not the one the sign-in was for');
    this.name = 'OAuthHostChangedError';
  }
}

/** What may be shown of a connection's OAuth state: no token, no box. */
export interface OAuthStatus {
  connectionId: string;
  flow: 'code' | 'client_credentials';
  /** A token was stored by a connect (`connected_at`) and the box holds the access token. */
  connected: boolean;
  expiresAt: Date | null;
  scopes: string[];
  connectedAt: Date | null;
  refreshedAt: Date | null;
  refreshFailedAt: Date | null;
  refreshFailedCode: string | null;
  /** A refusal through a fault of ours: the vendor is not asked again before this time. */
  refreshRetryAt: Date | null;
  /** The refusals in a row that paused the refresh: how many, and since when. */
  refreshTries: number;
  refreshRefusedSince: Date | null;
  refreshRefusedCode: string | null;
  /** Since when in a row the vendor could not be reached; null when it was not asked for hours. */
  refreshAwaySince: Date | null;
}

const isId = (id: unknown): id is string => typeof id === 'string' && UUID.test(id);

/** The flow of the connection's connector, or the refusal `oauth_off` for one without OAuth. */
function flowOf(row: ConnectionRow): 'code' | 'client_credentials' {
  const def = getConnector(row.connector);
  if (def?.oauth === undefined) {
    throw new ConnectionInputError([{ path: 'connector', code: 'oauth_off' }]);
  }
  return def.oauth.flow;
}

/** A token the platform keeps: text of 1 to `MAX_TOKEN_BYTES` UTF-8 bytes, no control character. */
function isToken(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value !== '' &&
    Buffer.byteLength(value, 'utf8') <= MAX_TOKEN_BYTES &&
    !CONTROL.test(value)
  );
}

/** The checks of the tokens a caller hands over; a TypeError never holds a value. */
function checkTokens(tokens: OAuthTokens): void {
  if (!isToken(tokens?.accessToken)) throw new TypeError('storeTokens: not an access token');
  if (tokens.refreshToken !== undefined && !isToken(tokens.refreshToken)) {
    throw new TypeError('storeTokens: not a refresh token');
  }
  const expires = tokens.expiresAt;
  if (expires !== null && (!(expires instanceof Date) || Number.isNaN(expires.getTime()))) {
    throw new TypeError('storeTokens: the expiry is not a date');
  }
  const ends = tokens.refreshEndsAt ?? null;
  if (ends !== null && (!(ends instanceof Date) || Number.isNaN(ends.getTime()))) {
    throw new TypeError('storeTokens: the end of the refresh token is not a date');
  }
  if (
    !Array.isArray(tokens.scopes) ||
    tokens.scopes.length > MAX_SCOPES ||
    tokens.scopes.some((s) => typeof s !== 'string' || s === '' || CONTROL.test(s))
  ) {
    throw new TypeError('storeTokens: the scopes are not a list of scope tokens');
  }
}

/**
 * SQL: the row was written not long ago, so a failure now follows the last one. A due connection is
 * asked at least about once an hour; after a longer rest a vendor's absence is counted anew.
 */
const IN_A_ROW = `updated_at > now() - interval '3 hours'`;

/** The connection's OAuth state, or null when it has no OAuth row (or no such connection). */
export async function readOAuthStatus(
  db: TenantDb,
  connectionId: string,
): Promise<OAuthStatus | null> {
  if (!isId(connectionId)) return null;
  const [row] = await db.read((tx) =>
    tx.query<{
      connection_id: string;
      flow: 'code' | 'client_credentials';
      expires_at: Date | null;
      scopes: string[];
      connected_at: Date | null;
      refreshed_at: Date | null;
      refresh_failed_at: Date | null;
      refresh_failed_code: string | null;
      refresh_retry_at: Date | null;
      refresh_tries: number;
      refresh_refused_since: Date | null;
      refresh_refused_code: string | null;
      away_since: Date | null;
      has_token: boolean;
    }>(
      `select o.connection_id::text, o.flow, o.expires_at, o.scopes, o.connected_at,
              o.refreshed_at, o.refresh_failed_at, o.refresh_failed_code, o.refresh_retry_at,
              o.refresh_tries, o.refresh_refused_since, o.refresh_refused_code,
              case when o.${IN_A_ROW} then o.refresh_away_since end as away_since,
              $2 = any(c.secret_names) as has_token
         from tenant.integration_oauth o
         join tenant.integration_connections c
           on c.tenant_id = o.tenant_id and c.id = o.connection_id
        where o.connection_id = $1::uuid`,
      [connectionId, ACCESS],
    ),
  );
  if (row === undefined) return null;
  return {
    connectionId: row.connection_id,
    flow: row.flow,
    // A row made by a lease alone has no `connected_at`: never connected.
    connected: row.connected_at !== null && row.has_token === true,
    expiresAt: row.expires_at,
    scopes: [...(row.scopes ?? [])],
    connectedAt: row.connected_at,
    refreshedAt: row.refreshed_at,
    refreshFailedAt: row.refresh_failed_at,
    refreshFailedCode: row.refresh_failed_code,
    refreshRetryAt: row.refresh_retry_at,
    refreshTries: Number(row.refresh_tries),
    refreshRefusedSince: row.refresh_refused_since,
    refreshRefusedCode: row.refresh_refused_code,
    refreshAwaySince: row.away_since,
  };
}

export interface StoreTokensInput {
  connectionId: string;
  flow: 'code' | 'client_credentials';
  tokens: OAuthTokens;
  /** 'connect': a person signed the connection in (or its first client-credentials token). */
  kind: 'connect' | 'refresh';
  /** The refresh lease the caller holds; the row must still hold it. */
  leaseId?: string;
  /** The connector the request was built with; the row must still have it. */
  connector?: string;
  /**
   * The `api` host (`hostOf`) of the row the request was built from, not the sign-in host the token
   * came from; the row must still have it, in its column and by its settings. Needed for a connector
   * with account hosts.
   */
  apiHost?: string;
}

/**
 * Seals the tokens into the connection's box beside its other secrets and records the expiry and
 * scopes, in one `commitChange`. A refresh answer without a refresh token keeps the old one; a
 * connect without one drops the old one (it belonged to an earlier sign-in). The end of the refresh
 * token goes the same way: a refresh that names none keeps the stored one, a connect replaces it,
 * with null when it names none or brings no refresh token. Clears the lease and the last failure and
 * pause. Throws `ConnectionNotFoundError`, `ConnectionInputError` (`oauth_off`),
 * `OAuthLeaseLostError` or `OAuthHostChangedError` (nothing written) or `SecretsUnavailableError`
 * (the box does not open or cannot be sealed; nothing written).
 */
export async function storeTokens(
  db: TenantDb,
  actor: Actor,
  input: StoreTokensInput,
): Promise<{ expiresAt: Date | null }> {
  const { connectionId, flow, tokens, kind, leaseId, connector, apiHost } = input;
  if (kind !== 'connect' && kind !== 'refresh') throw new TypeError('storeTokens: unknown kind');
  if (flow !== 'code' && flow !== 'client_credentials') {
    throw new TypeError('storeTokens: unknown flow');
  }
  if (leaseId !== undefined && !isId(leaseId)) throw new TypeError('storeTokens: not a lease id');
  checkTokens(tokens);
  if (!isId(connectionId)) throw new ConnectionNotFoundError();
  const id = connectionId.toLowerCase();
  const expiresAt = tokens.expiresAt;
  const scopes = [...tokens.scopes];
  // An end without a refresh token at a sign-in is the end of nothing that is kept.
  const refreshEndsAt =
    kind === 'connect' && tokens.refreshToken === undefined ? null : (tokens.refreshEndsAt ?? null);
  let storedFor = '';
  const stored = await commitChange(db, {
    actor,
    action: kind === 'connect' ? 'connection.oauth.connect' : 'connection.oauth.refresh',
    object: { kind: 'connection', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      // 1. The connection row, then the OAuth row: one lock order everywhere.
      const row = await lockConnection(tx, id, 'update');
      if (row === null) throw new ConnectionNotFoundError();
      // Before the flow: a connection made again under this id may have a connector of another one.
      if (connector !== undefined && connector !== row.connector) throw new OAuthHostChangedError();
      if (flowOf(row) !== flow) throw new TypeError('storeTokens: not the flow of the connector');
      storedFor = row.connector;
      const [oauth] = await tx.query<{ refresh_lease_id: string | null }>(
        `select refresh_lease_id::text from tenant.integration_oauth
          where connection_id = $1::uuid for update`,
        [id],
      );
      // 2. A refresher writes only while the row holds its lease: a stale one never writes old
      //    tokens back. Only the lease id is compared, never the lease's time: a lease that ran
      //    out and that no one claimed since is still this caller's, so an answer whose refresh
      //    token the vendor rotated is stored however long the call took (chain review S1).
      if (leaseId !== undefined && oauth?.refresh_lease_id !== leaseId.toLowerCase()) {
        throw new OAuthLeaseLostError();
      }
      // 3. The host the request was built for: a token of one account is never sealed for another.
      checkApiHost(row, apiHost);
      // 4. The box as it is under the lock, opened and sealed again for the row's own owner.
      const owner = boxOwner(row);
      const values: Record<string, string> =
        row.secretBox === null ? {} : openSecrets(row.tenantId, owner, row.secretBox);
      values[ACCESS] = tokens.accessToken;
      if (tokens.refreshToken !== undefined) values[REFRESH] = tokens.refreshToken;
      else if (kind === 'connect') delete values[REFRESH];
      const box = sealSecrets(row.tenantId, owner, values);
      const names = Object.keys(values).sort();
      // Not `version`: an administrator's update holds no stale version because of a token.
      await tx.query(
        `update tenant.integration_connections
            set secret_box = $2::jsonb, secret_names = $3::text[], updated_at = now()
          where id = $1::uuid`,
        [id, JSON.stringify(box), names],
      );
      const connect = kind === 'connect';
      await tx.query(
        `insert into tenant.integration_oauth (tenant_id, connection_id, flow, expires_at, scopes,
           connected_at, connected_by, refreshed_at, refresh_ends_at)
         values ($1::uuid, $2::uuid, $3, $4::timestamptz, $5::text[],
           case when $6::boolean then now() end, case when $6::boolean then $7::uuid end,
           case when $6::boolean then null else now() end, $8::timestamptz)
         on conflict (tenant_id, connection_id) do update
           set flow = excluded.flow, expires_at = excluded.expires_at, scopes = excluded.scopes,
               connected_at = case when $6::boolean then now()
                                   else integration_oauth.connected_at end,
               connected_by = case when $6::boolean then excluded.connected_by
                                   else integration_oauth.connected_by end,
               refreshed_at = excluded.refreshed_at,
               refresh_ends_at = case when $6::boolean then excluded.refresh_ends_at
                                      else coalesce(excluded.refresh_ends_at,
                                                    integration_oauth.refresh_ends_at) end,
               refresh_failed_at = null, refresh_failed_code = null,
               refresh_retry_at = null, refresh_tries = 0,
               refresh_refused_since = null, refresh_refused_code = null,
               refresh_away_since = null, refresh_lease_id = null, refresh_lease_until = null,
               version = integration_oauth.version + 1, updated_at = now()`,
        [
          tx.tenantId,
          id,
          flow,
          expiresAt === null ? null : expiresAt.toISOString(),
          scopes,
          connect,
          actor.userId,
          refreshEndsAt === null ? null : refreshEndsAt.toISOString(),
        ],
      );
      return { expiresAt };
    },
    audit: () => ({
      flow,
      scopes,
      expiresAt: expiresAt === null ? null : expiresAt.toISOString(),
    }),
    events: () => [
      {
        topic: kind === 'connect' ? 'connection.oauth.connected' : 'connection.oauth.refreshed',
        payload: { connectionId: id },
      },
    ],
  });
  // The tokens are kept; the value is the vendor's and stays out of the log.
  if (tokens.refreshEndsAt === null) {
    console.error('connections.oauth.refresh_end_unreadable', { connector: storedFor });
  }
  return stored;
}

/**
 * Whether the stored host is the one the connector gives for the row's settings. Never for a host
 * from `baseUrl`: such a connector has no OAuth.
 */
function storedHostFits(row: ConnectionRow, def: ConnectorDef): boolean {
  if (hostsForm(def).form === 'fromSetting') return false;
  try {
    return hostOf(def, row.settings) === row.host;
  } catch (error) {
    // Settings that name no account host any more.
    if (error instanceof ConnectorInputError) return false;
    throw error;
  }
}

/** What a request at the vendor was built for (`signInTarget`): connector and API host. */
export interface BuiltFor {
  connector: string;
  apiHost?: string;
}

/**
 * Under the lock of the writer of a refusal: the row is still the one the refused request was built
 * for, else `OAuthHostChangedError` and nothing is written.
 */
async function checkRefused(
  tx: TenantWriteTx,
  id: string,
  refusedBy: BuiltFor | undefined,
): Promise<void> {
  if (refusedBy === undefined) return;
  const row = await lockConnection(tx, id, 'key share');
  if (row === null || row.connector !== refusedBy.connector) throw new OAuthHostChangedError();
  checkApiHost(row, refusedBy.apiHost);
}

/** Refuses a locked row whose host is not the one the caller's request was built from. */
function checkApiHost(row: ConnectionRow, apiHost: string | undefined): void {
  const def = getConnector(row.connector);
  if (def === undefined) throw new OAuthHostChangedError();
  if (apiHost === undefined) {
    if (hostsForm(def).form !== 'account') return;
    throw new TypeError(`storeTokens: ${def.key} needs the API host the request was built from`);
  }
  if (apiHost !== row.host || !storedHostFits(row, def)) throw new OAuthHostChangedError();
}

/**
 * What a sign-in or a refresh of this row is for: its connector, and for account hosts its two
 * hosts. The start seals it into the state, the finish compares it, and `storeTokens`,
 * `markRefreshFailed` and `pauseRefresh` take it from the finish and the refresh. Throws `OAuthHostChangedError` when
 * the row's `host` column is not the host its settings give, or they give none.
 */
export function signInTarget(
  row: ConnectionRow,
  def: ConnectorDef,
): { connector: string } | { connector: string; apiHost: string; oauthHost: string } {
  if (hostsForm(def).form !== 'account') return { connector: def.key };
  if (!storedHostFits(row, def)) throw new OAuthHostChangedError();
  const { api, oauth } = accountHosts(def, row.settings);
  return { connector: def.key, apiHost: api, oauthHost: oauth };
}

/** The values in a connection's box; the checks are those `openTokens` and `clientOf` name. */
function openBox(row: ConnectionRow, def: ConnectorDef): Record<string, string> {
  if (row.secretBox === null) return {};
  if (def.key !== row.connector || !storedHostFits(row, def)) {
    throw new SecretsUnavailableError('the secrets of this connection cannot be opened');
  }
  return openSecrets(row.tenantId, boxOwner(row), row.secretBox);
}

/**
 * The tokens in a connection's box, for the refresh and revoke code of this folder only (not
 * exported from `connectors/index.ts`). The box opens only for the row's own owner, and only when
 * the stored host is the connector's (as `callConnector` builds the owner); a box that does not
 * open throws `SecretsUnavailableError`, which callers treat as `callConnector` does.
 */
export function openTokens(
  row: ConnectionRow,
  def: ConnectorDef,
): { accessToken?: string; refreshToken?: string } {
  const opened = openBox(row, def);
  return {
    ...(Object.hasOwn(opened, ACCESS) ? { accessToken: opened[ACCESS] as string } : {}),
    ...(Object.hasOwn(opened, REFRESH) ? { refreshToken: opened[REFRESH] as string } : {}),
  };
}

/**
 * The client a connection signs in with, for the refresh and revoke code of this folder only:
 * its own one, opened from its box under the checks of `openTokens` (`SecretsUnavailableError` for a
 * box that does not open), or the platform's. Null when either value is missing or blank, which is
 * `oauth_not_configured`.
 */
export function clientOf(row: ConnectionRow, def: ConnectorDef): OAuthClient | null {
  if (def.oauth?.client !== 'connection') return oauthClient(def);
  const { clientId: id = '', clientSecret: secret = '' } = openBox(row, def);
  return id.trim() === '' || secret.trim() === '' ? null : { id, secret };
}

/**
 * The mark of a code-flow connection the vendor refused for a day with a code that does not say that
 * the token is dead. Only a likely end, so the vendor is still asked, every six hours at first: when it
 * was no more than a long fault, the connection comes back by itself. The claim of the lease sets the
 * next time (`claimRefreshLease`), so a question that changes nothing writes nothing after it.
 */
export const REFUSED_CODE = 'oauth_refresh_refused';
/** Until when after the mark the vendor is asked so often, then once a day, then only for a person. */
export const REFUSED_OFTEN_DAYS = 14;
export const REFUSED_LAST_DAYS = 60;
/** SQL: when the vendor of a connection marked `REFUSED_CODE` is asked next. */
const ASK_AGAIN = `now() + case when integration_oauth.refresh_failed_at < now() - interval '${REFUSED_OFTEN_DAYS} days'
  then interval '1 day' else interval '6 hours' end`;

/** SQL ($7 is `REFUSED_CODE`): the row is marked so, in the code flow. */
const MARKED = `(integration_oauth.flow = 'code'
  and integration_oauth.refresh_failed_code is not distinct from $7)`;

class NotClaimed extends Error {}

/**
 * Claims the refresh lease of a connection for `seconds`, in its own `commitChange`, as one
 * statement: an upsert of the OAuth row that takes the lease only when no lease is running, and
 * only while the connection exists (its row `for key share`, the first lock of the order). Returns
 * the lease id, or null when another holder has it or the connection is gone (no row is left). Of a
 * connection marked `REFUSED_CODE` the claim is the question itself: it says when the next one may be,
 * and that time, hours after any lease, is what keeps a second claim away.
 */
export async function claimRefreshLease(
  db: TenantDb,
  actor: Actor,
  connectionId: string,
  def: ConnectorDef,
  seconds: number = REFRESH_LEASE_SECONDS,
): Promise<string | null> {
  if (def?.oauth === undefined) throw new TypeError('claimRefreshLease: not an OAuth connector');
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 3600) {
    throw new TypeError('claimRefreshLease: the lease is 1 to 3600 seconds');
  }
  if (!isId(connectionId)) return null;
  const id = connectionId.toLowerCase();
  const flow = def.oauth.flow;
  return commitChange(db, {
    actor,
    action: 'connection.oauth.lease',
    object: { kind: 'connection', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const rows = await tx.query<{ refresh_lease_id: string }>(
        `insert into tenant.integration_oauth
           (tenant_id, connection_id, flow, refresh_lease_id, refresh_lease_until)
         select $1::uuid, $2::uuid, $3, $4::uuid, now() + make_interval(secs => $5::int)
          where exists (
            select 1 from tenant.integration_connections
             where tenant_id = $1::uuid and id = $2::uuid and connector = $6
             for key share)
         on conflict (tenant_id, connection_id) do update
           set refresh_lease_id = excluded.refresh_lease_id,
               refresh_lease_until = excluded.refresh_lease_until,
               refresh_retry_at = case when ${MARKED} then ${ASK_AGAIN}
                                       else integration_oauth.refresh_retry_at end
          where (integration_oauth.refresh_lease_until is null
                 or integration_oauth.refresh_lease_until < now() or ${MARKED})
            and (integration_oauth.refresh_retry_at is null
                 or integration_oauth.refresh_retry_at <= now() or not ${MARKED})
         returning refresh_lease_id::text`,
        [tx.tenantId, id, flow, newId(), seconds, def.key, REFUSED_CODE],
      );
      const lease = rows[0]?.refresh_lease_id;
      if (lease === undefined) throw new NotClaimed();
      return lease;
    },
    audit: () => ({ seconds }),
    events: () => [{ topic: 'connection.oauth.leased', payload: { connectionId: id } }],
  }).catch((error: unknown) => {
    if (error instanceof NotClaimed) return null;
    throw error;
  });
}

type LeasedRow = {
  refresh_failed_at: Date | null;
  refresh_refused_code: string | null;
  refresh_tries: number;
};

/**
 * Locks the connection row (`for key share`) and then the OAuth row while it holds `leaseId`;
 * `OAuthLeaseLostError` when it does not (or either row is gone).
 */
async function lockLeased(tx: TenantWriteTx, id: string, leaseId: string): Promise<LeasedRow> {
  const connection = await tx.query(
    `select 1 from tenant.integration_connections where id = $1::uuid for key share`,
    [id],
  );
  if (connection.length === 0) throw new OAuthLeaseLostError();
  const [row] = await tx.query<LeasedRow>(
    `select refresh_failed_at, refresh_refused_code, refresh_tries from tenant.integration_oauth
      where connection_id = $1::uuid and refresh_lease_id = $2::uuid for update`,
    [id, leaseId],
  );
  if (row === undefined) throw new OAuthLeaseLostError();
  return row;
}

/**
 * Records that the vendor refused a refresh: sets `refresh_failed_code`, and `refresh_failed_at`
 * only when it was not set yet (`turned`: this failure is the first since the last success; a
 * client-credentials connection's time is set again on each refusal, `turned` stays as said), and
 * clears the lease. Only the lease holder marks: a refresher whose lease was lost (another one
 * rotated the token since) would mark a connection that works, so it gets `OAuthLeaseLostError`
 * and nothing is written. When the failure turns (`refresh_failed_at` was null), the tenant's
 * administrators are told in the same change (`connections.oauth.failed`, one per turn: the lease
 * id of the refresher is in its `dedupeKey`); the subject holds the connection id and the code
 * only. They are read before the change, and only when the state read first shows a turn (the
 * state read inside the change decides). A refusal found by a workflow's call and one found by
 * the schedule `connections.oauth.refresh` notify alike.
 *
 * `vendorCode` is the vendor's own code where `code` is one of ours (`oauth_refresh_refused`).
 *
 * `refusedBy` is what the refused request was built for (`signInTarget`). A row that names another
 * connector or account host by now, changed by something other than `updateConnection` (which ends the
 * lease), is not the one that was refused: `OAuthHostChangedError`, nothing written, nobody told.
 */
export async function markRefreshFailed(
  db: TenantDb,
  actor: Actor,
  connectionId: string,
  code: string,
  leaseId: string,
  vendorCode: string | null = null,
  refusedBy?: BuiltFor,
): Promise<{ turned: boolean }> {
  if (!CODE.test(code) || (vendorCode !== null && !CODE.test(vendorCode))) {
    throw new TypeError('markRefreshFailed: the code is not [a-z0-9_]{1,60}');
  }
  if (!isId(leaseId)) throw new TypeError('markRefreshFailed: not a lease id');
  if (!isId(connectionId)) throw new OAuthLeaseLostError();
  const id = connectionId.toLowerCase();
  const seen = await readOAuthStatus(db, id);
  const admins =
    seen !== null && seen.refreshFailedAt === null
      ? (await tenantAdmins(db.tenantId)).map((a) => a.userId)
      : [];
  return commitChange(db, {
    actor,
    action: 'connection.oauth.refresh_failed',
    object: { kind: 'connection', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const before = await lockLeased(tx, id, leaseId);
      await checkRefused(tx, id, refusedBy);
      // A client-credentials connection is tried again 15 minutes after its last refusal
      // (`refresh.ts`), so each refusal sets the time again; a code-flow one keeps its first.
      await tx.query(
        `update tenant.integration_oauth
            set refresh_failed_at = case when flow = 'client_credentials' then now()
                                         else coalesce(refresh_failed_at, now()) end,
                refresh_failed_code = $2,
                refresh_retry_at = case when flow = 'code' and $2 = $4
                                        then ${ASK_AGAIN} end,
                refresh_away_since = null, refresh_tries = 0, refresh_refused_since = null, refresh_refused_code = $3,
                refresh_lease_id = null, refresh_lease_until = null,
                version = version + 1, updated_at = now()
          where connection_id = $1::uuid`,
        [id, code, vendorCode, REFUSED_CODE],
      );
      const turned = before.refresh_failed_at === null;
      if (turned) {
        await notifyAll(tx, {
          kind: CONNECTIONS_OAUTH_FAILED.key,
          userIds: admins,
          subject: { connectionId: id, code },
          dedupeKey: `${CONNECTIONS_OAUTH_FAILED.key}:${id}:${leaseId.toLowerCase()}`,
        });
      }
      return { turned };
    },
    audit: (result) => ({
      code,
      turned: result.turned,
      ...(vendorCode === null ? {} : { vendorCode }),
    }),
    events: () => [{ topic: 'connection.oauth.refresh_failed', payload: { connectionId: id } }],
  });
}

/** The first pause after a refusal through a fault of ours, and the longest, in seconds. */
export const REFRESH_PAUSE_SECONDS = { first: 60, most: 1800 } as const;

/**
 * Records that the vendor refused a refresh for a reason that is ours (the platform's client
 * secret, say) or that nobody listed, with the vendor's code: the connection stays as it is, nobody
 * is told to sign in again, and the vendor is not asked before a pause that doubles with every refusal in a row, to half an
 * hour at most. `anew`: the refusals before were of another kind, so the count and the time of the
 * first start again. A mark an earlier version set for such a refusal goes. Clears the lease; only the
 * lease holder writes, else `OAuthLeaseLostError`. `refusedBy` as for `markRefreshFailed`: a pause
 * would keep a row the vendor never refused from its next refresh, and take a mark off it.
 */
export async function pauseRefresh(
  db: TenantDb,
  actor: Actor,
  connectionId: string,
  code: string,
  leaseId: string,
  anew = false,
  refusedBy?: BuiltFor,
): Promise<void> {
  if (typeof code !== 'string' || !CODE.test(code)) {
    throw new TypeError('pauseRefresh: the code is not [a-z0-9_]{1,60}');
  }
  if (!isId(leaseId)) throw new TypeError('pauseRefresh: not a lease id');
  if (!isId(connectionId)) throw new OAuthLeaseLostError();
  const id = connectionId.toLowerCase();
  await commitChange(db, {
    actor,
    action: 'connection.oauth.refresh_paused',
    object: { kind: 'connection', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await lockLeased(tx, id, leaseId);
      await checkRefused(tx, id, refusedBy);
      const [row] = await tx.query<{ tries: number }>(
        `update tenant.integration_oauth
            set refresh_retry_at = now() + make_interval(
                  secs => least($2::int * 2 ^ least(case when $5::boolean then 0 else refresh_tries end, 10),
                                $3::int)),
                refresh_tries = case when $5::boolean then 0 else refresh_tries end + 1,
                refresh_refused_since = case when $5::boolean then now()
                                             else coalesce(refresh_refused_since, now()) end,
                refresh_refused_code = $4,
                refresh_failed_at = null, refresh_failed_code = null, refresh_away_since = null,
                refresh_lease_id = null, refresh_lease_until = null,
                version = version + 1, updated_at = now()
          where connection_id = $1::uuid
          returning refresh_tries as tries`,
        [id, REFRESH_PAUSE_SECONDS.first, REFRESH_PAUSE_SECONDS.most, code, anew],
      );
      return row?.tries ?? 0;
    },
    audit: (tries) => ({ code, tries }),
    events: () => [{ topic: 'connection.oauth.refresh_paused', payload: { connectionId: id } }],
  });
}

/**
 * The waits after failures that pass by themselves (the vendor cannot be reached, is overloaded or
 * says "later"), in seconds: none after the first and the second in a row, then `first`, doubled up
 * to `most`. A vendor that names a time (`Retry-After`) gets it, up to `asked`.
 */
export const REFRESH_WAIT_SECONDS = { first: 15, most: 300, asked: 1800 } as const;

const PASSES =
  /^(?:timeout|connect_failed|dns_failed|tls|http_(?:408|429|[5-9]\d\d)|oauth_(?:temporarily_unavailable|server_error))$/;

/** Whether a failed refresh says nothing of the token, the client or the request: it passes. */
export const passesByItself = (code: string): boolean => PASSES.test(code);

/**
 * Gives a lease back without a result; false when the lease was no longer this caller's. With
 * `passed` (a failure of `passesByItself`) the row counts how many in a row there were and says when
 * the vendor may be asked again (`REFRESH_WAIT_SECONDS`). The count and the time of refusals
 * (`pauseRefresh`) and a mark stay as they are: a vendor that is away says nothing of them.
 * `refusedBy` as for `pauseRefresh`: a wait would keep a row the vendor was never asked for waiting.
 */
export async function releaseRefreshLease(
  db: TenantDb,
  actor: Actor,
  connectionId: string,
  leaseId: string,
  passed?: { code: string; retryAfterSeconds?: number; refusedBy?: BuiltFor },
): Promise<boolean> {
  if (!isId(leaseId)) throw new TypeError('releaseRefreshLease: not a lease id');
  if (passed !== undefined && !passesByItself(passed.code)) {
    throw new TypeError('releaseRefreshLease: not a failure that passes');
  }
  if (!isId(connectionId)) return false;
  const id = connectionId.toLowerCase();
  return commitChange(db, {
    actor,
    action: 'connection.oauth.release',
    object: { kind: 'connection', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const row = await lockLeased(tx, id, leaseId);
      if (passed !== undefined) await checkRefused(tx, id, passed.refusedBy);
      await tx.query(
        `update tenant.integration_oauth
            set refresh_lease_id = null, refresh_lease_until = null
          where connection_id = $1::uuid`,
        [id],
      );
      if (passed === undefined) return true;
      const { first, most, asked } = REFRESH_WAIT_SECONDS;
      const last = row.refresh_refused_code;
      const refused = last !== null && !passesByItself(last);
      const tries = refused ? row.refresh_tries : last === null ? 0 : row.refresh_tries + 1;
      let wait: number = most;
      if (!refused) wait = tries < 2 ? 0 : Math.min(first * 2 ** Math.min(tries - 2, 10), most);
      wait = Math.max(wait, Math.min(passed.retryAfterSeconds ?? 0, asked));
      await tx.query(
        `update tenant.integration_oauth
            set refresh_retry_at = case when $2::int > 0
                                        then now() + make_interval(secs => $2::int) end,
                refresh_tries = $3::int,
                refresh_refused_since = case when $4::boolean then refresh_refused_since
                                             else coalesce(refresh_refused_since, now()) end,
                refresh_refused_code = $5,
                refresh_away_since = case when ${IN_A_ROW} then coalesce(refresh_away_since, now())
                                          else now() end,
                version = version + 1, updated_at = now()
          where connection_id = $1::uuid`,
        [id, wait, tries, refused, refused ? last : passed.code],
      );
      return true;
    },
    audit: (): Record<string, string> => (passed === undefined ? {} : { code: passed.code }),
    events: () => [{ topic: 'connection.oauth.released', payload: { connectionId: id } }],
  }).catch((error: unknown) => {
    if (error instanceof OAuthLeaseLostError) return false;
    throw error;
  });
}

/**
 * Makes sure the refresh lease the caller holds runs at least `atLeast` more seconds before it
 * spends a refresh token at the vendor (chain review S1). One read when enough is left (no write);
 * otherwise, in its own `commitChange` and only while the row still holds `leaseId` (the rows
 * locked in the one order), the lease is renewed to run `seconds` from now. A lease that ran out
 * but that no one claimed since is renewed too: the claim and the renewal both lock the OAuth row,
 * so only one of them can hold it. Throws `OAuthLeaseLostError` (nothing written) when the row no
 * longer holds `leaseId`: that caller must not call the vendor.
 */
export async function ensureRefreshLease(
  db: TenantDb,
  actor: Actor,
  connectionId: string,
  leaseId: string,
  atLeast: number,
  seconds: number = REFRESH_LEASE_SECONDS,
): Promise<void> {
  if (!isId(leaseId)) throw new TypeError('ensureRefreshLease: not a lease id');
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 3600) {
    throw new TypeError('ensureRefreshLease: the lease is 1 to 3600 seconds');
  }
  if (!Number.isFinite(atLeast) || atLeast < 0 || atLeast > seconds) {
    throw new TypeError('ensureRefreshLease: atLeast is 0 to the length of the lease');
  }
  if (!isId(connectionId)) throw new OAuthLeaseLostError();
  const id = connectionId.toLowerCase();
  const lease = leaseId.toLowerCase();
  const [row] = await db.read((tx) =>
    tx.query<{ refresh_lease_id: string | null; left: number | null }>(
      `select refresh_lease_id::text,
              extract(epoch from refresh_lease_until - now())::float8 as left
         from tenant.integration_oauth
        where connection_id = $1::uuid`,
      [id],
    ),
  );
  if (row === undefined || row.refresh_lease_id !== lease) throw new OAuthLeaseLostError();
  if (row.left !== null && Number(row.left) >= atLeast) return;
  await commitChange(db, {
    actor,
    action: 'connection.oauth.lease_renew',
    object: { kind: 'connection', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await lockLeased(tx, id, lease);
      await tx.query(
        `update tenant.integration_oauth
            set refresh_lease_until = now() + make_interval(secs => $2::int)
          where connection_id = $1::uuid`,
        [id, seconds],
      );
    },
    audit: () => ({ seconds }),
    events: () => [{ topic: 'connection.oauth.lease_renewed', payload: { connectionId: id } }],
  });
}

/**
 * Whether a refresh lease of the connection is running now (held and not run out): what a caller
 * that could not claim the lease waits on (`refresh.ts`).
 */
export async function refreshLeaseRunning(db: TenantDb, connectionId: string): Promise<boolean> {
  if (!isId(connectionId)) return false;
  const [row] = await db.read((tx) =>
    tx.query<{ running: boolean }>(
      `select refresh_lease_until is not null and refresh_lease_until >= now() as running
         from tenant.integration_oauth
        where connection_id = $1::uuid`,
      [connectionId],
    ),
  );
  return row?.running === true;
}
