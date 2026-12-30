// What every request to a platform has in common (autobuild/SPEC.md Q41.416 lines 2, 3 and 5 to 9,
// Q41.419, Q41.423): the features, the platform's stop, the alarm, pacing, the gate, one repeat after
// a `401`, and the cleaned answer; and the credential of a tenant's own connection. Our manager's
// credential is in `managed.ts`: both are a `TokenSource`. Which account a request may name is
// decided before anything here is sent, in `index.ts`, `discovery.ts` and `managed.ts`.
//
// A credential value lives in `Token` and in `Exchange` and nowhere else: no answer that leaves the
// transport, no error and no log line of this file holds one, nor the address of the request.
import { type Actor, platformApi, type TenantDb } from '@erp/db';
import { EgressError, type EgressPolicy, type EgressResponse } from '@erp/egress';
import { egress } from '../../adapters/egress.ts';
import {
  boxOwner,
  clientSecretValues,
  getConnector,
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
import type { AdsPlatform, WireRequest, WireResponse } from './wire-types.ts';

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
 * `safety` is no way round any of them. `withoutFeatures` skips the features, and only two things say
 * it: the answer of `onlyReduces`, because a pause must leave at every billing stage, and the two
 * doors of our own jobs (`sendForSlot`, `sendManager` told `tenantId: null`), because a tenant that is
 * closed or gone has no features; which requests may do without is decided by `mayOwn` and by the
 * marked rows of `accounts.ts`. A tenant id that is null by itself skips nothing: at a door of a
 * tenant it is a mistake, and `feature_off`. A check of the stop that answers anything but `false`
 * stops, and one that throws ends the call: nothing has been sent.
 */
export async function closedFor(
  tenantId: string | null,
  platform: AdsPlatform,
  origin: 'managed' | 'connected',
  withoutFeatures = false,
): Promise<NotSent | null> {
  if (!withoutFeatures && (tenantId === null || !(await hasFeatures(tenantId, platform, origin))))
    return notSent('feature_off');
  if (!platformAvailable(platform).ok) return notSent('not_available');
  return stopOf(platform);
}

async function hasFeatures(
  tenantId: string,
  platform: AdsPlatform,
  origin: 'managed' | 'connected',
): Promise<boolean> {
  const state = await runtime.get(tenantId);
  const needed = [
    'advertising.core',
    `advertising.${platform}`,
    ...(origin === 'managed' ? ['advertising.managed'] : ['connectors.core', 'connectors.oauth']),
  ];
  return state !== null && needed.every((key) => state.features.includes(key));
}

/** The stop as it is now. */
const stopOf = async (platform: AdsPlatform): Promise<NotSent | null> =>
  stopped !== null && (await stopped(platform)) !== false
    ? notSent('platform_stopped', LATER_MS)
    : null;

/**
 * The alarm of Q41.409 and one line with our own ids; a call of our manager has no account of ours
 * to name. A failing note changes no answer. Without a tenant `ownId` is the id of our slot, and the
 * line is all: the alarm is counted per tenant, so the caller puts the task for staff.
 */
export async function noteWrongAccount(
  tenantId: string | null,
  ownId: string | null,
  platform: AdsPlatform,
): Promise<void> {
  if (tenantId === null) {
    console.error('ads.wrong_account', { ...(ownId === null ? {} : { slotId: ownId }), platform });
    return;
  }
  console.error('ads.wrong_account', {
    tenantId,
    ...(ownId === null ? {} : { accountId: ownId }),
    platform,
  });
  try {
    await platformApi().ads_alarm_note(platform, tenantId, 'wrong_account');
  } catch {
    // The line above stands in the log; the request was not sent either way.
  }
}

// ---------------------------------------------------------------------------------------------
// One request and where its credential comes from
// ---------------------------------------------------------------------------------------------

export interface Token {
  value: string;
  /** What it was made with: the refresh token and the app's secret. Never for the gate. */
  madeFrom: readonly string[];
}

/** Where the credential of a request comes from: a tenant's connection, our manager, or a Page. */
export interface TokenSource {
  /** The token for the first try. */
  first(): Promise<Token | NotSent>;
  /** The token for the one repeat after a `401`; null when the `401` is the answer. */
  after(refused: string): Promise<Token | NotSent | null>;
  /** Told of the last answer to a request, and of the token it carried. Never throws. */
  answered?(response: WireResponse, token: string): Promise<void>;
}

export interface Call {
  /** Whose share of the pacing it takes; null: nobody's, for our own jobs. */
  tenantId: string | null;
  platform: BuiltAdsPlatform;
  /** Its key in pacing: `paceKeyOf` its account, or one of its own without an account. */
  paceKey: string;
  /** Checked by `checkRequest` and by the account check. */
  hosts: readonly string[];
  request: WireRequest;
  cost?: number | undefined;
  priority?: 'normal' | 'safety' | undefined;
}

/** What stands for the secret of our app at the platform; none when it is not configured. */
export function appSecretsOf(platform: BuiltAdsPlatform): string[] {
  const def = getConnector(ADS_PLATFORMS[platform].connector);
  return def === undefined ? [] : clientSecretValues(def);
}

// ---------------------------------------------------------------------------------------------
// Line 5: the credential of a connection
// ---------------------------------------------------------------------------------------------

interface HeldToken extends Token {
  /** When the connection's row was last changed before it was read. */
  since: Date;
}

export interface Connection {
  db: TenantDb;
  actor: Actor;
  platform: BuiltAdsPlatform;
  connectionId: string;
  /** The answer of `onlyReduces` for the request the token is for; left out: no. */
  reduces?: boolean;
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
async function readToken(call: Connection): Promise<HeldToken | NotSent> {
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
  const madeFrom = [oauthRefreshToken, ...appSecretsOf(call.platform)].filter((v) => v !== '');
  return { value, madeFrom, since: row.updatedAt };
}

/** Refreshes `held` when it ends within `within` seconds; the token to use, or why there is none. */
async function refresh(
  call: Connection,
  held: HeldToken,
  within: number,
): Promise<HeldToken | NotSent> {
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

/**
 * The token for the first try: whose connection it is comes before any call to refresh it.
 *
 * `refreshConnection` asks the features too, even when the token is still good. A request that only
 * reduces spending then takes the token as long as it lives. It is never renewed without the
 * features: once it has run out, such a request is `feature_off` as well.
 */
async function firstToken(call: Connection): Promise<Token | NotSent> {
  const held = await readToken(call);
  if ('kind' in held) return held;
  const token = await refresh(call, held, REFRESH_WITHIN_SECONDS);
  const isOff = 'kind' in token && token.reason === 'feature_off';
  return isOff && call.reduces === true && (await stillLives(call)) ? held : token;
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
  call: Call,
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
    tenantId: call.tenantId,
    cost: call.cost ?? 1,
    priority: call.priority ?? 'normal',
    // The first try took the object's window of 30 seconds, and the platform refused it.
    object: repeat ? null : changedObject(platform, request),
  });
  if (!slot.ok) return notSent('paced', slot.retryAfterMs);
  // Again, right before it leaves: a refresh, a slot and a first try can take most of a minute, and
  // a seal that staff put on meanwhile (a leaked credential) must hold this request too.
  const stop = await stopOf(platform);
  if (stop !== null) return stop;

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

/** What happened, with every value of the call: the answer is not clean yet. */
export interface Exchange {
  answer: SendAnswer;
  seen: ReadonlySet<string>;
}

/**
 * Sends a checked request with the token of `source`: pacing, the gate, and after a `401` once more
 * with a newer token. The answer must pass `cleaned` before it leaves the transport.
 */
export async function exchange(call: Call, source: TokenSource): Promise<Exchange> {
  const seen = new Set<string>();
  let token = await source.first();
  if ('kind' in token) return { answer: token, seen };
  let answer = await tryOnce(call, token, seen, false);
  if (!sendsToken(call.request)) return { answer, seen };
  if (answer.kind === 'answered' && answer.response.status === 401) {
    const next = await source.after(token.value);
    if (next !== null && 'kind' in next) return { answer: next, seen };
    if (next !== null) {
      token = next;
      answer = await tryOnce(call, token, seen, true);
    }
  }
  if (answer.kind === 'answered') await source.answered?.(answer.response, token.value);
  return { answer, seen };
}

/** Line 9: the answer without any value of its call. */
export const cleaned = ({ answer, seen }: Exchange): SendAnswer =>
  answer.kind === 'answered'
    ? { kind: 'answered', response: cleanAnswer(answer.response, [...seen]) }
    : answer;

/** Lines 5 to 9 for a checked request. A fake (`fake.ts`) replaces all of them. */
export async function sendThrough(call: Call, source: TokenSource): Promise<SendAnswer> {
  return (await fakeAnswer(call.platform, call.request)) ?? cleaned(await exchange(call, source));
}

/** A tenant's own connection as the source. `wrong_account`: it is of another platform. */
export const connectionSource = (connection: Connection): TokenSource => ({
  first: () => firstToken(connection),
  after: (refused) => tokenAfter(connection, refused),
});
