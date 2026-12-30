// What advertising adds to the one sender (autobuild/SPEC.md Q41.416 lines 2, 3 and 5 to 9, Q41.419,
// Q41.423, Q58.101): the features and what is configured, the alarm, and which connector, secrets,
// windows and texts are the platform's. The token, its renewal, pacing, the gate, the repeat after a
// `401` and the cleaned answer are `connectors/send/`, for every sender alike. Our manager's
// credential is in `managed.ts`. Which account a request may name is decided before anything here is
// sent, in `index.ts`, `discovery.ts` and `managed.ts`.
import { type Actor, platformApi, type TenantDb } from '@erp/db';
import * as sender from '../../connectors/send/index.ts';
import * as secrets from '../../connectors/send/secrets.ts';
import { runtimeReader } from '../../middleware/tenant-state.ts';
import { fakeAnswer, platformAvailable } from './fake.ts';
import type { SendAnswer } from './index.ts';
import { changedObject } from './pacing.ts';
import { ADS_PLATFORMS, type BuiltAdsPlatform } from './platforms.ts';
import { ADS_NAME, secretsOf } from './secrets.ts';
import type { AdsPlatform, WireRequest } from './wire-types.ts';

export type { Token, TokenSource } from '../../connectors/send/index.ts';
/**
 * TADS registers the check of its seal here (a leaked credential, an order of the platform). It
 * holds every sender of the platform's app, not advertising alone. TADS's normal stop, which still
 * lets pauses out, is its own.
 */
export { LATER_MS, registerPlatformStop } from '../../connectors/send/index.ts';

export type NotSent = Extract<SendAnswer, { kind: 'not_sent' }>;

export const notSent = (
  reason: NotSent['reason'],
  retryAfterMs: number | null = null,
): NotSent => ({ kind: 'not_sent', reason, retryAfterMs });

/** The reasons of the contract, all of them: one more or one less does not compile. */
const REASONS: Readonly<Record<NotSent['reason'], true>> = {
  not_available: true,
  feature_off: true,
  no_account: true,
  wrong_account: true,
  sign_in_again: true,
  paced: true,
  platform_stopped: true,
};

/**
 * The answer as the contract has it. The sender's reasons are open, because a hook of its caller
 * may have its own; advertising gives none, so another reason is a mistake of ours.
 */
export function closedAnswer(answer: sender.Outcome): SendAnswer {
  if (answer.kind === 'not_sent' && !Object.hasOwn(REASONS, answer.reason))
    throw new Error('advertising transport: an unknown reason');
  return answer as SendAnswer;
}

// ---------------------------------------------------------------------------------------------
// Lines 2 and 3: may anything go out at all
// ---------------------------------------------------------------------------------------------

/** Shared by all calls of the process: a feature switched off counts after at most 30 seconds. */
const runtime = runtimeReader();

/**
 * The features of the tenant, then the platform, then its stop; null when all allow the call.
 * `safety` is no way round any of them. `reduces`, the answer of `onlyReduces` and of nothing else,
 * skips the features: a pause must leave at every billing stage. A check of the stop that answers
 * anything but `false` stops, and one that throws ends the call: nothing has been sent.
 */
export async function closedFor(
  tenantId: string,
  platform: AdsPlatform,
  origin: 'managed' | 'connected',
  reduces = false,
): Promise<NotSent | null> {
  const ownCheck = async (): Promise<NotSent | null> => {
    if (!reduces && !(await hasFeatures(tenantId, platform, origin))) return notSent('feature_off');
    return platformAvailable(platform).ok ? null : notSent('not_available');
  };
  // A platform that is not built is not available, so the seal is asked for a built one only.
  const closed = await sender.mayLeave(platform as BuiltAdsPlatform, ownCheck);
  return closed === null ? null : (closed as NotSent);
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

/**
 * The alarm of Q41.409 and one line with our own ids; a call of our manager has no account of ours
 * to name. A failing note changes no answer.
 */
export async function noteWrongAccount(
  tenantId: string,
  accountId: string | null,
  platform: AdsPlatform,
): Promise<void> {
  console.error('ads.wrong_account', {
    tenantId,
    ...(accountId === null ? {} : { accountId }),
    platform,
  });
  try {
    await platformApi().ads_alarm_note(platform, tenantId, 'wrong_account');
  } catch {
    // The line above stands in the log; the request was not sent either way.
  }
}

// ---------------------------------------------------------------------------------------------
// One request as the sender takes it
// ---------------------------------------------------------------------------------------------

export interface Call {
  /** Whose share of the pacing it takes. */
  tenantId: string;
  platform: BuiltAdsPlatform;
  /** Its key in pacing: `paceKeyOf` its account, or one of its own without an account. */
  paceKey: string;
  /** Checked by `checkRequest` and by the account check. */
  hosts: readonly string[];
  request: WireRequest;
  cost?: number | undefined;
  priority?: 'normal' | 'safety' | undefined;
}

/** The call with everything the sender cannot know of the platform. */
export const callOf = ({ platform, ...call }: Call): sender.Call => ({
  ...call,
  ...secretsOf(platform),
  bodyPolicy:
    call.request.maxRequestBytes === undefined
      ? {}
      : { maxRequestBytes: call.request.maxRequestBytes },
  vendor: platform,
  object: changedObject(platform, call.request),
  fake: () => fakeAnswer(platform, call.request),
});

/** Lines 5 to 9 for a checked request. A fake (`fake.ts`) replaces all of them. */
export const sendThrough = async (call: Call, source: sender.TokenSource): Promise<SendAnswer> =>
  closedAnswer(await sender.sendThrough(callOf(call), source));

/** What stands for the secret of our app at the platform; none when it is not configured. */
export const appSecretsOf = (platform: BuiltAdsPlatform): string[] =>
  secrets.appSecretsOf(ADS_PLATFORMS[platform].connector);

export interface Connection {
  db: TenantDb;
  actor: Actor;
  platform: BuiltAdsPlatform;
  connectionId: string;
  /** The answer of `onlyReduces` for the request the token is for; left out: no. */
  reduces?: boolean;
}

/**
 * A tenant's own connection as the source. `wrong_account`: it is of another platform. The features
 * of a renewal are the tenant's at that moment. A request that only reduces spending takes a token
 * that still lives without them; renewed it is never, so once it has run out such a request is
 * `feature_off` as well.
 */
export const connectionSource = (connection: Connection): sender.TokenSource => {
  const { db, actor, platform, connectionId, reduces = false } = connection;
  return sender.connectionSource({
    db,
    actor,
    connectionId,
    connector: ADS_PLATFORMS[platform].connector,
    vendor: platform,
    features: async () => (await runtime.get(db.tenantId))?.features ?? [],
    aliveWithoutFeatures: reduces,
    name: ADS_NAME,
  });
};
