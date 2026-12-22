// What every request through a tenant's own connection has in common (autobuild/SPEC.md Q41.416
// lines 2, 3 and 5 to 9, Q41.419, Q41.423): the features, the platform's stop, the credential of
// the connection, pacing, the gate, one repeat after a `401`, and the cleaned answer. Which account
// a request may name is decided before `sendConnected` is called, in `index.ts`.
//
// A credential value lives in `Token` and in the set of `sendConnected` and nowhere else: no
// answer, error or log line of this file holds one, nor the address of the request.
import type { Actor, TenantDb } from '@erp/db';
import { EgressError, type EgressPolicy, type EgressResponse } from '@erp/egress';
import { egress } from '../../adapters/egress.ts';
import {
  boxOwner,
  getConnector,
  oauthClient,
  openSecrets,
  readConnection,
  readOAuthStatus,
  refreshConnection,
  SecretsUnavailableError,
} from '../../connectors/index.ts';
import { runtimeReader } from '../../middleware/tenant-state.ts';
import { fakeAnswer, platformAvailable } from './fake.ts';
import type { SendAnswer } from './index.ts';
import { changedObject, noteAnswer, takeSlot } from './pacing.ts';
import { ADS_PLATFORMS, type BuiltAdsPlatform } from './platforms.ts';
import { checkBodyForSecrets } from './request.ts';
import { cleanAnswer, wireSecrets } from './secrets.ts';
import type { AdsPlatform, WireRequest } from './wire-types.ts';

/** How long one request may take in all; the gate allows no more. */
const TIMEOUT_MS = 15_000;
/** A token that ends within this many seconds is refreshed before it is used. */
const REFRESH_WITHIN_SECONDS = 5 * 60;
/** The wait of a `paced` that no platform or window named, and of `platform_stopped`. */
export const LATER_MS = 60_000;

export type NotSent = Extract<SendAnswer, { kind: 'not_sent' }>;

export const notSent = (
  reason: NotSent['reason'],
  retryAfterMs: number | null = null,
): NotSent => ({ kind: 'not_sent', reason, retryAfterMs });

// ---------------------------------------------------------------------------------------------
// Lines 2 and 3: may anything go out at all
// ---------------------------------------------------------------------------------------------

/** Shared by all calls of the process: a feature switched off counts after at most 30 seconds. */
const runtime = runtimeReader();

let stopped: ((platform: AdsPlatform) => Promise<boolean>) | null = null;

/**
 * TADS registers the check of its stop switch. Unregistered: nothing is stopped.
 *
 * "Stopped" means: send nothing at all to this platform. Every request is refused, reads and
 * `priority: 'safety'` included, so an advertisement can not be paused either. TADS registers only
 * its seal here (a leaked credential, an order of the platform); its normal stop, which still lets
 * pauses out, is its own.
 */
export function registerPlatformStop(
  check: ((platform: AdsPlatform) => Promise<boolean>) | null,
): void {
  stopped = check;
}

/**
 * The features of the tenant, then the platform, then its stop; null when all allow the call.
 * `safety` is no way round any of them. A check of the stop that answers anything but `false`
 * stops, and one that throws ends the call: nothing has been sent.
 */
export async function closedFor(
  tenantId: string,
  platform: AdsPlatform,
  origin: 'managed' | 'connected',
): Promise<NotSent | null> {
  const state = await runtime.get(tenantId);
  const needed = [
    'advertising.core',
    `advertising.${platform}`,
    ...(origin === 'managed' ? ['advertising.managed'] : ['connectors.core', 'connectors.oauth']),
  ];
  if (state === null || !needed.every((key) => state.features.includes(key)))
    return notSent('feature_off');
  if (!platformAvailable(platform).ok) return notSent('not_available');
  if (stopped !== null && (await stopped(platform)) !== false)
    return notSent('platform_stopped', LATER_MS);
  return null;
}

// ---------------------------------------------------------------------------------------------
// Line 5: the credential of a connection
// ---------------------------------------------------------------------------------------------

interface Token {
  value: string;
  /** What it was made with: the refresh token and the app's secret. Never for the gate. */
  madeFrom: readonly string[];
  /** When the connection's row was last changed before it was read. */
  since: Date;
}

export interface ConnectedCall {
  db: TenantDb;
  actor: Actor;
  platform: BuiltAdsPlatform;
  connectionId: string;
  /** The key of the account in pacing: its platform id, or one of its own without an account. */
  paceKey: string;
  /** Checked by `checkRequest` and by the account check. */
  hosts: readonly string[];
  request: WireRequest;
  cost?: number | undefined;
  priority?: 'normal' | 'safety' | undefined;
}

/** Answers of `refreshConnection` and of the gate that stand for a wait, or for a missing part. */
const REFUSALS: Readonly<Record<string, () => NotSent>> = {
  connection_missing: () => notSent('sign_in_again'),
  oauth_not_connected: () => notSent('sign_in_again'),
  oauth_refresh_failed: () => notSent('sign_in_again'),
  connector_off: () => notSent('feature_off'),
  secrets_unavailable: () => notSent('not_available'),
  oauth_not_configured: () => notSent('not_available'),
  host_blocked: () => notSent('not_available'),
  address_not_public: () => notSent('not_available'),
  self_host: () => notSent('not_available'),
  dns_failed: () => notSent('paced', LATER_MS),
  tls: () => notSent('paced', LATER_MS),
};

/** A code that only a mistake of ours brings about: thrown without address, call or cause. */
function bug(code: string): never {
  throw new Error(`advertising transport: ${code}`);
}

