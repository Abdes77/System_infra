// Where the credential of a request comes from, and the credential of a tenant's own connection
// with its renewal (autobuild/SPEC.md Q58.101). Whose features allow a renewal is the caller's to
// say, and it is asked when the renewal comes: a list taken when the call began may be old by then.
//
// A renewal sends our app's secret to the vendor, so the seal and the caller's `beforeRenewal` are
// asked for it too: under the lease of the renewal, right before its request leaves, and only then. A
// token that lives, one without an end, a paused renewal and one another process makes ask nobody.
//
// A credential value lives in `Token` and in `Exchange` (`send.ts`) and nowhere else.
import type { Actor, TenantDb } from '@erp/db';
import {
  boxOwner,
  openSecrets,
  readConnection,
  readOAuthStatus,
  refreshConnection,
  SecretsUnavailableError,
} from '../index.ts';
import {
  askCaller,
  LATER_MS,
  type NotSent,
  notSent,
  type Refusal,
  refusalOf,
  type SenderName,
  type SendResponse,
} from './outcome.ts';
import { checkVendor, type Vendor } from './pacing.ts';
import { sealOf } from './seal.ts';
import { appSecretsOf } from './secrets.ts';

/** A token that ends within this many seconds is refreshed before it is used. */
const REFRESH_WITHIN_SECONDS = 5 * 60;

export interface Token {
  value: string;
  /** What it was made with: the refresh token and what stands for the app's secret. Never for the gate. */
  madeFrom: readonly string[];
  /** When the connection's row was last changed before it was read; left out: no row of a tenant. */
  since?: Date | null;
}

/** Where the credential of a request comes from: a tenant's connection, our manager, or a Page. */
export interface TokenSource {
  /** The token for the first try. */
  first(): Promise<Token | NotSent>;
  /** The token for the one repeat after a `401`; null when the `401` is the answer. */
  after(refused: string): Promise<Token | NotSent | null>;
  /** Told of the last answer to a request, and of the token it carried. Never throws. */
  answered?(response: SendResponse, token: string): Promise<void>;
}

interface HeldToken extends Token {
  since: Date;
}

export interface Connection {
  db: TenantDb;
  actor: Actor;
  connectionId: string;
  /** The connector the connection must be of: a token of another one is `wrong_account`. */
  connector: string;
  /** Whose seal holds a renewal: the vendor of the call. */
  vendor: Vendor;
  /** The feature keys a renewal may count on, asked at each renewal. */
  features(): Promise<readonly string[]>;
  /**
   * Without the features the token is taken as long as it lives; it is never renewed without them.
   * Left out: without the features there is no token.
   */
  aliveWithoutFeatures?: boolean;
  /**
   * Asked before every renewal of the call, after the seal and right before the request to the token
   * endpoint leaves: null lets it go, a refusal is the answer as it stands, and nothing leaves. One
   * that throws, or answers anything else, is `not_available`. `beforeAttempt` comes after it.
   */
  beforeRenewal?(): Promise<Refusal | null>;
  name: SenderName;
}

/** The connection's token as it is now. A connection of another connector is `wrong_account`. */
async function readToken(call: Connection): Promise<HeldToken | NotSent> {
  const row = await readConnection(call.db, call.connectionId);
  if (row === null) return notSent('sign_in_again');
  if (row.connector !== call.connector) return notSent('wrong_account');
  if (row.status !== 'active') return notSent('no_account');
  if (row.secretBox === null) return notSent('sign_in_again');
  let box: Record<string, string>;
  try {
    box = openSecrets(call.db.tenantId, boxOwner(row), row.secretBox);
  } catch (error) {
    if (error instanceof SecretsUnavailableError) return notSent('not_available');
    throw error;
  }
  const { oauthAccessToken: value = '', oauthRefreshToken = '' } = box;
  if (value === '') return notSent('sign_in_again');
  const madeFrom = [oauthRefreshToken, ...appSecretsOf(call.connector)].filter((v) => v !== '');
  return { value, madeFrom, since: row.updatedAt };
}

