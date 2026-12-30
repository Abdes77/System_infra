// Our own credential at each advertising platform, on the client side (autobuild/SPEC.md Q41.411).
// Staff hand a credential over as `inbox` of `platform.ads_managers`, encrypted for a key only this
// side holds (server-admin `advertisingManagers.setCredential`). Here it is opened, sealed again as
// `box` with the tenant secrets' master key, and, for Google, Microsoft and LinkedIn, turned into
// an access token that is kept fresh. Meta and TikTok give one token without an end.
//
// One process works on a row at a time, with the discipline of `connectors/oauth/refresh.ts`: take
// the lease, read the row again, call the platform with no transaction open, store under the
// lease. A lease here cannot be prolonged, so the call is made only while the lease outlives it by
// 40 seconds. Setting a new credential ends the lease: the store of the old one then writes
// nothing, and what the platform answered for it, a rotated refresh token included, is dropped.
//
// A refused credential (`failed`, `sign_in_again`) is not asked again until there is a new inbox or
// staff ask for a check. After any other failure the lease is given back, inbox and state stay, and
// the time is noted in a cursor, so that every process waits: the job 15 minutes, a caller one.
//
// No credential, key or text of a platform is in a log line, an error or a stored error code. The
// only answer with a secret in it is the access token `managerAccess` gives the transport, beside
// the values that token was made from, which it adds to the caller's `madeFrom`.
import {
  type AdsManager,
  type AdsManagerError,
  type AdsManagerStore,
  type JsonObject,
  type PlatformApi,
  platformApi,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { type Egress, EgressError, type EgressResponse } from '@erp/egress';
import { compactDecrypt, importJWK } from 'jose';
import { egress } from '../../adapters/egress.ts';
import {
  clientSecretValues,
  DEFAULT_LIFETIME_SECONDS,
  MAX_TOKEN_BYTES,
  oauthClient,
  readTokenAnswer,
  tokenRequest,
} from '../../connectors/oauth/flow.ts';
import {
  REFRESH_CALL_LEASE_SECONDS,
  REFRESH_POLL_MS,
  REFRESH_WAIT_MS,
} from '../../connectors/oauth/refresh.ts';
import {
  openSecrets,
  type SecretBox,
  SecretsUnavailableError,
  sealSecrets,
} from '../../connectors/secret-box.ts';
import { type ConnectorDef, getConnector } from '../../connectors/types/index.ts';
import { ADS_PLATFORMS, type BuiltAdsPlatform } from './platforms.ts';
import type { AdsPlatform } from './wire-types.ts';

/** How long the row is leased for one piece of work. */
export const MANAGER_LEASE_SECONDS = 60;
/** An access token that ends within this time is replaced before it is used. */
export const MANAGER_REFRESH_WITHIN_MS = 5 * 60_000;
/** A refreshable credential is used at least this often; Google drops one unused for six months. */
export const MANAGER_RENEW_EVERY_MS = 7 * 24 * 60 * 60_000;
/** How long the job leaves a platform alone after a failure that will pass. */
export const MANAGER_JOB_RETRY_MS = 15 * 60_000;
/** The same for `managerAccess`. */
export const MANAGER_ACCESS_RETRY_MS = 60_000;
/** The advised wait when another process works on the row, or it changed meanwhile. */
const BUSY_RETRY_MS = 1_000;
/** One log line per missing variable in this time. */
const LOG_EVERY_MS = 60 * 60_000;

const KEY_ALG = 'ECDH-ES+A256KW';
const CONTENT_ENC = 'A256GCM';

/** The platforms whose credential is a refresh token; the others give a token without an end. */
const REFRESHABLE: ReadonlySet<AdsPlatform> = new Set(['google', 'microsoft', 'linkedin']);

const isBuilt = (platform: AdsPlatform): platform is BuiltAdsPlatform =>
  Object.hasOwn(ADS_PLATFORMS, platform);

/** The cursor that holds the time of a platform's last failure that will pass. */
export const managerFailureCursor = (platform: AdsPlatform) => `ads.managers.failed.${platform}`;

export type ManagerAccess =
  | {
      ok: true;
      externalId: string;
      accessToken: string;
      /** Null: the token has no end (Meta, TikTok). */
      expiresAt: Date | null;
    }
  | {
      ok: false;
      reason: 'no_manager' | 'sign_in_again' | 'not_available' | 'paced';
      /** When a new try makes sense; null when time alone changes nothing. */
      retryAfterMs: number | null;
    };

/** What one process remembers (ms since the epoch, by the clock given). */
export interface ManagerMemory {
  /** When the line about a missing variable was last logged, by its name. */
  loggedAt: Map<string, number>;
  /** The job does nothing before this time. */
  quietUntil: number | null;
  /** When a run of the job began that has not ended yet; null when none is under way. */
  claimedAt: number | null;
}

/** A fresh, empty process memory. */
export function managerMemory(): ManagerMemory {
  return { loggedAt: new Map(), quietUntil: null, claimedAt: null };
}

const processMemory = managerMemory();

export interface ManagerOptions {
  /** The clock; default the real time. */
  now?: () => Date;
  /** Default `platformApi()`. */
  platform?: Pick<
    PlatformApi,
    | 'ads_manager_get'
    | 'ads_manager_lease'
    | 'ads_manager_store'
    | 'ads_manager_release'
    | 'ads_manager_verified'
    | 'job_cursor_get'
    | 'job_cursor_set'
  >;
  /** Default `egress()`. */
  gate?: Egress;
  /** Default the module's own. */
  memory?: ManagerMemory;
  /** Takes each log line; default `console.error`. */
  log?: (line: string) => void;
}

/** The options with their defaults. */
export interface ManagerContext {
  now: () => number;
  api: NonNullable<ManagerOptions['platform']>;
  gate: () => Egress;
  memory: ManagerMemory;
  log: (line: string) => void;
}

export function managerContext(opts: ManagerOptions = {}): ManagerContext {
  const { now, gate } = opts;
  return {
    now: now ? () => now().getTime() : Date.now,
    api: opts.platform ?? platformApi(),
    gate: () => gate ?? egress(),
    memory: opts.memory ?? processMemory,
    log: opts.log ?? ((line) => console.error(line)),
  };
}

type Refusal = Extract<ManagerAccess, { ok: false }>;
const refusal = (reason: Refusal['reason'], retryAfterMs: number | null = null): Refusal => ({
  ok: false,
  reason,
  retryAfterMs,
});

// ---- the keys ----

/** What opens an inbox, and the id of the master key that seals now. */
export interface ManagerKeys {
  privateKey: Awaited<ReturnType<typeof importJWK>>;
  kid: string;
}

/** One line per variable and hour: without it a waiting credential would look forgotten. */
function logMissing(ctx: ManagerContext, name: string): void {
  const now = ctx.now();
  const last = ctx.memory.loggedAt.get(name);
  if (last !== undefined && Math.abs(now - last) < LOG_EVERY_MS) return;
  ctx.memory.loggedAt.set(name, now);
  ctx.log(`ads.manager_unavailable: ${name} is not set or not usable`);
}

/** ADS_MANAGER_PRIVATE_KEY, a P-256 JWK in base64url; null when unset or unreadable. */
async function privateKeyFromEnv(): Promise<ManagerKeys['privateKey'] | null> {
  const raw = process.env.ADS_MANAGER_PRIVATE_KEY?.trim() ?? '';
  if (raw === '') return null;
  // No error leaves this function: its text could quote the variable.
  try {
    const jwk = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    > | null;
    const { kty, crv, x, y, d } = jwk ?? {};
    if (kty !== 'EC' || crv !== 'P-256') return null;
    if (typeof x !== 'string' || typeof y !== 'string' || typeof d !== 'string') return null;
    return await importJWK({ kty, crv, x, y, d }, KEY_ALG);
  } catch {
    return null;
  }
}

/** Both keys this side needs, or null with a log line that names the variable. No database call. */
export async function managerKeys(ctx: ManagerContext): Promise<ManagerKeys | null> {
  const privateKey = await privateKeyFromEnv();
  if (privateKey === null) {
    logMissing(ctx, 'ADS_MANAGER_PRIVATE_KEY');
    return null;
  }
  try {
    // An empty box names the first master key, and proves that the variable can be used.
    return { privateKey, kid: sealSecrets('platform', 'ads_manager', {}).kid };
  } catch (error) {
    if (!(error instanceof SecretsUnavailableError)) throw error;
    logMissing(ctx, 'TENANT_SECRETS_KEYS');
    return null;
  }
}

// ---- the credential of a row ----

/** What a box holds: the long-lived credential and, for the refreshable three, the token. */
interface Values {
  credential: string;
  accessToken?: string;
  /**
   * The refresh token the access token was made with, when the platform replaced it in that answer
   * and it can live on (Microsoft). Kept for the cleaning of answers only, and never sent.
   */
  madeWith?: string;
}

/** A longer one is not kept: the row's box takes 65,536 bytes for all three. */
const MAX_MADE_WITH_BYTES = 8_192;

const replacedBy = (next: string | undefined, credential: string): Pick<Values, 'madeWith'> =>
  next === undefined ||
  next === credential ||
  Buffer.byteLength(credential, 'utf8') > MAX_MADE_WITH_BYTES
    ? {}
    : { madeWith: credential };

const boxOwnerOf = (platform: AdsPlatform) => `ads_manager:${platform}`;

const seal = (platform: AdsPlatform, values: Values): JsonObject => ({
  ...sealSecrets('platform', boxOwnerOf(platform), { ...values }),
});

/** The values of the row's box; null when it does not open here. */
function openBox(row: AdsManager): Partial<Values> | null {
  try {
    return openSecrets('platform', boxOwnerOf(row.platform), row.box as unknown as SecretBox);
  } catch (error) {
    if (error instanceof SecretsUnavailableError) return null;
    throw error;
  }
}

/**
 * Whether a text can be the platform's credential. A refresh token travels in a form body; a token
 * without an end goes into a header, where a space or another character is a mistake of whoever
 * pasted it.
 */
function shapeOk(platform: AdsPlatform, credential: string | undefined): credential is string {
  if (credential === undefined || Buffer.byteLength(credential, 'utf8') > MAX_TOKEN_BYTES) {
    return false;
  }
  return REFRESHABLE.has(platform)
    ? credential.trim() !== '' && !/\p{Cc}/u.test(credential)
    : /^[\x21-\x7e]+$/.test(credential);
}

type Opened = { ok: true; values: Values } | { ok: false; error: AdsManagerError };

/** Decrypts the row's inbox; its protected header must name the row's platform and account. */
async function openInbox(row: AdsManager, inbox: string, keys: ManagerKeys): Promise<Opened> {
  let credential: string;
  try {
    const { plaintext, protectedHeader } = await compactDecrypt(inbox, keys.privateKey, {
      keyManagementAlgorithms: [KEY_ALG],
      contentEncryptionAlgorithms: [CONTENT_ENC],
    });
    const { platform, externalId } = protectedHeader as Record<string, unknown>;
    if (platform !== row.platform || externalId !== row.externalId) {
      return { ok: false, error: 'inbox_mismatch' };
    }
    credential = new TextDecoder('utf-8', { fatal: true }).decode(plaintext);
  } catch {
    return { ok: false, error: 'inbox_unreadable' };
  }
  if (!shapeOk(row.platform, credential)) return { ok: false, error: 'bad_shape' };
  return { ok: true, values: { credential } };
}

/** The row's credential: a waiting inbox before the box. */
async function openCredential(row: AdsManager, keys: ManagerKeys): Promise<Opened> {
  if (row.inbox !== null) return openInbox(row, row.inbox, keys);
  // An earlier failure left neither: only a new credential helps, and the code stays what it was.
  if (row.box === null) return { ok: false, error: row.lastError ?? 'bad_shape' };
  const values = openBox(row);
  if (values === null) return { ok: false, error: 'secrets_unavailable' };
  const { credential, accessToken, madeWith } = values;
  if (!shapeOk(row.platform, credential)) return { ok: false, error: 'bad_shape' };
  return {
    ok: true,
    values: {
      credential,
      ...(accessToken ? { accessToken } : {}),
      ...(madeWith ? { madeWith } : {}),
    },
  };
}

/** The token a `ready` row can give now: not the one refused (`not`), nor one about to end. */
function heldAccess(
  row: AdsManager,
  now: number,
  not?: string,
  madeFrom?: Set<string>,
): ManagerAccess | null {
  if (row.state !== 'ready' || row.box === null) return null;
  const values = openBox(row);
  if (values === null || !shapeOk(row.platform, values.credential)) return null;
  const { externalId } = row;
  if (!REFRESHABLE.has(row.platform)) {
    // The platform refused the only token there is, and none can be made from it.
    if (values.credential === not) return refusal('sign_in_again');
    return { ok: true, externalId, accessToken: values.credential, expiresAt: null };
  }
  const { accessToken } = values;
  if (accessToken === undefined || accessToken === not || row.expiresAt === null) return null;
  if (row.expiresAt.getTime() - now <= MANAGER_REFRESH_WITHIN_MS) return null;
  for (const value of [values.credential, values.madeWith]) if (value) madeFrom?.add(value);
  return { ok: true, externalId, accessToken, expiresAt: row.expiresAt };
}

// ---- what a row needs ----

/**
 * `seal`: open the credential and seal it again. `token`: also get an access token for it.
 * Otherwise nothing is to do, and this is the answer.
 */
type Need = 'seal' | 'token' | ManagerAccess;

interface Purpose {
  need(row: AdsManager | null): Need;
  /** How long this caller leaves the platform alone after a failure that will pass. */
  retryMs: number;
  /** Gets every value the caller's token was made from. */
  madeFrom?: Set<string> | undefined;
  /** The caller's last word before the platform is asked for a token; left out: nobody is asked. */
  mayAsk?: MayAsk | undefined;
}

type MayAsk = () => Promise<boolean>;

const NOTHING = refusal('not_available');

/** The work that takes a credential all the way to `ready`. */
const fully = (row: AdsManager): Need => (REFRESHABLE.has(row.platform) ? 'token' : 'seal');

const waiting = (row: AdsManager) => row.inbox !== null || row.checkRequestedAt !== null;

/** For `managerAccess`: only what stands between the caller and a token. */
const accessPurpose = (ctx: ManagerContext, { not, madeFrom, mayAsk }: AccessOptions): Purpose => ({
  retryMs: MANAGER_ACCESS_RETRY_MS,
  madeFrom,
  mayAsk,
  need(row) {
    if (row === null) return refusal('no_manager');
    const held = heldAccess(row, ctx.now(), not, madeFrom);
    if (held !== null) return held;
    if (row.state !== 'failed' || waiting(row)) return fully(row);
    if (row.lastError !== 'secrets_unavailable') return refusal('sign_in_again');
    // The master key is back when the box opens again; no staff member has to act for it.
    return openBox(row) === null ? refusal('not_available') : fully(row);
  },
});

/** For the job: waiting inboxes and checks, a key that is no longer the first, the week's use. */
const jobPurpose = (ctx: ManagerContext, keys: ManagerKeys): Purpose => ({
  retryMs: MANAGER_JOB_RETRY_MS,
  need(row) {
    if (row === null) return NOTHING;
    if (waiting(row)) return fully(row);
    if (row.box === null) return NOTHING;
    const opens = openBox(row) !== null;
    if (row.state === 'failed') {
      if (!opens) return NOTHING;
      if (row.lastError === 'secrets_unavailable') return fully(row);
    }
    if (row.box.kid !== keys.kid || !opens) return 'seal';
    const renewed = row.verifiedAt?.getTime() ?? 0;
    const due = ctx.now() - renewed >= MANAGER_RENEW_EVERY_MS;
    return row.state === 'ready' && REFRESHABLE.has(row.platform) && due ? 'token' : NOTHING;
  },
});

// ---- the work ----

/** A piece of work under the lease: `stored` when it wrote the row, which ended the lease. */
interface Outcome {
  answer: ManagerAccess;
  stored: boolean;
}

interface Work {
  ctx: ManagerContext;
  row: AdsManager;
  leaseId: string;
  /** The clock before the lease was asked for: the lease runs at least 60 seconds from here. */
  since: number;
  madeFrom: Set<string> | undefined;
  mayAsk: MayAsk | undefined;
}

/** Writes under the lease; `answer` holds only when the row still had the lease. */
async function store(
  { ctx, row, leaseId }: Work,
  values: Omit<AdsManagerStore, 'platform' | 'leaseId'>,
  answer: ManagerAccess,
): Promise<Outcome> {
  const wrote = await ctx.api.ads_manager_store({ platform: row.platform, leaseId, ...values });
  // Lost: a new credential was set meanwhile, or another process took over. What was made of the
  // old one is not used.
  return { answer: wrote ? answer : refusal('paced', BUSY_RETRY_MS), stored: true };
}

const failedLine = (platform: AdsPlatform, code: string) =>
  `ads.manager_failed ${platform}: ${code}`;

/** The credential cannot be used: only staff can help, or, for a box, the master key. */
function storeUnusable(work: Work, error: AdsManagerError): Promise<Outcome> {
  const { ctx, row } = work;
  ctx.log(failedLine(row.platform, error));
  const locked = error === 'secrets_unavailable';
  return store(
    work,
    {
      box: locked ? row.box : null,
      expiresAt: locked ? row.expiresAt : null,
      state: 'failed',
      lastError: error,
      verified: false,
    },
    refusal(locked ? 'not_available' : 'sign_in_again'),
  );
}

/** Seals with the first master key and calls nobody. A refused credential stays refused. */
function storeSealed(work: Work, values: Values): Promise<Outcome> {
  const { row } = work;
  const refused = row.state === 'failed' && row.lastError === 'sign_in_again' && !waiting(row);
  const { platform, externalId, expiresAt } = row;
  const answer: ManagerAccess =
    refused || REFRESHABLE.has(platform)
      ? refusal(refused ? 'sign_in_again' : 'paced', refused ? null : BUSY_RETRY_MS)
      : { ok: true, externalId, accessToken: values.credential, expiresAt: null };
  return store(
    work,
    {
      box: seal(platform, values),
      expiresAt: row.inbox === null ? expiresAt : null,
      state: refused ? 'failed' : 'ready',
      lastError: refused ? 'sign_in_again' : null,
      verified: false,
    },
    answer,
  );
}

/** How long this caller still waits after the platform's last failure, in ms; 0: not at all. */
async function waitLeft(ctx: ManagerContext, platform: AdsPlatform, ms: number): Promise<number> {
  const at = Date.parse((await ctx.api.job_cursor_get(managerFailureCursor(platform))) ?? '');
  const since = ctx.now() - at;
  // No time, or one far in the future, holds nobody up.
  return Number.isFinite(since) && Math.abs(since) < ms ? ms - Math.max(since, 0) : 0;
}

const noteFailure = ({ ctx, row }: Work) =>
  ctx.api.job_cursor_set(managerFailureCursor(row.platform), new Date(ctx.now()).toISOString());

/** Notes the failure for every process, before the lease is given back. */
async function willPass(work: Work, code: string): Promise<Outcome> {
  work.ctx.log(failedLine(work.row.platform, code));
  await noteFailure(work);
  return { answer: refusal('paced', MANAGER_ACCESS_RETRY_MS), stored: false };
}

/**
 * The refusals of a refresh that only a new sign-in ends, beside `invalid_grant`
 * (docs/research/advertising-sign-in.md, "Dead tokens" and "Differs from the spec" 2).
 */
const DEAD_CREDENTIAL: Partial<Record<AdsPlatform, readonly string[]>> = {
  microsoft: ['oauth_interaction_required', 'oauth_consent_required'],
  linkedin: ['oauth_invalid_request'],
};
const isDeadCredential = (platform: AdsPlatform, code: string) =>
  code === 'oauth_invalid_grant' || (DEAD_CREDENTIAL[platform]?.includes(code) ?? false);

const connectorOf = (platform: BuiltAdsPlatform): ConnectorDef => {
  const def = getConnector(ADS_PLATFORMS[platform].connector);
  if (def === undefined) throw new Error(`no connector for ${platform}`);
  return def;
};

/** Asks the platform for an access token and stores it with the credential. */
async function renew(work: Work, credential: string): Promise<Outcome> {
  const { ctx, row, since } = work;
  const platform = row.platform as BuiltAdsPlatform;
  const def = connectorOf(platform);
  const client = oauthClient(def);
  if (client === null) return { answer: refusal('not_available'), stored: false };
  const { request, secrets, policy } = tokenRequest(def, client, {
    type: 'refresh_token',
    refreshToken: credential,
  });
  // The caller's no is not the platform's: no failure is noted, and the row stays as it is.
  if (work.mayAsk !== undefined && (await work.mayAsk()) !== true)
    return { answer: refusal('paced', BUSY_RETRY_MS), stored: false };
  // Too slow to get here: another process could take the lease over while the platform answers.
  if (ctx.now() - since > (MANAGER_LEASE_SECONDS - REFRESH_CALL_LEASE_SECONDS) * 1000) {
    return { answer: refusal('paced', BUSY_RETRY_MS), stored: false };
  }
  let res: EgressResponse;
  try {
    res = await ctx.gate().request({ ...request, secrets }, policy);
  } catch (error) {
    // The code only: another error's text could quote the request, and its body has the secrets.
    return willPass(work, error instanceof EgressError ? error.code : 'gate_error');
  }
  if (res.status === 429 || res.status >= 500) return willPass(work, `http_${res.status}`);
  const answer = readTokenAnswer(res, new Date(ctx.now()), def.oauth?.scopes ?? [], undefined, {
    sent: [credential, ...clientSecretValues(def)],
  });
  if (!answer.ok) {
    // Anything but a dead credential (our own app's secret, an answer nobody can read) is not
    // healed by a new sign-in: the credential stays as it is.
    if (!isDeadCredential(platform, answer.code)) return willPass(work, answer.code);
    ctx.log(failedLine(platform, 'sign_in_again'));
    return store(
      work,
      {
        box: seal(platform, { credential }),
        expiresAt: null,
        state: 'failed',
        lastError: 'sign_in_again',
        verified: false,
      },
      refusal('sign_in_again'),
    );
  }
  const { accessToken, refreshToken } = answer.tokens;
  // The platform may have replaced the refresh token: the old one can live on.
  for (const value of [credential, refreshToken]) if (value) work.madeFrom?.add(value);
  const expiresAt =
    answer.tokens.expiresAt ?? new Date(ctx.now() + DEFAULT_LIFETIME_SECONDS * 1000);
  try {
    return await store(
      work,
      {
        box: seal(platform, {
          credential: refreshToken ?? credential,
          accessToken,
          ...replacedBy(refreshToken, credential),
        }),
        expiresAt,
        state: 'ready',
        lastError: null,
        verified: true,
      },
      { ok: true, externalId: row.externalId, accessToken, expiresAt },
    );
  } catch (error) {
    // A database that refuses the answer must not make every caller ask the platform again.
    await noteFailure(work).catch(() => {});
    throw error;
  }
}

/** Why the platform must not be asked now; null when it may be. */
async function holdUp(
  ctx: ManagerContext,
  platform: BuiltAdsPlatform,
  retryMs: number,
): Promise<ManagerAccess | null> {
  const def = connectorOf(platform);
  if (oauthClient(def) === null) {
    const { clientIdEnv, clientSecretEnv } = def.oauth ?? {};
    for (const name of [clientIdEnv, clientSecretEnv]) {
      if (name !== undefined && (process.env[name] ?? '').trim() === '') logMissing(ctx, name);
    }
    return refusal('not_available');
  }
  const left = await waitLeft(ctx, platform, retryMs);
  return left > 0 ? refusal('paced', left) : null;
}

/** Another process holds the lease. */
const BUSY = Symbol('busy');

/** Does what the row, as just read, needs for the purpose, if anything, under the lease. */
async function settle(
  ctx: ManagerContext,
  platform: BuiltAdsPlatform,
  keys: ManagerKeys,
  { need, retryMs, madeFrom, mayAsk }: Purpose,
  read: AdsManager | null,
): Promise<ManagerAccess | typeof BUSY> {
  const before = need(read);
  if (typeof before === 'object') return before;
  if (before === 'token') {
    const held = await holdUp(ctx, platform, retryMs);
    if (held !== null) return held;
  }
  const leaseId = newId();
  const since = ctx.now();
  if ((await ctx.api.ads_manager_lease(platform, leaseId, MANAGER_LEASE_SECONDS)) === null) {
    return BUSY;
  }
  let stored = false;
  try {
    // Again under the lease: whoever held it before may have done the work, or have failed.
    const row = await ctx.api.ads_manager_get(platform);
    const now = need(row);
    if (typeof now === 'object') return now;
    if (row === null) return refusal('no_manager');
    if (now === 'token') {
      const held = await holdUp(ctx, platform, retryMs);
      if (held !== null) return held;
    }
    const task: Work = { ctx, row, leaseId, since, madeFrom, mayAsk };
    const opened = await openCredential(row, keys);
    let outcome: Outcome;
    if (!opened.ok) outcome = await storeUnusable(task, opened.error);
    else if (now === 'token') outcome = await renew(task, opened.values.credential);
    else outcome = await storeSealed(task, opened.values);
    stored = outcome.stored;
    return outcome.answer;
  } finally {
    // Whatever did not store gives the lease back; if that fails too, the lease runs out.
    if (!stored) await ctx.api.ads_manager_release(platform, leaseId).catch(() => false);
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Reads the row until its holder has stored a result, for at most 5 seconds. */
async function waitForHolder(
  ctx: ManagerContext,
  platform: BuiltAdsPlatform,
  { need, retryMs }: Purpose,
): Promise<ManagerAccess> {
  // The real time, whatever clock was given: this is a wait, not a date.
  const deadline = performance.now() + REFRESH_WAIT_MS;
  for (;;) {
    const row = await ctx.api.ads_manager_get(platform);
    const now = need(row);
    if (typeof now === 'object') return now;
    if (row?.leaseUntil === null) {
      // The holder ended without a token: the platform's fault, or a new credential came in.
      return refusal('paced', (await waitLeft(ctx, platform, retryMs)) || BUSY_RETRY_MS);
    }
    if (performance.now() + REFRESH_POLL_MS > deadline) return refusal('paced', BUSY_RETRY_MS);
    await sleep(REFRESH_POLL_MS);
  }
}

/** The job's turn at one platform: does what is due there, if anything. */
export async function tendManager(
  ctx: ManagerContext,
  platform: BuiltAdsPlatform,
  keys: ManagerKeys,
): Promise<void> {
  // A row another process works on is left to it.
  await settle(ctx, platform, keys, jobPurpose(ctx, keys), await ctx.api.ads_manager_get(platform));
}

// ---- what the transport uses ----

interface AccessOptions extends ManagerOptions {
  not?: string;
  madeFrom?: Set<string>;
  mayAsk?: MayAsk;
}

/**
 * The token for a request in the name of our manager. `opts.not` is a token the platform just
 * refused (401): a newer one that was stored meanwhile is used, else one refresh is forced. A
 * token without an end cannot be refreshed: then the answer is `sign_in_again` and the row stays.
 * `opts.madeFrom` gets the refresh tokens behind the token, for the cleaning of an answer (Q41.416,
 * line 9) and for nothing else. `opts.mayAsk` is asked under the lease, right before the request to
 * the token endpoint leaves: anything but `true` holds it back, one that throws ends the call, and the
 * row stays as it is. The answer is `paced` then; whoever gave it knows why.
 */
export async function managerAccess(
  platform: AdsPlatform,
  opts: AccessOptions = {},
): Promise<ManagerAccess> {
  if (!isBuilt(platform)) return refusal('not_available');
  const ctx = managerContext(opts);
  const row = await ctx.api.ads_manager_get(platform);
  if (row === null) return refusal('no_manager');
  const keys = await managerKeys(ctx);
  if (keys === null) return refusal('not_available');
  const purpose = accessPurpose(ctx, opts);
  const answer = await settle(ctx, platform, keys, purpose, row);
  return answer === BUSY ? waitForHolder(ctx, platform, purpose) : answer;
}

/** Our manager account at the platform and the account that pays, while the credential is `ready`. */
export async function managerOf(
  platform: AdsPlatform,
  opts: ManagerOptions = {},
): Promise<{ externalId: string; billingId: string | null } | null> {
  if (!isBuilt(platform)) return null;
  const row = await managerContext(opts).api.ads_manager_get(platform);
  return row?.state === 'ready' ? { externalId: row.externalId, billingId: row.billingId } : null;
}

/**
 * The platform accepted a request made with the credential: `verified_at` is set when it was not
 * yet (Meta and TikTok issue no token that would prove it). Answers whether it was set now.
 *
 * With `opts.used`, a token without an end, only for the row that still holds it: staff can put in
 * another credential while a request is under way, and the old one proves nothing of the new. The
 * write is made under the lease, which a new credential ends, so it cannot fall on that one.
 */
export async function noteManagerVerified(
  platform: AdsPlatform,
  opts: ManagerOptions & { used?: string } = {},
): Promise<boolean> {
  if (!isBuilt(platform)) return false;
  const { api } = managerContext(opts);
  const { used } = opts;
  if (used === undefined) return api.ads_manager_verified(platform);

  const unproven = (row: AdsManager | null): row is AdsManager =>
    row?.state === 'ready' &&
    row.verifiedAt === null &&
    !waiting(row) &&
    openBox(row)?.credential === used;
  if (!unproven(await api.ads_manager_get(platform))) return false;
  const leaseId = newId();
  // Somebody works on the row: the next accepted request notes it.
  if ((await api.ads_manager_lease(platform, leaseId, MANAGER_LEASE_SECONDS)) === null)
    return false;
  let stored = false;
  try {
    const row = await api.ads_manager_get(platform);
    if (!unproven(row)) return false;
    const { box, expiresAt } = row;
    stored = await api.ads_manager_store({
      platform,
      leaseId,
      box,
      expiresAt,
      state: 'ready',
      lastError: null,
      verified: true,
    });
    return stored;
  } finally {
    if (!stored) await api.ads_manager_release(platform, leaseId).catch(() => false);
  }
}
