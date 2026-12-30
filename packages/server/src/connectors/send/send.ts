// The one sender (autobuild/SPEC.md Q58.101): pacing, the seal, the caller's hooks, the gate, one
// repeat after a `401`, and the cleaned answer. Everything it does not know of its caller is a
// member of `Call`. It checks no account, no host and no feature: whoever calls it has done so.
//
// Never call it inside a database transaction. It waits for a slot, may refresh a token and waits
// for the vendor, together longer than a minute: a transaction would hold its locks that long, the
// stored token would not be part of it, and a rollback would forget a request that was carried out.
//
// A credential value lives in `Token` and in `Exchange` and nowhere else: no answer that leaves the
// sender, no error, no hook and no log line of this folder holds one, nor the address of the request.
import { EgressError, type EgressPolicy, type EgressResponse } from '@erp/egress';
import { egress } from '../../adapters/egress.ts';
import {
  askCaller,
  type BodyPolicy,
  bug,
  type NotSent,
  notSent,
  type Outcome,
  POLICY_OF_SENDER,
  type Refusal,
  refusalOf,
  type SenderName,
  type SendRequest,
} from './outcome.ts';
import { checkKey, checkVendor, noteAnswer, takeSlot, type Vendor } from './pacing.ts';
import { checkBodyForSecrets } from './request.ts';
import { sealOf } from './seal.ts';
import { cleanAnswer, gateSecrets, type SecretRules } from './secrets.ts';
import type { Token, TokenSource } from './token.ts';

/** How long one request may take in all, unless the caller says less; the gate allows no more. */
const TIMEOUT_MS = 15_000;

/**
 * What an attempt is for: the request itself, or the read of a Page's token before it (`page.ts`).
 * The sender says it, no caller can: an answered read is not the request carried out.
 */
export type AttemptPurpose = 'request' | 'page_token';

/** What became of one attempt. A code and a time of ours, never a value or a text of the vendor. */
export type AttemptOutcome = (
  | { kind: 'answered'; status: number }
  /** It may have arrived. */
  | { kind: 'lost' }
  /** The gate let nothing out. */
  | { kind: 'not_sent' }
) & {
  purpose: AttemptPurpose;
  /**
   * `Token.since` of the token that went out: after a renewal inside the call that of the row read
   * again, for the token of a Page that of the token it was read with. Null when the request
   * carried none, or one that is of no connection.
   */
  tokenSince: Date | null;
};

/** The secrets by their rules (`SecretRules`), and how the caller is called (`name`). */
export interface Call extends SecretRules {
  /** Whose share of the pacing it takes. */
  tenantId: string;
  vendor: Vendor;
  /** Its key in pacing: whose stops count for it. */
  paceKey: string;
  /** Checked by `checkRequest` and by the caller's check of the account. */
  hosts: readonly string[];
  request: SendRequest;
  /**
   * A larger body than the gate's default, as `checkRequest` allowed it; left out: the default. One
   * with any other member of the gate's policy is a `TypeError`.
   */
  bodyPolicy?: BodyPolicy;
  /**
   * How long each attempt may take, the read of a Page's token too: a whole number of milliseconds
   * from 1 to 15,000, else a `TypeError`. Left out: 15,000.
   */
  timeoutMs?: number | undefined;
  cost?: number | undefined;
  /** `safety` skips the tenant's share and may use the reserve; no check is skipped for it. */
  priority?: 'normal' | 'safety' | undefined;
  /** The one object the request changes, at a vendor that allows one change of it in a while. */
  object?: string | null;
  /** Tests: a stand-in for the credential, pacing, the hooks and the gate; null when none is set. */
  fake?(): Promise<Outcome> | null;
  /**
   * Asked before every attempt, after the slot and the seal and right before the request leaves:
   * null lets it go, a refusal is the answer as it stands, and nothing leaves. One that throws, or
   * answers anything else, is `not_available`.
   */
  beforeAttempt?(attempt: { purpose: AttemptPurpose }): Promise<Refusal | null>;
  /**
   * Hears once of every attempt that `beforeAttempt` let pass. One that throws changes no answer
   * and brings no second request.
   */
  afterAttempt?(outcome: AttemptOutcome): Promise<void>;
}

/** Codes of the gate after which the request may have arrived. */
const MAYBE_SENT: ReadonlySet<string> = new Set([
  'timeout',
  'connect_failed',
  'response_too_large',
  'too_many_redirects',
]);

/** What a failed call of the gate says about the request (Q41.423). */
function afterGateError(error: unknown, name: SenderName): Outcome {
  if (!(error instanceof EgressError)) return bug(name, 'unexpected');
  const { code } = error;
  if (code === 'timeout' || code === 'connect_failed' || code === 'response_too_large')
    return { kind: 'lost', code };
  return refusalOf(name, code);
}

/** What `beforeAttempt` has against it. */
async function refusedBefore(call: Call, purpose: AttemptPurpose): Promise<NotSent | null> {
  if (call.beforeAttempt === undefined) return null;
  const { name, vendor } = call;
  const at = { name, line: 'attempt_check_failed', vendor };
  return askCaller(() => call.beforeAttempt?.({ purpose }), at);
}

/** Tells `afterAttempt`; the request has had its end, whatever comes of this. */
async function tell(call: Call, outcome: AttemptOutcome): Promise<void> {
  try {
    await call.afterAttempt?.(outcome);
  } catch {
    console.error(`${call.name.log}.attempt_note_failed`, { platform: call.vendor });
  }
}