/** What the seal, then the caller, has against a renewal that is about to leave. */
async function heldBack(call: Connection): Promise<NotSent | null> {
  const seal = await sealOf(call.vendor);
  if (seal !== null || call.beforeRenewal === undefined) return seal;
  const { name, vendor } = call;
  const at = { name, line: 'renewal_check_failed', vendor };
  return askCaller(() => call.beforeRenewal?.(), at);
}

/**
 * Refreshes `held` when it ends within `within` seconds; the token to use, or why there is none.
 * With `elseHeld` a token that still lives is taken without the features, unrenewed.
 */
async function refresh(
  call: Connection,
  held: HeldToken,
  within: number,
  elseHeld = false,
): Promise<HeldToken | NotSent> {
  let stop = null as NotSent | null;
  const result = await refreshConnection(call.db, call.actor, call.connectionId, {
    within,
    features: await call.features(),
    heldSince: held.since,
    mayAsk: async () => {
      stop = await heldBack(call);
      return stop === null;
    },
  });
  // Said by us, not by the vendor: the connection is as it was.
  if (stop !== null) return stop;
  if (result.ok) {
    if (!result.refreshed) return held;
    const next = await readToken(call);
    // The new token was made with the refresh token of before; the vendor may have replaced it.
    return 'kind' in next ? next : { ...next, madeFrom: [...next.madeFrom, ...held.madeFrom] };
  }
  if (result.transient) return notSent('paced', LATER_MS);
  // The token endpoint's answer was too large: our request has not left, so nothing is lost.
  if (result.code === 'response_too_large') return notSent('paced', LATER_MS);
  if (result.code === 'connector_off' && elseHeld && (await stillLives(call))) return held;
  return refusalOf(call.name, result.code);
}

/**
 * The token for the first try: whose connection it is comes before any call to refresh it.
 *
 * `refreshConnection` asks the features too, even when the token is still good: see
 * `aliveWithoutFeatures`. Once such a token has run out, the request is `feature_off` as well.
 */
async function firstToken(call: Connection): Promise<Token | NotSent> {
  const held = await readToken(call);
  if ('kind' in held) return held;
  return refresh(call, held, REFRESH_WITHIN_SECONDS, call.aliveWithoutFeatures === true);
}

async function stillLives(call: Connection): Promise<boolean> {
  const status = await readOAuthStatus(call.db, call.connectionId);
  if (status === null || !status.connected) return false;
  return status.expiresAt === null || status.expiresAt.getTime() > Date.now();
}

/**
 * The token for the one repeat after a `401`, or null when there is none and the `401` is the
 * answer: for a token without an end, and when the refresh brought the refused one again.
 *
 * `refreshConnection` has no force: asked for a token that lives longer than the refused one's own
 * end, it takes the refused one for run out, and a newer one that another process stores
 * meanwhile not. The end is read before the token: while the refused token is still in the box, it
 * is the end of that token.
 */
async function tokenAfter(call: Connection, refused: string): Promise<Token | NotSent | null> {
  const status = await readOAuthStatus(call.db, call.connectionId);
  const now = await readToken(call);
  if ('kind' in now || now.value !== refused) return now;
  const end = status?.expiresAt ?? null;
  if (end === null) return null;
  const within = Math.max(0, Math.ceil((end.getTime() - Date.now()) / 1000)) + 1;
  const next = await refresh(call, now, within);
  return 'kind' in next || next.value !== refused ? next : null;
}

/** A tenant's own connection as the source. A vendor without a rate is a `TypeError`: it has no seal. */
export function connectionSource(connection: Connection): TokenSource {
  checkVendor(connection.vendor);
  return {
    first: () => firstToken(connection),
    after: (refused) => tokenAfter(connection, refused),
  };
}
