// Pacing and stops of the advertising transport (autobuild/SPEC.md Q41.422, step TADHS13): the
// names advertising has for `connectors/send/pacing.ts`, where the rates, the windows and the stops
// are, and two things only it knows: Google's results have stops of their own (`paceKeyOf`), and
// Meta takes one change of an advertising object in half a minute (`changedObject`).
import { parseUrl } from '@erp/egress';
import * as sender from '../../connectors/send/pacing.ts';
import type { BuiltAdsPlatform } from './platforms.ts';
import { ADS_NAME } from './secrets.ts';
import type { AdsPlatform, WireRequest } from './wire-types.ts';

export {
  MAX_WAIT_MS,
  OBJECT_WINDOW_SECONDS,
  type PaceDatabase,
  type PaceOptions,
  SLOT_WAIT_MS,
  type Slot,
  type Streaks,
  setPaceScopeForTests,
  USAGE_HOLD_MS,
  USAGE_HOLD_PERCENT,
} from '../../connectors/send/pacing.ts';

const { google, linkedin, meta, microsoft, tiktok } = sender.VENDOR_RATE;
/** Requests a second of our whole app: at each platform those of the vendor, shared by all senders. */
export const ADS_APP_RATE: Readonly<Record<BuiltAdsPlatform, number>> = Object.freeze({
  tiktok,
  google,
  microsoft,
  linkedin,
  meta,
});

/** Google's service for results: another one than that of the ads, with a quota of its own. */
const RESULTS_HOST = 'datamanager.googleapis.com';

export interface SlotInput extends Omit<sender.SlotInput, 'vendor' | 'key'> {
  platform: AdsPlatform;
  /**
   * The platform's account id, as in the request. A call without an account passes a key of its
   * own, so that its stop holds nobody else.
   */
  accountId: string;
}

export interface AnswerInput extends Omit<sender.AnswerInput, 'vendor' | 'key' | 'log'> {
  platform: AdsPlatform;
  /** The key `takeSlot` was given. */
  accountId: string;
}

/** Amazon is in the contract and not built: the sender refuses it a slot, as any unknown vendor. */
const vendorOf = (platform: AdsPlatform): sender.Vendor => platform as BuiltAdsPlatform;

/** The host of an address as a server name is compared: lower case, without the dot at its end. */
function hostOf(url: string): string | null {
  return parseUrl(url)?.hostname.replace(/\.+$/, '') ?? null;
}

/**
 * The key under which a call of an account is paced and stopped: the account, but for Google's
 * results a key of their own, so that a stop of the results holds back no pause, and a stop of the
 * account no results. An address that cannot be read counts for the account. No account id has an
 * `@` (`index.ts`), so no row can be called like the second key.
 */
export function paceKeyOf(platform: AdsPlatform, accountId: string, url: string): string {
  return platform === 'google' && hostOf(url) === RESULTS_HOST
    ? `${accountId}@datamanager`
    : accountId;
}

/**
 * The id of the one object a request changes at Meta, or null: a method other than GET on exactly
 * `/v27.0/<digits>`. A further segment (results, forms) is not a change of the object.
 */
export function changedObject(
  platform: AdsPlatform,
  request: Pick<WireRequest, 'method' | 'url'>,
): string | null {
  if (platform !== 'meta' || request.method === 'GET') return null;
  return /^\/v27\.0\/(\d+)$/.exec(new URL(request.url).pathname)?.[1] ?? null;
}

/** `takeSlot` of the sender, for an account of a platform. */
export const takeSlot = (
  { platform, accountId, ...input }: SlotInput,
  options?: sender.PaceOptions,
): Promise<sender.Slot> =>
  sender.takeSlot({ ...input, vendor: vendorOf(platform), key: accountId }, options);

/** `noteAnswer` of the sender, for an account of a platform. */
export const noteAnswer = (
  { platform, accountId, ...input }: AnswerInput,
  options?: sender.PaceOptions,
): Promise<void> =>
  sender.noteAnswer(
    { ...input, vendor: vendorOf(platform), key: accountId, log: ADS_NAME.log },
    options,
  );

/**
 * A wire's `parse` found class 'rate' in the body of an answer: stop that account. `accountId` is
 * the platform's id, as in the request; null stops the whole platform, whatever the host. `host` is
 * that of the request: with it a stop of Google's results is one of the results alone.
 */
export function noteRate(
  input: {
    platform: AdsPlatform;
    accountId: string | null;
    retryAfterMs: number | null;
    host?: string;
  },
  options?: sender.PaceOptions,
): Promise<void> {
  const { platform, accountId, retryAfterMs, host = '' } = input;
  const key = accountId === null ? null : paceKeyOf(platform, accountId, `https://${host}`);
  return sender.noteRate(
    { vendor: vendorOf(platform), key, retryAfterMs, log: ADS_NAME.log },
    options,
  );
}