/** Whether a `401` can be about the token: a download goes out without one. */
const sendsToken = (request: SendRequest): boolean =>
  request.secrets.some((name) => name === 'oauthAccessToken' || name === 'appSecretProof');

/** The caller's part of the gate's policy. */
interface Limits extends BodyPolicy {
  timeoutMs: number;
}

/**
 * Checks and copies the caller's part of the gate's policy, so that what was checked is what is used.
 * It goes over the sender's own part, and a value of the type `EgressPolicy` compiles as a
 * `BodyPolicy`: one with a member of the sender's, own or inherited, is a `TypeError`.
 */
export function limitsOf({ name, bodyPolicy = {}, timeoutMs = TIMEOUT_MS }: Call): Limits {
  const wrong = POLICY_OF_SENDER.find((member) => member in bodyPolicy);
  if (wrong !== undefined)
    throw new TypeError(`${name.text} request: ${wrong} is not the caller's to set`);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > TIMEOUT_MS)
    throw new TypeError(`${name.text} request: timeoutMs is no whole number from 1 to 15000`);
  return { timeoutMs, ...bodyPolicy };
}

/** What stays the same for the tries of one call. `seen` gets every value of it. */
interface Sending {
  call: Call;
  purpose: AttemptPurpose;
  limits: Limits;
  seen: Set<string>;
}

/** One try with one token; the answer is not yet clean. */
async function tryOnce(
  { call, purpose, limits, seen }: Sending,
  token: Token,
  repeat: boolean,
): Promise<Outcome> {
  const { vendor, request, name } = call;
  const secrets = gateSecrets(call, request.secrets, token.value);
  for (const value of [...secrets.all, ...token.madeFrom]) seen.add(value);
  checkBodyForSecrets(request, [...seen], name);

  const slot = await takeSlot({
    vendor,
    key: call.paceKey,
    tenantId: call.tenantId,
    cost: call.cost ?? 1,
    priority: call.priority ?? 'normal',
    // The first try took the object's window, and the vendor refused it.
    object: repeat ? null : (call.object ?? null),
  });
  if (!slot.ok) return notSent('paced', slot.retryAfterMs);
  // Again, right before it leaves: a refresh, a slot and a first try can take most of a minute, and
  // a seal that staff put on meanwhile (a leaked credential) must hold this request too.
  const stop = (await sealOf(vendor)) ?? (await refusedBefore(call, purpose));
  if (stop !== null) return stop;

  const tokenSince = sendsToken(request) ? (token.since ?? null) : null;
  const policy: EgressPolicy = {
    hosts: call.hosts,
    maxRedirects: 0,
    ...limits,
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
    // An error the gate has no code for says nothing about the request: it may have arrived.
    const isUnsent = error instanceof EgressError && !MAYBE_SENT.has(error.code);
    await tell(call, { kind: isUnsent ? 'not_sent' : 'lost', purpose, tokenSince });
    return afterGateError(error, name);
  }
  const { status, headers, body } = response;
  await noteAnswer({
    vendor,
    key: call.paceKey,
    status,
    headers,
    streak: slot.streak,
    platformStreak: slot.platformStreak,
    log: name.log,
  });
  await tell(call, { kind: 'answered', status, purpose, tokenSince });
  return { kind: 'answered', response: { status, headers, body } };
}

/** What happened, with every value of the call: the answer is not clean yet. */
export interface Exchange {
  answer: Outcome;
  seen: ReadonlySet<string>;
  /** `Token.since` of the last token of the call. */
  since: Date | null;
}

/**
 * Sends a checked request with the token of `source`: pacing, the gate, and after a `401` once more
 * with a newer token. The answer must pass `cleaned` before it leaves the sender.
 *
 * The answer is that of the last attempt. After a `401` whose renewal or second slot failed it is
 * `not_sent`, although one request left: `afterAttempt` heard of that one.
 *
 * `purpose` is for `page.ts` alone, so it is no member of `Call`, and the door does not export this.
 */
export async function exchange(
  call: Call,
  source: TokenSource,
  purpose: AttemptPurpose = 'request',
): Promise<Exchange> {
  checkVendor(call.vendor);
  checkKey(call.paceKey);
  const seen = new Set<string>();
  const sending: Sending = { call, purpose, limits: limitsOf(call), seen };
  let token = await source.first();
  if ('kind' in token) return { answer: token, seen, since: null };
  const done = (answer: Outcome, { since }: Token): Exchange => ({
    answer,
    seen,
    since: since ?? null,
  });
  let answer = await tryOnce(sending, token, false);
  if (!sendsToken(call.request)) return done(answer, token);
  if (answer.kind === 'answered' && answer.response.status === 401) {
    const next = await source.after(token.value);
    if (next !== null && 'kind' in next) return done(next, token);
    if (next !== null) {
      token = next;
      answer = await tryOnce(sending, token, true);
    }
  }
  if (answer.kind === 'answered') await source.answered?.(answer.response, token.value);
  return done(answer, token);
}

/** The answer without any value of its call. */
export const cleaned = ({ answer, seen }: Exchange): Outcome =>
  answer.kind === 'answered'
    ? { kind: 'answered', response: cleanAnswer(answer.response, [...seen]) }
    : answer;

/** Sends a checked request and answers what happened, clean. A fake replaces all of it. */
export async function sendThrough(call: Call, source: TokenSource): Promise<Outcome> {
  checkVendor(call.vendor);
  return (await call.fake?.()) ?? cleaned(await exchange(call, source));
}