/** The connection's token as it is now. A connection of another connector is `wrong_account`. */
async function readToken(call: ConnectedCall): Promise<Token | NotSent> {
  const row = await readConnection(call.db, call.connectionId);
  if (row === null) return notSent('sign_in_again');
  if (row.connector !== ADS_PLATFORMS[call.platform].connector) return notSent('wrong_account');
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
  const def = getConnector(row.connector);
  const app = def === undefined ? null : oauthClient(def);
  const madeFrom = [oauthRefreshToken, app?.secret ?? ''].filter((v) => v !== '');
  return { value, madeFrom, since: row.updatedAt };
}

/** Refreshes `held` when it ends within `within` seconds; the token to use, or why there is none. */
async function refresh(call: ConnectedCall, held: Token, within: number): Promise<Token | NotSent> {
  const state = await runtime.get(call.db.tenantId);
  const result = await refreshConnection(call.db, call.actor, call.connectionId, {
    within,
    features: state?.features ?? [],
    heldSince: held.since,
  });
  if (result.ok) {
    if (!result.refreshed) return held;
    const next = await readToken(call);
    // The new token was made with the refresh token of before; the vendor may have replaced it.
    return 'kind' in next ? next : { ...next, madeFrom: [...next.madeFrom, ...held.madeFrom] };
  }
  if (result.transient) return notSent('paced', LATER_MS);
  // The token endpoint's answer was too large: our request has not left, so nothing is lost.
  if (result.code === 'response_too_large') return notSent('paced', LATER_MS);
  return (REFUSALS[result.code] ?? bug)(result.code);
}

/** The token for the first try: whose connection it is comes before any call to refresh it. */
async function firstToken(call: ConnectedCall): Promise<Token | NotSent> {
  const held = await readToken(call);
  return 'kind' in held ? held : refresh(call, held, REFRESH_WITHIN_SECONDS);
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
async function tokenAfter(call: ConnectedCall, refused: string): Promise<Token | NotSent | null> {
  const status = await readOAuthStatus(call.db, call.connectionId);
  const now = await readToken(call);
  if ('kind' in now || now.value !== refused) return now;
  const end = status?.expiresAt ?? null;
  if (end === null) return null;
  const within = Math.max(0, Math.ceil((end.getTime() - Date.now()) / 1000)) + 1;
  const next = await refresh(call, now, within);
  return 'kind' in next || next.value !== refused ? next : null;
}

// ---------------------------------------------------------------------------------------------
// Lines 6 to 9: pacing, the gate, one repeat, the clean answer
// ---------------------------------------------------------------------------------------------

/** What a failed call of the gate says about the request (Q41.423). */
function afterGateError(error: unknown): SendAnswer {
  if (!(error instanceof EgressError)) return bug('unexpected');
  const { code } = error;
  if (code === 'timeout' || code === 'connect_failed' || code === 'response_too_large')
    return { kind: 'lost', code };
  return (REFUSALS[code] ?? bug)(code);
}

/** One try with one token. `seen` gets every value of the call; the answer is not yet clean. */
async function tryOnce(
  call: ConnectedCall,
  token: Token,
  seen: Set<string>,
  repeat: boolean,
): Promise<SendAnswer> {
  const { platform, request } = call;
  const secrets = wireSecrets(platform, request.secrets, token.value);
  for (const value of [...secrets.all, ...token.madeFrom]) seen.add(value);
  checkBodyForSecrets(request, [...seen]);

  const slot = await takeSlot({
    platform,
    accountId: call.paceKey,
    tenantId: call.db.tenantId,
    cost: call.cost ?? 1,
    priority: call.priority ?? 'normal',
    // The first try took the object's window of 30 seconds, and the platform refused it.
    object: repeat ? null : changedObject(platform, request),
  });
  if (!slot.ok) return notSent('paced', slot.retryAfterMs);

  const policy: EgressPolicy = {
    hosts: call.hosts,
    maxRedirects: 0,
    timeoutMs: TIMEOUT_MS,
    ...(request.maxRequestBytes === undefined ? {} : { maxRequestBytes: request.maxRequestBytes }),
    ...(request.maxResponseBytes === undefined
      ? {}
      : { maxResponseBytes: request.maxResponseBytes }),
  };
  let response: EgressResponse;
  try {
    response = await egress().request(
      {
        method: request.method,
        url: request.url,
        headers: request.headers,
        ...(request.body === undefined ? {} : { body: request.body }),
        secrets: secrets.gate,
      },
      policy,
    );
  } catch (error) {
    return afterGateError(error);
  }
  const { status, headers, body } = response;
  await noteAnswer({
    platform,
    accountId: call.paceKey,
    status,
    headers,
    streak: slot.streak,
    platformStreak: slot.platformStreak,
  });
  return { kind: 'answered', response: { status, headers, body } };
}

/** Whether a `401` can be about the token: a download goes out without one. */
const sendsToken = (request: WireRequest): boolean =>
  request.secrets.some((name) => name === 'oauthAccessToken' || name === 'appSecretProof');

/**
 * Sends a checked request with the token of a tenant's connection: the credential, pacing, the
 * gate, and after a `401` once more with a newer token. A fake (`fake.ts`) replaces all of it.
 * `wrong_account`: the connection is of another platform.
 */
export async function sendConnected(call: ConnectedCall): Promise<SendAnswer> {
  const faked = fakeAnswer(call.platform, call.request);
  if (faked !== null) return faked;
  const token = await firstToken(call);
  if ('kind' in token) return token;
  const seen = new Set<string>();
  let answer = await tryOnce(call, token, seen, false);
  if (answer.kind === 'answered' && answer.response.status === 401 && sendsToken(call.request)) {
    const next = await tokenAfter(call, token.value);
    if (next !== null) answer = 'kind' in next ? next : await tryOnce(call, next, seen, true);
  }
  return answer.kind === 'answered'
    ? { kind: 'answered', response: cleanAnswer(answer.response, [...seen]) }
    : answer;
}
